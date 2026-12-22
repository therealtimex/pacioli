/**
 * Issue 314: a return gives back what was paid. Price rules are for sales: one
 * made, changed or switched off after the sale doesn't price its return.
 * Synthetic company.
 */
import { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { getItem } from 'models/inventory/tests/helpers';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const pesa = (value: number) => fyo.pesa(value);
const turn = (on: boolean) =>
  fyo.singles.AccountingSettings!.setAndSync('enablePricingRule', on);
let made = 0;

const rate = (value: number) => ({
  priceDiscountType: 'rate',
  discountRate: pesa(100 - value),
});
const percent = (value: number) => ({
  priceDiscountType: 'percentage',
  discountPercentage: value,
});
const amount = (value: number) => ({
  priceDiscountType: 'amount',
  discountAmount: pesa(value),
});
const KINDS = { rate, percentage: percent, amount };
type Kind = keyof typeof KINDS;

async function rule(item: string, values: DocValueMap) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.PricingRule, {
    title: `Rule ${++made}`,
    isEnabled: true,
    discountType: 'Price Discount',
    priority: '1',
    appliedItems: [{ item }],
    ...values,
  });
  await doc.sync();
  return doc;
}
async function again(doc: SalesInvoice) {
  fyo.doc.removeFromCache(doc.schemaName, doc.name!);
  return (await fyo.doc.getDoc(doc.schemaName, doc.name!)) as SalesInvoice;
}

/** How a unit of 100 was sold: its price, what was typed, the rule, if any. */
const SOLD: [string, number, DocValueMap, DocValueMap?][] = [
  ['at its full price', 100, {}],
  ['8 off by hand', 92, { setItemDiscountAmount: true, itemDiscountAmount: 8 }],
  ['8% off by hand', 92, { itemDiscountPercent: 8 }],
  ['by a rate rule', 95, {}, rate(5)],
  ['by a percentage rule', 95, {}, percent(5)],
  ['by an amount rule', 95, {}, amount(5)],
];
/** What happened to the rules after it. */
const SINCE = [
  'nothing',
  'its rule changed',
  'its rule off, rate rule made',
  'its rule off, percentage rule made',
  'its rule off, amount rule made',
  'price rules off',
];

test('314: setup', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Daisy',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  t.end();
});

for (const [sold, price, typed, by] of SOLD)
  for (const since of SINCE) {
    if (!by && since === 'its rule changed') continue;
    test(`314: sold ${sold}, then ${since}`, async (t) => {
      const item = `Mug ${++made}`;
      await fyo.doc
        .getNewDoc(ModelNameEnum.Item, getItem(item, 100, false))
        .sync();
      await turn(true);
      const own = by && (await rule(item, by));
      const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
        date: '2024-02-10',
        party: 'Daisy',
        account: 'Debtors',
      }) as SalesInvoice;
      await doc.append('items', { item, quantity: 4, rate: pesa(100) });
      const { itemDiscountAmount: off, ...rest } = typed;
      for (const [field, value] of Object.entries(rest))
        await doc.items![0].set(field, value);
      if (off) await doc.items![0].set('itemDiscountAmount', pesa(Number(off)));
      await doc.sync();
      await doc.submit();
      t.equal(doc.grandTotal!.float, 4 * price, 'the sale');

      const kind = /, (\w+) rule made/.exec(since)?.[1] as Kind;
      if (since === 'its rule changed')
        await own!.setAndSync(KINDS[by!.priceDiscountType as Kind](20));
      if (kind) {
        await own?.setAndSync('isEnabled', false);
        await rule(item, KINDS[kind](20));
      }
      if (since === 'price rules off') await turn(false);

      for (const quantity of [1, 3]) {
        const back = (await (await again(doc)).getReturnDoc()) as SalesInvoice;
        await back.items![0].set('quantity', -quantity);
        await back.set('returnReason', 'Not needed');
        await back.sync();
        await (await again(back)).submit();
        const posted = await again(back);
        t.deepEqual(
          [posted.submitted, posted.grandTotal!.float],
          [true, -price * quantity],
          `${quantity} back at the price that was paid`
        );
      }
    });
  }

test('314: sold with a coupon that can still be used', async (t) => {
  const item = `Mug ${++made}`;
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(item, 100, false)).sync();
  await turn(true);
  const own = await rule(item, { ...percent(5), isCouponCodeBased: true });
  const coupon = fyo.doc.getNewDoc(ModelNameEnum.CouponCode, {
    name: 'FIVE',
    couponName: 'FIVE',
    isEnabled: true,
    pricingRule: own.name,
    maximumUse: 3,
    minAmount: pesa(1),
    maxAmount: pesa(9999),
    validFrom: '2024-01-01',
    validTo: '2024-03-01',
  });
  await coupon.sync();
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;
  await doc.append('items', { item, quantity: 4, rate: pesa(100) });
  await doc.append('coupons', { coupons: 'FIVE' });
  await doc.sync();
  await doc.submit();
  // Issue 300: the count is written beside the posting, which doesn't wait.
  const used = async () => {
    for (let i = 0; ; i++) {
      await new Promise((done) => setTimeout(done, 100));
      const [row] = await fyo.db.getAllRaw(ModelNameEnum.CouponCode, {
        fields: ['used'],
        filters: { name: 'FIVE' },
      });
      if ((i && row.used === 1) || i > 50) return row.used;
    }
  };
  t.deepEqual([doc.grandTotal!.float, await used()], [380, 1], 'the sale');

  const back = (await (await again(doc)).getReturnDoc()) as SalesInvoice;
  await back.items![0].set('quantity', -1);
  await back.set('returnReason', 'Not needed');
  await back.sync();
  await back.submit();
  t.deepEqual(
    [(await again(back)).grandTotal!.float, await used()],
    [-95, 1],
    'one back at the price paid; the coupon stays used'
  );
  await (await again(back)).cancel();
  t.equal(await used(), 1, 'also when the return is cancelled');
});

closeTestFyo(fyo, __filename);
