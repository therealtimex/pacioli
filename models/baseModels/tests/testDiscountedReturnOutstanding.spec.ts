/**
 * Pacioli (#54 item 2, lead core2-task r30): a discounted invoice's
 * outstanding is its grand total, from the draft on, and a full credit note
 * takes it to exactly 0. Before, the draft kept the undiscounted total (its
 * formula ran before the grand total), afterSubmit corrected the row but
 * not the cached instance, and the return's own save of that instance wrote
 * the stale total back: the discount stayed owed (testInvoiceFindings'
 * SINV-1006 22 of 198, found by the books-sound report). Synthetic company.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-06-15');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;

const stored = async (schema: string, name: string) =>
  Number(
    (
      (await fyo.db.getAllRaw(schema, {
        fields: ['outstandingAmount'],
        filters: { name },
      })) as { outstandingAmount: unknown }[]
    )[0].outstandingAmount
  );

async function draft(schemaName: Kind, extra: Record<string, unknown>) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Acme',
    account: schemaName === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    ...extra,
    items: [
      {
        item: 'Widget',
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'GST 10',
        itemDiscountPercent: extra.discountAfterTax ? 10 : 0,
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

async function credit(inv: Invoice, quantity?: number) {
  const note = (withReturnReason(await inv.getReturnDoc()))!;
  if (quantity !== undefined) {
    await note.items![0].set('quantity', -quantity);
  }
  note.date = DATE;
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

test('setup: a US company, 10% tax, discounting on', async () => {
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
      name: 'GST 10',
      details: [{ account: 'Tax A', rate: 10 }],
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
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
});

for (const [label, extra] of [
  ['10% after tax (item 10%)', { discountAfterTax: true }],
  ['invoice 10%', { discountPercent: 10 }],
] as const) {
  for (const schemaName of [SI, PI] as const) {
    test(`${schemaName}, ${label}: outstanding = the grand total; a full credit note → 0`, async (t) => {
      const inv = await draft(schemaName, extra);
      t.equal(
        await stored(schemaName, inv.name!),
        inv.baseGrandTotal!.float,
        `the draft stores its own grand total as outstanding (${
          inv.baseGrandTotal!.float
        })`
      );
      await inv.submit();
      const grand = inv.grandTotal!.float;
      t.ok(grand < 220, `posted with its discount: grand ${grand}`);
      t.equal(
        await stored(schemaName, inv.name!),
        grand,
        'posted: outstanding = grand'
      );
      t.equal(inv.outstandingAmount!.float, grand, 'and the instance says so');
      await credit(inv);
      t.equal(
        await stored(schemaName, inv.name!),
        0,
        'a full credit / debit note: exactly 0 (was the discount)'
      );
    });
  }
}

test('a partial credit note (invoice 10%) leaves the rest of the grand total', async (t) => {
  // A partial note on a discount-AFTER-TAX invoice over-discounts (one of
  // two units: discount 33, not 11): reported to lead apart from #54 item 2.
  const inv = await draft(SI, { discountPercent: 10 });
  await inv.submit();
  // #122: tax on the discounted 180, so 180 + 18 (was 180 + 20 = 200).
  t.equal(inv.grandTotal!.float, 198, 'grand 198');
  const note = await credit(inv, 1);
  t.equal(note.grandTotal!.float, -99, 'the note: one of two, -(90 + 9)');
  t.equal(await stored(SI, inv.name!), 99, 'outstanding 198 - 99 = 99');
});

test('cleanup', async () => {
  await fyo.close();
});
