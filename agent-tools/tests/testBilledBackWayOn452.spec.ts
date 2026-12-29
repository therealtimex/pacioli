/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 452: the missing debit note, then one goods return, from either note:
 * the books end as in the right order. Synthetic (shared rule 9).
 */
import test from 'tape';
import { KINDS, sameEnd, start } from './billedBack452';
import type { Kind } from './billedBack452';
import { refused } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

/** One of each goes back in the end; sold: units between, by hand. */
const WAYS = ['in order', 'its own', 'the other'] as const;
async function through(
  t: test.Test,
  method: typeof METHODS[number],
  kind: Kind,
  way: typeof WAYS[number],
  { units = 1, sold = 0 }
) {
  const b = await start(method, kind);
  const what = `${method}, ${kind}, ${units} units, ${sold} sold, ${way}`;
  const gone = await b.back(2, units);
  await b.bill();
  const noted = async (line: number) => {
    const { name } = await b.note(line, units);
    await b.post(name, (await b.page(name)).id);
    return name;
  };
  let [first, own] = ['', ''];
  if (way === 'in order') {
    own = await noted(2);
    first = await noted(1);
  } else {
    first = await noted(1);
    const { message } = await refused(() => b.forNote(first));
    t.ok(message.includes(gone), `${what}: names ${gone}: ${message}`);
    t.match(message, /the debit note for the goods of .* is missing/);
    own = await noted(2);
  }
  if (sold) await b.plainly(() => b.g.ship(b.item, '2026-11-11', sold));
  await b.returned(way === 'the other' ? own : first);
  t.equal(
    await b.end('2026-11-01', '2026-12-31'),
    undefined,
    `${what}: Month end has nothing to ask`
  );
  const books = await b.books();
  await closeAll();
  return books;
}

test('452: the goods return after both notes, from either', async (t) => {
  for (const method of METHODS)
    for (const kind of KINDS)
      for (const c of [{}, { units: 2 }, { sold: 3 }, { units: 2, sold: 3 }]) {
        const [right, ...others] = [
          await through(t, method, kind, 'in order', c),
          await through(t, method, kind, 'its own', c),
          await through(t, method, kind, 'the other', c),
        ];
        const what = `${method}, ${kind}, ${JSON.stringify(c)}`;
        t.deepEqual(others[1], others[0], `${what}: from either, the same`);
        sameEnd(t, others[0], right, 'sold' in c, what);
      }
  t.end();
});
