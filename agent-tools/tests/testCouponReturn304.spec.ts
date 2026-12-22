/**
 * Issue 304: a sale made with a coupon is returned at the till, and by the
 * agent, at the price that was paid, also when another rule covers the item.
 * The return carries no coupon. Goods a rule gave for free: the agent still
 * refuses. Names and amounts are made up.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleTillRequest } from '../till/tillHttp';
import { closedAtEnd, closingTest as test } from './returnsWithin';

/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'coupon-return-304-approver-token-0123456789';
let seq = 0;
const key = () => `coupon-304-${++seq}-abcdefgh`;

async function shop() {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const fyo = closedAtEnd(getTestFyo());
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Sample Coupon Co (synthetic)',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const add = async (schemaName: string, values: Any) =>
    await fyo.doc.getNewDoc(schemaName, values).sync();
  for (const name of ['Lamp', 'Bulb'])
    await add('Item', {
      name,
      rate: 100,
      unit: 'Unit',
      for: 'Both',
      itemType: 'Service',
    });
  await add('Party', {
    name: 'Daisy',
    role: 'Customer',
    defaultAccount: 'Debtors',
  });
  const dates = { validFrom: '2026-01-01', validTo: '2099-12-31' };
  const rule = async (values: Any) =>
    await add('PricingRule', {
      appliedItems: [{ item: 'Lamp' }],
      discountType: 'Price Discount',
      ...dates,
      ...values,
    });
  const half = await rule({
    title: 'Half',
    isCouponCodeBased: true,
    priceDiscountType: 'rate',
    discountRate: fyo.pesa(50),
    priority: '3',
  });
  // Covers the lamp too, but the coupon's rule comes first.
  await rule({
    title: 'Ten percent',
    isCouponCodeBased: false,
    priceDiscountType: 'percentage',
    discountPercentage: 10,
    priority: '1',
  });
  await add('CouponCode', {
    name: 'HALF',
    couponName: 'HALF',
    isEnabled: true,
    pricingRule: half.name,
    maximumUse: 50,
    used: 0,
    ...dates,
  });
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
  });
  const sale = async (item: string, coupon?: string) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Daisy',
      account: 'Debtors',
      date: new Date(),
    }) as Any;
    await doc.append('items', { item, quantity: 2, rate: fyo.pesa(100) });
    if (coupon) await doc.append('coupons', { coupons: coupon });
    // As the page does: a free item is added at save for a rule found before.
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const used = async () =>
    ((await fyo.db.getAllRaw('CouponCode', { fields: ['used'] })) as Any[])[0]
      .used;
  const back = async (against: string) =>
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'grandTotal'],
        filters: { returnAgainst: against },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((r) => Number(r.grandTotal));
  const note = async (invoice: string, lines?: Any) =>
    (
      await invokeAgentTool(fyo, 'create_draft_credit_note', {
        idempotencyKey: key(),
        agentId: 'agent',
        reason: 'test',
        invoiceType: 'SalesInvoice',
        invoice,
        date: toCalendarDate(new Date()),
        returnReason: 'Sent back',
        ...(lines ? { lines } : {}),
      })
    ).result as Any;
  return { fyo, add, rule, sale, used, back, note };
}

test('304: the till returns a sale made with a coupon', async (t) => {
  const { fyo, add, sale, used, back } = await shop();
  const sold = await sale('Lamp', 'HALF');
  t.equal(sold.grandTotal.float, 100, 'two at half price');
  await add('Location', { name: 'Desk' });
  await add('POSProfile', { name: 'Front', inventory: 'Desk' });
  const till = async (parts: string[], body: Any) =>
    (await handleTillRequest(
      {
        method: 'POST',
        parts,
        body: { idempotencyKey: key(), ...body },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
  const opened = await till([], {
    openedBy: 'Mai',
    openingCount: [{ denomination: '100', count: 5 }],
    till: 'Front',
  });
  const giveBack = async (quantity: number) =>
    await till([opened.payload.session.name, 'returns'], {
      draftedBy: 'Mai',
      returnAgainst: sold.name,
      lines: [{ item: 'Lamp', quantity }],
      refundMethod: 'Cash',
    });
  const one = await giveBack(1);
  t.equal(one.status, 200, JSON.stringify(one.payload.error ?? 'recorded'));
  t.deepEqual(await back(sold.name), [-50], 'one back at the price paid');
  t.equal((await giveBack(1)).status, 200, 'then the other');
  t.deepEqual(await back(sold.name), [-50, -50], 'the sale and no more');
  t.equal(
    (await fyo.db.getAllRaw('AppliedCouponCodes', { fields: ['parent'] }))
      .length,
    1,
    'only the sale carries the coupon'
  );
  t.equal(await used(), 1, 'one use, the sale’s');
});

test('304: the agent returns it too, and a sale with a rule', async (t) => {
  const { sale, used, back, note } = await shop();
  const sold = await sale('Lamp', 'HALF');
  await note(sold.name, [{ item: 'Lamp', quantity: '1' }]);
  await note(sold.name);
  t.deepEqual(await back(sold.name), [-50, -50], 'one, then the rest');
  t.equal(await used(), 1, 'the use stays');

  const ruled = await sale('Lamp');
  t.equal(ruled.grandTotal.float, 180, 'without the coupon: ten percent off');
  await note(ruled.name, [{ item: 'Lamp', quantity: '1' }]);
  t.deepEqual(await back(ruled.name), [-90], 'its price too');
});

test('304: goods a rule gave for free: the agent refuses', async (t) => {
  const { fyo, add, rule, sale, note, back } = await shop();
  // Given only when it is in stock.
  await fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await add('Item', {
    name: 'Shade',
    rate: 5,
    unit: 'Unit',
    for: 'Both',
    trackItem: true,
  });
  const received = (await add('StockMovement', {
    movementType: 'MaterialReceipt',
    date: new Date(),
    items: [{ item: 'Shade', toLocation: 'Stores', quantity: 9, rate: 5 }],
  })) as Any;
  await received.submit();
  await rule({
    title: 'A shade with your bulbs',
    appliedItems: [{ item: 'Bulb' }],
    discountType: 'Product Discount',
    isCouponCodeBased: false,
    freeItem: 'Shade',
    freeItemQuantity: 1,
    freeItemUnit: 'Unit',
    freeItemRate: 0,
    priority: '1',
  });
  const sold = await sale('Bulb');
  t.ok(
    sold.items.some((r: Any) => r.isFreeItem),
    'the sale has a free shade'
  );
  try {
    await note(sold.name, [{ item: 'Bulb', quantity: '1' }]);
    t.fail('it was drafted');
  } catch (error) {
    t.ok(error instanceof AgentToolError, 'refused');
    t.match(
      String(error),
      /gave for free \(Shade × 1\)/,
      'and says why, naming the goods'
    );
    t.equal(
      (error as AgentToolError).details?.reason,
      'RETURN_FREE_GOODS',
      'with a reason of its own'
    );
  }
  t.deepEqual(await back(sold.name), [], 'nothing was saved');
});
