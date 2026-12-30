/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 287 (task wo1): what is said of a bill whose VAT is in its cost, and
 * of a request from before Pacioli put it there.
 *
 * Every way out it names is run to the end here: nothing left on 133 or 3389,
 * the whole price in the cost, the stock tying.
 *
 * Synthetic: names, tax codes and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import { decideApproval } from '../approvals';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { decideBatch } from '../batches';
import { vatInCostNote } from '../vatInCost';
import {
  Any,
  Company,
  LINE,
  PI,
  TOKEN,
  closeAll,
  group,
  make,
  status,
} from './vatCompany287';

const goods = (rate = '1200000', quantity = 10, tax = 'VAT-10-IN') => ({
  item: 'Hàng',
  quantity,
  rate,
  tax,
});
const receive = async (
  c: Company,
  rate = '1200000',
  date = '2026-08-05',
  quantity = 10
) => {
  const r = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date,
    items: [{ item: 'Hàng', quantity, location: c.location, rate }],
  });
  await c.post('PurchaseReceipt', r.name);
  return r.name as string;
};
const ship = async (c: Company, quantity = 4, date = '2026-08-10') => {
  const s = await c.write('create_draft_shipment', {
    party: 'KH',
    date,
    items: [{ item: 'Hàng', quantity, location: c.location, rate: '2000000' }],
  });
  await c.post('Shipment', s.name);
  return s.name as string;
};
const fromReceipt = (c: Company, receipt: string, date = '2026-08-12') =>
  c.write('draft_invoice_from_receipt', {
    receipt,
    date,
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
const left = (d: Any) =>
  d.vatInCost?.left.map((l: Any) => [l.kind, l.receipts, l.amount, l.check]);
/** Nothing on 133 or 3389, all of 13,200,000 in stock or sold. */
const done = async (t: Test, c: Company, stock: number, sold = 0) => {
  t.deepEqual(await c.balances('133', '3389', '156', '632', '331'), {
    133: 0,
    3389: 0,
    156: stock,
    632: sold,
    331: -13200000,
  });
  const tie = await c.read('get_stock_value_tie', { asOf: '2026-12-31' });
  t.deepEqual(
    [Number(tie.stockValue), Number(tie.ledger)],
    [stock, stock],
    'the stock ties'
  );
};

test('#287: a bill says its VAT is in the cost, and who can’t deduct', async (t) => {
  for (const [label, type, set, expected] of [
    ['group 1', 'micro', group(1), ['micro', 1, false]],
    ['group 2', 'micro', group(2), ['micro', 2, true]],
    ['group 3', 'micro', group(3), null],
    ['no group set', 'micro', undefined, null],
    [
      'a household',
      'household',
      status('taxableIncome'),
      ['household', null, true],
    ],
    ['a landlord', 'landlord', undefined, ['landlord', null, false]],
    ['Circular 133', null, undefined, null],
  ] as [string, string | null, Any, Any][]) {
    const c = await make(type, set);
    const d = await c.bill();
    const n = d.vatInCost;
    t.deepEqual(n ? [n.who, n.group, n.incomeTax] : null, expected, label);
    t.notOk(d.vatNotDeducted, `${label}: not the entries’ note`);
    if (!n) continue;
    t.deepEqual([n.amount, n.left, n.earlierYear], ['100000.00', [], null]);
    const asked = await c.write('request_approval', {
      schemaName: PI,
      name: d.name,
    });
    t.equal(asked.approval.vatInCost?.amount, '100000.00', 'on the approval');
    t.notOk(
      JSON.stringify(asked.approval.snapshot).includes('vatInCost'),
      'not in what is approved'
    );
  }
});

test('#287: goods of the receipt it was made from: nothing left to do', async (t) => {
  const c = await make('micro', group(2));
  const r = await receive(c);
  await ship(c);
  const d = await fromReceipt(c, r);
  t.deepEqual([d.vatInCost.amount, left(d)], ['1200000.00', []]);
  const split = async () =>
    (await withReceiptDiscount(c.fyo, { schemaName: PI, name: d.name }))
      .receiptDiscount;
  const draft = await split();
  t.deepEqual(
    [
      draft?.vat,
      draft?.posted,
      draft?.rows.map((x) => [x.inStock, x.sold].map(Number)),
    ],
    [true, false, [[-720000, -480000]]],
    'where it goes: less than nothing adds to the cost'
  );
  await c.post(PI, d.name);
  t.deepEqual({ ...(await split()), posted: false }, draft, 'as it posted');
  t.equal(await vatInCostNote(await c.doc(PI, d.name)), null, 'once posted');
  await done(t, c, 7920000, 5280000);
});

test('#287: the receipt had the VAT in its price: nothing left to do', async (t) => {
  const c = await make('micro', group(2));
  const r = await receive(c, '1320000');
  const d = await fromReceipt(c, r);
  const u = await c.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-12',
    items: [goods()],
  });
  t.deepEqual(left(u), []);
  await c.post(PI, d.name);
  await done(t, c, 13200000);
});

test('#287: the receipt has another price: named, both ways out', async (t) => {
  // The receipt is right: the bill is corrected.
  const c = await make('micro', group(2));
  const r = await receive(c);
  const d = await fromReceipt(c, r);
  const update = (rate: string) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name: d.name,
      party: 'NCC',
      date: '2026-08-12',
      items: [goods(rate)],
    });
  // 10 × 1,250,000 with 10% VAT is 13,750,000; the receipt, 12,000,000.
  t.deepEqual(left(await update('1250000')), [
    ['price', [r], '1750000.00', false],
  ]);
  // 10 × 1,000,000 with 10% VAT is 11,000,000.
  t.deepEqual(
    left(await update('1000000')),
    [['price', [r], '-1000000.00', false]],
    'cheaper: less than nothing'
  );
  t.deepEqual(left(await update('1200000')), []);
  await c.post(PI, d.name);
  await done(t, c, 13200000);

  // The bill is right: the receipt is made again.
  const e = await make('micro', group(2));
  const wrong = await receive(e, '1150000');
  const b = await fromReceipt(e, wrong);
  const dearer = await e.write('update_draft_invoice', {
    schemaName: PI,
    name: b.name,
    party: 'NCC',
    date: '2026-08-12',
    items: [goods()],
  });
  t.equal(left(dearer)[0][0], 'price');
  await e.discard(b.name);
  await e.post('PurchaseReceipt', wrong, 'cancel');
  await e.post(PI, (await fromReceipt(e, await receive(e))).name);
  await done(t, e, 13200000);
});

test('#287: left as it is, just the amount named stays on 3389', async (t) => {
  const c = await make('micro', group(2));
  const r = await receive(c, '1150000');
  const d = await fromReceipt(c, r);
  const u = await c.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-12',
    items: [goods()],
  });
  await c.post(PI, d.name);
  t.equal(
    (await c.balances('3389'))['3389'],
    Number(u.vatInCost.left[0].amount)
  );
});

test('#287: not received yet: the receipt from the bill', async (t) => {
  const c = await make('micro', group(2));
  const d = await c.bill({ items: [goods()] });
  t.deepEqual(left(d), [['notReceived', [], null, false]]);
  await c.post(PI, d.name);
  const r = await c.write('draft_receipt_from_invoice', {
    invoice: d.name,
    date: '2026-08-06',
    location: c.location,
  });
  await c.post('PurchaseReceipt', r.name);
  await done(t, c, 13200000);
});

test('#287: a typed bill whose goods are in stock: made from the receipt', async (t) => {
  const c = await make('micro', group(2));
  const r = await receive(c);
  const typed = await c.bill({ date: '2026-08-12', items: [goods()] });
  t.deepEqual(left(typed), [['notTied', [r], '1200000.00', false]]);
  const other = await c.bill({
    date: '2026-08-12',
    items: [goods('1200000', 4)],
  });
  t.deepEqual(
    left(other),
    [['cameIn', [r], null, false]],
    'another quantity: they may be of those (issue 460)'
  );
  await c.discard(other.name);
  const twin = await receive(c, '1200000', '2026-08-06');
  const either = await c.bill({ date: '2026-08-12', items: [goods()] });
  t.deepEqual(left(either), [['notTied', [r, twin].sort(), null, true]]);
  t.ok(either.vatInCost.message.includes('ask the owner which one'));
  await c.discard(either.name);
  await c.post('PurchaseReceipt', twin, 'cancel');
  await c.discard(typed.name);
  await c.post(PI, (await fromReceipt(c, r)).name);
  await done(t, c, 13200000);
});

test('#287: through an order', async (t) => {
  const c = await make('micro', group(2));
  const o = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-08-01',
    items: [goods()],
  });
  await c.write('confirm_order', { order: o.name });
  const r = await c.write('draft_receipt_from_order', {
    order: o.name,
    date: '2026-08-05',
  });
  await c.post('PurchaseReceipt', r.draft.name);
  const b = await c.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-08-06',
  });
  t.deepEqual(left(b), [['notTied', [r.draft.name], '1200000.00', false]]);
  await c.discard(b.draft.name);
  const last = await fromReceipt(c, r.draft.name);
  t.deepEqual(left(last), []);
  await c.post(PI, last.name);
  await done(t, c, 13200000);
  const { order } = await c.read('get_order', { order: o.name });
  t.equal(order.progress.state, 'completed', 'and the order is done');
});

test('#287: an order delivered in parts, one bill: received again with the VAT', async (t) => {
  const c = await make('micro', group(2));
  const o = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-08-01',
    items: [goods()],
  });
  await c.write('confirm_order', { order: o.name });
  const [{ orderItem }] = (await c.read('get_order', { order: o.name })).order
    .lines;
  const part = async (tool: string, date: string, quantity: number) =>
    c.write(tool, { order: o.name, date, lines: [{ orderItem, quantity }] });
  const names: string[] = [];
  for (const [date, n] of [
    ['2026-08-05', 6],
    ['2026-08-07', 4],
  ] as [string, number][]) {
    const r = await part('draft_receipt_from_order', date, n);
    await c.post('PurchaseReceipt', r.draft.name);
    names.push(r.draft.name);
  }
  const first = await part('draft_invoice_from_order', '2026-08-08', 6);
  t.deepEqual(
    left(first),
    [['notTied', [names[0]], '720000.00', false]],
    'the first part: its own receipt'
  );
  await c.discard(first.draft.name);
  const both = await part('draft_invoice_from_order', '2026-08-08', 10);
  t.deepEqual(left(both), [['notTied', names, null, false]]);
  await c.discard(both.draft.name);
  for (const n of [...names].reverse())
    await c.post('PurchaseReceipt', n, 'cancel');
  await receive(c, '1320000', '2026-08-05', 6);
  await receive(c, '1320000', '2026-08-07', 4);
  const again = await part('draft_invoice_from_order', '2026-08-08', 10);
  await c.post(PI, again.draft.name);
  await done(t, c, 13200000);
});

test('#287: goods that left in an earlier financial year: the accountant', async (t) => {
  const c = await make('household', status('taxableIncome'));
  const r = await receive(c, '1200000', '2025-12-20');
  await ship(c, 4, '2025-12-28');
  await ship(c, 1, '2026-01-05');
  const d = await fromReceipt(c, r, '2026-01-10');
  t.equal(d.vatInCost.earlierYear, '480000.00', '4 of the 10');
  t.ok(d.vatInCost.message.includes('accountant'));
  const e = await make('household', status('taxableIncome'));
  const s = await receive(e, '1200000', '2025-12-20');
  await ship(e, 4, '2026-01-05');
  t.equal(
    (await fromReceipt(e, s, '2026-01-10')).vatInCost.earlierYear,
    null,
    'sold this year: nothing to ask'
  );
});

test('#287: a claim and a recurring bill: in the cost, no warning', async (t) => {
  const c = await make('household', status('taxableIncome'));
  await c.write('create_party', { name: 'Mai', role: 'Supplier' });
  const claim = await c.write('create_draft_expense_claim', {
    employee: 'Mai',
    date: '2026-08-15',
    reference: 'CP-1',
    receipts: [
      {
        date: '2026-08-01',
        description: 'khách sạn',
        expenseAccount: '6422',
        amount: '1100000',
        vatInvoice: {
          sellerTaxId: '0109990009',
          series: '1C26TXX',
          number: '2',
          lines: [{ rate: '10', net: '1000000', vat: '100000' }],
        },
      },
    ],
  });
  t.notOk(
    claim.warnings.some((w: Any) => w.code === 'VAT_NOT_DEDUCTED'),
    'the claim is right as it is'
  );
  for (const d of claim.drafts) await c.post(d.schemaName, d.name);
  t.deepEqual(await c.balances('133', '642'), { 133: 0, 642: 1100000 });
  await c.write('create_recurring_template', {
    name: 'Tiền thuê',
    documentType: PI,
    body: { party: 'NCC', items: [LINE] },
    frequency: 'monthly',
    dayOfMonth: 5,
    startDate: '2026-08-05',
  });
  const [d] = (await c.write('draft_due_recurring', { asOf: '2026-08-05' }))
    .drafted;
  t.notOk(d.warning);
  t.ok(await vatInCostNote(await c.doc(PI, d.name)), 'its page says it');
});

/** What a request from before the update holds: the VAT on 1331. */
const asBefore = async (c: Company, name: string) => {
  const ask = await c.write('request_approval', { schemaName: PI, name });
  return ask.approval as Any;
};
const refused = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  return null;
};

test('#287: a request from before: refused with the reason, then asked again', async (t) => {
  // A company with no group posts to 133, as an older Pacioli did for all.
  // Its group is recorded after the request: the same difference.
  const c = await make('micro');
  const d = await c.bill();
  const waiting = await asBefore(c, d.name);
  await c.set(group(2));
  const decide = (id: string) =>
    decideApproval(
      c.fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
  const err = await refused(() => decide(waiting.id));
  t.equal(err?.code, 'APPROVAL_STALE', 'a waiting one can’t be approved');
  t.ok(
    err?.message.includes("VAT this company can't deduct goes into the cost"),
    err?.message
  );
  t.ok(err?.message.includes('request approval again'));
  const seen = await c.read('get_approval', { id: waiting.id });
  t.equal(seen.effectiveStatus, 'stale');
  t.ok(
    seen.postsDifferently?.vatInCost?.account.startsWith('1331'),
    'the page can say why'
  );
  await c.post(PI, d.name);
  t.deepEqual(await c.balances('133', '642'), { 133: 0, 642: 1100000 });

  // Approved before, not posted yet: a bill and a batch.
  const e = await make('micro');
  const one = await e.bill();
  const two = await e.bill({ date: '2026-08-06' });
  const approval = await asBefore(e, one.name);
  await decideApproval(
    e.fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  const { batch } = await e.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: two.name }],
  });
  await decideBatch(
    e.fyo,
    batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  await e.set(group(2));
  const submit = (name: string) => () =>
    e.write('submit_document', { schemaName: PI, name });
  for (const name of [one.name, two.name]) {
    const stop = await refused(submit(name));
    t.equal(stop?.code, 'APPROVAL_STALE', name);
    t.ok(
      stop?.message.includes(
        "VAT this company can't deduct goes into the cost"
      ),
      stop?.message
    );
  }
  t.deepEqual(await e.balances('133', '642'), { 133: 0, 642: 0 });
  const state = await e.read('get_batch_approval', {
    id: batch.id,
    checkCurrent: true,
  });
  t.equal(state.staleBecause, "posts VAT that can't be deducted in the cost");
  for (const name of [one.name, two.name]) await e.post(PI, name);
  t.deepEqual(await e.balances('133', '642'), { 133: 0, 642: 2200000 });
});

test('close', closeAll);
