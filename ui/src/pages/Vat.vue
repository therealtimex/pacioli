<script setup lang="ts">
/**
 * VAT invoice lists (Bảng kê) for a period: sales or purchases, with totals by rate.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template
 * (docs/design.md, Page templates): PageHeader (back to Reports), the
 * statement's bar with the period, Sales / Purchases as its views (as the
 * trial balance's), both tables in StateBlock; a period with no invoice
 * said in words, not an empty list under a table of zeros. Each box hugs
 * its table (Product/UX ga4 ask 1 S3-1). The invoice list stays a table
 * that scrolls in its box on a phone: as cards it needs paging first
 * (Product/UX S2-1; follow-up). Its headers wrap (Product/UX ga4 ask 2
 * S3-1), so the VAT column stays on a phone and beside the sidebar.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { VatListView } from '../lib/views';
import { t } from '../lib/session';
import { amt, day, num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack, wordsWithValues } from '../lib/reportPage';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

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

const vat = useLoad(
  async () =>
    (
      await api.view<{ vatInvoices: VatListView }>(token(), 'vat-invoices', {
        kind: kind.value,
        from: period.value.from,
        to: period.value.to,
      })
    ).vatInvoices
);
function setKind(k: 'sales' | 'purchase') {
  void router.replace({ query: { ...route.query, kind: k } });
}
const block = computed(() =>
  reportState(
    { data: vat.data.value, error: vat.error.value },
    !!vat.data.value && !vat.data.value.rows.length
  )
);
const rate = (r: string) => (/^\d+$/.test(r) ? `${r}%` : r);

onMounted(vat.load);
watch([kind, period], () => void vat.load());
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="vat">
    <PageHeader :title="t('vat.title')" :back="reportsBack()" />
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
      :controls="block === 'ready' ? 'vat-panel' : undefined"
      @update:model-value="(k) => setKind(k as 'sales' | 'purchase')"
    />
    <StateBlock
      :state="block"
      :rows="6"
      :error="errorWords(vat.error.value)"
      retry-focus="block"
      @retry="vat.load"
    >
      <template #empty>
        <span data-test="report-empty"
          ><template
            v-for="(w, k) in wordsWithValues(emptyKey, {
              from: day(period.from),
              to: day(period.to),
            })"
            :key="k"
            ><span v-if="w.value" class="whitespace-nowrap">{{ w.text }}</span
            ><template v-else>{{ w.text }}</template></template
          ></span
        >
      </template>
      <template #empty-description>{{ t('report.emptyPeriodHelp') }}</template>
      <div
        v-if="vat.data.value"
        id="vat-panel"
        role="tabpanel"
        :aria-labelledby="`vat-kind-${kind}`"
        class="space-y-4"
      >
        <Notice level="note" data-test="vat-accounts">{{
          t('vat.accounts', { accounts: vat.data.value.vatAccounts.join(', ') })
        }}</Notice>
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
              <tr v-for="r in vat.data.value.byRate" :key="r.rate">
                <td>{{ rate(r.rate) }}</td>
                <td class="num">{{ r.invoices }}</td>
                <td class="num">{{ amt(r.net) }}</td>
                <td class="num">{{ amt(r.vat) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="font-bold" data-test="vat-total">
                <td>{{ t('batch.total') }}</td>
                <td class="num">{{ vat.data.value.total.invoices }}</td>
                <td class="num">{{ amt(vat.data.value.total.net) }}</td>
                <td class="num">{{ amt(vat.data.value.total.vat) }}</td>
              </tr>
            </tfoot>
          </table>
        </Card>

        <Card as="div" class="overflow-x-auto box-hug">
          <table class="tbl" data-test="vat-rows">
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
                v-for="(r, i) in vat.data.value.rows"
                :key="i"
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
                <td class="whitespace-nowrap">
                  {{
                    [r.invoiceSeries, r.invoiceNumber].filter(Boolean).join(' ')
                  }}
                </td>
                <td class="whitespace-nowrap">
                  {{ day(r.invoiceDate ?? r.date) }}
                </td>
                <td>{{ r.party }}</td>
                <td>{{ r.taxId ?? '' }}</td>
                <td>{{ rate(r.rate) }}</td>
                <td class="num">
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
                <td class="num">
                  {{ amt(r.vat) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </div>
    </StateBlock>
  </main>
</template>
