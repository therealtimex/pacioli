/**
 * Pacioli (#19 in the core, lead core2-task r32 item 3): a receipt or
 * shipment made from an invoice stays within it, and an invoice made from a
 * receipt or shipment posts only while that one is posted, checked by the
 * core at submit (models/inventory/stockLinkChecks.ts), so the approver
 * page's path is covered whatever the tools do. No agent tool is in these
 * paths. Synthetic VND company.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  draftInvoiceFromStockTransfer,
  draftStockTransferFromInvoice,
} from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { confirmOrder } from 'models/baseModels/Order/orderActions';
import { draftStockTransferFromOrder } from 'models/baseModels/Order/orderDocuments';
import { ModelNameEnum } from 'models/types';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const day = (d: string) => new Date(`${d}T00:00:00`);
const fyo: Fyo = getTestFyo();

const byNumber = async (n: string) =>
  ((
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: n },
    })) as Any[]
  )[0]?.name as string) ?? '';
const balanceOf = async (n: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account: await byNumber(n), reverted: false },
    })) as Any[]
  ).reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);

async function invoice(
  schemaName: string,
  party: string,
  date: string,
  quantity: number,
  rate: number
): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party,
    date: day(date),
    account: await byNumber(schemaName === 'SalesInvoice' ? '131' : '331'),
  });
  await doc.set('party', party);
  await doc.append('items', { item: 'Hàng Liên Kết', quantity, rate });
  await doc.sync();
  await doc.submit();
  return doc;
}
async function transfer(
  schemaName: string,
  party: string,
  date: string,
  quantity: number,
  rate: number
): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, { party, date: day(date) });
  await doc.append('items', {
    item: 'Hàng Liên Kết',
    location: 'Kho Liên Kết',
    quantity,
    rate,
  });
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

test('backstop: setup', async (t) => {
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
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Liên Kết',
      role: 'Supplier',
      defaultAccount: await byNumber('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KH Liên Kết',
      role: 'Customer',
      defaultAccount: await byNumber('131'),
    })
    .sync();
  const item = fyo.doc.getNewDoc('Item', {
    name: 'Hàng Liên Kết',
    rate: 150000,
    for: 'Both',
    trackItem: true,
    incomeAccount: await byNumber('5111'),
  });
  await item.sync();
  t.equal(
    String(
      await fyo.getValue(
        'Account',
        String(item.expenseAccount),
        'accountNumber'
      )
    ),
    '3389',
    "a tracked item's purchases go to 3389 (goods received not yet invoiced)"
  );
});

test('a shipment made from an invoice, raised past it: refused at submit (no tool in the path)', async (t) => {
  await invoice(
    'PurchaseInvoice',
    'NCC Liên Kết',
    '2026-03-02',
    10,
    100000
  ).then(async (p) => {
    const r = await draftStockTransferFromInvoice(fyo, {
      invoiceType: 'PurchaseInvoice',
      invoice: p.name!,
    });
    await (await fyo.doc.getDoc('PurchaseReceipt', r.name)).submit();
  });
  const sinv = await invoice(
    'SalesInvoice',
    'KH Liên Kết',
    '2026-03-05',
    4,
    150000
  );
  const made = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'SalesInvoice',
    invoice: sinv.name!,
    date: '2026-03-06',
  });
  const shp = await fyo.doc.getDoc('Shipment', made.name, {
    skipDocumentCache: true,
  });
  await (shp.items as Doc[])[0].set('transferQuantity', 6);
  await shp.sync();
  t.match(
    await refusal(() => shp.submit()),
    new RegExp(
      `6 of Hàng Liên Kết is more than ${sinv.name!} has left to ship \\(4, in the stock unit\\)`
    ),
    'past the invoice: refused by the core'
  );
  t.equal(
    (await fyo.doc.getDoc('Shipment', made.name, { skipDocumentCache: true }))
      .submitted,
    false,
    'it stays a draft'
  );
  const again = await fyo.doc.getDoc('Shipment', made.name, {
    skipDocumentCache: true,
  });
  await (again.items as Doc[])[0].set('transferQuantity', 4);
  await again.sync();
  t.equal(
    await refusal(() => again.submit()),
    'drafted',
    'within it (4): posts'
  );
});

test('an invoice made from a receipt, the receipt then cancelled: refused at submit', async (t) => {
  const pr = await transfer(
    'PurchaseReceipt',
    'NCC Liên Kết',
    '2026-03-10',
    3,
    100000
  );
  const made = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'PurchaseReceipt',
    transfer: pr.name!,
  });
  await (
    await fyo.doc.getDoc('PurchaseReceipt', pr.name!, {
      skipDocumentCache: true,
    })
  ).cancel();
  const bill = await fyo.doc.getDoc('PurchaseInvoice', made.name, {
    skipDocumentCache: true,
  });
  t.match(
    await refusal(() => bill.submit()),
    new RegExp(
      `it was made from PurchaseReceipt ${pr.name!}, which is cancelled: it would bill goods sent back`
    ),
    'the source cancelled: refused by the core'
  );
  t.equal(
    (
      await fyo.doc.getDoc('PurchaseInvoice', made.name, {
        skipDocumentCache: true,
      })
    ).submitted,
    false,
    'it stays a draft'
  );
});

test('#47 at posting, for a transfer too: a shipment made from an order, raised past it, refused', async (t) => {
  // StockTransfer.validate's posting check read the cached instance's
  // `submitted` and never ran (found here); invoices read the stored row.
  const o = fyo.doc.getNewDoc('SalesOrder', {
    party: 'KH Liên Kết',
    date: day('2026-03-11'),
  });
  await o.append('items', {
    item: 'Hàng Liên Kết',
    transferQuantity: 3,
    rate: 150000,
  });
  await o.sync();
  await confirmOrder(fyo, {
    schemaName: ModelNameEnum.SalesOrder,
    name: o.name!,
    by: 'backstop',
    reason: 'test',
  });
  const made = await draftStockTransferFromOrder(fyo, {
    schemaName: ModelNameEnum.SalesOrder,
    name: o.name!,
    date: '2026-03-12',
  });
  const shp = await fyo.doc.getDoc('Shipment', made.name, {
    skipDocumentCache: true,
  });
  await (shp.items as Doc[])[0].set('transferQuantity', 5);
  await shp.sync();
  t.match(
    await refusal(() => shp.submit()),
    new RegExp(
      `^Shipment ${
        made.name
      }: order ${o.name!} line .* is for 3; 0 delivered before this, 5 more would make 5`
    ),
    'past the order: refused by the core at posting, the document named once (verifier-2 r53 note 2)'
  );
});

test('verifier-2 r53 note 1: a shipment made from an invoice with another item added: refused', async (t) => {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Hàng Khác',
      rate: 50000,
      for: 'Both',
      trackItem: true,
      incomeAccount: await byNumber('5111'),
    })
    .sync();
  const stock = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC Liên Kết',
    date: day('2026-03-13'),
  });
  await stock.append('items', {
    item: 'Hàng Khác',
    location: 'Kho Liên Kết',
    quantity: 5,
    rate: 30000,
  });
  await stock.sync();
  await stock.submit();
  const sinv = await invoice(
    'SalesInvoice',
    'KH Liên Kết',
    '2026-03-14',
    1,
    150000
  );
  const made = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'SalesInvoice',
    invoice: sinv.name!,
    date: '2026-03-15',
  });
  const shp = await fyo.doc.getDoc('Shipment', made.name, {
    skipDocumentCache: true,
  });
  await shp.append('items', {
    item: 'Hàng Khác',
    location: 'Kho Liên Kết',
    quantity: 1,
    rate: 50000,
  });
  await shp.sync();
  t.match(
    await refusal(() => shp.submit()),
    new RegExp(
      `^Shipment ${
        made.name
      }: Hàng Khác is not on ${sinv.name!}, which this document was made from`
    ),
    'an item the invoice does not have: refused by the core'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
