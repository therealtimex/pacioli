/**
 * Task vn10 (issue 110): B09-DN's tables that were left to the accountant:
 * V.2, V.4, V.5, V.7, V.8, V.12, V.14, V.15, V.18, V.20 to V.23, V.25,
 * V.26 and V.29.
 *
 * A synthetic Circular 99 company with a balance on every account these
 * tables read, at the end of 2025 and of 2026, worked by hand (millions) in
 * `AT_2025` and `IN_2026` below; the other side is always capital (41111).
 * - Pacioli keeps no due dates, so B01-DN has long-term money on its
 *   short-term lines: each table is compared with both.
 * - 2027: provisions moved, reversed and cancelled (V.25).
 * - 2028: an account of the company's own that fits no line, for each check.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { STATUTORY_FORMS } from 'regional/forms';
import type { AccountTerm } from 'regional/forms/types';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const names = new Map<string, string>();
async function setUp(books: Fyo, companyName: string) {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(books, {
      country: 'Vietnam',
      companyName,
      currency: 'VND',
      organizationType: 'tt99',
      fiscalYearStart: '2026-01-01',
    }),
    books
  );
  for (const a of (await books.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as { name: string; accountNumber: string | null }[])
    if (a.accountNumber) names.set(a.accountNumber, a.name);
}
/** Debits positive, credits negative, in millions; capital takes the rest. */
async function je(
  date: string,
  lines: [string, number][],
  { fyo: books = fyo, entryType = 'Journal Entry' } = {}
) {
  const rest = -lines.reduce((sum, [, v]) => sum + v, 0);
  const doc = books.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date,
    accounts: [...lines, ...(rest ? [['41111', rest] as const] : [])].map(
      ([code, v]) => ({
        account: names.get(code),
        debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
        credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
      })
    ),
  });
  await doc.sync();
  await doc.submit();
  return doc;
}
const form = async (id: string, args: Record<string, unknown>, books = fyo) =>
  (await invokeAgentTool(books, 'get_statutory_form', { form: id, ...args }))
    .result as Any;
const line = (f: Any, code: string) => {
  const l = f.lines.find((x: Any) => x.code === code);
  if (!l) throw new Error(`${f.form.id} has no line ${code}`);
  return l;
};
const M = (millions: number) => `${millions * 1000000}.00`;
const num = (f: Any, code: string, column = 'current') =>
  Number(line(f, code).amounts[column]) / 1000000;
/** Every line with a figure, the checks' own left out: [end, beginning]. */
const figures = (f: Any) =>
  Object.fromEntries(
    f.lines
      .filter((l: Any) => l.source.kind !== 'none' && !l.checkOnly)
      .map((l: Any) => [l.code, [num(f, l.code), num(f, l.code, 'opening')]])
  );
const COLUMNS = ['periodOpening', 'increase', 'decrease', 'periodClosing'];
const moves = (f: Any, code: string) => COLUMNS.map((c) => num(f, code, c));
const END = (year: number) => ({ asOf: `${year}-12-31` });
const YEAR = (year: number) => ({
  fromDate: `${year}-01-01`,
  toDate: `${year}-12-31`,
});

const AT_2025: [string, number][] = [
  ['121', 40],
  ['1281', 100],
  ['1282', 11],
  ['221', 300],
  ['2281', 12],
  ['2288', 6],
  ['2291', -4],
  ['2292', -3],
  ['2293', -5],
  ['2294', -2],
  ['2295', -1],
  ['1381', 2],
  ['1383', 1],
  ['1388', 9],
  ['141', 7],
  ['244', 13],
  ['152', 10],
  ['153', 2],
  ['154', 5],
  ['155', 8],
  ['1561', 30],
  ['2411', 15],
  ['2413', 5],
  ['21511', 21],
  ['215121', 60],
  ['215122', -10],
  ['2152', 14],
  ['242', 16],
  ['243', 4],
  ['332', -8],
  ['335', -9],
  ['3382', -1],
  ['3383', -3],
  ['3387', -12],
  ['3388', -10],
  ['3389', -20],
  ['344', -4],
  ['3411', -50],
  ['3431', -70],
  ['347', -6],
  ['3521', -4],
  ['3525', -2],
  ['4131', -3],
];
const IN_2026: [string, number][] = [
  ['121', 10],
  ['1281', -30],
  ['1282', 9],
  ['1283', 25],
  ['1288', 5],
  ['222', 45],
  ['2281', 8],
  ['2288', -2],
  ['2291', -2],
  ['2292', -6],
  ['2294', -1],
  ['2295', -2],
  ['1381', 3],
  ['1388', -4],
  ['141', -2],
  ['244', 6],
  ['3341', 2],
  ['3384', 1],
  ['151', 3],
  ['152', 2],
  ['153', -1],
  ['154', 4],
  ['155', -2],
  ['1561', 10],
  ['1562', 1],
  ['1567', 50],
  ['157', 4],
  ['158', 17],
  ['2411', -15],
  ['2412', 70],
  ['2413', 6],
  ['2414', 19],
  ['21511', -5],
  ['215121', 20],
  ['215121', -8],
  ['215122', -6],
  ['215122', 3],
  ['2152', 4],
  ['2153', 18],
  ['242', 24],
  ['243', 3],
  ['332', 5],
  ['335', -4],
  ['3381', -2],
  ['3382', -1],
  ['3383', -1],
  ['3386', -6],
  ['3387', -3],
  ['3388', -5],
  ['3389', 12],
  ['344', -7],
  ['3411', -20],
  ['3431', -30],
  ['347', -2],
  ['3521', -5],
  ['3521', 2],
  ['3522', -7],
  ['3523', -9],
  ['3525', 1],
  ['4131', 1],
  ['4132', -4],
];

const NOTE_FORMS = STATUTORY_FORMS.filter((f) => /^VN-B09-DN-/.test(f.id));
test('setup: every account the tables read, at two year ends', async (t) => {
  await setUp(fyo, 'Công ty Thuyết Minh Mẫu');
  const missing = [...AT_2025, ...IN_2026].filter(([c]) => !names.has(c));
  t.deepEqual(missing, [], 'the chart has every account');
  await je('2025-12-31', AT_2025);
  await je('2026-06-30', IN_2026);
  t.end();
});

const BY_HAND: Record<string, Record<string, [number, number]>> = {
  V02: {
    '2aT': [50, 40],
    '2aD': [6, 4],
    '2b1': [120, 111],
    '2b1a': [70, 100],
    '2b1b': [20, 11],
    '2b1c': [25, 0],
    '2b1d': [5, 0],
    '2bT': [120, 111],
    '2c1': [300, 300],
    '2c2': [45, 0],
    '2c3': [20, 12],
    '2cT': [365, 312],
    '2cD': [9, 3],
  },
  // Employees: advances 5 (7) and wages overpaid 2. Others: 1388, and the
  // health insurance paid over (3384), 1.
  V04: {
    '4a': [32, 29],
    '4a2': [7, 7],
    '4a3': [19, 13],
    '4a6': [6, 9],
    '4T': [32, 29],
    '5T': [5, 2],
  },
  V07: {
    '7a': [3, 0],
    '7b': [12, 10],
    '7c': [1, 2],
    '7d': [9, 5],
    '7e': [6, 8],
    '7g': [91, 30],
    '7h': [4, 0],
    '7i': [17, 0],
    '7T': [143, 55],
    '7D': [3, 2],
    '8b1': [0, 15],
    '8b2': [70, 0],
    '8b3': [11, 5],
    '8b4': [19, 0],
    '8bT': [100, 20],
  },
  V12: {
    '12.1a': [18, 14],
    '12.2a': [18, 0],
    '12.3': [16, 21],
    '12T': [52, 35],
    '12D': [3, 1],
  },
  V14: {
    '14a': [40, 16],
    '14T': [40, 16],
    '15a': [4, 6],
    '15T': [4, 6],
  },
  // Other payables: 3388, and goods received not yet billed (3389), 8 (20).
  V18: {
    '18': [3, 8],
    '20a': [13, 9],
    '20T': [13, 9],
    '21a1': [2, 0],
    '21a2': [2, 1],
    '21a3': [4, 3],
    '21a4': [0, 0],
    '21a5': [6, 0],
    '21a6': [11, 4],
    '21a7': [23, 30],
    '21aT': [48, 38],
    '22a': [15, 12],
    '22T': [15, 12],
  },
  V23: {
    '23aT': [100, 70],
    '23cT': [100, 70],
    '26aT': [7, 4],
    '26b1': [8, 6],
    '26bT': [8, 6],
  },
  V29: { '29b': [6, 3] },
};
/** Each table's total, and the lines of B01-DN it must be (see above). */
const AS_B01: [string, string, string[], (1 | -1)?][] = [
  ['V02', '2aT', ['121']],
  ['V02', '2aD', ['122'], -1],
  ['V02', '2bT', ['123', '265']],
  ['V02', '2cT', ['261', '262', '263']],
  ['V02', '2cD', ['264'], -1],
  ['V04', '4T', ['135', '215']],
  ['V04', '5T', ['137']],
  ['V07', '7T', ['141']],
  ['V07', '7D', ['142'], -1],
  ['V07', '8bT', ['252']],
  ['V12', '12T', ['151', '152', '232', '236', '237']],
  ['V12', '12D', ['153', '238'], -1],
  ['V14', '14T', ['161', '271']],
  ['V14', '15T', ['165', '274']],
  ['V18', '18', ['313']],
  ['V18', '20T', ['316', '334']],
  ['V18', '21aT', ['320', '338']],
  ['V18', '22T', ['319', '337']],
  ['V23', '26aT', ['272']],
  ['V23', '26bT', ['342']],
  ['V29', '29b', ['417']],
];

test('the tables at a date: by hand, as B01-DN, and their checks tie', async (t) => {
  const b = await form('VN-B01-DN', END(2026));
  for (const [v, want] of Object.entries(BY_HAND)) {
    const f = await form(`VN-B09-DN-${v}`, END(2026));
    t.deepEqual(figures(f), want, `${v}: every figure by hand`);
    t.ok(f.checks.length > 0, `${v}: it has a check`);
    t.deepEqual(
      f.checks.filter((c: Any) => !c.ties).map((c: Any) => c.id),
      [],
      `${v}: every check ties`
    );
    for (const [, total, lines, sign = 1] of AS_B01.filter((x) => x[0] === v))
      for (const c of ['current', 'opening'])
        t.equal(
          num(f, total, c),
          lines.reduce((sum, l) => sum + sign * num(b, l, c), 0),
          `${v} ${total}, ${c}: B01-DN ${lines.join(' + ')}`
        );
  }
  t.end();
});

test('V.12.2 grown livestock and V.25 provisions: what moved in 2026', async (t) => {
  const b = await form('VN-B01-DN', END(2026));
  const h = await form('VN-B09-DN-V12B', YEAR(2026));
  t.deepEqual(moves(h, '12.4'), [60, 20, 8, 72], 'cost');
  t.deepEqual(moves(h, '12.5'), [10, 6, 3, 13], 'depreciation');
  t.deepEqual(
    [num(h, '12.6', 'periodOpening'), num(h, '12.6', 'periodClosing')],
    [num(b, '233', 'opening'), num(b, '233')],
    'net: B01-DN 233'
  );
  const p = await form('VN-B09-DN-V25', YEAR(2026));
  t.deepEqual(
    ['25a1', '25a2', '25a3', '25a4', '25T'].map((c) => moves(p, c)),
    [
      [4, 5, 2, 7],
      [0, 7, 0, 7],
      [0, 9, 0, 9],
      [2, 0, 1, 1],
      [6, 21, 3, 24],
    ],
    'provisions by kind'
  );
  t.deepEqual(
    [num(p, '25T', 'periodOpening'), num(p, '25T', 'periodClosing')],
    [num(b, '322', 'opening'), num(b, '322')],
    'B01-DN 322'
  );
  for (const f of [h, p])
    t.ok(
      f.checks.length > 0 && f.checks.every((c: Any) => c.ties),
      `${f.form.id}: its checks tie`
    );
  t.end();
});

test('every balance sheet account is in one table, or on a short list with the reason', async (t) => {
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['accountNumber', 'rootType', 'isGroup'],
  })) as { accountNumber: string | null; rootType: string; isGroup: unknown }[];
  const terms: [string, AccountTerm][] = [];
  for (const f of STATUTORY_FORMS.filter((x) => /^VN-B09-DN(-|$)/.test(x.id)))
    for (const l of f.lines)
      if (l.source.kind === 'accounts' && !l.checkOnly)
        for (const x of l.source.terms) terms.push([`${f.id} ${l.code}`, x]);
  const under = (code: string, list: string[] = []) =>
    list.some((p) => code.startsWith(p));
  const reads = (code: string, side: 'debit' | 'credit') =>
    terms
      .filter(
        ([, x]) =>
          under(code, x.prefixes) &&
          !under(code, x.exclude) &&
          (x.side === 'net' || x.side === side)
      )
      .map(([where]) => where);
  const none = { debit: new Set<string>(), credit: new Set<string>() };
  const twice = new Set<string>();
  for (const a of accounts) {
    const code = a.accountNumber ?? '';
    if (!code || a.isGroup || !/^(Asset|Liab|Equity)/.test(a.rootType))
      continue;
    for (const side of ['debit', 'credit'] as const) {
      const where = reads(code, side);
      if (where.length > 1) twice.add(`${code}: ${where.join(', ')}`);
      if (!where.length) none[side].add(code);
    }
  }
  t.deepEqual(
    [...twice].sort(),
    ['4131', '4132'].map((c) => `${c}: VN-B09-DN-V27 6, VN-B09-DN-V29 29b`),
    'only exchange differences: the form asks for them in V.27 and in V.29'
  );
  // The printed form has no table of amounts for these.
  const NO_TABLE: Record<string, string[]> = {
    'deductible VAT; special consumption tax on imports': [
      '1331',
      '1332',
      '1383',
    ],
    'between the company and its units': [
      ...['1361', '1362', '1363', '1368'],
      ...['3361', '3362', '3363', '3368'],
    ],
    'government bonds bought and sold back': ['171'],
    'construction contracts, by progress': ['337'],
    'bad debts, which V.3, V.4 and V.6 leave to the accountant': ['2293'],
    'funds: bonus and welfare, science and technology, price stabilisation': [
      ...['3531', '3532', '3533', '3534', '3561', '3562', '357'],
    ],
  };
  const listed = Object.values(NO_TABLE).flat();
  const oneSide = { debit: ['331'], credit: ['131', '3341', '3348'] };
  for (const side of ['debit', 'credit'] as const)
    t.deepEqual(
      [...none[side]].sort(),
      [...listed, ...oneSide[side]].sort(),
      side === 'debit'
        ? 'a debit balance: those, and money advanced to suppliers'
        : "a credit balance: those, customers' advances and wages owed"
    );
  t.end();
});

test('Pacioli’s own lines say so, and the printed form’s don’t', async (t) => {
  const own = NOTE_FORMS.flatMap((f) =>
    f.lines
      .filter((l) => /dòng do Pacioli thêm/.test(l.label.local))
      .map((l) => {
        t.ok(
          /a line Pacioli adds/.test(l.label.en),
          `${l.code}: in English too`
        );
        return `${f.id.slice(10)} ${l.code}`;
      })
  );
  t.deepEqual(
    own.sort(),
    [
      'V01 1.5',
      'V02 2b3',
      'V07 7T',
      'V12 12T',
      'V14 15r',
      'V23 23.2',
      'V23 26bT',
      'V25 25m',
    ],
    'against the printed B09-DN: V.5’s total, for one, is its own'
  );
  for (const [v, code, word] of [
    ['V01', '1.5', 'V.15'],
    ['V14', '15r', 'V.1'],
  ]) {
    const l = line(await form(`VN-B09-DN-${v}`, END(2026)), code);
    t.ok(
      l.label.local.includes(word) && /restricted cash/.test(l.fill?.en ?? ''),
      `${v}: restricted cash is for the accountant, and belongs in V.15`
    );
  }
  t.end();
});

test('V.25: what counts as raised and used', async (t) => {
  const p = async (year: number) =>
    form('VN-B09-DN-V25', YEAR(year)).then((f) =>
      ['25a1', '25a4', '25T'].map((c) => moves(f, c))
    );
  const raised = await je('2027-02-01', [
    ['3521', -10],
    ['6427', 10],
  ]);
  t.deepEqual(
    await p(2027),
    [
      [7, 10, 0, 17],
      [1, 0, 0, 1],
      [24, 10, 0, 34],
    ],
    '10 raised'
  );
  await raised.cancel();
  t.deepEqual(
    await p(2027),
    [
      [7, 0, 0, 7],
      [1, 0, 0, 1],
      [24, 0, 0, 24],
    ],
    'cancelled: neither raised nor used'
  );
  await je('2027-03-01', [
    ['3521', -1],
    ['3525', 1],
  ]);
  t.deepEqual(
    await p(2027),
    [
      [7, 1, 0, 8],
      [1, 0, 1, 0],
      [24, 1, 1, 24],
    ],
    'moved from one kind to the other: each row says so, and the total is their sum'
  );
  t.end();
});

test('V.12.2 and V.25 in the first year: what was brought in is the opening', async (t) => {
  const first = getTestFyo();
  await setUp(first, 'Công ty Năm Đầu Mẫu');
  await je(
    '2026-01-01',
    [
      ['215121', 60],
      ['215122', -10],
      ['3521', -4],
    ],
    { fyo: first, entryType: 'Opening Entry' }
  );
  await je('2026-05-01', [['3521', -3]], { fyo: first });
  const p = await form('VN-B09-DN-V25', YEAR(2026), first);
  t.deepEqual(moves(p, '25a1'), [4, 3, 0, 7], 'provisions: 4 brought in');
  const h = await form('VN-B09-DN-V12B', YEAR(2026), first);
  t.deepEqual(moves(h, '12.4'), [60, 0, 0, 60], 'cost');
  t.deepEqual(moves(h, '12.5'), [10, 0, 0, 10], 'depreciation');
  await first.close();
  t.end();
});

test('V.23: convertible bonds have a line only with a balance, and tie either way', async (t) => {
  const v23 = async (year: number) => {
    const f = await form('VN-B09-DN-V23', END(year));
    const l = f.lines.find((x: Any) => x.code === '23.2');
    return [
      l ? [num(f, '23.2'), num(f, '23.2', 'opening')] : null,
      f.checks.every((c: Any) => c.ties),
    ];
  };
  t.deepEqual(await v23(2027), [null, true], 'none: no line');
  await je('2028-02-01', [['3432', -15]]);
  t.deepEqual(await v23(2028), [[15, 0], true], 'issued in 2028: 15');
  t.equal(
    num(await form('VN-B01-DN', END(2028)), '340'),
    15,
    'B01-DN 340, not 321'
  );
  t.end();
});

const missed = async (year: number) =>
  Promise.all(
    NOTE_FORMS.map(async (def) => {
      const f = await form(
        def.id,
        def.kind === 'position' ? END(year) : YEAR(year)
      );
      return [
        def.id.slice(10),
        f.coverage.unmapped.map((x: Any) => x.accountNumber).sort(),
        f.leftOut
          .filter((x: Any) => ['current', 'periodClosing'].includes(x.column))
          .map((x: Any) => x.balance),
      ] as [string, string[], string[]];
    })
  );
test('no note names an account of the standard chart as left out', async (t) => {
  const out = await missed(2027);
  t.ok(out.length >= 18, `${out.length} notes`);
  t.deepEqual(
    out.filter(([, codes]) => codes.length),
    [],
    'the loans V.23 is checked with are V.16’s, so not named either'
  );
  t.end();
});

test('an account numbered unlike its parent is named, and fails its table’s check', async (t) => {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'rootType', 'isGroup'],
  })) as Record<string, string>[];
  // V.25 is a table of movements: its balances have its own rows' sign.
  const said = ([, , v, table]: typeof OWN[number]) =>
    M(table === 'V25' ? -v : v);
  // 338 is in two: V.4 reads its debit balances, V.18 its credit ones, so
  // V.4 names the account but leaves no balance out.
  const OWN: [string, string, number, string][] = [
    ['X338', '338', 0, 'V04'],
    ['X156', '156', 1, 'V07'],
    ['X241', '241', 2, 'V07'],
    ['X338', '338', -4, 'V18'],
    ['X352', '352', -8, 'V25'],
    ['X112', '112', 16, 'V01'],
    ['X215', '215', 32, 'V12'],
    ['X343', '343', -64, 'V23'],
    ['X128', '128', 128, 'V02'],
  ];
  const MADE = OWN.slice(1);
  for (const [code, under] of MADE) {
    const a = rows.find((x) => x.accountNumber === under)!;
    t.ok(a.isGroup, `${under} is a group`);
    const doc = fyo.doc.getNewDoc(ModelNameEnum.Account, {
      name: `${code} - Mẫu`,
      accountNumber: code,
      parentAccount: a.name,
      rootType: a.rootType,
      isGroup: false,
    });
    await doc.sync();
    names.set(code, doc.name as string);
  }
  await je(
    '2029-03-01',
    MADE.map(([code, , v]) => [code, v])
  );
  t.deepEqual(
    Object.fromEntries(
      (await missed(2029))
        .filter(([, codes]) => codes.length)
        .map(([v, codes, left]) => [v, [codes, left.sort()]])
    ),
    Object.fromEntries(
      [...new Set(OWN.map(([, , , v]) => v))].map((v) => {
        const of = OWN.filter((o) => o[3] === v);
        return [
          v,
          [
            of.map(([c]) => c).sort(),
            of
              .filter((o) => o[2])
              .map(said)
              .sort(),
          ],
        ];
      })
    ),
    'each in its own table, with its balance, and in no other'
  );
  for (const own of MADE) {
    const [code, , , table] = own;
    const f = await form(
      `VN-B09-DN-${table}`,
      table === 'V25' ? YEAR(2029) : END(2029)
    );
    const end = table === 'V25' ? 'periodClosing' : 'current';
    const why = f.checks.flatMap((c: Any) =>
      c.byColumn
        .filter((x: Any) => x.column === end && !x.ties)
        .flatMap((x: Any) => x.leftOut ?? [])
    );
    t.ok(
      why.some(
        (x: Any) => x.account === names.get(code) && x.balance === said(own)
      ),
      `${code}: ${table}'s check fails, and says why`
    );
  }
  const v4 = await form('VN-B09-DN-V04', END(2029));
  t.ok(
    v4.checks.every((c: Any) => c.ties),
    "V.4 still ties: 338's credit balance is V.18's"
  );
  t.end();
});

test("an account of the company's own that fits no line fails its table's check", async (t) => {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount', 'rootType'],
  })) as Record<string, string>[];
  /** Beside this account, or, with no such number yet, under that one. */
  const add = async (code: string, beside: string) => {
    const a = rows.find((x) => x.accountNumber === beside)!;
    const doc = fyo.doc.getNewDoc(ModelNameEnum.Account, {
      name: `${code} - Mẫu`,
      accountNumber: code,
      parentAccount: a.parentAccount,
      rootType: a.rootType,
      isGroup: false,
    });
    await doc.sync();
    names.set(code, doc.name as string);
  };
  const OWN: [string, string, number, string, string, number][] = [
    ['1289', '1281', 2, 'V02', '2bT-equals-K128', -2],
    ['2289', '2281', 3, 'V02', '2cT-equals-K22', -3],
    ['1389', '1388', 4, 'V04', '4T-equals-K135', -4],
    ['159', '158', 5, 'V07', '7T-equals-K15', -5],
    ['2419', '2411', 6, 'V07', '8bT-equals-K241', -6],
    ['2159', '2152', 7, 'V12', '12T-equals-K215', -7],
    ['3439', '3431', -8, 'V23', 'K23-equals-K343', -8],
    ['3529', '3521', -9, 'V25', '25T-equals-K352', -9],
  ];
  for (const [code, beside] of OWN) await add(code, beside);
  await je(
    '2028-05-01',
    OWN.map(([code, , v]) => [code, v])
  );
  for (const [code, , , v, id, off] of OWN) {
    const f = await form(
      `VN-B09-DN-${v}`,
      v === 'V25' ? YEAR(2028) : END(2028)
    );
    const failed = f.checks.find((c: Any) => c.id === id);
    const end = failed.byColumn?.find((x: Any) => x.column === 'periodClosing');
    t.deepEqual(
      [failed.ties, (end ?? failed).difference],
      [false, M(off)],
      `${code}: ${v} ${id}`
    );
  }
  t.end();
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
