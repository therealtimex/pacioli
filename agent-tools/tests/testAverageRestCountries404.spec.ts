/**
 * Issue 404 in every country: at average cost, what goods sent back to a
 * supplier leave the stock at beside the supplier's price is a cost of the
 * goods that are gone, whenever the bill and the debit note are entered.
 */
import { stockValueTie } from 'models/inventory/stockReads';
import test from 'tape';
import { company } from './linePrices358';
import type { Country, Line } from './linePrices358';

const COUNTRIES: Country[] = [
  'United States',
  'Singapore',
  'Poland',
  'Vietnam',
];
/** The first receipt's price, the second's, and all that was paid in the end. */
const PRICES: [string, number, number, number][] = [
  ['cheaper', 120, 100, 1700],
  ['dearer', 100, 120, 1600],
];

for (const country of COUNTRIES)
  test(`the last 5 go back, ${country}`, async (t) => {
    for (const [what, first, second, cost] of PRICES)
      for (const billed of ['before', 'after'] as const) {
        const c = await company(country, 'MovingAverage');
        const label = `${what}, billed ${billed} the return`;
        const lines: Line[] = [[10, second]];
        await c.receive([[10, first]]);
        await c.bill([[10, first]]);
        await c.receive(lines);
        await c.sell(15);
        let bill = billed === 'before' ? await c.bill(lines) : null;
        await c.send([[5, second]]);
        const [stock, sold] = await c.now();
        t.deepEqual([stock, sold], [0, cost], `${label}: stock and cost`);
        bill ??= await c.bill(lines);
        await c.credit(bill, [5]);
        t.deepEqual(
          await c.now(),
          [0, cost, 0],
          `${label}: nothing is left received but not billed`
        );
        const tie = await stockValueTie(c.fyo, '2026-12-31');
        t.ok(tie.ties, `${label}: the stock ledger agrees`);
        await c.close();
      }
    t.end();
  });

test('rounding is no difference', async (t) => {
  // 3 × 333.33 came in at 1,000; one by one they go back at 333 each, and the
  // last one with the 1 that is left (issue 379): no goods, no value.
  for (const [each, lefts] of [
    [3, [0]],
    [1, [667, 334, 0]],
  ] as const) {
    const c = await company('Vietnam', 'MovingAverage');
    await c.receive([[3, 333.33]]);
    for (const left of lefts) {
      await c.send([[each, 333.33]]);
      t.equal((await c.now())[0], left, `${each} by ${each}: ${left} stays`);
    }
    t.equal((await c.now())[1], 0, 'no cost');
    const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity'],
    })) as { quantity: number }[];
    t.ok(
      rows.every((r) => r.quantity),
      'and no entry of its own'
    );
    await c.close();
  }
  // 7 for 1,000 in all: 4 sold at 143 each leave 3 at 428, a little less than
  // their price.
  const c = await company('Vietnam', 'MovingAverage');
  await c.receive([[7, 142.857]]);
  for (let i = 0; i < 4; i++) await c.sell(1);
  await c.send([[1, 142.857]]);
  t.deepEqual((await c.now()).slice(0, 2), [285, 572], 'nor after sales');
  await c.close();
  t.end();
});
