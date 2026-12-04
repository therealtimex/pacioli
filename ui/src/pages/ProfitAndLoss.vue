<script setup lang="ts">
/**
 * Profit and loss (#2): periods as columns, the total, and with a
 * comparison its periods and total, as the view gives them (not re-paired:
 * see plColumns). Income, its total, expense, its total, net profit; the
 * account tree indented, groups in bold. A table from 640 px; labelled
 * cards below.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  csvFileName,
  groupedPlColumns,
  groupedPlRows,
  isGrouped,
  plColumns,
  plRows,
  type GroupedProfitAndLoss,
  type ProfitAndLoss,
} from '../lib/statements';
import {
  dimensionQuery,
  filterOptions,
  readDimensions,
  type DimensionQuery,
} from '../lib/dimensions';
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
import DimensionFilter from '../components/DimensionFilter.vue';

const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const PERIODICITY = ['monthly', 'quarterly', 'yearly'] as const;
const COMPARE = ['none', 'previousPeriod', 'previousYear'] as const;
/** #42 P4 step 4: columns by period, or by cost centre or project. */
const GROUP_BY = ['none', 'costCenter', 'project'] as const;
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
const groupBy = computed(() =>
  (GROUP_BY as readonly string[]).includes(String(route.query.groupBy))
    ? String(route.query.groupBy)
    : 'none'
);
const grouped = computed(() => groupBy.value !== 'none');
/** #42: the filter in the address (a centre or project, or none set). */
const dims = computed(() => dimensionQuery(route.query));
/**
 * By cost centre or project, the view takes no periodicity, comparison or
 * filter (it refuses them): only the dates.
 */
const params = (format?: string) =>
  grouped.value
    ? { from: period.value.from, to: period.value.to, groupBy: groupBy.value, format }
    : {
        from: period.value.from,
        to: period.value.to,
        periodicity: periodicity.value,
        compare: compare.value === 'none' ? undefined : compare.value,
        ...dims.value,
        format,
      };
const pl = useLoad(
  async () =>
    (
      await api.view<{ profitAndLoss: ProfitAndLoss | GroupedProfitAndLoss }>(
        token(),
        'profit-and-loss',
        params()
      )
    ).profitAndLoss
);
/** The P&L by period (with its comparison), or null when grouped. */
const periodic = computed(() =>
  pl.data.value && !isGrouped(pl.data.value) ? pl.data.value : null
);
const columns = computed(() => {
  const d = pl.data.value;
  return d ? (isGrouped(d) ? groupedPlColumns(d) : plColumns(d)) : [];
});
const rows = computed(() => {
  const d = pl.data.value;
  return d ? (isGrouped(d) ? groupedPlRows(d) : plRows(d)) : [];
});
/** The company's centres and projects, for the filter and the columns. */
const dimOptions = ref<ReturnType<typeof filterOptions>>({
  costCenters: [],
  projects: [],
});
const hasDims = computed(
  () => dimOptions.value.costCenters.length + dimOptions.value.projects.length > 0
);
onMounted(async () => {
  try {
    dimOptions.value = filterOptions(
      readDimensions(await api.view<Record<string, unknown>>(token(), 'dimensions'))
    );
  } catch {
    /* no filter offered */
  }
});
function setDims(q: DimensionQuery) {
  void router.replace({
    query: {
      ...route.query,
      costCenter: q.costCenter,
      project: q.project,
      unassigned: q.unassigned,
    },
  });
}
/** "2026-10-15..2026-11-14" reads "2026-10-15 – 2026-11-14" and may wrap. */
const columnLabel = (c: {
  label: string;
  labelKey?: boolean;
  plain?: boolean;
  comparative: boolean;
}) => {
  if (c.plain) return c.label;
  const text = c.labelKey ? t(c.label) : periodText(c.label);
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
watch(
  [period, periodicity, compare, groupBy, () => JSON.stringify(dims.value)],
  () => void pl.load()
);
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
        v-if="hasDims"
        :model-value="groupBy"
        :items="
          GROUP_BY.map((g) => ({
            value: g,
            label: t(`pl.groupBy.${g}`),
            attrs: { 'data-group-by': g },
          }))
        "
        :label="t('pl.groupBy')"
        id-base="pl-group"
        controls="pl-panel"
        @update:model-value="(v) => setQuery('groupBy', v)"
      />
      <Tabs
        v-if="!grouped"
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
        v-if="!grouped"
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
      <DimensionFilter
        v-if="!grouped"
        :query="dims"
        :options="dimOptions"
        id-base="pl-dims"
        @change="setDims"
      />
      <CsvButton
        v-if="!grouped"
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
      v-if="periodic?.comparative"
      class="text-sm text-text-muted"
      data-test="pl-compare-range"
    >
      {{
        t('pl.compareRange', {
          from: periodic.comparative.fromDate,
          to: periodic.comparative.toDate,
        })
      }}
    </p>
    <!-- #42: by cost centre or project, what the columns are. -->
    <p
      v-if="grouped"
      class="text-sm text-text-muted"
      data-test="pl-grouped-note"
    >
      {{ t(`pl.groupedNote.${groupBy}`) }}
    </p>
    <Card
      v-if="pl.data.value"
      id="pl-panel"
      tabindex="0"
      as="div"
      class="overflow-x-auto"
      role="tabpanel"
      :aria-labelledby="
        grouped ? `pl-group-${groupBy}` : `pl-periodicity-${periodicity}`
      "
    >
      <!-- Up to 639 px one card per row: the account, then every column
           labelled with its period. -->
      <table
        class="tbl tbl-statement tbl-cards tbl-cards-wide tbl-sticky"
        role="table"
        data-test="pl-table"
      >
        <thead role="rowgroup">
          <!-- With a comparison, a first row names the two groups of
               columns, so each column's own header is just its period. -->
          <tr v-if="periodic?.comparative" role="row">
            <th role="columnheader" rowspan="2" class="cell-account">
              {{ t('pl.account') }}
            </th>
            <th
              role="columnheader"
              class="text-center"
              :colspan="periodic.periods.length + 1"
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
              :colspan="periodic.comparative.periods.length + 1"
            >
              {{
                t('pl.compareGroup', {
                  from: periodic.comparative.fromDate,
                  to: periodic.comparative.toDate,
                })
              }}
            </th>
          </tr>
          <tr role="row">
            <th
              v-if="!periodic?.comparative"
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
              <span
                v-else-if="c.plain"
                class="th-wrap"
                data-test="pl-dim-column"
                >{{ c.label }}</span
              >
              <!-- A range wraps at its dash, never inside a date. -->
              <span v-else class="th-wrap"
                ><template v-for="(d, k) in c.label.split('..')" :key="k"
                  ><template v-if="k">{{ ' – ' }}</template
                  ><span class="whitespace-nowrap">{{ day(d) }}</span></template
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
