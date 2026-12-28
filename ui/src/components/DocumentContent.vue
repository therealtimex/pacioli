<script setup lang="ts">
/**
 * A document's content. On an approval: the STORED snapshot, never the live
 * draft. On the document page: the document as the view API serialises it,
 * with `lines` off for invoices and payments, whose ledger rows the page
 * shows as posted instead of derived here.
 */
import { computed } from 'vue';
import {
  documentView,
  SHIPPING_BILL_NONE,
  taxRowsByRate,
  type AfterTaxDiscount,
  type SignedTaxRate,
  type Imbalance,
  type LineBreakdown,
  type Snapshot,
  type Exemption,
  exemptionWords,
  type StaleDates,
  type StaleExemption,
  withAskedDate,
  withAskedExemption,
  type TaxChosen,
} from '../lib/view';
import { gstExportKey } from '../lib/gst';
import { movementTypeKey } from '../lib/stock';
import type { EnteredUnit } from '../lib/catalog';
import { session, t } from '../lib/session';
import {
  documentTypeName,
  entryTypeKey,
  paymentTypeKey,
} from '../lib/docTypes';
import { lineRate, shownRate } from '../lib/bankRate';
import { amt, day, nonZero, num } from '../lib/format';
import { chosenOnLine } from '../lib/taxChosen';
import Alert from './ui/Alert.vue';
import Icon from './ui/Icon.vue';
import LineDimensions from './LineDimensions.vue';
import { memberTransactionKey } from '../lib/cooperative';

const props = withDefaults(
  defineProps<{
    snapshot: Snapshot;
    warning?: Imbalance | null;
    lines?: boolean;
    /**
     * #17/#51: each item line as entered in another unit, by position, or
     * null. Signed (from the approval's snapshot, #51) or on the document
     * page: "as entered". From the live draft for an older approval
     * (`enteredOnApproval`, not signed): "as entered, not signed".
     */
    entered?: (EnteredUnit | null)[] | null;
    enteredOnApproval?: boolean;
    /**
     * Lead r129 (S3.3): leave out an invoice's outstanding amount (the
     * document page, when its Payments and credits card says Still owed).
     */
    hideOutstanding?: boolean;
    /**
     * Task 70b v2 (Product/UX S3 5): leave out the "CANCEL: …" line where a
     * cancel request's own panel says it (the approval page).
     */
    cancelNote?: boolean;
    /**
     * Task pr1 (issue 175): on an approval, each rate inside the signed tax
     * rows, when a row mixes them. Not signed; the amounts add up to what is.
     */
    taxRates?: SignedTaxRate[] | null;
    /** Issue 133: what a discount after tax does to the tax. Not signed. */
    afterTaxDiscount?: AfterTaxDiscount | null;
    /**
     * Issue 245 round 2 (task dw2, Product/UX S2-3): an approval or batch
     * item, whose ledger rows are signed: an unchecked Amounts box points
     * to them. Elsewhere (a draft, the document page) to the totals only.
     */
    onApproval?: boolean;
    /**
     * Task dw2 v2 (Product/UX S2): a batch item whose signed posting the
     * batch has exactly (postsExactlyInBatch). A discounted invoice's lines
     * worked out from the snapshot leave the discount out and don't
     * balance; then a note points to the batch's signed rows instead.
     */
    postedInBatch?: boolean;
    /**
     * Issue 256: the taxes Pacioli chose; each marked on its line, in the
     * words of the note above (TaxChosenNote). Not signed.
     */
    taxChosen?: TaxChosen[];
    /**
     * Issue 258: a request the date printed on the invoice moved away from:
     * the row then says that its date is the request's, beside the one now.
     */
    askedDates?: StaleDates;
    /** Issue 407: likewise, whether the sale counts as tax-exempt. */
    askedExemption?: StaleExemption;
  }>(),
  {
    warning: null,
    lines: true,
    entered: null,
    enteredOnApproval: false,
    hideOutstanding: false,
    cancelNote: true,
    taxRates: null,
    afterTaxDiscount: null,
    onApproval: false,
    postedInBatch: false,
    taxChosen: undefined,
    askedDates: undefined,
    askedExemption: undefined,
  }
);

const view = computed(() =>
  documentView(
    props.snapshot,
    session.company?.currency ?? null,
    session.lang,
    props.afterTaxDiscount
  )
);
/**
 * The fields shown. Lead r129 (S3.3): an invoice's outstanding amount is
 * in the company currency (the core sets it from baseGrandTotal), so it is
 * labelled with that currency, never the invoice's; left out on request.
 */
const fields = computed(() =>
  withAskedExemption(
    withAskedDate(view.value.fields, props.askedDates),
    props.askedExemption
  ).filter(
    ([k]) => !(props.hideOutstanding && k === 'field.outstandingAmount')
  )
);
const companyCurrency = computed(() => session.company?.currency ?? null);
const fieldLabel = (key: string) =>
  key === 'field.outstandingAmount' && companyCurrency.value
    ? t('field.outstandingIn', { currency: companyCurrency.value })
    : t(key);
const lineCurrency = computed(() => view.value.linesCurrency);
/**
 * Task dw2 v2: lines that only fail to balance because they leave a
 * discount out, on a batch item whose signed posting has it (above).
 */
const linesInBatch = computed(
  () =>
    props.postedInBatch &&
    view.value.partial === 'partial.discount' &&
    !view.value.balanced &&
    !props.warning
);
/** Not a goods return's own mark, of no units and no value (issue 337). */
const stockEntries = computed(() =>
  view.value.stockEntries.filter((e) => nonZero(e.quantity) || nonZero(e.value))
);
const hasForeign = computed(() => view.value.lines.some((l) => l.currency));
const hasParty = computed(() => view.value.lines.some((l) => l.party));
// Stated VAT is on an approval snapshot only (the document page has none).
const hasStated = computed(() => view.value.taxes.some((r) => r.statedAmount !== undefined));
// Task gst1 (issue 175): one row per account and rate, from the lines.
const taxRows = computed(() =>
  taxRowsByRate(view.value.taxes, props.taxRates)
);
// Invoice items and totals are in the invoice currency; everything else
// (journal lines, payment amounts) in the company currency.
const docCurrency = computed(() => {
  if (!['SalesInvoice', 'PurchaseInvoice'].includes(view.value.schemaName)) return null;
  const c = view.value.fields.find(([k]) => k === 'field.currency');
  return c ? c[1] : null;
});
const moneyFields = new Set([
  'field.amount',
  'field.writeoff',
  'field.netTotal',
  'field.grandTotal',
]);
function fieldValue(key: string, value: string) {
  if (key === 'field.legalRegistrationNumber') {
    if (value === '__INVOICENOW_INDIVIDUAL__') return t('invoiceNow.identityIndividual');
    if (value === '__INVOICENOW_IDENTITY_MISSING__') return t('invoiceNow.identityMissing');
  }
  if (key === 'field.receivedByPeppol') return t(value === '__YES__' ? 'invoiceNow.yes' : 'invoiceNow.no');
  // task rsn: a note's reason is the owner's text, shown as written.
  if (key === 'field.returnReason') return value;
  // r22: a movement's type in words (the view's own name if unknown).
  if (key === 'field.movementType') {
    const k = movementTypeKey(value);
    return k ? t(k) : value;
  }
  // ui r185 (words-r185 W9): a journal entry's type in words.
  if (key === 'field.entryType') {
    const k = entryTypeKey(value);
    return k ? t(k) : value;
  }
  // r23 (ui-verify2 r35 note 2): a payment's type in words.
  if (key === 'field.paymentType') {
    const k = paymentTypeKey(value);
    return k ? t(k) : value;
  }
  // task k113 (issue 113 C7): a cooperative's invoice, with whom.
  if (key === 'field.memberTransaction') {
    const k = memberTransactionKey(value);
    return k ? t(k) : value;
  }
  // #52: an export's type in words; its shipping bill, or none yet.
  if (key.startsWith('field.taxExempt'))
    return exemptionWords(JSON.parse(value) as Exemption, t);
  if (key === 'field.gstExport') {
    const k = gstExportKey(value);
    return k ? t(k) : value;
  }
  if (key === 'field.shippingBill') {
    if (value === SHIPPING_BILL_NONE) return t('gst.shippingBill.none');
    const [number, date, port] = value.split('|');
    return t('gst.shippingBill.value', {
      number,
      date: date ? day(date) : '—',
      port: port || '—',
    });
  }
  if (key === 'field.baseGrandTotal' || key === 'field.outstandingAmount')
    return amt(value);
  // Issue 295: what a return takes of what rounding left on its invoice.
  if (key === 'field.foreignRest')
    return t('doc.foreignRest', {
      currency: companyCurrency.value ?? '',
      invoice: String(props.snapshot.returnAgainst ?? ''),
      amount: amt(value),
    });
  if (moneyFields.has(key)) return amt(value, docCurrency.value);
  if (key === 'field.exchangeRate')
    return shownRate(value, docCurrency.value, companyCurrency.value);
  // A date field (date, referenceDate, clearanceDate…) the language's way.
  return day(value);
}
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
/**
 * Issue 245 round 2: an Amounts row's figure: an amount in the document's
 * currency (as its other figures), or a percentage as signed.
 */
const amountsFigure = (r: { amount?: string; percent?: string }) =>
  r.amount !== undefined ? amt(r.amount, docCurrency.value) : `${num(r.percent)}%`;
/** Task ac1: a discounted line's words: what is off it, then what is left. */
function lineFigures(l: LineBreakdown) {
  const how = [
    ...(l.percent !== null ? [`${num(l.percent)}%`] : []),
    ...(l.each !== null
      ? [t('doc.lineDiscount.each', { amount: amt(l.each, docCurrency.value) })]
      : []),
  ].join(', ');
  return [
    {
      test: 'item-discount',
      label: t('doc.lineDiscount.off', { how }),
      figure: l.off === null ? '' : amt(l.off, docCurrency.value),
      quiet: true,
    },
    ...(l.net === null
      ? []
      : [
          {
            test: 'item-net',
            label: t('doc.lineDiscount.net'),
            figure: amt(l.net, docCurrency.value),
            quiet: false,
          },
        ]),
  ];
}
const amountsLabel = (r: { key: string; params?: Record<string, string> }) =>
  t(
    r.key,
    r.params && {
      ...r.params,
      ...(r.params.percent ? { percent: num(r.params.percent) } : {}),
      ...(r.params.amount
        ? { amount: amt(r.params.amount, docCurrency.value) }
        : {}),
    }
  );
/** Issue 258: beside its longer label the day would break at its hyphens. */
const isInvoiceDate = (key: string) => key.startsWith('field.invoiceDate');
/** Task ga1: a field that is a figure (kept whole, tnum). */
const isFigure = (key: string) =>
  key.includes('Total') ||
  key === 'field.amount' ||
  key === 'field.outstandingAmount';
</script>

<template>
  <div class="space-y-3" data-test="document">
    <Alert v-if="view.cancel && cancelNote" tone="error">{{
      t('doc.cancel')
    }}</Alert>

    <Alert v-if="warning" tone="error" data-test="doc-unbalanced">
      <strong>{{
        t('doc.unbalanced', {
          debit: amt(warning.debit),
          credit: amt(warning.credit),
        })
      }}</strong>
      <span v-if="warning.cause" class="block mt-1">{{ warning.cause }}</span>
    </Alert>

    <!-- task w1212 (p111 FU 10, Product/UX PRODUCTUX-2): the Remark, often
         the longest value, spans both columns from 640 px. -->
    <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
      <div
        v-for="[key, value] in fields"
        :key="key"
        class="flex gap-2 min-w-0"
        :class="{
          'sm:col-span-2':
            key === 'field.remark' ||
            key === 'field.returnReason' ||
            key === 'field.foreignRest' ||
            key.startsWith('field.taxExempt'),
          'flex-wrap': isFigure(key) || isInvoiceDate(key),
          // A sentence: under its label on a phone (Product/UX, issue 295).
          // So is what a certificate says, below a long label (issue 407).
          'flex-col sm:flex-row':
            key === 'field.foreignRest' || key.startsWith('field.taxExempt'),
        }"
        data-test="doc-field"
        :data-field="key"
      >
        <!-- Task ga1 (Product/UX ga1 as-built S3-5): a figure never breaks
             at its separators ("25,450, / 000" read as two numbers); in a
             narrow column it moves whole under its label. -->
        <!-- Task pw1 (lr1 Product/UX S4-1): "Diễn giải:" wrapped beside a
             long remark. Tailwind 2 builds no `shrink-0`; its name is
             `flex-shrink-0`. -->
        <dt class="text-text-muted flex-shrink-0">{{ fieldLabel(key) }}:</dt>
        <dd
          class="min-w-0 break-words"
          :class="
            isFigure(key)
              ? 'tnum whitespace-nowrap'
              : isInvoiceDate(key)
              ? 'whitespace-nowrap'
              : key === 'field.returnReason'
              ? 'whitespace-pre-line'
              : ''
          "
        >
          {{ fieldValue(key, value) }}
        </dd>
      </div>
    </dl>
    <!-- #96 (Product/UX r175 S3 1): a note on the fields, read with them
         (an expense claim's lines without a receipt, under its Remark). -->
    <slot name="after-fields" />

    <!-- Issue 245 round 2 (task dw2, Product/UX dw2-1): how an invoice's
         total is reached with a discount (whole-invoice or on lines), or what a
         payment with a write-off settles and moves; worked out from the
         document's own figures (documentAmounts in lib/view.ts), else the
         discount as entered. Below 420 px a long label takes its own line,
         its figure under it, right-aligned. -->
    <section
      v-if="view.amounts"
      class="rounded-md border border-border p-3 space-y-2"
      data-test="doc-amounts"
      :data-worked="view.amounts.worked ? 'true' : 'false'"
    >
      <h4 class="font-semibold">{{ t('amounts.title') }}</h4>
      <dl class="doc-amounts">
        <div
          v-for="(r, i) in view.amounts.rows"
          :key="i"
          :class="
            r.total ? 'border-t border-border pt-1 mt-1 font-semibold' : ''
          "
          data-test="doc-amounts-row"
          :data-key="r.key"
        >
          <dt class="min-w-0 break-words">{{ amountsLabel(r) }}</dt>
          <dd class="tnum whitespace-nowrap">{{ amountsFigure(r) }}</dd>
        </div>
      </dl>
      <p
        v-if="view.amounts.unchecked"
        class="text-sm text-status-warn-fg"
        data-test="doc-amounts-unchecked"
      >
        {{ t(onApproval ? 'amounts.uncheckedSigned' : 'amounts.unchecked') }}
      </p>
      <p
        v-if="view.amounts.taxOnFull"
        class="text-sm"
        data-test="doc-amounts-tax-on-full"
      >
        {{ t('amounts.taxOnFull') }}
      </p>
      <p
        v-if="view.amounts.offCost"
        class="text-sm"
        data-test="doc-amounts-off-cost"
      >
        {{ t('amounts.offCost') }}
      </p>
      <p class="text-sm text-text-muted" data-test="doc-amounts-caption">
        {{ t(view.amounts.worked ? 'amounts.workedOut' : 'amounts.asEntered') }}
      </p>
    </section>

    <p
      v-if="lines && view.lines.length && linesInBatch"
      class="text-sm text-text-muted"
      data-test="doc-lines-in-batch"
    >
      {{ t('doc.linesInBatch', { posts: t('review.posts') }) }}
    </p>
    <div v-else-if="lines && view.lines.length">
      <h4 class="font-semibold mb-1">
        {{
          lineCurrency
            ? t('doc.linesIn', { currency: lineCurrency })
            : t('doc.lines')
        }}
      </h4>
      <!-- Below 640 px each line is a card (tbl-cards-wide in styles.css;
           #71, task 71: the 560 px panel too): the account (and the invoice
           it settles), then every other fact labelled, the empty side left
           out. Nothing is cut or hidden; the roles keep it a table for
           screen readers. From 640 px up, the table. -->
      <div class="overflow-x-auto">
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="lines"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.account') }}</th>
              <th v-if="hasParty" role="columnheader">
                {{ t('doc.col.party') }}
              </th>
              <th class="num" role="columnheader">{{ t('doc.col.debit') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.credit') }}
              </th>
              <th v-if="hasForeign" role="columnheader">
                {{ t('doc.col.currency') }}
              </th>
              <th v-if="hasForeign" class="num" role="columnheader">
                {{ t('doc.col.foreign') }}
              </th>
              <th v-if="hasForeign" class="num" role="columnheader">
                {{ t('doc.col.rate') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(l, i) in view.lines"
              :key="i"
              role="row"
              data-test="line"
            >
              <td role="cell">
                {{ l.account }}
                <span v-if="l.note" class="block text-xs text-text-muted">{{
                  t(l.note, l.noteParams)
                }}</span>
                <!-- What the line settles: under its account, so the table
                     keeps its columns and a card still shows it. -->
                <span
                  v-if="l.reference"
                  class="block text-xs"
                  data-test="line-reference"
                  ><span class="text-text-muted">{{ t('settles.label') }}</span
                  >{{ ' '
                  }}<router-link
                    :to="{ name: 'document', params: l.reference }"
                    class="link"
                    >{{ typeName(l.reference.schemaName) }}
                    <span class="id whitespace-nowrap">{{
                      l.reference.name
                    }}</span></router-link
                  ></span
                >
                <!-- #42: its cost centre and project, when set. -->
                <LineDimensions :row="l" />
              </td>
              <td
                v-if="hasParty"
                class="break-words"
                :class="{ 'cell-none': !l.party }"
                role="cell"
                :data-label="t('doc.col.party')"
                data-test="line-party"
              >
                {{ l.party ?? '' }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(l.debit, lineCurrency, true) }"
                role="cell"
                :data-label="t('doc.col.debit')"
              >
                {{ amt(l.debit, lineCurrency, true) }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(l.credit, lineCurrency, true) }"
                role="cell"
                :data-label="t('doc.col.credit')"
              >
                {{ amt(l.credit, lineCurrency, true) }}
              </td>
              <td
                v-if="hasForeign"
                :class="{ 'cell-none': !l.currency }"
                role="cell"
                :data-label="t('doc.col.currency')"
              >
                {{ l.currency ?? '' }}
              </td>
              <td
                v-if="hasForeign"
                class="num"
                :class="{ 'cell-none': l.foreignAmount === null }"
                role="cell"
                :data-label="t('doc.col.foreign')"
              >
                {{
                  l.foreignAmount !== null
                    ? amt(l.foreignAmount, l.currency)
                    : ''
                }}
              </td>
              <td
                v-if="hasForeign"
                class="num"
                :class="{ 'cell-none': !l.rate }"
                role="cell"
                :data-label="t('doc.col.rate')"
              >
                {{ lineRate(l.rate, l.currency, companyCurrency) }}
              </td>
            </tr>
          </tbody>
          <tfoot role="rowgroup">
            <tr
              role="row"
              :class="
                view.balanced
                  ? 'font-semibold'
                  : 'font-semibold text-status-danger-fg bg-status-danger-surface'
              "
            >
              <td role="cell">
                {{ t('doc.total') }}
                <span v-if="!view.balanced" class="ml-2 text-status-danger-fg"
                  >⚠ {{ t('doc.unbalancedShort') }}</span
                >
              </td>
              <td v-if="hasParty" class="cell-none" role="cell"></td>
              <td class="num" role="cell" :data-label="t('doc.col.debit')">
                {{ amt(view.totals.debit, lineCurrency) }}
              </td>
              <td class="num" role="cell" :data-label="t('doc.col.credit')">
                {{ amt(view.totals.credit, lineCurrency) }}
              </td>
              <td
                v-if="hasForeign"
                colspan="3"
                class="cell-none"
                role="cell"
              ></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p v-if="view.partial" class="text-sm text-text-muted mt-1">
        {{ t(view.partial) }}
      </p>
    </div>

    <!-- r22 (#18): a stock document's lines: its own places and units, the
         rate (a shipment's is only a reference price: its cost is what it
         posts) and amount, a movement line's account. From the signed
         snapshot on an approval. -->
    <div v-if="view.stock.length" data-test="stock-lines">
      <h4 class="font-semibold mb-1">{{ t('doc.items') }}</h4>
      <div class="overflow-x-auto">
        <table class="tbl tbl-cards tbl-cards-wide" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.item') }}</th>
              <th role="columnheader">{{ t('stock.col.location') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.quantity') }}
              </th>
              <th class="num" role="columnheader">
                {{
                  view.schemaName === 'Shipment'
                    ? t('stock.col.refPrice')
                    : t('doc.col.rate2')
                }}
              </th>
              <th class="num" role="columnheader">
                {{ t('doc.col.amount') }}
              </th>
              <th role="columnheader">{{ t('doc.col.account') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(r, i) in view.stock"
              :key="i"
              role="row"
              data-test="stock-line"
            >
              <td class="break-words" role="cell">
                <span data-test="stock-line-item">{{ r.item }}</span>
                <LineDimensions :row="r" />
                <span
                  v-if="r.batch || r.serialNumber"
                  class="block text-xs text-text-muted"
                  data-test="stock-line-batch"
                  >{{
                    [
                      r.batch &&
                        t('doc.line.batch', { batch: String(r.batch) }),
                      r.serialNumber,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }}</span
                >
              </td>
              <td
                class="break-words"
                role="cell"
                :data-label="t('stock.col.location')"
                data-test="stock-line-location"
              >
                <template v-if="r.location">{{ r.location }}</template>
                <template v-else
                  >{{ r.fromLocation ?? '—' }} →
                  {{ r.toLocation ?? '—' }}</template
                >
              </td>
              <td
                class="num"
                role="cell"
                :data-label="t('doc.col.quantity')"
                data-test="stock-line-quantity"
              >
                {{ num(r.quantity) }}{{ r.unit ? ` ${r.unit}` : '' }}
              </td>
              <td
                class="num"
                role="cell"
                :data-label="
                  view.schemaName === 'Shipment'
                    ? t('stock.col.refPrice')
                    : t('doc.col.rate2')
                "
              >
                {{ amt(r.rate) }}
              </td>
              <td class="num" role="cell" :data-label="t('doc.col.amount')">
                {{ amt(r.amount) }}
              </td>
              <td
                class="break-words"
                :class="{ 'cell-none': !r.account }"
                role="cell"
                :data-label="t('doc.col.account')"
              >
                {{ r.account ?? '' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p
        v-if="view.schemaName === 'Shipment'"
        class="text-sm text-text-muted mt-1"
      >
        {{ t('stock.refPriceHelp') }}
      </p>
    </div>

    <!-- r22: a posted stock document's stock ledger entries. -->
    <div v-if="stockEntries.length" data-test="stock-entries">
      <h4 class="font-semibold mb-1">{{ t('stock.entries') }}</h4>
      <div class="overflow-x-auto">
        <table class="tbl tbl-cards" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.item') }}</th>
              <th role="columnheader">{{ t('stock.col.location') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.quantity') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('stock.col.value') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="(e, i) in stockEntries" :key="i" role="row">
              <td class="break-words" role="cell">{{ e.item }}</td>
              <td
                class="break-words"
                role="cell"
                :data-label="t('stock.col.location')"
              >
                {{ e.location }}
              </td>
              <td class="num" role="cell" :data-label="t('doc.col.quantity')">
                {{ Number(e.quantity) > 0 ? '+' : '' }}{{ num(e.quantity) }}
              </td>
              <td class="num" role="cell" :data-label="t('stock.col.value')">
                {{ amt(e.value) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Items, taxes and references: tables from 480 px up (long names wrap
         in their cells, so they fit the 560 px panel), cards below, like the
         ledger lines: the first column, then every other fact labelled, only
         empty cells left out. -->
    <div v-if="view.items.length">
      <h4 class="font-semibold mb-1">{{ t('doc.items') }}</h4>
      <div class="overflow-x-auto">
        <!-- Cards up to 639 px (the 560 px panel too): an invoice line's text
             (an e-invoice's description runs to some 240 characters) needs
             the panel's whole width. -->
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="items"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.item') }}</th>
              <th role="columnheader">{{ t('doc.col.account') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.quantity') }}
              </th>
              <th class="num" role="columnheader">{{ t('doc.col.rate2') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.amount') }}
              </th>
              <th role="columnheader">{{ t('doc.col.tax') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="(r, i) in view.items" :key="i" role="row">
              <td class="break-words" role="cell">
                <span data-test="item-name">{{ r.item }}</span>
                {{ ' ' }}
                <!-- #42: the line's cost centre and project, when set. -->
                <LineDimensions :row="r" />
                <!-- Issue 457: which batch of the goods; on an approval from
                     the signed snapshot, and none where it wasn't signed. -->
                <span
                  v-if="r.batch"
                  class="block text-sm text-text-muted break-words"
                  data-test="item-batch"
                  >{{ t('doc.line.batch', { batch: String(r.batch) }) }}</span
                >
                <span
                  v-if="r.isFreeItem"
                  class="block text-sm text-text-muted"
                  data-test="item-free"
                  >{{ t('doc.line.free') }}</span
                >
                <!-- The line's own text (an e-invoice's description), whole:
                     wrapped, its line breaks kept. On an approval it comes
                     from the stored snapshot (hashed since Spike 08 r2), never
                     the live draft; a snapshot recorded before has none, and
                     none is shown. -->
                <span
                  v-if="r.description"
                  class="item-description"
                  data-test="item-description"
                  >{{ r.description }}</span
                >
                <span
                  v-if="entered?.[i]"
                  class="block text-sm text-text-muted mt-1"
                  data-test="item-entered"
                  :data-signed="entered[i]!.signed ? 'true' : 'false'"
                  >{{
                    t(
                      entered[i]!.signed || !enteredOnApproval
                        ? 'unit.asEntered'
                        : 'unit.asEnteredUnsigned',
                      {
                        entered: t('unit.line', {
                          quantity: num(entered[i]!.quantity),
                          unit: entered[i]!.unit,
                          rate: amt(entered[i]!.rate, docCurrency),
                        }),
                        stock: entered[i]!.stockUnit
                          ? t('unit.line', {
                              quantity: num(r.quantity),
                              unit: entered[i]!.stockUnit,
                              rate: num(r.rate),
                            })
                          : t('unit.lineStock', {
                              quantity: num(r.quantity),
                              rate: num(r.rate),
                            }),
                      }
                    )
                  }}</span
                >
              </td>
              <td
                class="break-words"
                :class="{ 'cell-none': !(r.account ?? r.location) }"
                role="cell"
                :data-label="t('doc.col.account')"
              >
                {{ r.account ?? r.location ?? '' }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !num(r.quantity) }"
                role="cell"
                :data-label="t('doc.col.quantity')"
              >
                {{ num(r.quantity) }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(r.rate, docCurrency) }"
                role="cell"
                :data-label="t('doc.col.rate2')"
              >
                {{ amt(r.rate, docCurrency) }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(r.amount, docCurrency) }"
                role="cell"
                :data-label="t('doc.col.amount')"
              >
                {{ amt(r.amount, docCurrency) }}
                <!-- Task ac1 (issue 253, Product/UX S2): the line's own
                     discount and what it leaves, under what it is off. -->
                <template v-if="view.lineDiscounts?.[i]"
                  ><span
                    v-for="f in lineFigures(view.lineDiscounts[i]!)"
                    :key="f.test"
                    class="block text-sm whitespace-normal"
                    :class="f.quiet ? 'text-text-muted' : ''"
                    :data-test="f.test"
                    >{{ f.label
                    }}<template v-if="f.figure"
                      >:
                      <span class="whitespace-nowrap">{{
                        f.figure
                      }}</span></template
                    ></span
                  ></template
                >
              </td>
              <td
                class="whitespace-nowrap"
                :class="{ 'cell-none': !r.tax }"
                role="cell"
                :data-label="t('doc.col.tax')"
              >
                {{ r.tax ?? '' }}
                <span
                  v-if="chosenOnLine(taxChosen, r, i)"
                  class="
                    flex
                    items-start
                    gap-1
                    mt-1
                    text-sm
                    font-semibold
                    text-status-warn-fg
                    whitespace-normal
                  "
                  data-test="tax-chosen-mark"
                  ><Icon name="warning" class="flex-shrink-0 mt-0.5" /><span>{{
                    t('taxChosen.mark', { line: String(i + 1) })
                  }}</span></span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div v-if="view.taxes.length">
      <h4 class="font-semibold mb-1">{{ t('doc.taxes') }}</h4>
      <div class="overflow-x-auto">
        <table class="tbl tbl-cards" role="table" data-test="taxes">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.account') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.taxRate') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('doc.col.amount') }}
              </th>
              <th v-if="hasStated" class="num" role="columnheader">
                {{ t('doc.col.stated') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="(r, i) in taxRows" :key="i" role="row">
              <td class="break-words" role="cell">{{ r.account }}</td>
              <td
                class="num"
                :class="{ 'cell-none': !num(r.rate) }"
                role="cell"
                :data-label="t('doc.col.taxRate')"
              >
                {{ num(r.rate) }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(r.amount, docCurrency) }"
                role="cell"
                :data-label="t('doc.col.amount')"
              >
                {{ amt(r.amount, docCurrency) }}
              </td>
              <td
                v-if="hasStated"
                class="num"
                :class="{ 'cell-none': r.statedAmount === undefined }"
                role="cell"
                :data-label="t('doc.col.stated')"
              >
                {{
                  r.statedAmount !== undefined
                    ? amt(r.statedAmount, docCurrency)
                    : ''
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div v-if="view.references.length">
      <h4 class="font-semibold mb-1">{{ t('doc.references') }}</h4>
      <div class="overflow-x-auto">
        <table class="tbl tbl-cards" role="table" data-test="references">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.type') }}</th>
              <th role="columnheader">{{ t('doc.col.name') }}</th>
              <th class="num" role="columnheader">
                {{ t('doc.col.amount') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-for="(r, i) in view.references" :key="i" role="row">
              <td role="cell">{{ typeName(r.referenceType) }}</td>
              <td
                class="break-words"
                :class="{ 'cell-none': !r.referenceName }"
                role="cell"
                :data-label="t('doc.col.name')"
              >
                {{ r.referenceName }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(r.amount, docCurrency) }"
                role="cell"
                :data-label="t('doc.col.amount')"
              >
                {{ amt(r.amount, docCurrency) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style>
/* Issue 245 round 2: label left, figure right; a label too long for the
   line wraps the figure under it, still right-aligned. */
.doc-amounts > div {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 1rem;
}
.doc-amounts dd {
  margin-left: auto;
  text-align: right;
}
@media (max-width: 420px) {
  .doc-amounts > div {
    display: block;
  }
}
</style>
