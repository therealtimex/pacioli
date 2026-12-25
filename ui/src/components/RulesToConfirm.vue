<script setup lang="ts">
/**
 * Issue 359: Pacioli can't trust the company's approval rules, so nothing is
 * approved or posted until the owner says which ones apply. Why, the versions
 * the owner can choose, side by side, each with its number, its date and
 * whether today's key signed it; whose sign-ins the choice ends; a reason.
 */
import { computed, ref } from 'vue';
import type {
  NamedPerson,
  RulesToConfirmView,
} from '../../../agent-tools/ruleViewTypes';
import { OWNER } from '../lib/approvalRules';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { isRulesChanged } from '../lib/rulesRefused';
import { api, handleError, token } from '../lib/useApi';
import ApprovalRuleWords from './ApprovalRuleWords.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  toConfirm: RulesToConfirmView;
  ownerName: string | null;
  currency: string;
}>();
const emit = defineEmits<{ (e: 'confirmed'): void; (e: 'changed'): void }>();

/** The index of the offered version, or `none`: no rules at all. */
const choice = ref<number | 'none' | null>(null);
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');

const canChoose = computed(() =>
  ['choose', 'passkey'].includes(props.toConfirm.way)
);
/** This company has passkeys, and this file none: nobody can confirm. */
const newestFile = computed(() => props.toConfirm.way === 'newestFile');
const nameIn = (people: NamedPerson[]) => (id: string) =>
  id === OWNER
    ? t('credentials.draftsFor.owner')
    : people.find((p) => p.id === id)?.name ?? id;
const whyWords = computed(() => {
  const { why, lastRan, missing } = props.toConfirm;
  if (why !== 'older') return t(`rules.confirm.why.${why}`);
  return lastRan
    ? t('rules.confirm.why.olderCopy', {
        version: lastRan.version,
        at: when(lastRan.setAt),
        by: lastRan.setBy,
      })
    : missing
    ? t('rules.confirm.why.olderNamed', { version: missing.version })
    : t('rules.confirm.why.changed');
});

async function send() {
  tried.value = true;
  error.value = '';
  if (choice.value === null) {
    void focusAfter('#rules-choice-0');
    return;
  }
  if (!reason.value.trim()) {
    void focusAfter('#rules-confirm-reason');
    return;
  }
  const v =
    choice.value === 'none' ? null : props.toConfirm.offered[choice.value];
  sending.value = true;
  try {
    await api.confirmApprovalRules(token(), {
      ...ownerAct(session.name, reason.value),
      choice: v ? { version: v.version, hash: v.hash } : { rules: [] },
      seen: props.toConfirm.seen,
    });
    emit('confirmed');
  } catch (err) {
    error.value = handleError(err);
    if (isRulesChanged(err)) emit('changed');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="space-y-4" data-test="rules-to-confirm">
    <Notice
      level="stop"
      :title="
        t(newestFile ? 'rules.confirm.titleNewestFile' : 'rules.confirm.title')
      "
      :data-why="toConfirm.why"
    >
      <p>{{ whyWords }}</p>
      <p v-if="canChoose && toConfirm.file" data-test="rules-confirm-file">
        {{ t(`rules.confirm.file.${toConfirm.file}`) }}
      </p>
      <p>
        {{
          t(
            newestFile
              ? 'rules.confirm.newestFile'
              : toConfirm.way === 'passkeys'
              ? 'rules.confirm.passkeysFirst'
              : !canChoose
              ? 'rules.confirm.update'
              : toConfirm.offered.length
              ? 'rules.confirm.stopped'
              : 'rules.confirm.stoppedNone'
          )
        }}
      </p>
    </Notice>
    <SettingsGroup
      v-if="canChoose"
      id-base="rules-confirm"
      :title="t('rules.confirm.which')"
      :intro="t('rules.confirm.whichHelp')"
    >
      <form class="space-y-4 p-4 sm:p-6" novalidate @submit.prevent="send">
        <fieldset class="grid min-w-0 gap-4 md:grid-cols-2">
          <legend class="sr-only">{{ t('rules.confirm.which') }}</legend>
          <div
            v-for="(v, i) in toConfirm.offered"
            :key="v.hash"
            class="min-w-0 space-y-3 rounded border border-border p-3"
            data-test="rules-offered"
          >
            <label class="flex items-start gap-2 font-medium">
              <input
                :id="`rules-choice-${i}`"
                v-model="choice"
                type="radio"
                class="mt-1"
                name="rules-choice"
                :value="i"
                data-test="rules-choice"
              />
              <span>{{
                t('rules.confirm.version', {
                  version: v.version,
                  at: when(v.setAt),
                })
              }}</span>
            </label>
            <p class="text-sm text-text-muted">
              {{ t(`rules.confirm.from.${v.from}`) }}
              {{
                t(
                  v.checked ? 'rules.confirm.signed' : 'rules.confirm.unsigned',
                  {
                    by: v.setBy,
                  }
                )
              }}
            </p>
            <p v-if="!v.rules.length" class="text-sm">
              {{ t('rules.confirm.noRules') }}
            </p>
            <ApprovalRuleWords
              v-for="(r, n) in v.rules"
              :key="r.id"
              :rule="r"
              :number="n + 1"
              :name-of="nameIn(v.people)"
              :currency="currency"
            />
            <ul v-if="v.people.length" class="space-y-0.5 text-sm">
              <li v-for="p in v.people" :key="p.id" class="break-words">
                {{ t(`rules.signIn.${p.signIn}`, { name: p.name }) }}
              </li>
            </ul>
          </div>
          <div class="rounded border border-border p-3">
            <label class="flex items-start gap-2 font-medium">
              <input
                :id="toConfirm.offered.length ? undefined : 'rules-choice-0'"
                v-model="choice"
                type="radio"
                class="mt-1"
                name="rules-choice"
                value="none"
                data-test="rules-choice-none"
              />
              <span>{{ t('rules.confirm.none') }}</span>
            </label>
            <p class="pt-2 text-sm text-muted-foreground">
              {{ t('rules.confirm.noneHelp') }}
            </p>
          </div>
        </fieldset>
        <FieldError v-if="tried && choice === null" field="choice">{{
          t('rules.confirm.choose')
        }}</FieldError>
        <p v-if="toConfirm.more" class="text-sm">
          {{ t('rules.confirm.more', { count: toConfirm.more }) }}
        </p>
        <Notice
          v-if="toConfirm.endsSignIns.length || toConfirm.lapses"
          level="attention"
          data-test="rules-ends-sign-ins"
          ><template v-if="toConfirm.endsSignIns.length">{{
            t('rules.confirm.ends', {
              names: toConfirm.endsSignIns.map((p) => p.name).join(', '),
            })
          }}</template>
          {{
            toConfirm.lapses ? tn('rules.confirm.lapses', toConfirm.lapses) : ''
          }}</Notice
        >
        <div class="space-y-1">
          <Label for="rules-confirm-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="rules-confirm-reason"
            v-model="reason"
            rows="2"
            :aria-invalid="tried && !reason.trim()"
            data-test="rules-confirm-reason"
          />
          <HelpText>{{
            t('companies.act.reasonHelp', { name: ownerName ?? session.name })
          }}</HelpText>
          <FieldError v-if="tried && !reason.trim()" field="reason">{{
            t('credentials.reasonRequired')
          }}</FieldError>
        </div>
        <Alert v-if="error" tone="error" data-test="rules-confirm-error">{{
          error
        }}</Alert>
        <Button
          type="submit"
          :loading="sending"
          data-test="rules-confirm-send"
          >{{ t('rules.confirm.send') }}</Button
        >
      </form>
    </SettingsGroup>
  </div>
</template>
