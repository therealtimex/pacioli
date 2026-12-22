/**
 * Task st1 (c145 follow-up 2, #145): a Vietnamese company's (VND, TT133)
 * shipments and receipts made from an invoice show the invoice's discounts
 * in their Grand Total; posted stock and GL rows are the base's. The cases
 * are in transferDiscounts145.ts. Synthetic company, 10% VAT.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { Country, runCases, stockUp } from './transferDiscounts145';

const fyo = getTestFyo();

const byNumber = async (f: Fyo, accountNumber: string) =>
  (
    (await f.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber },
    })) as { name: string }[]
  )[0]?.name ?? '';

const VN: Country = {
  fyo,
  label: 'VN',
  party: 'Đối tác Mẫu',
  item: 'Hàng Mẫu',
  location: 'Kho Mẫu',
  tax: 'VAT 10 Mẫu',
  billTax: 'VAT 10 Mẫu mua',
  rate: 100000,
  accounts: { debtors: '', creditors: '' },
  grand: {
    linePctAfter: 198000,
    lineAmountAfter: 200000,
    lineAmountBefore: 198000,
    invoiceAmount: 203500,
    linePctBefore: 198000,
    invoicePctBefore: 198000,
    invoicePctAfter: 198000,
  },
  partialGrand: 108000,
  // The base 41e612c4's posted rows (dtf-20261214074932-a4f09b): the stock
  // at its value (received at half the rate), not the Grand Total.
  posted: {
    SalesInvoice: {
      gl: {
        '632 - Giá vốn hàng bán': 100000,
        '1561 - Giá mua hàng hóa': -100000,
      },
      sle: ['Hàng Mẫu Kho Mẫu -2 × 50000'],
    },
    PurchaseInvoice: {
      gl: {
        '1561 - Giá mua hàng hóa': 200000,
        '3389 - Hàng đã nhận chưa có hóa đơn': -200000,
      },
      sle: ['Hàng Mẫu Kho Mẫu 2 × 100000'],
    },
  },
  // Issue 221: a receipt made from an invoice with a discount before tax
  // comes in at the line's net cost, so 3389 clears (the base posted it at
  // the rate before the discount, and the discount stayed on 3389).
  postedByCase: {
    PurchaseInvoice: {
      linePctBefore: {
        gl: {
          '1561 - Giá mua hàng hóa': 180000,
          '3389 - Hàng đã nhận chưa có hóa đơn': -180000,
        },
        sle: ['Hàng Mẫu Kho Mẫu 2 × 90000'],
      },
      lineAmountBefore: {
        gl: {
          '1561 - Giá mua hàng hóa': 180000,
          '3389 - Hàng đã nhận chưa có hóa đơn': -180000,
        },
        sle: ['Hàng Mẫu Kho Mẫu 2 × 90000'],
      },
      invoicePctBefore: {
        gl: {
          '1561 - Giá mua hàng hóa': 180000,
          '3389 - Hàng đã nhận chưa có hóa đơn': -180000,
        },
        sle: ['Hàng Mẫu Kho Mẫu 2 × 90000'],
      },
      invoiceAmount: {
        gl: {
          '1561 - Giá mua hàng hóa': 185000,
          '3389 - Hàng đã nhận chưa có hóa đơn': -185000,
        },
        sle: ['Hàng Mẫu Kho Mẫu 2 × 92500'],
      },
    },
  },
};

test('setup: a Vietnamese company, 10% VAT, discounting on, stock', async () => {
  await setupVietnam(fyo);
  VN.accounts.debtors = await byNumber(fyo, '131');
  VN.accounts.creditors = await byNumber(fyo, '331');
  for (const [name, account] of [
    [VN.tax, '33311'],
    [VN.billTax, '1331'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name,
        details: [{ account: await byNumber(fyo, account!), rate: 10 }],
      })
      .sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: VN.location }).sync();
  const inventory = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  await inventory.setAndSync('defaultLocation', VN.location);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: VN.item,
      rate: fyo.pesa(VN.rate),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
      incomeAccount: await byNumber(fyo, '5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: VN.party, role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  if (!settings.discountAccount) {
    await settings.setAndSync('discountAccount', await byNumber(fyo, '635'));
  }
  await stockUp(VN);
});

runCases(VN);

test('cleanup', async () => {
  await fyo.close();
});
