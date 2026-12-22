<script setup lang="ts">
/**
 * Issue 265 (task co1 round 2 step 2): "this entry was the year's
 * distribution". An accountant's amounts are posted as an ordinary journal
 * entry, which Pacioli can't know for the year's distribution; the owner
 * says which one it was, with a reason, so that no other is drafted or
 * posted and members aren't credited twice. They can take it back. Nothing
 * is posted. A viewer reads what was recorded.
 */
import { computed, nextTick, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { coopRefusal } from '../lib/coopRefusal';
import { amt, day, num } from '../lib/format';
import type { IncomeDistributionPageView } from '../lib/incomeDistribution';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  page: Pick<
    IncomeDistributionPageView,
    'fiscalYear' | 'entries' | 'candidates' | 'currency'
  >;
  owner: boolean;
  /** What was just saved: the page holds it, as its reload redraws this. */
  notice?: string;
}>();
const emit = defineEmits<{ (e: 'saved', words: string): void }>();

const named = computed(() => props.page.entries.find((e) => e.named) ?? null);
const posted = computed(() =>
  props.page.entries.some((e) => e.status === 'posted')
);

/** The entry, its day and amount, the accounts it credits, and how late. */
const optionWords = (c: IncomeDistributionPageView['candidates'][number]) =>
  t(c.late ? 'dist.named.optionLate' : 'dist.named.option', {
    entry: c.entry,
    date: day(c.date),
    amount: amt(c.amount, props.page.currency),
    to: c.to.join(', '),
  });

/** The form that is open: naming an entry, or taking one back. */
const open = ref<'name' | 'withdraw' | null>(null);
const entry = ref('');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref<{ text: string; en: boolean } | null>(null);

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function start(what: 'name' | 'withdraw') {
  open.value = what;
  // Never chosen for them: another entry can look the same.
  entry.value = '';
  reason.value = '';
  tried.value = false;
  error.value = null;
  await focus(what === 'name' ? 'dist-named-entry' : 'dist-named-reason');
}
async function cancel() {
  const id =
    open.value === 'withdraw' ? 'dist-named-withdraw' : 'dist-named-name';
  open.value = null;
  await focus(id);
}
async function save() {
  tried.value = true;
  error.value = null;
  if (open.value === 'name' && !entry.value) return focus('dist-named-entry');
  if (!reason.value.trim()) return focus('dist-named-reason');
  const year = props.page.fiscalYear;
  const was = named.value;
  sending.value = true;
  let words = '';
  try {
    const act = ownerAct(session.name, reason.value);
    if (open.value === 'name') {
      await api.setApprovalSettings(token(), {
        distributionEntry: { fiscalYear: year, entry: entry.value },
        ...act,
      });
      words = t('dist.named.saved', { entry: entry.value, year });
    } else if (was?.named) {
      await api.setApprovalSettings(token(), {
        withdrawDistributionEntry: { change: was.named.change },
        ...act,
      });
      words = t('dist.named.withdrawn', { entry: was.name, year });
    }
    open.value = null;
    emit('saved', words);
  } catch (e) {
    error.value = coopRefusal(e, t, { day, num }) ?? {
      text: handleError(e),
      en: false,
    };
    await focus('dist-named-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div
    v-if="named || notice || (owner && !posted)"
    class="space-y-3"
    data-test="dist-named"
  >
    <Alert
      v-if="notice"
      id="dist-named-notice"
      tone="ok"
      tabindex="-1"
      data-test="dist-named-notice"
      >{{ notice }}</Alert
    >
    <p
      v-if="named?.named"
      class="text-sm wrap-anywhere"
      data-test="dist-named-who"
    >
      {{
        t('dist.named.who', { by: named.named.by, reason: named.named.reason })
      }}
    </p>
    <p v-else-if="owner && !posted" class="text-sm" data-test="dist-entry-own">
      {{ t('dist.check.own') }}
      <template v-if="!page.candidates.length">{{
        t('dist.named.none')
      }}</template>
    </p>

    <template v-if="owner">
      <Button
        v-if="!open && named"
        id="dist-named-withdraw"
        variant="outline"
        data-test="dist-named-withdraw"
        @click="start('withdraw')"
        >{{ t('dist.named.withdraw') }}</Button
      >
      <Button
        v-else-if="!open && !posted && page.candidates.length"
        id="dist-named-name"
        variant="outline"
        data-test="dist-named-name"
        @click="start('name')"
        >{{ t('dist.named.name') }}</Button
      >
      <form
        v-if="open"
        class="max-w-md space-y-3"
        data-test="dist-named-form"
        @submit.prevent="save"
      >
        <div v-if="open === 'name'" class="space-y-1">
          <Label for="dist-named-entry">{{ t('dist.named.entry') }}</Label>
          <Select
            id="dist-named-entry"
            v-model="entry"
            :aria-invalid="tried && !entry ? true : undefined"
            aria-describedby="dist-named-several"
            data-test="dist-named-entry"
          >
            <option value="">{{ t('dist.named.choose') }}</option>
            <option
              v-for="c in page.candidates"
              :key="c.entry"
              :value="c.entry"
            >
              {{ optionWords(c) }}
            </option>
          </Select>
          <p
            id="dist-named-several"
            class="text-sm text-text-muted"
            data-test="dist-named-several"
          >
            {{ t('dist.named.several') }}
          </p>
          <FieldError v-if="tried && !entry" field="distNamedEntry">{{
            t('dist.named.entryMissing')
          }}</FieldError>
        </div>
        <p v-else class="text-sm">
          {{ t('dist.named.withdrawWhat', { year: page.fiscalYear }) }}
        </p>
        <div class="space-y-1">
          <Label for="dist-named-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="dist-named-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && !reason.trim() ? true : undefined"
            data-test="dist-named-reason"
          />
          <FieldError v-if="tried && !reason.trim()" field="distNamedReason">{{
            t('decide.needReason')
          }}</FieldError>
        </div>
        <Alert
          v-if="error"
          id="dist-named-error"
          tone="error"
          tabindex="-1"
          :lang="error.en ? 'en' : undefined"
          data-test="dist-named-error"
          >{{ error.text }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="dist-named-save"
            >{{
              t(open === 'name' ? 'dist.named.save' : 'dist.named.withdraw')
            }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="dist-named-cancel"
            @click="cancel"
            >{{ t('sCorp.form.cancel') }}</Button
          >
        </div>
      </form>
    </template>
  </div>
</template>
