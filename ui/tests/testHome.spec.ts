/**
 * Task hm6 (G3 area 6): Home's rules (ui/src/lib/home.ts), from Product/UX's
 * answers (team/productux/PRODUCTUX-g3-home-area6.md). No browser.
 */
import test from 'tape';
import {
  bankFact,
  cashInBank,
  daysSince,
  daysUntil,
  firstOpenMonth,
  isBehind,
  monthEnded,
  monthsBefore,
  monthLead,
  monthWords,
  nextReturn,
  orderCards,
  overdueFacts,
} from '../src/lib/home';
import type { BankAccountView } from '../src/lib/views';
import type { OverdueView } from '../src/lib/statement';
import type { ReturnsCalendar } from '../src/lib/householdReturns';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

test('task hm6: the first open month, from the lock or the books’ start', (t) => {
  t.deepEqual(
    firstOpenMonth('2026-10-31', '2026-01-02', '2026-12-14'),
    { from: '2026-11-01', to: '2026-11-30' },
    'a lock: the month after it'
  );
  t.deepEqual(
    firstOpenMonth(null, '2026-03-17', '2026-12-14'),
    { from: '2026-03-01', to: '2026-03-31' },
    'no lock: the month the books start'
  );
  t.equal(
    firstOpenMonth(null, null, '2026-12-14'),
    null,
    'no lock, nothing posted: none'
  );
  t.deepEqual(
    firstOpenMonth('2026-11-30', null, '2026-12-14'),
    { from: '2026-12-01', to: '2026-12-31' },
    'locked to last month: this month'
  );
  t.deepEqual(
    [
      firstOpenMonth('31/10/2026', null, '2026-12-14'),
      firstOpenMonth(null, 'soon', '2026-12-14'),
    ],
    [null, null],
    'not a date: none (no card, no "behind")'
  );
  t.end();
});

test('task hm6: behind only from the month before last (§2)', (t) => {
  const today = '2026-12-14';
  const after = (lock: string) => firstOpenMonth(lock, null, today)!;
  t.equal(
    isBehind(after('2026-10-31'), today),
    false,
    '31 Oct: November open, not behind'
  );
  t.equal(
    isBehind(after('2026-09-30'), today),
    true,
    '30 Sep: October open, behind'
  );
  // Verdict v1 S3: a lock may be any day; after one mid-month, the rest of
  // that month is open.
  t.equal(
    isBehind(after('2026-10-15'), today),
    true,
    '15 Oct: 16–31 October (the month before last) open, behind'
  );
  t.equal(
    isBehind(after('2026-11-15'), today),
    false,
    '15 Nov: 16–30 November (last month) open, not behind'
  );
  t.equal(
    isBehind(after('2026-11-30'), today),
    false,
    '30 Nov: December running'
  );
  t.equal(
    isBehind(firstOpenMonth(null, '2026-11-20', today)!, today),
    false,
    'no lock, books started last month: not behind'
  );
  t.equal(
    isBehind(firstOpenMonth(null, '2026-12-03', today)!, today),
    false,
    'no lock, books started this month: not behind'
  );
  t.equal(
    isBehind(firstOpenMonth(null, '2026-10-31', today)!, today),
    true,
    'no lock, books started in October: behind'
  );
  t.equal(monthsBefore('2026-01-15', 2), '2025-11-01', 'across a year');
  const nov = { from: '2026-11-01', to: '2026-11-30' };
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => monthWords(nov, l)),
    ['November 2026', 'tháng 11 năm 2026', 'listopad 2026'],
    'the month in words, in each language'
  );
  t.equal(
    isBehind(firstOpenMonth('2025-10-31', null, '2026-01-15')!, '2026-01-15'),
    true,
    '15 Jan, November open: behind'
  );
  t.equal(
    isBehind(firstOpenMonth('2025-11-30', null, '2026-01-15')!, '2026-01-15'),
    false,
    '15 Jan, December open: not behind'
  );
  t.equal(monthEnded(after('2026-10-31'), today), true, 'November has ended');
  t.equal(monthEnded(after('2026-11-30'), today), false, 'December is running');
  t.equal(
    monthEnded({ from: '2026-11-01', to: '2026-11-30' }, '2026-11-30'),
    false,
    'its last day: still running'
  );
  t.end();
});

test('task hm6: days waited and days left', (t) => {
  const now = Date.parse('2026-12-15T09:00:00Z');
  t.equal(daysSince('2026-12-09T08:00:00Z', now), 6, 'six days');
  t.equal(daysSince('2026-12-15T08:59:00Z', now), 0, 'today: 0');
  t.equal(
    daysSince('2026-12-16T00:00:00Z', now),
    0,
    'a clock ahead: never below 0'
  );
  t.equal(daysSince('not a date', now), 0, 'unreadable: 0');
  t.equal(daysUntil('2026-12-20', '2026-12-15'), 5, 'five days left');
  t.equal(daysUntil('2026-12-15', '2026-12-15'), 0, 'due today');
  t.equal(daysUntil('2027-01-30', '2026-12-15'), 46, 'across a year');
  t.end();
});

test('task hm6: Needs you’s order and its four (§4)', (t) => {
  const keys = (xs: { key: string }[]) => xs.map((x) => x.key);
  const all = ['overdue', 'threshold', 'close', 'return', 'approval'].map(
    (key) => ({ key })
  );
  t.deepEqual(
    keys(orderCards(all)),
    ['approval', 'close', 'return', 'threshold'],
    'five apply: overdue drops'
  );
  t.deepEqual(
    keys(
      orderCards([{ key: 'overdue' }, { key: 'approval' }, { key: 'agent' }])
    ),
    ['agent', 'approval', 'overdue'],
    'Connect your agent first, before approvals (Product/UX P1)'
  );
  t.deepEqual(
    keys(orderCards([{ key: 'other' }, { key: 'overdue' }])),
    ['overdue', 'other'],
    'a card Home doesn’t rank goes last'
  );
  t.deepEqual(keys(orderCards([])), [], 'none');
  t.end();
});

const acct = (
  o: Partial<BankAccountView> & { account: string }
): BankAccountView => ({
  currency: 'VND',
  foreign: false,
  ledgerBalance: '0',
  baseLedgerBalance: '0',
  latestStatement: null,
  unreconciledLines: 0,
  ...o,
});
const statement = (date: string, difference: string | null) => ({
  name: `ST-${date}`,
  date,
  closingBalance: difference === null ? null : '100',
  ledgerBalance: '100',
  difference,
  reconciled: difference === null ? null : difference === '0',
});

test('task hm6: the band’s bank fact and the cash in bank', (t) => {
  const accounts = [
    acct({
      account: '1121 Main',
      ledgerBalance: '100',
      baseLedgerBalance: '100',
      latestStatement: statement('2026-11-30', '0'),
      unreconciledLines: 2,
    }),
    acct({
      account: '1122 Second',
      ledgerBalance: '50.5',
      baseLedgerBalance: '50.5',
      latestStatement: statement('2026-10-31', '0'),
    }),
    acct({ account: '1123 Unused' }),
  ];
  t.deepEqual(
    bankFact(accounts),
    {
      to: '2026-10-31',
      accounts: 2,
      differs: [],
      linesOpen: 2,
      anyStatement: true,
    },
    'reconciled to the oldest matching statement; an unused account doesn’t count'
  );
  t.deepEqual(
    cashInBank(accounts),
    { amount: '150.50', accounts: 2 },
    'cash: the accounts in use, in the books'
  );
  const differs = [
    accounts[0],
    acct({
      account: '1124 Card',
      ledgerBalance: '5',
      baseLedgerBalance: '5',
      latestStatement: statement('2026-11-30', '3'),
    }),
  ];
  t.deepEqual(
    bankFact(differs).differs,
    ['1124 Card'],
    'a statement that differs is named'
  );
  t.equal(
    bankFact(differs).to,
    '2026-11-30',
    'and isn’t counted as reconciled'
  );
  t.deepEqual(
    bankFact([
      acct({ account: '1121', ledgerBalance: '9', baseLedgerBalance: '9' }),
    ]),
    { to: null, accounts: 1, differs: [], linesOpen: 0, anyStatement: false },
    'no statement yet'
  );
  t.end();
});

test('task hm6: the overdue card’s facts', (t) => {
  const v = {
    asOf: '2026-12-15',
    side: 'receivable',
    minDaysOverdue: 1,
    count: 3,
    parties: [
      {
        party: 'A',
        total: '300',
        items: [{ name: 'SINV-1', daysOverdue: 12 } as Any],
      },
      {
        party: 'B',
        total: '1200.5',
        items: [
          { name: 'SINV-2', daysOverdue: 40 } as Any,
          { name: 'SINV-3', daysOverdue: 3 } as Any,
        ],
      },
      { party: 'C', total: '0', items: [] },
    ],
  } as OverdueView;
  t.deepEqual(
    overdueFacts(v),
    { customers: 2, total: '1500.50', oldest: { name: 'SINV-2', days: 40 } },
    'two customers owe; the oldest invoice'
  );
  t.equal(overdueFacts({ ...v, parties: [] }), null, 'nobody owes: no card');
  t.equal(overdueFacts(null), null, 'no answer: no card');
  t.end();
});

test('task hm6: the household’s next return', (t) => {
  const cal = {
    year: 2026,
    asOf: '2026-12-15',
    filing: { kind: 'quarter', lastYearRevenue: '0', basis: '' },
    over: false,
    entries: [
      { key: '2026-Q3', due: '2026-10-31', when: 'past' },
      { key: '2026-Q4', due: '2027-01-31', when: 'next' },
      { key: '2026', due: '2027-03-31', when: 'later' },
    ],
  } as Any as ReturnsCalendar;
  const n = nextReturn(cal, '2026-12-15')!;
  t.deepEqual(
    [n.entry.key, n.days],
    ['2026-Q4', 47],
    'the one marked next, 47 days off'
  );
  t.equal(nextReturn(null, '2026-12-15'), null, 'no calendar: none');
  t.end();
});

test('task hm6: the month opening a sentence starts with a capital, in each language', (t) => {
  const m = { from: '2026-09-01', to: '2026-09-30' };
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => monthLead(m, l)),
    ['September 2026', 'Tháng 9 năm 2026', 'Wrzesień 2026'],
    'September, Tháng, Wrzesień'
  );
  t.equal(
    monthWords(m, 'pl'),
    'wrzesień 2026',
    'mid-sentence: as the language writes it'
  );
  t.end();
});
