/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 366 and 368: receipts off by the same amount, each with an entry of
 * its own, on one side or on both; then random entries, with and without a
 * number. From the verifier's rigs. Synthetic (shared rule 9).
 */
import test from 'tape';
import { asksForEntry, METHODS, start } from './backAtPrices368';
import type { Books, Line, Who } from './backAtPrices368';
import { closeAll } from './vatCompany287';

const lines = (tax?: string): Line[] => [
  [5, 100000, tax],
  [5, 120000, tax],
];
/** Which line's goods went back, and how many: before v0.4.54, and noted. */
type Back = [line: number, units: number];

async function receipts(
  method: typeof METHODS[number],
  who: Who,
  tax: string | undefined,
  isSame: boolean,
  backs: Back[]
) {
  const all: Books[] = [];
  for (const [line, units] of backs) {
    const first = all[0];
    const x = await start(method, who, lines(tax), {
      ...(first ? { inside: first.g } : {}),
      ...(first && isSame ? { of: first.item } : {}),
    });
    await x.bill();
    await x.send(line, units);
    await x.note(line, units);
    all.push(x);
  }
  return all;
}

const SETS: Record<string, Back[]> = {
  'one on each side': [
    [1, 2],
    [0, 2],
  ],
  'two against one': [
    [1, 1],
    [1, 1],
    [0, 2],
  ],
  'both on one side': [
    [1, 2],
    [1, 2],
  ],
  'two on one side, one on the other': [
    [1, 1],
    [0, 1],
    [1, 1],
  ],
};

for (const method of METHODS)
  for (const [set, backs] of Object.entries(SETS))
    test(`${method}, ${set}: each entry as asked, and none again`, async (t) => {
      for (const who of ['household', 2, 'tt133'] as Who[])
        for (const tax of [undefined, 'VAT-10-IN'])
          for (const isSame of [true, false]) {
            const all = await receipts(method, who, tax, isSame, backs);
            const label = `${who} ${tax ?? 'no VAT'} ${
              isSame ? 'same goods' : 'own goods'
            }`;
            const amounts: number[] = [];
            for (const x of all) amounts.push((await x.said()).amount);
            for (const [i, x] of all.entries()) {
              if (!amounts[i]) continue;
              await x.entry(-amounts[i]);
              const now: number[] = [];
              for (const y of all) now.push((await y.said()).amount);
              t.deepEqual(
                now,
                amounts.map((a, k) => (k > i ? a : 0)),
                `${label}: after the entry for ${x.receipt}`
              );
            }
            for (const x of all)
              t.notOk(asksForEntry(await x.said()), `${label}: nothing to do`);
            await closeAll();
          }
    });

test('a pair for one receipt still counts for nothing', async (t) => {
  for (const isNamed of [true, false]) {
    const [a, b] = await receipts(
      'FIFO',
      'household',
      undefined,
      true,
      SETS['one on each side']
    );
    const [own, other] = [(await a.said()).amount, (await b.said()).amount];
    t.equal(own, -other, 'the same amount on both sides');
    const first = (await a.entry(-own)) as { name: string };
    await a.entry(
      own,
      isNamed ? `takes back ${first.name}` : `for ${a.receipt}, wrong`
    );
    t.equal((await a.said()).amount, own, 'asked for again');
    t.equal((await b.said()).amount, other, 'and the other one still');
    await b.entry(-other);
    t.equal((await a.said()).amount, own, "the other's entry isn't for it");
    t.equal((await b.said()).amount, 0);
    await a.entry(-own);
    for (const x of [a, b])
      t.notOk(asksForEntry(await x.said()), 'all is done');
    await closeAll();
  }
});

test('each in twice, or both with the number of one: not corrected', async (t) => {
  for (const method of METHODS)
    for (const isSame of [true, false])
      for (const set of ['one on each side', 'two against one']) {
        const all = await receipts(
          method,
          'household',
          undefined,
          isSame,
          SETS[set]
        );
        const off: number[] = [];
        for (const x of all) off.push((await x.said()).amount);
        for (const _ of [1, 2])
          for (const [i, x] of all.entries()) await x.entry(-off[i]);
        for (const [i, x] of all.entries()) {
          const said = await x.said();
          const label = `${method}, ${set}, ${String(isSame)}, ${x.receipt}`;
          if (said.after)
            t.equal(said.amount, -off[i], `${label}: the other way now`);
          else {
            t.notOk(asksForEntry(said), `${label}: no third one`);
            t.match(
              said.words,
              new RegExp(
                `Entries that name [^:]*${x.receipt}[^:]* move 3389: [^:]*` +
                  `3389 has ${Math.abs(off[i]) / 1000},000 đồng too much on ` +
                  `its ${off[i] < 0 ? 'debit' : 'credit'} side`
              ),
              `${label}: named, with its own amount`
            );
          }
        }
        await closeAll();
      }
  const [a, b] = await receipts(
    'FIFO',
    'household',
    undefined,
    true,
    SETS['both on one side']
  );
  const own = (await a.said()).amount;
  t.equal((await b.said()).amount, own);
  for (const _ of [1, 2]) await a.entry(-own);
  const said = await b.said();
  t.notOk(/is right for|corrected by/i.test(said.words), 'B has none');
  t.match(said.words, /Make no further entry on 3389 for/);
  await closeAll();
});

test('by the number of a bill, and one entry for both receipts', async (t) => {
  const pair = () =>
    receipts('FIFO', 'household', undefined, true, SETS['both on one side']);
  {
    const [a, b] = await pair();
    const own = (await a.said()).amount;
    await a.entry(-own, `for ${a.bills[0].name as string}`);
    t.equal((await a.said()).amount, 0, "A's bill is enough");
    t.equal((await b.said()).amount, own, 'and B still waits');
    await b.entry(-own, `for ${b.bills[0].name as string}`);
    for (const x of [a, b]) t.notOk(asksForEntry(await x.said()), 'all in');
    await closeAll();
  }
  for (const isBack of [true, false]) {
    const [a, b] = await pair();
    const own = (await a.said()).amount;
    const both = `for ${a.receipt}, ${b.receipt}`;
    if (isBack) {
      // One for A, taken back by one with both numbers: as if none were made.
      await a.entry(-own);
      await a.entry(own, both);
      for (const x of [a, b])
        t.equal((await x.said()).amount, own, 'asked for again');
    } else {
      await a.entry(-2 * own, both);
      for (const x of [a, b]) {
        const said = await x.said();
        t.notOk(asksForEntry(said), 'cleared together');
        t.doesNotMatch(said.words, /too (much|little) on its/, 'none is off');
      }
    }
    await closeAll();
  }
});

/** mulberry32: the same books each time. */
function randomOf(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n);
  };
}

test('random entries: never "corrected", and never asked for, when it is not so', async (t) => {
  const random = randomOf(366);
  for (let book = 0; book < 30; book++) {
    const method = METHODS[random(2)];
    const backs = Array.from(
      { length: 2 + random(2) },
      (): Back => [random(4) ? 1 : 0, 1]
    );
    const isSame = random(2) > 0;
    const tax = random(2) ? 'VAT-10-IN' : undefined;
    const all = await receipts(method, 'household', tax, isSame, backs);
    const first = new Map<Books, number>();
    for (const x of all) first.set(x, (await x.said()).amount);
    const left = new Map(first);
    const off = all.filter((x) => left.get(x));
    const made: { x: Books; amount: number; name: string; bare: boolean }[] =
      [];
    const did: string[] = [];
    for (let k = 1 + random(4); k > 0 && off.length; k--) {
      const last = random(3) ? undefined : made[made.length - 1];
      const x = last?.x ?? off[random(off.length)];
      const amount = last ? -last.amount : -first.get(x)!;
      const bare = random(2) > 0;
      const text = bare ? 'a correction' : `for ${x.receipt}`;
      const { name } = (await x.entry(amount, text)) as { name: string };
      made.push({ x, amount, name, bare });
      did.push(`${amount} ${text} (${x.receipt})`);
      left.set(x, left.get(x)! + amount);
      for (const y of off) {
        const said = await y.said();
        const label = `${book}, ${y.receipt}: ${did.join('; ')}`;
        const isOff = Math.abs(left.get(y)!) > 2;
        // That list counts no entry without a number, and its words say so.
        const isUncounted =
          Boolean(said.after) && made.some((m) => m.bare && m.x === y);
        const isDoubt =
          isUncounted ||
          /no further entry|Ask your accountant/.test(said.words);
        if (said.amount && !isDoubt)
          t.ok(isOff, `${label}: asked for, and it is off`);
        if (isOff)
          t.ok(said.amount || isDoubt, `${label}: off, and the page says so`);
      }
    }
    await closeAll();
  }
});
