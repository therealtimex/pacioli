<script setup lang="ts">
/**
 * #24: GSTR-1 for a period (GET /api/view/gstr-1, lib/gst.ts), on the
 * forms page when "GSTR-1" is chosen (India only). Its tables as the view
 * gives them: 4A B2B, 5 B2CL, 7 B2CS, 9B CDNR and CDNUR, 8 nil / exempt /
 * non-GST, 12 HSN, each with its total and a CSV in the portal's column
 * order; the tables it does not fill (`notFilled`) and the register's
 * issues, in words. Read-only.
 */
import { computed, onMounted, watch } from 'vue';
import {
  gstDocTo,
  gstExportKey,
  gstIssueKey,
  gstr1TableKey,
  notFilledKey,
  stateKey,
  urTypeKey,
  type Gstr1,
  type Gstr1Invoice,
  type Gstr1Table,
} from '../lib/gst';
import { csvFileName } from '../lib/statements';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from './ui/Alert.vue';
import Card from './ui/Card.vue';
import Skeleton from './ui/Skeleton.vue';
import CsvButton from './CsvButton.vue';

const props = defineProps<{ from: string; to: string }>();
const g = useLoad(
  async () =>
    (
      await api.view<{ gstr1: Gstr1 }>(token(), 'gstr-1', {
        from: props.from,
        to: props.to,
      })
    ).gstr1
);
const csvOfTable = (table: Gstr1Table) => async () =>
  (
    await api.view<{ gstr1: Gstr1 }>(token(), 'gstr-1', {
      from: props.from,
      to: props.to,
      format: 'csv',
      table,
    })
  ).gstr1.csv;
const INVOICE_TABLES = ['b2b', 'b2cl', 'cdnr', 'cdnur'] as const;
/** #52: an export's type, and a note's UR type, in words (else as given). */
const exportWords = (v: string) => {
  const k = gstExportKey(v);
  return k ? t(k) : v;
};
const urTypeWords = (v: string) => {
  const k = urTypeKey(v);
  return k ? t(k) : v;
};
const invoices = (table: typeof INVOICE_TABLES[number]): Gstr1Invoice[] =>
  g.data.value ? g.data.value[table] : [];
const issueText = (i: { code: string; message: string }) => {
  const k = gstIssueKey(i.code);
  return k ? t(k) : i.message;
};
const d = computed(() => g.data.value);
/** A table not filled, in words (the server's reason for another). */
const notFilledText = (n: { table: string; reason: string }) => {
  const k = notFilledKey(n.table);
  return k ? t(k) : n.reason;
};
onMounted(g.load);
watch(
  () => [props.from, props.to],
  () => void g.load()
);
</script>

<template>
  <section class="space-y-4" data-test="gstr1">
    <Alert v-if="g.error.value" tone="error">{{ g.error.value }}</Alert>
    <Skeleton
      v-if="g.loading.value && !d"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="d">
      <header class="space-y-1">
        <h2 class="text-xl font-semibold" lang="en">GSTR-1</h2>
        <p class="text-text-muted">{{ t('gstr1.intro') }}</p>
        <p class="text-sm text-text-muted">
          {{
            t('gst.company', {
              gstin: d.companyGstin ?? t('gst.none'),
              state: d.companyState ?? t('gst.none'),
            })
          }}
          · {{ d.currency }}
        </p>
      </header>
      <Alert v-if="d.issues.length" tone="warn" data-test="gstr1-issues">
        <p class="font-semibold">{{ t('gst.issuesTitle') }}</p>
        <ul class="list-disc pl-5 space-y-0.5">
          <li
            v-for="(i, k) in d.issues"
            :key="k"
            class="break-words"
            :data-code="i.code"
          >
            <router-link class="link id" :to="gstDocTo('sales', i.invoice)">{{
              i.invoice
            }}</router-link
            >{{ ' ' }}– {{ issueText(i) }}
          </li>
        </ul>
      </Alert>

      <!-- 4A, 5, 9B: one row per invoice or note. -->
      <Card
        v-for="table in INVOICE_TABLES"
        :key="table"
        class="p-4 space-y-2"
        :data-table="table"
        data-test="gstr1-table"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">{{ t(gstr1TableKey(table)) }}</h3>
          <CsvButton
            :fetch-csv="csvOfTable(table)"
            :file-name="csvFileName(`gstr1-${table}`, from, to)"
          />
        </div>
        <p
          v-if="!invoices(table).length"
          class="text-sm text-text-muted"
          data-test="gstr1-empty"
        >
          {{ t('gstr1.empty') }}
        </p>
        <div
          v-else
          class="overflow-x-auto"
          role="region"
          tabindex="0"
          :aria-label="t('statement.frame', { title: t(gstr1TableKey(table)) })"
        >
          <table class="tbl tbl-cards tbl-cards-wide" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('gst.col.invoice') }}</th>
                <th role="columnheader">{{ t('gst.col.party') }}</th>
                <th role="columnheader">
                  {{ t('gst.col.placeOfSupply') }}
                </th>
                <th v-if="table === 'cdnur'" role="columnheader">
                  {{ t('gstr1.col.urType') }}
                </th>
                <th role="columnheader" class="num">{{ t('gst.col.rate') }}</th>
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
                  {{ t('gst.col.invoiceValue') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(row, k) in invoices(table)"
                :key="k"
                role="row"
                data-test="gstr1-row"
              >
                <td role="cell" class="cell-doc">
                  <router-link
                    class="link id"
                    :to="gstDocTo('sales', row.invoice)"
                    >{{ row.invoice }}</router-link
                  >
                  <span
                    class="block text-xs text-text-muted tnum whitespace-nowrap"
                    >{{ day(row.date) }}</span
                  >
                  <span v-if="row.against" class="block text-xs">{{
                    t('gst.creditNote', { against: row.against })
                  }}</span>
                </td>
                <td
                  role="cell"
                  class="break-words"
                  :data-label="t('gst.col.party')"
                >
                  {{ row.party }}
                  <span
                    class="block text-xs text-text-muted mono whitespace-nowrap"
                    >{{ row.gstin ?? t('gst.unregistered') }}</span
                  >
                </td>
                <td role="cell" :data-label="t('gst.col.placeOfSupply')">
                  {{ row.placeOfSupply ?? t('gst.none') }}
                </td>
                <td
                  v-if="table === 'cdnur'"
                  role="cell"
                  :class="{ 'cell-none': !row.urType }"
                  :data-label="t('gstr1.col.urType')"
                  data-test="gstr1-ur-type"
                >
                  {{ row.urType ? urTypeWords(row.urType) : '' }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.rate')">
                  {{ t('gst.rate', { rate: row.rate }) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.taxableValue')"
                >
                  {{ amt(row.taxableValue, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="IGST">
                  {{ amt(row.igst, d.currency, true) }}
                </td>
                <td role="cell" class="num" data-label="CGST">
                  {{ amt(row.cgst, d.currency, true) }}
                </td>
                <td role="cell" class="num" data-label="SGST">
                  {{ amt(row.sgst, d.currency, true) }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.cess')">
                  {{ amt(row.cess, d.currency, true) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.invoiceValue')"
                >
                  {{ amt(row.invoiceValue, d.currency) }}
                </td>
              </tr>
              <tr role="row" class="font-semibold" data-test="gstr1-total">
                <td role="cell">
                  {{ t('gst.total', { count: d.totals[table].rows }) }}
                </td>
                <td role="cell"></td>
                <td role="cell"></td>
                <td role="cell"></td>
                <td v-if="table === 'cdnur'" role="cell"></td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.taxableValue')"
                >
                  {{ amt(d.totals[table].taxableValue, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="IGST">
                  {{ amt(d.totals[table].igst, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="CGST">
                  {{ amt(d.totals[table].cgst, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="SGST">
                  {{ amt(d.totals[table].sgst, d.currency) }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.cess')">
                  {{ amt(d.totals[table].cess, d.currency) }}
                </td>
                <td role="cell"></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <!-- 6A (#52): exports, one row per invoice and rate, with the
           shipping bill (port, number, date) when one is recorded. -->
      <Card class="p-4 space-y-2" data-table="exp" data-test="gstr1-table">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">{{ t(gstr1TableKey('exp')) }}</h3>
          <CsvButton
            :fetch-csv="csvOfTable('exp')"
            :file-name="csvFileName('gstr1-exp', from, to)"
          />
        </div>
        <p
          v-if="!(d.exp ?? []).length"
          class="text-sm text-text-muted"
          data-test="gstr1-empty"
        >
          {{ t('gstr1.empty') }}
        </p>
        <div
          v-else
          class="overflow-x-auto"
          role="region"
          tabindex="0"
          :aria-label="t('statement.frame', { title: t(gstr1TableKey('exp')) })"
        >
          <table class="tbl tbl-cards tbl-cards-wide" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('gst.col.invoice') }}</th>
                <th role="columnheader">{{ t('gstr1.col.exportType') }}</th>
                <th role="columnheader">{{ t('gstr1.col.shippingBill') }}</th>
                <th role="columnheader" class="num">{{ t('gst.col.rate') }}</th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.taxableValue') }}
                </th>
                <th role="columnheader" class="num">IGST</th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.cess') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.invoiceValue') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(row, k) in d.exp"
                :key="k"
                role="row"
                data-test="gstr1-exp-row"
              >
                <td role="cell" class="cell-doc">
                  <router-link
                    class="link id"
                    :to="gstDocTo('sales', row.invoice)"
                    >{{ row.invoice }}</router-link
                  >
                  <span
                    class="block text-xs text-text-muted tnum whitespace-nowrap"
                    >{{ day(row.date) }}</span
                  >
                </td>
                <td role="cell" :data-label="t('gstr1.col.exportType')">
                  {{ exportWords(row.exportType) }}
                </td>
                <td
                  role="cell"
                  :data-label="t('gstr1.col.shippingBill')"
                  data-test="gstr1-exp-bill"
                >
                  <template v-if="row.shippingBillNo">{{
                    t('gst.shippingBill.value', {
                      number: row.shippingBillNo,
                      date: row.shippingBillDate
                        ? day(row.shippingBillDate)
                        : '—',
                      port: row.portCode ?? '—',
                    })
                  }}</template>
                  <span v-else class="text-text-muted">{{
                    t('gst.shippingBill.none')
                  }}</span>
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.rate')">
                  {{ t('gst.rate', { rate: row.rate }) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.taxableValue')"
                >
                  {{ amt(row.taxableValue, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="IGST">
                  {{ amt(row.igst, d.currency, true) }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.cess')">
                  {{ amt(row.cess, d.currency, true) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.invoiceValue')"
                >
                  {{ amt(row.invoiceValue, d.currency) }}
                </td>
              </tr>
              <tr
                v-if="d.totals.exp"
                role="row"
                class="font-semibold"
                data-test="gstr1-total"
              >
                <td role="cell">
                  {{ t('gst.total', { count: d.totals.exp.rows }) }}
                </td>
                <td role="cell"></td>
                <td role="cell"></td>
                <td role="cell"></td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.taxableValue')"
                >
                  {{ amt(d.totals.exp.taxableValue, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="IGST">
                  {{ amt(d.totals.exp.igst, d.currency) }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.cess')">
                  {{ amt(d.totals.exp.cess, d.currency) }}
                </td>
                <td role="cell"></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <!-- 7: B2CS, by place, rate and type. -->
      <Card class="p-4 space-y-2" data-table="b2cs" data-test="gstr1-table">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">{{ t(gstr1TableKey('b2cs')) }}</h3>
          <CsvButton
            :fetch-csv="csvOfTable('b2cs')"
            :file-name="csvFileName('gstr1-b2cs', from, to)"
          />
        </div>
        <p v-if="!d.b2cs.length" class="text-sm text-text-muted">
          {{ t('gstr1.empty') }}
        </p>
        <div
          v-else
          class="overflow-x-auto"
          role="region"
          tabindex="0"
          :aria-label="
            t('statement.frame', { title: t(gstr1TableKey('b2cs')) })
          "
        >
          <table class="tbl tbl-cards tbl-cards-wide" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">
                  {{ t('gst.col.placeOfSupply') }}
                </th>
                <th role="columnheader" class="num">{{ t('gst.col.rate') }}</th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.taxableValue') }}
                </th>
                <th role="columnheader" class="num">IGST</th>
                <th role="columnheader" class="num">CGST</th>
                <th role="columnheader" class="num">SGST</th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.cess') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(row, k) in d.b2cs"
                :key="k"
                role="row"
                data-test="gstr1-row"
              >
                <td role="cell">
                  {{ row.placeOfSupply ?? t('gst.none') }}
                  <span class="block text-xs text-text-muted">{{
                    t(stateKey(row.interState))
                  }}</span>
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.rate')">
                  {{ t('gst.rate', { rate: row.rate }) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.taxableValue')"
                >
                  {{ amt(row.taxableValue, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="IGST">
                  {{ amt(row.igst, d.currency, true) }}
                </td>
                <td role="cell" class="num" data-label="CGST">
                  {{ amt(row.cgst, d.currency, true) }}
                </td>
                <td role="cell" class="num" data-label="SGST">
                  {{ amt(row.sgst, d.currency, true) }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.cess')">
                  {{ amt(row.cess, d.currency, true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <!-- 8: nil rated, exempted and non-GST. -->
      <Card class="p-4 space-y-2" data-table="nil" data-test="gstr1-table">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">{{ t(gstr1TableKey('nil')) }}</h3>
          <CsvButton
            :fetch-csv="csvOfTable('nil')"
            :file-name="csvFileName('gstr1-nil', from, to)"
          />
        </div>
        <div
          class="overflow-x-auto"
          role="region"
          tabindex="0"
          :aria-label="t('statement.frame', { title: t(gstr1TableKey('nil')) })"
        >
          <table class="tbl tbl-cards" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('gstr1.col.supplies') }}</th>
                <th role="columnheader" class="num">
                  {{ t('gst.supply.nil') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('gst.supply.exempt') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('gst.supply.nonGst') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(row, k) in d.nil"
                :key="k"
                role="row"
                data-test="gstr1-row"
              >
                <td role="cell" class="break-words">
                  {{
                    t(
                      `gstr1.nil.${row.interState ? 'inter' : 'intra'}.${
                        row.registered ? 'registered' : 'unregistered'
                      }`
                    )
                  }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.supply.nil')">
                  {{ amt(row.nil, d.currency, true) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.supply.exempt')"
                >
                  {{ amt(row.exempt, d.currency, true) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.supply.nonGst')"
                >
                  {{ amt(row.nonGst, d.currency, true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <!-- 12: HSN summary. -->
      <Card class="p-4 space-y-2" data-table="hsn" data-test="gstr1-table">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">{{ t(gstr1TableKey('hsn')) }}</h3>
          <CsvButton
            :fetch-csv="csvOfTable('hsn')"
            :file-name="csvFileName('gstr1-hsn', from, to)"
          />
        </div>
        <p v-if="!d.hsn.length" class="text-sm text-text-muted">
          {{ t('gstr1.empty') }}
        </p>
        <div
          v-else
          class="overflow-x-auto"
          role="region"
          tabindex="0"
          :aria-label="t('statement.frame', { title: t(gstr1TableKey('hsn')) })"
        >
          <table class="tbl tbl-cards tbl-cards-wide" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">HSN</th>
                <th role="columnheader" class="num">
                  {{ t('gstr1.col.quantity') }}
                </th>
                <th role="columnheader" class="num">{{ t('gst.col.rate') }}</th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.invoiceValue') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.taxableValue') }}
                </th>
                <th role="columnheader" class="num">IGST</th>
                <th role="columnheader" class="num">CGST</th>
                <th role="columnheader" class="num">SGST</th>
                <th role="columnheader" class="num">
                  {{ t('gst.col.cess') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(row, k) in d.hsn"
                :key="k"
                role="row"
                data-test="gstr1-row"
                :data-hsn="row.hsnCode ?? ''"
              >
                <td role="cell" class="mono">
                  <span v-if="row.hsnCode" class="whitespace-nowrap">{{
                    row.hsnCode
                  }}</span>
                  <span
                    v-else
                    class="text-status-warn-fg"
                    data-test="gstr1-no-hsn"
                    >{{ t('gst.noHsn') }}</span
                  >
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gstr1.col.quantity')"
                >
                  {{ row.quantity }} {{ row.unit ?? '' }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.rate')">
                  {{ t('gst.rate', { rate: row.rate }) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.invoiceValue')"
                >
                  {{ amt(row.totalValue, d.currency) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('gst.col.taxableValue')"
                >
                  {{ amt(row.taxableValue, d.currency) }}
                </td>
                <td role="cell" class="num" data-label="IGST">
                  {{ amt(row.igst, d.currency, true) }}
                </td>
                <td role="cell" class="num" data-label="CGST">
                  {{ amt(row.cgst, d.currency, true) }}
                </td>
                <td role="cell" class="num" data-label="SGST">
                  {{ amt(row.sgst, d.currency, true) }}
                </td>
                <td role="cell" class="num" :data-label="t('gst.col.cess')">
                  {{ amt(row.cess, d.currency, true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <section class="space-y-1" data-test="gstr1-not-filled">
        <h3 class="font-semibold">{{ t('gstr1.notFilledTitle') }}</h3>
        <ul class="list-disc pl-5 text-sm space-y-0.5">
          <li
            v-for="n in d.notFilled"
            :key="n.table"
            class="break-words"
            :data-table="n.table"
          >
            <span class="font-medium">{{
              t('gstr1.tableNo', { table: n.table })
            }}</span
            >{{ ' ' }}– {{ notFilledText(n) }}
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>
