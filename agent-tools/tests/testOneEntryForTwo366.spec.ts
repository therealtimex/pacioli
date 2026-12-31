/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 366: one entry for several receipts. It counts for each when it names
 * them all and is exactly as much as they need together; everything else
 * stays as it was. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';
import { books, noteOn3389, Y26, Y27 } from './wrongAmountBooks357';

type Books = Awaited<ReturnType<typeof books>>;
/** What each is short of on 3389's debit side, by the units sent back. */
const PER_UNIT = 10000;

/** Receipts with so many units sent back; stock and cost are put right. */
async function receipts(method: string, back: number[], used = false) {
  const all: Books[] = [];
  for (const n of back) {
    const x = await books(
      method,
      used && all.length ? 0 : 3,
      used && all.length ? 3 : 0,
      all[0]?.g,
      n
    );
    all.push(x);
  }
  for (const [i, x] of all.entries())
    if ((await x.mine())?.stock.length)
      await x.outAndIn(used && i ? '6422' : '632');
  return all;
}
const name = (x: Books) => x.r.name as string;
const of = async (x: Books, date = Y26) => {
  const list = await x.list(date);
  const l = list?.lines.find((y) => y.receipts.includes(name(x)));
  return {
    state: l?.state ?? 'none',
    en: l?.words.en ?? '',
    all: Object.values(l?.words ?? {}).join(' '),
    open: l?.open.map((o) => Number(o.amount)) ?? [],
    entries: l?.entries.map((e) => e.name) ?? [],
    possible: l?.possible.map((e) => e.name) ?? [],
  };
};
const states = async (all: Books[], date = Y26) => {
  const out: string[] = [];
  for (const x of all) out.push((await of(x, date)).state);
  return out;
};
const both = (all: Books[]) => `for ${all.map(name).join(' and ')}`;
const post = async (
  x: Books,
  amount: number,
  remark: string,
  date = Y26,
  cost: string | Record<string, number> = '632'
) => (await x.entry(amount, date, cost, remark)).name as string;

for (const method of METHODS) {
  test(`one entry names both, for exactly both: ${method}`, async (t) => {
    const all = await receipts(method, [4, 2]);
    t.deepEqual(
      (await Promise.all(all.map((x) => of(x)))).map((x) => x.open),
      [[-4 * PER_UNIT], [-2 * PER_UNIT]],
      'each is short of its own'
    );
    const one = await post(all[0], 6 * PER_UNIT, both(all));
    for (const x of all) {
      const said = await of(x);
      t.equal(said.state, 'corrected', name(x));
      t.deepEqual(said.entries, [one], 'by that entry');
      t.doesNotMatch(said.all, /[{}]/, 'all filled in');
    }
    const list = await all[0].list();
    t.equal(list?.count, 0, 'nothing is left to look at');
    t.deepEqual(list?.steps, [], 'and nothing to do');
    await closeAll();
  });
}

test('it can name a bill, or the debit side can be wrong', async (t) => {
  const all = await receipts('FIFO', [4, 2]);
  const bill = async (x: Books) => (await x.mine()).documents[0];
  const text = `for ${await bill(all[0])} and ${name(all[1])}`;
  const wrong = await post(all[0], -6 * PER_UNIT, text);
  for (const [x, n] of [
    [all[0], 80000],
    [all[1], 40000],
  ] as const) {
    const said = await of(x);
    t.equal(said.state, 'open', 'on the wrong side');
    t.ok(said.en.includes(`${n / 1000},000 đồng too much on its credit side`));
  }
  await (await all[0].g.fyo.doc.getDoc('JournalEntry', wrong)).cancel();
  await post(all[0], 6 * PER_UNIT, text);
  t.deepEqual(await states(all), ['corrected', 'corrected'], 'by its bill');
  await closeAll();
});

test('any other amount, or another number, is as before', async (t) => {
  const all = await receipts('FIFO', [4, 2]);
  for (const [amount, remark] of [
    [5 * PER_UNIT, both(all)],
    [7 * PER_UNIT, both(all)],
    [6 * PER_UNIT, `for ${name(all[0])}`],
    [6 * PER_UNIT, 'for both receipts'],
  ] as const) {
    const one = await post(all[0], amount, remark);
    const said = await states(all);
    t.notOk(said.includes('corrected'), `${amount}, ${remark}`);
    await (await all[0].g.fyo.doc.getDoc('JournalEntry', one)).cancel();
  }
  t.deepEqual(await states(all), ['open', 'open']);
  await closeAll();
});

/** In twice, or taken back: each receipt says so with its own amount. */
async function isInDoubt(t: Test, all: Books[], names: string[], say: RegExp) {
  for (const [i, x] of all.entries()) {
    const said = await of(x);
    t.equal(said.state, 'open', `${name(x)} stays`);
    for (const n of names) t.ok(said.en.includes(n), `it names ${n}`);
    t.match(said.en, say);
    t.ok(
      said.en.includes(`${[4, 2][i]}0,000 đồng too much`),
      'with its own amount'
    );
  }
}

test('in twice, or taken back', async (t) => {
  const all = await receipts('FIFO', [4, 2]);
  const { fyo } = all[0].g;
  const cancel = async (n: string) =>
    (await fyo.doc.getDoc('JournalEntry', n)).cancel();
  const one = await post(all[0], 6 * PER_UNIT, both(all));
  // Again with both numbers, and again without.
  for (const [remark, say] of [
    [both(all), /Entries that name PREC-\d+ move 3389/],
    ['correction', /may be in twice/],
  ] as const) {
    const two = await post(all[0], 6 * PER_UNIT, remark);
    await isInDoubt(t, all, [one, two], say);
    await cancel(two);
  }
  // Its opposite without a number: it may be for something else.
  const maybe = await post(all[0], -6 * PER_UNIT, 'wrong');
  await isInDoubt(t, all, [one, maybe], /exact opposite/);
  await cancel(maybe);
  t.deepEqual(await states(all), ['corrected', 'corrected']);
  // With the entry's number, or both receipts': then neither counts.
  for (const remark of [`takes back ${one}`, `back: ${both(all)}`]) {
    const back = await post(all[0], -6 * PER_UNIT, remark);
    const said = await Promise.all(all.map((x) => of(x)));
    t.deepEqual(
      said.map((x) => [x.state, ...x.open]),
      [
        ['open', -40000],
        ['open', -20000],
      ],
      `${remark}: each is asked for again`
    );
    t.ok(said.every((x) => /is needed on 3389|3389/.test(x.en)));
    await cancel(back);
  }
  await closeAll();
});

for (const method of METHODS)
  test(`in twice, against another cost account: ${method}`, async (t) => {
    const all = await receipts(method, [4, 2]);
    const cancel = async (n: string) =>
      (await all[0].g.fyo.doc.getDoc('JournalEntry', n)).cancel();
    const one = await post(all[0], 6 * PER_UNIT, both(all));
    // Without a number, against one other cost account or shared by two.
    for (const cost of ['811', { '632': -50001, '811': -9999 }]) {
      const two = await post(all[0], 6 * PER_UNIT, 'correction', Y26, cost);
      await isInDoubt(t, all, [one, two], /may be in twice/);
      await cancel(two);
    }
    // With the first one's number it is counted, and each has its part.
    const apart = { '632': -50001, '811': -9999 };
    const named = await post(all[0], 60000, `as ${one}`, Y26, apart);
    await isInDoubt(t, all, [one, named], /Entries that name PREC-\d+ move/);
    await cancel(named);
    // It takes that one back, against another cost account.
    const undone = await post(all[0], -60000, `see ${one}`, Y26, '811');
    for (const [i, x] of all.entries()) {
      const { state, en } = await of(x);
      const amount = `3389 has ${[4, 2][i]}0,000 đồng too much on its credit`;
      t.ok(state === 'open' && en.includes(amount), amount);
    }
    await cancel(undone);
    // Two without a number that take each other back say nothing.
    const [there, back] = [
      await post(all[0], 6 * PER_UNIT, 'correction', Y26, '811'),
      await post(all[0], -6 * PER_UNIT, 'correction', Y26, '811'),
    ];
    t.deepEqual(await states(all), ['corrected', 'corrected'], 'a pair');
    await cancel(back);
    await cancel(there);
    // Not against an account that isn't a cost: as for one receipt.
    await post(all[0], 6 * PER_UNIT, 'loan', Y26, '3411');
    t.deepEqual(await states(all), ['corrected', 'corrected']);
    await closeAll();
  });

test("the same amounts, and an entry with one receipt's bill", async (t) => {
  for (const method of METHODS)
    for (const back of [
      [2, 2],
      [2, 2, 2],
    ]) {
      const all = await receipts(method, back);
      const its = (await all[1].mine()).documents[0];
      const one = await post(all[0], 2 * PER_UNIT, `for ${its}`);
      t.deepEqual(
        await states(all),
        back.map((_, i) => (i === 1 ? 'corrected' : 'open')),
        `${method}: only the one with that bill`
      );
      for (const i of back.keys())
        if (i !== 1) {
          const said = await of(all[i]);
          t.deepEqual(said.open, [-2 * PER_UNIT], 'the others need theirs');
          t.notOk(said.en.includes(one), 'and that entry is not for them');
        }
      await closeAll();
    }
});

test('one has its own entry too', async (t) => {
  const all = await receipts('FIFO', [4, 2]);
  const own = await post(all[0], 4 * PER_UNIT, `for ${name(all[0])}`);
  const one = await post(all[0], 6 * PER_UNIT, both(all));
  const [first, second] = [await of(all[0]), await of(all[1])];
  t.equal(first.state, 'open', 'it is in twice');
  t.ok(first.en.includes(own) && first.en.includes(one));
  t.ok(first.en.includes('40,000 đồng too much on its debit side'));
  t.equal(second.state, 'corrected', 'the other one is right');
  await closeAll();
});

test('three receipts, and the same amount for two of them', async (t) => {
  const all = await receipts('FIFO', [2, 2, 4]);
  await post(all[0], 8 * PER_UNIT, both(all));
  t.deepEqual(await states(all), ['corrected', 'corrected', 'corrected']);
  await closeAll();
});

test('one entry names both, and is for one', async (t) => {
  // By its amount it is the second one's: the first still needs its own.
  const all = await receipts('FIFO', [4, 2]);
  await post(all[0], 2 * PER_UNIT, both(all));
  t.deepEqual(await states(all), ['open', 'corrected']);
  t.deepEqual((await of(all[0])).open, [-4 * PER_UNIT], 'as without it');
  await post(all[0], 4 * PER_UNIT, both(all));
  t.deepEqual(await states(all), ['corrected', 'corrected'], 'one each');
  await closeAll();
});

for (const method of METHODS)
  test(`off in opposite directions: ${method}`, async (t) => {
    const a = await books(method, 3, 0, undefined, 2);
    const b = await books(method, 3, 0, a.g, 4, true);
    const all = [a, b];
    for (const x of all)
      if ((await x.mine())?.stock.length) await x.outAndIn('632');
    const open = async () =>
      (await Promise.all(all.map((x) => of(x)))).map((x) => x.open);
    t.deepEqual(await open(), [[-20000], [40000]], 'one too low, one too high');
    const undo = async (n: string) =>
      (await a.g.fyo.doc.getDoc('JournalEntry', n)).cancel();

    // As large as the sum, and exactly what the first one needs.
    const one = await post(a, 20000, both(all));
    t.deepEqual(
      await states(all),
      ['corrected', 'open'],
      'it is the first one'
    );
    t.deepEqual((await of(b)).open, [40000], 'the other one as without it');
    for (const text of [`for ${name(b)}`, both(all)]) {
      const two = await post(a, -40000, text);
      t.deepEqual(await states(all), ['corrected', 'corrected'], text);
      const again = await post(a, -40000, text);
      t.ok((await states(all)).includes('open'), 'made again it is too much');
      await undo(again);
      await undo(two);
    }
    await undo(one);
    await post(a, -20000, both(all));
    t.deepEqual(await states(all), ['corrected', 'corrected'], 'the sum');
    await closeAll();
  });

test('receipts that need the same, and an entry for one of them', async (t) => {
  const all = await receipts('FIFO', [2, 2]);
  const post2 = () => post(all[0], 2 * PER_UNIT, both(all));
  await post2();
  t.deepEqual(await states(all), ['corrected', 'open'], 'never both');
  const two = await post2();
  t.deepEqual(await states(all), ['corrected', 'corrected'], 'one each');
  await post2();
  t.ok((await states(all)).includes('open'), 'one too many is seen');
  // The second one's own entry comes first, whatever its date.
  await (await all[0].g.fyo.doc.getDoc('JournalEntry', two)).cancel();
  await closeAll();

  const more = await receipts('FIFO', [2, 2]);
  await post(more[0], 2 * PER_UNIT, both(more));
  await post(more[0], 2 * PER_UNIT, `for ${name(more[0])}`);
  t.deepEqual(await states(more), ['corrected', 'corrected']);
  await closeAll();
});

test('an entry for one of two, and one of them has its share', async (t) => {
  const all = await receipts('FIFO', [1, 1, 1]);
  const [a, b, c] = all;
  await post(a, 2 * PER_UNIT, both([a, c]));
  await post(a, PER_UNIT, both([a, b]));
  t.deepEqual(await states(all), ['corrected', 'corrected', 'corrected']);
  await closeAll();
});

test('each at nothing by itself, and together not', async (t) => {
  const all = await receipts('FIFO', [1, 1]);
  for (const n of [-2, 3, -2]) await post(all[0], n * PER_UNIT, both(all));
  for (const x of all) {
    const said = await of(x);
    t.equal(said.state, 'open', name(x));
    t.ok(said.en.includes('3389 has 30,000 đồng too much on its credit side'));
    t.equal(said.entries.length, 3);
  }
  await closeAll();
});

test('two cost accounts', async (t) => {
  const all = await receipts('FIFO', [4, 2], true);
  const need = [4 * PER_UNIT, 2 * PER_UNIT];
  // Each on its own account.
  const one = await post(all[0], 60000, both(all), Y26, {
    '632': -need[0],
    '6422': -need[1],
  });
  t.deepEqual(await states(all), ['corrected', 'corrected'], 'split right');
  await (await all[0].g.fyo.doc.getDoc('JournalEntry', one)).cancel();
  // The accounts are theirs, and the amounts on them aren't: it isn't shared.
  const half = await post(all[0], 60000, both(all), Y26, {
    '632': -30000,
    '6422': -30000,
  });
  t.notOk((await states(all)).includes('corrected'), 'split otherwise');
  await (await all[0].g.fyo.doc.getDoc('JournalEntry', half)).cancel();
  // All on 632: 3389 is right, and the second one's costs aren't.
  await post(all[0], 60000, both(all));
  t.equal((await of(all[0])).state, 'corrected');
  const said = await of(all[1]);
  t.equal(said.state, 'open');
  t.deepEqual(said.open, [], '3389 is right');
  t.match(said.en, /6422[^.]* is 20,000 đồng too high/);
  t.match(said.en, /632[^.]* is 20,000 đồng too low/);
  await closeAll();
});

test('the other receipt comes only next year', async (t) => {
  const first = await books('FIFO', 3);
  await first.outAndIn('632');
  const g = first.g;
  const day2 = '2027-01-05';
  const item = (await g.item()) as string;
  const r = await g.receive(
    [{ item, quantity: 10, rate: 100000 }],
    '2027-01-02'
  );
  const bill = await g.billOf(r, '2027-01-14', { [item]: {} });
  await g.ship(item, day2, 8);
  await g.sendBack(r, item, '2027-01-06', 2);
  await noteOn3389(g, bill, '2027-01-15', { [item]: 2 });
  const other = await first.list(Y27);
  const its = other!.lines.find((l) => l.receipts.includes(r.name as string))!;
  t.equal(Number(its.open[0].amount), -20000);
  const one = await post(
    first,
    60000,
    `for ${name(first)} and ${r.name as string}`
  );
  const said = await of(first);
  t.equal(said.state, 'corrected', 'at the end of the first year');
  t.deepEqual(said.entries, [one]);
  const next = await first.list(Y27);
  const after = next!.lines.find((l) => l.receipts.includes(r.name as string))!;
  t.deepEqual(after.open, [], 'and nothing is off on 3389 the year after');
  t.ok(after.words.en.includes(`3389 is right for ${r.name as string}`));
  await closeAll();
});
