/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Cancelling a goods receipt with bills was refused three times, one after
 * the other. Now the first refusal has all that goes before it, in an order
 * that works; each list here is followed to its end, with an approval for
 * each step. Where cancelling isn't the way it says why. Made-up shops.
 */
import { setPeriodLock } from 'models/closing/periodLock';
import type { PostingGate } from 'models/posting/gate';
import test from 'tape';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import { setVatFiled } from '../vat/setVatFiled';
import { knexOf } from './dbFailures';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { wholeBill } from 'tests/wholeBill';
import { day, goods, METHODS, VAT } from './vatGoods287';

const [RECEIPT, BILL] = ['PurchaseReceipt', 'PurchaseInvoice'];
const PRICE =
  "Is it only the price? Then don't cancel sold goods for it: ask the accountant. ";
const FIRST = 'Ask the Human before you ask for any cancel. ';
const ASK = 'Cancel nothing, and ask the accountant.';
const FILED =
  'Is one of the bills or debit notes named here on a VAT return, or another ' +
  'tax return, that is filed already? Then cancel nothing before the ' +
  'accountant has agreed. ';

/** Every table's rows, as they are in the file. */
async function everyRow(fyo: Any) {
  const db = await knexOf(fyo);
  const tables = await db('sqlite_master').where({ type: 'table' });
  const out: Record<string, string> = {};
  for (const { name } of tables)
    out[name] = JSON.stringify(await db(name).select());
  return out;
}

async function shop(
  method: typeof METHODS[number] = 'FIFO',
  kind: 'tt133' | 'household' = 'tt133'
) {
  let asks = false;
  // The books are made without approvals; from then on each act needs one.
  const gate: PostingGate = {
    id: approvalsPostingGate.id,
    check: (request, fyo) =>
      asks
        ? approvalsPostingGate.check(request, fyo)
        : Promise.resolve({ allow: true, ref: 'made up' }),
  };
  const g: Any = await goods(method, kind, gate);
  const { fyo } = g;
  const item = await g.item();
  const received = (quantity: number, date: string) =>
    g.receive([{ item, quantity, rate: 100000 }], date);
  const billed = (receipt: Any, date: string, line: Any = {}) =>
    g.billOf(receipt, date, { [item]: line });
  /** A debit note of `quantity`, and the goods for it. */
  const note = async (bill: Any, date: string, quantity: number, line = 1) => {
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: BILL, invoice: bill.name, date },
      returnReason: 'made up',
      lines: [{ line, item, quantity: String(quantity) }],
    });
    await (await fyo.doc.getDoc(BILL, name)).submit();
    return name as string;
  };
  const goodsFor = async (name: string, date: string) => {
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: BILL, note: name, date },
    });
    await (await fyo.doc.getDoc(RECEIPT, drafts[0].name)).submit();
    return drafts[0].name as string;
  };
  const ask = (schemaName: string, name: string) =>
    g.write('request_approval', { schemaName, name, action: 'cancel' });
  const decide = (id: string, decision: 'approve' | 'reject') =>
    decideApproval(
      fyo,
      id,
      {
        ...{ decision, approverId: 'Owner', approverKind: 'human' },
        reason: 'made up',
      } as Any,
      TOKEN
    );
  const cancel = async (schemaName: string, name: string) => {
    const { approval } = await ask(schemaName, name);
    await decide(approval.id, 'approve');
    await g.write('cancel_document', { schemaName, name });
  };
  const refusal = async (name: string): Promise<Any> => {
    asks = true;
    try {
      await ask(RECEIPT, name);
    } catch (e) {
      return e;
    }
    return { message: 'not refused' };
  };
  /** What it says after what the bills are, and the list as names. */
  const says = async (name: string) => {
    const e = await refusal(name);
    const [, words = ''] = String(e.message).split(
      e.details?.cancelFirst || e.details?.inTheWay
        ? 'No approval was requested. '
        : 'billing goods sent back. '
    );
    const first = e.details?.cancelFirst as Any[] | undefined;
    const end = ' No approval was requested.';
    return {
      words: words.replace(end, ''),
      list: first?.map((s) => s.name as string),
    };
  };
  const follow = async (name: string) => {
    const { cancelFirst } = (await refusal(name)).details;
    for (const s of cancelFirst) await cancel(s.schemaName, s.name);
    await cancel(RECEIPT, name);
    return (await fyo.doc.getDoc(RECEIPT, name, { skipDocumentCache: true }))
      .cancelled as boolean;
  };
  const without = (of: () => Promise<Any>) => {
    const was = asks;
    asks = false;
    return of().finally(() => (asks = was));
  };
  return {
    ...{ g, fyo, item, received, billed, note, goodsFor, ask, decide },
    ...{ refusal, says, follow, without },
  };
}

test('one bill, nothing sold', async (t) => {
  const s = await shop();
  const r = await s.received(10, '2026-11-02');
  const bill = await s.billed(r, '2026-11-03');
  const before = await everyRow(s.fyo);
  const e = await s.refusal(r.name);
  t.equal(e.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(
    e.message,
    `name: cancelling PurchaseReceipt ${r.name} would be refused. ` +
      `PurchaseReceipt ${r.name} has a posted bill made from it ` +
      `(${bill.name}); cancelling it would leave that bill billing goods ` +
      `sent back. No approval was requested. ${FIRST}${FILED}Otherwise, ` +
      `first cancel PurchaseInvoice ${bill.name} (2026-11-03). Then cancel ` +
      `this one. Ask for each cancel once the one before it is cancelled: ` +
      `each needs its own approval. Then enter this one as it should be, if ` +
      `the goods did come, and after it the bill, if it still holds: each ` +
      `with its own date, the bill with the supplier's same number.`
  );
  t.deepEqual(e.details.cancelFirst, [
    ...[{ schemaName: BILL, name: bill.name, date: '2026-11-03' }].map((d) => ({
      ...d,
      isReturn: false,
    })),
  ]);
  const after = await everyRow(s.fyo);
  t.deepEqual(
    Object.keys(after).filter((table) => after[table] !== before[table]),
    ['AgentToolCall'],
    'only asked: that is on record, and no other row changed'
  );
  t.ok(await s.follow(r.name), 'to its end');
  t.end();
});

for (const method of METHODS)
  test(`sold, and a debit note with its goods: ${method}`, async (t) => {
    const s = await shop(method);
    const r = await s.received(10, '2026-11-02');
    const bill = await s.billed(r, '2026-11-03');
    const sold = await s.g.ship(s.item, '2026-11-05', 4);
    const note = await s.note(bill, '2026-11-06', 2);
    const back = await s.goodsFor(note, '2026-11-07');
    const { words, list } = await s.says(r.name);
    t.deepEqual(
      [...list!].sort(),
      [sold.name, note, back, bill.name].sort(),
      'all of it at once'
    );
    const at = (name: string) => list!.indexOf(name);
    t.ok(at(back) < at(note) && at(note) < at(bill.name), 'the note first');
    t.ok(words.includes(`${note} (2026-11-06, a debit note)`), 'says which');
    const { inTheWay } = (await s.refusal(r.name)).details;
    t.deepEqual(
      inTheWay.map((d: Any) => [d.name, d.status]),
      list!.map((name) => [name, 'posted']),
      'the approval’s page names the same, in the same order'
    );
    t.ok(words.includes(`${back} (2026-11-07, a goods return)`), 'and which');
    t.ok(
      words.startsWith(`${FIRST}${PRICE}${FILED}Otherwise, first cancel these`),
      'what decides comes before the list'
    );
    t.ok(
      words.endsWith(
        ' Then enter this one as it should be, if the goods did come, and ' +
          'after it what still holds of the others, the earliest first: each ' +
          "with its own date, the bills with the supplier's same number."
      ),
      'and then'
    );
    t.ok(await s.follow(r.name), 'to its end');
    t.end();
  });

for (const [method, order] of METHODS.flatMap((m) =>
  [
    [0, 1],
    [1, 0],
  ].map((o) => [m, o] as const)
))
  test(`goods returns that counted on each other: ${method}, ${order.join()}`, async (t) => {
    const s = await shop(method);
    const { g, item } = s;
    const lines = (rates: number[]) =>
      rates.map((rate) => ({ item, quantity: 5, rate }));
    const r = await g.receive(lines([100000, 120000]), '2026-11-01');
    const bill = await g.post(
      BILL,
      {
        ...{ party: 'NCC', date: day('2026-11-02'), account: g.acc('331') },
        backReference: r.name,
      },
      lines([110000, 130000]).map((l) => ({
        ...{ ...l, tax: VAT, account: g.acc('3389') },
      }))
    );
    const backs: string[] = [];
    const notes = [
      await s.note(bill, '2026-11-03', 1, 1),
      await s.note(bill, '2026-11-04', 1, 2),
    ];
    for (const [i, name] of order.entries())
      backs.push(await s.goodsFor(notes[name], `2026-11-0${i + 5}`));
    const list = (await s.says(r.name)).list ?? [];
    const [first, second] = backs.map((name) => list.indexOf(name));
    t.ok(first > second && second >= 0, 'the later one goes first');
    t.ok(await s.follow(r.name), 'to its end');
    t.end();
  });

// The second one posted an entry of its own, which counted on the first.
test('a goods return with an entry of its own, at average cost', async (t) => {
  const s = await shop('MovingAverage', 'household');
  const { g, item } = s;
  const r = await s.received(6, '2026-11-01');
  const bill = await g.post(
    BILL,
    {
      ...{ party: 'NCC', date: day('2026-11-02'), account: g.acc('331') },
      backReference: r.name,
    },
    [
      {
        ...{ item, account: g.acc('3389'), rate: 100000 },
        ...{ tax: VAT, quantity: 3 },
      },
    ]
  );
  const sale = await g.ship(item, '2026-11-03', 5);
  const brought = await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-11-04'), returnAgainst: sale.name },
    [{ item, location: g.location, quantity: -1, rate: 150000 }]
  );
  const notes = [
    await s.note(bill, '2026-11-05', 1),
    await s.note(bill, '2026-11-06', 1),
  ];
  // The goods for the later note went back first.
  const backs = [
    await s.goodsFor(notes[1], '2026-11-07'),
    await s.goodsFor(notes[0], '2026-11-08'),
  ];
  const list = (await s.says(r.name)).list ?? [];
  const [first, second] = backs.map((name) => list.indexOf(name));
  t.ok(first > second && second >= 0, 'the later one goes first');
  const sold = [brought.name, sale.name].map((name) => list.indexOf(name));
  t.ok(sold[1] > sold[0] && sold[0] >= 0, 'the customer’s return, the sale');
  t.ok(await s.follow(r.name), 'to its end');
  t.end();
});

test('a bill that keeps a sale in place, and could go itself', async (t) => {
  const s = await shop();
  const first = await s.received(4, '2026-11-01');
  const r = await s.received(7, '2026-11-02');
  const bill = await s.billed(r, '2026-11-03');
  await s.g.ship(s.item, '2026-11-05', 9);
  const other = await s.billed(first, '2026-11-06', {
    itemDiscountPercent: 10,
  });
  const note = await s.note(other, '2026-11-07', 1);
  const { list, words } = await s.says(r.name);
  t.ok(list, 'a list');
  t.ok(
    words.includes(` ${String(other.name)} has a discount before tax. Pacioli`),
    'and what can’t be entered again'
  );
  const stop = 'If no workable method has been agreed, cancel nothing.';
  t.equal(words.split(stop).length, 2, 'when to stop, once');
  t.ok(
    words.indexOf(stop) < words.indexOf('first cancel'),
    'before the first step'
  );
  for (const name of [bill.name, other.name, note])
    t.ok(list?.includes(name), `with ${String(name)}`);
  t.ok(await s.follow(r.name), 'to its end');
  t.end();
});

// Issue 253: a discount on the whole bill can be entered again.
test('a bill with a discount on the whole of it isn’t named for it', async (t) => {
  const s = await shop();
  const first = await s.received(4, '2026-11-01');
  const r = await s.received(7, '2026-11-02');
  await s.billed(r, '2026-11-03');
  await s.g.ship(s.item, '2026-11-05', 9);
  const other: Any = await wholeBill(
    s.g.fyo,
    first.name as string,
    day('2026-11-06')
  );
  for (const l of other.items) await l.setMultiple({ tax: VAT });
  await other.set('discountPercent', 10);
  await other.sync();
  await other.submit();
  t.ok(other.getTotalDiscount().float > 0, 'it has one');
  const { list, words } = await s.says(r.name);
  t.ok(list?.includes(other.name as string), 'it goes first');
  t.notOk(words.includes('discount before tax'), 'and can be made again');
  t.notOk(words.includes('no workable method'), 'so no reason to stop');
  t.ok(await s.follow(r.name), 'to its end');
  t.end();
});

test('a bill that keeps a sale in place, and has goods sent back', async (t) => {
  const s = await shop();
  const { g, item } = s;
  const more = await g.item();
  const first = await g.receive(
    [item, more].map((it) => ({ item: it, quantity: 4, rate: 100000 })),
    '2026-11-01'
  );
  const r = await s.received(7, '2026-11-02');
  await s.billed(r, '2026-11-03');
  await g.ship(item, '2026-11-05', 9);
  const discount = { itemDiscountPercent: 10 };
  const other = await g.billOf(first, '2026-11-06', {
    ...{ [item]: discount, [more]: discount },
  });
  const { name: note } = await g.noteOf(other, '2026-11-07', { [more]: 1 });
  const back = await s.goodsFor(note, '2026-11-08');
  const list = (await s.says(r.name)).list ?? [];
  const at = [back, note, other.name].map((name) => list.indexOf(name));
  t.ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], 'what stands on it first');
  t.ok(await s.follow(r.name), 'to its end');
  t.end();
});

// None is left, and the bill's VAT went out with the sale: its goods came back.
for (const method of METHODS)
  test(`sold and brought back, VAT in the cost: ${method}`, async (t) => {
    const s = await shop(method, 'household');
    const { g, item } = s;
    const r = await s.received(5, '2026-11-01');
    const bill = await s.billed(r, '2026-11-02');
    const sale = await g.ship(item, '2026-11-03', 5);
    const brought: Any[] = [];
    for (const date of ['2026-11-04', '2026-11-05'])
      brought.push(
        await g.post(
          'Shipment',
          { party: 'KH', date: day(date), returnAgainst: sale.name },
          [{ item, location: g.location, quantity: -1, rate: 150000 }]
        )
      );
    await s.goodsFor(await s.note(bill, '2026-11-06', 2), '2026-11-07');
    const { list, words } = await s.says(r.name);
    t.ok(list, words);
    for (const d of [...brought, sale])
      t.ok(list?.includes(d.name), `with ${String(d.name)}`);
    t.ok(await s.follow(r.name), 'to its end');
    t.end();
  });

test('where cancelling isn’t the way', async (t) => {
  const s = await shop();
  const r = await s.received(10, '2026-11-02');
  const bill = await s.billed(r, '2026-11-03');
  const own = `PurchaseInvoice ${bill.name} (2026-11-03)`;
  const lock = (lockDate: string | null) =>
    setPeriodLock(s.fyo, {
      ...{ lockDate, reopen: !lockDate, reason: 'made up here' },
      ...{ approverId: 'Owner', approverKind: 'human' },
    } as Any);
  await lock('2026-11-02');
  const closed = await s.refusal(r.name);
  t.equal(closed.code, 'PERIOD_LOCKED', `its own day: ${closed.message}`);
  t.notOk(closed.details.cancelFirst, 'no list');
  await lock(null);

  const { approval } = await s.ask(BILL, bill.name);
  await s.decide(approval.id, 'reject');
  const rejected = await s.says(r.name);
  t.equal(
    rejected.words,
    `The cancel of ${own} was asked for before, and rejected. Cancel ` +
      'nothing, and ask who decides whether all of it should go.',
    'somebody said no'
  );
  t.notOk(rejected.list, 'no list');

  const draft = await s.without(async () => {
    const doc = s.fyo.doc.getNewDoc(RECEIPT, {
      ...{ party: 'NCC', returnAgainst: r.name },
      date: new Date('2026-11-08T00:00:00'),
    });
    const { location } = s.g;
    await doc.append('items', {
      ...{ item: s.item, location, quantity: -1, rate: s.fyo.pesa(100000) },
    });
    return doc.sync();
  });
  const inTheWay = await s.says(r.name);
  t.equal(
    inTheWay.words,
    `Ask the Human whether the draft PurchaseReceipt ${draft.name} can be ` +
      'discarded; if it is needed, it can be drafted again afterwards. While ' +
      'it is there, not all that stands on this can be cancelled. Once it is ' +
      'gone, ask for this cancel again; it says then what comes next.',
    'a draft'
  );
  t.notOk(inTheWay.list, 'no list');
  await draft.delete();

  const paid = await s.without(async () => {
    const { payment } = await s.g.write('create_draft_payment', {
      ...{ invoiceType: BILL, invoice: bill.name, date: '2026-11-09' },
      amount: '1100000',
      ...{ cashAccount: s.g.acc('1111'), paymentMethod: 'Cash' },
    });
    await (await s.fyo.doc.getDoc('Payment', payment.name)).submit();
    return payment.name as string;
  });
  const settled = await s.says(r.name);
  t.equal(
    settled.words,
    `${own} is paid (${paid}). Cancel nothing yet, and ask the accountant ` +
      'whether it is worth it: the payment would have to be cancelled first, ' +
      'and entered again afterwards.',
    'paid'
  );
  t.notOk(settled.list, 'no list');
  t.end();
});

test('ten, and one more; from six on, another way', async (t) => {
  const s = await shop();
  const r = await s.received(60, '2026-11-02');
  await s.billed(r, '2026-11-03');
  const sold = () => s.without(() => s.g.ship(s.item, '2026-11-05', 1));
  const other = 'If that is too many to do again, ask your accountant first';
  for (let i = 0; i < 4; i++) await sold();
  const five = await s.says(r.name);
  t.deepEqual([five.list?.length, five.words.includes(other)], [5, false]);
  await sold();
  const six = await s.says(r.name);
  t.deepEqual([six.list?.length, six.words.includes(other)], [6, true]);
  for (let i = 0; i < 4; i++) await sold();
  t.equal((await s.says(r.name)).list?.length, 10, 'ten: a list');
  await sold();
  const { words, list } = await s.says(r.name);
  t.equal(
    words,
    `Too many documents would have to be cancelled and entered again. ${ASK}`
  );
  t.notOk(list, 'no list');
  t.end();
});

test('sold with an invoice, and no other goods: no list', async (t) => {
  const s = await shop();
  const r = await s.received(5, '2026-11-01');
  await s.billed(r, '2026-11-02');
  const sale = await s.g.ship(s.item, '2026-11-03', 5);
  const { name } = await s.g.write('draft_invoice_from_shipment', {
    ...{ shipment: sale.name, date: '2026-11-04' },
  });
  await (await s.fyo.doc.getDoc('SalesInvoice', name)).submit();
  const { list, words } = await s.says(r.name);
  t.equal(list, undefined);
  t.equal(
    words,
    `Pacioli found no cancels that put this right: SalesInvoice ${String(
      name
    )} ` +
      `(2026-11-04) stands in the way, and your customer may have it already. ${ASK}`
  );
  t.end();
});

test('a sale that is invoiced keeps the old cost', async (t) => {
  const s = await shop('MovingAverage');
  await s.received(10, '2026-11-01');
  const r = await s.received(10, '2026-11-02');
  const bill = await s.billed(r, '2026-11-03');
  const sold = await s.g.ship(s.item, '2026-11-05', 4);
  const { name } = await s.g.write('draft_invoice_from_shipment', {
    shipment: sold.name,
  });
  await (await s.fyo.doc.getDoc('SalesInvoice', name)).submit();
  const { words, list } = await s.says(r.name);
  t.deepEqual(list, [bill.name], 'only the bill');
  t.ok(
    words.includes(
      ` 1 later document keeps its cost in any case: Shipment ${sold.name} was ` +
        `invoiced (${String(name)}).`
    ),
    words
  );
  t.ok(
    words.startsWith(`${FIRST}${PRICE}`),
    'so cancelling is no help for a price'
  );
  t.ok(await s.follow(r.name), 'to its end');
  t.end();
});

test('a bill of a month whose VAT return is filed', async (t) => {
  const s = await shop();
  const r = await s.received(10, '2026-10-30');
  const bill = await s.billed(r, '2026-11-03');
  const file = (period: string, filedOn: string, credit = '0') => {
    const figures = { '40': '0', '43': credit };
    return setVatFiled(
      s.fyo,
      { ...{ period, kind: 'first', filedOn }, figures, shown: figures } as Any,
      { approverId: 'Owner', approverKind: 'human', reason: 'made up' }
    );
  };
  await file('2026-10', '2026-11-18');
  t.ok((await s.says(r.name)).list, 'the receipt’s own month: a list');
  await file('2026-11', '2026-12-18', '100000');
  const { words, list } = await s.says(r.name);
  t.equal(
    words,
    `Pacioli found no cancels that put this right: PurchaseInvoice ${bill.name} ` +
      '(2026-11-03) is dated in 2026-11, and the VAT return for that is ' +
      `recorded as filed. ${ASK}`
  );
  t.notOk(list, 'no list');
  t.end();
});

test('asked before the bill was there; and without a bill', async (t) => {
  const s = await shop();
  const r = await s.received(10, '2026-11-02');
  t.equal((await s.refusal(r.name)).message, 'not refused', 'no bill');
  const { approvals } = await s.g.read('list_approvals', {});
  const bill = await s.without(() => s.billed(r, '2026-11-03'));
  try {
    await s.decide(approvals[0].id, 'approve');
    t.fail('approved');
  } catch (e) {
    const words = String((e as Error).message);
    t.ok(words.includes(`first cancel PurchaseInvoice ${bill.name} (`), words);
    t.ok(words.includes('approve this same request'), 'and then this one');
  }
  t.end();
});

test('an error of its own: refused all the same, with no list', async (t) => {
  const s = await shop();
  const r = await s.received(10, '2026-11-02');
  const bill = await s.billed(r, '2026-11-03');
  const { getDoc } = s.fyo.doc;
  s.fyo.doc.getDoc = (schemaName: string, name: string, options: Any) =>
    schemaName === BILL
      ? Promise.reject(new Error('made up'))
      : getDoc.call(s.fyo.doc, schemaName, name, options);
  const { words, list } = await s.says(r.name);
  s.fyo.doc.getDoc = getDoc;
  t.equal(
    words,
    "Pacioli couldn't work out what has to be cancelled first (made up). " + ASK
  );
  t.notOk(list, 'no list');
  t.deepEqual((await s.says(r.name)).list, [bill.name], 'and without it');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
