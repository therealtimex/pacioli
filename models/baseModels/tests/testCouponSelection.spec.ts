/**
 * Pacioli (#15, lead core2-task r8 add; verifier-2 W5): one selection for a
 * line's pricing rule (pricingRuleCandidates): the enabled rules covering
 * the item whose conditions hold, a coupon-only rule only with one of its
 * own codes on the invoice, then the highest priority; two at the top
 * priority are a conflict and no rule applies. The invoice's rule and the
 * line's rate and discount come from the same decision.
 *
 * - W5: coupon-only C (priority 3, rate 50, code CCODE) and D (priority 1,
 *   5.00 off) on one item. Without the code D applies; with CCODE the line
 *   takes C's rate 50, not D's 5.00.
 * - W6: E and F, both priority 2: a conflict, no rule.
 * - The read-only check: a posted invoice whose coupon-only rule has none of
 *   its codes (simulated by removing the code from an old invoice's rows).
 *
 * All names and figures are made up (shared rule 9).
 */
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import { couponRulesWithoutCode } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);
const names: Record<string, string> = {};

const rule = (title: string, item: string, extra: Record<string, unknown>) => ({
  title,
  appliedItems: [{ item }],
  discountType: 'Price Discount',
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  isCouponCodeBased: false,
  ...extra,
});

test('selection: setup', async (t) => {
  for (const name of ['W5', 'W6']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, { name, rate: 100, unit: 'Unit', for: 'Sales', itemType: 'Service' })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Selection Customer', role: 'Customer', account: 'Debtors' })
    .sync();
  for (const [key, r] of [
    ['C', rule('C W5: rate 50 with CCODE', 'W5', { isCouponCodeBased: true, priceDiscountType: 'rate', discountRate: fyo.pesa(50), priority: '3' })],
    ['D', rule('D W5: 5.00 off', 'W5', { priceDiscountType: 'amount', discountAmount: fyo.pesa(5), priority: '1' })],
    ['E', rule('E W6: 10%', 'W6', { priceDiscountType: 'percentage', discountPercentage: 10, priority: '2' })],
    ['F', rule('F W6: 20%', 'W6', { priceDiscountType: 'percentage', discountPercentage: 20, priority: '2' })],
  ] as const) {
    names[key] = (await fyo.doc.getNewDoc(ModelNameEnum.PricingRule, r).sync()).name!;
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.CouponCode, {
      name: 'CCODE',
      couponName: 'CCODE',
      isEnabled: true,
      pricingRule: names.C,
      maximumUse: 5,
      used: 0,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    })
    .sync();
  await fyo.singles.AccountingSettings?.setAndSync({ enablePricingRule: true, enableCouponCode: true });
  t.pass('rules C, D (W5), E, F (W6); coupon CCODE → C');
});

async function invoice(item: string, coupon?: string, post = false) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item, quantity: 1, rate: fyo.pesa(100) });
  if (coupon) {
    await sinv.append('coupons', { coupons: coupon });
  }
  await sinv.sync();
  if (post) {
    await sinv.submit();
  }
  const line = sinv.items![0];
  return {
    name: sinv.name!,
    rule: (sinv.pricingRuleDetail ?? []).map((d) => d.referenceName),
    rate: (line.rate as ReturnType<typeof fyo.pesa>).float,
    discount: ((line.itemDiscountAmount as ReturnType<typeof fyo.pesa>) ?? fyo.pesa(0)).float,
    amount: (line.amount as ReturnType<typeof fyo.pesa>).float,
    coupons: (sinv.coupons ?? []).map((c) => c.coupons),
    grandTotal: (sinv.grandTotal as ReturnType<typeof fyo.pesa>).float,
  };
}

test('W5: without the code, the lower rule D applies', async (t) => {
  const r = await invoice('W5');
  t.comment(JSON.stringify(r));
  // The total is not asserted: an amount-type rule's discount on the line
  // does not reach the invoice total after one save, on upstream's code
  // too (reported to lead separately).
  t.deepEqual([r.rule, r.rate, r.discount], [[names.D], 100, 5], 'C (coupon-only, no code) is not a candidate: D applies, 5.00 off');
});

test('W5: with CCODE, C applies with its own rate, not D\'s discount', async (t) => {
  const r = await invoice('W5', 'CCODE');
  t.comment(JSON.stringify(r));
  t.deepEqual([r.rule, r.coupons, r.rate, r.discount, r.grandTotal], [[names.C], ['CCODE'], 50, 0, 50], 'C (priority 3): rate 50, and not D\'s 5.00 off (the line had D before the coupon was added); total 50');
});

test('W6: two rules at the top priority: a conflict, no rule', async (t) => {
  const r = await invoice('W6');
  t.deepEqual([r.rule, r.amount], [[], 100], 'E and F both priority 2: neither applies');
});

test('the read-only check: a coupon-only rule applied with no code', async (t) => {
  t.deepEqual(await couponRulesWithoutCode(fyo), [], 'nothing yet');
  const r = await invoice('W5', 'CCODE', true);
  t.deepEqual(await couponRulesWithoutCode(fyo), [], 'posted with its code: fine');
  // An invoice posted before the fix (the rule applied, no code): the code
  // row removed directly, as the old selection would have left it.
  await fyo.db.deleteAll(ModelNameEnum.AppliedCouponCodes, { parent: r.name });
  const before = await fyo.db.count(ModelNameEnum.SalesInvoice);
  t.deepEqual(
    await couponRulesWithoutCode(fyo),
    [{ invoice: r.name, rule: names.C, item: 'W5' }],
    'listed: C applied with none of its codes'
  );
  t.equal(await fyo.db.count(ModelNameEnum.SalesInvoice), before, 'nothing changed');
});

closeTestFyo(fyo, __filename);
