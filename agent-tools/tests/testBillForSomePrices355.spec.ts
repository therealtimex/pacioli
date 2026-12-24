/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 355: a bill for only some of the prices a receipt has the same goods
 * at. Its VAT goes on the goods that came in at its prices, and nothing stays
 * on 3389 once all is billed. Synthetic (shared rule 9).
 */
import test from 'tape';
import { openAfterReturns } from 'models/inventory/openAfterReturns';
import { openAfterBills } from 'models/inventory/openAfterBills';
import { stockValueTie } from 'models/inventory/stockReads';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { closeAll } from './vatCompany287';
import { delivery, METHODS, Right } from './billPrices355';
import type { Line, Method, Step } from './billPrices355';

const LAST = '2026-12-31';
const A: Line = [5, 100];
const B: Line = [5, 120];
const TWO = [A, B];
const FREE: Line[] = [
  [10, 100],
  [2, 0],
];
const THREE: Line[] = [
  [5, 100],
  [5, 110],
  [5, 120],
];

/** What came in, and what happened: after each step the books are right. */
const RIGHT: [string, Line[], Step[]][] = [
  [
    'the first, then the second',
    TWO,
    [
      ['bill', [A]],
      ['sell', 3],
      ['bill', [B]],
      ['sell', 7],
    ],
  ],
  [
    'the second, then the first',
    TWO,
    [
      ['bill', [B]],
      ['sell', 3],
      ['bill', [A]],
      ['sell', 7],
    ],
  ],
  [
    'all sold before any bill',
    TWO,
    [
      ['sell', 10],
      ['bill', [A]],
      ['bill', [B]],
    ],
  ],
  [
    'a bill after 6 are sold',
    TWO,
    [
      ['sell', 6],
      ['bill', [A]],
      ['bill', [B]],
      ['sell', 4],
    ],
  ],
  [
    'some of each on two bills',
    TWO,
    [
      [
        'bill',
        [
          [2, 100],
          [3, 120],
        ],
      ],
      ['sell', 6],
      [
        'bill',
        [
          [3, 100],
          [2, 120],
        ],
      ],
      ['sell', 4],
    ],
  ],
  [
    'two bill lines at one price',
    TWO,
    [
      [
        'bill',
        [
          [3, 100],
          [2, 100],
        ],
      ],
      [
        'bill',
        [
          [3, 120],
          [2, 120],
        ],
      ],
      ['sell', 10],
    ],
  ],
  [
    'the middle one of three',
    THREE,
    [
      ['bill', [[5, 110]]],
      ['sell', 10],
      ['bill', [A, B]],
      ['sell', 5],
    ],
  ],
  [
    '8% and 10% on one bill',
    TWO,
    [
      [
        'bill',
        [
          [5, 100, 8],
          [2, 120],
        ],
      ],
      ['sell', 4],
      ['bill', [[3, 120]]],
      ['sell', 6],
    ],
  ],
  [
    '8% and 10% on two bills',
    TWO,
    [
      ['bill', [[5, 100, 8]]],
      ['sell', 4],
      ['bill', [B]],
      ['sell', 6],
    ],
  ],
  [
    'free goods without a bill',
    FREE,
    [
      ['bill', [[10, 100]]],
      ['sell', 3],
      ['sell', 9],
    ],
  ],
  [
    'free goods on the bill go back',
    FREE,
    [
      ['bill', FREE],
      ['send', [[2, 0]]],
      ['sell', 10],
    ],
  ],
  [
    'a debit note between the bills',
    TWO,
    [
      ['bill', [A]],
      ['send', [[2, 100]]],
      ['note', 0, [[2, 100]]],
      ['bill', [B]],
      ['sell', 8],
    ],
  ],
  [
    'units kept whose bill was credited for those gone before it',
    [
      [5, 100],
      [3, 120],
    ],
    [
      ['send', [[2, 100]]],
      [
        'bill',
        [
          [2, 100],
          [3, 120],
        ],
      ],
      ['sell', 2],
      ['note', 0, [[2, 100]]],
      ['sell', 1],
      ['bill', [[3, 100]]],
      ['sell', 3],
    ],
  ],
  [
    'sold between them, too',
    TWO,
    [
      ['bill', [A]],
      ['send', [[2, 100]]],
      ['note', 0, [[2, 100]]],
      ['sell', 4],
      ['bill', [B]],
      ['sell', 4],
    ],
  ],
  [
    'back first, but billed',
    TWO,
    [
      ['send', [[2, 100]]],
      ['bill', [A]],
      ['note', 0, [[2, 100]]],
      ['bill', [B]],
      ['sell', 8],
    ],
  ],
  [
    'back first, and the rest billed',
    TWO,
    [
      ['send', [[1, 100]]],
      ['bill', [[4, 100], B]],
      ['sell', 9],
    ],
  ],
  [
    'goods without a bill go back',
    TWO,
    [
      ['bill', [A]],
      ['send', [[2, 120]]],
      ['bill', [[3, 120]]],
      ['sell', 8],
    ],
  ],
  [
    'one of each goes back',
    TWO,
    [
      ['bill', [A]],
      [
        'send',
        [
          [1, 100],
          [1, 120],
        ],
      ],
      ['note', 0, [[1, 100]]],
      ['bill', [[4, 120]]],
      ['sell', 8],
    ],
  ],
  [
    'a bill cancelled and entered again',
    TWO,
    [
      ['bill', [A]],
      ['bill', [B]],
      ['cancel', 1],
      ['sell', 3],
      ['bill', [B]],
      ['sell', 7],
    ],
  ],
];

for (const method of METHODS)
  for (const [name, came, steps] of RIGHT)
    test(`${method}: ${name}`, async (t) => {
      const c = await delivery(method, came);
      const right = new Right(came);
      for (const [i, s] of steps.entries()) {
        await c.run(s);
        right.step(s);
        const [stock, cost, open] = await c.now();
        const label = `${i + 1}. ${s[0]}`;
        t.deepEqual(
          [Math.round((stock + cost) * 1000) / 1000, open],
          right.now(),
          label
        );
      }
      t.equal((await c.now())[0], 0, 'none is left in stock');
      t.equal((await c.now())[2], 0, 'nothing stays on 3389');
      t.ok((await stockValueTie(c.fyo, LAST))!.ties);
      t.deepEqual(await openAfterReturns(c.fyo, LAST), []);
      t.deepEqual(await openAfterBills(c.fyo, LAST), [], 'nothing to name');
      t.deepEqual(await wrongAmounts(c.fyo), []);
      await closeAll();
    });

/** What is in stock and sold in between: whose VAT it is. */
const PINNED: [string, Line[], Step[], Record<Method, number[]>][] = [
  [
    '3 of the first are sold',
    TWO,
    [
      ['bill', [A]],
      ['sell', 3],
    ],
    { FIFO: [820, 330, -600], MovingAverage: [805, 345, -600] },
  ],
  [
    'the second is billed first',
    TWO,
    [
      ['bill', [B]],
      ['sell', 3],
    ],
    { FIFO: [860, 300, -500], MovingAverage: [812, 348, -500] },
  ],
  [
    '3 with 2 free goods',
    FREE,
    [
      ['bill', [[10, 100]]],
      ['sell', 3],
    ],
    { FIFO: [770, 330, 0], MovingAverage: [825, 275, 0] },
  ],
  [
    'the middle one, 10 sold',
    THREE,
    [
      ['bill', [[5, 110]]],
      ['sell', 10],
    ],
    { FIFO: [600, 1105, -1100], MovingAverage: [568.333, 1136.667, -1100] },
  ],
  [
    'after the note',
    TWO,
    [
      ['bill', [A]],
      ['send', [[2, 100]]],
      ['note', 0, [[2, 100]]],
    ],
    { FIFO: [930, 0, -600], MovingAverage: [930, 0, -600] },
  ],
];
for (const method of METHODS)
  for (const [name, came, steps, want] of PINNED)
    test(`${method}, in between: ${name}`, async (t) => {
      const c = await delivery(method, came);
      for (const s of steps) await c.run(s);
      t.deepEqual(await c.now(), want[method]);
      await closeAll();
    });

/** The receipt has VAT in its prices (110 and 121 for 100 and 110). */
const WITH: Line[] = [
  [5, 110],
  [5, 121],
];
const VAT_IN: [string, Line[], Line[][], number][] = [
  [
    'both on one bill',
    WITH,
    [
      [
        [5, 100],
        [5, 110],
      ],
    ],
    0,
  ],
  [
    'some of each',
    WITH,
    [
      [
        [3, 100],
        [2, 110],
      ],
      [
        [2, 100],
        [3, 110],
      ],
    ],
    0,
  ],
  ['the one that tells first', WITH, [[[5, 100]], [[5, 110]]], 0],
  // The first fits both ways: without VAT, and its draft says so.
  ['the other first', WITH, [[[5, 110]], [[5, 100]]], -55],
  [
    'the average is between',
    [
      [5, 99],
      [5, 121],
    ],
    [[[5, 110]], [[5, 90]]],
    0,
  ],
];
for (const method of METHODS)
  for (const [name, came, bills, open] of VAT_IN)
    test(`${method}, VAT in the receipt's prices: ${name}`, async (t) => {
      const c = await delivery(method, came);
      for (const b of bills) await c.run(['bill', b]);
      const all = came.reduce((n, [u, p]) => n + u * p, 0);
      t.deepEqual(await c.now(), [all - open, 0, open]);
      const named = await openAfterBills(c.fyo, LAST);
      t.deepEqual(
        named.map((x) => x.amount.float / 1000),
        open ? [open] : [],
        'and Month end names what stays'
      );
      await closeAll();
    });

test("VAT that is deducted isn't on goods, whichever is billed", async (t) => {
  for (const method of METHODS) {
    const c = await delivery(method, TWO, 'tt133');
    await c.run(['bill', [A]]);
    t.deepEqual(await c.now(), [1100, 0, -600]);
    await c.run(['bill', [B]]);
    t.deepEqual(await c.now(), [1100, 0, 0]);
    await closeAll();
  }
});

/** Other goods on the bill, for 50 with VAT on top, received at `price`. */
for (const method of METHODS)
  for (const [name, price, cost, open] of [
    ['dearer than on the receipt', 40, 1150 + 200, 5 * 15 - 600],
    ['with VAT in the price', 55, 1150 + 275, -600],
  ] as const)
    test(`${method}: other goods ${name} change nothing for these`, async (t) => {
      const c = await delivery(method, TWO);
      const other = (await c.g.item()) as string;
      const { fyo } = c;
      const receipt = await c.g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: c.date() },
        [
          ...TWO.map(([quantity, p]) => ({
            item: c.item,
            quantity,
            rate: p * 1000,
          })),
          { item: other, quantity: 5, rate: price * 1000 },
        ].map((l) => ({ location: c.g.location, ...l }))
      );
      const before = await c.now();
      await c.bill(
        [A],
        [
          {
            item: other,
            account: c.g.acc('3389'),
            quantity: 5,
            rate: 50000,
            tax: 'VAT-10-IN',
          },
        ],
        { backReference: receipt.name }
      );
      const after = await c.now();
      t.deepEqual(
        [
          after[0] - (before[0] - 1100 - 5 * price),
          after[2] - (before[2] + 1100 + 5 * price),
        ],
        [cost, open]
      );
      t.ok((await stockValueTie(fyo, LAST))!.ties);
      await closeAll();
    });

test('a discount, with one bill for each price', async (t) => {
  for (const method of METHODS) {
    const c = await delivery(method, TWO);
    for (const [, p] of TWO)
      await c.bill(
        [],
        [
          {
            item: c.item,
            account: c.g.acc('3389'),
            quantity: 5,
            rate: p * 1000,
            tax: 'VAT-10-IN',
            setItemDiscountAmount: false,
            itemDiscountPercent: 10,
          },
        ]
      );
    await c.run(['sell', 10]);
    t.deepEqual(await c.now(), [0, 1089, 0], method);
    await closeAll();
  }
});

test('more units at one price than came in at it: as before, for all of them', async (t) => {
  const c = await delivery('FIFO', TWO);
  await c.run(['bill', [[8, 100]]]);
  const [stock, , open] = await c.now();
  t.equal(stock + open, 1100 - 1100 + 880, 'nothing gets lost');
  t.ok((await stockValueTie(c.fyo, LAST))!.ties);
  await closeAll();
});

test('close', closeAll);
