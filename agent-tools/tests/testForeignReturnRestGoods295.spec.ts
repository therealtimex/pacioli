/**
 * Issue 295 with goods, in Vietnam: received, billed in USD from the receipt,
 * then sent back a unit at a time, each with its debit note. What the last
 * note takes of the rounding must not leave stock that the ledger doesn't
 * have (or the other way round). Synthetic.
 */
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';
import { day, goods } from './vatGoods287';

const CODES = ['1331', '1561', '3389', '331', '632', '711', '811', '642'];

/** As v0.4.55: nothing taken. */
async function asV0455<T>(run: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as Any;
  Object.defineProperty(proto, '_foreignRest', {
    configurable: true,
    get: () => undefined,
    set: () => undefined,
  });
  try {
    return await run();
  } finally {
    delete proto._foreignRest;
  }
}

for (const method of ['FIFO', 'MovingAverage'] as const)
  for (const taxGroup of [2, 3] as const)
    test(`issue 295: goods sent back, group ${taxGroup}, ${method}`, async (t) => {
      const g = await goods(method, taxGroup);
      await g.fyo.doc
        .getNewDoc('Party', {
          name: 'Ngoài',
          role: 'Supplier',
          currency: 'USD',
          defaultAccount: g.acc('331'),
        })
        .sync();
      const run = async (
        rate: number,
        exchangeRate: number,
        percent: number
      ) => {
        const before = await g.balances(...CODES);
        const name = await g.item();
        const cost = Math.round(rate * exchangeRate);
        const receipt = await g.post(
          'PurchaseReceipt',
          { party: 'Ngoài', date: day('2026-08-01') },
          [{ item: name, location: g.location, quantity: 3, rate: cost }]
        );
        const bill = (await (receipt as Any).getInvoice()) as Invoice;
        await bill.setMultiple({
          date: day('2026-08-03'),
          exchangeRate,
          account: g.acc('331'),
        });
        for (const l of bill.items as Doc[])
          await l.setMultiple({
            tax: 'VAT-10-IN',
            rate: g.fyo.pesa(rate),
            ...(percent ? { itemDiscountPercent: percent } : {}),
          });
        await bill.sync();
        await bill.submit();
        const rests: (string | null)[] = [];
        for (const d of ['04', '05', '06']) {
          await g.post(
            'PurchaseReceipt',
            {
              party: 'Ngoài',
              date: day(`2026-08-${d}`),
              returnAgainst: receipt.name,
            },
            [{ item: name, location: g.location, quantity: -1, rate: cost }]
          );
          const note = await g.noteOf(bill, `2026-08-${d}`, { [name]: 1 });
          rests.push((note.foreignRest as string) || null);
          const x = await g.tie();
          if (!x.ties)
            t.fail(
              `${rate} ${percent}%: stock ${x.stockValue.float}, ledger ${x.ledger.float}`
            );
        }
        const after = await g.balances(...CODES);
        const left = Object.fromEntries(
          CODES.map((c) => [c, after[c] - before[c]]).filter(([, v]) => v)
        );
        return { left, rests, worth: await g.worth(name) };
      };
      let before295 = 0;
      // At the moving average, stock that a discount lowered can't go back
      // at its receipt's price; not looked at here.
      for (const [rate, exchangeRate] of [
        [10.1, 26055],
        [33.33, 25431],
        [7.77, 25413],
      ])
        for (const percent of method === 'FIFO' ? [0, 5] : [0]) {
          const was = await asV0455(() => run(rate, exchangeRate, percent));
          const now = await run(rate, exchangeRate, percent);
          const label = `${rate} USD at ${exchangeRate}, ${percent}% off`;
          // The moving average can keep a đồng of its own; then none is taken.
          if (method === 'MovingAverage' && !now.rests.some(Boolean))
            t.deepEqual(now, was, `${label}: nothing taken, all as before`);
          else
            t.deepEqual(
              [now.left, now.worth],
              [{}, 0],
              `${label}: no account keeps a đồng, nor the stock`
            );
          if (Object.keys(was.left).length) before295++;
        }
      t.ok(before295 > 1, 'where a đồng or two stayed before');
      t.end();
    });
/**
 * Several receipts, each with its bill, no discount: a dong that a note takes
 * is on its line, and is no discount of the goods. Read as one, it went to the
 * cost of goods never sold (632).
 */
for (const [taxGroup, exchangeRate, receipts] of [
  [
    2,
    26055,
    [
      [38.91, 1, 2],
      [1.92, 1, 2],
      [7.85, 3, 2],
    ],
  ],
  [
    'household',
    25413,
    [
      [7.87, 3, 3],
      [53.52, 3, 2],
      [45.78, 4, 1],
    ],
  ],
] as [Any, number, [number, number, number][]][])
  test(`issue 295: goods of three receipts sent back, ${taxGroup}`, async (t) => {
    const g = await goods('FIFO', taxGroup);
    await g.fyo.doc
      .getNewDoc('Party', {
        name: 'Ngoài',
        role: 'Supplier',
        currency: 'USD',
        defaultAccount: g.acc('331'),
      })
      .sync();
    const run = async (backwards: boolean) => {
      const before = await g.balances(...CODES);
      const items = [await g.item(), await g.item()];
      const back: {
        bill: Invoice;
        receipt: Doc;
        item: string;
        cost: number;
      }[] = [];
      for (const [rate, ...quantities] of receipts) {
        const cost = Math.round(rate * exchangeRate);
        const receipt = await g.post(
          'PurchaseReceipt',
          { party: 'Ngoài', date: day('2026-08-01') },
          items.map((item, k) => ({
            item,
            location: g.location,
            quantity: quantities[k],
            rate: cost,
          }))
        );
        const bill = (await (receipt as Any).getInvoice()) as Invoice;
        await bill.setMultiple({
          date: day('2026-08-03'),
          exchangeRate,
          account: g.acc('331'),
        });
        for (const l of bill.items as Doc[])
          await l.setMultiple({ tax: 'VAT-10-IN', rate: g.fyo.pesa(rate) });
        await bill.sync();
        await bill.submit();
        items.forEach((item, k) => {
          for (let n = 0; n < quantities[k]; n++)
            back.push({ bill, receipt, item, cost });
        });
      }
      if (backwards) back.reverse();
      let took = 0;
      let untied = 0;
      for (const { bill, receipt, item, cost } of back) {
        await g.sendBack(receipt, item, '2026-08-05', 1, cost);
        const note = await g.noteOf(bill, '2026-08-06', { [item]: 1 });
        if (note.foreignRest) took++;
        if (!(await g.tie()).ties) untied++;
      }
      const after = await g.balances(...CODES);
      const left = Object.fromEntries(
        CODES.map((c) => [c, after[c] - before[c]]).filter(([, v]) => v)
      );
      return { left, took, untied };
    };
    for (const backwards of [false, true]) {
      const label = backwards ? 'the last first' : 'in order';
      const now = await run(backwards);
      t.ok(now.took, `${label}: notes took some (${now.took})`);
      t.equal(now.untied, 0, `${label}: the stock ties after each`);
      t.deepEqual(now.left, {}, `${label}: nothing is left on any account`);
    }
    t.end();
  });

test('close', async (t) => {
  await closeAll();
  t.end();
});
