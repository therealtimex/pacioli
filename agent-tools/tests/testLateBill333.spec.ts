/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 333: goods sold before their bill was entered come back before it is.
 * The bill's VAT went on the goods there when it was entered, so a sale after
 * it takes them at their own cost. The judge is a second company that entered
 * everything in the order of the days (keptVat330.ts). Synthetic.
 */
import test from 'tape';
import { stockValueTie } from 'models/inventory/stockReads';
import { ACCOUNTS, run, Step } from './keptVat330';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

const BILL: Step = { bill: {} };
const back = (n: number, on: number, of = 0): Step => ({
  back: n,
  of,
  date: `2026-12-${on}`,
});
const sale = (n: number, on: number): Step => ({
  sale: n,
  date: `2026-12-${on}`,
});
/** Name, steps in the order of entry, units received. */
const cases: [string, Step[], number][] = [
  ['8 of 9 sold, 1 back', [sale(8, 10), back(1, 11), BILL, sale(1, 26)], 9],
  ['4 of 10 sold, all back', [sale(4, 10), back(4, 11), BILL, sale(1, 26)], 10],
  [
    'back in two parts, two sales after',
    [sale(4, 10), back(1, 11), back(2, 12), BILL, sale(1, 26), sale(2, 27)],
    10,
  ],
  [
    'used first, then sold and back',
    [
      { issue: 3, date: '2026-12-09' },
      sale(4, 10),
      back(2, 11, 1),
      BILL,
      sale(1, 26),
    ],
    10,
  ],
  [
    'a debit note on the bill, then a sale',
    [
      sale(4, 10),
      back(4, 11),
      BILL,
      { note: 2, date: '2026-12-20' },
      sale(1, 26),
    ],
    10,
  ],
  [
    'nothing came back, a sale entered after the bill',
    [sale(4, 14), { bill: { date: '2026-12-05' } }, sale(6, 26)],
    10,
  ],
];

for (const m of METHODS) {
  for (const [name, steps, units] of cases)
    test(`${m}: ${name}`, async (t) => {
      const got = await run(m, units, 100000, steps);
      const right = await run(m, units, 100000, steps, true);
      t.deepEqual(got.books, right.books, ACCOUNTS.join(', '));
      // On each day too: the bill stands on its own.
      for (const on of ['05', '08', '09', '10', '11', '12', '20', '31']) {
        const x = await stockValueTie(got.g.fyo, `2026-12-${on}`);
        t.ok(x.ties, `${on}: ${x.stockValue.float} is ${x.ledger.float}`);
      }
    });
}

test('FIFO: a kept sale back in part before the bill again: off until all are sold', async (t) => {
  // The bill's entry names units by their place, so it can't leave out the
  // two that came back with their VAT (follow-up of issue 333).
  const steps: Step[] = [
    BILL,
    { sale: 4, date: '2026-12-10', invoiced: true },
    'cancel',
    back(2, 11),
    BILL,
  ];
  for (const [n, off] of [
    [1, 4167],
    [8, 0],
  ]) {
    const all = [...steps, sale(n, 26)];
    const got = await run('FIFO', 10, 100000, all);
    const right = await run('FIFO', 10, 100000, all, true);
    t.equal(right.books[632] - got.books[632], off, `${n} more sold`);
  }
});

test('close', closeAll);
