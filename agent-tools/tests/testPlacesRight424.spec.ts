/**
 * Issue 424: a goods receipt can put an item in two places at different prices,
 * and its bill's VAT or discount is then not the same on a unit of each. At
 * average cost Month end counts each place's own part: it says nothing about
 * books that are right, and still names an amount in the wrong place. Synthetic.
 */
import test from 'tape';
import { wrongAmountList } from '../wrongAmounts';
import { knexOf } from './dbFailures';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const END = '2026-11-30';
const HERE = 'Stores';
const THERE = 'Kho 2';
type Line = { units: number; price: number; off?: number };

/** Goods of one receipt: the first line came in here, the second there. */
async function twoPlaces(
  kind: 'household' | 'tt133',
  [here, there]: [Line, Line]
) {
  const g = await goods('MovingAverage', kind);
  const { fyo } = g;
  if (!(await fyo.db.exists('Location', THERE)))
    await fyo.doc.getNewDoc('Location', { name: THERE }).sync();
  const item = await g.item();
  const lines = [
    { ...here, location: g.location },
    { ...there, location: THERE },
  ];
  const receipt = await g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: day('2026-11-02') },
    lines.map(({ units, price, location }) => ({
      ...{ item, location, quantity: units, rate: price },
    }))
  );
  return {
    /** Of its own lines, or of `units` at a price in lines of another kind. */
    bill: (own: Line[] = lines, date = '2026-11-03') =>
      g.post(
        'PurchaseInvoice',
        {
          ...{ party: 'NCC', date: day(date) },
          ...{ account: g.acc('331'), backReference: receipt.name },
        },
        own.map(({ units, price, off }) => ({
          ...{ item, account: g.acc('3389'), quantity: units, rate: price },
          ...{ tax: VAT, ...(off ? { itemDiscountPercent: off } : {}) },
        }))
      ),
    sell: (date: string, units: number, from = g.location) =>
      g.ship(item, date, units, from),
    /** A customer brings one back. */
    comesBack: (date: string, sale: string) =>
      g.post(
        'Shipment',
        { party: 'KH', returnAgainst: sale, date: day(date) },
        [{ item, location: g.location, quantity: -1, rate: 150000 }]
      ),
    /** One goes back to the supplier. */
    sendBack: (date: string) =>
      g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: day(date), returnAgainst: receipt.name },
        [{ item, location: g.location, quantity: -1, rate: here.price }]
      ),
    move: (date: string, units: number) =>
      g.post(
        'StockMovement',
        { movementType: 'MaterialTransfer', date: day(date) },
        [
          {
            ...{ item, quantity: units, rate: 0 },
            ...{ fromLocation: g.location, toLocation: THERE },
          },
        ]
      ),
    worth: async () => [await g.worth(item), await g.worth(item, THERE)],
    /** `amount` of the bill's part put from one place into the other. */
    putWrong: async (amount: number) => {
      const knex = await knexOf(fyo);
      const rows = (await knex('StockLedgerEntry')
        .where({ item, quantity: 0, referenceType: 'PurchaseInvoice' })
        .select('name', 'location', 'value')) as Any[];
      for (const [location, more] of [
        [g.location, amount],
        [THERE, -amount],
      ] as const) {
        const row = rows.find((r) => r.location === location)!;
        await knex('StockLedgerEntry')
          .where({ name: row.name as string })
          .update({ value: String(Number(row.value) + more) });
      }
    },
    /** What Month end says is off, by place; nothing when it is silent. */
    off: async () => {
      const list = await wrongAmountList(fyo, END);
      return (list?.lines ?? []).map((l) => [
        l.state,
        ...l.stock.map((s) => [
          s.location === g.location ? HERE : s.location,
          Math.round(Number(s.booked) - Number(s.right)),
        ]),
      ]);
    },
  };
}

const CASES = [
  {
    // VAT that isn't deducted: 45,000 on 5 at 90,000, 24,000 on 3 at 80,000.
    named: 'VAT, two prices',
    kind: 'household',
    lines: [
      { units: 5, price: 90000 },
      { units: 3, price: 80000 },
    ],
    worth: [495000, 264000],
  },
  {
    // A discount of 10% on the second line only: 32,000 of 320,000.
    named: 'a discount on one line',
    kind: 'tt133',
    lines: [
      { units: 4, price: 80000 },
      { units: 4, price: 80000, off: 10 },
    ],
    worth: [320000, 288000],
  },
] as const;

for (const { named, kind, lines, worth } of CASES) {
  const pair = [...lines] as [Line, Line];

  test(`right in each place: Month end is silent (${named})`, async (t) => {
    const x = await twoPlaces(kind, pair);
    await x.bill();
    t.deepEqual(await x.worth(), [...worth], 'each has its own line’s part');
    t.deepEqual(await x.off(), [], 'nothing is said');
    await x.sell('2026-11-05', 1);
    await x.sell('2026-11-06', 1, THERE);
    t.deepEqual(await x.off(), [], 'nor after sales from both');
    await x.move('2026-11-08', 1);
    await x.sell('2026-11-09', 1, THERE);
    t.deepEqual(await x.off(), [], 'nor after goods were moved and sold');
    await closeAll();
    t.end();
  });

  test(`sold before the bill came (${named})`, async (t) => {
    const x = await twoPlaces(kind, pair);
    await x.sell('2026-11-02', 2);
    await x.bill();
    t.deepEqual(await x.off(), [], 'nothing is said');
    await closeAll();
    t.end();
  });
}

test('an amount in the wrong place is named, to the dong', async (t) => {
  const x = await twoPlaces('household', [...CASES[0].lines]);
  await x.bill();
  await x.putWrong(1000);
  t.deepEqual(await x.off(), [['open', [HERE, 1000], [THERE, -1000]]]);
  await closeAll();
  t.end();
});

test('a free line: the other place has all of the VAT', async (t) => {
  const x = await twoPlaces('household', [
    { units: 5, price: 90000 },
    { units: 3, price: 0 },
  ]);
  await x.bill();
  t.deepEqual(await x.worth(), [495000, 0]);
  t.deepEqual(await x.off(), []);
  await closeAll();
  t.end();
});

for (const [named, bills] of [
  ['one line for all', [[{ units: 10, price: 100000 }]]],
  [
    'two bills of a half each',
    [[{ units: 5, price: 100000 }], [{ units: 5, price: 100000 }]],
  ],
] as [string, Line[][]][])
  test(`one price in both places, ${named}: all is as before`, async (t) => {
    const x = await twoPlaces('household', [
      { units: 4, price: 100000 },
      { units: 6, price: 100000 },
    ]);
    for (const [i, own] of bills.entries())
      await x.bill(own, `2026-11-0${3 + i}`);
    t.deepEqual(await x.worth(), [440000, 660000], 'the same on each unit');
    await x.sell('2026-11-06', 1);
    await x.move('2026-11-07', 1);
    t.deepEqual(await x.off(), [], 'silent after a unit was moved');
    await x.sell('2026-11-08', 2, THERE);
    t.deepEqual(await x.off(), [], 'and sold there');
    await x.putWrong(1000);
    t.deepEqual(
      await x.off(),
      [['open', [HERE, 1000], [THERE, -1000]]],
      'a wrong amount is named'
    );
    await closeAll();
    t.end();
  });

const TWO: [Line, Line] = [...CASES[0].lines];

test('goods moved before the bill: Month end is silent', async (t) => {
  const x = await twoPlaces('household', TWO);
  await x.move('2026-11-02', 1);
  await x.bill();
  t.deepEqual(await x.off(), [], 'nothing is said');
  await closeAll();
  t.end();
});

test('two bills for two prices, nothing went back: as before', async (t) => {
  const x = await twoPlaces('household', TWO);
  await x.bill([TWO[0]]);
  await x.bill([TWO[1]], '2026-11-04');
  await x.sell('2026-11-06', 1);
  t.deepEqual(await x.off(), [], 'nothing is said');
  await closeAll();
  t.end();
});

type Two = Awaited<ReturnType<typeof twoPlaces>>;

test('one price in both places: goods back are no reason', async (t) => {
  const x = await twoPlaces('household', [TWO[0], { ...TWO[1], price: 90000 }]);
  await x.bill();
  await x.sendBack('2026-11-05');
  const sale = await x.sell('2026-11-06', 1);
  await x.comesBack('2026-11-07', sale.name!);
  await x.move('2026-11-08', 1);
  t.deepEqual(await x.off(), [], 'nothing is said, as before');
  await closeAll();
  t.end();
});

const CANT: [string, (x: Two) => Promise<unknown>][] = [
  ['a part is billed', (x) => x.bill([{ ...TWO[0], units: 4 }, TWO[1]])],
  [
    'goods went back before the bill',
    async (x) => {
      await x.sendBack('2026-11-02');
      await x.bill([{ ...TWO[0], units: 4 }, TWO[1]]);
    },
  ],
  [
    'goods went back after it',
    async (x) => {
      await x.bill();
      await x.sendBack('2026-11-05');
    },
  ],
  [
    'a customer brought one back',
    async (x) => {
      await x.bill();
      const sale = await x.sell('2026-11-05', 1);
      await x.comesBack('2026-11-06', sale.name!);
    },
  ],
];
for (const [named, live] of CANT)
  test(`it can't tell where ${named}`, async (t) => {
    const x = await twoPlaces('household', TWO);
    await live(x);
    await x.move('2026-11-08', 1);
    const off = await x.off();
    t.deepEqual(
      [off.length, off[0]?.[0]],
      [1, 'cantTell'],
      JSON.stringify(off)
    );
    await closeAll();
    t.end();
  });
