<script setup lang="ts">
/**
 * Issue 360: Settings → Passkeys, the owner's only, on the main port. Here a
 * person only looks: a passkey is made, used and revoked on their own device,
 * at the address set here.
 *
 * - What is wrong with the passkeys, first.
 * - What waits for a passkey: it can be discarded here, never confirmed.
 * - The passkeys, and what they do and don't stop.
 * - The address, the web server's certificate, and whether the approval pages
 *   are up; for whoever sets it up, the certificate that Pacioli shows.
 * - To stop asking for passkeys, which itself waits for one.
 */
import { computed, onMounted, ref } from 'vue';
import ApprovalAddressForm from '../components/ApprovalAddressForm.vue';
import PasskeyList from '../components/PasskeyList.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import SettingsGroup from '../components/ui/SettingsGroup.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';
import { bare } from '../lib/approvalRules';
import { ownerAct } from '../lib/companies';
import { newPasskeys, passkeyTroubles } from '../lib/device';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { waitingWhat } from '../lib/waitingWords';
import { usePageTitle } from '../lib/usePageTitle';

usePageTitle(() => t('passkeys.title'));
const page = useLoad(() => api.passkeys(token()));
onMounted(page.load);
const state = page.data;
const blockState = computed(() =>
  state.value ? 'ready' : page.error.value ? 'error' : 'loading'
);
const troubles = computed(() =>
  state.value ? passkeyTroubles(t, state.value) : []
);
const isNew = computed(() => state.value && newPasskeys(state.value).length);
/**
 * Issue 414 (339177b3's S2-2, Lead): said before passkeys are on. This version
 * can't confirm an approver's password then: they wait, and decide nothing.
 */
const people = useLoad(() => api.users(token()));
onMounted(() => people.load().catch(() => undefined));
const withPassword = computed(() =>
  (people.data.value?.users ?? [])
    .filter((u) => u.kind === 'approver' && u.password !== 'none')
    .map((u) => u.name)
);

const notice = ref('');
const error = ref('');
/** Refused, or, no error of theirs, that it waits for their passkey. */
const waits = ref(false);
function fail(err: unknown) {
  error.value = handleError(err);
  waits.value = !!waitingChangeOf(err);
}
const busy = ref(false);
async function said(words: string) {
  notice.value = words;
  await page.load({ keep: true });
  void focusAfter('[data-test=passkeys-notice]');
}

async function discard(changes: string[] | 'all') {
  busy.value = true;
  error.value = '';
  try {
    await api.discardChanges(token(), {
      ...ownerAct(session.name, t('passkeys.waiting.reason')),
      changes,
    });
    await said(t('device.change.discarded'));
  } catch (err) {
    fail(err);
    await page.load({ keep: true });
  } finally {
    busy.value = false;
  }
}

/** The rules as they are, if none asks for a passkey, signed once more. */
async function stopAsking() {
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const { inForce, toConfirm } = (await api.approvalRules(token())).rules;
    if (toConfirm || inForce?.rules.some((r) => r.passkey)) {
      waits.value = false;
      error.value = t('passkeys.stop.rulesFirst');
      return;
    }
    await api.saveApprovalRules(token(), {
      ...ownerAct(session.name, t('passkeys.stop.reason')),
      rules: (inForce?.rules ?? []).map(bare),
      from: inForce && { version: inForce.version, hash: inForce.hash },
      stopAsking: true,
    });
    await said(t('passkeys.stop.done'));
  } catch (err) {
    fail(err);
    await page.load({ keep: true });
  } finally {
    busy.value = false;
  }
}

const copied = ref(false);
async function copyCertificate() {
  try {
    await navigator.clipboard.writeText(state.value!.listener!.certificate!);
    copied.value = true;
  } catch {
    copied.value = false;
  }
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="passkeys-page">
    <PageHeader :title="t('passkeys.title')" :intro="t('passkeys.intro')" />
    <Alert v-if="page.error.value && state" tone="error">{{
      page.error.value
    }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="passkeys-notice">{{
      notice
    }}</Alert>
    <Alert
      v-if="error"
      :tone="waits ? 'info' : 'error'"
      data-test="passkeys-error"
      >{{ error }}</Alert
    >
    <StateBlock
      :state="blockState"
      :error="errorWords(page.error.value ?? '')"
      retry-focus="block"
      @retry="page.load"
    >
      <div v-if="state" class="space-y-4">
        <Notice
          v-for="x in troubles"
          :key="x.id"
          :level="x.level"
          :data-trouble="x.id"
          data-test="passkeys-trouble"
          >{{ x.words }}</Notice
        >

        <SettingsGroup
          v-if="state.changes.length"
          id-base="passkeys-waiting"
          :title="t('device.changes')"
          :intro="
            state.address.origin
              ? t('passkeys.waiting.where', { address: state.address.origin })
              : t('passkeys.waiting.noAddress')
          "
        >
          <ul class="divide-y divide-border">
            <li
              v-for="c in state.changes"
              :key="c.change"
              class="flex flex-wrap items-start justify-between gap-3 p-4"
              data-test="passkeys-change"
            >
              <div class="min-w-0">
                <p class="font-medium break-words">
                  {{ waitingWhat(c, t) }}
                  <span class="id">{{ c.change }}</span>
                </p>
                <p class="text-sm text-text-muted">
                  {{ t('device.change.asked', { at: when(c.proposedAt) }) }}
                  {{ t('device.change.ends', { at: when(c.expiresAt) }) }}
                </p>
                <p class="whitespace-pre-wrap break-words text-sm">
                  {{ t('device.change.reason', { reason: c.reason }) }}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                :disabled="busy"
                :aria-label="t('passkeys.waiting.discardOf', { id: c.change })"
                data-test="passkeys-discard"
                @click="discard([c.change])"
                >{{ t('device.change.discard') }}</Button
              >
            </li>
          </ul>
          <div class="space-y-2 border-t border-border p-4">
            <p class="text-sm">{{ t('passkeys.waiting.notYours') }}</p>
            <Button
              v-if="state.changes.length > 1"
              size="sm"
              variant="outline"
              :disabled="busy"
              data-test="passkeys-discard-all"
              @click="discard('all')"
              >{{ t('passkeys.waiting.discardAll') }}</Button
            >
          </div>
        </SettingsGroup>

        <SettingsGroup id-base="passkeys-list" :title="t('device.passkeys')">
          <div class="space-y-4 p-4 sm:p-6">
            <Notice v-if="isNew" level="attention" data-test="passkeys-new">{{
              t('passkeys.new')
            }}</Notice>
            <PasskeyList :passkeys="state.passkeys" />
            <p class="text-sm">
              {{
                state.address.origin
                  ? t('passkeys.addThere', { address: state.address.origin })
                  : t('passkeys.addressFirst')
              }}
            </p>
          </div>
        </SettingsGroup>

        <SettingsGroup id-base="passkeys-do" :title="t('passkeys.do.title')">
          <Notice
            v-if="withPassword.length && !state.passkeys.length"
            level="attention"
            class="m-4 sm:m-6"
            data-test="passkeys-password-approvers"
            >{{
              tn('passkeys.passwordApprovers', withPassword.length, {
                names: withPassword.join(', '),
              })
            }}</Notice
          >
          <ul class="list-disc space-y-1 p-4 pl-8 text-sm sm:p-6 sm:pl-10">
            <li>{{ t('passkeys.do.stops') }}</li>
            <li>{{ t('device.first.limit') }}</li>
            <li>{{ t('device.first.machineWhy') }}</li>
            <li>{{ t('device.first.restart') }}</li>
            <li>{{ t('rules.note.passkey') }}</li>
          </ul>
        </SettingsGroup>

        <SettingsGroup
          id-base="passkeys-address"
          :title="t('passkeys.address.title')"
        >
          <div class="space-y-4 p-4 sm:p-6">
            <Notice
              v-if="state.listener?.why"
              :level="
                state.listener.why === 'PORT_TAKEN' ? 'stop' : 'attention'
              "
              :data-why="state.listener.why"
              data-test="listener-down"
            >
              <p>
                {{
                  state.listener.why === 'PORT_TAKEN'
                    ? t('passkeys.listener.portTaken')
                    : t('passkeys.listener.down')
                }}
              </p>
              <!-- For the System admin: the server's own words. -->
              <p
                v-if="state.listener.why !== 'PORT_TAKEN'"
                class="break-words text-sm"
              >
                {{ state.listener.problem }}
              </p>
            </Notice>
            <p v-else data-test="listener-state">
              {{
                t(
                  !state.listener
                    ? 'passkeys.listener.off'
                    : state.address.origin && state.address.certificate
                    ? 'passkeys.listener.up'
                    : 'passkeys.listener.waits'
                )
              }}
            </p>
            <ApprovalAddressForm
              :key="`${state.address.origin} ${state.address.certificate} ${state.address.oldCertificate}`"
              :address="state.address"
              :registered="state.registered"
              @saved="said(t('passkeys.address.saved'))"
              @refused="page.load({ keep: true })"
            />
            <details v-if="state.listener?.certificate">
              <summary>{{ t('passkeys.listener.certificate') }}</summary>
              <div class="space-y-2 pt-3">
                <HelpText>{{
                  t('passkeys.listener.certificateHelp')
                }}</HelpText>
                <Label for="listener-certificate">{{
                  t('passkeys.listener.certificate')
                }}</Label>
                <Textarea
                  id="listener-certificate"
                  class="id"
                  rows="6"
                  readonly
                  :model-value="state.listener.certificate"
                  data-test="listener-certificate"
                />
                <Button
                  size="sm"
                  variant="outline"
                  data-test="listener-certificate-copy"
                  @click="copyCertificate"
                  >{{ t(copied ? 'passkeys.copied' : 'passkeys.copy') }}</Button
                >
              </div>
            </details>
          </div>
        </SettingsGroup>

        <SettingsGroup
          v-if="state.registered && !state.damaged"
          id-base="passkeys-stop"
          :title="t('passkeys.stop.title')"
        >
          <div class="space-y-3 p-4 sm:p-6">
            <p>
              {{
                t(state.asking ? 'passkeys.stop.asking' : 'passkeys.stop.not')
              }}
            </p>
            <Button
              v-if="state.asking"
              variant="outline"
              :loading="busy"
              data-test="stop-asking"
              @click="stopAsking"
              >{{ t('passkeys.stop.title') }}</Button
            >
          </div>
        </SettingsGroup>
      </div>
    </StateBlock>
  </main>
</template>
