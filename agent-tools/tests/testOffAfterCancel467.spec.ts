/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 467: at the end of a year, Month end says by how much the stock is off
 * after a document was cancelled that later sales had counted, and is silent
 * where nothing is off or nothing was cancelled. Amounts worked out by hand.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { Doc } from 'fyo/model/doc';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { OFF_AFTER_CANCEL_LINE } from '../restStaysWords';
import { atOnce } from './atOnce';
import { company } from './linePrices358';
import { closeAll } from './vatCompany287';
import { day, goods } from './vatGoods287';

type Any = any;
/**
 * On a fast computer two documents can post in one millisecond, and what is
 * said goes by which came first: here each waits a little, whoever posts it.
 */
const { submit, cancel: undo } = Doc.prototype;
const apart = () => new Promise((done) => setTimeout(done, 3));
Doc.prototype.submit = async function () {
  await apart();
  await submit.call(this);
  await apart();
};
Doc.prototype.cancel = async function () {
  await apart();
  await undo.call(this);
  await apart();
};
const TWO = 'Kho 2';
const END = '2026-12-31';
const ON = '31 Dec 2026';

async function shop(method: 'FIFO' | 'MovingAverage' = 'MovingAverage') {
  const g = (await goods(method, 'tt133')) as Any;
  const { fyo, location } = g;
  const item = (await g.item()) as string;
  const receive = (quantity: number, rate: number, date: string) =>
    receiveLines([{ item, quantity, rate }], date);
  const receiveLines = (lines: Any[], date = '2026-11-02') =>
    g.receive(lines, date) as Promise<Doc>;
  const ship = (quantity: number, date: string) =>
    shipOther(item, quantity, date);
  const sendBack = async (r: Doc, n: number, rate: number, date: string) => {
    return (await g.sendBack(r, item, date, n, rate)) as Doc;
  };
  const move = (movementType: string, date: string, row: Any) =>
    g.post('StockMovement', { movementType, date: day(date) }, [
      { item, rate: 1, ...row },
    ]) as Promise<Doc>;
  const bringOther = (of: string, quantity: number, rate: number, d: string) =>
    move('MaterialReceipt', d, {
      ...{ item: of, toLocation: location, quantity, rate },
    });
  const shipOther = async (of: string, quantity: number, date: string) => {
    return (await g.ship(of, date, quantity)) as Doc;
  };
  type Goods = [item: string, quantity: number];
  const make = ([from, used]: Goods, [to, made]: Goods, date: string) =>
    g.post('StockMovement', { movementType: 'Manufacture', date: day(date) }, [
      { item: from, fromLocation: location, quantity: used, rate: 0 },
      { item: to, toLocation: location, quantity: made, rate: 1 },
    ]) as Promise<Doc>;
  const issue = (quantity: number, date: string) =>
    move('MaterialIssue', date, {
      ...{ fromLocation: location, quantity, account: g.acc('6422') },
    });
  const bringIn = (quantity: number, rate: number, date: string) =>
    move('MaterialReceipt', date, { toLocation: location, quantity, rate });
  const toTwo = (quantity: number, date: string) =>
    move('MaterialTransfer', date, {
      ...{ fromLocation: location, toLocation: TWO, quantity },
    });
  /** The receipt's bill, with 30,000 off for each. */
  const discounted = (receipt: Doc, date: string) =>
    g.billOf(receipt, date, {
      [item]: {
        ...{ setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(30000) },
      },
    }) as Promise<Doc>;
  /** The customer brings `quantity` of a sale back. */
  const takeBack = (sale: Doc, quantity: number, date: string) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(date), returnAgainst: sale.name },
      [{ item, location, quantity: -quantity, rate: 150000 }]
    ) as Promise<Doc>;
  const cancel = async (doc: Doc) => {
    const fresh = await fyo.doc.getDoc(doc.schemaName, doc.name);
    await fresh.cancel();
  };
  const check = async (toDate = END) =>
    (
      await invokeAgentTool(fyo, 'get_period_close_check', {
        ...{ fromDate: `${toDate.slice(0, 7)}-01`, toDate },
      })
    ).result as Any;
  const all = async (toDate?: string) => (await check(toDate)).offAfterCancel;
  /** What Month end says of it on that day, or null. */
  const said = async (toDate?: string) =>
    ((await all(toDate))?.lines[0].en.replace(/\s/g, ' ') as string) ?? null;
  return {
    ...{ ...g, item, receive, ship, sendBack, issue, bringIn, toTwo },
    ...{ bringOther, shipOther, make, item2: g.item },
    ...{ takeBack, cancel, all, said, receiveLines, discounted, check },
  };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** 10 at 100,000 and 10 at 200,000; one lot went back by mistake, 5 sold. */
async function mistake(
  method?: 'FIFO',
  {
    sold = '2026-11-04',
    goesOut = 'ship' as 'ship' | 'issue',
    dear = 200000,
  } = {}
) {
  const c = (await shop(method)) as Shop;
  const [y] = sold.split('-');
  const cheap = await c.receive(10, 100000, `${y}-11-01`);
  const second = await c.receive(10, dear, `${y}-11-02`);
  const [lot, rate] = method ? [cheap, 100000] : [second, dear];
  const back = await c.sendBack(lot, 10, rate, `${y}-11-03`);
  const sale = (await c[goesOut](5, sold)) as Doc;
  return { ...c, back, sale };
}
const high = (item: string, date: string, amount: string, names: string) =>
  `${item}: going by the goods documents that stand now, the stock on ${date} is worth about ${amount} đồng too much, and the cost of the goods sold or used is as much too low. Cancelled after such goods had gone out: ${names}.`;

test('467: a goods return cancelled after a sale, until all is sold', async (t) => {
  const c = await mistake();
  t.equal(await c.said(), null, 'nothing is cancelled');
  await c.cancel(c.back);
  // 15 at 2,500,000; without the mistake 3,000,000 - 750,000.
  t.equal(await c.said(), high(c.item, ON, '250,000', c.back.name!));
  const { words, lines } = await c.all();
  t.match(words.en, /one cause, there can be others/);
  t.match(lines[0].vi, /ngày 31\/12\/2026 đang thừa khoảng 250\.000 đồng/);
  t.match(lines[0].pl, /za wysoką o około/);
  t.equal(await c.said('2026-11-30'), null, 'not before the year ends');
  await c.ship(5, '2026-12-05');
  t.equal(await c.said(), high(c.item, ON, '166,667', c.back.name!));
  const next = await c.ship(1, '2027-01-05');
  t.ok((await c.said())!.includes('166,667'), 'a sale of the next year');
  await c.cancel(next);
  const last = await c.ship(10, '2026-12-06');
  t.equal(await c.said(), null, 'all sold: it is evened out');
  // A value with no goods is another notice's.
  const [row] = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    ...{ fields: ['name', 'value'], filters: { referenceName: last.name } },
  })) as { name: string; value: string }[];
  const set = (value: string) =>
    c.fyo.db.update('StockLedgerEntry', { name: row.name, value });
  await set(String(Number(row.value) + 5000));
  t.equal(await c.said(), null, 'no goods left');
  await set(row.value);
  await closeAll();
  t.end();
});

test('467: too little, first in, first out, and goods that were used', async (t) => {
  const c = await mistake('FIFO', { goesOut: 'issue' });
  await c.cancel(c.back);
  // The 5 cost 1,000,000 in place of 500,000.
  t.equal(
    await c.said(),
    high(c.item, ON, '500,000', c.back.name!)
      .replace('too much', 'too little')
      .replace('too low', 'too high')
  );
  await closeAll();
  t.end();
});

test('467: which cancels count', async (t) => {
  const before = await mistake();
  await before.cancel(before.sale);
  await before.cancel(before.back);
  await before.ship(5, '2026-11-05');
  t.equal(await before.said(), null, 'the sale came after the cancel');

  const old = await mistake(undefined, { sold: '2025-12-20' });
  await old.cancel(old.back);
  t.ok(await old.said(), 'the sale in the year before, the cancel in this one');
  t.ok(await old.said('2025-12-31'), 'this year, for the one before');
  t.equal(await old.said('2024-12-31'), null, 'not for a year before it');
  const at = (day0: string) =>
    old.fyo.db.update(old.back.schemaName, {
      ...{ name: old.back.name, modified: new Date(`${day0}T09:00:00`) },
    });
  const inTwoYears = `${new Date().getFullYear() + 2}-12-31`;
  t.equal(await old.said(inTwoYears), null, 'not two years later');
  await at('2025-12-31');
  t.equal(await old.said(), null, 'cancelled in the year before');
  t.equal(await old.said('2025-12-31'), null, 'before the sale was entered');

  const next = await shop();
  await next.receive(10, 100000, '2025-11-01');
  const dear = await next.receive(10, 200000, '2026-01-02');
  const gone = await next.sendBack(dear, 10, 200000, '2026-01-03');
  await next.ship(5, '2026-01-04');
  await next.cancel(gone);
  t.equal(await next.said('2025-12-31'), null, 'dated after the day');
  t.ok(await next.said(), 'its own year');
  await closeAll();
  t.end();
});

test('467: only those are named that came before goods went out', async (t) => {
  const c = await mistake('FIFO');
  const extra = await c.receive(5, 300000, '2026-11-05');
  await c.ship(1, '2026-11-06');
  const nothingAfter = await c.issue(1, '2026-11-07');
  await c.cancel(nothingAfter);
  await c.cancel(extra);
  await c.cancel(c.back);
  t.match((await c.said())!, new RegExp(`gone out: ${c.back.name!}\\.$`));

  // Dated after the day, though a sale of that year was entered after it.
  const y = await shop();
  await y.receive(10, 100000, '2025-11-01');
  const dear = await y.receive(10, 200000, '2025-11-02');
  const back = await y.sendBack(dear, 10, 200000, '2025-11-03');
  const later = await y.issue(1, '2026-01-05');
  await y.ship(5, '2025-12-20');
  await y.cancel(later);
  await y.cancel(back);
  t.match((await y.said('2025-12-31'))!, new RegExp(`out: ${back.name!}\\.$`));
  await closeAll();
  t.end();
});

test('467: goods that come back or move bring their cost along', async (t) => {
  const c = await mistake();
  const back = await c.takeBack(c.sale, 1, '2026-11-10');
  await c.cancel(c.back);
  // One came back at 100,000 in place of 150,000.
  t.equal(await c.said(), high(c.item, ON, '200,000', c.back.name!));
  t.ok(back.name);
  const moved = await mistake();
  await moved.toTwo(3, '2026-11-05');
  await moved.cancel(moved.back);
  // 3 of the other 5 are at Kho 2; no less is off for that.
  t.equal(
    await moved.said(),
    high(moved.item, ON, '250,000', moved.back.name!)
  );
  await closeAll();
  t.end();
});

test('467: the stock taken out and brought back', async (t) => {
  const c = await mistake();
  await c.cancel(c.back);
  await c.issue(5, '2026-12-30');
  await c.bringIn(5, 150000, '2026-12-30');
  t.equal(
    await c.said(),
    high(c.item, ON, '166,667', c.back.name!),
    'a part of it: less, not nothing'
  );
  await c.issue(15, '2026-12-31');
  await c.bringIn(15, 150000, '2026-12-31');
  t.equal(await c.said(), null, 'all of it');
  await closeAll();
  t.end();
});

test('467: no amount where it can’t be known', async (t) => {
  const late = await mistake();
  await late.receive(2, 300000, '2026-11-02');
  t.equal(await late.said(), null, 'nothing is cancelled');
  await late.cancel(late.back);
  t.match((await late.said())!, /entered later than their dates/);
  const { lines, words } = await late.all();
  t.notOk(/đồng|\{/.test(lines[0].en + lines[0].vi + lines[0].pl), 'no amount');
  t.notOk(/right prices/.test(words.en), 'and no advice that needs one');

  const billed = await shop();
  await billed.receive(10, 100000, '2026-11-01');
  const issued = await billed.issue(2, '2026-11-02');
  const second = await billed.receive(5, 200000, '2026-11-03');
  await billed.ship(2, '2026-11-04');
  await billed.discounted(second, '2026-11-05');
  t.equal(await billed.said(), null, 'nothing is cancelled');
  await billed.cancel(issued);
  const later = / A bill, a credit note or a goods return has changed/;
  t.match((await billed.said()) ?? '', later, 'a bill after it');
  const { otherPrices, wrongAmounts } = await billed.check();
  t.deepEqual(wrongAmounts?.lines[0].receipts, [second.name]);
  t.deepEqual(
    otherPrices?.receipts.map((x: Any) => [x.receipt, Number(x.amount)]),
    [[second.name, 500000]],
    'its other price is listed too: the line about the discount hasn’t got it'
  );

  // The bill is at another price, 30,000 off each. With an amount for the
  // discount, the other list doesn't give all that is left as well.
  for (const [rate, left] of [
    [210000, 100000],
    [190000, 200000],
  ]) {
    const c = await shop('FIFO');
    const first = await c.receive(10, 100000, '2026-11-01');
    await c.billOf(first, '2026-11-01', {
      [c.item]: { rate: c.fyo.pesa(100000) },
    });
    const lot = await c.receive(5, 200000, '2026-11-03');
    // In one moment, or the return's cancel is refused, as it is from v0.4.95 on
    // (testAllBackBill467): books of before can have it.
    const back = await atOnce(async () => {
      const its = await c.sendBack(lot, 5, 200000, '2026-11-04');
      await c.billOf(lot, '2026-11-06', {
        [c.item]: {
          ...{ setItemDiscountAmount: true },
          itemDiscountAmount: c.fyo.pesa(30000),
          // After the discount, which would put the item's own price back.
          rate: c.fyo.pesa(rate),
        },
      });
      return its;
    });
    await c.ship(4, '2026-11-05');
    await c.cancel(back);
    t.equal(-(await c.balances('3389'))['3389'], left, `billed at ${rate}`);
    const its = await c.check();
    t.deepEqual(
      its.wrongAmounts?.lines.flatMap((l: Any) =>
        l.open.map((x: Any) => [x.receipt, Number(x.amount)])
      ),
      [[lot.name, -150000]],
      'the discount'
    );
    t.notOk(its.otherPrices, 'and no second amount for the same goods');
  }

  // All of a receipt went back before its bill; and a bill for it after the
  // cancel. With a discount, the first cancel is refused (testAllBackBill467).
  for (const isBefore of [true, false]) {
    const c = await shop();
    const first = await c.receive(12, 100000, '2026-11-01');
    const lot = await c.receive(3, 80000, '2026-11-02');
    const gone = await c.sendBack(lot, 3, 80000, '2026-11-03');
    await c.ship(4, '2026-11-04');
    if (isBefore) await c.billOf(lot, '2026-11-05', { [c.item]: {} });
    await c.cancel(gone);
    // 4 at 100,000 in place of 4 of 15 worth 1,440,000.
    t.equal(
      await c.said(),
      isBefore
        ? OFF_AFTER_CANCEL_LINE.changed.en
            .replace('{item}', c.item)
            .replace('{date}', ON)
            .replace('{documents}', gone.name!)
        : high(c.item, ON, '16,000', gone.name!)
            .replace('too much', 'too little')
            .replace('too low', 'too high'),
      isBefore ? 'a bill before the cancel' : 'no bill'
    );
    if (isBefore) continue;
    await c.billOf(lot, '2026-11-05', { [c.item]: {} });
    t.match((await c.said())!, /about 16,000/, 'a bill at the same price');
    await c.discounted(first, '2026-11-06');
    t.match((await c.said()) ?? '', later, 'a bill after the cancel');
  }

  // Bills from before the return: their part is in the stock on both sides.
  const early = await shop();
  await early.discounted(
    await early.receive(12, 100000, '2026-11-01'),
    '2026-11-02'
  );
  const lot2 = await early.receive(3, 80000, '2026-11-02');
  await early.billOf(lot2, '2026-11-02', { [early.item]: {} });
  const gone2 = await early.sendBack(lot2, 3, 80000, '2026-11-03');
  await early.ship(4, '2026-11-04');
  await early.cancel(gone2);
  // 4 of 12 worth 840,000 in place of 4 of 15 worth 1,080,000.
  t.match((await early.said()) ?? '', /about 8,000 đồng too much/);

  // At average cost a goods return leaves what the goods there can hold; first
  // in, first out it takes its own goods.
  for (const method of ['MovingAverage', 'FIFO'] as const) {
    const c = await shop(method);
    const cheap = await c.receive(4, 100000, '2026-11-01');
    const lot = await c.receive(10, 200000, '2026-11-02');
    const gone = await c.sendBack(cheap, 3, 100000, '2026-11-03');
    await c.ship(3, '2026-11-04');
    await c.sendBack(lot, 2, 200000, '2026-11-05');
    await c.cancel(gone);
    const said = (await c.said()) ?? '';
    if (method === 'FIFO')
      // 1 at 100,000 and 2 at 200,000 went out in place of 3 at 100,000.
      t.ok(said.includes('about 200,000 đồng too little'), said);
    else t.match(said, later, 'a goods return after it');
  }
  await closeAll();
  t.end();
});

/** When a document first moved the stock, or posted. */
const timeOf = async (c: Shop, of: string, name: string) =>
  (
    (await c.fyo.db.getAllRaw(of, {
      fields: ['created'],
      filters: { referenceName: name },
    })) as { created: string }[]
  )
    .map((r) => r.created)
    .sort()[0];
/** As if it had been cancelled at that time. */
const cancelledAt = (c: Shop, { schemaName, name }: Doc, at: string) =>
  c.fyo.db.update(schemaName, { name, modified: new Date(at) } as Any);
const SLE = 'StockLedgerEntry';
const ALE = 'AccountingLedgerEntry';

test('467: goods that went out in the moment of the cancel', async (t) => {
  const c = await mistake();
  await c.cancel(c.back);
  const line = (await c.said())!;
  t.match(line, /about 250,000/, 'before it');
  const at = await timeOf(c, SLE, c.sale.name!);
  await cancelledAt(c, c.back, at);
  const { lines, words } = await c.all();
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const said = String(lines[0][lang]);
    t.ok(said.includes(c.back.name!), `${lang}: named`);
    t.notOk(/250|\{/.test(said), `${lang}: with no amount`);
  }
  t.match(lines[0].en, / have the same recorded time\. Pacioli can't tell/);
  t.notOk(/right prices/.test(words.en), 'and no advice that needs one');

  // Another one that was cancelled after them: then the amount is known.
  const d = await shop();
  await d.receive(10, 100000, '2026-11-01');
  const second = await d.receive(10, 200000, '2026-11-02');
  const back = await d.sendBack(second, 5, 200000, '2026-11-03');
  const used = await d.issue(2, '2026-11-03');
  const sale = await d.ship(5, '2026-11-04');
  await d.cancel(used);
  await d.cancel(back);
  await cancelledAt(d, used, await timeOf(d, SLE, sale.name!));
  const known = (await d.said()) ?? '';
  t.match(known, /is worth about [\d,]+ đồng too much/);
  t.ok(known.includes(back.name!) && !known.includes(used.name!), known);

  // They went out after it: nothing is off.
  const e = await shop();
  await e.receive(10, 100000, '2026-11-01');
  const lot = await e.receive(10, 200000, '2026-11-02');
  const gone = await e.sendBack(lot, 10, 200000, '2026-11-03');
  await e.cancel(gone);
  const { name } = await e.ship(5, '2026-11-04');
  await cancelledAt(e, gone, await timeOf(e, SLE, name!));
  t.equal(await e.said(), null, 'silent');
  await closeAll();
  t.end();
});

test('467: goes by when a document posted, not when it was drafted', async (t) => {
  // The bill was drafted before the goods went back, and posted before their
  // return was cancelled. With a discount, the return's cancel is refused
  // then (testAllBackBill467), but not in a tie.
  for (const when of ['between', 'at the entry', 'at the cancel']) {
    const c = await shop();
    await c.receive(12, 100000, '2026-11-01');
    const lot = await c.receive(3, 80000, '2026-11-02');
    const { name } = await c.write('draft_invoice_from_receipt', {
      ...{ receipt: lot.name, date: '2026-11-05' },
    });
    const bill = await c.fyo.doc.getDoc('PurchaseInvoice', name);
    const isTie = when === 'at the entry';
    if (isTie)
      await bill.items[0].set({
        ...{ setItemDiscountAmount: true },
        itemDiscountAmount: c.fyo.pesa(30000),
      });
    await bill.sync();
    const back = () => c.sendBack(lot, 3, 80000, '2026-11-03');
    const together = async () => {
      const its = await back();
      await bill.submit();
      return its;
    };
    const gone = isTie ? await atOnce(together) : await back();
    await c.ship(4, '2026-11-04');
    if (!isTie) await bill.submit();
    await c.cancel(gone);
    if (when === 'at the cancel')
      await cancelledAt(c, gone, await timeOf(c, ALE, name));
    t.match((await c.said()) ?? '', / A bill, a credit note or a/, when);
  }
  await closeAll();

  // A bill that changed the stock as a document posted that is cancelled.
  const b = await shop();
  await b.receive(10, 100000, '2026-11-01');
  const lot = await b.receive(5, 200000, '2026-11-01');
  const used = await atOnce(async () => {
    const its = await b.issue(2, '2026-11-02');
    await b.discounted(lot, '2026-11-02');
    return its;
  });
  await b.ship(2, '2026-11-04');
  await b.cancel(used);
  t.match((await b.said()) ?? '', / A bill, a credit note or a/, 'a tie');

  // Drafted in time, and posted after a later-dated receipt.
  const f = await shop('FIFO');
  await f.receive(5, 100000, '2026-11-01');
  const sale = f.fyo.doc.getNewDoc('Shipment', {
    ...{ party: 'KH', date: day('2026-11-02') },
  });
  await sale.append('items', {
    ...{ item: f.item, location: f.location, quantity: 5, rate: 150000 },
  });
  await sale.sync();
  await f.receive(5, 200000, '2026-11-04');
  await sale.submit();
  await f.ship(2, '2026-11-05');
  await f.cancel(sale);
  t.match((await f.said()) ?? '', /entered later than their dates, so/);

  // A transfer posts nothing to the accounts: it counts from its draft.
  const m = await shop('FIFO');
  await m.receive(5, 100000, '2026-11-01');
  await m.receive(5, 200000, '2026-11-04');
  const moved = await m.toTwo(5, '2026-11-02');
  await m.ship(2, '2026-11-05');
  await m.cancel(moved);
  t.match((await m.said()) ?? '', /entered later than their dates, so/);
  await closeAll();
  t.end();
});

test('467: the smallest amount, and more than three documents', async (t) => {
  // 5 of 20 instead of 5 of 10: two and a half times the difference in price.
  for (const [more, amount] of [
    [6, null],
    [8, '20'],
  ] as const) {
    const c = await mistake(undefined, { dear: 100000 + more });
    await c.cancel(c.back);
    t.equal(
      await c.said(),
      amount && high(c.item, ON, amount, c.back.name!),
      `${more} more for each, 15 left`
    );
  }
  for (const n of [3, 4]) {
    const c = await shop();
    await c.receive(10, 100000, '2026-11-01');
    const dear = await c.receive(10, 200000, '2026-11-02');
    const backs: Doc[] = [];
    for (let i = 0; i < n; i++)
      backs.push(await c.sendBack(dear, 2, 200000, '2026-11-03'));
    await c.ship(5, '2026-11-04');
    for (const b of [...backs].reverse()) await c.cancel(b);
    const names = backs.slice(0, 3).map((b) => b.name);
    const line = (await c.said())!;
    t.ok(
      line.endsWith(`: ${names.join(', ')}${n > 3 ? ' and 1 more' : ''}.`),
      line
    );
  }
  await closeAll();
  t.end();
});

test('467: in dollars and cents, and a year that ends in June', async (t) => {
  const c = (await company('United States', 'MovingAverage')) as Any;
  const said = async (toDate: string) =>
    (
      (
        await invokeAgentTool(c.fyo, 'get_period_close_check', {
          ...{ fromDate: `${toDate.slice(0, 7)}-01`, toDate },
        })
      ).result as Any
    ).offAfterCancel?.lines[0].en as string | undefined;
  await c.receive([[10, 1]]);
  await c.receive([[10, 2]]);
  const back = await c.send([[10, 2]]);
  await c.sell(5);
  await back.cancel();
  t.match((await said(END)) ?? '', /worth about 2\.50 USD too much/);
  t.notOk(await said('2026-06-30'), 'the year ends in December');
  const settings = await c.fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    ...{
      fiscalYearStart: parseCalendarDate('2025-07-01'),
      fiscalYearEnd: parseCalendarDate('2026-06-30'),
    },
  });
  t.ok(await said('2026-06-30'), 'and now in June');
  t.notOk(await said(END), 'not in December');
  await c.close();
  t.end();
});

test('467: goods returns that Month end names for something else', async (t) => {
  // Issue 443: the goods left there are worth less than their prices.
  const c = await shop();
  await c.receive(1, 100000, '2026-11-01');
  const both = (await c.receiveLines([
    { item: c.item, quantity: 1, rate: 10000 },
    { item: c.item, quantity: 1, rate: 500000 },
  ])) as Doc;
  await c.ship(1, '2026-11-03');
  await c.sendBack(both, 1, 500000, '2026-11-04');
  t.equal(await c.said(), null, 'that isn’t a cancel’s');
  // Then a cancel, too: each notice says its own amount.
  const more = await c.receive(10, 200000, '2026-11-05');
  const back = await c.sendBack(more, 5, 200000, '2026-11-06');
  await c.ship(2, '2026-11-07');
  await c.cancel(back);
  // -93,333 + 2,000,000 for 11: 2 of them cost 346,667, but 2 of the 6 worth
  // 906,667 cost 302,222.
  t.match((await c.said()) ?? '', /about 44,44\d đồng too much/);
  const { worthOutside } = await c.check();
  t.match(worthOutside.lines[0].en, /1 left after .*93,333/, 'as before');
  await closeAll();
  t.end();
});

test('467: goods that others were made from', async (t) => {
  /** 10 at 100,000 and 10 at 200,000; 10 sold, 10 used to make 5 others. */
  const start = async () => {
    const c = (await shop('FIFO')) as Shop;
    const other = (await c.item2()) as string;
    const made = (await c.item2()) as string;
    await c.receive(10, 100000, '2026-11-01');
    await c.receive(10, 200000, '2026-11-02');
    return { ...c, other, made };
  };
  const c = await start();
  await c.bringOther(c.other, 5, 300000, '2026-11-01');
  const sale = await c.ship(10, '2026-11-03');
  await c.make([c.item, 10], [c.other, 5], '2026-11-04');
  t.equal(await c.said(), null, 'nothing is cancelled');
  await c.cancel(sale);
  // The stock is worth 1,000,000 and 2,000,000, the other way round by right:
  // together, and in the profit, nothing is wrong.
  const { lines, words } = await c.all();
  t.equal(lines.length, 1);
  t.equal(
    lines[0].en,
    `${c.item}: some of it was used to make ${
      c.other
    }. On ${ON} the stock value of ${
      c.item
    } and of the goods made from it can be wrong, and with it the cost of the goods sold or used. Pacioli can't say which of them is off, or by how much. Cancelled after ${
      c.item
    } had gone out: ${sale.name!}.`
  );
  t.match(words.en, /^Show this to your accountant/);

  // The goods made have a cancelled sale of their own: no amount for them.
  const first = await c.shipOther(c.other, 5, '2026-11-05');
  await c.shipOther(c.other, 2, '2026-11-06');
  await c.cancel(first);
  const two = (await c.all()).lines.map((l: Any) => l.en as string);
  t.equal(two.length, 2);
  t.match(two[0], /some of it was used to make/);
  t.match(two[1], /It is itself made from goods whose cost can be wrong after/);

  // Others made from those, and all of the first two gone.
  await c.make([c.other, 8], [c.made, 1], '2026-11-07');
  await c.ship(10, '2026-11-08');
  // Each had a cancelled sale, and each has a part in what is left.
  const last = (await c.all()).lines.map((l: Any) => l.en as string);
  t.equal(last.length, 2);
  t.ok(last[0].startsWith(`${c.item}: some of it was used to make ${c.made}.`));
  t.ok(last[1].startsWith(`${c.other}: some of it was used to make ${c.made}`));
  await c.shipOther(c.made, 1, '2026-11-09');
  t.equal(await c.said(), null, 'nothing is left of any');
  await closeAll();

  const d = await start();
  const gone = await d.ship(10, '2026-11-03');
  await d.make([d.item, 10], [d.other, 5], '2026-11-04');
  await d.shipOther(d.other, 5, '2026-11-05');
  await d.cancel(gone);
  // None of the goods made is left: it is all in what was sold.
  t.match(
    (await d.said()) ?? '',
    /is worth about 1,000,000 đồng too little, and the cost/
  );
  await closeAll();

  // Made before the sale: their cost is right.
  const e = await start();
  await e.make([e.item, 5], [e.other, 5], '2026-11-03');
  const sold = await e.ship(5, '2026-11-04');
  await e.ship(5, '2026-11-05');
  await e.cancel(sold);
  t.match((await e.said()) ?? '', /is worth about 500,000 đồng too little/);
  await closeAll();
  t.end();
});

test('467: the cancelled sale was itself entered late', async (t) => {
  const c = await shop('FIFO');
  await c.receive(5, 100000, '2026-11-01');
  await c.receive(5, 200000, '2026-11-04');
  const late = await c.ship(5, '2026-11-02');
  await c.ship(2, '2026-11-05');
  await c.cancel(late);
  t.match((await c.said()) ?? '', /entered later than their dates, so/);
  await closeAll();

  // On the day of the receipt before it: that is in order.
  const d = await shop('FIFO');
  await d.receive(5, 100000, '2026-11-01');
  await d.receive(5, 200000, '2026-11-02');
  const sale = await d.ship(5, '2026-11-02');
  await d.ship(2, '2026-11-05');
  await d.cancel(sale);
  t.match((await d.said()) ?? '', /is worth about 200,000 đồng too little/);
  await closeAll();
  t.end();
});

test('467: a goods receipt cancelled after an invoiced sale', async (t) => {
  for (const [method, stored, off] of [
    // 4 sold at 150,000 each; without the mistake at 100,000.
    ['MovingAverage', 400000, '200,000'],
    // First in, first out: the four came from the wrong receipt.
    ['FIFO', 200000, '400,000'],
  ] as const) {
    const c = await shop(method);
    const isFifo = method === 'FIFO';
    const invoiced = async (quantity: number, date: string) => {
      const sale = await c.ship(quantity, date);
      const { name } = await c.write('draft_invoice_from_shipment', {
        ...{ shipment: sale.name, date },
      });
      await (await c.fyo.doc.getDoc('SalesInvoice', name)).submit();
    };
    const good = (date: string) => c.receive(10, 100000, date);
    if (!isFifo) await good('2026-11-01');
    const wrong = await c.receive(10, 200000, `2026-11-0${isFifo ? 1 : 2}`);
    if (isFifo) await good('2026-11-02');
    await invoiced(4, '2026-11-04');
    t.equal(await c.said(), null, 'nothing is cancelled');
    await c.cancel(wrong);
    const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['value'],
    })) as { value: string }[];
    // 6 are left; by right they are worth 600,000.
    t.equal(
      rows.reduce((a, r) => a + Number(r.value), 0),
      stored
    );
    const said = (await c.said()) ?? '';
    t.ok(said.includes(`about ${off} đồng too little`), said);
    t.ok(said.includes(wrong.name!), 'by its name');
    await invoiced(6, '2026-11-05');
    t.equal(await c.said(), null, 'all sold: it is evened out');
    await closeAll();
  }
  t.end();
});

test('467: a goods receipt cancelled and entered again', async (t) => {
  const c = await shop();
  await c.receive(10, 100000, '2026-11-01');
  const again = async (rate: number, isSold: boolean) => {
    const first = await c.receive(10, 200000, '2026-11-02');
    if (isSold) {
      const sale = await c.ship(4, '2026-11-04');
      const { name } = await c.write('draft_invoice_from_shipment', {
        ...{ shipment: sale.name, date: '2026-11-04' },
      });
      await (await c.fyo.doc.getDoc('SalesInvoice', name)).submit();
    }
    await c.cancel(first);
    return c.receive(10, rate, '2026-11-02');
  };
  const second = await again(120000, false);
  t.equal(await c.said(), null, 'nothing had gone out');
  await c.cancel(second);
  // As it was: the four cost what they would have cost.
  const same = await again(200000, true);
  t.equal(await c.said(), null, 'at the same price nothing is off');
  // At another price they would have, and Pacioli gives no amount.
  await c.cancel(same);
  await c.receive(10, 120000, '2026-11-02');
  const said = (await c.said()) ?? '';
  t.match(said, /can be wrong/);
  t.match(said, /entered later than their date/);
  await closeAll();
  t.end();
});

test('467: a goods receipt that no sale counted isn’t named', async (t) => {
  const c = await shop();
  await c.receive(10, 100000, '2026-11-01');
  const later = await c.receive(10, 200000, '2026-11-10');
  // Dated before it, and off for another reason: goods entered later.
  await c.ship(4, '2026-11-05');
  await c.receive(10, 160000, '2026-11-03');
  await c.cancel(later);
  t.equal(await c.said(), null, 'the sale was on an earlier day');
  await closeAll();

  // A sale on its own day counts it.
  const d = await shop();
  await d.receive(10, 100000, '2026-11-01');
  const wrong = await d.receive(10, 200000, '2026-11-10');
  const sale = await d.ship(4, '2026-11-10');
  const { name } = await d.write('draft_invoice_from_shipment', {
    ...{ shipment: sale.name, date: '2026-11-10' },
  });
  await (await d.fyo.doc.getDoc('SalesInvoice', name)).submit();
  await d.cancel(wrong);
  t.match((await d.said()) ?? '', /about 200,000 đồng too little/);
  await closeAll();
  t.end();
});

test('close', (t) => {
  Object.assign(Doc.prototype, { submit, cancel: undo });
  t.end();
});
