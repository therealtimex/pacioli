/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253: goods take a discount on the whole bill only when the bill was
 * made from their goods receipt. On a bill of an order, or a typed one, the
 * goods can come in on their own, at the price before the discount: 100,000
 * stayed on 3389 and in the stock, and nothing said so. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { documentHash } from '../approvals';
import { C, company, filed, RECEIPT, refusal, typed } from './billDiscount253';
import { Any, closeAll, PI } from './vatCompany287';
import { VAT } from './vatGoods287';

const CODE = 'DISCOUNT_NEEDS_RECEIPT';
const OFFS = [{ discountPercent: '10' }, { discountAmount: '100000' }];
const [OFF] = OFFS;
const line = (item: string) => ({
  item,
  quantity: 10,
  rate: '100000',
  tax: VAT,
});
const SERVICE = { item: 'Dịch vụ', quantity: 1, rate: '500000', tax: VAT };
const bills = (c: C) => c.fyo.db.count(PI);

const ordered = async (c: C, items: Any[]) => {
  const { name } = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-12-01',
    items,
  });
  await c.write('confirm_order', { order: name });
  return name as string;
};
const received = async (c: C, order: string) => {
  const { draft } = await c.write('draft_receipt_from_order', {
    order,
    date: '2026-12-02',
    location: c.location,
  });
  await c.post(RECEIPT, draft.name);
  return (await c.doc(RECEIPT, draft.name)) as Doc;
};
const billed = async (c: C, order: string) =>
  (await c.write('draft_invoice_from_order', { order, date: '2026-12-08' }))
    .draft.name as string;

for (const [kind, vat] of [
  ['tt133', 0],
  ['household', 9000],
] as const)
  for (const first of ['goods', 'bill'])
    test(`${kind}, a bill of an order, ${first} first: refused, and the way out`, async (t) => {
      const c = await company('FIFO', kind);
      const item = await c.item();
      const order = await ordered(c, [line(item)]);
      let receipt = first === 'goods' ? await received(c, order) : null;
      const name = await billed(c, order);
      const hash = documentHash(await c.doc(PI, name));
      for (const off of OFFS) {
        const no = await refusal(() => c.changed(name, '2026-12-08', off));
        t.equal(no?.code, CODE);
        t.ok(no?.message.startsWith(Object.keys(off)[0]), 'at its field');
        t.ok(no?.message.includes(`goods (${item})`), no?.message);
        t.ok(no?.message.includes('The draft is unchanged.'));
      }
      t.equal(documentHash(await c.doc(PI, name)), hash);
      // What the refusal says: the bill from the goods receipt.
      await c.write('discard_draft', { schemaName: PI, name });
      receipt ??= await received(c, order);
      const { name: bill } = await c.billOf(receipt, '2026-12-08', OFF);
      await c.post(PI, bill);
      const books = await c.books();
      t.equal(books['3389'], 0, 'nothing stays');
      t.equal(books['1561'], (90000 + vat) * 10, 'the stock at its cost');
      await c.ties(t, 'the stock');
    });

test('a typed bill: goods refused, services alone taken', async (t) => {
  const c = await company();
  const item = await c.item();
  for (const items of [[line(item)], [SERVICE, line(item)]])
    for (const off of OFFS) {
      const no = await refusal(() => typed(c, items, off));
      t.equal(no?.code, CODE);
      t.ok(no?.message.includes('Nothing was saved.'), no?.message);
    }
  t.equal(await bills(c), 0);
  t.ok(await typed(c, [line(item)]), 'without a discount as before');

  const { name, discount } = await typed(c, [SERVICE], OFF);
  t.equal(discount.applied, '50000.00');
  const hash = documentHash(await c.doc(PI, name));
  const more = await refusal(() =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: '2026-12-08',
      items: [SERVICE, line(item)],
      ...OFF,
    })
  );
  t.equal(more?.code, CODE, 'nor goods added later');
  t.equal(documentHash(await c.doc(PI, name)), hash);
});

test('an order’s services alone: taken', async (t) => {
  const c = await company();
  const name = await billed(c, await ordered(c, [SERVICE]));
  t.ok((await c.changed(name, '2026-12-08', OFF)).discount);
  await c.post(PI, name);
  t.equal((await c.books())['3389'], 0);
});

test('a recurring bill', async (t) => {
  const c = await company();
  const item = await c.item();
  const template = (what: string, items: Any[]) => ({
    name: what,
    documentType: PI,
    frequency: 'monthly',
    startDate: '2026-12-08',
    body: { party: 'NCC', items, ...OFF },
  });
  const due = { asOf: '2026-12-08' };
  const said = [
    await c
      .write('create_recurring_template', template('Hàng', [line(item)]))
      .catch((e: Any) => e.message + JSON.stringify(e.details)),
    await c.write('draft_due_recurring', due),
  ];
  t.equal(await bills(c), 0, 'no draft of goods with a discount');
  t.ok(JSON.stringify(said).includes('goods receipt'), JSON.stringify(said));
});

test('a draft that has one from Frappe Books: posts as in v0.4.92', async (t) => {
  const c = await company();
  const item = await c.item();
  const { name } = await filed(c, [line(item)], OFF);
  const no = await refusal(() => c.changed(name, '2026-12-08', OFF));
  t.equal(no?.code, CODE, 'but it can’t be given again by a change');
  await c.post(PI, name);
  t.ok(((await c.doc(PI, name)) as Doc).submitted);
  const order = await ordered(c, [line(item)]);
  const its = await billed(c, order);
  await ((await c.doc(PI, its)) as Doc).setAndSync({ discountPercent: 10 });
  await c.post(PI, its);
  t.ok(((await c.doc(PI, its)) as Doc).submitted, 'one of an order too');
});

test('after the discount: more units, no link, or the goods receipt cancelled', async (t) => {
  const c = await company();
  const item = await c.item();
  const receipt = await c.receive(
    [{ item, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const { name } = await c.billOf(receipt, '2026-12-08', OFF);
  const change = (items: Any[]) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: '2026-12-08',
      items,
      ...OFF,
    });
  const more = await refusal(() => change([{ ...line(item), quantity: 11 }]));
  t.equal(more?.code, 'DISCOUNT_PAST_RECEIPT', 'more than came in');
  const b = await c.item();
  const other = await refusal(() => change([line(item), line(b)]));
  t.equal(other?.code, 'DISCOUNT_PAST_RECEIPT', 'goods of no receipt');
  await change([line(item)]);
  const link = async () => ((await c.doc(PI, name)) as Any).backReference;
  t.equal(await link(), receipt.name, 'a change keeps the link');

  // No tool takes the link away; a draft without it is a typed one.
  const relink = async (backReference: string | null) =>
    ((await c.doc(PI, name)) as Doc).setAndSync({ backReference });
  await relink(null);
  const no = await refusal(() => change([line(item)]));
  t.equal(no?.code, CODE, 'without its link: no discount');
  await relink(String(receipt.name));

  await ((await c.doc(RECEIPT, String(receipt.name))) as Doc).cancel();
  t.ok(
    await refusal(() => c.write('request_approval', { schemaName: PI, name })),
    'no request'
  );
  t.ok(
    await refusal(() => c.write('submit_document', { schemaName: PI, name }))
  );
  t.equal((await c.books())['3389'], 0);
});

test('close', closeAll);
