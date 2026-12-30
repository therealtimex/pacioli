/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * The next goods receipt of a bill with one item in several batches has the
 * batches that haven't come, not those of the last lines. So has the next
 * shipment of a sale. Made-up companies.
 */
import test from 'tape';
import { company, day, nameOf, SIDES } from './credited472';
import { closeAll } from './vatCompany287';

type Any = any;
type Side = keyof typeof SIDES;

/** An invoice of 8 of L1, 5 of L2 and 2 of L3, and what moved for it. */
async function start(
  prices = [20000, 20000, 20000],
  names = BATCHES,
  side: Side = 'bill'
) {
  const { invoice: billType, transfer, move, create, party } = SIDES[side];
  const c = await company(side);
  const { fyo, write, doc: open, post } = c.c as Any;
  const bill = nameOf(
    await write(create, {
      ...{ party, date: day(3) },
      items: [{ item: 'Hàng', quantity: 1, rate: '20000', tax: null }],
    })
  );
  await c.setLines(
    billType,
    bill,
    BILLED.map((n, k) => [n, prices[k]])
  );
  await (await open('Item', 'Hàng')).setAndSync({ hasBatch: true });
  for (const name of BATCHES)
    await fyo.doc.getNewDoc('Batch', { name, item: 'Hàng' }).sync();
  const doc = await open(billType, bill);
  for (const [k, row] of doc.items.entries()) await row.set('batch', names[k]);
  await doc.sync();
  await post(billType, bill);
  if (side === 'sale') {
    const stock = fyo.doc.getNewDoc('StockMovement', {
      ...{ movementType: 'MaterialReceipt', date: new Date(day(1)) },
    });
    for (const batch of BATCHES)
      await stock.append('items', {
        ...{ item: 'Hàng', quantity: 30, rate: fyo.pesa(9000), batch },
        toLocation: c.c.location,
      });
    await stock.sync();
    await post('StockMovement', stock.name);
  }

  const draft = async () =>
    nameOf(await write(move, { invoice: bill, date: day(8) }));
  const lines = async (name: string) =>
    (await open(transfer, name)).items.map((r: Any) => [r.batch, r.quantity]);
  /** Drafted, then changed to what came, and posted. */
  const came = async (units: [string, number][]) => {
    const name = await draft();
    const r = await open(transfer, name);
    while (r.items.length > units.length)
      await r.remove('items', r.items.length - 1);
    for (const [k, [batch, n]] of units.entries()) {
      await r.items[k].set('batch', batch);
      await r.items[k].set('quantity', n);
    }
    await r.sync();
    await post(transfer, name);
    return name;
  };
  return {
    ...{ c, transfer, came, rest: async () => lines(await draft()) },
    /** The same, not kept. */
    lines: async () => {
      const made = await (await open(billType, bill)).getStockTransfer();
      return made.items.map((r: Any) => [r.batch, r.quantity]);
    },
  };
}
const BATCHES = ['L1', 'L2', 'L3'];
const BILLED = [8, 5, 2];

const CASES: [string, [string, number][], [string, number][]][] = [
  [
    'one of the first is missing',
    [
      ['L1', 7],
      ['L2', 5],
      ['L3', 2],
    ],
    [['L1', 1]],
  ],
  [
    'the one in the middle is missing',
    [
      ['L1', 8],
      ['L3', 2],
    ],
    [['L2', 5]],
  ],
  [
    'only the last came',
    [['L3', 2]],
    [
      ['L1', 8],
      ['L2', 5],
    ],
  ],
];
for (const side of ['bill', 'sale'] as const)
  for (const [what, units, rest] of CASES)
    test(`the rest in batches, a ${side}: ${what}`, async (t) => {
      const s = await start(undefined, undefined, side);
      await s.came(units);
      t.deepEqual(await s.rest(), rest);
      t.end();
    });

test('the rest of a sale in batches: another batch was sent at that price', async (t) => {
  const s = await start([20000, 12000, 15000], undefined, 'sale');
  // The draft's first line, of L1 at 20,000, was changed to L2.
  await s.came([['L2', 5]]);
  t.deepEqual(await s.rest(), [
    ['L1', 8],
    ['L3', 2],
  ]);
  t.end();
});

test('the rest of a sale in one batch at several prices: as before', async (t) => {
  const s = await start([20000, 12000, 15000], ['L1', 'L1', 'L1'], 'sale');
  await s.came([['L1', 9]]);
  t.deepEqual(await s.rest(), [
    ['L1', 4],
    ['L1', 2],
  ]);
  t.end();
});

test('the rest of a bill in batches: at several prices too, as before', async (t) => {
  const s = await start([20000, 12000, 15000]);
  await s.came([
    ['L1', 7],
    ['L2', 5],
    ['L3', 2],
  ]);
  t.deepEqual(await s.rest(), [['L1', 1]]);
  t.end();
});

test('the rest of a bill in batches: two receipts', async (t) => {
  const s = await start();
  await s.came([['L2', 4]]);
  await s.came([
    ['L1', 6],
    ['L3', 2],
  ]);
  t.deepEqual(await s.rest(), [
    ['L1', 2],
    ['L2', 1],
  ]);
  t.end();
});

for (const [what, prices, side] of [
  ['at one price', [20000, 20000, 20000]],
  ['at several prices', [20000, 12000, 15000]],
  ['a sale', [20000, 20000, 20000], 'sale'],
] as [string, number[], Side?][])
  test(`the rest of a bill in batches: sent back and come again, ${what}`, async (t) => {
    const s = await start(prices, undefined, side);
    const { doc: open, post } = s.c.c as Any;
    const first = await s.came([['L1', 8]]);
    const back = await (await open(s.transfer, first)).getReturnDoc();
    await back.items[0].set('quantity', -3);
    await back.sync();
    await post(s.transfer, back.name);
    t.deepEqual(
      await s.lines(),
      [
        ['L1', 3],
        ['L2', 5],
        ['L3', 2],
      ],
      'what went back is to come'
    );
    await s.came([['L1', 3]]);
    t.deepEqual(await s.rest(), [
      ['L2', 5],
      ['L3', 2],
    ]);
    t.end();
  });

test('the rest of a bill in batches: more of one came than was billed', async (t) => {
  const s = await start();
  await s.came([['L2', 7]]);
  // 2 of L2 aren't on the bill: they stand for units of the first line.
  t.deepEqual(await s.rest(), [
    ['L1', 6],
    ['L3', 2],
  ]);
  t.end();
});

test('the rest of a bill whose lines are all of one batch: as before', async (t) => {
  const s = await start([20000, 20000, 20000], ['L1', 'L1', 'L1']);
  await s.came([['L1', 9]]);
  t.deepEqual(await s.rest(), [
    ['L1', 4],
    ['L1', 2],
  ]);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
