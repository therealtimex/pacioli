/**
 * Issue 312: a customer's return asks what bills put on its units since the
 * sale. Each time it asks, that reads the company's stock once, however many
 * receipts the goods came from, and not at all when no bill found goods of
 * theirs gone. The reads are counted, not timed.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type When = 'no bill' | 'before the sale' | 'after the sale';

/** Goods in a return: one unit of each, a line each. */
const LINES = 4;

/** Posts a return of goods that came in `n` receipts; counts what it reads. */
async function readsOf(method: Any, n: number, when: When) {
  const g = (await goods(method, 'household')) as Any;
  const items: string[] = [];
  for (let i = 0; i < LINES; i++) items.push(await g.item());
  const each = LINES / n;
  const receipts: { doc: Any; of: string[] }[] = [];
  for (let i = 0; i < n; i++) {
    const of = items.slice(i * each, (i + 1) * each);
    const doc = await g.receive(
      of.map((item) => ({ item, quantity: 10, rate: 100000 })),
      '2026-12-01'
    );
    receipts.push({ doc, of });
  }
  const bills = async () => {
    for (const r of receipts)
      await g.billOf(
        r.doc,
        '2026-12-05',
        Object.fromEntries(r.of.map((item) => [item, {}]))
      );
  };
  const lines = (quantity: number) =>
    items.map((item) => ({
      item,
      location: g.location,
      quantity,
      rate: 150000,
    }));
  if (when === 'before the sale') await bills();
  const sale = await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-12-10') },
    lines(4)
  );
  if (when === 'after the sale') await bills();

  const count = { stock: 0, bills: 0 };
  const { db } = g.fyo;
  const read = db.getAllRaw;
  db.getAllRaw = function (schemaName: string, options: Any = {}) {
    const filters = options.filters ?? {};
    if (
      schemaName === 'StockLedgerEntry' &&
      !filters.item &&
      !filters.referenceName
    )
      count.stock += 1;
    if (schemaName === 'PurchaseInvoice' && !filters.name) count.bills += 1;
    return read.call(this, schemaName, options);
  };
  let back: Any;
  try {
    back = await g.post(
      'Shipment',
      { party: 'KH', date: day('2026-12-20'), returnAgainst: sale.name },
      lines(-1)
    );
  } finally {
    db.getAllRaw = read;
  }
  const cost = Math.round((await g.gl(back))['632'] ?? 0);
  return { ...count, cost };
}

for (const method of METHODS) {
  test(`${method}: a return reads the company once, not once per receipt`, async (t) => {
    for (const when of [
      'no bill',
      'before the sale',
      'after the sale',
    ] as When[]) {
      const one = await readsOf(method, 1, when);
      const four = await readsOf(method, LINES, when);
      const each = when === 'no bill' ? 100000 : 110000;
      t.equal(one.cost, -LINES * each, `${when}: one receipt, at its cost`);
      t.equal(
        four.cost,
        -LINES * each,
        `${when}: four receipts, each at its cost`
      );
      t.equal(four.stock, one.stock, `${when}: the same reads of the stock`);
      // A bill that found goods gone is read by itself, too.
      if (when === 'after the sale')
        t.ok(one.stock > 0, 'a bill that found goods gone has them read');
      else {
        t.equal(four.stock, 0, `${when}: the whole stock isn't read`);
        t.equal(four.bills, one.bills, `${when}: the same reads of the bills`);
      }
    }
  });
}

test('close', closeAll);
