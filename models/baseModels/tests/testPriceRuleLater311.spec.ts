/**
 * Issue 311: a sale saved before a price rule covered its item, while price
 * rules were off (it never ended) or on. Saving, posting, paying or
 * cancelling it ends, and keeps its price; only a change of its lines or
 * coupons asks for the rules again. Made-up names and figures.
 */
import { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { getItem } from 'models/inventory/tests/helpers';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { Payment } from '../Payment/Payment';
import { PurchaseInvoice } from '../PurchaseInvoice/PurchaseInvoice';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

/** Whether `run` ends: without the correction a save reads for ever. */
async function ends(t: Test, run: () => Promise<unknown>) {
  const db = fyo.db as unknown as Record<string, unknown>;
  const names = ['getAllRaw', 'getAll', 'get'];
  let reads = 0;
  for (const name of names) {
    const method = db[name] as (...a: unknown[]) => unknown;
    db[name] = (...args: unknown[]) => {
      if (++reads > 4000) throw new Error('stopped');
      return method.apply(fyo.db, args);
    };
  }
  let why = '';
  try {
    await run();
  } catch (error) {
    why = (error as Error).message;
  } finally {
    for (const name of names) delete db[name];
  }
  // Counted: a formula keeps the error to itself.
  t.deepEqual([reads > 4000, why], [false, ''], 'it ends, without an error');
}

const turn = (on: boolean) =>
  fyo.singles.AccountingSettings!.setAndSync('enablePricingRule', on);
/** Whether price rules are on while the sales of a test are drafted. */
let rulesFirst = false;
let made = 0;
async function newItem() {
  const name = `Mug ${++made}`;
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(name, 100, false)).sync();
  return name;
}

async function sale(item: string, on = rulesFirst, schema = 'Sales') {
  await turn(on);
  const doc = fyo.doc.getNewDoc(
    schema === 'Sales' ? ModelNameEnum.SalesInvoice : schema,
    { date: '2024-02-10', party: 'Daisy', account: 'Debtors' }
  ) as SalesInvoice;
  await doc.append('items', { item, quantity: 4, rate: fyo.pesa(100) });
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

const AT_90 = { priceDiscountType: 'rate', discountRate: fyo.pesa(90) };
const KINDS: [string, DocValueMap, number][] = [
  ['a rate', AT_90, 360],
  [
    'a percentage',
    { priceDiscountType: 'percentage', discountPercentage: 10 },
    360,
  ],
  [
    'an amount',
    { priceDiscountType: 'amount', discountAmount: fyo.pesa(10) },
    360,
  ],
];
async function rule(item: string, values: DocValueMap = AT_90) {
  await turn(true);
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

/** Read again, as another session or a restart would. */
async function again(doc: SalesInvoice) {
  fyo.doc.removeFromCache(doc.schemaName, doc.name!);
  return (await fyo.doc.getDoc(doc.schemaName, doc.name!)) as SalesInvoice;
}
const seen = (doc: SalesInvoice) => [
  doc.grandTotal!.float,
  doc.pricingRuleDetail?.length ?? 0,
  doc.items!.length,
];

test('311: setup', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Daisy',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Potter',
      role: 'Supplier',
      defaultAccount: 'Creditors',
    })
    .sync();
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  t.end();
});

for (const first of [false, true]) {
  test(`311: price rules ${first ? 'on' : 'off'} while drafting`, (t) => {
    rulesFirst = first;
    t.end();
  });
  for (const [kind, values, total] of KINDS)
    test(`311: posted after a rule of ${kind} was made`, async (t) => {
      const item = await newItem();
      const draft = await sale(item);
      await rule(item, values);
      const doc = await again(draft);
      await ends(t, () => doc.submit());
      t.ok(doc.submitted, 'posted');
      t.deepEqual(seen(await again(doc)), [400, 0, 1], 'at its own price');
      const next = await sale(item, true);
      t.deepEqual(seen(next), [total, 1, 1], 'a new draft has the rule');
      await next.submit();
      t.equal(next.grandTotal!.float, total, 'and posts with it');
    });

  test('311: goods given free by a later rule are not added', async (t) => {
    const item = await newItem();
    const gift = await newItem();
    const draft = await sale(item);
    await rule(item, {
      discountType: 'Product Discount',
      freeItem: gift,
      freeItemQuantity: 1,
      freeItemUnit: 'Unit',
      freeItemRate: fyo.pesa(0),
    });
    const doc = await again(draft);
    await ends(t, () => doc.submit());
    t.ok(doc.submitted, 'posted');
    t.deepEqual(seen(await again(doc)), [400, 0, 1]);
  });

  test('311: a draft saved with a note keeps its price; a changed line asks', async (t) => {
    const item = await newItem();
    const draft = await sale(item);
    await rule(item);
    const doc = await again(draft);
    await doc.set('terms', 'Collect on Friday');
    await ends(t, () => doc.sync());
    const stored = await again(doc);
    t.equal(stored.terms, 'Collect on Friday', 'saved');
    t.deepEqual(seen(stored), [400, 0, 1], 'at its price');
    await ends(t, () => stored.items![0].set('quantity', 5));
    await ends(t, () => stored.sync());
    t.equal(seen(await again(stored))[1], 1, 'the rule is asked for then');
  });

  test('311: posted sales, then the rule: paid, and cancelled', async (t) => {
    const item = await newItem();
    const [paid, gone] = [await sale(item), await sale(item)];
    for (const doc of [paid, gone]) await doc.submit();
    await rule(item);
    const invoice = await again(paid);
    const payment = invoice.getPayment() as Payment;
    await payment.set({
      paymentAccount: 'Cash',
      paymentMethod: 'Cash',
      date: '2024-02-12',
    });
    await payment.sync();
    await ends(t, () => payment.submit());
    t.ok(payment.submitted, 'the payment posts');
    t.ok((await again(paid)).outstandingAmount!.isZero(), 'it is paid');
    const doc = await again(gone);
    await ends(t, () => doc.cancel());
    t.ok((await again(gone)).cancelled, 'the other is cancelled');
  });

  test('311: a rule changed or turned off, two rules, and a coupon', async (t) => {
    const item = await newItem();
    const old = await rule(item);
    const [changed, off] = [await sale(item, true), await sale(item, true)];
    await old.setAndSync('discountRate', fyo.pesa(80));
    const one = await again(changed);
    await ends(t, () => one.submit());
    t.deepEqual(seen(one), [360, 1, 1], 'the price it was given');
    await old.setAndSync('isEnabled', false);
    const two = await again(off);
    await ends(t, () => two.submit());
    t.deepEqual(seen(two), [360, 1, 1], 'also when it is off');

    const both = await newItem();
    const draft = await sale(both);
    await rule(both, { ...AT_90, priority: '1' });
    await rule(both, {
      priceDiscountType: 'rate',
      discountRate: fyo.pesa(70),
      priority: '2',
    });
    const three = await again(draft);
    await ends(t, () => three.submit());
    t.deepEqual(seen(three), [400, 0, 1], 'two rules made since');
    t.equal(
      (await sale(both, true)).pricingRuleDetail?.length,
      1,
      'a new one has one'
    );

    const mug = await newItem();
    const code = mug.toUpperCase();
    const plain = await sale(mug);
    const withCode = await rule(mug, { ...AT_90, isCouponCodeBased: true });
    await fyo.doc
      .getNewDoc(ModelNameEnum.CouponCode, {
        name: code,
        isEnabled: true,
        couponName: code,
        pricingRule: withCode.name,
        maximumUse: 9,
        used: 0,
        validFrom: '2024-02-01',
        validTo: '2024-02-29',
      })
      .sync();
    const four = await again(plain);
    await ends(t, () => four.append('coupons', { coupons: code }));
    await ends(t, () => four.sync());
    const stored = await again(four);
    t.deepEqual(
      [stored.coupons?.length, seen(stored)[1]],
      [1, 1],
      'a coupon given later brings its rule'
    );
    await ends(t, () => stored.submit());
    t.ok(stored.submitted, 'and it posts');
  });

  test('311: a quote, and a sale made in one step', async (t) => {
    const item = await newItem();
    const quote = await sale(item, rulesFirst, ModelNameEnum.SalesQuote);
    await rule(item);
    const doc = await again(quote);
    await ends(t, () => doc.submit());
    t.ok(doc.submitted, 'the quote is submitted');
    t.equal(doc.grandTotal!.float, 400, 'at its price');
    const whole = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      date: '2024-02-10',
      party: 'Daisy',
      account: 'Debtors',
      items: [{ item, quantity: 4, rate: fyo.pesa(100) }],
    }) as SalesInvoice;
    await ends(t, () => whole.sync());
    const stored = await again(whole);
    t.equal(seen(stored)[1], 1, 'with the rule that stood');
  });
}

test('311: each line added to a new draft gets its rule', async (t) => {
  const [one, two] = [await newItem(), await newItem()];
  await rule(one);
  await rule(two);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;
  for (const item of [one, two])
    await doc.append('items', { item, quantity: 4, rate: fyo.pesa(100) });
  await doc.sync();
  t.deepEqual(seen(await again(doc)), [720, 2, 2], 'both');
});

test('311: an item on two lines keeps the price it had before', async (t) => {
  const [mug, cup] = [await newItem(), await newItem()];
  const off = { priceDiscountType: 'amount', discountAmount: fyo.pesa(10) };
  await rule(mug, off);
  await rule(cup, off);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;
  for (const item of [mug, mug, cup])
    await doc.append('items', { item, quantity: 1, rate: fyo.pesa(100) });
  await doc.sync();
  t.equal((await again(doc)).grandTotal!.float, 270, 'ten off on each line');
});

test('311: a bill has no price rules', async (t) => {
  await turn(false);
  const item = await newItem();
  const bill = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    date: '2024-02-10',
    party: 'Potter',
    account: 'Creditors',
  }) as PurchaseInvoice;
  await bill.append('items', { item, quantity: 4, rate: fyo.pesa(100) });
  await bill.sync();
  await rule(item);
  await ends(t, () => bill.submit());
  t.deepEqual([bill.submitted, bill.grandTotal!.float], [true, 400]);
});

closeTestFyo(fyo, __filename);
