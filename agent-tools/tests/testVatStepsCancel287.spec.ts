/**
 * Issue 287 with issue 281 (task wo1): when a cancel is refused, every
 * document it names can be cancelled, in that order, and then the document
 * itself. A bill whose VAT was put where a sale says the goods went is among
 * them; one that can't be cancelled as it is makes the sale stay.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import {
  assertCancelCosts,
  KeepsCost,
  keepsOfCancel,
  MOST_STEPS,
  TOO_MANY_STEPS,
} from 'models/inventory/costsTaken';
import { setPeriodLock } from 'models/closing/periodLock';
import { LaterDocumentsError, NO_STEPS } from 'models/inventory/stockWorth';
import { withReturnReason } from 'tests/helpers';
import { Any, closeAll } from './vatCompany287';
import { Goods, goods, METHODS } from './vatGoods287';

const lines = (item: string, quantity: number, rate = 100000) => [
  { item, quantity, rate },
];
const fresh = (g: Goods, schemaName: string, name: string) =>
  g.fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
/** Its refusal, or null once it is cancelled. */
const cancel = async (g: Goods, d: { schemaName: string; name?: string }) => {
  const doc = await fresh(g, d.schemaName, d.name!);
  return doc.cancel().then(
    () => null,
    (e: Error) => e
  );
};
const pay = async (g: Goods, bill: Any) => {
  const payment = (await bill.getPayment()) as Doc;
  await payment.set('account', g.acc('1111'));
  await payment.set('paymentAccount', g.acc('331'));
  await payment.sync();
  await payment.submit();
  return payment;
};
const names = (e: unknown) =>
  e instanceof LaterDocumentsError
    ? [e.reason, ...e.cancelFirst.map((d) => d.referenceName)]
    : String((e as Error | null)?.message ?? 'cancelled');
/** Carries out what a refusal names, then the cancel itself. */
async function wayOut(t: test.Test, g: Goods, d: Doc, said: unknown) {
  for (const s of (said as LaterDocumentsError).cancelFirst)
    t.equal(
      names(
        await cancel(g, { schemaName: s.referenceType, name: s.referenceName })
      ),
      'cancelled',
      `${s.referenceName} can be cancelled when it is its turn`
    );
  t.equal(names(await cancel(g, d)), 'cancelled', `then ${d.name!}`);
  await g.ties(t, 'at the end');
}

for (const method of METHODS) {
  /** Two receipts, a sale that took goods of both, the first one's bill. */
  const start = async () => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 3), '2026-08-01');
    const other = await g.receive(lines(a, 10), '2026-08-02');
    const sold = await g.ship(a, '2026-08-05', 5);
    const bill = await g.billOf(one, '2026-08-06', { [a]: {} });
    return { g, a, one, other, sold, bill };
  };

  test(`${method}: the other receipt: the bill goes before the sale`, async (t) => {
    const { g, other, sold, bill } = await start();
    const said = await cancel(g, other);
    t.deepEqual(names(said), ['GOODS_USED_LATER', bill.name, sold.name]);
    t.ok(
      said!.message.includes(`so ${bill.name!} goes before ${sold.name!}.`),
      said!.message
    );
    t.ok(/would leave a later document with/.test(said!.message), 'one sale');
    await wayOut(t, g, other, said);
  });

  test(`${method}: the sale itself, with one that counted the bill`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 10), '2026-08-01');
    const sold = await g.ship(a, '2026-08-05', 5);
    const bill = await g.billOf(one, '2026-08-06', { [a]: {} });
    const next = await g.ship(a, '2026-08-07', 2);
    const said = await cancel(g, sold);
    t.deepEqual(names(said), ['BILL_STANDS', next.name, bill.name]);
    t.ok(
      said!.message.startsWith(
        `${sold.name!} can't be cancelled while ${bill.name!} stands: the VAT on it is part of the goods' cost`
      ),
      said!.message
    );
    await wayOut(t, g, sold, said);
  });

  test(`${method}: a sale with goods brought back: that return is named`, async (t) => {
    const { g, sold } = await start();
    const back = (await (
      (await fresh(g, 'Shipment', sold.name!)) as Any
    ).getReturnDoc()) as Doc;
    withReturnReason(back as Any);
    for (const l of back.items as Doc[]) await l.set('quantity', -1);
    await back.sync();
    await back.submit();
    const said = await cancel(g, sold);
    t.ok(
      /^Cannot cancel Shipment .* because of the following/.test(
        said!.message
      ) && said!.message.endsWith(back.name!),
      said!.message
    );
  });

  test(`${method}: a debit note goes before its bill`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 6), '2026-08-01');
    const other = await g.receive(lines(a, 10), '2026-08-02');
    const sold = await g.ship(a, '2026-08-05', 8);
    const bill = await g.billOf(one, '2026-08-06', { [a]: {} });
    const note = await g.noteOf(bill, '2026-08-07', { [a]: 2 });
    const said = await cancel(g, other);
    t.deepEqual(names(said), [
      'GOODS_USED_LATER',
      note.name,
      bill.name,
      sold.name,
    ]);
    await wayOut(t, g, other, said);
  });

  test(`${method}: a bill dated before the sale, recorded after it`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 3), '2026-08-01');
    const other = await g.receive(lines(a, 10), '2026-08-01');
    const sold = await g.ship(a, '2026-08-05', 5);
    const bill = await g.billOf(one, '2026-08-02', { [a]: {} });
    const said = await cancel(g, other);
    t.deepEqual(names(said), ['GOODS_USED_LATER', bill.name, sold.name]);
    await wayOut(t, g, other, said);
  });

  test(`${method}: the bill counts among the ${MOST_STEPS} that are named`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 3), '2026-08-01');
    const other = await g.receive(lines(a, 100), '2026-08-02');
    const sold = await g.ship(a, '2026-08-05', 5);
    const bill = await g.billOf(one, '2026-08-06', { [a]: {} });
    // With the sale and its bill, one more than are named.
    const later: Doc[] = [];
    while (later.length < MOST_STEPS - 1)
      later.unshift(await g.ship(a, '2026-08-07', 1));
    const over = await cancel(g, other);
    t.ok(over?.message.endsWith(TOO_MANY_STEPS), over?.message.slice(0, 300));
    t.equal(names(await cancel(g, later.shift()!)), 'cancelled');
    const said = await cancel(g, other);
    t.deepEqual(names(said), [
      'GOODS_USED_LATER',
      ...later.map((d) => d.name),
      bill.name,
      sold.name,
    ]);
    await wayOut(t, g, other, said);
  });

  test(`${method}: a paid bill stays, and so does the sale it read`, async (t) => {
    const { g, a, other, sold, bill } = await start();
    await g.receive(lines(a, 10), '2026-08-03');
    const payment = await pay(g, bill);
    const itself = await cancel(g, sold);
    t.equal(
      names(itself),
      `${sold.name!} can't be cancelled while ${bill.name!} stands: the VAT on it is part of the goods' cost, and it was put where ${sold.name!} says the goods went. ${bill.name!} is paid: cancel ${payment.name!} first. If you can't, ask your accountant. Nothing was cancelled.`
    );
    const doc = await fresh(g, 'PurchaseReceipt', other.name!);
    const said = (k: KeepsCost[]) =>
      k.map((x) => [x.referenceName, x.why, (x as Any).by]);
    const stays = [[sold.name, 'BILL_STANDS', `PurchaseInvoice ${bill.name!}`]];
    t.deepEqual(said(await assertCancelCosts(doc)), stays);
    t.deepEqual(said(await keepsOfCancel(doc)), stays, 'the approver sees it');
    t.equal(names(await cancel(g, other)), 'cancelled');
    await g.ties(t, 'the stock agrees');
  });

  test(`${method}: a bill with a draft debit note stays, and says why`, async (t) => {
    const { g, sold, bill } = await start();
    const draft = withReturnReason((await bill.getReturnDoc()) as Any) as Doc;
    await draft.sync();
    const said = String(names(await cancel(g, sold)));
    t.ok(
      said.startsWith(`${sold.name!} can't be cancelled while ${bill.name!}`),
      said
    );
    t.ok(said.includes(draft.name!), 'the draft is named');
    t.ok(said.endsWith(NO_STEPS), 'and no steps are');
    await (await fresh(g, 'PurchaseInvoice', draft.name!)).delete();
    await wayOut(t, g, sold, await cancel(g, sold));
  });

  test(`${method}: a sale recorded after the bill is free`, async (t) => {
    const { g, a, sold, bill } = await start();
    // Dated before the bill: when each was recorded counts.
    const later = await g.ship(a, '2026-08-05', 2);
    t.equal(names(await cancel(g, later)), 'cancelled');
    const said = await cancel(g, sold);
    t.deepEqual(names(said), ['BILL_STANDS', bill.name]);
    await wayOut(t, g, sold, said);
  });

  test(`${method}: a sale recorded after the bill, dated before it, goes by itself`, async (t) => {
    // It took the bill's own units, but wasn't there when the bill was posted.
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 10), '2026-08-01');
    await g.billOf(one, '2026-08-06', { [a]: {} });
    const later = await g.ship(a, '2026-08-05', 4);
    t.equal(names(await cancel(g, later)), 'cancelled', 'no bill is named');
    await g.ties(t, 'after it');
  });

  test(`${method}: a sale recorded after a paid bill can still go`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 6), '2026-08-01');
    const other = await g.receive(lines(a, 10), '2026-08-02');
    await g.ship(a, '2026-08-05', 4);
    await pay(g, await g.billOf(one, '2026-08-06', { [a]: {} }));
    // It took the last two of the bill's units, but the bill never read it.
    const later = await g.ship(a, '2026-08-07', 8);
    const said = await cancel(g, other);
    t.deepEqual(names(said), ['GOODS_USED_LATER', later.name]);
    await wayOut(t, g, other, said);
  });

  test(`${method}: a later sale dated back hides which one the bill read`, async (t) => {
    const { g, a, other, sold, bill } = await start();
    // On the ledger as it is, this one took the first receipt's units. It goes
    // first, and then the bill's VAT is where `sold` says again.
    const back = await g.ship(a, '2026-08-03', 4);
    const said = await cancel(g, other);
    t.deepEqual(names(said), [
      'GOODS_USED_LATER',
      back.name,
      bill.name,
      sold.name,
    ]);
    await wayOut(t, g, other, said);
  });

  test(`${method}: a bill of a closed month stays too`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const one = await g.receive(lines(a, 3), '2026-08-01');
    const other = await g.receive(lines(a, 10), '2026-09-02');
    await g.receive(lines(a, 10), '2026-09-03');
    const sold = await g.ship(a, '2026-09-05', 5);
    const bill = await g.billOf(one, '2026-08-06', { [a]: {} });
    await setPeriodLock(g.fyo, {
      lockDate: '2026-08-31',
      approverId: 'chu',
      approverKind: 'human',
      reason: 'August is done',
    });
    const doc = await fresh(g, 'PurchaseReceipt', other.name!);
    t.deepEqual(
      (await assertCancelCosts(doc)).map((k) => [k.referenceName, k.why]),
      [[sold.name, 'BILL_STANDS']]
    );
    t.equal(
      names(await cancel(g, sold))
        .toString()
        .includes('closed up to'),
      true,
      `the sale's own refusal says why (${bill.name!})`
    );
  });
}

test('close', closeAll);
