/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325: a rule, coupon or loyalty program that changes after a till sale
 * no longer keeps the session from being approved: it posts at the price the
 * customer paid, and the approver sees what changed. Synthetic.
 */
import test from 'tape';
import type { Test } from 'tape';
import { CUSTOMER, shop } from './tillPrices325';
import type { Any } from './tillPrices325';
import { accountName } from './vnFixture';

const c = shop(__filename);
const MOMENTS = ['before the count', 'after the count', 'approved'] as const;
type Moment = typeof MOMENTS[number];

test('325: setup', async (t) => {
  await c.setup();
  t.pass('a shop with a till');
});

/** One sale; the change at `moment`; then approved, posted and tied. */
async function throughWith(
  t: Test,
  moment: Moment,
  sell: (session: string) => Promise<string>,
  change: () => Promise<unknown>,
  total: number,
  income = total
) {
  const session = await c.open();
  const sale = await sell(session);
  if (moment === 'before the count') await change();
  const batch = await c.close(session);
  if (moment === 'after the count') await change();
  const seen = moment === 'approved' ? null : await c.batchOf(batch);
  if (seen)
    t.deepEqual(
      [seen.effectiveStatus, seen.notCurrent ?? [], c.salesRefused(seen)],
      ['pending', [], []],
      `${moment}: it can be approved`
    );
  const decided = await c.decide(batch);
  t.equal(decided.status, 200, JSON.stringify(decided.payload).slice(0, 300));
  if (moment === 'approved') await change();
  // As the page asks for it between approving and posting.
  const waiting = await c.pageOf(batch);
  t.deepEqual(
    [waiting.status, waiting.pricesPaid?.map((p: Any) => p.sales)],
    ['approved', [[sale]]],
    'the approved batch says so before it posts'
  );
  if (seen) t.deepEqual(waiting.pricesPaid, seen.pricesPaid);
  const out = await c.post(batch);
  t.equal(out?.complete, true, out?.stoppedAt?.error);
  const s = await c.sessionOf(session);
  t.deepEqual([s.status, s.tie?.ties], ['posted', true], 'the drawer ties');
  t.deepEqual(await c.booked(sale), { total, income, posted: true });
  const after = await c.batchOf(batch);
  t.deepEqual(
    after.pricesPaid?.map((p: Any) => p.sales),
    [[sale]],
    'the posted batch says so too'
  );
  if (seen) t.deepEqual(after.pricesPaid, seen.pricesPaid, 'as before');
  t.equal(after.changedWhileOpen, undefined, 'no change before the sale');
  return { sale, batch, row: after.pricesPaid?.[0], out };
}

const CHANGES: [string, Any, Any][] = [
  [
    'another percentage',
    { discount: { kind: 'percentage', value: '5' } },
    { state: 'changed', discount: { kind: 'percentage', value: '5' } },
  ],
  [
    'a price instead',
    { discount: { kind: 'rate', value: '80000' } },
    { state: 'changed', discount: { kind: 'rate', value: '80000.00' } },
  ],
  [
    'switched off',
    { enabled: false },
    { state: 'off', discount: { kind: 'percentage', value: '10' } },
  ],
  [
    'only from 9 pieces',
    { minQuantity: 9 },
    { state: 'notApplicable', discount: { kind: 'percentage', value: '10' } },
  ],
];
for (const moment of MOMENTS)
  for (const [how, input, now] of CHANGES)
    test(`325: a rule, ${how}, ${moment}`, async (t) => {
      const item = await c.item();
      const rule = await c.rule(item);
      const { row, sale } = await throughWith(
        t,
        moment,
        (s) => c.sell(s, [[item, 1]]),
        () => c.write('update_pricing_rule', { name: rule, ...input }),
        90000
      );
      const { changedAt, ...rest } = row;
      t.deepEqual(rest, {
        kind: 'rule',
        name: rule,
        title: `Giảm ${item}`,
        item,
        atSale: { kind: 'percentage', value: '10' },
        now,
        changedBy: 'shop-agent',
        sales: [sale],
        total: '90000.00',
      });
      t.ok(Math.abs(Date.now() - Date.parse(changedAt)) < 120000, changedAt);
    });

for (const moment of MOMENTS)
  for (const how of ['off', 'notApplicable'] as const)
    test(`325: a coupon ${how}, ${moment}: its use is counted`, async (t) => {
      const { item, code } = await c.couponItem();
      const { row, sale } = await throughWith(
        t,
        moment,
        (s) => c.sell(s, [[item, 1]], { coupon: code }),
        () =>
          c.write('update_coupon_code', {
            code,
            ...(how === 'off' ? { enabled: false } : { validTo: '2026-01-02' }),
          }),
        90000
      );
      t.deepEqual(
        [row.kind, row.name, row.now, row.atSale, row.changedBy],
        ['coupon', code, { state: how, discount: null }, null, 'shop-agent']
      );
      const doc = (await c.fyo.doc.getDoc('SalesInvoice', sale, {
        skipDocumentCache: true,
      })) as Any;
      t.deepEqual(
        doc.coupons.map((x: Any) => x.coupons),
        [code],
        'the coupon stays on the sale'
      );
      t.equal(Number(await c.fyo.getValue('CouponCode', code, 'used')), 1);
    });

for (const moment of MOMENTS)
  test(`325: a loyalty program switched off, ${moment}`, async (t) => {
    // Points first: a sale of 200,000 gives 20, worth 1,000 each.
    const item = await c.item();
    const first = await c.open();
    await c.sell(first, [[item, 2]]);
    const batch = await c.close(first);
    await c.decide(batch);
    t.equal((await c.post(batch))?.complete, true);
    const { row } = await throughWith(
      t,
      moment,
      (s) => c.sell(s, [[item, 1]], { redeemLoyaltyPoints: 10 }),
      () =>
        c.write('update_loyalty_program', { name: 'Điểm Giá', enabled: false }),
      90000,
      100000
    );
    t.deepEqual(
      [row.kind, row.name, row.now.state],
      ['loyaltyProgram', 'Điểm Giá', 'off']
    );
    await c.write('update_loyalty_program', {
      name: 'Điểm Giá',
      enabled: true,
    });
  });

test('325: a posted invoice keeps its coupon when it is paid or cancelled', async (t) => {
  const { item, code } = await c.couponItem();
  const used = async () =>
    Number(await c.fyo.getValue('CouponCode', code, 'used'));
  const load = () =>
    c.fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true });
  const { name } = await c.write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: c.today,
    items: [{ item, quantity: 1, rate: '100000', tax: null }],
    coupons: [code],
  });
  await c.approved('SalesInvoice', name);
  t.equal(await used(), 1);
  await c.write('update_coupon_code', { code, enabled: false });
  const paid = await c.write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: name,
    amount: '90000',
    date: c.today,
    cashAccount: accountName('1111'),
    paymentMethod: 'Cash',
  });
  await c.approved('Payment', paid.payment.name);
  t.deepEqual(
    [(await load()).coupons as Any].flat().map((x: Any) => x.coupons),
    [code],
    'paid: as it was posted'
  );
  await c.approved('Payment', paid.payment.name, 'cancel');
  await c.approved('SalesInvoice', name, 'cancel');
  t.equal(await used(), 0, 'cancelled: its use is free again');
});

test('325: cleanup', () => c.cleanup());
