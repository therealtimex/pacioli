/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 422: goods that came free and that the supplier's bill leaves out,
 * while more of them is still to come. Pacioli asks before approval, says what
 * the receipt of the rest lacks, and names at Month end what is left; the way
 * on is run to its end. Synthetic (shared rule 9).
 */
import test from 'tape';
import { freeGoodsNote } from '../freeGoodsNote';
import { serializeInvoice } from '../helpers';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;
type Line = [quantity: number, price: number];
const PI = 'PurchaseInvoice';
const K = 1000;
const KINDS = ['tt133', 'household'] as const;

const net = async (g: Any) => {
  const rows = (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { account: g.acc('3389') },
  })) as Any[];
  return Math.round(
    rows.reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0)
  );
};
const receive = (g: Any, item: string, lines: Line[], date = '2026-11-02') =>
  g.receive(
    lines.map(([quantity, price]) => ({
      item,
      quantity,
      rate: price * K,
      location: g.location,
    })),
    date
  );
const draft = async (g: Any, item: string, receipt: string, lines: Line[]) => {
  const d = g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    account: g.acc('331'),
    date: day('2026-11-10'),
    backReference: receipt,
  });
  for (const [quantity, price] of lines)
    await d.append('items', {
      item,
      account: g.acc('3389'),
      tax: VAT,
      quantity,
      rate: g.fyo.pesa(price * K),
    });
  await d.sync();
  return g.fyo.doc.getDoc(PI, d.name);
};
const monthEnd = async (g: Any) => {
  const c = await g.read('get_period_close_check', {
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });
  return {
    free: ((c.freeGoods?.bills ?? []) as Any[]).map((b) => [
      b.bill,
      b.units,
      Number(b.amount),
    ]),
    others: [
      'wrongAmounts',
      'waitingNotes',
      'openAfterReturns',
      'openAfterBills',
    ].filter((k) => c[k]),
    // What it says of VAT in the cost: its states, and any amount.
    checked: ((c.wrongAmounts?.lines ?? []) as Any[]).map((l) => [
      l.state,
      [...l.cost, ...l.stock, ...l.open, ...l.entries].length,
    ]),
  };
};
const PAID: Line = [5, 80];
const FREE: Line = [2, 0];

for (const kind of KINDS)
  for (const method of METHODS)
    test(`issue 422: free goods left off the bill, ${kind}, ${method}`, async (t) => {
      const g: Any = await goods(method, kind as Any);
      const cost = kind === 'household' ? 110000 : 100000;
      const item = await g.item();
      const receipt = await receive(g, item, [PAID, FREE]);
      const bill = await draft(g, item, receipt.name, [PAID, [9, 100]]);
      const asked = await freeGoodsNote(bill);
      const [its, ...more] = asked?.goods ?? [];
      t.deepEqual(
        [its?.item, its?.receipt, its?.free, its?.units, more.length],
        [item, receipt.name, 2, 2, 0],
        'the bill is asked about'
      );
      t.equal(Number(asked?.goods[0].each), cost, 'at what one costs');
      t.equal(Number(asked?.goods[0].amount), 2 * cost, 'and what can stay');
      for (const lang of ['en', 'vi', 'pl'] as const) {
        const words = asked?.words[lang] ?? '';
        t.ok(words.includes(receipt.name) && words.includes(item), lang);
        t.notOk(/[{}]|undefined|XVI|XPL/.test(words), `${lang}: filled in`);
      }
      const seen = (await serializeInvoice(g.fyo, bill)) as Any;
      t.deepEqual(seen.freeGoods?.goods, asked?.goods, 'with the draft');

      await bill.submit();
      t.deepEqual(
        (await monthEnd(g)).free,
        [],
        'while the rest is to come, Month end says nothing'
      );
      const made = await g.write('draft_receipt_from_invoice', {
        invoice: bill.name,
        date: '2026-11-12',
        location: g.location,
      });
      t.equal(made.items[0].quantity, 7, 'the rest is drafted 2 short');
      t.equal(made.freeGoods?.goods[0].units, 2, 'and its draft says so');
      t.ok(
        made.freeGoods?.words.en.includes('2 units fewer'),
        'in the owner’s words'
      );
      for (const lang of ['en', 'vi', 'pl'] as const)
        t.equal(
          made.freeGoods?.words[lang].split('\n').length,
          3,
          `${lang}: what it lacks, what to do, what not to do`
        );
      t.equal(
        made.freeGoods?.words.en.includes('has the VAT in it'),
        kind === 'household',
        'and whether the price has the VAT in it'
      );
      await (await g.fyo.doc.getDoc('PurchaseReceipt', made.name)).submit();
      t.equal(await net(g), 2 * cost, 'so much stays on 3389');
      t.deepEqual(
        (await monthEnd(g)).free,
        [[bill.name, 2, 2 * cost]],
        'Month end names it'
      );

      // The way on: the missing units on a goods receipt of their own.
      const own = await receive(g, item, [[2, cost / K]], '2026-11-13');
      t.equal(await net(g), 0, 'nothing is left on 3389');
      const came = (await g.fyo.db.getStockQuantity(item)) as number;
      t.equal(came, 16, 'all goods are in stock');
      t.deepEqual(
        await monthEnd(g),
        // VAT in the cost: with units on no bill, it says it can't check.
        kind === 'household'
          ? {
              free: [],
              others: ['wrongAmounts'],
              checked: [['cantTell', 0]],
            }
          : { free: [], others: [], checked: [] },
        'and Month end names no amount'
      );
      t.ok(own.submitted, 'with that receipt posted');
      await closeAll();
      t.end();
    });

test('issue 422: when nothing is asked', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const CASES: [string, Line[], Line[], number | null][] = [
    ['the free ones at price 0', [PAID, FREE], [PAID, FREE, [9, 100]], null],
    ['only what came', [PAID, FREE], [PAID], null],
    ['nothing free', [PAID], [PAID, [9, 100]], null],
    ['some of the free ones', [PAID, FREE], [PAID, [1, 0], [9, 100]], 1],
    ['one line', [PAID, FREE], [[14, 80]], 2],
    ['one more than came', [PAID, FREE], [[6, 80]], 1],
    ['several prices', [PAID, FREE], [PAID, [4, 100], [5, 90]], 2],
  ];
  for (const [name, came, billed, units] of CASES) {
    const item = await g.item();
    const receipt = await receive(g, item, came);
    const bill = await draft(g, item, receipt.name, billed);
    const note = await freeGoodsNote(bill);
    t.equal(note?.goods[0].units ?? null, units, name);
    if (name === 'several prices')
      t.equal(note?.goods[0].amount, null, 'no amount at several prices');
  }

  // Free goods that went back aren't missing on the bill.
  const item = await g.item();
  const receipt = await receive(g, item, [PAID, FREE]);
  const back = await (
    await g.fyo.doc.getDoc('PurchaseReceipt', receipt.name)
  ).getReturnDoc();
  await back.set('date', day('2026-11-03'));
  for (const l of [...back.items])
    if (!l.rate.isZero()) await back.remove('items', back.items.indexOf(l));
  await back.sync();
  await back.submit();
  const bill = await draft(g, item, receipt.name, [PAID, [9, 100]]);
  t.equal(await freeGoodsNote(bill), null, 'the free ones went back');
  await closeAll();
  t.end();
});

for (const method of METHODS)
  test(`issue 422: a household’s bill from before issue 421, ${method}`, async (t) => {
    const g: Any = await goods(method, 'household');
    const item = await g.item();
    const receipt = await receive(g, item, [PAID, FREE]);
    // It put none of its VAT on the goods that came.
    const prices: Any = require('models/inventory/receiptPrices');
    const rule: unknown = prices.linesOfReceipt;
    prices.linesOfReceipt = () => null;
    const bill = await draft(g, item, receipt.name, [PAID, [9, 100]]);
    await bill.submit();
    prices.linesOfReceipt = rule;
    const rest = async (name: string) => {
      const made = await g.write('draft_receipt_from_invoice', {
        invoice: name,
        date: '2026-11-12',
        location: g.location,
      });
      return g.fyo.doc.getDoc('PurchaseReceipt', made.name);
    };
    const last = await rest(bill.name);
    const said = await freeGoodsNote(last);
    t.ok(said?.words.en.includes('posted before v0.4.76'), 'the draft says so');
    t.notOk(said?.words.en.includes('a goods receipt of its own'), 'only that');
    await last.submit();
    const [named] = (
      await g.read('get_period_close_check', {
        fromDate: '2026-11-01',
        toDate: '2026-11-30',
      })
    ).freeGoods.bills;
    t.ok(named.words.en.includes('posted before v0.4.76'), 'so does Month end');

    // The way on, to its end: cancelled, and entered again as one.
    await last.cancel();
    await (await g.fyo.doc.getDoc(PI, bill.name)).cancel();
    const again = await draft(g, item, receipt.name, [PAID, FREE, [9, 100]]);
    t.equal(await freeGoodsNote(again), null, 'nothing is asked');
    await again.submit();
    const all = await rest(again.name);
    t.equal(all.items[0].quantity, 9, 'all of the rest is drafted');
    await all.submit();
    t.equal(await net(g), 0, 'nothing is left on 3389');
    t.equal(await g.fyo.db.getStockQuantity(item), 16, 'all are in stock');
    t.deepEqual((await monthEnd(g)).free, [], 'Month end is quiet');
    await closeAll();
    t.end();
  });

test('issue 422: goods to come at several prices', async (t) => {
  for (const kind of KINDS) {
    const g: Any = await goods('FIFO', kind as Any);
    const item = await g.item();
    const receipt = await receive(g, item, [PAID, FREE]);
    const bill = await draft(g, item, receipt.name, [
      [5, 90],
      [9, 80],
    ]);
    t.equal((await freeGoodsNote(bill))?.goods[0].each, null, 'no price');
    await bill.submit();
    const made = await g.write('draft_receipt_from_invoice', {
      invoice: bill.name,
      date: '2026-11-12',
      location: g.location,
    });
    t.equal(made.freeGoods?.goods[0].each, null, 'nor on the receipt');
    await (await g.fyo.doc.getDoc('PurchaseReceipt', made.name)).submit();
    t.deepEqual((await monthEnd(g)).free, [], 'nor a wrong one at Month end');
    await closeAll();
  }
  t.end();
});
