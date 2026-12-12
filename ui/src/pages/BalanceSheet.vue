<script setup lang="ts">
/**
 * Balance sheet (#3) as at a date: assets, liabilities, equity with the
 * profit brought forward and the profit for the period as rows of their
 * own, the totals, and whether it balances (said as plainly as an
 * unbalanced batch). An optional comparison column. A table from 640 px;
 * labelled cards below.
 *
 * #72 R1: one bar (As at, Compare with), applied at once; the period start
 * is the fiscal year's (Product/UX: the field is gone; a link may still
 * carry `periodStart`). R2: every
 * account's balance opens its ledger from the period start to the date
 * (the view's `ledger`), and the profit for the period opens the P&L.
 *
 * #90: a pack company's net assets, without and with donor restrictions,
 * as two rows under the total (`equity.netAssets`, and the comparison's).
 *
 * ui r186 (issue 104 P6, core r138): an association's balance sheet by
 * fund (`groupBy=fund`, Columns "By fund"): one column per fund
 * (components/FundStatement.vue); when a fund doesn't balance, which one
 * (Product/UX words-r186 S18). No comparison by fund.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  bsRows,
  csvFileName,
  ledgerLink,
  profitLink,
  type BalanceRow,
  type BalanceSheet,
} from '../lib/statements';
import { session, t } from '../lib/session';
import {
  fundPositionRows,
  isAssociation,
  isByFund,
  notBalancedWords,
} from '../lib/association';
import type { FundBalanceSheetAnswer } from '../lib/association';
import { amt, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import CsvButton from '../components/CsvButton.vue';
import StatementBar from '../components/StatementBar.vue';
import FundStatement from '../components/FundStatement.vue';

const route = useRoute();
const router = useRouter();
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const COMPARE = ['none', 'previousPeriodEnd', 'sameDateLastYear', 'date'] as const;
const period = usePeriod();
const q = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '');
const asAt = computed(() => q('date') || (period.value.to < today() ? period.value.to : today()));
const compare = computed(() =>
  (COMPARE as readonly string[]).includes(q('compare')) ? q('compare') : 'none'
);

/** ui r186: by fund, for an association only. */
const byFundOffered = computed(() => isAssociation(session.companyView));
const columns = computed(() =>
  byFundOffered.value && q('groupBy') === 'fund' ? 'fund' : 'none'
);

// #72 R1: every change applies at once.
function setBar(key: string, v: string) {
  const query: Record<string, unknown> = { ...route.query };
  if (key === 'date') query.date = v;
  else if (key === 'columns') {
    query.groupBy = v === 'fund' ? 'fund' : undefined;
    if (v === 'fund') {
      query.compare = undefined;
      query.compareDate = undefined;
    }
  }
  else if (key === 'compare') {
    query.compare = v === 'none' ? undefined : v;
    if (v !== 'date') query.compareDate = undefined;
  } else if (key === 'compareDate') query.compareDate = v;
  void router.replace({ query: query as Record<string, string> });
}
/** #72 R2: where a balance goes: its ledger, or for the profit the P&L. */
function figureLink(r: BalanceRow, comparative: boolean) {
  const b = bsData.value;
  // #90: net assets by class is a split of the total, with no ledger behind it.
  if (!b || r.kind === 'netAssets') return null;
  if (r.kind === 'profit')
    return profitLink(comparative ? r.comparativeProfit : r.profit);
  return ledgerLink(
    r.account,
    comparative ? b.comparative?.ledger : b.ledger,
    { via: 'bs', back: route.query }
  );
}

const params = (format?: string) =>
  columns.value === 'fund'
    ? { date: asAt.value, groupBy: 'fund' }
    : {
  date: asAt.value,
  periodStart: q('periodStart') || undefined,
  compare: compare.value === 'none' || compare.value === 'date' ? undefined : compare.value,
  compareDate: compare.value === 'date' ? q('compareDate') || undefined : undefined,
  format,
};
const bs = useLoad(
  async () =>
    (
      await api.view<{ balanceSheet: BalanceSheet | FundBalanceSheetAnswer }>(
        token(),
        'balance-sheet',
        params()
      )
    ).balanceSheet
);
/** ui r186: the balance sheet by fund, or null. */
const byFund = computed(() =>
  isByFund(bs.data.value) ? (bs.data.value as FundBalanceSheetAnswer) : null
);
const fundRows = computed(() =>
  byFund.value ? fundPositionRows(byFund.value, t, session.lang) : []
);
const fundOff = computed(() =>
  byFund.value ? notBalancedWords(byFund.value, t, (v) => amt(v), session.lang) : ''
);
/** The balance sheet as before (not by fund). */
const bsData = computed(() =>
  bs.data.value && !isByFund(bs.data.value)
    ? (bs.data.value as BalanceSheet)
    : null
);
const rows = computed(() => (bsData.value ? bsRows(bsData.value) : []));
const hasCompare = computed(() => Boolean(bsData.value?.comparative));
async function csv() {
  return (await api.view<{ balanceSheet: BalanceSheet }>(token(), 'balance-sheet', params('csv'))).balanceSheet.csv;
}
onMounted(bs.load);
watch(
  [
    asAt,
    compare,
    columns,
    () => route.query.periodStart,
    () => route.query.compareDate,
  ],
  () => void bs.load()
);
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="balance-sheet"
  >
    <h1 class="text-2xl font-semibold">{{ t('bs.title') }}</h1>
    <StatementBar
      id-base="bs"
      :date="asAt"
      :compare="columns === 'fund' ? 'none' : compare"
      :compare-options="columns === 'fund' ? [] : COMPARE"
      compare-words="bs.compare"
      :compare-date="q('compareDate')"
      :columns="byFundOffered ? columns : undefined"
      :column-options="byFundOffered ? ['none', 'fund'] : []"
      @set="setBar"
    >
      <CsvButton
        v-if="columns !== 'fund'"
        :fetch-csv="csv"
        :file-name="
          csvFileName(
            'balance-sheet',
            asAt,
            compare === 'none'
              ? null
              : compare === 'date'
              ? q('compareDate')
              : compare
          )
        "
      />
    </StatementBar>
    <Alert v-if="bs.error.value" tone="error">{{ bs.error.value }}</Alert>
    <Skeleton
      v-if="bs.loading.value && !bs.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <!-- ui r186 (issue 104 P6): an association's balance sheet by fund. -->
    <template v-if="byFund">
      <h2 class="text-lg font-semibold" data-test="fund-statement-title">
        {{ t('fundStmt.bsTitle') }}
      </h2>
      <Alert v-if="fundOff" tone="error" data-test="fund-not-balanced">{{
        fundOff
      }}</Alert>
      <FundStatement
        id-base="bs-fund"
        :title="t('fundStmt.bsTitle')"
        :columns="byFund.columns"
        :rows="fundRows"
      />
    </template>
    <template v-else-if="bsData">
      <!-- Whether it balances: plain, as an unbalanced batch is. -->
      <Alert v-if="bsData.balanced" tone="ok" data-test="bs-balanced">
        {{
          t('bs.balanced', {
            assets: amt(bsData.totalAsset),
            both: amt(bsData.totalLiabilityAndEquity),
          })
        }}
      </Alert>
      <Alert v-else tone="error" data-test="bs-unbalanced">
        <strong
          >⚠
          {{
            t('bs.unbalanced', {
              assets: amt(bsData.totalAsset),
              both: amt(bsData.totalLiabilityAndEquity),
            })
          }}</strong
        >
      </Alert>
      <Alert
        v-if="bsData.comparative && !bsData.comparative.balanced"
        tone="error"
        data-test="bs-compare-unbalanced"
      >
        <strong
          >⚠
          {{
            t('bs.compareUnbalanced', { date: bsData.comparative.date })
          }}</strong
        >
      </Alert>
      <p class="text-sm text-text-muted" data-test="bs-dates">
        {{
          t('bs.asAt', {
            date: bsData.date,
            start: bsData.periodStart,
          })
        }}
        <template v-if="bsData.comparative">
          · {{ t('bs.compareAsAt', { date: bsData.comparative.date }) }}
        </template>
      </p>
      <Card
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="t('statement.frame', { title: t('bs.title') })"
        data-test="statement-frame"
      >
        <table
          class="tbl tbl-statement tbl-cards tbl-cards-wide"
          role="table"
          data-test="bs-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('pl.account') }}</th>
              <th class="num" role="columnheader">
                {{ t('bs.balance', { date: bsData.date }) }}
              </th>
              <th
                v-if="hasCompare"
                class="num text-text-muted"
                role="columnheader"
              >
                {{
                  t('bs.balance', {
                    date: bsData.comparative?.date ?? '',
                  })
                }}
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
                'bg-surface-subtle':
                  r.kind === 'section' ||
                  r.kind === 'total' ||
                  r.kind === 'grand',
                'font-bold': r.kind === 'grand',
              }"
              :data-kind="r.kind"
              data-test="bs-row"
            >
              <td role="cell">
                <span
                  class="inline-block"
                  :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
                  >{{ r.labelKey ? t(r.label) : r.label }}</span
                >
              </td>
              <td
                class="num"
                :class="{ 'cell-none': r.kind === 'section' }"
                role="cell"
                :data-label="t('bs.balance', { date: bsData.date })"
              >
                <router-link
                  v-if="r.kind !== 'section' && figureLink(r, false)"
                  :to="figureLink(r, false)!"
                  class="fig-link"
                  :aria-label="
                    t(
                      r.kind === 'profit'
                        ? 'statement.openPl'
                        : 'statement.openLedger',
                      {
                        amount: amt(r.balance),
                        account: r.account ?? '',
                        column: t('bs.balance', { date: bsData.date }),
                      }
                    )
                  "
                  data-test="bs-figure-link"
                  >{{ amt(r.balance) }}</router-link
                >
                <template v-else>{{
                  r.kind === 'section' ? '' : amt(r.balance)
                }}</template>
              </td>
              <td
                v-if="hasCompare"
                class="num"
                :class="{
                  'cell-none': r.kind === 'section' || r.comparative === '',
                }"
                role="cell"
                :data-label="
                  t('bs.balance', {
                    date: bsData.comparative?.date ?? '',
                  })
                "
              >
                <router-link
                  v-if="
                    r.kind !== 'section' &&
                    r.comparative !== '' &&
                    figureLink(r, true)
                  "
                  :to="figureLink(r, true)!"
                  class="fig-link"
                  :aria-label="
                    t(
                      r.kind === 'profit'
                        ? 'statement.openPl'
                        : 'statement.openLedger',
                      {
                        amount: amt(r.comparative),
                        account: r.account ?? '',
                        column: t('bs.balance', {
                          date: bsData.comparative?.date ?? '',
                        }),
                      }
                    )
                  "
                  data-test="bs-figure-link"
                  >{{ amt(r.comparative) }}</router-link
                >
                <template v-else>{{
                  r.kind === 'section' || r.comparative === ''
                    ? ''
                    : amt(r.comparative)
                }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </template>
  </main>
</template>
