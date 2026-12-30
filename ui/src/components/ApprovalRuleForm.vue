<script setup lang="ts">
/**
 * Issue 359: one approval rule, written or changed (pages/ApprovalRules.vue):
 * which documents, above what amount, who approves, and whether a party's
 * documents are added up. What the rule doesn't cover, or counts twice, is
 * said here already. Nothing is saved: the page has the rule then.
 */
import { computed, reactive, ref } from 'vue';
import type { MayBeNamed } from '../../../agent-tools/ruleViewTypes';
import {
  emptyForm,
  everything,
  formIssues,
  formOf,
  kindChoices,
  kindName,
  ORDER,
  peopleChoices,
  ruleNotes,
  ruleOf,
  TOGETHER_MAX,
} from '../lib/approvalRules';
import type { RuleToSave } from '../lib/approvalRules';
import { focusAfter } from '../lib/focusHeading';
import { amt, decimalsFor } from '../lib/format';
import { t } from '../lib/session';
import { typedValue } from '../lib/typedNumber';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** Null: a new one. */
  rule: RuleToSave | null;
  mayBeNamed: MayBeNamed[];
  nameOf: (id: string) => string;
  currency: string;
  hasTill: boolean;
}>();
const emit = defineEmits<{
  (e: 'done', rule: RuleToSave): void;
  (e: 'cancel'): void;
}>();

const form = reactive(props.rule ? formOf(props.rule) : emptyForm());
const people = peopleChoices(props.mayBeNamed, form.approvers, props.nameOf);
const decimals = decimalsFor(props.currency);
const tried = ref(false);
const issues = computed(() => (tried.value ? formIssues(form, decimals) : {}));
const notes = computed(() => ruleNotes(ruleOf(form, decimals), props.hasTill));
/** "50,000,000 VND" as it is typed, so that a zero too many is seen. */
const typed = computed(() =>
  !formIssues({ ...form, limit: 'above' }, decimals).above
    ? `${amt(typedValue(form.above, decimals), props.currency)} ${props.currency}`
    : ''
);
const isAll = (action: 'submit' | 'cancel') =>
  form.kinds.includes(everything(action));

const FIRST = {
  kinds: '#rule-kind-0',
  above: '#rule-above',
  approvers: '#rule-person-0',
  days: '#rule-days',
} as const;
function done() {
  tried.value = true;
  const first = (Object.keys(FIRST) as (keyof typeof FIRST)[]).find(
    (k) => issues.value[k]
  );
  if (first) void focusAfter(FIRST[first]);
  else emit('done', ruleOf(form, decimals));
}
</script>

<template>
  <form
    class="space-y-5"
    novalidate
    data-test="rule-form"
    @submit.prevent="done"
  >
    <fieldset class="min-w-0 space-y-3" data-field="kinds">
      <legend class="font-semibold">{{ t('rules.form.kinds') }}</legend>
      <div class="grid gap-4 sm:grid-cols-2">
        <div
          v-for="(action, a) in ['submit', 'cancel'] as const"
          :key="action"
          class="space-y-2"
          role="group"
          :aria-labelledby="`rule-${action}`"
        >
          <p :id="`rule-${action}`" class="text-sm text-text-muted">
            {{ t(`rules.form.${action}`) }}
          </p>
          <label
            v-for="(code, i) in [everything(action), ...kindChoices(action)]"
            :key="code"
            class="flex items-start gap-2 text-sm"
          >
            <input
              :id="a === 0 && i === 0 ? 'rule-kind-0' : undefined"
              v-model="form.kinds"
              type="checkbox"
              class="mt-1"
              :value="code"
              :disabled="i > 0 && isAll(action)"
              data-test="rule-kind"
            />
            <span>{{ kindName(t, code) }}</span>
          </label>
          <label
            v-if="action === 'submit'"
            class="flex items-start gap-2 text-sm"
          >
            <input
              v-model="form.kinds"
              type="checkbox"
              class="mt-1"
              :value="ORDER"
              data-test="rule-kind"
            />
            <span>{{ t('rules.form.order') }}</span>
          </label>
          <p
            v-if="action === 'submit'"
            class="text-sm text-text-muted"
            data-test="rule-kind-notes"
          >
            {{ t('rules.form.notesToo') }}
          </p>
        </div>
      </div>
      <FieldError v-if="issues.kinds" field="kinds">{{
        t(issues.kinds.key)
      }}</FieldError>
    </fieldset>

    <fieldset class="min-w-0 space-y-2" data-field="above">
      <legend class="font-semibold">{{ t('rules.form.amount') }}</legend>
      <label class="radio">
        <input
          v-model="form.limit"
          type="radio"
          value="above"
          data-test="rule-limit-above"
        />
        {{ t('rules.form.above') }}
      </label>
      <div v-if="form.limit === 'above'" class="space-y-1 pl-6">
        <Label for="rule-above">{{
          t('rules.form.aboveLabel', { currency })
        }}</Label>
        <Input
          id="rule-above"
          v-model="form.above"
          class="max-w-xs"
          inputmode="decimal"
          autocomplete="off"
          :aria-invalid="!!issues.above"
          data-test="rule-above"
        />
        <HelpText aria-live="polite" data-test="rule-above-typed">{{
          typed || t('rules.form.aboveHelp')
        }}</HelpText>
        <FieldError v-if="issues.above" field="above">{{
          t(issues.above.key, issues.above.params)
        }}</FieldError>
        <!-- Issue 378: whose documents give the books' rate. -->
        <HelpText data-test="rule-foreign">{{
          t('rules.form.foreign')
        }}</HelpText>
      </div>
      <label class="radio">
        <input
          v-model="form.limit"
          type="radio"
          value="any"
          data-test="rule-limit-any"
        />
        {{ t('rules.amount.any') }}
      </label>
    </fieldset>

    <fieldset
      v-if="form.limit === 'above'"
      class="min-w-0 space-y-2"
      data-field="days"
    >
      <legend class="font-semibold">{{ t('rules.form.sum') }}</legend>
      <label class="radio">
        <input
          v-model="form.sum"
          type="radio"
          value="days"
          data-test="rule-sum-days"
        />
        {{ t('rules.form.sumDays') }}
      </label>
      <div v-if="form.sum === 'days'" class="space-y-1 pl-6">
        <Label for="rule-days">{{ t('rules.form.days') }}</Label>
        <Input
          id="rule-days"
          v-model="form.days"
          class="max-w-xs"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="!!issues.days"
          data-test="rule-days"
        />
        <HelpText>{{ t('rules.form.daysHelp') }}</HelpText>
        <FieldError v-if="issues.days" field="days">{{
          t(issues.days.key, { max: TOGETHER_MAX })
        }}</FieldError>
      </div>
      <label class="radio">
        <input
          v-model="form.sum"
          type="radio"
          value="each"
          data-test="rule-sum-each"
        />
        {{ t('rules.togetherNot') }}
      </label>
    </fieldset>

    <fieldset class="min-w-0 space-y-2" data-field="approvers">
      <legend class="font-semibold">{{ t('rules.form.who') }}</legend>
      <HelpText>{{ t('rules.form.whoHelp') }}</HelpText>
      <div v-for="(p, i) in people" :key="p.id">
        <label class="flex items-start gap-2 text-sm">
          <input
            :id="`rule-person-${i}`"
            v-model="form.approvers"
            type="checkbox"
            class="mt-1"
            :value="p.id"
            :disabled="!!p.not && !form.approvers.includes(p.id)"
            :aria-describedby="p.not ? `rule-person-${i}-not` : undefined"
            data-test="rule-person"
          />
          <span class="min-w-0 break-words"
            >{{ p.name }}
            <span v-if="p.id !== 'owner'" class="id text-xs text-text-muted">{{
              p.id
            }}</span></span
          >
        </label>
        <HelpText
          v-if="p.not"
          :id="`rule-person-${i}-not`"
          class="pl-6"
          data-test="rule-person-not"
          >{{ t(`rules.person.${p.not}`) }}</HelpText
        >
      </div>
      <p class="text-sm">
        <router-link :to="{ name: 'credentials' }" class="link">{{
          t('rules.form.signIns')
        }}</router-link>
      </p>
      <FieldError v-if="issues.approvers" field="approvers">{{
        t(issues.approvers.key)
      }}</FieldError>
    </fieldset>

    <!-- Issue 360: on the approver's own device. -->
    <fieldset class="min-w-0 space-y-2" data-field="passkey">
      <legend class="font-semibold">{{ t('rules.form.how') }}</legend>
      <label class="flex items-start gap-2 text-sm">
        <input
          v-model="form.passkey"
          type="checkbox"
          class="mt-1"
          data-test="rule-passkey"
        />
        <span>{{ t('rules.passkey') }}</span>
      </label>
      <label v-if="form.passkey" class="flex items-start gap-2 pl-6 text-sm">
        <input
          v-model="form.deviceBound"
          type="checkbox"
          class="mt-1"
          aria-describedby="rule-device-bound-help"
          data-test="rule-device-bound"
        />
        <span>{{ t('rules.deviceBound') }}</span>
      </label>
      <HelpText
        v-if="form.passkey"
        id="rule-device-bound-help"
        class="pl-6"
        >{{ t('rules.form.deviceBoundHelp') }}</HelpText
      >
    </fieldset>

    <div v-if="notes.length" class="space-y-1" data-test="rule-notes">
      <Notice v-for="n in notes" :key="n" level="note" :data-note="n">{{
        t(`rules.note.${n}`)
      }}</Notice>
    </div>

    <div class="flex flex-wrap gap-2">
      <Button type="submit" variant="outline" data-test="rule-done">{{
        t(rule ? 'rules.form.change' : 'rules.form.add')
      }}</Button>
      <Button
        type="button"
        variant="ghost"
        data-test="rule-cancel"
        @click="emit('cancel')"
        >{{ t('decide.cancel') }}</Button
      >
    </div>
  </form>
</template>
