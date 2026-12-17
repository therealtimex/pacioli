/**
 * Task vn10 (#110): bonds issued (343: 3431 straight, 3432 convertible) are
 * borrowings, as Circular 99's Phụ lục IV has them on B03-DN: line 33 takes in
 * "vay dưới hình thức phát hành trái phiếu thông thường hoặc trái phiếu chuyển
 * đổi", line 34 "tiền trả nợ gốc trái phiếu thông thường, trái phiếu chuyển
 * đổi"; both name "Tài khoản 343 – Trái phiếu phát hành". A synthetic
 * Circular 99 company, each case in its own month of 2026, amounts in
 * millions, worked out by hand. All names and figures are made up.
 *
 * - Feb: 50 of bonds and 30 of convertible bonds issued, 4 more for the
 *   conversion option (4113): 33 +80, 31 +4;
 * - Mar: 20 of the bonds repaid, with interest of 3: 34 −20, the 3 in
 *   operating;
 * - Apr: the discount of 1 written off (Dr 635 / Cr 3431), no cash: no line;
 * - May: a machine of 12 and a supplier's debt of 7 paid straight from bonds:
 *   33 +19, 21 −12, operating −7;
 * - Jun: 10 of the convertible bonds become shares, no cash: no line;
 * - Jul: 15 put into a subsidiary (221) and 8 into an associate (222), 6 of
 *   the associate sold: 25 −23, 26 +6, as Phụ lục IV names both accounts.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-cash-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lines = Record<string, number>;

type Own = { account: string; line: string } | null;
/** One company; `own`: its own choice for an account, made at the start. */
const company = async (own: Own) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `vn-bonds-${++seq}`,
      agentId: 'bonds-agent',
      reason: 'bonds on the cash flow statement',
      ...input,
    });
  const je = async (
    date: string,
    lines: [string, number, Record<string, unknown>?][]
  ) => {
    const { name } = await write('create_draft_journal_entry', {
      date,
      lines: lines.map(([account, m, more]) => ({
        account,
        [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
        ...more,
      })),
    });
    const req = await write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name }],
    });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt));
  };
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty Trái Phiếu Mẫu',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  if (own)
    await write('set_statement_classification', {
      account: own.account,
      statement: 'cashFlow',
      section: 'operating',
      line: own.line,
    });
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await je('2026-01-02', [
    ['1111', 100],
    ['41111', -100],
  ]);
  await je('2026-01-05', [
    ['1561', 7],
    ['331', -7, { party: 'NCC Mẫu' }],
  ]);
  await je('2026-02-10', [
    ['1111', 50],
    ['3431', -50],
  ]);
  await je('2026-02-12', [
    ['1111', 34],
    ['3432', -30],
    ['4113', -4],
  ]);
  await je('2026-03-10', [
    ['3431', 20],
    ['635', 3],
    ['1111', -23],
  ]);
  await je('2026-04-30', [
    ['635', 1],
    ['3431', -1],
  ]);
  await je('2026-05-10', [
    ['211', 12],
    ['3431', -12],
  ]);
  await je('2026-05-11', [
    ['331', 7, { party: 'NCC Mẫu' }],
    ['3431', -7],
  ]);
  await je('2026-06-10', [
    ['3432', 10],
    ['41111', -10],
  ]);
  await je('2026-07-10', [
    ['221', 15],
    ['222', 8],
    ['1111', -23],
  ]);
  await je('2026-07-20', [
    ['1111', 6],
    ['222', -6],
  ]);
  return { fyo, read };
};

const CODES = [
  '20',
  '21',
  '25',
  '26',
  '30',
  '31',
  '33',
  '34',
  '35',
  '40',
  '50',
];
/** This year's figure: the first column, whatever the form calls it. */
const figure = (l: Any) => Number(Object.values(l.amounts)[0] ?? 0);
/** The lines with a figure, in millions. */
const lines = async (
  t: test.Test,
  read: (tool: string, input: Record<string, unknown>) => Promise<Any>,
  form: string,
  fromDate: string,
  toDate: string
) => {
  const out = await read('get_statutory_form', { form, fromDate, toDate });
  t.deepEqual(
    out.checks.filter((c: Any) => !c.ties),
    [],
    `${form} ${fromDate}: 50, 60 and 70 tie`
  );
  return Object.fromEntries(
    out.lines
      .filter((l: Any) => CODES.includes(l.code) && figure(l) !== 0)
      .map((l: Any) => [l.code, figure(l) / 1e6])
  ) as Record<string, number>;
};

const CASES: [string, string, string, Record<string, number>][] = [
  [
    '02',
    '28',
    'bonds issued, straight and convertible',
    { '31': 4, '33': 80, '40': 84, '50': 84 },
  ],
  [
    '03',
    '31',
    'bonds repaid, with interest',
    { '20': -3, '34': -20, '40': -20, '50': -23 },
  ],
  ['04', '30', 'a discount written off', {}],
  [
    '05',
    '31',
    'a machine and a supplier paid straight from bonds',
    { '20': -7, '21': -12, '30': -12, '33': 19, '40': 19 },
  ],
  ['06', '30', 'bonds turned into shares', {}],
  [
    '07',
    '31',
    'a subsidiary and an associate',
    { '25': -23, '26': 6, '30': -17, '50': -17 },
  ],
];

test('Circular 99: bonds are borrowings, stakes in other entities investing', async (t) => {
  const { fyo, read } = await company(null);
  for (const [m, end, what, want] of CASES)
    t.deepEqual(
      await lines(t, read, 'VN-B03-DN', `2026-${m}-01`, `2026-${m}-${end}`),
      want,
      what
    );
  // January to June: 84 + 19 in, 20 out; 100 of capital and the option's 4.
  const half = {
    '20': -10,
    '21': -12,
    '30': -12,
    '31': 104,
    '33': 99,
    '34': -20,
    '40': 183,
    '50': 161,
  };
  t.deepEqual(
    await lines(t, read, 'VN-B03a-DN', '2026-01-01', '2026-06-30'),
    half,
    'the first half, in full'
  );
  t.deepEqual(
    await lines(t, read, 'VN-B03b-DN', '2026-01-01', '2026-06-30'),
    { '20': -10, '30': -12, '40': 183, '50': 161 },
    'the first half, condensed'
  );
  const cf = await read('get_cash_flow_statement', {
    fromDate: '2026-02-01',
    toDate: '2026-03-31',
    periodicity: 'yearly',
  });
  const borrowings = cf.financing.lines.find(
    (l: Any) => l.line === 'borrowings'
  );
  t.equal(
    Number(borrowings?.total),
    60e6,
    'get_cash_flow_statement: 80 issued less 20 repaid, in borrowings'
  );
  t.equal(
    Number(cf.operating.total.total),
    -3e6,
    'get_cash_flow_statement: only the interest is in operating'
  );
  await fyo.close();
});

for (const account of ['3431', '343', '222'])
  test(`a company's own choice for ${account} stays`, async (t) => {
    const { fyo, read } = await company({ account, line: 'otherPayables' });
    const stake = account === '222';
    t.deepEqual(
      await lines(
        t,
        read,
        'VN-B03-DN',
        stake ? '2026-07-20' : '2026-03-01',
        stake ? '2026-07-31' : '2026-03-31'
      ),
      stake ? { '20': 6, '50': 6 } : { '20': -23, '50': -23 },
      'it stays in operating, where the company put it'
    );
    await fyo.close();
  });
