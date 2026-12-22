/**
 * Pacioli (lead core2-task r9 item 5): three Frappe Books stock-line
 * behaviours verifier-2 noted.
 *
 * - 5a: the stock quantity edited directly on a line in another unit:
 *   upstream copied it into the line's quantity in that unit (7 units = 7
 *   Box). Now quantity ÷ factor at the unit's minor unit (whole for a whole
 *   unit), or the line is refused at save naming the row.
 * - 5b: the stock unit itself as the line's unit: allowed at factor 1 with
 *   no conversion row (upstream refused it on receipts and shipments).
 * - 5c: a cancelled return no longer blocks cancelling its receipt; a
 *   posted one still does.
 *
 * Widget: stock unit Unit; Box = 10 (whole); Third = 3 (not whole). Rope:
 * stock unit Meter (not whole); Third = 3. All names and figures are made
 * up (rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

const fyo = getTestFyo();

test('setup', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Line Widget Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc.getNewDoc('UOM', { name: 'Box', isWhole: true }).sync();
  await fyo.doc.getNewDoc('UOM', { name: 'Third', isWhole: false }).sync();
  await fyo.doc.getNewDoc('Location', { name: 'Yard' }).sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Widget Supplier',
      role: 'Supplier',
      defaultAccount: 'Creditors',
    })
    .sync();
  const item = fyo.doc.getNewDoc('Item', {
    name: 'Widget',
    rate: 10,
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
  });
  await item.append('uomConversions', { uom: 'Box', conversionFactor: 10 });
  await item.append('uomConversions', { uom: 'Third', conversionFactor: 3 });
  await item.sync();
  // Meter is one of the default units.
  await fyo.db.update('UOM', { name: 'Meter', isWhole: false });
  const rope = fyo.doc.getNewDoc('Item', {
    name: 'Rope',
    unit: 'Meter',
    rate: 2,
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
  });
  await rope.append('uomConversions', { uom: 'Third', conversionFactor: 3 });
  await rope.sync();
  await fyo.singles.AccountingSettings?.setAndSync({ enableInventory: true });
  t.pass('Widget: Box 10 (whole), Third 3 (not whole); Rope in Meter: Third 3');
});

async function entries(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['quantity'],
      filters: { referenceName: name },
    })) as { quantity: number }[]
  ).map((r) => Number(r.quantity));
}

async function receiptLine(schemaName: 'PurchaseReceipt' | 'StockMovement') {
  const doc = fyo.doc.getNewDoc(
    schemaName,
    schemaName === 'StockMovement'
      ? { movementType: 'MaterialReceipt', date: '2026-03-02' }
      : { party: 'Widget Supplier', date: '2026-03-02' }
  );
  await doc.append(
    'items',
    schemaName === 'StockMovement'
      ? { item: 'Widget', toLocation: 'Yard', rate: fyo.pesa(1) }
      : { item: 'Widget', location: 'Yard', rate: fyo.pesa(1) }
  );
  return { doc, row: (doc.items as Doc[])[0] };
}

const lineOf = (row: Doc) => [
  row.transferUnit,
  row.transferQuantity,
  row.unitConversionFactor,
  row.quantity,
];

for (const schemaName of ['PurchaseReceipt', 'StockMovement'] as const) {
  test(`5a ${schemaName}: 30 units entered on a Box line is 3 Box; posts 30`, async (t) => {
    const { doc, row } = await receiptLine(schemaName);
    await row.set('transferUnit', 'Box');
    await row.set('transferQuantity', 1);
    t.deepEqual(lineOf(row), ['Box', 1, 10, 10], '1 Box = 10 units');
    await row.set('quantity', 30);
    t.deepEqual(lineOf(row), ['Box', 3, 10, 30], '30 units = 3 Box');
    await doc.sync();
    await doc.submit();
    t.deepEqual(await entries(doc.name!), [30], 'posts 30');
  });

  test(`5a ${schemaName}: 7 units on a Box line doesn't divide: refused at save, naming the row`, async (t) => {
    const { doc, row } = await receiptLine(schemaName);
    await row.set('transferUnit', 'Box');
    await row.set('transferQuantity', 1);
    await row.set('quantity', 7);
    let error = '';
    try {
      await doc.sync();
    } catch (e) {
      error = String((e as Error).message);
    }
    t.equal(
      error,
      "Row 1: 7 Unit doesn't divide into Box (1 Box = 10 Unit, to 0 decimals). Enter the line's quantity in Box, or a multiple of 10 Unit.",
      `refused: ${error}`
    );
    t.notOk(
      doc.name && (await fyo.db.exists(schemaName, doc.name)),
      'not saved'
    );
  });
}

test('5a: a stock unit that is not whole, at the minor unit of the line unit: 4.5 m = 1.5 Third; 5 m refused (1.67 × 3 is not 5)', async (t) => {
  const { doc, row } = await receiptLine('PurchaseReceipt');
  await row.set('item', 'Rope');
  await row.set('transferUnit', 'Third');
  await row.set('transferQuantity', 1);
  t.deepEqual(lineOf(row), ['Third', 1, 3, 3], '1 Third = 3 m');
  await row.set('quantity', 4.5);
  t.deepEqual(lineOf(row), ['Third', 1.5, 3, 4.5], '4.5 m = 1.5 Third');
  await row.set('quantity', 5);
  let error = '';
  try {
    await doc.sync();
  } catch (e) {
    error = String((e as Error).message);
  }
  t.ok(
    error.startsWith(
      "Row 1: 5 Meter doesn't divide into Third (1 Third = 3 Meter, to 2 decimals)"
    ),
    `5 m refused: ${error}`
  );
});

test('5a: on a whole stock unit, 7 units on a Third line: refused (2.33 × 3 is not 7)', async (t) => {
  const { doc, row } = await receiptLine('PurchaseReceipt');
  await row.set('transferUnit', 'Third');
  await row.set('transferQuantity', 2);
  await row.set('quantity', 7);
  let error = '';
  try {
    await doc.sync();
  } catch (e) {
    error = String((e as Error).message);
  }
  t.ok(
    error.startsWith("Row 1: 7 Unit doesn't divide into Third"),
    `refused: ${error}`
  );
});

test('5b: the stock unit itself as the line unit, with no row: allowed at factor 1', async (t) => {
  const { doc, row } = await receiptLine('PurchaseReceipt');
  await row.set('transferUnit', 'Box');
  await row.set('transferQuantity', 2);
  let error = '';
  try {
    await row.set('transferUnit', 'Unit');
  } catch (e) {
    error = String((e as Error).message);
  }
  t.equal(error, '', 'Unit accepted (no conversion row for it)');
  await row.set('transferQuantity', 4);
  t.deepEqual(lineOf(row), ['Unit', 4, 1, 4], '4 Unit at factor 1');
  await doc.sync();
  await doc.submit();
  t.deepEqual(await entries(doc.name!), [4], 'posts 4');
  let other = '';
  try {
    const { row: r2 } = await receiptLine('PurchaseReceipt');
    await r2.set('transferUnit', 'Pallet');
  } catch (e) {
    other = String((e as Error).message);
  }
  t.ok(/Pallet/.test(other), `a unit with no row is still refused: ${other}`);
});

async function postedReceipt(quantity: number) {
  const { doc, row } = await receiptLine('PurchaseReceipt');
  await row.set('quantity', quantity);
  await doc.sync();
  await doc.submit();
  return doc as StockTransfer;
}

async function cancelError(doc: Doc) {
  try {
    fyo.doc.removeFromCache(doc.schemaName, doc.name!);
    await (await fyo.doc.getDoc(doc.schemaName, doc.name)).cancel();
  } catch (e) {
    // A refused cancel leaves the cached document marked cancelled (the
    // server's write path empties the cache on an error).
    fyo.doc.removeFromCache(doc.schemaName, doc.name!);
    return String((e as Error).message);
  }
  return '';
}

test('5c: a cancelled return no longer blocks cancelling its receipt; a posted one still does', async (t) => {
  const receipt = await postedReceipt(5);
  const ret = (await receipt.getReturnDoc()) as StockTransfer;
  await ret.sync();
  await ret.submit();
  // Issue 281: said with whatever else has to be cancelled first.
  const why = await cancelError(receipt);
  t.ok(
    why.includes(`First cancel PurchaseReceipt ${ret.name!} (`),
    `a posted return blocks the cancel: ${why}`
  );
  t.equal(await cancelError(ret), '', 'the return cancels');
  t.equal(await cancelError(receipt), '', 'then the receipt cancels');
  t.deepEqual(
    [
      Boolean(
        (
          (await fyo.db.get('PurchaseReceipt', receipt.name!, [
            'cancelled',
          ])) as {
            cancelled?: unknown;
          }
        ).cancelled
      ),
      await entries(receipt.name!),
    ],
    [true, []],
    'the receipt is cancelled; its stock entries are gone (as a cancel does)'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
