/**
 * Issue 287 part 2 (task wo1): goods of a company that can't deduct input
 * VAT. The VAT is part of their cost, whether the receipt or the bill came
 * first, and "goods received not yet invoiced" (3389) clears.
 *
 * Worked out here by hand: 10 units at 100,000 with 10% VAT cost 110,000
 * each, 1,100,000 in all. Under FIFO and moving average; the stock's value is
 * tied to its account after every step.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  noteBackParts,
  receiptBilling,
  splitNote,
} from 'models/inventory/receiptBilling';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { withReturnReason } from 'tests/helpers';
import { Any, Company, group, make, closeAll } from './vatCompany287';

const day = (d: string) => new Date(`${d}T00:00:00`);
const VAT = 'VAT-10-IN';
const METHODS = ['FIFO', 'MovingAverage'] as const;

/** A group 2 company whose documents post as they are submitted. */
async function goods(method: typeof METHODS[number]) {
  const c: Company = await make('micro', group(2), false);
  const { fyo } = c;
  const set = async (schemaName: string, value: DocValueMap) =>
    (await fyo.doc.getDoc(schemaName)).setAndSync(value);
  await set('InventorySettings', { valuationMethod: method });
  await set('AccountingSettings', {
    enableDiscounting: true,
    discountAccount: c.acc('711'),
  });
  let n = 0;
  const item = async (rate = 100000) => {
    const name = `Hàng ${++n}`;
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate,
        for: 'Both',
        trackItem: true,
        incomeAccount: c.acc('5111'),
      })
      .sync();
    return name;
  };
  const post = async (schemaName: string, head: Any, rows: Any[]) => {
    const doc = fyo.doc.getNewDoc(schemaName, head);
    for (const r of rows) await doc.append('items', r);
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const { location } = c;
  const receive = (
    lines: { item: string; quantity: number; rate: number }[],
    date: string
  ) =>
    post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(date) },
      lines.map((l) => ({ location, ...l }))
    );
  await fyo.doc.getNewDoc('Location', { name: 'Kho 2' }).sync();
  const ship = (
    name: string,
    date: string,
    quantity: number,
    from: string = location
  ) =>
    post('Shipment', { party: 'KH', date: day(date) }, [
      { item: name, location: from, quantity, rate: 150000 },
    ]);
  const move = (name: string, date: string, quantity: number) =>
    post(
      'StockMovement',
      { movementType: 'MaterialTransfer', date: day(date) },
      [
        {
          item: name,
          fromLocation: location,
          toLocation: 'Kho 2',
          quantity,
          rate: 100000,
        },
      ]
    );
  const issue = (
    name: string,
    date: string,
    quantity: number,
    from: string = location
  ) =>
    post('StockMovement', { movementType: 'MaterialIssue', date: day(date) }, [
      {
        item: name,
        fromLocation: from,
        quantity,
        rate: 100000,
        account: c.acc('6422'),
      },
    ]);
  /** The stock's value of an item at a location. */
  const worth = async (name: string, at: string = location) =>
    (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['value'],
        filters: { item: name, location: at },
      })) as Any[]
    ).reduce((a, e) => a + Number(e.value), 0);
  /** The bill made from a receipt; `lines` by item, the others dropped. */
  const billOf = async (
    receipt: Doc,
    date: string,
    lines: Record<string, DocValueMap>
  ) => {
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: receipt.name!,
      date,
    });
    const bill = (await fyo.doc.getDoc('PurchaseInvoice', d.name)) as Invoice;
    const rows = bill.items as Doc[];
    for (let i = rows.length - 1; i >= 0; i--)
      if (!lines[rows[i].item as string]) await bill.remove('items', i);
    for (const l of bill.items as Doc[])
      await l.setMultiple({ tax: VAT, ...lines[l.item as string] });
    await bill.sync();
    await bill.submit();
    return bill;
  };
  const sendBack = async (
    receipt: Doc,
    name: string,
    date: string,
    quantity: number,
    rate = 100000
  ) =>
    post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(date), returnAgainst: receipt.name },
      [{ item: name, location, quantity: -quantity, rate }]
    );
  const noteOf = async (
    bill: Invoice,
    date: string,
    quantities: Record<string, number>
  ) => {
    const note = withReturnReason((await bill.getReturnDoc()) as Invoice);
    await note.set('date', day(date));
    const rows = note.items as Doc[];
    for (let i = rows.length - 1; i >= 0; i--)
      if (!quantities[rows[i].item as string]) await note.remove('items', i);
    for (const l of note.items as Doc[])
      await l.set('quantity', -quantities[l.item as string]);
    await note.sync();
    await note.submit();
    return note;
  };
  const numbers = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as Any[]
    ).map((a) => [a.name, String(a.accountNumber ?? '')])
  );
  /** Account number → debit − credit, over the documents; zeros left out. */
  const gl = async (...docs: Doc[]) => {
    const out: Record<string, number> = {};
    for (const d of docs)
      for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: d.name!, reverted: false, reverts: null },
      })) as Any[]) {
        const k = numbers.get(r.account)!;
        out[k] = (out[k] ?? 0) + Number(r.debit) - Number(r.credit);
      }
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  };
  const tie = () => stockValueTie(fyo, '2026-12-31');
  const ties = async (t: test.Test, label: string) => {
    const x = await tie();
    t.ok(
      x.ties,
      `${label}: the stock (${x.stockValue.float}) ties to 1561 (${x.ledger.float})`
    );
  };
  return {
    ...c,
    item,
    post,
    receive,
    ship,
    move,
    issue,
    worth,
    billOf,
    sendBack,
    noteOf,
    gl,
    tie,
    ties,
  };
}
type Goods = Awaited<ReturnType<typeof goods>>;
const ONE = (item: string, quantity = 10, rate = 100000) => [
  { item, quantity, rate },
];

test('#287: a posted note, one line even, whose rule no longer fits', (t) => {
  // Line 1's VAT is just its discount, so it posted nothing; line 2 posted
  // the VAT of one unit. The state before the note has since changed.
  const lines = [
    { key: 'a', units: 2, perUnit: 0, even: true },
    { key: 'b', units: 3, perUnit: 100 },
  ];
  t.deepEqual(
    splitNote(lines, { stock: new Map(), sales: 100 }, (key) =>
      key === 'a' ? 1 : 0
    ),
    [1, 1],
    'the even line by the rule, the other by what it posted'
  );
  t.end();
});

for (const method of METHODS) {
  let g: Goods;
  test(`${method}: set up`, async () => {
    g = await goods(method);
  });

  test(`${method}: the receipt first, at the price without VAT`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(
      await g.gl(bill),
      { 1561: 100000, 3389: 1000000, 331: -1100000 },
      'all in stock: their VAT goes on them'
    );
    await g.ties(t, 'after the bill');
    const out = await g.ship(a, '2026-08-06', 4);
    t.equal((await g.gl(out))['632'], 440000, '4 leave at 110,000');
    t.deepEqual(await g.gl(r, bill, out), {
      1561: 660000,
      331: -1100000,
      632: 440000,
    });
    await g.ties(t, 'after the sale');
  });

  test(`${method}: some sold before the bill`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const first = await g.ship(a, '2026-08-02', 4);
    t.equal((await g.gl(first))['632'], 400000);
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(
      await g.gl(bill),
      { 1561: 60000, 632: 40000, 3389: 1000000, 331: -1100000 },
      '6 in stock, 4 sold'
    );
    await g.ties(t, 'after the bill');
    const rest = await g.ship(a, '2026-08-06', 6);
    t.deepEqual(
      await g.gl(r, first, bill, rest),
      { 632: 1100000, 331: -1100000 },
      'all sold: what was paid is the cost, and nothing is left'
    );
  });

  test(`${method}: the receipt had the VAT in its price, or another price`, async (t) => {
    const a = await g.item();
    const withVat = await g.receive(ONE(a, 10, 110000), '2026-08-01');
    const bill = await g.billOf(withVat, '2026-08-05', {
      [a]: { rate: g.fyo.pesa(100000) },
    });
    t.deepEqual(
      await g.gl(bill),
      { 3389: 1100000, 331: -1100000 },
      'not a second time'
    );
    const b = await g.item();
    const other = await g.receive(ONE(b, 10, 90000), '2026-08-01');
    const dearer = await g.billOf(other, '2026-08-05', {
      [b]: { rate: g.fyo.pesa(100000) },
    });
    t.deepEqual(await g.gl(dearer), { 3389: 1100000, 331: -1100000 });
    t.equal(
      (await g.gl(other, dearer))['3389'],
      200000,
      'another price: all of the difference stays on 3389'
    );
    await g.ties(t, 'both');
  });

  test(`${method}: the bill first`, async (t) => {
    const a = await g.item();
    const bill = (await g.post(
      'PurchaseInvoice',
      { party: 'NCC', account: g.acc('331'), date: day('2026-08-01') },
      [
        {
          item: a,
          account: g.acc('3389'),
          quantity: 10,
          rate: 100000,
          tax: VAT,
          itemDiscountPercent: 10,
        },
      ]
    )) as Invoice;
    // 1,000,000 less 100,000, and 90,000 of VAT.
    t.deepEqual(await g.gl(bill), { 3389: 990000, 331: -990000 });
    const r = (await bill.getStockTransfer())!;
    await r.set('items', r.items as Any);
    for (const l of r.items as Doc[]) await l.set('location', g.location);
    await r.sync();
    await r.submit();
    t.deepEqual(
      await g.gl(bill, r),
      { 1561: 990000, 331: -990000 },
      'the goods come in at what the bill posted'
    );
    t.equal((r.grandTotal as Any).float, 990000, 'and the receipt’s total');
    await g.ties(t, 'after the receipt');
  });

  test(`${method}: with a discount in the same bill`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-05', {
      [a]: { itemDiscountPercent: 10 },
    });
    t.deepEqual(
      await g.gl(bill),
      { 1561: -10000, 3389: 1000000, 331: -990000 },
      '100,000 off and 90,000 of VAT on: one row of 10,000'
    );
    const entries = (await g.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['value', 'quantity'],
      filters: { referenceName: bill.name! },
    })) as Any[];
    t.deepEqual(
      entries.map((e) => [Number(e.quantity), Number(e.value)]),
      [[0, -10000]]
    );
    await g.ties(t, 'after the bill');
  });

  test(`${method}: cancelled, as if never billed (pin d)`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const out = await g.ship(a, '2026-08-02', 4);
    const before = await g.gl(r, out);
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    await bill.cancel();
    t.deepEqual(await g.gl(r, out, bill), before);
    t.equal(
      (
        (await g.fyo.db.getAllRaw('StockLedgerEntry', {
          fields: ['name'],
          filters: { referenceName: bill.name! },
        })) as Any[]
      ).length,
      0,
      'its stock entries are gone, and no new ones are there'
    );
    await g.ties(t, 'after the cancel');
    const again = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(await g.gl(r, out, again), {
      1561: 660000,
      632: 440000,
      331: -1100000,
    });
  });

  test(`${method}: goods and money back: 2 billed units, then their note`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    const back = await g.sendBack(r, a, '2026-08-06', 2);
    t.deepEqual(await g.gl(back), { 3389: 220000, 1561: -220000 });
    const note = await g.noteOf(bill, '2026-08-07', { [a]: 2 });
    t.deepEqual(await g.gl(note), { 331: 220000, 3389: -220000 });
    t.deepEqual(await g.gl(r, bill, back, note), {
      1561: 880000,
      331: -880000,
    });
    await g.ties(t, 'after the note');
  });

  test(`${method}: the note alone takes the VAT off the goods again`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    const note = await g.noteOf(bill, '2026-08-07', { [a]: 2 });
    t.deepEqual(
      await g.gl(note),
      { 331: 220000, 3389: -200000, 1561: -20000 },
      '2 are received and not billed again, at the receipt’s price'
    );
    await g.ties(t, 'after the note');
    const s = await g.item();
    const rs = await g.receive(ONE(s), '2026-08-01');
    const bs = await g.billOf(rs, '2026-08-05', { [s]: {} });
    await g.ship(s, '2026-08-06', 10);
    t.deepEqual(
      await g.gl(await g.noteOf(bs, '2026-08-07', { [s]: 2 })),
      { 331: 220000, 3389: -200000, 632: -20000 },
      'all sold: off the cost of sales'
    );
    await g.ties(t, 'after the second');
  });

  test(`${method}: 2 sent back before the bill, which has all 10`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const back = await g.sendBack(r, a, '2026-08-02', 2);
    const bill = await g.billOf(r, '2026-08-05', { [a]: { quantity: 10 } });
    t.deepEqual(
      await g.gl(bill),
      { 1561: 80000, 3389: 1020000, 331: -1100000 },
      'the VAT of the 2 that are gone waits on 3389'
    );
    const note = await g.noteOf(bill, '2026-08-06', { [a]: 2 });
    t.deepEqual(await g.gl(r, back, bill, note), {
      1561: 880000,
      331: -880000,
    });
    await g.ties(t, 'after the note');
  });

  test(`${method}: a customer's return comes back with its VAT`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const out = await g.ship(a, '2026-08-02', 4);
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    const back = await g.post(
      'Shipment',
      { party: 'KH', date: day('2026-08-06'), returnAgainst: out.name },
      [{ item: a, location: g.location, quantity: -1, rate: 150000 }]
    );
    t.deepEqual(await g.gl(back), { 1561: 110000, 632: -110000 });
    t.deepEqual(await g.gl(r, out, bill, back), {
      1561: 770000,
      632: 330000,
      331: -1100000,
    });
    await g.ties(t, 'after the return');
  });

  test(`${method}: the VAT is just what the discount takes off (pin b)`, async (t) => {
    // 110,000 less 10,000 is 100,000, and its VAT is 10,000.
    const a = await g.item(110000);
    const r = await g.receive(ONE(a, 10, 110000), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-05', {
      [a]: {
        quantity: 6,
        setItemDiscountAmount: true,
        itemDiscountAmount: g.fyo.pesa(10000),
      },
    });
    t.deepEqual(await g.gl(bill), { 3389: 660000, 331: -660000 });
    t.deepEqual(
      (await receiptDiscountParts(bill)).map((p) => [p.units, p.left]),
      [[6, 6]],
      'and it still reads that its 6 were in stock'
    );
    const state = async () => {
      const s = (await receiptBilling(g.fyo, r.name!, '2026-12-31')).get(
        `${a}\u0000`
      )!;
      return [s.unbilled, s.atNet];
    };
    const docs: Doc[] = [r, bill];
    docs.push(await g.sendBack(r, a, '2026-08-06', 5, 110000));
    t.deepEqual(await state(), [0, 1], '4 not billed go back first, then 1');
    docs.push(await g.noteOf(bill, '2026-08-07', { [a]: 3 }));
    t.deepEqual(await state(), [2, 0], '1 of the 3 was back; 2 to bill again');
    docs.push(await g.sendBack(r, a, '2026-08-08', 3, 110000));
    t.deepEqual(await state(), [0, 1]);
    docs.push(await g.noteOf(bill, '2026-08-09', { [a]: 1 }));
    t.deepEqual(await state(), [0, 0]);
    t.deepEqual(await g.gl(...docs), { 1561: 220000, 331: -220000 });
    await g.ties(t, 'at the end');

    // All sold: the note posts nothing to say which units it was for.
    const b = await g.item(110000);
    const rb = await g.receive(ONE(b, 10, 110000), '2026-08-01');
    const second = await g.billOf(rb, '2026-08-05', {
      [b]: {
        quantity: 6,
        setItemDiscountAmount: true,
        itemDiscountAmount: g.fyo.pesa(10000),
      },
    });
    await g.ship(b, '2026-08-06', 10);
    await g.noteOf(second, '2026-08-07', { [b]: 2 });
    const s = (await receiptBilling(g.fyo, rb.name!, '2026-12-31')).get(
      `${b}\u0000`
    )!;
    t.deepEqual([s.unbilled, s.atNet], [6, 0], '4 not billed, and the 2');
  });

  test(`${method}: moved, issued and sold before the bill: the VAT goes after them`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const moved = await g.move(a, '2026-08-02', 3);
    const issued = await g.issue(a, '2026-08-02', 2);
    const sold = await g.ship(a, '2026-08-02', 1);
    const before = [await g.worth(a), await g.worth(a, 'Kho 2')];
    t.deepEqual(before, [400000, 300000]);
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(
      await g.gl(bill),
      { 1561: 70000, 6422: 20000, 632: 10000, 3389: 1000000, 331: -1100000 },
      '4 here and 3 there, 2 issued, 1 sold'
    );
    t.deepEqual(
      [await g.worth(a), await g.worth(a, 'Kho 2')],
      [440000, 330000]
    );
    t.deepEqual(
      (await receiptDiscountParts(bill)).map((p) => [
        p.location === g.location,
        p.units,
        p.left,
        -p.inStock.float,
        Math.abs(p.sold.float),
        (p.issued ?? []).map((x) => -x.amount.float),
      ]),
      [
        [true, 7, 4, 40000, 30000, [20000]],
        [false, 3, 3, 30000, 0, []],
      ],
      'read back as it posted'
    );
    await g.ties(t, 'after the bill');

    for (const doc of [moved, issued, sold]) {
      try {
        await doc.cancel();
        t.fail(`${doc.name} was cancelled under the bill`);
      } catch (e) {
        t.ok(
          String(e).includes(`Cancel ${bill.name} first, then ${doc.name}`),
          String(e)
        );
      }
    }
    const note = await g.noteOf(bill, '2026-08-06', { [a]: 10 });
    t.deepEqual(
      await g.gl(note),
      { 1561: -70000, 6422: -20000, 632: -10000, 3389: -1000000, 331: 1100000 },
      'a note for all of it undoes just that'
    );
    const state = (await receiptBilling(g.fyo, r.name!, '2026-12-31')).get(
      `${a}\u0000`
    )!;
    t.deepEqual([state.unbilled, state.atNet], [10, 0], 'and reads as all 10');
    t.deepEqual([await g.worth(a), await g.worth(a, 'Kho 2')], before);
    await g.ties(t, 'after the note');
    try {
      await moved.cancel();
      t.fail('cancelled under the note');
    } catch (e) {
      t.ok(
        String(e).includes(`Cancel ${note.name}, ${bill.name} first`),
        String(e)
      );
    }
    try {
      await bill.cancel();
      t.fail('the bill was cancelled under its note');
    } catch (e) {
      t.ok(String(e).includes(note.name!), String(e));
    }
    await note.cancel();
    await (await g.doc('PurchaseInvoice', bill.name!)).cancel();
    for (const doc of [sold, issued, moved]) await doc.cancel();
    t.deepEqual(
      [await g.worth(a), await g.worth(a, 'Kho 2')],
      [1000000, 0],
      'with the bill cancelled, each cancels as with no bill'
    );
    await g.ties(t, 'at the end');
  });

  test(`${method}: moved, then sold or issued there; back from a customer`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    await g.move(a, '2026-08-02', 10);
    const out = await g.ship(a, '2026-08-03', 4, 'Kho 2');
    await g.issue(a, '2026-08-03', 1, 'Kho 2');
    const back = await g.post(
      'Shipment',
      { party: 'KH', date: day('2026-08-04'), returnAgainst: out.name },
      [{ item: a, location: 'Kho 2', quantity: -1, rate: 150000 }]
    );
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(
      await g.gl(bill),
      { 1561: 60000, 6422: 10000, 632: 30000, 3389: 1000000, 331: -1100000 },
      '6 there, 1 issued, 3 sold'
    );
    t.equal(await g.worth(a, 'Kho 2'), 660000);
    await g.ties(t, 'after the bill');
    try {
      await back.cancel();
      t.fail('the customer’s return was cancelled under the bill');
    } catch (e) {
      t.ok(String(e).includes(`Cancel ${bill.name} first`), String(e));
    }
  });

  test(`${method}: used in production before the bill`, async (t) => {
    const a = await g.item();
    const product = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    await g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: day('2026-08-02') },
      [
        { item: a, fromLocation: g.location, quantity: 4, rate: 100000 },
        { item: product, toLocation: g.location, quantity: 1, rate: 400000 },
      ]
    );
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(await g.gl(bill), {
      1561: 60000,
      632: 40000,
      3389: 1000000,
      331: -1100000,
    });
    await g.ties(t, 'after the bill');
  });

  test(`${method}: a moved lot with other goods in it (core-dev S3-1)`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a, 60), '2026-08-01');
    await g.receive(ONE(a, 40), '2026-08-01');
    await g.move(a, '2026-08-02', 100);
    const out = await g.ship(a, '2026-08-03', 50, 'Kho 2');
    const bill = await g.billOf(r, '2026-08-05', { [a]: {} });
    t.deepEqual(
      await g.gl(bill),
      { 1561: 100000, 632: 500000, 3389: 6000000, 331: -6600000 },
      'the receipt’s units count as leaving first: 50 of its 60 are sold'
    );
    const back = await g.post(
      'Shipment',
      { party: 'KH', date: day('2026-08-06'), returnAgainst: out.name },
      [{ item: a, location: 'Kho 2', quantity: -10, rate: 150000 }]
    );
    t.equal(
      (await g.gl(back))['632'],
      -1100000,
      'and come back with their VAT'
    );
    const rest = await g.ship(a, '2026-08-07', 60, 'Kho 2');
    t.equal((await g.gl(rest))['632'], 6200000, 'the rest takes what is left');
    t.equal(await g.worth(a, 'Kho 2'), 0);
    await g.ties(t, 'at the end');
  });

  test(`${method}: two bills on one receipt, a discount without VAT, then VAT (pin a)`, async (t) => {
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const one = await g.billOf(r, '2026-08-05', {
      [a]: { quantity: 5, itemDiscountPercent: 10, tax: null },
    });
    t.deepEqual(await g.gl(one), {
      1561: -50000,
      3389: 500000,
      331: -450000,
    });
    // The tools draft one bill per receipt; the books may hold two.
    const two = (await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        account: g.acc('331'),
        date: day('2026-08-06'),
        backReference: r.name,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          quantity: 5,
          rate: 100000,
          tax: VAT,
        },
      ]
    )) as Invoice;
    t.deepEqual(await g.gl(two), {
      1561: 50000,
      3389: 500000,
      331: -550000,
    });
    await g.ties(t, 'after both');
    const back = await g.sendBack(r, a, '2026-08-07', 10);
    t.deepEqual(await g.gl(back), { 3389: 1000000, 1561: -1000000 });
    const n1 = await g.noteOf(one, '2026-08-08', { [a]: 5 });
    const n2 = await g.noteOf(two, '2026-08-09', { [a]: 5 });
    t.deepEqual(await g.gl(n1), { 331: 450000, 3389: -450000 }, 'at net');
    t.deepEqual(await g.gl(n2), { 331: 550000, 3389: -550000 }, 'at net');
    t.deepEqual(await g.gl(r, one, two, back, n1, n2), {}, 'nothing left');
    await g.ties(t, 'at the end');
  });

  test(`${method}: random orders of partial bills, returns, notes, moves, issues and sales of two goods`, async (t) => {
    // A seeded generator: the same orders on every run.
    const rng = (seed: number) => () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    // Per unit, what the bill takes off the receipt's rate (less than
    // nothing: the VAT it adds).
    const KINDS = [
      { rate: 100000, off: -10000, line: {} },
      { rate: 100000, off: 1000, line: { itemDiscountPercent: 10 } },
      {
        rate: 110000,
        off: 0,
        line: {
          setItemDiscountAmount: true,
          itemDiscountAmount: g.fyo.pesa(10000),
        },
      },
      {
        rate: 100000,
        off: 10000,
        line: { itemDiscountPercent: 10, tax: null },
      },
    ];
    for (let seed = 1; seed <= 24; seed++) {
      const r1 = rng(seed * 7919 + (method === 'FIFO' ? 0 : 1));
      const upTo = (n: number) => Math.floor(r1() * (n + 1));
      const kinds = [KINDS[seed % 4], KINDS[upTo(3)]];
      const items = [await g.item(kinds[0].rate), await g.item(kinds[1].rate)];
      const per = kinds.map(() => ({
        held: 10,
        away: 0,
        back: 0,
        billed: 0,
        noted: 0,
      }));
      const r = await g.receive(
        items.map((item, k) => ({ item, quantity: 10, rate: kinds[k].rate })),
        '2026-08-01'
      );
      const docs: Doc[] = [r];
      const reads: { doc: Invoice; first: string }[] = [];
      const readOf = async (doc: Invoice) =>
        JSON.stringify(
          doc.isReturn
            ? (await noteBackParts(doc)).map((p) => [
                p.index,
                p.rated,
                (p.issued ?? []).map((x) => x.amount.float),
              ])
            : (await receiptDiscountParts(doc)).map((p) => [
                p.index,
                p.left,
                p.inStock.float,
                p.sold.float,
                p.back.float,
                (p.issued ?? []).map((x) => x.amount.float),
              ])
        );
      let bill: Invoice | undefined;
      let date = 1;
      const next = () =>
        `2026-08-${String((date += upTo(2))).padStart(2, '0')}`;
      const some = (max: number[]) => {
        for (;;) {
          const qs = max.map(upTo);
          if (qs.some((q) => q > 0)) return qs;
        }
      };
      const byItem = <T>(qs: number[], of: (q: number, k: number) => T) =>
        Object.fromEntries(
          qs.flatMap((q, k) => (q ? [[items[k], of(q, k)]] : []))
        ) as Record<string, T>;
      const billAt = upTo(4);
      const steps: string[] = [];
      for (let step = 0; step < 9; step++) {
        const k = upTo(1);
        const p = per[k];
        const roll = r1();
        if (step === billAt) {
          const qs = some([10, 10]);
          bill = await g.billOf(
            r,
            next(),
            byItem(qs, (quantity, i) => ({
              quantity,
              ...kinds[i].line,
            }))
          );
          qs.forEach((q, i) => (per[i].billed = q));
          docs.push(bill);
          reads.push({ doc: bill, first: await readOf(bill) });
          steps.push(`bill ${qs.join('+')}`);
        } else if (roll < 0.4 && p.held) {
          const n = 1 + upTo(p.held - 1);
          const unbilled =
            (await receiptBilling(g.fyo, r.name!, '2026-12-31')).get(
              `${items[k]}\u0000`
            )?.unbilled ?? 0;
          try {
            docs.push(await g.sendBack(r, items[k], next(), n, kinds[k].rate));
          } catch (e) {
            // Moving average refuses a return worth more than the stock (a
            // rule from before this issue): only so, and by the right amount.
            const takes =
              kinds[k].rate * n - kinds[k].off * Math.max(0, n - unbilled);
            const [stated, worth] = [...String(e).matchAll(/₫ ([\d.]+)/g)].map(
              (m) => Number(m[1].replace(/\./g, ''))
            );
            if (
              method !== 'MovingAverage' ||
              stated !== takes ||
              worth >= takes
            )
              throw e;
            steps.push(`return ${n} of ${k} refused`);
            continue;
          }
          p.held -= n;
          p.back += n;
          steps.push(`return ${n} of ${k}`);
        } else if (roll < 0.7 && bill && per.some((q) => q.billed > q.noted)) {
          const qs = some(per.map((q) => q.billed - q.noted));
          const note = await g.noteOf(
            bill,
            next(),
            byItem(qs, (q) => q)
          );
          qs.forEach((q, i) => (per[i].noted += q));
          docs.push(note);
          reads.push({ doc: note, first: await readOf(note) });
          steps.push(`note ${qs.join('+')}`);
        } else if (roll < 0.78 && p.held) {
          const n = 1 + upTo(p.held - 1);
          docs.push(await g.move(items[k], next(), n));
          p.held -= n;
          p.away += n;
          steps.push(`move ${n} of ${k}`);
        } else if (roll < 0.86 && p.held) {
          const n = 1 + upTo(p.held - 1);
          docs.push(await g.issue(items[k], next(), n));
          p.held -= n;
          steps.push(`issue ${n} of ${k}`);
        } else if (roll < 0.92 && p.away) {
          const n = 1 + upTo(p.away - 1);
          docs.push(await g.ship(items[k], next(), n, 'Kho 2'));
          p.away -= n;
          steps.push(`sell ${n} of ${k} there`);
        } else if (p.held) {
          const n = 1 + upTo(p.held - 1);
          docs.push(await g.ship(items[k], next(), n));
          p.held -= n;
          steps.push(`sell ${n} of ${k}`);
        } else continue;
        // Received and not billed at the receipt's rate, less what the bill
        // changed on units back with the supplier and not yet on a note.
        const state = await receiptBilling(g.fyo, r.name!, '2026-12-31');
        let want = 0;
        let bounds = '';
        per.forEach((q, i) => {
          const waiting = state.get(`${items[i]}\u0000`)?.atNet ?? 0;
          const open = q.billed - q.noted;
          want -= kinds[i].rate * (10 - q.back - open) + kinds[i].off * waiting;
          if (
            waiting < Math.max(0, open - (10 - q.back)) ||
            waiting > Math.min(q.back, open)
          )
            bounds += ` ${i}: ${waiting} waiting`;
        });
        let changed = '';
        for (const x of reads) {
          const now = await readOf(x.doc);
          if (now !== x.first) changed += ` ${x.doc.name}: ${x.first} → ${now}`;
        }
        const got = (await g.gl(...docs))['3389'] ?? 0;
        const tie = await g.tie();
        if (got !== want || !tie.ties || bounds || changed) {
          t.fail(
            `seed ${seed} (off ${kinds
              .map((x) => x.off)
              .join(', ')}) after ${steps.join(
              ', '
            )}: 3389 ${got}, want ${want};${bounds}${changed} stock ${
              tie.stockValue.float
            }, 1561 ${tie.ledger.float}`
          );
          break;
        }
      }
      t.pass(`seed ${seed}: ${steps.join(', ')}`);
    }
  });
}

test('close', closeAll);
