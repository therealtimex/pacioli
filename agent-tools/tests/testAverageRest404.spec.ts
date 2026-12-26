/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 404: at average cost, goods sent back to a supplier leave the stock at
 * what the books have them at. The supplier's side goes by the receipt's
 * price, and the difference is a cost of the goods that are gone.
 */
import test from 'tape';
import { Any, P, S, shop } from './averageRest404';
import { refused } from './goodsBack364';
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
  const no = await refused(() => c.send(moved.dear, [[moved.item, 10]]));
  t.match(no.message, /more of .* in Kho 2.* move it to/s, 'the way on');
  t.equal((await c.stock(moved.item)).units, 20, 'nothing was posted');
  await g.post(
    'StockMovement',
    { movementType: 'MaterialTransfer', date: new Date('2026-11-06T00:00:00') },
    [
      {
        item: moved.item,
        fromLocation: 'Kho 2',
        toLocation: g.location,
        quantity: 10,
        rate: 100000,
      },
    ]
  );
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
  await c.came([[early.item, 5, 200]], '2026-11-05', S);
  await c.came([[early.item, 8, 200]], '2026-11-20', S);
  t.equal(await c.ties(), 0);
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

test('close', async (t) => {
  await closeAll();
  t.ok(P);
  t.end();
});
