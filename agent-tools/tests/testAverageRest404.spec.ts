/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 404: at average cost, goods sent back to a supplier leave the stock at
 * what the books have them at. The supplier's side goes by the receipt's
 * price, and the difference is a cost of the goods that are gone.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { STOCK_REST_NEED } from 'models/needVersion';
import test from 'tape';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { describeBatch, getBatch } from '../batches';
import { periodCloseCheck } from '../tools/periodClose';
import { Any, P, S, shop } from './averageRest404';
import { closeAll } from './vatCompany287';

/** First receipt, second, sold; what goes back, and to which of the two. */
const CASES: [string, number[], number, number, 1 | 2, Any][] = [
  ['the last 5, cheaper', [120, 100], 15, 5, 2, [0, 0, 500, 50]],
  ['the last 5, dearer', [120, 100], 15, 5, 1, [0, 0, 600, -50]],
  ['4 of 5, dearer', [120, 100], 15, 4, 1, [1, 100, 480, -30]],
  ['3 of 5, cheaper', [120, 100], 15, 3, 2, [2, 240, 300, 10]],
  ['8 of 10, dearer', [100, 200], 10, 8, 2, [2, 200, 1600, -300]],
  ['7 of 10, dearer', [100, 200], 10, 7, 2, [3, 300, 1400, -200]],
  ['within its prices', [100, 200], 10, 2, 2, [8, 1100, 400, 0]],
  ['nothing sold', [100, 120], 0, 10, 2, [10, 1000, 1200, 0]],
  ['one price', [100, 100], 15, 5, 2, [0, 0, 500, 0]],
];

for (const kind of ['tt133', 'household'])
  test(`the difference to the average, ${kind}`, async (t) => {
    const c = await shop('MovingAverage', kind);
    for (const [what, prices, sold, units, to, want] of CASES) {
      const item = await c.g.item();
      const receipts: string[] = [];
      for (const [i, price] of prices.entries())
        receipts.push(await c.came([[item, 10, price]], `2026-11-0${i + 1}`));
      if (sold) await c.came([[item, sold, 200]], '2026-11-05', S);
      const back = await c.send(receipts[to - 1], [[item, units]]);
      const [left, worth, credit, cost] = want;
      const its = await c.stock(item);
      t.deepEqual([its.units, its.value], [left, worth], `${what}: the stock`);
      t.deepEqual(
        await c.posted(back.name),
        {
          received: credit,
          stock: -credit - cost,
          ...(cost ? { cost } : {}),
        },
        `${what}: the ledger`
      );
      t.equal(its.rests.length, cost ? 1 : 0, `${what}: its own entry`);
      await back.cancel();
      const again = await c.stock(item);
      t.equal(again.rests.length, 0, `${what}: cancelled, no entry stays`);
      t.equal(again.units, 20 - sold, `${what}: all are back`);
      t.deepEqual(await c.posted(back.name), {}, `${what}: nor in the ledger`);
    }
    t.equal(await c.ties(), 0, 'stock ledger and stock account agree');
    t.end();
  });

test('two lines of the same goods count as one', async (t) => {
  const c = await shop();
  const item = await c.g.item();
  const lines: [string, number, number][] = [
    [item, 5, 120],
    [item, 5, 100],
  ];
  const receipt = await c.came(lines, '2026-11-01');
  const back = await c.send(receipt, lines);
  const its = await c.stock(item);
  t.deepEqual([its.units, its.value, its.rests.length], [0, 0, 0]);
  t.deepEqual(await c.posted(back.name), { received: 1100, stock: -1100 });
  t.end();
});

test('goods that were used, moved, or put into an asset', async (t) => {
  const c = await shop();
  const { g } = c;
  const backTo = (item: string, date: string, quantity: number) =>
    g.post(
      'StockMovement',
      { movementType: 'MaterialTransfer', date: new Date(`${date}T00:00:00`) },
      [
        {
          item,
          fromLocation: 'Kho 2',
          toLocation: g.location,
          quantity,
          rate: 100000,
        },
      ]
    );
  const two = async () => {
    const item = await g.item();
    const dear = await c.came([[item, 10, 120]], '2026-11-01');
    const cheap = await c.came([[item, 10, 100]], '2026-11-02');
    return { item, dear, cheap };
  };
  const used = await two();
  await g.issue(used.item, '2026-11-05', 15);
  const back = await c.send(used.cheap, [[used.item, 5]]);
  t.deepEqual(
    await c.posted(back.name),
    { received: 500, stock: -550, '6422': 50 },
    'only issued to one account: that one'
  );
  const both = await two();
  await g.issue(both.item, '2026-11-05', 10);
  await c.came([[both.item, 5, 200]], '2026-11-06', S);
  const sold = await c.send(both.dear, [[both.item, 5]]);
  t.deepEqual(
    await c.posted(sold.name),
    { received: 600, stock: -550, cost: -50 },
    'some sold: the cost of goods sold'
  );

  const moved = await two();
  await g.move(moved.item, '2026-11-05', 10);
  const no = await c.no(() => c.send(moved.dear, [[moved.item, 10]]));
  t.match(no, /shows more .* in Kho 2.* Check where the goods/s, 'the way on');
  t.notOk(/move it|move back/.test(no), 'no transfer is asked for');
  t.equal((await c.stock(moved.item)).units, 20, 'nothing was posted');
  await backTo(moved.item, '2026-11-06', 10);
  await c.send(moved.dear, [[moved.item, 10]]);
  await g.move(moved.item, '2026-11-11', 10);
  const there = await c.stock(moved.item, 'Kho 2');
  t.deepEqual([there.units, there.value], [10, 1000], 'the way on works');
  t.equal(
    (await c.stock(moved.item)).rests.length,
    0,
    'no cost without a sale'
  );

  const early = await two();
  await c.came([[early.item, 15, 200]], '2026-11-05', S);
  const more = await c.came([[early.item, 10, 300]], '2026-11-20');
  const late = await c.no(() => c.send(early.dear, [[early.item, 5]]));
  t.match(
    late,
    /through 2026-11-20\. .*is correct, keep that date/,
    'its date'
  );
  // The accountant's way, when they choose that day: it posts there.
  await c.send(early.dear, [[early.item, 5]], '2026-11-20');
  const now = await c.stock(early.item);
  t.deepEqual([now.units, now.value], [10, 2950], 'the way on works');
  t.ok(more);

  // A sale after its day took them at the average that it would change.
  const sale = await two();
  await c.came([[sale.item, 14, 200]], '2026-11-05', S);
  await c.came([[sale.item, 1, 200]], '2026-11-20', S);
  const before = await c.no(() => c.send(sale.dear, [[sale.item, 5]]));
  t.match(before, /less than nothing/, 'why');
  t.match(before, /keep that date\. Show your accountant/, 'its date stays');
  t.match(before, /a new one with the actual return date\.$/, 'if it is wrong');
  t.notOk(/or later/.test(late + before), 'no other date is advised');
  await c.send(sale.dear, [[sale.item, 5]], '2026-11-20');
  const at = await c.stock(sale.item);
  t.deepEqual([at.units, at.value], [0, 0], 'the way on works');
  t.notOk(/financial year/.test(late + before), 'both in the same year');
  // Not evened out at the year's end: the accountant first.
  for (const [sold, last] of [
    [14, S],
    [15, P],
  ] as const) {
    const over = await two();
    await c.came([[over.item, sold, 200]], '2026-11-05', S);
    await c.came([[over.item, 1, 200]], '2027-01-05', last);
    const asks = await c.no(() => c.send(over.dear, [[over.item, 5]]));
    t.match(
      asks,
      /The later date falls in another financial year\. Ask your accountant before changing anything\. If the draft date is wrong/s,
      'over the end of the year'
    );
  }
  // Too few are left by then: another day doesn't help.
  const few = await two();
  await c.came([[few.item, 14, 200]], '2026-11-05', S);
  await c.came([[few.item, 3, 200]], '2026-11-20', S);
  const none = await c.no(() => c.send(few.dear, [[few.item, 5]]));
  t.notOk(/keep that date/.test(none), none);

  // The same where the difference is for goods that are gone.
  const past = await two();
  await c.came([[past.item, 15, 200]], '2026-11-05', S);
  await c.came([[past.item, 1, 200]], '2026-11-20', S);
  const tooFew = await c.no(() => c.send(past.dear, [[past.item, 5]]));
  t.notOk(/keep that date/.test(tooFew), tooFew);
  t.match(tooFew, /too few are left at .* since\. If .*entered twice/, 'why');
  // They are in another warehouse: if they were moved back, they can go.
  const away = await two();
  await c.came([[away.item, 15, 200]], '2026-11-05', S);
  await g.move(away.item, '2026-11-20', 3);
  const move = await c.no(() => c.send(away.dear, [[away.item, 5]]));
  t.match(
    move,
    /too few are left at .* more stock in Kho 2\. .*only if it's missing\. Keep the actual return date/,
    move
  );
  await backTo(away.item, '2026-11-21', 3);
  await c.send(away.dear, [[away.item, 5]], '2026-11-21');
  const after = await c.stock(away.item);
  t.deepEqual([after.units, after.value], [0, 0], 'the way on works');

  // All of a receipt's goods had left when other goods came in.
  const other = await two();
  await c.came([[other.item, 20, 200]], '2026-11-05', S);
  const since = await c.came([[other.item, 8, 90]], '2026-11-07');
  const wrong = await c.no(() => c.send(other.dear, [[other.item, 7]]));
  t.match(
    wrong,
    /came in, on 2026-11-07, so none .* Return them against the receipt/,
    'the way on'
  );
  await c.send(since, [[other.item, 7]]);
  const last = await c.stock(other.item);
  t.deepEqual([last.units, last.value], [1, 90], 'the way on works');

  const built = await two();
  const asset = c.g.acc('2411');
  const put = async (date: string) =>
    (await g.post(
      'StockMovement',
      { movementType: 'MaterialIssue', date: new Date(`${date}T00:00:00`) },
      [
        {
          item: built.item,
          fromLocation: g.location,
          quantity: 15,
          rate: 100000,
          account: asset,
        },
      ]
    )) as Any;
  const first = await put('2026-11-05');
  const why = await c.no(() => c.send(built.cheap, [[built.item, 5]]));
  t.match(why, /an asset.*First cancel StockMovement/, 'the way on');
  await first.cancel();
  await c.send(built.cheap, [[built.item, 5]]);
  const again = await put('2026-11-11');
  t.deepEqual(
    await c.posted(again.name),
    { stock: -1700, '2411': 1700 },
    'the way on works: the asset has what was paid'
  );
  t.equal(await c.ties(), 0);
  t.end();
});

/** Of the first receipt, all 8 sold; others at 120, sold since; sent back. */
const WRONG: [number, number, number, number, number][] = [
  // price, others, sold since, back, what the right return leaves
  [100, 5, 0, 5, 0],
  [100, 11, 0, 6, 5],
  [200, 11, 0, 6, 5],
  [200, 11, 1, 6, 4],
  [100, 6, 1, 5, 0],
];

test('against a delivery whose goods had all left', async (t) => {
  const c = await shop();
  for (const [price, others, sold, units, left] of WRONG) {
    const what = `8 at ${price} gone, ${others} at 120, ${sold} sold, ${units} back`;
    const item = await c.g.item();
    const gone = await c.came([[item, 8, price]], '2026-11-01');
    await c.came([[item, 8, 300]], '2026-11-02', S);
    const here = await c.came([[item, others, 120]], '2026-11-03');
    if (sold) await c.came([[item, sold, 300]], '2026-11-04', S);
    const before = await c.stock(item);
    const no = await c.no(() => c.send(gone, [[item, units]]));
    t.match(
      no,
      /Nothing was posted\. No .* came in, on 2026-11-03, so none of them came with that receipt\. Return them against the receipt that they came with, or from the warehouse where that receipt's goods are\./,
      `${what}: refused, with the way on`
    );
    t.deepEqual(await c.stock(item), before, `${what}: nothing was posted`);
    const back = await c.send(here, [[item, units]]);
    t.deepEqual(
      await c.posted(back.name),
      { received: 120 * units, stock: -120 * units },
      `${what}: the way on posts, and no cost of what is gone`
    );
    const its = await c.stock(item);
    t.deepEqual([its.units, its.value], [left, 120 * left], what);
  }

  // That delivery's goods are in another warehouse, and others came in here.
  const both = await c.g.item();
  const off = await c.came([[both, 8, 200]], '2026-11-01');
  await c.g.move(both, '2026-11-02', 8);
  await c.came([[both, 11, 120]], '2026-11-03');
  const here = await c.no(() => c.send(off, [[both, 6]]));
  t.match(here, /came in, on 2026-11-03, so none/, 'its goods are elsewhere');
  await c.send(off, [[both, 6]], '2026-11-10', 'Kho 2');
  const [main, second] = [
    await c.stock(both, c.g.location),
    await c.stock(both, 'Kho 2'),
  ];
  t.deepEqual([main.units, main.value], [11, 1320], 'nothing moved here');
  t.deepEqual(
    [second.units, second.value],
    [2, 400],
    'they go back from there'
  );

  // A customer brings goods back, but of the delivery that is there now.
  const other = await c.g.item();
  const first8 = await c.came([[other, 8, 100]], '2026-11-01');
  await c.came([[other, 8, 300]], '2026-11-02', S);
  await c.came([[other, 11, 120]], '2026-11-03');
  const five = (await c.g.ship(other, '2026-11-04', 5)) as Any;
  await c.g.post(
    'Shipment',
    {
      party: 'KH',
      date: new Date('2026-11-05T00:00:00'),
      returnAgainst: five.name,
    },
    [{ item: other, location: c.g.location, quantity: -2, rate: 300000 }]
  );
  t.match(
    await c.no(() => c.send(first8, [[other, 6]])),
    /came in, on 2026-11-03, so none/,
    'a customer brought back others'
  );

  // Goods put in by hand can be of any delivery, until they have left too.
  const byHand = await c.g.item();
  const old8 = await c.came([[byHand, 8, 100]], '2026-11-01');
  await c.came([[byHand, 8, 300]], '2026-11-02', S);
  const putIn = async (date: string) =>
    c.g.post(
      'StockMovement',
      {
        movementType: 'MaterialReceipt',
        date: new Date(`${date}T00:00:00`),
      },
      [
        {
          item: byHand,
          toLocation: c.g.location,
          quantity: 4,
          rate: 100000,
        },
      ]
    );
  await putIn('2026-11-03');
  await c.came([[byHand, 4, 300]], '2026-11-04', S);
  await c.came([[byHand, 11, 120]], '2026-11-05');
  t.match(
    await c.no(() => c.send(old8, [[byHand, 6]])),
    /came in, on 2026-11-05, so none/,
    'put in by hand, and gone before the others came'
  );
  await putIn('2026-11-06');
  t.equal(
    await c.no(() => c.send(old8, [[byHand, 4]])),
    '',
    'put in by hand beside them: they can be its goods'
  );

  // One price: no difference, so it posts as before.
  const same = await c.g.item();
  const first = await c.came([[same, 8, 120]], '2026-11-01');
  await c.came([[same, 8, 300]], '2026-11-02', S);
  await c.came([[same, 5, 120]], '2026-11-03');
  await c.send(first, [[same, 5]]);
  t.deepEqual((await c.stock(same)).rests, [], 'no difference: it posts');

  // A customer brings some of that delivery back: these can be its goods.
  const item = await c.g.item();
  const old = await c.came([[item, 8, 200]], '2026-11-01');
  const sale = (await c.g.ship(item, '2026-11-02', 8)) as Any;
  await c.came([[item, 11, 120]], '2026-11-03');
  await c.g.post(
    'Shipment',
    {
      party: 'KH',
      date: new Date('2026-11-04T00:00:00'),
      returnAgainst: sale.name,
    },
    [{ item, location: c.g.location, quantity: -3, rate: 300000 }]
  );
  await c.came([[item, 10, 300]], '2026-11-05', S);
  const sent = await c.send(old, [[item, 3]]);
  const its = await c.stock(item);
  t.deepEqual([its.units, its.value], [1, 120], 'the last stays at 120');
  const { cost, received } = await c.posted(sent.name);
  t.equal(received, 600);
  t.equal(Math.round(cost * 1000) / 1000, -171.429, 'the rest off the cost');

  // The same, moved to another warehouse before the sale.
  const far = await c.g.item();
  const its200 = await c.came([[far, 8, 200]], '2026-11-01');
  await c.g.move(far, '2026-11-01', 8);
  const sold2 = (await c.g.ship(far, '2026-11-02', 8, 'Kho 2')) as Any;
  await c.g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: new Date('2026-11-03T00:00:00') },
    [{ item: far, location: 'Kho 2', quantity: 11, rate: 120000 }]
  );
  await c.g.post(
    'Shipment',
    {
      party: 'KH',
      date: new Date('2026-11-04T00:00:00'),
      returnAgainst: sold2.name,
    },
    [{ item: far, location: 'Kho 2', quantity: -3, rate: 300000 }]
  );
  await c.g.ship(far, '2026-11-05', 10, 'Kho 2');
  t.equal(
    await c.no(() => c.send(its200, [[far, 3]], '2026-11-10', 'Kho 2')),
    '',
    'moved before the sale: they can be its goods too'
  );
  const there = await c.stock(far, 'Kho 2');
  t.deepEqual([there.units, there.value], [1, 120], 'the last stays at 120');
  t.equal(await c.ties(), 0);
  t.end();
});

test('which prices count, since the stock was last at 0', async (t) => {
  const c = await shop();
  const { g } = c;
  const two = async () => {
    const item = await g.item();
    await c.came([[item, 10, 120]], '2026-11-01');
    return { item, cheap: await c.came([[item, 10, 100]], '2026-11-02') };
  };
  const moved = await two();
  await g.move(moved.item, '2026-11-03', 20);
  await g.ship(moved.item, '2026-11-05', 10, 'Kho 2');
  await c.send(moved.cheap, [[moved.item, 3]], '2026-11-10', 'Kho 2');
  const there = await c.stock(moved.item, 'Kho 2');
  t.deepEqual(
    [there.units, there.value, there.rests.length],
    [7, 800, 0],
    'moved goods keep what they were bought at, not the average'
  );

  const back = await two();
  const sale = await g.ship(back.item, '2026-11-05', 20);
  await g.post(
    'Shipment',
    {
      party: 'KH',
      date: new Date('2026-11-06T00:00:00'),
      returnAgainst: sale.name,
    },
    [{ item: back.item, location: g.location, quantity: -5, rate: 200000 }]
  );
  const sent = await c.send(back.cheap, [[back.item, 3]]);
  t.deepEqual(
    await c.posted(sent.name),
    { received: 300, stock: -310, cost: 10 },
    'a customer brings 5 back at 110: that is a cost, not a price'
  );
  t.equal((await c.stock(back.item)).value, 240, '2 stay at 120, the dearest');

  // A household's VAT is in what the goods cost.
  const h = await shop('MovingAverage', 'household');
  const item = await h.g.item();
  const first = await h.came([[item, 10, 100]], '2026-11-01');
  await h.g.billOf(await h.fyo.doc.getDoc(P, first), '2026-11-02', {
    [item]: {},
  });
  await h.came([[item, 5, 200]], '2026-11-03', S);
  const second = await h.came([[item, 10, 100]], '2026-11-04');
  await h.send(second, [[item, 5]]);
  const its = await h.stock(item);
  t.deepEqual(
    [its.units, its.value, its.rests.length],
    [10, 1050, 0],
    'with its VAT the first came at 110, so 105 each is right'
  );
  t.end();
});

test('first in, first out is as before', async (t) => {
  const c = await shop('FIFO');
  const item = await c.g.item();
  await c.came([[item, 10, 120]], '2026-11-01');
  const cheap = await c.came([[item, 10, 100]], '2026-11-02');
  await c.came([[item, 15, 200]], '2026-11-05', S);
  const back = await c.send(cheap, [[item, 5]]);
  t.deepEqual(await c.posted(back.name), { received: 500, stock: -500 });
  const its = await c.stock(item);
  t.deepEqual([its.units, its.value, its.rests.length], [0, 0, 0]);
  t.end();
});

test('the approval says where the difference goes', async (t) => {
  const c = await shop();
  const item = await c.g.item();
  const dear = await c.came([[item, 10, 120]], '2026-11-01');
  await c.came([[item, 10, 100]], '2026-11-02');
  await c.came([[item, 15, 200]], '2026-11-05', S);
  const draft = await c.back(dear, [{ item, quantity: 4 }], {
    date: '2026-11-10',
  });
  const says = async () =>
    (await withReceiptDiscount(c.fyo, { schemaName: P, name: draft.name }))
      .averageRest;
  const { costOfGoodsSold } = c.fyo.singles.InventorySettings;
  const want = [
    {
      item,
      location: c.g.location,
      credit: '480000.00',
      books: '450000.00',
      diff: '-30000.00',
      account: costOfGoodsSold,
      left: 1,
      each: '100000.00',
    },
  ];
  t.deepEqual(await says(), want, 'the draft');
  await (await c.fyo.doc.getDoc(P, draft.name)).submit();
  t.deepEqual(await says(), want, 'and once posted');
  const ledger = await c.g.read('get_stock_ledger', {
    toDate: '2026-12-31',
    item,
  });
  const [row] = ledger.entries.filter((e: Any) => e.quantity === 0);
  t.equal(row.what, 'averageInStock', 'the stock ledger names its entry');
  t.equal(ledger.entries.at(-1).balanceValue, '100000.00');
  t.deepEqual(
    ledger.entries.slice(-2).map((e: Any) => [e.quantity, e.balanceValue]),
    [
      [0, '580000.00'],
      [-4, '100000.00'],
    ],
    'what it adds comes before the units go, so the value never falls below 0'
  );
  t.end();
});

test('the note in a batch, and beside a discount', async (t) => {
  const c = await shop();
  const drafts = [];
  for (const quantity of [5, 4]) {
    const item = await c.g.item();
    const dear = await c.came([[item, 10, 120]], '2026-11-01');
    await c.came([[item, 10, 100]], '2026-11-02');
    await c.came([[item, 15, 200]], '2026-11-05', S);
    drafts.push(
      (await c.back(dear, [{ item, quantity }], { date: '2026-11-10' })).name
    );
  }
  const { batch } = await c.g.write('request_batch_approval', {
    documents: drafts.map((name) => ({ schemaName: P, name })),
  });
  const view = (await describeBatch(c.fyo, (await getBatch(c.fyo, batch.id))!, {
    items: true,
    checkCurrent: true,
    costsNothing: true,
  })) as Any;
  t.deepEqual(
    view.items.map((i: Any) =>
      i.averageRest?.map((r: Any) => [r.credit, r.books, r.diff, r.left])
    ),
    [
      [['600000.00', '550000.00', '-50000.00', 0]],
      [['480000.00', '450000.00', '-30000.00', 1]],
    ],
    'each document has its own'
  );
  t.deepEqual(
    [...view.items, { ...view.overview, ...view.overview.total }].map(
      (i: Any) => [i.total?.amount ?? i.total, i.supplierCredit]
    ),
    [
      ['-600000.00', undefined],
      ['-480000.00', undefined],
      ['-1080000.00', undefined],
    ],
    'cheaper in the books: what the supplier credits is all that posts'
  );
  // The second starts from what the first leaves: 1 at 100, not at 70.
  const twice = await c.g.item();
  const from = await c.came([[twice, 10, 120]], '2026-11-01');
  await c.came([[twice, 10, 100]], '2026-11-02');
  await c.came([[twice, 15, 200]], '2026-11-05', S);
  const parts = [];
  for (const quantity of [4, 1])
    parts.push(
      (await c.back(from, [{ item: twice, quantity }], { date: '2026-11-10' }))
        .name
    );
  const { batch: both } = await c.g.write('request_batch_approval', {
    documents: parts.map((name) => ({ schemaName: P, name })),
  });
  const seen = (await describeBatch(c.fyo, (await getBatch(c.fyo, both.id))!, {
    items: true,
    checkCurrent: true,
    costsNothing: true,
  })) as Any;
  t.deepEqual(
    seen.items.map((i: Any) => i.averageRest?.map((r: Any) => r.diff)),
    [['-30000.00'], ['-20000.00']],
    'two returns of the same goods in a batch, one after the other'
  );

  const other = await c.g.item();
  await c.came([[other, 10, 120]], '2026-11-01');
  const low = await c.came([[other, 10, 100]], '2026-11-02');
  await c.came([[other, 15, 200]], '2026-11-05', S);
  const more = await c.back(low, [{ item: other, quantity: 5 }], {
    date: '2026-11-10',
  });
  const { approval } = await c.g.write('request_approval', {
    schemaName: P,
    name: more.name,
  });
  t.deepEqual(
    [approval.overview.total.amount, approval.overview.supplierCredit],
    ['-500000.00', true],
    'dearer in the books: what the supplier credits, not the 550,000 posted'
  );

  const item = await c.g.item();
  await c.came([[item, 10, 120]], '2026-11-01');
  const cheap = await c.came([[item, 10, 100]], '2026-11-02');
  await c.g.billOf(await c.fyo.doc.getDoc(P, cheap), '2026-11-03', {
    [item]: { itemDiscountPercent: 10 },
  });
  await c.came([[item, 15, 200]], '2026-11-05', S);
  const back = c.fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: new Date('2026-11-10T00:00:00'),
    returnAgainst: cheap,
  });
  const { location } = c.g;
  await back.append('items', { item, location, quantity: -5, rate: 100000 });
  await back.sync();
  const name = back.name as string;
  const says = async () => {
    const all = await withReceiptDiscount(c.fyo, { schemaName: P, name });
    const { carried, otherLine, rows } = all.receiptDiscount!;
    return [all.averageRest, carried, otherLine, rows.length];
  };
  const draft = await says();
  t.equal((draft[0] as Any[]).length, 1, 'both notes');
  await (await c.fyo.doc.getDoc(P, name)).submit();
  t.deepEqual(await says(), draft, 'they say the same once posted');
  t.equal(await c.ties(), 0);
  t.end();
});

test('month end and the household books read it as what it is', async (t) => {
  const c = await shop('MovingAverage', 'household');
  const { g } = c;
  const book = async (id: string) =>
    (await g.read('get_accounting_book', {
      book: id,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })) as Any;
  const stockOf = async (item: string) =>
    (
      (await g.read('get_household_income_settlement', { year: 2026 })) as Any
    ).sectionB.rows.find((r: Any) => r.item === item);
  const faults = async () => {
    const all = (await periodCloseCheck({ fyo: c.fyo } as Any, {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })) as Any;
    const { wrongAmounts, raisedByReturn, openAfterReturns } = all;
    return [wrongAmounts, raisedByReturn, openAfterReturns];
  };
  // Both ways: what the books have is dearer, then cheaper.
  for (const [to, out] of [
    [1, 2200],
    [0, 2200],
  ] as const) {
    const item = await g.item();
    const receipts = [
      await c.came([[item, 10, 120]], '2026-11-01'),
      await c.came([[item, 10, 100]], '2026-11-02'),
    ];
    const bill = await g.billOf(
      await c.fyo.doc.getDoc(P, receipts[to]),
      '2026-11-03',
      { [item]: {} }
    );
    t.ok(bill.name);
    const sale = await c.came([[item, 15, 200]], '2026-11-05', S);
    const back = await c.send(receipts[to], [[item, 5]]);
    const its = await c.stock(item);
    t.deepEqual([its.units, its.value, its.rests.length], [0, 0, 1]);
    t.deepEqual(
      await faults(),
      [undefined, undefined, undefined],
      'month end finds nothing wrong in it'
    );
    const vat = to ? 100 : 120;
    const row = await stockOf(item);
    t.deepEqual(
      [row.in, row.out, row.closing].map((x) => Number(x) / 1000),
      [out + vat, out + vat, 0],
      'all that came in went out'
    );
    const costs = await book('VN-S2c-HKD');
    const lines = costs.sections
      .flatMap((x: Any) => x.rows)
      .filter((r: Any) => r.reference?.referenceName === back.name);
    t.equal(lines.length, 1, 'once in the book of costs');
    const isIn = (x: Any, name: string) =>
      x.rows.some((r: Any) => r.reference?.referenceName === name);
    t.ok(
      costs.sections.some((x: Any) => isIn(x, back.name) && isIn(x, sale)),
      'among the goods, beside what was sold'
    );
    for (const x of [costs, await book('VN-S2d-HKD')])
      t.deepEqual(
        x.checks.filter((y: Any) => !y.ties),
        [],
        `${String(x.book?.id ?? x.id)} agrees with the ledger`
      );
  }

  // The bills' VAT is followed through the stock, and through this too.
  const day = (d: string) => new Date(`${d}T00:00:00`);
  const bill = async (receipt: string, date: string, item: string) =>
    await g.billOf(await c.fyo.doc.getDoc(P, receipt), date, { [item]: {} });
  const none = [undefined, undefined, undefined];

  const one = await g.item();
  const dear = await c.came([[one, 8, 200]], '2026-11-01');
  const low = await c.came([[one, 16, 40]], '2026-11-01');
  await bill(dear, '2026-11-02', one);
  const sold = await c.came([[one, 19, 200]], '2026-11-03', S);
  await c.send(low, [[one, 5]], '2026-11-04');
  t.equal((await c.stock(one)).value, 0, 'all gone, the VAT too');
  await g.post(
    S,
    { party: 'KH', date: day('2026-11-05'), returnAgainst: sold },
    [{ item: one, location: g.location, quantity: -9, rate: 150000 }]
  );
  await c.came([[one, 4, 200]], '2026-11-06', S);
  t.deepEqual(await faults(), none, 'then a customer brings some back');
  await bill(low, '2026-11-07', one);
  t.deepEqual(await faults(), none, 'and the other bill comes');

  const two = await g.item();
  const first = await c.came([[two, 10, 100]], '2026-11-01');
  const last = await c.came([[two, 6, 130]], '2026-11-02');
  await bill(last, '2026-11-02', two);
  await c.came([[two, 9, 200]], '2026-11-03', S);
  await c.send(last, [[two, 6]], '2026-11-04');
  const kept = await c.stock(two);
  t.deepEqual([kept.units, kept.rests.length], [1, 1], 'one stays');
  t.deepEqual(await faults(), none, 'with goods left');
  await bill(first, '2026-11-05', two);
  await c.came([[two, 5, 100]], '2026-11-06');
  await g.move(two, '2026-11-07', 3);
  await c.came([[two, 3, 200]], '2026-11-08', S);
  t.deepEqual(await faults(), none, 'billed, moved and sold since');
  t.equal(await c.ties(), 0);
  t.end();
});

// Entered out of their order, the bill's VAT is where the goods of its own
// receipt went, and none of it on what is left, which goes back then: dearer
// in the books or cheaper.
for (const [first, last] of [
  [120, 100],
  [100, 120],
])
  test(`wrong amounts before and after, ${first} then ${last}`, async (t) => {
    const c = await shop('MovingAverage', 'household');
    const { g } = c;
    const [cost, used] = [g.acc('632'), g.acc('6422')];
    const named = async () =>
      (await wrongAmounts(c.fyo)).map((f) => [
        f.cant,
        f.cost.map((x) => [x.account, x.amount.float / 1000]).sort(),
        f.stock.length,
      ]);
    /** 8 are used; 7 before them are used or sold; then the bill comes. */
    const until = async (isSold: boolean) => {
      const item = await g.item();
      const billed = await c.came([[item, 10, first]], '2026-11-01');
      const other = await c.came([[item, 10, last]], '2026-11-02');
      await g.issue(item, '2026-11-20', 8);
      if (isSold) await c.came([[item, 7, 200]], '2026-11-10', S);
      else await g.issue(item, '2026-11-10', 7);
      const its = await c.fyo.doc.getDoc(P, billed);
      const bill = await g.billOf(its, '2026-11-03', { [item]: {} });
      return { item, other, bill: await c.posted(bill.name) };
    };
    // Its VAT is as much as `first`; 5 of 20 units are left, so a quarter of
    // it is missing on them.
    const one = await until(false);
    const missing = first / 4;
    t.deepEqual(await named(), [[null, [[used, missing]], 1]], 'on 6422');
    await c.send(one.other, [[one.item, 5]], '2026-11-21');
    t.equal((await c.stock(one.item)).rests.length, 1);
    t.deepEqual(await named(), [], 'the difference is for 6422 too: right');

    const two = await until(true);
    await c.send(two.other, [[two.item, 5]], '2026-11-21');
    t.equal((await c.stock(two.item)).rests.length, 1);
    // Right for 6422: 8 units of 20. The difference went to 632.
    const wrong = (two.bill['6422'] ?? 0) - (first * 8) / 20;
    t.ok(wrong, `the bill put ${JSON.stringify(two.bill)}`);
    t.deepEqual(
      await named(),
      [
        [
          null,
          [
            [cost, -wrong],
            [used, wrong],
          ],
          0,
        ],
      ],
      'on two accounts: still named, with its amount, and none in stock'
    );
    t.end();
  });

test('an older Pacioli can no longer open the file, once there is one', async (t) => {
  const c = await shop();
  const needs = async () =>
    (
      await c.fyo.db.getSingleValues({
        fieldname: MIN_APP_VERSION,
        parent: 'SystemSettings',
      })
    )[0]?.value;
  const item = await c.g.item();
  await c.came([[item, 10, 120]], '2026-11-01');
  const cheap = await c.came([[item, 10, 100]], '2026-11-02');
  await c.send(cheap, [[item, 2]], '2026-11-03');
  t.notOk(await needs(), 'not for a return without a difference');
  await c.came([[item, 13, 200]], '2026-11-05', S);
  await c.send(cheap, [[item, 5]]);
  const isOut = !Version.gt(STOCK_REST_NEED, RUNNING);
  t.equal(await needs(), isOut ? STOCK_REST_NEED : RUNNING);

  const releases = readFileSync(
    path.join(__dirname, '../../CHANGELOG.md'),
    'utf8'
  )
    .split(/^## v/m)
    .slice(1)
    .map((text) => ({ version: text.split(' ')[0], text }));
  const first = releases.filter((r) => /Refs [^)\n]*#404\b/.test(r.text)).pop();
  const without = releases.find((r) => !Version.gt(STOCK_REST_NEED, r.version));
  t.equal(
    (first ?? without)?.version ?? STOCK_REST_NEED,
    STOCK_REST_NEED,
    'the release that brings it'
  );
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.ok(P);
  t.end();
});
