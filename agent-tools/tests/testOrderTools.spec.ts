/**
 * #47 (lead r68): the order tools on core-dev-2's orders.
 *
 * - VN: a purchase order received in two parts, then billed; a sales order
 *   billed in parts, a return, then billed again; over-quantity in a batch
 *   (ORDER_QUANTITY_REFUSED, in the core's words) and amend_order as the way
 *   out; update_draft_invoice keeps an order line's link and refuses another
 *   item; close and cancel stop drafting; quote → order → invoice; a party
 *   in another currency; the views.
 * - US: a sales order with a service item, billed in part; list_orders.
 *
 * Synthetic companies; all names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { AgentCallStore } from '../store';
import { confirmOrderTool } from '../tools/orders';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-orders-47-0001';
let seq = 0;

function harness(fyo: ReturnType<typeof getTestFyo>, prefix: string) {
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'orders-agent',
      reason: 'orders test',
      ...input,
    });
  const fails = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (e) {
      return e as Any;
    }
    throw new Error(`${tool} was not refused`);
  };
  const postAll = async (documents: { schemaName: string; name: string }[]) => {
    const b = await write('request_batch_approval', { documents });
    await decideBatch(
      fyo,
      b.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    const out = await write('submit_batch', { batchId: b.batch.id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  const line = (o: Any, item: string) =>
    o.progress.lines.find((l: Any) => l.item === item);
  const view = (
    route: string,
    params: Record<string, string> = {},
    query: Record<string, string> = {}
  ) =>
    handleViewRequest(
      {
        method: 'GET',
        route: route as Any,
        params,
        query,
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  return { read, write, fails, postAll, line, view };
}

/* ================================================================== */
/* Vietnam                                                              */
/* ================================================================== */

const vn = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: 2026 });
const V = harness(vn, 'vn');
const n: Record<string, Any> = {};

test('VN setup: a customer, a supplier, a EUR customer, two stocked items, a location', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await V.write('create_party', { name: 'KH Đặt Hàng', role: 'Customer' });
  await V.write('create_party', { name: 'NCC Đặt Hàng', role: 'Supplier' });
  await vn.doc
    .getNewDoc('Party', {
      name: 'KH Euro',
      role: 'Customer',
      currency: 'EUR',
      defaultAccount: accountName('131'),
    })
    .sync();
  await V.write('create_location', { name: 'Kho Chính' });
  for (const name of ['Bàn Gỗ', 'Ghế Gỗ'])
    await V.write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: accountName('5111'),
      tax: null,
      rate: '1000000',
    });
  await V.write('create_item', {
    name: 'Lắp Đặt',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('632'),
    tax: null,
    rate: '500000',
  });
  t.pass('masters');
});

test('VN purchase order: created, confirmed, received in two parts, billed, completed', async (t) => {
  const po = await V.write('create_draft_purchase_order', {
    party: 'NCC Đặt Hàng',
    date: '2026-04-01',
    expectedDate: '2026-04-10',
    items: [
      { item: 'Bàn Gỗ', quantity: 10, rate: '600000', tax: null },
      { item: 'Ghế Gỗ', quantity: 20, rate: '200000', tax: null },
    ],
  });
  n.po = po.name;
  t.deepEqual(
    [po.status, po.grandTotal, po.progress.state, po.lines.length],
    ['draft', '10000000.00', 'open', 2],
    'a draft purchase order of 10,000,000, two lines'
  );
  const notYet = await V.fails('draft_receipt_from_order', {
    order: n.po,
    date: '2026-04-02',
  });
  t.deepEqual(
    [notYet.code, notYet.details?.reason],
    ['CONFLICT', 'ORDER_NOT_OPEN'],
    'a draft order makes nothing'
  );
  const conf = await V.write('confirm_order', { order: n.po, reason: 'sent' });
  t.deepEqual(
    [conf.order.status, typeof conf.auditRecord],
    ['confirmed', 'string'],
    'confirmed, recorded'
  );
  const r1 = await V.write('draft_receipt_from_order', {
    location: 'Kho Chính',
    order: n.po,
    date: '2026-04-05',
    lines: [{ orderItem: V.line(conf.order, 'Bàn Gỗ').orderItem, quantity: 6 }],
  });
  await V.postAll([r1.draft]);
  const r2 = await V.write('draft_receipt_from_order', {
    location: 'Kho Chính',
    order: n.po,
    date: '2026-04-08',
  });
  t.deepEqual(
    r2.lines.map((l: Any) => [l.item, l.quantity]).sort(),
    [
      ['Bàn Gỗ', 4],
      ['Ghế Gỗ', 20],
    ],
    'the second receipt: what is left (4 and 20)'
  );
  await V.postAll([r2.draft]);
  const bill = await V.write('draft_invoice_from_order', {
    order: n.po,
    date: '2026-04-09',
  });
  await V.postAll([bill.draft]);
  const got = (await V.read('get_order', { order: n.po })).order;
  t.deepEqual(
    [
      got.progress.state,
      V.line(got, 'Bàn Gỗ').delivered,
      V.line(got, 'Bàn Gỗ').billed,
      got.documents.length,
    ],
    ['completed', 10, 10, 3],
    'received 10 (6 + 4), billed 10; completed; three documents'
  );
  const open = await V.read('list_orders', {});
  t.notOk(
    open.orders.some((o: Any) => o.name === n.po),
    'a completed order is not open'
  );
});

test('VN sales order: billed in parts, a return, billed again; the stock line shipped', async (t) => {
  const so = await V.write('create_draft_sales_order', {
    party: 'KH Đặt Hàng',
    date: '2026-04-11',
    items: [
      { item: 'Lắp Đặt', quantity: 8, rate: '500000', tax: null },
      { item: 'Bàn Gỗ', quantity: 2, rate: '1000000', tax: null },
    ],
    paymentTermDays: 30,
  });
  n.so = so.name;
  await V.write('confirm_order', { order: n.so, reason: 'accepted' });
  const service = V.line(so, 'Lắp Đặt').orderItem;
  const table = V.line(so, 'Bàn Gỗ').orderItem;
  const a = await V.write('draft_invoice_from_order', {
    order: n.so,
    date: '2026-04-12',
    lines: [{ orderItem: service, quantity: 3 }],
  });
  const aRow = (await vn.db.get('SalesInvoice', a.draft.name, [
    'order',
  ])) as Any;
  t.equal(aRow.order, n.so, 'the invoice names the order');
  await V.postAll([a.draft]);
  const b = await V.write('draft_invoice_from_order', {
    order: n.so,
    date: '2026-04-13',
  });
  t.deepEqual(
    b.lines.map((l: Any) => [l.item, l.quantity]).sort(),
    [
      ['Bàn Gỗ', 2],
      ['Lắp Đặt', 5],
    ],
    'the second invoice: what is left (5 and 2)'
  );
  await V.postAll([b.draft]);
  const cn = await V.write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: a.draft.name,
    date: '2026-04-14',
    lines: [{ item: 'Lắp Đặt', quantity: 2 }],
  });
  await V.postAll([{ schemaName: 'SalesInvoice', name: cn.name }]);
  let got = (await V.read('get_order', { order: n.so })).order;
  t.deepEqual(
    [
      V.line(got, 'Lắp Đặt').billed,
      V.line(got, 'Lắp Đặt').billingReturned,
      V.line(got, 'Lắp Đặt').toBill,
    ],
    [6, 2, 2],
    'billed 8, 2 returned: billed 6 net, 2 to bill again'
  );
  const again = await V.write('draft_invoice_from_order', {
    order: n.so,
    date: '2026-04-15',
  });
  t.deepEqual(
    again.lines.map((l: Any) => [l.item, l.quantity]),
    [['Lắp Đặt', 2]],
    're-billed: 2'
  );
  await V.postAll([again.draft]);
  const ship = await V.write('draft_shipment_from_order', {
    location: 'Kho Chính',
    order: n.so,
    date: '2026-04-16',
    lines: [{ orderItem: table, quantity: 2 }],
  });
  await V.postAll([ship.draft]);
  t.equal(
    (
      await V.view('document', {
        schemaName: 'Shipment',
        name: ship.draft.name,
      })
    ).payload.document.order,
    n.so,
    'lead r80: the shipment made from the order names it'
  );
  got = (await V.read('get_order', { order: n.so })).order;
  t.deepEqual(
    [
      V.line(got, 'Lắp Đặt').billed,
      V.line(got, 'Bàn Gỗ').billed,
      V.line(got, 'Bàn Gỗ').delivered,
      got.documents.length,
    ],
    [8, 2, 2, 5],
    'the service billed 8 net, the tables billed and shipped 2; five documents'
  );
});

test('VN over-quantity in a batch: refused in the core words; amend_order is the way out; update_draft_invoice keeps the order line', async (t) => {
  const so = await V.write('create_draft_sales_order', {
    party: 'KH Đặt Hàng',
    date: '2026-04-20',
    items: [{ item: 'Ghế Gỗ', quantity: 10, rate: '300000', tax: null }],
  });
  await V.write('confirm_order', { order: so.name, reason: 'ok' });
  const li = so.lines[0].orderItem;
  const a = await V.write('draft_invoice_from_order', {
    order: so.name,
    date: '2026-04-21',
    lines: [{ orderItem: li, quantity: 5 }],
  });
  const b = await V.write('draft_invoice_from_order', {
    order: so.name,
    date: '2026-04-21',
  });
  const over = await V.fails('draft_invoice_from_order', {
    order: so.name,
    date: '2026-04-21',
    lines: [{ orderItem: li, quantity: 1 }],
  });
  t.deepEqual(
    [over.code, over.details?.reason, over.details?.field],
    ['VALIDATION_ERROR', 'OVER_ORDER', 'lines'],
    `more than is left: refused (${over.message})`
  );
  const raised = await V.write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: a.draft.name,
    party: 'KH Đặt Hàng',
    date: '2026-04-21',
    items: [{ item: 'Ghế Gỗ', quantity: 8, rate: '300000', tax: null }],
  });
  const kept = (await vn.db.getAllRaw('SalesInvoiceItem', {
    fields: ['orderItem', 'quantity'],
    filters: { parent: a.draft.name },
  })) as Any[];
  t.deepEqual(
    [kept[0].orderItem, Number(kept[0].quantity), Boolean(raised)],
    [li, 8, true],
    'update_draft_invoice: the same item keeps its order line'
  );
  const other = await V.fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: a.draft.name,
    party: 'KH Đặt Hàng',
    date: '2026-04-21',
    items: [{ item: 'Bàn Gỗ', quantity: 1, rate: '300000', tax: null }],
  });
  t.deepEqual(
    [other.code, other.details?.field, new RegExp(li).test(other.message)],
    ['VALIDATION_ERROR', 'items[0].item', true],
    `another item: refused, naming the order line (${other.message})`
  );
  const batch = await V.fails('request_batch_approval', {
    documents: [a.draft, b.draft],
  });
  t.deepEqual(
    [batch.code, batch.details?.reason],
    ['VALIDATION_ERROR', 'ORDER_QUANTITY_REFUSED'],
    `8 + 5 against 10 in one batch: refused (${batch.message})`
  );
  await V.write('amend_order', {
    order: so.name,
    lines: [{ orderItem: li, quantity: 13 }],
    reason: 'the customer took 13',
  });
  await V.postAll([a.draft, b.draft]);
  const got = (await V.read('get_order', { order: so.name })).order;
  t.deepEqual(
    [got.lines[0].quantity, V.line(got, 'Ghế Gỗ').billed],
    [13, 13],
    'amended to 13: both post, billed 13'
  );
});

test('verifier-2 r77: update_draft_invoice matches order lines by item, so any line can be left out or the lines reordered; the party stays', async (t) => {
  await V.write('create_party', { name: 'KH Khác', role: 'Customer' });
  const so = await V.write('create_draft_sales_order', {
    party: 'KH Đặt Hàng',
    date: '2026-04-22',
    items: [
      { item: 'Lắp Đặt', quantity: 4, rate: '500000', tax: null },
      { item: 'Bàn Gỗ', quantity: 1, rate: '1000000', tax: null },
    ],
  });
  await V.write('confirm_order', { order: so.name, reason: 'accepted' });
  const service = V.line(so, 'Lắp Đặt').orderItem;
  const table = V.line(so, 'Bàn Gỗ').orderItem;
  const inv = await V.write('draft_invoice_from_order', {
    order: so.name,
    date: '2026-04-23',
  });
  const rows = async () =>
    (
      (await vn.db.getAllRaw('SalesInvoiceItem', {
        fields: ['item', 'orderItem', 'quantity', 'idx'],
        filters: { parent: inv.draft.name },
        orderBy: 'idx',
        order: 'asc',
      })) as Any[]
    ).map((r) => [r.item, r.orderItem, Number(r.quantity)]);
  const update = (items: Any[], party = 'KH Đặt Hàng') =>
    V.write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: inv.draft.name,
      party,
      date: '2026-04-23',
      items,
    });
  const serviceLine = {
    item: 'Lắp Đặt',
    quantity: 4,
    rate: '500000',
    tax: null,
  };
  const tableLine = { item: 'Bàn Gỗ', quantity: 1, rate: '1000000', tax: null };

  await update([tableLine]);
  t.deepEqual(
    await rows(),
    [['Bàn Gỗ', table, 1]],
    'the first line left out (the service billed later): the table keeps its order line'
  );
  await update([tableLine, serviceLine]);
  t.deepEqual(
    await rows(),
    [
      ['Bàn Gỗ', table, 1],
      ['Lắp Đặt', service, 4],
    ],
    'put back, after the table: each line on its own order line'
  );
  await update([serviceLine, tableLine]);
  t.deepEqual(
    await rows(),
    [
      ['Lắp Đặt', service, 4],
      ['Bàn Gỗ', table, 1],
    ],
    'reordered: each line keeps its own order line'
  );
  await update([
    { ...serviceLine, quantity: 2, orderItem: service },
    { ...tableLine, orderItem: table },
  ]);
  t.deepEqual(
    await rows(),
    [
      ['Lắp Đặt', service, 2],
      ['Bàn Gỗ', table, 1],
    ],
    'orderItem given on each line: taken as given'
  );

  const wrongLine = await V.fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.draft.name,
    party: 'KH Đặt Hàng',
    date: '2026-04-23',
    items: [{ ...serviceLine, orderItem: table }],
  });
  t.deepEqual(
    [
      wrongLine.code,
      wrongLine.details?.field,
      wrongLine.message.includes(`line ${table} (Bàn Gỗ)`),
    ],
    ['VALIDATION_ERROR', 'items[0].item', true],
    `orderItem of another item: refused, naming it (${wrongLine.message})`
  );
  const unknown = await V.fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.draft.name,
    party: 'KH Đặt Hàng',
    date: '2026-04-23',
    items: [{ ...serviceLine, orderItem: 'no-such-line' }],
  });
  t.deepEqual(
    [unknown.code, unknown.details?.field],
    ['VALIDATION_ERROR', 'items[0].orderItem'],
    `an orderItem not on the draft: refused (${unknown.message})`
  );
  const twice = await V.fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.draft.name,
    party: 'KH Đặt Hàng',
    date: '2026-04-23',
    // #42 (lead r122): lines are unique per item, cost centre and project
    // (validateContent), order or not.
    items: [
      { ...serviceLine, quantity: 2 },
      { ...serviceLine, quantity: 1 },
    ],
  });
  t.deepEqual(
    [
      twice.code,
      twice.details?.field,
      twice.message.includes('with the same cost centre and project'),
    ],
    ['VALIDATION_ERROR', 'items[1].item', true],
    `the service on two lines with the same centre and project: refused, as on any invoice (${twice.message})`
  );
  // verifier-2 r77 note 1: the party stays.
  const party = await V.fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.draft.name,
    party: 'KH Khác',
    date: '2026-04-23',
    items: [serviceLine],
  });
  t.deepEqual(
    [party.code, party.details?.field, party.message.includes(so.name)],
    ['VALIDATION_ERROR', 'party', true],
    `another party: refused, naming the order (${party.message})`
  );
  t.deepEqual(
    await rows(),
    [
      ['Lắp Đặt', service, 2],
      ['Bàn Gỗ', table, 1],
    ],
    'the refusals saved nothing'
  );

  // verifier-2 r79 note 1: a draft not made from an order takes no orderItem.
  const plain = await V.write('create_draft_sales_invoice', {
    party: 'KH Đặt Hàng',
    date: '2026-04-23',
    items: [serviceLine],
  });
  const notFromOrder = await V.fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: plain.name,
    party: 'KH Đặt Hàng',
    date: '2026-04-23',
    items: [{ ...serviceLine, orderItem: service }],
  });
  t.deepEqual(
    [
      notFromOrder.code,
      notFromOrder.details?.field,
      /wasn't made from an order/.test(notFromOrder.message),
    ],
    ['VALIDATION_ERROR', 'items[0].orderItem', true],
    `an orderItem on a draft not made from an order: refused (${notFromOrder.message})`
  );

  // lead r80 (ui-dev's order pages): the document view names the order.
  const viewed = async (name: string) =>
    (await V.view('document', { schemaName: 'SalesInvoice', name })).payload
      .document;
  const fromOrder = await viewed(inv.draft.name);
  const notOrder = await viewed(plain.name);
  t.deepEqual(
    [fromOrder.order, 'order' in notOrder],
    [so.name, false],
    'an invoice made from an order names it; one not made from an order has no key'
  );
});

test('verifier-2 r77 note 2: an order action and its call attach together; a failed attach leaves the order as it was', async (t) => {
  const so = await V.write('create_draft_sales_order', {
    party: 'KH Đặt Hàng',
    date: '2026-04-24',
    items: [{ item: 'Lắp Đặt', quantity: 1, rate: '500000', tax: null }],
  });
  const audits = async () =>
    (
      (await vn.db.getAllRaw('AuditRecord', {
        fields: ['name'],
        filters: { targetName: so.name },
      })) as Any[]
    ).length;
  const before = await audits();
  const failing = {
    key: 'attach-fails',
    reference: null,
    attach: async () => {
      throw new Error('the call log refused the attach');
    },
  } as Any;
  let refused: Any = null;
  try {
    await confirmOrderTool.run(
      { fyo: vn, store: new AgentCallStore(vn) },
      { order: so.name, agentId: 'orders-agent', reason: 'accepted' },
      failing
    );
  } catch (e) {
    refused = e;
  }
  const got = (await V.read('get_order', { order: so.name })).order;
  t.deepEqual(
    [Boolean(refused), got.status, await audits()],
    [true, 'draft', before],
    'the attach failed: still a draft, no OrderConfirmed record'
  );
  await V.write('confirm_order', { order: so.name, reason: 'accepted' });
  t.equal(
    (await V.read('get_order', { order: so.name })).order.status,
    'confirmed',
    'then confirmed once'
  );
});

test('VN close and cancel stop drafting', async (t) => {
  const mk = async () => {
    const o = await V.write('create_draft_sales_order', {
      party: 'KH Đặt Hàng',
      date: '2026-04-22',
      items: [{ item: 'Bàn Gỗ', quantity: 2, rate: '1000000', tax: null }],
    });
    await V.write('confirm_order', { order: o.name, reason: 'ok' });
    return o.name as string;
  };
  const c1 = await mk();
  await V.write('close_order', { order: c1, reason: 'no longer needed' });
  const closed = await V.fails('draft_invoice_from_order', {
    order: c1,
    date: '2026-04-23',
  });
  t.deepEqual(
    [closed.code, closed.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOTHING_LEFT'],
    'closed with nothing delivered: nothing drafted'
  );
  const c2 = await mk();
  const cancelled = await V.write('cancel_order', {
    order: c2,
    reason: 'wrong customer',
  });
  t.equal(cancelled.order.status, 'cancelled', 'cancelled');
  const none = await V.fails('draft_shipment_from_order', {
    order: c2,
    date: '2026-04-23',
  });
  t.equal(none.details?.reason, 'ORDER_NOT_OPEN', 'cancelled: nothing drafted');
  const twice = await V.fails('confirm_order', { order: c2 });
  t.ok(
    /cancelled/.test(twice.message),
    `a cancelled order can't be confirmed (${twice.message})`
  );
  // Lead r141 (verifier-2 r106 note 1): a closed or cancelled order's
  // state is its status; the lines keep what was left.
  const all = (await V.read('list_orders', { filter: 'all' })).orders;
  for (const [name, status] of [
    [c1, 'closed'],
    [c2, 'cancelled'],
  ]) {
    const p = (await V.read('get_order', { order: name })).order.progress;
    const row = all.find((x: Any) => x.name === name);
    t.deepEqual(
      [p.state, row?.state, p.deliverySide, p.toDeliver, p.lines[0].toDeliver],
      [status, status, true, true, 2],
      `${status}, a stock order with 2 left to deliver: state ${status} in get_order and list_orders; its line still says 2 to deliver`
    );
  }
});

test('VN quote → order → invoice', async (t) => {
  const q = await V.write('create_draft_quote', {
    party: 'KH Đặt Hàng',
    date: '2026-04-24',
    items: [{ item: 'Ghế Gỗ', quantity: 4, rate: '250000', tax: null }],
  });
  const o = await V.write('convert_quote_to_order', {
    quote: q.name,
    date: '2026-04-25',
  });
  t.deepEqual(
    [
      o.order.quote,
      o.order.status,
      o.order.lines[0].quantity,
      o.order.lines[0].rate,
    ],
    [q.name, 'draft', 4, '250000.00'],
    'a draft order from the quote, its lines and rates'
  );
  await V.write('confirm_order', { order: o.order.name });
  const inv = await V.write('draft_invoice_from_order', {
    order: o.order.name,
    date: '2026-04-26',
  });
  const row = (await vn.db.get('SalesInvoice', inv.draft.name, [
    'grandTotal',
    'order',
  ])) as Any;
  t.equal(row.order, o.order.name, 'the invoice names the order');

  // #75 (lead r128, S3-6): the quote says it became an order, naming it.
  const got = await V.read('get_quote', { name: q.name });
  t.deepEqual(
    [
      got.orders.map((x: Any) => [x.name, x.status]),
      got.orderedAs,
      got.orderedMore,
    ],
    [[[o.order.name, 'confirmed']], o.order.name, 0],
    'get_quote: the order made from it, and orderedAs names it; no more'
  );
  // #75 task 75 v2 (lead: "Ordered" only for a confirmed order; the server
  // sends its status next to orderedAs), and each order's state, as
  // get_order gives it, for the quote page's list of its orders.
  t.deepEqual(
    [got.orderedAsStatus, got.orders.map((x: Any) => x.state)],
    ['confirmed', ['open']],
    'get_quote: orderedAsStatus confirmed; the order with its state (goods, nothing delivered: open)'
  );
  const q2 = await V.write('create_draft_quote', {
    party: 'KH Đặt Hàng',
    date: '2026-04-27',
    items: [{ item: 'Ghế Gỗ', quantity: 1, rate: '250000', tax: null }],
  });
  const o2 = await V.write('convert_quote_to_order', {
    quote: q2.name,
    date: '2026-04-27',
  });
  await V.write('cancel_order', { order: o2.order.name, reason: 'not needed' });
  const quotes = async (ordered?: boolean) =>
    (
      await V.read('list_quotes', ordered === undefined ? {} : { ordered })
    ).quotes.map((x: Any) => [
      x.name,
      x.orderedAs,
      x.orderedMore,
      x.orderedAsStatus,
    ]);
  t.deepEqual(
    (await quotes()).filter(([name]: string[]) =>
      [q.name, q2.name].includes(name)
    ),
    [
      [q2.name, null, 0, null],
      [q.name, o.order.name, 0, 'confirmed'],
    ],
    'list_quotes: orderedAs, orderedMore and orderedAsStatus per quote; its only order cancelled, null, 0 and null'
  );
  t.deepEqual(
    [
      (await quotes(true)).some(([name]: string[]) => name === q.name),
      (await quotes(true)).some(([name]: string[]) => name === q2.name),
      (await quotes(false)).some(([name]: string[]) => name === q2.name),
    ],
    [true, false, true],
    'ordered true / false filters by it'
  );
  // verifier-2 r106: two live orders from one quote; orderedAs is the
  // newest, not the oldest.
  const o3 = await V.write('convert_quote_to_order', {
    quote: q2.name,
    date: '2026-04-28',
  });
  const o4 = await V.write('convert_quote_to_order', {
    quote: q2.name,
    date: '2026-04-29',
  });
  const got2 = await V.read('get_quote', { name: q2.name });
  t.deepEqual(
    [got2.orderedAsStatus, got2.orders.map((x: Any) => x.state)],
    ['draft', ['cancelled', 'open', 'open']],
    'its live orders all drafts: orderedAsStatus draft (the page says "Order drafted"); each order with its state'
  );
  t.deepEqual(
    [
      got2.orders.map((x: Any) => [x.name, x.status]),
      got2.orderedAs,
      got2.orderedMore,
    ],
    [
      [
        [o2.order.name, 'cancelled'],
        [o3.order.name, 'draft'],
        [o4.order.name, 'draft'],
      ],
      o4.order.name,
      1,
    ],
    'two live orders from one quote: orders oldest first; orderedAs the newest; orderedMore 1 (the cancelled one not counted)'
  );
  // #75 task 75 (lead: "the first and 'and N more'"): list_quotes and the
  // view give the same count as get_quote, so the page words what the agent
  // reads.
  const row2 = (await V.read('list_quotes', { ordered: true })).quotes.find(
    (x: Any) => x.name === q2.name
  );
  t.deepEqual(
    [row2?.orderedAs, row2?.orderedMore, row2?.orderedAsStatus],
    [o4.order.name, 1, 'draft'],
    'list_quotes: the same orderedAs, orderedMore and orderedAsStatus'
  );
  // #75 task 75 v2 (lead): "Ordered" only for a confirmed order. Once one
  // of its live orders is confirmed, the quote names that one, though a
  // newer draft exists: the newest confirmed order, else the newest draft.
  await V.write('confirm_order', { order: o3.order.name });
  const got3 = await V.read('get_quote', { name: q2.name });
  const row3 = (await V.read('list_quotes', { ordered: true })).quotes.find(
    (x: Any) => x.name === q2.name
  );
  t.deepEqual(
    [
      got3.orderedAs,
      got3.orderedAsStatus,
      got3.orderedMore,
      row3?.orderedAs,
      row3?.orderedAsStatus,
      row3?.orderedMore,
    ],
    [o3.order.name, 'confirmed', 1, o3.order.name, 'confirmed', 1],
    'an older confirmed order and a newer draft: orderedAs the confirmed one, orderedAsStatus confirmed, orderedMore 1, in get_quote and list_quotes'
  );
});

test("VN a party in another currency: exchangeRate as for an invoice; documents from it take the day's rate (#61)", async (t) => {
  const noRate = await V.fails('create_draft_sales_order', {
    party: 'KH Euro',
    date: '2026-04-27',
    items: [{ item: 'Bàn Gỗ', quantity: 1, rate: '100.00', tax: null }],
  });
  t.deepEqual(
    [noRate.code, noRate.details?.issues?.[0]?.field ?? noRate.details?.field],
    ['VALIDATION_ERROR', 'exchangeRate'],
    'no exchangeRate: refused, as for an invoice'
  );
  const eur = await V.write('create_draft_sales_order', {
    party: 'KH Euro',
    date: '2026-04-27',
    items: [{ item: 'Bàn Gỗ', quantity: 1, rate: '100.00', tax: null }],
    exchangeRate: '27000',
  });
  t.deepEqual(
    [eur.currency, eur.exchangeRate],
    ['EUR', 27000],
    'in EUR at 27,000'
  );
  await V.write('confirm_order', { order: eur.name });
  // #61 (lead r98): no longer refused by the tools; the day's rate is
  // required (the core's EXCHANGE_RATE_REQUIRED, on exchangeRate).
  const doc = await V.fails('draft_invoice_from_order', {
    order: eur.name,
    date: '2026-04-28',
  });
  t.deepEqual(
    [doc.code, doc.details?.field, doc.details?.reason],
    ['VALIDATION_ERROR', 'exchangeRate', 'EXCHANGE_RATE_REQUIRED'],
    `documents from it: the day's rate required (${doc.message.slice(0, 60)}…)`
  );
});

test('VN views: /api/view/orders and /api/view/order/<name>', async (t) => {
  const list = await V.view('orders', {}, { filter: 'all' });
  t.equal(list.status, 200);
  t.ok(
    list.payload.orders.orders.some((o: Any) => o.name === n.po),
    'all orders listed'
  );
  const one = await V.view('order', { name: n.so });
  t.deepEqual(
    [
      one.status,
      one.payload.order.name,
      one.payload.order.progress.lines.length,
    ],
    [200, n.so, 2],
    'one order with its progress per line'
  );
});

test('VN cleanup', async () => {
  await vn.close();
});

/* ================================================================== */
/* United States                                                        */
/* ================================================================== */

const us = getTestFyo({ postingGate: approvalsPostingGate });
const U = harness(us, 'us');

test('US: a sales order for a service, billed in part; list_orders', async (t) => {
  const options = await resolveSetupWizardOptions(us, {
    country: 'United States',
    companyName: 'Orders Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, us);
  await U.write('create_party', { name: 'Order Customer', role: 'Customer' });
  await U.write('create_item', {
    name: 'Consulting Hour',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  const o = await U.write('create_draft_sales_order', {
    party: 'Order Customer',
    date: '2026-05-01',
    items: [
      { item: 'Consulting Hour', quantity: 40, rate: '150.00', tax: null },
    ],
  });
  await U.write('confirm_order', { order: o.name });
  // #75 (lead r128, S3-5): nothing to deliver, so not "delivered".
  const state = async () => {
    const p = (await U.read('get_order', { order: o.name })).order.progress;
    return [p.deliverySide, p.state, p.toDeliver];
  };
  t.deepEqual(
    await state(),
    [false, 'to bill', false],
    'confirmed, a service only: to bill, no delivery side'
  );
  const inv = await U.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-05-15',
    lines: [{ orderItem: o.lines[0].orderItem, quantity: 10 }],
  });
  await U.postAll([inv.draft]);
  t.deepEqual(
    await state(),
    [false, 'partly billed', false],
    '10 of 40 billed: partly billed'
  );
  const toBill = await U.read('list_orders', { filter: 'toBill' });
  const row = toBill.orders.find((x: Any) => x.name === o.name);
  t.deepEqual(
    [o.grandTotal, row?.lines[0].toBill],
    ['6000.00', 30],
    '6,000.00 ordered; 30 hours left to bill'
  );
  t.deepEqual(
    [row?.state, row?.deliverySide],
    ['partly billed', false],
    'list_orders: its state and deliverySide'
  );
  const rest = await U.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-05-20',
  });
  await U.postAll([rest.draft]);
  t.deepEqual(
    await state(),
    [false, 'completed', false],
    'all billed: completed'
  );
  // Lead r141 (verifier-2 r106 note 1): closed with 3 of 5 hours unbilled,
  // a services-only order reads "closed", not "partly billed" (nor, with
  // nothing billed, "to bill"); cancelled reads "cancelled".
  const mk = async (quantity: number) => {
    const d = await U.write('create_draft_sales_order', {
      party: 'Order Customer',
      date: '2026-06-01',
      items: [{ item: 'Consulting Hour', quantity, rate: '150.00', tax: null }],
    });
    await U.write('confirm_order', { order: d.name });
    return d;
  };
  const part = await mk(5);
  const two = await U.write('draft_invoice_from_order', {
    order: part.name,
    date: '2026-06-02',
    lines: [{ orderItem: part.lines[0].orderItem, quantity: 2 }],
  });
  await U.postAll([two.draft]);
  await U.write('close_order', { order: part.name, reason: 'done for now' });
  const untouched = await mk(4);
  await U.write('close_order', { order: untouched.name, reason: 'not needed' });
  const dropped = await mk(1);
  await U.write('cancel_order', { order: dropped.name, reason: 'mistake' });
  const listed = (await U.read('list_orders', { filter: 'all' })).orders;
  const seen = async (d: Any) => {
    const p = (await U.read('get_order', { order: d.name })).order.progress;
    const row = listed.find((x: Any) => x.name === d.name);
    return [p.state, row?.state, p.lines[0].toBill];
  };
  t.deepEqual(
    [await seen(part), await seen(untouched), await seen(dropped)],
    [
      ['closed', 'closed', 3],
      ['closed', 'closed', 4],
      ['cancelled', 'cancelled', 1],
    ],
    'closed (2 of 5 billed; none of 4) and cancelled: state is the status in get_order and list_orders; each line still says what was left to bill'
  );
});

closeTestFyo(us, `${__filename}-us`);
