/**
 * Issue 313: a sale with one item on several lines gets what it would get with
 * that item on one line of the whole quantity. Each line has the item's price
 * rule, in whatever order and way the lines were made. Made-up names and
 * figures.
 */
import { DocValueMap } from 'fyo/core/types';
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

/** Each takes 10 off 100. */
const KINDS: Record<string, DocValueMap> = {
  'a rate': { priceDiscountType: 'rate', discountRate: pesa(90) },
  'a percentage': { priceDiscountType: 'percentage', discountPercentage: 10 },
  'an amount': { priceDiscountType: 'amount', discountAmount: pesa(10) },
};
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
/** The ways a sale's lines come together. */
const WAYS: Record<string, (lines: Line[]) => Promise<SalesInvoice>> = {
  'in one step': async (lines) => {
    const doc = draft();
    await doc.set('items', lines);
    await save(doc);
    return doc;
  },
  'one by one': async (lines) => {
    const doc = draft();
    for (const l of lines) await doc.append('items', l);
    await save(doc);
    return doc;
  },
  'one by one, saved each time': async (lines) => {
    const doc = draft();
    for (const l of lines) {
      await doc.append('items', l);
      await save(doc);
    }
    return doc;
  },
  'one by one, then saved twice more': async (lines) => {
    const doc = draft();
    for (const l of lines) await doc.append('items', l);
    await save(doc);
    for (const terms of ['one', 'two']) {
      await doc.set('terms', terms);
      await doc.sync();
    }
    return doc;
  },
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

test('313: setup', async (t) => {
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

for (const [kind, values] of Object.entries(KINDS))
  for (const [way, make] of Object.entries(WAYS))
    test(`313: ${kind}, lines made ${way}`, async (t) => {
      for (const shape of [
        'aa',
        'aaa',
        'aba',
        'aab',
        'baa',
        'abab',
        'aaabbb',
      ]) {
        const items: Record<string, string> = {
          a: await newItem(),
          b: await newItem(),
        };
        await rule([items.a], values);
        await rule([items.b], values);
        const doc = await make([...shape].map((c) => line(items[c])));
        const stored = await again(doc);
        t.deepEqual(
          amounts(stored),
          [...shape].map(() => 90),
          `${shape}: ten off each line`
        );
        t.equal(stored.grandTotal!.float, 90 * shape.length);
        t.equal(
          stored.pricingRuleDetail?.length,
          shape.length,
          'the rule is recorded once for each line'
        );
        await stored.submit();
        t.equal(stored.grandTotal!.float, 90 * shape.length, 'posted so');
      }
    });

test('313: a rule from three on counts all lines of the item', async (t) => {
  const item = await newItem();
  await rule([item], { ...KINDS['a rate'], minQuantity: 3 });
  const doc = draft();
  const totals: number[] = [];
  const look = async () => {
    await save(doc);
    totals.push((await again(doc)).grandTotal!.float);
  };
  await doc.append('items', line(item));
  await doc.append('items', line(item));
  await look();
  await doc.append('items', line(item));
  await look();
  await doc.items![0].set('quantity', 2);
  await look();
  t.deepEqual(totals, [200, 270, 360], 'two, three and four');
});

// The item has no price of its own, so its lines' prices are counted.
test('313: a rule’s smallest amount is met by the lines together', async (t) => {
  for (const [least, total] of [
    [250, 234],
    [270, 260],
  ]) {
    const item = await newItem(0);
    await rule([item], { ...KINDS['a percentage'], minAmount: pesa(least) });
    // 100 and 2 × 80 are 260. At one line's price, 3 are 300, or 240.
    for (const lines of [
      [line(item, 1, 100), line(item, 2, 80)],
      [line(item, 2, 80), line(item, 1, 100)],
    ]) {
      const doc = await WAYS['one by one'](lines);
      t.equal(
        (await again(doc)).grandTotal!.float,
        total,
        `from ${least}: ${total < 260 ? 'both lines' : 'neither'}`
      );
    }
  }
});

test('313: a line taken out leaves the others their rule', async (t) => {
  const [mug, cup] = [await newItem(), await newItem()];
  await rule([mug, cup], KINDS['an amount']);
  const doc = await WAYS['one by one'](
    [mug, cup, mug, mug].map((i) => line(i))
  );
  await doc.remove('items', 0);
  await save(doc);
  t.deepEqual(amounts(await again(doc)), [90, 90, 90]);
});

test('313: returned in part, then the rest, at what was paid', async (t) => {
  const item = await newItem();
  await rule([item], KINDS['an amount']);
  const sale = await WAYS['one by one']([line(item, 2), line(item, 1)]);
  await sale.submit();
  t.equal(sale.grandTotal!.float, 270);
  const back: number[] = [];
  for (const quantity of [1, 2]) {
    const note = (await (await again(sale)).getReturnDoc()) as SalesInvoice;
    if (quantity === 1) {
      while (note.items!.length > 1) await note.remove('items', 1);
      await note.items![0].set('quantity', -1);
    }
    await note.set('returnReason', 'Not needed');
    await save(note);
    await note.submit();
    back.push(note.grandTotal!.float);
  }
  t.deepEqual(back, [-90, -180]);
});

/*
 * Goods a rule gives for free. Pacioli makes no such rules and approves no
 * such sale; a file from Frappe Books can have them.
 */
async function pensInStock(quantity: number) {
  const name = `Pen ${++made}`;
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(name, 5, false)).sync();
  const [location] = await fyo.db.getAllRaw('Location', { fields: ['name'] });
  const receipt = await getStockMovement(
    MovementTypeEnum.MaterialReceipt,
    new Date('2024-01-02'),
    [{ item: name, to: location.name as string, quantity, rate: 1 }],
    fyo
  );
  await receipt.sync();
  await receipt.submit();
  return name;
}
const gives = (freeItem: string, values: DocValueMap = {}) => ({
  discountType: 'Product Discount',
  freeItem,
  freeItemQuantity: 1,
  freeItemRate: pesa(0),
  freeItemUnit: 'Unit',
  ...values,
});
const EACH = { isRecursive: true, recurseEvery: 1 };
const EVERY_TWO = {
  isRecursive: true,
  recurseEvery: 2,
  roundFreeItemQty: true,
};
const pens = (doc: SalesInvoice) =>
  doc.items!.filter((l) => l.isFreeItem).map((l) => l.quantity);

/** What it is, the rule, pens in stock, mugs on each line, the free pens. */
const FREE: [string, DocValueMap, number, number[], number[]][] = [
  ['buy a mug', {}, 9, [2], [1]],
  ['buy a mug', {}, 9, [1, 1], [1]],
  ['buy a mug', {}, 9, [1, 1, 1], [1]],
  ['buy three', { minQuantity: 3 }, 9, [1, 1], []],
  ['buy three', { minQuantity: 3 }, 9, [1, 1, 1], [1]],
  ['three at most', { maxQuantity: 3 }, 9, [2, 2], []],
  ['a pen for each', EACH, 9, [3, 1], [4]],
  ['a pen for each, three left', EACH, 3, [3, 1], []],
  ['a pen for each, three left', EACH, 3, [4], []],
  ['a pen for every two', EVERY_TWO, 9, [1, 1], [1]],
  ['a pen for every two', EVERY_TWO, 9, [1], []],
];
for (const [way, make] of Object.entries(WAYS))
  test(`313: goods for free, lines made ${way}`, async (t) => {
    await fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
    for (const [what, values, stock, mugs, given] of FREE) {
      const [mug, pen] = [await newItem(), await pensInStock(stock)];
      await rule([mug], gives(pen, values));
      const doc = await again(await make(mugs.map((q) => line(mug, q))));
      t.deepEqual(pens(doc), given, `${what}: ${mugs.join(' + ')}`);
    }
  });

test('313: one rule for two items gives its goods for each item', async (t) => {
  const [mug, cup] = [await newItem(), await newItem()];
  await rule([mug, cup], gives(await pensInStock(9)));
  const doc = await WAYS['one by one']([mug, cup, mug].map((i) => line(i)));
  t.deepEqual(pens(await again(doc)), [1, 1]);
});

test('313: free goods follow the lines, and the posted sale and its return', async (t) => {
  const mug = await newItem();
  await rule([mug], gives(await pensInStock(9)));
  const doc = await WAYS['one by one']([line(mug), line(mug), line(mug)]);
  const seen = [pens(await again(doc))];
  for (let left = 2; left > 0; left--) {
    await doc.remove('items', 0);
    await save(doc);
    seen.push(pens(await again(doc)));
  }
  t.deepEqual(seen, [[1], [1], [1]], 'one, while there is a mug');

  // As an older version could leave it: without its pen.
  const free = (await again(doc)).items!.find((l) => l.isFreeItem)!;
  await fyo.db.delete(ModelNameEnum.SalesInvoiceItem, free.name!);
  const old = await again(doc);
  t.deepEqual(pens(old), [], 'an old draft');
  await old.set('terms', 'Saved again');
  await old.sync();
  t.deepEqual(pens(await again(old)), [1], 'has it when saved again');

  await old.submit();
  t.deepEqual(pens(await again(old)), [1], 'posted with it');
  const note = (await (await again(old)).getReturnDoc()) as SalesInvoice;
  await note.set('returnReason', 'Not needed');
  await note.sync();
  await note.submit();
  t.deepEqual(pens(await again(note)), [-1], 'and it comes back');
});

closeTestFyo(fyo, __filename);
