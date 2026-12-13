/**
 * Pacioli (#54 item 5, lead core2-task r31): a PARTIAL credit or debit note
 * takes its share of the invoice's discount. On a discount-after-tax
 * invoice it took the whole invoice-level discount besides its line's
 * (1 of 2 units: discount 33, note -77; now 11, note -99): getReturnDoc's
 * full return had moved the discount to one invoice-level amount, which
 * stayed when the note was cut to a part. An amount discount is prorated by
 * the share of the net returned. Synthetic US company.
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

const partial = async (schemaName: Kind, extra: Record<string, unknown>) => {
  const inv = await draft(schemaName, extra);
  await inv.submit();
  const note = await credit(inv, 1);
  return { inv, note };
};
const discountOf = (d: Invoice) => Math.abs(d.getTotalDiscount().float);

for (const schemaName of [SI, PI] as const) {
  test(`${schemaName}: a partial note, discount after tax: its share`, async (t) => {
    const { inv, note } = await partial(schemaName, { discountAfterTax: true });
    t.deepEqual(
      [inv.grandTotal!.float, discountOf(inv)],
      [198, 22],
      'the invoice: grand 198, discount 22'
    );
    t.deepEqual(
      [note.grandTotal!.float, discountOf(note)],
      [-99, 11],
      'one of two units: discount 11 (was 33), note -99 (was -77)'
    );
    t.equal(await stored(schemaName, inv.name!), 99, 'the invoice owes 99');
  });
}

test('the other kinds, unchanged: invoice percent, the full note', async (t) => {
  const pct = await partial(SI, { discountPercent: 10 });
  t.deepEqual(
    [pct.inv.grandTotal!.float, pct.note.grandTotal!.float],
    [198, -99],
    'invoice 10%: one of two units, -99 (#122: tax on the discounted 180)'
  );
  const inv = await draft(SI, { discountAfterTax: true });
  await inv.submit();
  const full = await credit(inv);
  t.deepEqual(
    [full.grandTotal!.float, discountOf(full)],
    [-198, 20],
    'after tax, the full note: -198, the discount as posted: 22 less its 2 of tax (#122)'
  );
});

test('an amount discount: prorated by the share of the net returned', async (t) => {
  const { inv, note } = await partial(SI, {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(30),
  });
  t.equal(discountOf(inv), 30, 'the invoice: 30 off');
  t.equal(discountOf(note), 15, 'one of two units: 15 off');
  t.equal(
    inv.grandTotal!.float + note.grandTotal!.float,
    await stored(SI, inv.name!),
    'the invoice owes its grand less the note'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
