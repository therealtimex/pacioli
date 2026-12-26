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
  /** Of them, those that the debit note takes off; else all. */
  noted?: number;
  sold?: number;
  issued?: number;
  /** Brought back by the customer. */
  back?: number;
  returned: number;
  /** Units of another delivery, never billed, in before the return. */
  others?: number;
  /** The same before the first: units, price, and how many are sold first. */
  first?: [units: number, price: number, sold?: number];
  /** The return in lines, of these units. */
  lines?: number[];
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
  // The row takes 40,417 out of the stock: 50,000 of price less 9,583 of VAT.
  'beside dearer goods, all gone': {
    ...{ first: [12, 200000], billed: 1, sold: 23, returned: 1 },
    want: [0, -2400000, 3610000, 0],
  },
  'back in two lines': {
    ...{ billed: 6, sold: 8, back: 1, returned: 5, lines: [2, 3] },
    want: [0, 0, 770000, 0],
    less: [0, 0, 630000, 0],
  },
  // 2 stay, at the cheapest price: the entry has a part of what was short.
  'some stay': {
    ...{ billed: 2, sold: 8, returned: 2 },
    want: [220000, 0, 880000, 0],
    less: [180000, 0, 720000, 0],
  },
  'some stay, back in two lines': {
    ...{ billed: 2, sold: 8, returned: 2, lines: [1, 1] },
    want: [220000, 0, 880000, 0],
    less: [180000, 0, 720000, 0],
  },
  'some sold, some issued': {
    ...{ billed: 6, sold: 4, issued: 4, returned: 4 },
    want: [0, 0, 440000, 440000],
    less: [0, 0, 360000, 360000],
  },
  'some sold, some issued, with a part of the bill left': {
    ...{ billed: 6, noted: 4, sold: 4, issued: 4, returned: 4 },
    want: [0, 0, 440000, 440000],
  },
  // The sold ones had less of the VAT than the stock was short of.
  'some sold, some issued, all of the bill off': {
    ...{ billed: 4, sold: 4, issued: 4, returned: 4 },
    want: [0, 0, 426666, 453334],
  },
  // The entry is for the price as well: 16,667, of which 13,333 are VAT.
  'some stay, beside cheaper goods': {
    ...{ first: [12, 50000], billed: 2, sold: 20, returned: 2 },
    want: [120000, -600000, 1580000, 0],
  },
  // It has 4,000 of the 13,333 that are short, for both lines together.
  'some stay, a small entry, two lines': {
    ...{ first: [8, 70000], billed: 2, sold: 16, returned: 2, lines: [1, 1] },
    want: [169333, -560000, 1490667, 0],
  },
  // Its own goods were only issued; the cost of goods sold is the others'.
  'issued, others sold': {
    ...{ first: [5, 100000, 5], billed: 6, issued: 8, returned: 4 },
    want: [0, -500000, 491765, 888235],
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
      if (x.first)
        await g.receive(
          [{ item: a, quantity: x.first[0], rate: x.first[1] }],
          '2026-11-30'
        );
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
      if (x.first?.[2]) await g.ship(a, '2026-12-02', x.first[2]);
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
      await g.noteOf(first, '2026-12-05', { [a]: x.noted ?? x.billed });
      if (x.others)
        await g.receive(
          [{ item: a, quantity: x.others, rate: 100000 }],
          '2026-12-05'
        );
      const { of } = AverageRests;
      if (x.old) AverageRests.of = () => Promise.resolve(null);
      try {
        if (x.lines)
          await g.post(
            'PurchaseReceipt',
            {
              party: 'NCC',
              date: day('2026-12-06'),
              returnAgainst: receipt.name,
            },
            x.lines.map((n) => ({
              ...{ item: a, location: g.location, rate: 100000 },
              quantity: -n,
            }))
          );
        else await g.sendBack(receipt, a, '2026-12-06', x.returned);
      } finally {
        AverageRests.of = of;
      }
      await bill(
        12 - x.returned - x.billed + (x.noted ?? x.billed),
        '2026-12-08'
      );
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

// 8 at one place, 4 of them billed, and 4 at another. 1 went back from there as
// 0.4.67 posted it, and left that place 1 unit's VAT short. The next return isn't for that:
// 10,000 of the last bill stay on goods received, not yet invoiced, as before.
test('right after a return posted before, from another place', async (t) => {
  const g = (await goods('MovingAverage', 'household')) as Any;
  const a = await g.item();
  const receipt = await g.receive(
    [
      { item: a, quantity: 8, rate: 100000, location: 'Kho 2' },
      { item: a, quantity: 4, rate: 100000 },
    ],
    '2026-12-01'
  );
  const bill = (quantity: number, on: string) =>
    g.post(
      'PurchaseInvoice',
      {
        ...{ party: 'NCC', date: day(on), account: g.acc('331') },
        backReference: receipt.name,
      },
      [
        {
          ...{ item: a, account: g.acc('3389'), rate: 100000 },
          ...{ tax: VAT, quantity },
        },
      ]
    );
  const back = (on: string, quantity: number, location: string) =>
    g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(on), returnAgainst: receipt.name },
      [{ item: a, location, quantity: -quantity, rate: 100000 }]
    );
  const first = await bill(4, '2026-12-02');
  await g.ship(a, '2026-12-03', 3);
  await g.ship(a, '2026-12-03', 4, 'Kho 2');
  await g.noteOf(first, '2026-12-04', { [a]: 4 });
  await g.receive([{ item: a, quantity: 20, rate: 100000 }], '2026-12-04');
  const { of } = AverageRests;
  AverageRests.of = () => Promise.resolve(null);
  try {
    await back('2026-12-05', 1, g.location);
  } finally {
    AverageRests.of = of;
  }
  await g.ship(a, '2026-12-06', 20);
  await back('2026-12-07', 3, 'Kho 2');
  await bill(8, '2026-12-08');
  const has = await g.balances('1561', '3389', '632');
  t.deepEqual(
    [has['1561'], has['3389'], has['632']],
    [110000, -1990000, 2760000]
  );
  t.ok((await stockValueTie(g.fyo, '2026-12-31')).ties, 'the stock ties');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
