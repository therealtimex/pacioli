/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 452: the same with goods at three prices, two of which went back.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { KINDS, sameEnd, start } from './billedBack452';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

test('452: three prices, the goods return from any of the notes', async (t) => {
  const prices = [100000, 120000, 150000];
  for (const method of METHODS)
    for (const kind of KINDS)
      for (const sold of [0, 3]) {
        const what = `${method}, ${kind}, ${sold} sold`;
        // Lines 1 and 3 go back first. The notes, then whose goods go back.
        const ends: number[][] = [];
        for (const [notes, last] of [
          [[1, 3, 2], 2],
          [[2, 1, 3], 2],
          [[2, 1, 3], 1],
          [[2, 1, 3], 3],
          [[2, 3, 1], 2],
        ] as [number[], number][]) {
          const b = await start(method, kind, { prices, billed: [4, 4, 4] });
          await b.back(1);
          await b.back(3);
          await b.bill();
          const made = new Map<number, string>();
          for (const line of notes) {
            const { name } = await b.note(line);
            await b.post(name, (await b.page(name)).id);
            made.set(line, name);
          }
          if (sold) await b.plainly(() => b.g.ship(b.item, '2026-11-11', sold));
          const way = `${what}, notes ${notes.join(' ')}, back ${last}`;
          await b.returned(made.get(last)!);
          ends.push(await b.books());
          sameEnd(t, ends.at(-1)!, ends[0], sold > 0, way);
          const asked = await b.end('2026-11-01', '2026-12-31');
          // Made from the first note, whose goods had gone: by the documents
          // those went back twice and the second's never, so it is asked.
          const isTwice = last === 1;
          t.deepEqual(
            asked?.map((x) => [x.note, x.amount]),
            isTwice ? [[made.get(2), undefined]] : undefined,
            `${way}: Month end asks ${isTwice ? 'about the second' : 'nothing'}`
          );
          await closeAll();
        }
      }
  t.end();
});

test('452: three prices, the goods of a note go back as those of another', async (t) => {
  const prices = [100000, 120000, 150000];
  for (const method of METHODS)
    for (const kind of KINDS) {
      const what = `${method}, ${kind}`;
      const b = await start(method, kind, { prices, billed: [4, 4, 4] });
      const first = await b.back(1);
      await b.bill();
      const notes: string[] = [];
      for (const line of [2, 3]) {
        const { name } = await b.note(line);
        await b.post(name, (await b.page(name)).id);
        notes.push(name);
      }
      const ends = () => b.end('2026-11-01', '2026-11-30');
      const pairs = async () => (await ends())?.map((x) => [x.note, x.back]);
      t.deepEqual(
        await pairs(),
        [[notes[0], first]],
        `${what}: the first note`
      );
      // The second line's goods: their note went for the first line's.
      await b.back(2, 1, '2026-11-12');
      const [x, ...more] = (await ends()) ?? [];
      t.deepEqual(
        [x?.note, x?.back, more.length],
        [notes[1], first, 0],
        `${what}: the note and the goods that are left, once`
      );
      const [, open] = await b.books();
      t.equal(open, 0, `${what}: nothing waits for a bill`);
      await closeAll();
    }
  t.end();
});
