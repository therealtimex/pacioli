import { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { getItem } from 'models/inventory/tests/helpers';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';

/**
 * Issue 300: a coupon's count of uses changes with the sale, or not at all.
 * It was started by the posting and never waited for, so it could be written
 * after the posting was undone. Names and amounts are made up.
 */
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const COUPONS = ['SPRING', 'SECOND'];

/** What the database says, once anything still running has had its time. */
async function used(coupon = COUPONS[0]) {
  await new Promise((done) => setTimeout(done, 50));
  const [row] = await fyo.db.getAllRaw(ModelNameEnum.CouponCode, {
    fields: ['used'],
    filters: { name: coupon },
  });
  return row.used;
}

async function sale(coupons = COUPONS.slice(0, 1)) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;
  await doc.append('items', { item: 'Jacket', quantity: 5, rate: 1000 });
  for (const code of coupons) await doc.append('coupons', { coupons: code });
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

test('300: an item, a customer and two coupons', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, getItem('Jacket', 1000, false))
    .sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Daisy' }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.PricingRule, {
      name: 'PRLE-1001',
      title: 'Jackets at 800',
      isCouponCodeBased: true,
      appliedItems: [{ item: 'Jacket' }],
      discountType: 'Price Discount',
      priceDiscountType: 'rate',
      discountRate: 800,
      validFrom: '2024-02-01',
      validTo: '2024-02-29',
      priority: '1',
    })
    .sync();
  // Saved: a refused posting reads the settings again.
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableCouponCode: true,
  });
  for (const name of COUPONS)
    await fyo.doc
      .getNewDoc(ModelNameEnum.CouponCode, {
        name,
        isEnabled: true,
        couponName: name,
        pricingRule: 'PRLE-1001',
        maximumUse: 9,
        used: 0,
        validFrom: '2024-02-01',
        validTo: '2024-02-29',
      })
      .sync();
  t.equal(await used(), 0, 'not used yet');
});

test('300: a refused posting leaves the count as it was', async (t) => {
  const doc = await sale();
  t.equal(doc.coupons?.length, 1, 'the sale carries the coupon');
  // Refused right after the count.
  const after = doc.afterSubmit.bind(doc);
  doc.afterSubmit = async () => {
    await after();
    throw new Error('refused after the count');
  };
  try {
    await doc.submit();
    t.fail('it posted');
  } catch (error) {
    t.match(String(error), /refused after the count/, 'posting is refused');
  }
  const [row] = await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['submitted'],
    filters: { name: doc.name! },
  });
  t.notOk(row.submitted, 'the sale is still a draft');
  t.equal(await used(), 0, 'and the coupon shows no use');
});

test('300: a sale counts each coupon, and its cancel takes them back', async (t) => {
  const doc = await sale(COUPONS);
  t.equal(doc.coupons?.length, 2, 'two coupons on one sale');
  const writes: string[] = [];
  const update = fyo.db.update.bind(fyo.db);
  fyo.db.update = async (schemaName, values) => {
    await update(schemaName, values);
    if (schemaName === ModelNameEnum.CouponCode)
      writes.push(`${String(values.name)} ${String(values.used)}`);
  };
  try {
    await doc.submit();
    t.deepEqual(
      writes,
      ['SPRING 1', 'SECOND 1'],
      'both are written when the posting ends, one after the other'
    );
    writes.length = 0;
    await doc.cancel();
    t.deepEqual(writes, ['SPRING 0', 'SECOND 0'], 'and when the cancel ends');
  } finally {
    fyo.db.update = update;
  }
  t.deepEqual([await used(), await used(COUPONS[1])], [0, 0], 'none is left');
});

// The coupon's own checks compare it with its rule as it is today.
for (const [what, now, before] of [
  [
    'shortened',
    { validTo: new Date('2024-02-15') },
    { validTo: new Date('2024-02-29') },
  ],
  [
    'for larger sales only',
    { minAmount: fyo.pesa(100), maxAmount: fyo.pesa(90000) },
    { minAmount: fyo.pesa(0), maxAmount: fyo.pesa(0) },
  ],
] as [string, DocValueMap, DocValueMap][])
  test(`300: the rule is ${what} after the sale`, async (t) => {
    const rule = await fyo.doc.getDoc(ModelNameEnum.PricingRule, 'PRLE-1001');
    const coupon = await fyo.doc.getDoc(ModelNameEnum.CouponCode, 'SPRING');
    await fyo.db.update(ModelNameEnum.CouponCode, {
      name: 'SPRING',
      minAmount: '1',
      maxAmount: '99999',
    });
    await coupon.load();
    const [draft, posted] = [await sale(), await sale()];
    await posted.submit();
    t.equal(await used(), 1, 'one sale is posted');
    await rule.setAndSync(now);
    await draft.submit();
    t.deepEqual([draft.submitted, await used()], [true, 2], 'a draft posts');
    await posted.cancel();
    t.deepEqual(
      [posted.cancelled, await used()],
      [true, 1],
      'one is cancelled'
    );
    t.equal(coupon.used, 1, 'and the open coupon shows it');
    await draft.cancel();
    await rule.setAndSync(before);
    t.equal(await used(), 0, 'none is left');
  });

test('300: the count is the stored one, whatever a copy of the coupon says', async (t) => {
  const copy = await fyo.doc.getDoc(ModelNameEnum.CouponCode, 'SPRING', {
    skipDocumentCache: true,
  });
  // The next one read is another object, as in another program.
  fyo.doc.removeFromCache(ModelNameEnum.CouponCode, 'SPRING');
  await fyo.doc.getDoc(ModelNameEnum.CouponCode, 'SPRING');
  // Written past the coupon that is open here.
  await fyo.db.update(ModelNameEnum.CouponCode, { name: 'SPRING', used: 5 });
  const doc = await sale();
  await doc.submit();
  t.equal(await used(), 6, 'one more than was stored');
  try {
    await copy.setAndSync({ maximumUse: 8 });
    t.fail('it was saved');
  } catch (error) {
    t.match(
      String(error),
      /modified after loading/,
      'an older copy is refused'
    );
  }
  t.equal(await used(), 6, 'so the count stays');
  await doc.cancel();
  await fyo.db.update(ModelNameEnum.CouponCode, { name: 'SPRING', used: 0 });
});

test('300: two rows with the same coupon both count', async (t) => {
  // The page refuses a second row of it; an older sale can hold one.
  const doc = await sale();
  doc.coupons = [doc.coupons![0], doc.coupons![0]];
  await doc.updateUsedCountOfCoupons();
  t.equal(await used(), 2, 'two uses');
  await doc.reduceUsedCountOfCoupons();
  t.equal(await used(), 0, 'and none once they are taken back');
});

test('300: a return leaves the count of its sale', async (t) => {
  const doc = await sale();
  await doc.submit();
  t.equal(await used(), 1, 'the sale is a use');
  const back = (await doc.getReturnDoc()) as SalesInvoice;
  back.returnReason = 'Sent back';
  back.date = new Date('2024-02-11');
  await back.sync();
  await back.submit();
  t.equal(back.coupons?.length ?? 0, 0, 'the return carries no coupon');
  t.equal(await used(), 1, 'the coupon stays used');
  await back.cancel();
  t.equal(await used(), 1, 'and after the return is cancelled');
});

closeTestFyo(fyo, __filename);
