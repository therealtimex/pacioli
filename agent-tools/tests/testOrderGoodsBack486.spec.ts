/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 486: goods receipt and bill were both made from the order, and some of
 * the goods went back. Month end asks for the debit note, and the bill's draft
 * asks whether they are on it. Synthetic (shared rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { goodsBackNote } from '../goodsBackNote';
import { closeAll } from './vatCompany287';
import { goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
/** Documents are ordered by the time they posted. */
const later = () => new Promise((done) => setTimeout(done, 4));

async function start(
  kind: 'tt133' | 'household' = 'tt133',
  method: typeof METHODS[number] = 'FIFO',
  ordered = 4
) {
  const c: Any = await goods(method, kind);
  const { fyo, write, read } = c;
  const item = await c.item();
  const { name: order } = await write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: '2026-08-01' },
    items: [{ item, quantity: ordered, rate: '100000', tax: VAT }],
  });
  await write('confirm_order', { order });
  const [{ orderItem }] = (await read('get_order', { order })).order.lines;
  const post = async (schemaName: string, name: string) => {
    const doc = await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    await doc.submit();
    await later();
    return name;
  };
  const linesOf = (quantity?: number) =>
    quantity ? { lines: [{ orderItem, quantity }] } : {};
  const receive = async (date: string, quantity?: number) => {
    const { draft } = await write('draft_receipt_from_order', {
      ...{ order, date, location: c.location },
      ...linesOf(quantity),
    });
    return post(P, draft.name);
  };
  const draftBill = (date: string, quantity?: number) =>
    write('draft_invoice_from_order', { order, date, ...linesOf(quantity) });
  const bill = async (date: string, quantity?: number) =>
    post(PI, (await draftBill(date, quantity)).draft.name);
  const sendBack = async (receipt: string, date: string, quantity = 2) => {
    const { name } = await write('draft_stock_return', {
      against: { schemaName: P, name: receipt },
      lines: [{ item, quantity }],
      date,
    });
    return post(P, name);
  };
  const note = async (invoice: string, date: string, quantity = 2) => {
    const { name } = await write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice, date, returnReason: 'trả lại' },
      lines: [{ item, quantity }],
    });
    return post(PI, name);
  };
  /** The goods returns that Month end asks a debit note for. */
  const asked = async (toDate = '2026-08-31') =>
    (
      (
        await read('get_period_close_check', {
          fromDate: `${toDate.slice(0, 8)}01`,
          toDate,
        })
      ).backsWithoutNote?.documents ?? []
    ).map((x: Any) => ({
      ...{ name: x.name, receipt: x.receipt, owed: Number(x.owed) },
      units: x.goods.map((g: Any) => g.units),
      ...(x.ifOn ? { ifOn: x.ifOn.map((i: Any) => i.bill) } : {}),
    }));
  const noteOn = async (name: string) =>
    goodsBackNote(
      (await fyo.doc.getDoc(PI, name, { skipDocumentCache: true })) as Invoice
    );
  return {
    ...{ c, item, order, receive, draftBill, bill, sendBack, note, asked },
    ...{ noteOn, post },
  };
}

for (const kind of ['tt133', 'household'] as const)
  for (const method of METHODS)
    test(`issue 486: Month end asks for the debit note (${kind}, ${method})`, async (t) => {
      const o = await start(kind, method);
      const receipt = await o.receive('2026-08-05');
      const back = await o.sendBack(receipt, '2026-08-08');
      t.deepEqual(await o.asked(), [], 'no bill yet: nothing to credit');
      const bill = await o.bill('2026-08-10');
      const its = { name: back, receipt, owed: 220000, units: [2] };
      t.deepEqual(await o.asked(), [its], 'the bill has all that came');
      await o.note(bill, '2026-08-25');
      t.deepEqual(await o.asked(), [], 'and not once it is in');
      await closeAll();
      t.end();
    });

test('issue 486: Month end, a bill for a part, and for what was kept', async (t) => {
  for (const [units, wanted] of [
    [2, []],
    [3, [{ units: [1], owed: 110000 }]],
  ] as [number, Any[]][]) {
    const o = await start();
    const receipt = await o.receive('2026-08-05');
    const name = await o.sendBack(receipt, '2026-08-08');
    const bill = await o.bill('2026-08-10', units);
    t.deepEqual(
      await o.asked(),
      wanted.map((x) => ({ name, receipt, ...x, ifOn: [bill] })),
      `a bill for ${units}: ${wanted.length ? 'if they are on it' : 'nothing'}`
    );
    await closeAll();
  }
  t.end();
});

test('issue 486: Month end, by its day, and new goods in their place', async (t) => {
  const o = await start();
  const receipt = await o.receive('2026-08-05');
  await o.sendBack(receipt, '2026-08-08');
  await o.bill('2026-09-10');
  t.deepEqual(await o.asked(), [], 'in August there was no bill');
  t.equal((await o.asked('2026-09-30')).length, 1, 'in September there is');
  await o.receive('2026-09-20');
  t.deepEqual(await o.asked('2026-09-30'), [], 'new ones came from the order');
  await closeAll();

  const one = await start();
  const first = await one.receive('2026-08-05');
  const name = await one.sendBack(first, '2026-08-08');
  await one.bill('2026-08-10');
  await one.receive('2026-08-12', 1);
  t.deepEqual(
    await one.asked(),
    [{ name, receipt: first, owed: 110000, units: [1] }],
    'one of two came: the other is on the bill for all'
  );
  await closeAll();
  t.end();
});

test('issue 486: Month end says nothing where the order leaves a doubt', async (t) => {
  const two = await start();
  const first = await two.receive('2026-08-05');
  await two.sendBack(first, '2026-08-08');
  await two.bill('2026-08-10', 3);
  await two.bill('2026-08-12', 1);
  t.deepEqual(await two.asked(), [], 'two bills have the same line');
  await closeAll();

  // The receipt has a bill of its own, that names no line of the order.
  const own = await start('tt133', 'FIFO', 8);
  const receipt = await own.receive('2026-08-05', 4);
  await own.sendBack(receipt, '2026-08-08');
  const { c } = own;
  await c.post(
    PI,
    {
      ...{ party: 'NCC', date: new Date('2026-08-09T00:00:00') },
      ...{ account: c.acc('331'), backReference: receipt },
    },
    [
      {
        ...{ item: own.item, quantity: 2, rate: 100000 },
        ...{ account: c.acc('3389'), tax: VAT },
      },
    ]
  );
  await later();
  await own.bill('2026-08-10', 4);
  t.deepEqual(await own.asked(), [], 'the receipt has a bill of its own');
  await closeAll();
  t.end();
});

test('issue 486: the bill from the order asks whether they are on it', async (t) => {
  const o = await start();
  const receipt = await o.receive('2026-08-05');
  const back = await o.sendBack(receipt, '2026-08-08');
  const kept = await o.draftBill('2026-08-10', 2);
  t.notOk(kept.goodsBack, 'a bill for what was kept asks nothing');
  await (await o.c.fyo.doc.getDoc(PI, kept.draft.name)).delete();

  const all = await o.draftBill('2026-08-10');
  t.equal(all.lines[0].quantity, 4, 'its quantity is the order’s');
  const said = all.goodsBack;
  t.equal(
    said?.above.en,
    `2 of ${o.item} went back to the supplier before this bill. Pacioli can't tell whether they are on it.`,
    'above the decision'
  );
  t.ok(
    said?.words.en.includes(`Went back from ${receipt}: 2 × ${o.item}`),
    'what went back'
  );
  for (const [of, wanted] of [
    ['only what was kept', 'Have your agent change the draft to match'],
    ['all, with a credit', 'record only the missing part once as a debit note'],
    ['new ones', "Don't enter a debit note for those units."],
  ])
    t.ok(said?.words.en.includes(wanted), `the invoice has ${of}`);
  t.notOk(said?.words.en.includes('two bills'), 'and never a second bill');
  t.deepEqual(
    said?.returns.map((r: Any) => r.name),
    [back],
    'the goods return'
  );

  const bill = await o.post(PI, all.draft.name);
  const posted = String((await o.noteOn(bill))?.words?.en);
  t.ok(
    posted.includes(`before ${bill}`) &&
      posted.includes('just to clear the warning'),
    'posted, it says what to check'
  );
  t.ok(posted.includes('220,000'), 'and how much that is');
  await o.note(bill, '2026-08-25', 1);
  t.ok(
    (await o.noteOn(bill))?.words?.en.startsWith(`1 of ${o.item} `),
    'one is credited: one is left'
  );
  await o.note(bill, '2026-08-26', 1);
  t.equal(await o.noteOn(bill), null, 'nothing once all are');
  await closeAll();
  t.end();
});

test('issue 486: the bill from the order, new goods, and goods sent back later', async (t) => {
  const o = await start();
  const receipt = await o.receive('2026-08-05');
  await o.sendBack(receipt, '2026-08-08');
  await o.receive('2026-08-09');
  t.notOk((await o.draftBill('2026-08-10')).goodsBack, 'new ones are here');
  await closeAll();

  const two = await start('tt133', 'FIFO', 8);
  const [first] = [await two.receive('2026-08-05', 4)];
  await two.sendBack(first, '2026-08-06', 1);
  await two.bill('2026-08-07', 3);
  await two.receive('2026-08-08', 4);
  t.notOk(
    (await two.draftBill('2026-08-10', 4)).goodsBack,
    'a second bill, for the second receipt'
  );
  await closeAll();

  const rest = await start();
  await rest.sendBack(await rest.receive('2026-08-05'), '2026-08-06');
  await rest.bill('2026-08-07', 2);
  t.ok(
    (await rest.draftBill('2026-08-10')).goodsBack?.words.en.startsWith('2 of'),
    'the kept ones have their bill: this one is for those that went back'
  );
  await closeAll();

  const more = await start('tt133', 'FIFO', 10);
  await more.sendBack(await more.receive('2026-08-05', 4), '2026-08-06');
  const ten = await more.bill('2026-08-10');
  t.ok((await more.noteOn(ten))?.words?.en.startsWith('2 of'), '10 billed');
  await more.note(ten, '2026-08-11');
  t.equal(await more.noteOn(ten), null, 'credited; the other 6 are to come');
  await closeAll();

  const last = await start();
  const came = await last.receive('2026-08-05');
  const draft = await last.c.write('draft_stock_return', {
    against: { schemaName: P, name: came },
    lines: [{ item: last.item, quantity: 2 }],
    date: '2026-08-20',
  });
  const bill = await last.bill('2026-08-10');
  await last.post(P, draft.name);
  t.equal(await last.noteOn(bill), null, 'they went back after the bill');
  t.equal((await last.asked()).length, 1, 'Month end asks for their note');
  await closeAll();
  t.end();
});
