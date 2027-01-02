/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 379 and 474: a bill with a discount, whose goods came with a goods
 * receipt made from the order: all of them, or new ones for two that went back.
 * They cost 100,000 each there, so the discount stayed on 3389 and Month end
 * named nothing. By hand: four at 100,000 less 10%, 10% VAT. Made up.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';

interface Life {
  /** `order`: all from it; `replaced`: two from it, for two that went back. */
  way: 'order' | 'replaced' | 'bill';
  /** On the whole bill, on its line, or none. */
  off: 'bill' | 'line' | 'none';
  /** Units received, of four. */
  came?: number;
  /** Received at the bill's price before its discount, as up to v0.4.32. */
  isOld?: boolean;
  /** Off the bill, instead of 10%. */
  percent?: number;
  /** Units on the bill with the discount, of four; `rest`: on one without. */
  billed?: number;
  rest?: number;
  /** A supplier in dollars, at this rate. */
  dollarsAt?: number;
}

async function start(method: Any, kind: Any, life: Life) {
  const c = (await goods(method, kind)) as Any;
  const item = await c.item();
  const { dollarsAt } = life;
  const party = dollarsAt ? 'Ngoài' : 'NCC';
  const rate = dollarsAt ? { exchangeRate: String(dollarsAt) } : {};
  if (dollarsAt)
    await c.fyo.doc
      .getNewDoc('Party', {
        ...{ name: party, role: 'Supplier', currency: 'USD' },
        defaultAccount: c.acc('331'),
      })
      .sync();
  const price = String(100000 / (dollarsAt ?? 1));
  const { name: order } = await c.write('create_draft_purchase_order', {
    ...{ party, date: '2026-08-01', ...rate },
    items: [{ item, quantity: 4, rate: price, tax: VAT }],
  });
  await c.write('confirm_order', { order });
  const [{ orderItem }] = (await c.read('get_order', { order })).order.lines;
  const posted = async (schemaName: string, name: string, more?: Any) => {
    const doc = await c.fyo.doc.getDoc(schemaName, name);
    await more?.(doc);
    await doc.sync();
    await doc.submit();
    return name;
  };
  const fromOrder = async (quantity: number, date: string) =>
    posted(
      PR,
      (
        await c.write('draft_receipt_from_order', {
          ...{ order, date, location: c.location, ...rate },
          lines: [{ orderItem, quantity }],
        })
      ).draft.name
    );
  const billOf = async (quantity: number, more?: Any) => {
    const { draft } = await c.write('draft_invoice_from_order', {
      ...{ order, date: '2026-08-05', ...rate },
      lines: [{ orderItem, quantity }],
    });
    return posted(PI, draft.name, more);
  };
  const bill = await billOf(life.billed ?? 4, async (doc: Any) => {
    if (life.off === 'bill')
      await doc.set('discountPercent', life.percent ?? 10);
    if (life.off === 'line')
      await doc.items[0].set({
        ...{ setItemDiscountAmount: false, itemDiscountPercent: 10 },
      });
  });
  const other = life.rest ? await billOf(life.rest) : null;
  let receipt: string;
  if (life.way === 'order')
    receipt = await fromOrder(life.came ?? 4, '2026-08-10');
  else {
    const made = await c.write('draft_receipt_from_invoice', {
      ...{ invoice: bill, date: '2026-08-10', location: c.location },
    });
    receipt = await posted(PR, (made.draft ?? made).name, async (doc: Any) => {
      if (life.isOld) await doc.items[0].set('rate', c.fyo.pesa(100000));
    });
  }
  if (life.way === 'replaced') {
    const back = await (await c.fyo.doc.getDoc(PR, receipt)).getReturnDoc();
    await back.items[0].set('quantity', -2);
    await back.set('date', day('2026-08-15'));
    await back.sync();
    await back.submit();
    await fromOrder(2, '2026-08-20');
  }
  const monthEnd = () =>
    c.read('get_period_close_check', {
      ...{ fromDate: '2026-08-01', toDate: '2026-08-31' },
    });
  /** By the accountant; on the cost, as only a stock movement is for the stock. */
  const entry = async (amount: number, userRemark: string) => {
    const at = (account: string, n: number) => ({
      account: c.acc(account),
      ...{ debit: Math.max(n, 0), credit: Math.max(-n, 0) },
    });
    const doc = c.fyo.doc.getNewDoc('JournalEntry', {
      ...{ entryType: 'Journal Entry', date: day('2026-08-31'), userRemark },
      accounts: [at('3389', amount), at('632', -amount)],
    });
    await doc.sync();
    await doc.submit();
  };
  const [open, stock] = [
    (await c.balances('3389'))['3389'],
    (await c.balances('1561'))['1561'],
  ];
  /** Bills that "goods received, not yet invoiced" asks to have corrected. */
  const asked = async () =>
    (
      await c.read('get_received_not_billed', { asOf: '2026-08-31' })
    ).receipts.flatMap((r: Any) => r.discountsNotCleared);
  const row = async () =>
    (await c.read('get_received_not_billed', { asOf: '2026-08-31' }))
      .receipts[0]?.discountLeft;
  const sell = () => c.ship(item, '2026-08-25', 3);
  return {
    bill,
    other,
    receipt,
    monthEnd,
    entry,
    asked,
    row,
    sell,
    open,
    stock,
  };
}

for (const method of METHODS)
  for (const [kind, way, off, each, left] of [
    ['tt133', 'order', 'bill', 90000, 40000],
    ['tt133', 'order', 'line', 90000, 40000],
    ['tt133', 'replaced', 'bill', 90000, 20000],
    ['household', 'order', 'bill', 99000, 4000],
    ['household', 'replaced', 'line', 99000, 2000],
  ] as [Any, Life['way'], Life['off'], number, number][])
    test(`${method}, ${kind}, ${way}, a discount on the ${off}`, async (t) => {
      const x = await start(method, kind, { way, off });
      t.equal(x.stock - 4 * each, left, 'by hand: the stock is too high');
      t.equal(x.open, -left, 'and 3389 has it on its credit side');
      const { orderDiscountLeft: list, ...p } = await x.monthEnd();
      t.deepEqual(
        [list?.count, Number(list?.receipts[0].amount)],
        [1, left],
        'Month end names it'
      );
      t.deepEqual(list.receipts[0].invoices, [x.bill]);
      t.notOk(p.orderVatLeft || p.backsWithoutNote, 'and no other list');
      t.deepEqual(await x.asked(), [], 'no correction that would be refused');
      const { words } = list.receipts[0];
      t.match(words.en, /may be too high by this amount/);
      t.equal(/net effect of the disc/.test(words.en), kind === 'household');
      t.equal(Number(await x.row()), left, 'and the page of the account too');
      for (const w of [list.summary, list.todo, words])
        for (const text of Object.values(w) as string[])
          t.notOk(/[{}]|undefined|null/.test(text), 'no word left open');
      await x.entry(left, `Chiết khấu ${x.bill}`);
      t.notOk((await x.monthEnd()).orderDiscountLeft, 'not after its entry');
      await closeAll();
      t.end();
    });

for (const dollarsAt of [25000, 1])
  test(`issue 434: a discount in dollars at ${dollarsAt}`, async (t) => {
    const x = await start('FIFO', 'tt133', {
      ...{ way: 'order', off: 'bill', dollarsAt },
    });
    const { orderDiscountLeft: list } = await x.monthEnd();
    t.equal(x.open, -40000, 'by hand: 10% of 4 at 100,000');
    t.deepEqual(
      list?.receipts.map((r: Any) => Number(r.amount)),
      [40000],
      'Month end names it'
    );
    await closeAll();
    t.end();
  });

for (const [what, kind, life] of [
  ['received from the bill', 'tt133', { way: 'bill', off: 'bill' }],
  ['no discount', 'tt133', { way: 'order', off: 'none' }],
  ['VAT alone, on its own list', 'household', { way: 'order', off: 'none' }],
  ['one is still to come', 'tt133', { way: 'order', off: 'bill', came: 3 }],
  ['one waits for its bill', 'tt133', { way: 'order', off: 'bill', billed: 3 }],
] as [string, Any, Life][])
  test(`nothing to say: ${what}`, async (t) => {
    const x = await start('FIFO', kind, life);
    const p = await x.monthEnd();
    t.notOk(p.orderDiscountLeft, what);
    t.equal(!!p.orderVatLeft, kind === 'household');
    t.deepEqual(await x.asked(), [], 'and no correction is asked for');
    await closeAll();
    t.end();
  });

for (const method of METHODS)
  test(`${method}: more VAT than discount, so the cost is too low`, async (t) => {
    const life: Life = { way: 'order', off: 'bill', percent: 7 };
    const x = await start(method, 'household', life);
    // 93,000 with 10% VAT is right.
    t.equal(x.stock - 4 * 102300, -9200, 'by hand');
    const { orderDiscountLeft: list } = await x.monthEnd();
    // Below 0: on the debit side of 3389.
    t.equal(Number(list?.receipts[0].amount), -9200, 'Month end names it');
    t.match(list?.receipts[0].words.en, /may be too low by this amount/);
    t.equal(await x.row(), '9200.00', 'the page has the same, without a sign');
    await closeAll();
    t.end();
  });

for (const [kind, left] of [
  ['tt133', 40000],
  ['household', 4000],
] as [Any, number][])
  test(`${kind}: received from the bill by an old version`, async (t) => {
    const x = await start('FIFO', kind, {
      way: 'bill',
      off: 'bill',
      isOld: true,
    });
    t.equal(x.open, -left, 'by hand: the discount is on 3389');
    const { otherPrices } = await x.monthEnd();
    t.equal(
      Number(otherPrices?.receipts[0].amount),
      left,
      'Month end names it'
    );
    t.deepEqual(await x.asked(), [], 'and no correction that would be refused');
    await closeAll();
    t.end();
  });

test('two bills, one of them with a discount', async (t) => {
  const life: Life = { way: 'order', off: 'bill', billed: 2, rest: 2 };
  const x = await start('FIFO', 'tt133', life);
  t.equal(x.stock - 2 * 90000 - 2 * 100000, 20000, 'by hand');
  const { orderDiscountLeft: list } = await x.monthEnd();
  t.equal(Number(list?.receipts[0].amount), 20000, 'Month end names it');
  t.deepEqual(
    [...(list?.receipts[0].invoices ?? [])].sort(),
    [x.bill, x.other].sort(),
    'with both bills'
  );
  await closeAll();
  t.end();
});

test('some of the goods are sold: the amount is of all of them', async (t) => {
  const x = await start('FIFO', 'tt133', { way: 'order', off: 'bill' });
  await x.sell();
  const { orderDiscountLeft: list } = await x.monthEnd();
  t.equal(Number(list.receipts[0].amount), 40000);
  t.match(list.todo.en, /how much is still in stock and how much has gone/);
  await closeAll();
  t.end();
});

test('an entry without a number', async (t) => {
  const part = await start('FIFO', 'tt133', { way: 'order', off: 'bill' });
  await part.entry(10000, 'Điều chỉnh');
  const { orderDiscountLeft: list } = await part.monthEnd();
  t.equal(Number(list.receipts[0].amount), 40000, 'whose it is isn’t known');
  t.match(list.todo.en, /Entries without such a number have 10,000/);
  const all = await start('FIFO', 'tt133', { way: 'order', off: 'bill' });
  await all.entry(40000, 'Điều chỉnh');
  t.notOk((await all.monthEnd()).orderDiscountLeft, 'exactly as much: its own');
  await closeAll();
  t.end();
});
