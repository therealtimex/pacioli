/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 468: a sale made outside the till, brought back at the till. Its goods
 * come back from each delivery that they left on, at its cost: sent in parts,
 * sent before the invoice, by an order, in batches and with serial numbers.
 * Until then one delivery made from the invoice was looked at, or none, and
 * the money was paid back all the same. A made-up shop.
 */
import { companyTodayDate } from 'models/companyTimeZone';
import test from 'tape';
import { knexOf } from './dbFailures';
import { accountName } from './vnFixture';
import { CUSTOMER, shop } from './tillPrices325';
import type { Any } from './tillPrices325';

const c = shop(__filename);
const { fyo } = c;
let seq = 0;
/** Pieces, and the batch or the serial numbers that they had. */
type Sent = [quantity: number, mark?: string];
const today = () => companyTodayDate(fyo);

async function goods(kind?: 'hasBatch' | 'hasSerialNumber') {
  const name = `Thứ ${++seq}`;
  await fyo.doc
    .getNewDoc('Item', {
      ...{ name, rate: fyo.pesa(100000), for: 'Both', trackItem: true },
      ...(kind ? { [kind]: true } : {}),
      incomeAccount: accountName('5111'),
    })
    .sync();
  return name;
}
const markOf = (item: string, mark?: string) =>
  mark ? { [mark.startsWith('L') ? 'batch' : 'serialNumber']: mark } : {};
/** Goods that come in, at a cost. */
async function come(item: string, sent: Sent[], cost = 60000) {
  const doc = fyo.doc.getNewDoc('StockMovement', {
    ...{ movementType: 'MaterialReceipt', date: today() },
  }) as Any;
  for (const [quantity, mark] of sent)
    await doc.append('items', {
      ...{ item, quantity, toLocation: 'Kho Giá', rate: fyo.pesa(cost) },
      ...markOf(item, mark),
    });
  await doc.sync();
  await c.approved('StockMovement', doc.name);
}
async function ship(item: string, sent: Sent[], more: Any = {}, row: Any = {}) {
  const doc = fyo.doc.getNewDoc('Shipment', {
    ...{ party: CUSTOMER, date: today(), ...more },
  }) as Any;
  for (const [quantity, mark] of sent)
    await doc.append('items', {
      ...{ item, quantity, location: 'Kho Giá', rate: fyo.pesa(100000) },
      ...markOf(item, mark),
      ...row,
    });
  await doc.sync();
  await c.approved('Shipment', doc.name);
  return doc.name as string;
}
async function invoice(item: string, lines: Sent[]) {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    ...{ party: CUSTOMER, account: accountName('131'), date: today() },
  }) as Any;
  for (const [quantity, mark] of lines) {
    await doc.append('items', {});
    const row = doc.items.at(-1);
    await row.set('item', item);
    if (mark?.startsWith('L')) await row.set('batch', mark);
    await row.set('quantity', quantity);
  }
  await doc.sync();
  await c.approved('SalesInvoice', doc.name);
  return doc.name as string;
}
/** Sent first, then invoiced from the delivery, as the agent does it. */
async function invoiceOf(shipment: string) {
  const { name } = await c.write('draft_invoice_from_shipment', { shipment });
  await c.approved('SalesInvoice', name);
  return name as string;
}
const inStock = async (item: string) => {
  const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['quantity', 'batch', 'serialNumber'],
    filters: { item },
  })) as Any[];
  const by: Record<string, number> = {};
  for (const r of rows) {
    const k = String(r.batch ?? r.serialNumber ?? 'all');
    by[k] = (by[k] ?? 0) + Number(r.quantity);
  }
  return by;
};
/** What the ledger has on goods, in đồng. */
const worth = async () => {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { account: String(fyo.singles.InventorySettings!.stockInHand) },
  })) as Any[];
  return rows.reduce((n, r) => n + Number(r.debit) - Number(r.credit), 0);
};
const ask = (
  session: string,
  returnAgainst: string,
  lines: [item: string, line: number, quantity: number][],
  more: Any = {},
  route = 'returns'
) =>
  c.till([session, route], {
    ...(route === 'returns' ? { idempotencyKey: c.key() } : {}),
    ...{ draftedBy: 'Mai', returnAgainst, refundMethod: 'Cash', ...more },
    lines: lines.map(([item, line, quantity]) => ({ item, line, quantity })),
  }) as Promise<Any>;
async function finish(session: string) {
  const batch = await c.close(session);
  await c.decide(batch);
  const done = await c.post(batch);
  if (!done?.complete) throw new Error(JSON.stringify(done));
}
/** One return at the till, whose session is closed and posted. */
async function back(
  t: test.Test,
  sale: string,
  lines: [item: string, line: number, quantity: number][]
) {
  const session = await c.open();
  const { status, payload } = await ask(session, sale, lines);
  t.equal(status, 200, String(payload.error ?? 'recorded'));
  await finish(session);
  return payload.sale;
}

test('a made-up shop', async (t) => {
  await c.setup();
  await fyo.singles.InventorySettings!.setAndSync({
    enableBatches: true,
    enableSerialNumber: true,
  } as Any);
  for (const name of ['L1', 'L2'])
    await fyo.doc.getNewDoc('Batch', { name } as Any).sync();
  t.end();
});

test('issue 468: sent first and invoiced from the delivery: the goods come back', async (t) => {
  const item = await goods();
  await come(item, [[20]]);
  const before = await worth();
  t.ok(before > 0, 'the account has them');
  const sale = await invoiceOf(await ship(item, [[9]]));
  t.deepEqual(await inStock(item), { all: 11 });
  const one = await back(t, sale, [[item, 1, 2]]);
  t.ok(one.shipment, 'a part of them');
  t.notOk(one.notBack, 'and nothing is missing');
  t.deepEqual(await inStock(item), { all: 13 });
  await back(t, sale, [[item, 1, 7]]);
  t.deepEqual(await inStock(item), { all: 20 }, 'and the rest');
  t.equal(await worth(), before, 'at what they cost');
  t.end();
});

test('issue 468: sent in two deliveries at different costs, back at once and in parts', async (t) => {
  for (const parts of [[9], [3, 3, 3], [5, 4]]) {
    const item = await goods();
    await come(item, [[4]], 50000);
    const before = await worth();
    const sale = await invoice(item, [[9]]);
    await ship(item, [[4]], { backReference: sale });
    await come(item, [[5]], 70000);
    await ship(item, [[5]], { backReference: sale });
    t.deepEqual(await inStock(item), { all: 0 });
    let had = 0;
    for (const q of parts) {
      await back(t, sale, [[item, 1, q]]);
      had += q;
      t.deepEqual(await inStock(item), { all: had }, `${parts.join(' + ')}`);
    }
    t.equal(await worth(), before + 5 * 70000, 'each at its own cost');
  }
  t.end();
});

test('issue 468: two returns in one session, before either is posted', async (t) => {
  const item = await goods();
  await come(item, [[9]]);
  const sale = await invoice(item, [[9]]);
  for (const q of [4, 5]) await ship(item, [[q]], { backReference: sale });
  const session = await c.open();
  for (const q of [6, 3]) {
    const r = await ask(session, sale, [[item, 1, q]]);
    t.equal(r.status, 200, String(r.payload.error ?? q));
    t.notOk(r.payload.sale.notBack, 'all of them');
  }
  await finish(session);
  t.deepEqual(await inStock(item), { all: 9 });
  t.end();
});

test('issue 468: a return of two deliveries is discarded whole, and recorded again', async (t) => {
  const item = await goods();
  await come(item, [[9]]);
  const sale = await invoice(item, [[9]]);
  for (const q of [4, 5]) await ship(item, [[q]], { backReference: sale });
  const session = await c.open();
  const first = await ask(session, sale, [[item, 1, 9]]);
  t.equal(first.payload.sale.shipments?.length, 2, 'one for each delivery');
  const { invoice: name } = first.payload.sale;
  const gone = await c.till([session, 'sales', name, 'discard'], {
    ...{ idempotencyKey: c.key(), draftedBy: 'Mai', reason: 'wrong' },
  });
  t.equal(gone.status, 200, JSON.stringify(gone.payload).slice(0, 200));
  const left = (await fyo.db.getAllRaw('Shipment', {
    fields: ['name'],
    filters: { tillSession: session },
  })) as Any[];
  t.deepEqual(left, [], 'no goods return is left');
  await ask(session, sale, [[item, 1, 9]]);
  await finish(session);
  t.deepEqual(await inStock(item), { all: 9 });
  t.end();
});

test('issue 468: batches and serial numbers, sent in parts and sent first', async (t) => {
  const drug = await goods('hasBatch');
  await come(drug, [
    [10, 'L1'],
    [10, 'L2'],
  ]);
  const sold = await invoice(drug, [
    [4, 'L1'],
    [5, 'L2'],
  ]);
  await ship(drug, [[4, 'L1']], { backReference: sold });
  await ship(drug, [[5, 'L2']], { backReference: sold });
  await back(t, sold, [
    [drug, 1, 1],
    [drug, 2, 5],
  ]);
  t.deepEqual(await inStock(drug), { L1: 7, L2: 10 }, 'each into its batch');
  const first = await invoiceOf(
    await ship(drug, [
      [3, 'L1'],
      [2, 'L2'],
    ])
  );
  await back(t, first, [[drug, 1, 3]]);
  t.deepEqual(await inStock(drug), { L1: 7, L2: 8 }, 'sent first too');

  const phone = await goods('hasSerialNumber');
  await come(phone, [[3, 'A1\nA2\nA3']]);
  const three = await invoice(phone, [[3]]);
  await ship(phone, [[2, 'A1\nA2']], { backReference: three });
  await ship(phone, [[1, 'A3']], { backReference: three });
  const session = await c.open();
  const part = await ask(session, three, [[phone, 1, 1]]);
  t.equal(part.payload.code, 'RETURN_BATCH_UNKNOWN', 'not guessed');
  const all = await ask(session, three, [[phone, 1, 3]]);
  t.equal(all.status, 200, String(all.payload.error ?? 'all of them'));
  await finish(session);
  t.deepEqual(await inStock(phone), { A1: 1, A2: 1, A3: 1 });
  t.end();
});

test('issue 468: a sale from an order, invoiced from the order or from the delivery', async (t) => {
  for (const from of ['order', 'shipment']) {
    const item = await goods();
    await come(item, [[9]]);
    const date = c.today;
    const { name: order } = await c.write('create_draft_sales_order', {
      ...{ party: CUSTOMER, date },
      items: [{ item, quantity: 9, rate: '100000', tax: null }],
    });
    await c.write('confirm_order', { order });
    const its = { order, date };
    const { draft } = await c.write('draft_shipment_from_order', {
      ...{ ...its, location: 'Kho Giá' },
    });
    await c.approved('Shipment', draft.name);
    let sale: string;
    if (from === 'shipment') sale = await invoiceOf(draft.name);
    else {
      sale = (await c.write('draft_invoice_from_order', its)).draft.name;
      await c.approved('SalesInvoice', sale);
    }
    await back(t, sale, [[item, 1, 9]]);
    t.deepEqual(await inStock(item), { all: 9 }, `from the ${from}`);
  }
  t.end();
});

test('issue 468: one delivery of an order with two invoices: whose serial numbers?', async (t) => {
  const item = await goods();
  const date = c.today;
  const { name: order } = await c.write('create_draft_sales_order', {
    ...{ party: CUSTOMER, date },
    items: [{ item, quantity: 5, rate: '100000', tax: null }],
  });
  await c.write('confirm_order', { order });
  // The agent's tools take no order for such goods; the desktop does.
  await (
    await fyo.doc.getDoc('Item', item)
  ).setAndSync('hasSerialNumber', true);
  await come(item, [[5, 'B1\nB2\nB3\nB4\nB5']]);
  const { order: its } = await c.tool('get_order', { order });
  const { orderItem } = its.progress.lines[0];
  const rate = fyo.pesa(100000);
  await ship(item, [[5, 'B1\nB2\nB3\nB4\nB5']], { order }, { orderItem });
  const sales: string[] = [];
  for (const quantity of [3, 2]) {
    const inv = fyo.doc.getNewDoc('SalesInvoice', {
      ...{ party: CUSTOMER, account: accountName('131'), date: today() },
      order,
    }) as Any;
    await inv.append('items', { item, quantity, rate, orderItem });
    await inv.sync();
    await c.approved('SalesInvoice', inv.name);
    sales.push(inv.name);
  }
  const session = await c.open();
  const first = await ask(session, sales[0], [[item, 1, 3]]);
  t.equal(first.payload.code, 'RETURN_GOODS_SHARED', 'all of one sale');
  t.ok(/another sale/.test(first.payload.error), first.payload.error);
  const part = await ask(session, sales[0], [[item, 1, 1]]);
  t.equal(part.payload.code, 'RETURN_BATCH_UNKNOWN', 'or a part');
  await c.till([session, 'close'], {
    ...{ idempotencyKey: c.key(), closedBy: 'Mai' },
    closingCount: c.drawer.get()
      ? [{ denomination: '1000', count: c.drawer.get() / 1000 }]
      : [],
  });
  t.end();
});

test('issue 468: goods that the books have no delivery of: the check says so first', async (t) => {
  const item = await goods();
  await come(item, [[9]]);
  const sale = await invoice(item, [[9]]);
  await ship(item, [[4]], { backReference: sale });
  const session = await c.open();
  const lines: [string, number, number][] = [[item, 1, 9]];
  const { preview } = (await ask(session, sale, lines, {}, 'return-preview'))
    .payload;
  t.deepEqual(preview.notBack, [{ item, quantity: 5 }], 'five of nine');
  const { notBack: _, ...old } = preview;
  const unseen = await ask(session, sale, lines, { expected: old });
  t.equal(
    unseen.payload.code,
    'RETURN_PREVIEW_CHANGED',
    'a page that didn’t show it asks again'
  );
  const r = await ask(session, sale, lines, { expected: preview });
  t.deepEqual(r.payload.sale?.notBack, [{ item, quantity: 5 }]);
  await finish(session);
  t.deepEqual(await inStock(item), { all: 9 }, 'the four that were sent');
  t.end();
});

test('issue 468: Month end names returns of before, until their goods are entered', async (t) => {
  const at = new Date(today()).toISOString().slice(0, 10);
  const named = async () =>
    (
      await c.tool('get_period_close_check', {
        fromDate: `${at.slice(0, 7)}-01`,
        toDate: c.today,
      })
    ).returnsWithoutGoods?.returns ?? [];
  t.deepEqual(await named(), [], 'none of those above, nor one never sent');
  const item = await goods();
  await come(item, [[9]]);
  const sent = await ship(item, [[9]]);
  const sale = await invoiceOf(sent);
  const { invoice: note, shipment } = await back(t, sale, [[item, 1, 9]]);
  // As an earlier version left it: the credit note and no goods.
  const knex = await knexOf(fyo);
  await knex('ShipmentItem').where({ parent: shipment }).del();
  await knex('Shipment').where({ name: shipment }).del();
  for (const entries of ['StockLedgerEntry', 'AccountingLedgerEntry'])
    await knex(entries).where({ referenceName: shipment }).del();
  t.deepEqual(await inStock(item), { all: 0 });
  const [one, ...others] = await named();
  t.deepEqual(
    [one?.name, one?.returnAgainst, one?.goods, others],
    [note, sale, [{ item, missing: 9 }], []],
    'named'
  );
  t.notOk(one.entered, 'nothing was entered by hand');
  await come(item, [[2]]);
  t.equal((await named())[0].entered?.length, 1, 'then it is named too');
  // What Month end tells the agent to do.
  const { drafts } = await c.write('draft_stock_return_for_note', {
    ...{ invoiceType: 'SalesInvoice', note },
  });
  t.equal(drafts.length, 1);
  await c.approved('Shipment', drafts[0].name);
  t.deepEqual(await inStock(item), { all: 11 }, 'the goods are back');
  t.deepEqual(await named(), [], 'and it is silent');
  t.end();
});

test('issue 468: paid back before the goods were sent: Month end is silent', async (t) => {
  for (const isDrafted of [false, true]) {
    const item = await goods();
    await come(item, [[10]]);
    const sale = await invoice(item, [[10]]);
    const rest = fyo.doc.getNewDoc('Shipment', {
      ...{ party: CUSTOMER, date: today(), backReference: sale },
    }) as Any;
    const rate = fyo.pesa(100000);
    await rest.append('items', {
      ...{ item, quantity: 6, location: 'Kho Giá', rate },
    });
    if (isDrafted) await rest.sync();
    const { notBack, invoice: note } = await back(t, sale, [[item, 1, 4]]);
    t.deepEqual(notBack, [{ item, quantity: 4 }], 'nothing was sent yet');
    if (!isDrafted) await rest.sync();
    await c.approved('Shipment', rest.name);
    t.deepEqual(await inStock(item), { all: 4 }, 'the rest is sent');
    const check = await c.tool('get_period_close_check', {
      ...{ fromDate: `${c.today.slice(0, 7)}-01`, toDate: c.today },
    });
    t.notOk(
      check.returnsWithoutGoods?.returns.some((r: Any) => r.name === note),
      isDrafted ? 'drafted before, posted after' : 'and nothing is missing'
    );
  }
  t.end();
});

test('cleanup', async (t) => {
  await c.cleanup();
  t.end();
});
