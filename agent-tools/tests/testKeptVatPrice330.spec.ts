/**
 * Issue 330: a bill entered again at another price than its receipt's leaves
 * its VAT on the account of goods received not yet billed, so a kept sale's
 * VAT counts once. The books are those of v0.4.47, whose figures these are.
 * The same for a cancelled bill with a discount. Synthetic.
 */
import test from 'tape';
import { ACCOUNTS, run, Step } from './keptVat330';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

/**
 * What is cancelled, what is entered, units sold (4 before the cancel); then
 * 1561, 632 and 3389.
 */
const cases: [object, object, number, number[]][] = [
  [{}, { rate: 95000 }, 4, [560000, 440000, 45000]],
  [{}, { rate: 105000 }, 4, [560000, 440000, 155000]],
  [{}, { rate: 95000 }, 10, [0, 1000000, 45000]],
  [{}, { rate: 105000 }, 10, [0, 1000000, 155000]],
  [{}, { rate: 95000, tax: null }, 4, [560000, 440000, -50000]],
  [{}, { rate: 105000, tax: null }, 4, [560000, 440000, 50000]],
  [{ off: 5 }, { rate: 95000 }, 4, [582000, 418000, 45000]],
  [{ off: 10 }, { rate: 90000 }, 4, [604000, 396000, -10000]],
  [{ off: 10 }, { rate: 90000 }, 10, [0, 1000000, -10000]],
  [{ off: 5 }, { rate: 95000 }, 10, [0, 1000000, 45000]],
  [{ off: 5 }, {}, 4, [642000, 458000, 0]],
  [{ off: 10 }, {}, 4, [664000, 436000, 0]],
  [{ rate: 95000 }, {}, 4, [660000, 440000, 0]],
  [{ rate: 105000 }, { rate: 95000 }, 4, [600000, 400000, 45000]],
];

for (const m of METHODS)
  for (const [first, again, sold, figures] of cases)
    test(`${m}: ${JSON.stringify(first)}, then ${JSON.stringify(
      again
    )}, ${sold} sold`, async (t) => {
      const steps: Step[] = [
        { bill: first },
        { sale: 4, date: '2026-12-10', invoiced: true },
        'cancel',
        ...(sold > 4 ? [{ sale: sold - 4, date: '2026-12-11' }] : []),
        { bill: again },
      ];
      const { books, ties } = await run(m, 10, 100000, steps);
      t.deepEqual(
        ['1561', '632', '3389'].map((k) => books[k]),
        figures,
        ACCOUNTS.join(', ')
      );
      t.ok(ties, 'the stock ties to 1561');
    });

test('close', closeAll);
