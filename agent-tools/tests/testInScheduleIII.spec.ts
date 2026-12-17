/**
 * India's Schedule III, Division I (#33), on the form engine: a synthetic
 * India company (the India chart, INR, April–March), a prior year and a
 * year with sales and purchases under GST, payments, a customer advance,
 * a loan and its interest, a fixed asset and its depreciation, salary,
 * income tax, and an overdrawn bank the company added itself.
 *
 * - The balance sheet: total equity and liabilities = total assets (its
 *   check) at both year ends, in both columns, and after the year is
 *   closed; the lines by hand.
 * - The statement of profit and loss: profit for the year = #2
 *   (get_profit_and_loss), its check; the comparative column is the prior
 *   year; closing entries are left out.
 * - Every account in the India chart maps to a line: the coverage is clean.
 * - The CSV's header and codes are pinned; both forms say preview.
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-sch3-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `sch3-${tool}-${++seq}`,
    agentId: 'sch3-agent',
    reason: 'Schedule III test',
    ...input,
  });
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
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
  if (out.posted !== docs.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const je = async (date: string, ref: string, lines: Any[]) => ({
  schemaName: 'JournalEntry',
  name: (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string,
});
const form = (id: string, args: Record<string, unknown>) =>
  read('get_statutory_form', { form: id, ...args });
const amounts = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code).amounts;
const n = (v: string) => Number(v);
/** A CSV row's cells (quoted cells may hold commas). */
const cells = (row: string) =>
  [...row.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)]
    .slice(0, -1)
    .map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"'));
async function account(
  name: string,
  parentAccount: string,
  rootType: string,
  accountType = ''
) {
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType,
      accountType,
      isGroup: false,
    })
    .sync();
}

/** The accounts (and parties) a line took in the current column. */
const taken = (out: Any, code: string) =>
  out.lines
    .find((l: Any) => l.code === code)
    .trace.filter((c: Any) => c.column === 'current')
    .flatMap((c: Any) => c.terms ?? [])
    .flatMap((t: Any) =>
      t.accounts.map((a: Any) =>
        a.party ? `${a.account}|${a.party}` : a.account
      )
    )
    .sort();

test('setup: an India company, April–March', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'India',
    companyName: 'Sch3 Synthetic Pvt Ltd',
    fiscalYearStart: '2026-04-01',
  });
  await setupInstance(':memory:', options, fyo);
  t.equal(
    options.chartOfAccounts,
    'India - Chart of Accounts',
    'the India chart'
  );
  await account('Interest Expense', 'Indirect Expenses', 'Expense');
  await account('Income Tax Expense', 'Indirect Expenses', 'Expense');
  await account('Income Tax Payable', 'Duties and Taxes', 'Liability', 'Tax');
  await account('Sch3 Bank B', 'Bank Accounts', 'Asset', 'Bank');
  await write('update_accounting_settings', { enablePartialPayment: true });
  for (const [name, role] of [
    ['Sch3 Customer A', 'Customer'],
    ['Sch3 Customer B', 'Customer'],
    ['Sch3 Supplier', 'Supplier'],
  ])
    await write('create_party', { name, role });
  await write('create_item', {
    name: 'Sch3 Consulting',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    rate: '10000.00',
    tax: 'GST-18',
  });
  await write('create_item', {
    name: 'Sch3 Stationery',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Print and Stationary',
    rate: '5000.00',
    tax: 'GST-18',
  });
  t.pass('accounts, parties, items');
});

test('the books: a prior year and a year', async (t) => {
  // 2025-26: capital 1,000,000; a sale of 10 × 10,000 + GST 18%.
  await post([
    await je('2025-04-10', 'CAP-1', [
      { account: 'Bank', debit: '1000000' },
      { account: 'Shareholders Funds', credit: '1000000' },
    ]),
  ]);
  const prior = await write('create_draft_sales_invoice', {
    party: 'Sch3 Customer A',
    date: '2026-02-10',
    items: [
      {
        item: 'Sch3 Consulting',
        quantity: 10,
        rate: '10000.00',
        tax: 'GST-18',
      },
    ],
  });
  await post([{ schemaName: 'SalesInvoice', name: prior.name }]);

  // 2026-27.
  const sale = await write('create_draft_sales_invoice', {
    party: 'Sch3 Customer A',
    date: '2026-08-01',
    items: [
      {
        item: 'Sch3 Consulting',
        quantity: 20,
        rate: '10000.00',
        tax: 'GST-18',
      },
    ],
  });
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Sch3 Supplier',
    date: '2026-06-01',
    items: [
      { item: 'Sch3 Stationery', quantity: 2, rate: '5000.00', tax: 'GST-18' },
    ],
  });
  await post([
    { schemaName: 'SalesInvoice', name: sale.name },
    { schemaName: 'PurchaseInvoice', name: bill.name },
  ]);
  const receipt = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: prior.name,
    amount: '50000.00',
    date: '2026-05-05',
    cashAccount: 'Bank',
    paymentMethod: 'Bank',
    referenceId: 'UTR-SCH3-1',
    clearanceDate: '2026-05-05',
  });
  const paid = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    amount: '11800.00',
    date: '2026-06-15',
    cashAccount: 'Bank',
    paymentMethod: 'Bank',
    referenceId: 'UTR-SCH3-2',
    clearanceDate: '2026-06-15',
  });
  await post([
    { schemaName: 'Payment', name: receipt.payment.name },
    { schemaName: 'Payment', name: paid.payment.name },
  ]);
  await post([
    await je('2026-07-01', 'LOAN-1', [
      { account: 'Bank', debit: '500000' },
      { account: 'Secured Loans', credit: '500000' },
    ]),
    await je('2026-07-05', 'ADV-B', [
      { account: 'Bank', debit: '20000' },
      { account: 'Debtors', party: 'Sch3 Customer B', credit: '20000' },
    ]),
    await je('2026-07-10', 'FA-1', [
      { account: 'Office Equipments', debit: '300000' },
      { account: 'Bank', credit: '300000' },
    ]),
    await je('2026-12-31', 'INT-1', [
      { account: 'Interest Expense', debit: '25000' },
      { account: 'Bank', credit: '25000' },
    ]),
    await je('2027-03-25', 'SAL-1', [
      { account: 'Salary', debit: '60000' },
      { account: 'Bank', credit: '60000' },
    ]),
    await je('2027-03-26', 'RENT-1', [
      { account: 'Office Rent', debit: '7000' },
      { account: 'Sch3 Bank B', credit: '7000' },
    ]),
    await je('2027-03-31', 'DEP-1', [
      { account: 'Depreciation', debit: '30000' },
      { account: 'Accumulated Depreciations', credit: '30000' },
    ]),
    await je('2027-03-31', 'TAX-1', [
      { account: 'Income Tax Expense', debit: '5000' },
      { account: 'Income Tax Payable', credit: '5000' },
    ]),
  ]);
  t.pass('posted');
});

test('statement of profit and loss: profit = get_profit_and_loss; comparative = the prior year', async (t) => {
  const pl = await form('IN-SCH3-PL', {
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
  });
  t.equal(pl.form.status, 'preview', 'a preview');
  const cur = (code: string) => n(amounts(pl, code).current);
  const cmp = (code: string) => n(amounts(pl, code).comparative);
  // Revenue 20 × 10,000. Expenses: stationery 10,000 + rent 7,000 (other),
  // salary 60,000, interest 25,000, depreciation 30,000 = 132,000.
  // PBT 68,000; current tax 5,000; profit 63,000.
  t.deepEqual(
    [
      'I',
      'II',
      'III',
      'IV.b',
      'IV.d',
      'IV.e',
      'IV.f',
      'IV.g',
      'IV',
      'IX',
      'X.1',
      'XV',
    ].map(cur),
    [
      200000, 0, 200000, 0, 60000, 25000, 30000, 17000, 132000, 68000, 5000,
      63000,
    ],
    'the year, line by line'
  );
  const profit = await read('get_profit_and_loss', {
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
  });
  t.equal(
    cur('XV'),
    n(profit.netProfit.total),
    'XV = get_profit_and_loss (#2)'
  );
  t.deepEqual(
    pl.checks.map((c: Any) => [c.id, c.ties]),
    [['profit-equals-statement', true]],
    'its check ties in both columns'
  );
  t.deepEqual(
    ['I', 'XV'].map(cmp),
    [100000, 100000],
    'comparative: 2025-26, revenue and profit 100,000'
  );
  const priorYear = await form('IN-SCH3-PL', {
    fromDate: '2025-04-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    pl.lines.map((l: Any) => l.amounts.comparative),
    priorYear.lines.map((l: Any) => l.amounts.current),
    "the comparative column is the prior year's current column"
  );
  t.deepEqual(
    [
      pl.coverage.unmapped,
      pl.coverage.overlapping,
      pl.coverage.oneSided,
      pl.leftOut,
    ],
    [[], [], [], []],
    'every income and expense account maps to one line'
  );
});

test('balance sheet: equity and liabilities = assets, by hand', async (t) => {
  const bs = await form('IN-SCH3-BS', { asOf: '2027-03-31' });
  const cur = (code: string) => n(amounts(bs, code).current);
  const open = (code: string) => n(amounts(bs, code).opening);
  t.deepEqual(
    bs.checks.map((c: Any) => [c.id, c.ties, c.difference]),
    [['equity-liabilities-equal-assets', true, '0.00']],
    'I.T = II.T, in both columns'
  );
  // Reserves 100,000 + 63,000 (not closed); CGST and SGST 9,000 + 18,000 −
  // 900 each; income tax 5,000; customer B's advance 20,000.
  t.deepEqual(
    ['I.1.a', 'I.1.b', 'I.3.a', 'I.4.a', 'I.4.b', 'I.4.c', 'I.T'].map(cur),
    [1000000, 163000, 500000, 7000, 0, 77200, 1747200],
    'equity and liabilities'
  );
  // Bank: 1,000,000 + 50,000 − 11,800 + 500,000 + 20,000 − 300,000 −
  // 25,000 − 60,000; customer A: 118,000 − 50,000 + 236,000.
  t.deepEqual(
    ['II.1.a.i', 'II.2.c', 'II.2.d', 'II.2.f', 'II.T'].map(cur),
    [270000, 304000, 1173200, 0, 1747200],
    'assets'
  );
  t.deepEqual(
    ['I.1.a', 'I.1.b', 'I.4.c', 'I.T', 'II.2.c', 'II.2.d', 'II.T'].map(open),
    [1000000, 100000, 18000, 1118000, 118000, 1000000, 1118000],
    'the previous year end (opening column)'
  );
  const bank = bs.lines
    .find((l: Any) => l.code === 'I.4.a')
    .trace[0].terms.flatMap((x: Any) => x.accounts)
    .map((a: Any) => [a.account, a.amount]);
  t.deepEqual(
    bank,
    [['Sch3 Bank B', '7000.00']],
    'the overdrawn bank the company added: a short-term borrowing'
  );
  const advances = bs.lines
    .find((l: Any) => l.code === 'I.4.c')
    .trace[0].terms.flatMap((x: Any) => x.accounts)
    .filter((a: Any) => a.party)
    .map((a: Any) => [a.account, a.party, a.amount]);
  t.deepEqual(
    advances,
    [['Debtors', 'Sch3 Customer B', '20000.00']],
    "customer B's advance: other current liabilities, by party"
  );
  t.deepEqual(
    [
      bs.coverage.unmapped,
      bs.coverage.overlapping,
      bs.coverage.oneSided,
      bs.leftOut,
    ],
    [[], [], [], []],
    'every account in the India chart maps to a line'
  );
});

test('after the year is closed: the balance sheet and the profit are unchanged', async (t) => {
  const before = await form('IN-SCH3-BS', { asOf: '2027-03-31' });
  const out = await write('create_draft_closing_entries', {
    toDate: '2027-03-31',
    retainedEarningsAccount: 'Reserves and Surplus',
  });
  await post(
    out.drafts.map((d: Any) => ({ schemaName: d.schemaName, name: d.name }))
  );
  const after = await form('IN-SCH3-BS', { asOf: '2027-03-31' });
  t.deepEqual(
    after.lines.map((l: Any) => l.amounts.current),
    before.lines.map((l: Any) => l.amounts.current),
    'the balance sheet: unchanged, line by line'
  );
  const pl = await form('IN-SCH3-PL', {
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
  });
  t.equal(
    n(amounts(pl, 'XV').current),
    63000,
    'the profit: closing entries left out'
  );
  t.ok(pl.checks[0].ties, 'and its check still ties');
});

test('verifier-2 r16 notes: a payable a company adds is a trade payable; gains are other income', async (t) => {
  // 2027-28, after 2026-27 was closed: a payable account under Accounts
  // Payable (rent owed to the supplier on it, and an advance paid to another
  // supplier on it), an exchange gain and a loss on an asset's disposal.
  await account(
    'Sch3 Import Creditors',
    'Accounts Payable',
    'Liability',
    'Payable'
  );
  await write('create_party', { name: 'Sch3 Supplier B', role: 'Supplier' });
  await post([
    await je('2027-05-10', 'RENT-2', [
      { account: 'Office Rent', debit: '4000' },
      {
        account: 'Sch3 Import Creditors',
        party: 'Sch3 Supplier',
        credit: '4000',
      },
    ]),
    await je('2027-05-12', 'ADV-S', [
      {
        account: 'Sch3 Import Creditors',
        party: 'Sch3 Supplier B',
        debit: '1500',
      },
      { account: 'Bank', credit: '1500' },
    ]),
    await je('2027-06-30', 'FX-1', [
      { account: 'Bank', debit: '3000' },
      { account: 'Exchange Gain/Loss', credit: '3000' },
    ]),
    await je('2027-07-31', 'DISP-1', [
      { account: 'Gain/Loss on Asset Disposal', debit: '1200' },
      { account: 'Bank', credit: '1200' },
    ]),
  ]);

  const pl = await form('IN-SCH3-PL', {
    fromDate: '2027-04-01',
    toDate: '2028-03-31',
  });
  const cur = (code: string) => n(amounts(pl, code).current);
  t.equal(cur('II'), 3000, 'II: the net exchange gain is other income');
  t.equal(
    cur('IV.g'),
    5200,
    'IV.g: the rent 4,000 and the net loss on disposal 1,200'
  );
  t.equal(cur('XV'), 3000 - 5200, 'XV');
  t.ok(
    pl.checks.every((c: Any) => c.ties),
    'XV = get_profit_and_loss'
  );
  t.deepEqual(
    [pl.coverage.unmapped, pl.coverage.overlapping, pl.coverage.oneSided],
    [[], [], []],
    'P&L coverage still clean'
  );
  t.deepEqual(
    taken(pl, 'II').filter((a: string) => a.includes('Gain/Loss')),
    ['Exchange Gain/Loss'],
    'II takes the gain, not the loss'
  );
  t.deepEqual(
    taken(pl, 'IV.g').filter((a: string) => a.includes('Gain/Loss')),
    ['Gain/Loss on Asset Disposal'],
    'IV.g takes the loss, not the gain'
  );

  const bs = await form('IN-SCH3-BS', { asOf: '2028-03-31' });
  const bsCur = (code: string) => n(amounts(bs, code).current);
  t.deepEqual(
    taken(bs, 'I.4.b').filter((a: string) => a.includes('Import')),
    ['Sch3 Import Creditors|Sch3 Supplier'],
    'I.4.b: the added payable account, per party'
  );
  t.deepEqual(
    taken(bs, 'II.2.e').filter((a: string) => a.includes('Import')),
    ['Sch3 Import Creditors|Sch3 Supplier B'],
    'II.2.e: the advance to the other supplier on it'
  );
  t.deepEqual(
    [...taken(bs, 'I.4.c'), ...taken(bs, 'II.2.f')].filter((a: string) =>
      a.includes('Import')
    ),
    [],
    'not in other current liabilities or assets'
  );
  const moved = (code: string) =>
    n(amounts(bs, code).current) - n(amounts(bs, code).opening);
  t.deepEqual(
    [moved('I.4.b'), moved('II.2.e'), moved('I.4.c')],
    [4000, 1500, 0],
    'since 2027-03-31: trade payables +4,000, advances +1,500, other current liabilities unchanged'
  );
  t.equal(bsCur('I.T'), bsCur('II.T'), 'I.T = II.T');
  t.deepEqual(
    [bs.coverage.unmapped, bs.coverage.overlapping, bs.coverage.oneSided],
    [[], [], []],
    'BS coverage still clean'
  );
});

test('Payroll Payable: in credit an other current liability, in debit an other current asset', async (t) => {
  // 2028-29: salary accrued (Payroll Payable in credit), then paid with an
  // advance on next month's (in debit).
  await post([
    await je('2028-05-31', 'PAY-ACC', [
      { account: 'Salary', debit: '2000' },
      { account: 'Payroll Payable', credit: '2000' },
    ]),
    await je('2028-06-15', 'PAY-ADV', [
      { account: 'Payroll Payable', debit: '2500' },
      { account: 'Bank', credit: '2500' },
    ]),
  ]);
  const at = (asOf: string) => form('IN-SCH3-BS', { asOf });
  const may = await at('2028-05-31');
  const june = await at('2028-06-30');
  const payroll = (out: Any, code: string) =>
    taken(out, code).filter((a: string) => a.startsWith('Payroll Payable'));
  t.deepEqual(
    [payroll(may, 'I.4.c'), payroll(may, 'II.2.f'), payroll(may, 'I.4.b')],
    [['Payroll Payable'], [], []],
    'accrued (credit 2,000): I.4.c other current liabilities, not trade payables'
  );
  t.deepEqual(
    [payroll(june, 'II.2.f'), payroll(june, 'II.2.e'), payroll(june, 'I.4.c')],
    [['Payroll Payable'], [], []],
    'advanced (debit 500): II.2.f other current assets, not advances to suppliers'
  );
  const line = (out: Any, code: string) =>
    out.lines
      .find((l: Any) => l.code === code)
      .trace.filter((c: Any) => c.column === 'current')
      .flatMap((c: Any) => c.terms ?? [])
      .flatMap((x: Any) => x.accounts)
      .filter((a: Any) => a.account === 'Payroll Payable')
      .map((a: Any) => n(a.amount));
  t.deepEqual(
    [line(may, 'I.4.c'), line(june, 'II.2.f')],
    [[2000], [500]],
    'the amounts'
  );
  t.ok(may.checks[0].ties && june.checks[0].ties, 'I.T = II.T at both dates');
});

test('list, applies, and the CSV', async (t) => {
  const list = await read('list_statutory_forms', {});
  t.deepEqual(
    list.forms
      .filter((f: Any) => f.country === 'India')
      .map((f: Any) => [
        f.id,
        f.applies,
        f.status,
        f.checks.map((c: Any) => c.lines),
      ]),
    [
      ['IN-SCH3-BS', true, 'preview', [['I.T', 'II.T']]],
      ['IN-SCH3-PL', true, 'preview', [['XV', 'PL']]],
      ['IN-GSTR-3B', true, 'preview', []],
    ],
    'all three apply to an India company (GSTR-3B since #24), previews, with their checks'
  );
  t.deepEqual(
    list.forms
      .filter((f: Any) => f.country === 'Vietnam')
      .map((f: Any) => f.applies),
    // #108 (r121): with B01b-DNN and B09-DNN's outline and seven tables;
    // #110 part 2 (core2 r123): Circular 99's B01-DN, B02-DN, B03-DN;
    // core2 r125: B09-DN's outline and eight tables; #116 (116-4): Circular
    // 58's B01-DNSN and B02-DNSN; core2 r135: Circular 99's interim
    // B01a-DN, B02a-DN, B03a-DN; core2 r136: B01b/B02b/B03b-DN, B09a-DN.
    // Task vn10: B09-DNN's seven more tables (#108), B09-DN's ten (#110).
    Array(51).fill(false),
    'the Vietnam forms do not (B01a, B01b, B02, B03, B09, F01; B01-DN, B02-DN, B03-DN)'
  );
  const csv = (await form('IN-SCH3-BS', { asOf: '2027-03-31', format: 'csv' }))
    .csv as string;
  const rows = csv.trim().split('\n');
  t.ok(rows[0].includes('PREVIEW'), 'the title says preview');
  t.equal(
    rows[2],
    'Particulars,Code,Note No.,Figures as at the end of the current reporting period,Figures as at the end of the previous reporting period',
    'the header'
  );
  t.deepEqual(
    rows.slice(3).map((r) => cells(r)[1]),
    [
      'I.1.a',
      'I.1.b',
      'I.1.c',
      'I.1',
      'I.2',
      'I.3.a',
      'I.3.b',
      'I.3.c',
      'I.3.d',
      'I.3',
      'I.4.a',
      'I.4.b',
      'I.4.c',
      'I.4.d',
      'I.4',
      'I.T',
      'II.1.a.i',
      'II.1.a.ii',
      'II.1.a.iii',
      'II.1.a.iv',
      'II.1.a',
      'II.1.b',
      'II.1.c',
      'II.1.d',
      'II.1.e',
      'II.1',
      'II.2.a',
      'II.2.b',
      'II.2.c',
      'II.2.d',
      'II.2.e',
      'II.2.f',
      'II.2',
      'II.T',
    ],
    'the line codes, in order'
  );
  const plCsv = (
    await form('IN-SCH3-PL', {
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      format: 'csv',
    })
  ).csv as string;
  t.equal(
    plCsv.trim().split('\n')[2],
    'Particulars,Code,Note No.,Figures for the current reporting period,Figures for the previous reporting period',
    'the P&L header'
  );
});

closeTestFyo(fyo, __filename);
