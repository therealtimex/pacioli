<script setup lang="ts">
/**
 * Profit and loss (#2): periods as columns, the total, and with a
 * comparison its periods and total, as the view gives them (not re-paired:
 * see plColumns). Income, its total, expense, its total, net profit; the
 * account tree indented, groups in bold. A table from 640 px; labelled
 * cards below.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { csvFileName, plColumns, plRows, type ProfitAndLoss } from '../lib/statements';
import { t } from '../lib/session';
import { amt } from '../lib/format';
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
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const PERIODICITY = ['monthly', 'quarterly', 'yearly'] as const;
const COMPARE = ['none', 'previousPeriod', 'previousYear'] as const;
const period = usePeriod();
const periodicity = computed(() =>
  (PERIODICITY as readonly string[]).includes(String(route.query.periodicity))
    ? String(route.query.periodicity)
    : 'monthly'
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
const pl = useLoad(
  async () =>
    (await api.view<{ profitAndLoss: ProfitAndLoss }>(token(), 'profit-and-loss', params()))
      .profitAndLoss
);
const columns = computed(() => (pl.data.value ? plColumns(pl.data.value) : []));
const rows = computed(() => (pl.data.value ? plRows(pl.data.value) : []));
/** "2026-10-15..2026-11-14" reads "2026-10-15 – 2026-11-14" and may wrap. */
const periodLabel = (label: string) => label.replace('..', ' – ');
const columnLabel = (c: { label: string; labelKey?: boolean; comparative: boolean }) => {
  const text = c.labelKey ? t(c.label) : periodLabel(c.label);
  return c.comparative && !c.labelKey ? t('pl.compareColumn', { label: text }) : text;
};
async function csv() {
  return (
    await api.view<{ profitAndLoss: ProfitAndLoss }>(token(), 'profit-and-loss', params('csv'))
  ).profitAndLoss.csv;
}
function setQuery(key: string, value: string) {
  void router.replace({ query: { ...route.query, [key]: value } });
}
onMounted(pl.load);
watch([period, periodicity, compare], () => void pl.load());
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="profit-and-loss"
  >
    <h1 class="text-2xl font-semibold">{{ t('pl.title') }}</h1>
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
        id-base="pl-periodicity"
        controls="pl-panel"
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
        id-base="pl-compare"
        controls="pl-panel"
        @update:model-value="(v) => setQuery('compare', v)"
      />
      <CsvButton
        :fetch-csv="csv"
        :file-name="
          csvFileName(
            'profit-and-loss',
            period.from,
            period.to,
            periodicity,
            compare === 'none' ? null : compare
          )
        "
      />
    </div>
    <Alert v-if="pl.error.value" tone="error">{{ pl.error.value }}</Alert>
    <Skeleton
      v-if="pl.loading.value && !pl.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <p
      v-if="pl.data.value?.comparative"
      class="text-sm text-text-muted"
      data-test="pl-compare-range"
    >
      {{
        t('pl.compareRange', {
          from: pl.data.value.comparative.fromDate,
          to: pl.data.value.comparative.toDate,
        })
      }}
    </p>
    <Card
      v-if="pl.data.value"
      id="pl-panel"
      tabindex="0"
      as="div"
      class="overflow-x-auto"
      role="tabpanel"
      :aria-labelledby="`pl-periodicity-${periodicity}`"
    >
      <!-- Up to 639 px one card per row: the account, then every column
           labelled with its period. -->
      <table
        class="tbl tbl-cards tbl-cards-wide tbl-sticky"
        role="table"
        data-test="pl-table"
      >
        <thead role="rowgroup">
          <!-- With a comparison, a first row names the two groups of
               columns, so each column's own header is just its period. -->
          <tr v-if="pl.data.value.comparative" role="row">
            <th role="columnheader" rowspan="2" class="cell-account">
              {{ t('pl.account') }}
            </th>
            <th
              role="columnheader"
              class="text-center"
              :colspan="pl.data.value.periods.length + 1"
            >
              {{
                t('pl.range', {
                  from: pl.data.value.fromDate,
                  to: pl.data.value.toDate,
                })
              }}
            </th>
            <th
              role="columnheader"
              class="text-center text-text-muted"
              :colspan="pl.data.value.comparative.periods.length + 1"
            >
              {{
                t('pl.compareGroup', {
                  from: pl.data.value.comparative.fromDate,
                  to: pl.data.value.comparative.toDate,
                })
              }}
            </th>
          </tr>
          <tr role="row">
            <th
              v-if="!pl.data.value.comparative"
              role="columnheader"
              class="cell-account"
            >
              {{ t('pl.account') }}
            </th>
            <th
              v-for="c in columns"
              :key="c.key"
              class="num"
              :class="c.comparative ? 'text-text-muted' : ''"
              role="columnheader"
            >
              <span v-if="c.labelKey" class="th-wrap">{{ t(c.label) }}</span>
              <!-- A range wraps at its dash, never inside a date. -->
              <span v-else class="th-wrap"
                ><template v-for="(d, k) in c.label.split('..')" :key="k"
                  ><template v-if="k">{{ ' – ' }}</template
                  ><span class="whitespace-nowrap">{{ d }}</span></template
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
              'font-semibold': r.isGroup,
              'bg-surface-subtle': r.kind !== 'account',
              'font-bold': r.kind === 'net',
            }"
            :data-kind="r.kind"
            data-test="pl-row"
          >
            <td role="cell" class="cell-account">
              <span
                class="inline-block"
                :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                >{{ r.labelKey ? t(r.label) : r.label }}</span
              >
            </td>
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
          </tr>
        </tbody>
      </table>
    </Card>
  </main>
</template>
