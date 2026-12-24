/**
 * Issue 368: several receipts of the same goods, the rest of
 * testSameGoods368.spec.ts. Synthetic (shared rule 9).
 */
import test from 'tape';
import { asksForEntry, start } from './backAtPrices368';
import type { Line } from './backAtPrices368';
import { closeAll } from './vatCompany287';
import { books } from './wrongAmountBooks357';

const T10 = 'VAT-10-IN';
const A: Line[] = [
  [4, 100000, T10],
  [2, 120000, T10],
];
const OF_B: Line[] = [
  [5, 120000, T10],
  [6, 100000, T10],
];
const plain = (of: Line[]) => of.map(([n, price]): Line => [n, price]);

test('no bill has VAT: one answer, and an entry for the other receipt', async (t) => {
  for (const who of ['household', 'tt133'] as const) {
    const a = await start('FIFO', who, plain(A));
    const b = await start('FIFO', who, plain(OF_B), {
      inside: a.g,
      of: a.item,
    });
    await b.send(0, 1);
    await a.bill();
    await b.bill();
    await b.note(0, 1);
    const open = await b.open();
    t.equal(open, -10909);
    const before = await b.said();
    t.deepEqual([before.count, before.amount], [1, open], `${who}: once`);
    t.ok(asksForEntry(before));
    if (who === 'tt133')
      t.ok(before.after, "it's in the list of goods returns, as before");
    await a.entry(-open);
    const after = await b.said();
    t.equal(after.count, 1, `${who}: one line with the entry`);
    t.match(
      after.words,
      who === 'household'
        ? /3389 is right for PREC-1002 with JV-1001 .*make no further entry/
        : /^JV-1001 .* may have corrected 3389 for PREC-1002/
    );
    t.notOk(/To correct 3389/.test(after.steps), 'and no second one');
    await closeAll();
  }
});

test('entries for two other receipts, each the opposite of the other', async (t) => {
  const a = await start('FIFO', 'household', A);
  const more = { inside: a.g, of: a.item };
  const b = await start('FIFO', 'household', OF_B, more);
  const c = await start('FIFO', 'household', OF_B, more);
  await b.send(0, 1);
  for (const x of [a, b, c]) await x.bill();
  await b.note(0, 1);
  const open = await b.open();
  await a.entry(-open);
  await c.entry(open);
  const said = await b.said();
  t.ok(
    (said.line.possible as { name: string }[]).some(
      (p) => p.name === 'JV-1001'
    ),
    "JV-1002 is for C: it doesn't take JV-1001 back"
  );
  t.notOk(/To correct 3389/.test(said.steps));
  t.doesNotMatch(said.words, /is for another goods receipt/, 'said once');
  await closeAll();
});

test('one amount waits, and the one that the documents say is named', async (t) => {
  for (const ofB of [OF_B, plain(OF_B)]) {
    const x = await books('FIFO');
    const more = { inside: x.g, of: x.a };
    const b = await start('FIFO', 'household', ofB, more);
    const c = await start('FIFO', 'household', OF_B, more);
    await b.send(0, 1);
    await b.bill();
    await b.note(0, 1);
    await c.send(0, 2);
    const held = await x.mine();
    t.deepEqual([held.state, held.open], ['cantTell', []]);
    if (ofB !== OF_B)
      t.match(held.words.en, /isn't in yet: the bill for PREC-1004\./);
    t.equal((await b.said()).amount, -10909, 'B has its own');
    t.equal((await c.said()).amount, 0, 'C waits');
    await closeAll();
  }
});

test("an entry for another receipt, on the side that doesn't help", async (t) => {
  const a = await start('FIFO', 'household', A);
  const b = await start('FIFO', 'household', OF_B, {
    inside: a.g,
    of: a.item,
  });
  await b.send(0, 1);
  await a.bill();
  await b.bill();
  await b.note(0, 1);
  await a.entry(-5000);
  const said = await b.said();
  t.equal(said.amount, -10909);
  t.deepEqual(said.line.possible, [], "JV-1001 can't have corrected it");
  t.ok(/To correct 3389/.test(said.steps), 'the entry is asked for');
  await closeAll();
});

test('an entry that names both receipts is the own one of each', async (t) => {
  const a = await start('FIFO', 'household', A);
  const b = await start('FIFO', 'household', OF_B, {
    inside: a.g,
    of: a.item,
  });
  await b.send(0, 1);
  await a.bill();
  await b.bill();
  await b.note(0, 1);
  await a.entry(5000, `for ${a.receipt}, ${b.receipt}`);
  const said = await b.said();
  t.equal(said.count, 1);
  t.doesNotMatch(said.words, /is for another goods receipt/);
  await closeAll();
});

test('other goods that wait hold nothing back', async (t) => {
  const x = await books('FIFO');
  const { open } = await x.mine();
  t.equal(open.length, 1);
  const other = await start('FIFO', 'household', OF_B, { inside: x.g });
  await other.send(0, 1);
  const after = await x.mine();
  t.deepEqual(after.open, open, 'they are other goods');
  await closeAll();
});
