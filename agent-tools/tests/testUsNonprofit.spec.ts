/**
 * #89: the US nonprofit pack, end to end, on a synthetic association
 * ("Riverside Community Association", made up; shared rule 9).
 *
 * - setup with chartOfAccounts "us-nonprofit": the nonprofit chart (net
 *   assets without and with donor restrictions; no Capital Stock, Retained
 *   Earnings or Opening Balance Equity), the pack stored on the company;
 * - the issue's example: a festival month taking 42,500 (registrations,
 *   sponsorships, raffle) and spending 40,000 (direct costs of special
 *   events), approved and posted;
 * - the Statement of Activities reads "Change in net assets" 2,500, the
 *   Statement of Financial Position balances with net assets;
 * - the year-end close goes to Net assets without donor restrictions and
 *   leaves the with-restrictions account alone;
 * - no profit, loss, equity or retained-earnings words in any statement
 *   tool's text or CSV.
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { check, coverage, shapeOfExport } from './typeShape';

const APPROVER_TOKEN = 'test-approver-token-us-nonprofit-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `np-${tool}-${++seq}`,
    agentId: 'us-nonprofit-agent',
    reason: 'the festival month',
    ...input,
  });
async function post(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length) {
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
  }
}

/** Account names by number, after setup. */
const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};

/**
 * Every string value in an answer (lead's PLAN-v1 answer: labels, titles,
 * account names, CSV cells), keys left out. Two exceptions, both named:
 * - `source`, the code module a statement comes from (a file path such as
 *   reports/ProfitAndLoss), not a word an owner reads;
 * - the enum codes below, exactly: the API's values, the same for every
 *   company (Q1); a CSV words them for the pack (packCode).
 */
const CODES = new Set([
  'Equity', // rootType and accountType, as the schema names them
  'equity', // a classification source; set_statement_classification's statement
  'equityRoot',
  'retainedEarnings',
  'otherEquity',
  'unclosedProfit',
  'profit',
  'profitClosed',
]);
function texts(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (!CODES.has(v)) out.push(v);
  } else if (Array.isArray(v)) {
    for (const x of v) texts(x, out);
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) if (k !== 'source') texts(x, out);
  }
  return out;
}
const FORBIDDEN =
  /retained earnings|(?<!non)profit|\bloss\b|equity|capital stock/i;
const offending = (v: unknown) => texts(v).filter((s) => FORBIDDEN.test(s));

test('setup with the us-nonprofit chart', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Riverside Community Association',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'rootType', 'isGroup'],
  })) as Any[];
  for (const r of rows) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  }
  const names = rows.map((r) => String(r.name));
  t.deepEqual(
    [acc('3100'), acc('3200')],
    [
      '3100 - Net assets without donor restrictions',
      '3200 - Net assets with donor restrictions',
    ],
    'net assets without and with donor restrictions'
  );
  t.deepEqual(
    names.filter((n) =>
      /retained earnings|capital stock|opening balance equity|dividends paid/i.test(
        n
      )
    ),
    [],
    'no Capital Stock, Retained Earnings, Opening Balance Equity or Dividends Paid'
  );
  const roots = (n: string) =>
    rows.find((r) => r.accountNumber === n)?.rootType;
  t.deepEqual(
    ['3100', '3200', '4300', '8000', '5000', '6000', '7000'].map(roots),
    ['Equity', 'Equity', 'Income', 'Expense', 'Expense', 'Expense', 'Expense'],
    'net assets are equity; special events income; functional expense groups'
  );
  t.equal(
    await fyo.getValue('AccountingSettings', 'reportingPack'),
    'us-nonprofit',
    'the pack is stored on the company'
  );
  const ctx = await read('get_company_context');
  t.equal(ctx.reportingPack, 'us-nonprofit', 'get_company_context says so');
});

test('chart lines for #90 and #94 exist after setup', async (t) => {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'rootType', 'isGroup', 'parentAccount'],
  })) as Any[];
  const line = (n: string) => {
    const r = rows.find((x) => String(x.accountNumber) === n);
    if (!r) return null;
    const parent = rows.find((x) => x.name === r.parentAccount);
    return [
      r.name,
      r.rootType,
      Number(r.isGroup),
      parent?.accountNumber ? String(parent.accountNumber) : r.parentAccount,
    ];
  };
  t.deepEqual(
    ['4800', '4140', '4330', '4340', '8300', '8400'].map(line),
    [
      // #90: releases read +X / -X / 0 on the Statement of Activities
      [
        '4800 - Net assets released from restrictions',
        'Income',
        0,
        'Revenue and support',
      ],
      // #94 (Form 990 Part VIII 1e, 8a, 9a, 9b)
      ['4140 - Government grants', 'Income', 0, '4100'],
      ['4330 - Event merchandise and other sales', 'Income', 0, '4300'],
      ['4340 - Raffles and other gaming', 'Income', 0, '4300'],
      ['8300 - Event prizes and other direct costs', 'Expense', 0, '8000'],
      ['8400 - Gaming prizes and direct costs', 'Expense', 0, '8000'],
    ],
    'name, root type, leaf and parent of each new or renamed line'
  );
});

test('the festival month, approved and posted', async (t) => {
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  const cash = acc('1010');
  const names = [
    await je('2026-06-06', 'FEST-REG', [
      { account: cash, debit: '20000' },
      { account: acc('4310'), credit: '20000' },
    ]),
    await je('2026-06-06', 'FEST-SPONSOR', [
      { account: cash, debit: '15000' },
      { account: acc('4320'), credit: '15000' },
    ]),
    await je('2026-06-07', 'FEST-RAFFLE', [
      { account: cash, debit: '7500' },
      { account: acc('4330'), credit: '7500' },
    ]),
    await je('2026-06-10', 'FEST-VENUE', [
      { account: acc('8100'), debit: '25000' },
      { account: cash, credit: '25000' },
    ]),
    await je('2026-06-10', 'FEST-FOOD', [
      { account: acc('8200'), debit: '12000' },
      { account: cash, credit: '12000' },
    ]),
    await je('2026-06-12', 'FEST-PRIZES', [
      { account: acc('8300'), debit: '3000' },
      { account: cash, credit: '3000' },
    ]),
  ];
  await post(names);
  t.pass('six entries posted');
});

test('Statement of Activities: change in net assets 2,500', async (t) => {
  const range = { fromDate: '2026-06-01', toDate: '2026-06-30' };
  const pl = await read('get_profit_and_loss', {
    ...range,
    periodicity: 'monthly',
  });
  t.equal(pl.title, 'Statement of Activities', 'its name');
  t.equal(pl.reportingPack, 'us-nonprofit');
  t.deepEqual(
    [pl.income.total.total, pl.expense.total.total, pl.netProfit.total],
    ['42500.00', '40000.00', '2500.00'],
    '42,500 in, 40,000 out, change in net assets 2,500'
  );
  const csv = (await read('get_profit_and_loss', { ...range, format: 'csv' }))
    .csv as string;
  t.ok(
    csv.includes('Change in net assets,Change in net assets'),
    'the CSV total row says Change in net assets'
  );
  t.deepEqual(offending(pl), [], 'no profit words in the answer');
  t.notOk(FORBIDDEN.test(csv), 'no profit words in the CSV');
});

test('Statement of Financial Position: balances with net assets', async (t) => {
  const bs = await read('get_balance_sheet', { date: '2026-06-30' });
  t.equal(bs.title, 'Statement of Financial Position', 'its name');
  t.ok(bs.balanced, 'balanced');
  t.deepEqual(
    [bs.totalAsset, bs.totalEquity, bs.totalLiabilityAndEquity],
    ['2500.00', '2500.00', '2500.00'],
    'assets 2,500 = liabilities and net assets 2,500'
  );
  const csv = (
    await read('get_balance_sheet', { date: '2026-06-30', format: 'csv' })
  ).csv as string;
  for (const w of [
    'Total net assets',
    'Total liabilities and net assets',
    'Change in net assets for the period',
  ]) {
    t.ok(csv.includes(w), `the CSV says "${w}"`);
  }
  t.deepEqual(offending(bs), [], 'no profit or equity words in the answer');
  t.notOk(FORBIDDEN.test(csv), 'no profit or equity words in the CSV');
});

test('cash flow and changes in net assets: no profit words', async (t) => {
  const range = { fromDate: '2026-01-01', toDate: '2026-06-30' };
  for (const tool of ['get_cash_flow_statement', 'get_changes_in_equity']) {
    const out = await read(tool, range);
    t.deepEqual(offending(out), [], `${tool}: none in the answer`);
    const csv = (await read(tool, { ...range, format: 'csv' })).csv as string;
    t.notOk(FORBIDDEN.test(csv), `${tool}: none in the CSV`);
  }
});

test('year-end close: into net assets without donor restrictions', async (t) => {
  const out = await write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [out.profit, out.drafts.length, out.retainedEarningsAccount],
    ['2500.00', 1, acc('3100')],
    'one closing draft of 2,500 to 3100'
  );
  t.deepEqual(offending(out), [], 'no profit words in the closing plan');
  await post(out.drafts.map((d: Any) => d.name));
  const bs = await read('get_balance_sheet', { date: '2026-12-31' });
  const bal = (name: string) =>
    (bs.equity.accounts as Any[]).find((a) => a.account === name)?.balance;
  t.deepEqual(
    [bal(acc('3100')), bs.totalEquity, bs.balanced],
    ['2500.00', '2500.00', true],
    '3100 holds the 2,500; still balanced'
  );
  const on3200 = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name'],
    filters: { account: acc('3200') },
  });
  t.equal(on3200.length, 0, '3200 (with donor restrictions) untouched');
  t.deepEqual(offending(bs), [], 'none after the close either');
});

test("a pack company's answers match their types, title and reportingPack seen", async (t) => {
  const range = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const cases: [string, string, Record<string, unknown>][] = [
    ['get_profit_and_loss', 'ProfitAndLossAnswer', range],
    [
      'get_profit_and_loss',
      'ProfitAndLossCsvAnswer',
      { ...range, format: 'csv' },
    ],
    [
      'get_profit_and_loss',
      'ProfitAndLossByDimensionAnswer',
      { ...range, groupBy: 'costCenter' },
    ],
    [
      'get_profit_and_loss',
      'ProfitAndLossByDimensionCsvAnswer',
      { ...range, groupBy: 'costCenter', format: 'csv' },
    ],
    ['get_balance_sheet', 'BalanceSheetAnswer', { date: range.toDate }],
    [
      'get_balance_sheet',
      'BalanceSheetCsvAnswer',
      { date: range.toDate, format: 'csv' },
    ],
    ['get_cash_flow_statement', 'CashFlowAnswer', range],
    [
      'get_cash_flow_statement',
      'CashFlowCsvAnswer',
      { ...range, format: 'csv' },
    ],
    ['get_changes_in_equity', 'ChangesInEquityAnswer', range],
    [
      'get_changes_in_equity',
      'ChangesInEquityCsvAnswer',
      { ...range, format: 'csv' },
    ],
  ];
  const cov = coverage();
  for (const [name, type, input] of cases) {
    const errs: string[] = [];
    const answer = JSON.parse(JSON.stringify(await read(name, input))) as Any;
    check(
      answer,
      shapeOfExport('agent-tools/viewTypes.ts', type),
      type,
      errs,
      cov
    );
    t.deepEqual(errs, [], `${name} ${JSON.stringify(input)}: a ${type}`);
    t.deepEqual(offending(answer), [], `${name}: no profit words`);
  }
  const want = cases.flatMap(([, type]) => [
    `${type}.title`,
    `${type}.reportingPack`,
  ]);
  t.deepEqual(
    want.filter((k) => !cov.seen.has(k)),
    [],
    'title and reportingPack on every answer type'
  );
});

closeTestFyo(fyo, __filename);

/* ------------------------------------------------------------------ */
/* A company without the pack: unchanged                               */
/* ------------------------------------------------------------------ */

const std: Fyo = getTestFyo();

test('a US company on the Standard chart: no pack, the words as before', async (t) => {
  const options = await resolveSetupWizardOptions(std, {
    country: 'United States',
    companyName: 'Standard Chart Shop',
    fiscalYearStart: '2026-01-01',
  });
  t.equal(
    options.chartOfAccounts,
    'Standard Chart of Accounts',
    'the Standard chart stays the United States default'
  );
  await setupInstance(':memory:', options, std);
  const run = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(std, tool, input)).result as Any;
  t.equal(
    await std.getValue('AccountingSettings', 'reportingPack'),
    null,
    'no pack stored'
  );
  t.equal((await run('get_company_context', {})).reportingPack, null);
  const range = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const pl = await run('get_profit_and_loss', { ...range, format: 'csv' });
  const bs = await run('get_balance_sheet', {
    date: range.toDate,
    format: 'csv',
  });
  t.deepEqual(
    [
      'title' in pl,
      'reportingPack' in pl,
      'title' in bs,
      'reportingPack' in bs,
    ],
    [false, false, false, false],
    'no title or reportingPack keys'
  );
  t.ok(
    (pl.csv as string).includes('netProfit,Net Profit,Net Profit'),
    'P&L CSV: Net Profit'
  );
  for (const row of [
    'equity,Profit Brought Forward,Profit Brought Forward',
    'equity,Profit for the Period,Profit for the Period',
    'equity,Total Equity,Total Equity',
    'total,Total Liability and Equity,Total Liability and Equity',
  ]) {
    t.ok((bs.csv as string).includes(row), `balance sheet CSV: ${row}`);
  }
  const ce = await run('get_changes_in_equity', range);
  t.deepEqual(
    (ce.columns as Any[]).map((c) => c.label),
    ['Capital', 'Other equity', 'Retained earnings', 'Profit not yet closed'],
    'changes in equity columns as before'
  );
});

test('setup refuses the pack for another country', async (t) => {
  const other: Fyo = getTestFyo();
  try {
    await resolveSetupWizardOptions(other, {
      country: 'India',
      companyName: 'Elsewhere Co',
      chartOfAccounts: 'us-nonprofit',
    });
    t.fail('accepted');
  } catch (e) {
    t.ok(
      /chartOfAccounts: "us-nonprofit" is a chart for US companies, not for India/.test(
        (e as Error).message
      ),
      (e as Error).message
    );
  }
  await other.close();
});

closeTestFyo(std, __filename);
