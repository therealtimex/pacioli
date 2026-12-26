/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 366: receipts that are off by the same amount on 3389, and entries
 * without a receipt's number. Nobody can say for which one such an entry is,
 * so it cancels out no other one, and no line says "corrected" or asks for an
 * entry that may be in the books. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import { closeAll } from './vatCompany287';
import { books, Y26 } from './wrongAmountBooks357';

/** What each is short of on 3389's debit side. */
const OFF = 40000;
type Books = Awaited<ReturnType<typeof books>>;

/** `n` receipts of different goods; the stock and the cost are put right. */
async function receipts(n: number) {
  const first = await books('FIFO', 3);
  const all = [first];
  while (all.length < n) all.push(await books('FIFO', 3, 0, first.g));
  for (const x of all) await x.outAndIn('632');
  return all;
}
const bare = async (x: Books, amount: number, remark = 'x') =>
  (await x.entry(amount, Y26, '632', remark)).name as string;
const numbered = async (x: Books, amount = OFF) =>
  (await x.entry(amount)).name as string;
const of = async (x: Books) => {
  const list = await x.list();
  const l = list?.lines.find((y) => y.receipts.includes(x.r.name as string));
  const isAsked = !!l && l.open.length > 0 && !l.possible.length;
  return {
    state: l?.state ?? 'none',
    possible: l?.possible.map((p) => p.name) ?? [],
    en: l?.words.en ?? '',
    all: Object.values(l?.words ?? {}).join(' '),
    isAsked,
  };
};
/** Never "corrected" beside a doubt, and never asked for beside an entry. */
async function isCautious(t: Test, x: Books, label: string, names: string[]) {
  const said = await of(x);
  t.equal(said.state, 'open', `${label}: the line stays`);
  t.notOk(said.isAsked, `${label}: no entry is asked for`);
  for (const name of names)
    t.ok(said.en.includes(name), `${label}: it names ${name}`);
  t.match(said.en, /[Mm]ake no further entry/, label);
  t.doesNotMatch(said.all, /[{}]/, `${label}: all filled in`);
  return said;
}

test('X: without a number, then with it, while another is short too', async (t) => {
  for (const isBareFirst of [true, false]) {
    const [g1, e3] = await receipts(2);
    let one = '';
    if (isBareFirst) one = await bare(e3, OFF, '');
    const two = await numbered(e3);
    if (!isBareFirst) one = await bare(e3, OFF, '');
    const said = await isCautious(t, e3, 'E3', [one, two]);
    t.match(said.en, /may be in twice/);
    t.match(said.en, /3389 has 40,000 đồng too much on its debit side/);
    await isCautious(t, g1, 'G1', [one]);
    // It was G1's: with its number there, all is right.
    await (await e3.g.fyo.doc.getDoc('JournalEntry', one)).cancel();
    await numbered(g1);
    for (const x of [g1, e3])
      t.equal((await of(x)).state, 'corrected', 'each has its own');
    await closeAll();
  }
});

test("AD: one receipt's is taken back, and the other's is right", async (t) => {
  for (const isBackFirst of [true, false]) {
    const [g1, e3] = await receipts(2);
    const own = await numbered(g1);
    let right = '';
    if (!isBackFirst) right = await bare(e3, OFF, 'correction');
    const back = await bare(g1, -OFF, 'wrong');
    if (isBackFirst) right = await bare(e3, OFF, 'correction');
    await isCautious(t, g1, 'G1', [own, back]);
    const said = await isCautious(t, e3, 'E3', [right]);
    t.deepEqual(said.possible, [right]);
    // It can be the opposite of this one, also when it came first.
    t.ok(said.en.includes(back), `E3: ${back} is named too`);
    // As the words say: the take-back is cancelled.
    await (await g1.g.fyo.doc.getDoc('JournalEntry', back)).cancel();
    t.doesNotMatch((await of(g1)).en, /exact opposite/);
    await isCautious(t, e3, 'E3 still has no number', [right]);
    await closeAll();
  }
});

test('both without a number, and both are for one receipt', async (t) => {
  const [g1, e3] = await receipts(2);
  const one = await bare(e3, OFF, 'correction');
  const two = await bare(e3, -OFF, 'wrong');
  for (const x of [g1, e3]) {
    const said = await isCautious(t, x, x.r.name as string, [one, two]);
    t.match(said.en, /cancelled out this way hasn't corrected PREC-\d+\./);
  }
  // The accountant cancels both, and enters one for each.
  for (const name of [two, one])
    await (await g1.g.fyo.doc.getDoc('JournalEntry', name)).cancel();
  for (const x of [g1, e3]) {
    t.ok((await of(x)).isAsked, 'now the entry is asked for');
    await numbered(x);
    t.equal((await of(x)).state, 'corrected');
  }
  await closeAll();
});

test('without a number, taken back, then with the number', async (t) => {
  // Also with the wrong side first: then the right one came to take it back.
  for (const first of [OFF, -OFF]) {
    const [g1, e3] = await receipts(2);
    const one = await bare(e3, first, 'one');
    const two = await bare(e3, -first, 'two');
    for (const x of [g1, e3])
      await isCautious(t, x, `${x.r.name as string}, both are in`, [one, two]);
    const three = await numbered(e3);
    const said = await isCautious(t, e3, 'E3', [one, two, three]);
    t.match(said.en, /isn't in twice and 3389 is right: don't cancel only one/);
    await numbered(g1);
    await isCautious(t, g1, 'G1 with its own', [one, two]);
    await closeAll();
  }
});

test('taken back and entered again, both without a number', async (t) => {
  // While another receipt is short by as much.
  const [, x] = await receipts(2);
  const names = [
    await numbered(x),
    await bare(x, -OFF, 'back'),
    await bare(x, OFF, 'again'),
  ];
  const said = await isCautious(t, x, 'E3', names);
  t.match(said.en, /takes the correction back and JV-\d+ is the new one/);
  t.doesNotMatch(said.en, /exact opposite is in the books too/, 'said once');
  await closeAll();
});

test('the opposite is named where the stock is still wrong too', async (t) => {
  const x = await books('FIFO', 3);
  await books('FIFO', 3, 0, x.g);
  const names = [await bare(x, OFF, 'one'), await bare(x, -OFF, 'two')];
  names.push(await numbered(x));
  const said = await isCautious(t, x, 'with stock', names);
  t.match(said.en, /isn't in twice and 3389 is right: don't cancel only one/);
  await closeAll();
});

test("an entry that names only the other receipt's", async (t) => {
  // Its one number leads to E1, which has its own: so it can be for E3.
  const [e1, e3] = await receipts(2);
  const one = await numbered(e1);
  t.ok((await of(e3)).isAsked, 'before it, the entry is asked for');
  const two = await bare(e3, OFF, `same as ${one}`);
  const said = await isCautious(t, e3, 'E3', [two]);
  t.deepEqual(said.possible, [two], 'offered where it is missing');
  await isCautious(t, e1, 'E1', [one, two]);
  // The accountant gives it E3's number instead.
  await (await e1.g.fyo.doc.getDoc('JournalEntry', two)).cancel();
  await numbered(e3);
  for (const x of [e1, e3]) t.equal((await of(x)).state, 'corrected');
  await closeAll();
});

test("what replaces the other receipt's is only for that one", async (t) => {
  const [e1, e3] = await receipts(2);
  const one = await numbered(e1);
  await bare(e1, -OFF, `takes back ${one}`);
  await bare(e1, OFF, `replaces ${one}`);
  t.equal((await of(e1)).state, 'corrected');
  t.ok((await of(e3)).isAsked, 'nothing is too much at E1');
  await closeAll();
});

test('three receipts and two entries without a number', async (t) => {
  const all = await receipts(3);
  const one = await bare(all[0], OFF, 'a');
  const two = await bare(all[1], OFF, 'b');
  for (const x of all) await isCautious(t, x, x.r.name as string, [one, two]);
  await numbered(all[2]);
  const said = await isCautious(t, all[2], 'the third has its own', [one, two]);
  t.match(said.en, /may be in twice/);
  await closeAll();
});

test('one receipt alone: a pair without a number still counts for nothing', async (t) => {
  const [x] = await receipts(1);
  await bare(x, OFF, 'correction');
  await bare(x, -OFF, 'wrong');
  t.ok((await of(x)).isAsked, 'the entry is asked for, as before');
  await closeAll();
});
