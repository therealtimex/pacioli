/**
 * #19, the agent side: a receipt or a shipment drafted from a posted invoice,
 * and the invoice drafted from a posted receipt or shipment, through the
 * tools; the core's refusal codes passed through; the drafts posted through
 * the usual approval; a linked document kept within its invoice (on change
 * and again at submit); the links in the document view; and stock received
 * but not billed cleared either way round. Synthetic US company.
 */
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-stock-links-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'links-agent', reason: 'stock links test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const keyed = (tool: string, key: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: key, ...who, ...input });
const write = (tool: string, input: Record<string, unknown>) =>
  keyed(tool, `stock-links-${tool}-${++seq}`, input);
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const fields = (err: Any) =>
  ((err.details?.issues ?? []) as { field: string }[]).map((i) => i.field);
const refusal = (err: Any) => [
  err.code,
  err.details?.linkCode,
  err.details?.field,
];
async function approve(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return write('submit_document', { schemaName, name });
}
const documentView = async (schemaName: string, name: string) =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName, name },
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as Any
  ).payload.document;

let unbilled = '';
let defaultLocation = '';
const unbilledBalance = async () =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account: unbilled, reverted: false },
    })) as Any[]
  ).reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);

test('setup: a US company, two stock items, a second location', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Link Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const st = await read('get_inventory_settings');
  unbilled = st.stockReceivedButNotBilled;
  defaultLocation = st.defaultLocation;
  await write('create_location', { name: 'Dock' });
  await write('create_party', { name: 'Link Supplier', role: 'Supplier' });
  await write('create_party', { name: 'Link Customer', role: 'Customer' });
  await write('create_party', { name: 'Link Both', role: 'Both' });
  for (const name of ['Sprocket', 'Flange'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
    });
  t.ok(
    unbilled && defaultLocation,
    `stock received but not billed: ${unbilled}; default location at setup: ${defaultLocation}`
  );
});

let pinv = '';
let receipt = '';

test('draft_receipt_from_invoice: refusals keep the core code; the draft is linked', async (t) => {
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Link Supplier',
    date: '2026-03-02',
    items: [{ item: 'Sprocket', quantity: 10, rate: '20.00', tax: null }],
  });
  pinv = bill.name;
  t.deepEqual(
    refusal(await fails('draft_receipt_from_invoice', { invoice: pinv })),
    ['CONFLICT', 'NOT_POSTED', 'invoice'],
    'a draft invoice: CONFLICT, linkCode NOT_POSTED'
  );
  t.deepEqual(
    refusal(
      await fails('draft_receipt_from_invoice', { invoice: 'PINV-9999' })
    ),
    ['NOT_FOUND', 'NOT_FOUND', 'invoice'],
    'no such invoice: NOT_FOUND'
  );
  await post('PurchaseInvoice', pinv);
  t.deepEqual(
    refusal(
      await fails('draft_receipt_from_invoice', {
        invoice: pinv,
        location: 'Attic',
      })
    ),
    ['NOT_FOUND', 'NOT_FOUND', 'location'],
    'an unknown location: NOT_FOUND on location'
  );

  const key = 'stock-links-receipt-once';
  const drafted = await keyed('draft_receipt_from_invoice', key, {
    invoice: pinv,
    location: 'Dock',
  });
  receipt = drafted.name;
  t.deepEqual(
    [
      drafted.schemaName,
      drafted.status,
      drafted.date,
      drafted.backReference,
      drafted.madeFrom,
    ],
    [
      'PurchaseReceipt',
      'Draft',
      '2026-03-02',
      pinv,
      { schemaName: 'PurchaseInvoice', name: pinv },
    ],
    "a draft receipt on the invoice's date, linked to it"
  );
  t.deepEqual(
    drafted.items.map((l: Any) => [l.item, l.quantity, l.location, l.rate]),
    [['Sprocket', 10, 'Dock', '20.00']],
    'the 10 not received yet, at the invoice rate'
  );
  t.ok(/request_approval/.test(drafted.next), 'the next step named');
  t.equal(
    (
      await keyed('draft_receipt_from_invoice', key, {
        invoice: pinv,
        location: 'Dock',
      })
    ).name,
    receipt,
    'the same key gives the same draft'
  );
  const twice = await fails('draft_receipt_from_invoice', {
    invoice: pinv,
    location: 'Dock',
  });
  t.deepEqual(
    [
      twice.code,
      twice.details.field,
      twice.details.drafts.map((d: Any) => d.name),
    ],
    ['CONFLICT', 'invoice', [receipt]],
    'a second draft while one is open: CONFLICT naming it'
  );
  t.deepEqual(
    (await documentView('PurchaseInvoice', pinv)).stockTransfers,
    [{ schemaName: 'PurchaseReceipt', name: receipt, status: 'Draft' }],
    "the invoice's view lists the draft receipt"
  );
});

test('a linked draft stays within its invoice: on change, and at submit', async (t) => {
  const change = (items: Any[]) =>
    write('update_draft_stock_document', {
      schemaName: 'PurchaseReceipt',
      name: receipt,
      party: 'Link Supplier',
      date: '2026-03-03',
      items,
    });
  const more = await fails('update_draft_stock_document', {
    schemaName: 'PurchaseReceipt',
    name: receipt,
    party: 'Link Supplier',
    date: '2026-03-03',
    items: [
      { item: 'Sprocket', quantity: 12, location: 'Dock', rate: '20.00' },
      { item: 'Flange', quantity: 1, location: 'Dock', rate: '5.00' },
    ],
  });
  t.deepEqual(
    [more.code, fields(more)],
    ['VALIDATION_ERROR', ['items[0].quantity', 'items[1].item']],
    '12 of the 10, and an item not on the invoice: refused by field'
  );
  // verifier-2 r50 (P1): two lines of one item are summed, 6 + 5 > 10.
  const split = await fails('update_draft_stock_document', {
    schemaName: 'PurchaseReceipt',
    name: receipt,
    party: 'Link Supplier',
    date: '2026-03-03',
    items: [
      { item: 'Sprocket', quantity: 6, location: 'Dock', rate: '20.00' },
      { item: 'Sprocket', quantity: 5, location: 'Dock', rate: '20.00' },
    ],
  });
  t.deepEqual(
    [fields(split), /11 of Sprocket/.test(split.message)],
    [['items[0].quantity'], true],
    `two lines of Sprocket, 6 + 5 of the 10: refused (${split.message})`
  );
  const six = await change([
    { item: 'Sprocket', quantity: 6, location: 'Dock', rate: '20.00' },
  ]);
  t.deepEqual(
    [six.items[0].quantity, six.backReference],
    [6, pinv],
    '6 of the 10: still linked'
  );
  await post('PurchaseReceipt', receipt);
  const inv = await documentView('PurchaseInvoice', pinv);
  t.deepEqual(
    [inv.notTransferred, inv.stockTransfers.map((d: Any) => d.status)],
    [[{ item: 'Sprocket', quantity: 4 }], ['Posted']],
    'posted: 4 left to receive'
  );

  const rest = await write('draft_receipt_from_invoice', {
    invoice: pinv,
    location: 'Dock',
    date: '2026-03-05',
  });
  t.deepEqual(
    [rest.items[0].quantity, rest.date],
    [4, '2026-03-05'],
    'the next draft: the 4 left, on the date given'
  );
  t.notOk(
    'order' in rest,
    'lead r80: a receipt made from an invoice, not an order, has no order key'
  );
  await approve('PurchaseReceipt', rest.name);
  // Another receipt of the 4 posts first (drafted in the core, not through
  // the tools, which would refuse a second open draft).
  const other = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'PurchaseInvoice',
    invoice: pinv,
    location: 'Dock',
  });
  await post('PurchaseReceipt', other.name);
  const late = await fails('submit_document', {
    schemaName: 'PurchaseReceipt',
    name: rest.name,
  });
  t.deepEqual(
    [late.code, fields(late)],
    ['BUSINESS_RULE_VIOLATION', ['items[0].quantity']],
    `approved, but the invoice has nothing left: refused at submit (${late.message})`
  );
  t.equal(
    (await documentView('PurchaseReceipt', rest.name)).status,
    'Draft',
    'nothing posted'
  );
  t.deepEqual(
    refusal(
      await fails('draft_receipt_from_invoice', {
        invoice: pinv,
        location: 'Dock',
      })
    ),
    ['BUSINESS_RULE_VIOLATION', 'NOTHING_TO_TRANSFER', 'invoice'],
    'all received: NOTHING_TO_TRANSFER (the core says so before the open draft is named)'
  );
  t.equal(
    await unbilledBalance(),
    0,
    'the invoice and its receipts clear stock received but not billed'
  );
  t.deepEqual(
    (await documentView('PurchaseReceipt', receipt)).madeFrom,
    { schemaName: 'PurchaseInvoice', name: pinv },
    "the receipt's view names its invoice"
  );
});

test('draft_invoice_from_receipt: at its rates, linked, posted; once only', async (t) => {
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Link Supplier',
    date: '2026-03-10',
    items: [{ item: 'Flange', quantity: 5, location: 'Dock', rate: '12.00' }],
  });
  await post('PurchaseReceipt', prec.name);
  t.equal(await unbilledBalance(), -60, 'received first: 60.00 not billed');
  const bill = await write('draft_invoice_from_receipt', {
    receipt: prec.name,
    date: '2026-03-12',
  });
  t.deepEqual(
    [
      bill.schemaName,
      bill.status,
      bill.date,
      bill.madeFrom,
      bill.payableAccount,
    ],
    [
      'PurchaseInvoice',
      'Draft',
      '2026-03-12',
      { schemaName: 'PurchaseReceipt', name: prec.name },
      'Creditors',
    ],
    "a draft purchase invoice linked to the receipt, on the supplier's account"
  );
  t.deepEqual(
    bill.items.map((l: Any) => [l.item, l.quantity, l.rate, l.account]),
    [['Flange', 5, '12.00', unbilled]],
    "the receipt's line at its rate, to stock received but not billed"
  );
  t.deepEqual(
    (await documentView('PurchaseReceipt', prec.name)).invoices,
    [{ schemaName: 'PurchaseInvoice', name: bill.name, status: 'Draft' }],
    "the receipt's view lists its invoice"
  );
  t.deepEqual(
    refusal(await fails('draft_invoice_from_receipt', { receipt: prec.name })),
    ['CONFLICT', 'ALREADY_LINKED', 'receipt'],
    'a second invoice: ALREADY_LINKED'
  );
  t.deepEqual(
    refusal(await fails('draft_invoice_from_receipt', { receipt })),
    ['CONFLICT', 'ALREADY_LINKED', 'receipt'],
    'a receipt made from an invoice: ALREADY_LINKED'
  );
  await post('PurchaseInvoice', bill.name);
  t.equal(await unbilledBalance(), 0, 'invoiced: cleared');
});

test('the sales side: a shipment from an invoice; an invoice from a shipment', async (t) => {
  // Stock for the shipments: Sprocket 10 received above.
  const sinv = await write('create_draft_sales_invoice', {
    party: 'Link Customer',
    date: '2026-03-15',
    items: [{ item: 'Sprocket', quantity: 3, rate: '50.00', tax: null }],
  });
  await post('SalesInvoice', sinv.name);
  // Sprocket is in Dock, not in the default location.
  const atDefault = await write('draft_shipment_from_invoice', {
    invoice: sinv.name,
  });
  t.deepEqual(
    atDefault.items.map((l: Any) => l.location),
    [defaultLocation],
    `no location given: Inventory Settings' default (${defaultLocation})`
  );
  await write('discard_draft', {
    schemaName: 'Shipment',
    name: atDefault.name,
  });
  const shp = await write('draft_shipment_from_invoice', {
    invoice: sinv.name,
    location: 'Dock',
    date: '2026-03-16',
  });
  t.deepEqual(
    [
      shp.schemaName,
      shp.date,
      shp.backReference,
      shp.items.map((l: Any) => l.quantity),
    ],
    ['Shipment', '2026-03-16', sinv.name, [3]],
    'a shipment of its 3, linked'
  );
  await post('Shipment', shp.name);
  t.deepEqual(
    (await documentView('SalesInvoice', sinv.name)).notTransferred,
    [],
    'shipped: nothing left to ship'
  );

  const direct = await write('create_draft_shipment', {
    party: 'Link Customer',
    date: '2026-03-18',
    items: [{ item: 'Sprocket', quantity: 2, location: 'Dock', rate: '55.00' }],
  });
  await post('Shipment', direct.name);
  const inv = await write('draft_invoice_from_shipment', {
    shipment: direct.name,
  });
  t.deepEqual(
    [
      inv.schemaName,
      inv.date,
      inv.madeFrom.name,
      inv.receivableAccount,
      inv.items.map((l: Any) => [l.quantity, l.rate]),
    ],
    ['SalesInvoice', '2026-03-18', direct.name, 'Debtors', [[2, '55.00']]],
    "the sales invoice at the shipment's date and rate"
  );
  t.deepEqual(
    refusal(await fails('draft_invoice_from_shipment', { shipment: shp.name })),
    ['CONFLICT', 'ALREADY_LINKED', 'shipment'],
    'a shipment made from an invoice: ALREADY_LINKED'
  );

  const both = await write('create_draft_shipment', {
    party: 'Link Both',
    date: '2026-03-19',
    items: [{ item: 'Sprocket', quantity: 1, location: 'Dock', rate: '55.00' }],
  });
  await post('Shipment', both.name);
  const noAccount = await fails('draft_invoice_from_shipment', {
    shipment: both.name,
  });
  t.deepEqual(
    refusal(noAccount),
    ['BUSINESS_RULE_VIOLATION', 'VALIDATION_ERROR', 'shipment'],
    `a party with no default account: refused in the core's words (${noAccount.message})`
  );
  t.equal(
    (
      await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name'],
        filters: { backReference: both.name },
      })
    ).length,
    0,
    'and nothing saved'
  );
});

async function cancel(schemaName: string, name: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'sent back',
    },
    APPROVER_TOKEN
  );
  return write('cancel_document', { schemaName, name });
}
/** A cancel approved, then refused by cancel_document. */
async function cancelRefused(schemaName: string, name: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'sent back',
    },
    APPROVER_TOKEN
  );
  return fails('cancel_document', { schemaName, name });
}

test('verifier-2 r50 (P4, P4s): an invoice made from a since-cancelled receipt or shipment does not post', async (t) => {
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Link Supplier',
    date: '2026-03-20',
    items: [{ item: 'Flange', quantity: 3, location: 'Dock', rate: '4.00' }],
  });
  await post('PurchaseReceipt', prec.name);
  const bill = await write('draft_invoice_from_receipt', {
    receipt: prec.name,
  });
  await approve('PurchaseInvoice', bill.name);
  await cancel('PurchaseReceipt', prec.name);
  const unbilledBefore = await unbilledBalance();
  const refused = await fails('submit_document', {
    schemaName: 'PurchaseInvoice',
    name: bill.name,
  });
  t.deepEqual(
    [refused.code, /which is cancelled/.test(refused.message)],
    ['BUSINESS_RULE_VIOLATION', true],
    `P4: the receipt cancelled after the invoice's approval: refused (${refused.message})`
  );
  t.deepEqual(
    [
      (await documentView('PurchaseInvoice', bill.name)).status,
      await unbilledBalance(),
    ],
    ['Draft', unbilledBefore],
    'nothing posted; stock received but not billed unchanged'
  );

  const shp = await write('create_draft_shipment', {
    party: 'Link Customer',
    date: '2026-03-21',
    items: [{ item: 'Sprocket', quantity: 1, location: 'Dock', rate: '7.00' }],
  });
  await post('Shipment', shp.name);
  const inv = await write('draft_invoice_from_shipment', {
    shipment: shp.name,
  });
  await approve('SalesInvoice', inv.name);
  await cancel('Shipment', shp.name);
  const refusedS = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.deepEqual(
    [refusedS.code, /taken back/.test(refusedS.message)],
    ['BUSINESS_RULE_VIOLATION', true],
    `P4s: the shipment cancelled: the sales invoice is refused (${refusedS.message})`
  );
  t.equal(
    (await documentView('SalesInvoice', inv.name)).status,
    'Draft',
    'still a draft'
  );
});

test('verifier-2 r51 (P6, P6s): a receipt or shipment cannot be cancelled while its posted invoice stands', async (t) => {
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Link Supplier',
    date: '2026-03-24',
    items: [{ item: 'Flange', quantity: 3, location: 'Dock', rate: '4.00' }],
  });
  await post('PurchaseReceipt', prec.name);
  const bill = await write('draft_invoice_from_receipt', {
    receipt: prec.name,
  });
  await post('PurchaseInvoice', bill.name);
  const unbilledBefore = await unbilledBalance();
  const refused = await cancelRefused('PurchaseReceipt', prec.name);
  t.deepEqual(
    [refused.code, refused.details.invoices.map((d: Any) => d.name)],
    ['CONFLICT', [bill.name]],
    `P6: cancelling the receipt is refused, naming its invoice (${refused.message})`
  );
  t.deepEqual(
    [
      (await documentView('PurchaseReceipt', prec.name)).status,
      await unbilledBalance(),
    ],
    ['Posted', unbilledBefore],
    'still posted; stock received but not billed unchanged'
  );
  // Cancelling the invoice first, then the receipt: allowed.
  await cancel('PurchaseInvoice', bill.name);
  await cancel('PurchaseReceipt', prec.name);
  t.equal(
    (await documentView('PurchaseReceipt', prec.name)).status,
    'Cancelled',
    'the invoice cancelled first: the receipt can be'
  );

  const shp = await write('create_draft_shipment', {
    party: 'Link Customer',
    date: '2026-03-24',
    items: [{ item: 'Sprocket', quantity: 1, location: 'Dock', rate: '9.00' }],
  });
  await post('Shipment', shp.name);
  const inv = await write('draft_invoice_from_shipment', {
    shipment: shp.name,
  });
  await post('SalesInvoice', inv.name);
  const refusedS = await cancelRefused('Shipment', shp.name);
  t.deepEqual(
    [refusedS.code, /taken back/.test(refusedS.message)],
    ['CONFLICT', true],
    `P6s: cancelling the shipment is refused (${refusedS.message})`
  );
});

test('a batch checks it too: a linked receipt past its invoice stops the batch', async (t) => {
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Link Supplier',
    date: '2026-03-22',
    items: [{ item: 'Flange', quantity: 2, rate: '12.00', tax: null }],
  });
  await post('PurchaseInvoice', bill.name);
  const linked = await write('draft_receipt_from_invoice', {
    invoice: bill.name,
    location: 'Dock',
  });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'PurchaseReceipt', name: linked.name }],
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.batch.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(decided.status, 200, 'the batch approved');
  const other = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    location: 'Dock',
  });
  await post('PurchaseReceipt', other.name);
  const out = await write('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [out.stoppedAt?.name, out.stoppedAt?.code, out.posted],
    [linked.name, 'BUSINESS_RULE_VIOLATION', 0],
    `stopped at the receipt, nothing posted (${out.stoppedAt?.error})`
  );
  t.equal(
    (await documentView('PurchaseReceipt', linked.name)).status,
    'Draft',
    'still a draft'
  );
});

test('verifier-2 r50: a batch stops at an invoice whose receipt was cancelled', async (t) => {
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Link Supplier',
    date: '2026-03-23',
    items: [{ item: 'Flange', quantity: 2, location: 'Dock', rate: '4.00' }],
  });
  await post('PurchaseReceipt', prec.name);
  const bill = await write('draft_invoice_from_receipt', {
    receipt: prec.name,
  });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'PurchaseInvoice', name: bill.name }],
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.batch.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(decided.status, 200, 'the batch approved');
  await cancel('PurchaseReceipt', prec.name);
  const out = await write('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [out.stoppedAt?.name, out.stoppedAt?.code, out.posted],
    [bill.name, 'BUSINESS_RULE_VIOLATION', 0],
    `stopped at the invoice, nothing posted (${out.stoppedAt?.error})`
  );
});

test("lead r67 (core-dev-2's code map): the approval UI's Post checks it too: an invoice whose receipt was cancelled", async (t) => {
  const ui = (
    method: string,
    route: { id?: string; action?: 'decide' | 'request' | 'post' },
    body: unknown
  ) =>
    handleApprovalsRequest(
      {
        method,
        ...route,
        body,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Link Supplier',
    date: '2026-03-24',
    items: [{ item: 'Flange', quantity: 2, location: 'Dock', rate: '4.00' }],
  });
  await post('PurchaseReceipt', prec.name);
  const bill = await write('draft_invoice_from_receipt', {
    receipt: prec.name,
  });
  const req = await ui(
    'POST',
    { action: 'request' },
    {
      draftedBy: 'clerk-1',
      reason: 'a UI draft',
      schemaName: 'PurchaseInvoice',
      name: bill.name,
    }
  );
  t.equal(
    req.status,
    201,
    `requested from the UI (${JSON.stringify(req.payload).slice(0, 120)})`
  );
  const id = req.payload.approval.id as string;
  const decided = await ui(
    'POST',
    { id, action: 'decide' },
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    }
  );
  t.equal(decided.status, 200, 'approved by another person');
  await cancel('PurchaseReceipt', prec.name);
  const posted = await ui(
    'POST',
    { id, action: 'post' },
    { postedBy: 'human-1' }
  );
  t.deepEqual(
    [
      posted.status,
      posted.payload.code,
      /which is cancelled/.test(posted.payload.error ?? ''),
    ],
    [422, 'BUSINESS_RULE_VIOLATION', true],
    `the UI's Post: refused, as submit_document is (${posted.status} ${String(
      posted.payload.error
    )})`
  );
  // lead r75: the early check answers first, in the tools' words and on a
  // field, before the core's backstop (Invoice's own refusal) is reached.
  t.ok(
    /Nothing was posted: discard the invoice/.test(posted.payload.error ?? ''),
    `the early check's words, not the core backstop's (${String(
      posted.payload.error
    )})`
  );
  t.equal(
    (await documentView('PurchaseInvoice', bill.name)).status,
    'Draft',
    'nothing posted'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
