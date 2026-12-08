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
import { t } from '../lib/session';
import { amt, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import CsvButton from '../components/CsvButton.vue';
import StatementBar from '../components/StatementBar.vue';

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

// #72 R1: every change applies at once.
function setBar(key: string, v: string) {
  const query: Record<string, unknown> = { ...route.query };
  if (key === 'date') query.date = v;
  else if (key === 'compare') {
    query.compare = v === 'none' ? undefined : v;
    if (v !== 'date') query.compareDate = undefined;
  } else if (key === 'compareDate') query.compareDate = v;
  void router.replace({ query: query as Record<string, string> });
}
/** #72 R2: where a balance goes: its ledger, or for the profit the P&L. */
function figureLink(r: BalanceRow, comparative: boolean) {
  const b = bs.data.value;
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

const params = (format?: string) => ({
  date: asAt.value,
  periodStart: q('periodStart') || undefined,
  compare: compare.value === 'none' || compare.value === 'date' ? undefined : compare.value,
  compareDate: compare.value === 'date' ? q('compareDate') || undefined : undefined,
  format,
});
const bs = useLoad(
  async () => (await api.view<{ balanceSheet: BalanceSheet }>(token(), 'balance-sheet', params())).balanceSheet
);
const rows = computed(() => (bs.data.value ? bsRows(bs.data.value) : []));
const hasCompare = computed(() => Boolean(bs.data.value?.comparative));
async function csv() {
  return (await api.view<{ balanceSheet: BalanceSheet }>(token(), 'balance-sheet', params('csv'))).balanceSheet.csv;
}
onMounted(bs.load);
watch([asAt, compare, () => route.query.periodStart, () => route.query.compareDate], () => void bs.load());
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
      :compare="compare"
      :compare-options="COMPARE"
      compare-words="bs.compare"
      :compare-date="q('compareDate')"
      @set="setBar"
    >
      <CsvButton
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
    <template v-if="bs.data.value">
      <!-- Whether it balances: plain, as an unbalanced batch is. -->
      <Alert v-if="bs.data.value.balanced" tone="ok" data-test="bs-balanced">
        {{
          t('bs.balanced', {
            assets: amt(bs.data.value.totalAsset),
            both: amt(bs.data.value.totalLiabilityAndEquity),
          })
        }}
      </Alert>
      <Alert v-else tone="error" data-test="bs-unbalanced">
        <strong
          >⚠
          {{
            t('bs.unbalanced', {
              assets: amt(bs.data.value.totalAsset),
              both: amt(bs.data.value.totalLiabilityAndEquity),
            })
          }}</strong
        >
      </Alert>
      <Alert
        v-if="bs.data.value.comparative && !bs.data.value.comparative.balanced"
        tone="error"
        data-test="bs-compare-unbalanced"
      >
        <strong
          >⚠
          {{
            t('bs.compareUnbalanced', { date: bs.data.value.comparative.date })
          }}</strong
        >
      </Alert>
      <p class="text-sm text-text-muted" data-test="bs-dates">
        {{
          t('bs.asAt', {
            date: bs.data.value.date,
            start: bs.data.value.periodStart,
          })
        }}
        <template v-if="bs.data.value.comparative">
          · {{ t('bs.compareAsAt', { date: bs.data.value.comparative.date }) }}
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
                {{ t('bs.balance', { date: bs.data.value.date }) }}
              </th>
              <th
                v-if="hasCompare"
                class="num text-text-muted"
                role="columnheader"
              >
                {{
                  t('bs.balance', {
                    date: bs.data.value.comparative?.date ?? '',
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
                :data-label="t('bs.balance', { date: bs.data.value.date })"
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
                        column: t('bs.balance', { date: bs.data.value.date }),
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
                    date: bs.data.value.comparative?.date ?? '',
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
                          date: bs.data.value.comparative?.date ?? '',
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
