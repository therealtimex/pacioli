/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-var-requires */
/**
 * Issue 355: bills for some of a receipt's prices that an earlier version
 * posted. Their VAT stayed on 3389, or their discount went on other units than
 * those of their price. They stay as they are; what comes after goes on from
 * what they posted. The figures are those of files that v0.4.53 made.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { BillParts } from 'models/inventory/billParts';
import { billableAgain } from 'models/inventory/billedAgain';
import { openAfterBills } from 'models/inventory/openAfterBills';
import { asBefore as returnsAsBefore } from './linePrices358';
import { closeAll } from './vatCompany287';
import { delivery, METHODS } from './billPrices355';
import type { Line, Method, Step } from './billPrices355';

type Any = any;
const LAST = '2026-12-31';

/** As a version before issues 355 and 358 posted it. */
async function asBefore<T>(post: () => Promise<T>): Promise<T> {
  const undo: (() => void)[] = [];
  const patch = (its: Any, name: string, to: unknown) => {
    const was = its[name];
    its[name] = to;
    undo.push(() => (its[name] = was));
  };
  const { add } = BillParts.prototype as Any;
  patch(require('models/inventory/receiptPrices'), 'atLinePrices', () =>
    Promise.resolve(null)
  );
  // Issue 421: nor by the lines of a bill that has goods still to come.
  patch(
    require('models/inventory/receiptPrices'),
    'linesOfReceipt',
    () => null
  );
  patch(require('models/inventory/noteLines'), 'unitsByPrice', () => null);
  patch(
    require('models/inventory/averagePrices'),
    'billedSome',
    (_: unknown, lines: unknown[]) => ({ back: lines.map(() => 0), freed: 0 })
  );
  patch(BillParts.prototype, 'add', function (this: BillParts, e: Any) {
    return add.call(this, { ...e, isEven: false });
  });
  try {
    return await returnsAsBefore(post);
  } finally {
    undo.forEach((f) => f());
  }
}

const TWO: Line[] = [
  [5, 100],
  [5, 120],
];
const one = (price: number): Step => ['bill', [[5, price]]];
type Now = [number, number, number];
/** What came in, the old steps, those after, and Month end's amount. */
const CASES: [string, Line[], Step[], Now, [Step, Now, Now?][], number][] = [
  ['two bills', TWO, [one(100), one(120)], [1100, 0, 110], [], 110],
  [
    'a second bill by the rule',
    TWO,
    [one(100)],
    [1100, 0, -550],
    [[one(120), [1160, 0, 50]]],
    50,
  ],
  [
    '100 and 110, whose bill fits both ways',
    [
      [5, 100],
      [5, 110],
    ],
    [one(100), one(110)],
    [1050, 0, 105],
    [],
    105,
  ],
  [
    'prices with VAT',
    [
      [5, 110],
      [5, 121],
    ],
    [one(110), one(100)],
    [1155, 0, 0],
    [],
    0,
  ],
  [
    'free goods',
    [
      [10, 100],
      [2, 0],
    ],
    [['bill', [[10, 100]]]],
    [1000, 0, 100],
    [],
    100,
  ],
  [
    'its debit note takes its VAT off 3389',
    TWO,
    [one(100), ['send', [[2, 100]]], ['note', 0, [[2, 100]]]],
    [880, 0, -550],
    [[one(120), [940, 0, 50], [916, 0, 74]]],
    0,
  ],
];
for (const method of METHODS)
  for (const [name, came, old, then, steps, left] of CASES)
    test(`${method}, billed before this rule: ${name}`, async (t) => {
      const c = await delivery(method, came);
      await asBefore(async () => {
        for (const s of old) await c.run(s);
      });
      t.deepEqual(await c.now(), then, 'as the earlier version posted it');
      for (const [s, fifo, average] of steps) {
        await c.run(s);
        const right = method === 'FIFO' ? fifo : average ?? fifo;
        t.deepEqual(await c.now(), right, s[0]);
      }
      if (left) {
        const named = await openAfterBills(c.fyo, LAST);
        t.deepEqual(
          named.map((x) => [x.receipt, x.amount.float / 1000]),
          [[c.receipt.name, left]],
          'Month end names it'
        );
        // As Month end says: cancel all bills, then enter them again.
        const all = c.bills.length;
        for (let i = all - 1; i >= 0; i--) await c.run(['cancel', i]);
        const bills = [...old, ...steps.map((x) => x[0])];
        for (const s of bills) if (s[0] === 'bill') await c.run(s);
        t.equal((await c.now())[2], 0, 'and nothing is left');
        t.deepEqual(await openAfterBills(c.fyo, LAST), []);
      }
      await closeAll();
    });

/*
 * A company that deducts the VAT, bills with 10% off. The earlier version put
 * the first one's discount on the units in stock first, whatever its price;
 * the second one's is then on the others.
 */
const DISCOUNT: Record<Method, [Now, Now, Now]> = {
  FIFO: [
    [550, 500, -600],
    [550, 440, 0],
    [0, 990, 0],
  ],
  MovingAverage: [
    [500, 550, -600],
    [500, 490, 0],
    [0, 990, 0],
  ],
};
for (const method of METHODS)
  test(`${method}: a discount from before this rule, then the other bill`, async (t) => {
    const c = await delivery(method, TWO, 'tt133');
    const off = { setItemDiscountAmount: false, itemDiscountPercent: 10 };
    const bill = async (price: number) =>
      c.bills.push(
        await c.bill(
          [],
          [
            {
              item: c.item,
              account: c.g.acc('3389'),
              quantity: 5,
              rate: price * 1000,
              tax: 'VAT-10-IN',
              ...off,
            },
          ]
        )
      );
    await c.run(['sell', 5]);
    await asBefore(() => bill(100));
    const got = [await c.now()];
    await bill(120);
    got.push(await c.now());
    await c.run(['sell', 5]);
    got.push(await c.now());
    t.deepEqual(got, DISCOUNT[method]);
    await closeAll();
  });

/*
 * Goods went back, and the earlier version put a bill for one of each price on
 * the first units of the lot. The last bill is for all the rest: it takes no
 * difference between the prices along.
 */
for (const method of METHODS)
  test(`${method}: goods back, a bill before this rule, then the last`, async (t) => {
    const c = await delivery(method, [
      [3, 100],
      [3, 120],
    ]);
    const both: Step = [
      'bill',
      [
        [1, 100],
        [1, 120],
      ],
    ];
    await c.run(['send', [[1, 100]]]);
    await c.run(['send', [[1, 120]]]);
    await asBefore(() => c.run(both));
    t.deepEqual(await c.now(), [462, 0, -220]);
    await c.run(both);
    t.deepEqual(await c.now(), [484, 0, 0]);
    await closeAll();
  });

/** Which way an old bill fitted, its receipt's other bill tells. */
test('billed before this rule at prices with VAT: what is left to draft', async (t) => {
  const c = await delivery('FIFO', [
    [5, 110],
    [5, 121],
  ]);
  await asBefore(async () => {
    await c.run(['bill', [[5, 110]]]);
    await c.run(['bill', [[3, 100]]]);
  });
  const { at } = await billableAgain(c.fyo, c.receipt.name!);
  t.deepEqual(
    [...at.values()],
    [
      [
        { price: 110000, told: 5, units: 2 },
        { price: 121000, told: 5, units: 0 },
      ],
    ]
  );
  await closeAll();
});

test('close', closeAll);
