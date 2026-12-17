import { h } from 'vue';
import HomeCharts from '../../src/components/HomeCharts.vue';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { HOME_MONTHS, US_YEAR, VN_YEAR } from '../sample/home';
import type { SampleYear } from '../sample/home';
import { defineEntry } from '../types';

const amounts = (v: string[]) => ({ amounts: v });
/** The profit and loss view's answer, by month (the figures Home's Screen shows). */
const profitAndLoss = (y: SampleYear) => ({
  profitAndLoss: {
    fromDate: '2026-01-01',
    toDate: '2026-12-12',
    periodicity: 'monthly',
    currency: y.currency,
    periods: HOME_MONTHS,
    comparative: null,
    income: { accounts: [], total: amounts(y.income) },
    expense: { accounts: [], total: amounts(y.expense) },
    netProfit: amounts(y.net),
  },
});
/** A bank account's ledger: one balance at each month's end, rising to `cash`. */
const ledger = (account: string, y: SampleYear, share: number) => {
  const end = Number(y.cash) * share;
  const lines = HOME_MONTHS.map((m, i) => {
    const v = (end * (0.55 + (0.45 * (i + 1)) / 12)).toFixed(
      y.currency === 'VND' ? 0 : 2
    );
    return {
      date: m.toDate,
      referenceType: 'Payment',
      referenceName: `PAY-${1300 + i}`,
      account,
      party: null,
      remark: null,
      debit: '0',
      credit: '0',
      balance: v,
    };
  });
  return {
    ledger: {
      account,
      isGroup: false,
      accounts: [account],
      rootType: 'Asset',
      currency: y.currency,
      foreignCurrency: null,
      from: '2026-01-01',
      to: '2026-12-12',
      openingBalance: '0',
      totals: { debit: '0', credit: '0' },
      closingBalance: lines[lines.length - 1].balance,
      lines,
    },
  };
};
const zero = (y: SampleYear): SampleYear => ({
  ...y,
  income: y.income.map(() => '0'),
  expense: y.expense.map(() => '0'),
  net: y.net.map(() => '0'),
  cash: '0',
});
const VN_BANKS = ['1121 · Bank account (sample)', '1122 · Savings (sample)'];
const US_BANKS = ['1010 · Operating checking (sample)'];
/** Task vn12 piece 7: a micro-enterprise in tax group 4, its books kept. */
const MICRO_OWNER: SampleSession = {
  ...SIGNED_IN.vnOwner,
  companyView: {
    ...SIGNED_IN.vnOwner.companyView!,
    organizationType: 'micro',
  },
};
const BOOKS = (id: string, kind: string) => ({
  accountingBooks: {
    books: [{ id, applies: true, kept: true, reads: { kind } }],
  },
});
const answers = (
  y: SampleYear,
  banks: string[],
  books?: ReturnType<typeof BOOKS>
): Answers => ({
  view: (
    _token: string,
    route: string,
    params?: Record<string, string | null | undefined>
  ) =>
    route === 'profit-and-loss'
      ? profitAndLoss(y)
      : route === 'ledger'
      ? ledger(
          String(params?.account),
          y,
          banks.indexOf(String(params?.account)) === 0 ? 0.7 : 0.3
        )
      : route === 'accounting-books' && books
      ? books
      : refused(501, 'GALLERY_NO_ANSWER', `api.view ${route}`),
});
const charts =
  (
    a: Answers,
    o: {
      who?: SampleSession;
      currency?: string;
      banks?: string[];
      bankFailed?: boolean;
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...(o.who ?? SIGNED_IN.vnOwner), lang: o.lang }, () =>
      answered(a, () =>
        h(HomeCharts, {
          fiscalYearStart: '2026-01-01',
          fiscalYearEnd: '2026-12-31',
          currency: o.currency ?? 'VND',
          bankAccounts: o.banks ?? VN_BANKS,
          bankFailed: o.bankFailed ?? false,
          cash: o.bankFailed
            ? null
            : {
                amount:
                  (o.currency ?? 'VND') === 'USD' ? US_YEAR.cash : VN_YEAR.cash,
                accounts: (o.banks ?? VN_BANKS).length,
              },
        })
      )
    );

export default defineEntry({
  id: 'home-charts',
  title: 'Home: the year so far, in charts',
  group: 'Statements',
  source: 'HomeCharts.vue',
  about:
    'Home’s year so far (task hm6): the four figures (income, expenses, net profit, cash in bank), then net profit by month at full width, then income and expenses and cash side by side from 960 px of content. The charts for the fiscal year to today: income and expenses, net profit by month (a loss in red, below the line), and cash in the bank accounts at each month’s end. Each has its figures as a table (Show the figures). Here the profit and loss and the bank ledgers are answered from sample data (Home’s Screen figures). A year with nothing posted says what to do first.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'VND: four months with a loss, in red; two bank accounts',
      render: charts(answers(VN_YEAR, VN_BANKS)),
    },
    {
      id: 'owner-books',
      kind: 'other',
      label:
        'A micro-enterprise’s owner: this month and their book of revenue and expenses on three cards',
      alone: true,
      render: charts(
        answers(VN_YEAR, VN_BANKS, BOOKS('VN-S2b-DNSN', 'costs')),
        { who: MICRO_OWNER }
      ),
    },
    {
      id: 'owner-no-expense-book',
      kind: 'other',
      label: 'Tax group 1: a revenue book only, one line says so',
      alone: true,
      render: charts(
        answers(VN_YEAR, VN_BANKS, BOOKS('VN-S1-DNSN', 'revenue')),
        { who: MICRO_OWNER }
      ),
    },
    {
      id: 'usd',
      kind: 'other',
      label: 'USD: one bank account',
      alone: true,
      render: charts(answers(US_YEAR, US_BANKS), {
        who: SIGNED_IN.owner,
        currency: 'USD',
        banks: US_BANKS,
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Show the figures',
      focus: '[data-test=chart-income-figures] summary',
      render: charts(answers(VN_YEAR, VN_BANKS)),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing posted yet: what to do first',
      render: charts(answers(zero(VN_YEAR), VN_BANKS)),
    },
    {
      id: 'no-bank',
      kind: 'disabled',
      label: 'The bank accounts didn’t load: no cash chart (Home says why)',
      render: charts(answers(VN_YEAR, VN_BANKS), { bankFailed: true }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading',
      render: charts({ view: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: charts({ view: refused(0, 'NETWORK', 'offline') }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: charts(answers(VN_YEAR, VN_BANKS), { lang: 'vi' }),
    },
  ],
});
