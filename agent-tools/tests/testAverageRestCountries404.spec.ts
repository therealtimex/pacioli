/**
 * Issue 404 in every country: at average cost, what goods sent back to a
 * supplier leave the stock at beside the supplier's price is a cost of the
 * goods that are gone, whenever the bill and the debit note are entered.
 */
import { stockValueTie } from 'models/inventory/stockReads';
import test from 'tape';
import { company } from './linePrices358';
import type { Country, Line } from './linePrices358';

const LINES: Line[] = [
  [10, 120],
  [10, 100],
];
const COUNTRIES: Country[] = [
  'United States',
  'Singapore',
  'Poland',
  'Vietnam',
];
/** The line that 5 go back of, and cost of goods sold in the end. */
const BACK: [string, Line[], number[], number][] = [
  ['cheaper', [[5, 100]], [0, 5], 1700],
  ['dearer', [[5, 120]], [5, 0], 1600],
];

for (const country of COUNTRIES)
  test(`the last 5 go back, ${country}`, async (t) => {
    for (const [what, lines, units, cost] of BACK)
      for (const billed of ['before', 'after'] as const) {
        const c = await company(country, 'MovingAverage');
        const label = `${what}, billed ${billed} the return`;
        await c.receive(LINES);
        await c.sell(15);
        let bill = billed === 'before' ? await c.bill(LINES) : null;
        await c.send(lines);
        const [stock, sold] = await c.now();
        t.deepEqual([stock, sold], [0, cost], `${label}: stock and cost`);
        bill ??= await c.bill(LINES);
        await c.credit(bill, units);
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

test('rounding is taken up as before, and is no difference', async (t) => {
  const c = await company('Vietnam', 'MovingAverage');
  await c.receive([[3, 333.33]]);
  for (const left of [667, 333, 0]) {
    await c.send([[1, 333.33]]);
    t.equal((await c.now())[0], left, `${left} left in stock`);
  }
  t.equal((await c.now())[1], 0, 'no cost');
  const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['quantity'],
  })) as { quantity: number }[];
  t.equal(rows.length, 4, 'and no entry of its own');
  await c.close();
  t.end();
});
