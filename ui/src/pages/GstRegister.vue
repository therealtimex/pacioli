<script setup lang="ts">
/**
 * #24, `#/gst?kind=sales|purchase&from&to` (in Reports, India only;
 * lib/gst.ts): the GST register as the view gives it. One row per posted
 * invoice or note and GST category: place of supply (sales), inter- or
 * intra-state, the category, the taxable value, IGST / CGST / SGST / cess
 * from the ledger, the after-tax adjustment (loyalty, an invoice discount,
 * the round-off), the invoice value and the HSN codes; the totals; the
 * register's issues above the table, in words; Download CSV. Read-only.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): on the Report template.
 * PageHeader (back to Reports, the intro; Download CSV), StatementBar for
 * the period and Sales / Purchases as Tabs, both outside the read's block
 * (they keep focus through a read: Product/UX ask 4), not India and the
 * company's GSTIN a note, the read in StateBlock. The issues are an
 * attention above the table, one item per problem with its invoices each
 * once (Product/UX ask 4 S2-1: one item per line said the same sentence
 * 98 times on a phone), the company's own first.
 *
 * Task vp1 (issue 154, Product/UX ga4 ask 4 S3-2): 25 lines a page at
 * every width (Product/UX vp1 S3-1), with the shared Pager and its count line ("70 invoices ·
 * Showing 1–25"); the total row is the period's, on every page. Another
 * kind or period starts again at page 1. Each problem's invoices are in
 * number order (Product/UX ga4 ask 5 S4).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  gstDocTo,
  gstIssueKey,
  hsnText,
  isIndia,
  stateKey,
  supplyWords,
  type GstKind,
  type GstRegister,
} from '../lib/gst';
import { csvFileName } from '../lib/statements';
import { session, t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { useListPage, withoutPage } from '../lib/listPage';
import { invoiceCountWords } from '../lib/invoiceCount';
import { PAGE_SIZE } from '../lib/paging';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Notice from '../components/ui/Notice.vue';
import InvoiceNames from '../components/InvoiceNames.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import CsvButton from '../components/CsvButton.vue';
import StatementBar from '../components/StatementBar.vue';

usePageTitle(() => t('gst.title'));
const route = useRoute();
const router = useRouter();
const KINDS: GstKind[] = ['sales', 'purchase'];
const period = usePeriod();
const kind = computed<GstKind>(() =>
  route.query.kind === 'purchase' ? 'purchase' : 'sales'
);
const india = computed(() => isIndia(session.companyView?.country));
const params = (format?: string) => ({
  kind: kind.value,
  from: period.value.from,
  to: period.value.to,
  format,
});
const reg = useLoad(async () =>
  india.value
    ? (
        await api.view<{ gstRegister: GstRegister }>(
          token(),
          'gst-register',
          params()
        )
      ).gstRegister
    : null
);
async function csv() {
  return (
    await api.view<{ gstRegister: GstRegister }>(
      token(),
      'gst-register',
      params('csv')
    )
  ).gstRegister.csv;
}
const r = computed(() => reg.data.value);
/** Issue 133 (Product/UX): more than five are folded, with date and party. */
const docsOf = (names: string[]) =>
  names.map((name) => {
    const row = r.value?.rows.find((x) => x.invoice === name);
    const { schemaName } = gstDocTo(r.value!.kind, name).params;
    return { schemaName, name, date: row?.date, party: row?.party };
  });
const sales = computed(() => kind.value === 'sales');
const issueText = (i: { code: string; message: string }) => {
  const k = gstIssueKey(i.code);
  return k ? t(k) : i.message;
};
/**
 * Product/UX ga4 ask 4 S2-1: one item per problem, in its words, with its
 * invoices each once (in the register's order); the company's own problem
 * (no invoice) first.
 */
const issueGroups = computed(() => {
  const groups: { code: string; text: string; invoices: string[] }[] = [];
  for (const i of r.value?.issues ?? []) {
    const text = issueText(i);
    let g = groups.find((x) => x.text === text);
    if (!g) groups.push((g = { code: i.code, text, invoices: [] }));
    if (i.invoice && !g.invoices.includes(i.invoice)) g.invoices.push(i.invoice);
  }
  // Task vp1 (Product/UX ga4 ask 5 S4): by number, so an owner finds theirs.
  for (const g of groups)
    g.invoices.sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
  return [
    ...groups.filter((g) => !g.invoices.length),
    ...groups.filter((g) => g.invoices.length),
  ];
});
/**
 * Task vp1: 25 lines a page (the lists' default; Product/UX vp1 S3-1: a
 * GST card is twice a Vat card); a new page moves focus to the register.
 */
const {
  page,
  shown,
  total: lines,
} = useListPage(() => r.value?.rows ?? [], '#gst-panel', PAGE_SIZE);
/**
 * Product/UX vp1 S3-2: a figure shown blank (a zero) is left out of its
 * card, as a bare label reads as missing data; the table keeps the cell.
 */
const blank = (v: string) =>
  amt(v, r.value?.currency, true) ? undefined : 'cell-none';
const countWords = computed(() =>
  invoiceCountWords(lines.value, r.value?.total.invoices ?? 0, tn)
);
/** No rows and nothing to say: the empty state. */
const block = computed(() =>
  reportState(
    { data: r.value, error: reg.error.value },
    !!r.value && !r.value.rows.length && !r.value.issues.length
  )
);
// Task vp1: another kind starts at page 1.
function setKind(v: string) {
  void router.replace({ query: withoutPage({ ...route.query, kind: v }) });
}
onMounted(reg.load);
watch([kind, period, india], () => void reg.load());
// Another period starts at page 1: PeriodPicker drops `page` (task gp2).
</script>

<template>
  <main class="gst-register p-3 sm:p-6 space-y-4" data-test="gst-register">
    <PageHeader
      :title="t('gst.title')"
      :intro="t('gst.intro')"
      :back="reportsBack()"
    >
      <template v-if="india" #actions>
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            csvFileName(`gst-register-${kind}`, period.from, period.to)
          "
        />
      </template>
    </PageHeader>
    <BooksChangedNotice :up-to="period.to" />
    <Notice v-if="!india" level="note" data-test="gst-not-india">{{
      t('gst.notIndia')
    }}</Notice>
    <template v-else>
      <StatementBar
        id-base="gst"
        :from="period.from"
        :to="period.to"
        compare="none"
        :compare-options="[]"
        compare-words="pl.compare"
      />
      <Tabs
        :model-value="kind"
        :items="
          KINDS.map((k) => ({
            value: k,
            label: t(`gst.kind.${k}`),
            attrs: { 'data-kind': k },
          }))
        "
        :label="t('gst.kind')"
        id-base="gst-kind"
        :controls="r && r.rows.length ? 'gst-panel' : undefined"
        @update:model-value="setKind"
      />
      <StateBlock
        :state="block"
        :rows="6"
        :error="errorWords(reg.error.value)"
        retry-focus="block"
        @retry="reg.load"
      >
        <template #empty
          ><span data-test="gst-none">{{ t('gst.noRows') }}</span></template
        >
        <template v-if="r">
          <Notice level="note" data-test="gst-company">{{
            t('gst.company', {
              gstin: r.companyGstin ?? t('gst.none'),
              state: r.companyState ?? t('gst.none'),
            })
          }}</Notice>
          <Notice
            v-if="issueGroups.length"
            level="attention"
            :title="t('gst.issuesTitle')"
            data-test="gst-issues"
          >
            <ul class="list-disc pl-5 space-y-1">
              <li
                v-for="g in issueGroups"
                :key="g.code + g.text"
                class="break-words"
                data-test="gst-issue"
                :data-code="g.code"
              >
                {{ g.text }}
                <InvoiceNames
                  v-if="g.invoices.length > 5"
                  :invoices="docsOf(g.invoices)"
                />
                <span v-else-if="g.invoices.length" class="block"
                  ><template v-for="(inv, n) in g.invoices" :key="inv"
                    ><template v-if="n">, </template
                    ><router-link
                      class="link id"
                      :to="gstDocTo(r.kind, inv)"
                      data-test="gst-issue-invoice"
                      >{{ inv }}</router-link
                    ></template
                  ></span
                >
              </li>
            </ul>
          </Notice>
          <EmptyState v-if="!r.rows.length" data-test="gst-none">
            {{ t('gst.noRows') }}
          </EmptyState>
          <Card
            v-if="r.rows.length"
            id="gst-panel"
            tabindex="0"
            as="div"
            class="overflow-x-auto"
            role="tabpanel"
            :aria-labelledby="`gst-kind-${kind}`"
          >
            <table
              class="tbl tbl-cards tbl-cards-wide"
              role="table"
              data-test="gst-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('gst.col.invoice') }}</th>
                  <th role="columnheader">{{ t('gst.col.party') }}</th>
                  <th v-if="sales" role="columnheader">
                    {{ t('gst.col.placeOfSupply') }}
                  </th>
                  <th role="columnheader">{{ t('gst.col.supply') }}</th>
                  <th role="columnheader" class="num">
                    {{ t('gst.col.taxableValue') }}
                  </th>
                  <th role="columnheader" class="num">IGST</th>
                  <th role="columnheader" class="num">CGST</th>
                  <th role="columnheader" class="num">SGST</th>
                  <th role="columnheader" class="num">
                    {{ t('gst.col.cess') }}
                  </th>
                  <th role="columnheader" class="num">
                    {{ t('gst.col.afterTax') }}
                  </th>
                  <th role="columnheader" class="num">
                    {{ t('gst.col.invoiceValue') }}
                  </th>
                  <th role="columnheader">HSN</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="(row, k) in shown"
                  :key="`${page}-${k}`"
                  role="row"
                  data-test="gst-row"
                  :data-invoice="row.invoice"
                >
                  <td role="cell">
                    <router-link
                      class="link id"
                      :to="gstDocTo(r.kind, row.invoice)"
                      >{{ row.invoice }}</router-link
                    >
                    <span class="block text-xs text-text-muted tnum">{{
                      day(row.date)
                    }}</span>
                    <span
                      v-if="row.isReturn"
                      class="block text-xs"
                      data-test="gst-return"
                      >{{
                        t(sales ? 'gst.creditNote' : 'gst.debitNote', {
                          against: row.returnAgainst ?? '',
                        })
                      }}</span
                    >
                  </td>
                  <td
                    role="cell"
                    class="break-words"
                    :data-label="t('gst.col.party')"
                  >
                    {{ row.party }}
                    <span class="block text-xs text-text-muted mono">{{
                      row.gstin ?? t('gst.unregistered')
                    }}</span>
                  </td>
                  <td
                    v-if="sales"
                    role="cell"
                    :data-label="t('gst.col.placeOfSupply')"
                  >
                    {{ row.placeOfSupply ?? t('gst.none') }}
                    <span class="block text-xs text-text-muted">{{
                      t(stateKey(row.interState))
                    }}</span>
                  </td>
                  <td role="cell" :data-label="t('gst.col.supply')">
                    {{ supplyWords(row, t) }}
                    <span v-if="!sales" class="block text-xs text-text-muted">{{
                      t(stateKey(row.interState))
                    }}</span>
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('gst.col.taxableValue')"
                  >
                    {{ amt(row.taxableValue, r.currency) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :class="blank(row.igst)"
                    data-label="IGST"
                  >
                    {{ amt(row.igst, r.currency, true) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :class="blank(row.cgst)"
                    data-label="CGST"
                  >
                    {{ amt(row.cgst, r.currency, true) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :class="blank(row.sgst)"
                    data-label="SGST"
                  >
                    {{ amt(row.sgst, r.currency, true) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :class="blank(row.cess)"
                    :data-label="t('gst.col.cess')"
                  >
                    {{ amt(row.cess, r.currency, true) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :class="blank(row.afterTaxAdjustment)"
                    :data-label="t('gst.col.afterTax')"
                    data-test="gst-after-tax"
                  >
                    {{ amt(row.afterTaxAdjustment, r.currency, true) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('gst.col.invoiceValue')"
                  >
                    {{ amt(row.invoiceValue, r.currency) }}
                  </td>
                  <td role="cell" class="mono" data-label="HSN">
                    {{ hsnText(row, t('gst.noHsn')) }}
                  </td>
                </tr>
                <tr role="row" class="font-semibold" data-test="gst-total">
                  <td role="cell">
                    {{ t('gst.total', { count: r.total.invoices }) }}
                  </td>
                  <td role="cell"></td>
                  <td v-if="sales" role="cell"></td>
                  <td role="cell"></td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('gst.col.taxableValue')"
                  >
                    {{ amt(r.total.taxableValue, r.currency) }}
                  </td>
                  <td role="cell" class="num" data-label="IGST">
                    {{ amt(r.total.igst, r.currency) }}
                  </td>
                  <td role="cell" class="num" data-label="CGST">
                    {{ amt(r.total.cgst, r.currency) }}
                  </td>
                  <td role="cell" class="num" data-label="SGST">
                    {{ amt(r.total.sgst, r.currency) }}
                  </td>
                  <td role="cell" class="num" :data-label="t('gst.col.cess')">
                    {{ amt(r.total.cess, r.currency) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('gst.col.afterTax')"
                  >
                    {{ amt(r.total.afterTaxAdjustment, r.currency) }}
                  </td>
                  <td role="cell"></td>
                  <td role="cell"></td>
                </tr>
              </tbody>
            </table>
          </Card>
          <!-- The block has no gap of its own: Vat's 1 rem above the Pager. -->
          <Pager
            v-if="r.rows.length"
            class="mt-4"
            :total="lines"
            :page="page"
            :page-size="PAGE_SIZE"
          >
            <template #count
              ><span data-test="gst-count">{{ countWords }}</span></template
            >
          </Pager>
        </template>
      </StateBlock>
      <Notice level="note" data-test="gst-help">{{ t('gst.help') }}</Notice>
    </template>
  </main>
</template>
