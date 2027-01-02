/**
 * Issue 410: which payment on a tax account was for which kind. Pure: random
 * accounts, where the test knows what each payment was for.
 */
import test from 'tape';
import type { Units } from '../decimal';
import {
  Event,
  Kind,
  OPENING,
  Policy,
  splitKinds,
  takenOff,
} from '../finance/tax/kindsOnAccount';

const TAX: Policy = { moneyIn: 'tax', paidAhead: false };
const STAFF: Policy = { moneyIn: 'staff', paidAhead: true };
const SEEDS = (
  process.env.ACCOUNTS ?? Array.from({ length: 400 }, (_, i) => i + 1).join()
)
  .split(',')
  .map(Number);

let k = 0;
/** Months of 28 days from January 2026; below 0: the year before. */
const at = (day: number) => {
  const of = (day + 336) % 336;
  const two = (x: number) => String(x).padStart(2, '0');
  return {
    schemaName: 'JournalEntry',
    name: `JV-${String((k += 1)).padStart(5, '0')}`,
    date: `${day < 0 ? 2025 : 2026}-${two(1 + Math.floor(of / 28))}-${two(
      1 + (of % 28)
    )}`,
  };
};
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

/** What is counted as insurance though the amount doesn't tell: said. */
const unsure = (s: ReturnType<typeof splitKinds>) => {
  const said = new Map<string, number>();
  for (const x of s.placed)
    if (x.unsure) said.set(x.name, (said.get(x.name) ?? 0) + Number(x.amount));
  return [...said.values()];
};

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
    [],
    'paid before the money came, or a part of the insurance: counted, and said'
  );
  t.deepEqual(unsure(splitKinds(ahead, STAFF)), [4]);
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
  const rounded = splitKinds(
    [month, debit(9, 991, { points: 'alone' })],
    STAFF
  );
  t.deepEqual(
    [Number(rounded.main), rounded.notPlaced.length],
    [9, 0],
    'rounded otherwise by the insurer: the month is paid but for that'
  );
  t.deepEqual(
    [969, 991].map((x) =>
      unsure(splitKinds([month, debit(9, x, { points: 'alone' })], STAFF))
    ),
    [[969], []],
    'more than 3 in 100 less: said'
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
    [[30, 0]],
    'the month alone, and what was too much is taken off'
  );
  t.deepEqual(
    [splitKinds([...two, debit(31, 8), debit(33, 25)], STAFF)].map((x) => [
      Number(x.main),
      x.notPlaced.length,
    ]),
    [[17, 0]],
    'in two parts, while another month is open'
  );
  // finance-architect, S2-1: paid to the staff while no insurance is open.
  const sick = [debit(1, 4), owed(5, 'main', '05', 10)];
  t.deepEqual(
    [splitKinds(sick, STAFF), splitKinds([...sick, moneyIn(9, 4)], STAFF)].map(
      (x) => [Number(x.main), Number(x.other), x.notPlaced.length]
    ),
    [
      [6, 0, 0],
      [10, 0, 0],
    ],
    'the next month is whole once the insurer’s money comes'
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
      [Number(now.main), now.over.length],
      [8, 0],
      'off the next one'
    );
    const then = splitKinds([...less, debit(4, 8)], policy);
    t.deepEqual([Number(then.main), then.over.length], [0, 0], 'and used');
  }
  const above = splitKinds(
    [
      owed(1, 'main', '06', 1000),
      owed(2, 'main', '07', 1200),
      debit(3, 1009, { points: 'alone' }),
    ],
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
    linked.over.map((x) => [Number(x.amount), takenOff(x)]),
    [[2, true]],
    'linked, and too much'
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
    [0, 0],
    'no money for the staff: all of them are insurance'
  );
  t.deepEqual(
    unsure(chance),
    [4, 6, 3, 7],
    'several payments aren’t the next month’s by chance: said'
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
    [0, 0],
    'nor one of long ago'
  );
  t.deepEqual(unsure(old), [], 'but just the amount');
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
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((s / 2147483648) * n);
  };
};

/** Insurance: 3383 alone, or 3384 with it. */
const paid = (
  day: number,
  points: 'insurer' | 'named' | 'alone' | 'both',
  social: number,
  health = 0
): Event =>
  debit(day, social + health, {
    points: points === 'alone' || points === 'both' ? 'alone' : 'insurer',
    names: points === 'named' || points === 'both' ? ['A'] : [],
    byAccount: new Map([
      ['3383', u(social)],
      ['3384', u(health)],
    ]),
  });
const month = (
  day: number,
  item: string,
  social: number,
  health = 0
): Event => ({
  ...(owed(day, 'main', item, social + health) as Extract<
    Event,
    { is: 'owed' }
  >),
  byAccount: new Map([
    ['3383', u(social)],
    ['3384', u(health)],
  ]),
});
/** [to pay, asked about, too much and not taken off, months it is said on] */
const first = (...events: Event[]) => {
  const s = splitKinds(events, STAFF);
  return [
    Number(s.main),
    s.notPlaced.reduce((x, p) => x + Number(p.amount), 0),
    s.over
      .filter((x) => !takenOff(x))
      .reduce((x, p) => x + Number(p.amount), 0),
    [
      ...new Set(s.placed.flatMap((x) => (x.carried ? [x.carried] : []))),
    ].join(),
  ];
};

/** The same where an earlier month was paid on both accounts. */
const insured = (...events: Event[]) =>
  first(month(-90, '-', 1000, 300), paid(-80, 'insurer', 1000, 300), ...events);

test('410: a payment that is plainly the insurer’s', (t) => {
  const jan = month(20, '01', 1000, 300);
  const feb = month(48, '02', 1000, 300);
  t.deepEqual(insured(jan, paid(30, 'insurer', 700, 100)), [500, 0, 0, '']);
  t.deepEqual(
    insured(jan, moneyIn(25, 400), paid(30, 'insurer', 980, 300)),
    [20, 0, 0, ''],
    'money for the staff changes nothing'
  );
  t.deepEqual(
    insured(
      jan,
      feb,
      paid(50, 'insurer', 1000, 300),
      paid(51, 'insurer', 990, 300)
    ),
    [10, 0, 0, ''],
    'the oldest first'
  );
  const more = [jan, paid(30, 'insurer', 1100, 300)];
  t.deepEqual(insured(...more), [0, 0, 0, ''], 'nothing is left over to ask');
  t.deepEqual(insured(...more, feb), [1200, 0, 0, '02'], 'taken off, and said');
  t.deepEqual(
    insured(...more, feb, paid(55, 'insurer', 1000, 300)),
    [0, 0, 0, ''],
    'February paid in full all the same: said no more'
  );
  t.deepEqual(
    insured(
      ...more,
      feb,
      paid(55, 'insurer', 1000, 300),
      month(76, '03', 1300)
    ),
    [1200, 0, 0, '03'],
    'and it is off the next one again'
  );
  t.deepEqual(
    insured(jan, paid(30, 'insurer', 1010, 300), feb),
    [1290, 0, 0, ''],
    'less than one in a hundred: no word'
  );
  t.deepEqual(
    insured(jan, paid(30, 'insurer', 1013, 300), feb),
    [1287, 0, 0, ''],
    '13 of 1313'
  );
  t.deepEqual(
    insured(jan, paid(30, 'insurer', 1014, 300), feb),
    [1286, 0, 0, '02'],
    'one in a hundred of it: said'
  );
  // finance-architect: each month 0.9 in 100 too much, before the payroll.
  const each: Event[] = [];
  const said: unknown[] = [];
  for (let m = 0; m < 6; m += 1) {
    each.push(month(1 + m * 28, `0${m + 1}`, 1000));
    said.push(insured(...each)[3]);
    each.push(paid(8 + m * 28, 'insurer', 1009));
  }
  t.deepEqual(said, ['', '', '03', '04', '05', '06'], 'once it adds up');
  t.end();
});

test('410: too much for the insurer: what is said of it, and what is not', (t) => {
  const jan = month(1, '01', 1000, 300);
  const feb = month(48, '02', 1000, 300);
  const said = (...events: Event[]) => insured(...events);
  t.deepEqual(
    said(jan, paid(8, 'insurer', 1100, 300), feb, moneyIn(60, 100)),
    [1300, 0, 0, ''],
    'given back by the insurer: February is open in full'
  );
  // February's own payment came first, and paid nearly all of it.
  t.deepEqual(
    said(
      jan,
      paid(8, 'insurer', 1100, 300),
      paid(46, 'insurer', 990, 300),
      feb
    ),
    [0, 0, 0, ''],
    'only 10 of the 100: no word'
  );
  // It had to pay a rest of January first.
  t.deepEqual(
    said(
      month(1, '01', 1000),
      paid(8, 'insurer', 900),
      paid(36, 'insurer', 1090),
      month(40, '02', 1000)
    ),
    [10, 0, 0, '']
  );
  // February in two entries.
  const two = [month(20, '02', 670, 200), month(20, '02', 330, 100)];
  t.deepEqual(
    said(
      jan,
      paid(8, 'insurer', 1030, 300),
      paid(18, 'insurer', 965, 300),
      ...two
    ),
    [5, 0, 0, '']
  );
  t.deepEqual(
    said(
      paid(18, 'insurer', 970, 300),
      ...two,
      paid(40, 'insurer', 1030, 300),
      month(48, '03', 1000, 300)
    ),
    [0, 0, 0, ''],
    'March’s own payment'
  );
  t.end();
});

test('410: a payment on 3383 alone, and none was ever on the others', (t) => {
  const jan = month(20, '01', 1000, 300);
  const feb = month(48, '02', 1000, 300);
  for (const [x, left, asked, beside, why] of [
    [1170, 130, 0, 0, '10 in 100 less'],
    [650, 650, 0, 0, 'half of it'],
    [456, 844, 0, 0, 'a little more than 35 in 100'],
    [455, 845, 0, 0, '35 in 100'],
    [1700, 0, 0, 0, 'some more than all that is open'],
  ] as const) {
    const now = first(jan, paid(30, 'alone', x));
    t.deepEqual(now, [left, asked, beside, ''], why);
    const early = first(paid(18, 'alone', x), jan);
    t.deepEqual(early, now, `${why}, paid before its entry`);
  }
  const less = [jan, paid(30, 'alone', 1170)];
  t.deepEqual(
    first(...less, paid(46, 'alone', 1170), month(48, '02', 1000, 300)),
    [260, 0, 0, ''],
    'the next month before its entry, while a rest is open'
  );
  for (const [sign, why] of [
    [moneyIn(40, 90), 'money came in for staff'],
    [claim(40, 90), 'or was claimed'],
    [owed(40, 'other', 'received', 90), 'or is owed to them'],
  ] as const)
    t.deepEqual(first(...less, sign).slice(0, 2), [130, 0], `less ${why}`);
  t.deepEqual(
    first(...less, month(48, '02', 1000, 300), paid(60, 'insurer', 1000, 300)),
    [130, 0, 0, ''],
    'or a later month was paid on both'
  );
  // Somebody is named, and nothing was booked yet to measure it by.
  t.deepEqual(first(paid(18, 'named', 1000, 100), jan), [200, 0, 0, '01']);
  // Or all is paid: the last month is the measure, and never the opening.
  t.deepEqual(
    [
      insured(paid(18, 'named', 1000, 100)),
      insured(paid(18, 'named', 300, 100)),
    ].map((x) => x[1]),
    [0, 0]
  );
  const opening = month(-60, 'opening', 4000, 1200);
  t.deepEqual(
    first(opening, jan, paid(30, 'named', 1000, 100)).slice(0, 2),
    [5400, 0],
    'more than 35 in 100 of January, not of what was owed before'
  );
  // Booked on one account too: also a small one, and what is too much is
  // taken off.
  const one = month(20, '01', 1300);
  t.deepEqual(first(one, paid(30, 'alone', 400)), [900, 0, 0, '']);
  t.deepEqual(first(one, paid(30, 'alone', 1900), month(48, '02', 1300)), [
    700,
    0,
    0,
    '',
  ]);
  t.deepEqual(
    first(one, paid(30, 'both', 400)).slice(0, 2),
    [1300, 400],
    'somebody is named: asked'
  );
  // Only that one: the rule stays for the others, before and after it.
  for (const all of [
    [one, paid(30, 'alone', 1170), paid(35, 'both', 100)],
    [one, paid(30, 'both', 100), paid(35, 'alone', 1170)],
  ])
    t.deepEqual(first(...all).slice(0, 2), [130, 100]);
  t.deepEqual(
    first(jan, paid(30, 'alone', 1170), paid(35, 'both', 100)).slice(0, 2),
    [130, 100],
    'and where the others were never paid on'
  );
  // The insurer, named and paid account by account: a little more than is
  // booked for it on 3385, and never half of it.
  const on = (day: number, account: string, x: number): Event =>
    debit(day, x, {
      points: account === '3383' ? 'alone' : 'insurer',
      names: ['A'],
      byAccount: new Map([[account, u(x)]]),
    });
  t.deepEqual(
    insured(jan, on(30, '3383', 990), on(30, '3384', 320)).slice(0, 2),
    [0, 0]
  );
  t.deepEqual(insured(jan, on(30, '3384', 151)).slice(0, 2), [1149, 0]);
  t.deepEqual(
    insured(jan, on(30, '3384', 90)).slice(0, 2),
    [1210, 0],
    'never a benefit'
  );
  // One by one before the entry, a little off: nothing was too much.
  const each = [on(18, '3383', 990), on(18, '3384', 305)];
  t.deepEqual(insured(...each, jan), [5, 0, 0, '']);
  t.deepEqual(
    insured(...each, jan, on(46, '3384', 295), on(46, '3383', 1010), feb),
    [0, 0, 0, '']
  );
  // In halves on one day, and somebody is named on each.
  t.deepEqual(
    insured(
      jan,
      on(30, '3383', 490),
      on(30, '3384', 145),
      on(30, '3383', 500),
      on(30, '3384', 150)
    ).slice(0, 2),
    [15, 0]
  );
  // The same, before the entry.
  t.deepEqual(
    insured(
      on(18, '3383', 490),
      on(18, '3384', 145),
      on(18, '3383', 500),
      on(18, '3384', 150),
      jan
    ).slice(0, 3),
    [15, 0, 0]
  );
  // Half of the other account's isn't paid.
  t.deepEqual(
    insured(
      jan,
      on(30, '3383', 490),
      on(30, '3384', 145),
      on(30, '3383', 500)
    ).slice(0, 2),
    [165, 0]
  );
  t.deepEqual(
    insured(jan, on(30, '3384', 151), on(31, '3384', 100)).slice(0, 2),
    [1049, 0]
  );
  // All on one account: two halves before the entry, with an older rest open.
  const all = (day: number, item: string) => month(day, item, 1300);
  const rest = [all(-90, '-'), paid(-80, 'alone', 1250)];
  t.deepEqual(
    first(...rest, paid(18, 'both', 650), paid(18, 'both', 650), all(20, '01')),
    [50, 0, 0, '']
  );
  // Paid in two before the entry, to the insurer: that needs no word.
  for (const [x, y] of [
    [650, 650],
    [640, 650],
    [430, 870],
  ])
    t.deepEqual(
      insured(paid(18, 'insurer', x), paid(18, 'insurer', y), jan),
      [1300 - x - y, 0, 0, ''],
      `${x} and ${y} on one day`
    );
  // An older rest took a part of it: its own all the same.
  t.deepEqual(
    first(
      month(-90, '-', 1000, 300),
      paid(-80, 'insurer', 950, 300),
      paid(18, 'insurer', 1000, 300),
      jan
    ),
    [50, 0, 0, ''],
    'a month, and an older rest'
  );
  // Too much paid by two: a little of the one is said with the other.
  const two = splitKinds(
    [
      jan,
      paid(30, 'insurer', 1008, 300),
      paid(31, 'insurer', 0, 100),
      all(48, '02'),
    ],
    STAFF
  );
  t.deepEqual(
    two.placed.filter((x) => x.carried).map((x) => Number(x.amount)),
    [8, 100]
  );
  // Its own by all of it, though an older rest took a part of it, and another
  // payment was made on the same day.
  t.deepEqual(
    first(
      month(-90, '-', 1000, 300),
      paid(-80, 'insurer', 1000, 250),
      on(18, '3384', 300),
      on(18, '3384', 30),
      jan
    ),
    [1020, 0, 0, '']
  );
  t.deepEqual(
    first(
      month(-90, '-', 1000, 300),
      paid(-80, 'insurer', 950, 300),
      on(18, '3383', 1000),
      on(18, '3383', 40),
      jan
    ),
    [310, 0, 0, '']
  );
  // As much is open for staff, but it is just the month: its own.
  t.deepEqual(
    insured(moneyIn(10, 1290), paid(18, 'alone', 1300), jan).slice(0, 2),
    [0, 0]
  );
  t.deepEqual(first(one, paid(30, 'both', 1170)), [130, 0, 0, ''], 'large');
  t.deepEqual(
    insured(jan, paid(30, 'both', 660), paid(36, 'alone', 620)).slice(0, 2),
    [20, 0]
  );
  // Two of different days, and nothing points to staff: together a month.
  t.deepEqual(
    insured(jan, paid(30, 'alone', 660), paid(36, 'alone', 620)).slice(0, 2),
    [20, 0]
  );
  t.deepEqual(
    insured(jan, paid(30, 'alone', 660), paid(36, 'alone', 300)).slice(0, 2),
    [640, 300],
    'a small one can be a benefit, and is asked about'
  );
  t.deepEqual(
    insured(jan, paid(30, 'alone', 660), paid(36, 'both', 620)).slice(0, 2),
    [20, 0],
    'one of them names somebody'
  );
  t.end();
});

test('410: a payment on 3383 alone', (t) => {
  const jan = month(20, '01', 1000, 300);
  const feb = month(48, '02', 1000, 300);
  for (const [x, left, asked, why] of [
    [1300, 0, 0, 'all of a month'],
    [1261, 39, 0, '3 in 100 less'],
    [1260, 40, 0, 'less than that'],
    [1339, 0, 0, '3 in 100 more'],
    [1000, 300, 0, 'the month’s 3383'],
    [970, 330, 0, '3 in 100 less than that'],
    [969, 331, 0, 'less'],
    [400, 1300, 400, 'a benefit, paid before the insurer’s money: asked'],
  ] as const)
    t.deepEqual(
      insured(jan, paid(30, 'alone', x)).slice(0, 2),
      [left, asked],
      why
    );
  t.deepEqual(
    insured(jan, feb, paid(50, 'alone', 2550)),
    [50, 0, 0, ''],
    'the oldest months together'
  );
  t.deepEqual(
    insured(jan, feb, paid(50, 'alone', 1990)),
    [610, 0, 0, ''],
    'and their 3383'
  );
  // Two transfers of one day are one payment, also where money for staff is
  // open. On different days each is more than what came in for them.
  for (const [a, b, left, asked, why] of [
    [30, 30, 20, 0, 'one day'],
    [18, 18, 20, 0, 'one day, before its entry'],
    [30, 31, 20, 0, 'two days'],
  ] as const)
    t.deepEqual(
      insured(
        ...[
          moneyIn(10, 200),
          jan,
          paid(a, 'alone', 660),
          paid(b, 'alone', 620),
        ].sort((x, y) => x.date.localeCompare(y.date))
      ).slice(0, 2),
      [left, asked],
      why
    );
  t.deepEqual(
    insured(
      jan,
      moneyIn(25, 1290),
      paid(30, 'alone', 640),
      paid(30, 'alone', 655)
    ).slice(0, 2),
    [1300, 1295],
    'as much money for the staff is open: asked'
  );
  t.deepEqual(
    insured(jan, moneyIn(25, 1290), paid(30, 'alone', 1300)).slice(0, 2),
    [1300, 1300],
    'as much money for the staff is open: asked'
  );
  // Before its entry: at most 31 days, all of it or its 3383.
  for (const [day, x, left, asked] of [
    [17, 1290, 10, 0],
    [17, 1320, 0, 0],
    [17, 985, 315, 0],
    [17, 900, 400, 0],
  ] as const)
    t.deepEqual(
      insured(paid(day, 'alone', x), jan).slice(0, 2),
      [left, asked],
      `${x} paid before the entry`
    );
  t.deepEqual(
    insured(paid(16, 'alone', 1290), feb).slice(0, 2),
    [10, 0],
    '32 days before'
  );
  // The rest of January first, then February before its entry.
  const rest = [jan, paid(21, 'alone', 1280), paid(40, 'alone', 1310)];
  t.deepEqual(insured(...rest), [0, 0, 0, ''], 'for what comes next');
  t.deepEqual(insured(...rest, feb), [10, 0, 0, ''], 'February’s');
  t.deepEqual(
    insured(jan, paid(21, 'alone', 1900), feb),
    [700, 0, 0, ''],
    '600 more'
  );
  t.end();
});

test('410: a payment with wages, or a line that names somebody', (t) => {
  // finance-architect: the insurer is often named, and a new party can be
  // both. On health insurance it is the insurer's, however small.
  const jan = month(20, '01', 1000, 300);
  const feb = month(48, '02', 1000, 300);
  for (const [social, health, left, asked, why] of [
    [60, 30, 1210, 0, 'a small part'],
    [355, 100, 845, 0, '35 in 100'],
    [950, 300, 50, 0, 'nearly a month'],
    [1000, 300, 0, 0, 'a month'],
  ] as const)
    t.deepEqual(
      insured(jan, paid(30, 'named', social, health)).slice(0, 2),
      [left, asked],
      why
    );
  t.deepEqual(
    insured(jan, paid(30, 'named', 1100, 300), feb),
    [1200, 0, 0, '02'],
    'too much comes off the next month'
  );
  // Before its entry, or with nothing open: by what a month came to.
  t.deepEqual(
    insured(paid(18, 'named', 990, 300), jan),
    [10, 0, 0, ''],
    'the first month'
  );
  t.deepEqual(insured(paid(18, 'named', 200, 90), jan), [1010, 0, 0, '01']);
  t.deepEqual(
    insured(
      jan,
      paid(30, 'named', 1000, 300),
      paid(46, 'named', 970, 300),
      feb
    ),
    [30, 0, 0, '']
  );
  // The opening balance can be of several months.
  const old = month(1, 'opening', 3000, 900);
  t.deepEqual(
    insured(old, paid(8, 'named', 1000, 300), jan),
    [3900, 0, 0, ''],
    'a third of it is a month'
  );
  t.end();
});

/** What is listed, what is asked about, and what is said. */
const told = (...events: Event[]) => {
  const s = splitKinds(events, STAFF);
  return [Number(s.main), s.notPlaced.map((x) => Number(x.amount)), unsure(s)];
};

test('410: a question only as far as money came in for the staff', (t) => {
  const jan = month(20, '01', 1000, 300);
  const old = [month(-90, '-', 1000, 300), paid(-80, 'insurer', 1000, 300)];
  const by = (...events: Event[]) => told(...old, ...events);
  const some = moneyIn(25, 500);
  t.deepEqual(by(jan, some, paid(30, 'alone', 900)), [400, [], [900]], 'more');
  t.deepEqual(by(jan, some, paid(30, 'alone', 480)), [1300, [480], []], 'less');
  t.deepEqual(by(jan, some, paid(30, 'alone', 510)), [1300, [510], []], 'near');
  t.deepEqual(by(jan, some, paid(30, 'alone', 516)), [784, [], [516]]);
  // Two of them can't both be theirs. As long as the others are as much.
  t.deepEqual(
    by(jan, some, paid(30, 'alone', 480), paid(33, 'alone', 490)),
    [1300, [480, 490], []],
    'either: neither is as much as came in'
  );
  t.deepEqual(
    by(
      jan,
      some,
      paid(30, 'alone', 480),
      paid(33, 'alone', 490),
      paid(36, 'alone', 460)
    ),
    [820, [490, 460], [480]],
    'the oldest is insurance'
  );
  // Once theirs is paid out, nothing is left to ask.
  t.deepEqual(
    by(jan, some, paid(30, 'alone', 500), paid(33, 'alone', 490)),
    [810, [], [490]],
    'paid out'
  );
  // A benefit that is asked about anyway takes from it.
  t.deepEqual(
    by(jan, some, paid(30, 'both', 400), paid(33, 'alone', 490)),
    [810, [400], [490]],
    'somebody is named'
  );
  t.end();
});

test('410: a payment that is unlike the insurance: asked, its own amount', (t) => {
  const jan = month(20, '01', 1000, 300);
  // Without a name: where all accounts are paid in one entry, and before.
  const before = [month(-90, '-', 1000, 300), paid(-80, 'insurer', 1000, 300)];
  const one = paid(30, 'alone', 400);
  t.deepEqual(told(...before, jan, one), [1300, [400], []]);
  t.deepEqual(told(jan, one), [900, [], [400]], 'never paid so');
  t.deepEqual(
    told(jan, one, paid(33, 'insurer', 1000, 300)),
    [0, [], []],
    'only later'
  );
  const health = (day: number) =>
    debit(day, 300, {
      points: 'insurer',
      byAccount: new Map([['3384', u(300)]]),
    });
  t.deepEqual(
    told(...before, jan, one, health(30)),
    [600, [], [400]],
    'one on 3384 that day'
  );
  t.deepEqual(told(...before, jan, one, health(31)), [1000, [400], []]);
  // With a name: never paid insurance, on any day.
  const [A, B] = ['A', 'B'].map(
    (name) =>
      (day: number, social: number, more = 0) =>
        debit(day, social + more, {
          points: more ? 'insurer' : 'alone',
          names: [name],
          byAccount: new Map([
            ['3383', u(social)],
            ['3384', u(more)],
          ]),
        })
  );
  t.deepEqual(told(jan, A(30, 400)), [1300, [400], []]);
  t.deepEqual(told(jan, A(30, 455)), [1300, [455], []]);
  t.deepEqual(told(jan, A(30, 456)), [844, [], [456]], 'more than 35 in 100');
  t.deepEqual(told(jan, A(30, 400), A(30, 56)), [844, [], [400, 56]], 'in two');
  t.deepEqual(told(jan, A(30, 400), B(30, 56)), [1300, [400, 56], []]);
  const feb = month(48, '02', 1000, 300);
  for (const [paidTo, why] of [
    [A(50, 1000, 300), 'on 3384'],
    [A(50, 1300), 'a month'],
    [A(50, 1000), 'its 3383'],
    [A(50, 500), 'more than a benefit'],
  ] as const) {
    const [left, asked] = told(jan, A(30, 400), feb, paidTo);
    t.deepEqual(
      [left, asked],
      [2600 - 400 - Number(paidTo.amount), []],
      `the insurer, by what it was paid later: ${why}`
    );
  }
  t.deepEqual(told(jan, A(30, 400), feb, B(50, 1300)), [1300, [400], []]);
  t.end();
});

test('410: nearly by chance', (t) => {
  // finance-architect, company 402: a benefit about as much as a small rest.
  const jan = month(20, '01', 1000, 300);
  const rest = [jan, paid(30, 'alone', 1100)];
  t.deepEqual(told(...rest, paid(33, 'alone', 198)), [2, [], [198]]);
  t.deepEqual(
    told(...rest, paid(33, 'alone', 198), moneyIn(40, 198)),
    [200, [], [1100]],
    'a benefit after all'
  );
  t.deepEqual(told(...rest, paid(33, 'alone', 200)), [0, [], []], 'the rest');
  // Two of one day that are nearly a month together, but unlike each other.
  t.deepEqual(
    told(jan, paid(30, 'alone', 1180), paid(30, 'alone', 100)),
    [20, [], [100]],
    'a benefit can be in it'
  );
  t.deepEqual(
    told(jan, paid(30, 'alone', 645), paid(30, 'alone', 640)),
    [15, [], []],
    'halves'
  );
  t.end();
});

test('410: what an entry says itself, also with the staff’s money in the books', (t) => {
  const jan = month(20, '01', 1000, 300);
  const to = (names: string[], day: number, on: number, more = {}) =>
    debit(day, on, {
      points: 'alone',
      names,
      byAccount: new Map([['3383', u(on)]]),
      ...more,
    });
  // An got something back with the wages: that makes An no insurer.
  t.deepEqual(
    told(
      jan,
      paid(30, 'insurer', 1000, 300),
      to(['An'], 32, 50, { points: 'insurer', wages: true }),
      month(48, '02', 1000, 300),
      to(['An'], 60, 200)
    ).slice(0, 2),
    [1250, [200]],
    'a name with wages: asked about later'
  );
  // Asked about already: that doesn't make another one the insurer's.
  t.deepEqual(
    told(jan, moneyIn(25, 700), to(['An'], 30, 400), paid(33, 'alone', 290)),
    [1300, [400, 290], []],
    'one to somebody, one without a name'
  );
  // Two on one day are one payment: more than any benefit is, by the month
  // that is booked when it is asked about.
  const large = [paid(41, 'alone', 240), paid(41, 'alone', 240)];
  t.deepEqual(
    told(
      month(20, '01', 3000, 900),
      paid(30, 'insurer', 3000, 900),
      ...large,
      month(48, '02', 1000, 300)
    ),
    [820, [], [240, 240]],
    'large in two, for a month that is smaller'
  );
  t.deepEqual(
    told(paid(5, 'insurer', 3000, 900), ...large, jan),
    [0, [], []],
    'large in two, before the first month'
  );
  // Just what is open on 3384, to a name that was never paid before.
  t.deepEqual(
    told(
      jan,
      moneyIn(25, 700),
      debit(30, 300, {
        points: 'insurer',
        names: ['A'],
        byAccount: new Map([['3384', u(300)]]),
      })
    ),
    [1000, [], []],
    'a whole account'
  );
  // Money back to somebody, with nothing open: said as paid too much, once.
  const back = splitKinds(
    [
      jan,
      paid(30, 'insurer', 1000, 300),
      debit(33, 50, {
        points: 'insurer',
        names: ['An'],
        byAccount: new Map([['3384', u(50)]]),
      }),
      month(48, '02', 1000, 300),
    ],
    STAFF
  );
  t.deepEqual(
    [Number(back.main), unsure(back), back.placed.map((x) => x.carried ?? '')],
    [1250, [], ['', '02']],
    'paid too much'
  );
  // The insurer is named on a full payment: a small rest is no question.
  t.deepEqual(
    told(
      jan,
      paid(30, 'named', 1000, 300),
      moneyIn(32, 500),
      month(48, '02', 1000, 300),
      to(['A'], 60, 300)
    ),
    [1000, [], []],
    'the insurer by name'
  );
  t.deepEqual(
    told(
      jan,
      moneyIn(22, 2000),
      debit(30, 1200, { points: 'insurer', wages: true })
    ),
    [100, [], []],
    'with wages, and more than all staff’s part'
  );
  t.deepEqual(
    told(
      jan,
      moneyIn(22, 900),
      paid(30, 'alone', 420),
      paid(30, 'alone', 420),
      paid(30, 'insurer', 0, 270)
    ),
    [190, [], []],
    'two halves beside health insurance'
  );
  t.deepEqual(
    told(jan, to(['An'], 30, 900), paid(30, 'insurer', 0, 300)),
    [100, [], [900]],
    'somebody named beside it: counted, and said'
  );
  t.deepEqual(
    told(jan, paid(30, 'insurer', 1000, 100), paid(33, 'alone', 198)),
    [2, [], [198]],
    'nearly the small rest: said'
  );
  t.deepEqual(
    told(jan, paid(30, 'insurer', 1000, 100), paid(33, 'alone', 200)),
    [0, [], []],
    'just the small rest'
  );
  t.deepEqual(
    told(jan, moneyIn(22, 700), paid(30, 'alone', 645), paid(30, 'alone', 640)),
    [15, [], []],
    'halves that are a month together, and as much for the staff'
  );
  t.deepEqual(
    told(jan, paid(30, 'insurer', 1000, 100), to(['An'], 33, 198)),
    [2, [], [198]],
    'also to somebody named'
  );
  t.deepEqual(
    told(jan, to(['An'], 32, 50, { points: 'insurer', wages: true })),
    [1250, [], [50]],
    'with wages and health insurance: no question'
  );
  t.deepEqual(
    told(paid(16, 'alone', 900), paid(16, 'insurer', 0, 270), jan),
    [130, [], []],
    'by account, before the first month is entered'
  );
  t.deepEqual(
    told(
      moneyIn(2, 700),
      paid(16, 'alone', 1290),
      jan,
      month(48, '02', 1000, 300)
    ),
    [1310, [], []],
    'nearly the month, before it is entered'
  );
  t.deepEqual(
    told(jan, moneyIn(22, 1100), paid(30, 'alone', 985)),
    [315, [], []],
    'nearly what the month has on 3383'
  );
  t.deepEqual(
    told(
      jan,
      moneyIn(22, 300),
      paid(30, 'insurer', 0, 300),
      paid(30, 'alone', 300)
    ),
    [1000, [], []],
    'a benefit just as large as the health insurance of that day'
  );
  t.deepEqual(
    told(owed(1, 'main', OPENING, 5000), jan, to(['An'], 30, 500)),
    [5800, [], [500]],
    'more than a third of a month, though not of the opening balance'
  );
  t.deepEqual(
    told(
      jan,
      paid(30, 'insurer', 1000, 300),
      month(48, '02', 1000, 300),
      paid(52, 'alone', 460),
      paid(55, 'insurer', 1000, 300),
      month(76, '03', 1500, 500)
    ),
    [1540, [], [460]],
    'more than a third of a month on its day'
  );
  t.deepEqual(
    told(
      jan,
      debit(30, 300, {
        points: 'insurer',
        wages: true,
        byAccount: new Map([['3384', u(300)]]),
      })
    ),
    [1000, [], []],
    'with wages, and just the health insurance'
  );
  // All of it on 3383: who was paid a month is the insurer.
  const one = month(20, '01', 1300);
  t.deepEqual(
    told(
      one,
      paid(30, 'both', 1300),
      moneyIn(32, 500),
      month(48, '02', 1300),
      paid(60, 'both', 300)
    ),
    [1000, [], []],
    'the insurer, as it was paid a month'
  );
  // One is asked about by itself. It is none of the others, which can all be
  // for the staff.
  t.deepEqual(
    told(
      jan,
      moneyIn(22, 900),
      to(['An'], 30, 300),
      paid(31, 'alone', 590)
    ).slice(0, 2),
    [1300, [300, 590]],
    'both are asked about'
  );
  t.deepEqual(
    told(jan, paid(30, 'alone', 1500)),
    [0, [], [1300]],
    'more than all that is open: said'
  );
  t.deepEqual(
    told(
      moneyIn(1, 500),
      paid(2, 'alone', 1000),
      month(50, '02', 1000),
      month(78, '03', 1000)
    ),
    [1000, [], [1000]],
    'paid long before a month of the same amount: said'
  );
  // January's payment, before its entry, paid a rest of December first; and
  // another one went out that day. Its own month needs no word for it.
  t.deepEqual(
    insured(
      month(1, '12', 1000, 300),
      paid(8, 'insurer', 900, 300),
      paid(16, 'insurer', 1000, 300),
      paid(16, 'insurer', 400, 0),
      jan
    ),
    [0, 0, 0, '01'],
    'only the other one is said'
  );
  t.end();
});

test('410: a month in two entries, paid before them', (t) => {
  const before = paid(18, 'insurer', 990, 300);
  const [first, second] = [
    month(20, '01', 670, 200),
    month(20, '01', 330, 100),
  ];
  t.deepEqual(insured(before, first, second), [10, 0, 0, '']);
  t.deepEqual(
    insured(month(1, '12', 500), before, first, second),
    [510, 0, 0, '01'],
    'a rest of 500 first: then it isn’t plain'
  );
  t.deepEqual(
    insured(month(1, '12', 30), before, first, second),
    [40, 0, 0, ''],
    'a small rest'
  );
  t.deepEqual(
    insured(
      paid(18, 'insurer', 1030, 300),
      first,
      second,
      month(48, '02', 1300)
    ),
    [1270, 0, 0, '02']
  );
  t.end();
});

test('410: tax paid too much: the next one, its own first', (t) => {
  const q1 = owed(1, 'main', 'Q1', 500);
  const said = (...events: Event[]) => {
    const s = splitKinds(events, TAX);
    return [
      Number(s.main),
      Number(s.other),
      s.placed.flatMap((x) => (x.carried ? [`${x.carried} ${x.amount}`] : [])),
    ];
  };
  t.deepEqual(said(q1, debit(20, 560), owed(30, 'main', 'Q2', 400)), [
    340,
    0,
    ['Q2 60'],
  ]);
  // Tax on profit, paid some days before it is booked: not the wages' tax.
  t.deepEqual(said(q1, debit(20, 560), owed(25, 'main', 'Q2', 400)), [
    340,
    0,
    ['Q2 60'],
  ]);
  t.deepEqual(
    said(
      q1,
      debit(20, 560),
      owed(25, 'main', 'Q2', 400),
      owed(30, 'other', '01', 60)
    ),
    [400, 0, []],
    'once it is booked'
  );
  // Too much by its link: for that kind only.
  t.deepEqual(
    said(
      owed(1, 'other', '01', 50),
      debit(20, 90, { kind: 'other' }),
      owed(30, 'main', 'Q2', 400)
    ),
    [400, 0, []]
  );
  // The payer reckons with what was booked: 400, though 340 is open.
  t.deepEqual(
    said(
      q1,
      debit(20, 560),
      owed(30, 'main', 'Q2', 400),
      owed(31, 'other', '02', 70),
      debit(40, 400)
    ),
    [0, 70, []]
  );
  // Paid some days before its entry, and not the same: said, for tax.
  t.deepEqual(
    said(
      owed(1, 'main', 'Q1', 100),
      debit(20, 490),
      owed(30, 'main', 'Q2', 400)
    ),
    [10, 0, ['Q2 390']]
  );
  // Linked to an entry of a later day: for that one only, however long after.
  const known = debit(1, 100, { kind: 'main', item: 'Q2' });
  t.deepEqual(
    said(known, owed(25, 'main', 'Q1', 60), owed(60, 'main', 'Q2', 100)),
    [60, 0, []]
  );
  // Too much for another kind by its link: used by a payment that is no whole
  // amount without it.
  const linked = [
    owed(1, 'other', '01', 50),
    debit(20, 90, { kind: 'other' }),
    owed(30, 'main', 'Q2', 100),
  ];
  t.deepEqual(said(...linked, debit(40, 60)), [0, 0, []]);
  t.deepEqual(
    said(...linked, owed(31, 'main', 'Q3', 40), debit(40, 100)),
    [40, 0, []],
    'a whole amount without it'
  );
  t.deepEqual(
    said(...linked, owed(31, 'main', 'Q3', 70), debit(40, 60)),
    [70, 0, []],
    'one of two'
  );
  // Given back later: what it had paid is open again.
  t.deepEqual(
    said(q1, debit(20, 560), owed(30, 'main', 'Q2', 400), moneyIn(40, 60)),
    [400, 0, []]
  );
  t.end();
});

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

test('410: random insurance: habits crossed, three rules at every date', (t) => {
  // finance-architect’s and the lead’s rules, 27 December. They hold for each
  // company and each day, whatever the payments were for.
  let [asked, said, paidAhead] = [0, 0, 0];
  const share = { '3383': 255, '3384': 45, '3385': 20 };
  type Account = keyof typeof share;
  const accounts = Object.keys(share) as Account[];
  for (const seed of SEEDS) {
    const roll = dice(seed * 6007);
    const how = ['one', 'apart', 'on 3383'][roll(3)];
    const less = [0, 0, 5, 10, 20][roll(5)];
    const halves = !roll(3);
    const named = [[], [], ['BHXH'], ['BHXH', 'An']][roll(4)];
    const staffMoney = roll(3);
    const early = !roll(4);
    const events: { day: number; of: (day: number) => Event }[] = [];
    const add = (day: number, of: (d: number) => Event) =>
      events.push({ day, of });
    const pays = (day: number, rows: [Account, number][]) => {
      const on = new Map(rows.map(([a, x]) => [a as string, u(x)]));
      const alone = rows.length === 1 && rows[0][0] === '3383';
      const points = alone ? 'alone' : 'insurer';
      const names = named.length ? [named[roll(named.length)]] : [];
      const all = rows.reduce((x, r) => x + r[1], 0);
      add(day, (d) => debit(d, all, { points, names, byAccount: on }));
    };
    for (let m = 0; m < 5; m += 1) {
      const size = 1000 + 10 * roll(30);
      const full = (a: Account) => share[a] * size;
      const booked: [Account, number][] =
        how === 'on 3383'
          ? [['3383', accounts.reduce((x, a) => x + full(a), 0)]]
          : accounts.map((a) => [a, full(a)]);
      const all = booked.reduce((x, r) => x + r[1], 0);
      add(m * 28 + 24, (d) => ({
        ...owed(d, 'main', `2026-0${m + 1}`, all),
        byAccount: new Map(booked.map(([a, x]) => [a as string, u(x)])),
      }));
      const day = m * 28 + (early ? 22 : 38);
      if (roll(6))
        for (let part = 0; part < (halves ? 2 : 1); part += 1) {
          const paid = booked.map(([a, x]): [Account, number] => [
            a,
            Math.round((x * (100 - less)) / 100 / (halves ? 2 : 1)),
          ]);
          if (how === 'apart') for (const row of paid) pays(day, [row]);
          else pays(day, paid);
        }
      // A benefit: before its money, after it, or the money never comes.
      if (staffMoney && !roll(3)) {
        const n = 1000 * (20 + roll(90));
        const names = roll(2) ? ['Binh'] : [];
        const to = m * 28 + 30 + roll(12);
        const known = roll(4) ? {} : { kind: 'other' };
        add(to, (d) =>
          debit(d, n, {
            ...known,
            points: 'alone',
            names,
            byAccount: new Map([['3383', u(n)]]),
          })
        );
        if (roll(3)) add(to + roll(40) - 15, (d) => moneyIn(d, n));
        else if (staffMoney === 2) add(to + 3, (d) => claim(d, n));
      }
    }
    events.sort((a, b) => a.day - b.day);
    const so: Event[] = [];
    for (const { day, of } of events) {
      so.push(of(day));
      const s = splitKinds(so, STAFF);
      const total = (x: { amount: Units }[]) =>
        x.reduce((n, y) => n + Number(y.amount), 0);
      const by = (is: Event['is']) => total(so.filter((e) => e.is === is));
      const [waits, over] = [total(s.notPlaced), total(s.over)];
      const bad: string[] = [];
      // 1. The parts of a payment add up to it, to the đồng.
      for (const e of so)
        if (e.is === 'debit') {
          const its = (x: { name: string }) => x.name === e.name;
          const parts = [s.placed, s.notPlaced, s.over].map((x) =>
            total(x.filter(its))
          );
          for (const [key, x] of s.refunded)
            if (key.endsWith(e.name)) parts.push(Number(x));
          if (parts.reduce((n, x) => n + x, 0) !== Number(e.amount))
            bad.push(`${e.name} is not the sum of its parts`);
        }
      // 2. What is listed: the balance, and what each part explains.
      const balance = by('owed') + by('moneyIn') - by('debit') - by('claim');
      const listed = Number(s.main) + Number(s.other);
      const open = total(s.claims);
      if (listed !== balance + waits + over + open + Number(s.ahead))
        bad.push(`listed ${listed}, balance ${balance}`);
      // 3. A question: about what can be a benefit. No more than came in for
      // the staff, but for what is itself unlike the insurance.
      const month = Math.max(
        ...so.map((e) => (e.is === 'owed' ? Number(e.amount) : 0))
      );
      const waiting = so.filter(
        (e) => e.is === 'debit' && s.notPlaced.some((p) => p.name === e.name)
      ) as Extract<Event, { is: 'debit' }>[];
      // Before the first payroll there is no month to measure by.
      const large = waiting.filter(
        (e) => month && Number(e.amount) * 100 > month * 35
      );
      if (waiting.some((e) => e.points === 'insurer'))
        bad.push('asks about health insurance');
      if (total(large) > Number(s.other) * 1.03)
        bad.push('asks about more than came in for the staff');
      if (
        large.some(
          (e) =>
            !e.names?.length &&
            so.some(
              (x) =>
                x.is === 'debit' && x.date === e.date && x.points === 'insurer'
            )
        )
      )
        bad.push('asks about the insurer’s');
      asked += waits ? 1 : 0;
      said += s.placed.some((x) => x.unsure) ? 1 : 0;
      paidAhead += s.ahead ? 1 : 0;
      if (bad.length) {
        t.fail(
          `${seed}: ${how}, ${less} less, halves ${String(halves)}, ${String(
            named
          )}: ${bad.join('; ')} ${JSON.stringify(short(s))}\n${so
            .map(
              (e) =>
                `${e.date} ${e.name} ${e.is} ${String(e.amount)} ${
                  'names' in e ? String(e.names) : ''
                }`
            )
            .join('\n')}`
        );
        break;
      }
    }
  }
  t.ok(asked > SEEDS.length / 4, `${asked} times something was asked`);
  t.ok(said > SEEDS.length / 4, `${said} times something was said`);
  t.ok(paidAhead > 20, `${paidAhead} times paid ahead`);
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
      [1, 0],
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
    [0, 0],
    'paid twice: the next quarter is paid with it'
  );
  t.end();
});
