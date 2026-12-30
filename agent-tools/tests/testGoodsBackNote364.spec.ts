/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364: what a goods return, a bill and a receipt say about goods that
 * went back before they were billed. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { goodsBackNote, returnedField } from '../goodsBackNote';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
const P = 'PurchaseReceipt';

async function company(kind: Any) {
  const g = (await goods('FIFO', kind)) as Any;
  const a = await g.item();
  const receipt = (await g.post(
    P,
    { party: 'NCC', date: day('2026-12-01') },
    [
      [5, 100000],
      [5, 120000],
    ].map(([quantity, rate]) => ({
      item: a,
      location: g.location,
      quantity,
      rate,
    }))
  )) as Doc;
  const doc = (schemaName: string, name: string) =>
    g.fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
  /** A draft bill for all that came in, or `units` of each, with VAT. */
  const billAll = async (units = [5, 5]) => {
    const d = await g.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date: '2026-12-12',
    });
    const bill = (await doc('PurchaseInvoice', d.name)) as Any;
    // A new quantity puts the item's own price on a line: give it again.
    for (const [i, n] of units.entries()) {
      const { rate } = bill.items[i];
      await bill.items[i].setMultiple({
        tax: VAT,
        quantity: n,
        transferQuantity: n,
      });
      await bill.items[i].set('rate', rate);
    }
    await bill.sync();
    return bill;
  };
  return { g, a, receipt, doc, billAll };
}
const numbers = (goods: Any[], ...keys: string[]) =>
  goods.map((x) => keys.map((k) => Number(x[k])));

test('a goods return, before and after it posts', async (t) => {
  const { g, a, receipt, doc } = await company('household');
  const { lines } = await (async () => {
    const e = await g
      .write('draft_stock_return', {
        against: { schemaName: P, name: receipt.name },
        lines: [{ item: a, quantity: 1 }],
        date: '2026-12-05',
      })
      .catch((err: Any) => err);
    return e.details;
  })();
  const d = await g.write('draft_stock_return', {
    against: { schemaName: P, name: receipt.name },
    lines: [{ line: lines[0].line, quantity: 2 }],
    date: '2026-12-05',
  });
  t.equal(d.goodsBack.kind, 'return');
  t.deepEqual(
    numbers(d.goodsBack.goods, 'rate', 'came', 'goes', 'notReturned'),
    [[100000, 5, 2, 3]]
  );
  const asked = await g.write('request_approval', {
    schemaName: P,
    name: d.name,
  });
  t.deepEqual(asked.approval.goodsBack, d.goodsBack, 'on its approval too');
  await ((await doc(P, d.name)) as Doc).submit();
  const after = await goodsBackNote((await doc(P, d.name)) as Doc);
  t.deepEqual(after?.goods, d.goodsBack.goods, 'the same once posted');
  const { returned } = await returnedField(
    (await doc(P, receipt.name!)) as Doc
  );
  t.deepEqual(numbers(returned!.lines, 'rate', 'came', 'back', 'notReturned'), [
    [100000, 5, 2, 3],
    [120000, 5, 0, 5],
  ]);
  t.deepEqual(
    returned!.returns.map((r) => [r.name, r.date, r.status]),
    [[d.name, '2026-12-05', 'Posted']]
  );
  t.equal(returned!.toCorrect, undefined);
});

// Finding AR (v0.4.59): a posted return's own page.
test('a posted return: not returned after it, and the real day', async (t) => {
  const { g, receipt, doc } = await company('household');
  const back = async (quantity: number, date: string, more: Any = {}) => {
    const d = await g.write('draft_stock_return', {
      against: { schemaName: P, name: receipt.name },
      lines: [{ line: (receipt as Any).items[0].name, quantity }],
      date,
      ...more,
    });
    await ((await doc(P, d.name)) as Doc).submit();
    return d.name as string;
  };
  const note = async (name: string) =>
    (await goodsBackNote((await doc(P, name)) as Doc))!;
  const first = await back(2, '2026-12-05');
  t.deepEqual(
    [(await note(first)).isPosted, (await note(first)).wentBackOn],
    [true, undefined],
    'posted, on its own day'
  );
  const late = await back(1, '2026-12-08', { wentBackOn: '2026-12-06' });
  t.deepEqual(
    numbers((await note(first)).goods, 'goes', 'notReturned'),
    [[2, 3]],
    'the first: 3 not returned after it, though 1 more went back since'
  );
  t.deepEqual(
    numbers((await note(late)).goods, 'goes', 'notReturned'),
    [[1, 2]],
    'the later one: after both'
  );
  t.equal((await note(late)).wentBackOn, '2026-12-06', 'the real day');
  // 518a791c's S4-1 (v0.4.60): the notes are read, but only a real day.
  const notReal = await g.write('draft_stock_return', {
    against: { schemaName: P, name: receipt.name },
    lines: [{ line: (receipt as Any).items[0].name, quantity: 1 }],
    date: '2026-12-09',
    note: '2026-02-30: called the supplier',
  });
  t.equal(
    (await note(notReal.name)).wentBackOn,
    undefined,
    'a day that is no day: not shown'
  );
});

for (const [cheap, dear, has] of [
  [5, 2, 2],
  [4, 3, 1],
  [3, 4, 0],
])
  test(`2 of 5 went back, a bill for ${cheap} and ${dear}: by price`, async (t) => {
    const { g, a, receipt, doc, billAll } = await company('household');
    await g.sendBack(receipt, a, '2026-12-05', 2, 100000);
    const draft = await billAll([cheap, dear]);
    t.deepEqual(
      draft.items.map((l: Any) => [l.quantity, l.rate.float]),
      [
        [cheap, 100000],
        [dear, 120000],
      ]
    );
    const load = () => doc('PurchaseInvoice', draft.name) as Promise<Doc>;
    const waiting = (await goodsBackNote(await load()))!;
    t.deepEqual(numbers(waiting.goods, 'back', 'included'), [[2, has]]);
    t.equal(waiting.words!.en.includes("doesn't include them"), !has);
    await (await load()).submit();
    const posted = (await goodsBackNote(await load()))!;
    t.deepEqual(numbers(posted.goods, 'back', 'included'), [[2, has]]);
    t.equal(Number(posted.notOwed ?? 0), has * 110000, 'with its VAT');
    const { returned } = await returnedField(
      (await doc(P, receipt.name!)) as Doc
    );
    t.equal(returned!.toCorrect?.length ?? 0, has ? 1 : 0, 'its receipt too');
  });

for (const kind of ['household', 'tt133'])
  test(`${kind}: the supplier's bill has them, or not`, async (t) => {
    const { g, a, receipt, doc, billAll } = await company(kind);
    const none = await billAll();
    t.equal(await goodsBackNote(none), null, 'nothing went back');
    const back = await g.sendBack(receipt, a, '2026-12-05', 2, 120000);
    const has = (await goodsBackNote(none))!;
    // Issue 425: it can have them, or new ones that are still to come.
    t.deepEqual(numbers(has.goods, 'back', 'included'), [[2, 0]]);
    t.deepEqual(has.returns, [{ name: back.name, date: '2026-12-05' }]);
    t.ok(has.above!.en.startsWith(`2 of ${a} went back`), has.above!.en);
    t.ok(has.words!.en.includes('a credit note will follow'), has.words!.en);
    const asked = await g.write('request_approval', {
      schemaName: 'PurchaseInvoice',
      name: none.name,
    });
    t.deepEqual(asked.approval.goodsBack.above, has.above);

    await ((await doc('PurchaseInvoice', none.name)) as Doc).submit();
    const bill = (await doc('PurchaseInvoice', none.name)) as Any;
    const posted = (await goodsBackNote(bill))!;
    t.equal(posted.notOwed, undefined, 'only if it has them');
    t.ok(
      /no new ones come for them, \D*264,000\D* isn't yours to pay: the/.test(
        posted.words!.en
      ),
      posted.words!.en
    );
    t.equal(
      posted.words!.en.includes('before you deduct the VAT'),
      kind === 'tt133'
    );
    const { returned } = await returnedField(
      (await doc(P, receipt.name!)) as Doc
    );
    t.deepEqual(
      returned!.toCorrect!.map((b) => b.name),
      [bill.name],
      'its receipt says so too'
    );
    const note = await bill.getReturnDoc();
    note.returnReason = 'Trả hàng';
    await note.set('date', day('2026-12-14'));
    await note.remove('items', 0);
    await note.items[0].set('quantity', -2);
    await note.sync();
    await note.submit();
    const done = (await goodsBackNote(
      (await doc('PurchaseInvoice', bill.name)) as Doc
    ))!;
    t.deepEqual(numbers(done.goods, 'back', 'included'), [[2, 0]]);
    t.equal(done.above, undefined, 'credited: nothing is to be corrected');
  });

test('a bill for the goods kept, and a customer', async (t) => {
  const { g, a, receipt, doc } = await company('tt133');
  await g.sendBack(receipt, a, '2026-12-05', 2, 100000);
  const d = await g.write('draft_invoice_from_receipt', {
    receipt: receipt.name,
    date: '2026-12-12',
  });
  t.deepEqual(numbers(d.goodsBack.goods, 'back', 'included'), [[2, 0]]);
  t.ok(d.goodsBack.words.en.includes("doesn't include them"));
  t.equal(d.goodsBack.above, undefined);
  const out = await g.ship(a, '2026-12-06', 4);
  const s = 'Shipment';
  const sale = await g.write('draft_invoice_from_shipment', {
    shipment: out.name,
    date: '2026-12-13',
  });
  const back = await g.write('draft_stock_return', {
    against: { schemaName: s, name: out.name },
    lines: [{ item: a, quantity: 1 }],
    date: '2026-12-08',
    invoiceSent: false,
  });
  await ((await doc(s, back.name)) as Doc).submit();
  const has = (await goodsBackNote(
    (await doc('SalesInvoice', sale.name)) as Doc
  ))!;
  t.deepEqual(numbers(has.goods, 'back', 'included'), [[1, 1]]);
  t.ok(has.words!.en.includes('then a credit note'), has.words!.en);
});

test('close', closeAll);
