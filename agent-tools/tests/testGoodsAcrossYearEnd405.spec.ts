/**
 * Issues 405 and 409: Month end names goods whose shipment and invoice are on
 * two sides of the year's last day, or that have one of the two only; for a
 * period that ends on that day, and in no figure.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { goodsAcrossYearEnd } from '../goodsAcrossYearEnd';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-year-end-405-01';
const CUSTOMER = 'Khách Mẫu';
const SUPPLIER = 'Nhà Cung Cấp Mẫu';
const LOCATION = 'Kho Mẫu';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2025 });

let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `year-end-${tool}-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử cuối năm',
    ...input,
  });
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
async function post(schemaName: string, name: string): Promise<string> {
  const req = await write('request_approval', { schemaName, name });
  await approve(req.approval.id);
  await write('submit_document', { schemaName, name });
  return name;
}
const goods = (item: string, quantity: number) => ({
  item,
  quantity,
  rate: '1000000',
});
async function ship(date: string, quantity: number, item = 'Ghế 10') {
  const s = await write('create_draft_shipment', {
    party: CUSTOMER,
    date,
    items: [{ ...goods(item, quantity), location: LOCATION }],
  });
  return post('Shipment', s.name);
}
const draftOf = async (shipment: string, date: string) =>
  (await write('draft_invoice_from_shipment', { shipment, date }))
    .name as string;
async function bill(shipment: string, date: string, quantity?: number) {
  const draft = await draftOf(shipment, date);
  if (quantity) {
    const doc = (await fyo.doc.getDoc('SalesInvoice', draft)) as Any;
    await doc.items[0].set('quantity', quantity);
    await doc.sync();
  }
  return post('SalesInvoice', draft);
}
async function order(date: string, quantity: number) {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date,
    items: [{ ...goods('Ghế 10', quantity), tax: 'VAT-10-OUT' }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const orderItem = so.progress.lines[0].orderItem as string;
  const input = (day: string, n: number) => ({
    order: so.name,
    date: day,
    lines: [{ orderItem, quantity: n }],
  });
  return {
    ship: async (day: string, n: number) => {
      const s = await write('draft_shipment_from_order', {
        ...input(day, n),
        location: LOCATION,
      });
      return post('Shipment', s.draft.name);
    },
    bill: async (day: string, n: number) => {
      const i = await write('draft_invoice_from_order', input(day, n));
      return post('SalesInvoice', i.draft.name);
    },
  };
}
async function back(shipment: string, date: string, quantity: number) {
  const doc = (await fyo.doc.getDoc('Shipment', shipment)) as Any;
  const ret = await doc.getReturnDoc();
  await ret.set('date', new Date(`${date}T00:00:00`));
  await ret.items[0].set('quantity', -quantity);
  await ret.sync();
  return post('Shipment', ret.name);
}
async function credit(
  invoice: string,
  date: string,
  quantity?: number,
  item = 'Ghế 10'
) {
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice,
    date,
    returnReason: 'trả lại hàng',
    ...(quantity ? { lines: [{ item, quantity }] } : {}),
  });
  return post('SalesInvoice', note.name);
}
/** Shipped at 600,000 each and sold at 1,000,000: in thousands. */
type Found = Record<string, [cost: number | null, revenue: number | null]>;
const check = (toDate = '2025-12-31', fromDate = '2025-12-01') =>
  read('get_period_close_check', { fromDate, toDate });
/** What Month end names of these documents, by list. */
async function named(...names: string[]) {
  const { goodsAcrossYearEnd: x } = await check();
  const out: Record<string, Found> = {};
  for (const kind of [
    'invoicedLater',
    'notInvoiced',
    'shippedLater',
    'notShipped',
  ])
    for (const d of x?.[kind]?.documents ?? [])
      if (names.includes(d.name))
        (out[kind] ??= {})[d.name] = [d.cost, d.revenue].map((v) =>
          v === undefined ? null : Number(v) / 1000
        ) as [number | null, number | null];
  return out;
}
const rowOf = async (kind: string, name: string) =>
  (await check()).goodsAcrossYearEnd[kind].documents.find(
    (d: Any) => d.name === name
  );
async function sell(date: string, lines: Any[]) {
  const s = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date,
    items: lines.map((l) => ({ tax: 'VAT-10-OUT', ...l })),
  });
  return post('SalesInvoice', s.name);
}
async function shipFor(invoice: string, date: string) {
  const s = await write('draft_shipment_from_invoice', {
    invoice,
    date,
    location: LOCATION,
  });
  return post('Shipment', s.name ?? s.draft.name);
}

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_location', { name: LOCATION });
  for (const name of ['Ghế 10', 'Tủ 10'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: accountName('5111'),
      rate: '1000000',
      tax: 'VAT-10-OUT',
    });
  await write('create_item', {
    name: 'Tư vấn',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    rate: '1000000',
    tax: 'VAT-10-OUT',
  });
  const r = await write('create_draft_purchase_receipt', {
    party: SUPPLIER,
    date: '2025-01-02',
    items: ['Ghế 10', 'Tủ 10'].map((item) => ({
      item,
      quantity: 500,
      rate: '600000',
      location: LOCATION,
    })),
  });
  await post('PurchaseReceipt', r.name);
  t.equal((await check()).goodsAcrossYearEnd, undefined, 'nothing to name');
  t.end();
});

test('shipped on 30 December: not invoiced, then invoiced in January', async (t) => {
  const s = await ship('2025-12-30', 50);
  t.deepEqual(await named(s), { notInvoiced: { [s]: [30000, null] } });
  const draft = await draftOf(s, '2026-01-05');
  t.equal((await rowOf('notInvoiced', s)).draft, draft, 'a draft is waiting');
  const before = await check();
  await post('SalesInvoice', draft);
  const after = await check();
  t.deepEqual(after.goodsAcrossYearEnd, {
    lastDay: '2025-12-31',
    currency: 'VND',
    invoicedLater: {
      count: 1,
      cost: '30000000.00',
      revenue: '50000000.00',
      documents: [
        {
          name: s,
          party: CUSTOMER,
          date: '2025-12-30',
          cost: '30000000.00',
          revenue: '50000000.00',
          others: [{ name: draft, date: '2026-01-05' }],
        },
      ],
      words: after.goodsAcrossYearEnd.invoicedLater.words,
    },
  });
  t.deepEqual(
    [before.ready, after.ready, after.trialBalance],
    [true, true, before.trialBalance],
    'information: ready and the figures stay'
  );
  const { words } = after.goodsAcrossYearEnd.invoicedLater;
  t.ok(
    words.en.startsWith(
      'Shipped by 31/12/2025 and invoiced after it: 1. Their cost, 30,000,000 đồng, is in this year. Their revenue, 50,000,000 đồng before tax, is in the next.'
    ),
    words.en
  );
  t.ok(words.vi.includes('Giá vốn 30.000.000 đồng'), words.vi);
  t.notOk(/[{}]/.test(words.en + words.vi + words.pl), 'all filled in');
  t.equal(
    (await check('2025-11-30', '2025-11-01')).goodsAcrossYearEnd,
    undefined,
    'only at the year’s end'
  );
  await credit(draft, '2026-01-20', 10);
  t.deepEqual(
    await named(s),
    { invoicedLater: { [s]: [30000, 40000] } },
    'less what was credited since'
  );
  t.end();
});

test('invoiced on 30 December: not shipped, then shipped in January', async (t) => {
  const i = await sell('2025-12-30', [goods('Ghế 10', 50), goods('Tư vấn', 7)]);
  t.deepEqual(
    await named(i),
    { notShipped: { [i]: [null, 50000] } },
    'without the service'
  );
  const s = await ship('2026-01-05', 50);
  // As the form makes one; the tool takes the service along.
  await fyo.db.update('Shipment', { name: s, backReference: i });
  t.deepEqual(await named(i, s), { shippedLater: { [i]: [30000, 50000] } });
  t.deepEqual((await rowOf('shippedLater', i)).others, [
    { name: s, date: '2026-01-05' },
  ]);
  const part = await sell('2025-12-28', [goods('Ghế 10', 10)]);
  const some = await ship('2025-12-29', 6);
  await fyo.db.update('Shipment', { name: some, backReference: part });
  t.deepEqual(
    await named(part, some),
    { notShipped: { [part]: [null, 4000] } },
    'the rest hasn’t left'
  );
  const only = await sell('2025-12-30', [goods('Tư vấn', 3)]);
  t.deepEqual(await named(only), {}, 'a service has no shipment');
  const undone = await sell('2025-12-29', [goods('Ghế 10', 5)]);
  await credit(undone, '2025-12-30');
  t.deepEqual(await named(undone), {}, 'credited: nothing to ship');
  t.end();
});

test('orders: only the part on two sides', async (t) => {
  const o = await order('2025-12-10', 10);
  const [a, b] = [await o.ship('2025-12-20', 4), await o.ship('2026-01-03', 6)];
  const i = await o.bill('2025-12-28', 10);
  t.deepEqual(await named(a, b, i), { shippedLater: { [i]: [3600, 6000] } });

  const p = await order('2025-12-10', 10);
  const c = await p.ship('2025-12-28', 10);
  const j = await p.bill('2025-12-29', 6);
  t.deepEqual(await named(c, j), { notInvoiced: { [c]: [2400, null] } });
  const k = await p.bill('2026-01-04', 3);
  t.deepEqual(await named(c, j, k), {
    invoicedLater: { [c]: [1800, 3000] },
    notInvoiced: { [c]: [600, null] },
  });

  const f = await order('2025-12-10', 10);
  const [g, h] = [await f.ship('2025-12-20', 4), await f.ship('2026-01-03', 6)];
  const n = await f.bill('2025-12-28', 4);
  t.deepEqual(await named(g, h, n), {}, 'what left first is billed first');

  const q = await order('2025-06-10', 4);
  const d = await q.ship('2025-06-12', 4);
  t.deepEqual(
    await named(d),
    { notInvoiced: { [d]: [2400, null] } },
    'a shipment of June nobody invoiced'
  );
  const l = await q.bill('2025-12-31', 4);
  t.deepEqual(await named(d, l), {}, 'both in the year');
  t.end();
});

test('goods that came back', async (t) => {
  const s = await ship('2025-12-22', 5);
  await back(s, '2025-12-27', 2);
  t.deepEqual(await named(s), { notInvoiced: { [s]: [1800, null] } });
  await back(s, '2026-01-08', 3);
  t.equal((await rowOf('notInvoiced', s)).cameBack, '2026-01-08');

  const i = await sell('2025-12-20', [goods('Ghế 10', 5)]);
  const out = await shipFor(i, '2025-12-21');
  await back(out, '2025-12-28', 5);
  t.deepEqual(
    await named(i, out),
    {},
    'they were shipped: a credit note is missing, no shipment'
  );
  await credit(i, '2026-01-05');
  t.deepEqual(await named(i, out), {});
  t.end();
});

test('credit notes: what is left brought its own price', async (t) => {
  const s = await ship('2025-12-11', 10);
  await back(s, '2025-12-15', 5);
  const i = await bill(s, '2026-01-06', 10);
  await credit(i, '2026-01-07', 5);
  t.deepEqual(
    await named(s, i),
    { invoicedLater: { [s]: [3000, 5000] } },
    'five are left, at 1,000,000 each'
  );
  const j = await sell('2025-12-12', [
    goods('Ghế 10', 10),
    { ...goods('Tủ 10', 2), rate: '3000000' },
  ]);
  await credit(j, '2025-12-20', 4);
  t.deepEqual(await named(j), { notShipped: { [j]: [null, 12000] } });
  await credit(j, '2026-01-07');
  t.deepEqual(
    await named(j),
    { notShipped: { [j]: [null, 12000] } },
    'credited in the next year: this one keeps the revenue'
  );
  t.equal((await rowOf('notShipped', j)).credited, '2026-01-07');

  // Goods whose own income account is for income in advance.
  const chair = () => fyo.doc.getDoc('Item', 'Ghế 10') as Promise<Any>;
  const usual = (await chair()).incomeAccount;
  const incomeOn = async (incomeAccount: string) =>
    (await chair()).setAndSync({ incomeAccount });
  await incomeOn(accountName('3387'));
  const advance = await sell('2025-12-30', [
    goods('Ghế 10', 10),
    goods('Tủ 10', 1),
  ]);
  const alone = await sell('2025-12-30', [
    goods('Ghế 10', 10),
    goods('Tư vấn', 1),
  ]);
  await incomeOn(usual);
  t.deepEqual(await named(alone), {}, 'nor beside a service');
  t.deepEqual(
    await named(advance),
    { notShipped: { [advance]: [null, 1000] } },
    'income in advance is no revenue of the year'
  );

  const fewer = await order('2025-12-10', 10);
  const less = await fewer.bill('2025-12-14', 10);
  await credit(less, '2025-12-15', 4);
  const six = await fewer.ship('2025-12-16', 6);
  t.deepEqual(await named(less, six), {}, 'four credited, six shipped');

  const o = await order('2025-12-10', 10);
  const k = await o.bill('2025-12-14', 10);
  const a = await o.ship('2025-12-14', 6);
  await back(a, '2025-12-16', 2);
  await o.ship('2026-01-09', 4);
  t.deepEqual(
    await named(k, a),
    { shippedLater: { [k]: [2400, 4000] } },
    'two came back without a note'
  );
  t.end();
});

test('part of a shipment, discounts, and a year that isn’t over', async (t) => {
  const s = await ship('2025-12-23', 10);
  const draft = await bill(s, '2025-12-23', 6);
  t.deepEqual(await named(s, draft), {}, 'made from it: it counts as invoiced');

  await fyo.singles.AccountingSettings!.setAndSync({ enableDiscounting: true });
  const drafted = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2025-12-31',
    items: [goods('Ghế 10', 2), goods('Tủ 10', 3), goods('Tư vấn', 1)].map(
      (l) => ({ ...l, tax: 'VAT-10-OUT' })
    ),
  });
  const i = drafted.name as string;
  const sale = (await fyo.doc.getDoc('SalesInvoice', i)) as Any;
  await sale.items[0].set('itemDiscountPercent', 10);
  await sale.items[1].set('setItemDiscountAmount', true);
  await sale.items[1].set('itemDiscountAmount', fyo.pesa(200000));
  await sale.sync();
  await post('SalesInvoice', i);
  t.deepEqual(
    await named(i),
    { notShipped: { [i]: [null, 1800 + 2400] } },
    'after each line’s discount, without the service'
  );

  const at = async (now: string) =>
    (await goodsAcrossYearEnd(fyo, '2025-12-31', 1, new Date(now)))!;
  const [yet, over] = [
    await at('2025-12-31T03:00:00Z'),
    await at('2026-01-01T03:00:00Z'),
  ];
  const { words } = yet.notInvoiced!;
  t.ok(words.en.includes('invoice it by 31/12/2025'), words.en);
  t.notOk(words.en.includes('today’s date'), 'not yet');
  t.ok(over.notInvoiced!.words.en.includes('today’s date'));
  t.ok(yet.notShipped!.words.en.includes('Goods that leave by 31/12/2025'));
  t.ok(over.notShipped!.words.en.includes('for example because you invoiced'));
  t.equal(over.notShipped!.documents.length, 1, 'a cut list');
  t.ok(over.notShipped!.count > 0, 'with how many there are');
  t.end();
});

test('a company that keeps no stock isn’t asked for shipments', async (t) => {
  await sell('2024-12-30', [goods('Ghế 10', 1)]);
  const of2024 = () => goodsAcrossYearEnd(fyo, '2024-12-31');
  t.equal(await of2024(), null, 'stock is off and nothing was ever shipped');
  await fyo.singles.AccountingSettings!.setAndSync({ enableInventory: true });
  t.equal((await of2024())?.notShipped?.count, 1);
  t.end();
});

closeTestFyo(fyo, __filename);
