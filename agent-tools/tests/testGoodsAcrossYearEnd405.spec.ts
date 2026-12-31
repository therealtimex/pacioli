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
const newItem = (name: string, unit?: string) => ({
  name,
  ...(unit ? { unit } : {}),
  for: 'Both',
  itemType: 'Product',
  trackItem: true,
  incomeAccount: accountName('5111'),
  rate: '1000000',
  tax: 'VAT-10-OUT',
});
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
async function order(date: string, quantity: number, item = 'Ghế 10') {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date,
    items: [{ ...goods(item, quantity), tax: 'VAT-10-OUT' }],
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
    await write('create_item', newItem(name));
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
      'Shipped by 31 Dec 2025 and invoiced after it: 1. Their cost, 30,000,000 đồng, is in this year. Their revenue, 50,000,000 đồng before tax, is in the next.'
    ),
    words.en
  );
  t.ok(words.vi.includes('Giá vốn 30.000.000 đồng'), words.vi);
  t.ok(words.vi.includes('31/12/2025'), words.vi);
  t.ok(words.pl.startsWith('Wydane do 31.12.2025, '), words.pl);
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
  t.deepEqual(
    await named(s, draft),
    { notInvoiced: { [s]: [2400, null] } },
    'made from it, for six: the other four are named'
  );
  t.deepEqual((await rowOf('notInvoiced', s)).partly, {
    invoices: [draft],
    goods: [{ item: 'Ghế 10', rest: 4, shipped: 10 }],
  });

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
  t.ok(words.en.includes('check when it’s due'), words.en);
  t.notOk(words.en.includes('by 31 Dec 2025, from'), 'no day to wait for');
  t.ok(words.en.includes('First look whether these goods are invoiced'));
  t.ok(words.en.includes('invoice only the missing part'), 'not yet over');
  const asks = 'ask your accountant now about the dates and any applicable tax';
  t.notOk(words.en.includes(asks), 'before the year is over: when it’s due');
  t.ok(over.notInvoiced!.words.en.includes(`${asks} before invoicing`));
  t.notOk(over.notInvoiced!.words.en.includes('today’s date'), 'ask first');
  t.ok(yet.notShipped!.words.en.includes('goods that leave by 31 Dec 2025'));
  t.ok(yet.notShipped!.words.en.includes('First look whether there is a ship'));
  t.ok(over.notShipped!.words.en.includes('for example because you invoiced'));
  t.equal(over.notShipped!.documents.length, 1, 'a cut list');
  t.ok(over.notShipped!.count > 0, 'with how many there are');
  t.end();
});

test('the same customer and item, without a link: may be the same goods', async (t) => {
  const OTHER = 'Khách Khác';
  await write('create_party', { name: OTHER, role: 'Customer' });
  for (const name of ['Đèn 10', 'Kệ 10'])
    await write('create_item', newItem(name));
  await write('create_draft_purchase_receipt', {
    party: SUPPLIER,
    date: '2025-01-02',
    items: ['Đèn 10', 'Kệ 10'].map((item) => ({
      item,
      quantity: 100,
      rate: '600000',
      location: LOCATION,
    })),
  }).then((r) => post('PurchaseReceipt', r.name));
  const list = async (kind: string) =>
    (await check()).goodsAcrossYearEnd[kind] as Any;
  const s = await ship('2025-12-24', 5, 'Đèn 10');
  const lone = await rowOf('notInvoiced', s);
  t.notOk(lone.maybeSame, 'no invoice of this item');
  const own = await sell('2025-12-24', [goods('Đèn 10', 5)]);
  const else_ = await sell('2025-12-24', [goods('Kệ 10', 5)]);
  const theirs = await write('create_draft_sales_invoice', {
    party: OTHER,
    date: '2025-12-24',
    items: [{ ...goods('Đèn 10', 5), tax: 'VAT-10-OUT' }],
  });
  await post('SalesInvoice', theirs.name);
  t.deepEqual(
    [
      (await rowOf('notInvoiced', s)).maybeSame,
      (await rowOf('notShipped', own)).maybeSame,
      (await rowOf('notShipped', else_)).maybeSame,
      (await rowOf('notShipped', theirs.name)).maybeSame,
    ],
    [[own], [s], undefined, undefined],
    'on both lists; not another item, nor another customer'
  );
  for (const [kind, a] of [
    ['notInvoiced', 'an invoice without a shipment that'],
    ['notShipped', 'a shipment without an invoice that'],
  ]) {
    const { words, documents } = await list(kind);
    const n = documents.filter((d: Any) => d.maybeSame).length;
    t.ok(
      words.en.includes(`For ${n} of these, there is ${a} has the same`),
      words.en
    );
    t.notOk(/[{}]/.test(words.en + words.vi + words.pl), 'all filled in');
    t.deepEqual(
      [words.en, words.vi, words.pl].map(
        (w) =>
          w.split('\n').filter((l: string) => !l.includes(`, ${CUSTOMER}: `))
            .length
      ),
      kind === 'notInvoiced' ? [4, 4, 4] : [3, 3, 3],
      'found; the same goods; invoiced in part (shipments); what to do'
    );
  }

  const lists = (await goodsAcrossYearEnd(fyo, '2025-12-31'))!;
  for (const kind of ['notInvoiced', 'notShipped'] as const) {
    const all = lists[kind]!.documents;
    const n = all.filter((d) => d.maybeSame).length;
    const cut = (await goodsAcrossYearEnd(fyo, '2025-12-31', n))![kind]!;
    t.deepEqual(
      cut.documents,
      all.filter((d) => d.maybeSame),
      `${kind}: a list cut to ${n} of ${all.length} keeps these`
    );
  }

  // Drafting the invoice from the shipment names it, and refuses nothing.
  const from = async (shipment: string) =>
    write('draft_invoice_from_shipment', { shipment, date: '2025-12-30' });
  const draft = await from(s);
  t.deepEqual(
    [
      draft.maybeInvoiced.count,
      draft.maybeInvoiced.invoices.map((i: Any) => [i.name, i.date, i.items]),
    ],
    [1, [[own, '2025-12-24', ['Đèn 10']]]]
  );
  t.equal(
    draft.maybeInvoiced.invoices[0].words.en,
    `Invoice ${own} of 24 Dec 2025 to the same customer has Đèn 10 too, and isn’t linked to any shipment. If it is for these goods, don’t approve this one: they would be invoiced twice.`
  );
  await post('SalesInvoice', draft.name);

  // Linked now: neither it nor what was shipped, credited or is long past.
  const next = await ship('2025-12-26', 2, 'Đèn 10');
  const again = await from(next);
  t.deepEqual(
    again.maybeInvoiced.invoices.map((i: Any) => i.name),
    [own],
    'an invoice made from a shipment isn’t named'
  );
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: again.name,
  });
  await credit(own, '2025-12-27', 2, 'Đèn 10');
  const part = await from(next);
  t.equal(part.maybeInvoiced.count, 1, 'three of five are billed still');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: part.name });
  await credit(own, '2025-12-27', 3, 'Đèn 10');
  const none = await from(next);
  t.equal(none.maybeInvoiced, undefined, 'all of it was credited');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: none.name });
  const shipped = await sell('2025-12-26', [goods('Đèn 10', 1)]);
  await shipFor(shipped, '2025-12-26');
  await sell('2025-11-24', [goods('Đèn 10', 1)]);
  const o = await order('2025-12-26', 3, 'Đèn 10');
  await o.bill('2025-12-26', 3);
  await o.ship('2025-12-26', 3);
  const old = await from(next);
  t.equal(
    old.maybeInvoiced,
    undefined,
    'shipped from it, or by its order; 32 days before'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: old.name });
  const edge = await sell('2025-11-25', [goods('Đèn 10', 1)]);
  const last = await from(next);
  t.deepEqual(
    last.maybeInvoiced.invoices.map((i: Any) => i.name),
    [edge],
    '31 days before'
  );
  t.end();
});

test('the same goods in other quantities: the rest, by customer and item', async (t) => {
  const items = ['Bàn 11', 'Ghế 11', 'Tủ 11', 'Kệ 11'];
  const [more, less, equal, twoUnits] = items;
  for (const name of items)
    await write('create_item', newItem(name, name === less ? 'Kg' : undefined));
  await write('create_draft_purchase_receipt', {
    party: SUPPLIER,
    date: '2025-01-02',
    items: items.map((item) => ({
      item,
      quantity: 100,
      rate: '600000',
      location: LOCATION,
    })),
  }).then((r) => post('PurchaseReceipt', r.name));
  // Two of each, so that by pair the rest would come out wrong.
  await ship('2025-12-23', 12, more);
  await ship('2025-12-24', 3, more);
  await sell('2025-12-24', [goods(more, 5)]);
  await sell('2025-12-25', [goods(more, 4)]);
  await ship('2025-12-23', 2.5, less);
  await sell('2025-12-24', [goods(less, 7)]);
  await ship('2025-12-23', 6, equal);
  await sell('2025-12-24', [goods(equal, 6)]);
  await ship('2025-12-23', 9, twoUnits);
  await sell('2025-12-24', [goods(twoUnits, 1)]);
  const words = async (kind: string) =>
    (await check()).goodsAcrossYearEnd[kind].words as Any;
  const about = async (kind: string, item: string, lang = 'en') =>
    (await words(kind))[lang]
      .split('\n')
      .filter((l: string) => l.startsWith(`${item}, `));
  t.deepEqual(await about('notInvoiced', more), [
    `${more}, ${CUSTOMER}: 15 left, 9 are on invoices without a shipment. So even if it is the same sale, at least 6 have no invoice on this list. Look for it first. Check whether those 6 still need an invoice and follow the advice below before invoicing.`,
  ]);
  t.deepEqual(await about('notShipped', more), [], 'on the one list only');
  t.deepEqual(await about('notShipped', less), [
    `${less}, ${CUSTOMER}: 7 are invoiced, 2.5 are on shipments without an invoice. So even if it is the same sale, at least 4.5 have no shipment on this list. Look for it first. If they have left, enter a shipment for only those 4.5, with the day they left. If they haven’t, leave it.`,
  ]);
  t.match((await about('notShipped', less, 'vi'))[0], /ít nhất 4,5 chưa có/);
  for (const kind of ['notInvoiced', 'notShipped']) {
    t.deepEqual(await about(kind, equal), [], 'as many: nothing more to say');
    const { en, vi, pl } = await words(kind);
    t.notOk(/[{}]/.test(en + vi + pl), 'all filled in');
  }
  t.equal((await about('notInvoiced', twoUnits)).length, 1);
  const line = await fyo.db.getAllRaw('ShipmentItem', {
    fields: ['name', 'unit'],
    filters: { item: twoUnits },
  });
  await fyo.db.update('ShipmentItem', {
    name: line[0].name as string,
    unit: 'Kg',
  } as Any);
  t.deepEqual(
    await about('notInvoiced', twoUnits),
    [],
    'counted in two units: no sum'
  );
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
