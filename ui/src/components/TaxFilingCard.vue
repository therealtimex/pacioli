<script setup lang="ts">
/**
 * issue 235 round 4 (task vn12; Product/UX r4 A–D, S3-2, S3-3): how often
 * the company files VAT (the VAT return page) or GST (the GST F5 page),
 * under the return, as the contractor tax's "How the company declares" is.
 * Everyone who reads the page sees it; the tax calendar dates VAT and GST
 * from it.
 *
 * The owner's only (`taxFilingFrequency` on POST /api/approvals/settings,
 * agent-tools/taxFilingFrequency.ts). One list of stretches, each how
 * often and the month it starts, running until the next one starts: no
 * "until" to get wrong. How often comes first, and the starts offered
 * follow it (lib/taxFiling.ts); a start that no longer fits is cleared,
 * and Save says why. It moves due dates in the calendar, never a figure.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { ownerAct } from '../lib/companies';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ApiError } from '../lib/api';
import { pack } from '../locales';
import {
  lengthsOf,
  plusMonths,
  startsFor,
  stretchState,
  type FilingStretch,
  type TaxFiling,
} from '../lib/taxFiling';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{ value: TaxFiling; owner: boolean }>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const ID = 'tax-filing';
const vat = computed(() => props.value.choice === 'vatFrequency');
const choice = computed(() => props.value.choice ?? 'vatFrequency');

const locale = computed(() => pack(session.lang).locale);
/** A month by name: "July 2026", "tháng 7 năm 2026". */
function monthName(m: string) {
  const [y, mm] = m.split('-').map(Number);
  return new Intl.DateTimeFormat(locale.value, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, mm - 1, 1)));
}
/** How often, in words: monthly, quarterly, a period of n months. */
function often(months: number) {
  if (months === 1) return t('taxFiling.monthly');
  if (vat.value) return t('taxFiling.quarterly');
  return t('taxFiling.periodOf', { n: String(months) });
}
/** A start, by the period it opens (Product/UX r4 D). */
function startName(m: string, months: number) {
  if (months === 1) return monthName(m);
  return t('taxFiling.span', {
    from: monthName(m),
    to: monthName(plusMonths(m, months - 1)),
  });
}

/** Each stretch in words, and where it is at today (S3-3). */
const lines = computed(() =>
  props.value.stretches.map((s, i, all) => {
    const state = stretchState(all, i, props.value.today);
    const next = all[i + 1];
    return {
      key: `${s.from}-${s.months}`,
      words: t('taxFiling.line', { often: often(s.months), month: monthName(s.from) }),
      state,
      to: next ? monthName(plusMonths(next.from, -1)) : '',
    };
  })
);

type Row = { months: string; from: string };
const open = ref(false);
const sending = ref(false);
const notice = ref('');
const error = ref('');
const issue = ref<{ row: number; key: string } | null>(null);
const rows = ref<Row[]>([]);

const stretchOf = (r: Row | undefined): FilingStretch | null =>
  r && r.months && r.from
    ? { from: r.from, months: Number(r.months) as 1 | 3 | 6 }
    : null;
/** The starts row `i` may take, after the row before it. */
function starts(i: number): string[] {
  const r = rows.value[i];
  if (!r?.months) return [];
  return startsFor(
    choice.value,
    Number(r.months),
    props.value.fyEndMonth,
    props.value.today,
    i > 0 ? stretchOf(rows.value[i - 1]) : null
  );
}
// A start that no longer fits how often (or the line before) is cleared
// (S3-2); Save then says which line needs one.
watch(
  rows,
  () => {
    rows.value.forEach((r, i) => {
      if (r.from && !starts(i).includes(r.from)) r.from = '';
    });
  },
  { deep: true }
);

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function start() {
  notice.value = '';
  error.value = '';
  issue.value = null;
  rows.value = props.value.stretches.map((s) => ({
    months: String(s.months),
    from: s.from,
  }));
  if (!rows.value.length) rows.value.push({ months: '', from: '' });
  open.value = true;
  await focus(`${ID}-often-0`);
}
const canAdd = computed(
  () => !rows.value.length || !!stretchOf(rows.value[rows.value.length - 1])
);
async function add() {
  rows.value.push({ months: '', from: '' });
  await focus(`${ID}-often-${rows.value.length - 1}`);
}
async function remove(i: number) {
  rows.value.splice(i, 1);
  issue.value = null;
  await focus(rows.value.length ? `${ID}-often-0` : `${ID}-add`);
}
async function close() {
  open.value = false;
  await focus(`${ID}-change`);
}
async function save() {
  if (sending.value) return;
  error.value = '';
  const missing = rows.value.findIndex((r) => !r.months || !r.from);
  issue.value =
    missing < 0
      ? null
      : {
          row: missing,
          key: rows.value[missing].months
            ? 'taxFiling.r.start'
            : 'taxFiling.r.often',
        };
  if (issue.value) return focus(`${ID}-often-${issue.value.row}`);
  sending.value = true;
  let failed = false;
  try {
    const out = await api.setApprovalSettings(token(), {
      taxFilingFrequency: {
        stretches: rows.value.map((r) => stretchOf(r) as FilingStretch),
      },
      ...ownerAct(session.name, t('taxFiling.reason')),
    });
    const r = out.taxFilingFrequencyRequest;
    notice.value = r?.changed
      ? t('taxFiling.saved', { id: r.actionId ?? '' })
      : t('taxFiling.same');
    open.value = false;
    if (r?.changed) emit('saved');
    await focus(`${ID}-notice`);
  } catch (err) {
    const m = /stretches\[(\d+)\]/.exec(
      String(
        (err instanceof ApiError &&
          (err.details as { field?: string } | undefined)?.field) ||
          ''
      )
    );
    if (m) {
      issue.value = { row: Number(m[1]), key: 'taxFiling.r.start' };
      await focus(`${ID}-from-${m[1]}`);
    } else {
      error.value = handleError(err);
      failed = true;
    }
  } finally {
    sending.value = false;
  }
  if (failed) await focus(`${ID}-save`);
}
</script>

<template>
  <section
    class="space-y-2"
    :aria-labelledby="`${ID}-title`"
    data-test="tax-filing"
  >
    <h2 :id="`${ID}-title`" tabindex="-1" class="text-lg font-semibold">
      {{ t(vat ? 'taxFiling.titleVat' : 'taxFiling.titleGst') }}
    </h2>
    <Alert
      v-if="notice"
      :id="`${ID}-notice`"
      tone="ok"
      tabindex="-1"
      data-test="tax-filing-notice"
      >{{ notice }}</Alert
    >
    <p v-if="!lines.length" data-test="tax-filing-now">
      {{ t(vat ? 'taxFiling.noneVat' : 'taxFiling.noneGst') }}
    </p>
    <div v-else data-test="tax-filing-now">
      <ul class="list-disc pl-5">
        <li
          v-for="l in lines"
          :key="l.key"
          :data-test="`tax-filing-line-${l.state}`"
        >
          {{ l.words }}
          <span v-if="l.state === 'now'" class="font-medium">{{
            t('taxFiling.now')
          }}</span>
          <span v-else-if="l.state === 'ended'" class="text-text-muted">{{
            t('taxFiling.ended', { month: l.to })
          }}</span>
          <span v-else class="text-text-muted">{{ t('taxFiling.later') }}</span>
        </li>
      </ul>
      <p class="text-sm text-text-muted">
        {{ t(vat ? 'taxFiling.calendarVat' : 'taxFiling.calendarGst') }}
      </p>
    </div>
    <Button
      v-if="owner && !open"
      :id="`${ID}-change`"
      variant="outline"
      size="sm"
      :aria-label="t(vat ? 'taxFiling.changeVat' : 'taxFiling.changeGst')"
      data-test="tax-filing-change"
      @click="start"
      >{{ t('taxFiling.change') }}</Button
    >
    <form
      v-if="owner && open"
      class="space-y-3"
      novalidate
      :aria-labelledby="`${ID}-title`"
      data-test="tax-filing-form"
      @submit.prevent="save"
      @keydown.esc.prevent="close"
    >
      <p class="text-sm">{{ t('taxFiling.help') }}</p>
      <p v-if="!rows.length" class="text-sm" data-test="tax-filing-none">
        {{ t('taxFiling.cleared') }}
      </p>
      <fieldset
        v-for="(r, i) in rows"
        :key="i"
        class="space-y-2"
        :data-test="`tax-filing-row-${i}`"
      >
        <legend class="sr-only">
          {{ t('taxFiling.row', { n: String(i + 1) }) }}
        </legend>
        <div class="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div class="space-y-1">
            <Label :for="`${ID}-often-${i}`">{{
              t(vat ? 'taxFiling.oftenLabel' : 'taxFiling.periodLabel')
            }}</Label>
            <Select
              :id="`${ID}-often-${i}`"
              v-model="r.months"
              class="w-full"
              :aria-invalid="issue?.row === i ? true : undefined"
              :aria-describedby="
                issue?.row === i ? `${ID}-issue-${i}` : undefined
              "
              :data-test="`tax-filing-often-${i}`"
            >
              <option value="">{{ t('taxFiling.pickOften') }}</option>
              <option
                v-for="k in lengthsOf(choice)"
                :key="k"
                :value="String(k)"
              >
                {{ often(k) }}
              </option>
            </Select>
          </div>
          <div class="space-y-1">
            <Label :for="`${ID}-from-${i}`">{{
              t(i ? 'taxFiling.fromThen' : 'taxFiling.from')
            }}</Label>
            <Select
              :id="`${ID}-from-${i}`"
              v-model="r.from"
              class="w-full"
              :disabled="!r.months"
              :aria-invalid="issue?.row === i ? true : undefined"
              :data-test="`tax-filing-from-${i}`"
            >
              <option value="">{{ t('taxFiling.pickStart') }}</option>
              <option v-for="m in starts(i)" :key="m" :value="m">
                {{ startName(m, Number(r.months)) }}
              </option>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            :aria-label="t('taxFiling.removeFor', { n: String(i + 1) })"
            :data-test="`tax-filing-remove-${i}`"
            @click="remove(i)"
            >{{ t('taxFiling.remove') }}</Button
          >
        </div>
        <FieldError
          v-if="issue?.row === i"
          :id="`${ID}-issue-${i}`"
          :field="`stretches-${i}`"
          data-test="tax-filing-issue"
          >{{ t(issue.key) }}</FieldError
        >
      </fieldset>
      <Button
        v-if="canAdd"
        :id="`${ID}-add`"
        type="button"
        variant="outline"
        size="sm"
        data-test="tax-filing-add"
        @click="add"
        >{{ t(rows.length ? 'taxFiling.addChange' : 'taxFiling.add') }}</Button
      >
      <Alert v-if="error" tone="error" data-test="tax-filing-error">{{
        error
      }}</Alert>
      <div class="flex flex-col gap-2 sm:flex-row">
        <Button
          :id="`${ID}-save`"
          type="submit"
          variant="outline"
          class="w-full sm:w-auto"
          :loading="sending"
          data-test="tax-filing-save"
          >{{ t('taxFiling.save') }}</Button
        >
        <Button
          type="button"
          variant="outline"
          class="w-full sm:w-auto"
          :disabled="sending"
          data-test="tax-filing-cancel"
          @click="close"
          >{{ t('taxFiling.cancel') }}</Button
        >
      </div>
    </form>
  </section>
</template>
