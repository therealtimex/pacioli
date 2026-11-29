/**
 * What a document prints (#6) on a synthetic Indian company: the print model
 * of a draft, a posted sales invoice, a receipt, a credit note and a
 * cancelled purchase invoice. It holds the stored values only (checked
 * against the document view and the ledger), the watermark by status, and
 * the party's and company's addresses with their printable lines (#10).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-printmodel-01234';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'print-agent', reason: 'print test' };
let seq = 0;
const k = (label: string) => `print-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const fieldOf = (err: AgentToolError) =>
  (err.details?.field as string | undefined) ??
  (err.details?.issues as { field: string }[] | undefined)?.[0]?.field;

async function decide(id: string) {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

async function approved(
  tool: 'submit_document' | 'cancel_document',
  schemaName: string,
  name: string
) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
    ...(tool === 'cancel_document' ? { action: 'cancel' } : {}),
  });
  await decide(req.approval.id);
  return run(tool, { idempotencyKey: k('s'), ...who, schemaName, name });
}

const print = (schemaName: string, name: string) =>
  run('get_print_data', { schemaName, name });

async function documentView(schemaName: string, name: string) {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName, name },
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.document;
}

async function ledger(name: string) {
  return (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
}

const CUSTOMER_ADDRESS = {
  addressLine1: '12 Test Road',
  city: 'Bengaluru',
  state: 'Karnataka',
  postalCode: '560001',
  country: 'India',
};

test('setup: parties with contacts, items, the company contact', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    ['Print Customer', 'Customer'],
    ['Print Supplier', 'Supplier'],
  ]) {
    await run('create_party', { idempotencyKey: k('p'), ...who, name, role });
  }
  for (const name of ['Print Widget', 'Print Gadget']) {
    await run('create_item', {
      idempotencyKey: k('i'),
      ...who,
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
      rate: '100',
    });
  }
  await run('update_accounting_settings', {
    idempotencyKey: k('s'),
    ...who,
    enablePartialPayment: true,
  });
  await run('set_party_contact', {
    idempotencyKey: k('c'),
    ...who,
    party: 'Print Customer',
    email: 'buyer@print.example',
    phone: '+91 80 0000 0000',
    address: CUSTOMER_ADDRESS,
  });
  await run('set_company_contact', {
    idempotencyKey: k('c'),
    ...who,
    email: 'books@company.example',
    address: {
      addressLine1: '1 Sample Street',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'India',
    },
  });
  t.pass('ready');
});

let invoice = '';

test('a draft prints with a DRAFT watermark and its own values', async (t) => {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Print Customer',
    date: '2026-07-01',
    items: [
      { item: 'Print Widget', quantity: 3, rate: '33.33', tax: 'GST-18' },
      { item: 'Print Gadget', quantity: 1, rate: '19.99', tax: 'GST-5' },
    ],
  });
  invoice = d.name;
  const m = await print('SalesInvoice', d.name);
  t.deepEqual(
    [m.title, m.status, m.watermark],
    ['Sales Invoice', 'draft', 'DRAFT'],
    'a draft: DRAFT'
  );
  t.deepEqual(
    m.lines.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    d.items.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    'lines as drafted'
  );
  t.deepEqual(m.taxes, d.taxes, 'tax rows as drafted');
  t.deepEqual(
    [m.totals.netTotal, m.totals.grandTotal, m.totals.outstanding],
    [d.netTotal, d.grandTotal, null],
    'totals; nothing outstanding on a draft'
  );
  t.equal(m.contentHash, d.contentHash, 'the content hash approvals sign');
  t.equal(m.currency, 'INR');
  t.equal(m.exchangeRate, null, 'company currency: no rate');
  t.end();
});

test('posted: no watermark, exactly the posted values and the addresses', async (t) => {
  await approved('submit_document', 'SalesInvoice', invoice);
  const m = await print('SalesInvoice', invoice);
  t.deepEqual([m.status, m.watermark], ['submitted', null], 'no watermark');

  const doc = await documentView('SalesInvoice', invoice);
  t.deepEqual(
    m.lines.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    doc.items.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    'lines = the posted document'
  );
  t.deepEqual(m.taxes, doc.taxes, 'tax rows = the posted document');
  t.deepEqual(
    [m.totals.netTotal, m.totals.grandTotal, m.totals.outstanding],
    [doc.netTotal, doc.grandTotal, doc.outstandingAmount],
    'totals = the posted document'
  );
  t.equal(m.contentHash, doc.contentHash);

  // And the ledger: the receivable carries the grand total, each tax
  // account its row.
  const rows = await ledger(invoice);
  const debtors = rows.filter((r) => r.account === 'Debtors');
  t.equal(
    Number(debtors[0].debit).toFixed(2),
    m.totals.grandTotal,
    'grand total = the receivable debit'
  );
  for (const tax of m.taxes as Any[]) {
    const moved = rows
      .filter((r) => r.account === tax.account)
      .reduce((s, r) => s + Number(r.credit) - Number(r.debit), 0);
    t.equal(moved.toFixed(2), tax.amount, `${tax.account} = the ledger`);
  }

  t.deepEqual(
    [m.party.name, m.party.email, m.party.phone],
    ['Print Customer', 'buyer@print.example', '+91 80 0000 0000'],
    'the party'
  );
  t.deepEqual(
    m.party.address.lines,
    ['12 Test Road', 'Bengaluru 560001', 'Karnataka', 'India'],
    'the party address in India’s order'
  );
  t.equal(m.party.addressSource, 'current', 'no snapshot yet (#50)');
  t.deepEqual(
    [m.company.name, m.company.email, m.company.address.formatted],
    [
      'Test Company',
      'books@company.example',
      '1 Sample Street, Mumbai 400001, Maharashtra, India',
    ],
    'the company, from Print Settings'
  );
  t.end();
});

test('a receipt, a credit note and a cancelled purchase invoice', async (t) => {
  const inv = await print('SalesInvoice', invoice);
  const pay = await run('create_draft_payment', {
    idempotencyKey: k('pay'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice,
    amount: '50.00',
    date: '2026-07-05',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  const payName = pay.payment.name;
  t.equal((await print('Payment', payName)).watermark, 'DRAFT');
  await approved('submit_document', 'Payment', payName);
  const p = await print('Payment', payName);
  t.deepEqual(
    [p.title, p.watermark, p.payment.paymentType, p.payment.amount],
    ['Receipt', null, 'Receive', '50.00'],
    'a posted receipt'
  );
  t.deepEqual(
    p.payment.for,
    [
      {
        referenceType: 'SalesInvoice',
        referenceName: invoice,
        amount: '50.00',
      },
    ],
    'what it settles'
  );
  t.equal(p.party.name, 'Print Customer');
  t.deepEqual([p.lines, p.taxes, p.totals], [[], [], null], 'no invoice parts');
  const after = await print('SalesInvoice', invoice);
  t.equal(
    (Number(inv.totals.grandTotal) - 50).toFixed(2),
    after.totals.outstanding,
    'the invoice now prints what is still owed'
  );

  const cn = await run('create_draft_credit_note', {
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice,
    date: '2026-07-06',
    lines: [{ item: 'Print Gadget', quantity: 1 }],
  });
  await approved('submit_document', 'SalesInvoice', cn.name);
  const c = await print('SalesInvoice', cn.name);
  t.deepEqual(
    [c.title, c.returnAgainst, c.lines[0].quantity],
    ['Credit Note', invoice, -1],
    'a credit note names its invoice'
  );
  t.equal(
    c.totals.grandTotal,
    (await documentView('SalesInvoice', cn.name)).grandTotal
  );

  const bill = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Print Supplier',
    date: '2026-07-07',
    items: [{ item: 'Print Widget', quantity: 2, rate: '41.17', tax: null }],
  });
  await approved('submit_document', 'PurchaseInvoice', bill.name);
  await approved('cancel_document', 'PurchaseInvoice', bill.name);
  const b = await print('PurchaseInvoice', bill.name);
  t.deepEqual(
    [b.title, b.status, b.watermark, b.totals.grandTotal],
    ['Purchase Invoice', 'cancelled', 'CANCELLED', '82.34'],
    'a cancelled bill: CANCELLED'
  );
  t.equal(b.party.address, null, 'a party without an address');
  t.equal(b.party.addressSource, null);
  t.end();
});

test('an address changed after posting prints as it is now (until #50)', async (t) => {
  await run('set_party_contact', {
    idempotencyKey: k('c'),
    ...who,
    party: 'Print Customer',
    address: { ...CUSTOMER_ADDRESS, addressLine1: '14 Test Road' },
  });
  const m = await print('SalesInvoice', invoice);
  t.equal(m.party.address.lines[0], '14 Test Road', 'the current address');
  t.equal(m.party.addressSource, 'current');
  t.end();
});

test('refusals', async (t) => {
  const missing = await fails('get_print_data', {
    schemaName: 'SalesInvoice',
    name: 'SINV-9999',
  });
  t.deepEqual([missing.code, fieldOf(missing)], ['NOT_FOUND', 'name']);
  const je = await fails('get_print_data', {
    schemaName: 'JournalEntry',
    name: 'JV-1',
  });
  t.deepEqual([je.code, fieldOf(je)], ['VALIDATION_ERROR', 'schemaName']);
  t.ok(AGENT_TOOLS.get_print_data, 'in the manifest');
  t.end();
});

closeTestFyo(fyo, __filename);
