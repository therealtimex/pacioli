/**
 * For core-dev-2 (agent-dev's write-up, lead's agent-task team-3dc526ce):
 * StockTransferItem / StockMovementItem.unitConversionFactor take the item's
 * FIRST UOMConversionItem row whatever the line's transferUnit, so a line in
 * the second unit is saved, and posted, with the first unit's factor.
 * InvoiceItem filters by the unit (the control). Fails today. Model level
 * only, no posting gate; synthetic data.
 *
 * Widget: stock unit Unit; conversions Pack = 5 (listed first), Box = 10.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { Doc } from 'fyo/model/doc';

const fyo = getTestFyo();

test('setup: a US company; Widget with Pack (5) first, then Box (10)', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Unit Factor Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of ['Pack', 'Box']) await fyo.doc.getNewDoc('UOM', { name, isWhole: true }).sync();
  await fyo.doc.getNewDoc('Location', { name: 'Main' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Factor Supplier', role: 'Supplier' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Factor Customer', role: 'Customer' }).sync();
  const item = fyo.doc.getNewDoc('Item', { name: 'Widget', rate: 10, for: 'Both', itemType: 'Product', trackItem: true });
  await item.append('uomConversions', { uom: 'Pack', conversionFactor: 5 });
  await item.append('uomConversions', { uom: 'Box', conversionFactor: 10 });
  await item.sync();
  t.pass('ready');
});

/** A line in Box, as a form fills it: unit, then quantity in that unit. */
async function inBox(row: Doc, quantity: number) {
  await row.set('transferUnit', 'Box');
  await row.set('transferQuantity', quantity);
}

test('control: a sales invoice line, 2 Box = 20 Unit (factor 10)', async (t) => {
  const inv = fyo.doc.getNewDoc('SalesInvoice', { party: 'Factor Customer', date: '2026-05-04' });
  await inv.append('items', { item: 'Widget', rate: fyo.pesa(10) });
  await inBox((inv.items as Doc[])[0], 2);
  const row = (inv.items as Doc[])[0];
  t.deepEqual([row.unitConversionFactor, row.quantity], [10, 20], JSON.stringify([row.unitConversionFactor, row.quantity]));
});

for (const schemaName of ['PurchaseReceipt', 'StockMovement']) {
  test(`defect: a ${schemaName} line in Box is saved and posted with the Pack factor`, async (t) => {
    const doc = fyo.doc.getNewDoc(
      schemaName,
      schemaName === 'StockMovement'
        ? { movementType: 'MaterialReceipt', date: '2026-05-04' }
        : { party: 'Factor Supplier', date: '2026-05-04' }
    );
    await doc.append(
      'items',
      schemaName === 'StockMovement'
        ? { item: 'Widget', toLocation: 'Main', rate: fyo.pesa(1) }
        : { item: 'Widget', location: 'Main', rate: fyo.pesa(1) }
    );
    await inBox((doc.items as Doc[])[0], 2);
    const row = (doc.items as Doc[])[0];
    // Expected: factor 10, quantity 20. Today: factor 5, quantity 10.
    t.deepEqual([row.unitConversionFactor, row.quantity], [10, 20], `the line: ${JSON.stringify([row.unitConversionFactor, row.quantity])}`);
    await doc.sync();
    await (doc as Doc & { submit: () => Promise<void> }).submit();
    const sle = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity'],
      filters: { referenceName: doc.name! },
    })) as { quantity: number }[];
    t.deepEqual(sle.map((r) => Number(r.quantity)), [20], `posted: ${JSON.stringify(sle)}`);
  });
}

test('context (passes today): the factor set before the quantity gives 20', async (t) => {
  const doc = fyo.doc.getNewDoc('PurchaseReceipt', { party: 'Factor Supplier', date: '2026-05-05' });
  await doc.append('items', { item: 'Widget', location: 'Main', rate: fyo.pesa(1) });
  const row = (doc.items as Doc[])[0];
  await row.set('transferUnit', 'Box');
  await row.set('unitConversionFactor', 10);
  await row.set('transferQuantity', 2);
  t.deepEqual([row.unitConversionFactor, row.quantity], [10, 20], 'the agent tools\' order (#18 round)');
});

test('cleanup', async () => {
  await fyo.close();
});
