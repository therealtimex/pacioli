<script setup lang="ts">
/**
 * Changes in equity (#29), as the view gives it: a row per movement
 * (opening, profit, contributions, distributions, other, profit closed,
 * closing), a column per equity component the chart has, then the profit
 * not yet closed and the total. With a comparison, the same table for the
 * comparison period under it. Then the classification `basis`.
 *
 * #85 (core2 r112): when the books start inside the range, the opening row
 * takes their opening balances: a line under the table's title says so, with
 * the day and the entries (the view's `openingEntryDetails`).
 *
 * Task ga3 (G3 area 3, issue 146): the Report template (docs/design.md,
 * Page templates): PageHeader (back to Reports, Download CSV); the
 * statement's bar (StatementBar: Period and Compare with, the same three
 * choices and words the compare tabs had; lead Q5); the tables in
 * StateBlock, each a table at every width up to four figure columns
 * (lib/reportPage).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ceBroughtIn,
  ceHiddenRows,
  ceTable,
  equityLabel,
  type ChangesInEquity,
} from '../lib/reports';
import { csvFileName } from '../lib/statements';
import { session, t } from '../lib/session';
import { keepsRestrictions } from '../lib/restrictions';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { errorWords } from '../lib/pageState';
import {
  reportState,
  reportsBack,
  statementTableClass,
} from '../lib/reportPage';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import CooperativeStatementNote from '../components/CooperativeStatementNote.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';
import CsvButton from '../components/CsvButton.vue';
import FirstYearCompareNote from '../components/FirstYearCompareNote.vue';

const route = useRoute();
const router = useRouter();
const COMPARE = ['none', 'previousPeriod', 'previousYear'] as const;
const period = usePeriod();
const compare = computed(() =>
  (COMPARE as readonly string[]).includes(String(route.query.compare))
    ? String(route.query.compare)
    : 'none'
);
const params = (format?: string) => ({
  from: period.value.from,
  to: period.value.to,
  compare: compare.value === 'none' ? undefined : compare.value,
  format,
});
const ce = useLoad(
  async () =>
    (
      await api.view<{ changesInEquity: ChangesInEquity }>(
        token(),
        'changes-in-equity',
        params()
      )
    ).changesInEquity
);
const headers = computed(() =>
  (ce.data.value?.columns ?? []).map((c) => {
    const l = equityLabel('col', c.key, c.label);
    return { key: c.key, text: l.labelKey ? t(l.label) : l.label };
  })
);
const tables = computed(() => {
  const d = ce.data.value;
  if (!d) return [];
  // ui r178 (Product/UX words-r178 Q1 B): the pack's "Closed to" row while
  // it's zero everywhere.
  const hidden = ceHiddenRows(keepsRestrictions(session.companyView), [
    d.rows,
    ...(d.comparative ? [d.comparative.rows] : []),
  ]);
  const shown = (rows: typeof d.rows) =>
    rows.filter((r) => !hidden.includes(r.row));
  const out = [
    {
      key: 'current',
      title: t('pl.range', { from: d.fromDate, to: d.toDate }),
      rows: ceTable(d.columns, shown(d.rows)),
      broughtIn: ceBroughtIn(d.fromDate, d.openingEntryDetails),
    },
  ];
  if (d.comparative)
    out.push({
      key: 'comparative',
      title: t('pl.compareGroup', {
        from: d.comparative.fromDate,
        to: d.comparative.toDate,
      }),
      rows: ceTable(d.columns, shown(d.comparative.rows)),
      broughtIn: ceBroughtIn(
        d.comparative.fromDate,
        d.comparative.openingEntryDetails
      ),
    });
  return out;
});
async function csv() {
  return (
    await api.view<{ changesInEquity: ChangesInEquity }>(
      token(),
      'changes-in-equity',
      params('csv')
    )
  ).changesInEquity.csv;
}
/** The bar's Compare with, applied at once (the period is the bar's own). */
function setBar(key: string, value: string) {
  if (key === 'compare')
    void router.replace({
      query: { ...route.query, compare: value === 'none' ? undefined : value },
    });
}
const block = computed(() =>
  reportState({ data: ce.data.value, error: ce.error.value })
);
const colText = (key: string) => {
  const l = equityLabel('col', key, key);
  return l.labelKey ? t(l.label) : l.label;
};
onMounted(ce.load);
watch([period, compare], () => void ce.load());
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="changes-in-equity">
    <PageHeader :title="t('ce.title')" :back="reportsBack()">
      <template #actions>
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            csvFileName(
              'changes-in-equity',
              period.from,
              period.to,
              compare === 'none' ? null : compare
            )
          "
        />
      </template>
    </PageHeader>
    <BooksChangedNotice :up-to="period.to" />
    <StatementBar
      id-base="ce"
      :from="period.from"
      :to="period.to"
      :compare="compare"
      :compare-options="COMPARE"
      compare-words="pl.compare"
      @set="setBar"
    />
    <FirstYearCompareNote :data="ce.data.value" />
    <CooperativeStatementNote :data="ce.data.value" />
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(ce.error.value)"
      @retry="ce.load"
    >
      <div v-if="ce.data.value" id="ce-panel" class="space-y-4">
        <Card
          v-for="tb in tables"
          :key="tb.key"
          tabindex="0"
          as="div"
          class="overflow-x-auto p-0"
          role="region"
          :aria-label="
            t('statement.frame', { title: `${t('ce.title')}, ${tb.title}` })
          "
          :data-test="`ce-${tb.key}`"
        >
          <h2
            class="font-semibold px-4 pt-3"
            :class="tb.key === 'comparative' ? 'text-text-muted' : ''"
          >
            {{ tb.title }}
          </h2>
          <Notice
            v-if="tb.broughtIn"
            level="note"
            class="px-4 pt-1"
            data-test="ce-brought-in"
            >{{
              t('ce.openingBroughtIn', {
                date: day(tb.broughtIn.date),
                entries: tb.broughtIn.entries,
              })
            }}</Notice
          >
          <table :class="statementTableClass(headers.length + 1)" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" class="cell-account">
                  {{ t('ce.movement') }}
                </th>
                <th
                  v-for="h in headers"
                  :key="h.key"
                  class="num"
                  role="columnheader"
                >
                  <span class="th-wrap">{{ h.text }}</span>
                </th>
                <th class="num" role="columnheader">{{ t('pl.total') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="r in tb.rows"
                :key="r.key"
                role="row"
                :class="{
                  'font-semibold bg-surface-subtle':
                    r.key === 'opening' || r.key === 'closing',
                }"
                :data-row="r.key"
              >
                <td role="cell" class="cell-account">
                  {{ r.labelKey ? t(r.label) : r.label }}
                </td>
                <td
                  v-for="(v, j) in r.values"
                  :key="j"
                  class="num"
                  :class="{ 'cell-none': v === '' }"
                  role="cell"
                  :data-label="
                    j < headers.length ? headers[j].text : t('pl.total')
                  "
                >
                  {{ v === '' ? '' : amt(v) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>

        <Card class="p-4 space-y-3" data-test="ce-basis">
          <h2 class="font-semibold text-lg">{{ t('ce.basis.title') }}</h2>
          <p class="text-sm">
            {{
              t('ce.basis.chart', {
                chart: ce.data.value.basis.chart,
                count: ce.data.value.closingEntries.length,
              })
            }}
          </p>
          <details>
            <summary class="cursor-pointer link">
              {{
                t('ce.basis.accounts', {
                  count: ce.data.value.basis.accounts.length,
                })
              }}
            </summary>
            <table
              class="tbl tbl-cards tbl-cards-wide mt-2"
              role="table"
              data-test="ce-basis-accounts"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('doc.col.account') }}</th>
                  <th role="columnheader">{{ t('ce.basis.component') }}</th>
                  <th role="columnheader">{{ t('ce.basis.movement') }}</th>
                  <th role="columnheader">{{ t('cf.basis.source') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="a in ce.data.value.basis.accounts"
                  :key="a.account"
                  role="row"
                >
                  <td class="break-words" role="cell">{{ a.account }}</td>
                  <td role="cell" :data-label="t('ce.basis.component')">
                    {{ colText(a.component) }}
                  </td>
                  <td role="cell" :data-label="t('ce.basis.movement')">
                    {{
                      t(
                        `ce.movementKind.${
                          a.movement === 'other' ? 'others' : a.movement
                        }`
                      )
                    }}
                  </td>
                  <td role="cell" :data-label="t('cf.basis.source')">
                    {{ t(`cf.source.${a.source}`) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </details>
        </Card>
      </div>
    </StateBlock>
  </main>
</template>
