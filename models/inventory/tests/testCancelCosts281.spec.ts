/**
 * Issue 281. A receipt was cancelled, other goods covered what had been sold,
 * and the sale kept a cost that was no longer in the books. Now the cancel is
 * refused while the later documents can be cancelled and made again, and they
 * are named in order. Where one can't, the cancel goes ahead and it is named.
 *
 * 100 come in at 10.00 and 100 at 8.00; the first are made again at 7.90. The
 * figures are those of the same goods entered right from the start.
 * All names and figures are made up (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import { DatabaseManager } from 'backend/database/manager';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  assertCancelCosts,
  costsOfCancel,
  MOST_STEPS,
  ROUNDS_ASKED,
  TOO_MANY_STEPS,
  ANOTHER_WAY,
} from '../costsTaken';
import { draftInvoiceFromStockTransfer } from '../stockLinks';
import {
  LaterDocumentsError,
  NO_STEPS,
  TooFewLeftError,
  WorthLeftError,
} from '../stockWorth';
import { MovementTypeEnum, ValuationMethod } from '../types';
import { valuedEntries } from '../valuation';
import { getItem, getStockMovement, getStockTransfer } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const A = 'Bay A';
const B = 'Bay B';
const PARTY = 'Corvale Parts';
const day = (n: number) => new Date(2026, 2, n, 12);
const { MaterialIssue, MaterialReceipt, MaterialTransfer, Manufacture } =
  MovementTypeEnum;
const { PurchaseReceipt, Shipment, StockLedgerEntry } = ModelNameEnum;

const READ =
  'Read all the steps before you cancel anything, and cancel only if all of them are wanted. Is one of these documents dated in a year whose accounts or tax return are filed already? Then cancel nothing before the accountant has agreed.';

for (const method of [ValuationMethod.FIFO, ValuationMethod.MovingAverage]) {
  const fifo = method === ValuationMethod.FIFO;
  const fyo = getTestFyo();
  setupTestFyo(fyo, `${__filename} ${method}`);

  /**
   * Shipments that a test only made up. Each one that goes is looked for in
   * every shipment that names another, which for 20,000 at once took longer
   * than the test: nothing names these, so without that.
   */
  const deleteMadeUp = async (names: string[]) => {
    const proto = DatabaseManager.prototype as Any;
    const call = proto.call;
    let manager: Any;
    proto.call = function (this: Any, ...args: Any[]) {
      manager = this;
      return call.apply(this, args);
    };
    try {
      await fyo.db.exists(Shipment, names[0]);
    } finally {
      proto.call = call;
    }
    const { knex } = manager.db;
    await knex.raw('PRAGMA foreign_keys = OFF');
    await fyo.db.deleteAll(Shipment, { name: ['in', names] });
    await knex.raw('PRAGMA foreign_keys = ON');
  };
  const post = async (doc: Any) => {
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const transfer = async (
    schema: ModelNameEnum.Shipment | ModelNameEnum.PurchaseReceipt,
    on: number,
    item: string,
    quantity: number,
    rate: number,
    location: string
  ) =>
    post(
      await getStockTransfer(
        schema,
        PARTY,
        day(on),
        [{ item, quantity, rate, location }],
        fyo
      )
    );
  const receive = (on: number, n: string, q: number, rate: number, at = A) =>
    transfer(PurchaseReceipt, on, n, q, rate, at);
  const ship = (on: number, n: string, q: number, at = A) =>
    transfer(Shipment, on, n, q, 20, at);
  const move = async (type: MovementTypeEnum, on: number, lines: Any[]) =>
    post(
      await getStockMovement(
        type,
        day(on),
        lines.map((l) => ({ rate: 10, ...l })),
        fyo
      )
    );
  const fresh = async (doc: Any) =>
    (await fyo.doc.getDoc(doc.schemaName, doc.name)) as Any;
  const back = async (doc: Any, on: number, quantity: number) => {
    const r = (await (await fresh(doc)).getReturnDoc()) as Any;
    await r.set('date', day(on));
    await r.items[0].set('quantity', -quantity);
    return post(r);
  };
  const cancel = async (doc: Any) => (await fresh(doc)).cancel();
  const refusal = async (doc: Any): Promise<LaterDocumentsError> => {
    try {
      await cancel(doc);
    } catch (e) {
      if (e instanceof LaterDocumentsError) return e;
      throw e;
    }
    throw new Error(`${String(doc.name)} was cancelled`);
  };
  const tooFew = async (doc: Any): Promise<TooFewLeftError> => {
    try {
      await cancel(doc);
    } catch (e) {
      if (e instanceof TooFewLeftError) return e;
      throw e;
    }
    throw new Error(`${String(doc.name)} was cancelled`);
  };
  /** As an older version cancelled it, with no check of what follows. */
  const cancelAsBefore = async (doc: Any) => {
    const d = await fresh(doc);
    d.beforeCancel = () => Promise.resolve();
    await d.cancel();
  };
  const named = (all: { referenceName: string }[]) =>
    all.map((d) => d.referenceName);
  const goods = async (...names: string[]) => {
    for (const n of names)
      await fyo.doc.getNewDoc('Item', getItem(n, 10)).sync();
  };
  /** What is left of `names`, and what the sold ones cost. */
  const figures = async (...names: string[]) => {
    const left = new Map<string, number>();
    let sold = 0;
    for (const e of await valuedEntries(fyo, '9999-12-31', names)) {
      left.set(`${e.item}/${e.location}`, e.balanceValue.float);
      if (e.referenceType === Shipment) sold -= e.value.float;
    }
    const stock = [...left.values()].reduce((a, b) => a + b, 0);
    return [Number(stock.toFixed(2)), Number(sold.toFixed(2))];
  };

  test(`${method}: setup`, async (t) => {
    const settings = (await fyo.doc.getDoc('InventorySettings')) as Any;
    await settings.setAndSync('valuationMethod', method);
    for (const name of [A, B])
      await fyo.doc.getNewDoc('Location', { name }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: PARTY,
        role: 'Both',
        defaultAccount: 'Debtors',
      })
      .sync();
    t.end();
  });

  interface Case {
    label: string;
    /** More goods than its own. */
    made?: boolean;
    before?: (n: string) => Promise<void>;
    /** The document that is cancelled; `right`: as it should have been. */
    first: (n: string, right?: boolean) => Promise<Any>;
    /** What comes later: each with whether it counted the first. */
    rest: ((n: string) => Promise<Any>)[];
    /** Of `rest`, those named, in the order of the ledger. */
    counted: number[];
    /** Made again after it was cancelled. */
    again: boolean;
    /** Stock and sold at the end: first in, first out; average. */
    right: [[number, number], [number, number]];
  }
  const receipt = {
    first: (n: string, right?: boolean) => receive(1, n, 100, right ? 7.9 : 10),
    again: true,
  };
  const second = (n: string) => receive(3, n, 100, 8);
  const away = (n: string) =>
    move(MaterialTransfer, 5, [{ item: n, quantity: 40, from: A, to: B }]);
  let sale: Any;
  const cases: Case[] = [
    {
      label: 'a shipment',
      ...receipt,
      rest: [second, (n) => ship(5, n, 40)],
      counted: [1],
      right: [
        [1274, 316],
        [1272, 318],
      ],
    },
    {
      label: 'a material issue',
      ...receipt,
      rest: [
        second,
        (n) => move(MaterialIssue, 5, [{ item: n, quantity: 40, from: A }]),
      ],
      counted: [1],
      right: [
        [1274, 0],
        [1272, 0],
      ],
    },
    {
      label: 'a transfer and a shipment from there',
      ...receipt,
      rest: [second, away, (n) => ship(6, n, 30, B)],
      counted: [1, 2],
      right: [
        [1353, 237],
        [1351.5, 238.5],
      ],
    },
    {
      label: 'a manufacture and a shipment of its product',
      made: true,
      ...receipt,
      rest: [
        second,
        (n) =>
          move(Manufacture, 5, [
            // The product's line first: it counts all the same.
            { item: `${n} made`, quantity: 20, to: A, rate: 20 },
            { item: n, quantity: 40, from: A },
          ]),
        (n) => ship(6, `${n} made`, 10),
      ],
      counted: [1, 2],
      right: [
        [1432, 158],
        [1431, 159],
      ],
    },
    {
      label: 'a shipment, received as a stock movement',
      first: (n, right) =>
        move(MaterialReceipt, 1, [
          { item: n, quantity: 100, to: A, rate: right ? 7.9 : 10 },
        ]),
      again: true,
      rest: [second, (n) => ship(5, n, 40)],
      counted: [1],
      right: [
        [1274, 316],
        [1272, 318],
      ],
    },
    {
      label: 'a transfer cancelled after its goods were shipped',
      before: async (n) => {
        await receive(1, n, 100, 10);
      },
      first: (n) =>
        move(MaterialTransfer, 2, [{ item: n, quantity: 50, from: A, to: B }]),
      again: false,
      rest: [(n) => receive(3, n, 100, 8, B), (n) => ship(5, n, 40, B)],
      counted: [1],
      right: [
        [1480, 320],
        [1480, 320],
      ],
    },
    {
      label: "a customer's return cancelled after its goods were sold again",
      before: async (n) => {
        await receive(1, n, 100, 10);
        sale = await ship(2, n, 100);
      },
      first: () => back(sale, 3, 50),
      again: false,
      rest: [(n) => receive(4, n, 100, 8), (n) => ship(5, n, 40)],
      counted: [1],
      right: [
        [480, 1320],
        [480, 1320],
      ],
    },
  ];

  for (const [i, c] of cases.entries())
    test(`${method}: ${c.label}: refused, and the way out works`, async (t) => {
      const n = `Goods ${i}`;
      const all = [n, ...(c.made ? [`${n} made`] : [])];
      await goods(...all);
      await c.before?.(n);
      const first = await c.first(n);
      const later: Any[] = [];
      for (const make of c.rest) later.push(await make(n));
      const before = await figures(...all);
      const e = await refusal(first);
      t.equal(e.reason, 'GOODS_USED_LATER', e.message);
      const order = c.counted.map((k) => later[k]).reverse();
      t.deepEqual(named(e.cancelFirst), named2(order), 'the latest first');
      const { cancelFirst } = await costsOfCancel(await fresh(first));
      t.deepEqual(named(cancelFirst), named2(order), 'found at once');
      t.deepEqual(e.keeps, [], 'none stays');
      t.deepEqual(await figures(...all), before, 'nothing changed');
      for (const d of order) await cancel(d);
      await cancel(first);
      if (c.again) await c.first(n, true);
      for (const k of c.counted) await c.rest[k](n);
      t.deepEqual(await figures(...all), c.right[fifo ? 0 : 1], 'right');
      t.end();
    });
  const named2 = (all: Any[]) => all.map((d) => d.name as string);

  test(`${method}: a return of it to the supplier is on the list too`, async (t) => {
    await goods('Hinges');
    const first = await receive(1, 'Hinges', 100, 10);
    await receive(3, 'Hinges', 100, 8);
    const returned = await back(first, 5, 40);
    const sold = await ship(6, 'Hinges', 40);
    const e = await refusal(first);
    t.deepEqual(named(e.cancelFirst), [sold.name, returned.name], e.message);
    for (const d of [sold, returned, first]) await cancel(d);
    t.deepEqual(await figures('Hinges'), [800, 0], 'then it cancels');
    t.end();
  });

  test(`${method}: what didn't count it isn't named`, async (t) => {
    await goods('Pegs', 'Bolts');
    const early = await receive(1, 'Pegs', 10, 10);
    const other = await receive(1, 'Bolts', 10, 10);
    await ship(1, 'Bolts', 4);
    const last = await receive(4, 'Bolts', 10, 8);
    t.deepEqual(
      await costsOfCancel(await fresh(early)),
      { cancelFirst: [], keeps: [] },
      'nothing went out since'
    );
    await cancel(early);
    t.deepEqual(
      await costsOfCancel(await fresh(last)),
      { cancelFirst: [], keeps: [] },
      'only earlier outflows'
    );
    // All of the first is gone before the next comes in.
    await ship(2, 'Bolts', 6);
    await ship(5, 'Bolts', 3);
    const { cancelFirst } = await costsOfCancel(await fresh(other));
    t.equal(cancelFirst.length, 2, 'the sale after the stock ran out is not');
    t.end();
  });

  test(`${method}: posted before the document was, though dated later: it isn't named`, async (t) => {
    await goods('Felt', 'Cork');
    await receive(1, 'Felt', 100, 10);
    const before = await ship(5, 'Felt', 10);
    // Entered days after it came.
    const late = await receive(2, 'Felt', 100, 8);
    t.deepEqual(
      await costsOfCancel(await fresh(late)),
      { cancelFirst: [], keeps: [] },
      'the sale before it was entered cost what it cost without it'
    );
    const after = await ship(6, 'Felt', 100);
    const { cancelFirst } = await costsOfCancel(await fresh(late));
    t.deepEqual(
      named(cancelFirst),
      [after.name],
      'the one after it counted it'
    );
    t.notOk(named(cancelFirst).includes(before.name));

    // The same for goods that went out, entered late.
    await receive(1, 'Cork', 100, 10);
    await receive(3, 'Cork', 100, 8);
    await ship(5, 'Cork', 20);
    if (!fifo) {
      const issue = await ship(2, 'Cork', 50);
      t.deepEqual(
        (await costsOfCancel(await fresh(issue))).keeps,
        [],
        'the sale before it had its cost already'
      );
      const next = await ship(6, 'Cork', 20);
      t.deepEqual(named((await costsOfCancel(await fresh(issue))).keeps), [
        next.name,
      ]);
    }
    t.end();
  });

  test(`${method}: one batch's sales aren't another's`, async (t) => {
    await fyo.doc.getNewDoc('Item', getItem('Paint', 10, true)).sync();
    for (const batch of ['P-1', 'P-2'])
      await fyo.doc.getNewDoc('Batch', { batch, item: 'Paint' }).sync();
    const into = (on: number, batch: string) =>
      move(MaterialReceipt, on, [
        { item: 'Paint', quantity: 10, to: A, batch },
      ]);
    const out = (on: number, batch: string) =>
      move(MaterialIssue, on, [{ item: 'Paint', quantity: 4, from: A, batch }]);
    const first = await into(1, 'P-1');
    await into(1, 'P-2');
    await out(2, 'P-2');
    const mine = await out(3, 'P-1');
    const { cancelFirst } = await costsOfCancel(await fresh(first));
    t.deepEqual(named(cancelFirst), [mine.name]);
    t.equal(cancelFirst[0].lines[0].batch, 'P-1');
    t.end();
  });

  test(`${method}: serial numbers: one line for the units of a sale`, async (t) => {
    await fyo.doc.getNewDoc('Item', getItem('Drill', 10, false, true)).sync();
    const into = (on: number, serialNumber: string, rate: number) =>
      move(MaterialReceipt, on, [
        { item: 'Drill', quantity: 3, to: A, serialNumber, rate },
      ]);
    const first = await into(1, 'D-1\nD-2\nD-3', 10);
    await into(2, 'D-4\nD-5\nD-6', 8);
    const out = await move(MaterialIssue, 3, [
      { item: 'Drill', quantity: 2, from: A, serialNumber: 'D-4\nD-5' },
    ]);
    const { cancelFirst } = await costsOfCancel(await fresh(first));
    t.deepEqual(named(cancelFirst), [out.name]);
    t.deepEqual(
      cancelFirst[0].lines.map((l) => [l.quantity, l.cost.float]),
      [[2, fifo ? 20 : 18]]
    );
    t.end();
  });

  test(`${method}: a receipt into stock an older version left below 0`, async (t) => {
    await goods('Rope');
    const gone = await receive(1, 'Rope', 5, 10);
    await ship(2, 'Rope', 5);
    await cancelAsBefore(gone);
    const filled = await receive(3, 'Rope', 5, 12);
    await receive(4, 'Rope', 10, 8);
    const sold = await ship(5, 'Rope', 4);
    const { cancelFirst } = await costsOfCancel(await fresh(filled));
    t.deepEqual(
      named(cancelFirst),
      [sold.name],
      'the sale of the next goods is named, the one before it is not'
    );
    // Back to what the ledger can carry.
    await receive(1, 'Rope', 5, 10);
    t.end();
  });

  test(`${method}: a receipt of too few units to make a lot: its value goes to the next`, async (t) => {
    await goods('Gold');
    await receive(1, 'Gold', 1, 10);
    // As a quantity converted from another unit can be: not short.
    await ship(2, 'Gold', 1.0000004);
    const speck = await receive(3, 'Gold', 0.0000003, 10_000_000);
    await receive(4, 'Gold', 10, 8);
    const sold = await ship(5, 'Gold', 4);
    const { cancelFirst } = await costsOfCancel(await fresh(speck));
    t.deepEqual(
      cancelFirst.map((d) => [d.referenceName, d.cost.float]),
      [[sold.name, 33.2]],
      '4 of the 83.00: its 3.00 went to the next goods'
    );
    t.end();
  });

  test(`${method}: with issue 208's refusal, all of them at once`, async (t) => {
    await goods('Salt');
    const first = await receive(1, 'Salt', 5, 10);
    await receive(2, 'Salt', 12, 1);
    const one = await ship(3, 'Salt', 3);
    const two = await ship(4, 'Salt', 7);
    const e = await refusal(first);
    t.equal(e.reason, 'STOCK_WORTH_BELOW_ZERO');
    t.deepEqual(named(e.cancelFirst), [two.name, one.name], e.message);
    t.ok(
      e.message.endsWith(
        `Otherwise, first cancel Shipment ${two.name}, Shipment ${one.name}, in that order. Then cancel this one, and post those again, the earliest first.`
      ),
      'and the words say so'
    );
    for (const d of [two, one, first]) await cancel(d);
    t.deepEqual(await figures('Salt'), [12, 0]);
    t.end();
  });

  test(`${method}: with issue 208's refusal, on one day too: the latest first`, async (t) => {
    await goods('Lead', 'Lead sheet');
    const first = await receive(1, 'Lead', 5, 10);
    await receive(2, 'Lead', 12, 1);
    // Goods of the first go into another item, which is sold the same day.
    const made = await move(Manufacture, 3, [
      { item: 'Lead', quantity: 3, from: A },
      { item: 'Lead sheet', quantity: 3, to: A },
    ]);
    const sheet = await ship(3, 'Lead sheet', 1);
    const two = await ship(3, 'Lead', 7);
    const last = await ship(3, 'Lead sheet', 1);
    const e = await refusal(first);
    t.equal(e.reason, 'STOCK_WORTH_BELOW_ZERO');
    t.deepEqual(
      named(e.cancelFirst),
      [last.name, two.name, sheet.name, made.name],
      e.message
    );
    for (const d of [last, two, sheet, made, first]) await cancel(d);

    // First in, first out, the sale before took other goods: without the later
    // one there is enough. An average counted the dear ones in both.
    await goods('Zinc');
    await receive(1, 'Zinc', 5, 1);
    const dear = await receive(1, 'Zinc', 5, 10);
    await receive(2, 'Zinc', 12, 1);
    const early = await ship(3, 'Zinc', 5);
    const later = await ship(3, 'Zinc', 3);
    const both = await refusal(dear);
    t.equal(both.reason, 'STOCK_WORTH_BELOW_ZERO');
    const steps = fifo ? [later] : [later, early];
    t.deepEqual(
      named(both.cancelFirst),
      steps.map((d) => d.name)
    );
    for (const d of [...steps, dear]) await cancel(d);
    t.end();
  });

  const bill = async (shipment: Any) => {
    const made = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'Shipment',
      transfer: shipment.name,
    });
    const invoice = (await fyo.doc.getDoc('SalesInvoice', made.name)) as Any;
    await invoice.submit();
    return invoice.name as string;
  };

  test(`${method}: no steps are named that can't work: too few goods for the one that stays`, async (t) => {
    // The second receipt comes after the invoiced sale: short by 80, or 60.
    for (const [name, more] of [
      ['Tar', 0],
      ['Tar paper', 20],
    ] as const) {
      await goods(name);
      const first = await receive(1, name, 100, 10);
      if (more) await receive(1, name, more, 10);
      const billed = await ship(2, name, 80);
      const invoice = await bill(billed);
      await receive(3, name, 50, 8);
      const open = await ship(5, name, 30);
      const { cancelFirst } = await costsOfCancel(await fresh(first));
      t.deepEqual(named(cancelFirst), [open.name], 'it could be made again');
      const e = await tooFew(first);
      t.equal(
        e.message,
        `Cancelling PurchaseReceipt ${first.name} would leave ${
          80 - more
        } too few of ${name} in ${A} for Shipment ${
          billed.name
        } (2026-03-02). Nothing was cancelled. This keeps its cost: Shipment ${
          billed.name
        } was invoiced (${invoice}). Pacioli found no steps that make this cancel work. Ask your accountant before you cancel or change anything.`
      );
      t.deepEqual(named(e.keeps), [billed.name]);
    }

    // On the receipt's own day no later document is short.
    await goods('Pitch');
    const same = await receive(1, 'Pitch', 100, 10);
    await bill(await ship(1, 'Pitch', 80));
    t.match(
      (await tooFew(same)).message,
      /would leave 80 too few of Pitch in Bay A on 2026-03-01\. Nothing/
    );
    t.end();
  });

  test(`${method}: who only would have cost something else isn't said to stay`, async (t) => {
    await goods('Rush');
    await receive(1, 'Rush', 100, 10);
    const trip = await move(MaterialTransfer, 2, [
      { item: 'Rush', quantity: 50, from: A, to: B },
    ]);
    await receive(3, 'Rush', 100, 8);
    const billed = await ship(4, 'Rush', 50, B);
    await bill(billed);
    const other = await ship(5, 'Rush', 80);
    t.deepEqual(
      (await costsOfCancel(await fresh(trip))).keeps.map((k) => [
        k.referenceName,
        k.why,
      ]),
      [
        [billed.name, 'INVOICED'],
        [other.name, 'GOODS_WENT_OUT'],
      ]
    );
    const e = await tooFew(trip);
    t.deepEqual(named(e.keeps), [billed.name]);
    t.notOk(e.message.includes(other.name), e.message);
    t.end();
  });

  test(`${method}: a short transfer that didn't count it: the refusal says why it stays (verdict v10)`, async (t) => {
    await goods('Fique');
    const first = await receive(1, 'Fique', 100, 8);
    await receive(1, 'Fique', 100, 10);
    const kept = await ship(2, 'Fique', 100);
    const invoice = await bill(kept);
    const trip = await move(MaterialTransfer, 3, [
      { item: 'Fique', quantity: 60, from: A, to: B },
    ]);
    const billed = await ship(4, 'Fique', 50, B);
    await bill(billed);
    const e = await tooFew(first);
    const why = `goods of StockMovement ${trip.name} went on into Shipment ${billed.name}, which stays`;
    t.equal(e.message.split(why).length, 2, `said once: ${e.message}`);
    t.ok(e.message.includes(`was invoiced (${invoice})`), 'as before');
    // First in, first out: the transfer took the other receipt's goods.
    const first1st = method === ValuationMethod.FIFO;
    t.equal(
      e.message.includes(`It can't be cancelled first: ${why}.`),
      first1st
    );
    t.deepEqual(
      named(e.keeps),
      first1st ? [kept.name] : [kept.name, trip.name, billed.name]
    );
    t.end();
  });

  for (const [name, hops] of [
    ['Kenaf two', 2],
    ['Kenaf three', 3],
  ] as [string, number][])
    test(`${method}: ${hops} transfers in a row: the reason is the shipment at the end (small head, verdict v1)`, async (t) => {
      await goods(name);
      const at = [A, B, `${name} C`, `${name} D`];
      for (const place of at.slice(2))
        await fyo.doc.getNewDoc('Location', { name: place }).sync();
      const first = await receive(1, name, 100, 8);
      await receive(1, name, 100, 10);
      await bill(await ship(2, name, 100));
      const trips: Any[] = [];
      for (let i = 0; i < hops; i++)
        trips.push(
          await move(MaterialTransfer, 3 + i, [
            { item: name, quantity: 60, from: at[i], to: at[i + 1] },
          ])
        );
      const billed = await ship(8, name, 50, at[hops]);
      await bill(billed);
      const { message } = await tooFew(first);
      const why = `goods of StockMovement ${trips[0].name} went on into Shipment ${billed.name}, which stays`;
      // By average it is in the list of those that keep their cost.
      if (fifo)
        t.ok(message.includes(`It can't be cancelled first: ${why}.`), message);
      for (const trip of trips)
        t.notOk(
          message.includes(`cancelled first: StockMovement ${trip.name}`),
          `${trip.name}: never its name in place of the reason`
        );
      t.end();
    });

  test(`${method}: goods worth less than nothing because of one that stays: how many were found`, async (t) => {
    for (const [name, open] of [
      ['Istle', 0],
      ['Sunn', 4],
    ] as [string, number][]) {
      await goods(name);
      const first = await receive(1, name, 100, 10);
      await receive(1, name, 100, 1);
      for (let i = 0; i < open; i++) await ship(2, name, 5);
      const stays = await ship(3, name, 30);
      const invoice = await bill(stays);
      const e = await cancel(first).then(
        () => null,
        (x: Error) => x
      );
      t.ok(e instanceof WorthLeftError, `its own refusal: ${e?.message}`);
      t.ok(e?.message.includes(`was invoiced (${invoice})`), 'and why');
      t.equal((e as WorthLeftError).dependents, open, `${open} can go first`);
    }
    t.end();
  });

  test(`${method}: the same with issue 208's refusal`, async (t) => {
    await goods('Tin');
    const first = await receive(1, 'Tin', 10, 10);
    await receive(2, 'Tin', 5, 1);
    const open = await ship(3, 'Tin', 3);
    t.deepEqual(
      [
        (await refusal(first)).reason,
        named((await refusal(first)).cancelFirst),
      ],
      ['STOCK_WORTH_BELOW_ZERO', [open.name]],
      'nothing stays: the step works'
    );
    const billed = await ship(4, 'Tin', 10);
    await bill(billed);
    const e = await tooFew(first);
    t.ok(
      e.message.includes(
        `5 too few of Tin in ${A} for Shipment ${billed.name}`
      ),
      e.message
    );
    t.end();
  });

  test(`${method}: something stays, and the steps work all the same`, async (t) => {
    await goods('Twine');
    const first = await receive(1, 'Twine', 100, 10);
    await receive(2, 'Twine', 100, 8);
    const billed = await ship(3, 'Twine', 40);
    await bill(billed);
    // With it still there, 30 too few would be left.
    const open = await ship(5, 'Twine', 90);
    const e = await refusal(first);
    t.deepEqual(
      [e.reason, named(e.cancelFirst), named(e.keeps)],
      ['GOODS_USED_LATER', [open.name], [billed.name]],
      e.message
    );
    await cancel(open);
    await cancel(first);
    t.end();
  });

  /** Two receipts of 50, then a sale that is invoiced and an open one. */
  const twoPrices = async (
    name: string,
    prices: [number, number],
    sales: ['billed' | 'open', number][]
  ) => {
    await goods(name);
    const receipts = [
      await receive(1, name, 50, prices[0]),
      await receive(2, name, 50, prices[1]),
    ];
    const made: Record<string, Any> = {};
    for (const [i, [kind, quantity]] of sales.entries()) {
      made[kind] = await ship(5 + i, name, quantity);
      if (kind === 'billed') await bill(made[kind]);
    }
    const dear = receipts[prices[0] > prices[1] ? 0 : 1];
    return { dear, open: made.open, billed: made.billed };
  };
  /** A refusal that names no step. */
  const plain = async (doc: Any): Promise<string> => {
    try {
      await cancel(doc);
    } catch (e) {
      if (e instanceof LaterDocumentsError) throw e;
      return (e as Error).message;
    }
    throw new Error(`${String(doc.name)} was cancelled`);
  };

  test(`${method}: no steps are named that can't work: too little value for the one that stays`, async (t) => {
    const cases: [string, [number, number], ['billed' | 'open', number][]][] = [
      // Enough goods stay, but the invoiced sale took dear ones.
      [
        'Ochre',
        [5, 25],
        [
          ['open', 60],
          ['billed', 30],
        ],
      ],
      // As it is, too few stay: only its value without the open sale says it.
      [
        'Umber',
        [25, 5],
        [
          ['billed', 30],
          ['open', 40],
        ],
      ],
      // Issue 208's refusal named the open sale here.
      [
        'Sienna',
        [25, 5],
        [
          ['open', 40],
          ['billed', 30],
        ],
      ],
    ];
    for (const [name, prices, sales] of cases) {
      const { dear, billed } = await twoPrices(name, prices, sales);
      const said = await plain(dear);
      t.match(said, /less than nothing\. Nothing was cancelled\./, name);
      t.ok(said.includes(`Shipment ${billed.name} was invoiced`), said);
      t.notOk(/[Ff]irst cancel/.test(said), 'no step');
    }
    t.end();
  });

  test(`${method}: an invoiced sale stays, and by value too the steps work`, async (t) => {
    const { dear, open, billed } = await twoPrices(
      'Madder',
      [5, 25],
      [
        ['billed', 10],
        ['open', 60],
      ]
    );
    const e = await refusal(dear);
    t.deepEqual(named(e.cancelFirst), [open.name], e.message);
    t.equal(
      named(e.keeps).includes(billed.name),
      !fifo,
      'an average counts it'
    );
    for (const d of [open, dear]) await cancel(d);
    t.end();
  });

  test(`${method}: by value, one that took other goods can be in the way too`, async (t) => {
    await goods('Weld');
    const dear = await receive(1, 'Weld', 5, 10);
    await receive(1, 'Weld', 35, 1);
    const billed = await ship(3, 'Weld', 3);
    await bill(billed);
    const one = await ship(3, 'Weld', 2);
    // First in, first out: only cheap ones, but what is left can't bear it.
    const two = await ship(3, 'Weld', 6);
    const e = await refusal(dear);
    t.deepEqual(named(e.cancelFirst), [two.name, one.name], e.message);
    t.deepEqual(named(e.keeps), [billed.name]);
    for (const d of [two, one, dear]) await cancel(d);
    t.end();
  });

  test(`${method}: a step that can't be cancelled itself stays`, async (t) => {
    // Sold and invoiced there, and recorded before the goods were moved: its
    // goods, or their value, are gone since.
    for (const [name, rest, rate, sales] of [
      ['Raffia', 10, 10, 25],
      ['Ramie', 1, 100, 5],
    ] as const) {
      await goods(name);
      const old = await receive(1, name, 5, rate, B);
      await receive(1, name, 20, rest, B);
      const billed = await ship(8, name, sales, B);
      await bill(billed);
      const first = await receive(2, name, 40, 10);
      await receive(2, name, 40, 8);
      const moved = await move(MaterialTransfer, 4, [
        { item: name, quantity: 10, from: A, to: B },
      ]);
      const open = await ship(5, name, 5);
      t.deepEqual(
        named((await refusal(first)).cancelFirst),
        [open.name, moved.name],
        'the transfer can go'
      );
      // Now the invoiced sale needs what was moved.
      await cancelAsBefore(old);
      const e = await refusal(first);
      t.deepEqual(named(e.cancelFirst), [open.name], e.message);
      t.ok(
        e.message.endsWith(
          `goods of StockMovement ${moved.name} went on into Shipment ${billed.name}, which stays.`
        ),
        e.message
      );
      for (const d of [open, first]) await cancel(d);
    }
    t.end();
  });

  test(`${method}: who would be short of goods is on the list too`, async (t) => {
    await goods('Osier');
    // Moved before the first receipt was recorded; what it took is gone since.
    const gone = await receive(1, 'Osier', 10, 9);
    const moved = await move(MaterialTransfer, 3, [
      { item: 'Osier', quantity: 10, from: A, to: B },
    ]);
    const first = await receive(1, 'Osier', 35, 10);
    await cancelAsBefore(gone);
    await receive(6, 'Osier', 70, 8);
    // This one counted what was moved, and there are enough without it.
    await receive(5, 'Osier', 20, 7, B);
    const there = await ship(6, 'Osier', 5, B);
    const sold = await ship(7, 'Osier', 13);
    const e = await refusal(first);
    const steps = [sold, there, moved];
    t.deepEqual(
      named(e.cancelFirst),
      steps.map((d) => d.name),
      e.message
    );
    t.ok(
      e.message.includes('3 later documents short of goods, or with a cost')
    );
    for (const d of [...steps, first]) await cancel(d);
    t.end();
  });

  test(`${method}: ${MOST_STEPS} documents to cancel first are named, one more isn't`, async (t) => {
    await goods('Sisal');
    const first = await receive(1, 'Sisal', 200, 10);
    const moved: Any[] = [];
    const add = async () =>
      moved.unshift(
        await move(MaterialTransfer, 2, [
          { item: 'Sisal', quantity: 1, from: A, to: B },
        ])
      );
    for (let i = 0; i <= MOST_STEPS; i++) await add();
    const e = await tooFew(first);
    t.equal(
      e.message,
      `Cancelling PurchaseReceipt ${first.name} would leave later documents short of goods, or with a cost that counted it. Nothing was cancelled. More than 50 later documents depend on it, so Pacioli didn't work out steps. Ask your accountant before you cancel or change anything.`
    );
    t.equal(e.dependents, MOST_STEPS + 1, 'and how many were found');
    await cancel(moved.shift());
    const { cancelFirst, message } = await refusal(first);
    t.deepEqual(
      named(cancelFirst),
      moved.map((d) => d.name),
      message
    );
    for (const d of [...moved, first]) await cancel(d);
    t.end();
  });

  test(`${method}: too many for goods worth less than nothing: how many were found`, async (t) => {
    await goods('Pita');
    const first = await receive(1, 'Pita', 100, 10);
    await receive(1, 'Pita', 100, 1);
    for (let i = 0; i <= MOST_STEPS; i++) await ship(2, 'Pita', 1);
    const e = await cancel(first).then(
      () => null,
      (x: Error) => x
    );
    t.ok(e instanceof WorthLeftError, e?.message);
    t.ok(e?.message.endsWith(TOO_MANY_STEPS), e?.message);
    t.equal((e as WorthLeftError).dependents, MOST_STEPS + 1);
    t.end();
  });

  test(`${method}: many rounds of a place emptied and filled again (verdict v11)`, async (t) => {
    for (const K of [10, 40]) {
      const name = `Osier ${K}`;
      await goods(name);
      const first = await receive(1, name, 5 * K + 10, 10);
      await receive(1, name, 5 * K + 10, 12);
      for (let k = 0; k < K; k++) {
        const on = 2 * k + 2;
        await move(MaterialTransfer, on, [
          { item: name, quantity: 5, from: A, to: B },
        ]);
        await ship(on, name, k ? 6 : 5, B);
        await receive(on + 1, name, 3, 30, B);
        await ship(on + 1, name, 2, B);
      }
      if (K === 40) {
        const e = await tooFew(first);
        t.ok(e.message.endsWith(TOO_MANY_STEPS), e.message);
        // Something that stays is in the way: however many were cancelled.
        const billed = await ship(2 * K + 4, name, 5 * K + 20);
        await bill(billed);
        const { message } = await tooFew(first);
        t.ok(message.endsWith(NO_STEPS), message);
        continue;
      }
      const { cancelFirst } = await refusal(first);
      t.equal(cancelFirst.length, fifo ? 2 * K : 3 * K);
      for (const d of cancelFirst)
        await cancel(await fyo.doc.getDoc(d.referenceType, d.referenceName));
      await cancel(first);
    }
    t.end();
  });

  test(`${method}: a step that can't be cancelled, last on the list: the list isn't named`, async (t) => {
    await goods('Seagrass');
    const first = await receive(1, 'Seagrass', 200, 10);
    const gone = await receive(1, 'Seagrass', 1, 10, B);
    const billed = await ship(5, 'Seagrass', 1, B);
    await bill(billed);
    // The invoiced sale didn't count it, but needs it since the other went.
    await move(MaterialTransfer, 2, [
      { item: 'Seagrass', quantity: 1, from: A, to: B },
    ]);
    await cancelAsBefore(gone);
    // Cancelled before it, so that it is asked last.
    for (let i = 0; i < 5; i++)
      await move(MaterialTransfer, 3, [
        { item: 'Seagrass', quantity: 1, from: A, to: B },
      ]);
    const { message } = await tooFew(first);
    t.ok(message.includes(`Shipment ${billed.name}`), message);
    t.ok(message.endsWith(NO_STEPS), message);
    t.end();
  });

  test(`${method}: a place emptied and filled again: who counted a step changes on the way`, async (t) => {
    await goods('Rattan');
    const first = await receive(1, 'Rattan', 50, 10);
    await receive(2, 'Rattan', 50, 12);
    const moved = await move(MaterialTransfer, 3, [
      { item: 'Rattan', quantity: 20, from: A, to: B },
    ]);
    const all = await ship(4, 'Rattan', 20, B);
    await receive(5, 'Rattan', 40, 30, B);
    const next = await ship(6, 'Rattan', 10, B);
    const e = await refusal(first);
    // With the sale of all 20 cancelled they are there again for the next
    // one, and an average counts them.
    const steps = fifo ? [all, moved] : [next, all, moved];
    t.deepEqual(
      named(e.cancelFirst),
      steps.map((d) => d.name),
      e.message
    );
    for (const d of [...steps, first]) await cancel(d);
    t.end();
  });

  test(`${method}: a sale recorded late stays: who is short of goods can still go`, async (t) => {
    await goods('Teasel');
    await receive(1, 'Teasel', 50, 10);
    const second = await receive(2, 'Teasel', 50, 12);
    const open = await ship(10, 'Teasel', 30);
    const late = await ship(4, 'Teasel', 45);
    await bill(late);
    const e = await refusal(second);
    t.deepEqual(named(e.cancelFirst), [open.name], e.message);
    t.deepEqual(named(e.keeps), [late.name]);
    for (const d of [open, second]) await cancel(d);
    t.end();
  });

  test(`${method}: who has enough once those before are cancelled isn't short`, async (t) => {
    await goods('Bracken');
    await receive(1, 'Bracken', 50, 10);
    const second = await receive(2, 'Bracken', 50, 10);
    const open = await ship(10, 'Bracken', 30);
    const small = await ship(11, 'Bracken', 5);
    const late = await ship(4, 'Bracken', 44);
    await bill(late);
    const e = await refusal(second);
    // 6 are left once the 30 are back. One price, so only the goods decide;
    // with average cost the cost of the 5 counted the receipt.
    const first = fifo ? [open] : [small, open];
    t.deepEqual(
      named(e.cancelFirst),
      first.map((d) => d.name),
      e.message
    );
    t.deepEqual(named(e.keeps), [late.name]);
    for (const d of [...first, second]) await cancel(d);
    t.end();
  });

  test(`${method}: a transfer and the sale of its goods on one day`, async (t) => {
    await goods('Sedge');
    await receive(1, 'Sedge', 50, 10);
    const second = await receive(2, 'Sedge', 50, 12);
    const moved = await move(MaterialTransfer, 10, [
      { item: 'Sedge', quantity: 30, from: A, to: B },
    ]);
    const sold = await ship(10, 'Sedge', 10, B);
    const late = await ship(4, 'Sedge', 45);
    await bill(late);
    const e = await refusal(second);
    t.deepEqual(named(e.cancelFirst), [sold.name, moved.name], e.message);
    t.deepEqual(named(e.keeps), [late.name]);
    for (const d of [sold, moved, second]) await cancel(d);
    t.end();
  });

  test(`${method}: a step whose goods another took, whose cost didn't count it`, async (t) => {
    await goods('Kapok');
    const first = await receive(1, 'Kapok', 10, 10);
    const gone = await receive(1, 'Kapok', 10, 10, B);
    const sold = await ship(6, 'Kapok', 10, B);
    const moved = await move(MaterialTransfer, 5, [
      { item: 'Kapok', quantity: 10, from: A, to: B },
    ]);
    await cancelAsBefore(gone);
    const e = await refusal(first);
    t.deepEqual(named(e.cancelFirst), [sold.name, moved.name], e.message);
    for (const d of [sold, moved, first]) await cancel(d);
    t.end();
  });

  test(`${method}: on one day, who took a step's goods goes first, and isn't said to stay (verdict v11)`, async (t) => {
    // First in, first out: goods moved out and back aren't the receipt's to
    // return any more.
    if (fifo) return t.end();
    await goods('Osier rods');
    await receive(1, 'Osier rods', 21, 6);
    await receive(1, 'Osier rods', 21, 2);
    const last = await receive(1, 'Osier rods', 19, 1.5);
    const there = await move(MaterialTransfer, 2, [
      { item: 'Osier rods', quantity: 61, from: A, to: B },
    ]);
    const again = await move(MaterialTransfer, 3, [
      { item: 'Osier rods', quantity: 61, from: B, to: A },
    ]);
    const returned = await back(last, 3, 11);
    const sold = await ship(4, 'Osier rods', 50);
    const e = await refusal(there);
    t.notOk(e.message.includes('which stays'), e.message);
    t.deepEqual(
      named(e.cancelFirst),
      [sold.name, returned.name, again.name],
      e.message
    );
    for (const d of [sold, returned, again, there]) await cancel(d);
    t.end();
  });

  test(`${method}: by value, who wasn't asked isn't said to be past doing again (verdict v12)`, async (t) => {
    await goods('Fern');
    const go = (on: number, quantity: number, from: string, to: string) =>
      move(MaterialTransfer, on, [{ item: 'Fern', quantity, from, to }]);
    const first = await receive(1, 'Fern', 39, 5.61);
    await receive(2, 'Fern', 52, 1.58);
    await receive(3, 'Fern', 21, 1.76, B);
    await bill(await ship(4, 'Fern', 13, B));
    const moved = await go(5, 18, A, B);
    await go(6, 20, A, B);
    await go(7, 26, B, A);
    await receive(8, 'Fern', 45, 1.53);
    await bill(await ship(9, 'Fern', 25));
    await receive(10, 'Fern', 23, 25.92, B);
    if (fifo) {
      const { cancelFirst } = await refusal(first);
      for (const d of cancelFirst)
        await cancel({ schemaName: d.referenceType, name: d.referenceName });
      await cancel(first);
      return t.end();
    }
    const said = await plain(first);
    t.ok(
      said.endsWith(
        `The goods went out later at a cost that counted on it: StockMovement ${moved.name}. ${NO_STEPS}`
      ),
      said
    );
    await cancel(moved);
    t.end();
  });

  test(`${method}: how a refusal without steps ends`, async (t) => {
    // Below 0 since before: it says what to put right, and no more.
    await goods('Teasel heads', 'Woad balls');
    const gone = await receive(1, 'Teasel heads', 10, 10);
    await ship(2, 'Teasel heads', 10);
    await cancelAsBefore(gone);
    const some = await plain(await receive(1, 'Teasel heads', 5, 10));
    t.ok(some.includes('First put that right'), some);
    t.notOk(some.includes(NO_STEPS), some);
    if (!fifo) {
      // By average: what is left cost less than this one takes out.
      await receive(1, 'Woad balls', 15, 5.7);
      const dear = await receive(2, 'Woad balls', 44, 25.47);
      const asked = await receive(7, 'Woad balls', 56, 1.66);
      await ship(4, 'Woad balls', 11);
      await receive(9, 'Woad balls', 25, 1.91);
      await cancelAsBefore(dear);
      const less = await plain(asked);
      t.ok(
        less.endsWith(
          `The goods there cost less than this document takes out. ${NO_STEPS}`
        ),
        less
      );
    }
    t.end();
  });

  test(`${method}: a way through a document that isn't short itself`, async (t) => {
    await goods('Bulrush');
    await receive(1, 'Bulrush', 56, 10);
    const second = await receive(2, 'Bulrush', 44, 10);
    const moved = await move(MaterialTransfer, 3, [
      { item: 'Bulrush', quantity: 31, from: A, to: B },
    ]);
    await bill(await ship(4, 'Bulrush', 37));
    if (fifo) {
      // Not found, and not denied.
      const e = await tooFew(second);
      t.ok(e.message.endsWith(NO_STEPS), e.message);
    } else {
      // The average cost of the transfer counted the receipt.
      const e = await refusal(second);
      t.deepEqual(named(e.cancelFirst), [moved.name], e.message);
    }
    for (const d of [moved, second]) await cancel(d);
    t.end();
  });

  test(`${method}: a draft return is named before the steps`, async (t) => {
    await goods('Withy');
    const first = await receive(1, 'Withy', 50, 10);
    await receive(2, 'Withy', 50, 10);
    const sold = await ship(3, 'Withy', 30);
    const draft = (await (await fresh(first)).getReturnDoc()) as Any;
    await draft.set('date', day(4));
    await draft.items[0].set('quantity', -5);
    await draft.sync();
    const e = await refusal(first);
    t.ok(
      e.message.includes(
        `Nothing was cancelled. ${READ} Otherwise, before anything else, delete its draft return ${draft.name}: this can't be cancelled while there is one. Then cancel Shipment ${sold.name} (`
      ),
      e.message
    );
    t.notOk(e.message.includes('bills or debit notes'), 'no bill is named');
    t.deepEqual(named(e.cancelFirst), [sold.name]);
    await (await fresh(draft)).delete();
    for (const d of [sold, first]) await cancel(d);
    t.end();
  });

  test(`${method}: from six on, another way is named before the steps`, async (t) => {
    await goods('Many');
    const first = await receive(1, 'Many', 50, 10);
    const all = [];
    for (let i = 0; i < 5; i++) all.push(await ship(2, 'Many', 1));
    const five = (await refusal(first)).message;
    t.ok(
      five.includes(`Nothing was cancelled. ${READ} Otherwise, first`),
      five
    );
    t.ok(five.includes(' (2026-03-02, 10.00 INR)'), five);
    all.push(await ship(2, 'Many', 1));
    const six = (await refusal(first)).message;
    t.ok(six.includes(`${READ} ${ANOTHER_WAY} Otherwise, first cancel`), six);
    for (const d of [...all.reverse(), first]) await cancel(d);
    t.end();
  });

  test(`${method}: a list that doesn't get through in so many rounds is never named`, async (t) => {
    const names = [...Array(ROUNDS_ASKED + 5).keys()].map((i) => `Bead ${i}`);
    await goods(...names);
    const all = async (on: number, schema: 'Shipment' | 'PurchaseReceipt') =>
      post(
        await getStockTransfer(
          schema as ModelNameEnum.Shipment,
          PARTY,
          day(on),
          names.map((item) => ({ item, quantity: 5, rate: 10, location: A })),
          fyo
        )
      );
    const gone = await all(1, 'PurchaseReceipt');
    // Each of them short of its own goods, and none counted the new receipt.
    for (const n of names) await ship(3, n, 5);
    const again = await all(1, 'PurchaseReceipt');
    await cancelAsBefore(gone);
    await receive(4, names[0], 5, 8);
    await ship(5, names[0], 5);
    const e = await cancel(again).then(
      () => null,
      (x: Error) => x
    );
    const message = e?.message ?? 'it was cancelled';
    t.notOk(e instanceof LaterDocumentsError, message);
    t.ok(message.endsWith(NO_STEPS), message);
    t.end();
  });

  test(`${method}: nothing counted it and too few are left: who is short goes first`, async (t) => {
    await goods('Wick');
    const first = await receive(1, 'Wick', 10, 10);
    const sold = await ship(2, 'Wick', 10);
    await cancelAsBefore(first);
    // Entered again after the sale was, so its cost didn't count it.
    const again = await receive(1, 'Wick', 10, 10);
    // Before, only that it would be short was said. "Found no steps" may be
    // said only where they were looked for, and this one works.
    const e = await refusal(again);
    t.deepEqual(named(e.cancelFirst), [sold.name], e.message);
    for (const d of [sold, again]) await cancel(d);
    // The same with an invoice: looked for, and none found.
    const once = await receive(3, 'Wick', 10, 10);
    const billed = await ship(4, 'Wick', 10);
    await cancelAsBefore(once);
    const last = await receive(3, 'Wick', 10, 10);
    await bill(billed);
    const none = (await tooFew(last)).message;
    t.ok(none.includes(`would leave Shipment ${billed.name} `), none);
    t.ok(none.endsWith(NO_STEPS), none);
    t.end();
  });

  test(`${method}: made again when any of what it came through can be`, async (t) => {
    await goods('Cane');
    const go = (on: number) =>
      move(MaterialTransfer, on, [
        { item: 'Cane', quantity: 20, from: A, to: B },
      ]);
    const first = await receive(1, 'Cane', 100, 10);
    const one = await go(2);
    const billed = await ship(3, 'Cane', 10, B);
    await bill(billed);
    const two = await go(4);
    const both = await ship(5, 'Cane', 30, B);
    const { cancelFirst, keeps } = await costsOfCancel(await fresh(first));
    t.deepEqual(named(cancelFirst), [both.name, two.name]);
    t.deepEqual(
      keeps.map((k) => [k.referenceName, k.why]),
      [
        [one.name, 'USED_BY'],
        [billed.name, 'INVOICED'],
      ]
    );
    t.end();
  });

  test(`${method}: its value went into other goods: who took those counted it`, async (t) => {
    // The sale cost 100.00 before its receipt was entered again at 7.90: the
    // 21.00 between them came off the other goods.
    await goods('Hemp', 'Flax', 'Jute');
    const wrong = await receive(1, 'Hemp', 10, 10);
    await receive(2, 'Hemp', 10, 8);
    await ship(3, 'Hemp', 10);
    await cancelAsBefore(wrong);
    const again = await receive(1, 'Hemp', 10, 7.9);
    const next = await ship(5, 'Hemp', 4);
    const counted = async (doc: Any) =>
      (await costsOfCancel(await fresh(doc))).cancelFirst.map((d) => [
        d.referenceName,
        d.cost.float,
      ]);
    if (fifo) t.deepEqual(await counted(again), [[next.name, 23.6]]);
    else t.equal((await counted(again))[0][0], next.name);

    // With no goods left, what is over waits for the next ones.
    const cheap = await receive(1, 'Flax', 10, 8);
    await ship(3, 'Flax', 10);
    await cancelAsBefore(cheap);
    const dear = await receive(1, 'Flax', 10, 10);
    await receive(4, 'Flax', 10, 8);
    const last = await ship(5, 'Flax', 10);
    t.deepEqual(await counted(dear), [[last.name, 100]], '80.00 and 20.00');

    // A sale that cost more than its goods were worth took the value of what
    // was there: 10.00 of it is still owed by the goods after.
    if (!fifo) return t.end();
    const high = await receive(1, 'Jute', 5, 10);
    await ship(3, 'Jute', 5);
    await cancelAsBefore(high);
    await receive(1, 'Jute', 5, 2);
    const small = await receive(2, 'Jute', 5, 6);
    await receive(4, 'Jute', 10, 8);
    const nothing = await ship(5, 'Jute', 5);
    const owed = await ship(6, 'Jute', 4);
    t.deepEqual(await counted(small), [
      [owed.name, 28],
      [nothing.name, 0],
    ]);
    t.end();
  });

  test(`${method}: an invoiced sale stays: the cancel goes ahead, and later sales even it out`, async (t) => {
    await goods('Coping');
    const first = await receive(1, 'Coping', 100, 10);
    await receive(3, 'Coping', 100, 8);
    const sold = await ship(5, 'Coping', 40);
    const invoice = await bill(sold);
    const { cancelFirst, keeps } = await costsOfCancel(await fresh(first));
    t.deepEqual(cancelFirst, []);
    t.deepEqual(
      keeps.map((k) => [
        k.referenceName,
        k.cost.float,
        k.why,
        k.why === 'INVOICED' && k.invoices,
      ]),
      [[sold.name, fifo ? 400 : 360, 'INVOICED', [invoice]]]
    );
    await cancel(first);
    await receive(1, 'Coping', 100, 7.9);
    await ship(6, 'Coping', 60);
    await ship(7, 'Coping', 100);
    t.deepEqual(
      await figures('Coping'),
      [0, 1590],
      'all sold: what was paid, and nothing is left on stock'
    );
    t.end();
  });

  test(`${method}: put right at once: all of it out, and back in at its prices`, async (t) => {
    await goods('Lintel');
    const cogs = fyo.singles.InventorySettings!.costOfGoodsSold as string;
    const first = await receive(1, 'Lintel', 100, 10);
    await receive(3, 'Lintel', 100, 8);
    await bill(await ship(5, 'Lintel', 40));
    await cancel(first);
    await receive(1, 'Lintel', 100, 7.9);
    const adjust = async (type: MovementTypeEnum, lines: Any[]) => {
      const doc = (await getStockMovement(type, day(9), lines, fyo)) as Any;
      for (const row of doc.items) await row.set('account', cogs);
      return post(doc);
    };
    const line = { item: 'Lintel', rate: 10 };
    const out = await adjust(MaterialIssue, [
      { ...line, quantity: 160, from: A },
    ]);
    // First in, first out: 60 of the first and 100 of the second. Average:
    // all at (790 + 800) / 200.
    const into = await adjust(
      MaterialReceipt,
      fifo
        ? [
            { ...line, quantity: 60, to: A, rate: 7.9 },
            { ...line, quantity: 100, to: A, rate: 8 },
          ]
        : [{ ...line, quantity: 160, to: A, rate: 7.95 }]
    );
    const entries = await valuedEntries(fyo, '9999-12-31', ['Lintel']);
    const own = (d: Any) =>
      entries
        .filter((e) => e.referenceName === d.name)
        .reduce((a, e) => a + e.value.float, 0);
    const [stock, sold] = await figures('Lintel');
    t.deepEqual(
      [stock, Number((sold - own(out) - own(into)).toFixed(2))],
      fifo ? [1274, 316] : [1272, 318],
      'the stock, and the cost of sales with both movements'
    );
    t.end();
  });

  test(`${method}: a returned sale stays, and so does who bought its goods again`, async (t) => {
    await goods('Tiles');
    const first = await receive(1, 'Tiles', 100, 10);
    const sold = await ship(2, 'Tiles', 100);
    await back(sold, 3, 50);
    await receive(4, 'Tiles', 100, 8);
    const again = await ship(5, 'Tiles', 120);
    const { cancelFirst, keeps } = await costsOfCancel(await fresh(first));
    t.deepEqual(cancelFirst, []);
    t.deepEqual(
      keeps.map((k) => [k.referenceName, k.why]),
      [
        [sold.name, 'RETURNED'],
        [again.name, 'CAME_THROUGH'],
      ]
    );
    t.end();
  });

  test(`${method}: a transfer whose goods were invoiced stays; the others go first`, async (t) => {
    await goods('Slate');
    const first = await receive(1, 'Slate', 100, 10);
    await receive(3, 'Slate', 100, 8);
    const moved = await move(MaterialTransfer, 4, [
      { item: 'Slate', quantity: 40, from: A, to: B },
    ]);
    const invoiced = await ship(5, 'Slate', 10, B);
    const invoice = await bill(invoiced);
    const alsoThere = await ship(6, 'Slate', 10, B);
    const direct = await ship(7, 'Slate', 30);
    const e = await refusal(first);
    t.deepEqual(named(e.cancelFirst), [direct.name], e.message);
    t.deepEqual(
      e.keeps.map((k) => [k.referenceName, (k as Any).why]),
      [
        [moved.name, 'USED_BY'],
        [invoiced.name, 'INVOICED'],
        [alsoThere.name, 'CAME_THROUGH'],
      ]
    );
    // The transfer wasn't asked: it isn't said to stay.
    t.ok(
      e.message.endsWith(
        `3 more keep their cost in any case: goods of StockMovement ${moved.name} went on into Shipment ${invoiced.name}, which stays, Shipment ${invoiced.name} was invoiced (${invoice}), Shipment ${alsoThere.name}.`
      ),
      e.message
    );
    await cancel(direct);
    await cancel(first);
    t.end();
  });

  test(`${method}: goods that went out: it cancels, and names later sales that would cost something else`, async (t) => {
    const sold = (all: Any) =>
      all.keeps.map((k: Any) => [k.referenceName, k.cost.float, k.why]);
    const went = 'GOODS_WENT_OUT';
    for (const [name, take] of [
      ['Sand', (n: string) => ship(2, n, 70)],
      [
        'Lime',
        (n: string) =>
          move(MaterialIssue, 2, [{ item: n, quantity: 70, from: A }]),
      ],
    ] as const) {
      await goods(name);
      await receive(1, name, 100, 10);
      const first = await take(name);
      await receive(3, name, 100, 8);
      const later = await ship(5, name, 80);
      const found = await costsOfCancel(await fresh(first));
      t.deepEqual(found.cancelFirst, [], 'nothing to do first');
      t.deepEqual(sold(found), [[later.name, fifo ? 700 : 676.92, went]], name);
      const keeps = await assertCancelCosts(await fresh(first));
      t.deepEqual(sold({ keeps }), sold(found), 'the cancel says it too');
      await cancel(first);
    }

    await goods('Clay', 'Chalk');
    const bought = await receive(1, 'Clay', 100, 10);
    await receive(2, 'Clay', 100, 8);
    const returned = await back(bought, 3, 50);
    const later = await ship(5, 'Clay', 80);
    const found = await costsOfCancel(await fresh(returned));
    t.deepEqual(
      [found.cancelFirst, sold(found)],
      [[], [[later.name, fifo ? 740 : 693.33, went]]],
      'a return to the supplier'
    );
    await cancel(returned);

    // Everyday work: goods at one price, a mistaken shipment. Its cost was
    // rounded, 23.345 to 23.35: that isn't a difference between the two.
    await receive(1, 'Chalk', 30, 3.335);
    const mistaken = await ship(2, 'Chalk', 7);
    await receive(3, 'Chalk', 30, 3.335);
    await ship(4, 'Chalk', 1);
    t.deepEqual(
      await costsOfCancel(await fresh(mistaken)),
      { cancelFirst: [], keeps: [] },
      'at one price nobody is named'
    );
    t.end();
  });

  test(`${method}: a shop with 20,000 later sales is answered in seconds`, async (t) => {
    await goods('Tea');
    const SALES = 20000;
    const start = Date.UTC(2026, 3, 1, 12);
    const stamp = (n: number) => ({
      created: new Date(start + n * 60_000),
      createdBy: 'test',
      modified: new Date(start + n * 60_000),
      modifiedBy: 'test',
    });
    let n = 0;
    const entry = async (q: number, type: string, name: string, lot = '') =>
      fyo.db.insert(StockLedgerEntry, {
        name: `TEA-${++n}`,
        date: new Date(start + n * 60_000),
        item: 'Tea',
        location: A,
        quantity: q,
        rate: fyo.pesa(10),
        value: fyo.pesa(q * 10),
        referenceType: type,
        referenceName: name,
        ...(lot
          ? { lots: JSON.stringify([{ source: lot, quantity: -q }]) }
          : {}),
        ...stamp(n),
      });
    await fyo.db.insert(ModelNameEnum.TillSession, {
      name: 'TILL-281',
      cashier: 'cashier-1',
      status: 'open',
      cashAccount: 'Cash',
      openedAt: day(3),
      ...stamp(0),
    });
    const first = (await getStockTransfer(
      PurchaseReceipt,
      PARTY,
      new Date(start),
      [{ item: 'Tea', location: A, quantity: SALES + 100, rate: 10 }],
      fyo
    )) as Any;
    await first.sync();
    await entry(SALES + 100, PurchaseReceipt, first.name);
    await entry(SALES, PurchaseReceipt, 'TEA-OTHER');
    for (let i = 0; i < SALES; i++) {
      await fyo.db.insert(Shipment, {
        name: `TEA-SHPM-${i}`,
        numberSeries: 'SHPM-',
        party: PARTY,
        date: new Date(start),
        submitted: true,
        cancelled: false,
        // Every other one can be cancelled and made again.
        ...(i % 2 ? { tillSession: 'TILL-281' } : {}),
        ...stamp(i),
      });
      await entry(
        -1,
        Shipment,
        `TEA-SHPM-${i}`,
        `${PurchaseReceipt}:${first.name}`
      );
    }
    const at = Date.now();
    const { cancelFirst, keeps } = await costsOfCancel(first);
    const took = Date.now() - at;
    t.deepEqual(
      [cancelFirst.length, keeps.length, keeps.at(-1)?.why],
      [SALES / 2, SALES / 2, 'TILL_SALE']
    );
    t.ok(took < 15_000, `${took} ms`);
    // All of the cancel's questions: too many to name.
    const from = Date.now();
    const e = await assertCancelCosts(first).then(
      () => null,
      (x: Error) => x
    );
    const all = Date.now() - from;
    t.ok(e?.message.endsWith(TOO_MANY_STEPS), e?.message.slice(0, 300));
    t.ok(all < 30_000, `${all} ms`);
    // Made up in the stock ledger alone.
    await fyo.db.deleteAll(StockLedgerEntry, { item: 'Tea' });
    const made = [...Array(SALES).keys()].map((i) => `TEA-SHPM-${i}`);
    await deleteMadeUp(made);
    t.end();
  });

  test(`${method}: 3,000 sales short of goods are found in one go`, async (t) => {
    await goods('Rice');
    const SALES = 3000;
    const start = Date.UTC(2026, 3, 1, 12);
    const DAY = 86_400_000;
    const entry = async (
      of: { on: number; made: number; quantity: number },
      type: string,
      name: string,
      lot = ''
    ) => {
      const stamp = {
        created: new Date(of.made),
        createdBy: 'test',
        modified: new Date(of.made),
        modifiedBy: 'test',
      };
      if (type === Shipment)
        await fyo.db.insert(Shipment, {
          name,
          numberSeries: 'SHPM-',
          party: PARTY,
          date: new Date(of.on),
          submitted: true,
          cancelled: false,
          ...stamp,
        });
      await fyo.db.insert(StockLedgerEntry, {
        name: `RICE-${name}`,
        date: new Date(of.on),
        item: 'Rice',
        location: A,
        quantity: of.quantity,
        rate: fyo.pesa(10),
        value: fyo.pesa(of.quantity * 10),
        referenceType: type,
        referenceName: name,
        ...(lot
          ? { lots: JSON.stringify([{ source: lot, quantity: -of.quantity }]) }
          : {}),
        ...stamp,
      });
    };
    const names = [...Array(SALES + 1).keys()].map((i) => `RICE-SHPM-${i}`);
    // Posted before the receipt, from one that is gone; the last counted it.
    for (let i = 0; i < SALES; i++)
      await entry(
        { on: start + DAY, made: start + i * 1000, quantity: -1 },
        Shipment,
        names[i],
        `${PurchaseReceipt}:GONE`
      );
    const first = (await getStockTransfer(
      PurchaseReceipt,
      PARTY,
      new Date(start),
      [{ item: 'Rice', location: A, quantity: SALES + 10, rate: 10 }],
      fyo
    )) as Any;
    await first.sync();
    const made = start + 5 * DAY;
    await entry(
      { on: start, made, quantity: SALES + 10 },
      PurchaseReceipt,
      first.name
    );
    await entry(
      { on: start + 3 * DAY, made: made + 1000, quantity: -1 },
      Shipment,
      names[SALES],
      `${PurchaseReceipt}:${first.name}`
    );
    const from = Date.now();
    const e = await assertCancelCosts(first).then(
      () => null,
      (x: Error) => x
    );
    const took = Date.now() - from;
    t.ok(e?.message.endsWith(TOO_MANY_STEPS), e?.message.slice(0, 300));
    t.ok(took < 10_000, `${took} ms`);
    // Made up in the stock ledger alone.
    await fyo.db.deleteAll(StockLedgerEntry, { item: 'Rice' });
    await deleteMadeUp(names);
    t.end();
  });

  closeTestFyo(fyo, `${__filename} ${method}`);
}
