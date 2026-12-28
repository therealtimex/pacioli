<script setup lang="ts">
/**
 * VAT invoice lists (Bảng kê) for a period: sales or purchases, with totals by rate.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template
 * (docs/design.md, Page templates): PageHeader (back to Reports), the
 * statement's bar with the period, Sales / Purchases as its views (as the
 * trial balance's), both tables in StateBlock; a period with no invoice
 * said in words, not an empty list under a table of zeros. Each box hugs
 * its table (Product/UX ga4 ask 1 S3-1). Its headers wrap (Product/UX ga4
 * ask 2 S3-1), so the VAT column stays beside the sidebar.
 *
 * Task vp1 (issue 154, Product/UX ga4 ask 1 S2-1 a): the invoice list is
 * cards below 640 px (`tbl-cards-wide`, the GST register's cells and
 * order) and 50 lines a page at every width, with the shared Pager and its
 * count line ("175 invoices · Showing 1–50"). The by-rate totals above are
 * the whole period's, on every page. Another kind or period starts again
 * at page 1. The rate "none" (a line with no VAT template) is said in words.
 *
 * Task gp2 (issue 155, Product/UX vp1 S3-3): the list is cards while the
 * page's content is under 52 rem (`tbl-cards-content`, the general
 * ledger's), so with real series, tax codes and names its VAT column is
 * never cut inside its box, beside the sidebar too; its box hugs it from
 * there (`box-hug-content`). A new period's page 1 is PeriodPicker's.
 */
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import WholeText from '../components/WholeText.vue';
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { VatListView } from '../lib/views';
import { t, tn } from '../lib/session';
import { amt, day, num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { reasonOf } from '../lib/booksCheck';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { useListPage, withoutPage } from '../lib/listPage';
import { INVOICE_PAGE_SIZE, invoiceCountWords } from '../lib/invoiceCount';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import VatMethodNote from '../components/VatMethodNote.vue';
import LeftoverInvoices from '../components/LeftoverInvoices.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';
import VatCutInvoices from '../components/VatCutInvoices.vue';
import VatListImports from '../components/VatListImports.vue';

const route = useRoute();
const router = useRouter();
const period = usePeriod();
const kind = computed(() =>
  route.query.kind === 'purchase' ? 'purchase' : 'sales'
);
/**
 * Task ga4 (verifier A-v1 item 1): the list is one kind's submitted
 * invoices, so an empty one says no invoices of that kind, never "nothing
 * posted" (a payment or the other kind may be).
 */
const emptyKey = computed(() =>
  kind.value === 'sales' ? 'vat.emptySales' : 'vat.emptyPurchase'
);

/**
 * `noAccount`: the view refuses a list for a chart with no VAT account by its
 * number (a file from Frappe Books), where every VAT would read 0.
 */
const vat = useLoad(
  async (): Promise<{ list: VatListView | null; noAccount: boolean }> => {
    try {
      const { vatInvoices } = await api.view<{ vatInvoices: VatListView }>(
        token(),
        'vat-invoices',
        {
          kind: kind.value,
          from: period.value.from,
          to: period.value.to,
        }
      );
      return { list: vatInvoices, noAccount: false };
    } catch (err) {
      if (reasonOf(err) !== 'VAT_LIST_NO_ACCOUNT') throw err;
      return { list: null, noAccount: true };
    }
  }
);
const vatList = computed(() => vat.data.value?.list ?? null);
const noAccount = computed(() => !!vat.data.value?.noAccount);
// Task vp1: another kind starts at page 1.
function setKind(k: 'sales' | 'purchase') {
  void router.replace({ query: withoutPage({ ...route.query, kind: k }) });
}
/** Task vp1: 50 lines a page; a new page moves focus to the list. */
const {
  page,
  shown,
  total: lines,
} = useListPage(
  () => vatList.value?.rows ?? [],
  '#vat-list',
  INVOICE_PAGE_SIZE
);
const countWords = computed(() =>
  invoiceCountWords(lines.value, vatList.value?.total.invoices ?? 0, tn)
);
const block = computed(() =>
  reportState(
    { data: vat.data.value, error: vat.error.value },
    !!vatList.value && !vatList.value.rows.length && !vatList.value.imports
  )
);
/** A number is a percentage; "none" (no VAT template) in words (task vp1). */
const rate = (r: string) =>
  /^\d+$/.test(r) ? `${r}%` : r === 'none' ? t('vat.rate.none') : r;

/** issue 287: purchases whose VAT is in the cost: every one, some or none. */
const inCost = computed(() => {
  const list = vatList.value;
  if (!list?.vatInCost) return null;
  return list.vatInCost.invoices === list.total.invoices ? 'all' : 'some';
});

/** Each account with its tax: "33311 - ... (100,000)". */
const elsewhereWords = computed(() => {
  const rows = vatList.value?.vatElsewhere?.invoices ?? [];
  const names = (of: string[]) => [...new Set(of)].join(', ');
  const said = {
    accounts: names(rows.map((r) => r.account)),
    amount: amt(vatList.value?.vatElsewhere?.vat),
  };
  // Where VAT can't be deducted, such tax belongs in the cost.
  const inCost = rows.filter((r) => r.vatInCost);
  if (inCost.length && inCost.length === rows.length)
    return t('vat.elsewhereInCost', said);
  const invoices = names(inCost.map((r) => r.invoice));
  return [
    t('vat.elsewhere', said),
    ...(invoices ? [t('vat.elsewhereInCostSome', { invoices })] : []),
  ].join(' ');
});

onMounted(vat.load);
watch([kind, period], () => void vat.load());
// Another period starts at page 1: PeriodPicker drops `page` (task gp2).
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="vat">
    <PageHeader :title="t('vat.title')" :back="reportsBack()" />
    <BooksChangedNotice :up-to="period.to" />
    <StatementBar
      id-base="vat"
      :from="period.from"
      :to="period.to"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
    />
    <Tabs
      :model-value="kind"
      :items="
        (['sales', 'purchase'] as const).map((k) => ({
          value: k,
          label: t(`vat.kind.${k}`),
          attrs: { 'data-kind': k },
        }))
      "
      :label="t('vat.title')"
      id-base="vat-kind"
      :controls="block === 'ready' && !noAccount ? 'vat-panel' : undefined"
      @update:model-value="(k) => setKind(k as 'sales' | 'purchase')"
    />
    <Notice v-if="noAccount" level="attention" data-test="vat-no-account">
      <p>{{ t(`vat.noAccount.${kind}`) }}</p>
      <!-- issue 419: where the owner gives the account its number. -->
      <p>
        <router-link
          :to="{ name: 'vat-return' }"
          class="link"
          data-test="vat-no-account-give"
          >{{ t('vat.noAccount.give') }}</router-link
        >
      </p>
      <p>
        <router-link
          :to="{
            name: 'trial-balance',
            query: { from: period.from, to: period.to },
          }"
          class="link"
          data-test="vat-no-account-books"
          >{{ t('vat.noAccount.books') }}</router-link
        >
      </p>
    </Notice>
    <StateBlock
      v-else
      :state="block"
      :rows="6"
      :error="errorWords(vat.error.value)"
      retry-focus="block"
      @retry="vat.load"
    >
      <template #empty>
        <span data-test="report-empty"
          ><WholeText
            :text="t(emptyKey, { from: day(period.from), to: day(period.to) })"
        /></span>
      </template>
      <template #empty-description>{{ t('report.emptyPeriodHelp') }}</template>
      <div
        v-if="vatList"
        id="vat-panel"
        role="tabpanel"
        :aria-labelledby="`vat-kind-${kind}`"
        class="space-y-4"
      >
        <Notice
          v-if="inCost !== 'all' && vatList.vatAccounts.length"
          level="note"
          data-test="vat-accounts"
          >{{
            t('vat.accounts', {
              accounts: vatList.vatAccounts.join(', '),
            })
          }}</Notice
        >
        <Notice v-if="inCost" level="note" data-test="vat-in-cost">{{
          inCost === 'all'
            ? t('vat.inCostAll')
            : t('vat.inCostSome', {
                amount: amt(vatList.vatInCost?.vat),
              })
        }}</Notice>
        <VatMethodNote
          v-if="vatList.vatMethodNotSaved"
          about="vat"
          :before="vatList.vatMethodNotSaved.before"
        />
        <!-- Issue 397: the VAT return's page says it too. -->
        <VatCutInvoices
          v-if="vatList.vatCut"
          :invoices="vatList.vatCut.invoices"
        />
        <!-- Issue 388: their sums at each rate are wrong; no figure changes. -->
        <LeftoverInvoices
          v-if="vatList.leftoverDiscounts"
          :words="t('vat.leftover')"
          :schema-name="kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice'"
          :invoices="vatList.leftoverDiscounts.invoices"
        />
        <!-- Issue 133: a rate and no VAT in the books; no figure changes. -->
        <LeftoverInvoices
          v-if="vatList.noVatPosted"
          :words="t(`vat.noVat.${kind}`)"
          :schema-name="kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice'"
          :invoices="vatList.noVatPosted.invoices"
        />
        <!-- A file from Frappe Books: tax on an account without a number. -->
        <LeftoverInvoices
          v-if="vatList.vatElsewhere"
          :words="elsewhereWords"
          :schema-name="kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice'"
          :invoices="[
            ...new Set(vatList.vatElsewhere.invoices.map((r) => r.invoice)),
          ]"
          data-test="vat-elsewhere"
        />
        <Card as="div" class="overflow-x-auto box-hug">
          <table class="tbl" data-test="vat-rates">
            <thead>
              <tr>
                <th>
                  <span class="th-wrap">{{ t('vat.col.rate') }}</span>
                </th>
                <th class="num">
                  <span class="th-wrap">{{ t('vat.col.invoices') }}</span>
                </th>
                <th class="num">
                  <span class="th-wrap">{{ t('vat.col.net') }}</span>
                </th>
                <th class="num">
                  <span class="th-wrap">{{ t('vat.col.vat') }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in vatList.byRate" :key="r.rate">
                <td>{{ rate(r.rate) }}</td>
                <td class="num">{{ r.invoices }}</td>
                <td class="num">{{ amt(r.net) }}</td>
                <td class="num">{{ amt(r.vat) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="font-bold" data-test="vat-total">
                <td>{{ t('batch.total') }}</td>
                <td class="num">{{ vatList.total.invoices }}</td>
                <td class="num">{{ amt(vatList.total.net) }}</td>
                <td class="num">{{ amt(vatList.total.vat) }}</td>
              </tr>
            </tfoot>
          </table>
        </Card>

        <Card id="vat-list" as="div" class="overflow-x-auto box-hug-content">
          <table class="tbl tbl-cards-content" data-test="vat-rows">
            <thead>
              <tr>
                <th>
                  <span class="th-wrap">{{ t('vat.col.invoice') }}</span>
                </th>
                <th>
                  <span class="th-wrap">{{ t('vat.col.number') }}</span>
                </th>
                <th>
                  <span class="th-wrap">{{ t('ledger.col.date') }}</span>
                </th>
                <th>
                  <span class="th-wrap">{{ t('doc.col.party') }}</span>
                </th>
                <th>
                  <span class="th-wrap">{{ t('vat.col.taxId') }}</span>
                </th>
                <th>
                  <span class="th-wrap">{{ t('vat.col.rate') }}</span>
                </th>
                <th class="num">
                  <span class="th-wrap">{{ t('vat.col.net') }}</span>
                </th>
                <th class="num">
                  <span class="th-wrap">{{ t('vat.col.vat') }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in shown"
                :key="`${page}-${i}`"
                :class="r.isReturn ? 'text-status-danger-fg' : ''"
                data-test="vat-row"
              >
                <td class="whitespace-nowrap">
                  <router-link
                    :to="{
                      name: 'document',
                      params: {
                        schemaName:
                          kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice',
                        name: r.invoice,
                      },
                    }"
                    class="link"
                    >{{ r.invoice }}</router-link
                  >
                  <span v-if="r.isReturn" class="block text-xs font-semibold">{{
                    t('vat.return')
                  }}</span>
                </td>
                <!-- Product/UX vp1 S3-3: breaks between series and number, so the
                     VAT column stays in its box from 640 px. -->
                <td
                  :class="
                    r.invoiceSeries || r.invoiceNumber ? undefined : 'cell-none'
                  "
                  :data-label="t('vat.col.number')"
                >
                  {{
                    [r.invoiceSeries, r.invoiceNumber].filter(Boolean).join(' ')
                  }}
                </td>
                <td
                  class="whitespace-nowrap"
                  :data-label="t('ledger.col.date')"
                >
                  {{ day(r.invoiceDate ?? r.date) }}
                </td>
                <td class="break-words" :data-label="t('doc.col.party')">
                  {{ r.party }}
                </td>
                <td
                  :class="r.taxId ? undefined : 'cell-none'"
                  :data-label="t('vat.col.taxId')"
                >
                  {{ r.taxId ?? '' }}
                </td>
                <td class="break-words" :data-label="t('vat.col.rate')">
                  {{ rate(r.rate) }}
                  <!-- Issue 289: the company's own template it was read from. -->
                  <span
                    v-if="r.ownTemplate"
                    class="block text-xs"
                    data-test="vat-own-template"
                    >{{ r.ownTemplate }}</span
                  >
                </td>
                <td class="num" :data-label="t('vat.col.net')">
                  {{ amt(r.net) }}
                  <span
                    v-if="r.foreignBasis"
                    class="block text-xs text-text-muted"
                    >{{
                      amt(r.foreignBasis.foreignNet, r.foreignBasis.currency)
                    }}
                    {{ r.foreignBasis.currency }} ×
                    {{ num(r.foreignBasis.exchangeRate) }}</span
                  >
                </td>
                <td class="num" :data-label="t('vat.col.vat')">
                  {{ amt(r.vat) }}
                  <span
                    v-if="r.vatInCost && inCost === 'some'"
                    class="block text-xs text-text-muted"
                    data-test="vat-row-in-cost"
                    >{{ t('vat.inCostRow') }}</span
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Pager :total="lines" :page="page" :page-size="INVOICE_PAGE_SIZE">
          <template #count
            ><span data-test="vat-count">{{ countWords }}</span></template
          >
        </Pager>
        <VatListImports v-if="vatList.imports" :imports="vatList.imports" />
      </div>
    </StateBlock>
  </main>
</template>
