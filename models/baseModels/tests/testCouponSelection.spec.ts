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
 * - W7 (verifier-2 r25 item 1): D7 (10 %, priority 1) applied first, then
 *   coupon-only C7 (rate 50, priority 3) by its code: the line drops D7's
 *   10 % and the total is 50, saved again and after a reload too.
 * - W9 (r25 item 2): coupon-only B9 (rate 30, priority 5, minimum amount
 *   1,000) and A9 (10 %): 20 at 100 with B9's code takes B9 and keeps the
 *   code, though B9's own rate makes the line 600: both selectors judge the
 *   minimum on the item's amount before any rule (pricingRuleBasis).
 * - W11: Q11 (10 % from quantity 10): two lines of 6 qualify together.
 * - W10: coupon-only B10 whose code needs a grand total over 1,000, which
 *   B10's own rate takes to 600: at save the code goes and B10 with it.
 * - The read-only check: a posted invoice whose coupon-only rule has none of
 *   its codes (simulated by removing the code from an old invoice's rows).
 *
 * All names and figures are made up (shared rule 9).
 */
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import { couponRulesWithoutCode, pricingRuleCandidates } from 'models/helpers';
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
  for (const name of ['W5', 'W6', 'W7', 'W9', 'W10', 'W11']) {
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
    ['C7', rule('C7 W7: rate 50 with C7CODE', 'W7', { isCouponCodeBased: true, priceDiscountType: 'rate', discountRate: fyo.pesa(50), priority: '3' })],
    ['D7', rule('D7 W7: 10%', 'W7', { priceDiscountType: 'percentage', discountPercentage: 10, priority: '1' })],
    ['B9', rule('B9 W9: rate 30 with B9CODE, from 1000', 'W9', { isCouponCodeBased: true, priceDiscountType: 'rate', discountRate: fyo.pesa(30), priority: '5', minAmount: fyo.pesa(1000) })],
    ['A9', rule('A9 W9: 10%', 'W9', { priceDiscountType: 'percentage', discountPercentage: 10, priority: '1' })],
    ['B10', rule('B10 W10: rate 30 with B10CODE', 'W10', { isCouponCodeBased: true, priceDiscountType: 'rate', discountRate: fyo.pesa(30), priority: '5' })],
    ['A10', rule('A10 W10: 10%', 'W10', { priceDiscountType: 'percentage', discountPercentage: 10, priority: '1' })],
    ['Q11', rule('Q11 W11: 10% from 10', 'W11', { priceDiscountType: 'percentage', discountPercentage: 10, priority: '1', minQuantity: 10 })],
  ] as const) {
    names[key] = (await fyo.doc.getNewDoc(ModelNameEnum.PricingRule, r).sync()).name!;
  }
  for (const [code, key] of [['CCODE', 'C'], ['C7CODE', 'C7'], ['B9CODE', 'B9'], ['B10CODE', 'B10']]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.CouponCode, {
        name: code,
        couponName: code,
        isEnabled: true,
        pricingRule: names[key],
        maximumUse: 5,
        used: 0,
        // B10CODE: a minimum on the grand total that its own rule lowers.
        minAmount: fyo.pesa(code === 'B10CODE' ? 1000 : 0),
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
      })
      .sync();
  }
  await fyo.singles.AccountingSettings?.setAndSync({ enablePricingRule: true, enableCouponCode: true, enableDiscounting: true });
  t.pass('rules C, D (W5), E, F (W6), C7, D7 (W7), B9, A9 (W9); codes CCODE → C, C7CODE → C7, B9CODE → B9');
});

function read(sinv: SalesInvoice) {
  const line = sinv.items![0];
  return {
    rule: (sinv.pricingRuleDetail ?? []).map((d) => d.referenceName),
    coupons: (sinv.coupons ?? []).map((c) => c.coupons),
    rate: (line.rate as ReturnType<typeof fyo.pesa>).float,
    percent: line.itemDiscountPercent ?? 0,
    grandTotal: (sinv.grandTotal as ReturnType<typeof fyo.pesa>).float,
  };
}

async function invoice(item: string, coupon?: string, post = false, quantity = 1) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item, quantity, rate: fyo.pesa(100) });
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
  t.deepEqual([r.rule, r.rate, r.discount, r.grandTotal], [[names.D], 100, 5, 95], 'C (coupon-only, no code) is not a candidate: D applies, 5.00 off, total 95');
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

test('W7: the coupon added after a percentage rule: the 10 % goes (verifier-2 r25 item 1)', async (t) => {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item: 'W7', quantity: 1, rate: fyo.pesa(100) });
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.D7], [], 100, 10, 90], 'saved: D7, 10 %, total 90');
  await sinv.append('coupons', { coupons: 'C7CODE' });
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.C7], ['C7CODE'], 50, 0, 50], 'the code added, saved: C7, rate 50, no 10 %, total 50 (it was 45)');
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.C7], ['C7CODE'], 50, 0, 50], 'saved again: 50');

  // From the stored rows: a draft saved on D7, reloaded, then the code added.
  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await draft.append('items', { item: 'W7', quantity: 1, rate: fyo.pesa(100) });
  await draft.sync();
  const again = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, draft.name!, { skipDocumentCache: true })) as SalesInvoice;
  t.equal(again.items![0].itemDiscountPercent, 10, 'reloaded: 10 % stored');
  await again.append('coupons', { coupons: 'C7CODE' });
  await again.sync();
  t.deepEqual(Object.values(read(again)), [[names.C7], ['C7CODE'], 50, 0, 50], 'reloaded, the code added: total 50');
});

test('W9: a coupon-only rule whose own rate takes the line under its minimum keeps its code (r25 item 2)', async (t) => {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item: 'W9', quantity: 20, rate: fyo.pesa(100) });
  await sinv.append('coupons', { coupons: 'B9CODE' });
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.B9], ['B9CODE'], 30, 0, 600], '20 × 100 = 2,000 before any rule: B9, its code kept, rate 30, total 600 (the code was dropped and B9 kept)');
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.B9], ['B9CODE'], 30, 0, 600], 'saved again: the same');
  const plain = await invoice('W9', undefined, false, 20);
  t.deepEqual([plain.rule, plain.coupons, plain.grandTotal], [[names.A9], [], 1800], 'without the code: A9, 10 %, total 1,800');
  const small = await invoice('W9', undefined, false, 5);
  t.deepEqual([small.rule, small.grandTotal], [[names.A9], 450], '5 × 100 = 500: A9 (no minimum), total 450');
});

test('W10: a code dropped at save takes its rule with it (r25 item 2, the coupon\'s own minimum)', async (t) => {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item: 'W10', quantity: 20, rate: fyo.pesa(100) });
  await sinv.append('coupons', { coupons: 'B10CODE' });
  t.deepEqual(Object.values(read(sinv)), [[names.B10], ['B10CODE'], 30, 0, 600], 'the code appended (grand total 1,800 then): B10, 600');
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.A10], [], 100, 10, 1800], 'saved: 600 is under the code\'s 1,000, so the code goes and B10 with it: A10, 1,800 (B10 stayed with no code)');
  await sinv.sync();
  t.deepEqual(Object.values(read(sinv)), [[names.A10], [], 100, 10, 1800], 'saved again: the same');
});

test('W11: two lines of 6 are judged on the item\'s 12 (verifier-2 r26)', async (t) => {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item: 'W11', quantity: 6, rate: fyo.pesa(100) });
  await sinv.append('items', { item: 'W11', quantity: 6, rate: fyo.pesa(100) });
  await sinv.sync();
  t.deepEqual(
    [(sinv.pricingRuleDetail ?? []).map((d) => d.referenceName), sinv.items!.map((l) => l.itemDiscountPercent), (sinv.grandTotal as ReturnType<typeof fyo.pesa>).float],
    [[names.Q11, names.Q11], [10, 10], 1080],
    'Q11 (from 10) applies to both lines (a rule row each): 10 %, total 1,080'
  );
});

test('a disabled code makes its rule no candidate (verifier-2 r25 mutation)', async (t) => {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Selection Customer',
    account: 'Debtors',
    date: '2026-06-01',
  }) as SalesInvoice;
  await sinv.append('items', { item: 'W7', quantity: 1, rate: fyo.pesa(100) });
  await sinv.append('coupons', { coupons: 'C7CODE' });
  const both = [names.C7, names.D7];
  t.deepEqual((await pricingRuleCandidates(sinv, both)).map((r) => r.name), [names.C7, names.D7], 'enabled: C7, then D7');
  const code = await fyo.doc.getDoc(ModelNameEnum.CouponCode, 'C7CODE');
  await code.setAndSync('isEnabled', false);
  t.deepEqual((await pricingRuleCandidates(sinv, both)).map((r) => r.name), [names.D7], 'C7CODE disabled: D7 only');
  await code.setAndSync('isEnabled', true);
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
