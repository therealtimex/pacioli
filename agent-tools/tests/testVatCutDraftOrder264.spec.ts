/**
 * Issue 264: which shipped goods a draft of an order bills. Each takes off
 * only the invoices drafted before it, so the first draft, rightly at 8 %, is
 * not told "don't approve it" once the rest of the order is drafted; and no
 * unit is billed at 8 % twice. An order of 10: 6 shipped on 30/12/2026, 4 on
 * 03/01/2027. Synthetic company; every figure is made up (shared rule 9).
 */
import {
  shipmentDays,
  unitsLeftAtCut,
  vatCutReading,
  vatCutSpans,
} from 'models/regionalModels/vn/vatCut';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { vatCutListed } from '../vatCut';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-cut-264-01';
const [DEC, JAN, LATE] = ['2026-12-30', '2027-01-03', '2027-01-05'];
const CUSTOMER = 'Khách Mẫu';
const TEN = [{ line: 1, tax: 'VAT-10-OUT' }];
let tokens: (string | undefined)[] = [];
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-cut-order-264-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử thứ tự hóa đơn',
      ...input,
    })
  ).result as Any;
const ask = async (schemaName: string, name: string) =>
  (await write('request_approval', { schemaName, name })).approval;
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
async function post(schemaName: string, name: string) {
  await approve((await ask(schemaName, name)).id);
  return write('submit_document', { schemaName, name });
}
async function cancel(name: string) {
  const on = { schemaName: 'SalesInvoice', name };
  const req = await write('request_approval', { ...on, action: 'cancel' });
  await approve(req.approval.id);
  return write('cancel_document', on);
}
const discard = (name: string) =>
  write('discard_draft', { schemaName: 'SalesInvoice', name });
const doc = (name: string) =>
  fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true });

interface Order {
  name: string;
  orderItem: string;
  shipments: string[];
}
async function order(
  parts: [day: string, quantity: number][],
  quantity = parts.reduce((n, [, q]) => n + q, 0)
): Promise<Order> {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: 'Kệ 8', quantity, rate: '1000000', tax: 'VAT-8-OUT' }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const o = {
    name: so.name as string,
    orderItem: so.progress.lines[0].orderItem as string,
    shipments: [] as string[],
  };
  for (const [day, q] of parts) await ship(o, day, q);
  return o;
}
async function ship(o: Order, date: string, quantity: number) {
  const s = await write('draft_shipment_from_order', {
    order: o.name,
    date,
    location: 'Kho Mẫu',
    lines: [{ orderItem: o.orderItem, quantity }],
  });
  await post('Shipment', s.draft.name);
  o.shipments.push(s.draft.name);
}
const bill = async (o: Order, quantity: number, lineTaxes?: typeof TEN) =>
  (
    await write('draft_invoice_from_order', {
      order: o.name,
      date: LATE,
      lines: [{ orderItem: o.orderItem, quantity }],
      ...(lineTaxes ? { lineTaxes } : {}),
    })
  ).draft.name as string;
const refused = (o: Order, quantity: number) =>
  bill(o, quantity).then(
    () => null,
    (e: Any) => e.details?.reason as string
  );
/** An 8 % draft's or invoice's day, and whether it is told 8 % had ended. */
async function at8(name: string) {
  const l = (await vatCutReading(await doc(name)))!.lines[0];
  return [l.day, l.ended];
}
/** The days its first and last unit left. */
async function days(name: string) {
  const d = (await doc(name)) as Any;
  const { first, last } = await shipmentDays(fyo, d, d.items[0]);
  return [first, last];
}

test('setup: a customer, an item at 8 %, stock', async (t) => {
  tokens = [
    process.env.PACIOLI_APPROVER_TOKEN,
    process.env.PACIOLI_AGENT_TOOL_TOKEN,
  ];
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  await write('create_item', {
    name: 'Kệ 8',
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '1000000',
    tax: 'VAT-8-OUT',
  });
  const r = await write('create_draft_purchase_receipt', {
    party: 'NCC Mẫu',
    date: '2026-12-01',
    items: [
      { item: 'Kệ 8', quantity: 2000, rate: '600000', location: 'Kho Mẫu' },
    ],
  });
  await post('PurchaseReceipt', r.name);
  t.end();
});

test('the rest drafted while the first waits: 8 % is still kept', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const six = await bill(o, 6);
  const four = await bill(o, 4, TEN);
  const { vatCut } = await ask('SalesInvoice', six);
  t.equal(vatCut.ended, false);
  t.match(vatCut.lines[0].words.en, /8% is kept, because .* 30\/12\/2026/);
  t.doesNotMatch(vatCut.message, /don’t approve/);
  t.deepEqual(await days(four), [JAN, JAN], 'the rest is January’s');

  // Followed to posting, in the order the advice gives.
  for (const [name, total] of [
    [six, '6480000.00'],
    [four, '4400000.00'],
  ]) {
    const posted = await post('SalesInvoice', name);
    t.equal(posted.document?.grandTotal ?? posted.grandTotal, total);
  }
  t.deepEqual(await at8(six), [DEC, false], 'posted: the same');
  const [listed] = await vatCutListed(fyo, 'sales', [
    { invoice: six, party: CUSTOMER, rate: '8', isReturn: false },
  ]);
  t.equal(listed.ended, false, 'nor does the VAT return ask to check it');
  t.end();
});

test('two drafts made in the same instant: by their numbers', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const six = await bill(o, 6);
  const four = await bill(o, 4, TEN);
  const [{ created }] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['created'],
    filters: { name: six },
  })) as Any[];
  await fyo.db.update('SalesInvoice', { name: four, created });
  const times = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['created'],
    filters: { name: ['in', [six, four]] },
  })) as Any[];
  t.equal(times[0].created, times[1].created, 'one instant');
  t.deepEqual(await at8(six), [DEC, false]);
  t.deepEqual(await days(four), [JAN, JAN]);
  t.end();
});

test('the first draft changed after the second was made', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const six = await bill(o, 6);
  await bill(o, 4, TEN);
  const out = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: six,
    party: CUSTOMER,
    date: '2027-01-06',
    items: [{ item: 'Kệ 8', quantity: 6, rate: '1000000', tax: 'VAT-8-OUT' }],
  });
  t.deepEqual(
    [out.grandTotal, out.vatCut.ended],
    ['6480000.00', false],
    'taken at 8 %'
  );
  t.end();
});

/** The first draft's quantity changed, at 8 %: its total, or the refusal. */
const raise = (name: string, quantity: number, more: Any = {}) =>
  write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name,
    party: CUSTOMER,
    date: LATE,
    items: [{ item: 'Kệ 8', quantity, rate: '1000000', tax: 'VAT-8-OUT' }],
    ...more,
  }).then(
    (r: Any) => r.grandTotal as string,
    (e: Any) => e
  );

test('the first raised onto units a later one has at 8 %: refused', async (t) => {
  for (const state of ['a draft', 'approved', 'posted']) {
    const o = await order([
      [DEC, 8],
      [JAN, 2],
    ]);
    const [a, b] = [await bill(o, 4), await bill(o, 4)];
    if (state === 'approved') await approve((await ask('SalesInvoice', b)).id);
    if (state === 'posted') await post('SalesInvoice', b);
    const e = await raise(a, 6);
    t.equal(e.details?.reason, 'VAT_CUT_ENDED', `the later is ${state}`);
    t.match(
      e.message,
      new RegExp(
        `8 units of this order line left by 2026-12-31.*Already billed at 8%.*: ${b}\\..*can have 4 at 8%, not 6.*VAT-10-OUT`
      )
    );
    t.equal(((await doc(a)) as Any).items[0].quantity, 4, 'unchanged');
    t.equal(await raise(a, 3), '3240000.00', 'lowered: taken');
    t.equal(await raise(a, 4), '4320000.00', 'and back to its own 4');
    // Once the later one is gone, its units are free again.
    if (state !== 'a draft') continue;
    await discard(b);
    t.equal(await raise(a, 8), '8640000.00', 'the later discarded: all 8');
  }
  t.end();
});

test('two parts raised one after the other: 8 % only once', async (t) => {
  const o = await order([
    [DEC, 8],
    [JAN, 2],
  ]);
  const [a, b] = [await bill(o, 3), await bill(o, 3)];
  t.equal(await raise(a, 5), '5400000.00', 'the first to 5: 2 were free');
  t.equal((await raise(b, 4)).details?.reason, 'VAT_CUT_ENDED', 'no more');
  t.equal((await raise(a, 6)).details?.reason, 'VAT_CUT_ENDED');
  t.equal(await raise(a, 4), '4320000.00', 'the first gives one back');
  t.equal(await raise(b, 4), '4320000.00', 'and the second takes it');
  t.end();
});

test('one drafted from the order, one from the shipment: once too', async (t) => {
  const o = await order([
    [DEC, 8],
    [JAN, 12],
  ]);
  const four = await bill(o, 4);
  const from = (more: Any = {}) =>
    write('draft_invoice_from_shipment', {
      shipment: o.shipments[0],
      date: LATE,
      ...more,
    }).then(
      (r: Any) => r.grandTotal as string,
      (e: Any) => e
    );
  const e = await from();
  t.equal(e.details?.reason, 'VAT_CUT_ENDED', 'its 8 and the 4: refused');
  t.match(e.message, /can have 4 at 8%, not 8/);
  await discard(four);
  t.equal(await from(), '8640000.00', 'the 4 discarded: all 8');
  t.equal(await refused(o, 1), 'VAT_CUT_ENDED', 'and none is left');
  t.end();
});

/** Goods of a posted shipment come back, and that is posted. */
async function giveBack(
  shipment: string,
  quantity: number,
  day = new Date(2027, 0, 4)
) {
  const sent = (await fyo.doc.getDoc('Shipment', shipment)) as Any;
  const back = await sent.getReturnDoc();
  await back.set('date', day);
  await back.items[0].set('quantity', -quantity);
  await back.sync();
  await post('Shipment', back.name);
}
/** Units free at 8 % beside the draft `other`, and those that stayed out. */
async function unitsLeft(o: Order, other: string) {
  const { units, shipped, others } = await unitsLeftAtCut(
    fyo.doc.getNewDoc('SalesInvoice', {}) as Any,
    o.orderItem,
    '2026-12-31',
    await vatCutSpans(fyo)
  );
  return [others.join(), units, shipped, other === others.join()];
}
/** An invoice drafted from a shipment, or the refusal. */
const fromShipment = (shipment: string) =>
  write('draft_invoice_from_shipment', { shipment, date: LATE }).then(
    (r: Any) => r as Any,
    (e: Any) => e
  );

test('January’s goods come back: December’s shipment is still at 8 %', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  await giveBack(o.shipments[1], 4);
  const six = await fromShipment(o.shipments[0]);
  t.equal(six.grandTotal, '6480000.00', 'all 6');
  await post('SalesInvoice', six.name);
  t.deepEqual(await at8(six.name), [DEC, false]);
  t.end();
});

test('part of December’s own goods come back', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  await giveBack(o.shipments[0], 2);
  t.equal(await refused(o, 6), 'VAT_CUT_ENDED', '6 from the order: refused');
  const own = await fromShipment(o.shipments[0]);
  t.equal(own.details?.reason ?? null, null, 'its own shipment: taken');
  t.deepEqual(
    [own.items?.[0].tax, own.items?.[0].quantity, own.grandTotal],
    ['VAT-8-OUT', 4, '4320000.00'],
    'what stayed out (issue 364)'
  );
  t.end();
});

/** Posts a credit note for part of an invoice's goods. */
async function creditPart(name: string, quantity: number) {
  const credit = await ((await doc(name)) as Any).getReturnDoc();
  await credit.set('date', new Date(2027, 0, 6));
  await credit.set('returnReason', 'trả lại hàng');
  await credit.items[0].set('quantity', -quantity);
  await credit.sync();
  await post('SalesInvoice', credit.name);
}

test('back and sent again in December: both shipments at 8 %, in any order', async (t) => {
  for (const [first, second, what] of [
    [0, 1, 'the first shipment first'],
    [1, 0, 'the second first'],
  ] as const) {
    const o = await order([[DEC, 6]]);
    await giveBack(o.shipments[0], 2, new Date(2026, 11, 30));
    await ship(o, '2026-12-31', 2);
    const made: string[] = [];
    for (const i of [first, second]) {
      const d = await fromShipment(o.shipments[i]);
      t.equal(
        d.grandTotal,
        i === 0 ? '4320000.00' : '2160000.00',
        `${what}: shipment ${i + 1} taken`
      );
      made[i] = d.name;
    }
    // Credited, the first bills 4: the second's 2 are still its own.
    await post('SalesInvoice', made[0]);
    await creditPart(made[0], 2);
    t.equal(await raise(made[1], 2), '2160000.00', `${what}: after the credit`);
  }
  t.end();
});

test('invoiced from the order, back, then from the shipment: refused', async (t) => {
  const o = await order([
    [DEC, 2],
    [JAN, 4],
  ]);
  await bill(o, 2);
  await giveBack(o.shipments[0], 2);
  const e = await fromShipment(o.shipments[0]);
  // Issue 364: nothing of it stayed out.
  t.equal(e.details?.linkCode, 'NOTHING_TO_INVOICE', 'the same 2, not twice');
  t.match(e.message, /everything on .* went back/);
  t.end();
});

test('billed on the order, back and sent again: its credit note first', async (t) => {
  const o = await order([[DEC, 2]]);
  const x = await bill(o, 2);
  await post('SalesInvoice', x);
  await giveBack(o.shipments[0], 1, new Date(2026, 11, 30));
  await ship(o, '2026-12-31', 1);
  const e = await fromShipment(o.shipments[1]);
  t.equal(e.details?.reason, 'VAT_CUT_ENDED');
  t.match(
    e.message,
    new RegExp(`billed on ${x}, post the credit note for them there first`)
  );
  t.match(e.message, /Don't move units that left by 2026-12-31 to VAT-10-OUT/);
  t.doesNotMatch(e.message, /invoice of their own/, 'not sent to 10 %');
  await creditPart(x, 1);
  const d = await fromShipment(o.shipments[1]);
  t.equal(d.grandTotal, '1080000.00', 'credited: taken at 8 %');
  t.end();
});

test('credited already: not asked for a credit note again', async (t) => {
  const o = await order([[DEC, 2]]);
  const x = await bill(o, 2);
  await post('SalesInvoice', x);
  await giveBack(o.shipments[0], 1, new Date(2026, 11, 30));
  await creditPart(x, 1);
  await ship(o, '2026-12-31', 1);
  const d = await fromShipment(o.shipments[1]);
  t.equal(d.grandTotal, '1080000.00', 'its own 1: taken');
  const e = await raise(d.name, 2);
  t.equal(e.details?.reason, 'VAT_CUT_ENDED');
  t.match(e.message, /can have 1 at 8%, not 2/);
  t.doesNotMatch(e.message, /credit note/);
  t.end();
});

test('a stated day covers it already: a credit note frees nothing more', async (t) => {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: 'Kệ 8', quantity: 10, rate: '1000000', tax: 'VAT-8-OUT' }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const p: Order = {
    name: so.name,
    orderItem: so.progress.lines[0].orderItem,
    shipments: [],
  };
  await write('draft_invoice_from_order', {
    order: p.name,
    date: LATE,
    deliveredOn: '2026-12-31',
    lines: [{ orderItem: p.orderItem, quantity: 2 }],
  });
  await ship(p, DEC, 3);
  await giveBack(p.shipments[0], 1, new Date(2026, 11, 30));
  await ship(p, '2026-12-31', 1);
  const d = await fromShipment(p.shipments[1]);
  const e = await raise(d.name, 4);
  t.match(e.message, /can have 3 at 8%, not 4/);
  t.match(e.message, /this draft can then have 3 at 8%/, 'not 4');
  t.doesNotMatch(e.message, /save this draft again at 8%/);
  t.end();
});

test('a credit note that isn’t enough: says what it leaves', async (t) => {
  const o = await order([
    [DEC, 3],
    [DEC, 3],
  ]);
  const x = await bill(o, 5);
  await giveBack(o.shipments[0], 1, new Date(2026, 11, 30));
  const e = await fromShipment(o.shipments[1]);
  t.match(e.message, new RegExp(`billed on ${x}, post the credit note`));
  t.match(
    e.message,
    /this draft can then have 1 at 8%\. Units that came back aren't billed; units that left later/
  );
  t.doesNotMatch(e.message, /save this draft again at 8%/);
  t.end();
});

test('an invoice already without the goods that came back: no more is free', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const a = await bill(o, 1);
  await giveBack(o.shipments[0], 2);
  const e = await fromShipment(o.shipments[0]);
  t.match(
    String(e.message),
    /4 units .* can have 3 at 8%, not 4/,
    'the 1 counts'
  );
  await discard(a);
  const from = (await fromShipment(o.shipments[0])).name;
  t.equal(await raise(from, 3), '3240000.00', 'cut down to 3');
  t.deepEqual(
    await unitsLeft(o, from),
    [from, 1, 4, true],
    '4 stayed out and 3 are billed: 1 is left, not 3'
  );
  t.end();
});

test('December’s goods back and credited: their 8 % isn’t free again', async (t) => {
  const o = await order([
    [DEC, 8],
    [JAN, 2],
  ]);
  const [a, b] = [await bill(o, 4), await bill(o, 4)];
  await post('SalesInvoice', b);
  await giveBack(o.shipments[0], 2);
  const credit = await ((await doc(b)) as Any).getReturnDoc();
  await credit.set('date', new Date(2027, 0, 6));
  await credit.set('returnReason', 'trả lại hàng');
  await credit.items[0].set('quantity', -2);
  await credit.sync();
  await post('SalesInvoice', credit.name);
  const e = await raise(a, 6);
  t.equal(e.details?.reason, 'VAT_CUT_ENDED');
  t.match(e.message, /6 units of this order line left .* and didn't come back/);
  t.equal(await raise(a, 4), '4320000.00', 'its own 4: taken');
  t.end();
});

test('the first raised while the later one is at 10 %: taken', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const a = await bill(o, 5);
  await bill(o, 4, TEN);
  t.equal(await raise(a, 6), '6480000.00', 'December’s 6');
  t.end();
});

test('a later one at 8 % by its own date, or a stated day', async (t) => {
  // Dated while the rate applied: it needs none of December’s units.
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const a = await bill(o, 6);
  await write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-12-31',
    lines: [{ orderItem: o.orderItem, quantity: 4 }],
  });
  t.equal(await raise(a, 6), '6480000.00', 'saved again: taken');

  // 4 of the 10 are on no shipment; their day was given.
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: 'Kệ 8', quantity: 10, rate: '1000000', tax: 'VAT-8-OUT' }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const p: Order = {
    name: so.name,
    orderItem: so.progress.lines[0].orderItem,
    shipments: [],
  };
  await ship(p, DEC, 6);
  const six = await bill(p, 6);
  await write('draft_invoice_from_order', {
    order: p.name,
    date: LATE,
    deliveredOn: '2026-12-31',
    lines: [{ orderItem: p.orderItem, quantity: 4 }],
  });
  t.equal(await raise(six, 6), '6480000.00', 'the shipped 6: still theirs');
  t.end();
});

/** 10 ordered, 4 of them left in December: a draft for those, and one for the
 * other 6 by the owner's word. Then 3 of those 6 leave in January. */
async function byWord() {
  const o = await order([[DEC, 4]], 10);
  const four = await bill(o, 4);
  await write('draft_invoice_from_order', {
    order: o.name,
    date: LATE,
    deliveredOn: '2026-12-31',
    lines: [{ orderItem: o.orderItem, quantity: 6 }],
  });
  const before = await raise(four, 4);
  await ship(o, JAN, 3);
  return { o, four, before };
}
/** How many a refused draft is told it can have at 8 %. */
const canHave = (e: Any) =>
  Number(/can have ([\d.]+) at 8%, not/.exec(String(e.message))?.[1]);

test('a stated day covers only units on no shipment', async (t) => {
  const { four, before } = await byWord();
  t.equal(before, '4320000.00', 'all 6 may be delivered: taken');
  // At most 7 were delivered in time, 4 by shipment and 3 by the word, and
  // the other draft has 6 of them.
  const e = await raise(four, 4);
  t.equal(e.details?.reason, 'VAT_CUT_ENDED');
  t.equal(canHave(e), 1);
  t.equal((await raise(four, 2)).details?.reason, 'VAT_CUT_ENDED', 'not 2');
  t.equal(await raise(four, 1), '1080000.00', 'the 1 that it named is taken');
  t.end();
});

test('of a closed order nothing more is to come', async (t) => {
  const { o, four } = await byWord();
  await write('close_order', { order: o.name, reason: 'xong' });
  // Billed for all 10, 3 of them are on no shipment, and the word has those.
  // Lowered to 1, all that is billed is on a shipment: the word covers none.
  const e = await raise(four, 4);
  t.equal(canHave(e), 0, 'so it isn’t told that it can have 1');
  t.equal((await raise(four, 1)).details?.reason, 'VAT_CUT_ENDED');
  t.end();
});

test('each refusal names the most that is taken', async (t) => {
  const o = await order([[DEC, 5]], 8);
  const mine = await bill(o, 5);
  await write('draft_invoice_from_order', {
    order: o.name,
    date: LATE,
    deliveredOn: '2026-12-31',
    lines: [{ orderItem: o.orderItem, quantity: 3 }],
  });
  await ship(o, JAN, 2);
  // 5 by shipment and 1 by the word, less the 3 of the other draft.
  const named: (number | 'taken')[] = [];
  for (let quantity = 1; quantity <= 5; quantity++) {
    const e = await raise(mine, quantity);
    named.push(typeof e === 'string' ? 'taken' : canHave(e));
  }
  t.deepEqual(named, ['taken', 'taken', 'taken', 3, 3]);
  t.end();
});

test('a later one’s posted credit note gives its units back', async (t) => {
  const o = await order([
    [DEC, 8],
    [JAN, 2],
  ]);
  const [a, b] = [await bill(o, 4), await bill(o, 4)];
  await post('SalesInvoice', b);
  const credit = await ((await doc(b)) as Any).getReturnDoc();
  await credit.set('date', new Date(2027, 0, 6));
  await credit.set('returnReason', 'lập lại');
  await credit.sync();
  t.equal((await raise(a, 6)).details?.reason, 'VAT_CUT_ENDED', 'a draft: no');
  await post('SalesInvoice', credit.name);
  t.equal(await raise(a, 8), '8640000.00', 'posted: all 8');
  t.end();
});

test('the first discarded: drafted again at 8 % only in order', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  await discard(await bill(o, 6));
  const four = await bill(o, 4, TEN);
  // The 4 are now the first drafted, so they bill December's goods.
  t.deepEqual(await days(four), [DEC, DEC]);
  t.equal(await refused(o, 6), 'VAT_CUT_ENDED', 'so 8 % is not used twice');
  await discard(four);
  const six = await bill(o, 6);
  const again = await bill(o, 4, TEN);
  t.deepEqual(
    [await at8(six), await days(again)],
    [
      [DEC, false],
      [JAN, JAN],
    ]
  );
  t.end();
});

test('one cancelled after posting', async (t) => {
  const o = await order([
    [DEC, 6],
    [JAN, 4],
  ]);
  const six = await bill(o, 6);
  const four = await bill(o, 4, TEN);
  await post('SalesInvoice', six);
  await post('SalesInvoice', four);
  await cancel(four);
  t.deepEqual(await at8(six), [DEC, false], 'the second: the first stays');
  t.equal(await refused(o, 4), 'VAT_CUT_ENDED', 'and the 4 can’t be at 8 %');
  await cancel(six);
  const again = await bill(o, 6);
  t.deepEqual(await at8(again), [DEC, false], 'both: 8 % for the 6 again');
  t.equal(await refused(o, 4), 'VAT_CUT_ENDED', 'once');
  t.end();
});

test('three parts: each keeps its own goods', async (t) => {
  const o = await order([
    [DEC, 3],
    ['2026-12-31', 3],
    [JAN, 4],
  ]);
  const [a, b] = [await bill(o, 3), await bill(o, 3)];
  t.equal(await refused(o, 4), 'VAT_CUT_ENDED', 'all 6 of December are used');
  const c = await bill(o, 4, TEN);
  t.deepEqual(
    [await at8(a), await at8(b), await days(c)],
    [
      [DEC, false],
      ['2026-12-31', false],
      [JAN, JAN],
    ]
  );
  t.end();
});

test('a part return goes with the invoice it credits', async (t) => {
  const o = await order([[DEC, 6]]);
  const six = await bill(o, 6);
  await post('SalesInvoice', six);
  const sent = (await fyo.doc.getDoc('Shipment', o.shipments[0])) as Any;
  const back = await sent.getReturnDoc();
  await back.set('date', new Date(2027, 0, 2));
  await back.items[0].set('quantity', -2);
  await back.sync();
  await post('Shipment', back.name);
  const credit = await ((await doc(six)) as Any).getReturnDoc();
  await credit.set('date', new Date(2027, 0, 2));
  await credit.set('returnReason', 'trả lại hàng');
  await credit.items[0].set('quantity', -2);
  await credit.sync();
  await post('SalesInvoice', credit.name);
  // Two left again in January, and are billed by themselves.
  await ship(o, JAN, 2);
  t.deepEqual(await at8(six), [DEC, false], 'the first invoice is as it was');
  t.equal(await refused(o, 2), 'VAT_CUT_ENDED', 'the 2 sent again are not');
  const two = await bill(o, 2, TEN);
  t.deepEqual(await days(two), [JAN, JAN]);
  t.deepEqual(await at8(six), [DEC, false], 'nor does that move it');
  t.end();
});

test('cleanup', (t) => {
  const [approver, agent] = tokens;
  if (approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = approver;
  if (agent !== undefined) process.env.PACIOLI_AGENT_TOOL_TOKEN = agent;
  t.end();
});
closeTestFyo(fyo, __filename);
