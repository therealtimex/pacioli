/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 476: Month end's list of wrong amounts tells what is wrong, also when the
 * supplier replaced goods and nothing is. Issue 379: where they came by the same
 * order the documents show it, and it names nothing; else it waits for the debit
 * note. Where an entry was made for them, the list asks before its amounts. 6 came by the order, billed from their receipt on 20
 * August; 2 went back on 12 August, entered after the bill. Synthetic.
 */
import test from 'tape';
import { maybeReplaced } from 'models/inventory/replacedGoods';
import { wrongAmountList } from '../wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const END = '2026-08-31';

/** The goods returns that Month end asks a debit note for, with the amount. */
const owedNotes = async (c: Any): Promise<[string, string][]> =>
  (
    (
      await c.read('get_period_close_check', {
        ...{ fromDate: '2026-08-01', toDate: END },
      })
    ).backsWithoutNote?.documents ?? []
  ).map((x: Any) => [x.name, x.owed]);

async function books(method: string, kind: string, discount = 0, ordered = 6) {
  const c: Any = await goods(method as Any, kind as Any);
  const { fyo } = c;
  const receiveOwn = c.receive;
  const post = async (schema: string, name: string) => {
    await (await fyo.doc.getDoc(schema, name)).submit();
    return name;
  };
  const item: string = await c.item();
  const { name: order } = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-08-01',
    items: [{ item, quantity: ordered, rate: '100000', tax: VAT }],
  });
  await c.write('confirm_order', { order });
  const { orderItem } = (await c.read('get_order', { order })).order.lines[0];
  const receive = async (quantity: number, date: string) => {
    const { draft } = await c.write('draft_receipt_from_order', {
      order,
      date,
      lines: [{ orderItem, quantity }],
      location: c.location,
    });
    return post('PurchaseReceipt', draft.name);
  };
  const first = await receive(6, '2026-08-02');
  const draftOf = async (receipt: string, date = '2026-08-20') =>
    (
      await c.write('draft_invoice_from_receipt', {
        receipt,
        date,
      })
    ).name as string;
  const draft = await draftOf(first);
  if (discount) {
    const doc = await fyo.doc.getDoc('PurchaseInvoice', draft);
    await doc.set('discountPercent', discount);
    await doc.sync();
  }
  await post('PurchaseInvoice', draft);
  const back = await (
    await fyo.doc.getDoc('PurchaseReceipt', first)
  ).getReturnDoc();
  await back.items[0].set('quantity', -2);
  await back.set('date', day('2026-08-12'));
  await back.sync();
  await back.submit();
  const list = async () => (await wrongAmountList(fyo, END))?.lines ?? [];
  const has = async () => {
    const b = await c.balances('3389', '1561');
    return [Math.round(b['3389']), Math.round(b['1561'])];
  };
  const bill = async (receipt: string, date: string) =>
    post('PurchaseInvoice', await draftOf(receipt, date));
  const note = async (date: string) =>
    c.noteOf(await fyo.doc.getDoc('PurchaseInvoice', draft), date, {
      [item]: 2,
    });
  const enter = async (amount: number, referenceNumber = first) => {
    const d = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day('2026-08-31'),
      referenceNumber,
    });
    await d.append('accounts', {
      account: c.acc('3389'),
      debit: fyo.pesa(Math.max(amount, 0)),
      credit: fyo.pesa(Math.max(-amount, 0)),
    });
    await d.append('accounts', {
      account: c.acc('632'),
      debit: fyo.pesa(Math.max(-amount, 0)),
      credit: fyo.pesa(Math.max(amount, 0)),
    });
    await d.sync();
    await d.submit();
  };
  return {
    ...c,
    item,
    first,
    draft,
    back: back.name as string,
    receive,
    receiveOwn,
    bill,
    note,
    enter,
    list,
    has,
    owed: () => owedNotes(c),
  };
}

const ASKED = 'Did the supplier replace any of the returned goods';

const all: [string, string, number, number][] = [
  // What 6 are worth: as billed.
  ['household', 'MovingAverage', 0, 660000],
  ['household', 'FIFO', 0, 660000],
  ['tt133', 'MovingAverage', 10, 540000],
  ['tt133', 'FIFO', 10, 540000],
];
for (const [kind, method, discount, worth] of all)
  test(`${kind}, ${method}: new goods on the same order and bill`, async (t) => {
    const c = await books(method, kind, discount);
    const [before] = await c.list();
    // At average cost the part is on the goods kept until the debit note.
    t.equal(!!before, method === 'FIFO', 'whether it is named before');
    t.notOk(before?.maybeReplaced, 'and nothing is asked');
    await c.receive(2, '2026-08-14');
    t.deepEqual(await c.has(), [0, worth], 'the books are right');
    t.deepEqual(await c.list(), [], 'and nothing is named');
    t.deepEqual(await c.owed(), [], 'nor a debit note asked for');
    await closeAll();
    t.end();
  });

for (const method of ['MovingAverage', 'FIFO'])
  test(`${method}: the rest of the order`, async (t) => {
    const c = await books(method, 'household', 0, 10);
    const rest = await c.receive(4, '2026-08-14');
    const waits = async (what: string) => {
      const [line, ...more] = await c.list();
      t.equal(more.length, 0, `${what}: one line`);
      t.equal(line?.state, 'cantTell', 'it waits for the debit note');
      t.deepEqual(line?.open, [], 'and gives no amount');
      t.deepEqual(await c.owed(), [[c.back, '220000.00']], 'it is asked for');
    };
    await waits('they came');
    await c.bill(rest, '2026-09-05');
    await waits('and are billed');
    await closeAll();
    t.end();
  });

test('a debit note next month says they were credited', async (t) => {
  const c = await books('FIFO', 'household');
  await c.receive(2, '2026-08-14');
  await c.note('2026-09-03');
  // 4 as billed, and 2 without a bill yet, at 100,000.
  t.deepEqual(await c.has(), [-200000, 640000], 'the books are right');
  t.deepEqual(await c.list(), [], 'an entry for August would be wrong');
  await closeAll();
  t.end();
});

test('with a receipt of its own', async (t) => {
  const c = await books('FIFO', 'household');
  await c.receiveOwn(
    [{ item: c.item, quantity: 2, rate: 100000 }],
    '2026-08-14'
  );
  const [line] = await c.list();
  t.equal(line?.state, 'cantTell', 'it can be another purchase: it waits');
  t.deepEqual(line?.open, [], 'without an amount');
  t.deepEqual(await c.owed(), [[c.back, '220000.00']], 'for the debit note');
  await closeAll();
  t.end();
});

for (const [kind, method, discount] of all)
  test(`${kind}, ${method}: an entry made for the false alarm`, async (t) => {
    const c = await books(method, kind, discount);
    const came = await c.receive(2, '2026-08-14');
    // What v0.4.95 asked for: the bill's part of the 2 that went back.
    const amount = 20000 * (discount ? -1 : 1);
    await c.enter(amount);
    t.deepEqual((await c.has())[0], amount, 'it makes 3389 wrong');
    const [line, ...more] = await c.list();
    t.equal(more.length, 0, 'one line');
    t.ok(line?.entries.length, 'the entry is named');
    t.deepEqual(
      line?.maybeReplaced,
      [{ receipt: c.first, returns: [c.back], came: [came] }],
      'it says what went back and what came'
    );
    for (const lang of ['en', 'vi', 'pl'])
      for (const name of [c.first, c.back, came])
        t.ok(line?.words[lang].includes(name), `${lang} names ${name}`);
    const words: string = line?.words.en ?? '';
    t.ok(words.includes(ASKED), 'it asks');
    t.ok(
      words.includes(
        `3389 has 20,000 đồng too much on its ${discount ? 'credit' : 'debit'}`
      ),
      'the entry is what is wrong'
    );
    t.notOk(words.includes('is in the wrong place'), 'and nothing else is');
    t.ok(
      words.includes('check whether the supplier credited'),
      'and says what to check if not'
    );
    t.ok(
      words.includes('ask your accountant to check the entries named here'),
      'it says to check the entry'
    );
    await closeAll();
    t.end();
  });

test('the correction tool drafts nothing for such a bill', async (t) => {
  const c = await books('FIFO', 'tt133', 10);
  await c.receive(2, '2026-08-14');
  try {
    await c.write('draft_receipt_discount_correction', {
      invoice: c.draft,
      date: '2026-08-31',
    });
    t.fail('it drafted one');
  } catch (e) {
    t.match(String((e as Error).message), /nothing to correct/, 'it refuses');
  }
  await closeAll();
  t.end();
});

test('an entry without the number of the receipt is asked about too', async (t) => {
  const c = await books('FIFO', 'household');
  await c.receive(2, '2026-08-14');
  await c.enter(20000, 'PKT1');
  const [line] = await c.list();
  t.equal(line?.entries.length, 0, "it isn't known to be for the receipt");
  t.ok(line?.possible.length, 'it may be');
  t.ok(
    line?.words.en.includes(
      'ask your accountant to check the entries named here'
    ),
    'it says to check the entry'
  );
  await closeAll();
  t.end();
});

/**
 * When it is asked. 6 came on 2 August, billed on the 20th; 2 went back on the
 * 12th, entered after the bill. `came`: how many receipts it names. After
 * f9c38a39's cases.
 */
const cases: [string, number, (x: Any) => Promise<unknown>][] = [
  ['nothing came', 0, async () => undefined],
  ['2 came', 1, (x) => x.get(2, '08-14')],
  ['2 came on the day of the return', 1, (x) => x.get(2, '08-12')],
  ['2 came the day before', 0, (x) => x.get(2, '08-11')],
  ['2 came the next month', 1, (x) => x.get(2, '09-03')],
  ['of another supplier', 0, (x) => x.get(2, '08-14', { party: 'NCC2' })],
  ['another item', 0, (x) => x.get(2, '08-14', { item: x.other })],
  ['a draft', 0, (x) => x.get(2, '08-14', { isDraft: true })],
  [
    'sent back again',
    0,
    async (x) => x.sendBack(await x.get(2, '08-14'), x.item, '2026-08-16', 2),
  ],
  [
    '1 of them sent back again',
    1,
    async (x) => x.sendBack(await x.get(2, '08-14'), x.item, '2026-08-16', 1),
  ],
  ['billed', 0, async (x) => x.bill(await x.get(2, '08-14'), 2, '08-27')],
  [
    '4 came, 2 billed',
    1,
    async (x) => x.bill(await x.get(4, '08-14'), 2, '08-27'),
  ],
  [
    'their bill cancelled',
    1,
    async (x) => (await x.bill(await x.get(2, '08-14'), 2, '08-27')).cancel(),
  ],
  [
    'and a billed purchase later',
    1,
    async (x) => {
      await x.get(2, '08-14');
      await x.bill(await x.get(3, '08-18'), 3, '08-27');
    },
  ],
  [
    'a debit note for 1 of the 2',
    1,
    async (x) => {
      await x.get(2, '08-14');
      await x.note(1, '08-29');
    },
  ],
  [
    'a debit note for both',
    0,
    async (x) => {
      await x.get(2, '08-14');
      await x.note(2, '08-29');
    },
  ],
  [
    'the debit note cancelled',
    1,
    async (x) => {
      await x.get(2, '08-14');
      await (await x.note(2, '08-29')).cancel();
    },
  ],
  [
    '2 more went back after the bill, with a debit note for 2',
    1,
    async (x) => {
      await x.get(2, '08-14');
      await x.back(2, '08-25');
      await x.note(2, '08-26');
    },
  ],
  [
    '2 more went back, and a debit note for 4',
    0,
    async (x) => {
      await x.get(2, '08-14');
      await x.back(2, '08-25');
      await x.note(4, '08-26');
    },
  ],
];

/** The first receipt and its bill; `before` it is billed: `sent` go back. */
async function first(method = 'FIFO', sent = 0) {
  const c: Any = await goods(method as Any, 'household');
  const { fyo } = c;
  // Two documents of one millisecond have no order.
  const next = async (doc: Any) => {
    await new Promise((done) => setTimeout(done, 4));
    return doc;
  };
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC2',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
    })
    .sync();
  const item: string = await c.item();
  const other: string = await c.item();
  const receipt = await next(
    await c.receive([{ item, quantity: 6, rate: 100000 }], '2026-08-02')
  );
  const back = async (quantity: number, date: string) =>
    next(await c.sendBack(receipt, item, `2026-${date}`, quantity));
  if (sent) await back(sent, '08-05');
  const bill = async (of: Any, quantity: number, date: string) =>
    next(await c.billOf(of, `2026-${date}`, { [item]: { quantity } }));
  const its = await bill(receipt, 6 - sent, '08-20');
  const get = async (quantity: number, date: string, more: Any = {}) => {
    const doc = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: more.party ?? 'NCC',
      date: day(`2026-${date}`),
    });
    await doc.append('items', {
      item: more.item ?? item,
      location: c.location,
      quantity,
      rate: 100000,
    });
    await doc.sync();
    if (!more.isDraft) await doc.submit();
    return next(doc);
  };
  const note = async (quantity: number, date: string) =>
    next(await c.noteOf(its, `2026-${date}`, { [item]: quantity }));
  const asked = () => maybeReplaced(fyo, [receipt.name], END);
  return { ...c, item, other, receipt, back, bill, get, note, asked };
}

test('when it is asked', async (t) => {
  for (const [name, came, then] of cases) {
    const x = await first();
    const late = await x.back(2, '08-12');
    await then(x);
    const [one] = await x.asked();
    t.equal(one?.came.length ?? 0, came, name);
    if (one) t.deepEqual(one.returns, [late.name], 'for the late return only');
    await closeAll();
  }
  t.end();
});

test('which returns it is for', async (t) => {
  let x = await first();
  await x.back(2, '08-25');
  await x.get(2, '08-26');
  t.deepEqual(await x.asked(), [], 'dated after the bill: none');
  await closeAll();

  x = await first('FIFO', 2);
  await x.get(2, '08-14');
  t.deepEqual(await x.asked(), [], 'entered before the bill: none');
  const late = await x.back(1, '08-12');
  t.deepEqual((await x.asked())[0]?.returns, [late.name], 'the late one');
  await x.note(1, '08-29');
  t.deepEqual(await x.asked(), [], 'its debit note is enough');
  await closeAll();

  x = await first();
  await x.back(2, '08-12');
  await x.get(2, '08-14');
  t.deepEqual(
    await maybeReplaced(x.fyo, [x.receipt.name], '2026-08-11'),
    [],
    'not before the day it went back'
  );
  await closeAll();
  t.end();
});

for (const method of ['MovingAverage', 'FIFO'])
  test(`${method}: more went back, with a debit note of its own`, async (t) => {
    const x = await first(method);
    await x.back(2, '08-12');
    await x.get(2, '08-14');
    await x.back(2, '08-25');
    await x.note(2, '08-26');
    const lines = (await wrongAmountList(x.fyo, END))?.lines ?? [];
    // 6 billed, 2 credited, 4 here: right, if the 2 that came replaced some.
    t.deepEqual(lines, [], 'no amount is called wrong');
    t.deepEqual(
      (await owedNotes(x)).map(([, amount]) => amount),
      ['220000.00'],
      'a debit note for the other 2 is asked for'
    );
    await closeAll();
    t.end();
  });

test("where Pacioli can't check, it gives no amounts and doesn't ask", async (t) => {
  const x = await first();
  await x.back(2, '08-12');
  await x.bill(await x.get(4, '08-14'), 2, '08-27');
  t.equal((await x.asked()).length, 1, 'the documents would have it asked');
  const lines = (await wrongAmountList(x.fyo, END))?.lines ?? [];
  t.deepEqual(
    lines.map((l) => [l.state, l.open.length, !!l.maybeReplaced]),
    [['cantTell', 0, false]],
    'one line, without a question'
  );
  await closeAll();
  t.end();
});
