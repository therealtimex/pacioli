/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: Month end names a debit note whose goods haven't gone back also
 * when the bill and the goods receipt were both drafted from the order.
 * Made-up companies.
 */
import test from 'tape';
import { waitingNotes } from 'models/inventory/waitingNotes';
import { company, day } from '../../../agent-tools/tests/credited472';
import { closeAll } from '../../../agent-tools/tests/vatCompany287';

type Any = any;
const END = '2026-08-31';

const start = async () => {
  const c = await company('bill');
  const named = async (to = END) =>
    (await waitingNotes(c.c.fyo, to)).notes.map((n) => [
      n.name,
      ...n.goods.map((g) => g.units),
      n.amount.float,
    ]);
  /** A goods return without a note, from a posted receipt. */
  const lone = async (receipt: string, quantity: number, on: number) => {
    const doc = (await c.c.fyo.doc.getDoc('PurchaseReceipt', receipt)) as Any;
    const back = await doc.getReturnDoc();
    await back.set('date', new Date(`${day(on)}T00:00:00`));
    await back.items[0].set('quantity', -quantity);
    await back.sync();
    await c.c.post('PurchaseReceipt', back.name as string);
  };
  return { ...c, named, lone };
};

for (const first of ['receipt', 'bill'] as const)
  for (const units of [4, 10])
    test(`issue 472: ${units} of 10 debited, the ${first} first`, async (t) => {
      const c = await start();
      const o = await c.order(10);
      let bill = '';
      if (first === 'bill') bill = await c.invoiceOrder(o);
      const receipt = await c.move({ order: o }, 4);
      if (first === 'receipt') bill = await c.invoiceOrder(o);
      t.deepEqual(await c.named(), [], 'all is right so far');
      const n = await c.note(bill, units);
      t.deepEqual(await c.named(), [[n, units, units * 10000]]);
      t.deepEqual(await c.named(day(5)), [], 'not before the note');
      const { notes } = await waitingNotes(c.c.fyo, END);
      t.equal(notes[0].receipt, receipt);
      const page = await c.c.read('get_period_close_check', {
        ...{ fromDate: day(1), toDate: END },
      });
      t.ok(
        JSON.stringify(page.waitingNotes).includes(n),
        'and on Month end itself'
      );

      await c.back(n);
      t.deepEqual(await c.named(), [], 'as it says: quiet again');
      t.end();
    });

test('issue 472: received in parts, and two notes', async (t) => {
  const c = await start();
  const o = await c.order(10);
  await c.move({ order: o }, 4, 6);
  await c.move({ order: o }, 5);
  const bill = await c.invoiceOrder(o);
  const [a, b] = [await c.note(bill, 3), await c.note(bill, 5)];
  t.deepEqual(await c.named(), [
    [a, 3, 30000],
    [b, 5, 50000],
  ]);
  await c.back(a);
  t.deepEqual(await c.named(), [[b, 5, 50000]]);
  t.end();
});

test('issue 472: silent where no goods are to go back', async (t) => {
  const never = await start();
  let o = await never.order(10);
  await never.move({ order: o }, 4, 6);
  await never.note(await never.invoiceOrder(o), 4);
  t.deepEqual(await never.named(), [], 'the 4 never came');

  const some = await start();
  o = await some.order(10);
  await some.move({ order: o }, 4, 7);
  await some.note(await some.invoiceOrder(o), 4);
  t.deepEqual(await some.named(), [], 'one too many came: it can not be told');

  const none = await start();
  o = await none.order(10);
  await none.note(await none.invoiceOrder(o), 10);
  t.deepEqual(await none.named(), [], 'nothing came yet');

  const gone = await start();
  o = await gone.order(10);
  const r = await gone.move({ order: o }, 4);
  const bill = await gone.invoiceOrder(o);
  await gone.lone(r, 4, 5);
  t.deepEqual(await gone.named(), []);
  const backs = async () =>
    (await waitingNotes(gone.c.fyo, END)).backs.map((b) => [
      b.receipt,
      ...b.goods.map((g) => g.units),
    ]);
  t.deepEqual(await backs(), [[r, 4]], 'issue 486: goods back without a note');
  await gone.note(bill, 4);
  t.deepEqual(await backs(), [], 'and not once it is in');
  t.deepEqual(await gone.named(), [], 'they went back before the note');
  t.end();
});

test('issue 472: goods back alone, and what comes after the period', async (t) => {
  const c = await start();
  const o = await c.order(10);
  const r = await c.move({ order: o }, 4);
  const bill = await c.invoiceOrder(o);
  const [a, b] = [await c.note(bill, 3), await c.note(bill, 3)];
  t.deepEqual((await c.named()).length, 2);
  // Seven are left, four are billed: three of the six are still to go back.
  await c.lone(r, 3, 7);
  t.deepEqual(await c.named(day(6)), [
    [a, 3, 30000],
    [b, 3, 30000],
  ]);
  t.deepEqual(await c.named(), [[b, 3, 30000]], 'as the first one went back');
  t.end();
});

test('issue 472: later papers do not change an earlier day', async (t) => {
  const c = await start();
  const o = await c.order(10);
  await c.move({ order: o }, 5, 6);
  const bill = await c.invoiceOrder(o);
  await c.note(bill, 4);
  await c.move({ order: o }, 8);
  t.deepEqual(await c.named(day(7)), [], '6 are here and 6 are billed');
  t.equal((await c.named()).length, 1, 'then the 4 came after all');
  t.end();
});

test('issue 472: some went back alone, and some never came', async (t) => {
  const c = await start();
  const o = await c.order(10);
  const r = await c.move({ order: o }, 4, 8);
  const bill = await c.invoiceOrder(o);
  await c.lone(r, 2, 5);
  await c.note(bill, 6);
  // 6 are here and 4 are billed, but 4 of the 6 debited haven't gone back.
  t.deepEqual(await c.named(), [], 'which 2 of them is not told');
  t.end();
});

test('issue 472: a later note does not make an earlier one right', async (t) => {
  const c = await start();
  const o = await c.order(10);
  await c.move({ order: o }, 4, 6);
  const bill = await c.invoiceOrder(o);
  await c.note(bill, 2);
  const later = await c.c.write('create_draft_credit_note', {
    ...{ invoiceType: 'PurchaseInvoice', invoice: bill, date: day(9) },
    lines: [{ item: 'Hàng', quantity: 4 }],
    returnReason: 'fewer wanted',
  });
  const { name } = (later.draft ?? later) as { name: string };
  await c.c.post('PurchaseInvoice', name);
  t.deepEqual(await c.named(day(7)), [], '6 are here and 8 are billed');
  t.end();
});

test('issue 472: several notes for more than can be here', async (t) => {
  const c = await start();
  const o = await c.order(10);
  await c.move({ order: o }, 4, 7);
  const bill = await c.invoiceOrder(o);
  await c.note(bill, 2);
  await c.note(bill, 2);
  // 7 came and 6 are billed: one of the four.
  t.deepEqual(await c.named(), [], 'each alone would be too many too');
  await c.move({ order: o }, 8, 2);
  t.deepEqual(await c.named(), [], '9 came: 3 of the 4, whose is not told');
  t.end();
});

test('issue 472: a receipt with goods that the order has not', async (t) => {
  const c = await start();
  await c.c.write('create_item', {
    ...{ name: 'Ghế', for: 'Both', itemType: 'Product' },
    ...{ incomeAccount: c.c.acc('5111'), tax: null, trackItem: true },
  });
  const o = await c.c.write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: day(2) },
    items: ['Hàng', 'Ghế'].map((item) => ({
      ...{ item, quantity: 10, rate: '10000', tax: null },
    })),
  });
  const order = ((o.draft ?? o) as { name: string }).name;
  await c.c.write('confirm_order', { order, reason: 'agreed' });
  const receipt = await c.move({ order }, 4);
  const n = await c.note(await c.invoiceOrder(order), 4);
  t.deepEqual(await c.named(), [[n, 4, 40000]]);
  const { items } = (await c.c.doc('PurchaseReceipt', receipt)) as Any;
  // As a file from before the lines were linked has it.
  await c.c.fyo.db.update('PurchaseReceiptItem', {
    name: items[1].name,
    orderItem: null,
  });
  t.deepEqual(await c.named(), []);
  t.end();
});

test('issue 472: a bill drafted from the receipt is named once', async (t) => {
  const c = await start();
  const receipt = await c.move({ order: await c.order(10) }, 3);
  const made = await c.c.write('draft_invoice_from_receipt', {
    ...{ receipt, date: day(3) },
  });
  const bill = ((made.draft ?? made) as { name: string }).name;
  await c.c.post('PurchaseInvoice', bill);
  const n = await c.note(bill, 4);
  t.deepEqual(await c.named(), [[n, 4, 40000]]);
  t.end();
});

test('issue 472: silent where the order does not tell whose goods', async (t) => {
  const c = await start();
  const o = await c.order(10);
  await c.move({ order: o }, 4);
  const line = await c.orderLine(o);
  const one = await c.setTo(await c.draftOfOrder(o), [[5, line]]);
  const two = await c.setTo(await c.draftOfOrder(o), [[5, line]]);
  t.notEqual(one, two);
  await c.note(one, 4);
  t.deepEqual(await c.named(), [], 'two bills of one order line');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.pass('closed');
  t.end();
});
