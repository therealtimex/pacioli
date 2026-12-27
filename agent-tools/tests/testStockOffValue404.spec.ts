/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 208 and 404: Month end names stock that doesn't fit its value (no
 * units and a value, units and less than nothing), and a stock account that
 * an old one-way movement left off. Information: no figure changes, and
 * whether the period can be closed doesn't either.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { setPeriodLock } from 'models/closing/periodLock';
import { StockMovement } from 'models/inventory/StockMovement';
import { exemptBooksRule } from 'tests/booksSound';
import { invokeAgentTool } from '../invoke';
import { stockOffValue } from '../stockOffValue';
import { STOCK_OFF_WORDS } from '../stockOffValueWords';
import { shop, P, S, M } from './averageRest404';
import type { Any } from './averageRest404';
import { knexOf } from './dbFailures';
import { K } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day } from './vatGoods287';

const END = '2026-12-31';
const read = async (c: Any, tool: string, input: Any) =>
  (await invokeAgentTool(c.fyo, tool, input)).result as Any;
const check = (c: Any, toDate = END) =>
  read(c, 'get_period_close_check', {
    fromDate: `${toDate.slice(0, 7)}-01`,
    toDate,
  });
const off = async (c: Any, toDate = END) =>
  (await check(c, toDate)).stockOffValue ?? null;

/** 0 units of A with 100,000 left, and five units in another warehouse. */
async function sentBack() {
  const c = (await shop()) as Any;
  const A = await c.g.item();
  const a = await c.came([[A, 10, 100]], '2026-11-01');
  await c.came([[A, 10, 120]], '2026-11-02');
  await c.g.move(A, '2026-11-03', 5);
  await c.came([[A, 5, 200]], '2026-11-05', S);
  await c.send(a, [[A, 10]]);
  return { c, A };
}

/** A movement with both locations, as v0.4.28 posted it. */
async function oneWay(
  c: Any,
  item: string,
  movementType: string,
  quantity: number,
  [from, to]: [string, string],
  date = '2026-11-05'
) {
  const proto = StockMovement.prototype as Any;
  const kept = proto.assertOneWay;
  proto.assertOneWay = () => undefined;
  try {
    const doc = c.fyo.doc.getNewDoc(M, { date: day(date), movementType });
    await doc.append('items', {
      item,
      quantity,
      rate: c.fyo.pesa(100 * K),
      fromLocation: from,
      toLocation: to,
    });
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  } finally {
    proto.assertOneWay = kept;
  }
}
async function withTwoPlaces() {
  const c = (await shop()) as Any;
  const A = await c.g.item();
  await c.came([[A, 10, 100]], '2026-11-01');
  await c.fyo.doc.getNewDoc('Location', { name: 'Kho B' }).sync();
  return { c, A, here: c.g.location as string };
}
/** Straight on the stock account, `amount` in thousands. */
async function byHand(c: Any, amount: number, date: string) {
  const { stockInHand, costOfGoodsSold } = c.fyo.singles.InventorySettings;
  const value = c.fyo.pesa(Math.abs(amount) * K);
  const none = c.fyo.pesa(0);
  const [dr, cr] =
    amount > 0
      ? [stockInHand, costOfGoodsSold]
      : [costOfGoodsSold, stockInHand];
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day(date),
  });
  await doc.append('accounts', { account: dr, debit: value, credit: none });
  await doc.append('accounts', { account: cr, debit: none, credit: value });
  await doc.sync();
  await doc.submit();
}
/** As an older version left it: the closing check of the books knows. */
const setValue = async (c: Any, filters: Any, change: Any) => {
  exemptBooksRule(c.fyo, 'R5', 'issues 208, 404: a value left off on purpose');
  const knex = await knexOf(c.fyo);
  await knex('StockLedgerEntry').where(filters).update(change);
};

test('404: no units left but a value, with more of the goods elsewhere', async (t) => {
  const { c, A } = await sentBack();
  const got = await check(c);
  const { noGoods, wayOut, ...rest } = got.stockOffValue;
  t.deepEqual(rest, { date: END, currency: 'VND' }, 'only that');
  t.deepEqual(
    { ...noGoods, words: undefined },
    {
      count: 1,
      amount: '100000.00',
      rows: [
        {
          item: A,
          location: c.g.location,
          quantity: 0,
          value: '100000.00',
          elsewhere: noGoods.rows[0].elsewhere,
        },
      ],
      words: undefined,
    },
    'the goods, the warehouse and the value'
  );
  t.equal(noGoods.rows[0].elsewhere.length, 1, 'where the others are');
  t.notEqual(noGoods.rows[0].elsewhere[0], c.g.location, 'another warehouse');
  t.match(
    noGoods.words.en,
    /^No goods left, but still a value: 100,000 đồng in all \(lines: 1\)\./
  );
  t.match(noGoods.words.vi, /100\.000 đồng/, 'in vi');
  t.match(noGoods.words.pl, /razem 100[ \u00a0\u202f]000 đồng/, 'in pl');
  t.deepEqual(wayOut, STOCK_OFF_WORDS.wayOut, 'and what to ask');
  t.notOk(
    (got.notReady ?? []).some((x: Any) => /stock/i.test(JSON.stringify(x))),
    'it holds nothing up'
  );
  t.equal(await off(c, '2026-11-30'), null, 'not at a month’s end');
  await setPeriodLock(c.fyo, {
    lockDate: END,
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'the year is closed',
  });
  t.deepEqual(
    (await off(c)).wayOut,
    STOCK_OFF_WORDS.wayOutClosed,
    'a closed year: nothing dated back'
  );
  t.end();
});

test('404: a value below zero is said apart, with its sign', async (t) => {
  const { c, A } = await sentBack();
  // As an older version left it: today such a return is refused.
  const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name', 'value'],
    filters: { item: A, location: c.g.location },
  })) as Any[];
  const { name, value } = rows[0];
  await setValue(c, { name }, { value: String(Number(value) - 200 * K) });
  const got = await off(c);
  t.notOk(got.noGoods, 'not among those above zero');
  t.equal(got.noGoodsBelow.amount, '-100000.00');
  t.match(
    got.noGoodsBelow.words.en,
    /below zero: 100,000 đồng in all \(lines: 1\)/
  );
  t.end();
});

test('404: one unit in and one out take the value away, a journal entry doesn’t', async (t) => {
  const { c, A } = await sentBack();
  const { costOfGoodsSold: account } = c.fyo.singles.InventorySettings;
  await byHand(c, -100, END);
  const after = await off(c);
  t.equal(after.noGoods?.amount, '100000.00', 'an entry leaves it there');
  t.equal(after.notInAccounts?.difference, '100000.00', 'and the account off');
  await byHand(c, 100, END);
  const move = async (movementType: string, line: Any) => {
    const w = await c.g.write('create_draft_stock_movement', {
      movementType,
      date: END,
      items: [{ item: A, quantity: 1, account, ...line }],
    });
    await c.post(M, w.name ?? w.draft?.name);
  };
  await move('MaterialReceipt', { toLocation: c.g.location, rate: '10000' });
  await move('MaterialIssue', { fromLocation: c.g.location });
  t.equal(await off(c), null, 'the two documents do');
  t.end();
});

test('404: a month’s end has the movement only, the year’s end both', async (t) => {
  const { c } = await sentBack();
  const other = await c.g.item();
  exemptBooksRule(c.fyo, 'R5', 'a one-way movement, left as it is');
  await c.came([[other, 3, 100]], '2026-11-12');
  await c.fyo.doc.getNewDoc('Location', { name: 'Kho C' }).sync();
  await oneWay(
    c,
    other,
    'MaterialIssue',
    2,
    [c.g.location, 'Kho C'],
    '2026-11-13'
  );
  const kinds = async (at: string) =>
    Object.keys(await off(c, at)).filter(
      (k) => !['date', 'currency'].includes(k)
    );
  t.deepEqual(await kinds('2026-11-30'), ['notInAccounts']);
  t.deepEqual(await kinds(END), ['noGoods', 'wayOut', 'notInAccounts']);
  t.end();
});

test('208: units worth less than nothing, and fewer units than none', async (t) => {
  const c = (await shop()) as Any;
  const A = await c.g.item();
  await c.came([[A, 10, 100]], '2026-11-01');
  await c.came([[A, 2, 100]], '2026-11-02');
  await c.g.move(A, '2026-11-03', 2);
  const s = await c.came([[A, 9, 200]], '2026-11-05', S);
  t.equal(await off(c), null, 'sound books: nothing');
  await setValue(c, { referenceName: s }, { value: '-1050000' });
  const got = await off(c);
  t.equal(got.belowNothing.amount, '-50000.00');
  t.equal(got.belowNothing.rows[0].quantity, 1);
  t.notOk(got.belowNothing.rows[0].elsewhere, 'units here: no other place');
  t.deepEqual(got.wayOut, STOCK_OFF_WORDS.wayOut);
  // Its receipt is dated after the year.
  const [r] = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name'],
    filters: { item: A, referenceType: P, quantity: 10 },
  })) as Any[];
  await setValue(c, { name: r.name }, { date: '2027-01-03T00:00:00.000Z' });
  const less = await off(c);
  t.equal(less.fewerThanNone?.rows[0].quantity, -9, 'more went out than came');
  t.match(less.fewerThanNone?.words.en ?? '', /by 31\/12\/2026: 1\./);
  t.notOk(less.belowNothing, 'and only there');
  t.notOk(less.wayOut, 'a receipt is missing: no price to ask for');
  t.end();
});

test('404: what rounding leaves isn’t named; only so many rows are listed', async (t) => {
  const { c, A } = await sentBack();
  const here = { item: A, location: c.g.location };
  const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name', 'value'],
    filters: here,
  })) as Any[];
  const last = rows.reduce((a, r) =>
    Number(r.value) > Number(a.value) ? r : a
  );
  const leave = (n: number) =>
    setValue(
      c,
      { name: last.name },
      { value: String(Number(last.value) - 100 * K + n) }
    );
  await leave(rows.length);
  t.notOk((await off(c))?.noGoods, 'one đồng for each entry');
  await leave(rows.length + 1);
  t.ok((await off(c))?.noGoods, 'one more is named');
  // Another batch of it in the same place isn't "in another warehouse".
  const knex = await knexOf(c.fyo);
  await knex.raw('PRAGMA foreign_keys=OFF');
  const [like] = await knex('StockLedgerEntry').where({ name: last.name });
  await knex('StockLedgerEntry').insert({
    ...like,
    name: 9999,
    batch: 'L2',
    quantity: 4,
    value: '400000',
    lots: null,
  });
  const beside = (await off(c)).noGoods.rows[0].elsewhere;
  t.notOk(beside.includes(c.g.location), 'its own place isn’t another');
  const none = await stockOffValue(c.fyo, END, true, 0);
  t.deepEqual([none?.noGoods?.count, none?.noGoods?.rows], [1, []], 'counted');
  t.end();
});

test('208: an issue with a “To” location, at every month’s end', async (t) => {
  const { c, A, here } = await withTwoPlaces();
  const name = await oneWay(c, A, 'MaterialIssue', 3, [here, 'Kho B']);
  t.equal(await off(c, '2026-10-31'), null, 'not before its day');
  for (const at of ['2026-11-30', END]) {
    const got = await off(c, at);
    t.deepEqual(Object.keys(got).sort(), ['currency', 'date', 'notInAccounts']);
    const { words, oneWayMovements, ...n } = got.notInAccounts;
    t.deepEqual(n, {
      difference: '300000.00',
      explained: '300000.00',
      count: 1,
    });
    t.deepEqual([oneWayMovements[0].name, oneWayMovements[0].line], [name, 1]);
    t.match(words.en, /differ by 300,000 đồng/);
    t.ok(words.en.includes(`booked them as used: ${name}.`), 'names it');
    t.ok(words.en.includes(STOCK_OFF_WORDS.closedFirst.en), 'a closed month');
    t.notOk(
      /They don’t explain|These movements took goods from/.test(words.en)
    );
  }
  // Really moved there, and sold from there since.
  await c.g.post(S, { party: 'KH', date: day('2026-11-20') }, [
    { item: A, location: 'Kho B', quantity: 3, rate: 200 * K },
  ]);
  t.equal(
    (await off(c)).notInAccounts.difference,
    '300000.00',
    'sold: it stays'
  );
  await byHand(c, 50, '2026-11-25');
  const part = (await off(c)).notInAccounts;
  t.equal(part.difference, '250000.00');
  t.match(part.words.en, /They don’t explain all of it: 50,000 đồng is left/);
  await byHand(c, 250, '2026-11-26');
  t.equal(await off(c), null, 'the journal entry puts it right');
  t.end();
});

test('208: used up after all: cancelled and entered again', async (t) => {
  const { c, A, here } = await withTwoPlaces();
  const name = await oneWay(c, A, 'MaterialIssue', 3, [here, 'Kho B']);
  t.ok(await off(c), 'named');
  const doc = await c.fyo.doc.getDoc(M, name);
  await doc.cancel();
  t.equal(await off(c), null, 'cancelled: no longer');
  t.end();
});

test('208: a receipt with a “From” location, and the two that cancel out', async (t) => {
  const { c, A, here } = await withTwoPlaces();
  const back = await oneWay(c, A, 'MaterialReceipt', 3, [here, 'Kho B']);
  const got = (await off(c, '2026-11-30')).notInAccounts;
  t.equal(got.difference, '-300000.00');
  t.ok(
    got.words.en.includes(`booked them as new goods: ${back}.`),
    'its words'
  );
  t.notOk(got.words.en.includes('booked them as used'), 'not the other’s');
  const out = await oneWay(c, A, 'MaterialIssue', 3, [here, 'Kho B']);
  const both = (await off(c, '2026-11-30')).notInAccounts;
  t.deepEqual(
    [both.difference, both.explained, both.count],
    ['0.00', '0.00', 2]
  );
  t.match(both.words.en, /agree only because movements of two kinds/);
  t.ok(
    [back, out].every((n) => both.words.en.includes(n)),
    'names both'
  );
  t.end();
});

test('404: a difference nothing explains is a question, at a year’s end', async (t) => {
  const bare = (await shop()) as Any;
  await byHand(bare, 70, '2026-11-20');
  t.equal(await off(bare), null, 'no goods counted: kept by hand');
  const { c } = await withTwoPlaces();
  exemptBooksRule(c.fyo, 'R5', 'an entry straight on the stock account');
  await byHand(c, 70, '2026-11-20');
  t.equal(await off(c, '2026-11-30'), null, 'not at a month’s end');
  const got = await off(c);
  t.deepEqual(
    { ...got.notInAccounts, words: undefined },
    { difference: '-70000.00', words: undefined },
    'no movement to name'
  );
  t.match(got.notInAccounts.words.en, /It can be on purpose/);
  t.end();
});

test('close', closeAll);
