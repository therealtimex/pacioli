/**
 * Issue 368: two receipts of the same goods, and some of one went back before
 * its bill. What that left on 3389 is that receipt's, so Month end asks for it
 * once: never for the other receipt first, and never again when an entry with
 * the other's number is there. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import { leftAfterReturns } from 'models/inventory/openAfterReturns';
import { asksForEntry, start, T10, WHO, YEAR_END } from './backAtPrices368';
import type { Books, Line, Who } from './backAtPrices368';
import { closeAll } from './vatCompany287';
import { books } from './wrongAmountBooks357';

/** A is billed; 1 of B's first line goes back, as v0.4.53 posted it. */
const A: Line[] = [
  [4, 100000, T10],
  [2, 120000, T10],
];
const OF_B: Line[] = [
  [5, 120000, T10],
  [6, 100000, T10],
];
const LEFT = -10909;

async function two(who: Who = 'household', ofB = OF_B, ofA = A) {
  const a = await start('FIFO', who, ofA);
  const b = await start('FIFO', who, ofB, { inside: a.g, of: a.item });
  await b.send(0, 1);
  await a.bill();
  return { a, b };
}
const allIn = async (b: Books) => {
  await b.bill();
  await b.note(0, 1);
};
/** Neither has an amount, and no entry is asked for. */
async function isQuiet(t: Test, of: Books[], label: string, isPage = true) {
  for (const x of of) {
    const said = await x.said();
    t.equal(said.amount, 0, `${label}: ${x.receipt} has no amount`);
    // The page's steps are for all lines: another one can have an amount.
    const its = isPage ? said : { ...said, steps: '' };
    t.notOk(asksForEntry(its), `${label}: nor an entry to make`);
  }
}
/** Only `b` has it, and with its entry all is done. */
async function isOnce(t: Test, b: Books, others: Books[], label: string) {
  const open = await b.open();
  t.notEqual(open, 0, label);
  t.equal((await b.said()).amount, open, `${label}: ${open} is named`);
  await isQuiet(t, others, label, false);
  await b.entry(-open);
  t.equal(await b.open(), 0, `${label}: the entry clears 3389`);
  await isQuiet(t, [b, ...others], `${label}, after it`);
}

for (const who of WHO)
  test(`${who}: the receipt whose goods went back, once it is billed`, async (t) => {
    for (const sold of [0, 2, 6]) {
      const { a, b } = await two(who);
      if (sold) await a.sell(sold);
      await isQuiet(t, [a, b], `${sold} sold, before B's bill`);
      await b.bill();
      await isQuiet(t, [a, b], `${sold} sold, before the debit note`);
      await b.note(0, 1);
      t.equal(await b.open(), LEFT);
      await isOnce(t, b, [a], `${sold} sold`);
      await closeAll();
    }
  });

test('B is billed first, and A last', async (t) => {
  for (const who of WHO) {
    const a = await start('FIFO', who, A);
    const b = await start('FIFO', who, OF_B, { inside: a.g, of: a.item });
    await b.send(0, 1);
    await allIn(b);
    const before = await b.said();
    t.equal(before.amount, LEFT, `${who}: B's documents say it`);
    await isQuiet(t, [a], `${who}, A isn't billed`, false);
    await a.bill();
    await isOnce(t, b, [a], String(who));
    await closeAll();
  }
});

test("B's bill has no VAT: it is asked for once too", async (t) => {
  const plain = OF_B.map(([n, price]): Line => [n, price]);
  const { a, b } = await two('household', plain);
  await isQuiet(t, [a, b], 'before the bill');
  await allIn(b);
  await isOnce(t, b, [a], 'all in');
  await closeAll();
});

test('three receipts, two of them not billed yet', async (t) => {
  const { a, b } = await two();
  const c = await start('FIFO', 'household', OF_B, { inside: a.g, of: a.item });
  await c.send(0, 2);
  await isQuiet(t, [a, b, c], 'only A is billed');
  await allIn(b);
  t.equal((await b.said()).amount, LEFT, 'B has its own');
  await isQuiet(t, [a, c], 'C still waits', false);
  await b.entry(-LEFT);
  await isQuiet(t, [a, b, c], "after B's entry");
  await c.bill();
  await c.note(0, 2);
  await isOnce(t, c, [a, b], 'C');
  await closeAll();
});

test("B's goods all go back and are never billed", async (t) => {
  for (const isNow of [false, true]) {
    const a = await start('FIFO', 'household', A);
    const b = await start('FIFO', 'household', OF_B, {
      inside: a.g,
      of: a.item,
    });
    await b.send(0, 1);
    await a.bill();
    await b.send(0, 4, isNow);
    await b.send(1, 6, isNow);
    const label = isNow ? 'the rest went back now' : 'all by an earlier one';
    const open = await a.open();
    t.equal((await a.said()).amount, 0, `${label}: A has nothing`);
    t.equal((await b.said()).amount, open, `${label}: B has ${open}`);
    await closeAll();
  }
});

test('the same goods on a receipt that nothing went back from', async (t) => {
  const x = await books('FIFO');
  const before = await x.mine();
  t.equal(before.open.length, 1, 'A has an amount of its own');
  const other = await start('FIFO', 'household', OF_B, {
    inside: x.g,
    of: x.a,
  });
  const after = await x.mine();
  t.deepEqual(after.open, before.open, 'as without the other receipt');
  t.match(after.words.en, /too little on its debit side for PREC-1001\./);
  // Now some of the other's go back: A's amount can wait, and says for what.
  await other.send(0, 1);
  const held = await x.mine();
  t.deepEqual([held.state, held.reason], ['cantTell', 'waits']);
  t.deepEqual([held.open, held.stock, held.cost], [[], [], []]);
  t.match(
    held.words.en,
    /went back to the supplier from PREC-1003, and this isn't in yet: the bill for PREC-1003\. Make no entry on 3389 for PREC-1001 before that/
  );
  t.match(held.words.vi, /còn thiếu: hóa đơn mua hàng của PREC-1003/);
  t.match(held.words.pl, /brakuje jeszcze: faktura do PREC-1003/);
  await other.bill();
  t.deepEqual((await x.mine()).open, [], 'until the debit note');
  await other.note(0, 1);
  t.equal((await other.said()).amount, LEFT, "then the other's is named");
  // And A's own again, each once: together what 3389 has too little.
  const named = (await x.mine()).open.map((o) => Number(o.amount));
  t.deepEqual(named, [Number(before.open[0].amount), LEFT], 'each once');
  t.equal(await x.off(), named[0] + named[1], 'as the ledger has it');
  await closeAll();
});

test("an entry with A's number, from an earlier version's page", async (t) => {
  for (const who of ['household', 2] as Who[]) {
    const { a, b } = await two(who);
    await a.entry(-LEFT);
    await isQuiet(t, [a, b], 'with the entry, before the bill');
    await allIn(b);
    t.equal(await b.open(), 0, '3389 is right');
    const said = await b.said();
    t.equal(said.count, 1);
    for (const words of Object.values(said.line.words as object))
      t.doesNotMatch(String(words), /[{}]/, 'each name is filled in');
    t.deepEqual(
      said.line.possible.map((p: { name: string }) => p.name),
      ['JV-1001']
    );
    t.match(said.words, /^JV-1001 .* may have corrected 3389 for PREC-1002/);
    t.match(said.words, /Make no further entry on 3389 for it before your acc/);
    t.notOk(/To correct 3389/.test(said.steps), 'no other entry is asked for');
    await isQuiet(t, [a], 'A');
    // Somebody makes the second one all the same.
    await b.entry(-LEFT);
    const twice = await b.said();
    t.match(twice.words, /3389 has 10,909 đồng too much on its debit side/);
    t.match(twice.words, /one of them has to be taken back/);
    await b.entry(LEFT, 'takes back JV-1002');
    t.equal(await b.open(), 0, 'and takes it back');
    t.match((await b.said()).words, /^JV-1001 .* may have corrected 3389/);
    await closeAll();
  }
});

test('the same, with both receipts on one line', async (t) => {
  const plain = OF_B.map(([n, price]): Line => [n, price]);
  const { a, b } = await two('household', plain);
  await a.entry(-LEFT);
  await allIn(b);
  t.equal(await b.open(), 0);
  const { line, words } = await b.said();
  t.deepEqual(line.receipts, [a.receipt, b.receipt]);
  t.match(words, /3389 is right for PREC-1002 with JV-1001 .*make no further/);
  await isQuiet(t, [a, b], 'with the entry');
  await closeAll();
});

test('which document is still to come', async (t) => {
  const { b } = await two();
  const waits = async () =>
    (await leftAfterReturns(b.g.fyo, YEAR_END)).map((x) => x.waitsFor);
  t.deepEqual(await waits(), ['bill']);
  await b.bill(OF_B.slice(0, 1));
  t.deepEqual(await waits(), ['bill'], 'one line of two is billed');
  await b.bill(OF_B.slice(1));
  t.deepEqual(await waits(), ['note']);
  await b.note(0, 1);
  t.deepEqual(await waits(), [null]);
  await closeAll();
});

test("one entry with A's number for two others", async (t) => {
  const { a, b } = await two();
  const c = await start('FIFO', 'household', OF_B, { inside: a.g, of: a.item });
  await c.send(0, 2);
  await a.entry(40000);
  await allIn(b);
  const said = await b.said();
  t.equal(said.amount, LEFT);
  t.match(
    said.words,
    /^JV-1001 .* is for another goods receipt with the same goods, and may have corrected 3389 for PREC-1002 too\. Make no further entry on 3389 for PREC-1002 before/
  );
  t.notOk(asksForEntry(said), 'no other entry is asked for');
  // One that A's own amount doesn't need, on the side that B lacks, only.
  await a.entry(-40000, 'takes back JV-1001');
  t.ok(asksForEntry(await b.said()), 'taken back: B has its own again');
  await closeAll();
});

test('each has an amount of its own, and an entry each', async (t) => {
  const a = await start('FIFO', 'household', OF_B);
  const b = await start('FIFO', 'household', OF_B, { inside: a.g, of: a.item });
  for (const x of [a, b]) {
    await x.send(0, 1);
    await allIn(x);
  }
  for (const x of [a, b]) t.equal((await x.said()).amount, LEFT);
  await a.entry(-LEFT);
  await isQuiet(t, [a], "after A's", false);
  const said = await b.said();
  t.equal(said.amount, LEFT, "A's entry is for A alone");
  t.ok(asksForEntry(said));
  t.deepEqual(said.line.possible, []);
  await b.entry(-LEFT);
  await isQuiet(t, [a, b], 'after both');
  t.equal(await a.open(), 0);
  await closeAll();
});
