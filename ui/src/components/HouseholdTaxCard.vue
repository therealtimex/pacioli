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
 * - issue 136 (task hh4, Product/UX hh4 ask 1): under PIT on taxable
 *   income the PIT column is the provisional PIT, headed with its span
 *   when it isn't the quarter's (S2-1); both methods get Decree 398/2026's
 *   30 % as two rows under the total (Q2), or the pay-back (form 03) in the
 *   period the year passes 10 billion only (S2-2); mustSwitch is an
 *   attention notice under the summary, the owner's with the way to
 *   Settings (Q4), and replaces overLimit that year.
 * - The owner's form (HouseholdTaxSetupForm) opens in place of the button
 *   (S3-2); the page keeps one owner form open at a time (`open`). After a
 *   save the saved line is here, by the button, and takes focus.
 * - Task ga8 (Product/UX ga8 ask 4, 4b): a reread after the owner's change
 *   here that failed (`failed`, in words) is said here, in place of the
 *   figures, with Try again (`retry`); the heading and the select say the
 *   quarter asked for (`asked`), and focus stays on the select.
 * - issue 188: where the owner entered revenue invoiced with the temporary
 *   VAT cut, the rows and the total are the full VAT, then the cut and the
 *   VAT after it under the total, as the PIT's 30 %. An entry the books no
 *   longer hold is an attention notice. The entry's form
 *   (HouseholdVatCutForm) opens in place of the buttons.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { amt, day, dateRange } from '../lib/format';
import { wordsIn } from '../lib/household';
import type { HouseholdTaxStatusValue } from '../lib/household';
import {
  cardLabel,
  CARD_NOTES,
  percentText,
  pitToPay,
  quarterName,
  reductionRows,
  vatCutRows,
  type HouseholdTaxCard,
  type TaxGroupRow,
  type TaxNoteKey,
} from '../lib/householdTax';
import LeftoverInvoices from './LeftoverInvoices.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import HouseholdTaxSetupForm from './HouseholdTaxSetupForm.vue';
import HouseholdVatCutForm from './HouseholdVatCutForm.vue';
import WholeText from './WholeText.vue';

const props = withDefaults(
  defineProps<{
    card: HouseholdTaxCard;
    status: HouseholdTaxStatusValue | null;
    /** The owner's sign-in: the button and the form. */
    canEdit?: boolean;
    /** The page's one open owner form is this card's. */
    open?: boolean;
    /** issue 188: that form is the VAT cut's. */
    cutOpen?: boolean;
    /** The saved line after the form's save ('' for none). */
    saved?: string;
    /** A quarter read in progress (the select stays, figures dim). */
    busy?: boolean;
    /** Task ga8: the reread after a change here failed, in words ('' none). */
    failed?: string;
    /** issue 112: the reader may open the two methods' page (not a viewer). */
    canCompare?: boolean;
    /** Task ga8: the quarter the owner asked for ('' for the next due). */
    asked?: string;
  }>(),
  { canEdit: false, canCompare: false, open: false, cutOpen: false, saved: '', busy: false, failed: '', asked: '' }
);
const emit = defineEmits<{
  (e: 'quarter', key: string): void;
  (e: 'open'): void;
  (e: 'openCut'): void;
  (e: 'cutSaved', changed: boolean): void;
  (e: 'close'): void;
  (e: 'saved', changed: boolean): void;
  (e: 'retry'): void;
}>();

const tax = computed(() => props.card.tax);
const q = computed(() => props.card.quarter);
const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string) => amt(v, 'VND');
/** issue 136: both methods show PIT; the income method's is provisional. */
const pitShown = computed(() => !!tax.value);
const provisional = computed(() => tax.value?.pitMethod === 'taxableIncome');
/** Task ga8: the quarter asked for while its read failed, else the card's. */
const quarterValue = computed(() =>
  props.failed && props.asked ? props.asked : q.value.key
);
const optionText = (o: { quarter: string; from: string; to: string }) =>
  `${quarterName(o.quarter)} · ${day(o.from)}–${day(o.to)}`;

/** The card is one line: no status yet, or not subject to VAT or PIT. */
const oneLine = computed(
  () => !props.card.refused && (!props.status || props.status === 'notSubject')
);
const notSubjectNote = computed(
  () => tax.value?.notes.find((n) => n.key === 'notSubject') ?? null
);

// Product/UX hh4 Q1: the income method's provisional uses the PIT rate too.
const rates = (g: TaxGroupRow) =>
  t('householdTax.ratesBoth', {
    vat: percentText(g.vatPercent, lang.value),
    pit: percentText(g.pitPercent, lang.value),
  });
const vatCell = (g: TaxGroupRow) =>
  g.vat === null
    ? g.vatUnconfirmed
      ? w(g.vatUnconfirmed)
      : ''
    : money(g.vatFull ?? g.vat);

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

/** issue 136 (S2-1): the provisional PIT's span when it isn't the quarter's. */
const pitSpanOwn = computed(() => {
  const x = tax.value;
  if (!x || !provisional.value || !x.pitSpan) return null;
  const s = x.pitSpan;
  return s.from !== x.fromDate || s.to !== x.toDate ? s : null;
});
const pitHeading = computed(() => {
  if (!provisional.value) return t('householdTax.col.pit');
  const s = pitSpanOwn.value;
  return s
    ? t('householdTax.col.pitProvisionalSpan', {
        span: dateRange(s.from, s.to),
      })
    : t('householdTax.col.pitProvisional');
});
/** issue 136 (Q2, S2-2): Decree 398/2026's rows under the total. */
const cut = computed(() => (tax.value ? reductionRows(tax.value) : null));
/** issue 188: the temporary VAT cut's rows under the total. */
const vatOff = computed(() => (tax.value ? vatCutRows(tax.value) : null));
const cutDropped = computed(
  () => tax.value?.notes.find((n) => n.key === 'vatCutDropped') ?? null
);
/** Issue 388: sales whose shares of the lines of business are wrong. */
const leftover = computed(
  () => tax.value?.notes.find((n) => n.key === 'leftoverDiscounts') ?? null
);
const pitSummary = computed(() => (tax.value ? pitToPay(tax.value) : null));
const mustSwitch = computed(() => tax.value?.mustSwitch ?? null);
/**
 * Task vn12 (issue 189): a change from 01/01/2027 that can be taken back,
 * with why, in one attention notice; the why alone is a note.
 */
const takeBack = computed(() => {
  const all = tax.value?.notes ?? [];
  const back = all.find((n) => n.key === 'methodTakeBack');
  return back
    ? all.filter((n) => n.key === 'methodUnsure' || n === back)
    : null;
});
const reductionLost = computed(
  () => tax.value?.notes.find((n) => n.key === 'reductionLost') ?? null
);
const incomeReading = computed(() => tax.value?.incomeReading ?? null);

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
  // Task vn12 (Product/UX 188b S4-1): the open form says which lines it
  // filled in with last year's group; here only the ones still empty.
  const filled = new Set(
    formOpenWith.value
      ? props.card
          .setup!.lines.filter((l) => !l.sectorGroup && l.lastYearGroup)
          .map((l) => l.businessLine)
      : []
  );
  const lines = x.unassigned
    .map((u) => u.businessLine)
    .filter((l) => !filled.has(l));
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
  // Product/UX vn12 ask 1b: in the year whose method is unsure, that comes
  // first; in 2026 it's about next year, after the figures' own notes.
  const order: readonly TaxNoteKey[] =
    x.year > 2026
      ? ['methodUnsure', ...CARD_NOTES.filter((k) => k !== 'methodUnsure')]
      : CARD_NOTES;
  return order.flatMap((k) =>
    k === 'notSubject' ||
    (k === 'methodUnsure' && takeBack.value) ||
    (nothingYet.value && SPREAD_NOTES.includes(k))
      ? []
      : x.notes.filter((n) => n.key === k).map((n) => ({ key: k, text: w(n.words) }))
  );
});
/** S4-2: where the 1 billion went, by group (only when some went). */
const allowanceWent = computed(() => {
  const x = tax.value;
  if (!x || provisional.value || x.flags.under) return '';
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
const cutForm = computed(() =>
  props.canEdit && props.card.vatCut?.periods.some((p) => p.groups.length)
    ? props.card.vatCut
    : null
);
const cutFormOpen = computed(() => !!cutForm.value && props.cutOpen);
const cutLabel = computed(() =>
  cutForm.value?.periods.some((p) => p.enteredBy)
    ? t('householdTax.cut.change')
    : t('householdTax.cut.enter')
);
const cutOpener = ref<InstanceType<typeof Button> | null>(null);
const opener = ref<InstanceType<typeof Button> | null>(null);
const savedEl = ref<HTMLElement | null>(null);
function focusOpener(of: typeof opener) {
  void nextTick(() => {
    const el = (of.value as unknown as { $el?: HTMLElement } | null)?.$el;
    el?.focus?.();
  });
}
function cancel() {
  emit('close');
  focusOpener(opener);
}
function cancelCut() {
  emit('close');
  focusOpener(cutOpener);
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
        {{ t('householdTax.title', { quarter: quarterName(quarterValue) }) }}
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
      v-if="card.askedIgnored && !failed"
      class="text-sm text-text-muted"
      data-test="household-tax-asked-ignored"
    >
      {{ t('householdTax.askedIgnored', { quarter: card.askedIgnored }) }}
    </p>

    <Alert v-if="failed" tone="error" data-test="household-card-failed">
      <p>{{ failed }}</p>
      <Button
        class="ui-state-retry"
        variant="outline"
        size="sm"
        data-test="household-card-retry"
        @click="emit('retry')"
        >{{ t('app.retry') }}</Button
      >
    </Alert>

    <p v-else-if="card.refused" data-test="household-tax-refused">
      <WholeText :text="w(card.refused.words)" />
    </p>

    <template v-else-if="oneLine">
      <p data-test="household-tax-one-line">
        <WholeText
          :text="
            !status
              ? t(
                  canEdit
                    ? 'householdTax.needsStatus'
                    : 'householdTax.needsStatusOther'
                )
              : notSubjectNote
              ? w(notSubjectNote.words)
              : t('householdTax.notSubject')
          "
        />
      </p>
    </template>

    <template v-else-if="tax">
      <!-- Issue 388 (Product/UX): before the first figure of the tax. -->
      <LeftoverInvoices
        v-if="leftover"
        :words="w(leftover.words)"
        schema-name="SalesInvoice"
        :invoices="leftover.invoices ?? []"
      />

      <p
        v-if="nothingYet"
        class="hh-tax-summary"
        data-test="household-tax-summary"
      >
        {{
          t('householdTax.nothingYet', {
            date: day(q.dueDate),
            year: String(tax.year),
          })
        }}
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
        <template v-if="pitShown && pitSummary !== null">
          ·
          <span data-test="household-tax-summary-pit"
            >{{
              provisional
                ? t('householdTax.col.pitProvisional')
                : t('householdTax.pit')
            }}
            <strong class="tabular-nums">{{ money(pitSummary) }}</strong></span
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
          {{ ' '
          }}<WholeText :text="t('householdTax.soFar', { date: day(q.asOf) })"
        /></span>
      </p>

      <!-- issue 136 (Product/UX hh4 Q4): above the no-group attention. -->
      <Notice
        v-if="mustSwitch"
        level="attention"
        data-test="household-tax-must-switch"
      >
        <p><WholeText :text="w(mustSwitch.factWords)" /></p>
        <p v-if="canEdit">
          <router-link
            :to="{ name: 'settings', query: { focus: 'household-tax-status' } }"
            class="underline"
            data-test="household-tax-must-switch-link"
            >{{ t('householdTax.mustSwitchChange') }}</router-link
          >
        </p>
      </Notice>
      <Notice
        v-if="takeBack"
        level="attention"
        data-test="household-tax-take-back"
      >
        <p v-for="n in takeBack" :key="n.key" class="mb-2">
          <WholeText :text="w(n.words)" />
        </p>
        <p v-if="canEdit">
          <router-link
            :to="{ name: 'settings', query: { focus: 'household-tax-status' } }"
            class="underline"
            data-test="household-tax-take-back-link"
            >{{ t('householdTax.mustSwitchChange') }}</router-link
          >
        </p>
      </Notice>
      <Notice
        v-if="reductionLost"
        level="attention"
        data-test="household-tax-reduction-lost"
        ><WholeText :text="w(reductionLost.words)"
      /></Notice>

      <Notice
        v-if="cutDropped"
        level="attention"
        data-test="household-tax-cut-dropped"
      >
        <p><WholeText :text="w(cutDropped.words)" /></p>
        <template
          v-if="cutForm && !cutFormOpen && !formOpenWith && !failed"
          #action
        >
          <Button
            ref="cutOpener"
            variant="outline"
            size="sm"
            data-test="household-vat-cut-open"
            @click="emit('openCut')"
            >{{ cutLabel }}</Button
          >
        </template>
      </Notice>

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
              {
                year: String(tax!.year),
                lines: attention.lines.map((l) => `“${l}”`).join(', '),
              }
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
            canEdit &&
            attention.lines.length &&
            !formOpenWith &&
            !cutFormOpen &&
            card.setup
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
              :class="['num', vatSpanOwn ? 'th-wrap' : '']"
              data-test="household-tax-vat-head"
            >
              <WholeText :text="vatHeading" />
            </th>
            <th
              v-if="pitShown"
              role="columnheader"
              :class="['num', pitSpanOwn ? 'th-wrap' : '']"
              data-test="household-tax-pit-head"
            >
              <WholeText :text="pitHeading" />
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
              <span class="block"><WholeText :text="w(g.words)" /></span>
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
              :data-label="cardLabel(vatHeading)"
              data-test="household-tax-vat"
            >
              {{ vatCell(g) }}
            </td>
            <td
              v-if="pitShown"
              role="cell"
              class="num hh-tax-fig"
              :data-label="cardLabel(pitHeading)"
              data-test="household-tax-pit"
            >
              {{ g.pit === null ? '' : money(g.pit) }}
            </td>
          </tr>
        </tbody>
        <tfoot role="rowgroup">
          <tr role="row" class="font-semibold" data-test="household-tax-total">
            <td role="cell" data-test="household-tax-total-label">
              <WholeText :text="totalLabel" />
            </td>
            <td
              role="cell"
              class="num hh-tax-fig"
              :data-label="t('householdTax.col.revenue')"
            >
              {{ money(quarterRevenue) }}
            </td>
            <td
              role="cell"
              class="num hh-tax-fig"
              :data-label="cardLabel(vatHeading)"
            >
              {{ money(vatOff ? vatOff.full : tax.totals.vat) }}
            </td>
            <td
              v-if="pitShown"
              role="cell"
              class="num hh-tax-fig"
              :data-label="cardLabel(pitHeading)"
            >
              {{ tax.totals.pit === null ? '' : money(tax.totals.pit) }}
            </td>
          </tr>
          <!-- issue 188: what the owner's amounts take off the VAT. -->
          <template v-if="vatOff">
            <tr v-if="vatOff.off" role="row" data-test="household-tax-vat-cut">
              <td role="cell">{{ t('householdTax.cut.rowOff') }}</td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="num hh-tax-fig">
                {{ money(vatOff.off) }}
              </td>
              <td v-if="pitShown" role="cell" class="cell-none"></td>
            </tr>
            <!-- issue 188: goods sold with the cut that came back later. -->
            <tr
              v-if="vatOff.stays"
              role="row"
              data-test="household-tax-vat-stays"
            >
              <td role="cell">{{ t('householdTax.cut.rowStays') }}</td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="num hh-tax-fig">
                +{{ money(vatOff.stays) }}
              </td>
              <td v-if="pitShown" role="cell" class="cell-none"></td>
            </tr>
            <tr
              role="row"
              class="font-semibold"
              data-test="household-tax-vat-cut-net"
            >
              <td role="cell">
                {{
                  t(
                    vatOff.off
                      ? 'householdTax.cut.rowNet'
                      : 'householdTax.cut.rowLeft'
                  )
                }}
              </td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="num hh-tax-fig">
                {{ money(vatOff.net) }}
              </td>
              <td v-if="pitShown" role="cell" class="cell-none"></td>
            </tr>
          </template>
          <!-- issue 136 (Product/UX hh4 Q2, S2-2, S3-1): the row names
               itself; Revenue and VAT are empty (hidden as cards), and the
               figure has no column label. -->
          <template v-if="pitShown && cut">
            <tr
              role="row"
              data-test="household-tax-reduction"
              :data-kind="cut.kind"
            >
              <td role="cell">
                {{
                  t(
                    cut.kind === 'payBack'
                      ? 'householdTax.reductionPayBack'
                      : 'householdTax.reductionOff'
                  )
                }}
              </td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="num hh-tax-fig">
                {{ cut.kind === 'payBack' ? '+' : '' }}{{ money(cut.figure) }}
              </td>
            </tr>
            <tr
              role="row"
              class="font-semibold"
              data-test="household-tax-reduction-net"
            >
              <td role="cell">
                {{
                  t(
                    cut.kind === 'payBack'
                      ? 'householdTax.reductionToPay'
                      : 'householdTax.reductionNet'
                  )
                }}
              </td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="cell-none"></td>
              <td role="cell" class="num hh-tax-fig">
                {{ money(cut.net) }}
              </td>
            </tr>
          </template>
        </tfoot>
      </table>

      <Notice
        v-for="n in notes"
        :key="n.key"
        level="note"
        data-test="household-tax-note"
        :data-key="n.key"
        ><WholeText :text="n.text"
      /></Notice>
      <Notice v-if="allowanceWent" level="note" data-test="household-tax-went"
        ><WholeText :text="allowanceWent"
      /></Notice>
      <Notice
        v-if="incomeReading"
        level="note"
        data-test="household-tax-income-reading"
        ><WholeText :text="w(incomeReading)"
      /></Notice>
      <Notice level="note" data-test="household-tax-reading"
        ><WholeText :text="w(tax.reading)"
      /></Notice>
      <!-- issue 112 (task vn12): the year by each of the two methods. -->
      <p v-if="canCompare" class="text-sm">
        <router-link
          class="link"
          :to="{ name: 'household-methods' }"
          data-test="household-tax-methods-link"
          >{{ t('methods.link') }}</router-link
        >
      </p>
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
    <HouseholdVatCutForm
      v-else-if="cutFormOpen && cutForm && !failed"
      :key="q.key"
      :entry="cutForm"
      :start="tax?.vatCut?.dropped[0]?.period"
      @cancel="cancelCut"
      @saved="(changed: boolean) => emit('cutSaved', changed)"
    />
    <div
      v-else-if="canEdit && !failed && !card.refused && !oneLine"
      class="flex flex-wrap gap-2"
    >
      <Button
        v-if="cutForm && !cutDropped"
        ref="cutOpener"
        variant="outline"
        size="sm"
        data-test="household-vat-cut-open"
        @click="emit('openCut')"
        >{{ cutLabel }}</Button
      >
      <Button
        v-if="
          card.setup &&
          card.setup.lines.length &&
          !(attention && attention.lines.length)
        "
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
/* issue 136: as cards (below 640 px) a cell carries its column's label in
   ::before, which inherits the cell's nowrap; "Provisional PIT (1 Jan –
   30 Sep 2026)" must wrap, the figure must not (as .hh-ret-fig). */
@media (max-width: 639px) {
  .hh-tax-fig::before {
    white-space: normal;
  }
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
