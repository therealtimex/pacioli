<script setup lang="ts">
/**
 * issue 105 piece 105-7 (task f105; Product/UX B2, words-105-7 and
 * PRODUCTUX-2 §3): the owner records a month's investment values, from the
 * custodian statement, on the approver surface (POST
 * /api/approvals/settings `investmentValuation`: the owner's only, recorded
 * as an approver action). Recording: a field for each account that held
 * investments with no value yet. Changing (`change`): each valued account,
 * with its value. One account per call, in the order shown; a refusal
 * stops there and says how many were recorded. The field at fault takes
 * focus, its words tied to it.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import {
  amountOf,
  formRows,
  monthOf,
  foundationRefusal,
  refusalWords,
  valuesFormIssue,
} from '../lib/foundation';
import type { ValueInput, ValuesMonth } from '../lib/foundation';
import { session, t } from '../lib/session';
import { ApiError } from '../lib/api';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{ month: ValuesMonth; change?: boolean }>();
const emit = defineEmits<{
  (e: 'saved', n: number): void;
  (e: 'cancel'): void;
}>();

const rows = ref<ValueInput[]>(formRows(props.month, !!props.change));
const title = computed(() =>
  t('foundation.values.formTitle', {
    month: monthOf(props.month.asOf, session.lang),
  })
);
const issue = ref<{
  index: number;
  field: 'value' | 'source';
  words: string;
} | null>(null);
const error = ref('');
const sending = ref(false);
const id = (i: number, what: string) =>
  `foundation-${props.month.asOf}-${i}-${what}`;
const issueId = `foundation-${props.month.asOf}-issue`;
const at = (i: number, f: 'value' | 'source') =>
  !!issue.value && issue.value.index === i && issue.value.field === f;

const focus = (elementId: string) =>
  void nextTick(() => document.getElementById(elementId)?.focus());
onMounted(() => focus(id(0, 'value')));

async function save() {
  error.value = '';
  issue.value = valuesFormIssue(rows.value, t);
  if (issue.value) {
    focus(id(issue.value.index, issue.value.field));
    return;
  }
  sending.value = true;
  let n = 0;
  let index = 0;
  try {
    for (const [i, r] of rows.value.entries()) {
      index = i;
      if (!r.fairValue.trim()) continue;
      await api.setApprovalSettings(token(), {
        investmentValuation: {
          account: r.account,
          asOf: props.month.asOf,
          fairValue: amountOf(r.fairValue) ?? r.fairValue.trim(),
          source: r.source.trim(),
        },
        ...ownerAct(session.name, t('foundation.values.reason')),
      });
      n++;
    }
    emit('saved', n);
  } catch (err) {
    const r = rows.value[index];
    const mapped =
      err instanceof ApiError
        ? refusalWords(err.details as Record<string, unknown>, t, {
            account: r?.account,
            value: r?.fairValue,
          })
        : null;
    if (mapped) {
      issue.value = { index, ...mapped };
      focus(id(index, mapped.field));
    }
    // task set3 P3b (G3 S10e item 3): not a foundation that day, in words.
    const said =
      err instanceof ApiError
        ? foundationRefusal(err.details as Record<string, unknown>, t, {
            date: props.month.asOf,
            lang: session.lang,
          })
        : null;
    const words = mapped ? '' : said ?? handleError(err);
    error.value = n
      ? `${t('foundation.values.partly', { n })} ${mapped?.words ?? words}`
      : words;
    if (n) emit('saved', n);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <Card
    as="form"
    class="p-4 space-y-3"
    novalidate
    :data-test="`foundation-values-form-${month.asOf}`"
    @submit.prevent="save"
    @keydown.esc.prevent="emit('cancel')"
  >
    <h3 class="font-semibold">{{ title }}</h3>
    <div
      v-for="(r, i) in rows"
      :key="r.account"
      class="foundation-values-grid grid gap-2 sm:items-start"
    >
      <!-- task set3 P3b (G3 S10e item 1): an unbroken word wraps in its
           column, not past it, at 390. -->
      <p class="font-medium min-w-0 wrap-anywhere sm:pt-2">{{ r.account }}</p>
      <div class="min-w-0 space-y-2">
        <div class="space-y-1">
          <Label :for="id(i, 'value')">{{
            t('foundation.values.valueAt', { date: month.asOf })
          }}</Label>
          <Input
            :id="id(i, 'value')"
            v-model="r.fairValue"
            inputmode="decimal"
            autocomplete="off"
            :aria-invalid="at(i, 'value') || undefined"
            :aria-describedby="at(i, 'value') ? issueId : undefined"
            data-test="foundation-value"
          />
        </div>
        <div class="space-y-1">
          <Label :for="id(i, 'source')">{{
            t('foundation.values.source')
          }}</Label>
          <Input
            :id="id(i, 'source')"
            v-model="r.source"
            :placeholder="t('foundation.values.sourceExample')"
            autocomplete="off"
            :aria-invalid="at(i, 'source') || undefined"
            :aria-describedby="at(i, 'source') ? issueId : undefined"
            data-test="foundation-source"
          />
        </div>
      </div>
    </div>
    <Alert
      v-if="issue"
      :id="issueId"
      tone="error"
      data-test="foundation-values-issue"
      >{{ issue.words }}</Alert
    >
    <Alert v-if="error" tone="error" data-test="foundation-values-error">{{
      error
    }}</Alert>
    <div class="flex flex-col gap-2 sm:flex-row">
      <Button
        type="submit"
        :loading="sending"
        data-test="foundation-values-save"
        >{{ t('foundation.values.confirm') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        :disabled="sending"
        data-test="foundation-values-cancel"
        @click="emit('cancel')"
        >{{ t('foundation.values.cancel') }}</Button
      >
    </div>
  </Card>
</template>

<style scoped>
.foundation-values-grid {
  grid-template-columns: minmax(0, 1fr);
}
@media (min-width: 640px) {
  .foundation-values-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  }
}
</style>
