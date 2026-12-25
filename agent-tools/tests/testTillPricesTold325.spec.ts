/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325: what the approver of a till session is told: what changed after
 * its sales, what somebody changed while the till was open, and nothing when
 * there is nothing to say. Synthetic.
 */
import test from 'tape';
import type { Test } from 'tape';
import { eventsOf } from '../approvalEvents';
import { requestTillSessionBatch } from '../batches';
import { recordReturn } from '../till/tillWrites';
import { shop } from './tillPrices325';
import type { Any } from './tillPrices325';

const c = shop(__filename);
const off = (value: string) => ({ discount: { kind: 'percentage', value } });
const change = (name: string, input: Any) =>
  c.write('update_pricing_rule', { name, ...input });

test('325: setup', async (t) => {
  await c.setup();
  t.pass('a shop with a till');
});

async function posts(t: Test, batch: string) {
  const d = await c.decide(batch);
  t.equal(d.status, 200, JSON.stringify(d.payload).slice(0, 300));
  const out = await c.post(batch);
  t.equal(out?.complete, true, out?.stoppedAt?.error);
  return out;
}

test('325: one row for a change, over the sales it touches', async (t) => {
  const [one, two] = [await c.item(), await c.item()];
  const [r1, r2] = [await c.rule(one), await c.rule(two)];
  const s = await c.open();
  const a = await c.sell(s, [[one, 1]]);
  const b = await c.sell(s, [
    [one, 2],
    [two, 1],
  ]);
  const plain = await c.sell(s, [[await c.item(), 1]]);
  await change(r1, off('5'));
  await change(r2, { enabled: false });
  const batch = await c.close(s);
  const seen = await c.batchOf(batch);
  const rows = (x: Any) =>
    x.pricesPaid
      .map((p: Any) => [p.name, p.now.state, p.sales, p.total])
      .sort();
  const want = [
    [r1, 'changed', [a, b], '360000.00'],
    [r2, 'off', [b], '270000.00'],
  ].sort();
  t.deepEqual(rows(seen), want);
  t.notOk(JSON.stringify(seen.pricesPaid).includes(`"${plain}"`));
  const out = await posts(t, batch);
  t.deepEqual(rows(out), want, 'the answer of posting says it too');
  const events = (await eventsOf(c.fyo, batch)).filter(
    (e) => e.kind === 'pricesPaid'
  );
  t.deepEqual(
    events.map((e) => e.code),
    ['APPROVED', 'POSTED'],
    'kept with the approval, and with the posting'
  );
  t.deepEqual(
    rows({ pricesPaid: JSON.parse(events[0].message as string) }),
    want
  );
});

test('325: changed twice, and changed and put back', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  const s = await c.open();
  await c.sell(s, [[item, 1]]);
  await change(rule, off('5'));
  await change(rule, off('20'));
  const batch = await c.close(s);
  const [p, ...rest] = (await c.batchOf(batch)).pricesPaid;
  t.equal(rest.length, 0, 'one row');
  t.deepEqual(
    [p.atSale.value, p.now.discount.value],
    ['10', '20'],
    'what it was at the sale and what it is now'
  );
  await change(rule, off('10'));
  const seen = await c.batchOf(batch);
  t.deepEqual(
    [seen.effectiveStatus, seen.pricesPaid, seen.changedWhileOpen],
    ['pending', undefined, undefined],
    'put back: nothing to say'
  );
  await posts(t, batch);
});

test('325: who changed a coupon is who did it after the sale', async (t) => {
  const { item, code } = await c.couponItem();
  const s = await c.open();
  await c.write('update_coupon_code', {
    code,
    validTo: '2099-12-31',
    agentId: 'before-the-sale',
  });
  await c.sell(s, [[item, 1]], { coupon: code });
  const sold = Date.now();
  await c.write('update_coupon_code', {
    code,
    enabled: false,
    agentId: 'after-the-sale',
  });
  const batch = await c.close(s);
  const [p] = (await c.batchOf(batch)).pricesPaid;
  t.equal(p.changedBy, 'after-the-sale');
  t.ok(Date.parse(p.changedAt) >= sold, p.changedAt);
  await posts(t, batch);
});

test('325: a rejected session says nothing of prices', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  const s = await c.open();
  await c.sell(s, [[item, 1]]);
  await change(rule, off('5'));
  const batch = await c.close(s);
  t.equal((await c.pageOf(batch)).pricesPaid?.length, 1, 'while it waits');
  const no = await c.approvals(batch, 'decide', {
    decision: 'reject',
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'count again',
  });
  t.equal(no.status, 200, JSON.stringify(no.payload).slice(0, 300));
  t.equal((await c.pageOf(batch)).pricesPaid, undefined);
  t.equal((await c.batchOf(batch)).pricesPaid, undefined);
  // Asked for again, as on the session's page: they are there again.
  const { batch: again } = await requestTillSessionBatch(c.fyo, {
    session: s,
    draftedBy: 'Mai',
    key: c.key(),
  });
  t.equal((await c.pageOf(again!.id)).pricesPaid?.length, 1);
  await posts(t, again!.id);
});

test('325: a new title alone changes nothing', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  const s = await c.open();
  await change(rule, { title: 'Tên khác' });
  await c.sell(s, [[item, 1]]);
  await change(rule, { title: 'Tên khác nữa' });
  const batch = await c.close(s);
  const seen = await c.batchOf(batch);
  t.deepEqual([seen.pricesPaid, seen.changedWhileOpen], [undefined, undefined]);
  await posts(t, batch);
});

test('325: changed while the till was open, before a sale', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  const s = await c.open();
  await c.sell(s, [[item, 1]]);
  await change(rule, off('90'));
  const sale = await c.sell(s, [[item, 2]]);
  const batch = await c.close(s);
  const told = (await c.batchOf(batch)).changedWhileOpen;
  t.equal(told?.length, 1, JSON.stringify(told));
  const { changedAt, firstSaleAt, ...row } = told[0];
  t.deepEqual(row, {
    name: rule,
    title: `Giảm ${item}`,
    item,
    changedBy: 'shop-agent',
    before: { kind: 'percentage', value: '10' },
    isNew: false,
    atSale: { kind: 'percentage', value: '90' },
    sales: [sale],
    lessPaid: '160000.00',
    lessThanWithoutRule: '180000.00',
  });
  t.ok(changedAt < firstSaleAt, 'before that sale');

  await change(rule, off('10'));
  const seen = await c.batchOf(batch);
  t.deepEqual(
    seen.pricesPaid.map((p: Any) => [p.atSale.value, p.sales]),
    [['90', [sale]]],
    'put back later: the sale at 90% off posts as paid'
  );
  t.deepEqual(seen.changedWhileOpen, told, 'and this stays');
  await posts(t, batch);
  t.deepEqual((await c.batchOf(batch)).changedWhileOpen, told, 'posted: too');
});

test('325: what the customers paid less, for each kind of discount', async (t) => {
  const cases: [string, string, Any, string][] = [
    // 3 pieces at 100,000: 5,000 off each, then 8,000 off each.
    ['amount', '5000', { kind: 'amount', value: '8000' }, '9000.00'],
    ['rate', '90000', { kind: 'rate', value: '95000' }, '-15000.00'],
    ['percentage', '10', { kind: 'rate', value: '80000' }, '30000.00'],
  ];
  for (const [kind, value, discount, less] of cases) {
    const item = await c.item();
    const rule = await c.rule(item, kind, value);
    const session = await c.open();
    const first = await c.sell(session, [[item, 3]]);
    await change(rule, { discount });
    const second = await c.sell(session, [[item, 3]]);
    const batch = await c.close(session);
    const [row] = (await c.batchOf(batch)).changedWhileOpen;
    t.deepEqual(
      [row.sales, row.lessPaid],
      [[second], less],
      `${kind} to ${String(discount.kind)}`
    );
    const total = async (name: string) =>
      Number(
        ((await c.fyo.getValue('SalesInvoice', name, 'grandTotal')) as Any)
          .float
      );
    t.equal(
      (await total(first)) - (await total(second)),
      Number(less),
      'as the two sales differ'
    );
    await posts(t, batch);
  }
});

test('325: what they paid less is before tax', async (t) => {
  const item = await c.item();
  const doc = await c.fyo.doc.getDoc('Item', item);
  await doc.setAndSync({ tax: 'VAT-10-OUT' });
  const rule = await c.rule(item);
  const session = await c.open();
  const first = await c.sell(session, [[item, 1]]);
  await change(rule, { discount: { kind: 'percentage', value: '90' } });
  const second = await c.sell(session, [[item, 1]]);
  const batch = await c.close(session);
  const [row] = (await c.batchOf(batch)).changedWhileOpen;
  t.equal(row.lessPaid, '80000.00');
  await posts(t, batch);
  t.deepEqual(
    [(await c.booked(first)).total, (await c.booked(second)).total],
    [99000, 11000],
    'with tax it is 88,000'
  );
});

test('325: a rule made while the till was open', async (t) => {
  const item = await c.item();
  const s = await c.open();
  await c.sell(s, [[item, 1]]);
  const rule = await c.rule(item, 'percentage', '50');
  const sale = await c.sell(s, [[item, 1]]);
  const batch = await c.close(s);
  t.deepEqual(
    (await c.batchOf(batch)).changedWhileOpen.map((x: Any) => [
      x.name,
      x.isNew,
      x.before,
      x.atSale.value,
      x.sales,
      x.lessPaid,
      x.lessThanWithoutRule,
    ]),
    [[rule, true, null, '50', [sale], null, '50000.00']]
  );
  await posts(t, batch);
});

test('325: a rule switched on while the till was open', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  await change(rule, { enabled: false });
  const s = await c.open();
  await change(rule, { enabled: true });
  const sale = await c.sell(s, [[item, 1]]);
  const batch = await c.close(s);
  t.deepEqual(
    (await c.batchOf(batch)).changedWhileOpen.map((x: Any) => [
      x.isNew,
      x.before,
      x.atSale.value,
      x.sales,
      x.lessPaid,
      x.lessThanWithoutRule,
    ]),
    [[false, null, '10', [sale], null, '10000.00']],
    'not “from 10% to 10%”'
  );
  await posts(t, batch);
});

test('325: a rule changed before the till opened is no news', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  await change(rule, off('20'));
  const s = await c.open();
  await c.sell(s, [[item, 1]]);
  const batch = await c.close(s);
  const seen = await c.batchOf(batch);
  t.deepEqual([seen.pricesPaid, seen.changedWhileOpen], [undefined, undefined]);
  await posts(t, batch);
});

test('325: the list says none of it', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  const s = await c.open();
  await c.sell(s, [[item, 1]]);
  await change(rule, off('5'));
  const batch = await c.close(s);
  const all = await c.tool('list_batch_approvals', {});
  const row = all.batches.find((b: Any) => b.id === batch);
  t.deepEqual(
    [row.effectiveStatus, row.pricesPaid, row.changedWhileOpen],
    ['pending', undefined, undefined]
  );
  await posts(t, batch);
});

test('325: a sale posted at the price paid can be returned', async (t) => {
  const { item, code, rule } = await c.couponItem(1);
  const used = async () =>
    Number(await c.fyo.getValue('CouponCode', code, 'used'));
  const s = await c.open();
  const sale = await c.sell(s, [[item, 1]], { coupon: code });
  await c.write('update_coupon_code', { code, enabled: false });
  await change(rule, off('5'));
  await posts(t, await c.close(s));
  t.equal(await used(), 1);
  const next = await c.open();
  const { sale: back } = (await recordReturn(c.fyo, next, {
    idempotencyKey: c.key(),
    draftedBy: 'Mai',
    returnAgainst: sale,
    lines: [{ item, quantity: 1 }],
    refundMethod: 'Cash',
  })) as Any;
  const { total } = await c.booked(back.invoice);
  t.equal(total, -90000, 'what the customer paid');
  c.drawer.add(-90000);
  const batch = await c.close(next);
  t.equal((await c.batchOf(batch)).pricesPaid, undefined, 'not for a return');
  await posts(t, batch);
  t.equal(await used(), 1, 'a return gives no use back, as before');
});

test('325: cleanup', () => c.cleanup());
