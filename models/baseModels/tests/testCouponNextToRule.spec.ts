/**
 * For core-dev-2 (agent-dev's write-up, lead's agent-task `team-2ff3a3cb`):
 * a coupon-only pricing rule next to another rule on the same item. Fails
 * today; inherited from upstream Frappe Books (models/helpers.ts
 * getPricingRulesOfCoupons / getPricingRule, Invoice.getPricingRule are
 * identical upstream). Model level only; synthetic data.
 *
 * W1: rule A (not coupon-based, 10% off, from quantity 10, priority 5),
 * created first; rule B (coupon-based, rate 50, priority 1); coupon CB → B.
 * W2: the same two rules created in the other order (B first): the control.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const names: Record<string, string> = {};
const ruleA = (item: string) => ({
  title: `A ${item}: 10% from 10`,
  isCouponCodeBased: false,
  appliedItems: [{ item }],
  discountType: 'Price Discount',
  priceDiscountType: 'percentage',
  discountPercentage: 10,
  minQuantity: 10,
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  priority: '5',
});
const ruleB = (item: string) => ({
  title: `B ${item}: rate 50 with a coupon`,
  isCouponCodeBased: true,
  appliedItems: [{ item }],
  discountType: 'Price Discount',
  priceDiscountType: 'rate',
  discountRate: fyo.pesa(50),
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  priority: '1',
});

test('setup: W1 (A then B), W2 (B then A), coupons, switches', async (t) => {
  for (const name of ['W1', 'W2']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, { name, rate: 100, unit: 'Unit', for: 'Sales', itemType: 'Service' })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Coupon Customer', role: 'Customer', account: 'Debtors' })
    .sync();
  for (const [key, rule] of [
    ['A1', ruleA('W1')],
    ['B1', ruleB('W1')],
    ['B2', ruleB('W2')],
    ['A2', ruleA('W2')],
  ] as const) {
    names[key] = (await fyo.doc.getNewDoc(ModelNameEnum.PricingRule, rule).sync()).name!;
  }
  for (const [name, pricingRule] of [['CB1', names.B1], ['CB2', names.B2]]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.CouponCode, {
        name,
        couponName: name,
        isEnabled: true,
        pricingRule,
        maximumUse: 5,
        used: 0,
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
      })
      .sync();
  }
  await fyo.singles.AccountingSettings?.setAndSync({ enablePricingRule: true, enableCouponCode: true });
  t.comment(JSON.stringify(names));
  t.pass('ready');
});

async function invoice(item: string, quantity: number, coupon?: string) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Coupon Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item, quantity, rate: fyo.pesa(100) });
  let refused: string | null = null;
  if (coupon) {
    try {
      await sinv.append('coupons', { coupons: coupon });
    } catch (e) {
      refused = (e as Error).message;
    }
  }
  await sinv.sync();
  const line = sinv.items![0];
  return {
    refused,
    rule: (sinv.pricingRuleDetail ?? []).map((d) => d.referenceName),
    rate: (line.rate as ReturnType<typeof fyo.pesa>).float,
    coupons: (sinv.coupons ?? []).map((c) => c.coupons),
  };
}

test('control: W2 (coupon rule created first), quantity 1, with CB2: B2 applies', async (t) => {
  const r = await invoice('W2', 1, 'CB2');
  t.deepEqual([r.refused, r.rule, r.rate], [null, [names.B2], 50], JSON.stringify(r));
});

test('defect 1: W1, quantity 1, NO coupon: the coupon-only rule must not apply', async (t) => {
  const r = await invoice('W1', 1);
  // Today: PRLE-B1 applies, rate 50. Invoice.getPricingRule only checks for
  // a coupon when the top-priority rule is coupon-based; A (priority 5)
  // fails its minimum quantity, so B is left as the only candidate.
  t.deepEqual([r.rule, r.rate], [[], 100], `no rule, rate 100 (${JSON.stringify(r)})`);
});

test('defect 2: W1, quantity 1, with CB1: the coupon is accepted and B1 applies', async (t) => {
  const r = await invoice('W1', 1, 'CB1');
  // Today: refused, "Coupon CB1 is not applicable for applied items".
  // getPricingRulesOfCoupons keeps a coupon only if its rule is
  // pricingRuleDocNames[0], the first rule listed for the item (creation
  // order), not by priority or conditions.
  // Today the coupon is dropped at save (coupons []): the tools see it
  // refused, the core UI raises "Coupon CB1 is not applicable for applied
  // items" (validateCouponCode). B1 still applies, but through defect 1.
  t.deepEqual(
    [r.refused, r.coupons, r.rule, r.rate],
    [null, ['CB1'], [names.B1], 50],
    JSON.stringify(r)
  );
});

test('context (passes today): W1, quantity 10, with CB1: A (priority 5) wins', async (t) => {
  const r = await invoice('W1', 10, 'CB1');
  t.deepEqual(r.rule, [names.A1], JSON.stringify(r));
});

closeTestFyo(fyo, __filename);
