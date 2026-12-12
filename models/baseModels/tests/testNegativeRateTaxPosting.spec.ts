/**
 * Pacioli (#54 item 3, lead core2-task r30): an invoice with a negative-rate
 * tax (a rebate) posts the magnitude on the other side, not a negative
 * amount: the sales invoice's "Rebate -5" row was Cr -10 (testReturnPosting
 * SINV-1034, found by the books-sound report); it is Dr 10. Its credit note
 * (already posting magnitudes) is unchanged, and the two net to 0.
 * Synthetic US company.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-06-15');
const fyo = getTestFyo();
type Row = { account: string; debit: string; credit: string };

const ledgerOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map(
      (r) =>
        `${r.account} Dr ${fyo.pesa(r.debit).float} Cr ${
          fyo.pesa(r.credit).float
        }`
    )
    .sort();

async function invoice(schemaName: string, account: string) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Eta',
    account,
    date: DATE,
    items: [
      { item: 'Widget', rate: fyo.pesa(100), quantity: 2, tax: 'Rebate -5' },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup: a US company, a -5% rebate tax', async () => {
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
      name: 'Rebate -5',
      details: [{ account: 'Tax A', rate: -5 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Eta', role: 'Both' })
    .sync();
});

for (const [schemaName, account, expected, note] of [
  [
    ModelNameEnum.SalesInvoice,
    'Debtors',
    ['Debtors Dr 190 Cr 0', 'Sales Dr 0 Cr 200', 'Tax A Dr 10 Cr 0'],
    ['Debtors Dr 0 Cr 190', 'Sales Dr 200 Cr 0', 'Tax A Dr 0 Cr 10'],
  ],
  [
    ModelNameEnum.PurchaseInvoice,
    'Creditors',
    [
      'Cost of Goods Sold Dr 200 Cr 0',
      'Creditors Dr 0 Cr 190',
      'Tax A Dr 0 Cr 10',
    ],
    [
      'Cost of Goods Sold Dr 0 Cr 200',
      'Creditors Dr 190 Cr 0',
      'Tax A Dr 10 Cr 0',
    ],
  ],
] as const) {
  test(`${schemaName} with a -5% rebate: magnitudes, no negative amount`, async (t) => {
    const inv = await invoice(schemaName, account);
    t.equal(inv.grandTotal!.float, 190, 'grand 200 - 10');
    t.deepEqual(
      await ledgerOf(inv.name!),
      [...expected].sort(),
      'the rebate on the other side as a magnitude (was Cr -10 on a sale)'
    );
    const cn = (withReturnReason(await inv.getReturnDoc()))!;
    cn.date = DATE;
    await cn.runFormulas();
    await cn.sync();
    await cn.submit();
    t.deepEqual(
      await ledgerOf(cn.name!),
      [...note].sort(),
      'its credit / debit note: unchanged'
    );
  });
}

test('cleanup', async () => {
  await fyo.close();
});
