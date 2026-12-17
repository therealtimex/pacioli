<script setup lang="ts">
/**
 * Home's charts (#26) for the fiscal year so far: income and expenses by
 * month, net profit by month, and the bank accounts' cash at each month
 * end. Read-only views only (lib/charts.ts says which figure comes from
 * where). Each chart's numbers are in a table under it, behind "Show the
 * figures", for screen readers and the keyboard; the figures are the
 * views' own. Home mounts this after the approvals and bank sections load.
 *
 * Task hm6 (G3 area 6, the Home Screen): it's Home's "Year so far": the
 * four figures first (income, expenses, net profit for the year so far,
 * from the same profit and loss; cash in bank from Home's bank read), then
 * net profit by month at full width, then income and expenses and cash
 * side by side from 960 px of content (Product/UX PRODUCTUX-1 P2: all
 * three kept).
 *
 * Task vn12 piece 7: in an owner's menu (a household, a landlord, a
 * micro-enterprise) the income, expenses and net profit cards also say this
 * month's figure and open the owner's own book (lib/ownerBooks), with one
 * line and Profit and loss under them.
 */
import { computed, onMounted } from 'vue';
import {
  cashMonths,
  compactNumber,
  fiscalYearToDate,
  profitMonths,
  shortMonth,
  type ChartSeries,
} from '../lib/charts';
import { bookCode, type BookSummary } from '../lib/accountingBooks';
import { isLandlord } from '../lib/landlord';
import { hasOwnerMenu } from '../lib/nav';
import { ownerBooks } from '../lib/ownerBooks';
import type { ProfitAndLoss } from '../lib/statements';
import type { LedgerView } from '../lib/views';
import { session, t, tn } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { amt, day, periodText, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { sumUnits, toUnits, unitsToString } from '../lib/money';
import Alert from './ui/Alert.vue';
import EmptyState from './ui/EmptyState.vue';
import Skeleton from './ui/Skeleton.vue';
import ChartSvg from './ChartSvg.vue';

const props = defineProps<{
  fiscalYearStart: string | null;
  fiscalYearEnd: string | null;
  currency: string;
  /** The bank accounts Home shows, by name. */
  bankAccounts: string[];
  /** The bank view failed: no cash chart (Home says why above). */
  bankFailed?: boolean;
  /** Cash in bank today, in the books (Home's bank read); null: unknown. */
  cash?: { amount: string; accounts: number } | null;
}>();

const range = computed(() =>
  fiscalYearToDate(props.fiscalYearStart, props.fiscalYearEnd, today())
);
const data = useLoad(async () => {
  const r = range.value;
  if (!r) return null;
  const [pl, ...ledgers] = await Promise.all([
    api
      .view<{ profitAndLoss: ProfitAndLoss }>(token(), 'profit-and-loss', {
        from: r.from,
        to: r.to,
        periodicity: 'monthly',
      })
      .then((x) => x.profitAndLoss),
    ...props.bankAccounts.map((account) =>
      api
        .view<{ ledger: LedgerView }>(token(), 'ledger', {
          account,
          from: r.from,
          to: r.to,
        })
        .then((x) => x.ledger)
    ),
  ]);
  const profit = profitMonths(pl);
  return { profit, cash: cashMonths(profit.months, ledgers) };
});
onMounted(data.load);

/**
 * The owner's books, read apart: the figures don't wait for them, and
 * without an answer there's no link and no line. A landlord's income is on
 * their own page.
 */
const owner = computed(hasOwnerMenu);
const books = useLoad(async () => {
  if (!owner.value) return null;
  if (isLandlord(session.companyView)) return { income: null, expense: null };
  const { accountingBooks } = await api.view<{
    accountingBooks: { books: BookSummary[] };
  }>(token(), 'accounting-books', { asOf: today() });
  return ownerBooks(accountingBooks.books);
});
onMounted(books.load);
/** Where a figure's card leads: a book, the landlord's page, or nowhere. */
function leadsTo(key: string) {
  const b = books.data.value;
  if (!b) return null;
  if (key === 'income' && isLandlord(session.companyView))
    return { to: { name: 'landlord' }, label: t('nav.landlord') };
  const id = key === 'income' ? b.income : b.expense;
  return id
    ? {
        to: { name: 'accounting-books', query: { book: id } },
        label: t('home.year.openBook', { book: bookCode(id) }),
      }
    : null;
}
/**
 * What to say of the books, beside Profit and loss. That none of expenses
 * is kept only when a revenue book in force shows it: with no tax status or
 * group set yet (and for a landlord) nothing says which books the rules
 * ask for, so nothing is said of them (verifier, vn12 piece 7).
 */
const booksLine = computed(() => {
  const b = books.data.value;
  if (b?.expense) return 'home.year.booksDiffer';
  return b?.income ? 'home.year.noExpenseBook' : null;
});

/**
 * #76 S4-2: a year with no income, no expense and no cash yet draws no
 * chart (its axes would read 0–1): an empty state says what to do next.
 */
const empty = computed(() => {
  const d = data.data.value;
  if (!d) return false;
  const zero = (v: string) => !v || toUnits(v) === 0n;
  return [d.profit.income, d.profit.expense, d.profit.net, d.cash.total].every(
    (vs) => vs.every(zero)
  );
});

/** The four figures (the Figures pattern), from the year's months. */
const figures = computed(() => {
  const p = data.data.value?.profit;
  if (!p) return [];
  const total = (vs: string[]) => unitsToString(sumUnits(vs));
  // This month's, the last of the year's months so far.
  const month = (vs: string[]) =>
    owner.value && vs.length ? vs[vs.length - 1] || '0' : null;
  const losses = p.net.filter((v) => (toUnits(v) ?? 0n) < 0n).length;
  const out = [
    { key: 'income', label: t('home.year.income'), amount: total(p.income), note: t('home.year.toDate'), month: month(p.income) },
    { key: 'expense', label: t('home.year.expense'), amount: total(p.expense), note: t('home.year.toDate'), month: month(p.expense) },
    {
      key: 'net',
      label: t('home.year.net'),
      amount: total(p.net),
      note: losses ? tn('home.year.lossMonths', losses) : t('home.year.noLoss'),
      month: month(p.net),
    },
  ];
  if (props.cash)
    out.push({
      key: 'cash',
      label: t('home.year.cash'),
      amount: props.cash.amount,
      note: tn('home.year.cashNote', props.cash.accounts),
      month: null,
    });
  return out;
});

const lang = computed(() => session.lang);
const categories = computed(() =>
  (data.data.value?.profit.months ?? []).map((m) => ({
    short: shortMonth(m, lang.value),
    long: periodText(m.label),
  }))
);
const tick = (n: number) => compactNumber(n, lang.value);
const format = (v: string) => amt(v);

const incomeSeries = computed<ChartSeries[]>(() => {
  const p = data.data.value?.profit;
  if (!p) return [];
  return [
    { key: 'income', label: t('chart.income'), kind: 'bar', tone: 1, values: p.income },
    { key: 'expense', label: t('chart.expense'), kind: 'bar', tone: 2, hatch: true, values: p.expense },
  ];
});
const netSeries = computed<ChartSeries[]>(() => {
  const p = data.data.value?.profit;
  // G3 S8: a month with a loss in red (lossTone), below the line.
  return p
    ? [{ key: 'net', label: t('chart.net'), kind: 'bar', tone: 3, lossTone: 'danger', values: p.net }]
    : [];
});
const cashSeries = computed<ChartSeries[]>(() => {
  const c = data.data.value?.cash;
  return c
    ? [{ key: 'cash', label: t('chart.cash'), kind: 'line', tone: 1, values: c.total }]
    : [];
});
</script>

<template>
  <section
    class="space-y-4"
    data-test="home-charts"
    aria-labelledby="charts-title"
  >
    <div class="space-y-1">
      <h2 id="charts-title" class="font-semibold text-lg">
        {{ t('home.year.title') }}
      </h2>
      <p
        v-if="range"
        class="text-sm text-text-muted tnum"
        data-test="charts-range"
      >
        {{
          t(plain('chart.range'), { from: range.from, to: range.to, currency })
        }}
      </p>
    </div>
    <p v-if="!range" class="text-text-muted">{{ t('chart.notStarted') }}</p>
    <Alert v-if="data.error.value" tone="error">{{ data.error.value }}</Alert>
    <Skeleton
      v-if="data.loading.value && !data.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <EmptyState v-if="empty" icon="folder-open" data-test="charts-empty">
      {{ t('chart.empty') }}
      <template #description>
        {{ t('chart.emptyNext') }}
        <router-link
          :to="{ name: 'list' }"
          class="link"
          data-test="charts-empty-next"
          >{{ t('chart.emptyLink') }}</router-link
        >
      </template>
    </EmptyState>
    <template v-if="data.data.value && !empty">
      <ul
        class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        role="list"
        data-test="home-figures"
      >
        <li
          v-for="f in figures"
          :key="f.key"
          class="ui-card p-4 space-y-1"
          :data-figure="f.key"
          data-test="figure"
        >
          <p class="text-sm text-text-muted">{{ f.label }}</p>
          <p class="text-figure font-semibold tnum">
            <span class="whitespace-nowrap">{{ amt(f.amount) }}</span
            >{{ ' '
            }}<span class="text-sm font-normal text-text-muted">{{
              currency
            }}</span>
          </p>
          <p class="text-sm text-text-muted">{{ f.note }}</p>
          <p v-if="f.month !== null" class="text-sm" data-test="figure-month">
            {{ t('home.year.thisMonth') }}{{ ' '
            }}<span class="whitespace-nowrap tnum font-medium"
              >{{ amt(f.month) }} {{ currency }}</span
            >
          </p>
          <router-link
            v-if="f.month !== null && leadsTo(f.key)"
            :to="leadsTo(f.key)!.to"
            class="link text-sm"
            data-test="figure-book"
            >{{ leadsTo(f.key)!.label }}</router-link
          >
        </li>
      </ul>
      <p v-if="books.data.value" class="text-sm" data-test="figures-books">
        <template v-if="booksLine">{{ t(booksLine) }}{{ ' ' }}</template>
        <router-link
          :to="{ name: 'profit-and-loss' }"
          class="link"
          data-test="figures-pl"
          >{{ t('home.year.openPl') }}</router-link
        >
      </p>
      <!-- 1. Net profit by month, at full width (the Home Screen). -->
      <figure class="space-y-2 min-w-0" data-test="chart-net">
        <figcaption id="chart-net-caption" class="font-medium">
          {{ t('chart.netByMonth') }}
        </figcaption>
        <p class="text-sm text-text-muted">{{ t('chart.netHint') }}</p>
        <ChartSvg
          id-base="chart-net"
          labelledby="chart-net-caption"
          :categories="categories"
          :series="netSeries"
          :tick="tick"
          :format="format"
        />
        <details data-test="chart-net-figures">
          <summary class="link cursor-pointer text-sm">
            {{ t('chart.figures') }}
          </summary>
          <div
            class="overflow-x-auto mt-2"
            role="region"
            tabindex="0"
            :aria-label="t('statement.frame', { title: t('chart.netByMonth') })"
          >
            <table
              class="tbl tbl-cards"
              role="table"
              data-test="chart-net-table"
            >
              <caption class="sr-only">
                {{
                  t('chart.netByMonth')
                }}
              </caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('chart.month') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('chart.net') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr v-for="(c, i) in categories" :key="i" role="row">
                  <td class="tnum whitespace-nowrap" role="cell">
                    {{ c.long }}
                  </td>
                  <td class="num" role="cell" :data-label="t('chart.net')">
                    {{ amt(data.data.value.profit.net[i]) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </figure>

      <div class="grid gap-6 home-chart-pair">
        <!-- 2. Income and expenses by month. -->
        <figure class="space-y-2 min-w-0" data-test="chart-income">
          <figcaption id="chart-income-caption" class="font-medium">
            {{ t('chart.incomeExpense') }}
          </figcaption>
          <ul class="chart-legend" :aria-label="t('chart.legend')">
            <li>
              <svg width="16" height="12" aria-hidden="true">
                <rect
                  x="0.75"
                  y="0.75"
                  width="14.5"
                  height="10.5"
                  class="chart-fill-1 chart-stroke-1"
                  stroke-width="1.5"
                />
              </svg>
              {{ t('chart.income') }}
            </li>
            <li>
              <svg width="16" height="12" aria-hidden="true">
                <rect
                  x="0.75"
                  y="0.75"
                  width="14.5"
                  height="10.5"
                  fill="url(#chart-income-hatch-2)"
                  class="chart-stroke-2"
                  stroke-width="1.5"
                />
              </svg>
              {{ t('chart.expenseHatched') }}
            </li>
          </ul>
          <ChartSvg
            id-base="chart-income"
            labelledby="chart-income-caption"
            :categories="categories"
            :series="incomeSeries"
            :tick="tick"
            :format="format"
          />
          <details data-test="chart-income-figures">
            <summary class="link cursor-pointer text-sm">
              {{ t('chart.figures') }}
            </summary>
            <div
              class="overflow-x-auto mt-2"
              role="region"
              tabindex="0"
              :aria-label="
                t('statement.frame', { title: t('chart.incomeExpense') })
              "
            >
              <table
                class="tbl tbl-cards"
                role="table"
                data-test="chart-income-table"
              >
                <caption class="sr-only">
                  {{
                    t('chart.incomeExpense')
                  }}
                </caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('chart.month') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('chart.income') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('chart.expense') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr v-for="(c, i) in categories" :key="i" role="row">
                    <td class="tnum whitespace-nowrap" role="cell">
                      {{ c.long }}
                    </td>
                    <td class="num" role="cell" :data-label="t('chart.income')">
                      {{ amt(data.data.value.profit.income[i]) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('chart.expense')"
                    >
                      {{ amt(data.data.value.profit.expense[i]) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </figure>

        <!-- 3. Cash in the bank accounts at each month end. -->
        <figure class="space-y-2 min-w-0" data-test="chart-cash">
          <figcaption id="chart-cash-caption" class="font-medium">
            {{ t('chart.cashByMonth') }}
          </figcaption>
          <p class="text-sm text-text-muted">
            {{
              bankFailed
                ? t('chart.bankFailed')
                : bankAccounts.length
                ? t('chart.cashHint')
                : t('chart.noBank')
            }}
          </p>
          <template v-if="bankAccounts.length">
            <ChartSvg
              id-base="chart-cash"
              labelledby="chart-cash-caption"
              :categories="categories"
              :series="cashSeries"
              :tick="tick"
              :format="format"
            />
            <details data-test="chart-cash-figures">
              <summary class="link cursor-pointer text-sm">
                {{ t('chart.figures') }}
              </summary>
              <div
                class="overflow-x-auto mt-2"
                role="region"
                tabindex="0"
                :aria-label="
                  t('statement.frame', { title: t('chart.cashByMonth') })
                "
              >
                <table
                  class="tbl tbl-cards"
                  role="table"
                  data-test="chart-cash-table"
                >
                  <caption class="sr-only">
                    {{
                      t('chart.cashByMonth')
                    }}
                  </caption>
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">{{ t('chart.monthEnd') }}</th>
                      <th
                        v-for="a in data.data.value.cash.accounts"
                        :key="a"
                        class="num th-wrap"
                        role="columnheader"
                      >
                        {{ a }}
                      </th>
                      <th class="num" role="columnheader">
                        {{ t('chart.total') }}
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="(m, i) in data.data.value.profit.months"
                      :key="i"
                      role="row"
                    >
                      <td class="tnum whitespace-nowrap" role="cell">
                        {{ day(m.toDate) }}
                      </td>
                      <td
                        v-for="(a, j) in data.data.value.cash.accounts"
                        :key="a"
                        class="num"
                        role="cell"
                        :data-label="a"
                      >
                        {{ amt(data.data.value.cash.byAccount[i][j]) }}
                      </td>
                      <td
                        class="num font-semibold"
                        role="cell"
                        :data-label="t('chart.total')"
                      >
                        {{ amt(data.data.value.cash.total[i]) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </template>
        </figure>
      </div>
    </template>
  </section>
</template>

<style>
/* Net profit and cash side by side from 960 px of the page's content, not
   of the window (G3 S10d; docs/design.md, Widths): at 1024 px with the
   sidebar open each half was too narrow for the cash table's figures. */
@container content (min-width: 960px) {
  .home-chart-pair {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  font-size: 0.875rem;
}
.chart-legend li {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
}
</style>
