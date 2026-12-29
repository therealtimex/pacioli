/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 455: what the sentences of FILED_LATER and FILED_HIGHER name for [37]
 * and [38], where one amount is behind two of them, or has no line or no
 * amount yet. The cases are given as they are read from the records.
 */
import test from 'tape';
import { parseUnits, ZERO } from '../decimal';
import { higherIssues, laterIssues } from '../vat/filedIssues';
import { namedLines, notNamedIn } from '../vat/namedLines';

type Any = any;
const units = (thousands: number) => parseUnits(thousands * 1000) ?? ZERO;
const AUG = '2026-08';
const cause = (kind: string, way: string, amount: number, more: Any = {}) => ({
  ...{ kind, way, amount: units(amount), record: '2026-09' },
  ...more,
});
/** 10 of August's VAT stood below 33311, and all of it belongs in [37]. */
const BELOW = {
  ...{ way: 'against', vat: units(10), left: units(10), in37: units(10) },
  ...{ toPay: ZERO, lessToPay: ZERO, in38: ZERO },
  ...{ hasNote: false, hasSale: true },
};
const later = (causes: Any[], below: Any = BELOW): Any => ({
  ...{ period: AUG, favour: ZERO, against: ZERO, waiting: ZERO, other: ZERO },
  ...{ documents: [], lines: [], items: [], causes, below },
  v43: { first: units(100), last: units(100) },
});
/** By line, in thousands; `?` where something has no amount yet. */
const named = (issues: Any[]) =>
  Object.fromEntries(
    namedLines(issues).map((x) => [
      x.line,
      [
        ...x.amounts.map((a) => Number(a.amount) / 1000),
        ...(x.undecided ? ['?'] : []),
      ],
    ])
  );
const of = (causes: Any[], below?: Any) =>
  named(laterIssues([later(causes, below)]) as Any[]);

test('455: one amount in two sentences of a notice', (t) => {
  t.deepEqual(of([]), { 37: [10] }, 'by itself');
  t.deepEqual(
    of([cause('supplementary', 'against', 8)]),
    { 37: [10] },
    'eight of the ten are in another sentence too'
  );
  // Four of the ten are the document's; six are left, and are in the eight.
  t.deepEqual(
    of([cause('entered', 'against', 4), cause('supplementary', 'against', 8)]),
    { 37: [12] },
    'only what is left of the ten can be in both'
  );
  t.deepEqual(
    of([cause('supplementary', 'favour', 5)]),
    { 37: [10], 38: [5] },
    'what is for the other line takes nothing off'
  );
  t.end();
});

test('455: no line, or no amount yet', (t) => {
  const net = [{ period: '2026-09', line: '37', amount: units(3) }];
  t.deepEqual(
    of([cause('supplementary', 'against', 8, { net })]),
    { 37: [10, '?'] },
    'one that can be filed net has no amount, and takes nothing off'
  );
  const gone = (credit: number) =>
    of([cause('gone', 'against', 8, { credit: units(credit) })], undefined);
  t.deepEqual(gone(8), { 37: [10] }, 'too much credit: in [37]');
  t.deepEqual(
    named(
      laterIssues([
        {
          ...later([cause('gone', 'against', 8, { credit: units(3) })]),
          below: undefined,
        },
      ]) as Any[]
    ),
    {},
    'too little tax: a supplementary return, and no line of this one'
  );
  t.end();
});

test('455: a later return with more than Pacioli named', (t) => {
  const x = { period: '2026-09', to: '2026-09-30', last: { snapshot: {} } };
  for (const [way, line] of [
    ['favour', '38'],
    ['against', '37'],
  ]) {
    const its = (changed: number, amount: number) =>
      named(
        higherIssues(
          { all: [x] } as Any,
          '2026-11-01',
          {
            unasked: () => [
              {
                ...{ way, amount: units(amount), beside: false },
                changed: units(changed),
              },
            ],
            net: () => [],
          } as Any,
          [
            {
              ...later([
                cause('supplementary', way, changed, { record: undefined }),
              ]),
              period: '2026-09',
            },
          ]
        ) as Any[]
      );
    t.deepEqual(its(5, 5), { [line]: ['?'] }, `[${line}]: all of it`);
    t.deepEqual(its(5, 9), { [line]: ['?'] }, `[${line}]: a part of it`);
  }
  t.end();
});

test('455: what a later period has beside the first open one', (t) => {
  const line = (id: string, amounts: string[], undecided?: true): Any => ({
    ...{ line: id, stateAs: 'x', ...(undecided ? { undecided } : {}) },
    amounts: amounts.map((period) => ({ period, amount: '1.00' })),
  });
  t.deepEqual(
    notNamedIn(
      [line('37', ['2026-08', '2026-09'], true), line('38', [], true)],
      [line('37', ['2026-08'])]
    ),
    [line('37', ['2026-09'], true), line('38', [], true)],
    'a new period, a new question, and a line that the first has not'
  );
  t.deepEqual(
    notNamedIn(
      [line('37', ['2026-08'], true)],
      [line('37', ['2026-08'], true)]
    ),
    [],
    'nothing twice'
  );
  t.end();
});
