/**
 * #145 (task c145): a US company's drafts store, on their first save, the
 * totals they post with; posted ledgers are the base's. The cases are in
 * draftTotals145.ts. Synthetic US company, a 10% tax.
 */
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { runCases } from './draftTotals145';

const fyo = getTestFyo();

test('setup: a US company, a 10% tax, discounting on', async () => {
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
      name: 'T10',
      details: [{ account: 'Tax A', rate: 10 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Widget Service',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
      itemType: 'Service',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Sample Customer', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
});

// 2 × 100.00 at 10%: 10% off is 20.00 before tax, or 22.00 after tax of
// which 2.00 is the tax it carves (#122); 10.00 per unit after tax is 20.00,
// 18.18 of it before tax.
const PCT = { Debtors: 198, Discounts: 20, Service: -200, 'Tax A': -18 };
runCases({
  fyo,
  label: 'US',
  party: 'Sample Customer',
  item: 'Sample Widget Service',
  tax: 'T10',
  totals: {
    linePctAfter: [200, 18, 198],
    lineAmountAfter: [200, 18.18, 200],
    linePctBefore: [200, 18, 198],
    invoicePctBefore: [200, 18, 198],
    invoicePctAfter: [200, 18, 198],
  },
  ledgers: {
    linePctAfter: PCT,
    lineAmountAfter: {
      Debtors: 200,
      Discounts: 18.18,
      Service: -200,
      'Tax A': -18.18,
    },
    linePctBefore: PCT,
    invoicePctBefore: PCT,
    invoicePctAfter: PCT,
  },
});

test('cleanup', async () => {
  await fyo.close();
});
