/**
 * Issue 358: goods go back to the supplier at the price of their own line, in
 * every country, whichever document comes first. When goods, bill and debit
 * note are all in, nothing stays on goods received, not yet billed. Synthetic
 * (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { company, COUNTRIES, METHODS } from './linePrices358';
import type { Country, Line, Method } from './linePrices358';

const TWO: Line[] = [
  [5, 100000],
  [5, 120000],
];
const FREE: Line[] = [
  [10, 100000],
  [2, 0],
];
/** Lines, units of each that go back, sold before; stock and cost at the end. */
const TABLE: [string, Line[], number[], number, Record<Method, number[]>][] = [
  [
    'two prices, the first line',
    TWO,
    [2, 0],
    3,
    { FIFO: [600000, 300000], MovingAverage: [562500, 337500] },
  ],
  [
    'two prices, the second line',
    TWO,
    [0, 2],
    3,
    { FIFO: [560000, 300000], MovingAverage: [537500, 322500] },
  ],
  [
    'free goods, paid ones go back',
    FREE,
    [2, 0],
    0,
    { FIFO: [800000, 0], MovingAverage: [800000, 0] },
  ],
  [
    'free goods, the free ones go back',
    FREE,
    [0, 2],
    0,
    { FIFO: [1000000, 0], MovingAverage: [1000000, 0] },
  ],
  [
    'free goods, 9 sold before paid ones go back',
    FREE,
    [2, 0],
    9,
    { FIFO: [0, 800000], MovingAverage: [80000, 720000] },
  ],
];
/** B: the bill, R: the goods return, N: the debit note, K: a bill for the rest. */
const ORDERS = ['BRN', 'RBN', 'BNR', 'RK'];

for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    for (const [label, lines, back, sold, right] of TABLE)
      test(`${country}, ${method}: ${label}`, async (t) => {
        for (const order of ORDERS) {
          const c = await company(country, method);
          await c.receive(lines);
          if (sold) await c.sell(sold);
          let bill: Doc | undefined;
          for (const step of order)
            if (step === 'B') bill = await c.bill(lines);
            else if (step === 'K')
              await c.bill(lines.map(([n, rate], i) => [n - back[i], rate]));
            else if (step === 'R')
              await c.send(lines.map(([, rate], i) => [back[i], rate]));
            else await c.credit(bill!, back);
          t.deepEqual(
            await c.now(),
            [...right[method], 0],
            `${country}, ${method}, ${label}: ${order}`
          );
          await c.close();
        }
      });
