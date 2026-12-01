<script setup lang="ts">
/**
 * #24, `#/gst?kind=sales|purchase&from&to` (in Reports, India only;
 * lib/gst.ts): the GST register as the view gives it. One row per posted
 * invoice or note and GST category: place of supply (sales), inter- or
 * intra-state, the category, the taxable value, IGST / CGST / SGST / cess
 * from the ledger, the after-tax adjustment (loyalty, an invoice discount,
 * the round-off), the invoice value and the HSN codes; the totals; the
 * register's issues above the table, in words; Download CSV. Read-only.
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
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import CsvButton from '../components/CsvButton.vue';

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
const sales = computed(() => kind.value === 'sales');
const issueText = (i: { code: string; message: string }) => {
  const k = gstIssueKey(i.code);
  return k ? t(k) : i.message;
};
function setKind(v: string) {
  void router.replace({ query: { ...route.query, kind: v } });
}
onMounted(reg.load);
watch([kind, period, india], () => void reg.load());
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="gst-register"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('gst.title') }}</h1>
      <p class="text-text-muted">{{ t('gst.intro') }}</p>
    </div>
    <EmptyState v-if="!india" data-test="gst-not-india">
      {{ t('gst.notIndia') }}
    </EmptyState>
    <template v-else>
      <div class="flex flex-wrap items-end gap-4">
        <PeriodPicker :from="period.from" :to="period.to" />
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
          controls="gst-panel"
          @update:model-value="setKind"
        />
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            csvFileName(`gst-register-${kind}`, period.from, period.to)
          "
        />
      </div>
      <p v-if="r" class="text-sm text-text-muted" data-test="gst-company">
        {{
          t('gst.company', {
            gstin: r.companyGstin ?? t('gst.none'),
            state: r.companyState ?? t('gst.none'),
          })
        }}
      </p>
      <Alert v-if="reg.error.value" tone="error">{{ reg.error.value }}</Alert>
      <Skeleton
        v-if="reg.loading.value && !r"
        :label="t('app.loading')"
        :lines="4"
      />
      <Alert v-if="r && r.issues.length" tone="warn" data-test="gst-issues">
        <p class="font-semibold">{{ t('gst.issuesTitle') }}</p>
        <ul class="list-disc pl-5 space-y-0.5">
          <li
            v-for="(i, k) in r.issues"
            :key="k"
            class="break-words"
            data-test="gst-issue"
            :data-code="i.code"
          >
            <router-link class="link id" :to="gstDocTo(r.kind, i.invoice)">{{
              i.invoice
            }}</router-link
            >{{ ' ' }}– {{ issueText(i) }}
          </li>
        </ul>
      </Alert>
      <EmptyState v-if="r && !r.rows.length" data-test="gst-none">
        {{ t('gst.noRows') }}
      </EmptyState>
      <Card
        v-if="r && r.rows.length"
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
              <th role="columnheader" class="num">{{ t('gst.col.cess') }}</th>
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
              v-for="(row, k) in r.rows"
              :key="k"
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
              <td role="cell" class="num" data-label="IGST">
                {{ amt(row.igst, r.currency, true) }}
              </td>
              <td role="cell" class="num" data-label="CGST">
                {{ amt(row.cgst, r.currency, true) }}
              </td>
              <td role="cell" class="num" data-label="SGST">
                {{ amt(row.sgst, r.currency, true) }}
              </td>
              <td role="cell" class="num" :data-label="t('gst.col.cess')">
                {{ amt(row.cess, r.currency, true) }}
              </td>
              <td
                role="cell"
                class="num"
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
              <td role="cell" class="num" :data-label="t('gst.col.afterTax')">
                {{ amt(r.total.afterTaxAdjustment, r.currency) }}
              </td>
              <td role="cell"></td>
              <td role="cell"></td>
            </tr>
          </tbody>
        </table>
      </Card>
      <p class="text-sm text-text-muted" data-test="gst-help">
        {{ t('gst.help') }}
      </p>
    </template>
  </main>
</template>
