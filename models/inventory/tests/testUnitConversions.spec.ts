/**
 * Pacioli (#17, #18, #19; lead core2-task r8 add item 6): a stock line's
 * unit conversion is the item's row for the line's unit
 * (models/inventory/unitConversions.ts). Next to agent-dev's
 * testUnitFactorFirstRow (receipt and movement in the second unit):
 *
 * - a Shipment of 1 Box posts −10 (a change of unit moves the quantity:
 *   1 over the default 1 stayed 1 unit);
 * - a unit the item has no conversion for is refused, naming the unit and
 *   the item, on all three stock documents: set on the line (upstream's
 *   field check) or given with the line's values (at save);
 * - #19: a receipt or shipment drafted from an invoice line in the second
 *   unit moves 20 units, and an invoice drafted from a receipt in it bills
 *   the same amount;
 * - the read-only check lists a posted line whose stored factor is not its
 *   unit's row (as the first-row factor saved it), and changes nothing;
 * - a posted line whose unit row is deleted later still cancels.
 *
 * Gizmo: stock unit Unit; Pack = 5 (listed first), Box = 10; Crate is a
 * unit with no row on Gizmo. All names and figures are made up (rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { stockValueTie } from 'models/inventory/stockReads';
import {
  draftInvoiceFromStockTransfer,
  draftStockTransferFromInvoice,
} from 'models/inventory/stockLinks';
import { stockLinesWithWrongFactor } from 'models/inventory/unitConversions';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();

test('units: setup', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Unit Gizmo Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of ['Pack', 'Box', 'Crate']) {
    await fyo.doc.getNewDoc('UOM', { name, isWhole: true }).sync();
  }
  await fyo.doc.getNewDoc('Location', { name: 'Main' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Gizmo Supplier', role: 'Supplier', defaultAccount: 'Creditors' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Gizmo Customer', role: 'Customer', defaultAccount: 'Debtors' }).sync();
  const item = fyo.doc.getNewDoc('Item', { name: 'Gizmo', rate: 10, for: 'Both', itemType: 'Product', trackItem: true });
  await item.append('uomConversions', { uom: 'Pack', conversionFactor: 5 });
  await item.append('uomConversions', { uom: 'Box', conversionFactor: 10 });
  await item.sync();
  await fyo.singles.AccountingSettings?.setAndSync({ enableInventory: true });
  t.pass('Gizmo: Pack 5 (first), Box 10; Crate has no row');
});

async function inUnit(row: Doc, unit: string, quantity: number) {
  await row.set('transferUnit', unit);
  await row.set('transferQuantity', quantity);
}

async function entries(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['quantity'],
      filters: { referenceName: name },
    })) as { quantity: number }[]
  ).map((r) => Number(r.quantity));
}

async function draft(schemaName: string, unit: string, quantity: number, date: string) {
  const doc = fyo.doc.getNewDoc(
    schemaName,
    schemaName === 'StockMovement'
      ? { movementType: 'MaterialReceipt', date }
      : { party: schemaName === 'Shipment' ? 'Gizmo Customer' : 'Gizmo Supplier', date }
  );
  await doc.append(
    'items',
    schemaName === 'StockMovement'
      ? { item: 'Gizmo', toLocation: 'Main', rate: fyo.pesa(1) }
      : { item: 'Gizmo', location: 'Main', rate: fyo.pesa(1) }
  );
  await inUnit((doc.items as Doc[])[0], unit, quantity);
  return doc;
}

test('a Shipment line in Box: 1 Box = 10 units out', async (t) => {
  const receipt = await draft('PurchaseReceipt', 'Box', 3, '2026-05-01');
  await receipt.sync();
  await (receipt as Any).submit();
  const shipment = await draft('Shipment', 'Box', 1, '2026-05-02');
  const row = (shipment.items as Doc[])[0];
  t.deepEqual([row.unitConversionFactor, row.quantity], [10, 10], 'factor 10, quantity 10');
  await shipment.sync();
  await (shipment as Any).submit();
  t.deepEqual(await entries(shipment.name!), [-10], 'posted −10');
});

test('a unit with no conversion row is refused, naming the unit and the item', async (t) => {
  for (const schemaName of ['PurchaseReceipt', 'Shipment', 'StockMovement']) {
    // Set on the line: upstream's field check refuses it.
    let message = 'accepted';
    try {
      await draft(schemaName, 'Crate', 2, '2026-05-03');
    } catch (e) {
      message = String((e as Error).message);
    }
    t.ok(/Gizmo/.test(message) && /Crate/.test(message), `${schemaName}, set: ${message}`);
    // Given with the line's values (no field check runs): refused at save.
    const doc = fyo.doc.getNewDoc(
      schemaName,
      schemaName === 'StockMovement'
        ? { movementType: 'MaterialReceipt', date: '2026-05-03' }
        : { party: schemaName === 'Shipment' ? 'Gizmo Customer' : 'Gizmo Supplier', date: '2026-05-03' }
    );
    const at = schemaName === 'StockMovement' ? { toLocation: 'Main' } : { location: 'Main' };
    await doc.append('items', { item: 'Gizmo', ...at, rate: fyo.pesa(1), transferUnit: 'Crate', transferQuantity: 2 });
    message = 'saved';
    try {
      await doc.sync();
    } catch (e) {
      message = String((e as Error).message);
    }
    t.ok(/Gizmo/.test(message) && /Crate/.test(message), `${schemaName}, appended: ${message}`);
    t.equal(doc.notInserted, true, `${schemaName}: not saved`);
  }
});

test('#19: a receipt drafted from a purchase invoice line in Box moves 20 units', async (t) => {
  const pinv = fyo.doc.getNewDoc('PurchaseInvoice', { party: 'Gizmo Supplier', account: 'Creditors', date: '2026-05-04' });
  await pinv.append('items', { item: 'Gizmo', rate: fyo.pesa(2) });
  await inUnit((pinv.items as Doc[])[0], 'Box', 2);
  await pinv.sync();
  await (pinv as Any).submit();
  const drafted = await draftStockTransferFromInvoice(fyo, { invoiceType: 'PurchaseInvoice', invoice: pinv.name!, location: 'Main' });
  const receipt = (await fyo.doc.getDoc('PurchaseReceipt', drafted.name)) as Any;
  const row = receipt.items[0];
  t.deepEqual(
    [row.quantity, row.unitConversionFactor, receipt.grandTotal.float],
    [20, 1, (pinv as Any).netTotal.float],
    'the receipt: 20 units (in the stock unit), the invoice amount'
  );
  await receipt.submit();
  t.deepEqual(await entries(receipt.name), [20], 'posted +20');
});

test('#19: a shipment drafted from a sales invoice line in Box moves 10 units out', async (t) => {
  const sinv = fyo.doc.getNewDoc('SalesInvoice', { party: 'Gizmo Customer', account: 'Debtors', date: '2026-05-05' });
  await sinv.append('items', { item: 'Gizmo', rate: fyo.pesa(15) });
  await inUnit((sinv.items as Doc[])[0], 'Box', 1);
  await sinv.sync();
  await (sinv as Any).submit();
  const drafted = await draftStockTransferFromInvoice(fyo, { invoiceType: 'SalesInvoice', invoice: sinv.name!, location: 'Main' });
  const shipment = (await fyo.doc.getDoc('Shipment', drafted.name)) as Any;
  await shipment.submit();
  t.deepEqual(await entries(shipment.name), [-10], 'posted −10');
});

test('#19: an invoice drafted from a receipt in Box bills the receipt', async (t) => {
  const receipt = await draft('PurchaseReceipt', 'Box', 2, '2026-05-06');
  await receipt.sync();
  await (receipt as Any).submit();
  const drafted = await draftInvoiceFromStockTransfer(fyo, { transferType: 'PurchaseReceipt', transfer: receipt.name! });
  const pinv = (await fyo.doc.getDoc('PurchaseInvoice', drafted.name)) as Any;
  t.deepEqual(
    [pinv.items[0].quantity, pinv.netTotal.float],
    [20, (receipt as Any).grandTotal.float],
    'the invoice: 20 units, the receipt amount'
  );
  t.ok((await stockValueTie(fyo, '2026-05-31')).ties, 'the stock tie holds');
});

test('the read-only check: a posted line saved with the first row', async (t) => {
  t.deepEqual(await stockLinesWithWrongFactor(fyo), [], 'nothing: every posted line has its unit\'s factor');
  const receipt = await draft('PurchaseReceipt', 'Box', 2, '2026-05-07');
  await receipt.sync();
  await (receipt as Any).submit();
  // As the first-row factor stored it before the fix.
  const line = (receipt.items as Doc[])[0];
  await fyo.db.update(ModelNameEnum.PurchaseReceiptItem, { name: line.name!, unitConversionFactor: 5 });
  const before = await entries(receipt.name!);
  t.deepEqual(
    await stockLinesWithWrongFactor(fyo),
    [{ schemaName: 'PurchaseReceipt', name: receipt.name, row: 1, item: 'Gizmo', unit: 'Unit', transferUnit: 'Box', factor: 5, expected: 10 }],
    'listed: Box stored at 5, its row is 10'
  );
  t.deepEqual(await entries(receipt.name!), before, 'nothing changed');
});

test('a posted line whose unit row is later deleted still cancels (verifier-2 r27)', async (t) => {
  const receipt = await draft('PurchaseReceipt', 'Pack', 1, '2026-05-08');
  await receipt.sync();
  await (receipt as Any).submit();
  t.deepEqual(await entries(receipt.name!), [5], 'posted +5 (1 Pack)');
  await fyo.db.deleteAll(ModelNameEnum.UOMConversionItem, { parent: 'Gizmo', uom: 'Pack' });
  const listed = (await stockLinesWithWrongFactor(fyo)).filter((l) => l.name === receipt.name);
  t.deepEqual(listed.map((l) => [l.transferUnit, l.factor, l.expected]), [['Pack', 5, null]], 'listed: Pack has no row now');
  const again = (await fyo.doc.getDoc('PurchaseReceipt', receipt.name!, { skipDocumentCache: true })) as Any;
  await again.cancel();
  t.equal(await fyo.getValue('PurchaseReceipt', receipt.name!, 'cancelled'), true, 'cancelled: the unit check is for drafts only');
});

test('units: cleanup', async () => {
  await fyo.close();
});
