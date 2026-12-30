/**
 * Issue 277, part 1b: what the return takes off for earlier losses. The cases
 * and their figures were worked out by hand before the code (the team's paper
 * 277, CASES-1b), in million đồng.
 */
import test from 'tape';
import { ZERO, parseUnits } from '../decimal';
import {
  EARLIER_QUESTIONS,
  EarlierAnswer,
  EarlierEntry,
  EarlierReturn,
  EarlierStop,
  earlierLossesTaken,
  earlierYears,
} from '../earlierReturns';

const u = (v: number | string) => parseUnits(v)!;
const M = 1_000_000;
const m = (v: number) => u(Math.round(v * M));
const back = (v: bigint) => Number(v / u(1)) / M;

type Took = Record<string, number>;
interface Year {
  c1?: number;
  c2?: number;
  took?: Took;
  isExempt?: boolean;
  filed?: EarlierReturn['filed'];
}
const L = (loss: number): Year => ({ c1: -loss });
const P = (c1: number, took: Took = {}): Year => ({ c1, took });
const NO = Object.fromEntries(
  EARLIER_QUESTIONS.map((q) => [q, 'no' as EarlierAnswer])
);

/** Every year that isn't named was filed with 0. */
function entry(years: Record<number, Year>, returnYear = 2026): EarlierEntry {
  return {
    answers: { ...NO },
    returns: earlierYears(returnYear).map((year) => {
      const { c1 = 0, c2 = 0, took = {}, isExempt, filed } = years[year] ?? {};
      return {
        year,
        filed: filed ?? 'filed',
        c1: m(c1),
        c2: m(c2),
        isExempt,
        took: Object.fromEntries(
          Object.entries(took).map(([k, v]) => [k, m(v)])
        ),
      };
    }),
  };
}
const run = (years: Record<number, Year>, profit: number, year = 2026) => {
  const r = earlierLossesTaken(year, m(profit), entry(years, year));
  return {
    taken: back(r.taken),
    now: Object.fromEntries(r.lines.map((l) => [l.year, back(l.now)])),
    left: Object.fromEntries(r.lines.map((l) => [l.year, back(l.left)])),
    ends: Object.fromEntries(
      r.lines.filter((l) => l.ends > ZERO).map((l) => [l.year, back(l.ends)])
    ),
    stops: r.stops,
  };
};
const words = (stops: EarlierStop[]) =>
  stops.map((s) =>
    s.why === 'question'
      ? `${s.question} ${s.answer}`
      : `${s.why} ${s.year}${'amount' in s ? ` ${back(s.amount)}` : ''}`
  );

const FIRST = { 2021: L(30), 2023: L(50), 2025: L(40) };

test('277: finance-architect’s two cases, line by line', (t) => {
  const one = earlierLossesTaken(2026, m(60), entry(FIRST));
  t.deepEqual(
    one.lines.map((l) => [
      l.year,
      ...[l.loss, l.before, l.now, l.left].map(back),
      l.lastYear,
    ]),
    [
      [2021, 30, 0, 30, 0, 2026],
      [2023, 50, 0, 30, 20, 2028],
      [2025, 40, 0, 0, 40, 2030],
    ],
    '2026, a profit of 60'
  );
  t.equal(back(one.taken), 60);
  const next = earlierLossesTaken(
    2027,
    m(100),
    entry(
      { 2023: L(50), 2025: L(40), 2026: P(60, { 2023: 30, older: 30 }) },
      2027
    )
  );
  // 2021 is still one of the five years before 2026, but not before 2027.
  t.deepEqual(
    next.lines.map((l) => [
      l.year,
      ...[l.loss, l.before, l.now, l.left].map(back),
    ]),
    [
      [2023, 50, 30, 20, 0],
      [2025, 40, 0, 40, 0],
    ],
    '2027, a profit of 100: no line for 2021'
  );
  t.equal(back(next.taken), 60, 'C4 is 40');
  const two = run({ ...FIRST, 2024: P(20, { 2021: 20 }) }, 60);
  t.deepEqual(
    [two.taken, two.now, two.left],
    [60, { 2021: 10, 2023: 50, 2025: 0 }, { 2021: 0, 2023: 0, 2025: 40 }],
    '2024 corrected'
  );
  t.end();
});

test('277: what is taken off', (t) => {
  const cases: [string, Record<number, Year>, number, number, object][] = [
    [
      'exempt income is no gap',
      { 2021: L(30), 2022: { c1: 20, c2: 15, took: { 2021: 5 } } },
      60,
      25,
      { 2021: 0 },
    ],
    [
      'an older loss is no gap',
      { 2021: L(30), 2022: P(20, { older: 20 }) },
      60,
      30,
      { 2021: 0 },
    ],
    [
      'the loss is C1 less C2',
      { 2021: { c1: -30, c2: 10 } },
      60,
      40,
      { 2021: 0 },
    ],
    [
      'a loss that looks like a profit',
      { 2023: { c1: 5, c2: 10 } },
      60,
      5,
      { 2023: 0 },
    ],
    [
      'newest first stays as filed',
      { 2021: L(30), 2023: L(50), 2024: P(20, { 2023: 20 }) },
      70,
      60,
      { 2021: 0, 2023: 0 },
    ],
    [
      'a profit before the loss is no gap',
      { 2022: P(30), 2023: L(10) },
      60,
      10,
      { 2023: 0 },
    ],
    ['used up', { 2021: L(10), 2022: P(30, { 2021: 10 }) }, 60, 0, { 2021: 0 }],
    ['exactly the profit', { 2024: L(60) }, 60, 60, { 2024: 0 }],
    ['no profit', { 2024: L(60) }, 0, 0, { 2024: 60 }],
    ['a loss this year', { 2024: L(60) }, -5, 0, { 2024: 60 }],
    [
      'an exempt year before the loss',
      { 2021: { isExempt: true }, 2022: L(30) },
      60,
      30,
      { 2022: 0 },
    ],
    [
      'an exempt year after a loss that is used up',
      {
        2021: L(30),
        2022: P(30, { 2021: 30 }),
        2023: { isExempt: true, c1: 5 },
      },
      60,
      0,
      { 2021: 0 },
    ],
    ['no loss at all', {}, 60, 0, {}],
    [
      'a company set up in 2024',
      {
        2021: { filed: 'none' },
        2022: { filed: 'none' },
        2023: { filed: 'none' },
        2024: L(10),
      },
      60,
      10,
      { 2024: 0 },
    ],
  ];
  for (const [name, years, profit, taken, left] of cases) {
    const r = run(years, profit);
    t.deepEqual([words(r.stops), r.taken, r.left], [[], taken, left], name);
  }
  t.end();
});

test('277: one đồng, and the fifth and the sixth year', (t) => {
  const years = entry({ 2024: L(60) });
  for (const [by, taken, left] of [
    [-1, 59_999_999, 1],
    [1, 60_000_000, 0],
  ]) {
    const r = earlierLossesTaken(2026, m(60) + u(by), years);
    t.deepEqual([r.taken, r.lines[0].left], [u(taken), u(left)], `${by}`);
  }
  const last = run({ 2021: L(100) }, 60);
  t.deepEqual(
    [last.taken, last.left, last.ends],
    [60, { 2021: 0 }, { 2021: 40 }],
    'the fifth year: what is left ends'
  );
  const fifth = run({ 2022: L(100) }, 60, 2027);
  t.deepEqual([fifth.taken, fifth.ends], [60, { 2022: 40 }]);
  const before = run({ 2022: L(100) }, 60);
  t.deepEqual([before.left, before.ends], [{ 2022: 40 }, {}], 'the fourth');
  const sixth = earlierLossesTaken(2027, m(60), {
    ...entry({}, 2027),
    returns: [
      ...entry({}, 2027).returns,
      { year: 2021, filed: 'filed', c1: -m(100) },
    ],
  });
  t.deepEqual([back(sixth.taken), sixth.lines], [0, []], 'the sixth year');
  t.end();
});

test('277: a year in which business was suspended', (t) => {
  const Z: Year = { filed: 'suspended' };
  const r = run({ 2021: L(30), 2022: Z, 2023: P(10, { 2021: 10 }) }, 60);
  t.deepEqual(r.stops, [], 'needs no return');
  t.deepEqual(r.now, { 2021: 20 }, 'and the five years run on through it');
  t.deepEqual(r.ends, {}, '2026 is the last year of 2021, and uses it up');
  t.deepEqual(
    words(run({ 2021: Z, 2022: { filed: 'none' } }, 60).stops),
    ['existedBefore 2022'],
    'the company existed then'
  );
  t.end();
});

test('277: nothing is taken off, and why', (t) => {
  const cases: [Record<number, Year>, string[]][] = [
    [{ 2021: L(30), 2024: P(20) }, ['tookLess 2024 20']],
    [{ 2021: L(10), 2022: P(30) }, ['tookLess 2022 10']],
    [{ 2021: L(30), 2022: P(20, { older: 5 }) }, ['tookLess 2022 15']],
    [{ 2021: L(10), 2022: P(10), 2023: P(10) }, ['tookLess 2022 10']],
    [
      { 2021: L(30), 2022: P(10), 2023: P(10) },
      ['tookLess 2022 10', 'tookLess 2023 10'],
    ],
    [{ 2021: L(30), 2022: P(10, { 2021: 20 }) }, ['tookMore 2022 10']],
    [{ 2021: L(30), 2022: P(50, { 2021: 40 }) }, ['tookMore 2022 10']],
    [
      { 2021: L(30), 2022: P(20, { 2021: 20 }), 2023: P(20, { 2021: 20 }) },
      ['tookMore 2023 10'],
    ],
    [{ 2021: L(30), 2022: { c1: -5, took: { 2021: 5 } } }, ['tookMore 2022 5']],
    [{ 2022: P(20, { 2021: 20 }) }, ['tookMore 2022 20']],
    [
      { 2021: L(30), 2023: { isExempt: true, c1: 20 } },
      ['exemptAfterLoss 2023'],
    ],
    [{ 2022: { isExempt: true, c1: -30 } }, ['exemptWithLoss 2022']],
    [{ 2021: L(30), 2022: { filed: 'none' } }, ['existedBefore 2022']],
    [{ 2021: L(30), 2022: { filed: 'unknown' } }, ['missing 2022']],
    [
      { 2021: L(30), 2022: { filed: 'unknown' }, 2023: P(20) },
      ['missing 2022'],
    ],
  ];
  for (const [years, stops] of cases) {
    const r = run(years, 60);
    t.deepEqual([words(r.stops), r.taken, r.now], [stops, 0, {}], stops.join());
  }
  for (const q of EARLIER_QUESTIONS)
    for (const answer of ['yes', 'unknown', undefined] as const) {
      const e = entry(FIRST);
      const r = earlierLossesTaken(2026, m(60), {
        ...e,
        answers: { ...e.answers, [q]: answer },
      });
      t.deepEqual(
        [words(r.stops), r.taken, r.lines.length],
        [[`${q} ${answer ?? 'unknown'}`], ZERO, 0],
        `${q}: ${answer ?? 'no answer'}`
      );
    }
  for (const year of earlierYears(2026)) {
    const e = entry(FIRST);
    const r = earlierLossesTaken(2026, m(60), {
      ...e,
      returns: e.returns.filter((x) => x.year !== year),
    });
    t.deepEqual([words(r.stops), r.taken], [[`missing ${year}`], ZERO]);
  }
  const none = earlierLossesTaken(2026, m(60), { returns: [], answers: {} });
  t.equal(none.stops.length, 11, 'all reasons at once');
  t.end();
});
