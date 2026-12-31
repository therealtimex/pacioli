/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 366: Month end's lines on 3389 say what is off now. An entry of the
 * amount without the receipt's number may be the correction: nobody is asked
 * for another one before a person has looked, and with one that has the number
 * it may be in twice. Whoever follows the words never makes 3389 worse.
 * Issue 367: the same over a year's end, for each cost account. Synthetic.
 */
import test from 'tape';
import { wrongAmountList } from '../wrongAmounts';
import type { WrongAmountLine } from '../wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';
import { books, noteOn3389, Y26, Y27 } from './wrongAmountBooks357';

const JAN = '2027-01-15';
const LANGS = ['en', 'vi', 'pl'] as const;
type Books = Awaited<ReturnType<typeof books>>;
const costOf = (l: WrongAmountLine) =>
  Object.fromEntries(
    l.cost.map((c) => [c.account.split(' ')[0], Number(c.amount)])
  );
const openOf = (l: WrongAmountLine) => l.open.map((o) => Number(o.amount));
const offered = (l: WrongAmountLine) => l.possible.map((p) => p.name);
const count = async (x: Books, d = Y26) => (await x.list(d))?.count ?? 0;
/** The step that asks for an entry on 3389. */
const STEP = {
  en: /To correct 3389, make a journal entry/,
  vi: /Để sửa 3389, hãy lập một bút toán/,
  pl: /Aby skorygować 3389, zrób zapis/,
};
const vnd = (n: number) => Math.abs(n).toLocaleString('en-US');
const STOCK_STEP = /To correct the stock, the goods go out and in again/;
/** 3 sold on 632 and 4 sent back; the stock is right, 3389 has 30,000. */
async function off30(method: Any = 'FIFO', inside?: Any) {
  const x = await books(method, 3, 0, inside);
  await x.outAndIn('3389');
  return x;
}

for (const method of METHODS)
  test(`366, ${method}: the correction without the number`, async (t) => {
    const x = await off30(method);
    t.match((await x.list())!.advice!.en, STEP.en, 'off: the step is there');
    const jv = (await x.entry(-30000, Y26, '632', '')).name;
    t.equal(await x.off(), 0);
    const list = (await x.list())!;
    const l = list.lines[0];
    const r = x.r.name;
    t.deepEqual(offered(l), [jv]);
    for (const lang of LANGS) {
      t.equal(l.words[lang].indexOf(jv), 0, `${lang}: the line begins with it`);
      t.doesNotMatch(list.advice![lang], STEP[lang], `${lang}: no step`);
    }
    t.ok(
      l.words.en.startsWith(
        `${jv} (31/12/2026; no reference or remark) may have corrected 3389 for ${r} already: the amount is the same, but the receipt's number is missing. Make no further entry on 3389 for it before your accountant has looked. If it is the correction, nothing is left to do. If it isn't, 3389 is still wrong: credit 3389 for 30,000 đồng against 632 - Giá vốn hàng bán, and put ${r} in the entry's reference. What follows doesn't count ${jv}. `
      ),
      l.words.en
    );
    // The second one all the same: not "corrected".
    const second = await x.entry(-30000);
    t.equal(await x.off(), -30000);
    const twice = (await x.list())!;
    t.deepEqual(
      [twice.count, twice.lines[0].state, offered(twice.lines[0])],
      [1, 'open', [jv]]
    );
    t.deepEqual(
      twice.lines[0].entries.map((e) => e.name),
      [second.name]
    );
    t.match(
      twice.lines[0].words.en,
      /the correction may be in twice\..* 3389 has 30,000 đồng too much on its credit side, and one of them has to be taken back\. If it is for something else, nothing is left to do\./
    );
    t.match(twice.lines[0].words.vi, /ghi hai lần.* thừa 30\.000 đồng bên Có/);
    t.match(twice.lines[0].words.pl, /dwa razy.* za dużo po stronie Ma/);
    t.doesNotMatch(twice.advice!.en, STEP.en);
    t.equal(await count(x, Y27), 1, 'next year too: 3389 may still be off');
    // Taken back in January, also without the number.
    await x.entry(30000, JAN, { 632: -30000 }, `takes back ${jv}`);
    t.equal(await x.off(), 0);
    t.equal((await x.mine()).state, 'correctedLater');
    t.match(
      (await x.mine()).words.en,
      new RegExp(
        `corrected after this period, by JV-.* Don't cancel ${
          jv as string
        } as well\\.$`
      )
    );
    t.equal(await x.list(Y27), null, 'then nothing is left');
  });

test('366: an entry before the stock is put right', async (t) => {
  for (const isNumbered of [true, false]) {
    const x = await books('FIFO', 3);
    const [open] = openOf(await x.mine());
    const remark = isNumbered ? undefined : 'a correction';
    const jv = (await x.entry(-open, Y26, '632', remark)).name;
    t.equal(await x.off(), 0);
    const list = (await x.list())!;
    const { en } = list.lines[0].words;
    t.match(list.advice!.en, STOCK_STEP, 'the stock’s steps stay');
    t.doesNotMatch(list.advice!.en, STEP.en, 'no second entry');
    if (isNumbered)
      t.ok(en.includes(`with ${jv} (31/12/2026): make no further entry on it`));
    else {
      t.match(en, /If it is the correction, nothing is left to do on 3389\./);
      t.match(en, /against the same cost account as for the stock/);
    }
    await x.outAndIn('632');
    t.equal(await count(x), isNumbered ? 0 : 1);
    t.equal(await x.off(), 0);
    if (!isNumbered)
      t.match(
        (await x.mine()).words.en,
        /If it is the correction, nothing is left to do\./
      );
  }
});

test('366: entries for something else', async (t) => {
  const x = await off30();
  const { g } = x;
  const other = await g.receive(
    [{ item: x.a, quantity: 1, rate: 5000 }],
    '2026-12-20'
  );
  const bill = await g.billOf(other, '2026-12-20', { [x.a]: {} });
  await g.fyo.db.update('PurchaseInvoice', {
    name: bill.name,
    supplierReference: 'AB-0044',
  });
  const gone = await g.receive(
    [{ item: x.a, quantity: 1, rate: 5000 }],
    '2026-12-20'
  );
  await gone.cancel();
  const [own] = (await x.mine()).documents;
  await g.fyo.db.update('PurchaseInvoice', {
    name: own,
    supplierReference: 'CD-0055',
  });
  for (const [what, cost, text, isOffered] of [
    ['another receipt', '632', `for ${other.name}`, false],
    ['another bill', '632', `(${bill.name as string})`, false],
    ['another bill, by the supplier’s number', '632', 'HD AB-0044.', false],
    ['this bill, by the supplier’s number', '632', 'HD CD-0055', true],
    ['a number nobody has', '632', 'HD-0099', true],
    ['a cancelled receipt', '632', `for ${gone.name as string}`, true],
    ['a stock movement', '632', 'after STM-0001', true],
    ['only a date', '632', '20/12/2026', true],
    ['another split', '6422', 'office', true],
    ['not a cost', '1111', 'cash', false],
  ] as const) {
    const e = await x.entry(-30000, '2026-12-20', cost, text);
    const list = (await x.list())!;
    const l = list.lines.find((y) => y.receipts.includes(x.r.name))!;
    t.deepEqual(offered(l), isOffered ? [e.name] : [], what);
    if (isOffered) {
      t.ok(l.words.en.includes(`${e.name} (20/12/2026; “${text}”)`), 'as is');
      t.match(l.words.en, /If it is the correction, .* If it isn't, 3389/);
      t.equal(/nothing is left to do\. If/.test(l.words.en), cost === '632');
    } else t.match(list.advice!.en, STEP.en, 'the fault stays, with its step');
    await e.cancel();
  }
});

test('366: two receipts off by the same, one entry without a number', async (t) => {
  const a = await off30();
  const b = await off30('FIFO', a.g);
  const jv = (await a.entry(-30000, Y26, '632', 'x')).name;
  for (const x of [a, b]) {
    const l = await x.mine();
    t.deepEqual(offered(l), [jv]);
    t.ok(
      l.words.en.includes(
        `${jv} fits ${a.r.name}, ${b.r.name} and can be the correction for only one of them.`
      )
    );
  }
  t.doesNotMatch((await a.list())!.advice!.en, STEP.en);
  // The accountant: it is a's, and b gets its own.
  await b.entry(-30000);
  // Nobody else can know that: it can be in twice, until it has a's number.
  t.match((await b.mine()).words.en, /may be in twice/);
  t.deepEqual(offered(await a.mine()), [jv], 'a still has it');
  t.doesNotMatch((await a.mine()).words.en, / fits /, 'and only a');
  await a.entry(-30000);
  for (const x of [a, b])
    t.match((await x.mine()).words.en, /may be in twice/, 'one too many now');
});

test('366: two entries without a number for one receipt', async (t) => {
  const x = await off30();
  for (const text of ['one', 'two']) await x.entry(-30000, Y26, '632', text);
  const l = await x.mine();
  t.equal(l.possible.length, 2);
  t.match(l.words.en, /If more than one of them is the correction/);
});

for (const method of METHODS)
  test(`366, ${method}: the number, and a wrong split`, async (t) => {
    const x = await off30(method);
    const jv = (await x.entry(-30000, Y26, { 632: 12000, 6422: 18000 })).name;
    const list = (await x.list())!;
    const [l] = list.lines;
    t.deepEqual([openOf(l), costOf(l)], [[], { 632: -18000, 6422: 18000 }]);
    t.doesNotMatch(l.words.en, /3389\) has/, 'nothing is off on 3389');
    t.ok(l.words.en.includes(`with ${jv} (31/12/2026): make no further entry`));
    t.doesNotMatch(list.advice!.en, STEP.en);
    await x.entry(0, Y26, { 632: 18000, 6422: -18000 });
    t.equal((await x.mine()).state, 'corrected', 'moved between them');
    t.equal(await x.off(), 0);
    await x.entry(-30000, Y26, { 1111: 30000 }, 'x');
    t.equal((await x.mine()).state, 'corrected', 'cash is no cost');
  });

/** Does what the line says until nothing is asked, or it says to ask. */
async function follow(t: Any, x: Books, what: string) {
  let before = Math.abs(await x.off());
  for (let step = 0; step < 6; step++) {
    const list = await x.list();
    if (!list?.count) break;
    const [l] = list.lines;
    const isAsk = STEP.en.test(list.advice!.en);
    if (STOCK_STEP.test(list.advice!.en)) await x.outAndIn('632');
    else if (isAsk) {
      const each = Object.fromEntries(
        Object.entries(costOf(l)).map(([a, n]) => [a, -n])
      );
      await x.entry(-openOf(l)[0], Y26, each);
    } else if (/one of them has to be taken back/.test(l.words.en))
      return 'ask';
    else if (/from one cost account to the other/.test(l.words.en))
      await x.entry(
        0,
        Y26,
        Object.fromEntries(Object.entries(costOf(l)).map(([a, n]) => [a, -n]))
      );
    else {
      t.match(l.words.en, /before (your accountant has looked|that)\./, what);
      return 'ask';
    }
    const now = Math.abs(await x.off());
    // The stock's own step can move 3389 only towards what is right.
    t.ok(now <= before, `${what}: step ${step + 1}, ${now} after ${before}`);
    before = now;
  }
  t.equal(await x.off(), 0, `${what}: 3389 is right`);
  t.equal(await count(x), 0, `${what}: and the list is empty`);
  return 'right';
}

type Entry = [number, Any?, string?];
const STATES: [string, Entry[], string][] = [
  ['no entry', [], 'right'],
  ['the right one', [[1]], 'right'],
  ['without the number', [[1, undefined, 'x']], 'ask'],
  ['in twice', [[1], [1]], 'ask'],
  ['in twice, one without the number', [[1], [1, undefined, 'x']], 'ask'],
  ['another account', [[1, '6422']], 'right'],
  ['another account, without the number', [[1, '6422', 'x']], 'ask'],
  ['half of it', [[0.5]], 'ask'],
  ['two halves', [[0.5], [0.5]], 'right'],
  ['for another document', [[1, undefined, 'PINV-1001x']], 'ask'],
  [
    'without the number, then on another',
    [
      [1, undefined, 'x'],
      [1, '6422'],
    ],
    'ask',
  ],
  [
    'taken back by its number',
    [[1], [-1, undefined, 'takes back JV-1001']],
    'right',
  ],
];
for (const method of METHODS)
  for (const isStockFirst of [true, false])
    test(`366, ${method}: whoever follows the line${
      isStockFirst ? '' : ', the stock last'
    }`, async (t) => {
      for (const [what, entries, end] of STATES) {
        const x = await books(method, 3);
        if (isStockFirst) await x.outAndIn('632');
        const [open] = openOf(await x.mine());
        for (const [part, cost, text] of entries)
          await x.entry(-open * part, Y26, cost, text);
        t.equal(await follow(t, x, what), end, what);
      }
    });

test('367: a closed year, two cost accounts', async (t) => {
  for (const isBoth of [true, false]) {
    const x = await books('FIFO', 2, 1);
    const [y26, y27] = [await x.mine(), (await x.list(Y27))!];
    const own = costOf(y26);
    t.deepEqual(own, { 632: -20000, 6422: -10000 });
    t.match(
      y27.lines[0].words.en,
      /Cost account: 632.* \(20,000 đồng too low\), 6422.* \(10,000 đồng too low\)\./,
      'the amount of each'
    );
    t.match(y27.advice!.en, /use one of them for the stock/);
    // 3389 is put right with the stock: only the split is left.
    const [open] = openOf(await x.mine(Y27));
    await x.outAndIn('632', JAN);
    await x.entry(-open, JAN, '632');
    const left = await x.mine(Y27);
    t.equal(await x.off(), 0);
    t.deepEqual(openOf(left), []);
    t.match(
      left.words.en,
      /Together with the earlier year: 632.* \(10,000 đồng too high\), 6422.* \(10,000 đồng too low\)\./
    );
    t.doesNotMatch(left.words.en, /the same amount the other way round/);
    t.match(left.words.en, /from one cost account to the other/);
    const move = { 632: -10000, 6422: 10000 };
    const remark = isBoth ? undefined : 'no number';
    await x.entry(0, JAN, move, remark);
    t.equal(await count(x, Y27), isBoth ? 0 : 1, 'with the number it counts');
  }
});

test('367: only the stock and two costs, put right on one of them', async (t) => {
  // The bookkeeper's company J: 3 sold, 3 used, nothing sent back.
  const x = await books('FIFO', 3, 3, undefined, 0);
  t.deepEqual(costOf(await x.mine()), { 632: -30000, 6422: -30000 });
  await x.outAndIn('632', JAN);
  const l = await x.mine(Y27);
  t.deepEqual([l.state, costOf(l)], ['open', { 632: 60000 }]);
  t.match(
    l.words.en,
    /Together with the earlier year: 632.* \(30,000 đồng too high\), 6422.* \(30,000 đồng too low\)\./
  );
  t.doesNotMatch(l.words.en, /the same amount the other way round/);
  await x.entry(0, JAN, { 632: -30000, 6422: 30000 });
  t.equal(await count(x, Y27), 0, 'the entry between them ends it');
  t.match((await x.mine(Y27)).words.en, /corrected by JV-.*only together/);
  // One account: the years are even, as before.
  const y = await books('FIFO', 3, 0, undefined, 0);
  await y.outAndIn('632', JAN);
  t.equal((await y.mine(Y27)).state, 'correctsEarlier');
  t.equal(await count(y, Y27), 0);
});

test('366: on an account that isn’t a cost, the years after too', async (t) => {
  const x = await off30();
  await x.entry(-30000, Y26, { 1111: 30000 });
  for (const d of [Y26, Y27]) {
    const l = (await x.list(d))!.lines[0];
    t.match(l.words.en, /on an account that isn't a cost/, d);
    t.doesNotMatch(l.words.en, /It has to be dated in/);
  }
  t.equal(
    await wrongAmountList(x.g.fyo, Y27, { costOnly: true }),
    null,
    'no cost of 2027'
  );
  await x.entry(0, JAN, { 632: 10000, 1111: -10000 });
  t.match((await x.mine(Y27)).words.en, /too low\).* isn't a cost/, 'a part');
  await x.entry(0, JAN, { 632: 20000, 1111: -20000 });
  t.equal(await count(x, Y27), 0, 'moved to the cost');
});

test('366: the year and the amounts of the entry between two costs', async (t) => {
  const x = await off30();
  await x.entry(-30000, Y26, { 632: 12000, 6422: 18000 });
  const { words } = await x.mine();
  t.match(words.en, /amounts given here, .* dated in 2026\. If 2026 is closed/);
  t.match(words.vi, /ghi ngày trong năm 2026\. Nếu năm 2026 đã khóa sổ/);
  t.match(words.pl, /datę z okresu 2026\. Jeśli ten okres jest zamknięty/);
  t.equal(await count(x, Y27), 0, 'nothing is wrong in 2027');
  // The stock of last year put right in January: the entry is January's.
  const y = await books('FIFO', 3, 3, undefined, 0);
  await y.outAndIn('632', JAN);
  const late = (await y.mine(Y27)).words.en;
  t.match(late, /given together with the earlier year, .* dated in 2027\./);
  t.doesNotMatch(late, /is closed/);
});

test('366: 3389 is right, but may have it twice', async (t) => {
  const maybe =
    /Make no further entry on 3389 for PREC-\d+: JV-1002 .* puts it right, but JV-1001 \(.*; “x”\) has the same amount .* 3389 has [\d,]+ đồng too much on its (credit|debit) side/;
  const x = await off30();
  await x.entry(-30000, Y26, '632', 'x');
  await x.entry(-30000, Y26, '6422');
  const l = await x.mine();
  t.match(l.words.en, maybe, 'and a wrong split');
  t.doesNotMatch(l.words.en, /3389 is right for/);
  t.deepEqual(offered(l), ['JV-1001'], 'a link for it');
  const y = await books('FIFO', 3);
  const [open] = openOf(await y.mine());
  await y.entry(-open, Y26, '632', 'x');
  await y.entry(-open);
  t.match((await y.mine()).words.en, maybe, 'and the stock not yet');
  t.match((await y.list())!.advice!.en, STOCK_STEP);
});

test('366: without the number, on another cost account', async (t) => {
  const x = await off30();
  await x.entry(-30000, Y26, '6422', 'x');
  const l = await x.mine();
  t.match(
    l.words.en,
    /nothing is left to do on 3389\. But the cost accounts are then still off: 632.* \(30,000 đồng too low\), 6422.* \(30,000 đồng too high\)\. An entry between them/
  );
  t.match(l.words.vi, /vẫn sai: 632.*thấp hơn.*6422.*cao hơn/);
  t.match(l.words.pl, /nadal błędne: 632.*za niskie.*6422.*za wysokie/);
  const move = await x.entry(0, Y26, { 632: 30000, 6422: -30000 });
  const then = await x.mine();
  t.match(then.words.en, /If it is the correction, nothing is left to do\./);
  t.ok(
    then.words.en.includes(`cost accounts count ${move.name as string} (`),
    'the entry between them is named'
  );
  t.deepEqual([then.state, openOf(then)], ['open', [30000]], '3389 as before');
});

test('366: a correction taken back by its own number', async (t) => {
  const x = await off30();
  const jv = (await x.entry(-30000)).name as string;
  t.equal((await x.mine()).state, 'corrected');
  await x.entry(30000, Y26, '632', `đảo ${jv}`);
  t.deepEqual(openOf(await x.mine()), [30000], 'off again');
  t.match((await x.list())!.advice!.en, STEP.en);
  await x.entry(-30000);
  t.equal((await x.mine()).state, 'corrected');
});

test('366: the number of the goods sent back, or of a cancelled entry', async (t) => {
  for (const what of ['goods sent back', 'replaces a cancelled one']) {
    const x = await off30();
    let text: string;
    if (what === 'goods sent back') {
      const [{ name }] = (await x.g.fyo.db.getAllRaw('PurchaseReceipt', {
        fields: ['name'],
        filters: { returnAgainst: x.r.name },
      })) as { name: string }[];
      text = `${what} ${name}`;
    } else {
      const wrong = await x.entry(-30000);
      await wrong.cancel();
      text = `replaces ${wrong.name as string}`;
    }
    const jv = (await x.entry(-30000, Y26, '632', text)).name;
    t.deepEqual(offered(await x.mine()), [jv], what);
    t.match(
      (await x.mine()).words.en,
      /If it is the correction, .* If it isn't/
    );
    t.doesNotMatch((await x.list())!.advice!.en, STEP.en, 'no second entry');
    await x.entry(-30000);
    t.match((await x.mine()).words.en, /may be in twice/, 'nor called right');
    t.equal(await count(x), 1);
  }
  // Goods of another receipt, sent back.
  const x = await off30();
  const y = await off30('FIFO', x.g);
  const [{ name }] = (await x.g.fyo.db.getAllRaw('PurchaseReceipt', {
    fields: ['name'],
    filters: { returnAgainst: y.r.name },
  })) as { name: string }[];
  const jv = (await x.entry(-30000, Y26, '632', `goods back ${name}`)).name;
  t.deepEqual(offered(await x.mine()), [], 'another receipt’s');
  t.deepEqual(offered(await y.mine()), [jv]);
});

/** Two receipts of the same goods on one line, so many of each sent back. */
async function twoOnOneLine(back: [number, number]) {
  const g = (await goods('FIFO', 'household')) as Any;
  const a = await g.item();
  const made: Any[] = [];
  const bills: Any[] = [];
  for (const i of [0, 1]) {
    const day1 = `2026-12-0${i + 1}`;
    made.push(await g.receive([{ item: a, quantity: 10, rate: 100000 }], day1));
    bills.push(await g.billOf(made[i], '2026-12-14', { [a]: {} }));
  }
  await g.ship(a, '2026-12-05', 4);
  for (const i of [0, 1])
    await g.sendBack(made[i], a, `2026-12-0${i + 6}`, back[i]);
  for (const i of [0, 1])
    await noteOn3389(g, bills[i], '2026-12-15', { [a]: back[i] });
  // The entries of these books, and the stock's step, with this line.
  const x = await books('FIFO', 0, 0, g, 0);
  const list = (d = Y26) => wrongAmountList(g.fyo, d);
  const line = async (d = Y26) => (await list(d))!.lines[0];
  for (const s of (await line()).stock)
    for (const [movementType, place, value] of [
      ['MaterialIssue', 'fromLocation', s.booked],
      ['MaterialReceipt', 'toLocation', s.right],
    ])
      await g.post('StockMovement', { movementType, date: day(Y26) }, [
        {
          item: a,
          [place]: g.location,
          quantity: s.units,
          rate: Number(value) / s.units,
          account: g.acc('632'),
        },
      ]);
  const open = (await line()).open.map((o) => ({
    receipt: o.receipt,
    amount: Number(o.amount),
  }));
  return { ...x, list, line, open };
}

test('366: two receipts on one line, both right, and one entry more', async (t) => {
  const x = await twoOnOneLine([3, 3]);
  const [p, q] = x.open;
  t.equal(p.amount, q.amount, 'off by the same');
  const amount = vnd(p.amount);
  for (const { receipt } of x.open)
    await x.entry(-p.amount, Y26, '632', `for ${receipt}`);
  t.equal(await x.list(Y27), null);
  const jv = (await x.entry(-p.amount, Y26, '632', 'x')).name as string;
  for (const d of [Y26, Y27]) {
    const { words, possible } = await x.line(d);
    t.deepEqual(
      possible.map((o) => o.name),
      [jv]
    );
    t.equal(words.en.split(jv).length, 2, `${d}: named once`);
    t.ok(
      words.en.includes(`3389 has ${amount} đồng too much on its debit side`),
      words.en
    );
  }
  await x.entry(-p.amount, Y26, '632', 'y');
  const both = vnd(2 * p.amount);
  t.ok((await x.line()).words.en.includes(`3389 has ${both} đồng`), 'two more');
});

test('366: two receipts on one line, the second one right only later', async (t) => {
  const x = await twoOnOneLine([4, 3]);
  const [p, q] = x.open;
  t.notEqual(p.amount, q.amount);
  for (const [{ receipt, amount }, d] of [
    [p, Y26],
    [q, JAN],
  ] as const)
    for (const [cost, text] of [
      ['6422', `for ${receipt}`],
      ['632', 'x'],
    ])
      await x.entry(-amount, d, cost, text);
  const { en } = (await x.line()).words;
  const of = (n: number) => `3389 has ${vnd(n)} đồng too much`;
  t.ok(en.includes(of(p.amount)), en);
  t.notOk(en.includes(of(p.amount + q.amount)), 'only of the one it names');
  t.ok((await x.line(Y27)).words.en.includes(of(p.amount + q.amount)), 'both');
});

test('366: in twice and a wrong split, in the next year too', async (t) => {
  const x = await off30();
  const split = { 632: 12000, 6422: 18000 };
  const [one, two] = [undefined, 'x'].map((text) =>
    x.entry.bind(null, -30000, Y26, split, text)
  );
  await one();
  t.equal(await x.list(Y27), null, 'the split alone is last year’s');
  const jv = (await two()).name;
  t.match((await x.mine()).words.en, /puts it right, but JV-/);
  const l = await x.mine(Y27);
  t.deepEqual([l.state, offered(l)], ['open', [jv]]);
  t.match(l.words.en, /may be in twice.* 30,000 đồng too much on its credit/);
  t.equal(await count(x, Y27), 1);
  t.equal(
    await wrongAmountList(x.g.fyo, Y27, { costOnly: true }),
    null,
    'no cost of 2027'
  );
});

test('366: a correction taken back without any number', async (t) => {
  const taken =
    /{r}: JV-1001 .* puts it right, but JV-1002 \(31\/12\/2026; “wrong”\) is the exact opposite of a correction/;
  for (const isStockFirst of [true, false]) {
    const x = await books('FIFO', 3);
    if (isStockFirst) await x.outAndIn('632');
    const [open] = openOf(await x.mine());
    await x.entry(-open);
    const back = await x.entry(open, Y26, '632', 'wrong');
    const jv = back.name as string;
    t.equal(await x.off(), open, 'off again');
    const l = await x.mine();
    t.deepEqual([l.state, offered(l)], ['open', [jv]]);
    const amount = vnd(open);
    const end = `3389 has ${amount} đồng too much on its credit side, and ${jv} has to be cancelled, or taken back by an entry that gives the number ${jv} and not the receipt's.`;
    t.ok(l.words.en.includes(end), l.words.en);
    if (isStockFirst) {
      t.match(l.words.en, /the correction may have been taken back\./);
      t.match(l.words.vi, /bút toán sửa đã bị đảo lại.* bên Có/);
      t.match(l.words.pl, /korekta mogła zostać cofnięta.* po stronie Ma/);
      t.equal(await count(x, Y27), 1, 'and in the years after');
    } else {
      t.match(
        l.words.en,
        new RegExp(taken.source.replace('{r}', x.r.name as string))
      );
      t.doesNotMatch(l.words.en, /3389 is right for/);
      t.match(l.words.vi, /đã làm cho 3389 đúng, nhưng JV-1002/);
      t.match(l.words.pl, /sprawia, że jest prawidłowe, ale JV-1002/);
      await x.outAndIn('632');
    }
    await back.cancel();
    t.equal(await x.off(), 0);
    t.equal((await x.mine()).state, 'corrected', 'as the words say');
  }
  // For something else, by its number; and not the same accounts.
  const x = await off30();
  await x.entry(-30000);
  const other = await x.g.receive(
    [{ item: x.a, quantity: 1, rate: 5000 }],
    '2026-12-20'
  );
  await x.entry(30000, Y26, '632', `for ${other.name as string}`);
  await x.entry(30000, Y26, '6422', 'x');
  t.equal((await x.mine()).state, 'corrected');
  // Taken back in January, and that taken back too.
  await x.entry(30000, JAN, '632', 'y');
  t.equal((await x.mine()).state, 'corrected', 'it was right in 2026');
  t.match((await x.mine(Y27)).words.en, /may have been taken back/);
  await x.entry(-30000, JAN, '632', 'z');
  t.equal(await count(x, Y27), 0, 'nothing is left of it');
});

test('366: a correction taken back and made again, without numbers', async (t) => {
  for (const [first, then] of [
    ['6422', '632'],
    ['632', '6422'],
  ]) {
    const x = await off30();
    await x.entry(-30000, Y26, first);
    const back = await x.entry(30000, Y26, first, 'wrong');
    await x.entry(-30000, Y26, then, 'the right one');
    t.equal(await x.off(), 0, `${first}, then ${then}`);
    const { words } = await x.mine();
    t.match(
      words.en,
      /If JV-1002 takes the correction back and JV-1003 is the new one, 3389 is right: don't cancel only one of them/
    );
    t.match(words.vi, /Nếu JV-1002 đảo bút toán sửa và JV-1003 là/);
    t.match(words.pl, /Jeśli JV-1002 cofa korektę, a JV-1003 jest/);
    await back.cancel();
    t.doesNotMatch((await x.mine()).words.en, /don't cancel only one/);
  }
  // Two in doubt, and they don't make up for each other.
  const x = await off30();
  await x.entry(-30000);
  await x.entry(30000, Y26, '632', 'wrong');
  for (const text of ['one', 'two']) await x.entry(-30000, Y26, '6422', text);
  t.doesNotMatch((await x.mine()).words.en, /don't cancel only one/);
});

test('366: taken back, and that taken back in turn', async (t) => {
  const x = await off30();
  await x.entry(-30000);
  await x.entry(30000, Y26, '632', 'wrong');
  // As the line says to: by its number.
  const by = await x.entry(-30000, Y26, '632', 'takes back JV-1002');
  t.equal((await x.mine()).state, 'corrected');
  t.equal(await x.off(), 0);
  await by.cancel();
  await x.entry(-30000, JAN, '632', 'takes back JV-1002');
  const l = await x.mine();
  t.equal(l.state, 'correctedLater');
  t.ok(l.words.en.endsWith("Don't cancel JV-1002 as well."), l.words.en);
  t.ok(l.words.vi.endsWith('Đừng hủy thêm JV-1002.'));
  t.ok(l.words.pl.endsWith('Nie anuluj już JV-1002.'));
  t.equal(await count(x, Y27), 0);
});

for (const method of METHODS)
  test(`366, ${method}: in twice, and one of them taken back by its number`, async (t) => {
    for (const isNumberedFirst of [true, false])
      for (const [takesBack, date, withReceipt] of [
        ['the one with the number', Y26, false],
        ['the one with the number', Y26, true],
        ['the one with the number', JAN, false],
        ['the one with the number', JAN, true],
        ['the other one', Y26, false],
        ['the other one', JAN, false],
      ] as const) {
        const x = await off30(method);
        const made: Record<string, string> = {};
        for (const isNumbered of [isNumberedFirst, !isNumberedFirst])
          made[isNumbered ? 'numbered' : 'bare'] = (
            await x.entry(-30000, Y26, '632', isNumbered ? undefined : 'x')
          ).name;
        const isFirst = takesBack === 'the one with the number';
        const { numbered, bare } = made;
        const by = (
          await x.entry(
            30000,
            date,
            '632',
            `takes back ${isFirst ? numbered : bare}${
              withReceipt ? `, ${x.r.name as string}` : ''
            }`
          )
        ).name as string;
        const what = `${takesBack}, ${date.slice(0, 4)}${
          withReceipt ? ', with the receipt’s too' : ''
        }, ${isNumberedFirst ? 'made first' : 'made second'}`;
        t.equal(await x.off(), 0, `${what}: 3389 is right`);
        for (const d of [Y26, Y27]) {
          const list = await x.list(d);
          t.doesNotMatch(list?.advice?.en ?? '', STEP.en, `${d}: no step`);
          const l = list?.lines.find((y) => y.receipts.includes(x.r.name));
          if (d === Y26 && date === JAN) {
            t.equal(l?.state, 'correctedLater', d);
            t.ok(
              l?.words.en.includes(`corrected after this period, by ${by} (`),
              l?.words.en
            );
            t.ok(
              l?.words.en.endsWith(`Don't cancel ${bare} as well.`),
              'and not the other one too'
            );
          } else if (isFirst) {
            t.deepEqual(l && offered(l), [bare], `${d}: the one that is left`);
            t.match(
              l!.words.en,
              /If it is the correction, nothing is left to do\./
            );
          } else t.equal(await count(x, d), 0, `${d}: nothing is left`);
        }
      }
  });

test('366: a correction of another receipt taken back by its number', async (t) => {
  const a = await off30();
  const b = await off30('FIFO', a.g);
  const wrong = (await b.entry(-30000)).name as string;
  const jv = (await a.entry(-30000, Y26, '632', 'x')).name;
  await b.entry(30000, Y26, '632', `takes back ${wrong}`);
  for (const x of [a, b])
    t.deepEqual(offered(await x.mine()), [jv], 'it can be for either');
  t.doesNotMatch((await a.list())!.advice!.en, STEP.en);
});

test('366: in twice, and both taken back in January', async (t) => {
  const x = await off30();
  const jv = (await x.entry(-30000)).name as string;
  const bare = (await x.entry(-30000, Y26, '632', 'x')).name as string;
  for (const name of [jv, bare])
    await x.entry(30000, JAN, '632', `takes back ${name}`);
  t.equal(await x.off(), 30000, 'off again');
  const list = (await x.list(Y27))!;
  t.deepEqual(openOf(list.lines[0]), [30000]);
  t.deepEqual(offered(list.lines[0]), []);
  t.match(list.advice!.en, STEP.en, 'the step is there');
});

for (const method of METHODS)
  test(`366, ${method}: an entry that gives another entry's number`, async (t) => {
    // Taken back by its number, and a new one that says which it replaces.
    for (const date of [Y26, JAN]) {
      const x = await off30(method);
      const first = (await x.entry(-30000, Y26, '632', 'x')).name as string;
      await x.entry(30000, Y26, '632', `takes back ${first}`);
      const jv = (await x.entry(-30000, date, '632', `replaces ${first}`)).name;
      t.equal(await x.off(), 0, '3389 is right');
      for (const d of date === Y26 ? [Y26, Y27] : [Y27]) {
        const list = (await x.list(d))!;
        t.deepEqual(offered(list.lines[0]), [jv], `${date}, ${d}`);
        t.match(
          list.lines[0].words.en,
          /If it is the correction, nothing is left to do\. If it isn't, 3389/
        );
        t.doesNotMatch(list.advice?.en ?? '', STEP.en, 'no step');
      }
    }
    // In twice, and the second says that it is the same.
    const x = await off30(method);
    const first = (await x.entry(-30000, Y26, '632', 'x')).name as string;
    const jv = (await x.entry(-30000, Y26, '632', `same as ${first}`)).name;
    t.equal(await x.off(), -30000, 'in twice');
    for (const d of [Y26, Y27]) {
      const list = (await x.list(d))!;
      t.deepEqual(offered(list.lines[0]).sort(), [first, jv].sort(), d);
      t.doesNotMatch(list.advice?.en ?? '', STEP.en, 'no step');
    }
  });

test('366: whose number the entry gives', async (t) => {
  const x = await off30();
  const { g } = x;
  const other = (
    await g.receive([{ item: x.a, quantity: 1, rate: 5000 }], '2026-12-20')
  ).name as string;
  const list = async () => (await x.list())!;
  const mine = async () =>
    (await list()).lines.find((y) => y.receipts.includes(x.r.name))!;
  /** An entry that isn't on 3389: the first try, on the wrong account. */
  const elsewhere = async (text: string) => {
    const d = g.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(Y26),
      userRemark: text,
    });
    await d.append('accounts', { account: g.acc('331'), debit: g.fyo.pesa(1) });
    await d.append('accounts', {
      account: g.acc('632'),
      credit: g.fyo.pesa(1),
    });
    await d.sync();
    await d.submit();
    return d.name as string;
  };
  const try331 = await elsewhere('x');
  let jv = await x.entry(-30000, Y26, '632', `instead of ${try331}`);
  t.deepEqual(offered(await mine()), [jv.name], 'one that isn’t on 3389');
  t.doesNotMatch((await list()).advice?.en ?? '', STEP.en);
  await jv.cancel();

  // One for another receipt, and those after it.
  const theirs = (await x.entry(-7000, Y26, '632', `for ${other}`)).name;
  const next = await x.entry(-30000, Y26, '632', `as ${theirs as string}`);
  jv = await x.entry(-30000, Y26, '632', `as ${next.name as string}`);
  t.deepEqual(offered(await mine()), [], 'for another receipt');
  t.match((await list()).advice!.en, STEP.en, 'the fault stays');
  await jv.cancel();
  await next.cancel();

  // Two for nobody, and which of them is taken back; also with a word on
  // another document.
  const [r1, r2] = [
    await x.entry(-30000, Y26, '632', 'x'),
    await x.entry(-30000, Y26, '632', 'y'),
  ];
  const back = await x.entry(
    30000,
    Y26,
    '632',
    `takes back ${r2.name as string}, see ${other}`
  );
  t.deepEqual(offered(await mine()), [r1.name], 'the other one is left');
  await back.cancel();
  await r2.cancel();
  await r1.cancel();

  // Each gives the other's number.
  const one = await x.entry(-30000, Y26, '632', 'x');
  const two = await x.entry(-30000, Y26, '632', `see ${one.name as string}`);
  await g.fyo.db.update('JournalEntry', {
    name: one.name as string,
    userRemark: `see ${two.name as string}`,
  });
  t.deepEqual(
    offered(await mine()).sort(),
    [one.name, two.name].sort(),
    'each other’s'
  );
});

test('close', async () => await closeAll());
