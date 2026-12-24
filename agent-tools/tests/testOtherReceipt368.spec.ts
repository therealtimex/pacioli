/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 368: goods of a receipt that isn't billed yet went back, and another
 * receipt of the same goods is billed. Nothing is asked for before all is in,
 * and then what the page asks for puts 3389 right. From the verifier's rig.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { asksForEntry, METHODS, start, T10, WHO } from './backAtPrices368';
import type { Line } from './backAtPrices368';
import { closeAll } from './vatCompany287';

const billed = (tax?: string): Line[] => [
  [4, 100000, tax],
  [2, 120000, tax],
];
const waiting = (tax?: string): Line[] => [
  [5, 120000, tax],
  [6, 100000, tax],
];

for (const method of METHODS)
  for (const who of WHO)
    test(`${method}, ${who}: the other receipt is billed first`, async (t) => {
      for (const isNow of [false, true])
        for (const tax of [undefined, T10])
          for (const sold of [0, 2, 6]) {
            const label = `${isNow ? 'now' : 'as v0.4.53'}, ${
              tax ?? 'no VAT'
            }, ${sold} sold`;
            const a = await start(method, who, billed(tax));
            const b = await start(method, who, waiting(tax), {
              inside: a.g,
              of: a.item,
            });
            if (sold) await a.sell(sold, '2026-12-03');
            await b.send(0, 1, isNow, '2026-12-04');
            await a.bill(undefined, '2026-12-06');
            for (const x of [a, b])
              t.equal((await x.said()).amount, 0, `${label}: none named yet`);
            await b.bill(undefined, '2026-12-08');
            await b.note(0, 1, '2026-12-09');
            for (const x of [a, b]) {
              const { amount } = await x.said();
              if (amount) await x.entry(-amount, undefined, '2026-12-10');
            }
            t.equal(await a.open(), 0, `${label}: 3389 is right`);
            for (const x of [a, b])
              t.notOk(asksForEntry(await x.said()), `${label}: and it is all`);
            await closeAll();
          }
    });
