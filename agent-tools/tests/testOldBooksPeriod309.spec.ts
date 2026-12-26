/**
 * Issue 309, second step: a period of the old books beside the same days in
 * Pacioli, from figures alone. Made-up amounts (shared rule 9).
 */
import test from 'tape';
import { ZERO, formatUnits, parseUnits } from '../decimal';
import type { Move } from '../oldBooks/compareOpening';
import {
  MEASURES,
  PeriodLine,
  Rounded,
  Turnover,
  comparePeriod,
} from '../oldBooks/comparePeriod';
import { readOldFile } from '../oldBooks/file';

const u = (n: number | string) => parseUnits(String(n))!;
const PARENTS: Record<string, string> = {
  1111: '111',
  1121: '112',
  1311: '131',
  1312: '131',
  4211: '421',
  4212: '421',
};
/** Opening (debit positive), debit, credit. */
type Of = [number | string, number | string, number | string];
type Sheet = Record<string, Of>;

const side = (n: bigint) =>
  n < 0n ? `,${formatUnits(-n, 0)}` : `${formatUnits(n, 0)},`;
const content = (sheet: Sheet, closing: Record<string, string> = {}) =>
  Object.entries(sheet)
    .map(([code, [o, d, c]]) => {
      const end = closing[code] ?? side(u(o) + u(d) - u(c));
      return `${code},N${code},${side(u(o))},${d},${c},${end}`;
    })
    .join('\n');
const books = (posted: Sheet): Turnover[] => {
  const all = new Map<string, Turnover>();
  for (const [of, [o, d, c]] of Object.entries(posted))
    for (const code of [of, PARENTS[of]]) {
      if (!code) continue;
      const parent = PARENTS[code] ?? null;
      const was = all.get(code) ?? {
        code,
        name: `P${code}`,
        parent,
        opening: ZERO,
        debit: ZERO,
        credit: ZERO,
      };
      was.opening += u(o);
      was.debit += u(d);
      was.credit += u(c);
      all.set(code, was);
    }
  return [...all.values()];
};
const compare = (
  sheet: Sheet,
  posted: Sheet,
  more: {
    moves?: Move[];
    rounding?: Record<string, Partial<Rounded>>;
    isStart?: boolean;
    closing?: Record<string, string>;
  } = {}
) =>
  comparePeriod({
    file: readOldFile(content(sheet, more.closing), new Map()),
    pacioli: books(posted),
    moves: more.moves,
    rounding: new Map(
      Object.entries(more.rounding ?? {}).map(([code, r]) => [
        code,
        { opening: ZERO, debit: ZERO, credit: ZERO, ...r },
      ])
    ),
    isStart: more.isStart ?? true,
    decimals: 0,
  });
/** "1111 debit -5 closing -5": Pacioli less old, without rounding. */
const rests = (lines: PeriodLine[]) =>
  lines.map((l) =>
    [
      l.code,
      ...MEASURES.flatMap((m) =>
        l.figures[m]?.rest ? [m, formatUnits(l.figures[m]!.rest, 0)] : []
      ),
    ].join(' ')
  );

/** Debit and credit are even in it, as a whole file's are. */
const EVEN: Sheet = {
  1111: [500, 100, 40],
  1311: [300, 200, 100],
  4111: [-800, 0, 0],
  5111: [0, 200, 200],
  6422: [0, 40, 40],
  911: [0, 200, 200],
  4212: [0, 0, 160],
};

test('309 period: the same figures match', (t) => {
  const r = compare(EVEN, EVEN);
  t.equal(r.outcome, 'MATCHES');
  t.deepEqual([r.differences, r.rounded, r.bothSides], [[], [], []]);
  t.ok(r.balancesAgree);
  t.notOk(r.isReversed);
  t.end();
});

test('309 period: a voucher that isn’t in Pacioli', (t) => {
  const r = compare(EVEN, {
    ...EVEN,
    1111: [500, 100, 33],
    6422: [0, 33, 40],
  });
  t.equal(r.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(rests(r.differences), [
    '1111 credit -7 closing 7',
    '6422 debit -7 closing -7',
  ]);
  t.notOk(r.balancesAgree);
  t.equal(r.differences[0].bothBy, null);
  t.end();
});

test('309 period: the largest first, and an account that only one side has', (t) => {
  const posted: Sheet = { ...EVEN, 1111: [500, 100, 49], 6427: [0, 9, 0] };
  const r = compare(EVEN, posted);
  t.deepEqual(rests(r.differences), [
    '1111 credit 9 closing -9',
    '6427 debit 9 closing 9',
  ]);
  const only = r.differences[1].figures.debit!;
  t.deepEqual([only.old, only.pacioli], [null, u(9)], 'not in the old books');
  const without = { ...EVEN };
  delete without[6422];
  const gone = compare(EVEN, without).differences;
  t.deepEqual(rests(gone), ['6422 debit -40 credit -40']);
  t.equal(gone[0].figures.debit!.pacioli, null, 'not in Pacioli');
  const big = compare(EVEN, { ...posted, 1121: [0, 0, 30], 6428: [0, 30, 0] });
  t.deepEqual(
    big.differences.map((l) => l.code),
    ['1121', '6428', '1111', '6427']
  );
  t.end();
});

test('309 period: debit and credit off by the same, the balances agree', (t) => {
  const r = compare(EVEN, {
    ...EVEN,
    1111: [500, 400, 340],
    1311: [300, 500, 400],
  });
  t.equal(r.outcome, 'DOES_NOT_MATCH', 'it still doesn’t match');
  t.ok(r.balancesAgree);
  t.deepEqual(
    r.differences.map((l) => [l.code, formatUnits(l.bothBy!, 0)]),
    [
      ['1111', '300'],
      ['1311', '300'],
    ]
  );
  const file = compare(EVEN, EVEN, { closing: { 1111: '570,' } });
  t.notOk(file.balancesAgree, 'not said of a file that doesn’t add up');
  t.equal(file.outcome, 'DOES_NOT_MATCH');
  t.end();
});

test('309 period: rounding only where an import wrote it down', (t) => {
  const old: Sheet = {
    1111: [500, '10.4', 0],
    4111: [-500, 0, 0],
    5111: [0, 0, '10.4'],
  };
  const posted: Sheet = { ...old, 1111: [500, 10, 0], 5111: [0, 0, 10] };
  const shown = compare(old, posted, {
    rounding: { 1111: { debit: u('-0.4') }, 5111: { credit: u('-0.4') } },
  });
  t.equal(shown.outcome, 'MATCHES_APART_FROM_ROUNDING');
  t.deepEqual(
    shown.rounded.map((l) => l.code),
    ['1111', '5111']
  );
  t.equal(shown.rounded[0].figures.closing!.rounding, u('-0.4'), 'carried on');
  t.ok(shown.balancesAgree);
  const silent = compare(old, posted);
  t.equal(silent.outcome, 'DOES_NOT_MATCH', 'small, and still a difference');
  t.deepEqual(rests(silent.differences), [
    '1111 debit -0.4 closing -0.4',
    '5111 credit -0.4 closing 0.4',
  ]);
  const part = compare(
    old,
    { ...posted, 1111: [500, 9, 0] },
    {
      rounding: { 1111: { debit: u('-0.4') }, 5111: { credit: u('-0.4') } },
    }
  );
  t.deepEqual(
    rests(part.differences),
    ['1111 debit -1 closing -1'],
    'the rest'
  );
  t.end();
});

test('309 period: the opening’s rounding, by rule at the start, later as written', (t) => {
  const old: Sheet = { 1111: ['500.4', 0, 0], 4111: ['-500.4', 0, 0] };
  const posted: Sheet = { 1111: [500, 0, 0], 4111: [-500, 0, 0] };
  t.equal(compare(old, posted).outcome, 'MATCHES_APART_FROM_ROUNDING');
  t.equal(compare(old, posted, { isStart: false }).outcome, 'DOES_NOT_MATCH');
  t.equal(
    compare(old, posted, {
      isStart: false,
      rounding: { 1111: { opening: u('-0.4') }, 4111: { opening: u('0.4') } },
    }).outcome,
    'MATCHES_APART_FROM_ROUNDING'
  );
  t.end();
});

test('309 period: accounts that the two books divide differently', (t) => {
  const parts: Sheet = { 1311: [100, 50, 20], 1312: [200, 150, 80] };
  const rest: Sheet = { 4111: [-300, 0, 0], 5111: [0, 0, 100] };
  const whole = compare(
    { 131: [300, 200, 100], ...rest },
    { ...parts, ...rest }
  );
  t.equal(whole.outcome, 'MATCHES', 'the old books have 131 alone');
  const between = compare(
    { ...parts, ...rest },
    { 1311: [100, 60, 20], 1312: [200, 140, 80], ...rest }
  );
  t.deepEqual(rests(between.differences), [
    '1311 debit 10 closing 10',
    '1312 debit -10 closing -10',
  ]);
  t.deepEqual(
    between.differences.map((l) => l.within),
    ['131', '131'],
    'the whole agrees'
  );
  const off = compare(
    { ...parts, ...rest },
    { 1311: [100, 60, 30], 1312: [200, 140, 80], ...rest }
  );
  t.equal(
    off.differences[0].within,
    null,
    'in all four figures, or not at all'
  );
  t.end();
});

test('309 period: a code that an import changed goes on under the new one', (t) => {
  const old: Sheet = { 1111: [500, 0, 0], 441: [-500, 30, 30] };
  const moves = [{ from: '441', to: '4118', amount: null }];
  const moved = compare(
    old,
    { 1111: [500, 0, 0], 4118: [-500, 30, 30] },
    { moves }
  );
  t.equal(moved.outcome, 'MATCHES');
  t.deepEqual(moved.moves, moves);
  const kept = compare(
    old,
    { 1111: [500, 0, 0], 4118: [-500, 0, 0], 441: [0, 30, 30] },
    { moves }
  );
  t.equal(kept.outcome, 'MATCHES', 'or its movements stayed on the old one');
  t.end();
});

test('309 period: both sides on one account, 0xx, and swapped columns', (t) => {
  const both = readOldFile(
    [
      '131,N,500,200,0,0,500,200',
      '411,N,,300,0,0,,300',
      '002,N,9,,0,0,9,',
    ].join('\n'),
    new Map()
  );
  const r = comparePeriod({
    file: both,
    pacioli: books({ 131: [300, 0, 0], 411: [-300, 0, 0] }),
    rounding: new Map(),
    isStart: true,
    decimals: 0,
  });
  t.equal(r.outcome, 'MATCHES', '0xx isn’t compared');
  t.deepEqual(
    r.bothSides.map((b) => `${b.code} ${b.at}`),
    ['131 opening', '131 closing']
  );
  const swapped = Object.fromEntries(
    Object.entries(EVEN).map(([c, [o, d, k]]) => [c, [-Number(o), k, d]])
  ) as Sheet;
  t.ok(compare(EVEN, swapped).isReversed);
  t.notOk(compare(EVEN, { ...swapped, 1121: [0, 1, 0] }).isReversed);
  t.end();
});
