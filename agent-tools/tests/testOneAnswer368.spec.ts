/**
 * Issue 368: Month end has one answer for each receipt whose goods went back.
 * What the documents left on 3389 is in the ledger, so its amount and side
 * count, not those worked out from a wrong price. After the entry that the
 * page asks for, 3389 is 0 and the page asks for no other. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import { openAfterReturns } from 'models/inventory/openAfterReturns';
import { wrongAmountList } from '../wrongAmounts';
import {
  asksForEntry,
  METHODS,
  start,
  T10,
  T8,
  WHO,
  YEAR_END,
} from './backAtPrices368';
import type { Books, Line, Method, Who } from './backAtPrices368';
import { closeAll } from './vatCompany287';
import { day } from './vatGoods287';

const TWO: Line[] = [
  [5, 100000, T10],
  [5, 120000, T10],
];
const PLAIN: Line[] = [
  [5, 100000],
  [5, 120000],
];
const THREE: Line[] = [...PLAIN, [5, 140000]];
const FREE: Line[] = [
  [10, 100000, T10],
  [2, 0],
];
const RATES: Line[] = [
  [5, 100000, T10],
  [5, 120000, T8],
];
/** B: the bill, R: 2 go back, N: their note, S: 3 sold, U: 3 used. */
type Step = 'B' | 'R' | 'N' | 'S' | 'U';
const DO: Record<Step, (x: Books, line: number) => Promise<unknown>> = {
  B: (x) => x.bill(),
  R: (x, line) => x.send(line, 2),
  N: (x, line) => x.note(line, 2),
  S: (x) => x.sell(3),
  U: (x) => x.use(3),
};

async function follow(x: Books, order: string, line: number) {
  for (const step of order) await DO[step as Step](x, line);
}

/** The page says what 3389 has, once; after that entry, nothing more. */
async function isAnswered(t: Test, x: Books, label: string) {
  const open = await x.open();
  const before = await x.said();
  t.equal(before.amount, open, `${label}: ${open} is named`);
  t.ok(before.count <= 1, `${label}: once`);
  if (!open) return before;
  await x.entry(-open);
  t.equal(await x.open(), 0, `${label}: the entry clears 3389`);
  const after = await x.said();
  t.equal(after.amount, 0, `${label}: nothing is named after it`);
  t.notOk(asksForEntry(after), `${label}: nor asked for`);
  return before;
}

for (const method of METHODS)
  for (const who of WHO)
    test(`${method}, ${who}: each amount, its side, and then none`, async (t) => {
      for (const [name, lines, discount] of [
        ['two prices', TWO, 0],
        ['two prices, a discount', TWO, 10],
        ['two prices and rates', RATES, 0],
        ['no VAT', PLAIN, 0],
        ['free goods', FREE, 0],
      ] as [string, Line[], number][])
        for (const order of ['BRN', 'RBN', 'BSRN', 'UBRN'])
          for (const line of [0, 1]) {
            const x = await start(method, who, lines, { discount });
            await follow(x, order, line);
            await isAnswered(t, x, `${name}, ${order}, line ${line + 1}`);
            await closeAll();
          }
    });

test('the dearer line back: the side is the one of the books', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BRN', 1);
  const { line, words, steps } = await x.said();
  t.equal(await x.open(), -20000);
  t.equal(line.state, 'open');
  t.equal(line.reason, 'stockAndCost');
  t.deepEqual([line.stock, line.cost], [[], []], 'nothing of the rest');
  t.match(words, /has 20,000 đồng too little on its debit side/);
  t.match(words, /didn't check the stock and the cost accounts/);
  t.match(steps, /if too little, debit it/);
  await x.entry(20000);
  const after = await x.said();
  t.equal(after.line.state, 'cantTell');
  t.match(after.words, /3389 is right for PREC-1001 with JV-1001/);
  t.match(after.words, /can't tell whether the stock and the cost are/);
  await closeAll();
});

test('where both say the same, the line stays whole', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BRN', 0);
  const { line, amount } = await x.said();
  t.equal(amount, 20000);
  t.equal(line.reason, undefined);
  t.equal(line.stock.length, 1, 'with its stock');
  await closeAll();
});

for (const who of ['household', 'tt133'] as Who[])
  test(`${who}: nothing left, and an entry made for v0.4.53's amount`, async (t) => {
    const x = await start('FIFO', who, THREE);
    await follow(x, 'BRN', 1);
    t.equal(await x.open(), 0);
    const before = await x.said();
    t.equal(before.amount, 0);
    t.notOk(asksForEntry(before));
    if (who === 'household') {
      t.equal(before.line.state, 'cantTell');
      t.equal(
        before.words,
        "3389 is right for PREC-1001. Pacioli can't tell whether the stock and the cost are. If your accountant has looked at them, nothing is left to do. The line can stay."
      );
    } else t.equal(before.count, 0);
    await x.entry(-40000);
    const after = await x.said();
    t.equal(after.count, 1, 'the entry put it off');
    if (who === 'household') {
      t.match(
        after.words,
        /Counting them, 3389 has 40,000 đồng too much on its cre/
      );
      t.notOk(/3389 is right/.test(after.words));
    } else t.equal(after.amount, -40000);
    await closeAll();
  });

test('before the debit note, no amount and no entry', async (t) => {
  for (const method of METHODS) {
    const x = await start(method, 'household', PLAIN);
    await follow(x, 'BR', 1);
    const before = await x.said();
    t.equal(before.amount, 0);
    t.notOk(asksForEntry(before));
    // At average cost the older list has nothing on it, so nothing is said.
    t.equal(before.count, method === 'FIFO' ? 1 : 0);
    if (method === 'FIFO') {
      t.equal(before.line.reason, 'waits');
      t.match(before.words, /make no entry for it\. Look here again after/);
    }
    // Dated in January: December still waits, and January says what is left.
    await x.note(1, 2, '2027-01-05');
    const december = await x.said();
    t.equal(december.amount, 0, `${method}: December`);
    t.equal(december.count, before.count);
    const january = await x.said('2027-01-31');
    t.equal(january.amount, await x.open(), `${method}: January`);
    t.equal(january.amount, -20000);
    await closeAll();
  }
});

test('where no entry is asked for, none is described', async (t) => {
  const isDescribed = /Make the entry|hãy lập bút toán đối|zrób zapis w kor/;
  for (const [remark, date] of [
    [undefined, '2027-01-10'],
    ['a difference in price', YEAR_END],
  ] as [string | undefined, string][]) {
    const x = await start('MovingAverage', 'household', TWO);
    await follow(x, 'BRN', 1);
    const open = await x.open();
    const all = (words: Record<string, string>) =>
      Object.values(words).join(' ');
    t.match(all((await x.said()).line.words), isDescribed, 'before it');
    await x.entry(-open, remark, date);
    const { line, words } = await x.said();
    t.notOk(isDescribed.test(all(line.words)), `${date}: not after it`);
    t.match(words, /can't tell whether the stock and the cost are right/);
    await closeAll();
  }
});

test('free goods back, and no debit note for them yet', async (t) => {
  for (const method of METHODS)
    for (const isNow of [false, true]) {
      const label = `${method}, ${isNow ? 'now' : 'an earlier version'}`;
      const x = await start(method, 'household', FREE);
      await x.bill();
      await x.send(1, 2, isNow);
      const open = await x.open();
      const before = await x.said();
      t.equal(before.amount, open, `${label}: ${open} is named`);
      // Now they go back at their own price, 0, and leave nothing; first in,
      // first out, an earlier version's return cost nothing here either.
      t.equal(open !== 0, !isNow && method !== 'FIFO', label);
      if (open)
        t.match(before.words, /have one entered for them at price 0 first/);
      else t.notOk(asksForEntry(before));
      await x.note(1, 2);
      const after = await x.said();
      t.equal(after.amount, await x.open(), `${label}: after the note`);
      t.notOk(/at price 0/.test(after.words), 'the note is in');
      await closeAll();
    }
});

test('a cancelled bill, and goods that went back', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BR', 1);
  await x.bills[0].cancel();
  const { line, words, amount } = await x.said();
  t.equal(line.reason, 'waits');
  t.equal(amount, 0);
  t.match(words, /^PINV-1001 was cancelled, .* Goods of PREC-1001 went back/);
  await closeAll();
});

test('an entry made before the debit note is seen after it', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BR', 1);
  await x.entry(-20000);
  await x.note(1, 2);
  t.equal(await x.open(), -40000);
  const { words, count } = await x.said();
  t.equal(count, 1);
  t.match(
    words,
    /Counting them, 3389 has 40,000 đồng too much on its credit side/
  );
  await closeAll();
});

test('a return made now, with its note to come, has no line', async (t) => {
  for (const method of METHODS)
    for (const line of [0, 1]) {
      const x = await start(method, 'household', PLAIN);
      await x.bill();
      await x.send(line, 2, true);
      t.equal((await x.said()).count, 0, `${method}, line ${line + 1}`);
      await closeAll();
    }
});

test('one line billed and the rest to come', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await x.send(1, 2);
  await x.bill(PLAIN.slice(0, 1));
  const { amount, words, count } = await x.said();
  t.equal(amount, 0);
  if (count) t.match(words, /not everything is billed yet/);
  await closeAll();
});

/** 5 of the first price are billed and go back; the rest is still to come. */
const isWaiting = async (t: Test, x: Books, label: string) => {
  t.notEqual(await x.open(), 0, `${label}: 3389 has an amount`);
  const said = await x.said();
  t.equal(said.amount, 0, `${label}: none is named`);
  t.notOk(asksForEntry(said), `${label}: no entry is asked for`);
};

test('as many billed as kept, but other ones: two documents are to come', async (t) => {
  for (const method of METHODS)
    for (const who of WHO)
      for (const isNoteFirst of [true, false]) {
        const x = await start(method, who, TWO);
        const label = `${method}, ${who}`;
        await x.bill(TWO.slice(0, 1));
        await x.send(0, 5, true);
        await isWaiting(t, x, label);
        const rest = [() => x.note(0, 5), () => x.bill(TWO.slice(1))];
        if (!isNoteFirst) rest.reverse();
        await rest[0]();
        await isWaiting(t, x, `${label}, one more in`);
        await rest[1]();
        t.equal(await x.open(), 0, `${label}: both in, 3389 is 0`);
        const after = await x.said();
        t.equal(after.amount, 0, label);
        t.notOk(asksForEntry(after), label);
        await closeAll();
      }
});

test('other goods of the receipt aren’t billed yet: no amount', async (t) => {
  for (const method of METHODS) {
    const x = await start(method, 'household', PLAIN, { other: [3, 70000] });
    await follow(x, 'BRN', 1);
    await isWaiting(t, x, method);
    await closeAll();
  }
});

test('the same with bills in another currency', async (t) => {
  for (const method of METHODS) {
    const x = await start(method, 'household', PLAIN);
    const { fyo } = x.g;
    const party = 'Sample Supplier USD';
    await fyo.doc
      .getNewDoc('Party', {
        name: party,
        role: 'Supplier',
        currency: 'USD',
        defaultAccount: x.g.acc('331'),
      })
      .sync();
    const bill = await x.g.post(
      'PurchaseInvoice',
      {
        party,
        date: day('2026-12-10'),
        account: x.g.acc('331'),
        currency: 'USD',
        exchangeRate: 25000,
        backReference: x.receipt,
      },
      [{ item: x.item, account: x.g.acc('3389'), rate: 4, quantity: 5 }]
    );
    t.equal(bill.items[0].rate.float, 4);
    await x.send(0, 5, true, '2026-12-11');
    await isWaiting(t, x, method);
    await closeAll();
  }
});

test('all is in, but the debit note names the other price: it is named', async (t) => {
  for (const method of METHODS) {
    const x = await start(method, 'household', PLAIN);
    await x.bill();
    await x.send(0, 2);
    await x.note(1, 2);
    t.notEqual(await x.open(), 0, method);
    await isAnswered(t, x, method);
    await closeAll();
  }
});

test("the page's entry was right, and the documents left more: one more", async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BRN', 1);
  const open = await x.open();
  await x.entry(-open / 2);
  const { line, words } = await x.said();
  t.match(
    words,
    /before that\. If they are all right, .* one more entry for it puts 3389 right: against 632, with the receipt's number in its remark\. Pacioli can't tell/
  );
  t.match(line.words.vi, /lập thêm một bút toán cho số tiền này/);
  t.match(line.words.pl, /jeszcze jeden zapis na tę kwotę/);
  await x.entry(-(await x.open()));
  t.equal(await x.open(), 0);
  const after = await x.said();
  t.equal(after.amount, 0);
  t.match(
    after.words,
    /^3389 is right for PREC-1001 with JV-1001 .*, JV-1002 /
  );
  await closeAll();
});

test('entries with the number, without it, both, and taken back', async (t) => {
  const books = async () => {
    const x = await start('FIFO', 'household', PLAIN);
    await follow(x, 'BRN', 1);
    return x;
  };
  let x = await books();
  await x.entry(20000, 'a difference in price');
  let said = await x.said();
  t.match(said.words, /JV-1001 .* may have corrected 3389 for PREC-1001/);
  t.match(
    said.words,
    /If it isn't, 3389 is still wrong: debit 3389 for 20,000/
  );
  t.notOk(/To correct 3389/.test(said.steps), 'no other one beside it');
  await x.entry(20000);
  said = await x.said();
  t.match(said.words, /JV-1001 .* the same amount without the receipt's num/);
  t.match(said.words, /3389 has 20,000 đồng too much on its debit side/);
  await closeAll();

  for (const [remark, isSure] of [
    ['takes back JV-1001', true],
    ['back, for PREC-1001', true],
    ['a mistake', false],
  ] as [string, boolean][]) {
    x = await books();
    await x.entry(20000);
    await x.entry(-20000, remark);
    t.equal(await x.open(), -20000);
    said = await x.said();
    if (isSure) t.equal(said.amount, -20000, `${remark}: it is off again`);
    else
      t.match(said.words, /JV-1002 .* is the exact opposite of a correction/);
    await closeAll();
  }
});

test('a company that deducts VAT counts entries by the same rule', async (t) => {
  const x = await start('FIFO', 'tt133', PLAIN);
  await follow(x, 'BRN', 1);
  t.equal((await x.said()).amount, -20000);
  await x.entry(20000);
  t.equal((await x.said()).count, 0, 'corrected');
  await x.entry(-20000, 'takes back JV-1001');
  t.equal((await x.said()).amount, -20000, 'and taken back by its number');
  t.equal((await openAfterReturns(x.g.fyo, YEAR_END)).length, 1);
  await closeAll();
});

test('two receipts, one of each side', async (t) => {
  for (const method of METHODS) {
    const a = await start(method, 'household', PLAIN);
    await follow(a, 'BRN', 1);
    const b = await start(method, 'household', PLAIN, { inside: a.g });
    await follow(b, 'BRN', 0);
    t.equal((await a.said()).amount, -20000, `${method}: the first`);
    t.equal((await b.said()).amount, 20000, `${method}: the second`);
    await a.entry(20000);
    await b.entry(-20000);
    for (const x of [a, b]) {
      const said = await x.said();
      t.equal(said.amount, 0);
      t.notOk(asksForEntry(said));
    }
    await closeAll();
  }
});

test('a customer brings a part back; the return is entered late', async (t) => {
  for (const method of METHODS as readonly Method[]) {
    const x = await start(method, 'household', TWO);
    await x.bill();
    const sale = await x.sell(6);
    await x.back(sale, 3);
    await follow(x, 'RN', 1);
    await isAnswered(t, x, `${method}: a customer's return`);
    await closeAll();

    const y = await start(method, 'household', TWO);
    await y.bill(TWO, '2026-12-10');
    await y.send(1, 2, false, '2026-12-05');
    await y.note(1, 2, '2026-12-12');
    await isAnswered(t, y, `${method}: dated before the bill`);
    await closeAll();
  }
});

test('put right by the goods, with 3389 as the other account', async (t) => {
  // Out at what they are worth in the books, in at 20,000 less or more.
  for (const line of [0, 1])
    for (const who of ['household', 'tt133'] as Who[]) {
      const x = await start('FIFO', who, PLAIN);
      await follow(x, 'BRN', line);
      const open = await x.open();
      const worth = (await x.g.worth(x.item)) as number;
      for (const [movementType, place, value] of [
        ['MaterialIssue', 'fromLocation', worth],
        ['MaterialReceipt', 'toLocation', worth + open],
      ] as [string, string, number][])
        await x.g.post('StockMovement', { movementType, date: day(YEAR_END) }, [
          {
            item: x.item,
            [place]: x.g.location,
            quantity: 8,
            rate: value / 8,
            account: x.g.acc('3389'),
          },
        ]);
      t.equal(await x.open(), 0, `${who}, line ${line + 1}: 3389 is right`);
      const said = await x.said();
      t.equal(said.amount, 0, 'so no amount');
      t.notOk(asksForEntry(said), 'and no entry');
      await closeAll();
    }
});

test('an entry that may be the correction: only 3389 is right with it', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BRN', 1);
  await x.entry(20000, 'a difference in price');
  const { words } = await x.said();
  t.match(words, /nothing is left to do on 3389\./);
  t.notOk(/still off/.test(words), 'what a cost account is then off by');
  await closeAll();
});

test("an entry with the goods return's number counts", async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BRN', 1);
  await x.entry(20000, 'for PREC-1002');
  const { words, amount } = await x.said();
  t.equal(amount, 0);
  t.match(words, /3389 is right for PREC-1001 with JV-1001/);
  await closeAll();
});

test('goods that only came, or after the day, clear nothing', async (t) => {
  for (const who of ['household', 'tt133'] as Who[]) {
    const x = await start('FIFO', who, PLAIN);
    await follow(x, 'BRN', 0);
    const move = async (
      movementType: string,
      place: string,
      [quantity, rate]: [number, number],
      date: string
    ) =>
      x.g.post('StockMovement', { movementType, date: day(date) }, [
        {
          item: x.item,
          [place]: x.g.location,
          quantity,
          rate,
          account: x.g.acc('3389'),
        },
      ]);
    await move('MaterialReceipt', 'toLocation', [1, 20000], YEAR_END);
    t.equal(await x.open(), 0, `${who}: 3389 has them too`);
    t.equal((await x.said()).amount, 20000, 'they are for something else');
    await closeAll();

    const y = await start('FIFO', who, PLAIN);
    await follow(y, 'BRN', 1);
    const worth = (await y.g.worth(y.item)) as number;
    for (const [type, place, value] of [
      ['MaterialIssue', 'fromLocation', worth],
      ['MaterialReceipt', 'toLocation', worth - 20000],
    ] as [string, string, number][])
      await y.g.post(
        'StockMovement',
        { movementType: type, date: day('2027-01-05') },
        [
          {
            item: y.item,
            [place]: y.g.location,
            quantity: 8,
            rate: value / 8,
            account: y.g.acc('3389'),
          },
        ]
      );
    const said = await y.said();
    t.equal(said.amount, -20000, `${who}: December has it`);
    if (who === 'household')
      t.match(said.words, /3389 isn't off by this amount today/);
    t.equal((await y.said('2027-01-31')).amount, 0, 'January has none');
    await closeAll();
  }
});

test('a bill at another price: what is left is for another reason', async (t) => {
  const x = await start('FIFO', 'tt133', PLAIN);
  await x.bill([
    [5, 105000],
    [5, 120000],
  ]);
  await follow(x, 'RN', 1);
  t.notEqual(await x.open(), 0);
  t.deepEqual(await openAfterReturns(x.g.fyo, YEAR_END), []);
  await closeAll();
});

test('the returns read the same list, and say the cost is unknown', async (t) => {
  const x = await start('FIFO', 'household', PLAIN);
  await follow(x, 'BR', 1);
  const list = async (options: object) =>
    (await wrongAmountList(x.g.fyo, YEAR_END, options))!;
  const cit = { isReturn: true, costOnly: true };
  t.match(
    (await list(cit)).lines[0].words.en,
    /The cost of these goods in 2026 couldn't be checked either\.$/
  );
  await x.note(1, 2);
  for (const options of [cit, { isReturn: true }]) {
    const [line] = (await list(options)).lines;
    t.deepEqual(line.open, [{ receipt: x.receipt, amount: '-20000.00' }]);
    t.match(line.words.en, /didn't check the stock and the cost accounts/);
  }
  await x.entry(20000);
  t.match(
    (await list(cit)).lines[0].words.en,
    /can't tell whether the stock and the cost are/
  );
  t.equal(
    await wrongAmountList(x.g.fyo, '2027-12-31', cit),
    null,
    'not in a later year'
  );
  await closeAll();
});
