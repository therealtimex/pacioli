<script setup lang="ts">
/** VAT invoice lists (Bảng kê) for a period: sales or purchases, with totals by rate. */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { VatListView } from '../lib/views';
import { t } from '../lib/session';
import { amt, day, num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

const route = useRoute();
const router = useRouter();
const period = usePeriod();
const kind = computed(() =>
  route.query.kind === 'purchase' ? 'purchase' : 'sales'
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
const rate = (r: string) => (/^\d+$/.test(r) ? `${r}%` : r);

onMounted(vat.load);
watch([kind, period], () => void vat.load());
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="vat">
    <h1 class="text-2xl font-semibold">{{ t('vat.title') }}</h1>
    <div class="flex flex-wrap items-end gap-4">
      <PeriodPicker :from="period.from" :to="period.to" />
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
        controls="vat-panel"
        @update:model-value="(k) => setKind(k as 'sales' | 'purchase')"
      />
    </div>
    <Alert v-if="vat.error.value" tone="error">{{ vat.error.value }}</Alert>

    <div
      v-if="vat.data.value"
      id="vat-panel"
      role="tabpanel"
      :aria-labelledby="`vat-kind-${kind}`"
      class="space-y-4"
    >
      <p class="text-sm text-text-muted">
        {{
          t('vat.accounts', { accounts: vat.data.value.vatAccounts.join(', ') })
        }}
      </p>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl" data-test="vat-rates">
          <thead>
            <tr>
              <th>{{ t('vat.col.rate') }}</th>
              <th class="num">{{ t('vat.col.invoices') }}</th>
              <th class="num">{{ t('vat.col.net') }}</th>
              <th class="num">{{ t('vat.col.vat') }}</th>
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

      <Card as="div" class="overflow-x-auto">
        <table class="tbl" data-test="vat-rows">
          <thead>
            <tr>
              <th>{{ t('vat.col.invoice') }}</th>
              <th>{{ t('vat.col.number') }}</th>
              <th>{{ t('ledger.col.date') }}</th>
              <th>{{ t('doc.col.party') }}</th>
              <th>{{ t('vat.col.taxId') }}</th>
              <th>{{ t('vat.col.rate') }}</th>
              <th class="num">{{ t('vat.col.net') }}</th>
              <th class="num">{{ t('vat.col.vat') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!vat.data.value.rows.length">
              <td colspan="8" class="text-text-muted">{{ t('list.empty') }}</td>
            </tr>
            <tr
              v-for="(r, i) in vat.data.value.rows"
              :key="i"
              :class="r.isReturn ? 'text-status-danger-fg' : ''"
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
              <td class="num">{{ amt(r.vat) }}</td>
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  </main>
</template>
