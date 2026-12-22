/**
 * Issue 265 (task co1 round 2 step 4): what the owner states, read
 * strictly: a year's statements by kind, and the days a member's written
 * agreement covers. Synthetic names only (rule 9).
 */
import test from 'tape';
import {
  Agreement,
  agreementOn,
  nothingOn,
  overlapping,
  writtenOn,
  yearOfNothing,
} from '../agreements';
import {
  readStatementValue,
  StatementValues,
  ValueKind,
  writeStatementValue,
} from '../statementValues';

const GOOD: StatementValues = {
  tax: { members: '100', others: '-20.5', fund: '0' },
  'management-basis': {
    numerator: '20',
    denominator: '100',
    words: 'by revenue',
    revenue: '1000',
    management: '-5',
  },
  'cost-list': {
    items: [
      { account: '622', entry: '', side: 'shared' },
      { account: '711', entry: 'JV-1001', side: 'fund' },
      { account: '711', entry: '', side: 'others' },
    ],
  },
  'not-separable': {},
  'fund-interest': { answer: 'no' },
};

test('each kind is read back as it was written', (t) => {
  for (const kind of Object.keys(GOOD) as ValueKind[])
    t.deepEqual(
      readStatementValue(kind, writeStatementValue(kind, GOOD[kind])),
      GOOD[kind],
      kind
    );
  t.end();
});

test('a value that doesn’t parse or fit is not in force, never 0', (t) => {
  const basis = GOOD['management-basis'];
  const bad: [ValueKind, string, unknown][] = [
    ['tax', 'a part missing', { members: '1', others: '1' }],
    ['tax', 'a number, not text', { members: 1, others: '1', fund: '0' }],
    ['tax', 'empty', { members: '', others: '1', fund: '0' }],
    ['tax', 'grouped', { members: '1,000', others: '1', fund: '0' }],
    ['tax', 'a key too many', { ...GOOD.tax, shared: '1' }],
    ['management-basis', 'over 1', { ...basis, numerator: '101' }],
    ['management-basis', 'of nothing', { ...basis, denominator: '0' }],
    ['management-basis', 'below 0', { ...basis, numerator: '-1' }],
    ['management-basis', 'rounded', { ...basis, numerator: '33.3' }],
    ['management-basis', 'no words', { ...basis, words: ' ' }],
    ['cost-list', 'no list', {}],
    [
      'cost-list',
      'a side Pacioli doesn’t know',
      { items: [{ account: '622', entry: '', side: 'members' }] },
    ],
    [
      'cost-list',
      'an account twice',
      {
        items: [
          { account: '622', entry: '', side: 'others' },
          { account: '622', entry: '', side: 'shared' },
        ],
      },
    ],
    ['not-separable', 'something said', { yes: true }],
    ['fund-interest', 'another answer', { answer: 'maybe' }],
  ];
  for (const [kind, what, value] of bad) {
    t.equal(
      readStatementValue(kind, JSON.stringify(value)),
      null,
      `${kind}: ${what}`
    );
    t.throws(
      () => writeStatementValue(kind, value as never),
      `${kind}: ${what}: not written either`
    );
  }
  for (const text of ['', 'null', '[]', '{', '"x"', undefined, null])
    for (const kind of Object.keys(GOOD) as ValueKind[])
      if (readStatementValue(kind, text) !== null)
        t.fail(`${kind}: ${String(text)} was read`);
  t.end();
});

const A = 'Thành viên A (synthetic)';
const agreement = (began: string, ended = ''): Agreement => ({
  row: '1',
  change: 'x',
  party: A,
  began,
  ended,
  approverId: 'owner',
  reason: 'synthetic',
});

test('the days an agreement covers: both ends counted; none recorded is its own answer', (t) => {
  const rows = [agreement('2026-03-01', '2026-06-30'), agreement('2026-09-01')];
  const all = { written: rows, nothing: [] };
  const on = (date: string) => agreementOn(all, A, date);
  t.equal(on('2026-02-28'), 'outside', 'the day before');
  t.equal(on('2026-03-01'), 'covered', 'the first day');
  t.equal(on('2026-06-30'), 'covered', 'the last day');
  t.equal(on('2026-07-01'), 'outside', 'the day after');
  t.equal(on('2030-01-01'), 'covered', 'one that still stands');
  t.equal(agreementOn(all, 'Thành viên B (synthetic)', '2026-04-01'), 'none');
  t.end();
});

test('nothing in writing for a year: outside on its days, and never an agreement', (t) => {
  const year = agreement('2026-01-01', '2026-12-31');
  const all = { written: [], nothing: [year] };
  const on = (date: string) => agreementOn(all, A, date);
  t.equal(on('2025-12-31'), 'none', 'the year before: not said');
  t.equal(on('2026-01-01'), 'outside', 'the first day');
  t.equal(on('2026-12-31'), 'outside', 'the last day');
  t.equal(on('2027-01-01'), 'none', 'the next year is asked again');
  t.equal(writtenOn(all, A, '2026-06-01'), null, 'no agreement');
  t.equal(nothingOn(all, A, '2026-06-01'), year);
  t.equal(yearOfNothing(year), '2026');
  t.end();
});

test('two agreements of one member may not share a day', (t) => {
  const rows = [agreement('2026-03-01', '2026-06-30'), agreement('2026-09-01')];
  const hits = (began: string, ended?: string, party = A) =>
    !!overlapping(rows, { party, began, ended });
  t.equal(hits('2026-07-01', '2026-08-31'), false, 'between the two');
  t.equal(hits('2026-06-30', '2026-08-31'), true, 'the last day shared');
  t.equal(hits('2026-07-01', '2026-09-01'), true, 'the first day shared');
  t.equal(hits('2026-07-01'), true, 'no end: reaches the next');
  t.equal(hits('2026-01-01', '2026-12-31'), true, 'around it');
  t.equal(hits('2026-04-01', undefined, 'B'), false, 'another member');
  t.end();
});
