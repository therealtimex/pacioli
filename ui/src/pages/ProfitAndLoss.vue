<script setup lang="ts">
/**
 * Profit and loss (#2): periods as columns, the total, and with a
 * comparison its periods and total, as the view gives them (not re-paired:
 * see plColumns). Income, its total, expense, its total, net profit; the
 * account tree indented, groups in bold. A table from 640 px; labelled
 * cards below.
 *
 * #90: a company on the US nonprofit pack may show its Statement of
 * Activities by class (`groupBy=netAssetClass`): without and with donor
 * restrictions, the release line +X / −X, the total.
 *
 * ui r186 (issue 104 P6, core r138): an association's statement by fund
 * (`groupBy=fund`): its revenues, expenses and changes in fund balances,
 * one column per fund (components/FundStatement.vue).
 *
 * #72 R1: one bar (Period, Compare with, Columns), applied at once. With
 * no dates in the address the view picks the year to date and the bar
 * shows its dates; one column by default. R2: every figure opens its
 * account's ledger with the column's query (the view's `ledger`).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  csvFileName,
  groupedPlColumns,
  groupedPlRows,
  isGrouped,
  ledgerLink,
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
import { keepsRestrictions } from '../lib/restrictions';
import { fundActivityRows, isAssociation, isByFund } from '../lib/association';
import type { FundProfitAndLossAnswer } from '../lib/association';
import { amt, day, isIsoDate, periodText, today } from '../lib/format';
import { defaultPeriod } from '../lib/views';
import { session } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import StatementBar from '../components/StatementBar.vue';
import FirstYearCompareNote from '../components/FirstYearCompareNote.vue';
import CsvButton from '../components/CsvButton.vue';
import DimensionFilter from '../components/DimensionFilter.vue';
import FundStatement from '../components/FundStatement.vue';

const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
/** #72 R1: one column (the whole range) unless asked. */
const PERIODICITY = ['none', 'monthly', 'quarterly', 'yearly'] as const;
const COMPARE = ['none', 'previousPeriod', 'previousYear'] as const;
/** #42 P4 step 4: columns by period, or by cost centre or project. */
const GROUP_BY = ['none', 'costCenter', 'project'] as const;
/** #90: by net asset class, for a pack company only. */
const byClassOffered = computed(() => keepsRestrictions(session.companyView));
/** ui r186: by fund, for an association only. */
const byFundOffered = computed(() => isAssociation(session.companyView));
/** A date in the address, or '' (then the view picks it). */
const dateQ = (k: string) => {
  const v = route.query[k];
  return typeof v === 'string' && isIsoDate(v) ? v : '';
};
/**
 * #72 R1: the dates shown: the address's, else the view's (the year to
 * date), else, before the first answer, the year so far as the company's
 * fiscal year gives it.
 */
const period = computed(() => {
  const fy = defaultPeriod(session.companyView, today());
  const guess = {
    from: fy.from,
    to: today() < fy.to ? today() : fy.to,
  };
  return {
    from: dateQ('from') || pl.data.value?.fromDate || guess.from,
    to: dateQ('to') || pl.data.value?.toDate || guess.to,
  };
});
/** #72: from the balance sheet's profit, the P&L counts closing entries. */
const withClosing = computed(
  () => route.query.includeClosingEntries === 'true'
);
const periodicity = computed(() =>
  (PERIODICITY as readonly string[]).includes(String(route.query.periodicity))
    ? String(route.query.periodicity)
    : 'none'
);
const compare = computed(() =>
  (COMPARE as readonly string[]).includes(String(route.query.compare))
    ? String(route.query.compare)
    : 'none'
);
const groupBy = computed(() =>
  (GROUP_BY as readonly string[]).includes(String(route.query.groupBy)) ||
  (byClassOffered.value && route.query.groupBy === 'netAssetClass') ||
  (byFundOffered.value && route.query.groupBy === 'fund')
    ? String(route.query.groupBy)
    : 'none'
);
const grouped = computed(() => groupBy.value !== 'none');
/** The bar's Columns: a periodicity, or a cost centre or project. */
const columnsChoice = computed(() =>
  grouped.value ? groupBy.value : periodicity.value
);
/** #42: the filter in the address (a centre or project, or none set). */
const dims = computed(() => dimensionQuery(route.query));
/**
 * By cost centre or project, the view takes no periodicity, comparison or
 * filter (it refuses them): only the dates.
 */
const params = (format?: string) => {
  const dates = {
    from: dateQ('from') || undefined,
    to: dateQ('to') || undefined,
    includeClosingEntries: withClosing.value ? 'true' : undefined,
  };
  return grouped.value
    ? { ...dates, groupBy: groupBy.value, format }
    : {
        ...dates,
        periodicity: periodicity.value,
        compare: compare.value === 'none' ? undefined : compare.value,
        ...dims.value,
        format,
      };
};
const pl = useLoad(
  async () =>
    (
      await api.view<{
        profitAndLoss:
          | ProfitAndLoss
          | GroupedProfitAndLoss
          | FundProfitAndLossAnswer;
      }>(
        token(),
        'profit-and-loss',
        params()
      )
    ).profitAndLoss
);
/** ui r186: the statement by fund, or null. */
const byFund = computed(() =>
  isByFund(pl.data.value) ? (pl.data.value as FundProfitAndLossAnswer) : null
);
const fundRows = computed(() =>
  byFund.value ? fundActivityRows(byFund.value, t, session.lang) : []
);
/** The P&L as the other statements give it (not by fund). */
const plData = computed(() =>
  pl.data.value && !isByFund(pl.data.value)
    ? (pl.data.value as ProfitAndLoss | GroupedProfitAndLoss)
    : null
);
/** The P&L by period (with its comparison), or null when grouped. */
const periodic = computed(() =>
  plData.value && !isGrouped(plData.value) ? plData.value : null
);
const columns = computed(() => {
  const d = plData.value;
  return d ? (isGrouped(d) ? groupedPlColumns(d) : plColumns(d)) : [];
});
const rows = computed(() => {
  const d = plData.value;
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
const columnOptions = computed(() => [
  ...PERIODICITY,
  ...(byClassOffered.value ? ['netAssetClass'] : []),
  ...(byFundOffered.value ? ['fund'] : []),
  ...(hasDims.value ? ['costCenter', 'project'] : []),
]);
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
function setBar(key: string, value: string) {
  if (key === 'columns') {
    const g =
      value === 'costCenter' ||
      value === 'project' ||
      value === 'netAssetClass' ||
      value === 'fund';
    void router.replace({
      query: {
        ...route.query,
        groupBy: g ? value : undefined,
        periodicity: g ? undefined : value,
      },
    });
  } else if (key === 'compare')
    void router.replace({
      query: {
        ...route.query,
        compare: value === 'none' ? undefined : value,
      },
    });
}
/** #72 R2: a figure's ledger (its account, its column's query), or null. */
const link = (account: string | undefined, j: number) =>
  ledgerLink(account, columns.value[j]?.ledger, {
    via: 'pl',
    back: route.query,
  });
onMounted(pl.load);
watch(
  [
    () => dateQ('from'),
    () => dateQ('to'),
    withClosing,
    periodicity,
    compare,
    groupBy,
    () => JSON.stringify(dims.value),
  ],
  () => void pl.load()
);
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="profit-and-loss"
  >
    <h1 class="text-2xl font-semibold">{{ t('pl.title') }}</h1>
    <StatementBar
      id-base="pl"
      :from="period.from"
      :to="period.to"
      :compare="grouped ? 'none' : compare"
      :compare-options="grouped ? [] : COMPARE"
      compare-words="pl.compare"
      :columns="columnsChoice"
      :column-options="columnOptions"
      @set="setBar"
    >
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
            periodicity === 'none' ? null : periodicity,
            compare === 'none' ? null : compare
          )
        "
      />
    </StatementBar>
    <p
      v-if="withClosing"
      class="text-sm text-text-muted"
      data-test="pl-with-closing"
    >
      {{ t('pl.withClosingEntries') }}
    </p>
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
    <FirstYearCompareNote :data="periodic" />
    <!-- #42: by cost centre or project, what the columns are. -->
    <p
      v-if="grouped && !byFund"
      class="text-sm text-text-muted"
      data-test="pl-grouped-note"
    >
      {{ t(`pl.groupedNote.${groupBy}`) }}
    </p>
    <!-- #72 R1: a wide table scrolls in its own frame, not the page. -->
    <!-- ui r186 (issue 104 P6): an association's statement by fund. -->
    <template v-if="byFund">
      <h2 class="text-lg font-semibold" data-test="fund-statement-title">
        {{ t('fundStmt.plTitle') }}
      </h2>
      <FundStatement
        id-base="pl-fund"
        :title="t('fundStmt.plTitle')"
        :columns="byFund.columns"
        :rows="fundRows"
      />
    </template>
    <Card
      v-else-if="plData"
      id="pl-panel"
      tabindex="0"
      as="div"
      class="overflow-x-auto"
      role="region"
      :aria-label="t('statement.frame', { title: t('pl.title') })"
      data-test="statement-frame"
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
                  from: plData.fromDate,
                  to: plData.toDate,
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
              <router-link
                v-if="r.values[j] !== '' && link(r.account, j)"
                :to="link(r.account, j)!"
                class="fig-link"
                :aria-label="
                  t('statement.openLedger', {
                    amount: amt(r.values[j]),
                    account: r.account ?? '',
                    column: columnLabel(c),
                  })
                "
                data-test="pl-figure-link"
                >{{ amt(r.values[j]) }}</router-link
              >
              <template v-else>{{
                r.values[j] === '' ? '' : amt(r.values[j])
              }}</template>
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
  </main>
</template>
