/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 351: a bill with VAT that the company has to pay to the tax office
 * itself, such as on a service from abroad, in a company that can't deduct
 * it. The draft, the approval, the batch and the posted bill say how much.
 * Synthetic: names, tax codes and figures are made up (shared rule 9).
 */
import test from 'tape';
import { serializeInvoice } from '../helpers';
import { Any, Company, PI, closeAll, group, make } from './vatCompany287';

const ABROAD = 'Dịch vụ nước ngoài';
async function company(settings: Any = group(2)) {
  const c = await make('micro', settings);
  const tax = async (name: string, rows: [string, number][]) =>
    await c.fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([code, rate]) => ({ account: c.acc(code), rate })),
      })
      .sync();
  await tax(ABROAD, [
    ['1331', 10],
    ['33311', -10],
  ]);
  await tax('Giữ lại', [
    ['1331', 10],
    ['3388', -2],
  ]);
  await tax('Một nửa', [
    ['1331', 5],
    ['33311', -10],
  ]);
  return c;
}
const line = (tax: string, rate = '1000000', item = 'Dịch vụ') => ({
  item,
  quantity: 1,
  rate,
  tax,
});
const said = (o: Any) =>
  o?.vatInCost ? [o.vatInCost.amount, o.vatInCost.selfOwed] : null;
/** The bill as its page and the answer to submit_document have it. */
const read = async (c: Company, name: string) =>
  (await serializeInvoice(c.fyo, await c.doc(PI, name))) as Any;
const OWES =
  /has to pay to the tax office itself; the supplier didn't charge it\. If it isn't declared yet, tell the owner/;

test('351: the draft, the approval and the posted bill say it', async (t) => {
  const c = await company();
  const d = await c.bill({ items: [line(ABROAD)] });
  t.deepEqual(said(d), ['100000.00', '100000.00'], 'the draft');
  t.ok(OWES.test(d.vatInCost.message), d.vatInCost.message);
  t.notOk(/supplier printed/.test(d.vatInCost.message), 'it printed none');
  t.ok(/posts to the cost, not to 133/.test(d.vatInCost.message));
  const approval = await c.post(PI, d.name);
  t.deepEqual(said(approval), ['100000.00', '100000.00'], 'the approval');
  t.deepEqual(
    await c.balances('6422', '331', '33311', '133'),
    { 6422: 1100000, 331: -1000000, 33311: -100000, 133: 0 },
    'the books are as before'
  );
  const bill = await read(c, d.name);
  t.deepEqual(said(bill), ['100000.00', '100000.00'], 'the posted bill');
  t.ok(OWES.test(bill.vatInCost.message), bill.vatInCost.message);
  t.ok(/is in the cost, not on 133/.test(bill.vatInCost.message));
  await c.post(PI, d.name, 'cancel');
  t.equal(said(await read(c, d.name)), null, 'not once it is cancelled');
});

test('351: beside a supplier’s own VAT, and a template with less', async (t) => {
  const c = await company();
  const both = await c.bill({
    items: [line(ABROAD), line('VAT-10-IN', '3000000', 'Hàng')],
  });
  t.deepEqual(said(both), ['400000.00', '100000.00'], 'its own part');
  t.ok(/as the supplier printed it/.test(both.vatInCost.message));
  const half = await c.bill({ items: [line('Một nửa')] });
  t.deepEqual(
    said(half),
    ['50000.00', '50000.00'],
    'no more than is in the cost'
  );
  const own = await c.bill();
  t.deepEqual(said(own), ['100000.00', null], 'an ordinary bill: none');
  t.notOk(OWES.test(own.vatInCost.message));
  await c.post(PI, own.name);
  t.equal(said(await read(c, own.name)), null, 'nor once it is posted');
  const kept = await c.bill({ items: [line('Giữ lại')] });
  t.deepEqual(said(kept), ['100000.00', null], 'money kept back isn’t VAT');
  await c.post(PI, kept.name);
  t.equal(said(await read(c, kept.name)), null, 'also once it is posted');
});

test('351: a company that deducts VAT, and a batch', async (t) => {
  const deducts = await company(group(3));
  const d = await deducts.bill({ items: [line(ABROAD)] });
  t.equal(said(d), null, 'its return says it (issue 297)');

  const c = await company();
  const names = [
    (await c.bill({ items: [line(ABROAD)] })).name,
    (await c.bill()).name,
  ];
  const { batch } = await c.write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: PI, name })),
  });
  t.deepEqual(
    batch.vatsInCost.map((n: Any) => [n.name, n.selfOwed]),
    [
      [names[0], '100000.00'],
      [names[1], null],
    ],
    'each bill of a batch'
  );
});

test('351: the tax group is changed after the bill is posted', async (t) => {
  const c = await company(group(2));
  const d = await c.bill({ items: [line(ABROAD)] });
  await c.post(PI, d.name);
  const owes = ['100000.00', '100000.00'];
  t.deepEqual(said(await read(c, d.name)), owes);
  await c.set(group(1));
  t.deepEqual(said(await read(c, d.name)), owes, 'as it posted');
  await c.set(group(3, '2026-10-01'));
  t.deepEqual(said(await read(c, d.name)), owes, 'a later day changes nothing');
  await c.set(group(3));
  t.equal(
    said(await read(c, d.name)),
    null,
    'the company deducts from that day after all: no note, never another amount'
  );
  t.deepEqual(await c.balances('6422', '33311'), {
    6422: 1100000,
    33311: -100000,
  });
});

test('351: a posted debit note takes its part off', async (t) => {
  const c = await company();
  const note = async (invoice: string, quantity: string) => {
    const n = await c.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice,
      date: '2026-08-20',
      returnReason: 'Test',
      lines: [{ item: 'Dịch vụ', quantity }],
    });
    return n.name as string;
  };
  for (const [tax, whole, half] of [
    [ABROAD, '100000.00', '50000.00'],
    ['Một nửa', '50000.00', '25000.00'],
  ]) {
    const d = await c.bill({
      items: [{ ...line(tax, '500000'), quantity: 2 }],
    });
    await c.post(PI, d.name);
    const first = await note(d.name, '1');
    t.deepEqual(said(await read(c, d.name)), [whole, whole], 'a draft: no');
    await c.post(PI, first);
    t.deepEqual(said(await read(c, d.name)), [half, half], 'half is left');
    t.equal(
      (await read(c, d.name)).vatInCost.before,
      whole,
      'issue 364: and what it was before the note'
    );
    t.equal(said(await read(c, first)), null, 'the note itself says nothing');
    const second = await note(d.name, '1');
    await c.post(PI, second);
    t.equal(said(await read(c, d.name)), null, 'all of it: nothing to pay');
    t.equal((await c.balances('33311'))['33311'], 0, 'as on 33311');
    await c.post(PI, second, 'cancel');
    t.deepEqual(said(await read(c, d.name)), [half, half], 'cancelled: back');
    await c.post(PI, first, 'cancel');
    await c.post(PI, d.name, 'cancel');
  }
});

test('351: a bill in dollars says it in đồng', async (t) => {
  const c = await company();
  await c.write('create_party', {
    name: 'Abroad',
    role: 'Supplier',
    currency: 'USD',
  });
  const d = await c.write('create_draft_purchase_invoice', {
    party: 'Abroad',
    payableAccount: c.acc('331'),
    date: '2026-08-05',
    exchangeRate: '25431.57',
    items: [{ ...line(ABROAD, '33.33'), quantity: 2 }],
  });
  const name = d.name ?? d.invoice.name;
  await c.post(PI, name);
  const onBooks = async () => -(await c.balances('33311'))['33311'];
  const whole = await onBooks();
  t.ok(whole > 160000, `${whole} on 33311`);
  const [, owed] = said(await read(c, name)) ?? [];
  t.equal(Number(owed), whole, 'as on 33311');
  const note = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: name,
    date: '2026-08-20',
    returnReason: 'Test',
    lines: [{ item: 'Dịch vụ', quantity: '1' }],
  });
  await c.post(PI, note.name);
  const [, left] = said(await read(c, name)) ?? [];
  t.equal(Number(left), await onBooks(), 'also after a debit note');
});

test('351: a subscription from abroad, drafted by its template', async (t) => {
  const c = await company();
  await c.write('create_recurring_template', {
    name: 'Phần mềm',
    documentType: PI,
    body: { party: 'NCC', items: [line(ABROAD)] },
    frequency: 'monthly',
    dayOfMonth: 5,
    startDate: '2026-08-05',
  });
  const [d] = (await c.write('draft_due_recurring', { asOf: '2026-08-05' }))
    .drafted;
  t.ok(OWES.test(d.warning ?? ''), d.warning);
});

test('close', closeAll);
