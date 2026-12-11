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
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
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
function setQuery(key: string, value: string) {
  void router.replace({ query: { ...route.query, [key]: value } });
}
const colText = (key: string) => {
  const l = equityLabel('col', key, key);
  return l.labelKey ? t(l.label) : l.label;
};
onMounted(ce.load);
watch([period, compare], () => void ce.load());
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="changes-in-equity"
  >
    <h1 class="text-2xl font-semibold">{{ t('ce.title') }}</h1>
    <div class="flex flex-wrap items-end gap-4">
      <PeriodPicker :from="period.from" :to="period.to" />
      <Tabs
        :model-value="compare"
        :items="
          COMPARE.map((c) => ({
            value: c,
            label: t(`pl.compare.${c}`),
            attrs: { 'data-compare': c },
          }))
        "
        :label="t('pl.compare')"
        id-base="ce-compare"
        controls="ce-panel"
        @update:model-value="(v) => setQuery('compare', v)"
      />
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
    </div>
    <Alert v-if="ce.error.value" tone="error">{{ ce.error.value }}</Alert>
    <Skeleton
      v-if="ce.loading.value && !ce.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <div
      v-if="ce.data.value"
      id="ce-panel"
      role="tabpanel"
      :aria-labelledby="`ce-compare-${compare}`"
      class="space-y-4"
    >
      <FirstYearCompareNote :data="ce.data.value" />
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
        <p
          v-if="tb.broughtIn"
          class="px-4 pt-1 text-sm text-text-muted"
          data-test="ce-brought-in"
        >
          {{
            t('ce.openingBroughtIn', {
              date: day(tb.broughtIn.date),
              entries: tb.broughtIn.entries,
            })
          }}
        </p>
        <table class="tbl tbl-cards tbl-cards-wide tbl-sticky" role="table">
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
  </main>
</template>
