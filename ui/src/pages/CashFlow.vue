<script setup lang="ts">
/**
 * Cash flow statement (#28, indirect method), as the view gives it: periods
 * as columns, the total, and with a comparison its periods and total, like
 * the profit and loss. Operating, investing, financing, each line's accounts
 * indented under it, then the cash. Under it, the classification `basis`
 * behind every line. A table from 640 px; labelled cards below.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { cfColumns, cfLineLabel, cfRows, type CashFlow } from '../lib/reports';
import { csvFileName } from '../lib/statements';
import { t } from '../lib/session';
import { amt, day, periodText } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import CsvButton from '../components/CsvButton.vue';

const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12'];
const PERIODICITY = ['monthly', 'quarterly', 'yearly'] as const;
const COMPARE = ['none', 'previousPeriod', 'previousYear'] as const;
const period = usePeriod();
const periodicity = computed(() =>
  (PERIODICITY as readonly string[]).includes(String(route.query.periodicity))
    ? String(route.query.periodicity)
    : 'yearly'
);
const compare = computed(() =>
  (COMPARE as readonly string[]).includes(String(route.query.compare))
    ? String(route.query.compare)
    : 'none'
);
const params = (format?: string) => ({
  from: period.value.from,
  to: period.value.to,
  periodicity: periodicity.value,
  compare: compare.value === 'none' ? undefined : compare.value,
  format,
});
const cf = useLoad(
  async () =>
    (await api.view<{ cashFlow: CashFlow }>(token(), 'cash-flow', params()))
      .cashFlow
);
const columns = computed(() => (cf.data.value ? cfColumns(cf.data.value) : []));
const rows = computed(() => (cf.data.value ? cfRows(cf.data.value) : []));
const columnLabel = (c: {
  label: string;
  labelKey?: boolean;
  comparative: boolean;
}) => {
  const text = c.labelKey ? t(c.label) : periodText(c.label);
  return c.comparative && !c.labelKey
    ? t('pl.compareColumn', { label: text })
    : text;
};
async function csv() {
  return (
    await api.view<{ cashFlow: CashFlow }>(token(), 'cash-flow', params('csv'))
  ).cashFlow.csv;
}
/** A basis line key in words (the UI's for a known key). */
function cfLineText(line: string) {
  const l = cfLineLabel(line, line);
  return l.labelKey ? t(l.label) : l.label;
}
function setQuery(key: string, value: string) {
  void router.replace({ query: { ...route.query, [key]: value } });
}
onMounted(cf.load);
watch([period, periodicity, compare], () => void cf.load());
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="cash-flow"
  >
    <h1 class="text-2xl font-semibold">{{ t('cf.title') }}</h1>
    <div class="flex flex-wrap items-end gap-4">
      <PeriodPicker :from="period.from" :to="period.to" />
      <Tabs
        :model-value="periodicity"
        :items="
          PERIODICITY.map((p) => ({
            value: p,
            label: t(`pl.periodicity.${p}`),
            attrs: { 'data-periodicity': p },
          }))
        "
        :label="t('pl.periodicity')"
        id-base="cf-periodicity"
        controls="cf-panel"
        @update:model-value="(v) => setQuery('periodicity', v)"
      />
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
        id-base="cf-compare"
        controls="cf-panel"
        @update:model-value="(v) => setQuery('compare', v)"
      />
      <CsvButton
        :fetch-csv="csv"
        :file-name="
          csvFileName(
            'cash-flow',
            period.from,
            period.to,
            periodicity,
            compare === 'none' ? null : compare
          )
        "
      />
    </div>
    <Alert v-if="cf.error.value" tone="error">{{ cf.error.value }}</Alert>
    <Skeleton
      v-if="cf.loading.value && !cf.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="cf.data.value">
      <p class="text-sm text-text-muted">
        {{ t('cf.method') }}
        <template v-if="cf.data.value.comparative">
          ·
          {{
            t('pl.compareRange', {
              from: cf.data.value.comparative.fromDate,
              to: cf.data.value.comparative.toDate,
            })
          }}
        </template>
      </p>
      <Alert
        :tone="cf.data.value.reconciles ? 'ok' : 'error'"
        data-test="cf-reconciles"
        >{{
          t(cf.data.value.reconciles ? 'cf.reconciles' : 'cf.notReconciled')
        }}</Alert
      >
      <Card
        id="cf-panel"
        tabindex="0"
        as="div"
        class="overflow-x-auto"
        role="tabpanel"
        :aria-labelledby="`cf-periodicity-${periodicity}`"
      >
        <table
          class="tbl tbl-statement tbl-cards tbl-cards-wide tbl-sticky"
          role="table"
          data-test="cf-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" class="cell-account">
                {{ t('cf.line') }}
              </th>
              <th
                v-for="c in columns"
                :key="c.key"
                class="num"
                :class="c.comparative ? 'text-text-muted' : ''"
                role="columnheader"
              >
                <span v-if="c.labelKey" class="th-wrap">{{ t(c.label) }}</span>
                <span v-else class="th-wrap"
                  ><template v-for="(d, k) in c.label.split('..')" :key="k"
                    ><template v-if="k">{{ ' – ' }}</template
                    ><span class="whitespace-nowrap">{{
                      day(d)
                    }}</span></template
                  ></span
                >
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(r, i) in rows"
              :key="i"
              role="row"
              :class="{
                'font-semibold': r.kind === 'section' || r.kind === 'total',
                'bg-surface-subtle': r.kind === 'total' || r.kind === 'net',
                'font-bold': r.kind === 'net',
                'text-text-muted text-sm': r.kind === 'account',
              }"
              :data-kind="r.kind"
              data-test="cf-row"
            >
              <td
                role="cell"
                class="cell-account"
                :colspan="r.kind === 'section' ? columns.length + 1 : 1"
              >
                <span
                  class="inline-block"
                  :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                  >{{ r.labelKey ? t(r.label) : r.label }}</span
                >
              </td>
              <template v-if="r.kind !== 'section'">
                <td
                  v-for="(c, j) in columns"
                  :key="c.key"
                  class="num"
                  :class="{ 'cell-none': r.values[j] === '' }"
                  role="cell"
                  :data-label="columnLabel(c)"
                >
                  {{ r.values[j] === '' ? '' : amt(r.values[j]) }}
                </td>
              </template>
            </tr>
          </tbody>
        </table>
      </Card>

      <!-- The classification behind every line, for the accountant. -->
      <Card class="p-4 space-y-3" data-test="cf-basis">
        <h2 class="font-semibold text-lg">{{ t('cf.basis.title') }}</h2>
        <p class="text-sm">
          {{
            t('cf.basis.chart', {
              chart: cf.data.value.basis.chart,
              cash: cf.data.value.basis.cashAccounts.join(', '),
            })
          }}
        </p>
        <details>
          <summary class="cursor-pointer link">
            {{
              t('cf.basis.accounts', {
                count: cf.data.value.basis.accounts.length,
              })
            }}
          </summary>
          <table
            class="tbl tbl-cards tbl-cards-wide mt-2"
            role="table"
            data-test="cf-basis-accounts"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('doc.col.account') }}</th>
                <th role="columnheader">{{ t('cf.basis.section') }}</th>
                <th role="columnheader">{{ t('cf.basis.source') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="a in cf.data.value.basis.accounts"
                :key="a.account"
                role="row"
              >
                <td class="break-words" role="cell">{{ a.account }}</td>
                <td role="cell" :data-label="t('cf.basis.section')">
                  {{ t(`cf.section.${a.section}`)
                  }}{{ a.line ? ` · ${cfLineText(a.line)}` : '' }}
                </td>
                <td role="cell" :data-label="t('cf.basis.source')">
                  {{ t(`cf.source.${a.source}`) }}
                </td>
              </tr>
            </tbody>
          </table>
        </details>
        <p
          v-if="cf.data.value.basis.unclassified.length"
          class="text-sm font-semibold"
          data-test="cf-basis-unclassified"
        >
          {{
            t('cf.basis.unclassified', {
              count: cf.data.value.basis.unclassified.length,
            })
          }}
        </p>
        <p class="text-sm text-text-muted">
          {{
            t('cf.basis.entries', {
              closing: cf.data.value.basis.closingEntries.length,
              revaluation: cf.data.value.basis.revaluationEntries.length,
              settings: cf.data.value.basis.settings.length,
            })
          }}
        </p>
      </Card>
    </template>
  </main>
</template>
