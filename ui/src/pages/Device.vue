<script setup lang="ts">
/**
 * Issue 360: the first page on a person's own device, at the approval
 * listener's address: the requests that wait, the changes that wait for their
 * passkey, and the passkeys. Everybody sees which passkeys there are, with
 * the device and the day each was added: an owner whose own phone isn't
 * listed knows that the company file was changed.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import {
  offered,
  passkeyTroubles,
  usablePasskeys,
  type DeviceState,
  type PasskeyStart,
  type PasskeyStep,
} from '../lib/device';
import { approverActionWords } from '../lib/approverLog';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { hasPasskeys } from '../lib/webauthn';
import DeviceMemory from '../components/DeviceMemory.vue';
import PasskeyList from '../components/PasskeyList.vue';
import PasskeySteps from '../components/PasskeySteps.vue';
import RecoveryCodeHelp from '../components/RecoveryCodeHelp.vue';
import WaitingChange from '../components/WaitingChange.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const page = useLoad(() => api.device(token()));
const requests = useLoad(() => api.waitingCount(token()));
const state = page.data;
/** What the server says now, with what a person is doing here left as it is. */
const lookAgain = () =>
  Promise.all([page.load({ keep: true }), requests.load({ keep: true })]);
/** A phone keeps the page open: what waits by then is another matter. */
const onReturn = () => {
  if (document.visibilityState === 'visible' && state.value) void lookAgain();
};
onMounted(() => {
  void page.load();
  void requests.load();
  document.addEventListener('visibilitychange', onReturn);
});
onUnmounted(() =>
  document.removeEventListener('visibilitychange', onReturn)
);

type Change = DeviceState['changes'][number];
/** Being confirmed, or its new sign-in still to be written down. */
const held = ref<Change[]>([]);
function hold(change: Change, on: boolean) {
  held.value = held.value.filter((c) => c.change !== change.change);
  if (on) held.value.push(change);
}
const changes = computed(() => {
  const now = state.value?.changes ?? [];
  const waits = new Set(now.map((c) => c.change));
  return [...held.value.filter((c) => !waits.has(c.change)), ...now];
});

const isOwner = computed(
  () => state.value?.who.approverCredential === 'owner'
);
const mine = computed(() => (state.value ? usablePasskeys(state.value) : []));
/** Which passkey signs: the one used here last, unless another is chosen. */
const chosen = ref('');
const by = computed(() => {
  const names = mine.value.map((p) => p.name);
  return names.includes(chosen.value) ? chosen.value : offered(names) ?? '';
});

const troubles = computed(() =>
  state.value ? passkeyTroubles(t, state.value) : []
);
/** At a fork no passkey counts, but one from before it says what stays. */
const settler = computed(() => {
  const s = state.value;
  const mine = s?.passkeys.filter(
    (p) => p.approverCredential === s.who.approverCredential
  );
  return offered(
    (mine ?? [])
      .map((p) => p.name)
      .filter((name) => s?.fork?.settledBy.includes(name))
  );
});

const notice = ref('');
const deviceName = ref('');
const code = ref('');
const tried = ref('');
const running = ref<{
  title: string;
  /** Whether a passkey comes of it. */
  makes: boolean;
  begin: () => Promise<PasskeyStep>;
} | null>(null);
/** Of the passkeys made or let in here, this device needs no warning. */
const made = ref(0);
function start(title: string, begin: PasskeyStart) {
  notice.value = '';
  running.value = {
    title: t(title),
    makes: ['first', 'add', 'recover', 'chain'].includes(begin.kind),
    begin: () => api.startPasskeyStep(token(), begin),
  };
}
/**
 * The first, one more on another device, one made with the code, or the first
 * of this file's own, for a copy of a company.
 */
function add(kind: 'first' | 'add' | 'recover' | 'chain') {
  tried.value = kind;
  const name = deviceName.value.trim();
  if (!name) {
    void focusAfter('#device-name');
    return;
  }
  if (kind === 'recover' && !code.value.trim()) {
    void focusAfter('#device-code');
    return;
  }
  start(
    `device.add.${kind}`,
    kind === 'recover'
      ? { kind, deviceName: name, typed: code.value }
      : kind === 'chain'
      ? { kind, deviceName: name, by: by.value }
      : { kind, deviceName: name }
  );
  code.value = '';
  tried.value = '';
}
function letIn(w: { ceremony: string; approverId: string }) {
  notice.value = '';
  running.value = {
    title: t('device.waiting.letIn', { name: w.approverId }),
    makes: true,
    begin: () => api.passkeyStep(token(), w.ceremony, 'let-in', { by: by.value }),
  };
}
const putBackError = ref('');
async function putBack() {
  putBackError.value = '';
  notice.value = '';
  try {
    await api.putPasskeysBack(token(), t('device.putBack.reason'));
    await done(t('device.putBack.done'));
  } catch (err) {
    putBackError.value = handleError(err);
  }
}
async function done(words: string) {
  // Closed without a word: nothing was made.
  if (words && running.value?.makes) made.value++;
  running.value = null;
  notice.value = words;
  await lookAgain();
  void focusAfter('[data-test=device-notice]');
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4">
    <PageHeader :title="t('device.title')" />
    <StateBlock
      v-if="page.error.value && !state"
      state="error"
      :error="page.error.value"
      @retry="page.load()"
    />
    <template v-if="state">
      <p class="text-sm text-text-muted" data-test="device-who">
        {{
          t('device.who', { name: session.name, company: state.company.name })
        }}
      </p>
      <DeviceMemory
        :state="state"
        :made="made"
        :can-act="Boolean(isOwner && by && !running)"
        @go="(to) => void focusAfter(to)"
      />
      <Alert v-if="notice" tone="ok" tabindex="-1" data-test="device-notice">{{
        notice
      }}</Alert>
      <Alert
        v-if="!hasPasskeys()"
        tone="error"
        data-test="device-unsupported"
        >{{ t('device.no.unsupported') }}</Alert
      >
      <Notice
        v-for="x in troubles"
        :key="x.id"
        :level="x.level"
        :data-trouble="x.id"
        data-test="device-trouble"
        >{{ x.words }}</Notice
      >

      <Card
        v-if="isOwner && state.fork"
        class="p-4 sm:p-6 space-y-4"
        data-test="device-fork"
      >
        <h2 class="font-semibold text-lg">{{ t('device.fork') }}</h2>
        <p>{{ t('device.fork.help') }}</p>
        <div
          v-for="(b, i) in state.fork.branches"
          :key="b.first"
          class="space-y-1"
          data-test="fork-branch"
        >
          <h3 class="font-medium">{{ t('device.fork.way', { n: i + 1 }) }}</h3>
          <ul class="list-disc pl-5 text-sm">
            <li v-for="x in b.steps" :key="x.name" class="break-words">
              {{
                x.action
                  ? approverActionWords(x.action, null, t)
                  : t('device.fork.added', { device: x.deviceName ?? '' })
              }}
              <span class="id">{{ x.name }}</span>
              <template v-if="x.at"> · {{ when(x.at) }}</template>
            </li>
          </ul>
          <Button
            v-if="settler"
            size="sm"
            variant="outline"
            :disabled="Boolean(running)"
            data-test="fork-keep"
            @click="
              start('device.fork.keep', {
                kind: 'settle',
                by: settler,
                kept: b.first,
              })
            "
            >{{ t('device.fork.keepThis', { n: i + 1 }) }}</Button
          >
        </div>
        <p v-if="!settler">{{ t('device.fork.nobody') }}</p>
      </Card>

      <Card
        v-if="isOwner && state.onlyInCopy?.canGoBack"
        class="p-4 sm:p-6 space-y-3"
        data-test="device-copy"
      >
        <h2 class="font-semibold text-lg">{{ t('device.putBack') }}</h2>
        <p>{{ t('device.putBack.help') }}</p>
        <Alert v-if="putBackError" tone="error" data-test="put-back-error">{{
          putBackError
        }}</Alert>
        <Button
          variant="outline"
          :disabled="Boolean(running)"
          data-test="device-put-back"
          @click="putBack"
          >{{ t('device.putBack') }}</Button
        >
      </Card>

      <Card class="p-4 sm:p-6 space-y-2" data-test="device-requests">
        <h2 class="font-semibold text-lg">{{ t('device.requests') }}</h2>
        <p v-if="requests.data.value !== null">
          {{
            requests.data.value
              ? tn('count.request', requests.data.value)
              : t('device.requests.none')
          }}
        </p>
        <Button
          :to="{ name: 'list' }"
          :variant="requests.data.value ? 'primary' : 'outline'"
          :size="requests.data.value ? 'default' : 'sm'"
          data-test="device-open-requests"
          >{{ t('device.requests.open') }}</Button
        >
      </Card>

      <PasskeySteps
        v-if="running"
        :key="running.title"
        :title="running.title"
        :begin="running.begin"
        @done="
          deviceName = '';
          done(t('device.done'));
        "
        @close="done('')"
      />

      <Card
        v-for="w in state.waiting"
        :key="w.ceremony"
        class="p-4 sm:p-6 space-y-2"
        data-test="device-waiting"
      >
        <h2 class="font-semibold text-lg">{{ t('device.waiting') }}</h2>
        <p>
          {{
            t('device.waiting.who', {
              name: w.approverId,
              device: w.deviceName,
            })
          }}
        </p>
        <p class="tnum text-2xl font-semibold" data-test="device-check">
          {{ w.check }}
        </p>
        <p class="text-sm">{{ t('device.waiting.check') }}</p>
        <p v-if="w.backupEligible" class="text-sm">
          {{ t('device.passkey.copies') }}
        </p>
        <Button
          v-if="by"
          :disabled="Boolean(running)"
          data-test="device-let-in"
          @click="letIn(w)"
          >{{ t('device.waiting.letIn', { name: w.approverId }) }}</Button
        >
      </Card>

      <Card
        v-if="state.registered || changes.length"
        data-test="device-changes"
      >
        <div class="p-4 sm:p-6 space-y-3">
          <h2 class="font-semibold text-lg">{{ t('device.changes') }}</h2>
          <p v-if="!changes.length">{{ t('device.changes.none') }}</p>
          <Button
            size="sm"
            variant="outline"
            :loading="page.loading.value"
            data-test="device-again"
            @click="lookAgain"
            >{{ t('device.changes.again') }}</Button
          >
        </div>
        <ul
          v-if="changes.length"
          class="divide-y divide-border border-t border-border"
        >
          <WaitingChange
            v-for="c in changes"
            :key="c.change"
            :change="c"
            :by="by"
            :mine="c.proposedBy === state.who.approverCredential"
            @hold="hold(c, $event)"
            @done="
              hold(c, false);
              done($event);
            "
          />
        </ul>
      </Card>

      <Card class="p-4 sm:p-6 space-y-4" data-test="device-passkeys">
        <h2 class="font-semibold text-lg">{{ t('device.passkeys') }}</h2>
        <PasskeyList :passkeys="state.passkeys">
          <template #action="{ passkey: p }">
            <Button
              v-if="isOwner && by && !p.revokedAt"
              :id="`revoke-${p.name}`"
              size="sm"
              variant="outline"
              :disabled="Boolean(running)"
              data-test="passkey-revoke"
              @click="
                start('device.revoke', { kind: 'revoke', by, revoked: p.name })
              "
              >{{ t('device.revoke') }}</Button
            >
          </template>
        </PasskeyList>

        <p v-if="isOwner && by" class="text-sm" data-test="revoke-help">
          {{
            t(
              state.passkeysInBooks
                ? 'device.revoke.hereOnly'
                : 'device.revoke.help'
            )
          }}
        </p>

        <div v-if="mine.length > 1" class="space-y-1">
          <Label for="device-by">{{ t('device.which') }}</Label>
          <Select
            id="device-by"
            :model-value="by"
            data-test="device-by"
            @update:model-value="chosen = $event"
          >
            <option v-for="p in mine" :key="p.name" :value="p.name">
              {{ p.deviceName }} ({{ p.name }})
            </option>
          </Select>
        </div>

        <Notice
          v-if="state.passkeysInBooks"
          level="attention"
          :title="t('device.inBooks.title')"
          data-test="device-in-books"
          >{{ t('device.inBooks') }}</Notice
        >
        <template v-else-if="!state.damaged && !running">
          <Notice
            v-if="isOwner && !state.registered"
            level="attention"
            :title="t('device.first.title')"
            data-test="device-first-note"
          >
            <ul class="list-disc space-y-2 pl-4">
              <li>{{ t('device.first.had') }}</li>
              <li>{{ t('device.first.machine') }}</li>
            </ul>
          </Notice>
          <p v-if="!isOwner && !state.registered">
            {{ t('device.first.owner') }}
          </p>
          <template v-else>
            <div class="space-y-1">
              <Label for="device-name">{{ t('device.name') }}</Label>
              <Input
                id="device-name"
                v-model="deviceName"
                type="text"
                maxlength="60"
                autocomplete="off"
                :aria-invalid="Boolean(tried) && !deviceName.trim()"
                data-test="device-name"
              />
              <FieldError
                v-if="tried && !deviceName.trim()"
                field="deviceName"
                >{{ t('device.name.needed') }}</FieldError
              >
            </div>
            <Button
              v-if="!state.registered"
              data-test="device-add-first"
              @click="add('first')"
              >{{ t('device.add.first') }}</Button
            >
            <details v-if="!state.registered" data-test="device-first-more">
              <summary>{{ t('device.first.more') }}</summary>
              <ul class="list-disc space-y-2 pl-4 pt-3 text-sm">
                <li>{{ t('device.first.check') }}</li>
                <li>{{ t('device.first.machineWhy') }}</li>
                <li>{{ t('device.first.limit') }}</li>
                <li>{{ t('device.first.restart') }}</li>
              </ul>
            </details>
            <template v-else>
              <Button data-test="device-add" @click="add('add')">{{
                t('device.add.add')
              }}</Button>
              <details v-if="isOwner" data-test="device-recover">
                <summary>{{ t('device.lost') }}</summary>
                <div class="space-y-3 pt-3">
                  <div class="space-y-1">
                    <Label for="device-code">{{ t('device.code') }}</Label>
                    <Input
                      id="device-code"
                      v-model="code"
                      class="id"
                      type="text"
                      autocomplete="off"
                      spellcheck="false"
                      :aria-invalid="tried === 'recover' && !code.trim()"
                      aria-describedby="device-code-help"
                      data-test="device-code"
                    />
                    <RecoveryCodeHelp id="device-code-help" />
                  </div>
                  <Button
                    variant="outline"
                    data-test="device-add-recover"
                    @click="add('recover')"
                    >{{ t('device.add.recover') }}</Button
                  >
                </div>
              </details>
              <Button
                v-if="isOwner && by"
                id="device-new-code"
                variant="outline"
                data-test="device-new-code"
                @click="start('device.newCode', { kind: 'code', by })"
                >{{ t('device.newCode') }}</Button
              >
              <details v-if="isOwner && by" data-test="device-chain">
                <summary>{{ t('device.chain') }}</summary>
                <div class="space-y-3 pt-3">
                  <p class="text-sm">{{ t('device.chain.help') }}</p>
                  <Button
                    variant="outline"
                    data-test="device-add-chain"
                    @click="add('chain')"
                    >{{ t('device.add.chain') }}</Button
                  >
                </div>
              </details>
            </template>
          </template>
        </template>
      </Card>
    </template>
  </main>
</template>
