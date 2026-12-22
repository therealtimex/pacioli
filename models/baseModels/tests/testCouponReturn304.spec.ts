import { ModelNameEnum } from 'models/types';
import { getItem } from 'models/inventory/tests/helpers';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';

/**
 * Issue 304: a sale made with a coupon can be returned, in parts and whole,
 * at the price that was paid, whatever the coupon's rule gives and whatever
 * other rule covers the item. The coupon and its count stay as they are.
 * Names and amounts are made up.
 */
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const DATES = { validFrom: '2024-02-01', validTo: '2024-02-29' };
/** What the coupon's rule gives, and what 4 at 100.00 then cost. */
const RULES: [string, Record<string, unknown>, number][] = [
  ['Rate', { priceDiscountType: 'rate', discountRate: 50 }, 200],
  ['Percent', { priceDiscountType: 'percentage', discountPercentage: 25 }, 300],
  ['Amount', { priceDiscountType: 'amount', discountAmount: 30 }, 280],
];

/** Another rule on the item, which the coupon's outranks. */
const OTHERS: Record<string, Record<string, unknown>> = {
  '': {},
  '+percent': { priceDiscountType: 'percentage', discountPercentage: 10 },
  '+amount': { priceDiscountType: 'amount', discountAmount: 10 },
  '+rate': { priceDiscountType: 'rate', discountRate: 90 },
};

const used = async (coupon: string) =>
  (
    await fyo.db.getAllRaw(ModelNameEnum.CouponCode, {
      fields: ['used'],
      filters: { name: coupon },
    })
  )[0].used;

async function rule(item: string, extra: Record<string, unknown>) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.PricingRule, {
    title: `${item} rule`,
    appliedItems: [{ item }],
    discountType: 'Price Discount',
    ...DATES,
    ...extra,
  } as Any);
  await doc.sync();
  return doc.name!;
}

/** Four of the item at 100.00, with its coupon, posted. */
async function sale(item: string) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;
  await doc.append('items', { item, quantity: 4, rate: 100 });
  await doc.append('coupons', { coupons: `C-${item}` });
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** Return `quantity` of it on `date`; what is left when it is null. */
async function giveBack(
  doc: SalesInvoice,
  quantity: number | null,
  date: string
) {
  const back = (await doc.getReturnDoc()) as SalesInvoice & {
    pricingRuleDetail?: unknown[];
    copiedCoupons?: number;
  };
  back.copiedCoupons = back.coupons?.length ?? 0;
  back.returnReason = 'Sent back';
  await back.set('date', new Date(date));
  if (quantity) await back.items![0].set('quantity', -quantity);
  await back.sync();
  await back.submit();
  return back;
}

test('304: items, a customer, a coupon rule each', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Daisy' }).sync();
  for (const [kind, gives] of RULES)
    for (const other of Object.keys(OTHERS)) {
      const item = kind + other;
      await fyo.doc
        .getNewDoc(ModelNameEnum.Item, getItem(item, 100, false))
        .sync();
      const pricingRule = await rule(item, {
        ...gives,
        isCouponCodeBased: true,
        priority: '3',
      });
      await fyo.doc
        .getNewDoc(ModelNameEnum.CouponCode, {
          name: `C-${item}`,
          couponName: `C-${item}`,
          isEnabled: true,
          pricingRule,
          maximumUse: 9,
          used: 0,
          ...DATES,
        })
        .sync();
      // Without the coupon, this one would price the item.
      if (other)
        await rule(item, {
          ...OTHERS[other],
          isCouponCodeBased: false,
          validTo: '2024-03-31',
          priority: '1',
        });
    }
  t.end();
});

for (const [kind, , paid] of RULES)
  for (const other of Object.keys(OTHERS))
    for (const [when, date] of [
      ['while the rule runs', '2024-02-11'],
      ['after it ended', '2024-03-05'],
    ])
      test(`304: ${kind}${other}, returned ${when}`, async (t) => {
        const item = kind + other;
        const coupon = `C-${item}`;
        const before = (await used(coupon)) as number;
        const doc = await sale(item);
        t.equal(doc.grandTotal!.float, paid, `4 cost ${paid}`);
        t.equal(await used(coupon), before + 1, 'one use');

        const one = await giveBack(doc, 1, date);
        t.equal(one.grandTotal!.float, -paid / 4, 'one back: a quarter');
        t.deepEqual(
          [one.copiedCoupons, one.coupons?.length ?? 0],
          [0, 0],
          'without the coupon, from the start'
        );
        t.deepEqual(
          [one.pricingRuleDetail?.length ?? 0, !!one.isPricingRuleApplied],
          [0, false],
          'and no rule on it'
        );
        const rest = await giveBack(doc, null, date);
        t.equal(rest.grandTotal!.float, (-paid * 3) / 4, 'then the rest');
        t.equal(await used(coupon), before + 1, 'the use stays');

        await rest.cancel();
        t.equal(await used(coupon), before + 1, 'also after a cancel');
        const again = await giveBack(doc, null, date);
        t.equal(again.grandTotal!.float, (-paid * 3) / 4, 'and made again');
      });

test('304: returned after the shop turned pricing rules off', async (t) => {
  const settings = fyo.singles.AccountingSettings!;
  const [kind, , paid] = RULES[0];
  const doc = await sale(kind);
  const before = await used(`C-${kind}`);
  await settings.setAndSync({ enablePricingRule: false });
  const back = await giveBack(doc, 1, '2024-02-11');
  t.equal(back.grandTotal!.float, -paid / 4, 'a quarter of what was paid');
  t.equal(back.coupons?.length ?? 0, 0, 'without the coupon');
  await back.cancel();
  await settings.setAndSync({ enablePricingRule: true });

  // One that carries the coupon all the same never counts.
  const other = (await doc.getReturnDoc()) as SalesInvoice;
  await other.append('coupons', { coupons: `C-${kind}` });
  await other._addToCouponUses(1);
  await other._addToCouponUses(-1);
  await other._addToCouponUses(-1);
  t.equal(await used(`C-${kind}`), before, 'the use stays');
  t.end();
});

test('304: a sale without a coupon, and a rule made after it', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, getItem('Later', 100, false))
    .sync();
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;
  await doc.append('items', { item: 'Later', quantity: 4, rate: 100 });
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  await rule('Later', {
    priceDiscountType: 'percentage',
    discountPercentage: 10,
    isCouponCodeBased: false,
    priority: '1',
  });
  const back = await giveBack(doc, 1, '2024-02-11');
  t.equal(back.grandTotal!.float, -100, 'gives back what was paid');
});

closeTestFyo(fyo, __filename);
