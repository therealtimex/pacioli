/**
 * #104 P0 (core-dev, team/core-dev/plan-104.md): the US homeowners' or
 * condo association type, its chart and its pack, end to end, on a
 * synthetic association ("Maple Court Owners Association", made up; shared
 * rule 9).
 *
 * - setup with organizationType "hoa": the chart "United States -
 *   Homeowners or condo association (funds)" (Product/UX words-104 W1),
 *   pack "us-hoa", fund balances (3100 operating, 3200 reserve, 39xx
 *   transfers) and no Retained Earnings or Capital Stock;
 * - the chart is numbered as the nonprofit's where Pacioli reads numbers,
 *   so classification, the year's result, card clearing, payroll and the
 *   till place themselves; what a nonprofit means by its numbers doesn't
 *   carry over: an association owes FUTA (2290), has one payroll tax
 *   expense (6110), and keeps the generic statement words until P1;
 * - a month: assessments, a transfer to the reserve, the reserve's
 *   interest and investment, operating and reserve spending; the
 *   statements balance, nothing is unclassified, 1400 is investing;
 * - the year closes into 3100 (P1 closes each fund into its own).
 */
import { Fyo } from 'fyo';
import { ensureCardClearingAccounts } from 'models/cardClearing/accounts';
import {
  organizationTypesOf,
  typeOfCompanyChart,
} from 'models/organizationType';
import {
  ensureUsPayrollAccounts,
  usPayrollAccountsOf,
} from 'models/payroll/us/accounts';
import { loadClassification } from 'models/statements/classification';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-us-hoa-104-0123456789';
const CHART = 'United States - Homeowners or condo association (funds)';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `hoa-${tool}-${++seq}`,
    agentId: 'us-hoa-agent',
    reason: 'the association month',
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

const byNumber = new Map<string, Any>();
const acc = (n: string) => {
  const r = byNumber.get(n);
  if (!r) throw new Error(`no account ${n}`);
  return String(r.name);
};
const parentNumber = (n: string) => {
  const parent = [...byNumber.values()].find(
    (r) => r.name === byNumber.get(n)?.parentAccount
  );
  return parent?.accountNumber ? String(parent.accountNumber) : null;
};
async function loadAccounts() {
  byNumber.clear();
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: [
      'name',
      'accountNumber',
      'rootType',
      'accountType',
      'isGroup',
      'parentAccount',
    ],
  })) as Any[];
  for (const r of rows)
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r);
  return rows;
}

test('the type: "Homeowners or condo association (HOA)", on its own chart', (t) => {
  const hoa = organizationTypesOf('us').find((x) => x.value === 'hoa');
  t.deepEqual(
    [hoa?.label, hoa?.chart, hoa?.issue, hoa?.sharesChart],
    ['Homeowners or condo association (HOA)', 'us-hoa', null, undefined],
    'Product/UX words-104 W1; its own chart, offered now'
  );
  t.end();
});

test('setup with organizationType "hoa": the chart, the pack, the type', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Maple Court Owners Association',
    bankName: 'Operating checking',
    organizationType: 'hoa',
    fiscalYearStart: '2026-01-01',
  } as Any);
  t.equal(options.chartOfAccounts, CHART, 'the type decides the chart');
  await setupInstance(':memory:', options, fyo);
  const rows = await loadAccounts();
  t.deepEqual(
    [
      await fyo.getValue('AccountingSettings', 'reportingPack'),
      await fyo.getValue('AccountingSettings', 'organizationType'),
      await typeOfCompanyChart(fyo),
    ],
    ['us-hoa', 'hoa', 'hoa'],
    'the pack and the type are stored; the chart reads as hoa'
  );
  const ctx = await read('get_company_context');
  t.deepEqual(
    [ctx.reportingPack, ctx.organizationType],
    ['us-hoa', 'hoa'],
    'get_company_context says so'
  );
  t.deepEqual(
    ['3100', '3200', '3910', '3920'].map(acc),
    [
      '3100 - Operating fund balance',
      '3200 - Reserve fund balance',
      '3910 - Transfers to reserve fund',
      '3920 - Transfers from operating fund',
    ],
    'fund balances and the transfers between funds'
  );
  t.deepEqual(
    rows
      .map((r) => String(r.name))
      .filter((n) =>
        /retained earnings|capital stock|opening balance equity|dividends paid|net assets/i.test(
          n
        )
      ),
    [],
    'no Retained Earnings, Capital Stock, Opening Balance Equity, Dividends Paid or net assets'
  );
  t.deepEqual(
    [
      ['1190', '1191', '3100', '4110', '4950', '7000'].map(
        (n) => byNumber.get(n)?.rootType
      ),
      ['1190', '1191'].map(parentNumber),
    ],
    [
      ['Asset', 'Asset', 'Equity', 'Income', 'Income', 'Expense'],
      ['1100', '1100'],
    ],
    'the interfund pair under receivables; reserve interest income; 7000 an expense'
  );
  t.equal(
    rows.filter((r) => r.parentAccount && !r.accountNumber).length,
    0,
    'every account under a root has a number'
  );
});

test("setup's own accounts sit in the chart's plan: one Bank group", async (t) => {
  const bankGroups = [...byNumber.values()].filter(
    (r) => Number(r.isGroup) && r.accountType === 'Bank'
  );
  t.deepEqual(
    bankGroups.map((r) => r.accountNumber),
    ['1020'],
    'only the operating bank group is typed Bank, so setup never picks the reserve'
  );
  t.deepEqual(
    [acc('1021'), parentNumber('1021'), parentNumber('1051')],
    ['1021 - Operating checking', '1020', '1050'],
    "the setup bank account is 1021 under 1020; the reserve's savings under 1050"
  );
  t.deepEqual(
    [
      await fyo.getValue('POSSettings', 'cashSurplusAccount'),
      await fyo.getValue('AccountingSettings', 'roundOffAccount'),
      await fyo.getValue('AccountingSettings', 'writeOffAccount'),
      await fyo.getValue('AccountingSettings', 'discountAccount'),
    ],
    [acc('6970'), acc('6900'), acc('6950'), acc('4930')],
    'till over/short 6970, round-off 6900, write-off 6950, discounts 4930'
  );
});

test('classification by number: nothing unclassified, 1400 investing', async (t) => {
  const c = await loadClassification(fyo);
  t.equal(c.chart, 'US-HOA', 'the pack decides the rules');
  const of = (n: string) => c.accounts.get(acc(n));
  t.deepEqual(
    [
      of('1400')?.cashFlow?.section,
      of('1400')?.cashFlow?.line,
      of('1051')?.cashFlow?.section,
      of('1190')?.cashFlow?.line,
      of('2400')?.cashFlow?.section,
    ],
    ['investing', 'investments', 'cash', 'receivables', 'operating'],
    'reserve investments investing; reserve savings cash; interfund receivables; assessments paid in advance operating'
  );
  t.deepEqual(
    ['3100', '3200', '3910', '3920'].map((n) => of(n)?.equity?.component),
    ['retainedEarnings', 'otherEquity', 'otherEquity', 'otherEquity'],
    'the operating fund balance takes the result; the rest is other equity'
  );
});

test('a month: assessments, a reserve transfer and interest, spending; posted', async (t) => {
  // #104 P2: spending from the reserve names its component (a project).
  await fyo.doc.getNewDoc('Project', { name: 'Roof replacement' }).sync();
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  const bank = acc('1021');
  const reserve = acc('1051');
  const names = [
    // 40 units × 250.00
    await je('2026-06-01', 'ASSESS-06', [
      { account: bank, debit: '10000' },
      { account: acc('4110'), credit: '10000' },
    ]),
    // the month's reserve contribution, each fund balanced
    await je('2026-06-02', 'TRANSFER-06', [
      { account: acc('3910'), debit: '2000' },
      { account: bank, credit: '2000' },
      { account: reserve, debit: '2000' },
      { account: acc('3920'), credit: '2000' },
    ]),
    await je('2026-06-30', 'RES-INT-06', [
      { account: reserve, debit: '100' },
      { account: acc('4950'), credit: '100' },
    ]),
    await je('2026-06-15', 'RES-CD-06', [
      { account: acc('1400'), debit: '1500' },
      { account: reserve, credit: '1500' },
    ]),
    await je('2026-06-10', 'MGMT-06', [
      { account: acc('6300'), debit: '3000' },
      { account: bank, credit: '3000' },
    ]),
    await je('2026-06-20', 'ROOF-06', [
      { account: acc('7000'), debit: '500', project: 'Roof replacement' },
      { account: reserve, credit: '500' },
    ]),
  ];
  await post(names);
  t.pass('six entries posted');
});

test('the statements: generic words until P1, balanced, nothing unclassified', async (t) => {
  const range = { fromDate: '2026-06-01', toDate: '2026-06-30' };
  const pl = await read('get_profit_and_loss', range);
  t.deepEqual(
    [
      pl.reportingPack,
      pl.title,
      pl.income.total.total,
      pl.expense.total.total,
      pl.netProfit.total,
    ],
    ['us-hoa', 'Profit and Loss', '10100.00', '3500.00', '6600.00'],
    '10,100 in (with the reserve interest), 3,500 out, 6,600'
  );
  const bs = await read('get_balance_sheet', { date: '2026-06-30' });
  t.deepEqual(
    [bs.reportingPack, bs.balanced, bs.totalAsset, bs.totalEquity],
    ['us-hoa', true, '6600.00', '6600.00'],
    'balanced; equity is the transfers (±2,000, net 0) and the 6,600'
  );
  const cf = await read('get_cash_flow_statement', range);
  t.deepEqual(cf.basis.unclassified, [], 'cash flow: every account classified');
  const investing = (cf.sections as Any[])?.find?.(
    (s: Any) => s.section === 'investing'
  );
  t.ok(
    JSON.stringify(investing ?? cf).includes('-1500.00'),
    'the reserve CD (1,500) is an investing outflow'
  );
});

test('the year closes into 3100 and, per fund, 3200 (P0, P1)', async (t) => {
  const out = await write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [out.profit, out.drafts.length, out.retainedEarningsAccount],
    ['6600.00', 1, acc('3100')],
    'one closing draft of 6,600 to 3100'
  );
  await post(out.drafts.map((d: Any) => d.name));
  const bs = await read('get_balance_sheet', { date: '2026-12-31' });
  const bal = (name: string) =>
    (bs.equity.accounts as Any[]).find((a) => a.account === name)?.balance;
  // P1 (funds): each fund closes into its own balance. Operating's 7,000
  // into 3100; the reserve's interest less the roof (−400) into 3200.
  t.deepEqual(
    [bal(acc('3100')), bal(acc('3200')), bs.totalEquity, bs.balanced],
    ['7000.00', '-400.00', '6600.00', true],
    "3100 holds operating's 7,000, 3200 the reserve's −400; still balanced"
  );
});

test('payroll: FUTA on 2290 (an association owes it), one tax expense 6110', async (t) => {
  const made = await ensureUsPayrollAccounts(fyo, { states: ['CA'] });
  await loadAccounts();
  t.deepEqual(
    [
      made.accounts.chart,
      made.accounts.futa,
      made.accounts.taxExpense,
      parentNumber('6110'),
      made.accounts.fitWithheld,
      made.accounts.suta.CA,
      made.clashes,
    ],
    [
      'us-hoa',
      '2290 - FUTA payable',
      ['6110 - Payroll taxes'],
      '6000',
      '2210 - Federal income tax withheld',
      '2261 - State unemployment payable - CA',
      [],
    ],
    "the nonprofit chart's 22xx numbers, FUTA and one tax expense under operating expenses"
  );
  const found = await usPayrollAccountsOf(fyo);
  t.deepEqual(
    [found.chart, found.futa, found.suta],
    [
      'us-hoa',
      '2290 - FUTA payable',
      { CA: '2261 - State unemployment payable - CA' },
    ],
    'and read back by number'
  );
});

test('card clearing: 1030 under 1000, 6210 Merchant fees beside 6200', async (t) => {
  const r = await ensureCardClearingAccounts(fyo);
  await loadAccounts();
  t.deepEqual(
    [
      r.chart,
      r.clearing.name,
      parentNumber('1030'),
      r.fees.name,
      parentNumber('6210'),
    ],
    ['us-hoa', '1030 - Card clearing', '1000', '6210 - Merchant fees', '6000'],
    "placed by the nonprofit chart's numbers"
  );
});

test('the us-payroll preset takes 6110 without being told, and FUTA on 2290', async (t) => {
  const out = await write('set_payroll_mapping', {
    name: 'Payroll provider',
    preset: 'us-payroll',
    states: ['CA'],
    expenseAccount: acc('6100'),
    bankAccount: acc('1021'),
  });
  const cols = JSON.stringify(out.mapping.columns);
  t.deepEqual(
    [
      cols.includes('6110 - Payroll taxes'),
      cols.includes('2290 - FUTA payable'),
      out.mapping.sheetHeader.includes('futa'),
    ],
    [true, true, true],
    "one payroll tax expense needs no choosing; the association's FUTA column"
  );
});

test('a card payout with fees and no feeAccount takes 6210 Merchant fees', async (t) => {
  const takings = (
    await write('create_draft_journal_entry', {
      date: '2026-07-01',
      referenceNumber: 'CLUBHOUSE-07',
      userRemark: 'synthetic clubhouse rentals by card',
      lines: [
        { account: acc('1030'), debit: '500' },
        { account: acc('4300'), credit: '500' },
      ],
    })
  ).name as string;
  await post([takings]);
  const p = await write('draft_card_payout', {
    clearingAccount: acc('1030'),
    bankAccount: acc('1021'),
    date: '2026-07-03',
    net: '490',
    fees: '10',
  });
  const je = await fyo.doc.getDoc('JournalEntry', p.name);
  t.deepEqual(
    ((je.accounts ?? []) as Any[])
      .filter((r) => Number(r.debit?.float ?? r.debit) > 0)
      .map((r) => [r.account, Number(r.debit?.float ?? r.debit)])
      .sort(),
    [
      [acc('1021'), 490],
      [acc('6210'), 10],
    ],
    "the fee posts to card clearing's own fee account, found by its number"
  );
});

closeTestFyo(fyo, __filename);
