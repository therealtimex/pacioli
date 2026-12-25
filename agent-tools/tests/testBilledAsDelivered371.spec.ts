/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 371: goods go back before their bill, and the supplier bills what it
 * delivered, without the receipt's free goods or before those of another price.
 * It is then for as many units as were kept, but not for those: the goods
 * return says which went back. In every kind of company. Synthetic (shared rule
 * 9).
 */
import test from 'tape';
import { delivery, METHODS, Right } from './billPrices355';
import type { Line, Step } from './billPrices355';
import { company, COUNTRIES } from './linePrices358';
import type { Country } from './linePrices358';
import { closeAll } from './vatCompany287';

type Any = any;

/** What came in, and the papers after it; `r`: the VAT rate. */
const PAPERS: [string, Line[], (r: number) => Step[]][] = [
  [
    'without the free goods',
    [
      [10, 100],
      [2, 0],
    ],
    (r) => [
      ['send', [[2, 100]]],
      ['bill', [[10, 100, r]]],
      ['note', 0, [[2, 100, r]]],
    ],
  ],
  [
    'sold in between',
    [
      [10, 100],
      [2, 0],
    ],
    (r) => [
      ['send', [[2, 100]]],
      ['sell', 3],
      ['bill', [[10, 100, r]]],
      ['sell', 4],
      ['note', 0, [[2, 100, r]]],
    ],
  ],
  [
    'in two bills',
    [
      [10, 100],
      [2, 0],
    ],
    (r) => [
      ['send', [[2, 100]]],
      ['bill', [[6, 100, r]]],
      ['bill', [[4, 100, r]]],
    ],
  ],
  [
    'a line for each price, the one that went back first',
    [
      [1, 100],
      [1, 120],
    ],
    (r) => [
      ['send', [[1, 100]]],
      ['bill', [[1, 100, r]]],
      ['bill', [[1, 120, r]]],
      ['note', 0, [[1, 100, r]]],
    ],
  ],
  [
    'the note before the other bill',
    [
      [1, 100],
      [1, 120],
    ],
    (r) => [
      ['send', [[1, 100]]],
      ['bill', [[1, 100, r]]],
      ['note', 0, [[1, 100, r]]],
      ['bill', [[1, 120, r]]],
    ],
  ],
  [
    'three prices',
    [
      [5, 100],
      [3, 120],
      [2, 0],
    ],
    (r) => [
      ['send', [[1, 100]]],
      ['send', [[1, 120]]],
      [
        'bill',
        [
          [5, 100, r],
          [3, 120, r],
        ],
      ],
      [
        'note',
        0,
        [
          [1, 100, r],
          [1, 120, r],
        ],
      ],
    ],
  ],
  [
    'only the goods kept',
    [
      [10, 100],
      [2, 0],
    ],
    (r) => [
      ['send', [[2, 100]]],
      ['bill', [[8, 100, r]]],
    ],
  ],
  [
    'the free goods went back',
    [
      [10, 100],
      [2, 0],
    ],
    (r) => [
      ['send', [[2, 0]]],
      ['bill', [[10, 100, r]]],
    ],
  ],
];

for (const method of METHODS)
  for (const [kind, rate] of [
    ['household', 10],
    ['tt133', 0],
  ] as const)
    for (const [name, came, papers] of PAPERS)
      test(`${method}, ${kind}: ${name}`, async (t) => {
        const c = await delivery(method, came, kind);
        const right = new Right(came);
        for (const [i, s] of papers(rate).entries()) {
          await c.run(s);
          right.step(s);
          const [stock, cost, open] = await c.now();
          const now = [Math.round((stock + cost) * 100) / 100, open];
          t.deepEqual(now, right.now(), `step ${i + 1}: ${s[0]}`);
        }
        await closeAll();
      });

for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    test(`${country}, ${method}, no tax: without the free goods`, async (t) => {
      const c = await company(country, method);
      await c.receive([
        [10, 100],
        [2, 0],
      ]);
      await c.send([[2, 100]]);
      const bill = (await c.bill([[10, 100]])) as Any;
      t.deepEqual(await c.now(), [800, 0, 200], 'the supplier owes two');
      await c.credit(bill, [2]);
      t.deepEqual(await c.now(), [800, 0, 0], 'and has credited them');
      await c.close();
    });
