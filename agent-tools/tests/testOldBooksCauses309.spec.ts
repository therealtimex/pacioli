/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 309, third step: what makes a period differ, voucher by voucher, from
 * the old journal. Made-up vouchers and companies (shared rule 9).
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
import {
  Lines,
  OldVoucher,
  PostedEntry,
  findCauses,
  gapsIn,
} from '../oldBooks/causes';
import { compareAgain } from '../oldBooks/comparisons';
import { setSourcesDir } from '../sources/store';

const u = (n: number | string) => parseUnits(String(n))!;
/** "6422 +5 1111 -5": debit positive. */
const lines = (text: string): Lines => {
  const out: Lines = new Map();
  const parts = text.split(' ').filter(Boolean);
  for (let i = 0; i < parts.length; i += 2) {
    const n = u(parts[i + 1].replace('+', ''));
    out.set(parts[i], {
      debit: n > ZERO ? n : ZERO,
      credit: n < ZERO ? -n : ZERO,
    });
  }
  return out;
};
const voucher = (
  no: string,
  of: string,
  document: string | null,
  state: OldVoucher['state'] = 'posted'
): OldVoucher => ({
  no,
  date: '2027-01-05',
  description: no,
  rows: [1, 2],
  lines: lines(of),
  refusal: null,
  state,
  document,
});
const entry = (document: string, of: string): PostedEntry => ({
  document,
  schema: 'JournalEntry',
  date: '2027-01-05',
  lines: lines(of),
  rounding: new Map(),
});
const sides = (of: string) => {
  const all = lines(of);
  return {
    debit: new Map([...all].map(([c, s]) => [c, s.debit])),
    credit: new Map([...all].map(([c, s]) => [c, s.credit])),
  };
};
const find = (
  vouchers: OldVoucher[],
  entries: PostedEntry[],
  old: string,
  more: Partial<Parameters<typeof findCauses>[0]> = {}
) =>
  findCauses({
    vouchers,
    entries,
    elsewhere: new Map(),
    old: sides(old),
    codeOf: (c) => c,
    ...more,
  });
const said = (r: ReturnType<typeof find>) => [
  r.causes.map((c) => `${c.kind} ${c.voucher?.no ?? c.entry?.document ?? ''}`),
  r.accounts.map((a) =>
    [
      a.code,
      ...[a.explained.debit, a.explained.credit].map((n) => formatUnits(n, 1)),
      '|',
      ...[a.rest.debit, a.rest.credit].map((n) => formatUnits(n, 1)),
    ].join(' ')
  ),
];

test('309 causes: each kind, and what the old files leave', (t) => {
  const PC = '6422 +5 1111 -5';
  t.deepEqual(said(find([voucher('PC-1', PC, 'A')], [entry('A', PC)], PC)), [
    [],
    [],
  ]);
  t.deepEqual(
    said(find([voucher('PC-1', PC, 'A', 'draft')], [], PC)),
    [
      ['notPosted PC-1'],
      ['1111 0.0 -5.0 | 0.0 0.0', '6422 -5.0 0.0 | 0.0 0.0'],
    ],
    'a draft'
  );
  t.deepEqual(
    said(find([], [entry('A', PC)], '')),
    [['onlyInPacioli A'], ['1111 0.0 5.0 | 0.0 0.0', '6422 5.0 0.0 | 0.0 0.0']],
    'entered twice, or not in the old books'
  );
  t.deepEqual(
    said(find([voucher('PC-1', PC, 'A')], [entry('A', '6422 +5 1112 -5')], PC)),
    [
      ['otherAccount PC-1'],
      ['1111 0.0 -5.0 | 0.0 0.0', '1112 0.0 5.0 | 0.0 0.0'],
    ],
    'the same amounts on another account'
  );
  t.deepEqual(
    said(
      find([voucher('PC-1', PC, 'A')], [entry('A', '6422 +7 1111 -7')], PC)
    )[0],
    ['otherAmount PC-1']
  );
  const later = find([voucher('PC-1', PC, 'A')], [], PC, {
    elsewhere: new Map([
      ['A', { document: 'A', schema: 'JournalEntry', date: '2027-02-01' }],
    ]),
  });
  t.equal(later.causes[0].kind, 'otherPeriod');
  t.equal(later.causes[0].entry?.date, '2027-02-01', 'and when');
  const moved = find(
    [voucher('PC-1', PC, 'A')],
    [{ ...entry('A', PC), date: '2027-01-09' }],
    PC
  );
  t.deepEqual(said(moved), [['otherDay PC-1'], []], 'an import’s, moved');
  t.equal(moved.causes[0].entry?.date, '2027-01-09', 'and to which day');
  t.deepEqual(
    said(find([voucher('PC-1', PC, 'A')], [entry('A', PC)], '6422 +7 1111 -7')),
    [[], ['1111 0.0 0.0 | 0.0 -2.0', '6422 0.0 0.0 | -2.0 0.0']],
    'the old journal lacks 2 itself'
  );
  const both = find(
    [voucher('PC-1', PC, null, 'notImported')],
    [],
    '6422 +7 1111 -7'
  );
  t.deepEqual(said(both)[1], [
    '1111 0.0 -5.0 | 0.0 -2.0',
    '6422 -5.0 0.0 | -2.0 0.0',
  ]);
  t.end();
});

test('309 causes: rounding, 0xx, another tree, and the order', (t) => {
  const PC = '6422 +5.4 1111 -5.4';
  t.deepEqual(
    said(
      find(
        [voucher('PC-1', PC, 'A')],
        [
          {
            ...entry('A', '6422 +5 1111 -5'),
            rounding: new Map([['6422', { debit: u('-0.4'), credit: ZERO }]]),
          },
        ],
        PC
      )
    ),
    [['otherAmount PC-1'], ['1111 0.0 -0.4 | 0.0 0.0']],
    'only what an import wrote down is rounding, on its own side'
  );
  const rounding: Lines = new Map([
    ['6422', { debit: u('-0.4'), credit: ZERO }],
    ['1111', { debit: ZERO, credit: u('-0.4') }],
  ]);
  t.deepEqual(
    said(
      find(
        [voucher('PC-1', PC, 'A')],
        [{ ...entry('A', '6422 +5 1111 -5'), rounding }],
        PC
      )
    ),
    [[], []],
    'both lines of it'
  );
  t.deepEqual(
    said(find([voucher('X', '007 +5', null, 'notImported')], [], ''))[1],
    [],
    '0xx isn’t compared'
  );
  t.deepEqual(
    said(
      find([], [entry('A', '64221 +5 64222 +3 1111 -8')], '', {
        codeOf: (c) => c.slice(0, 4),
      })
    )[1],
    ['1111 0.0 8.0 | 0.0 0.0', '6422 8.0 0.0 | 0.0 0.0'],
    'on the account that is compared'
  );
  t.deepEqual(
    said(
      find(
        [],
        [entry('A', '6422 +5 1111 -5'), entry('B', '6422 +9 1111 -9')],
        ''
      )
    )[0],
    ['onlyInPacioli B', 'onlyInPacioli A'],
    'the largest first'
  );
  t.end();
});

test('309 causes: an invoice that the old journal has too', (t) => {
  const HD = '131 +11 5111 -10 33311 -1';
  const v = voucher('HD-1', HD, null, 'notImported');
  const invoice = { ...entry('SINV-1', HD), schema: 'SalesInvoice' };
  const one = find([v], [invoice], HD);
  t.deepEqual(said(one), [[], []], 'nothing differs');
  t.equal(one.sameFigures, 1);
  const twice = find([v], [invoice, { ...invoice, document: 'SINV-2' }], HD);
  t.equal(twice.causes.length, 1, 'entered twice: one of them is too many');
  t.equal(twice.causes[0].kind, 'onlyInPacioli');
  const missing = find([v, { ...v, no: 'HD-2' }], [invoice], '131 +22');
  t.deepEqual(
    [said(missing)[0], missing.sameFigures],
    [['notPosted HD-2'], 1],
    'one entry stands for one of them'
  );
  const other = find([v], [{ ...invoice, date: '2027-01-06' }], HD);
  t.deepEqual(
    said(other),
    [['otherDay HD-1'], []],
    'on another day it is told, and nothing is explained by it'
  );
  t.equal(other.sameFigures, 0);
  const mine = find(
    [voucher('PC-1', HD, 'A'), voucher('PC-2', HD, null, 'notImported')],
    [entry('A', HD)],
    HD
  );
  t.deepEqual(said(mine)[0], ['notPosted PC-2'], 'not another voucher’s entry');
  t.equal(
    find([voucher('PC-1', HD, 'A', 'cancelled')], [invoice], HD).sameFigures,
    1,
    'cancelled, and entered again by hand'
  );
  t.end();
});

test('309 causes: what agrees doesn’t hide what is missing', (t) => {
  const on = <T extends { date: string }>(x: T, date: string): T => ({
    ...x,
    date,
  });
  const sale = '131 +11 5111 -10 33311 -1 632 +6 156 -6';
  const byHand = (no: string, of: string, date = '2027-01-05') =>
    on(voucher(no, of, null, 'notImported'), date);
  const two = (n: number, goods = 6) => [
    entry(`SINV-${n}`, '131 +11 5111 -10 33311 -1'),
    entry(`SHPM-${n}`, `632 +${goods} 156 -${goods}`),
  ];
  const dayOf = (n: number) =>
    `2027-01-${String(1 + (n % 28)).padStart(2, '0')}`;
  const many = Array.from({ length: 250 }, (_, n) => n);
  const flood = find(
    [
      ...many.map((n) => byHand(`HD-${n}`, sale, dayOf(n))),
      byHand('PC-9', '6422 +5 1111 -5', '2027-01-30'),
    ],
    many.flatMap((n) => two(n).map((e) => on(e, dayOf(n)))),
    ''
  );
  t.deepEqual(said(flood)[0], ['notPosted PC-9'], 'only what is missing');
  t.equal(flood.sameFigures, 250);

  const off = find(
    [byHand('HD-1', sale), byHand('HD-2', sale, '2027-01-06')],
    [...two(1), ...two(2, 5).map((e) => on(e, '2027-01-06'))],
    ''
  );
  t.deepEqual(
    said(off)[0].sort(),
    ['notPosted HD-2', 'onlyInPacioli SHPM-2', 'onlyInPacioli SINV-2'],
    'only the day that differs'
  );
  t.equal(off.sameFigures, 1);

  const change = '441 +3 4118 -3';
  const withChange = find(
    [byHand('HD-1', sale)],
    [...two(1), entry('JV-9', change)],
    '',
    { changes: [[{ from: '441', to: '4118', amount: u(-3) }]] }
  );
  t.deepEqual(said(withChange)[0], ['sameChange JV-9'], 'apart from the sales');

  // Three months' rent, each a day late here; January's is missing.
  const PC = '6422 +5 1111 -5';
  const rents = find(
    ['01', '02', '03'].map((m) => byHand(`R-${m}`, PC, `2027-${m}-05`)),
    ['02', '03'].map((m) => on(entry(`JV-${m}`, PC), `2027-${m}-06`)),
    ''
  );
  t.deepEqual(said(rents)[0], [
    'notPosted R-01',
    'otherDay R-02',
    'otherDay R-03',
  ]);
  t.deepEqual(
    rents.causes.map((c) => c.entry?.document ?? null),
    [null, 'JV-02', 'JV-03']
  );
  t.equal(rents.sameFigures, 0);
  const years = find(
    [byHand('R-1', PC, '2027-01-31')],
    [on(entry('JV-1', PC), '2027-02-01')],
    ''
  );
  t.deepEqual(said(years)[0], ['otherDay R-1'], 'or in the next month');

  const sub = find(
    [byHand('HD-1', '131 +10 51111 -10')],
    [entry('SINV-1', '131 +10 5111 -10')],
    '',
    { codeOf: (c) => (c === '51111' ? '5111' : c) }
  );
  t.deepEqual([said(sub)[0], sub.sameFigures], [[], 1], 'by compared account');

  // Beside one that is missing, each still finds its own.
  const missing = byHand('PC-9', PC);
  const beside = find(
    [byHand('HD-1', '131 +10 51111 -10'), missing],
    [entry('SINV-1', '131 +10 5111 -10')],
    '',
    { codeOf: (c) => (c === '51111' ? '5111' : c) }
  );
  t.deepEqual(said(beside)[0], ['notPosted PC-9']);
  const rounding: Lines = new Map([
    ['6422', { debit: u('-0.4'), credit: ZERO }],
    ['1111', { debit: ZERO, credit: u('-0.4') }],
  ]);
  const rounded = { ...entry('JV-1', '6422 +100 1111 -100'), rounding };
  const given = byHand('PC-1', '6422 +100.4 1111 -100.4');
  t.deepEqual(said(find([given, missing], [rounded], ''))[0], [
    'notPosted PC-9',
  ]);
  t.deepEqual(
    said(find([], [rounded], ''))[1],
    ['1111 0.0 100.4 | 0.0 0.0', '6422 100.4 0.0 | 0.0 0.0'],
    'what the import rounded is not a cause'
  );
  t.end();
});

test('309 causes: sides, other days of the file, the old balance', (t) => {
  const PC = '6422 +5 1111 -5';
  for (const [was, is] of [
    ['1111 +5 131 -5', '1111 -5 131 +5'],
    ['6421 +6 6422 +4 1111 -10', '6421 +4 6422 +6 1111 -10'],
  ])
    t.deepEqual(
      said(find([voucher('PC-1', was, 'A')], [entry('A', is)], was))[0],
      ['otherAmount PC-1'],
      'the accounts are the same'
    );

  const january = { ...voucher('PC-9', PC, 'A'), date: '2026-12-30' };
  const from = find([], [entry('A', PC)], '', { outside: [january] });
  t.equal(from.causes[0].kind, 'fromOtherPeriod');
  t.equal(from.causes[0].voucher?.date, '2026-12-30');
  t.deepEqual(
    from.causes[0].lines.map((l) => l.old),
    [null, null],
    'the journal has nothing of it in these days'
  );
  t.deepEqual(said(from)[1], [
    '1111 0.0 5.0 | 0.0 0.0',
    '6422 5.0 0.0 | 0.0 0.0',
  ]);

  const isIn = (r: ReturnType<typeof find>) =>
    r.causes.map((c) => Boolean(c.inOldBalance));
  t.deepEqual(isIn(find([], [entry('A', PC)], PC)), [true]);
  t.deepEqual(isIn(find([], [entry('A', PC)], '')), [false]);
  t.deepEqual(
    isIn(find([], [entry('A', PC)], '6422 +5')),
    [false],
    'on each of its accounts'
  );
  t.deepEqual(
    isIn(find([], [entry('A', PC)], '6422 +3 1111 -3')),
    [false],
    'and by the same amount'
  );
  const parts = [entry('A', '6422 +3 1111 -3'), entry('B', '6422 +2 1111 -2')];
  const offset = find(
    [voucher('PC-1', PC, null, 'notImported')],
    parts.map((e) => ({ ...e, date: '2027-01-06' })),
    PC
  );
  t.deepEqual(offset.accounts, [], 'they cancel out');
  t.deepEqual(isIn(offset), [false, false, false], 'which says nothing of it');
  t.end();
});

test('309 causes: an entry that only changes a code', (t) => {
  const changes = [
    [
      { from: '441', to: '4118', amount: u(-5) },
      { from: '466', to: '4118', amount: u(-3) },
    ],
  ];
  const kinds = (of: string) =>
    find([voucher('NK-1', of, null, 'notImported')], [], of, {
      changes,
    }).causes.map((c) => c.kind);
  t.deepEqual(kinds('441 +5 4118 -5'), ['sameChange'], 'one of them');
  t.deepEqual(kinds('441 +5 466 +3 4118 -8'), ['sameChange'], 'or all');
  t.deepEqual(kinds('441 +4 4118 -4'), ['notPosted'], 'another amount');
  t.deepEqual(kinds('4118 +5 441 -5'), ['notPosted'], 'the other way round');
  t.deepEqual(kinds('441 +5 1111 -5'), ['notPosted'], 'to another account');
  const year = [[{ from: '4212', to: '4211', amount: u(9) }]];
  t.deepEqual(
    find([], [entry('A', '4211 +9 4212 -9')], '', { changes: year }).causes.map(
      (c) => c.kind
    ),
    ['sameChange'],
    'a loss, by an entry in Pacioli'
  );
  t.end();
});

test('309 causes: numbers that a series skips', (t) => {
  for (const [given, gaps, why] of [
    ['PC-014 PC-016 PC-017', ['PC-015'], 'one'],
    ['PC-9 PC-10 PC-12 PC-13', ['PC-11'], 'without zeros in front'],
    ['PC-014 PC-016', [], 'two aren’t a series'],
    ['PC-001 PC-002 PC-900', [], 'more missing than there'],
    ['PC-1 PC-2 PC-4 PT-1 PT-2 PT-3', ['PC-3'], 'each series by itself'],
    ['PC001/01 PC002/01 PC004/01', ['PC003/01'], 'the month behind it'],
    ['01/PC-1 01/PC-2 01/PC-4', ['01/PC-3'], 'or in front'],
    ['PC-1 PC-1 PC-2 PC-3', [], 'a number twice'],
    ['', [], 'without numbers'],
  ] as [string, string[], string][])
    t.deepEqual(gapsIn(given.split(' ')), gaps, why);
  t.end();
});

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-causes-'));
let books: Fyo | null = null;
const opened: Fyo[] = [];
let seq = 0;
const DAY = '2027-01-01';
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(books!, tool, {
      idempotencyKey: `old-causes-${++seq}`,
      agentId: 'old-causes',
      reason: 'test',
      ...input,
    })
  ).result as any;
const entryOf = async (name: string) =>
  (await books!.doc.getDoc('JournalEntry', name)) as any;

/** Each line twice, once from each side, as the old software prints it. */
const journal = (vouchers: string[][]) =>
  vouchers
    .flatMap(([day, no, debit, credit, amount]) => {
      const head = [day, no, day, '', `Chứng từ ${no}`, 'v', '', ''];
      return [
        [...head, debit, credit, amount, ''].join(','),
        [...head, credit, debit, '', amount].join(','),
      ];
    })
    .join('\n');
const VOUCHERS = [
  ['05/01/2027', 'PC-013', '6422', '1111', '100.4'],
  ['06/01/2027', 'PC-014', '6422', '1111', '500'],
  ['08/01/2027', 'PC-016', '6422', '1111', '70'],
  ['09/01/2027', 'PC-017', '6422', '1111', '80'],
  ['10/01/2027', 'PC-018', '6422', '1111', '90'],
  ['11/01/2027', 'PC-019', '6422', '1111', '60'],
  ['12/01/2027', 'PC-020', '6422', '1111', '40'],
  ['13/01/2027', 'PC-023', '6422', '9999', '30'],
  ['03/02/2027', 'PC-022', '6422', '1111', '50'],
];
/** With PC-015, 200, that the old journal doesn't have. */
const SHEET = [
  '1111,Tiền mặt,5000,,,1140.4,3859.6,',
  '4111,Vốn góp,,5000,,,,5000',
  '6422,Chi phí QLDN,,,1170.4,,1170.4,',
  '9999,Tài khoản lạ,,,,30,,30',
].join('\n');

async function company(regime = 'tt133') {
  const fyo = getTestFyo();
  books = fyo;
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Nguyên Nhân Mẫu (synthetic)',
    country: 'Vietnam',
    organizationType: regime,
    fiscalYearStart: DAY,
    fiscalYearEnd: '2027-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  setSourcesDir(path.join(root, `c${opened.length}`, 'sources'));
  return fyo;
}

test('309 causes: a journal file that ends early, from the tool', async (t) => {
  await company();
  const { drafts } = await write('import_opening_balances', {
    content: '1111,Tiền mặt,,,,,5000,\n4111,Vốn góp,,,,,,5000',
    date: DAY,
  });
  const { documents } = await write('import_journal', {
    layout: 'nkc',
    content: journal(VOUCHERS.slice(0, 2)),
  });
  for (const { name } of [drafts[0], ...documents])
    await (await entryOf(name)).submit();
  const c = await write('compare_old_trial_balance', {
    trialBalance: [
      '1111,Tiền mặt,5000,,,600.4,4399.6,',
      '4111,Vốn góp,,5000,,,,5000',
      '6422,Chi phí QLDN,,,600.4,,600.4,',
    ].join('\n'),
    fileName: 'CDSPS 01-2027.csv',
    fromDate: DAY,
    toDate: '2027-01-31',
    journal: journal(VOUCHERS.slice(1, 2)),
    journalFileName: 'NKC 2027.csv',
  });
  t.equal(c.outcome, 'MATCHES_APART_FROM_ROUNDING');
  t.deepEqual(
    c.causes.found.map((x: any) => [
      x.kind,
      x.entry.document,
      x.inOldBalance ?? null,
    ]),
    [['onlyInPacioli', documents[0].name, true]],
    'the old trial balance has it'
  );
  t.end();
});

test('309 causes: old books with finer accounts than Pacioli', async (t) => {
  await company();
  const { drafts } = await write('import_opening_balances', {
    content: '1111,Tiền mặt,,,,,5000,\n4111,Vốn góp,,,,,,5000',
    date: DAY,
  });
  await (await entryOf(drafts[0].name)).submit();
  const byHand = async (day: string, amount: string) => {
    const { name } = await write('create_draft_journal_entry', {
      date: `2027-01-${day}`,
      lines: [
        { account: '6422', debit: amount },
        { account: '1111', credit: amount },
      ],
    });
    await (await entryOf(name)).submit();
    return name as string;
  };
  const compare = (vouchers: string[][], rows: string[], total: string) =>
    write('compare_old_trial_balance', {
      trialBalance: [
        `1111,Tiền mặt,5000,,,${total},${5000 - Number(total)},`,
        '4111,Vốn góp,,5000,,,,5000',
        ...rows,
      ].join('\n'),
      fileName: 'CDSPS 01-2027.csv',
      fromDate: DAY,
      toDate: '2027-01-31',
      journal: journal(vouchers),
      journalFileName: 'NKC 2027.csv',
    });
  const found = (c: any) =>
    c.causes.found.map((x: any) => [x.kind, x.voucher?.no ?? x.entry.document]);
  /** The lines of the old books' accounts below 6422 count on it. */
  const adds = (c: any, what: string) => {
    for (const side of ['debit', 'credit'] as const) {
      const a = c.causes.accounts.find((x: any) => x.code === '6422');
      const its = c.differences.filter((l: any) => l.code.startsWith('6422'));
      t.equal(
        u(a?.explained[side] ?? 0) + u(a?.rest[side] ?? 0),
        its.reduce(
          (n: bigint, l: any) => n + u(l.figures[side]?.unexplained ?? 0),
          ZERO
        ),
        `${what}, ${side}: explained and left are the difference`
      );
    }
  };
  const vouchers = [
    ['05/01/2027', 'PC-01', '64221', '1111', '100'],
    ['06/01/2027', 'PC-02', '64222', '1111', '50'],
  ];
  const rows = [
    '64221,Chi phí văn phòng,,,100,,100,',
    '64222,Chi phí khác,,,50,,50,',
  ];
  await byHand('05', '100');
  const one = await compare(vouchers, rows, '150');
  t.deepEqual(
    found(one),
    [['notPosted', 'PC-02']],
    'only the one that is missing, not each of them twice'
  );
  adds(one, 'one is missing');

  await byHand('06', '50');
  const both = await compare(vouchers, rows, '150');
  t.deepEqual(
    both.differences.map((l: any) => [l.code, l.figures.debit !== null]),
    [
      ['64221', true],
      ['64222', true],
    ],
    'the comparison still names the accounts'
  );
  t.deepEqual(found(both), [], 'and no entry differs');
  t.deepEqual(both.causes.accounts, []);
  t.equal(both.causes.sameFigures, 2);

  // 642 has other accounts here, and nobody knows which one is meant.
  const elsewhere = await byHand('07', '30');
  const other = await compare(
    [...vouchers, ['07/01/2027', 'PC-03', '6429', '1111', '30']],
    [...rows, '6429,Chi phí lạ,,,30,,30,'],
    '180'
  );
  t.deepEqual(
    found(other).sort(),
    [
      ['notPosted', 'PC-03'],
      ['onlyInPacioli', elsewhere],
    ].sort(),
    'an account that Pacioli divides otherwise: both are told'
  );
  t.deepEqual(
    other.causes.accounts.map((x: any) => x.code).sort(),
    ['6422', '6429'],
    'each on its own account, as the comparison names it'
  );
  t.end();
});

/** With its own number and text, as the import or a person gave them. */
const known = (e: PostedEntry, number: string, text = number) => ({
  ...e,
  number,
  text,
});
const on = <T extends { date: string }>(x: T, day: string): T => ({
  ...x,
  date: `2027-01-${day}`,
});

test('309 causes: changed since, but its number, day and text are the same', (t) => {
  const PX = (n: number) => `632 +${n} 1561 -${n}`;
  const now = voucher('PX001', PX(22), null, 'notImported');
  const was = known(entry('JV-1003', PX(20)), 'PX001');
  const one = find([now], [was], PX(22));
  t.deepEqual(said(one), [
    ['otherAmount PX001'],
    ['1561 0.0 -2.0 | 0.0 0.0', '632 -2.0 0.0 | 0.0 0.0'],
  ]);
  t.equal(one.causes[0].entry?.document, 'JV-1003', 'and which entry it is');
  t.deepEqual(
    Object.keys(one.causes[0].entry!).sort(),
    ['date', 'document', 'schema'],
    'and nothing else of it'
  );
  const kinds = (vs: OldVoucher[], es: PostedEntry[]) =>
    find(vs, es, '')
      .causes.map(
        (c) =>
          `${c.kind} ${c.voucher?.no ?? '-'} ${c.entry?.document ?? '-'}${
            c.nothingLikeIt ? ' nothing' : ''
          }`
      )
      .sort();
  t.deepEqual(
    kinds([now], [known(entry('A', '632 +22 1562 -22'), 'PX001')]),
    ['otherAccount PX001 A'],
    'on another account'
  );
  const two = ['notPosted PX001 -', 'onlyInPacioli - A'];
  t.deepEqual(
    kinds([now], [known(entry('A', PX(20)), 'PX002')]),
    two,
    'another number'
  );
  t.deepEqual(
    kinds([now], [known(entry('A', PX(20)), 'PX001', 'Khác')]),
    two,
    'another text'
  );
  t.deepEqual(
    kinds([now], [on(known(entry('A', PX(20)), 'PX001'), '06')]),
    two,
    'another day'
  );
  t.deepEqual(
    kinds([now], [entry('A', PX(20))]),
    two,
    'an invoice has no such number'
  );
  t.deepEqual(
    kinds(
      [voucher('', PX(22), null, 'notImported')],
      [known(entry('A', PX(20)), '')]
    ),
    ['notPosted  -', 'onlyInPacioli - A'],
    'no number is not the same number'
  );
  t.deepEqual(
    kinds([now], [was, { ...was, document: 'JV-1004' }]),
    ['notPosted PX001 -', 'onlyInPacioli - JV-1003', 'onlyInPacioli - JV-1004'],
    'two of them: nobody knows which'
  );
  t.deepEqual(
    kinds(
      [now],
      [
        known(entry('A', PX(20)), 'PX001', 'PX001'),
        known(entry('B', PX(2)), 'PX001', 'Phần còn lại'),
      ]
    ),
    [],
    'a day that comes to the same differs in nothing'
  );
  t.deepEqual(
    kinds([now], [known(entry('A', '6422 +9 1111 -9'), 'PX001')]),
    two,
    'no account and no sum in common: another book’s PX001'
  );
  t.deepEqual(
    kinds([now], [known(entry('A', '6422 +22 1111 -22'), 'PX001')]),
    ['otherAccount PX001 A'],
    'the sum is enough'
  );
  const text = 'Thu tiền';
  t.deepEqual(
    kinds(
      [{ ...now, description: text.normalize('NFD') }],
      [known(entry('A', PX(20)), 'PX001', ` ${text.normalize('NFC')}`)]
    ),
    ['otherAmount PX001 A'],
    'the same letters, written in another way'
  );
  t.deepEqual(
    kinds(
      [now, voucher('PX009', PX(20), null, 'notImported')],
      [{ ...was, document: 'JV-1' }, known(entry('JV-2', PX(19)), 'PX001')]
    ),
    ['notPosted PX001 -', 'onlyInPacioli - JV-2'],
    'one of two that is left over isn’t tied afterwards'
  );
  // Another voucher of the same amount doesn't take its entry.
  t.deepEqual(
    kinds([voucher('PX000', PX(20), null, 'notImported'), now], [was]),
    ['notPosted PX000 -', 'otherAmount PX001 JV-1003'],
    'PX000 is the one that is missing'
  );
  t.deepEqual(
    kinds(
      [on(voucher('PX000', PX(20), null, 'notImported'), '09'), now],
      [was]
    ),
    ['notPosted PX000 -', 'otherAmount PX001 JV-1003'],
    'also of another day'
  );
  t.deepEqual(
    kinds([{ ...now, state: 'cancelled', document: 'JV-0900' }], [was]),
    ['otherAmount PX001 JV-1003'],
    'cancelled, and entered again with another amount'
  );

  // Pacioli's numbers can run on their own, with one text on many vouchers.
  const TEXT = 'Thu tiền hàng';
  const CASH = (n: number) => `1111 +${n} 131 -${n}`;
  const old = (no: string, n: number) => ({
    ...voucher(no, CASH(n), null, 'notImported'),
    description: TEXT,
  });
  const is = (document: string, no: string, n: number) =>
    known(entry(document, CASH(n)), no, TEXT);
  const three = [old('PT005', 100), old('PT006', 200), old('PT007', 300)];
  t.deepEqual(
    kinds(three, [is('A', 'PT005', 200), is('B', 'PT006', 300)]),
    ['notPosted PT005 -'],
    'only the first is missing'
  );
  t.deepEqual(
    kinds(three, [is('A', 'PT005', 200), is('B', 'PT006', 350)]),
    ['notPosted PT005 -', 'notPosted PT007 -', 'onlyInPacioli - B'],
    'one of them shows that no number with that text says anything'
  );
  t.deepEqual(
    kinds(three, [is('A', 'PT005', 150), is('B', '', 300)]),
    ['notPosted PT005 -', 'notPosted PT006 -', 'onlyInPacioli - A'],
    'so does one without a number'
  );
  t.deepEqual(
    kinds(
      [old('PT005', 100), old('PT006', 100), old('PT007', 300)],
      [is('A', 'PT005', 100), is('B', 'PT006', 120), is('C', 'PT007', 300)]
    ),
    ['otherAmount PT006 B'],
    'two of one amount don’t: each has its own number'
  );
  t.deepEqual(
    kinds(three, [
      on(is('A', 'PT008', 200), '06'),
      is('B', 'PT005', 150),
      is('C', 'PT007', 300),
    ]),
    ['otherAmount PT005 B', 'otherDay PT006 A'],
    'nor does another day'
  );
  t.deepEqual(
    kinds(
      [old('PT005', 100), on(old('PT006', 200), '06')],
      [is('A', 'PT005', 150), on(is('B', 'PT007', 200), '06')]
    ),
    ['notPosted PT005 -', 'onlyInPacioli - A'],
    'shown on one day, it holds on the others'
  );
  t.end();
});

test('309 causes: nothing like it is posted in these days', (t) => {
  const PC = '6422 +5 1111 -5';
  const missing = voucher('PC-1', PC, null, 'notImported');
  const like = (es: PostedEntry[], v = missing) =>
    find([v], es, '').causes.find((c) => c.voucher)!.nothingLikeIt;
  const other = on(entry('A', '6422 +7 1111 -7'), '20');
  t.equal(like([]), true);
  t.equal(like([other]), true, 'another day, number and sum');
  t.equal(
    like([on(entry('A', '6422 +5 1331 +2 1111 -7'), '20')]),
    false,
    'its amount on a line of another entry'
  );
  t.equal(like([{ ...other, document: 'PC-1' }]), false, 'a document’s own');
  // The rent of another month is another voucher's; it looks like it all the same.
  const rent = on(voucher('PC-9', PC, 'A'), '20');
  t.equal(
    find([missing, rent], [on(entry('A', PC), '20')], '').causes[0]
      .nothingLikeIt,
    false,
    'its amount on an entry that is explained'
  );
  const among = (numbers: string[], amounts: number[]) =>
    find([missing], [], '', {
      among: { numbers: new Set(numbers), amounts: new Set(amounts.map(u)) },
    }).causes[0].nothingLikeIt;
  t.deepEqual(
    [among(['PC-2'], [7]), among([' PC-1 '], []), among([], [5])],
    [true, false, false],
    'a document that isn’t posted counts too'
  );
  t.equal(like([on(other, '05')]), false, 'the same day');
  t.equal(like([known(other, 'PC-1', 'x')]), false, 'the same number');
  t.equal(
    like([on(entry('A', '6421 +5 1121 -5'), '20')]),
    false,
    'the same sum'
  );
  t.equal(
    like([], voucher('PC-1', PC, 'JV-1', 'draft')),
    undefined,
    'a draft is there: its own words'
  );
  t.end();
});

test('309 causes: a month with every kind, from the tool', async (t) => {
  const fyo = await company();

  const { drafts } = await write('import_opening_balances', {
    content: '1111,Tiền mặt,,,,,5000,\n4111,Vốn góp,,,,,,5000',
    date: DAY,
  });
  const old = journal(VOUCHERS);
  const { documents } = await write('import_journal', {
    layout: 'nkc',
    content: old,
  });
  const [ok, draft, account, amount, day, back, gone, february] = documents.map(
    (d: any) => d.name as string
  );
  t.equal(documents.length, 8, 'PC-023 isn’t taken: 9999 doesn’t exist');
  for (const name of [drafts[0].name, ok, back, february])
    await (await entryOf(name)).submit();
  const named = async (accountNumber: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      })) as { name: string }[]
    )[0].name;
  const onAccount = await entryOf(account);
  for (const l of onAccount.accounts)
    if (l.debit.isZero()) await l.set('account', await named('1121'));
  await onAccount.submit();
  const onAmount = await entryOf(amount);
  for (const l of onAmount.accounts)
    await l.set(l.debit.isZero() ? 'credit' : 'debit', fyo.pesa(800));
  await onAmount.submit();
  const onDay = await entryOf(day);
  await onDay.set('date', new Date('2027-02-10T00:00:00.000Z'));
  await onDay.submit();
  await (await entryOf(back)).cancel();
  await (await entryOf(gone)).delete();
  const twice = await write('create_draft_journal_entry', {
    date: '2027-01-20',
    lines: [
      { account: '6422', debit: '15' },
      { account: '1111', credit: '15' },
    ],
  });
  await (await entryOf(twice.name)).submit();

  const given = {
    trialBalance: SHEET,
    fileName: 'CDSPS 01-2027.csv',
    fromDate: DAY,
    toDate: '2027-01-31',
  };
  const plain = await write('compare_old_trial_balance', given);
  t.equal(plain.causes, null, 'without the journal no cause is named');
  t.equal(plain.journalFile, null);
  const c = await write('compare_old_trial_balance', {
    ...given,
    journal: old,
    journalFileName: 'NKC 2027.csv',
  });
  t.deepEqual(c.differences, plain.differences, 'the comparison is the same');
  t.equal(c.journalFile.name, 'NKC 2027.csv');
  t.ok(c.journalFile.isKept);
  t.deepEqual(
    c.causes.found.map((x: any) => [
      x.kind,
      x.voucher?.no ?? null,
      x.voucher?.state ?? null,
      x.entry?.document ?? null,
    ]),
    [
      ['otherAmount', 'PC-017', 'posted', amount],
      ['notPosted', 'PC-014', 'draft', null],
      ['otherPeriod', 'PC-018', 'posted', day],
      ['otherAccount', 'PC-016', 'posted', account],
      ['notPosted', 'PC-019', 'cancelled', null],
      ['notPosted', 'PC-020', 'gone', null],
      ['notPosted', 'PC-023', 'notImported', null],
      ['onlyInPacioli', null, null, twice.name],
    ]
  );
  t.deepEqual(
    [
      c.causes.vouchers,
      c.causes.recognised,
      c.causes.ofOtherDays,
      c.causes.more,
    ],
    [8, 7, 1, 0]
  );
  t.deepEqual(
    c.causes.found[3].lines.map((l: any) => [
      l.code,
      l.old?.credit ?? null,
      l.pacioli?.credit ?? null,
    ]),
    [
      ['1111', '70.00', null],
      ['1121', null, '70.00'],
      ['6422', '0.00', '0.00'],
    ],
    'the facts of both sides'
  );
  t.deepEqual(c.causes.skippedNumbers, {
    certainty: 'possible',
    // PC-022 is a voucher of February, in the same file.
    numbers: ['PC-015', 'PC-021'],
    more: 0,
  });
  const of = new Map(c.causes.accounts.map((a: any) => [a.code, a]));
  t.deepEqual((of.get('1111') as any).rest, {
    debit: '0.00',
    credit: '-200.00',
  });
  t.deepEqual((of.get('6422') as any).rest, {
    debit: '-200.00',
    credit: '0.00',
  });
  for (const l of c.differences)
    for (const side of ['debit', 'credit'] as const) {
      const a = of.get(l.code) as any;
      t.equal(
        u(a?.explained[side] ?? 0) + u(a?.rest[side] ?? 0),
        u(l.figures[side]?.unexplained ?? 0),
        `${l.code as string} ${side}: explained and left are the difference`
      );
    }

  const id = await compareAgain(fyo, {
    comparison: c.comparison,
    by: 'Chủ DN Mẫu',
    callKey: 'causes-again',
  });
  const read = (await invokeAgentTool(fyo, 'get_old_trial_balance_comparison', {
    comparison: id,
  })) as any;
  const again = (read.result ?? read).comparison;
  t.deepEqual(again.causes, c.causes, 'compared again with both files');
  t.equal(
    await fyo.db.count('SourceFileLink', {
      filters: { parent: id },
    }),
    2,
    'both are kept with it'
  );

  // Exported again, with one word changed in each voucher: another file.
  const other = await write('compare_old_trial_balance', {
    ...given,
    journal: old.replace(/Chứng từ/g, 'CT'),
    journalFileName: 'NKC 2027 (2).csv',
  });
  t.equal(other.causes.recognised, 0, 'none is known, and nothing is guessed');
  t.equal(
    other.causes.sameFigures,
    1,
    'but the one that is right, which the import rounded'
  );
  const accounts = new Map(other.causes.accounts.map((a: any) => [a.code, a]));
  for (const l of other.differences)
    for (const side of ['debit', 'credit'] as const) {
      const a = accounts.get(l.code) as any;
      t.equal(
        u(a?.explained[side] ?? 0) + u(a?.rest[side] ?? 0),
        u(l.figures[side]?.unexplained ?? 0),
        `${l.code as string} ${side}: rounding is not a cause here either`
      );
    }
  t.ok(
    other.causes.found.every(
      (x: any) => x.voucher?.state === 'notImported' || !x.voucher
    )
  );

  // One amount corrected in the old books after the import.
  const corrected = await write('compare_old_trial_balance', {
    ...given,
    journal: old.replace(/100\.4/g, '120'),
    journalFileName: 'NKC 2027 (3).csv',
  });
  const its = (no: string) =>
    corrected.causes.found.filter((x: any) => x.voucher?.no === no);
  t.deepEqual(
    its('PC-013').map((x: any) => [
      x.kind,
      x.voucher.state,
      x.entry.document,
      ...x.lines.map((l: any) => [l.code, l.old.credit, l.pacioli.credit]),
    ]),
    [
      [
        'otherAmount',
        'notImported',
        ok,
        ['1111', '120.00', '100.00'],
        ['6422', '0.00', '0.00'],
      ],
    ],
    'one entry, by its number, day and text'
  );
  t.notOk(
    corrected.causes.found.some(
      (x: any) => !x.voucher && x.entry.document === ok
    )
  );
  t.equal(its('PC-023')[0].nothingLikeIt, true, 'and one that isn’t here');
  // Entered by hand, on another day, and still a draft.
  await write('create_draft_journal_entry', {
    date: '2027-01-20',
    lines: [
      { account: '6422', debit: '30' },
      { account: '1111', credit: '30' },
    ],
  });
  const drafted = await write('compare_old_trial_balance', {
    ...given,
    journal: old,
    journalFileName: 'NKC 2027 (4).csv',
  });
  t.equal(
    drafted.causes.found.find((x: any) => x.voucher?.no === 'PC-023')
      .nothingLikeIt,
    undefined,
    'a draft has its amount'
  );
  t.equal(corrected.causes.sameFigures, 0);
  const of3 = new Map(corrected.causes.accounts.map((a: any) => [a.code, a]));
  for (const l of corrected.differences)
    for (const side of ['debit', 'credit'] as const) {
      const a = of3.get(l.code) as any;
      t.equal(
        u(a?.explained[side] ?? 0) + u(a?.rest[side] ?? 0),
        u(l.figures[side]?.unexplained ?? 0),
        `${l.code as string} ${side}: they add up here too`
      );
    }

  const refusal = async (more: object) => {
    try {
      await write('compare_old_trial_balance', { ...given, ...more });
      return 'none';
    } catch (err) {
      const { details } = err as any;
      return details?.reason ?? details?.field;
    }
  };
  t.equal(await refusal({ journal: old }), 'journalFileName');
  t.equal(await refusal({ journalFileName: 'x.csv' }), 'journalFileName');
  t.equal(
    await refusal({
      journal: old,
      journalFileName: 'x.csv',
      fromDate: undefined,
      toDate: undefined,
      openingDay: DAY,
    }),
    'journal'
  );
  t.equal(
    await refusal({
      journal: journal(VOUCHERS.slice(-1)),
      journalFileName: 'x.csv',
    }),
    'NO_VOUCHERS'
  );
  const calls = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request'],
    filters: { tool: 'compare_old_trial_balance' },
  })) as { request: string }[];
  t.notOk(
    calls.some((x) => /(Chứng từ|CT) PC/.test(x.request)),
    'the call log keeps the journal’s hash only'
  );
  t.end();
});

test('309 causes: a match whose old journal also changes codes', async (t) => {
  const PC = ['PC-1', 'PC-2', 'PC-4'].map((no) => [
    '05/01/2027',
    no,
    '6422',
    '1111',
    '10',
  ]);
  const kinds = async (sheet: string[], changes: string[][]) => {
    const old = journal([...PC, ...changes]);
    const { documents } = await write('import_journal', {
      layout: 'nkc',
      content: journal(PC),
    });
    for (const d of documents) await (await entryOf(d.name)).submit();
    const c = await write('compare_old_trial_balance', {
      trialBalance: sheet.join('\n'),
      fileName: 'CDSPS 01-2027.csv',
      fromDate: DAY,
      toDate: '2027-01-31',
      journal: old,
      journalFileName: 'NKC 2027.csv',
    });
    t.equal(c.outcome, 'MATCHES');
    t.equal(c.causes.skippedNumbers, null, 'PC-3: nothing is left for it');
    return [c.lastYearsResultMoved, c.causes.found.map((x: any) => x.kind)];
  };

  await company('tt99');
  const out = await write('create_draft_opening_from_tt200', {
    date: DAY,
    balances: [
      { account: '1111', debit: '400' },
      { account: '441', credit: '300' },
      { account: '4212', credit: '100' },
    ],
  });
  await (await entryOf(out.document)).submit();
  t.deepEqual(
    await kinds(
      [
        '1111,Tiền mặt,400,,,30,370,',
        '4118,Vốn khác,,,,300,,300',
        '4211,LNST năm trước,,,,100,,100',
        '4212,LNST năm nay,,100,100,,,',
        '441,Nguồn vốn ĐTXDCB,,300,300,,,',
        '6422,Chi phí QLDN,,,30,,30,',
      ],
      [
        ['01/01/2027', 'NK-1', '441', '4118', '300'],
        ['01/01/2027', 'NK-2', '4212', '4211', '100'],
      ]
    ),
    [null, ['sameChange', 'sameChange']],
    'the import had changed them already'
  );

  await company();
  const { drafts } = await write('import_opening_balances', {
    content: '1111,Tiền mặt,,,,,500,\n4211,LNST năm trước,,,,,,500',
    date: DAY,
  });
  await (await entryOf(drafts[0].name)).submit();
  t.deepEqual(
    await kinds(
      [
        '1111,Tiền mặt,500,,,30,470,',
        '4211,LNST năm trước,,,,500,,500',
        '4212,LNST năm nay,,500,500,,,',
        '6422,Chi phí QLDN,,,30,,30,',
      ],
      [['01/01/2027', 'NK-1', '4212', '4211', '500']]
    ),
    ['-500.00', ['sameChange']],
    'last year’s result, on 4211 here from the start'
  );
  t.end();
});

test('309 causes: close', async () => {
  setSourcesDir(null);
  for (const fyo of opened) await fyo.close();
  fs.rmSync(root, { recursive: true, force: true });
});
