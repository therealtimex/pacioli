/**
 * Issue 322: a sale with many lines on price rules is drafted without working
 * out the rules of the whole sale again for each line. Counted in look-ups of
 * a rule, not in seconds, so that a slow machine can't fail it. The prices and
 * the stored rule rows are the ones of before. Made-up names and figures.
 */
import { DocValueMap } from 'fyo/core/types';
import { getPricingRule } from 'models/helpers';
import { getItem, getStockMovement } from 'models/inventory/tests/helpers';
import { MovementTypeEnum } from 'models/inventory/types';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const pesa = (value: number) => fyo.pesa(value);
let made = 0;
async function newItem(rate = 100) {
  const name = `Mug ${++made}`;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, getItem(name, rate, false))
    .sync();
  return name;
}

async function rule(items: string[], values: DocValueMap) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.PricingRule, {
    title: `Rule ${++made}`,
    isEnabled: true,
    discountType: 'Price Discount',
    priority: '1',
    appliedItems: items.map((item) => ({ item })),
    ...values,
  });
  await doc.sync();
}

const line = (item: string, quantity = 1, rate = 100) => ({
  item,
  quantity,
  rate: pesa(rate),
});
type Line = ReturnType<typeof line>;
const draft = () =>
  fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2024-02-10',
    party: 'Daisy',
    account: 'Debtors',
  }) as SalesInvoice;

const save = async (doc: SalesInvoice) => {
  await doc.runFormulas();
  await doc.sync();
};
/** Read again, as another session or a restart would. */
async function again(doc: SalesInvoice) {
  fyo.doc.removeFromCache(doc.schemaName, doc.name!);
  return (await fyo.doc.getDoc(doc.schemaName, doc.name!)) as SalesInvoice;
}
/** What each line comes to, before tax. */
const amounts = (doc: SalesInvoice) =>
  doc.items!.map((l) =>
    l.itemDiscountedTotal && !l.itemDiscountedTotal.isZero()
      ? l.itemDiscountedTotal.float
      : l.amount!.float
  );

test('322: setup', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Daisy',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  t.end();
});

const OFF = { priceDiscountType: 'rate', discountRate: pesa(90) };

/** How often a rule is looked up while `work` runs. */
async function lookups(work: () => Promise<unknown>) {
  const { db } = fyo;
  const getAll = db.getAll;
  let count = 0;
  db.getAll = async function (this: typeof db, ...args) {
    if (args[0] === ModelNameEnum.PricingRuleItem) count++;
    return await getAll.apply(this, args);
  };
  try {
    await work();
  } finally {
    db.getAll = getAll;
  }
  return count;
}

for (const [what, same] of [
  ['different items', false],
  ['one item', true],
] as const)
  test(`322: the look-ups for many lines of ${what}`, async (t) => {
    const items: string[] = [];
    for (let i = 0; i < 20; i++)
      items.push(same && i ? items[0] : await newItem());
    await rule(same ? [items[0]] : items, OFF);
    const [step, each]: number[][] = [[], []];
    for (const n of [5, 10, 20]) {
      const lines = items.slice(0, n).map((i) => line(i));
      const whole = draft();
      step.push(await lookups(() => whole.set('items', lines)));
      await save(whole);
      t.equal((await again(whole)).grandTotal!.float, 90 * n, `${n} lines`);
      const grown = draft();
      for (const l of lines.slice(1)) await grown.append('items', l);
      each.push(await lookups(() => grown.append('items', lines[0])));
      t.equal(grown.pricingRuleDetail?.length, n, 'a rule row for each');
    }
    const two = [10, 20, 40];
    t.deepEqual(step, two, 'in one step: two for each line');
    t.deepEqual(each, two, 'and as many when one line is added');
  });

test('322: the rule rows are stored as before', async (t) => {
  const [mug, cup] = [await newItem(), await newItem()];
  await rule([mug, cup], OFF);
  const doc = draft();
  await doc.set('items', [line(mug), line(cup), line(cup)]);
  await save(doc);
  const rows = await fyo.db.getAllRaw(ModelNameEnum.PricingRuleDetail, {
    fields: [
      'idx',
      'parent',
      'parentSchemaName',
      'parentFieldname',
      'referenceItem',
      'referenceName',
    ],
    filters: { parent: doc.name! },
    orderBy: 'idx',
    order: 'asc',
  });
  const [{ name: referenceName }] = await fyo.db.getAllRaw('PricingRule', {
    filters: { title: `Rule ${made}` },
  });
  t.deepEqual(
    rows,
    [mug, cup, cup].map((referenceItem, idx) => ({
      idx,
      parent: doc.name,
      parentSchemaName: 'SalesInvoice',
      parentFieldname: 'pricingRuleDetail',
      referenceItem,
      referenceName,
    }))
  );
});

// A line's unit is always its item's own, so this can't be drafted; the
// function must hold if it ever can: a rule can be for one unit only, and a
// line gets the first entry of its item, not one of its own.
test('322: one item in two units, asked for by item', async (t) => {
  const [cup, mug] = [await newItem(), await newItem()];
  await rule([cup, mug], OFF);
  const doc = draft();
  await doc.set(
    'items',
    [cup, mug, mug].map((i) => line(i))
  );
  for (const units of [
    ['Unit', 'Unit', 'Kg'],
    ['Unit', 'Kg', 'Unit'],
    ['Unit', 'Kg', 'Kg'],
  ]) {
    doc.items!.forEach((l, i) => (l.unit = units[i]));
    const all = (await getPricingRule(doc))!;
    const own = (await getPricingRule(doc, undefined, mug))!;
    const first = all.filter((r) => r.applyOnItem === mug).slice(0, 1);
    t.equal(first.length, units.lastIndexOf('Unit') ? 1 : 0, units.join());
    t.deepEqual(
      own.map((r) => [r.applyOnItem, r.pricingRule.name]),
      first.map((r) => [r.applyOnItem, r.pricingRule.name]),
      'the same as the first of the whole sale'
    );
  }
});

test('322: a free line of the same item is not counted', async (t) => {
  const mug = `Mug ${++made}`;
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(mug, 100, false)).sync();
  await fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
  const [location] = await fyo.db.getAllRaw('Location', { fields: ['name'] });
  const receipt = await getStockMovement(
    MovementTypeEnum.MaterialReceipt,
    new Date('2024-01-02'),
    [{ item: mug, to: location.name as string, quantity: 9, rate: 1 }],
    fyo
  );
  await receipt.sync();
  await receipt.submit();
  await rule([mug], {
    discountType: 'Product Discount',
    freeItem: mug,
    freeItemQuantity: 1,
    freeItemRate: pesa(0),
    freeItemUnit: 'Unit',
    minQuantity: 2,
    maxQuantity: 2,
  });
  const doc = draft();
  for (const l of [line(mug), line(mug)]) await doc.append('items', l);
  await save(doc);
  for (const terms of ['one', 'two']) {
    await doc.set('terms', terms);
    await doc.sync();
  }
  const free = (await again(doc)).items!.map((l) => !!l.isFreeItem);
  t.deepEqual(free, [false, false, true], 'two paid, one free, as two at most');
});

test("322: the price list's price counts before the item's", async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync('enablePriceList', true);
  for (const [listed, minAmount, comesTo] of [
    [60, 150, 60],
    [60, 110, 50],
  ]) {
    const mug = await newItem(100);
    await rule([mug], {
      priceDiscountType: 'rate',
      discountRate: pesa(50),
      minAmount: pesa(minAmount),
    });
    const priceList = `List ${++made}`;
    await fyo.doc
      .getNewDoc(ModelNameEnum.PriceList, {
        name: priceList,
        isEnabled: true,
        isSales: true,
        priceListItem: [{ item: mug, unit: 'Unit', rate: pesa(listed) }],
      })
      .sync();
    const doc = draft();
    await doc.set('priceList', priceList);
    for (let lines = 0; lines < 2; lines++) {
      await doc.append('items', {});
      await doc.items!.at(-1)!.set('item', mug);
      await doc.items!.at(-1)!.set('quantity', 1);
    }
    await save(doc);
    t.deepEqual(
      amounts(await again(doc)),
      [comesTo, comesTo],
      `2 at ${listed}, from ${minAmount}`
    );
  }
  await fyo.singles.AccountingSettings!.setAndSync('enablePriceList', false);
});

closeTestFyo(fyo, __filename);
