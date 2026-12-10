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

async function journal(
  fyo: Fyo,
  date: string,
  lines: [string, number][],
  entryType = 'Journal Entry'
) {
  const accounts = [];
  for (const [code, v] of lines) {
    const row = await getAccountByCode(fyo, code);
    if (!row) throw new Error(`no account ${code}`);
    accounts.push({
      account: row.name,
      debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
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
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
