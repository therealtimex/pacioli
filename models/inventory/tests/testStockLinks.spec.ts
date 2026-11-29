/**
 * Pacioli (#19): a receipt or a shipment drafted from an invoice, and an
 * invoice drafted from a receipt or a shipment (models/inventory/
 * stockLinks.ts), on a Vietnam (TT133, VND) company. Quantities agree (the
 * invoice's remaining quantity falls to 0), and so do values: the purchase
 * invoice's debit and the receipt's credit clear 3389 (goods received not
 * yet invoiced) either way round; the stock tie holds.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { draftInvoiceFromStockTransfer, draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const day = (d: string) => new Date(`${d}T00:00:00`);
const fyo: Fyo = getTestFyo();

const byNumber = async (n: string) =>
  (((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: n } })) as Any[])[0]?.name as string) ?? '';
const balanceOf = async (n: string) =>
  ((await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['debit', 'credit'], filters: { account: await byNumber(n), reverted: false } })) as Any[])
    .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);

async function invoice(schemaName: string, party: string, date: string, quantity: number, rate: number): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, { party, date: day(date), account: await byNumber(schemaName === 'SalesInvoice' ? '131' : '331') });
  await doc.set('party', party);
  await doc.append('items', { item: 'Hàng Liên Kết', quantity, rate });
  await doc.sync();
  await doc.submit();
  return doc;
}
async function transfer(schemaName: string, party: string, date: string, quantity: number, rate: number): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, { party, date: day(date) });
  await doc.append('items', { item: 'Hàng Liên Kết', location: 'Kho Liên Kết', quantity, rate });
  await doc.sync();
  await doc.submit();
  return doc;
}
async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'drafted';
  } catch (e) {
    return String((e as { code?: string }).code ?? (e as Error).message);
  }
}
const remaining = async (schemaName: string, name: string) =>
  Number(await fyo.getValue(schemaName, name, 'stockNotTransferred'));

test('links: setup', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Liên Kết Kho',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc.getNewDoc('Location', { name: 'Kho Liên Kết' }).sync();
  const settings = await fyo.doc.getDoc('InventorySettings');
  await settings.setAndSync('defaultLocation', 'Kho Liên Kết');
  await fyo.doc.getNewDoc('Party', { name: 'NCC Liên Kết', role: 'Supplier', defaultAccount: await byNumber('331') }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'KH Liên Kết', role: 'Customer', defaultAccount: await byNumber('131') }).sync();
  const item = fyo.doc.getNewDoc('Item', { name: 'Hàng Liên Kết', rate: 150000, for: 'Both', trackItem: true, incomeAccount: await byNumber('5111') });
  await item.sync();
  t.equal(
    String(await fyo.getValue('Account', String(item.expenseAccount), 'accountNumber')),
    '3389',
    "a tracked item's purchases go to 3389 (goods received not yet invoiced)"
  );
});

test('links: invoice → receipt and invoice → shipment', async (t) => {
  const pinv = await invoice('PurchaseInvoice', 'NCC Liên Kết', '2026-03-02', 10, 100000);
  t.equal(await balanceOf('3389'), 1000000, 'the purchase invoice: Nợ 3389 1,000,000');
  const pr = await draftStockTransferFromInvoice(fyo, { invoiceType: 'PurchaseInvoice', invoice: pinv.name! });
  t.deepEqual(
    [pr.schemaName, pr.date, pr.lines.map((l) => [l.item, l.quantity, l.location])],
    ['PurchaseReceipt', '2026-03-02', [['Hàng Liên Kết', 10, 'Kho Liên Kết']]],
    "a receipt for its 10, dated the invoice's day, at the default location"
  );
  const prDoc = await fyo.doc.getDoc('PurchaseReceipt', pr.name);
  t.deepEqual([prDoc.submitted, prDoc.backReference], [false, pinv.name], 'a draft, linked to the invoice');
  await prDoc.submit();
  t.deepEqual(
    [await balanceOf('3389'), await balanceOf('1561'), await remaining('PurchaseInvoice', pinv.name!)],
    [0, 1000000, 0],
    'received: 3389 cleared, 1561 1,000,000, nothing left to receive'
  );
  t.equal(
    await refusal(() => draftStockTransferFromInvoice(fyo, { invoiceType: 'PurchaseInvoice', invoice: pinv.name! })),
    'NOTHING_TO_TRANSFER',
    'again: nothing to transfer'
  );

  const sinv = await invoice('SalesInvoice', 'KH Liên Kết', '2026-03-05', 4, 150000);
  const shp = await draftStockTransferFromInvoice(fyo, { invoiceType: 'SalesInvoice', invoice: sinv.name!, date: '2026-03-06', location: 'Kho Liên Kết' });
  t.deepEqual([shp.schemaName, shp.date, shp.lines.map((l) => l.quantity)], ['Shipment', '2026-03-06', [4]], 'a shipment of its 4 on the date given');
  await (await fyo.doc.getDoc('Shipment', shp.name)).submit();
  t.equal(await remaining('SalesInvoice', sinv.name!), 0, 'shipped: nothing left to ship');
});

test('links: receipt → invoice and shipment → invoice', async (t) => {
  const pr = await transfer('PurchaseReceipt', 'NCC Liên Kết', '2026-03-10', 5, 100000);
  t.equal(await balanceOf('3389'), -500000, 'received first: Có 3389 500,000');
  const pinv = await draftInvoiceFromStockTransfer(fyo, { transferType: 'PurchaseReceipt', transfer: pr.name! });
  t.deepEqual(
    [pinv.schemaName, pinv.date, pinv.lines],
    ['PurchaseInvoice', '2026-03-10', [{ item: 'Hàng Liên Kết', quantity: 5 }]],
    "the purchase invoice for its 5, dated the receipt's day"
  );
  const inv = await fyo.doc.getDoc('PurchaseInvoice', pinv.name);
  t.equal(inv.backReference, pr.name, 'linked to the receipt');
  await inv.submit();
  t.equal(await balanceOf('3389'), 0, 'invoiced: 3389 cleared');
  t.equal(
    await refusal(() => draftInvoiceFromStockTransfer(fyo, { transferType: 'PurchaseReceipt', transfer: pr.name! })),
    'ALREADY_LINKED',
    'again: the receipt is invoiced already'
  );
  // verifier-2 r23: a cancelled invoice does not hold the receipt.
  await inv.cancel();
  const again = await draftInvoiceFromStockTransfer(fyo, { transferType: 'PurchaseReceipt', transfer: pr.name! });
  t.notEqual(again.name, pinv.name, `the invoice cancelled: a new one can be drafted (${again.name})`);
  await (await fyo.doc.getDoc('PurchaseInvoice', again.name)).submit();
  t.equal(await balanceOf('3389'), 0, 'posted: 3389 cleared again');

  const shp = await transfer('Shipment', 'KH Liên Kết', '2026-03-12', 2, 150000);
  const sinv = await draftInvoiceFromStockTransfer(fyo, { transferType: 'Shipment', transfer: shp.name!, date: '2026-03-13' });
  t.deepEqual([sinv.schemaName, sinv.date, sinv.lines.map((l) => l.quantity)], ['SalesInvoice', '2026-03-13', [2]], 'the sales invoice for its 2');
});

test('links: refusals; the tie', async (t) => {
  const draft = fyo.doc.getNewDoc('PurchaseInvoice', { party: 'NCC Liên Kết', date: day('2026-03-20'), account: await byNumber('331') });
  await draft.append('items', { item: 'Hàng Liên Kết', quantity: 1, rate: 100000 });
  await draft.sync();
  t.equal(
    await refusal(() => draftStockTransferFromInvoice(fyo, { invoiceType: 'PurchaseInvoice', invoice: draft.name! })),
    'NOT_POSTED',
    'from a draft invoice: refused'
  );
  t.equal(
    await refusal(() => draftStockTransferFromInvoice(fyo, { invoiceType: 'SalesInvoice', invoice: 'SINV-NONE' })),
    'NOT_FOUND',
    'an invoice that does not exist: refused'
  );
  const tie = await stockValueTie(fyo, '2026-03-31');
  t.ok(tie.ties, `the tie at 31 March: ${tie.stockValue.round(0)}`);
});

test('links: cleanup', async () => {
  await fyo.close();
});
