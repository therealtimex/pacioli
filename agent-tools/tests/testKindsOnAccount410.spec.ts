/**
 * Issue 410: which payment on a tax account was for which kind. Pure: random
 * accounts, where the test knows what each payment was for.
 */
import test from 'tape';
import type { Units } from '../decimal';
import { Event, Kind, Policy, splitKinds } from '../finance/tax/kindsOnAccount';

const TAX: Policy = { moneyIn: 'tax', paidAhead: false };
const STAFF: Policy = { moneyIn: 'staff', paidAhead: true };
const SEEDS = (
  process.env.ACCOUNTS ?? Array.from({ length: 400 }, (_, i) => i + 1).join()
)
  .split(',')
  .map(Number);

let k = 0;
const at = (day: number) => ({
  schemaName: 'JournalEntry',
  name: `JV-${String((k += 1)).padStart(5, '0')}`,
  date: `2026-${String(1 + Math.floor(day / 28)).padStart(2, '0')}-${String(
    1 + (day % 28)
  ).padStart(2, '0')}`,
});
const u = (n: number) => BigInt(n) as Units;
const owed = (day: number, kind: Kind, item: string, n: number): Event => ({
  ...at(day),
  is: 'owed',
  kind,
  item,
  amount: u(n),
});
const debit = (day: number, n: number, more = {}): Event => ({
  ...at(day),
  is: 'debit',
  amount: u(n),
  ...more,
});
const moneyIn = (day: number, n: number): Event => ({
  ...at(day),
  is: 'moneyIn',
  amount: u(n),
});
const claim = (day: number, n: number): Event => ({
  ...at(day),
  is: 'claim',
  amount: u(n),
});
const short = (s: ReturnType<typeof splitKinds>) => ({
  main: Number(s.main),
  other: Number(s.other),
  twice: Number(s.twice),
  over: s.over.reduce((x, p) => x + Number(p.amount), 0),
  not: s.notPlaced.map((x) => Number(x.amount)),
  by: s.placed.map((x) => `${x.kind} ${Number(x.amount)} ${x.by}`),
});

test('410: the cases of the plan', (t) => {
  const both = [owed(1, 'main', 'Q3', 5), owed(2, 'other', '09', 5)];
  t.deepEqual(
    short(splitKinds([...both, debit(30, 5)], TAX)),
    { main: 5, other: 5, twice: 5, over: 0, not: [5], by: [] },
    'the same amount: not placed, and both stay open'
  );
  t.deepEqual(
    short(splitKinds([...both, debit(30, 5), debit(40, 5)], TAX)),
    {
      main: 0,
      other: 0,
      twice: 0,
      over: 0,
      not: [],
      by: ['main 5 all', 'other 5 all'],
    },
    'both paid: whatever each was for'
  );
  t.deepEqual(
    short(splitKinds([...both, debit(30, 5, { kind: 'other' })], TAX)).by,
    ['other 5 known'],
    'linked'
  );
  const apart = [owed(1, 'main', 'Q3', 7), owed(2, 'other', '09', 5)];
  t.deepEqual(short(splitKinds([...apart, debit(30, 7)], TAX)).by, [
    'main 7 amount',
  ]);
  t.deepEqual(short(splitKinds([...apart, debit(30, 5)], TAX)).by, [
    'other 5 amount',
  ]);
  t.deepEqual(
    short(splitKinds([...apart, debit(30, 9)], TAX)),
    {
      main: 3,
      other: 3,
      twice: 3,
      over: 0,
      not: [3],
      by: ['main 4 all', 'other 2 all'],
    },
    'at least that much of each'
  );
  const day = { due: '2027-02-01' };
  const oneDay = [
    { ...owed(1, 'main', 'Q4', 5), ...day },
    { ...owed(2, 'other', 'Q4', 5), ...day },
  ] as Event[];
  t.deepEqual(
    short(splitKinds([...oneDay, debit(30, 5)], TAX)),
    {
      main: 0,
      other: 5,
      twice: 0,
      over: 0,
      not: [],
      by: ['main 5 sameDay'],
    },
    'both due on one day: nothing is asked'
  );
  t.end();
});

test('410: a refund of tax is never tax to pay', (t) => {
  const got = splitKinds(
    [owed(1, 'main', 'Q3', 5), debit(30, 8), moneyIn(40, 3)],
    TAX
  );
  t.deepEqual(
    [Number(got.main), got.over.length, got.paidIn.length],
    [0, 0, 0],
    'it takes back what was paid too much'
  );
  const more = splitKinds(
    [owed(1, 'main', 'Q3', 5), debit(30, 8), moneyIn(40, 4)],
    TAX
  );
  t.deepEqual(
    [Number(more.main), more.paidIn.map((x) => Number(x.amount))],
    [0, [1]],
    'the rest is asked about'
  );
  const used = splitKinds(
    [
      owed(1, 'main', 'Q3', 4),
      debit(30, 7),
      owed(35, 'main', 'Q4', 3),
      moneyIn(40, 3),
    ],
    TAX
  );
  t.deepEqual(
    [Number(used.main), used.paidIn.length],
    [3, 0],
    'also when what was too much has paid for something since'
  );
  const start = splitKinds(
    [debit(0, 3), owed(1, 'main', 'Q3', 5), moneyIn(40, 3)],
    TAX
  );
  t.deepEqual(
    [Number(start.main), start.over.length, start.paidIn.length],
    [5, 0, 0],
    'also of what was paid before anything was booked'
  );
  t.end();
});

test('410: insurance, and a benefit for the staff', (t) => {
  const oct = owed(1, 'main', '10', 10);
  const one = splitKinds([oct, moneyIn(10, 4), debit(12, 4)], STAFF);
  t.deepEqual([Number(one.main), Number(one.other)], [10, 0], 'came and went');
  const ahead = [oct, debit(5, 4)];
  t.deepEqual(
    short(splitKinds(ahead, STAFF)).not,
    [4],
    'paid before the money came, or a part of the insurance: asked'
  );
  const then = splitKinds([...ahead, moneyIn(20, 4)], STAFF);
  t.deepEqual(
    [Number(then.main), Number(then.other), then.notPlaced.length],
    [10, 0, 0],
    'the money came in: it was for the staff'
  );
  const parts = splitKinds([...ahead, debit(25, 6)], STAFF);
  t.deepEqual(
    [Number(parts.main), parts.notPlaced.length],
    [0, 0],
    'the month is paid in full: nothing is asked'
  );
  const claimed = splitKinds([oct, claim(3, 4), moneyIn(9, 4)], STAFF);
  t.deepEqual(
    [Number(claimed.main), Number(claimed.other), claimed.claims.length],
    [10, 0, 0],
    'claimed, then received'
  );
  const month = owed(1, 'main', '10', 1000);
  const rounded = splitKinds([month, debit(9, 991)], STAFF);
  t.deepEqual(
    [Number(rounded.main), rounded.notPlaced.length],
    [9, 0],
    'rounded otherwise by the insurer: the month is paid but for that'
  );
  t.equal(
    splitKinds([month, debit(9, 990)], STAFF).notPlaced.length,
    1,
    'one in a hundred less is asked about'
  );
  // Two months open: a payment counts for one by what was booked for it, or
  // with the part before it.
  const two = [
    owed(1, 'main', '09', 10),
    debit(5, 13),
    owed(6, 'main', '10', 20),
    owed(30, 'main', '11', 33),
  ];
  t.deepEqual(
    [splitKinds([...two, debit(31, 20)], STAFF)].map((x) => [
      Number(x.main),
      x.notPlaced.length,
    ]),
    [[33, 0]],
    'the month alone, and what was too much isn’t taken off'
  );
  t.deepEqual(
    [splitKinds([...two, debit(31, 8), debit(33, 25)], STAFF)].map((x) => [
      Number(x.main),
      x.notPlaced.length,
    ]),
    [[20, 0]],
    'in two parts, while another month is open'
  );
  // finance-architect, S2-1: paid to the staff while no insurance is open.
  const sick = [debit(1, 4), owed(5, 'main', '05', 10)];
  t.deepEqual(
    [splitKinds(sick, STAFF), splitKinds([...sick, moneyIn(9, 4)], STAFF)].map(
      (x) => [Number(x.main), Number(x.other), x.notPlaced.length]
    ),
    [
      [10, 0, 1],
      [10, 0, 0],
    ],
    'the next month stays whole; asked until the insurer’s money comes'
  );
  // S2-2: too much, then so much less.
  const less = [
    owed(1, 'main', '06', 10),
    debit(2, 12),
    owed(3, 'main', '07', 10),
  ];
  for (const policy of [TAX, STAFF]) {
    const now = splitKinds(less, policy);
    t.deepEqual(
      [Number(now.main), now.over.map((x) => Number(x.amount))],
      [10, [2]],
      'named beside the next month, not taken off'
    );
    const then = splitKinds([...less, debit(4, 8)], policy);
    t.deepEqual([Number(then.main), then.over.length], [0, 0], 'and used');
  }
  const above = splitKinds(
    [owed(1, 'main', '06', 1000), owed(2, 'main', '07', 1200), debit(3, 1009)],
    STAFF
  );
  t.equal(above.notPlaced.length, 0, 'rounded up by the insurer');
  t.equal(Number(rounded.rounded), 9, 'the small rest is told apart');
  const later = splitKinds(
    [...less, owed(4, 'main', '08', 11), debit(5, 8)],
    TAX
  );
  t.deepEqual(
    [Number(later.main), later.over.length],
    [11, 0],
    'and used for one of two months'
  );
  const back = splitKinds(
    [owed(1, 'main', '06', 10), debit(2, 12), moneyIn(3, 4)],
    STAFF
  );
  t.deepEqual(
    [Number(back.main), Number(back.other), Number(back.over[0].amount)],
    [0, 4, 2],
    'the insurer’s money is for staff, not what was too much'
  );
  const linked = splitKinds(
    [owed(1, 'main', '06', 10), debit(2, 12, { kind: 'main' })],
    STAFF
  );
  t.deepEqual(
    linked.over.map((x) => [Number(x.amount), x.small]),
    [[2, false]],
    'linked, and too much by more than the rounding'
  );
  // Four benefits that come to the next month's insurance by chance.
  const chance = splitKinds(
    [debit(1, 4), debit(2, 6), debit(3, 3), debit(4, 7)].concat(
      owed(9, 'main', '05', 20) as never
    ),
    STAFF
  );
  t.deepEqual(
    [Number(chance.main), chance.notPlaced.length],
    [20, 4],
    'several payments aren’t the next month’s by chance'
  );
  const old = splitKinds(
    [
      debit(1, 10),
      { ...owed(9, 'main', '05', 10), date: '2026-12-25' } as Event,
    ],
    STAFF
  );
  t.deepEqual(
    [Number(old.main), old.notPlaced.length],
    [10, 1],
    'nor one of long ago'
  );
  // Linked: it is known, so it needs no word, however old it is.
  const known = splitKinds(
    [
      debit(1, 10, { kind: 'main' }),
      { ...owed(9, 'main', '05', 10), date: '2026-12-25' } as Event,
    ],
    TAX
  );
  t.deepEqual(
    [Number(known.main), known.placed.map((x) => x.early)],
    [0, [undefined]],
    'a linked one is, without a word'
  );
  const staffOnly = splitKinds(
    [moneyIn(1, 10), debit(2, 4), owed(3, 'main', '05', 6)],
    STAFF
  );
  t.deepEqual(
    [Number(staffOnly.main), Number(staffOnly.other)],
    [6, 6],
    'no insurance is open, money for staff is: it was for them'
  );
  const early = splitKinds([debit(1, 10), owed(3, 'main', '10', 10)], STAFF);
  t.equal(Number(early.main), 0, 'paid before its entry');
  const benefit = splitKinds(
    [debit(1, 10), owed(3, 'main', '10', 10), moneyIn(9, 4)],
    STAFF
  );
  t.deepEqual(
    [Number(benefit.main), Number(benefit.other)],
    [0, 4],
    'and what comes in then is a benefit, not that payment back'
  );
  t.end();
});

/**
 * Whole amounts are round, and a part that is paid isn't: one that is the same
 * as something else that is open can't be told from it, and counts as that.
 */
const dice = (seed: number) => {
  let s = seed;
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
};

test('410: random tax accounts: between the lowest and the highest, and the balance', (t) => {
  let asked = 0;
  for (const seed of SEEDS) {
    const roll = dice(seed * 7919);
    const events: Event[] = [];
    const left = { main: 0, other: 0 };
    let balance = 0;
    let bad = '';
    for (let step = 0; step < 14 && !bad; step += 1) {
      const kind: Kind = roll(2) ? 'main' : 'other';
      if (roll(5) < 2 || left[kind] <= 0) {
        const n = 10000 * (1 + roll(6));
        events.push(owed(step * 9, kind, `${kind} ${roll(3)}`, n));
        left[kind] += n;
        balance += n;
      } else {
        const part = 10000 * roll(3) + 1 + roll(9999);
        const n = roll(3) || part >= left[kind] ? left[kind] : part;
        events.push(debit(step * 9, n, roll(4) ? {} : { kind }));
        left[kind] -= n;
        balance -= n;
      }
      const s = splitKinds(events, TAX);
      const waits = s.notPlaced.reduce((x, p) => x + Number(p.amount), 0);
      if (waits) asked += 1;
      const [m, o] = [Number(s.main), Number(s.other)];
      if (m < left.main || o < left.other) bad = 'less shown than owed';
      else if (m - waits > left.main || o - waits > left.other)
        bad = 'the lower amount is too high';
      else if (m + o - waits - short(s).over !== balance)
        bad = 'not the balance';
      if (bad)
        t.fail(
          `${seed}, step ${step}: ${bad}; true ${JSON.stringify(
            left
          )}, got ${JSON.stringify(short(s))}\n${events
            .map(
              (e) =>
                `${e.date} ${e.is} ${
                  'kind' in e ? String(e.kind) : ''
                } ${String(e.amount)}`
            )
            .join('\n')}`
        );
    }
    if (bad) break;
  }
  t.ok(asked > SEEDS.length / 4, `${asked} times something was asked`);
  t.end();
});

test('410: the verifier’s cases', (t) => {
  // Money for two people came in, and is paid out one by one.
  const two = [owed(1, 'main', '10', 10), moneyIn(3, 25), debit(5, 12)];
  t.deepEqual(
    [splitKinds(two, STAFF), splitKinds([...two, debit(9, 13)], STAFF)].map(
      (x) => [Number(x.main), Number(x.other), x.notPlaced.length]
    ),
    [
      [10, 25, 1],
      [10, 25, 2],
    ],
    'it fits in the staff’s money: asked, not the insurance'
  );
  const both = splitKinds(
    [owed(1, 'main', '10', 10), moneyIn(3, 4), debit(5, 14)],
    STAFF
  );
  t.deepEqual(
    [Number(both.main), Number(both.other), both.notPlaced.length],
    [0, 0, 0],
    'all that is open of both: paid'
  );
  const byAccount = (a: number, b: number) =>
    new Map([
      ['3383', u(a)],
      ['3384', u(b)],
    ]);
  t.deepEqual(
    [byAccount(8, 1), byAccount(8, 2)].map((paid) => {
      const x = splitKinds(
        [
          { ...owed(1, 'main', '10', 10), byAccount: byAccount(8, 2) } as Event,
          debit(5, 8 + Number(paid.get('3384')), { byAccount: paid }),
        ],
        STAFF
      );
      return [Number(x.main), x.notPlaced.length];
    }),
    [
      [10, 1],
      [0, 0],
    ],
    'one account that fits isn’t the month'
  );
  const large = splitKinds(
    [owed(1, 'main', '10', 100), debit(5, 95, { kind: 'main' })],
    STAFF
  );
  t.deepEqual(
    [Number(large.main), Number(large.rounded)],
    [5, 0],
    'five in a hundred is no rounding'
  );
  const ahead = [debit(1, 4, { kind: 'other' }), moneyIn(3, 4)];
  t.deepEqual(
    [
      splitKinds(ahead, STAFF),
      splitKinds([...ahead, moneyIn(9, 4)], STAFF),
    ].map((x) => Number(x.other)),
    [0, 4],
    'what was paid ahead is received once'
  );
  const whole = splitKinds(
    [
      owed(1, 'main', 'Q1', 15),
      debit(2, 15),
      debit(3, 15),
      owed(80, 'main', 'Q2', 15),
      owed(170, 'main', 'Q3', 15),
      debit(175, 15),
    ],
    TAX
  );
  t.deepEqual(
    [Number(whole.main), whole.over.length],
    [15, 1],
    'a whole amount doesn’t use what was too much'
  );
  t.end();
});
