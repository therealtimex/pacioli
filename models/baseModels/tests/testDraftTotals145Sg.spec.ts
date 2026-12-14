/**
 * #145 (task c145): a Singapore company's drafts store, on their first
 * save, the totals they post with; posted ledgers are the base's. The cases
 * are in draftTotals145.ts. Synthetic Singapore company, SR at 9%.
 */
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { runCases } from './draftTotals145';

const fyo = getTestFyo();
const CUSTOMER = 'Sample Customer Pte. Ltd.';
const ITEM = 'Sample Consulting (synthetic)';

test('setup: a Singapore company on its own chart, discounting on', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Trading Pte. Ltd.',
      country: 'Singapore',
      currency: 'SGD',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(100),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    // A made-up number in the GST registration number's shape.
    gstRegistrationNumber: 'M91234567X',
    enableDiscounting: true,
  } as DocValueMap);
});

// 2 × 100.00 on SR (9%): 10% off is 20.00 before tax, or 21.80 after tax
// of which 1.80 is the GST it carves (#122); 10.00 per unit after tax is
// 20.00, 18.35 of it before tax.
const PCT = {
  Debtors: 196.2,
  Discounts: 20,
  'Sales Income': -200,
  'GST-Output': -16.2,
};
runCases({
  fyo,
  label: 'SG',
  party: CUSTOMER,
  item: ITEM,
  tax: 'SR',
  totals: {
    linePctAfter: [200, 16.2, 196.2],
    lineAmountAfter: [200, 16.35, 198],
    linePctBefore: [200, 16.2, 196.2],
    invoicePctBefore: [200, 16.2, 196.2],
    invoicePctAfter: [200, 16.2, 196.2],
  },
  ledgers: {
    linePctAfter: PCT,
    lineAmountAfter: {
      Debtors: 198,
      Discounts: 18.35,
      'Sales Income': -200,
      'GST-Output': -16.35,
    },
    linePctBefore: PCT,
    invoicePctBefore: PCT,
    invoicePctAfter: PCT,
  },
});

test('cleanup', async () => {
  await fyo.close();
});
