/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 358: goods go back to the supplier when others of the receipt did so
 * before this rule, at the receipt's average price. The new return posts the
 * price of its own line, and what the old one left stays as it is. The company
 * closes with sound books (tests/booksSound.ts). Synthetic (shared rule 9).
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { asBefore, company } from './linePrices358';
import type { Line } from './linePrices358';
import { closeAll } from './vatCompany287';
import { goods } from './vatGoods287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const FIFO: [string, Line[], Line, number, Line, boolean][] = [
  [
    'free goods',
    [
      [6, 0],
      [5, 100],
    ],
    [3, 0],
    4,
    [3, 0],
    false,
  ],
  [
    'two prices',
    [
      [5, 100],
      [5, 120],
    ],
    [2, 100],
    0,
    [2, 100],
    true,
  ],
  [
    'two prices, some sold',
    [
      [5, 100],
      [5, 120],
    ],
    [2, 100],
    4,
    [2, 120],
    true,
  ],
];
for (const [name, lines, before, sold, after, isBilledFirst] of FIFO)
  test(`first in, first out, ${name}: a return before this rule, one after it`, async (t) => {
    const c = await company('United States', 'FIFO');
    await c.receive(lines);
    if (isBilledFirst) await c.bill(lines);
    await asBefore(() => c.send([before]));
    if (!isBilledFirst) await c.bill(lines);
    if (sold) await c.sell(sold);
    const [, , open] = await c.now();
    await c.send([after]);
    const now = await c.now();
    const [units, price] = after;
    t.equal(now[2], Math.round((open + units * price) * 100) / 100);
    t.ok(now[0] >= 0 && now[1] >= 0, now.join());
    await c.close();
  });

/**
 * 5 at 100,000 less 10% and 5 at another price: what the bill is for, what is
 * sold, what goes back then, and what that posts.
 */
const AVERAGE: [string, number, number[], number, number[], number][] = [
  ['a free one goes back', 0, [5, 5], 0, [0, 1], 0],
  ['a free one goes back after a sale', 0, [5, 5], 3, [0, 1], 0],
  ['two paid ones go back after a sale', 120000, [5, 5], 3, [2, 0], 180000],
  // The bill leaves one out, so its lines' discount isn't told apart: as
  // before this rule, and never less than nothing.
  ['a free one, and one has no bill', 0, [5, 4], 3, [0, 1], 40000],
  ['the same without a sale', 0, [5, 4], 0, [0, 1], 40000],
  ['a free one, and two have no bill', 0, [5, 3], 3, [0, 1], 0],
];
for (const [name, other, billed, sold, back, right] of AVERAGE)
  test(`average cost with a discount: a return before this rule, then ${name}`, async (t) => {
    const g = (await goods('MovingAverage', 'tt133')) as Any;
    const item = await g.item();
    const prices = [100000, other];
    let n = 0;
    const date = () => new Date(`2026-12-${10 + ++n}T00:00`);
    const at = { item, location: g.location };
    const receipt = await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: date() },
      prices.map((rate) => ({ ...at, quantity: 5, rate }))
    );
    const bill = await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: date(),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      prices.map((rate, i) => ({
        item,
        account: g.acc('3389'),
        quantity: billed[i],
        rate,
        tax: 'VAT-10-IN',
        ...(rate
          ? { setItemDiscountAmount: false, itemDiscountPercent: 10 }
          : {}),
      }))
    );
    const send = (units: number[]) =>
      g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: date(), returnAgainst: receipt.name },
        prices.flatMap((rate, i) =>
          units[i] ? [{ ...at, quantity: -units[i], rate }] : []
        )
      );
    const open = async () => Number((await g.balances('3389'))['3389'] ?? 0);
    await asBefore(() => send([1, 0]));
    if (sold)
      await g.post('Shipment', { party: 'KH', date: date() }, [
        { ...at, quantity: sold, rate: 200000 },
      ]);
    const was = await open();
    await send(back);
    t.equal((await open()) - was, right);
    // The note for both returns, in one.
    if (billed[1] < 5) return closeAll();
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    await note.set('date', date());
    for (const [i, l] of [...note.items].entries()) {
      const units = back[i] + (i ? 0 : 1);
      if (units) await l.set('quantity', -units);
      else await note.remove('items', note.items.indexOf(l));
    }
    await note.sync();
    await note.submit();
    // The first went at the average less a discount on the paid ones only.
    t.equal(await open(), was - 90000, 'only what the old return left');
    await closeAll();
  });

test('first in, first out: the return before this rule is cancelled', async (t) => {
  const c = await company('United States', 'FIFO');
  await c.receive([
    [5, 100],
    [5, 120],
  ]);
  const old = await asBefore(() => c.send([[2, 100]]));
  const later = await c.send([[1, 120]]);
  // The later one put right what the old one took: it has to go first.
  let why = '';
  await old.cancel().catch((e: Error) => (why = e.message));
  t.ok(why.startsWith(`First cancel goods return ${later.name!}, then`), why);
  await later.cancel();
  await old.cancel();
  t.deepEqual(await c.now(), [1100, 0, -1100]);
  await c.send([[2, 100]]);
  await c.send([[1, 120]]);
  t.deepEqual(await c.now(), [780, 0, -780]);
  await c.close();
});

test('average cost, cents: one price on two lines, rounded apart', async (t) => {
  const c = await company('United States', 'MovingAverage');
  const lines: Line[] = [
    [2.5, 100.37],
    [5, 120.37],
    [6.25, 100.37],
  ];
  await c.receive(lines);
  const bill = await c.bill(lines);
  await c.send([[0.5, 100.37]]);
  await c.credit(bill, [0.5]);
  const [stock, cost, open] = await c.now();
  t.ok(Math.abs(open) < 0.02, `nothing left open: ${open}`);
  t.equal(cost, 0);
  t.ok(Math.abs(stock - 1429.92) < 0.02, `the rest in stock: ${stock}`);
  await c.close();
});
