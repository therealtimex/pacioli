/**
 * Pacioli (task rd2, #133, the lead's decision 12-14): create_draft_credit_note
 * for an invoice whose line takes its discount as an amount off each unit.
 * The tool refused such invoices ("only percentage discounts can be
 * returned"); since rd1 the core takes the amount per unit returned, so a
 * part of the line takes its share. Each note here goes through the tool,
 * the approval and submit_document, and is checked for:
 * - posting: totals, tax and the ledger are the original's share;
 * - approval content: what the approver signs carries the discount;
 * - the printed note: the line's discount, said to be per unit.
 *
 * A synthetic US company, 9% tax; every name and figure is made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { getPdfEngine } from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-rd2-discount-amt-01';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const call = (tool: string, input: Record<string, unknown> = {}) =>
  invokeAgentTool(fyo, tool, input);
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await call(tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `rd2-${tool}-${++seq}`,
    agentId: 'rd2-agent',
    reason: 'rd2 test',
    ...input,
  });

/** Approve and post; returns what the approver signed. */
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName, name });
  return req.approval.snapshot as Any;
}

async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    out[r.account] =
      (out[r.account] ?? 0) + fyo.pesa(r.debit).sub(fyo.pesa(r.credit)).float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

async function totals(schemaName: string, name: string) {
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['netTotal', 'grandTotal', 'outstandingAmount'],
    filters: { name },
  })) as Any[];
  return {
    net: Number(row.netTotal),
    grand: Number(row.grandTotal),
    outstanding: Number(row.outstandingAmount),
  };
}

/**
 * Posted through the approval: line 1, 2 × 1,000 with 100 off each unit;
 * line 2, 1 × 500 without a discount; both 9% (the tools take a discount
 * only from a pricing rule, so the draft is the core's own).
 */
async function postedInvoice(schemaName: 'SalesInvoice' | 'PurchaseInvoice') {
  const draft = fyo.doc.getNewDoc(schemaName, {
    party: 'RD Party',
    account: schemaName === 'SalesInvoice' ? 'Debtors' : 'Creditors',
    date: parseCalendarDate('2026-03-10'),
    items: [
      {
        item: 'RD Service',
        quantity: 2,
        rate: fyo.pesa(1000),
        tax: 'RD9',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(100),
      },
      { item: 'RD Extra', quantity: 1, rate: fyo.pesa(500), tax: 'RD9' },
    ],
  });
  await draft.runFormulas();
  await draft.sync();
  await post(schemaName, draft.name!);
  return draft.name!;
}

async function printed(schemaName: string, name: string) {
  const model = await printModel(fyo, schemaName as Any, name);
  const out = await getPdfEngine().render(model, { fontDirs: [] });
  return { model, texts: out.texts as string[] };
}

test('setup: a US company, 9% tax, a party, two services, discounting on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Discount Amount Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc('Account', {
      name: 'RD Tax',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'RD9',
      details: [{ account: 'RD Tax', rate: 9 }],
    })
    .sync();
  await write('create_party', { name: 'RD Party', role: 'Both' });
  for (const name of ['RD Service', 'RD Extra']) {
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  }
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  t.pass('ready');
});

let sale = '';

test('rd2: the sale posts 100 off each of 2 units', async (t) => {
  sale = await postedInvoice('SalesInvoice');
  // 2,000 − 200 + 500 = 2,300 net of discount; tax 9% = 207.
  t.deepEqual(
    await totals('SalesInvoice', sale),
    { net: 2500, grand: 2507, outstanding: 2507 },
    'net 2,500, grand 2,507'
  );
  t.deepEqual(
    await ledger(sale),
    { Debtors: 2507, Discounts: 200, Sales: -2500, 'RD Tax': -207 },
    'Dr Debtors 2,507, Dr Discounts 200; Cr Sales 2,500, Cr tax 207'
  );
});

test('rd2: a partial credit note (1 of 2 units) takes the line its share', async (t) => {
  const note = await write('create_draft_credit_note', {
    returnReason: 'One unit returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: sale,
    date: '2026-03-20',
    lines: [{ item: 'RD Service', quantity: 1 }],
  });
  t.equal(note.items.length, 1, 'one line');
  t.deepEqual(
    note.items[0].discount,
    { amount: '100.00', perUnit: true },
    'the line keeps 100 off each unit, said per unit'
  );
  t.equal(note.items[0].discountedAmount, '-900.00', 'the line: −900');
  t.notOk(note.creditNote.completesReturn, 'it does not complete the return');

  const signed = await post('SalesInvoice', note.name);
  const line = signed.items[0];
  t.deepEqual(
    [line.quantity, line.rate, line.amount, line.itemDiscountAmount],
    ['-1', '1000.00', '-1000.00', '100.00'],
    'the approver signs the line with its 100 off each unit'
  );
  t.equal(signed.discountAccount, 'Discounts', 'and the discount account');

  t.deepEqual(
    await totals('SalesInvoice', note.name),
    { net: -1000, grand: -981, outstanding: 0 },
    'net −1,000, grand −981 (900 + 9% tax 81)'
  );
  t.deepEqual(
    await ledger(note.name),
    { Debtors: -981, Discounts: -100, Sales: 1000, 'RD Tax': 81 },
    'Dr Sales 1,000, Dr tax 81; Cr Discounts 100, Cr Debtors 981'
  );
  t.equal(
    (await totals('SalesInvoice', sale)).outstanding,
    1526,
    'the sale owes 2,507 − 981'
  );

  const { model, texts } = await printed('SalesInvoice', note.name);
  t.equal(model.lines[0].discount, '100.00', 'the print model: 100 per unit');
  t.ok(
    texts.includes('Discount 100.00 per unit'),
    'the printed note: "Discount 100.00 per unit" under the line'
  );
  t.ok(texts.includes('Reason: One unit returned (test)'), 'and the reason');
});

test('rd2: the rest of the sale is returned exactly', async (t) => {
  const note = await write('create_draft_credit_note', {
    returnReason: 'Rest returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: sale,
    date: '2026-03-21',
  });
  t.ok(note.creditNote.exact, 'the completing note is exact');
  t.deepEqual(
    note.items.map((i: Any) => [i.item, i.quantity, i.discount ?? null]),
    [
      ['RD Service', -1, { amount: '100.00', perUnit: true }],
      ['RD Extra', -1, null],
    ],
    'the last unit with its 100 off, and the other line'
  );
  const signed = await post('SalesInvoice', note.name);
  t.deepEqual(
    signed.items.map((i: Any) => i.itemDiscountAmount),
    ['100.00', '0.00'],
    'signed with the discount'
  );
  t.deepEqual(
    await totals('SalesInvoice', note.name),
    { net: -1500, grand: -1526, outstanding: 0 },
    'net −1,500, grand −1,526'
  );
  t.deepEqual(
    await ledger(note.name),
    { Debtors: -1526, Discounts: -100, Sales: 1500, 'RD Tax': 126 },
    'the rest of the sale reversed'
  );
  t.equal((await totals('SalesInvoice', sale)).outstanding, 0, 'owes 0');

  // The sale and its two notes net to zero on every account.
  const all = [sale, ...(await notesOf(sale))];
  const net: Record<string, number> = {};
  for (const name of all)
    for (const [k, v] of Object.entries(await ledger(name)))
      net[k] = Math.round(((net[k] ?? 0) + v) * 100) / 100;
  t.deepEqual(
    Object.entries(net).filter(([, v]) => v !== 0),
    [],
    'sale and notes net to 0'
  );

  const { texts } = await printed('SalesInvoice', note.name);
  t.equal(
    texts.filter((x) => x === 'Discount 100.00 per unit').length,
    1,
    'printed once, under the line that has it'
  );
});

async function notesOf(invoice: string) {
  return (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { returnAgainst: invoice, submitted: true },
    })) as Any[]
  ).map((r) => r.name as string);
}

test('rd2: a supplier debit note for a bill with 100 off each unit', async (t) => {
  const bill = await postedInvoice('PurchaseInvoice');
  t.deepEqual(
    await ledger(bill),
    {
      Creditors: -2507,
      Discounts: -200,
      'Cost of Goods Sold': 2500,
      'RD Tax': 207,
    },
    'the bill: Dr expense 2,500, Dr tax 207; Cr Discounts 200, Cr Creditors 2,507'
  );
  const note = await write('create_draft_credit_note', {
    returnReason: 'One unit sent back (test)',
    invoiceType: 'PurchaseInvoice',
    invoice: bill,
    date: '2026-03-20',
    lines: [{ item: 'RD Service', quantity: 1 }],
  });
  const signed = await post('PurchaseInvoice', note.name);
  t.equal(signed.items[0].itemDiscountAmount, '100.00', 'signed with it');
  t.deepEqual(
    await totals('PurchaseInvoice', note.name),
    { net: -1000, grand: -981, outstanding: 0 },
    'grand −981'
  );
  t.deepEqual(
    await ledger(note.name),
    {
      Creditors: 981,
      Discounts: 100,
      'Cost of Goods Sold': -1000,
      'RD Tax': -81,
    },
    'Dr Creditors 981, Dr Discounts 100; Cr expense 1,000, Cr tax 81'
  );
  const { texts } = await printed('PurchaseInvoice', note.name);
  t.ok(texts.includes('Discount 100.00 per unit'), 'printed per unit');
});

test('sweep: a partial credit note takes an invoice-level discount amount', async (t) => {
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'RD Party',
    account: 'Debtors',
    date: parseCalendarDate('2026-03-10'),
    setDiscountAmount: true,
    discountAmount: fyo.pesa(50),
    items: [{ item: 'RD Extra', quantity: 2, rate: fyo.pesa(500), tax: 'RD9' }],
  });
  await draft.runFormulas();
  await draft.sync();
  await post('SalesInvoice', draft.name!);
  const note = await write('create_draft_credit_note', {
    returnReason: 'Returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: draft.name,
    date: '2026-03-20',
    lines: [{ item: 'RD Extra', quantity: 1 }],
  });
  t.ok(note.name, 'a draft note was made');
  t.notOk(note.creditNote.exact, 'one of two units is a partial return');
  const saved = await fyo.doc.getDoc('SalesInvoice', note.name);
  t.equal(saved.setDiscountAmount, true, 'the core kept an amount discount');
  t.equal(
    (saved.discountAmount as { float: number }).float,
    25,
    'the note takes half of the 50 discount'
  );
  await post('SalesInvoice', note.name);
  t.deepEqual(
    await ledger(note.name),
    { Debtors: -517.75, Discounts: -25, Sales: 500, 'RD Tax': 42.75 },
    'the posted note reverses one unit and its 25 discount share'
  );
  t.end();
});

test('sweep: discount after tax remains refused by the credit-note tool', async (t) => {
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'RD Party',
    account: 'Debtors',
    date: parseCalendarDate('2026-03-10'),
    discountAfterTax: true,
    discountPercent: 5,
    items: [{ item: 'RD Extra', quantity: 1, rate: fyo.pesa(500), tax: 'RD9' }],
  });
  await draft.runFormulas();
  await draft.sync();
  await post('SalesInvoice', draft.name!);
  const refused = await call('create_draft_credit_note', {
    idempotencyKey: `rd2-after-tax-${++seq}`,
    agentId: 'rd2-agent',
    reason: 'rd2 test',
    returnReason: 'Returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: draft.name,
    date: '2026-03-20',
  }).then(
    () => null,
    (error: Any) => error
  );
  t.ok(refused, 'the tool refused the note');
  t.match(
    String(refused?.message),
    /applies its discount after tax; credit notes for such invoices can’t be made by your agent yet\. Ask the accountant how to record what is given back/,
    'the reason is clear, with a way on'
  );
  t.notOk(
    /team\/|\blead\b|finding/.test(String(refused?.message)),
    'and nothing in it is only for us (task cl1)'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
