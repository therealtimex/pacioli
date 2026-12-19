/**
 * core2 r124 (lead; verifier-2 r123b S3 1): a position form's opening
 * column ("Số đầu năm", dated the day before the fiscal year) takes the
 * opening entries that start the books on the year's first day: a company
 * brought onto Pacioli opens that day (agent r186's TT200 opening can't be
 * dated earlier). Nothing else dated that day is opening. And B03's 60 is
 * checked against B01's opening 110.
 *
 * The rule is #85's (lead r111/r112), the one #28's openingCash keeps: an
 * opening entry starts the books when no live row is dated before it; one
 * after earlier rows is a movement. Agreed with core-dev (its r100 year-
 * start transfer, a Closing Entry on day one, is not opening).
 *
 * Companies (2026, millions; synthetic, rule 9):
 * - A, tt99, opened by create_draft_opening_from_tt200 on 2026-01-01
 *   (TT200 4212 20 moved to 4211; lead's item 2);
 * - B, TT133: an Opening Entry on 2026-01-01 (cash 200, capital 200) and
 *   an ordinary entry the same day (6422 5 from cash);
 * - C, TT133: capital 100 in 2025, then an Opening Entry on 2026-01-01
 *   (cash 10): after earlier rows, a movement;
 * - D, TT133: only an ordinary entry on 2026-01-01 (capital 50);
 * - E, TT133: the books start with an Opening Entry on 2026-04-01 (70).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-opening-col-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

const opened: Fyo[] = [];
async function company(
  input: Record<string, unknown>,
  gated = false
): Promise<Fyo> {
  const fyo = getTestFyo(gated ? { postingGate: approvalsPostingGate } : {});
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty TNHH Mẫu Số Đầu Năm',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const M = (n: number) => `${(n * 1000000).toFixed(2)}`;

/** Lines: an account code (or, on a chart without codes, its name). */
async function journal(
  fyo: Fyo,
  date: string,
  lines: [string, number, string?][],
  entryType = 'Journal Entry'
) {
  const accounts = [];
  for (const [code, v, party] of lines) {
    const row = /^\d/.test(code)
      ? await getAccountByCode(fyo, code)
      : { name: code };
    if (!row) throw new Error(`no account ${code}`);
    accounts.push({
      account: row.name,
      debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
      ...(party ? { party } : {}),
    });
  }
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(date),
    userRemark: `synthetic ${entryType} ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je;
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const line = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code);
const both = (out: Any, codes: string[]) =>
  codes.map((c) => [
    c,
    line(out, c)?.amounts.opening,
    line(out, c)?.amounts.current,
  ]);
const cur = (out: Any, codes: string[]) =>
  codes.map((c) => [c, line(out, c)?.amounts.current]);
const checks = (out: Any) =>
  out.checks.map((c: Any) => [
    c.id,
    c.byColumn.map((b: Any) => [b.column, b.ties]),
  ]);
const END = { asOf: '2026-12-31' };
const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };

let A: Fyo, B: Fyo, C: Fyo, D: Fyo, E: Fyo;
const who = { agentId: 'opening-col-agent', reason: 'opening column test' };
let seq = 0;
const k = (label: string) => `opening-col-${label}-${++seq}`;
const CUSTOMER = 'Khách hàng Mẫu ĐN (synthetic)';
const SUPPLIER = 'Nhà cung cấp Mẫu ĐN (synthetic)';

test('setup: A opened from TT200 through the gate; B–E posted directly', async (t) => {
  A = await company({ organizationType: 'tt99' }, true);
  for (const [name, role] of [
    [CUSTOMER, 'Customer'],
    [SUPPLIER, 'Supplier'],
  ])
    await read(A, 'create_party', {
      idempotencyKey: k('party'),
      ...who,
      name,
      role,
    });
  // TT200 at 2025-12-31, 590 each side; 4212 20 is last year's profit.
  const draft = await read(A, 'create_draft_opening_from_tt200', {
    idempotencyKey: k('open'),
    ...who,
    date: '2026-01-01',
    balances: [
      { account: '1111', debit: '50000000' },
      { account: '1121', debit: '300000000' },
      { account: '131', debit: '120000000', party: CUSTOMER },
      { account: '1388', debit: '80000000' },
      { account: '2413', debit: '40000000' },
      { account: '331', credit: '90000000', party: SUPPLIER },
      { account: '3388', credit: '60000000' },
      { account: '4111', credit: '300000000' },
      { account: '441', credit: '50000000' },
      { account: '412', credit: '10000000' },
      { account: '4211', credit: '60000000' },
      { account: '4212', credit: '20000000' },
    ],
    answers: {
      bccCapital: [{ from: '1388', amount: '30000000' }],
      upgradeWork: '25000000',
      dividendsPayable: [{ from: '3388', amount: '20000000' }],
      currencyChange412: '4000000',
    },
    accountMap: [{ from: '4111', to: '41111' }],
  });
  const req = await read(A, 'request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name: draft.document }],
  });
  await decideBatch(
    A,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await read(A, 'submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.equal(out.posted, 1, 'A: the TT200 opening approved and posted');

  B = await company({});
  await journal(
    B,
    '2026-01-01',
    [
      ['1111', 20],
      ['1121', 180],
      ['4111', -200],
    ],
    'Opening Entry'
  );
  await journal(B, '2026-01-01', [
    ['6422', 5],
    ['1111', -5],
  ]);
  C = await company({});
  await journal(C, '2025-06-01', [
    ['1121', 100],
    ['4111', -100],
  ]);
  await journal(
    C,
    '2026-01-01',
    [
      ['1111', 10],
      ['4111', -10],
    ],
    'Opening Entry'
  );
  D = await company({});
  await journal(D, '2026-01-01', [
    ['1121', 50],
    ['4111', -50],
  ]);
  E = await company({});
  await journal(
    E,
    '2026-04-01',
    [
      ['1121', 70],
      ['4111', -70],
    ],
    'Opening Entry'
  );
  t.end();
});

test('A, tt99: B01-DN Số đầu năm is the TT200 opening; 420b 0 (4212 moved to 4211)', async (t) => {
  const r = await read(A, 'get_statutory_form', {
    form: 'VN-B01-DN',
    ...END,
  });
  t.deepEqual(
    both(r, [
      '110',
      '111',
      '131',
      '135',
      '130',
      '100',
      '252',
      '263',
      '200',
      '280',
      '311',
      '313',
      '320',
      '300',
      '411a',
      '414',
      '416',
      '420a',
      '420b',
      '400',
      '440',
    ]),
    [
      ['110', M(350), M(350)],
      ['111', M(350), M(350)],
      ['131', M(120), M(120)],
      ['135', M(50), M(50)],
      ['130', M(170), M(170)],
      ['100', M(520), M(520)],
      ['252', M(40), M(40)],
      ['263', M(30), M(30)],
      ['200', M(70), M(70)],
      ['280', M(590), M(590)],
      ['311', M(90), M(90)],
      ['313', M(20), M(20)],
      ['320', M(40), M(40)],
      ['300', M(150), M(150)],
      ['411a', M(300), M(300)],
      ['414', M(50), M(50)],
      ['416', M(6), M(6)],
      ['420a', M(84), M(84)],
      ['420b', M(0), M(0)],
      ['400', M(440), M(440)],
      ['440', M(590), M(590)],
    ],
    'opening = current: the opening entry is the books; 420a 84 (4211 60 + 4212 20 + 412 4), 420b 0'
  );
  t.deepEqual(
    checks(r),
    [
      [
        'assets-equal-sources',
        [
          ['current', true],
          ['opening', true],
        ],
      ],
    ],
    '280 = 440 in both columns'
  );
  const cf = await read(A, 'get_statutory_form', {
    form: 'VN-B03-DN',
    ...YEAR,
  });
  t.deepEqual(
    cur(cf, ['50', '60', '70', 'K60', 'K110']),
    [
      ['50', M(0)],
      ['60', M(350)],
      ['70', M(350)],
      ['K60', M(350)],
      ['K110', M(350)],
    ],
    'B03-DN: 60 = 350, from the opening entry, as B01-DN opening 110'
  );
  t.deepEqual(
    cf.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['net-cash-equals-cash-flow', true],
      ['closing-cash-equals-b01', true],
      ['opening-cash-equals-b01', true],
    ],
    'its three checks hold, 60 = B01-DN opening 110 among them'
  );
  t.end();
});

test('B, TT133: the day-one Opening Entry is the opening, the ordinary entry that day is not', async (t) => {
  const r = await read(B, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.deepEqual(
    both(r, ['110', '200', '500']),
    [
      ['110', M(200), M(195)],
      ['200', M(200), M(195)],
      ['500', M(200), M(195)],
    ],
    'opening 200 (the Opening Entry); current 195 (the day-one expense is the year’s)'
  );
  t.ok(
    r.checks[0].byColumn.every((b: Any) => b.ties),
    '200 = 500 in both columns'
  );
  const b01b = await read(B, 'get_statutory_form', {
    form: 'VN-B01b-DNN',
    ...END,
  });
  t.equal(
    line(b01b, '300').amounts.opening,
    M(200),
    'B01b-DNN reads the same opening (300 = 200)'
  );
  const cf = await read(B, 'get_statutory_form', {
    form: 'VN-B03-DNN',
    ...YEAR,
  });
  t.deepEqual(
    cur(cf, ['50', '60', '70', 'K60']),
    [
      ['50', M(-5)],
      ['60', M(200)],
      ['70', M(195)],
      ['K60', M(200)],
    ],
    'B03-DNN: 60 200 = B01a opening 110; 50 the day-one expense'
  );
  t.deepEqual(
    cf.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['net-cash-equals-cash-flow', true],
      ['closing-cash-equals-b01a', true],
      ['opening-cash-equals-b01a', true],
    ],
    'its checks hold'
  );
  t.end();
});

test('C, TT133: an Opening Entry after earlier rows is a movement (#85, lead r112)', async (t) => {
  const r = await read(C, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.deepEqual(
    both(r, ['110', '500']),
    [
      ['110', M(100), M(110)],
      ['500', M(100), M(110)],
    ],
    'opening 100 (2025), not 110: the 2026 Opening Entry is the year’s'
  );
  const cf = await read(C, 'get_statutory_form', {
    form: 'VN-B03-DNN',
    ...YEAR,
  });
  t.deepEqual(
    cur(cf, ['60', 'K60', '70']),
    [
      ['60', M(100)],
      ['K60', M(100)],
      ['70', M(110)],
    ],
    'B03-DNN 60 = K60 = 100'
  );
  t.ok(
    cf.checks.every((c: Any) => c.ties),
    'every check holds'
  );
  t.end();
});

test('D, TT133: an ordinary entry on day one is not the opening', async (t) => {
  const r = await read(D, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.deepEqual(
    both(r, ['110', '500']),
    [
      ['110', M(0), M(50)],
      ['500', M(0), M(50)],
    ],
    'opening 0, current 50'
  );
  const cf = await read(D, 'get_statutory_form', {
    form: 'VN-B03-DNN',
    ...YEAR,
  });
  t.deepEqual(
    cur(cf, ['60', 'K60', '70']),
    [
      ['60', M(0)],
      ['K60', M(0)],
      ['70', M(50)],
    ],
    'B03-DNN 60 = K60 = 0'
  );
  t.ok(
    cf.checks.every((c: Any) => c.ties),
    'every check holds'
  );
  t.end();
});

test('E, TT133: books that start mid-year: B01a has no opening; B03-DNN 60 counts it, and the check says so', async (t) => {
  const r = await read(E, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.deepEqual(
    both(r, ['110']),
    [['110', M(0), M(70)]],
    'B01a opening 0 (nothing before the year)'
  );
  const cf = await read(E, 'get_statutory_form', {
    form: 'VN-B03-DNN',
    ...YEAR,
  });
  t.deepEqual(
    cur(cf, ['60', 'K60', '70']),
    [
      ['60', M(70)],
      ['K60', M(0)],
      ['70', M(70)],
    ],
    "B03-DNN 60 = 70 (#28's opening balances brought in); K60 = B01a opening 110 = 0"
  );
  const opening = cf.checks.find(
    (c: Any) => c.id === 'opening-cash-equals-b01a'
  );
  t.deepEqual(
    [opening.ties, opening.difference],
    [false, M(70)],
    'the check does not tie, by 70: the year does not start where the books do'
  );
  // core2 r125 (lead's answer (a) to r124's question 1): it says why.
  t.deepEqual(
    opening.byColumn.map((b: Any) => [b.column, b.note?.en, b.note?.local]),
    [
      [
        'current',
        "The books start on 2026-04-01, after the year's start: 60 can't be compared with B01a-DNN's beginning of year.",
        'Sổ sách bắt đầu ngày 2026-04-01, sau ngày đầu năm: không so sánh được mã số 60 với số đầu năm của B01a-DNN.',
      ],
      ['comparative', undefined, undefined],
    ],
    'the check says the books start on 2026-04-01, after the year, in both languages; 2025 (before the books) has no note'
  );
  t.end();
});

test('r125: the note only in a column whose period the books start inside, after its first day', async (t) => {
  const notes = async (fyo: Fyo) =>
    (
      await read(fyo, 'get_statutory_form', { form: 'VN-B03-DNN', ...YEAR })
    ).checks
      .find((c: Any) => c.id === 'opening-cash-equals-b01a')
      .byColumn.map((b: Any) => [b.column, b.note?.en ?? null]);
  t.deepEqual(
    await notes(B),
    [
      ['current', null],
      ['comparative', null],
    ],
    'B (books start on 2026-01-01, the year’s first day): no note'
  );
  t.deepEqual(
    await notes(C),
    [
      ['current', null],
      [
        'comparative',
        "The books start on 2025-06-01, after the year's start: 60 can't be compared with B01a-DNN's beginning of year.",
      ],
    ],
    'C (books start 2025-06-01): none for 2026; 2025 is noted'
  );
  t.end();
});

test('r125 (verifier-2 r124 S3 1): an entry posted then cancelled before the day-one opening does not start the books', async (t) => {
  const F = await company({});
  const early = await journal(F, '2025-12-15', [
    ['1121', 9],
    ['4111', -9],
  ]);
  await early.cancel();
  await journal(
    F,
    '2026-01-01',
    [
      ['1111', 20],
      ['4111', -20],
    ],
    'Opening Entry'
  );
  const r = await read(F, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.deepEqual(
    both(r, ['110', '500']),
    [
      ['110', M(20), M(20)],
      ['500', M(20), M(20)],
    ],
    'opening 20: the cancelled 2025 entry is reverted, so the Opening Entry still starts the books'
  );
  t.end();
});

test('r125 (verifier-2 r124 S4 1): two customers on opposite sides of 131 in the opening stay apart', async (t) => {
  const G = await company({});
  for (const name of ['KH Mẫu P1 (synthetic)', 'KH Mẫu P2 (synthetic)'])
    await G.doc
      .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
      .sync();
  await journal(
    G,
    '2026-01-01',
    [
      ['131', 30, 'KH Mẫu P1 (synthetic)'],
      ['131', -10, 'KH Mẫu P2 (synthetic)'],
      ['4111', -20],
    ],
    'Opening Entry'
  );
  const r = await read(G, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    ...END,
  });
  t.deepEqual(
    both(r, ['131', '312', '200', '500']),
    [
      ['131', M(30), M(30)],
      ['312', M(10), M(10)],
      ['200', M(30), M(30)],
      ['500', M(30), M(30)],
    ],
    'opening: P1 owes 30 (131), P2 paid 10 ahead (312), not netted to 20'
  );
  // core2 r126 (verifier-2 r125 S3 1, mutant Z1): the books move the
  // opening by party: S12-DNN opens each customer on its own side.
  const s12 = await read(G, 'get_accounting_book', {
    book: 'VN-S12-DNN',
    ...YEAR,
    account: '131',
  });
  t.deepEqual(
    [
      s12.sections.map((x: Any) => [
        x.party,
        x.opening,
        x.debit,
        x.credit,
        x.closing,
        x.rows.filter((row: Any) => row.kind === 'entry').length,
      ]),
      s12.checks.map((c: Any) => [c.id, c.ties]),
    ],
    [
      [
        ['KH Mẫu P1 (synthetic)', M(30), M(0), M(0), M(30), 0],
        ['KH Mẫu P2 (synthetic)', M(-10), M(0), M(0), M(-10), 0],
      ],
      [['sections-equal-trial-balance', true]],
    ],
    'S12-DNN: P1 opens at 30 Nợ, P2 at 10 Có, no row; each ties to the trial balance by party'
  );
  t.end();
});

test('r125 (verifier-2 r124 S4 2): India, Schedule III: an opening on 1 April that starts the books; one after earlier rows is a movement', async (t) => {
  const india = (name: string) =>
    company({
      country: 'India',
      companyName: name,
      bankName: 'Bank',
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
    });
  const I1 = await india('Sch3 Opening One Pvt Ltd');
  await journal(
    I1,
    '2026-04-01',
    [
      ['Bank', 100],
      ['Shareholders Funds', -100],
    ],
    'Opening Entry'
  );
  const I2 = await india('Sch3 Opening Two Pvt Ltd');
  await journal(I2, '2026-03-15', [
    ['Bank', 40],
    ['Shareholders Funds', -40],
  ]);
  await journal(
    I2,
    '2026-04-01',
    [
      ['Bank', 10],
      ['Shareholders Funds', -10],
    ],
    'Opening Entry'
  );
  const at = { asOf: '2027-03-31' };
  const r1 = await read(I1, 'get_statutory_form', {
    form: 'IN-SCH3-BS',
    ...at,
  });
  const r2 = await read(I2, 'get_statutory_form', {
    form: 'IN-SCH3-BS',
    ...at,
  });
  t.deepEqual(
    [both(r1, ['I.1.a', 'II.2.d']), both(r2, ['I.1.a', 'II.2.d'])],
    [
      [
        ['I.1.a', M(100), M(100)],
        ['II.2.d', M(100), M(100)],
      ],
      [
        ['I.1.a', M(40), M(50)],
        ['II.2.d', M(40), M(50)],
      ],
    ],
    'I1: the 1 April opening is the previous period’s figures; I2: only the March row is, the opening entry is the year’s'
  );
  t.end();
});

/* core2 r125 item 2 (agreed with core-dev): F01-DNN and the books follow B01. */
const f01 = (fyo: Fyo, span = YEAR) =>
  read(fyo, 'get_statutory_form', { form: 'VN-F01-DNN', ...span });
const f01Row = (out: Any, code: string) => {
  const a = out.lines.find((l: Any) => l.code === code)?.amounts;
  return a
    ? [
        code,
        a.openingDebit,
        a.openingCredit,
        a.periodDebit,
        a.periodCredit,
        a.closingDebit,
        a.closingCredit,
      ]
    : [code];
};
const book = (fyo: Fyo, id: string, args: Record<string, unknown>) =>
  read(fyo, 'get_accounting_book', { book: id, ...args });
const section = (b: Any, code: string) =>
  b.sections.find((s: Any) => s.account?.code === code);

test('r125: F01-DNN, B: the day-one Opening Entry is its Số dư đầu năm; the ordinary entry is the year’s', async (t) => {
  const f = await f01(B);
  t.deepEqual(
    ['111', '112', '411', '642', 'TC'].map((c) => f01Row(f, c)),
    [
      ['111', M(20), M(0), M(0), M(5), M(15), M(0)],
      ['112', M(180), M(0), M(0), M(0), M(180), M(0)],
      ['411', M(0), M(200), M(0), M(0), M(0), M(200)],
      ['642', M(0), M(0), M(5), M(0), M(5), M(0)],
      ['TC', M(200), M(200), M(5), M(5), M(200), M(200)],
    ],
    'opening 200 (as B01a), the year 5, closing unchanged'
  );
  t.ok(
    f.checks.every((c: Any) => c.ties),
    'its checks tie'
  );
  const tb = await read(B, 'get_trial_balance_tt133', YEAR);
  const r111 = tb.rows.find((r: Any) => r.accountNumber === '111');
  t.deepEqual(
    [
      Number(r111?.openingDebit),
      Number(r111?.periodDebit),
      Number(r111?.periodCredit),
      Number(r111?.closingDebit),
    ],
    [20000000, 0, 5000000, 15000000],
    'core2 r127: get_trial_balance_tt133 follows B01 too: the opening entry is its opening, the day-one expense the year’s'
  );
  t.end();
});

test('r125: F01-DNN, C and E: an Opening Entry that does not start the books, or not on the period’s first day, is a movement', async (t) => {
  t.deepEqual(
    [f01Row(await f01(C), '111'), f01Row(await f01(C), '112')],
    [
      ['111', M(0), M(0), M(10), M(0), M(10), M(0)],
      ['112', M(100), M(0), M(0), M(0), M(100), M(0)],
    ],
    'C: 100 from 2025; the 2026 Opening Entry (10) is the year’s'
  );
  t.deepEqual(
    f01Row(await f01(E), '112'),
    ['112', M(0), M(0), M(70), M(0), M(70), M(0)],
    'E, the year: the books start 2026-04-01, after the year’s first day: a movement'
  );
  t.deepEqual(
    f01Row(
      await f01(E, { fromDate: '2026-04-01', toDate: '2026-12-31' }),
      '112'
    ),
    ['112', M(70), M(0), M(0), M(0), M(70), M(0)],
    'E, from 2026-04-01: the period starts where the books do: the opening'
  );
  t.end();
});

test('r125: the books, B: S03b-DNN’s Số dư đầu năm and S03a-DNN leave the opening entry out of the year', async (t) => {
  const s03b = await book(B, 'VN-S03b-DNN', YEAR);
  const s111 = section(s03b, '111');
  const kinds = (s: Any, kind: string) =>
    s.rows
      .filter((r: Any) => r.kind === kind)
      .map((r: Any) => [r.cells.debit, r.cells.credit]);
  t.deepEqual(
    [s111.opening, s111.debit, s111.credit, s111.closing],
    [M(20), M(0), M(5), M(15)],
    '111: opening 20, the year 0 | 5, closing 15'
  );
  t.deepEqual(
    [
      s111.rows.filter((r: Any) => r.kind === 'entry').length,
      kinds(s111, 'opening'),
      kinds(s111, 'quarterToDate'),
    ],
    [1, [[M(20), '']], [[M(0), M(5)]]],
    'one row (the ordinary entry); Số dư đầu năm 20 in Nợ; the quarter to date leaves the opening out'
  );
  const s411 = section(s03b, '411');
  t.deepEqual(
    [
      s411.opening,
      s411.debit,
      s411.credit,
      s411.rows.filter((r: Any) => r.kind === 'entry').length,
    ],
    [M(-200), M(0), M(0), 0],
    '411: opening 200 in Có, no row'
  );
  t.deepEqual(
    s03b.checks.map((c: Any) => [c.id, c.ties]),
    [['sections-equal-trial-balance', true]],
    'every section ties to the trial balance (read the same way)'
  );
  const s03a = await book(B, 'VN-S03a-DNN', YEAR);
  t.deepEqual(
    [
      s03a.sections[0].rows.filter((r: Any) => r.kind === 'entry').length,
      s03a.totals,
      s03a.checks.map((c: Any) => c.ties),
    ],
    [2, { debit: M(5), credit: M(5) }, [true]],
    'S03a-DNN: the ordinary entry’s two rows only; 5 = 5 = the trial balance’s movements'
  );
  const s04 = await book(B, 'VN-S04a-DNN', YEAR);
  t.deepEqual(
    [
      s04.sections[0].opening,
      s04.sections[0].closing,
      s04.checks.map((c: Any) => c.ties),
    ],
    [M(20), M(15), [true]],
    'S04a-DNN: cash on hand opens at 20, closes at 15'
  );
  t.end();
});

test('r125: the books, C: an Opening Entry after earlier rows stays a row of the year', async (t) => {
  const s03b = await book(C, 'VN-S03b-DNN', YEAR);
  const s111 = section(s03b, '111');
  const s112 = section(s03b, '112');
  t.deepEqual(
    [
      [s111.opening, s111.debit, s111.closing],
      [s112.opening, s112.debit, s112.closing],
      s03b.checks[0].ties,
    ],
    [[M(0), M(10), M(10)], [M(100), M(0), M(100)], true],
    '111: the Opening Entry’s 10 is a row of the year; 112: 100 from 2025'
  );
  t.end();
});

test('r127: B09’s movement tables follow B01: the day-one Opening Entry is the opening column, not an increase', async (t) => {
  const v13 = await read(B, 'get_statutory_form', {
    form: 'VN-B09-DNN-V13',
    ...YEAR,
  });
  t.deepEqual(
    line(v13, '1').amounts,
    {
      periodOpening: M(200),
      increase: M(0),
      decrease: M(0),
      periodClosing: M(200),
    },
    'B, TT133 V.13: capital 200 opens the year (as B01a’s opening), no increase'
  );
  const c13 = await read(C, 'get_statutory_form', {
    form: 'VN-B09-DNN-V13',
    ...YEAR,
  });
  t.deepEqual(
    line(c13, '1').amounts,
    {
      periodOpening: M(100),
      increase: M(10),
      decrease: M(0),
      periodClosing: M(110),
    },
    'C: an Opening Entry after earlier rows stays an increase'
  );
  const v27 = await read(A, 'get_statutory_form', {
    form: 'VN-B09-DN-V27',
    ...YEAR,
  });
  t.deepEqual(
    [
      line(v27, '1').amounts.periodOpening,
      line(v27, '1').amounts.increase,
      line(v27, '1').amounts.periodClosing,
    ],
    [M(300), M(0), M(300)],
    'A, tt99 V.27: the TT200 opening is the opening column (300), as B01-DN’s'
  );
  t.end();
});

test('r127 item 2 (bookkeeper, v0.4.8): an Opening Entry carrying 3334 is no CIT paid; B03 reads no opening as cash', async (t) => {
  // Each company's only entry: a day-one Opening Entry that starts the
  // books, with CIT payable (3334) among its balances, and no tax posted
  // or paid in the year.
  const G = await company({});
  await journal(
    G,
    '2026-01-01',
    [
      ['1111', 100],
      ['1561', 30],
      ['3334', -10],
      ['4111', -120],
    ],
    'Opening Entry'
  );
  const H = await company({ organizationType: 'tt99' });
  await journal(
    H,
    '2026-01-01',
    [
      ['1111', 100],
      ['1561', 30],
      ['3334', -10],
      ['41111', -120],
    ],
    'Opening Entry'
  );
  const nonZero = (f: Any) =>
    f.lines
      .filter((l: Any) => !l.checkOnly && Number(l.amounts.current) !== 0)
      .map((l: Any) => [l.code, l.amounts.current]);
  const g = await read(G, 'get_statutory_form', {
    form: 'VN-B03-DNN',
    ...YEAR,
  });
  t.deepEqual(
    [nonZero(g), checks(g)],
    [
      [
        ['60', M(100)],
        ['70', M(100)],
      ],
      [
        'net-cash-equals-cash-flow',
        'closing-cash-equals-b01a',
        'opening-cash-equals-b01a',
      ].map((id) => [
        id,
        [
          ['current', true],
          ['comparative', true],
        ],
      ]),
    ],
    'G, TT133 B03-DNN: 16 (CIT paid) 0, only 60 and 70 (the opening cash); 50 = K50, 70 = K110'
  );
  const h = await read(H, 'get_statutory_form', {
    form: 'VN-B03-DN',
    ...YEAR,
  });
  t.deepEqual(
    [nonZero(h), h.checks.every((c: Any) => c.ties)],
    [
      [
        ['60', M(100)],
        ['70', M(100)],
      ],
      true,
    ],
    'H, tt99 B03-DN: the same; its checks tie'
  );
  const b02 = await read(G, 'get_statutory_form', {
    form: 'VN-B02-DNN',
    ...YEAR,
  });
  t.deepEqual(nonZero(b02), [], 'G: B02-DNN has nothing in the year');
  t.end();
});

test('116-3 (verifier-2 r127 S3 1): books that start mid-year inside the span: B03 reads the opening entry as brought in (60), not as profit (01) too', async (t) => {
  // The books start on 2026-07-01 with an Opening Entry that carries the
  // first half's profit against cash (100 = 300 − 200); then a cash sale
  // of 50 in August. Read over the whole year, which starts before them.
  const K = await company({});
  await journal(
    K,
    '2026-07-01',
    [
      ['1111', 100],
      ['632', 200],
      ['5111', -300],
    ],
    'Opening Entry'
  );
  await journal(K, '2026-08-10', [
    ['1111', 50],
    ['5111', -50],
  ]);
  const L2 = await company({ organizationType: 'tt99' });
  await journal(
    L2,
    '2026-07-01',
    [
      ['1111', 100],
      ['632', 200],
      ['5111', -300],
    ],
    'Opening Entry'
  );
  await journal(L2, '2026-08-10', [
    ['1111', 50],
    ['5111', -50],
  ]);
  const nonZero = (f: Any) =>
    f.lines
      .filter((l: Any) => !l.checkOnly && Number(l.amounts.current) !== 0)
      .map((l: Any) => [l.code, l.amounts.current]);
  const k = await read(K, 'get_statutory_form', {
    form: 'VN-B03-DNN',
    ...YEAR,
  });
  t.deepEqual(
    [
      nonZero(k),
      k.checks.map((c: Any) => [
        c.id,
        c.ties,
        c.byColumn.find((x: Any) => x.column === 'current').note?.en ?? null,
      ]),
    ],
    [
      [
        ['01', M(50)],
        ['20', M(50)],
        ['50', M(50)],
        ['60', M(100)],
        ['70', M(150)],
      ],
      [
        ['net-cash-equals-cash-flow', true, null],
        ['closing-cash-equals-b01a', true, null],
        // core2 r125 (the lead's ruling): compared, and says why it can't tie.
        [
          'opening-cash-equals-b01a',
          false,
          "The books start on 2026-07-01, after the year's start: 60 can't be compared with B01a-DNN's beginning of year.",
        ],
      ],
    ],
    "K, TT133 B03-DNN over the year: 01 is August's 50 only; 60 brings the opening's 100 in once; 70 = 150 = the cash"
  );
  const l2 = await read(L2, 'get_statutory_form', {
    form: 'VN-B03-DN',
    ...YEAR,
  });
  t.deepEqual(
    [
      ['01', '60', '70'].map(
        (c) => l2.lines.find((l: Any) => l.code === c)?.amounts.current
      ),
      l2.checks
        .filter((c: Any) => !c.id.startsWith('opening-cash-'))
        .every((c: Any) => c.ties),
    ],
    [[M(50), M(100), M(150)], true],
    'L2, tt99 B03-DN: the same'
  );
  const b02 = await read(K, 'get_statutory_form', {
    form: 'VN-B02-DNN',
    ...YEAR,
  });
  t.equal(
    b02.lines.find((l: Any) => l.code === '10')?.amounts.current,
    M(350),
    "K, B02-DNN over the year keeps the opening's revenue (verifier-2 r127: a span starting before the books reads the year's revenue)"
  );
  t.end();
});

/*
 * core2 r132 item 1 (bookkeeper, v0.4.9 check item 1): Reports → Trial
 * balance and get_trial_balance follow B01, F01 and the TT133 trial
 * balance: an Opening Entry that starts the books on the period's first
 * day is the opening, not the period's; any other row is the period's.
 */
const tbRow = (tb: Any, name: string, party?: string | null) =>
  tb.accounts.find(
    (a: Any) =>
      (a.accountNumber === name || a.account === name) &&
      (party === undefined || a.party === party)
  );
const tbCols = (r: Any) =>
  r
    ? [
        r.openingDebit,
        r.openingCredit,
        r.debit,
        r.credit,
        r.closingDebit,
        r.closingCredit,
      ]
    : null;
const tbTotals = (tb: Any) => [
  tb.totals.openingDebit,
  tb.totals.openingCredit,
  tb.totals.debit,
  tb.totals.credit,
  tb.balanced,
];

test('r132 item 1: get_trial_balance, B: the day-one Opening Entry is the opening; the day-one expense the year’s', async (t) => {
  const tb = await read(B, 'get_trial_balance', YEAR);
  t.deepEqual(
    [tbCols(tbRow(tb, '1111')), tbCols(tbRow(tb, '4111'))],
    [
      [M(20), M(0), M(0), M(5), M(15), M(0)],
      [M(0), M(200), M(0), M(0), M(0), M(200)],
    ],
    '1111 opens at 20 and pays 5 in the year; 4111 opens at 200 Có'
  );
  t.deepEqual(
    tbTotals(tb),
    [M(200), M(200), M(5), M(5), true],
    'opening 200 = 200, the year 5 = 5, balanced (as F01)'
  );
  const tt133 = await read(B, 'get_trial_balance_tt133', YEAR);
  const r111 = tt133.rows.find((r: Any) => r.accountNumber === '111');
  t.equal(
    Number(tbRow(tb, '1111').openingDebit),
    Number(r111.openingDebit),
    'the same opening as the TT133 trial balance'
  );
  // Over a period starting on another day, the entry is in the opening as
  // before (it is before the period).
  const feb = await read(B, 'get_trial_balance', {
    fromDate: '2026-02-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    tbCols(tbRow(feb, '1111')),
    [M(15), M(0), M(0), M(0), M(15), M(0)],
    'from 02-01: 1111 opens at 15'
  );
  // Asked for the old reading.
  const asPosted = await read(B, 'get_trial_balance', {
    ...YEAR,
    bookStartOpening: false,
  });
  t.deepEqual(
    tbCols(tbRow(asPosted, '1111')),
    [M(0), M(0), M(20), M(5), M(15), M(0)],
    'bookStartOpening: false: the Opening Entry is the period’s, as posted'
  );
  t.end();
});

test('r132 item 1: get_trial_balance, C and E: an Opening Entry after earlier rows, or not on the period’s first day, is the period’s', async (t) => {
  const c = await read(C, 'get_trial_balance', YEAR);
  t.deepEqual(
    [tbCols(tbRow(c, '1111')), tbCols(tbRow(c, '1121'))],
    [
      [M(0), M(0), M(10), M(0), M(10), M(0)],
      [M(100), M(0), M(0), M(0), M(100), M(0)],
    ],
    'C: 100 from 2025 is the opening; the 2026 Opening Entry (10) is the year’s'
  );
  const e = await read(E, 'get_trial_balance', YEAR);
  t.deepEqual(
    tbCols(tbRow(e, '1121')),
    [M(0), M(0), M(70), M(0), M(70), M(0)],
    'E over the year: the 04-01 opening is inside the period, the year’s'
  );
  const fromStart = await read(E, 'get_trial_balance', {
    fromDate: '2026-04-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    tbCols(tbRow(fromStart, '1121')),
    [M(70), M(0), M(0), M(0), M(70), M(0)],
    'E from 04-01, the day its books start: the opening'
  );
  t.end();
});

test('r132 item 1: get_trial_balance byParty: two customers on opposite sides of 131 open apart', async (t) => {
  const G = await company({});
  for (const name of ['KH Mẫu Q1 (synthetic)', 'KH Mẫu Q2 (synthetic)'])
    await G.doc
      .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
      .sync();
  await journal(
    G,
    '2026-01-01',
    [
      ['131', 30, 'KH Mẫu Q1 (synthetic)'],
      ['131', -10, 'KH Mẫu Q2 (synthetic)'],
      ['4111', -20],
    ],
    'Opening Entry'
  );
  const tb = await read(G, 'get_trial_balance', { ...YEAR, byParty: true });
  t.deepEqual(
    [
      tbCols(tbRow(tb, '131', 'KH Mẫu Q1 (synthetic)')),
      tbCols(tbRow(tb, '131', 'KH Mẫu Q2 (synthetic)')),
    ],
    [
      [M(30), M(0), M(0), M(0), M(30), M(0)],
      [M(0), M(10), M(0), M(0), M(0), M(10)],
    ],
    'Q1 opens at 30 Nợ, Q2 at 10 Có, nothing in the year'
  );
  t.deepEqual(
    tbTotals(tb),
    [M(30), M(30), M(0), M(0), true],
    'balanced, by party'
  );
  t.end();
});

test('r132 item 1: get_trial_balance, India: a 1 April opening that starts the books is the opening; one after earlier rows is the year’s', async (t) => {
  const india = (name: string) =>
    company({
      country: 'India',
      companyName: name,
      bankName: 'Bank',
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
    });
  const I1 = await india('TB Opening One Pvt Ltd');
  await journal(
    I1,
    '2026-04-01',
    [
      ['Bank', 100],
      ['Shareholders Funds', -100],
    ],
    'Opening Entry'
  );
  const I2 = await india('TB Opening Two Pvt Ltd');
  await journal(I2, '2026-03-15', [
    ['Bank', 40],
    ['Shareholders Funds', -40],
  ]);
  await journal(
    I2,
    '2026-04-01',
    [
      ['Bank', 10],
      ['Shareholders Funds', -10],
    ],
    'Opening Entry'
  );
  const span = { fromDate: '2026-04-01', toDate: '2027-03-31' };
  const t1 = await read(I1, 'get_trial_balance', span);
  const t2 = await read(I2, 'get_trial_balance', span);
  t.deepEqual(
    [tbCols(tbRow(t1, 'Bank')), tbCols(tbRow(t2, 'Bank'))],
    [
      [M(100), M(0), M(0), M(0), M(100), M(0)],
      [M(40), M(0), M(10), M(0), M(50), M(0)],
    ],
    'I1: opens at 100 (as Schedule III); I2: 40 from March opens, the opening entry’s 10 is the year’s'
  );
  t.end();
});

/*
 * core2 r132b item 1 (Product/UX r132 S3-1): the ledger a trial balance row
 * links to opens by the same rule: an Opening Entry that starts the books
 * on `from` is its opening (and named), not a row of the period.
 */
async function getView(fyo: Fyo, route: string, query: Record<string, string>) {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload;
}
const ledgerOf = async (fyo: Fyo, code: string, from: string, to: string) =>
  (
    await getView(fyo, 'ledger', {
      account: code.match(/^\d/)
        ? (await getAccountByCode(fyo, code))!.name
        : code,
      from,
      to,
    })
  ).ledger;
const ledgerCols = (l: Any) => [
  l.openingBalance,
  l.totals.debit,
  l.totals.credit,
  l.closingBalance,
  l.count,
];
const openingNames = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name'],
      filters: { entryType: 'Opening Entry' },
    })) as { name: string }[]
  ).map((r) => r.name);

test('r132b item 1: B, the ledger opens as the trial balance row it is linked from', async (t) => {
  const tb = (
    await getView(B, 'trial-balance', { from: '2026-01-01', to: '2026-12-31' })
  ).trialBalance;
  const l = await ledgerOf(B, '1111', '2026-01-01', '2026-12-31');
  t.deepEqual(
    ledgerCols(l),
    [M(20), M(0), M(5), M(15), 1],
    '1111: opening 20 (the Opening Entry), the year 0 / 5, closing 15; one row, the day-one expense'
  );
  const row = tbRow(tb, '1111');
  t.deepEqual(
    [l.openingBalance, l.totals.debit, l.totals.credit],
    [row.openingDebit, row.debit, row.credit],
    'the same opening and period as the Trial balance row'
  );
  t.deepEqual(
    l.openingEntries,
    [{ name: (await openingNames(B))[0], date: '2026-01-01' }],
    'the opening names its Opening Entry'
  );
  t.ok(
    l.lines.every((x: Any) => !x.openingEntry),
    'no line is the Opening Entry'
  );
  const feb = await ledgerOf(B, '1111', '2026-02-01', '2026-12-31');
  t.deepEqual(
    [ledgerCols(feb), feb.openingEntries],
    [[M(15), M(0), M(0), M(15), 0], []],
    'from 02-01: opens at 15 as before, no entry named'
  );
  t.end();
});

test('r132b item 1: C, an Opening Entry after earlier rows is a line of the year, marked as one', async (t) => {
  const l = await ledgerOf(C, '1111', '2026-01-01', '2026-12-31');
  t.deepEqual(
    [ledgerCols(l), l.openingEntries],
    [[M(0), M(10), M(0), M(10), 1], []],
    '1111: opening 0, the Opening Entry’s 10 in the year'
  );
  t.deepEqual(
    l.lines.map((x: Any) => [x.referenceName, x.openingEntry]),
    [[(await openingNames(C))[0], true]],
    'its line says it is the Opening Entry'
  );
  t.end();
});

test('r132b item 1: India, the ledger opens on 1 April with the opening that starts the books', async (t) => {
  const I = await company({
    country: 'India',
    companyName: 'Ledger Opening Pvt Ltd',
    bankName: 'Bank',
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
  });
  await journal(
    I,
    '2026-04-01',
    [
      ['Bank', 100],
      ['Shareholders Funds', -100],
    ],
    'Opening Entry'
  );
  await journal(I, '2026-04-01', [
    ['Bank', -1],
    ['Shareholders Funds', 1],
  ]);
  const l = await ledgerOf(I, 'Bank', '2026-04-01', '2027-03-31');
  const tb = await read(I, 'get_trial_balance', {
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
  });
  t.deepEqual(
    [ledgerCols(l), tbCols(tbRow(tb, 'Bank'))],
    [
      [M(100), M(0), M(1), M(99), 1],
      [M(100), M(0), M(0), M(1), M(99), M(0)],
    ],
    'Bank: opens at 100 in both; the same day’s other entry (1) is the year’s'
  );
  t.end();
});

/**
 * core2 r133 item 1 (the lead's 12-10 decision): period close's preview
 * shows the trial balance as Trial balance does, the Opening Entry that
 * starts the books in the opening; what close computes doesn't move.
 */
test('r133 item 1: B, period close shows the opening and the year as Trial balance; its check is as posted', async (t) => {
  const check = await read(B, 'get_period_close_check', YEAR);
  const tb = await read(B, 'get_trial_balance', YEAR);
  const posted = await read(B, 'get_trial_balance', {
    ...YEAR,
    bookStartOpening: false,
  });
  t.deepEqual(
    check.trialBalance.totals,
    tb.totals,
    'its totals: opening 200 = 200, the year 5 = 5 (Trial balance’s)'
  );
  t.deepEqual(
    check.trialBalance.openingEntries,
    (await openingNames(B)).map((name) => ({ name, date: '2026-01-01' })),
    'the entry that starts the books, named with its day'
  );
  t.deepEqual(
    [check.trialBalance.balanced, posted.balanced, tbTotals(posted)],
    [true, true, [M(0), M(0), M(205), M(205), true]],
    'balanced read as posted, as before (the entry is the year’s there)'
  );
});

test('r133 item 1: C, no entry starts the books: the check’s trial balance as before, no openingEntries key', async (t) => {
  const check = await read(C, 'get_period_close_check', YEAR);
  const posted = await read(C, 'get_trial_balance', {
    ...YEAR,
    bookStartOpening: false,
  });
  t.deepEqual(
    check.trialBalance,
    { balanced: posted.balanced, totals: posted.totals },
    'balanced and totals as posted, keys as before'
  );
});

test('r133 item 1: B, the closing entries are byte-identical to the base’s (c5749ae8)', async (t) => {
  const out = await read(B, 'create_draft_closing_entries', {
    idempotencyKey: k('close'),
    ...who,
    toDate: YEAR.toDate,
  });
  // The answer as the base (lead-master c5749ae8, before this round) gave
  // it: every draft's lines, dates and contentHash.
  t.equal(
    JSON.stringify(out),
    JSON.stringify(BASE_CLOSING),
    'as the base drafted them'
  );
});
/** create_draft_closing_entries on B for 2026, recorded at c5749ae8. */
const BASE_CLOSING = {
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  pack: 'TT133',
  currency: 'VND',
  summaryAccount: '911 - Xác định kết quả kinh doanh',
  retainedEarningsAccount: '4212 - Lợi nhuận sau thuế chưa phân phối năm nay',
  profit: '-5000000.00',
  entries: [
    {
      purpose: 'expense',
      journalEntry: {
        schemaName: 'JournalEntry',
        name: 'JV-1003',
        status: 'Draft',
        submitted: false,
        cancelled: false,
        entryType: 'Closing Entry',
        date: '2026-12-31',
        referenceNumber: null,
        referenceDate: null,
        userRemark: 'Kết chuyển chi phí 2026-01-01..2026-12-31 sang 911',
        accounts: [
          {
            account: '6422 - Chi phí quản lý doanh nghiệp',
            debit: '0.00',
            credit: '5000000.00',
          },
          {
            account: '911 - Xác định kết quả kinh doanh',
            debit: '5000000.00',
            credit: '0.00',
          },
        ],
        contentHash:
          '21d7a5229c9d061635b9e47fdea8f0dc6ed9a85d35b9a0a0720bbdda4e0fe558',
        postedToLedger: false,
        ledgerEntries: [],
      },
    },
    {
      purpose: 'result',
      journalEntry: {
        schemaName: 'JournalEntry',
        name: 'JV-1004',
        status: 'Draft',
        submitted: false,
        cancelled: false,
        entryType: 'Closing Entry',
        date: '2026-12-31',
        referenceNumber: null,
        referenceDate: null,
        userRemark: 'Kết chuyển lỗ 2026-01-01..2026-12-31 từ 911 sang 4212',
        accounts: [
          {
            account: '911 - Xác định kết quả kinh doanh',
            debit: '0.00',
            credit: '5000000.00',
          },
          {
            account: '4212 - Lợi nhuận sau thuế chưa phân phối năm nay',
            debit: '5000000.00',
            credit: '0.00',
          },
        ],
        contentHash:
          '14f2e7dbc82896a76ba13a50060e31c94f00171568ce437624046dd67b244ab6',
        postedToLedger: false,
        ledgerEntries: [],
      },
    },
    {
      purpose: 'yearStart',
      journalEntry: {
        schemaName: 'JournalEntry',
        name: 'JV-1005',
        status: 'Draft',
        submitted: false,
        cancelled: false,
        entryType: 'Closing Entry',
        date: '2027-01-01',
        referenceNumber: null,
        referenceDate: null,
        userRemark:
          'Kết chuyển lỗ chưa phân phối từ 4212 sang 4211, đầu năm tài chính 2027-01-01',
        accounts: [
          {
            account: '4211 - Lợi nhuận sau thuế chưa phân phối năm trước',
            debit: '5000000.00',
            credit: '0.00',
          },
          {
            account: '4212 - Lợi nhuận sau thuế chưa phân phối năm nay',
            debit: '0.00',
            credit: '5000000.00',
          },
        ],
        contentHash:
          'cadcbb562978a3562229106b911623149c0012d402ba6fb623e751badcc9ddeb',
        postedToLedger: false,
        ledgerEntries: [],
      },
    },
  ],
  drafts: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-1003',
    },
    {
      schemaName: 'JournalEntry',
      name: 'JV-1004',
    },
    {
      schemaName: 'JournalEntry',
      name: 'JV-1005',
    },
  ],
  alreadyPosted: [],
  unclosedBefore: [],
  yearStart: {
    date: '2027-01-01',
    amount: '5000000.00',
    direction: 'loss',
    from: '4212 - Lợi nhuận sau thuế chưa phân phối năm nay',
    to: '4211 - Lợi nhuận sau thuế chưa phân phối năm trước',
  },
};

/**
 * core2 r134 item 0 (verifier-2 r133 S4): get_period_close_check byte for
 * byte for a US company whose books start with an Opening Entry (the case
 * testVnYearStart's 20889e51 hash doesn't cover), recorded at a5689b8b.
 */
test('r134 item 0: a US company whose books start with an Opening Entry: get_period_close_check byte for byte', async (t) => {
  const US = await company({
    country: 'United States',
    companyName: 'Opening Check Golden Inc',
    bankName: 'Bank',
  });
  await journal(
    US,
    '2026-01-01',
    [
      ['Cash', 100],
      ['Retained Earnings', -100],
    ],
    'Opening Entry'
  );
  await journal(US, '2026-03-10', [
    ['Cash', 5],
    ['Sales', -5],
  ]);
  const check = await read(US, 'get_period_close_check', YEAR);
  t.deepEqual(
    [
      check.trialBalance.balanced,
      check.trialBalance.totals.openingDebit,
      check.trialBalance.totals.debit,
      check.trialBalance.openingEntries.length,
    ],
    [true, '100000000.00', '5000000.00', 1],
    'the opening is the entry; the year is the sale'
  );
  // core2 r164 added yearEnd.fiscalYearStart; the rest as recorded.
  t.equal(check.yearEnd.fiscalYearStart, '2026-01-01', 'r164: fiscalYearStart');
  const { fiscalYearStart: _added, ...yearEndBefore } = check.yearEnd;
  // Issue 237 round 2 added the reminder: both entries were written outside
  // the tools (origin unknown) with nothing attached, so the manual-entry
  // rule reads them; `ready` is unchanged. The rest as recorded.
  t.deepEqual(
    check.openControlFindings,
    // One of the two is an Opening Entry, left out (the lead, 237 R2).
    { count: 1, rules: { UNSUPPORTED_MANUAL_JE: 1 } },
    'issue 237 r2: openControlFindings'
  );
  const { openControlFindings: _reminder, ...before } = check;
  t.equal(
    JSON.stringify({ ...before, yearEnd: yearEndBefore }),
    JSON.stringify(US_CLOSE_CHECK),
    'the whole answer, as recorded at a5689b8b'
  );
});
/** get_period_close_check on that company for 2026, recorded at a5689b8b. */
const US_CLOSE_CHECK = {
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  currency: 'USD',
  ready: true,
  drafts: {
    count: 0,
    documents: [],
  },
  openApprovals: {
    count: 0,
    approvals: [],
    batches: [],
  },
  unreconciledBankLines: {
    count: 0,
    lines: [],
  },
  trialBalance: {
    balanced: true,
    totals: {
      openingDebit: '100000000.00',
      openingCredit: '100000000.00',
      debit: '5000000.00',
      credit: '5000000.00',
      closingDebit: '105000000.00',
      closingCredit: '105000000.00',
    },
    openingEntries: [
      {
        name: 'JV-1001',
        date: '2026-01-01',
      },
    ],
  },
  lock: {
    lockDate: null,
    lastChange: null,
    periodLocked: false,
  },
  yearEnd: {
    fiscalYearEnd: '2026-12-31',
    closingEntries: [],
    closingDrafts: [],
    foreignInvoicesNotRevalued: [],
  },
};

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
