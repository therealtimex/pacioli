/**
 * Pacioli (#42, lead r122): one item on several lines of a document, one
 * per cost centre or project, through the tools, now that the core links
 * returns, transfers and orders by line (core-dev's 6bf1786e, on master
 * 0e66e032).
 *
 * - Sales and purchase: a draft with one item on two centres is requested,
 *   approved and posted; each centre's income or expense row is its line's.
 * - Credit notes: what is left per line is the core's
 *   (getReturnableByLine): a note for one centre's line leaves the other's
 *   as it was, a second note for that line is refused, and an item on two
 *   lines is named with each line's centre.
 * - A shipment from an invoice of one item on two centres: its cost of
 *   sales per centre; `notTransferred` per centre; a shipment past one
 *   centre's lines refused on that line's quantity (the core's per-centre
 *   check, stockLinkChecks).
 * - An invoice line from an order without orderItem takes the order line
 *   of its own centre; convert_quote_to_invoice copies a line's centre.
 * - Refused: the same item, centre and project twice; a line whose centre
 *   left out takes the default another line has (nothing kept).
 *
 * A synthetic US company; all names are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-two-centre-lines-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `two-centres-${tool}-${++seq}`,
    agentId: 'two-centres-agent',
    reason: 'two centres test',
    ...input,
  });
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
const issues = (err: Any) => ((err.details?.issues ?? []) as { field: string; message: string }[]);
const fields = (err: Any) => issues(err).map((i) => i.field);
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
    APPROVER_TOKEN
  );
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
/** A document's live ledger rows on `account`, net debit per cost centre. */
async function byCentre(referenceName: string, account: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'costCenter'],
    filters: { referenceName, account, reverted: false },
  })) as Any[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = (r.costCenter as string) || '-';
    out[k] = (out[k] ?? 0) + Number(r.debit) - Number(r.credit);
  }
  return out;
}
const count = async (schemaName: string) => (await fyo.db.getAllRaw(schemaName, { fields: ['name'] })).length;

const n: Record<string, string> = {};

test('setup: a US company, two centres, a project, a service and a stock item', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Two Centres Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_cost_center', { name: 'TC East' });
  await write('create_cost_center', { name: 'TC West' });
  await write('create_cost_center', { name: 'TC North' });
  await write('create_project', { name: 'TC Alpha' });
  await write('create_party', { name: 'TC Customer', role: 'Customer' });
  await write('create_party', { name: 'TC Supplier', role: 'Supplier' });
  await write('create_item', {
    name: 'TC Consult',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_item', { name: 'TC Widget', for: 'Both', itemType: 'Product', incomeAccount: 'Sales', tax: null, trackItem: true });
  await write('create_location', { name: 'TC Store' });
  const pr = await write('create_draft_purchase_receipt', {
    party: 'TC Supplier',
    date: '2026-03-01',
    items: [{ item: 'TC Widget', quantity: 20, location: 'TC Store', rate: '10.00' }],
  });
  await post('PurchaseReceipt', pr.name);
  t.pass('ready');
});

const consult = (quantity: number, costCenter?: string, extra: Record<string, unknown> = {}) => ({
  item: 'TC Consult',
  quantity,
  rate: '100.00',
  tax: null,
  ...(costCenter ? { costCenter } : {}),
  ...extra,
});

test('a sale and a purchase of one item on two centres: drafted, approved, posted per centre', async (t) => {
  const si = await write('create_draft_sales_invoice', {
    party: 'TC Customer',
    date: '2026-03-02',
    items: [consult(2, 'TC East'), consult(3, 'TC West')],
  });
  n.si = si.name;
  t.deepEqual(
    si.items.map((l: Any) => [l.item, l.quantity, l.costCenter]),
    [
      ['TC Consult', 2, 'TC East'],
      ['TC Consult', 3, 'TC West'],
    ],
    'a sales draft: two lines of the item, one per centre'
  );
  await post('SalesInvoice', n.si);
  t.deepEqual(await byCentre(n.si, 'Sales'), { 'TC East': -200, 'TC West': -300 }, 'posted: Sales per centre, each its line');

  const pi = await write('create_draft_purchase_invoice', {
    party: 'TC Supplier',
    date: '2026-03-02',
    items: [consult(1, 'TC West'), consult(4, 'TC East')],
  });
  await post('PurchaseInvoice', pi.name);
  t.deepEqual(
    await byCentre(pi.name, 'Cost of Goods Sold'),
    { 'TC East': 400, 'TC West': 100 },
    'a purchase: the expense per centre'
  );

  const project = await write('create_draft_sales_invoice', {
    party: 'TC Customer',
    date: '2026-03-02',
    items: [consult(1, 'TC East'), consult(1, 'TC East', { project: 'TC Alpha' })],
  });
  t.deepEqual(
    project.items.map((l: Any) => [l.costCenter, l.project ?? null]),
    [
      ['TC East', null],
      ['TC East', 'TC Alpha'],
    ],
    'one centre, lines apart by project: drafted'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: project.name });
});

test('credit notes count per line: West returned leaves East; a second note for West refused', async (t) => {
  const both = await refused('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-05',
    lines: [{ item: 'TC Consult', quantity: 1 }],
  });
  t.deepEqual(fields(both), ['lines[0].line'], 'no line named for an item on two lines: refused on line');
  t.ok(
    /lines 1 \(cost centre TC East\), 2 \(cost centre TC West\)/.test(both.message),
    `each line named with its centre (${both.message})`
  );

  const west = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-05',
    lines: [{ item: 'TC Consult', quantity: 3, line: 2 }],
  });
  t.deepEqual(
    west.items.map((l: Any) => [l.quantity, l.costCenter]),
    [[-3, 'TC West']],
    "the note's line: West's, all 3"
  );
  await post('SalesInvoice', west.name);
  t.deepEqual(await byCentre(west.name, 'Sales'), { 'TC West': 300 }, 'posted: West credited, East untouched');

  const again = await refused('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-06',
    lines: [{ item: 'TC Consult', quantity: 1, line: 2 }],
  });
  t.deepEqual(
    [again.code, fields(again), /exceeds the 0 of "TC Consult" still returnable on line 2/.test(again.message)],
    ['VALIDATION_ERROR', ['lines[0].quantity'], true],
    `a second note for West: refused, nothing left on line 2 (${again.message})`
  );

  const east = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-06',
    lines: [{ item: 'TC Consult', quantity: 2, line: 1 }],
  });
  t.deepEqual(
    [east.items.map((l: Any) => [l.quantity, l.costCenter]), east.creditNote?.completesReturn],
    [[[-2, 'TC East']], true],
    "East's 2 are all still returnable: the note completes the return"
  );
  const whole = await refused('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-06',
  });
  t.equal(whole.code, 'CONFLICT', 'with the East draft open, nothing is left: a note for the rest is refused (drafts counted)');
});

test('a shipment of one item on two centres: notTransferred per centre, a centre past its lines refused, cost of sales per centre', async (t) => {
  const si = await write('create_draft_sales_invoice', {
    party: 'TC Customer',
    date: '2026-03-10',
    items: [
      { item: 'TC Widget', quantity: 4, rate: '50.00', tax: null, costCenter: 'TC East' },
      { item: 'TC Widget', quantity: 6, rate: '50.00', tax: null, costCenter: 'TC West' },
    ],
  });
  await post('SalesInvoice', si.name);
  t.deepEqual(
    (await documentView('SalesInvoice', si.name)).notTransferred,
    [
      { item: 'TC Widget', costCenter: 'TC East', quantity: 4 },
      { item: 'TC Widget', costCenter: 'TC West', quantity: 6 },
    ],
    'posted: notTransferred per centre'
  );
  const shp = await write('draft_shipment_from_invoice', { invoice: si.name, location: 'TC Store' });
  t.deepEqual(
    shp.items.map((l: Any) => [l.quantity, l.costCenter]),
    [
      [4, 'TC East'],
      [6, 'TC West'],
    ],
    'the shipment: a line per centre'
  );
  const past = await refused('update_draft_stock_document', {
    schemaName: 'Shipment',
    name: shp.name,
    party: 'TC Customer',
    date: '2026-03-10',
    items: [
      { item: 'TC Widget', quantity: 5, location: 'TC Store', rate: '10.00', costCenter: 'TC East' },
      { item: 'TC Widget', quantity: 5, location: 'TC Store', rate: '10.00', costCenter: 'TC West' },
    ],
  });
  t.deepEqual(
    [fields(past), /5 of TC Widget on cost centre TC East, no project is more than/.test(past.message)],
    [['items[0].quantity'], true],
    `5 on East of its 4 (10 of the item's 10): refused on East's line quantity (${past.message})`
  );
  // core-dev's r71 (master c828bb0f): a line on a centre and project no
  // invoice line of the item has is refused, on that line's own field.
  const change = (items: Record<string, unknown>[]) =>
    refused('update_draft_stock_document', { schemaName: 'Shipment', name: shp.name, party: 'TC Customer', date: '2026-03-10', items });
  const widget = (quantity: number, extra: Record<string, unknown>) => ({ item: 'TC Widget', quantity, location: 'TC Store', rate: '10.00', ...extra });
  const north = await change([widget(4, { costCenter: 'TC East' }), widget(6, { costCenter: 'TC North' })]);
  t.deepEqual(
    [fields(north), /line 2 \(TC Widget\) is on cost centre TC North, no project, which no line of TC Widget/.test(north.message)],
    [['items[1].costCenter'], true],
    `a line on a centre the invoice hasn't: refused on its costCenter (${north.message})`
  );
  const alpha = await change([widget(4, { costCenter: 'TC East', project: 'TC Alpha' }), widget(6, { costCenter: 'TC West' })]);
  t.deepEqual(fields(alpha), ['items[0].project'], `the invoice's centre on a project it hasn't: refused on its project (${alpha.message})`);
  await post('Shipment', shp.name);
  t.deepEqual(
    await byCentre(shp.name, 'Cost of Goods Sold'),
    { 'TC East': 40, 'TC West': 60 },
    'posted: cost of sales per centre, 4 and 6 at 10.00'
  );
  t.deepEqual((await documentView('SalesInvoice', si.name)).notTransferred, [], 'shipped: nothing left');
});

test('an invoice line from an order takes the order line of its own centre; a quote line keeps its centre', async (t) => {
  const so = await write('create_draft_sales_order', {
    party: 'TC Customer',
    date: '2026-03-12',
    items: [consult(2, 'TC East'), consult(3, 'TC West')],
  });
  await write('confirm_order', { order: so.name, reason: 'accepted' });
  const [eastLine, westLine] = so.lines.map((l: Any) => l.orderItem);
  const inv = await write('draft_invoice_from_order', { order: so.name, date: '2026-03-13' });
  const swapped = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.draft.name,
    party: 'TC Customer',
    date: '2026-03-13',
    items: [consult(3, 'TC West'), consult(2, 'TC East')],
  });
  const rows = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['costCenter', 'orderItem', 'idx'],
    filters: { parent: swapped.name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.costCenter, r.orderItem]),
    [
      ['TC West', westLine],
      ['TC East', eastLine],
    ],
    "lines reordered, no orderItem given: each takes its own centre's order line"
  );
  const mixed = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.draft.name,
    party: 'TC Customer',
    date: '2026-03-13',
    items: [consult(1), consult(2, 'TC East')],
  });
  const mixedRows = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['costCenter', 'orderItem', 'idx'],
    filters: { parent: mixed.name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    mixedRows.map((r) => r.orderItem),
    [westLine, eastLine],
    "a line without a centre doesn't take East's order line from the East line after it (exact matches first)"
  );

  const q = await write('create_draft_quote', { party: 'TC Customer', date: '2026-03-14', items: [consult(1)] });
  const quote = await fyo.doc.getDoc('SalesQuote', q.name, { skipDocumentCache: true });
  await (quote.items as Any[])[0].set('costCenter', 'TC West');
  await quote.sync();
  const fromQuote = await write('convert_quote_to_invoice', { quote: q.name, date: '2026-03-14' });
  t.deepEqual(
    fromQuote.invoice.items.map((l: Any) => l.costCenter),
    ['TC West'],
    "convert_quote_to_invoice: the quote line's centre"
  );
});

test('refused: the same item, centre and project twice; a default centre that repeats a line (nothing kept)', async (t) => {
  for (const [tool, party] of [
    ['create_draft_sales_invoice', 'TC Customer'],
    ['create_draft_purchase_invoice', 'TC Supplier'],
  ] as const) {
    const err = await refused(tool, { party, date: '2026-03-20', items: [consult(1, 'TC East'), consult(2, 'TC East')] });
    const issue = issues(err).find((i) => i.field === 'items[1].item')?.message ?? '';
    t.ok(
      err.code === 'VALIDATION_ERROR' &&
        /is on line 1 already with the same cost centre and project \(cost centre TC East, no project\)/.test(issue) &&
        /Lines of one item may differ by cost centre or project\.$/.test(issue),
      `${tool}: refused on items[1].item (${issue})`
    );
  }
  const none = await refused('create_draft_sales_invoice', { party: 'TC Customer', date: '2026-03-20', items: [consult(1), consult(2)] });
  t.deepEqual(fields(none), ['items[1].item'], 'no centre on either: the same line twice');

  const item = await fyo.doc.getDoc('Item', 'TC Consult', { skipDocumentCache: true });
  await item.setAndSync({ defaultCostCenter: 'TC East' });
  const before = await count('SalesInvoice');
  const dflt = await refused('create_draft_sales_invoice', {
    party: 'TC Customer',
    date: '2026-03-20',
    items: [consult(2, 'TC East'), consult(1)],
  });
  t.deepEqual(
    [dflt.code, fields(dflt)],
    ['VALIDATION_ERROR', ['items[1].costCenter']],
    `line 2 takes the item's default, East, as line 1 has: refused on its costCenter (${dflt.message})`
  );
  t.ok(/takes cost centre TC East \(the item's or account's default\)/.test(dflt.message), 'in words');
  t.equal(await count('SalesInvoice'), before, 'nothing kept');
  const ok = await write('create_draft_sales_invoice', {
    party: 'TC Customer',
    date: '2026-03-20',
    items: [consult(2, 'TC West'), consult(1)],
  });
  t.deepEqual(
    ok.items.map((l: Any) => l.costCenter),
    ['TC West', 'TC East'],
    'West and the default East: two lines'
  );
  await item.setAndSync({ defaultCostCenter: null });
});

test('the saved check on update_draft_invoice and draft_invoice_from_order: a default that repeats a line (lead r123)', async (t) => {
  const item = await fyo.doc.getDoc('Item', 'TC Consult', { skipDocumentCache: true });
  await item.setAndSync({ defaultCostCenter: 'TC East' });
  // verifier-2 r95 probe 4: update.
  const d = await write('create_draft_sales_invoice', {
    party: 'TC Customer',
    date: '2026-03-21',
    items: [consult(2, 'TC West'), consult(1, 'TC North')],
  });
  const upd = await refused('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: d.name,
    party: 'TC Customer',
    date: '2026-03-21',
    items: [consult(2, 'TC East'), consult(1)],
  });
  t.deepEqual(
    [upd.code, fields(upd), /line 2 takes cost centre TC East \(the item's or account's default\)/.test(upd.message)],
    ['VALIDATION_ERROR', ['items[1].costCenter'], true],
    `update_draft_invoice: line 2 takes the default East, as line 1 has: refused (${upd.message})`
  );
  const kept = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['costCenter', 'idx'],
    filters: { parent: d.name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(kept.map((r) => r.costCenter), ['TC West', 'TC North'], 'the stored draft as it was');

  // From an order: A with no centre, then A on East; A's default East.
  const so = await write('create_draft_sales_order', {
    party: 'TC Customer',
    date: '2026-03-21',
    items: [consult(1), consult(2, 'TC East')],
  });
  await write('confirm_order', { order: so.name, reason: 'accepted' });
  const before = await count('SalesInvoice');
  const fromOrder = await refused('draft_invoice_from_order', { order: so.name, date: '2026-03-22' });
  t.deepEqual(
    [fromOrder.code, fields(fromOrder), /line 1 takes cost centre TC East \(the item's or account's default\), so lines 1 and 2/.test(fromOrder.message)],
    ['VALIDATION_ERROR', ['items[0].costCenter'], true],
    `draft_invoice_from_order: the no-centre line takes the default East, like the East line: refused, naming it (${fromOrder.message})`
  );
  t.equal(await count('SalesInvoice'), before, 'nothing kept');
  await item.setAndSync({ defaultCostCenter: null });
  const ok = await write('draft_invoice_from_order', { order: so.name, date: '2026-03-22' });
  t.ok(ok.draft?.name, 'without the default: drafted (one line without a centre, one on East)');
});

test('get_order and the order view: each line its costCenter and project, null when unset (lead r124, ui-dev r81)', async (t) => {
  const so = await write('create_draft_sales_order', {
    party: 'TC Customer',
    date: '2026-03-23',
    items: [consult(1, 'TC West', { project: 'TC Alpha' }), consult(2)],
  });
  const want = [
    ['TC West', 'TC Alpha'],
    [null, null],
  ];
  const got = await read('get_order', { order: so.name });
  t.deepEqual(
    got.order.lines.map((l: Any) => [l.costCenter, l.project]),
    want,
    'get_order: a line on West and Alpha; a line with neither: null, null (the keys always there)'
  );
  const v = (await handleViewRequest(
    { method: 'GET', route: 'order', params: { name: so.name }, query: {}, headers: { authorization: `Bearer ${APPROVER_TOKEN}` } },
    { getFyo: () => fyo }
  )) as Any;
  t.deepEqual(
    v.payload.order.lines.map((l: Any) => [l.costCenter, l.project]),
    want,
    'GET /api/view/order/:name (the page): the same'
  );
  t.deepEqual(
    (await documentView('SalesOrder', so.name)).lines.map((l: Any) => [l.costCenter, l.project]),
    want,
    'GET /api/view/document/SalesOrder/:name: the same'
  );
});

test('close', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
