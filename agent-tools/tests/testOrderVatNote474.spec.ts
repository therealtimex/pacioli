/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 474: what is said of a goods receipt made from an order whose bill was
 * made from it too, in a household, whose VAT is part of the cost. Each advice
 * is followed to its end with the tools it names: nothing stays on 3389.
 * Made up; the amounts are đồng.
 */
import { leftAtOtherPrice, vatLeftByOrders } from 'models/inventory/otherPrice';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import test from 'tape';
import { decideApproval } from '../approvals';
import { orderVatLeft } from '../orderVatNote';
import { approvalsPostingGate } from '../postingGate';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';

async function company() {
  const c = (await goods(
    'MovingAverage',
    'household' as Any,
    approvalsPostingGate
  )) as Any;
  const { write, read } = c;
  /** As an agent does it, with the owner's approval. */
  const post = async (schemaName: string, name: string, action = 'submit') => {
    const { approval } = await write('request_approval', {
      ...{ schemaName, name, action },
    });
    await decideApproval(
      c.fyo,
      approval.id,
      {
        ...{ decision: 'approve', approverId: 'Chủ', approverKind: 'human' },
        reason: 'ok',
      },
      TOKEN
    );
    await write(action === 'cancel' ? 'cancel_document' : 'submit_document', {
      ...{ schemaName, name },
    });
  };
  let n = 0;
  const date = () => `2026-08-${String(++n + 1).padStart(2, '0')}`;
  /** Of these items; the last can be a supplier in dollars. */
  const order = async (...its: Any[]) => {
    const items = its.filter((x) => typeof x !== 'string');
    const [party = 'NCC'] = its.filter((x) => typeof x === 'string');
    const { name } = await write('create_draft_purchase_order', {
      ...{ party, date: '2026-08-01' },
      ...(party === 'NCC' ? {} : { exchangeRate: '25000' }),
      items: items.map((l) => ({
        ...{ quantity: 6, rate: '100000', tax: VAT },
        ...l,
      })),
    });
    await write('confirm_order', { order: name });
    const { lines } = (await read('get_order', { order: name })).order;
    return { name, lines: lines.map((l: Any) => l.orderItem) as string[] };
  };
  /** By line of the order; then more of the tool's input. */
  const from = (tool: string, o: Any, its: Any[], more: Any = {}) =>
    write(tool, {
      ...{ order: o.name, date: date(), ...more },
      ...its.find((x) => typeof x === 'object'),
      lines: its.flatMap((quantity, i) =>
        quantity && typeof quantity === 'number'
          ? [{ orderItem: o.lines[i], quantity }]
          : []
      ),
    });
  const drafted = (o: Any, ...its: Any[]) =>
    from('draft_receipt_from_order', o, its, { location: c.location });
  const billed = async (o: Any, ...its: Any[]) =>
    (await from('draft_invoice_from_order', o, its)).draft.name as string;
  const bill = async (o: Any, ...its: Any[]) => {
    const name = await billed(o, ...its);
    await post(PI, name);
    return name;
  };
  const receive = async (o: Any, ...its: Any[]) => {
    const { name } = (await drafted(o, ...its)).draft;
    await post(PR, name);
    return name as string;
  };
  /** By itself, not from an order, at 100,000 each. */
  const receiveGoods = async (item: string, quantity: number) => {
    const doc = c.fyo.doc.getNewDoc(PR, { party: 'NCC', date: day(date()) });
    await doc.append('items', {
      ...{ item, quantity, rate: 100000, location: c.location },
    });
    await doc.sync();
    await post(PR, doc.name);
    return doc.name as string;
  };
  const monthEnd = async () =>
    read('get_period_close_check', {
      ...{ fromDate: '2026-08-01', toDate: '2026-08-31' },
    });
  const open = async () => (await c.balances('3389'))['3389'];
  return {
    ...c,
    post,
    date,
    order,
    drafted,
    billed,
    bill,
    receive,
    receiveGoods,
    monthEnd,
    open,
  };
}
const told = (x: Any) =>
  x.goods.map((g: Any) => [g.units, g.amount && Number(g.amount), g.way]);
const isWhole = (t: test.Test, x: Any) => {
  for (const text of Object.values(x.words) as string[])
    t.notOk(/[{}]|undefined|null/.test(text), 'no word left open');
};

test('the bill first: the goods are received from it', async (t) => {
  const h = await company();
  const o = await h.order({ item: await h.item() });
  const bill = await h.bill(o, 6);
  const made = await h.drafted(o, 6);
  const { name } = made.draft;
  t.deepEqual(told(made.orderVat), [[6, 60000, 'receive']], 'the answer');
  t.equal(made.orderVat.goods[0].bill, bill);
  t.match(made.orderVat.words.en, /60,000 đồng of its VAT would stay/);
  t.match(
    made.orderVat.words.en,
    /Don’t approve this\. .* Reject it\. Then have your agent/
  );
  t.notOk(/no bill has yet/.test(made.orderVat.words.en), 'the bill has all');
  t.match(
    made.orderVat.next,
    /discard_draft .* draft_receipt_from_invoice, with the same date and location\./
  );
  isWhole(t, made.orderVat);
  const { approval } = await h.write('request_approval', {
    ...{ schemaName: PR, name },
  });
  const seen = await h.read('get_approval', { id: approval.id });
  t.deepEqual(
    (seen.approval ?? seen).orderVat?.words,
    made.orderVat.words,
    'its approval'
  );
  await decideApproval(
    h.fyo,
    approval.id,
    {
      ...{ decision: 'reject', approverId: 'Chủ', approverKind: 'human' },
      reason: 'from the bill',
    },
    TOKEN
  );
  await h.write('discard_draft', { schemaName: PR, name });
  const right = await h.write('draft_receipt_from_invoice', {
    ...{ invoice: bill, date: h.date(), location: h.location },
  });
  const its = (right.draft ?? right).name;
  await h.post(PR, its);
  t.equal((await h.monthEnd()).orderVatLeft, undefined, 'Month end');
  t.equal(await h.open(), 0, 'nothing stays');
  await closeAll();
  t.end();
});

test('part of the goods came before: one bill from each', async (t) => {
  const h = await company();
  const o = await h.order({ item: await h.item() });
  const first = await h.receive(o, 3);
  const bill = await h.bill(o, 6);
  const made = await h.drafted(o, 3);
  t.deepEqual(told(made.orderVat), [[3, 30000, 'rebill']]);
  t.match(made.orderVat.words.en, /could bring them in twice/);
  t.notOk(/Don’t approve/.test(made.orderVat.words.en));
  t.match(
    made.orderVat.words.en,
    /Cancel nothing, .* or the bill has a discount\. If a debit note is posted .* cancel nothing and ask your accountant first\. Otherwise approve .* have your agent cancel the bill, .* same date, invoice number and VAT, .* Do not pay again\./,
    'the exception first; the bill keeps its date'
  );
  t.match(
    made.orderVat.next,
    /Wait for confirmation .* If any answer is no or unknown, stop .* Request each cancellation separately, .* Preserve the bill's date .* Never send money again\./,
    'the agent asks before the first act'
  );
  isWhole(t, made.orderVat);
  const second = made.draft.name;
  await h.post(PR, second);
  const { orderVatLeft: left, otherPrices } = await h.monthEnd();
  t.equal(otherPrices, undefined, 'it is said once');
  t.deepEqual([left.count, Number(left.amount)], [1, 60000]);
  t.match(left.summary.en, /^1 goods receipt is without the VAT .*: 60,000/);
  t.deepEqual(left.receipts[0].receipts, [first, second]);
  t.match(left.receipts[0].words.en, new RegExp(`billed by ${bill}\\.`));
  isWhole(t, { words: left.todo });
  isWhole(t, left.receipts[0]);
  await h.post(PI, bill, 'cancel');
  for (const [i, receipt] of [first, second].entries()) {
    const again = await h.write('draft_invoice_from_receipt', {
      ...{ receipt, date: h.date(), lineTaxes: [{ line: 1, tax: VAT }] },
      ...(i ? { partOfInvoice: true } : {}),
    });
    await h.post(PI, (again.draft ?? again).name);
  }
  t.equal((await h.monthEnd()).orderVatLeft, undefined, 'put right');
  t.equal(await h.open(), 0, 'nothing stays');
  await closeAll();
  t.end();
});

test('another of the bill’s goods came before', async (t) => {
  const h = await company();
  const o = await h.order({ item: await h.item() }, { item: await h.item() });
  await h.receive(o, 6, 0);
  await h.bill(o, 6, 6);
  const made = await h.drafted(o, 0, 6);
  t.deepEqual(told(made.orderVat), [[6, 60000, 'rebill']]);
  await closeAll();
  t.end();
});

/** An order of 6 all billed, and `units` received from the bill. */
async function partlyFromBill(units: number, first = 0, ordered = 6) {
  const h = await company();
  const o = await h.order({ item: await h.item(), quantity: ordered });
  const before = first ? await h.receive(o, first) : '';
  const bill = await h.bill(o, 6);
  /** From the bill: what is left of it, or less. */
  const fromBill = async (some?: number) => {
    const { name } = await h.write('draft_receipt_from_invoice', {
      ...{ invoice: bill, date: h.date(), location: h.location },
    });
    if (some) {
      const doc = await h.doc(PR, name);
      await doc.items[0].set('quantity', some);
      await doc.sync();
    }
    await h.post(PR, name);
    return name as string;
  };
  const own = await fromBill(units);
  return { ...h, o, bill, before, own, fromBill };
}

test('part received from the bill: the rest from it too', async (t) => {
  const h = await partlyFromBill(4);
  const made = await h.drafted(h.o, 2);
  t.deepEqual(told(made.orderVat), [[2, 20000, 'receive']]);
  t.match(made.orderVat.words.en, /make a new one from bill/);
  t.notOk(/cancel the bill/.test(made.orderVat.words.en));
  isWhole(t, made.orderVat);
  await h.write('discard_draft', { schemaName: PR, name: made.draft.name });
  const name = await h.fromBill();
  t.equal((await h.doc(PR, name)).items[0].quantity, 2, 'only what is left');
  t.equal(await h.open(), 0, 'nothing stays');
  t.equal((await h.monthEnd()).orderVatLeft, undefined, 'Month end');
  await closeAll();
  t.end();
});

test('posted from the order all the same: Month end names it', async (t) => {
  const h = await partlyFromBill(4);
  const other = await h.receive(h.o, 2);
  t.equal(await h.open(), 20000, 'the VAT of 2 stays');
  const { orderVatLeft: left, otherPrices } = await h.monthEnd();
  t.equal(otherPrices, undefined, 'said once');
  t.deepEqual([left.count, Number(left.amount)], [1, 20000]);
  t.deepEqual(left.receipts[0].receipts, [h.own, other]);
  t.match(
    left.receipts[0].words.en,
    new RegExp(
      `Goods receipt ${h.own} was made from the bill, so don’t cancel the bill\\. .* If unsure or only part matches, cancel nothing and ask your accountant\\. Otherwise have your agent cancel ${other}, .* made from bill ${h.bill}\\. Recreate each`
    )
  );
  t.match(left.todo.en, /If a line below says what to do, do only that\./);
  isWhole(t, left.receipts[0]);
  const no = await h.post(PI, h.bill, 'cancel').catch((e: Any) => e);
  t.ok(no instanceof Error, 'the bill’s cancel is refused');
  // As the line says.
  await h.post(PR, other, 'cancel');
  await h.fromBill();
  t.equal(await h.open(), 0, 'nothing stays');
  t.equal((await h.monthEnd()).orderVatLeft, undefined, 'put right');
  await closeAll();
  t.end();
});

test('goods from the order and from the bill: the accountant', async (t) => {
  const h = await partlyFromBill(2, 2);
  const made = await h.drafted(h.o, 2);
  t.deepEqual(told(made.orderVat), [[2, 20000, 'ask']]);
  t.match(made.orderVat.words.en, /So cancel nothing\. .* ask your accountant/);
  t.match(made.orderVat.next, /Cancel and correct nothing\./);
  t.notOk(/Request each cancellation/.test(made.orderVat.next));
  isWhole(t, made.orderVat);
  await h.post(PR, made.draft.name);
  const [its] = (await h.monthEnd()).orderVatLeft.receipts;
  t.deepEqual([Number(its.amount), await h.open()], [-40000, 40000], 'all');
  t.match(its.words.en, /have your agent cancel \S+, \S+, and record/);
  await closeAll();
  t.end();
});

test('a debit note: the bill can’t be cancelled', async (t) => {
  const h = await company();
  const item = await h.item();
  const o = await h.order({ item });
  const first = await h.receive(o, 2);
  const bill = await h.bill(o, 6);
  const { name: note } = await h.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: bill, date: h.date() },
    ...{ returnReason: 'thừa', lines: [{ item, quantity: 1 }] },
  });
  await h.post(PI, note);
  const made = await h.drafted(o, 3);
  t.deepEqual(told(made.orderVat), [[3, 30000, 'ask']]);
  await h.post(PR, made.draft.name);
  const [its] = (await h.monthEnd()).orderVatLeft.receipts;
  t.deepEqual(its.receipts, [first, made.draft.name]);
  t.match(
    its.words.en,
    new RegExp(`The bill has a debit note \\(${note}\\), .* Cancel nothing`)
  );
  isWhole(t, its);
  await closeAll();
  t.end();
});

test('credited goods lack no receipt: another one stands alone', async (t) => {
  const h = await partlyFromBill(4);
  const { items } = (await h.doc(PI, h.bill)) as Any;
  const { name: note } = await h.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: h.bill, date: h.date() },
    ...{ returnReason: 'thiếu', lines: [{ item: items[0].item, quantity: 2 }] },
  });
  await h.post(PI, note);
  const other = await h.receive(h.o, 2);
  t.equal((await h.monthEnd()).orderVatLeft, undefined, 'nothing is left');
  const { receipts } = await receivedNotBilled(h.fyo, '2026-08-31');
  t.deepEqual(
    receipts.map((r) => [r.receipts, r.open.float]),
    [[[other], 200000]],
    'the new goods wait for their bill by themselves'
  );
  await closeAll();
  t.end();
});

test('goods beyond the bill: only what it left', async (t) => {
  const h = await partlyFromBill(4, 0, 8);
  const other = await h.receive(h.o, 2);
  t.equal(Number((await h.monthEnd()).orderVatLeft.amount), 20000);
  // Two more that no bill has yet.
  await h.receive(h.o, 2);
  const left = (await h.monthEnd()).orderVatLeft;
  t.equal(Number(left?.amount), 20000, 'not theirs');
  t.ok(left?.receipts[0].receipts.includes(other));
  await closeAll();
  t.end();
});

test('a bill with a goods receipt of its own isn’t the one', async (t) => {
  const h = await company();
  const o = await h.order({ item: await h.item() });
  const bill = await h.bill(o, 3);
  const receipt = await h.receive(o, 3);
  const own = await h.write('draft_invoice_from_receipt', {
    ...{ receipt, date: h.date(), lineTaxes: [{ line: 1, tax: VAT }] },
  });
  await h.post(PI, (own.draft ?? own).name);
  const made = await h.drafted(o, 3);
  t.deepEqual(told(made.orderVat), [[3, 30000, 'receive']]);
  t.equal(made.orderVat.goods[0].bill, bill, 'the one without goods');
  await closeAll();
  t.end();
});

test('two bills with other VAT, and units that no bill has', async (t) => {
  const h = await company();
  const o = await h.order({ item: await h.item(), quantity: 9 });
  await h.bill(o, 2);
  const at5 = await h.billed(o, 4);
  const doc = await h.fyo.doc.getDoc(PI, at5);
  await doc.items[0].set('tax', 'VAT-5-IN');
  await doc.sync();
  await h.post(PI, at5);
  const made = await h.drafted(o, 9);
  t.deepEqual(told(made.orderVat), [
    [2, 20000, 'receive'],
    [4, 20000, 'receive'],
  ]);
  t.match(made.orderVat.words.en, /Goods that no bill has yet stay/);
  await closeAll();
  t.end();
});

test('a bill in dollars: no amount on the draft, but in Month end’s list', async (t) => {
  const h = await company();
  await h.fyo.doc
    .getNewDoc('Party', {
      ...{ name: 'Ngoài', role: 'Supplier', currency: 'USD' },
      defaultAccount: h.acc('331'),
    })
    .sync();
  const o = await h.order({ item: await h.item(), rate: '4' }, 'Ngoài');
  const rate = { exchangeRate: '25000' };
  const bill = await h.billed(o, 6, rate);
  await h.post(PI, bill);
  const made = await h.drafted(o, 6, rate);
  t.deepEqual(told(made.orderVat), [[6, null, 'receive']]);
  t.match(made.orderVat.words.en, /Its VAT on them would stay/);
  isWhole(t, made.orderVat);
  await h.post(PR, made.draft.name);
  const p = await h.monthEnd();
  // Issue 434. By hand: 10% of 6 at 4 dollars, at 25,000.
  t.deepEqual(
    p.orderVatLeft?.receipts.map((r: Any) => Number(r.amount)),
    [-60000]
  );
  t.equal(p.orderDiscountLeft, undefined, 'and no discount');
  await closeAll();
  t.end();
});

/**
 * Issue 460: the goods' part put right by a material issue and a material
 * receipt. Read below the tool: in a household an older list of Month end has
 * these goods afterwards. Amounts: null where it can't be told.
 */
async function moved() {
  const h = await company();
  const move = async (item: string, more: number, n = 6) => {
    const worth = await h.worth(item);
    for (const movementType of ['MaterialIssue', 'MaterialReceipt']) {
      const isIn = movementType === 'MaterialReceipt';
      const doc = h.fyo.doc.getNewDoc('StockMovement', {
        ...{ movementType, date: day('2026-08-25') },
      });
      await doc.append('items', {
        ...{ item, quantity: n, rate: isIn ? (worth + more) / n : 1 },
        [isIn ? 'toLocation' : 'fromLocation']: h.location,
        account: h.acc('3389'),
      });
      await doc.sync();
      await h.post('StockMovement', doc.name);
    }
  };
  /** Cost of goods sold against 3389. */
  const entry = async (sum: number, remark: string, date = '2026-08-26') => {
    const doc = h.fyo.doc.getNewDoc('JournalEntry', {
      ...{ date: day(date), entryType: 'Journal Entry' },
      userRemark: remark,
    });
    const [debit, credit, none] = [sum, sum, 0].map((x) => h.fyo.pesa(x));
    await doc.append('accounts', {
      ...{ account: h.acc('632'), debit, credit: none },
    });
    await doc.append('accounts', {
      ...{ account: h.acc('3389'), debit: none, credit },
    });
    await doc.sync();
    await h.post('JournalEntry', doc.name);
  };
  const list = async (of: typeof vatLeftByOrders) =>
    Object.fromEntries(
      ((await of(h.fyo, '2026-08-31'))?.receipts ?? []).map((x) => [
        x.receipt.receipt,
        x.isUnsure ? null : x.amount.float,
      ])
    );
  const words = () =>
    orderVatLeft(h.fyo, '2026-08-31', {
      ...{ limit: 9, isYearEnd: false, isSaid: () => false },
    });
  /** `units` with 10,000 VAT each left, as both are made from the order. */
  const withVat = async (item: string, units = 6) => {
    const o = await h.order({ item, quantity: units });
    await h.bill(o, units);
    return h.receive(o, units) as Promise<string>;
  };
  /** Billed at 10,000 more than they came at: no VAT is left. */
  const atPrice = async (item: string, units = 6) => {
    const r = await h.receiveGoods(item, units);
    const made = await h.write('draft_invoice_from_receipt', {
      ...{ receipt: r, date: h.date() },
    });
    const { name } = made.draft ?? made;
    await h.write('update_draft_invoice', {
      ...{ schemaName: PI, name, party: 'NCC', date: h.date() },
      items: [{ item, quantity: units, rate: '110000', tax: null }],
    });
    await h.post(PI, name);
    return r as string;
  };
  return {
    ...h,
    ...{ move, entry, words, withVat, atPrice },
    vat: () => list(vatLeftByOrders),
    prices: () => list(leftAtOtherPrice),
  };
}

/**
 * Of 10 on an order all come in August, and 5 are billed then, at `rate`; the
 * same of `other` item, at its own price.
 */
async function halfBilled(rate = 100000, other = false) {
  const h = await moved();
  const item = await h.item();
  const its = [item, ...(other ? [await h.item()] : [])];
  const o = await h.order(...its.map((x) => ({ item: x, quantity: 10 })));
  const five = async (date: string, at: number, quantity = 5) => {
    const { draft } = await h.write('draft_invoice_from_order', {
      ...{ order: o.name, date },
      lines: o.lines.map((orderItem: string) => ({ orderItem, quantity })),
    });
    const doc = await h.fyo.doc.getDoc(PI, draft.name);
    await doc.items[0].set('rate', h.fyo.pesa(at));
    await doc.sync();
    await h.post(PI, draft.name);
    return draft.name as string;
  };
  const receipt = await h.receive(o, ...its.map(() => 10));
  const bill = await five('2026-08-20', rate);
  const note = async (quantity: number) => {
    const doc = h.fyo.doc.getNewDoc(PI, {
      ...{ party: 'NCC', date: day('2026-09-05'), account: h.acc('331') },
      ...{ returnAgainst: bill, returnReason: 'Mẫu' },
    });
    await doc.append('items', {
      ...{ item, quantity: -quantity, rate: h.fyo.pesa(rate), tax: VAT },
      account: h.acc('3389'),
    });
    await doc.sync();
    await h.post(PI, doc.name);
    return doc.name as string;
  };
  const both = async () => [await h.vat(), await h.prices()];
  return { ...h, receipt, bill, five, note, both };
}

test('a later bill at another price hides no VAT of the month before', async (t) => {
  for (const at of [100000, 105000]) {
    const h = await halfBilled();
    t.deepEqual(await h.both(), [{ [h.receipt]: -50000 }, {}], 'August');
    await h.five('2026-09-03', at);
    t.deepEqual(
      await h.both(),
      [{ [h.receipt]: -50000 }, {}],
      `after September’s bill at ${at}`
    );
    const [left] = (await h.words())!.receipts;
    t.match(left.words.en, /50,000 .* is left on the account/);
    const page = await h.monthEnd();
    t.equal(page.orderVatLeft?.receipts.length, 1, 'on the page');
    if (at === 100000) continue;
    // Put right as a whole: with September's part.
    await h.entry(127500, `Cả hai ${h.receipt}`, '2026-09-20');
    t.equal(await h.open(), 0, 'nothing stays');
    t.deepEqual(await h.both(), [{}, {}], 'silent');
  }
  // The same with goods that no bill has yet.
  const some = await halfBilled();
  await some.five('2026-09-03', 105000, 3);
  await some.entry(96500, `Cả hai ${some.receipt}`, '2026-09-20');
  t.equal(await some.open(), -200000, 'two are still to be billed');
  t.deepEqual(await some.both(), [{}, {}], 'silent');
  // August's put right, by an entry of August or of September.
  for (const date of ['2026-08-26', '2026-09-02']) {
    const h = await halfBilled();
    await h.entry(50000, `VAT ${h.receipt}`, date);
    t.deepEqual(await h.both(), [{}, {}], `put right on ${date}`);
    await h.five('2026-09-03', 105000);
    t.deepEqual(await h.both(), [{}, {}], 'and it stays silent');
  }
  await closeAll();
  t.end();
});

test('a later debit note: what it can have put right', async (t) => {
  // For the goods at another price: the VAT of the others is left, on the list
  // that it was on.
  const price = await halfBilled(105000, true);
  t.deepEqual(await price.both(), [{}, { [price.receipt]: -127500 }]);
  await price.note(5);
  t.equal(await price.open(), 50000 - 1500000, '15 to be billed, and the VAT');
  t.deepEqual(await price.both(), [{}, { [price.receipt]: -50000 }]);

  // A part, and then another price: it can't be told.
  const part = await halfBilled();
  const note = await part.note(1);
  await part.five('2026-09-06', 105000);
  t.deepEqual(await part.both(), [{ [part.receipt]: null }, {}]);
  const [left] = (await part.words())!.receipts;
  t.match(
    left.words.en,
    new RegExp(`Debit notes for these bills came later: ${note}\\.`)
  );
  t.ok(
    left.documents.some((d: Any) => d.schemaName === PI && d.name === note),
    'and its link'
  );
  isWhole(t, left);

  // The whole bill: what is left is of the later one.
  const all = await halfBilled();
  await all.note(5);
  await all.five('2026-09-06', 105000);
  t.deepEqual(await all.both(), [{}, {}], 'August is put right');
  await closeAll();
  t.end();
});

test('stock movements put the VAT into the goods: silent', async (t) => {
  const h = await moved();
  const item = await h.item();
  const receipt = await h.withVat(item);
  t.deepEqual(await h.vat(), { [receipt]: -60000 }, 'named before');
  await h.move(item, 40000);
  t.deepEqual(await h.vat(), { [receipt]: -20000 }, 'a part: the rest');
  t.match(
    (await h.words())!.receipts[0].words.en,
    /^PREC.* 20,000 .* is left .* after SMOV/
  );
  t.match((await h.words())!.receipts[0].words.en, /Leave the bill in place/);
  isWhole(t, (await h.words())!.receipts[0]);
  await h.move(item, 20000);
  t.equal(await h.open(), 0, 'nothing stays');
  t.deepEqual(await h.vat(), {}, 'put right: silent');
  await closeAll();
  t.end();
});

test('stock movements that can be for either of two: no amount', async (t) => {
  const h = await moved();
  const item = await h.item();
  const [a, b] = [await h.withVat(item), await h.withVat(item)];
  await h.move(item, 60000, 12);
  t.equal(await h.open(), 60000, 'one is still open');
  t.deepEqual(await h.vat(), { [a]: null, [b]: null });
  const left = (await h.words())!;
  t.equal(left.amount, null);
  t.equal(
    left.summary.en,
    '2 goods receipts are without the VAT of their bills.'
  );
  for (const x of left.receipts) {
    t.equal(x.amount, null);
    t.match(x.words.en, /Look at them with your accountant/);
    t.notOk(/A part has been/.test(x.words.en), 'not claimed');
    isWhole(t, x);
  }
  isWhole(t, { words: left.summary });
  t.match(
    left.todo.en,
    /cancel nothing, .* some of this VAT has been put right already, .* Otherwise have your agent cancel the bill, .* same date, .* Do not pay again\./
  );
  isWhole(t, { words: left.todo });
  await closeAll();
  t.end();
});

test('stock movements for one of two lists silence neither', async (t) => {
  const h = await moved();
  const item = await h.item();
  const vat = await h.withVat(item);
  const price = await h.atPrice(item);
  t.deepEqual(await h.vat(), { [vat]: -60000 }, 'its VAT');
  t.deepEqual(await h.prices(), { [price]: -60000 }, 'the other’s price');
  await h.move(item, 60000, 12);
  t.equal(await h.open(), 60000, 'one is still open');
  t.deepEqual(await h.vat(), { [vat]: null });
  t.deepEqual(await h.prices(), { [price]: null });
  await h.move(item, 60000, 12);
  t.equal(await h.open(), 0, 'both are put right');
  t.deepEqual([await h.vat(), await h.prices()], [{}, {}], 'both silent');
  await closeAll();
  t.end();
});

test('a part put right by an entry: don’t cancel the bill', async (t) => {
  const h = await moved();
  const receipt = await h.withVat(await h.item());
  t.notOk(/A part/.test((await h.words())!.receipts[0].words.en), 'not before');
  await h.entry(40000, `VAT ${receipt}`);
  t.deepEqual(await h.vat(), { [receipt]: -20000 });
  const [left] = (await h.words())!.receipts;
  t.match(
    left.words.en,
    /after JV.* A part .* Leave the bill in place\. Ask your accountant/
  );
  isWhole(t, left);
  await closeAll();
  t.end();
});

test('an entry for a bill on one of the lists, or on both', async (t) => {
  const both = async (units: number) => {
    const h = await moved();
    const item = await h.item();
    const [vat, price] = [await h.withVat(item), await h.atPrice(item, units)];
    return { ...h, seen: [vat, price] };
  };
  const listed = async (h: Any) => [await h.vat(), await h.prices()];
  const same = await both(6);
  const [vat, price] = same.seen;
  await same.entry(60000, 'no number');
  t.deepEqual(
    await listed(same),
    [{ [vat]: -60000 }, { [price]: -60000 }],
    'it can be for either: both stay'
  );
  t.match((await same.words())!.todo.en, /Entries without such a number/);
  await same.entry(60000, 'no number');
  t.equal(await same.open(), 0);
  t.deepEqual(await listed(same), [{}, {}], 'as much as both leave');

  const other = await both(5);
  await other.entry(50000, 'no number');
  t.deepEqual(await listed(other), [{ [other.seen[0]]: -60000 }, {}]);

  const named = await both(6);
  await named.entry(120000, named.seen.join(' '));
  t.equal(await named.open(), 0);
  t.deepEqual(await listed(named), [{}, {}], 'one entry that names both');
  await closeAll();
  t.end();
});

test('both in one batch, whichever is first', async (t) => {
  for (const isBillFirst of [true, false]) {
    const h = await company();
    const o = await h.order({ item: await h.item() });
    const { draft, orderVat } = await h.drafted(o, 6);
    t.equal(orderVat, undefined, 'alone nothing is said: no bill yet');
    const bill = { schemaName: PI, name: await h.billed(o, 6) };
    const documents = [bill, { schemaName: PR, name: draft.name }];
    const { batch } = await h.write('request_batch_approval', {
      documents: isBillFirst ? documents : documents.reverse(),
    });
    const its = batch.orderVats ?? [];
    t.deepEqual(
      its.map((x: Any) => x.name),
      [draft.name]
    );
    t.deepEqual(its.flatMap(told), [[6, 60000, 'receive']]);
    t.match(its[0]?.words.en ?? '', /isn’t posted either/);
    if (its[0]) isWhole(t, its[0]);
    await closeAll();
  }
  t.end();
});

test('in one batch the same VAT is named once', async (t) => {
  for (const isBillFirst of [true, false]) {
    const h = await company();
    const [tea, pot] = [await h.item(), await h.item()];
    const o = await h.order({ item: tea }, { item: pot });
    const first = await h.receive(o, 3);
    const bill = { schemaName: PI, name: await h.billed(o, 6, 6) };
    const goodsOf = async (...units: number[]) => ({
      schemaName: PR,
      name: (await h.drafted(o, ...units)).draft.name as string,
    });
    const asked = async (receipt: Any) => {
      const documents = [bill, receipt];
      const { batch } = await h.write('request_batch_approval', {
        documents: isBillFirst ? documents : documents.reverse(),
      });
      return batch;
    };
    const both = await asked(await goodsOf(3, 6));
    const [inBill] = both.vatsInCost;
    t.deepEqual(
      inBill.left.map((l: Any) => [l.item, l.kind, Number(l.amount)]),
      [
        [tea, 'notTied', 60000],
        [pot, 'notReceived', 0],
      ],
      'the bill’s notice has all VAT of the first'
    );
    t.deepEqual(
      both.orderVats[0].goods.map((x: Any) => [x.item, Number(x.amount)]),
      [[pot, 60000]],
      'the goods receipt’s has only the other’s'
    );
    t.notOk(both.orderVats[0].words.en.includes(tea));
    isWhole(t, both.orderVats[0]);
    await closeAll();
    const k = await company();
    const only = await k.order({ item: await k.item() });
    await k.receive(only, 3);
    const its = [
      { schemaName: PI, name: await k.billed(only, 6) },
      { schemaName: PR, name: (await k.drafted(only, 3)).draft.name },
    ];
    const { batch } = await k.write('request_batch_approval', {
      documents: isBillFirst ? its : [...its].reverse(),
    });
    t.equal(batch.vatsInCost.length, 1, `${first}: the bill says it`);
    t.equal(batch.orderVats, undefined, 'the goods receipt nothing more');
    await closeAll();
  }
  t.end();
});
