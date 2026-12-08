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

test("v2: setup's own accounts sit in the chart's plan", async (t) => {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount', 'accountType'],
  })) as Any[];
  t.deepEqual(
    rows.filter((r) => r.parentAccount && !r.accountNumber).map((r) => r.name),
    [],
    'every account under a root has a number'
  );
  const bank = rows.find((r) => r.accountType === 'Bank' && r.parentAccount);
  t.deepEqual(
    [bank?.name, bank?.accountNumber, bank?.parentAccount],
    ['1021 - Bank', '1021', '1020 - Bank accounts'],
    'the bank account: 1021 under 1020'
  );
  t.deepEqual(
    [
      await fyo.getValue('POSSettings', 'cashSurplusAccount'),
      await fyo.getValue('POSSettings', 'cashShortageAccount'),
      rows.find((r) => r.accountNumber === '6970')?.parentAccount,
    ],
    [
      '6970 - Cash over/short',
      '6970 - Cash over/short',
      '6000 - Management and general',
    ],
    "the till's over/short: 6970 under Management and general"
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

test('v2: changes in net assets: without before with, no owner rows while zero', async (t) => {
  const range = { fromDate: '2026-01-01', toDate: '2026-06-30' };
  const ce = await read('get_changes_in_equity', range);
  t.deepEqual(
    (ce.columns as Any[]).map((c) => c.label),
    // #90: the result goes straight into its class's column, so a pack
    // company has no "not yet closed" column.
    ['Without donor restrictions', 'With donor restrictions'],
    'Without donor restrictions first (US practice)'
  );
  t.deepEqual(
    (ce.rows as Any[]).map((r) => r.row),
    ['opening', 'profit', 'other', 'profitClosed', 'closing'],
    'no contributions or distributions rows while both are zero'
  );
  const csv = (await read('get_changes_in_equity', { ...range, format: 'csv' }))
    .csv as string;
  t.ok(
    csv.startsWith(
      'period,row,label,withoutDonorRestrictions,withDonorRestrictions,'
    ),
    'the CSV columns in the same order'
  );
  t.notOk(
    /contributionsToNetAssets|distributions/i.test(csv),
    'nor in the CSV'
  );
  const pl = (await read('get_profit_and_loss', { ...range, format: 'csv' }))
    .csv as string;
  t.ok(
    pl.includes('income,Total revenue and support,Total revenue and support,'),
    'P&L CSV: Total revenue and support'
  );
  t.ok(
    pl.includes('expense,Total expenses,Total expenses,'),
    'P&L CSV: Total expenses'
  );
});

test('v2: an entry made directly to net assets is shown, so worded', async (t) => {
  const { packEquityRows, packText } = (await import(
    'models/statements/packWords'
  )) as Any;
  const z = { amounts: { retainedEarnings: '0.00' }, total: '0.00' };
  const nz = { amounts: { retainedEarnings: '5.00' }, total: '5.00' };
  const rows = (c: Any, d: Any) => [
    { row: 'opening', ...z },
    { row: 'contributions', ...c },
    { row: 'distributions', ...d },
    { row: 'closing', ...z },
  ];
  const keys = (rs: Any[]) => rs.map((r) => r.row);
  t.deepEqual(
    keys(packEquityRows('us-nonprofit', rows(z, z), [])),
    ['opening', 'closing'],
    'both zero: hidden'
  );
  t.deepEqual(
    keys(packEquityRows('us-nonprofit', rows(nz, z), [])),
    ['opening', 'contributions', 'closing'],
    'one not zero: shown'
  );
  t.deepEqual(
    keys(packEquityRows('us-nonprofit', rows(z, z), rows(z, nz))),
    ['opening', 'distributions', 'closing'],
    'not zero in the comparison: shown in both'
  );
  t.deepEqual(
    keys(packEquityRows(null, rows(z, z), [])),
    ['opening', 'contributions', 'distributions', 'closing'],
    'no pack: every row, as before'
  );
  t.deepEqual(
    [
      packText('us-nonprofit', 'Owner contributions'),
      packText('us-nonprofit', 'Draws and dividends'),
    ],
    [
      'Entries made directly to net assets: increases',
      'Entries made directly to net assets: decreases',
    ],
    'their words for the pack'
  );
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

/* ------------------------------------------------------------------ */
/* v2 (Product/UX S3 1): statement lines in the chart's order          */
/* ------------------------------------------------------------------ */

/**
 * A company with 1.00 on every income, expense and equity leaf (and the
 * bank), so every line shows; its statements' account column in order.
 */
async function everyLine(company: Fyo, chart?: string) {
  const options = await resolveSetupWizardOptions(company, {
    country: 'United States',
    companyName: 'Line Order Society',
    fiscalYearStart: '2026-01-01',
    ...(chart ? { chartOfAccounts: chart } : {}),
  });
  await setupInstance(':memory:', options, company);
  const accts = (await company.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType', 'accountNumber'],
  })) as Any[];
  // #90: a line on net assets with donor restrictions (32xx) names the
  // restriction it belongs to; a made-up one here.
  const withClass = (a: Any) =>
    chart === 'us-nonprofit' && String(a.accountNumber ?? '').startsWith('32');
  if (accts.some((a) => withClass(a) && !Number(a.isGroup))) {
    await company.doc
      .getNewDoc('DonorRestriction', {
        name: 'LINES',
        purpose: 'A line on every account',
        kind: 'Purpose',
      })
      .sync();
  }
  const leaf = (type: string) =>
    accts.find((a) => a.accountType === type && !Number(a.isGroup)).name;
  const je = company.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date('2026-06-06T00:00:00'),
  });
  let net = 0;
  for (const a of accts) {
    if (Number(a.isGroup)) continue;
    if (!['Income', 'Expense', 'Equity'].includes(a.rootType)) continue;
    const debit = a.rootType === 'Expense' ? 1 : 0;
    net += debit ? -1 : 1;
    await je.append('accounts', {
      account: a.name,
      debit: company.pesa(debit),
      credit: company.pesa(1 - debit),
      ...(withClass(a) ? { donorRestriction: 'LINES' } : {}),
    } as Any);
  }
  await je.append('accounts', {
    account: leaf('Bank'),
    debit: company.pesa(1),
    credit: company.pesa(0),
  } as Any);
  await je.append('accounts', {
    account: leaf('Cash'),
    debit: company.pesa(Math.max(net - 1, 0)),
    credit: company.pesa(Math.max(1 - net, 0)),
  } as Any);
  await je.sync();
  await je.submit();
  const run = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(company, tool, input)).result as Any;
  const column = (csv: string, section: string) =>
    csv
      .split('\n')
      .slice(1)
      .map((l) => l.split(','))
      .filter((c) => c[0] === section && c[4] !== '')
      .map((c) => c[1]);
  const pl = (
    await run('get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      format: 'csv',
    })
  ).csv as string;
  const bs = (
    await run('get_balance_sheet', { date: '2026-12-31', format: 'csv' })
  ).csv as string;
  return { pl, bs, column };
}

const ord: Fyo = getTestFyo();

test('v2: the nonprofit statements list lines in account-number order', async (t) => {
  const { pl, bs, column } = await everyLine(ord, 'us-nonprofit');
  const num = (c: string[]) => c.map((n) => n.split(' - ')[0]);
  t.deepEqual(
    num(column(pl, 'income')),
    [
      'Revenue and support',
      '4100',
      '4110',
      '4120',
      '4130',
      '4140',
      '4200',
      '4210',
      '4220',
      '4300',
      '4310',
      '4320',
      '4330',
      '4340',
      '4800',
      '4900',
      '4910',
      '4920',
      '4930',
    ],
    'revenue: contributions first, 4800 before other income'
  );
  t.deepEqual(
    num(column(pl, 'expense')),
    [
      'Expenses',
      '5000',
      '5100',
      '5200',
      '5300',
      '5400',
      '6000',
      '6100',
      '6200',
      '6300',
      '6400',
      '6900',
      '6950',
      '6960',
      '6970',
      '7000',
      '7100',
      '7200',
      '7300',
      '8000',
      '8100',
      '8200',
      '8300',
      '8400',
      '9000',
      '9100',
      '9200',
      '9300',
    ],
    'expenses: program services first'
  );
  t.deepEqual(
    num(column(bs, 'netAssets')),
    ['Net assets', '3100', '3200'],
    'net assets: without donor restrictions first'
  );
  t.deepEqual(
    num(column(bs, 'asset')),
    ['Assets', '1000', '1010', '1020', '1021'],
    'assets: cash, then the bank under 1020'
  );
});

closeTestFyo(ord, __filename);

const ordStd: Fyo = getTestFyo();

test("v2: a Standard company's lines in the chart's own order", async (t) => {
  const { pl, bs, column } = await everyLine(ordStd);
  t.deepEqual(
    column(pl, 'income'),
    [
      'Income',
      'Direct Income',
      'Sales',
      'Service',
      'Indirect Income',
      'Discounts',
    ],
    'income: direct before indirect'
  );
  t.deepEqual(
    column(pl, 'expense'),
    [
      'Expenses',
      'Direct Expenses',
      'Stock Expenses',
      'Cost of Goods Sold',
      'Expenses Included In Valuation',
      'Stock Adjustment',
      'Indirect Expenses',
      'Administrative Expenses',
      'Commission on Sales',
      'Depreciation',
      'Entertainment Expenses',
      'Freight and Forwarding Charges',
      'Legal Expenses',
      'Marketing Expenses',
      'Miscellaneous Expenses',
      'Office Maintenance Expenses',
      'Office Rent',
      'Postal Expenses',
      'Print and Stationery',
      'Round Off',
      'Salary',
      'Sales Expenses',
      'Telephone Expenses',
      'Travel Expenses',
      'Utility Expenses',
      'Write Off',
      'Exchange Gain/Loss',
      'Gain/Loss on Asset Disposal',
      'Cash Over/Short',
    ],
    "expenses: the chart's order, setup's Cash Over/Short last"
  );
  t.deepEqual(
    column(bs, 'equity'),
    [
      'Equity',
      'Capital Stock',
      'Dividends Paid',
      'Opening Balance Equity',
      'Retained Earnings',
    ],
    "equity: the chart's order"
  );
});

closeTestFyo(ordStd, __filename);
