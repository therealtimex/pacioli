/**
 * Year-end revaluation of open foreign-currency invoices (#5 follow-up,
 * lead's design): create_draft_revaluation { invoices: true } on a synthetic
 * Vietnamese (TT133, VND) company with a USD customer and a USD supplier.
 *
 * - Each open invoice is revalued at what it still owes at the date (in
 *   USD), by its side's rate (receivable for a sales invoice, payable for a
 *   purchase invoice): round(USD owed × rate) − its book value, on its own
 *   receivable or payable account, naming it, against 4131; 4131's net to
 *   515 / 635.
 * - What it owes in USD does not change; its book value and its company
 *   outstanding do. A payment in January books only the difference since
 *   31 December, and the invoice ends at zero in both currencies.
 * - Guards: a revaluation drafted before a December receipt is stale at
 *   submit; a credit note after a revaluation is refused; the invoice
 *   cannot be cancelled while the revaluation stands; a second run for the
 *   same date changes nothing; a hand-made company-only line on a foreign
 *   invoice stays refused.
 *
 * Figures computed here (VND has no minor unit). All names and figures are
 * made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-reval-invoices-0123';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const who = { agentId: 'reval-agent', reason: 'revaluation test' };
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) => {
  try {
    return (await invokeAgentTool(fyo, tool, input)).result as Any;
  } catch (err) {
    if (err instanceof AgentToolError) err.message = `${tool}: ${err.message}`;
    throw err;
  }
};
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: `rv-${tool}-${++seq}`, ...who, ...input });
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    return err as AgentToolError;
  }
  throw new Error(`${tool} was not refused`);
};
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
async function approved(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  return req.approval.id as string;
}
async function post(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length)
    throw new Error(JSON.stringify(out).slice(0, 600));
}
/** Live ledger rows of a document, per account: debit − credit. */
async function rowsOf(referenceType: string, referenceName: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceType, referenceName, reverted: false },
  })) as Any[];
  const out: Record<string, string> = {};
  for (const r of rows) {
    const net = fyo.pesa(String(r.debit)).sub(fyo.pesa(String(r.credit)));
    out[r.account] = moneyToString(
      out[r.account] ? fyo.pesa(out[r.account]).add(net) : net
    );
  }
  return out;
}
async function invoiceState(schemaName: string, name: string) {
  const tool =
    schemaName === 'SalesInvoice'
      ? 'list_outstanding_invoices'
      : 'list_outstanding_purchase_invoices';
  const list = await read(tool, {});
  const row = (list.invoices as Any[]).find((r) => r.name === name);
  return {
    base: moneyToString(await fyo.getValue(schemaName, name, 'outstandingAmount')),
    foreign: row?.foreign?.outstanding ?? '0.00',
  };
}

/** get_period_close_check for 2026: the open foreign invoices not revalued. */
async function notRevalued(): Promise<string[]> {
  const out = await read('get_period_close_check', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  return ((out.yearEnd?.foreignInvoicesNotRevalued ?? []) as Any[])
    .map((i) => `${String(i.name)} ${String(i.currency)} ${String(i.owed)}`)
    .sort();
}

const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
const docs: Record<string, string> = {};

test('setup: a TT133 company, a USD customer and supplier, 4131', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Đánh Giá Lại Thử',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[]) {
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  }
  for (const [c, parent, name] of [
    ['1121-02', '1121', 'Ngân hàng B (VND)'],
    ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)'],
    ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)'],
  ] as const) {
    const out = await createSubAccount(fyo, { parent, code: c, name });
    code.set(c, out.name);
  }
  await write('update_accounting_settings', {
    exchangeGainAccount: acc('515-05'),
    exchangeLossAccount: acc('635-05'),
    exchangeRevaluationAccount: '4131',
    enablePartialPayment: true,
  });
  await write('create_party', { name: 'Harbor Imports LLC', role: 'Customer', currency: 'USD' });
  await write('create_party', { name: 'Pacific Parts Inc', role: 'Supplier', currency: 'USD' });
  await write('create_item', {
    name: 'Export Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('632'),
    tax: null,
  });
  const si = await write('create_draft_sales_invoice', {
    party: 'Harbor Imports LLC',
    date: '2026-11-10',
    receivableAccount: acc('131'),
    exchangeRate: '25000',
    items: [{ item: 'Export Service', quantity: 1, rate: '1000.00', tax: null }],
  });
  const pi = await write('create_draft_purchase_invoice', {
    party: 'Pacific Parts Inc',
    date: '2026-11-20',
    payableAccount: acc('331'),
    exchangeRate: '25300',
    items: [{ item: 'Export Service', quantity: 1, rate: '500.00', tax: null }],
  });
  docs.si = si.name;
  docs.pi = pi.name;
  await post([
    { schemaName: 'SalesInvoice', name: docs.si },
    { schemaName: 'PurchaseInvoice', name: docs.pi },
  ]);
  t.deepEqual(
    [si.baseGrandTotal, pi.baseGrandTotal],
    ['25000000.00', '12650000.00'],
    'USD 1000 at 25,000 and USD 500 at 25,300'
  );
});

test('rates: one for both sides, or receivable and payable; nothing else', async (t) => {
  const half = await refused('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', receivable: '25400' }],
  });
  const both = await refused('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', rate: '25400', receivable: '25400', payable: '25600' }],
  });
  t.deepEqual(
    [half.code, both.code],
    ['VALIDATION_ERROR', 'VALIDATION_ERROR'],
    'a receivable rate alone, or a rate with the two sides: refused'
  );
  const noEur = await refused('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'EUR', rate: '27000' }],
  });
  t.equal(noEur.details?.fxCode, 'EXCHANGE_RATE_REQUIRED', 'no USD rate for the open USD invoices: refused');
});

test('stale: a revaluation drafted before a December receipt does not post', async (t) => {
  // One rate for both sides (allowed).
  const r1 = await write('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', rate: '25400' }],
  });
  docs.r1 = r1.journalEntry.name;
  await approved('JournalEntry', docs.r1);

  // A receipt of USD 400 at 25,200 on 5 December: book value pro rata
  // 10,000,000, cash 10,080,000, gain 80,000.
  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: docs.si,
    amount: '400.00',
    exchangeRate: '25200',
    date: '2026-12-05',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Bank',
    referenceId: 'UNC-1205',
    clearanceDate: '2026-12-05',
  });
  await post([{ schemaName: 'JournalEntry', name: pay.journalEntry.name }]);
  t.deepEqual(
    await rowsOf('JournalEntry', pay.journalEntry.name),
    { [acc('1121-02')]: '10080000.00', [acc('131')]: '-10000000.00', [acc('515-05')]: '-80000.00' },
    'the December receipt: book 10,000,000, cash 10,080,000, gain 80,000'
  );
  const stale = await refused('submit_document', { schemaName: 'JournalEntry', name: docs.r1 });
  t.equal(stale.details?.fxCode ?? stale.details?.coreCode, 'REVALUATION_STALE', 'the earlier draft is stale at submit');
  t.equal(await fyo.getValue('JournalEntry', docs.r1, 'submitted'), false, 'and stays a draft');
  await write('discard_draft', { schemaName: 'JournalEntry', name: docs.r1 }).catch(() => undefined);
});

test('the revaluation at 31 December: each invoice by its side, 4131 net to 515', async (t) => {
  t.deepEqual(
    await notRevalued(),
    [`${docs.pi} USD 500.00`, `${docs.si} USD 600.00`].sort(),
    'the year-end check lists both open invoices as not revalued yet'
  );
  const out = await write('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', receivable: '25400', payable: '25600' }],
  });
  docs.r2 = out.journalEntry.name;
  const lineOf = (name: string) => (out.lines as Any[]).find((l) => l.invoice?.name === name);
  const s = lineOf(docs.si);
  const p = lineOf(docs.pi);
  t.deepEqual(
    [s.side, s.foreignBalance, s.bookBalance, s.rate, s.revalued, s.difference],
    ['receivable', '600.00', '15000000', '25400', '15240000', '240000'],
    'the sales invoice: USD 600 owed, book 15,000,000, at 25,400 = 15,240,000: +240,000'
  );
  t.deepEqual(
    [p.side, p.foreignBalance, p.bookBalance, p.rate, p.revalued, p.difference],
    ['payable', '-500.00', '-12650000', '25600', '-12800000', '-150000'],
    'the purchase invoice: USD 500 owed, book 12,650,000, at 25,600 = 12,800,000: −150,000'
  );
  t.equal(out.net, '90000', 'net gain 90,000 (VND: no minor unit)');
  await approved('JournalEntry', docs.r2);
  const posted = await write('submit_document', { schemaName: 'JournalEntry', name: docs.r2 });
  t.equal(posted.journalEntry?.status ?? posted.status, 'Submitted', 'posted');
  const rows = await rowsOf('JournalEntry', docs.r2);
  t.deepEqual(
    [rows[acc('131')], rows[acc('331')], rows[acc('4131')] ?? '0.00', rows[acc('515-05')]],
    ['240000.00', '-150000.00', '0.00', '-90000.00'],
    'Dr 131 240,000; Cr 331 150,000; 4131 nets to 0; Cr 515 90,000'
  );
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'party', 'referenceType', 'referenceName', 'fxAdjustment'],
    filters: { parent: docs.r2, referenceName: ['in', [docs.si, docs.pi]] },
  })) as Any[];
  t.deepEqual(
    lines.map((l) => [l.referenceName, l.party, Boolean(l.fxAdjustment)]).sort(),
    [
      [docs.pi, 'Pacific Parts Inc', true],
      [docs.si, 'Harbor Imports LLC', true],
    ].sort(),
    'each invoice line names the invoice and its party, company amount only'
  );
  t.deepEqual(
    [await invoiceState('SalesInvoice', docs.si), await invoiceState('PurchaseInvoice', docs.pi)],
    [
      { base: '15240000.00', foreign: '600.00' },
      { base: '12800000.00', foreign: '500.00' },
    ],
    'owed in USD unchanged; the company outstanding at the revalued book value'
  );
  t.deepEqual(await notRevalued(), [], 'revalued: the year-end check lists none');
});

test('guards after the revaluation', async (t) => {
  const again = await write('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', receivable: '25400', payable: '25600' }],
  });
  t.deepEqual(
    [again.journalEntry, (again.lines as Any[]).every((l) => Number(l.difference) === 0)],
    [null, true],
    'the same date again: nothing changes'
  );
  const note = await refused('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'PurchaseInvoice',
    invoice: docs.pi,
    date: '2027-01-05',
    lines: [{ item: 'Export Service', quantity: 1 }],
  });
  t.equal(note.details?.coreCode, 'FOREIGN_RETURN_AFTER_SETTLEMENT', 'a credit note after the revaluation: refused');
  const asked = await refused('request_approval', {
    schemaName: 'PurchaseInvoice',
    name: docs.pi,
    action: 'cancel',
  });
  t.ok(
    asked.message.includes(docs.r2),
    `nor is its cancel approved (issue 328): ${asked.message}`
  );
  const cancel = await refused('cancel_document', { schemaName: 'PurchaseInvoice', name: docs.pi });
  t.ok(
    cancel.message.includes(docs.r2),
    `the invoice cannot be cancelled while the revaluation stands (${cancel.code})`
  );
  // A hand-made company-only line against a foreign invoice: refused.
  const hand = await refused('create_draft_journal_entry', {
    date: '2027-01-03',
    lines: [
      {
        account: acc('131'),
        party: 'Harbor Imports LLC',
        against: { schemaName: 'SalesInvoice', name: docs.si },
        debit: '1000',
      },
      { account: acc('4131'), credit: '1000' },
    ],
  });
  t.ok(
    /foreign|exchangeRate|USD/.test(hand.message),
    `a hand-made base-only line on a foreign invoice: refused (${hand.code}: ${hand.message.slice(0, 110)}…)`
  );
});

test('the core: a company-only line on a foreign invoice needs a revaluation basis', async (t) => {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: new Date('2027-01-04'),
  });
  await je.append('accounts', {
    account: acc('131'),
    party: 'Harbor Imports LLC',
    referenceType: 'SalesInvoice',
    referenceName: docs.si,
    debit: fyo.pesa(1000),
    fxAdjustment: true,
  });
  await je.append('accounts', { account: acc('4131'), credit: fyo.pesa(1000) });
  let code = 'saved';
  try {
    await je.sync();
  } catch (e) {
    code = (e as { code?: string }).code ?? String(e);
  }
  t.equal(code, 'JOURNAL_REFERENCE_FOREIGN_AMOUNT', 'without revaluationBasis: refused by the core');
});

test('January: each payment books only the difference since 31 December; zero in both currencies', async (t) => {
  // The rest of the sale, USD 600 at 25,100: book 15,240,000, cash
  // 15,060,000, loss 180,000 (against 25,400, not the invoice's 25,000).
  const rest = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: docs.si,
    amount: '600.00',
    exchangeRate: '25100',
    date: '2027-01-15',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Bank',
    referenceId: 'UNC-0115',
    clearanceDate: '2027-01-15',
  });
  // The bill, USD 500 at 25,500: book 12,800,000, cash 12,750,000, gain
  // 50,000 (against 25,600).
  const bill = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: docs.pi,
    amount: '500.00',
    exchangeRate: '25500',
    date: '2027-01-20',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Bank',
    referenceId: 'UNC-0120',
    clearanceDate: '2027-01-20',
  });
  await post([
    { schemaName: 'JournalEntry', name: rest.journalEntry.name },
    { schemaName: 'JournalEntry', name: bill.journalEntry.name },
  ]);
  t.deepEqual(
    await rowsOf('JournalEntry', rest.journalEntry.name),
    { [acc('1121-02')]: '15060000.00', [acc('131')]: '-15240000.00', [acc('635-05')]: '180000.00' },
    'the rest of the sale: book 15,240,000 (revalued), loss 180,000'
  );
  t.deepEqual(
    await rowsOf('JournalEntry', bill.journalEntry.name),
    { [acc('331')]: '12800000.00', [acc('1121-02')]: '-12750000.00', [acc('515-05')]: '-50000.00' },
    'the bill: book 12,800,000 (revalued), gain 50,000'
  );
  t.deepEqual(
    [await invoiceState('SalesInvoice', docs.si), await invoiceState('PurchaseInvoice', docs.pi)],
    [
      { base: '0.00', foreign: '0.00' },
      { base: '0.00', foreign: '0.00' },
    ],
    'both invoices owe nothing in either currency'
  );
  for (const [party, account] of [
    ['Harbor Imports LLC', acc('131')],
    ['Pacific Parts Inc', acc('331')],
  ]) {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { party, account, reverted: false },
    })) as Any[];
    const net = rows.reduce(
      (a, r) => a.add(fyo.pesa(String(r.debit))).sub(fyo.pesa(String(r.credit))),
      fyo.pesa(0)
    );
    t.equal(moneyToString(net), '0.00', `${party}: ${account} nets to zero in the ledger`);
  }
});

test('a receipt dated after the revaluation: refused until the revaluation is posted first (verifier-2 r11)', async (t) => {
  // USD 300 at 25,000 (7,500,000), dated in November.
  const si3 = await write('create_draft_sales_invoice', {
    party: 'Harbor Imports LLC',
    date: '2026-11-25',
    receivableAccount: acc('131'),
    exchangeRate: '25000',
    items: [{ item: 'Export Service', quantity: 1, rate: '300.00', tax: null }],
  });
  docs.si3 = si3.name;
  await post([{ schemaName: 'SalesInvoice', name: docs.si3 }]);
  t.deepEqual(
    await notRevalued(),
    [`${docs.si3} USD 300.00`],
    'posted after the revaluation: the year-end check lists it (the other two were covered)'
  );
  const rates = [{ currency: 'USD', receivable: '25400', payable: '25600' }];
  // The revaluation drafted and approved (SI3: 300 × 25,400 − 7,500,000 =
  // +120,000; the other two were revalued already and are 0).
  const r3 = await write('create_draft_revaluation', { date: '2026-12-31', invoices: true, rates });
  t.deepEqual(
    (r3.lines as Any[]).filter((l) => l.difference !== '0').map((l) => [l.invoice?.name, l.difference]),
    [[docs.si3, '120000']],
    'drafted: only the new invoice moves, +120,000'
  );
  await approved('JournalEntry', r3.journalEntry.name);
  // Then the January receipt posts first.
  const receipt = async (ref: string) =>
    write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: docs.si3,
      amount: '300.00',
      exchangeRate: '25600',
      date: '2027-01-08',
      cashAccount: acc('1121-02'),
      paymentMethod: 'Bank',
      referenceId: ref,
      clearanceDate: '2027-01-08',
    });
  const early = await receipt('UNC-0108-A');
  await post([{ schemaName: 'JournalEntry', name: early.journalEntry.name }]);
  const stale = await refused('submit_document', { schemaName: 'JournalEntry', name: r3.journalEntry.name });
  t.deepEqual(
    [stale.details?.fxCode ?? stale.details?.coreCode, stale.message.includes(early.journalEntry.name)],
    ['REVALUATION_STALE', true],
    'the approved revaluation does not post: the receipt dated after it is named'
  );
  const fresh = await refused('create_draft_revaluation', { date: '2026-12-31', invoices: true, rates });
  t.deepEqual(
    [fresh.details?.fxCode, fresh.message.includes(docs.si3), fresh.message.includes(early.journalEntry.name)],
    ['REVALUATION_LATER_SETTLEMENT', true, true],
    'a new draft is refused, naming the invoice and the later receipt'
  );

  // The way through: cancel the receipt, revalue, receive again.
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: early.journalEntry.name,
    action: 'cancel',
  });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  await write('cancel_document', { schemaName: 'JournalEntry', name: early.journalEntry.name });
  const r4 = await write('create_draft_revaluation', { date: '2026-12-31', invoices: true, rates });
  await approved('JournalEntry', r4.journalEntry.name);
  await write('submit_document', { schemaName: 'JournalEntry', name: r4.journalEntry.name });
  t.deepEqual(
    await invoiceState('SalesInvoice', docs.si3),
    { base: '7620000.00', foreign: '300.00' },
    'revalued: USD 300 owed, book 7,620,000'
  );
  t.deepEqual(await notRevalued(), [], 'and the year-end check lists none again');
  const again = await receipt('UNC-0108-B');
  await post([{ schemaName: 'JournalEntry', name: again.journalEntry.name }]);
  t.deepEqual(
    await rowsOf('JournalEntry', again.journalEntry.name),
    { [acc('1121-02')]: '7680000.00', [acc('131')]: '-7620000.00', [acc('515-05')]: '-60000.00' },
    'received again: book 7,620,000, cash 7,680,000, gain 60,000 (only since 31 December)'
  );
  t.deepEqual(await invoiceState('SalesInvoice', docs.si3), { base: '0.00', foreign: '0.00' }, 'nothing owed in either currency');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { party: 'Harbor Imports LLC', account: acc('131'), reverted: false },
  })) as Any[];
  const net = rows.reduce((a, r) => a.add(fyo.pesa(String(r.debit))).sub(fyo.pesa(String(r.credit))), fyo.pesa(0));
  t.equal(moneyToString(net), '0.00', "the customer's 131 nets to zero");
});

test('the year-end reminder: each of its two skips, alone (lead r5)', async (t) => {
  const invoice = async (date: string, rate: string, amount: string) => {
    const si = await write('create_draft_sales_invoice', {
      party: 'Harbor Imports LLC',
      date,
      receivableAccount: acc('131'),
      exchangeRate: rate,
      items: [{ item: 'Export Service', quantity: 1, rate: amount, tax: null }],
    });
    await post([{ schemaName: 'SalesInvoice', name: si.name }]);
    return si.name as string;
  };
  // At the closing receivable rate: no difference, so no line.
  const flat = await invoice('2026-12-10', '25400', '200.00');
  // At 25,000: +40,000 at 25,400, so a line names it.
  const moved = await invoice('2026-12-12', '25000', '100.00');
  t.deepEqual(
    await notRevalued(),
    [`${flat} USD 200.00`, `${moved} USD 100.00`].sort(),
    'both posted after the last revaluation: listed'
  );
  const r5 = await write('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', receivable: '25400', payable: '25600' }],
  });
  t.deepEqual(
    (r5.lines as Any[])
      .filter((l) => [flat, moved].includes(l.invoice?.name))
      .map((l) => [l.invoice.name, l.difference])
      .sort(),
    [
      [flat, '0'],
      [moved, '40000'],
    ].sort(),
    'the revaluation: no difference on one, +40,000 on the other'
  );
  await approved('JournalEntry', r5.journalEntry.name);
  await write('submit_document', { schemaName: 'JournalEntry', name: r5.journalEntry.name });
  t.deepEqual(
    await notRevalued(),
    [],
    'posted: neither listed (the flat one by "posted before the revaluation", no line names it)'
  );
  // The named one's ledger rows stamped after the revaluation: only the
  // "named by a revaluation line" skip keeps it off the list.
  // Ledger rows change only through an audited ledger migration.
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: moved },
  })) as Any[];
  await runLedgerMigration(
    fyo,
    { name: 'test-restamp', reason: 'pin the named skip alone', by: 'test' },
    async (writer) => {
      for (const r of rows) {
        await writer.update({ name: r.name, created: '2099-01-01T00:00:00.000Z' });
      }
    }
  );
  t.deepEqual(await notRevalued(), [], 'stamped later but named by the revaluation: not listed');
});

test('cleanup', async () => {
  await fyo.close();
});
