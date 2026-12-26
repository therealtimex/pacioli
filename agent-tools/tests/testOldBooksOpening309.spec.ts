/**
 * Issue 309: the old closing balances beside Pacioli's opening ones. Made-up
 * figures (shared rule 9); the books themselves come with the tool's tests.
 */
import test from 'tape';
import { formatUnits, parseUnits } from '../decimal';
import {
  Balance,
  Line,
  Move,
  compareOpening,
} from '../oldBooks/compareOpening';
import { readOldFile } from '../oldBooks/file';

const u = (n: number | string) => parseUnits(String(n))!;
const f = (n: bigint | null) => (n === null ? '-' : formatUnits(n, 0));

/** Closing balances alone: they stood there all year. */
type Sheet = Record<string, number | string | [number, number]>;
const content = (sheet: Sheet) =>
  Object.entries(sheet)
    .map(([code, x]) => {
      const [dr, cr] = Array.isArray(x)
        ? x
        : String(x).startsWith('-')
        ? ['', String(x).slice(1)]
        : [x, ''];
      return `${code},N${code},${dr},${cr},,,${dr},${cr}`;
    })
    .join('\n');
const PARENTS: Record<string, string> = {
  1111: '111',
  1121: '112',
  11211: '1121',
  1311: '131',
  1312: '131',
  4118: '411',
  4211: '421',
  4212: '421',
};
/** Pacioli's balances: the accounts posted to, and the sums above them. */
const books = (posted: Record<string, number | string>): Balance[] => {
  const net = new Map<string, bigint>();
  for (const [code, n] of Object.entries(posted))
    for (const c of [code, PARENTS[code]])
      if (c) net.set(c, (net.get(c) ?? 0n) + u(n));
  return [...net].map(([code, n]) => ({
    code,
    name: `P${code}`,
    parent: PARENTS[code] ?? null,
    net: n,
  }));
};
const compare = (
  sheet: Sheet,
  posted: Record<string, number | string>,
  more: { moves?: Move[]; isYearStart?: boolean } = {}
) =>
  compareOpening({
    file: readOldFile(
      content(sheet),
      new Map(Object.entries(PARENTS).map(([c, p]) => [c, p]))
    ),
    pacioli: books(posted),
    decimals: 0,
    isYearStart: true,
    ...more,
  });
const short = (l: Line) =>
  `${l.code} ${f(l.old)} ${f(l.pacioli)} ${f(l.rest)}` +
  (l.within ? ` in ${l.within}` : '');

test('309: the same balances', (t) => {
  const c = compare(
    { 111: 700, 1111: 700, 131: 300, 411: -1000 },
    { 1111: 700, 131: 300, 411: -1000 }
  );
  t.equal(c.outcome, 'MATCHES');
  t.deepEqual([c.differences, c.rounded, c.bothSides], [[], [], []]);
  t.notOk(c.isReversed);
  t.end();
});

test('309: one account with another amount, and one on one side only', (t) => {
  const c = compare(
    { 1111: 700, 131: 300, 411: -1000 },
    { 1111: 650, 242: 50, 131: 300, 411: -1000 }
  );
  t.equal(c.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(c.differences.map(short), ['1111 700 650 -50', '242 - 50 50']);
  const gone = compare(
    { 1111: 700, 242: 300, 411: -1000 },
    { 1111: 700, 411: -1000 }
  );
  t.deepEqual(gone.differences.map(short), ['242 300 - -300']);
  t.end();
});

test('309: whole đồng, by the import’s own rule and no further', (t) => {
  const sheet = { 1111: '100.4', 131: '100.4', 411: '-200.8' };
  const c = compare(sheet, { 1111: 100, 131: 101, 411: -201 });
  t.equal(c.outcome, 'MATCHES_APART_FROM_ROUNDING');
  t.deepEqual(
    c.rounded.map((l) => `${l.code} ${f(l.by)}`),
    ['131 0.6', '411 -0.2', '1111 -0.4'],
    'each account is named'
  );
  // The same sum, but not where the rule puts it.
  const other = compare(sheet, { 1111: 101, 131: 100, 411: -201 });
  t.equal(other.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(
    other.differences.map((l) => `${l.code} ${f(l.rounding)} ${f(l.rest)}`),
    ['1111 -0.4 1', '131 0.6 -1']
  );
  const off = compare(
    { ...sheet, 411: '-200.802' },
    { 1111: 100, 131: 101, 411: -201 }
  );
  t.deepEqual(
    off.differences.map((l) => `${l.code} ${f(l.rest)}`),
    ['131 1'],
    'a file that is off by 0.002 isn’t whole: no line takes a remainder'
  );
  const one = compare({ 1111: 100, 411: -100 }, { 1111: 101, 411: -101 });
  t.equal(
    one.outcome,
    'DOES_NOT_MATCH',
    'whole amounts: 1 đồng is unexplained'
  );
  t.end();
});

test('309: more or fewer sub-accounts than the old books', (t) => {
  const more = compare(
    { 131: 300, 411: -300 },
    { 1311: 200, 1312: 100, 411: -300 }
  );
  t.equal(more.outcome, 'MATCHES', '131 as a whole');
  const fewer = compare(
    { 112: 500, 1121: 500, 411: -500 },
    { 112: 500, 411: -500 }
  );
  t.deepEqual(
    fewer.differences.map(short),
    ['1121 500 - -500 in 112'],
    'told, and that 112 agrees'
  );
  const deeper = compare(
    { 112: 500, 1121: 500, 11211: 500, 411: -500 },
    { 1121: 500, 411: -500 }
  );
  t.deepEqual(
    deeper.differences.map(short),
    ['11211 500 - -500 in 1121'],
    'the nearest that agrees, not 112'
  );
  const wrong = compare(
    { 112: 500, 1121: 500, 411: -500 },
    { 112: 450, 411: -450 }
  );
  t.deepEqual(
    wrong.differences.map(short),
    ['1121 500 - -500', '112 - 450 450', '411 -500 -450 50'],
    'and not when it doesn’t'
  );
  t.end();
});

test('309: an account that got sub-accounts after its postings', (t) => {
  const c = compare(
    { 1111: 300, 411: -300 },
    { 1111: 300, 112: 40, 1121: 60, 411: -400 }
  );
  t.deepEqual(
    c.differences.map(short),
    ['411 -300 -400 -100', '1121 - 60 60', '112 - 40 40'],
    'what is on it alone is told too'
  );
  t.end();
});

test('309: both sides in the old books', (t) => {
  const c = compare(
    { 1111: 700, 131: [500, 200], 411: -1000 },
    { 1111: 700, 131: 300, 411: -1000 }
  );
  t.equal(c.outcome, 'MATCHES', 'in net');
  t.deepEqual(
    c.bothSides.map((b) => [b.code, f(b.debit), f(b.credit)]),
    [['131', '500', '200']]
  );
  t.end();
});

test('309: last year’s result, 4212 to 4211', (t) => {
  const sheet = { 1111: 90, 421: -90, 4211: -30, 4212: -60 };
  const moved = compare(sheet, { 1111: 90, 4211: -90 });
  t.equal(moved.outcome, 'MATCHES');
  t.equal(f(moved.yearResult), '-60', 'and it says so');
  for (const [why, c] of [
    ['only a part', compare(sheet, { 1111: 90, 4211: -50, 4212: -40 })],
    [
      'not at the start of a year',
      compare(sheet, { 1111: 90, 4211: -90 }, { isYearStart: false }),
    ],
    ['421 differs', compare(sheet, { 1111: 80, 4211: -80 })],
    [
      'something on 421 itself',
      compare(sheet, { 1111: 95, 421: -5, 4211: -90 }),
    ],
  ] as const) {
    t.equal(c.outcome, 'DOES_NOT_MATCH', why);
    t.equal(c.yearResult, null, why);
  }
  t.end();
});

test('309: codes that an import changed', (t) => {
  const sheet = { 1111: 100, 138: 50, 441: -150 };
  const posted = { 1111: 100, 138: 20, 2281: 30, 4118: -150 };
  const moves = [
    { from: '441', to: '4118', amount: null },
    { from: '138', to: '2281', amount: u(30) },
  ];
  t.equal(compare(sheet, posted, { moves }).outcome, 'MATCHES');
  const without = compare(sheet, posted);
  t.deepEqual(
    without.differences.map((l) => l.code),
    ['4118', '441', '138', '2281'],
    'never guessed from equal amounts'
  );
  t.end();
});

test('309: columns the other way round, and a year not closed', (t) => {
  const c = compare({ 1111: -100, 411: 100 }, { 1111: 100, 411: -100 });
  t.ok(c.isReversed);
  t.equal(c.outcome, 'DOES_NOT_MATCH');
  const more = compare(
    { 1111: -100, 411: 100 },
    { 1111: 100, 411: -100, 242: 50, 131: -50 }
  );
  t.notOk(more.isReversed, 'Pacioli has accounts that the file lacks');
  const open = compare({ 1111: 100, 511: -100 }, { 1111: 100, 4211: -100 });
  t.deepEqual(open.notClosed, ['511']);
  t.end();
});

test('309: a file that isn’t whole never matches', (t) => {
  const c = compare({ 1111: 700, 411: -1000 }, { 1111: 700, 411: -1000 });
  t.deepEqual(c.differences, [], 'the accounts in it agree');
  t.equal(c.outcome, 'DOES_NOT_MATCH');
  const cents = compare(
    { 1111: '700.4', 411: -1000 },
    { 1111: 700, 411: -1000 }
  );
  t.deepEqual(
    [...cents.differences, ...cents.rounded].map((l) => f(l.rounding)),
    ['-0.4'],
    'what is missing isn’t rounding'
  );
  t.end();
});
