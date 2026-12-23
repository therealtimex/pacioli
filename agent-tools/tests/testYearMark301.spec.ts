/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 301: the two value-only entries that move a bill's part for goods
 * that left in a later year. The first changes the units that leave later,
 * inside their lot; the second changes the same ones back, before any leaves
 * on its day. So every other sale costs what it would have. The rows are
 * written by hand here. Synthetic (shared rule 9).
 */
import test from 'tape';
import { stockValueTie } from 'models/inventory/stockReads';
import type { Doc } from 'fyo/model/doc';
import { closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const YEAR_END = '2026-12-31';
const LATER = '2027-06-30';

/** One entry of the pair: `value` on the stock, the opposite on 632. */
async function entry(
  g: Goods,
  item: string,
  receipt: Doc,
  date: string,
  value: number,
  units: number,
  year: { move?: string; part: 'first' | 'second'; after?: number }
) {
  const p = (n: number) => g.fyo.pesa(n);
  const j = g.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day(date),
  });
  const [up, down] = value > 0 ? ['1561', '632'] : ['632', '1561'];
  const amount = p(Math.abs(value));
  await j.append('accounts', { account: g.acc(up), debit: amount });
  await j.append('accounts', { account: g.acc(down), credit: amount });
  await j.sync();
  await j.submit();
  await g.fyo.doc
    .getNewDoc('StockLedgerEntry', {
      date: day(date),
      item,
      location: g.location,
      batch: null,
      serialNumber: null,
      quantity: 0,
      rate: p(0),
      value: p(value),
      lots: JSON.stringify([
        {
          source: `PurchaseReceipt:${receipt.name!}`,
          quantity: units,
          year: { move: j.name, ...year },
        },
      ]),
      referenceType: 'JournalEntry',
      referenceName: j.name,
    })
    .sync();
  return j;
}

const cost = async (g: Goods, d: Doc) => (await g.gl(d))['632'];
const stock = async (g: Goods, on: string) => {
  const x = await stockValueTie(g.fyo, on);
  return [x.stockValue.float, x.ledger.float];
};

for (const m of METHODS) {
  /** 10 at 100,000, some sold in January, then December's bill with 10% off. */
  const start = async (sold: number, december = 0) => {
    const g = await goods(m);
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    // Dated after the bill, in its year: these leave before January's.
    if (december) await g.ship(a, '2026-12-31', december);
    const sale = await g.ship(a, '2027-01-02', sold);
    await g.billOf(r, '2026-12-30', {
      [a]: { tax: null, itemDiscountPercent: 10 },
    });
    return { g, a, r, sale };
  };
  const pair = async (
    { g, a, r }: Awaited<ReturnType<typeof start>>,
    units: number,
    after: number
  ) => {
    const v = 10000 * units;
    const one = await entry(g, a, r, '2026-12-30', -v, units, {
      part: 'first',
      after,
    });
    return await entry(g, a, r, '2027-01-02', v, units, {
      move: one.name!,
      part: 'second',
    });
  };

  test(`#301 ${m}: 4 of 10 sold in January`, async (t) => {
    const c = await start(4);
    const { g, a } = c;
    t.deepEqual(await stock(g, YEAR_END), [940000, 940000], 'before');
    await pair(c, 4, 0);
    t.deepEqual(await stock(g, YEAR_END), [900000, 900000], 'at the year end');
    t.deepEqual(await stock(g, LATER), [540000, 540000], 'after January');
    const next = await g.ship(a, '2027-01-10', 3);
    t.equal(await cost(g, next), 270000, 'the next sale at the price less 10%');
    const last = await g.ship(a, '2027-01-11', 3);
    t.equal(await cost(g, last), 270000, 'and the last');
    t.deepEqual(await stock(g, LATER), [0, 0]);
  });

  test(`#301 ${m}: 2 sold in December after the bill's day, 4 in January`, async (t) => {
    const c = await start(4, 2);
    const { g, a } = c;
    await pair(c, 4, 2);
    // December's 2 posted 100,000 each: their part stays in its own year.
    t.deepEqual(await stock(g, YEAR_END), [720000, 720000]);
    t.deepEqual(await stock(g, LATER), [360000, 360000]);
    const next = await g.ship(a, '2027-01-10', 4);
    t.equal(await cost(g, next), 360000);
  });

  test(`#301 ${m}: all 10 sold in January, then more came`, async (t) => {
    const c = await start(10);
    const { g, a } = c;
    await pair(c, 10, 0);
    t.deepEqual(await stock(g, YEAR_END), [900000, 900000]);
    t.deepEqual(await stock(g, LATER), [0, 0]);
    await g.receive([{ item: a, quantity: 5, rate: 100000 }], '2027-01-05');
    const next = await g.ship(a, '2027-01-10', 3);
    t.equal(await cost(g, next), 300000, 'the new goods at their own price');
  });

  test(`#301 ${m}: the second finds the first's units, not the lot's head`, async (t) => {
    const c = await start(4);
    const { g, a } = c;
    // Units 3 to 6, with 1 and 2 still there in January.
    await pair(c, 4, 2);
    t.deepEqual(await stock(g, YEAR_END), [900000, 900000]);
    const next = await g.ship(a, '2027-01-10', 2);
    t.equal(await cost(g, next), 180000, 'units 5 and 6 as the bill left them');
    t.deepEqual(await stock(g, LATER), [360000, 360000]);
  });

  test(`#301 ${m}: a sale dated back into December after both`, async (t) => {
    const c = await start(4);
    const { g, a } = c;
    await pair(c, 4, 0);
    const back = await g.ship(a, '2026-12-31', 3);
    t.equal(await cost(g, back), 270000);
    const next = await g.ship(a, '2027-01-10', 3);
    t.equal(await cost(g, next), 270000);
    t.deepEqual(await stock(g, LATER), [0, 0]);
  });
}

test('close', closeAll);
