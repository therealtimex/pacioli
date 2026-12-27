/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 302 (task wo1), beside testDiscountOnGoods302: a discount and VAT in
 * the cost on one bill, the cost centre of a debit note, the entry that
 * corrects an old bill, a paid bill, and a request from before.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { decideApproval } from '../approvals';
import { Any, closeAll, PI, TOKEN } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const use = (g: Goods, item: string, rows: Any[], date = '2026-08-05') =>
  g.post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: day(date) },
    rows.map((r) => ({
      item,
      fromLocation: g.location,
      rate: 100000,
      account: g.acc('6422'),
      ...r,
    }))
  );
const ten = async (g: Goods) => {
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-08-01'
  );
  return { a, r };
};
const byCentre = async (g: Goods, d: Doc) =>
  Object.fromEntries(
    (
      (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['costCenter', 'debit', 'credit'],
        filters: { referenceName: d.name!, account: g.acc('6422') },
      })) as Any[]
    ).map((x) => [
      String(x.costCenter ?? ''),
      Number(x.debit) - Number(x.credit),
    ])
  );

for (const method of METHODS) {
  test(`#302 ${method}: VAT in the cost and a discount on one bill`, async (t) => {
    const g = await goods(method);
    const { a, r } = await ten(g);
    const b = await g.item();
    await use(g, a, [{ quantity: 4 }]);
    // 3 of the 6 left are made into 1 other, in stock.
    await g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: day('2026-08-06') },
      [
        { item: a, fromLocation: g.location, quantity: 3, rate: 100000 },
        { item: b, toLocation: g.location, quantity: 1, rate: 300000 },
      ]
    );
    // 900,000 and 90,000 VAT: 99,000 a unit, 1,000 less than received.
    const bill = await g.billOf(r, '2026-08-10', {
      [a]: { itemDiscountPercent: 10 },
    });
    t.deepEqual(await g.gl(bill), {
      '331': -990000,
      '3389': 1000000,
      '6422': -4000,
      '1561': -6000,
    });
    t.equal(await g.worth(a), 297000);
    t.equal(await g.worth(b), 297000);
    await g.ties(t, 'billed');
    const note = await g.noteOf(bill, '2026-08-12', { [a]: 10 });
    t.deepEqual(
      await g.gl(bill, note),
      { '1561': -3000, '3389': 3000 },
      'its note takes it back, but for the 3 in stock (issue 323)'
    );
    t.equal(await g.worth(b), 300000);
    await g.ties(t, 'noted');
  });

  test(`#302 ${method}: the entry that corrects an old bill follows the goods`, async (t) => {
    const g = await goods(method);
    const { a, r } = await ten(g);
    const b = await g.item();
    await use(g, a, [{ quantity: 4 }]);
    await g.ship(a, '2026-08-05', 1);
    await g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: day('2026-08-06') },
      [
        { item: a, fromLocation: g.location, quantity: 2, rate: 100000 },
        { item: b, toLocation: g.location, quantity: 1, rate: 200000 },
      ]
    );
    const d = await draftInvoiceFromStockTransfer(g.fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-08-10',
    });
    const bill = (await g.fyo.doc.getDoc(PI, d.name)) as Invoice;
    await (bill.items as Doc[])[0].setMultiple({
      tax: null,
      itemDiscountPercent: 10,
    });
    await bill.sync();
    // As it posted before issue 221: its discount stays on 3389.
    const before = bill.beforeSubmit.bind(bill);
    bill.beforeSubmit = async () => {
      await before();
      (bill as Any)._receiptParts = [];
    };
    await bill.submit();
    const { journalEntry, split } = await g.write(
      'draft_receipt_discount_correction',
      { invoice: bill.name, date: '2026-09-10' }
    );
    t.deepEqual(
      [split.inStock, split.sold].map(Number),
      [50000, 10000],
      '3 in stock and the 2 made into another; the 1 sold'
    );
    t.deepEqual(
      split.issued.map((x: Any) => [x.account, Number(x.amount)]),
      [[g.acc('6422'), 40000]]
    );
    const entry = await g.fyo.doc.getDoc('JournalEntry', journalEntry.name);
    await entry.submit();
    t.deepEqual(await g.gl(entry), {
      '3389': 100000,
      '6422': -40000,
      '632': -10000,
      '1561': -50000,
    });
    t.equal(await g.worth(a), 270000);
    t.equal(await g.worth(b), 180000);
    await g.ties(t, 'corrected');
    await entry.cancel();
    t.equal(await g.worth(b), 200000, 'cancelled: as before it');
    await g.ties(t, 'cancelled');
  });
}

test('#302: VAT in the cost, then its debit note: the same cost centres', async (t) => {
  const g = await goods('FIFO');
  await g.fyo.doc.getNewDoc('CostCenter', { name: 'Xưởng' }).sync();
  const { a, r } = await ten(g);
  await use(g, a, [{ quantity: 1, costCenter: 'Xưởng' }, { quantity: 3 }]);
  const bill = await g.billOf(r, '2026-08-10', { [a]: {} });
  t.deepEqual(await byCentre(g, bill), { Xưởng: 10000, '': 30000 });
  const note = await g.noteOf(bill, '2026-08-12', { [a]: 10 });
  t.deepEqual(await byCentre(g, note), { Xưởng: -10000, '': -30000 });

  // One that posted with no cost centre there: its note has none either, or
  // the cost centre would end below what it ever had.
  await note.cancel();
  await (
    await g.fyo.doc.getDoc(PI, bill.name!, { skipDocumentCache: true })
  ).cancel();
  const proto = Object.getPrototypeOf(bill) as {
    beforeSubmit: () => Promise<void>;
  };
  const before = proto.beforeSubmit;
  proto.beforeSubmit = async function (this: Any) {
    await before.call(this);
    for (const p of this._receiptParts)
      for (const x of p.issued ?? []) x.costCenter = null;
  };
  let plain: Invoice;
  try {
    plain = await g.billOf(r, '2026-08-10', { [a]: {} });
  } finally {
    proto.beforeSubmit = before;
  }
  t.deepEqual(Object.keys(await byCentre(g, plain)), ['']);
  const back = await g.noteOf(plain, '2026-08-12', { [a]: 10 });
  t.deepEqual(Object.keys(await byCentre(g, back)), ['']);
  t.deepEqual(
    await g.gl(plain, back),
    { '1561': 60000, '3389': -60000 },
    'and all of it is back, but for the 6 in stock (issue 323)'
  );
});

test('#287: VAT on goods used on a prepaid cost or an asset is said, too', async (t) => {
  for (const [to, isSaid] of [
    ['242', true],
    ['2411', true],
    ['6422', undefined],
  ] as const) {
    const g = await goods('FIFO');
    const { a, r } = await ten(g);
    await use(g, a, [{ quantity: 6, account: g.acc(to) }]);
    const bill = await g.billOf(r, '2026-08-10', { [a]: {} });
    const { receiptDiscount: said } = await withReceiptDiscount(g.fyo, {
      schemaName: PI,
      name: bill.name!,
    });
    t.equal(said?.vat, true, `${to}: VAT, no discount`);
    t.deepEqual(
      said?.rows[0].issued?.map((x) => [x.account, x.notExpense]),
      [[g.acc(to), isSaid]],
      'the schedule or the asset doesn’t follow by itself'
    );
  }
});

test('#302: under a paid bill: the payment first, or the accountant', async (t) => {
  const g = await goods('FIFO');
  const { a, r } = await ten(g);
  const used = await use(g, a, [{ quantity: 4 }]);
  const bill = await g.billOf(r, '2026-08-10', {
    [a]: { tax: null, itemDiscountPercent: 10 },
  });
  const payment = (await bill.getPayment()) as Doc;
  await payment.set('account', g.acc('1111'));
  await payment.set('paymentAccount', g.acc('331'));
  await payment.sync();
  await payment.submit();
  let said = '';
  try {
    await (
      await g.fyo.doc.getDoc('StockMovement', used.name!, {
        skipDocumentCache: true,
      })
    ).cancel();
  } catch (e) {
    said = (e as Error).message;
  }
  for (const x of [
    "the discount on it changed the goods' cost",
    `${bill.name!} is paid: cancel ${payment.name!} first`,
    'ask your accountant',
    'Nothing was cancelled',
  ])
    t.ok(said.includes(x), `${x}: ${said}`);

  // Another receipt, that the use would be short without.
  const h = await goods('FIFO');
  const b = await h.item();
  const mine = await h.receive(
    [{ item: b, quantity: 3, rate: 100000 }],
    '2026-08-01'
  );
  const other = await h.receive(
    [{ item: b, quantity: 10, rate: 100000 }],
    '2026-08-02'
  );
  await use(h, b, [{ quantity: 5 }]);
  const paid = await h.billOf(mine, '2026-08-10', {
    [b]: { tax: null, itemDiscountPercent: 10 },
  });
  const cash = (await paid.getPayment()) as Doc;
  await cash.set('account', h.acc('1111'));
  await cash.set('paymentAccount', h.acc('331'));
  await cash.sync();
  await cash.submit();
  const refusal = await (
    await h.fyo.doc.getDoc('PurchaseReceipt', other.name!, {
      skipDocumentCache: true,
    })
  )
    .cancel()
    .then(
      () => '',
      (e: Error) => e.message
    );
  t.ok(
    refusal.includes(
      `the discount on PurchaseInvoice ${paid.name!}, which stays, was put where`
    ),
    refusal
  );
  t.notOk(refusal.includes('VAT'), 'a bill without VAT');
});

test('#302: a request that would post it elsewhere is refused with why', async (t) => {
  // An older Pacioli took all of it off 632. Here 4 were sold when approval
  // was asked for, and then used instead: the same difference.
  const g = await goods('FIFO');
  const { a, r } = await ten(g);
  const sale = await g.ship(a, '2026-08-04', 4);
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'PurchaseReceipt',
    transfer: r.name!,
    date: '2026-08-10',
  });
  const bill = (await g.fyo.doc.getDoc(PI, d.name)) as Invoice;
  await (bill.items as Doc[])[0].setMultiple({
    tax: null,
    itemDiscountPercent: 10,
  });
  await bill.sync();
  const { approval } = await g.write('request_approval', {
    schemaName: PI,
    name: bill.name,
  });
  const { batch } = await g.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: bill.name }],
  });
  await sale.cancel();
  await use(g, a, [{ quantity: 4 }]);
  let stop: Any = null;
  try {
    await decideApproval(
      g.fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
  } catch (e) {
    stop = e;
  }
  t.equal(stop?.code, 'APPROVAL_STALE');
  t.ok(
    /discount off where the goods went.*40[,.]000.*632.*6422/.test(
      stop?.message ?? ''
    ) && stop.message.includes('request approval again'),
    stop?.message
  );
  const seen = await g.read('get_approval', { id: approval.id });
  t.equal(seen.effectiveStatus, 'stale');
  t.deepEqual(seen.postsDifferently?.discountMoved?.to, [g.acc('6422')]);
  const state = await g.read('get_batch_approval', {
    id: batch.id,
    checkCurrent: true,
  });
  t.equal(state.staleBecause, 'takes its discount off where the goods went');
});

test('issue 346: goods sold since, a bill with VAT in the cost: no word of a discount', async (t) => {
  const g = (await goods('FIFO', 'household')) as Any;
  const { a, r } = await ten(g);
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'PurchaseReceipt',
    transfer: r.name!,
    date: '2026-08-10',
  });
  const bill = (await g.fyo.doc.getDoc(PI, d.name)) as Invoice;
  await (bill.items as Doc[])[0].set('tax', 'VAT-10-IN');
  await bill.sync();
  const { approval } = await g.write('request_approval', {
    schemaName: PI,
    name: bill.name,
  });
  await g.ship(a, '2026-08-04', 4);
  const seen = await g.read('get_approval', { id: approval.id });
  t.equal(seen.effectiveStatus, 'stale');
  t.equal(seen.postsDifferently?.discountMoved, undefined);
  let stop: Any = null;
  try {
    const by = { approverId: 'Chủ', approverKind: 'human', reason: 'ok' };
    const decision = { decision: 'approve', ...by } as Any;
    await decideApproval(g.fyo, approval.id, decision, TOKEN);
  } catch (e) {
    stop = e;
  }
  t.equal(stop?.code, 'APPROVAL_STALE');
  t.notOk(/discount/.test(stop?.message ?? 'discount'), stop?.message);
  t.ok(/request approval again/.test(stop?.message ?? ''), 'what to do');
});

test('close', closeAll);
