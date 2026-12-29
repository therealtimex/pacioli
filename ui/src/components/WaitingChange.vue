<script setup lang="ts">
/**
 * Issue 360: one change that waits for this person's passkey. What it does is
 * read from the server when they open it, in its own words and figures, and
 * that is what the passkey signs. They are told to refuse what they didn't
 * ask for: whoever has their key can ask in their name.
 */
import { computed, ref } from 'vue';
import type { DeviceState } from '../../../agent-tools/passkeyViewTypes';
import type { RuleToSave } from '../lib/approvalRules';
import { bare, OWNER } from '../lib/approvalRules';
import { ownerAct } from '../lib/companies';
import { rememberUsed, type ChangeToSign } from '../lib/device';
import { when } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { actInWords, waitingWhat } from '../lib/waitingWords';
import { signOnDevice } from '../lib/webauthn';
import ApprovalRuleWords from './ApprovalRuleWords.vue';
import AskPersonShown from './AskPersonShown.vue';
import LapseDocuments from './LapseDocuments.vue';
import RecoveryCodeHelp from './RecoveryCodeHelp.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  change: DeviceState['changes'][number];
  /** Which passkey signs; '' if the person has none here. */
  by: string;
  /** The owner sees others' changes too, and can only discard those. */
  mine: boolean;
}>();
const emit = defineEmits<{
  (e: 'done', words: string): void;
  /** Whether this one has to stay on the page, whatever the list says now. */
  (e: 'hold', on: boolean): void;
}>();

const shown = ref<ChangeToSign | null>(null);
const code = ref('');
const codeAsked = ref(false);
const busy = ref(false);
const error = ref('');

async function run(act: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await act();
  } catch (err) {
    const { reason } = ((err as { details?: unknown }).details ?? {}) as {
      reason?: unknown;
    };
    if (reason === 'NOT_A_CODE' || reason === 'OTHER_CODE') {
      // Asked for once before it was typed: that is no mistake of theirs.
      error.value = codeAsked.value ? handleError(err) : '';
      codeAsked.value = true;
    } else {
      shown.value = null;
      error.value = handleError(err);
    }
  } finally {
    busy.value = false;
  }
}
const look = () =>
  run(async () => {
    const answer = await api.startChange(token(), props.change.change, {
      by: props.by,
      ...(codeAsked.value ? { typed: code.value } : {}),
    });
    if (!('ceremony' in answer)) {
      emit('done', t('device.change.nothing'));
      return;
    }
    await readNames(answer.statement);
    shown.value = answer;
  });
const confirm = () =>
  run(async () => {
    const { ceremony, options } = shown.value!;
    // Once confirmed it no longer waits, and only this answer has the token.
    emit('hold', true);
    try {
      const result = await api.confirmChange(
        token(),
        ceremony,
        await signOnDevice(options)
      );
      rememberUsed(props.by);
      isPassphrase.value = !!result.passphrase;
      newFor.value = shown.value?.user ?? null;
      newToken.value = result.passphrase ?? result.token ?? '';
    } catch (err) {
      emit('hold', false);
      throw err;
    }
    if (!newToken.value) emit('done', t('device.change.done'));
  });
/** A new sign-in's token: only this answer has it. */
const newToken = ref('');
/** Issue 414: a user's temporary passphrase instead. */
const isPassphrase = ref(false);
/** Issue 414: whose it is, as the device showed before it signed. */
const newFor = ref<ChangeToSign['user']>(null);
/** Issue 414: the route names a sign-in by its number only. */
const passphraseOf = computed(() =>
  /^POST \/api\/users\/([^/]+)\/passphrase$/.exec(props.change.route)?.[1]
);
const discard = () =>
  run(async () => {
    await api.discardChanges(token(), {
      ...ownerAct(session.name, t('device.change.discardReason')),
      changes: [props.change.change],
    });
    emit('done', t('device.change.discarded'));
  });

const plain = (v: unknown) =>
  v === null || v === undefined
    ? '–'
    : typeof v === 'object'
    ? JSON.stringify(v, null, 1)
    : String(v);
const linesOf = (values: unknown, without: string[] = []) =>
  Object.entries((values ?? {}) as Record<string, unknown>)
    .filter(([k]) => !without.includes(k))
    .map(([k, v]) => [k, plain(v)]);
const acts = computed(() =>
  (shown.value?.statement.does ?? []).map(({ action, detail }) => {
    const said = actInWords(action, detail, {
      ...{ t, lang: session.lang },
      currency: session.company?.currency ?? '',
    });
    return {
      ...said,
      // An audit record's action has no words: what the change is about.
      words: said.words === action ? waitingWhat(props.change, t) : said.words,
      lines: linesOf(detail),
    };
  })
);
/** Nothing is recorded for it, or it wasn't tried: what was asked for. */
const asked = computed(() => {
  const s = shown.value?.statement;
  return s && s.does !== undefined && !s.does?.length
    ? linesOf(s.new, ['approverId', 'approverKind', 'reason', 'lapses'])
    : [];
});
/** Issue 414 U3.2b (339177b3's I): what lapses with it, as the device signs. */
const lapsing = computed(() => {
  const s = shown.value?.statement;
  const named = (s?.new as { lapses?: unknown } | undefined)?.lapses;
  return Array.isArray(named) ? named.map(String) : null;
});
/** 339177b3's V: by their documents, as the device's answer names them. */
const lapsingDocuments = computed(() => shown.value?.documents);
/** A version of the rules, which the passkey signs itself. */
const rules = computed(() => {
  const s = shown.value?.statement;
  if (!s || s.does !== undefined) return null;
  return {
    now: (s.old ?? []) as RuleToSave[],
    then: (s.new ?? []) as RuleToSave[],
  };
});
const names = ref(new Map<string, string>());
/** Whom the rules name. Without the names, their ids are signed anyway. */
async function readNames({ does, old, new: next }: ChangeToSign['statement']) {
  if (does !== undefined) return;
  const all = [...((old ?? []) as RuleToSave[]), ...(next as RuleToSave[])];
  if (all.every((r) => r.approvers.every((a) => a === OWNER))) return;
  const { credentials } = await api
    .credentials(token())
    .catch(() => ({ credentials: [] }));
  names.value = new Map(credentials.map((c) => [c.id, c.fullName]));
}
const nameOf = (id: string) => {
  if (id === OWNER) return t('rules.owner');
  const name = names.value.get(id);
  return name ? `${name} (${id})` : id;
};
</script>

<template>
  <li class="space-y-3 p-4" data-test="waiting-change">
    <div>
      <p class="font-medium break-words">
        {{ waitingWhat(change, t) }}
        <span class="id">{{ change.change }}</span>
      </p>
      <p class="text-sm text-text-muted">
        {{ t('device.change.asked', { at: when(change.proposedAt) }) }}
        {{ t('device.change.ends', { at: when(change.expiresAt) }) }}
      </p>
      <p class="text-sm whitespace-pre-wrap break-words">
        {{ t('device.change.reason', { reason: change.reason }) }}
      </p>
    </div>
    <template v-if="newToken">
      <Alert tone="ok">{{
        t(isPassphrase ? 'device.change.passphrase' : 'device.change.token')
      }}</Alert>
      <p
        v-if="isPassphrase && newFor"
        class="font-medium break-words"
        data-test="new-token-for"
      >
        {{ t('device.change.passphraseFor', newFor) }}
      </p>
      <p class="id break-all" data-test="new-token">{{ newToken }}</p>
      <Button
        size="sm"
        data-test="token-saved"
        @click="emit('done', t('device.change.done'))"
        >{{ t('device.change.tokenSaved') }}</Button
      >
    </template>
    <template v-else>
      <div v-if="shown" class="space-y-3" data-test="change-shown">
        <p
          v-if="passphraseOf"
          class="font-medium break-words"
          data-test="change-whose"
        >
          {{
            shown.user
              ? t('device.change.whose', shown.user)
              : t('device.change.whoseNone', { id: passphraseOf })
          }}
        </p>
        <p class="font-medium">{{ t('device.change.does') }}</p>
        <template v-if="rules">
          <div class="space-y-2" data-test="change-rules">
            <p v-if="!rules.then.length">{{ t('device.change.noRules') }}</p>
            <ApprovalRuleWords
              v-for="(r, i) in rules.then"
              :key="i"
              :rule="bare(r)"
              :number="i + 1"
              :name-of="nameOf"
              :currency="session.company?.currency ?? ''"
            />
          </div>
          <details>
            <summary>{{ t('device.change.rulesNow') }}</summary>
            <div class="space-y-2 pt-2" data-test="change-rules-now">
              <p v-if="!rules.now.length">{{ t('device.change.noRules') }}</p>
              <ApprovalRuleWords
                v-for="(r, i) in rules.now"
                :key="i"
                :rule="bare(r)"
                :number="i + 1"
                :name-of="nameOf"
                :currency="session.company?.currency ?? ''"
              />
            </div>
          </details>
        </template>
        <p v-else-if="!shown.statement.does">
          {{ t('device.change.notTried') }}
        </p>
        <p v-else-if="!acts.length">
          {{ t('device.change.recordsNothing') }}
        </p>
        <!-- Issue 310: what is signed has only the end of the address. -->
        <AskPersonShown v-if="shown.person" :person="shown.person" />
        <div v-for="(act, i) in acts" :key="i" class="space-y-1">
          <p class="break-words">{{ act.words }}</p>
          <details v-if="act.lines.length" :open="!act.all">
            <summary class="text-sm">{{ t('device.change.values') }}</summary>
            <p
              v-for="[k, v] in act.lines"
              :key="k"
              class="text-sm whitespace-pre-wrap break-words"
            >
              <span class="text-text-muted">{{ k }}:</span> {{ v }}
            </p>
          </details>
        </div>
        <div v-if="asked.length" data-test="change-asked">
          <p
            v-for="[k, v] in asked"
            :key="k"
            class="text-sm whitespace-pre-wrap break-words"
          >
            <span class="text-text-muted">{{ k }}:</span> {{ v }}
          </p>
        </div>
        <div v-if="lapsing" class="space-y-1" data-test="change-lapses">
          <p class="text-sm font-semibold break-words">
            {{
              lapsing.length
                ? t('device.change.lapses')
                : t('device.change.lapsesNone')
            }}
          </p>
          <LapseDocuments :ids="lapsing" :documents="lapsingDocuments" />
        </div>
        <Alert tone="warn" data-test="change-not-yours">{{
          t('device.change.notAsked')
        }}</Alert>
      </div>
      <div v-if="codeAsked && !shown" class="space-y-1">
        <Label :for="`code-${change.change}`">{{
          t('device.change.code')
        }}</Label>
        <Input
          :id="`code-${change.change}`"
          v-model="code"
          class="id"
          type="text"
          autocomplete="off"
          spellcheck="false"
          :aria-describedby="`code-help-${change.change}`"
          data-test="change-code"
        />
        <RecoveryCodeHelp :id="`code-help-${change.change}`" />
      </div>
      <Alert v-if="error" tone="error" data-test="change-error">{{
        error
      }}</Alert>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="mine && by && shown"
          size="sm"
          :loading="busy"
          data-test="change-confirm"
          @click="confirm"
          >{{ t('device.change.confirm') }}</Button
        >
        <Button
          v-else-if="mine && by"
          size="sm"
          :loading="busy"
          data-test="change-look"
          @click="look"
          >{{ t('device.change.look') }}</Button
        >
        <Button
          size="sm"
          variant="outline"
          :disabled="busy"
          data-test="change-discard"
          @click="discard"
          >{{ t('device.change.discard') }}</Button
        >
      </div>
    </template>
  </li>
</template>
