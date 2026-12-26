/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 404: at average cost, a debit note takes units off their bill, and
 * they go back with a whole unit's VAT (or discount), of which the stock had
 * only a share. The return takes the rest off the goods that are gone, so the
 * next bill puts all of its own there, and nothing stays on goods received,
 * not yet invoiced.
 */
import test from 'tape';
import { AverageRests } from 'models/inventory/averageRest';
import { stockValueTie } from 'models/inventory/stockReads';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

interface Case {
  billed: number;
  sold?: number;
  issued?: number;
  /** Brought back by the customer. */
  back?: number;
  returned: number;
  /** Units of another delivery, never billed, in before the return. */
  others?: number;
  /** The return as 0.4.67 posted it: without an entry of its own. */
  old?: true;
  /** 1561, 3389, and the goods sold and issued, with VAT. */
  want: number[];
  /** With 10% off instead; where it isn't the same case. */
  less?: number[];
}
const CASES: Record<string, Case> = {
  'all sold, one brought back': {
    ...{ billed: 1, sold: 12, back: 1, returned: 1 },
    want: [0, 0, 1210000, 0],
    less: [0, 0, 990000, 0],
  },
  'some sold, the others go back': {
    ...{ billed: 6, sold: 8, back: 1, returned: 5 },
    want: [0, 0, 770000, 0],
    less: [0, 0, 630000, 0],
  },
  'issued, the others go back': {
    ...{ billed: 6, issued: 8, returned: 4 },
    want: [0, 0, 0, 880000],
    less: [0, 0, 0, 720000],
  },
  'beside other goods': {
    ...{ billed: 1, sold: 12, back: 1, returned: 1, others: 20 },
    want: [2000000, -2000000, 1210000, 0],
  },
  'beside other goods, posted before': {
    ...{ billed: 1, sold: 12, back: 1, returned: 1, others: 20, old: true },
    want: [1990833, -1990833, 1210000, 0],
  },
};

for (const [what, x] of Object.entries(CASES))
  for (const kind of ['household', 'tt133'] as const) {
    const want = kind === 'tt133' ? x.less : x.want;
    if (!want) continue;
    test(`${what}, ${kind === 'tt133' ? 'a discount' : 'VAT'}`, async (t) => {
      const g = (await goods('MovingAverage', kind)) as Any;
      const a = await g.item();
      const more = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
      const receipt = await g.receive(
        [{ item: a, quantity: 12, rate: 100000 }],
        '2026-12-01'
      );
      const bill = (quantity: number, on: string) =>
        g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day(on),
            account: g.acc('331'),
            backReference: receipt.name,
          },
          [
            {
              ...{ item: a, account: g.acc('3389'), rate: 100000 },
              ...{ tax: VAT, quantity, ...more },
            },
          ]
        );
      const first = await bill(x.billed, '2026-12-02');
      if (x.sold) {
        const sale = await g.ship(a, '2026-12-03', x.sold);
        if (x.back)
          await g.post(
            'Shipment',
            { party: 'KH', date: day('2026-12-04'), returnAgainst: sale.name },
            [
              {
                ...{ item: a, location: g.location, rate: 150000 },
                quantity: -x.back,
              },
            ]
          );
      }
      if (x.issued) await g.issue(a, '2026-12-03', x.issued);
      await g.noteOf(first, '2026-12-05', { [a]: x.billed });
      if (x.others)
        await g.receive(
          [{ item: a, quantity: x.others, rate: 100000 }],
          '2026-12-05'
        );
      const { of } = AverageRests;
      if (x.old) AverageRests.of = () => Promise.resolve(null);
      try {
        await g.sendBack(receipt, a, '2026-12-06', x.returned);
      } finally {
        AverageRests.of = of;
      }
      await bill(12 - x.returned, '2026-12-08');
      const names = ['1561', '3389', '632', '6422'];
      const has = await g.balances(...names);
      t.deepEqual(
        names.map((n) => has[n] ?? 0),
        want
      );
      t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
      t.end();
    });
  }

test('close', async (t) => {
  await closeAll();
  t.end();
});
