/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 422: when free goods that a bill leaves out aren't named, or with other
 * numbers: goods that went back, a second bill, another period or supplier, a
 * batch, another currency. Synthetic (shared rule 9).
 */
import { freeLeftOff } from 'models/inventory/freeLeftOff';
import test from 'tape';
import { freeGoodsNote } from '../freeGoodsNote';
import { goodsBackNote } from '../goodsBackNote';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
type Line = [quantity: number, price: number, batch?: string];
const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
const K = 1000;
const PAID: Line = [5, 80];
const FREE: Line = [2, 0];

const rows = (g: Any, item: string, lines: Line[]) =>
  lines.map(([quantity, price, batch]) => ({
    item,
    quantity,
    rate: price * K,
    location: g.location,
    ...(batch ? { batch } : {}),
  }));
const receive = (
  g: Any,
  item: string,
  lines: Line[],
  date = '2026-11-02',
  head: Any = {}
) =>
  g.post(PR, { party: 'NCC', date: day(date), ...head }, rows(g, item, lines));
const draft = async (
  g: Any,
  receipt: string,
  lines: [string, Line[]][],
  head: Any = {}
) => {
  const d = g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    account: g.acc('331'),
    date: day('2026-11-10'),
    backReference: receipt,
    ...head,
  });
  for (const [item, its] of lines)
    for (const [quantity, price, batch] of its)
      await d.append('items', {
        item,
        account: g.acc('3389'),
        tax: VAT,
        quantity,
        rate: g.fyo.pesa(price * K),
        ...(batch ? { batch } : {}),
      });
  await d.sync();
  return g.fyo.doc.getDoc(PI, d.name);
};
const theRest = async (g: Any, bill: string, date = '2026-11-12') => {
  const { name } = await g.write('draft_receipt_from_invoice', {
    invoice: bill,
    date,
    location: g.location,
  });
  return g.fyo.doc.getDoc(PR, name);
};
const named = async (g: Any, month = '11') => {
  const c = await g.read('get_period_close_check', {
    fromDate: `2026-${month}-01`,
    toDate: `2026-${month}-${month === '11' ? '30' : '31'}`,
  });
  return ((c.freeGoods?.bills ?? []) as Any[]).map((b) => b.bill as string);
};

test('issue 422: what a bill leaves out, beside other papers', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');

  let item = await g.item();
  let receipt = await receive(g, item, [PAID, FREE]);
  await (await draft(g, receipt.name, [[item, [[3, 80], FREE]]])).submit();
  let bill = await draft(g, receipt.name, [
    [
      item,
      [
        [2, 80],
        [9, 100],
      ],
    ],
  ]);
  t.equal(await freeGoodsNote(bill), null, 'another bill has the free ones');

  item = await g.item();
  receipt = await receive(g, item, [PAID, FREE]);
  await (await draft(g, receipt.name, [[item, [[3, 80]]]])).submit();
  bill = await draft(g, receipt.name, [[item, [[3, 80]]]]);
  t.equal(
    (await freeGoodsNote(bill))?.goods[0].units,
    1,
    'another bill has 3 of the 5 that came at a price'
  );

  item = await g.item();
  receipt = await receive(g, item, [PAID, [3, 60], FREE]);
  await receive(g, item, [[-3, 60]], '2026-11-04', {
    returnAgainst: receipt.name,
  });
  bill = await draft(g, receipt.name, [[item, [PAID, [3, 60]]]]);
  // Issue 425: those count as delivered for it, so none of them is short by the
  // free ones. The bill asks about all 3 instead.
  t.equal(await freeGoodsNote(bill), null, 'not about the free ones');
  const asks = (await goodsBackNote(bill))!.above!.en;
  t.ok(asks.includes(`3 of ${item} went back`), asks);

  item = await g.item();
  receipt = await receive(g, item, [PAID, FREE]);
  bill = await draft(g, receipt.name, [[item, [PAID, [9, 100]]]]);
  await bill.submit();
  await (await theRest(g, bill.name)).submit();
  const posted = await g.fyo.doc.getDoc(PI, bill.name);
  t.equal(
    (await freeLeftOff(posted))[0]?.beyond,
    2,
    'what came from the bill counts as well'
  );
  t.equal(await freeGoodsNote(posted), null, 'a posted bill asks nothing');

  // The receipt of the rest speaks of its own goods only.
  item = await g.item();
  const other = await g.item();
  receipt = await g.post(PR, { party: 'NCC', date: day('2026-11-02') }, [
    ...rows(g, item, [PAID, FREE]),
    ...rows(g, other, [PAID]),
  ]);
  bill = await draft(g, receipt.name, [
    [item, [PAID, [9, 100]]],
    [other, [PAID, [4, 100]]],
  ]);
  await bill.submit();
  const rest = await theRest(g, bill.name);
  t.equal((await freeGoodsNote(rest))?.goods.length, 1, 'with both');
  for (const l of [...rest.items])
    if (l.item === item) await rest.remove('items', rest.items.indexOf(l));
  await rest.sync();
  t.equal(await freeGoodsNote(rest), null, 'without the free ones’ item');
  await closeAll();
  t.end();
});

test('issue 422: when Month end names it', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  await g.fyo.doc
    .getNewDoc('Party', { name: 'NCC 2', role: 'Supplier' })
    .sync();
  const short = async (rest = '2026-11-12') => {
    const item = await g.item();
    const receipt = await receive(g, item, [PAID, FREE]);
    const bill = await draft(g, receipt.name, [[item, [PAID, [9, 100]]]]);
    await bill.submit();
    const last = await theRest(g, bill.name, rest);
    await last.submit();
    return { item, name: bill.name as string, last };
  };
  const plain = await short();
  t.ok((await named(g)).includes(plain.name), 'one is short');

  await receive(g, plain.item, [[2, 100]], '2026-11-13', { party: 'NCC 2' });
  t.ok((await named(g)).includes(plain.name), 'another supplier’s don’t count');

  const back = await short();
  await receive(g, back.item, [[-1, 100]], '2026-11-14', {
    returnAgainst: back.last.name,
  });
  t.notOk((await named(g)).includes(back.name), 'goods went back');

  const noted = await short();
  const note = await g.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: noted.name,
    date: '2026-11-14',
    returnReason: 'x',
    lines: [{ item: noted.item, line: 2, quantity: 1 }],
  });
  await (await g.fyo.doc.getDoc(PI, note.name)).submit();
  t.notOk((await named(g)).includes(noted.name), 'a debit note took some off');

  const moved = await short();
  const entry = g.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day('2026-11-15'),
    userRemark: `Goods of ${moved.name}`,
    accounts: [
      { account: g.acc('632'), debit: g.fyo.pesa(200 * K) },
      { account: g.acc('3389'), credit: g.fyo.pesa(200 * K) },
    ],
  });
  await entry.sync();
  await entry.submit();
  t.notOk((await named(g)).includes(moved.name), 'an entry names the bill');

  const later = await short('2026-12-02');
  t.notOk((await named(g)).includes(later.name), 'the rest came a month later');
  t.ok((await named(g, '12')).includes(later.name), 'and that month names it');

  // All is in with the goods receipt; the bill is of the month after.
  const item = await g.item();
  const receipt = await receive(g, item, [PAID, FREE]);
  const bill = await draft(g, receipt.name, [[item, [[6, 80]]]], {
    date: day('2026-12-03'),
  });
  await bill.submit();
  t.notOk((await named(g)).includes(bill.name), 'the bill is of December');
  t.ok((await named(g, '12')).includes(bill.name), 'which names it');
  await closeAll();
  t.end();
});

test('issue 422: a batch, and another currency', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const item = await g.item();
  await (await g.fyo.doc.getDoc('Item', item)).setAndSync('hasBatch', true);
  for (const batch of ['A', 'B'])
    await g.fyo.doc.getNewDoc('Batch', { batch }).sync();
  const first = await receive(g, item, [
    [5, 80, 'A'],
    [2, 0, 'A'],
  ]);
  const bill = await draft(g, first.name, [
    [
      item,
      [
        [5, 80, 'A'],
        [9, 100, 'B'],
      ],
    ],
  ]);
  t.equal((await freeLeftOff(bill))[0]?.batch, 'B', 'the batch of the rest');

  // Free goods on the page of a batch of documents too.
  const { batch } = await g.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: bill.name }],
  });
  const page = await g.read('get_batch_approval', { id: batch.id });
  t.deepEqual(
    ((page.batch ?? page).freeGoodsOf as Any[])?.map((x) => [
      x.name,
      x.goods[0].units,
    ]),
    [[bill.name, 2]],
    'the page of several documents asks too'
  );

  await g.fyo.doc
    .getNewDoc('Party', {
      name: 'Abroad',
      role: 'Supplier',
      currency: 'USD',
      defaultAccount: g.acc('331'),
    })
    .sync();
  const tea = await g.item();
  const abroad = { party: 'Abroad' };
  const came = await receive(g, tea, [[5, 50], FREE], '2026-11-02', abroad);
  // 2 dollars is what came in at 50,000; the rest is at 3.
  const dollars = await draft(
    g,
    came.name,
    [
      [
        tea,
        [
          [5, 2 / K],
          [9, 3 / K],
        ],
      ],
    ],
    { ...abroad, exchangeRate: 25000 }
  );
  const [x] = (await freeGoodsNote(dollars))?.goods ?? [];
  t.deepEqual(
    [x?.units, Number(x?.each)],
    [2, 75 * K],
    'at the price of the rest, in the books’ currency'
  );
  await closeAll();
  t.end();
});

test('issue 422: the price it names, with a discount', async (t) => {
  const came: Line[] = [
    [3, 100],
    [2, 0],
  ];
  // A company that deducts VAT: the bill took the discount of the two units off
  // the goods that came. A household: it is on the account, with their VAT.
  for (const [kind, each] of [
    ['tt133', 120500],
    ['household', 125923],
  ] as const)
    for (const method of ['FIFO', 'MovingAverage'] as const) {
      const g: Any = await goods(method, kind);
      const item = await g.item();
      const { name } = await receive(g, item, came);
      const its: [string, Line[]][] = [
        [
          item,
          [
            [3, 100],
            [9, 120.5],
          ],
        ],
      ];
      const bill = await draft(g, name, its, { discountPercent: 5 });
      await bill.submit();
      const [x] = await freeLeftOff(bill);
      const what = `${kind}, ${method}`;
      const price = Math.round(x?.each?.float ?? 0);
      t.deepEqual([x?.units, price], [2, each], `${what}: the price`);
      await (await theRest(g, bill.name)).submit();
      const left = async () =>
        Math.round(
          (
            (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
              fields: ['debit', 'credit'],
              filters: { account: g.acc('3389') },
            })) as Any[]
          ).reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0)
        );
      const says = Math.round(x?.amount?.float ?? 0);
      t.equal(await left(), says, `${what}: so much stays without it`);
      await receive(g, item, [[2, x.each!.float / K]], '2026-11-12');
      t.equal(await left(), 0, `${what}: nothing stays`);
      await closeAll();
    }
  t.end();
});
