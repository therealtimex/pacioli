/**
 * Task st1 (c145 follow-up 2, #145): a US company's shipments and receipts
 * made from an invoice show the invoice's discounts in their Grand Total;
 * posted stock and GL rows are the base's. The cases are in
 * transferDiscounts145.ts. Synthetic US company, a 10% tax.
 */
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { Country, runCases, stockUp } from './transferDiscounts145';

const fyo = getTestFyo();

const US: Country = {
  fyo,
  label: 'US',
  party: 'Sample Trade Partner',
  item: 'Sample Widget',
  location: 'Sample Store',
  tax: 'T10',
  rate: 100,
  accounts: { debtors: 'Debtors', creditors: 'Creditors' },
  // 2 × 100.00 at 10%: 10% off after tax is 22.00, of which the invoice's
  // tax rows already carry the 2.00 it carves (#122), so 20.00 comes off;
  // 10.00 per unit is 20.00 (after tax 18.18 of it, the tax 18.18); 15.00
  // off the invoice carves 1.50 of tax.
  grand: {
    linePctAfter: 198,
    lineAmountAfter: 200,
    lineAmountBefore: 198,
    invoiceAmount: 203.5,
    linePctBefore: 198,
    invoicePctBefore: 198,
    invoicePctAfter: 198,
  },
  // 100.00 shipped, the invoice's tax 18.00, half its 20.00 discount.
  partialGrand: 108,
  // The base 41e612c4's posted rows (dtf-20261214074932-a4f09b): the stock
  // at its value (received at half the rate), not the Grand Total.
  posted: {
    SalesInvoice: {
      gl: { 'Cost of Goods Sold': 100, 'Stock In Hand': -100 },
      sle: ['Sample Widget Sample Store -2 × 50'],
    },
    PurchaseInvoice: {
      gl: { 'Stock In Hand': 200, 'Stock Received But Not Billed': -200 },
      sle: ['Sample Widget Sample Store 2 × 100'],
    },
  },
};

test('setup: a US company, a 10% tax, discounting on, stock', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Tax A',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: US.tax,
      details: [{ account: 'Tax A', rate: 10 }],
    })
    .sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: US.location }).sync();
  const inventory = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  await inventory.setAndSync('defaultLocation', US.location);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: US.item,
      rate: fyo.pesa(US.rate),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: US.party, role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
  await stockUp(US);
});

runCases(US);

test('cleanup', async () => {
  await fyo.close();
});
