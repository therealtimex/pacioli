<script setup lang="ts">
/**
 * issue 134 (task hh2, Product/UX hh2 ask 1): a household business's VAT
 * and PIT for one quarter, a preview (`taxCard` of the household view).
 *
 * - Its own quarter select (S2-1), opening on the quarter whose return comes
 *   due next; quarters up to today's only. The page's period picker is left
 *   alone: the money, threshold and book cards follow it, this card its
 *   quarter, and each names its span.
 * - Order (S3-1): heading and select; one summary line (VAT, PIT, due
 *   date); the attention notice (business lines with no sector group, or
 *   revenue with no business line, S2-3); the table (tbl-cards at 390,
 *   S3-4; the VAT heading names its span when it isn't the quarter's, Q4);
 *   the notes; the reading last; the owner's button.
 * - The status decides the rest (S3-3): no status or notSubject, one line
 *   and no button; taxableIncome, VAT only.
 * - The owner's form (HouseholdTaxSetupForm) opens in place of the button
 *   (S3-2); the page keeps one owner form open at a time (`open`). After a
 *   save the saved line is here, by the button, and takes focus.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { amt, day, dateRange } from '../lib/format';
import { wordsIn } from '../lib/household';
import type { HouseholdTaxStatusValue } from '../lib/household';
import {
  CARD_NOTES,
  percentText,
  quarterName,
  type HouseholdTaxCard,
  type TaxGroupRow,
} from '../lib/householdTax';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import HouseholdTaxSetupForm from './HouseholdTaxSetupForm.vue';

const props = withDefaults(
  defineProps<{
    card: HouseholdTaxCard;
    status: HouseholdTaxStatusValue | null;
    /** The owner's sign-in: the button and the form. */
    canEdit?: boolean;
    /** The page's one open owner form is this card's. */
    open?: boolean;
    /** The saved line after the form's save ('' for none). */
    saved?: string;
    /** A quarter read in progress (the select stays, figures dim). */
    busy?: boolean;
  }>(),
  { canEdit: false, open: false, saved: '', busy: false }
);
const emit = defineEmits<{
  (e: 'quarter', key: string): void;
  (e: 'open'): void;
  (e: 'close'): void;
  (e: 'saved', changed: boolean): void;
}>();

const tax = computed(() => props.card.tax);
const q = computed(() => props.card.quarter);
const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string) => amt(v, 'VND');
const pitShown = computed(() => tax.value?.pitMethod === 'revenue');
const quarterValue = computed(() => q.value.key);
const optionText = (o: { quarter: string; from: string; to: string }) =>
  `${quarterName(o.quarter)} · ${day(o.from)}–${day(o.to)}`;

/** The card is one line: no status yet, or not subject to VAT or PIT. */
const oneLine = computed(
  () => !props.card.refused && (!props.status || props.status === 'notSubject')
);
const notSubjectNote = computed(
  () => tax.value?.notes.find((n) => n.key === 'notSubject') ?? null
);

const rates = (g: TaxGroupRow) =>
  pitShown.value
    ? t('householdTax.ratesBoth', {
        vat: percentText(g.vatPercent, lang.value),
        pit: percentText(g.pitPercent, lang.value),
      })
    : t('householdTax.ratesVat', {
        vat: percentText(g.vatPercent, lang.value),
      });
const vatCell = (g: TaxGroupRow) =>
  g.vat === null
    ? g.vatUnconfirmed
      ? w(g.vatUnconfirmed)
      : ''
    : money(g.vat);

/** VAT's span when it isn't the quarter's (the crossing quarter, Q4). */
const vatSpanOwn = computed(() => {
  const x = tax.value;
  if (!x) return null;
  const s = x.vatSpan;
  return s.from !== x.fromDate || s.to !== x.toDate ? s : null;
});
const vatHeading = computed(() =>
  vatSpanOwn.value
    ? t('householdTax.col.vatSpan', {
        span: dateRange(vatSpanOwn.value.from, vatSpanOwn.value.to),
      })
    : t('householdTax.col.vat')
);

/** What the totals leave out (S3-5): named lines, no-line revenue, agents' VAT. */
const leftOut = computed(() => {
  const x = tax.value;
  if (!x || x.totals.complete) return [] as string[];
  const out = x.unassigned.map((u) => `“${u.businessLine}”`);
  if (x.noLine) out.push(t('householdTax.noLineShort'));
  for (const g of x.groups)
    if (g.vat === null && Number(g.revenueYearToDate) !== 0)
      out.push(t('householdTax.vatOf', { group: w(g.words) }));
  return out;
});
const totalLabel = computed(() =>
  leftOut.value.length
    ? t('householdTax.totalWithout', { what: leftOut.value.join(', ') })
    : t('householdTax.total')
);
const quarterRevenue = computed(() =>
  (tax.value?.groups ?? [])
    .reduce((s, g) => s + BigInt(g.revenue.split('.')[0]), 0n)
    .toString()
);

const attention = computed(() => {
  const x = tax.value;
  if (!x || x.flags.under) return null;
  const lines = x.unassigned.map((u) => u.businessLine);
  const noLine = x.noLine?.revenueYearToDate ?? null;
  if (!lines.length && !noLine) return null;
  return { lines, noLine };
});

/** Product/UX hh2 ask 2 S3-1: no group chosen yet, so nothing worked out. */
const nothingYet = computed(() => !!tax.value && !tax.value.groups.length);
const SPREAD_NOTES = ['defaultSpread', 'lowestTaxChosen', 'chosenSpread'];
const notes = computed(() => {
  const x = tax.value;
  if (!x) return [];
  return CARD_NOTES.flatMap((k) =>
    k === 'notSubject' || (nothingYet.value && SPREAD_NOTES.includes(k))
      ? []
      : x.notes.filter((n) => n.key === k).map((n) => ({ key: k, text: w(n.words) }))
  );
});
/** S4-2: where the 1 billion went, by group (only when some went). */
const allowanceWent = computed(() => {
  const x = tax.value;
  if (!x || !pitShown.value || x.flags.under) return '';
  const used = x.allowance.used.filter((u) => Number(u.amount) > 0);
  if (!used.length) return '';
  const name = (g: string) => {
    const row = x.groups.find((r) => r.group === g);
    return row ? w(row.words) : g;
  };
  return t('householdTax.allowanceWent', {
    list: used.map((u) => `${name(u.group)} ${money(u.amount)}`).join('; '),
  });
});

const formOpenWith = computed(
  () => props.canEdit && props.open && !!props.card.setup
);
const buttonLabel = computed(() =>
  props.card.setup?.lines.some((l) => l.sectorGroup)
    ? t('householdTax.change')
    : t('householdTax.choose')
);
const opener = ref<InstanceType<typeof Button> | null>(null);
const savedEl = ref<HTMLElement | null>(null);
function focusOpener() {
  void nextTick(() => {
    const el = (opener.value as unknown as { $el?: HTMLElement } | null)?.$el;
    el?.focus?.();
  });
}
function cancel() {
  emit('close');
  focusOpener();
}
watch(
  () => props.saved,
  (s) => {
    if (s) void nextTick(() => savedEl.value?.focus());
  }
);
</script>

<template>
  <Card
    class="p-4 space-y-3 hh-tax"
    data-test="household-tax-card"
    :data-quarter="q.key"
    :aria-busy="busy ? 'true' : undefined"
  >
    <div class="hh-tax-head">
      <h2 class="text-lg font-semibold" data-test="household-tax-heading">
        {{ t('householdTax.title', { quarter: quarterName(q.key) }) }}
      </h2>
      <div class="space-y-1">
        <Label for="household-tax-quarter">{{
          t('householdTax.quarter')
        }}</Label>
        <Select
          id="household-tax-quarter"
          :model-value="quarterValue"
          data-test="household-tax-quarter"
          @update:model-value="(v) => emit('quarter', v)"
        >
          <option
            v-for="o in card.quarters"
            :key="o.quarter"
            :value="o.quarter"
          >
            {{ optionText(o) }}
          </option>
        </Select>
      </div>
    </div>

    <p
      v-if="card.askedIgnored"
      class="text-sm text-text-muted"
      data-test="household-tax-asked-ignored"
    >
      {{ t('householdTax.askedIgnored', { quarter: card.askedIgnored }) }}
    </p>

    <p v-if="card.refused" data-test="household-tax-refused">
      {{ w(card.refused.words) }}
    </p>

    <template v-else-if="oneLine">
      <p data-test="household-tax-one-line">
        {{
          !status
            ? t(
                canEdit
                  ? 'householdTax.needsStatus'
                  : 'householdTax.needsStatusOther'
              )
            : notSubjectNote
            ? w(notSubjectNote.words)
            : t('householdTax.notSubject')
        }}
      </p>
    </template>

    <template v-else-if="tax">
      <p
        v-if="nothingYet"
        class="hh-tax-summary"
        data-test="household-tax-summary"
      >
        {{ t('householdTax.nothingYet', { date: day(q.dueDate) }) }}
      </p>
      <p v-else class="hh-tax-summary" data-test="household-tax-summary">
        <span>{{ t('householdTax.payBy', { date: day(q.dueDate) }) }}</span>
        {{ ' ' }}
        <span
          >{{ t('householdTax.vat') }}
          <strong class="tabular-nums">{{
            money(tax.totals.vat)
          }}</strong></span
        >
        <template v-if="pitShown && tax.totals.pit !== null">
          ·
          <span
            >{{ t('householdTax.pit') }}
            <strong class="tabular-nums">{{
              money(tax.totals.pit)
            }}</strong></span
          >
        </template>
        <span
          v-if="leftOut.length"
          class="text-text-muted"
          data-test="household-tax-summary-incomplete"
        >
          {{ ' '
          }}{{
            t('householdTax.summaryWithout', { what: leftOut.join(', ') })
          }}</span
        >
        <span
          v-if="q.inProgress"
          class="text-text-muted"
          data-test="household-tax-so-far"
        >
          {{ ' ' }}{{ t('householdTax.soFar', { date: day(q.asOf) }) }}</span
        >
      </p>

      <Notice
        v-if="attention"
        level="attention"
        data-test="household-tax-attention"
      >
        <p v-if="attention.lines.length" data-test="household-tax-no-group">
          {{
            t(
              canEdit
                ? 'householdTax.noGroupOwner'
                : 'householdTax.noGroupOther',
              { lines: attention.lines.map((l) => `“${l}”`).join(', ') }
            )
          }}
        </p>
        <p v-if="attention.noLine" data-test="household-tax-no-line">
          {{
            t(
              canEdit ? 'householdTax.noLineOwner' : 'householdTax.noLineOther',
              { amount: money(attention.noLine) }
            )
          }}
        </p>
        <template
          v-if="
            canEdit && attention.lines.length && !formOpenWith && card.setup
          "
          #action
        >
          <Button
            ref="opener"
            variant="outline"
            size="sm"
            data-test="household-tax-open"
            @click="emit('open')"
            >{{ buttonLabel }}</Button
          >
        </template>
      </Notice>

      <table
        v-if="tax.groups.length"
        class="tbl tbl-cards tbl-cards-wide"
        role="table"
        data-test="household-tax-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('householdTax.col.group') }}</th>
            <th role="columnheader" class="num">
              {{ t('householdTax.col.revenue') }}
            </th>
            <th
              role="columnheader"
              class="num"
              data-test="household-tax-vat-head"
            >
              {{ vatHeading }}
            </th>
            <th v-if="pitShown" role="columnheader" class="num">
              {{ t('householdTax.col.pit') }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="g in tax.groups"
            :key="g.group"
            role="row"
            data-test="household-tax-row"
            :data-group="g.group"
          >
            <td role="cell" class="hh-tax-group">
              <span class="block">{{ w(g.words) }}</span>
              <span
                class="block text-xs text-text-muted"
                data-test="household-tax-rates"
                >{{ rates(g) }}</span
              >
            </td>
            <td
              role="cell"
              class="num hh-tax-fig"
              :data-label="t('householdTax.col.revenue')"
            >
              {{ money(g.revenue) }}
            </td>
            <td
              role="cell"
              :class="['num', g.vat === null ? 'hh-tax-words' : 'hh-tax-fig']"
              :data-label="vatHeading"
              data-test="household-tax-vat"
            >
              {{ vatCell(g) }}
            </td>
            <td
              v-if="pitShown"
              role="cell"
              class="num hh-tax-fig"
              :data-label="t('householdTax.col.pit')"
              data-test="household-tax-pit"
            >
              {{ g.pit === null ? '' : money(g.pit) }}
            </td>
          </tr>
        </tbody>
        <tfoot role="rowgroup">
          <tr role="row" class="font-semibold" data-test="household-tax-total">
            <td role="cell" data-test="household-tax-total-label">
              {{ totalLabel }}
            </td>
            <td
              role="cell"
              class="num hh-tax-fig"
              :data-label="t('householdTax.col.revenue')"
            >
              {{ money(quarterRevenue) }}
            </td>
            <td role="cell" class="num hh-tax-fig" :data-label="vatHeading">
              {{ money(tax.totals.vat) }}
            </td>
            <td
              v-if="pitShown"
              role="cell"
              class="num hh-tax-fig"
              :data-label="t('householdTax.col.pit')"
            >
              {{ tax.totals.pit === null ? '' : money(tax.totals.pit) }}
            </td>
          </tr>
        </tfoot>
      </table>

      <Notice
        v-for="n in notes"
        :key="n.key"
        level="note"
        data-test="household-tax-note"
        :data-key="n.key"
        >{{ n.text }}</Notice
      >
      <Notice
        v-if="allowanceWent"
        level="note"
        data-test="household-tax-went"
        >{{ allowanceWent }}</Notice
      >
      <Notice level="note" data-test="household-tax-reading">{{
        w(tax.reading)
      }}</Notice>
    </template>

    <p
      v-if="saved"
      ref="savedEl"
      role="status"
      tabindex="-1"
      class="text-sm"
      data-test="household-tax-saved"
    >
      {{ saved }}
    </p>

    <HouseholdTaxSetupForm
      v-if="formOpenWith && card.setup"
      :key="`${card.setup.year}|${card.setup.setBy?.actionId ?? ''}`"
      :setup="card.setup"
      :status="status"
      @cancel="cancel"
      @saved="(changed: boolean) => emit('saved', changed)"
    />
    <div
      v-else-if="
        canEdit &&
        card.setup &&
        card.setup.lines.length &&
        !card.refused &&
        !oneLine &&
        !(attention && attention.lines.length)
      "
    >
      <Button
        ref="opener"
        variant="outline"
        size="sm"
        data-test="household-tax-open"
        @click="emit('open')"
        >{{ buttonLabel }}</Button
      >
    </div>
  </Card>
</template>

<style>
.hh-tax-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}
.hh-tax-head select {
  max-width: 100%;
}
.hh-tax {
  overflow-wrap: anywhere;
}
.hh-tax-fig {
  white-space: nowrap;
}
.hh-tax-words {
  white-space: normal;
  text-align: left;
}
.hh-tax-group {
  overflow-wrap: anywhere;
}
.hh-tax[aria-busy='true'] table,
.hh-tax[aria-busy='true'] .hh-tax-summary {
  opacity: 0.6;
}
</style>
