/**
 * Issue 234 round 3 (plan team/task/fp3/plan.md Q1, Q3; lead's L-4): the
 * figures behind compare_whatif and promote_whatif (agent-tools/whatif/
 * compare.ts), without a database. Every name and figure is made up
 * (rule 9).
 */
import test from 'tape';
import type { AccountInfo } from '../budgets/budgets';
import { parseUnits, SCALE, Units, ZERO } from '../decimal';
import {
  compareMonths,
  compareRows,
  Figures,
  lineKey,
  mergeAccounts,
  monthSpan,
  profitOf,
  promoteKeyOf,
  promoteLines,
  PromoteBooks,
  roundToUnit,
} from '../whatif/compare';

const u = (s: string) => parseUnits(s) as Units;
const acc = (
  name: string,
  rootType: string,
  extra: Partial<AccountInfo> = {}
): [string, AccountInfo] => [
  name,
  {
    name,
    accountNumber: null,
    rootType,
    isGroup: false,
    parentAccount: rootType,
    disabled: false,
    currency: null,
    ...extra,
  },
];
const groups = ['Income', 'Expense', 'Asset', 'Liability', 'Equity'].map((r) =>
  acc(r, r, { isGroup: true, parentAccount: null })
);
const chart = new Map<string, AccountInfo>([
  ...groups,
  acc('Sales', 'Income'),
  acc('Wages', 'Expense'),
  acc('Old Rent', 'Expense', { disabled: true }),
  acc('EUR Fees', 'Expense', { currency: 'EUR' }),
  acc('Cash', 'Asset'),
  acc('Loan', 'Liability'),
]);
const books: PromoteBooks = {
  accounts: chart,
  currency: 'USD',
  costCenters: new Map([
    ['Shop', { isGroup: false }],
    ['Regions', { isGroup: true }],
  ]),
  projects: new Set(['Fair']),
  decimals: 2,
};
const fig = (entries: [string, [string, string][]][]): Figures =>
  new Map(
    entries.map(([k, ms]) => [k, new Map(ms.map(([m, a]) => [m, u(a)]))])
  );
const MONTHS = ['2026-01', '2026-02', '2026-03'];

test('months: counted, at most 24', (t) => {
  t.equal(monthSpan('2026-01', '2026-01'), 1, 'one month');
  t.equal(monthSpan('2025-02', '2027-01'), 24, 'twenty-four');
  t.deepEqual(
    compareMonths('2026-11', '2027-02'),
    ['2026-11', '2026-12', '2027-01', '2027-02'],
    'across a year end'
  );
  t.equal(compareMonths('2025-01', '2027-01'), null, '25 months: none');
  t.equal(compareMonths('2026-03', '2026-02'), null, 'backwards: none');
  t.equal(
    compareMonths('2025-02', '2027-01')!.length,
    24,
    '24 months listed, not capped short'
  );
  t.end();
});

test('roundToUnit: half away from zero', (t) => {
  const unit = 10n ** BigInt(SCALE - 2); // 0.01
  const r = (s: string) => roundToUnit(u(s), unit);
  t.equal(r('1.005'), u('1.01'), '1.005 → 1.01');
  t.equal(r('1.0049999999'), u('1.00'), 'just under half → down');
  t.equal(r('-1.005'), u('-1.01'), '-1.005 → -1.01');
  t.equal(r('-1.004'), u('-1.00'), '-1.004 → -1.00');
  t.equal(r('2.50'), u('2.50'), 'already at the unit');
  t.end();
});

test('compareRows: the copy is whatIf, the other side other; the tree is varianceRows’', (t) => {
  const rows = compareRows(
    chart,
    MONTHS,
    fig([['Wages', [['2026-01', '10']]]]),
    fig([
      ['Wages', [['2026-01', '4']]],
      ['Sales', [['2026-02', '7']]],
    ]),
    null
  );
  const wages = rows.find((r) => r.account === 'Wages')!;
  t.deepEqual(
    wages.cells[0],
    { period: '2026-01', whatIf: u('10'), other: u('4') },
    'per side'
  );
  t.deepEqual(
    rows.map((r) => r.account),
    ['Income', 'Sales', 'Expense', 'Wages'],
    'groups and leaves in tree order'
  );
  const expense = rows.find((r) => r.account === 'Expense')!;
  t.equal(expense.cells[0].whatIf, u('10'), 'a group sums its leaves');
  t.end();
});

test('profitOf: income − expense, within a subtree when given', (t) => {
  const f = fig([
    ['Sales', [['2026-01', '100']]],
    ['Wages', [['2026-01', '30']]],
    ['Cash', [['2026-01', '70']]],
  ]);
  t.equal(
    profitOf(chart, MONTHS, f, null).get('2026-01'),
    u('70'),
    'balance sheet left out'
  );
  t.equal(
    profitOf(chart, MONTHS, f, 'Expense').get('2026-01'),
    u('-30'),
    'within Expense'
  );
  t.equal(
    profitOf(chart, MONTHS, f, null).get('2026-02'),
    ZERO,
    'a month with nothing: 0'
  );
  t.end();
});

test('mergeAccounts: the books win; an account only a copy has is added', (t) => {
  const copy = new Map([
    acc('Wages', 'Expense', { disabled: true }),
    acc('Only In Copy', 'Expense'),
  ]);
  const m = mergeAccounts(chart, copy);
  t.equal(m.get('Wages')!.disabled, false, "the books' account");
  t.ok(m.has('Only In Copy'), 'the copy-only account');
  t.end();
});

test('promoteKeyOf: centre and project only on income and expense, only by dimension', (t) => {
  const row = { costCenter: 'Shop', project: 'Fair' };
  t.equal(
    promoteKeyOf(chart, true)({ account: 'Sales', ...row }),
    lineKey('Sales', 'Shop', 'Fair'),
    'income, by dimension'
  );
  t.equal(
    promoteKeyOf(chart, true)({ account: 'Cash', ...row }),
    lineKey('Cash', null, null),
    'a balance sheet account: none'
  );
  t.equal(
    promoteKeyOf(chart, false)({ account: 'Sales', ...row }),
    lineKey('Sales', null, null),
    'not by dimension: none'
  );
  t.end();
});

test('promoteLines: every set-aside reason, exact, nothing dropped (lead L-4)', (t) => {
  const copyChart = new Map([...chart, acc('Gone', 'Expense')]);
  const movements = fig([
    [lineKey('Sales', 'Shop', null), [['2026-01', '100.00']]],
    [lineKey('Sales', 'Regions', null), [['2026-01', '5.00']]],
    [lineKey('Sales', 'Nowhere', null), [['2026-02', '6.00']]],
    [lineKey('Sales', null, 'Old Fair'), [['2026-02', '7.00']]],
    [
      lineKey('Wages', null, null),
      [
        ['2026-01', '40.00'],
        ['2026-02', '0'],
        ['2026-03', '-10.00'],
      ],
    ],
    [
      lineKey('Old Rent', null, null),
      [
        ['2026-01', '25.00'],
        ['2026-02', '-25.00'],
      ],
    ],
    [lineKey('EUR Fees', null, null), [['2026-03', '3.00']]],
    [lineKey('Expense', null, null), [['2026-01', '2.00']]],
    [lineKey('Gone', null, null), [['2026-01', '1.00']]],
    [lineKey('Cash', null, null), [['2026-01', '9.00']]],
  ]);
  const p = promoteLines(movements, copyChart, books, MONTHS, 'profitAndLoss');
  t.deepEqual(
    p.lines.map(
      (l) => `${l.account}|${l.costCenter}|${l.project}|${l.period}|${l.amount}`
    ),
    [
      `Sales|Shop|null|2026-01|${u('100')}`,
      `Wages|null|null|2026-01|${u('40')}`,
      `Wages|null|null|2026-03|${u('-10')}`,
    ],
    'only what a budget line can take; Cash is out of scope (profitAndLoss)'
  );
  const byKey = (x: unknown[], y: unknown[]) =>
    String(x).localeCompare(String(y));
  t.deepEqual(
    p.left
      .map((l) => [l.account, l.costCenter, l.project, l.reason, l.year])
      .sort(byKey),
    [
      ['EUR Fees', null, null, 'account_other_currency', u('3')],
      ['Expense', null, null, 'posted_on_group', u('2')],
      ['Gone', null, null, 'account_not_in_books', u('1')],
      ['Old Rent', null, null, 'account_disabled', ZERO],
      ['Sales', null, 'Old Fair', 'project_not_in_books', u('7')],
      ['Sales', 'Nowhere', null, 'cost_centre_not_in_books', u('6')],
      ['Sales', 'Regions', null, 'cost_centre_is_group', u('5')],
    ].sort(byKey),
    'each set aside with its reason and year'
  );
  const reasons = new Map(
    p.left.map((l) => [`${l.account}|${l.costCenter}|${l.project}`, l])
  );
  t.equal(
    reasons.get('Old Rent|null|null')!.reason,
    'account_disabled',
    'disabled'
  );
  t.equal(
    reasons.get('Old Rent|null|null')!.year,
    ZERO,
    'a set-aside year netting to 0 is still listed'
  );
  t.deepEqual(
    reasons.get('Old Rent|null|null')!.months,
    [
      { period: '2026-01', amount: u('25') },
      { period: '2026-02', amount: u('-25') },
    ],
    'with its months'
  );
  t.equal(
    reasons.get('EUR Fees|null|null')!.reason,
    'account_other_currency',
    'other currency'
  );
  t.equal(
    reasons.get('Expense|null|null')!.reason,
    'posted_on_group',
    'posted on a group'
  );
  t.equal(
    reasons.get('Gone|null|null')!.reason,
    'account_not_in_books',
    'gone from the books'
  );
  t.equal(
    reasons.get('Sales|Regions|null')!.reason,
    'cost_centre_is_group',
    'a group centre'
  );
  t.equal(
    reasons.get('Sales|Nowhere|null')!.reason,
    'cost_centre_not_in_books',
    'an unknown centre'
  );
  t.equal(
    reasons.get('Sales|null|Old Fair')!.reason,
    'project_not_in_books',
    'an unknown project'
  );
  t.equal(p.left.length, 7, 'seven set aside');
  t.deepEqual(
    p.zeroMonths,
    [{ account: 'Wages', costCenter: null, project: null, period: '2026-02' }],
    'a month netting to 0: listed'
  );
  const income = p.totals.find((x) => x.rootType === 'Income')!;
  const expense = p.totals.find((x) => x.rootType === 'Expense')!;
  t.deepEqual(
    [income.copy, income.promoted, income.left, income.rounding],
    [u('118'), u('100'), u('18'), ZERO],
    'income: copy = promoted + left'
  );
  t.deepEqual(
    [expense.copy, expense.promoted, expense.left, expense.rounding],
    [u('36'), u('30'), u('6'), ZERO],
    'expense: copy = promoted + left'
  );
  t.deepEqual(
    p.totals.map((x) => x.rootType),
    ['Income', 'Expense'],
    'profitAndLoss: two roots'
  );
  t.end();
});

test('promoteLines: all roots; months outside the year ignored; rounding listed', (t) => {
  const movements = fig([
    [
      lineKey('Cash', null, null),
      [
        ['2026-01', '9.00'],
        ['2025-12', '99'],
      ],
    ],
    [lineKey('Loan', null, null), [['2026-02', '-4.00']]],
    [
      lineKey('Wages', null, null),
      [
        ['2026-01', '1.005'],
        ['2026-02', '0.004'],
      ],
    ],
  ]);
  const p = promoteLines(movements, chart, books, MONTHS, 'all');
  t.deepEqual(
    p.lines.map((l) => `${l.account}|${l.period}|${l.amount}`),
    [
      `Cash|2026-01|${u('9')}`,
      `Loan|2026-02|${u('-4')}`,
      `Wages|2026-01|${u('1.01')}`,
    ],
    'balance sheet lines; December 2025 is not in the year; 0.004 rounds to no line'
  );
  t.deepEqual(
    p.rounded.map((r) => [r.account, r.period, r.from, r.to]),
    [
      ['Wages', '2026-01', u('1.005'), u('1.01')],
      ['Wages', '2026-02', u('0.004'), ZERO],
    ],
    'each rounding listed, also one that rounds to 0'
  );
  const expense = p.totals.find((x) => x.rootType === 'Expense')!;
  t.deepEqual(
    [expense.copy, expense.promoted, expense.rounding],
    [u('1.009'), u('1.01'), u('0.001')],
    'the rounding is in the totals'
  );
  t.equal(p.totals.length, 5, 'all: five roots');
  t.end();
});
