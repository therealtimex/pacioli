/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 309, second step: a period of the old books beside the same days in
 * Pacioli, from figures alone and from imported books. Made-up amounts and
 * companies (shared rule 9).
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { ZERO, formatUnits, parseUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { chartOf } from '../oldBooks/books';
import type { Move } from '../oldBooks/compareOpening';
import {
  MEASURES,
  PeriodLine,
  Rounded,
  Turnover,
  comparePeriod,
} from '../oldBooks/comparePeriod';
import { compareAgain } from '../oldBooks/comparisons';
import { readOldFile } from '../oldBooks/file';
import { periodBooks } from '../oldBooks/periodBooks';
import { setSourcesDir } from '../sources/store';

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
  t.deepEqual(
    r.differences.map((l) => l.bothBy),
    [null, null],
    'a closing that differs too'
  );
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
  const early = compare(EVEN, { ...EVEN, 1111: [510, 90, 40] });
  t.deepEqual(rests(early.differences), ['1111 opening 10 debit -10']);
  t.notOk(early.balancesAgree, 'an opening that differs, made good later');
  const twice = comparePeriod({
    file: readOldFile(`${content(EVEN)}\n1111,N,0,,0,0,0,`, new Map()),
    pacioli: books(EVEN),
    rounding: new Map(),
    isStart: true,
    decimals: 0,
  });
  t.equal(twice.outcome, 'DOES_NOT_MATCH', 'an account listed twice');
  t.notOk(twice.balancesAgree);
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
  const rounded = compare(
    { 131: [300, '200.7', 100], ...rest, 5111: [0, 0, '100.7'] },
    { 1311: [100, 50, 20], 1312: [200, 151, 80], ...rest, 5111: [0, 0, 101] },
    {
      rounding: {
        1311: { debit: u('-0.3') },
        1312: { debit: u('0.6') },
        5111: { credit: u('0.3') },
      },
    }
  );
  t.deepEqual(
    [rounded.outcome, rounded.rounded.map((l) => l.code)],
    ['MATCHES_APART_FROM_ROUNDING', ['131', '5111']],
    'and the rounding of those below it is its own'
  );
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
  const gross = compare(
    { ...parts, ...rest },
    { 1311: [100, 60, 20], 1312: [200, 150, 90], ...rest }
  );
  t.deepEqual(
    gross.differences.map((l) => l.within),
    [null, null],
    '131 agrees in its balance, not in debit and credit'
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

/* ---------------------------------------------- from imported books */

const DAY = '2027-01-01';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-period-'));
const opened: Fyo[] = [];
let seq = 0;

async function company() {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Kỳ Cũ Mẫu (synthetic)',
    country: 'Vietnam',
    organizationType: 'tt133',
    fiscalYearStart: DAY,
    fiscalYearEnd: '2027-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  setSourcesDir(path.join(root, `c${opened.length}`, 'sources'));
  return fyo;
}
const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `old-period-${++seq}`,
      agentId: 'old-period',
      reason: 'test',
      ...input,
    })
  ).result as any;
const entryOf = async (fyo: Fyo, name: string) =>
  await fyo.doc.getDoc('JournalEntry', name);
const post = async (fyo: Fyo, name: string) =>
  await (await entryOf(fyo, name)).submit();

/** Each line twice, once from each side, as the old software prints it. */
const journal = (vouchers: [string, string, string, string, string][]) =>
  vouchers
    .flatMap(([day, no, debit, credit, amount]) => {
      const head = [day, no, day, '', `Chứng từ ${no}`, 'v', '', ''];
      return [
        [...head, debit, credit, amount, ''].join(','),
        [...head, credit, debit, '', amount].join(','),
      ];
    })
    .join('\n');
const CLOSED = content({
  1111: ['900.4', 0, 0],
  4111: ['-900.4', 0, 0],
});
const VOUCHERS: Parameters<typeof journal>[0] = [
  ['05/01/2027', 'PC-001', '6422', '1111', '100.4'],
  ['20/01/2027', 'PT-001', '1111', '5111', '300'],
  ['03/02/2027', 'PC-002', '6422', '1111', '50.3'],
];
const JANUARY = content({
  1111: ['900.4', 300, '100.4'],
  4111: ['-900.4', 0, 0],
  5111: [0, 0, 300],
  6422: [0, '100.4', 0],
});
const FEBRUARY = content({
  1111: ['1100', 0, '50.3'],
  4111: ['-900.4', 0, 0],
  5111: [-300, 0, 0],
  6422: ['100.4', '50.3', 0],
});
const imported = async (fyo: Fyo) => {
  const opening = async () =>
    await write(fyo, 'import_opening_balances', {
      content: CLOSED,
      date: DAY,
    });
  const { drafts } = await opening();
  await opening();
  const file = {
    layout: 'nkc',
    content: journal(VOUCHERS),
  };
  const { documents } = await write(fyo, 'import_journal', file);
  await write(fyo, 'import_journal', file);
  return {
    opening: drafts[0].name as string,
    vouchers: (documents as { name: string }[]).map((d) => d.name),
  };
};
const compareBooks = async (
  fyo: Fyo,
  old: string,
  from: string,
  to: string
) => {
  const books = await periodBooks(fyo, from, to);
  return comparePeriod({
    file: readOldFile(old, await chartOf(fyo)),
    pacioli: books.accounts,
    moves: books.moves,
    rounding: books.rounding,
    isStart: books.isStart,
    decimals: 0,
  });
};
const JAN = [DAY, '2027-01-31'] as const;
const FEB = ['2027-02-01', '2027-02-28'] as const;

test('309 period: imported books, month by month', async (t) => {
  const fyo = await company();
  const { opening, vouchers } = await imported(fyo);
  await post(fyo, opening);
  await post(fyo, vouchers[1]);
  const early = await compareBooks(fyo, JANUARY, ...JAN);
  t.deepEqual(
    rests(early.differences),
    ['1111 credit -100.4 closing 100.4', '6422 debit -100.4 closing -100.4'],
    'PC-001 isn’t posted: a draft’s rounding isn’t counted'
  );
  await post(fyo, vouchers[0]);
  const jan = await compareBooks(fyo, JANUARY, ...JAN);
  t.deepEqual(rests(jan.differences), []);
  t.equal(jan.outcome, 'MATCHES_APART_FROM_ROUNDING');
  t.deepEqual(
    jan.rounded.map((l) => [
      l.code,
      formatUnits(l.figures.closing?.rounding ?? ZERO, 0),
    ]),
    [
      ['1111', '0'],
      ['4111', '0.4'],
      ['6422', '-0.4'],
    ],
    'each once, though both files were imported twice'
  );
  await post(fyo, vouchers[2]);
  t.equal(
    (await compareBooks(fyo, JANUARY, ...JAN)).outcome,
    'MATCHES_APART_FROM_ROUNDING',
    'a voucher of February isn’t in January'
  );
  const feb = await compareBooks(fyo, FEBRUARY, ...FEB);
  t.deepEqual(
    rests(feb.differences),
    [],
    'January’s rounding is in its opening'
  );
  t.equal(feb.outcome, 'MATCHES_APART_FROM_ROUNDING');
  const year = await periodBooks(fyo, DAY, '2027-12-31');
  t.equal(
    year.accounts.find((a) => a.code === '111')!.credit,
    u(150),
    'an account with all below it'
  );
  await (await entryOf(fyo, vouchers[1])).cancel();
  t.deepEqual(
    rests((await compareBooks(fyo, JANUARY, ...JAN)).differences),
    ['1111 debit -300 closing -300', '5111 credit -300 closing 300'],
    'cancelled: neither the entry nor what cancels it'
  );
  t.end();
});

test('309 period: a draft that was changed has no import’s rounding', async (t) => {
  const fyo = await company();
  const { opening, vouchers } = await imported(fyo);
  await post(fyo, opening);
  await post(fyo, vouchers[1]);
  const doc = (await entryOf(fyo, vouchers[0])) as any;
  for (const l of doc.accounts)
    await l.set(l.debit.isZero() ? 'credit' : 'debit', fyo.pesa(99));
  await doc.sync();
  await post(fyo, vouchers[0]);
  t.deepEqual(rests((await compareBooks(fyo, JANUARY, ...JAN)).differences), [
    '1111 credit -1.4 closing 1.4',
    '6422 debit -1.4 closing -1.4',
  ]);
  t.end();
});

test('309 period: an entry before the first day leaves the opening alone', async (t) => {
  const fyo = await company();
  const { opening, vouchers } = await imported(fyo);
  await post(fyo, opening);
  await post(fyo, vouchers[0]);
  await post(fyo, vouchers[1]);
  const { name } = await write(fyo, 'create_draft_journal_entry', {
    date: '2026-12-30',
    lines: [
      { account: '1111', debit: '7' },
      { account: '4111', credit: '7' },
    ],
  });
  await post(fyo, name);
  const books = await periodBooks(fyo, ...JAN);
  t.equal(books.before?.rows, 2);
  t.notOk(books.isStart);
  t.deepEqual(rests((await compareBooks(fyo, JANUARY, ...JAN)).differences), [
    '1111 opening 7 closing 7',
    '4111 opening -7 closing -7',
  ]);
  t.end();
});

const HEAD =
  'Bảng cân đối số phát sinh\nTừ ngày 01/01/2027 đến ngày 31/01/2027\n';
const given = {
  trialBalance: HEAD + JANUARY,
  fileName: 'CDSPS 01-2027.csv',
  fromDate: JAN[0],
  toDate: JAN[1],
};
const refused = async (t: any, fyo: Fyo, more: object, why: string) => {
  const rows = async () => await fyo.db.count('OldBooksComparison');
  const before = await rows();
  try {
    await write(fyo, 'compare_old_trial_balance', { ...given, ...more });
    t.fail(`${why}: not refused`);
  } catch (err) {
    const { code, message, details } = err as any;
    t.equal(details?.reason ?? code, why, message);
  }
  t.equal(await rows(), before, 'nothing kept');
};

test('309 period: the tool keeps it, and compares it again', async (t) => {
  const fyo = await company();
  await refused(t, fyo, {}, 'NOTHING_POSTED');
  const { opening, vouchers } = await imported(fyo);
  await refused(t, fyo, {}, 'OPENING_NOT_POSTED');
  await post(fyo, opening);
  await post(fyo, vouchers[1]);
  const c = await write(fyo, 'compare_old_trial_balance', given);
  t.deepEqual(
    [c.kind, c.fromDate, c.day, c.outcome, c.balancesAgree],
    ['period', JAN[0], JAN[1], 'DOES_NOT_MATCH', false]
  );
  t.deepEqual(c.draftEntries, { count: 1, names: [vouchers[0]] });
  t.deepEqual(c.differences[0], {
    code: '1111',
    name: '1111 - Tiền Việt Nam',
    figures: {
      opening: c.differences[0].figures.opening,
      debit: null,
      credit: {
        old: '100.40',
        pacioli: '0.00',
        difference: '-100.40',
        ofItRounding: '0.00',
        unexplained: '-100.40',
      },
      closing: c.differences[0].figures.closing,
    },
    sameOnBothSides: null,
    agreesWithin: null,
  });
  await post(fyo, vouchers[2]);
  const read = async (id: string) =>
    (await invokeAgentTool(fyo, 'get_old_trial_balance_comparison', {
      comparison: id,
    })) as any;
  const kept = async (id: string) => {
    const r = await read(id);
    return (r.result ?? r).comparison;
  };
  t.deepEqual(
    (await kept(c.comparison)).changedSince,
    [],
    'February doesn’t make January old'
  );
  await post(fyo, vouchers[0]);
  t.deepEqual((await kept(c.comparison)).changedSince, ['posted']);
  const id = await compareAgain(fyo, {
    comparison: c.comparison,
    by: 'Chủ DN Mẫu',
    callKey: 'period-again',
  });
  const now = await kept(id);
  t.deepEqual(
    [now.kind, now.fromDate, now.day, now.outcome, now.balancesAgree],
    ['period', JAN[0], JAN[1], 'MATCHES_APART_FROM_ROUNDING', true]
  );
  t.deepEqual(now.draftEntries, { count: 0, names: [] });
  t.equal(now.file.givenBy, 'old-period', 'the agent gave the file');
  t.end();
});

test('309 period: what the tool asks first, or refuses', async (t) => {
  const fyo = await company();
  const { opening, vouchers } = await imported(fyo);
  await post(fyo, opening);
  for (const v of vouchers.slice(0, 2)) await post(fyo, v);
  const february = { fromDate: FEB[0], toDate: FEB[1] };
  await refused(t, fyo, february, 'ASK_FIRST');
  await refused(t, fyo, { fromDate: '2026-12-01' }, 'ASK_FIRST');
  for (const more of [
    { openingDay: DAY },
    { toDate: undefined },
    { fromDate: undefined },
    { fromDate: undefined, toDate: undefined },
    { fromDate: '2027-02-01' },
  ])
    await refused(t, fyo, more, 'VALIDATION_ERROR');
  const c = await write(fyo, 'compare_old_trial_balance', {
    ...given,
    foreignBalances: [{ code: '1122', currency: 'USD', foreign: '5' }],
  });
  t.equal(c.outcome, 'DOES_NOT_MATCH', 'the amounts agree, the dollars don’t');
  t.deepEqual(
    [c.differences.length, c.foreign.compared[0].difference],
    [0, '-5.00']
  );
  t.end();
});

test('309 period: foreign balances are those at its end', async (t) => {
  const fyo = await company();
  const sheet = content({ '1122-01': [500, 200, 0], 4111: [-500, 0, 200] });
  await write(fyo, 'import_chart_from_trial_balance', {
    content: sheet,
    currencies: [{ code: '1122-01', currency: 'USD' }],
  });
  const usd = (foreign: string) => ({
    foreignBalances: [{ code: '1122-01', currency: 'USD', foreign }],
  });
  const { document } = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: content({ '1122-01': [500, 0, 0], 4111: [-500, 0, 0] }),
    ...usd('5'),
  });
  await post(fyo, document);
  const { name } = await write(fyo, 'create_draft_journal_entry', {
    date: JAN[1],
    lines: [
      { account: '1122-01', foreignDebit: '2', exchangeRate: '100' },
      { account: '4111', credit: '200' },
    ],
  });
  await post(fyo, name);
  const c = await write(fyo, 'compare_old_trial_balance', {
    ...given,
    trialBalance: sheet,
    ...usd('7'),
  });
  t.equal(c.outcome, 'MATCHES', 'the last day’s dollars count');
  t.equal(c.foreign.compared[0].pacioli, '7.00');
  t.end();
});

test('309 period: close', async () => {
  setSourcesDir(null);
  for (const fyo of opened) await fyo.close();
  fs.rmSync(root, { recursive: true, force: true });
});
