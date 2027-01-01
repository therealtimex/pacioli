/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 467: all goods of a receipt went back, their bill posted after that,
 * and the goods return is cancelled. The bill's discount or VAT found no goods
 * to go to, so the cancel is refused until the bill is cancelled, as it is
 * when a part had stayed. The steps are followed to their end and compared
 * with a company in which the goods never went back. Synthetic.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import { atOnce } from './atOnce';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
type Put = 'discount' | 'vat' | 'price' | 'plain';

const LOT = '2026-11-02';
const BACK = '2026-11-03';
const BILLED = '2026-11-05';
const PRICE = 100000;

/** `isFirst`: the bill's goods came first, and the others at the same price. */
async function shop(method: Any, put: Put = 'discount', isFirst = false) {
  const g = (await goods(method, put === 'vat' ? 'household' : 'tt133')) as Any;
  const { fyo } = g;
  const item = (await g.item()) as string;
  const other = (await g.item()) as string;
  const rate = isFirst ? PRICE : 120000;
  const more = () => g.receive([{ item, quantity: 12, rate }], '2026-11-01');
  if (!isFirst) await more();
  const lot = (await g.receive(
    [
      { item, quantity: 3, rate: PRICE },
      { item: other, quantity: 2, rate: PRICE },
    ],
    isFirst ? '2026-11-01' : LOT
  )) as Doc;
  if (isFirst) await more();
  /** Drafted from the receipt; `units` of the first item, else all. */
  const draft = async (units?: number, both = false) => {
    const { name } = await g.write('draft_invoice_from_receipt', {
      ...{ receipt: lot.name, date: BILLED },
    });
    const doc = await fyo.doc.getDoc('PurchaseInvoice', name);
    const line = doc.items.find((i: Any) => i.item === item);
    if (units) await line.set('quantity', units);
    if (put === 'discount')
      await line.set({
        ...{ setItemDiscountAmount: true },
        itemDiscountAmount: fyo.pesa(30000),
      });
    if (both)
      await doc.items
        .find((i: Any) => i.item === other)
        .set({
          ...{ setItemDiscountAmount: true },
          itemDiscountAmount: fyo.pesa(30000),
        });
    if (put === 'vat') await line.set('tax', 'VAT-10-IN');
    if (put === 'price') await line.set('rate', fyo.pesa(50000));
    await doc.sync();
    return name as string;
  };
  const bill = (name: string) => fyo.doc.getDoc('PurchaseInvoice', name);
  const post = async (name: string) => (await bill(name)).submit();
  /** As it posted before issue 221: its discount stays on 3389. */
  const postOld = async (name: string) => {
    const doc = await bill(name);
    const before = doc.beforeSubmit.bind(doc);
    doc.beforeSubmit = async () => {
      await before();
      doc._receiptParts = [];
    };
    await doc.submit();
  };
  const back = (n: number, of = item, date = BACK): Promise<Doc> =>
    g.sendBack(lot, of, date, n, PRICE);
  /** The refusal, or '' when the cancel went through. */
  const cancel = async (doc: Doc) => {
    const fresh = await fyo.doc.getDoc(doc.schemaName, doc.name);
    try {
      await fresh.cancel();
      return '';
    } catch (e: Any) {
      return String(e.message);
    }
  };
  /** What the agent is told that asks for an approval of it. */
  const ask = (doc: Doc): Promise<string> =>
    g
      .write('request_approval', {
        ...{ schemaName: doc.schemaName, name: doc.name, action: 'cancel' },
        reason: 'entered by mistake',
      })
      .then(
        () => '',
        (e: Any) => String(e.message)
      );
  const sum = async (of: string, field: (r: Any) => number, is: Any) =>
    Math.round(
      ((await fyo.db.getAllRaw(of, { fields: ['*'] })) as Any[])
        .filter(is)
        .reduce((n, r) => n + field(r), 0)
    );
  /** The item's value in stock, and what is on 3389. */
  const books = async () => [
    await sum(
      'StockLedgerEntry',
      (r) => Number(r.value),
      (r: Any) => r.item === item
    ),
    await sum(
      'AccountingLedgerEntry',
      (r) => Number(r.debit) - Number(r.credit),
      (r: Any) => String(r.account).startsWith('3389')
    ),
  ];
  const ship = (n: number, date: string, of = item): Promise<Doc> =>
    g.ship(of, date, n);
  const receive = (quantity: number, date: string): Promise<Doc> =>
    g.receive([{ item, quantity, rate: 120000 }], date);
  return {
    ...{ g, fyo, item, other, lot, draft, bill, post, postOld, back },
    ...{ cancel, ask, books, ship, receive },
  };
}

const ASK =
  / went out while \S+ was in effect\. Stop and tell the owner to ask/;
/** Pays the bill, or closes the books up to a day after it. */
const HOLDS: Record<string, (c: Any, name: string) => Promise<RegExp>> = {
  'a paid bill': async (c, name) => {
    const payment = await (await c.bill(name)).getPayment();
    await payment.set('account', c.g.acc('1111'));
    await payment.set('paymentAccount', c.g.acc('331'));
    await payment.sync();
    await payment.submit();
    return new RegExp(`${name} is paid: cancel ${String(payment.name)} first`);
  },
  'a closed month': async (c, name) => {
    await setPeriodLock(c.fyo, {
      ...{ lockDate: '2026-11-30', reason: 'November is done' },
      ...{ approverId: 'chu', approverKind: 'human' },
    });
    return new RegExp(`${name} is dated ${BILLED}, and the books are closed`);
  },
};
/** Of either warning. */
const WARNS = /Stop and tell the owner to ask their accountant/;

for (const method of METHODS)
  for (const put of ['discount', 'vat'] as const)
    test(`467: ${method}, ${put}: all back, then their bill`, async (t) => {
      const twin = await shop(method, put);
      await twin.post(await twin.draft());
      const right = await twin.books();

      const c = await shop(method, put);
      const name = await c.draft();
      const gone = await c.back(3);
      await c.post(name);
      const before = await c.books();
      const said = await c.cancel(gone);
      t.match(
        said,
        new RegExp(`${gone.name} can't be cancelled while ${name} stands`),
        'refused, and the bill is named'
      );
      t.match(
        said,
        new RegExp(`first cancel PurchaseInvoice ${name} \\(${BILLED}\\)`),
        'as the first step'
      );
      t.notOk(WARNS.test(said), 'nothing went out meanwhile: no accountant');
      t.deepEqual(await c.books(), before, 'nothing has changed');

      t.equal(await c.cancel(await c.bill(name)), '', 'the bill goes');
      t.equal(await c.cancel(gone), '', 'then the goods return');
      await c.post(await c.draft());
      t.deepEqual(await c.books(), right, 'as if the goods had never left');
      await closeAll();
      t.end();
    });

test('467: what doesn’t hold the cancel', async (t) => {
  for (const put of ['plain', 'price'] as const) {
    const c = await shop('MovingAverage', put);
    const name = await c.draft();
    const gone = await c.back(3);
    await c.post(name);
    t.equal(await c.cancel(gone), '', `${put}: it put nothing on the goods`);
    await closeAll();
  }

  // A return of the other goods: the bill put nothing on those.
  const c = await shop('MovingAverage');
  const name = await c.draft();
  const gone = await c.back(3);
  const others = await c.back(2, c.other);
  await c.post(name);
  t.equal(await c.cancel(others), '', 'goods without a discount');
  t.match(await c.cancel(gone), /can't be cancelled while/, 'and those with');
  await closeAll();

  // The bill posted before the goods went back: it found them.
  const d = await shop('MovingAverage');
  await d.post(await d.draft());
  const late = await d.back(3);
  t.equal(await d.cancel(late), '', 'a bill from before the return');
  await closeAll();
  t.end();
});

/** What took the goods before they went back, and what is cancelled of it. */
const TOOK: Record<string, (c: Any) => Promise<Doc[]>> = {
  sale: async (c) => [await c.ship(2, '2026-11-02')],
  'customer’s return': async (c) => {
    const sale = await c.ship(2, '2026-11-02');
    const head = { party: 'KH', date: day('2026-11-02') };
    const row = { item: c.item, location: c.g.location, rate: 150000 };
    return [
      await c.g.post('Shipment', { ...head, returnAgainst: sale.name }, [
        { ...row, quantity: -2 },
      ]),
      sale,
    ];
  },
  issue: async (c) => [await c.g.issue(c.item, '2026-11-02', 2)],
  transfer: async (c) => [await c.g.move(c.item, '2026-11-02', 2)],
};

for (const put of ['discount', 'vat'] as const)
  for (const [what, take] of Object.entries(TOOK))
    test(`467: ${put}: a ${what} before it can be cancelled`, async (t) => {
      // By average cost: with FIFO the goods return itself holds them. At two
      // prices the return keeps its cost, with any bill and with none.
      const [c, twin] = [
        await shop('MovingAverage', put, true),
        await shop('MovingAverage', put, true),
      ];
      const took = await take(c);
      const bill = await c.draft();
      const bill2 = await twin.draft();
      const gone = await c.back(3);
      await twin.back(3);
      await c.post(bill);
      await twin.post(bill2);
      for (const doc of took)
        t.equal(await c.cancel(doc), '', `${String(doc.name)} is cancelled`);
      t.deepEqual(await c.books(), await twin.books(), 'as if it never was');
      t.match(
        await c.cancel(gone),
        /can't be cancelled while PINV-1001 stands/,
        'the goods return still isn’t'
      );
      await closeAll();
      t.end();
    });

test('467: one unit stayed, two bills, and a bill from before issue 221', async (t) => {
  const one = await shop('MovingAverage');
  const name = await one.draft();
  const gone = await one.back(2);
  await one.post(name);
  t.match(await one.cancel(gone), /can't be cancelled while/, 'one stayed');
  await closeAll();

  // The first bill has the one that stayed, so none is left for the second.
  const two = await shop('MovingAverage');
  const first = await two.draft(1);
  await two.post(first);
  const second = await two.draft(2);
  const rest = await two.back(2);
  await two.post(second);
  const said = await two.cancel(rest);
  t.match(said, new RegExp(`while ${second} stands`), 'only the second bill');
  t.notOk(said.includes(first), 'the first one stays');
  await closeAll();

  // With goods left it is corrected by its own tool. With none it can't be
  // told from a newer one, and the same is wrong after the cancel.
  const old = await shop('MovingAverage');
  const its = await old.draft();
  const all = await old.back(3);
  await old.postOld(its);
  t.match(await old.cancel(all), /can't be cancelled while/, 'old, all back');
  await closeAll();
  const part = await shop('MovingAverage');
  const older = await part.draft();
  const some = await part.back(2);
  await part.postOld(older);
  t.equal(await part.cancel(some), '', 'old, one stayed: as before');
  await closeAll();

  // By item: of one all is back, of the other one stayed.
  const mixed = await shop('MovingAverage');
  const with2 = await mixed.draft(undefined, true);
  const allOfOne = await mixed.back(3);
  const oneOfTwo = await mixed.back(1, mixed.other);
  await mixed.postOld(with2);
  t.equal(await mixed.cancel(oneOfTwo), '', 'old: the item with one left');
  t.match(await mixed.cancel(allOfOne), /can't be cancelled while/, 'not both');
  await closeAll();
  t.end();
});

test('467: goods that went out while the return stood', async (t) => {
  for (const method of METHODS) {
    const c = await shop(method);
    const name = await c.draft();
    const gone = await c.back(3);
    await c.post(name);
    await c.ship(4, '2026-11-06');
    const said = await c.cancel(gone);
    t.match(said, ASK, `${method}: the accountant first`);
    t.ok(said.includes(`Some of ${c.item} went out while ${gone.name}`), said);
    t.ok(
      said.search(ASK) < said.indexOf('first cancel'),
      'before any step is named'
    );
    await closeAll();
  }

  // Its time can be the return's own: which came first isn't known then.
  const tie = await shop('MovingAverage');
  const late = await tie.draft();
  const with2 = await atOnce(async () => {
    const its = await tie.back(3);
    await tie.ship(4, BACK);
    return its;
  });
  await tie.post(late);
  const unsure = await tie.cancel(with2);
  t.match(unsure, /at the same recorded time as \S+, so Pacioli can't tell/);
  t.notOk(ASK.test(unsure), 'it doesn’t say that it was in effect');
  t.match(unsure, /Stop and tell the owner to ask their accountant/);
  await closeAll();

  // Not those before it, nor other goods.
  const c = await shop('MovingAverage');
  await c.ship(4, '2026-11-02');
  const name = await c.draft();
  const gone = await c.back(3);
  await c.post(name);
  await c.ship(1, '2026-11-06', c.other);
  await c.receive(5, '2026-11-06');
  const said = await c.cancel(gone);
  t.match(said, /can't be cancelled while/, 'refused all the same');
  t.notOk(WARNS.test(said), 'a sale before it, goods in, and other goods');
  await closeAll();

  // One that is cancelled first and made again gets its right cost.
  const p = await shop('MovingAverage');
  const its = await p.draft();
  const two = await p.back(2);
  await p.post(its);
  const sale = await p.ship(4, '2026-11-06');
  const steps = await p.cancel(two);
  t.ok(steps.includes(`Shipment ${sale.name}`), 'the sale is a step');
  t.notOk(WARNS.test(steps), 'so it isn’t one that stays');
  await closeAll();
  t.end();
});

for (const method of METHODS)
  for (const put of ['discount', 'vat'] as const)
    for (const [what, hold] of Object.entries(HOLDS))
      test(`467: ${method}, ${put}: ${what}, and goods that went out`, async (t) => {
        for (const isOut of [true, false]) {
          const c = await shop(method, put);
          const name = await c.draft();
          // In a month that stays open, also where the bill's is closed.
          const gone = await c.back(3, c.item, '2026-12-03');
          await c.post(name);
          if (isOut) await c.ship(4, '2026-12-06');
          const holds = await hold(c, name);
          const before = await c.books();
          const said = await c.cancel(gone);
          t.match(said, holds, 'why the bill stays, and what to do');
          t.equal(ASK.test(said), isOut, 'the accountant if some went out');
          // By the agent's tools: nothing of it is lost (issue 491).
          const asked = await c.ask(gone);
          t.match(asked, holds, 'the agent is told the same');
          t.equal(ASK.test(asked), isOut, 'with the accountant');
          if (isOut)
            t.ok(
              said.search(ASK) < said.search(holds),
              'before anything to cancel is named'
            );
          t.deepEqual(await c.books(), before, 'nothing has changed');
          await closeAll();
        }
        t.end();
      });

test('467: the same item in two batches', async (t) => {
  // All of A went back and one of B stayed; the discount is on A, or on both.
  for (const both of [false, true]) {
    const g = (await goods('MovingAverage', 'tt133')) as Any;
    const { fyo, location } = g;
    const item = (await g.item()) as string;
    await (await fyo.doc.getDoc('Item', item)).setAndSync({ hasBatch: true });
    for (const name of ['A', 'B'])
      await fyo.doc.getNewDoc('Batch', { name, item }).sync();
    const lot = await g.receive(
      [
        { item, quantity: 3, rate: PRICE, batch: 'A' },
        { item, quantity: 2, rate: PRICE, batch: 'B' },
      ],
      LOT
    );
    const { name } = await g.write('draft_invoice_from_receipt', {
      ...{ receipt: lot.name, date: BILLED },
    });
    const bill = await fyo.doc.getDoc('PurchaseInvoice', name);
    t.deepEqual(
      bill.items.map((l: Any) => [l.batch, l.quantity]),
      [
        ['A', 3],
        ['B', 2],
      ],
      'a line for each'
    );
    for (const l of bill.items)
      if (both || l.batch === 'A')
        await l.set({
          ...{ setItemDiscountAmount: true },
          itemDiscountAmount: fyo.pesa(30000),
        });
    await bill.sync();
    const back = (batch: string, quantity: number) =>
      g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: day(BACK), returnAgainst: lot.name },
        [{ item, location, batch, quantity: -quantity, rate: PRICE }]
      );
    const ofA = await back('A', 3);
    const ofB = await back('B', 1);
    const before = bill.beforeSubmit.bind(bill);
    // With a discount on both, a newer bill put B's on the one that stayed.
    if (both)
      bill.beforeSubmit = async () => {
        await before();
        bill._receiptParts = [];
      };
    await bill.submit();
    const cancel = async (doc: Doc) => {
      try {
        await (await fyo.doc.getDoc('PurchaseReceipt', doc.name)).cancel();
        return '';
      } catch (e: Any) {
        return String(e.message);
      }
    };
    const which = both ? 'an old bill' : 'a discount on A alone';
    t.equal(await cancel(ofB), '', `${which}: B's return can be cancelled`);
    t.match(await cancel(ofA), /can't be cancelled while/, `${which}: A's not`);
    await closeAll();
  }
  t.end();
});
