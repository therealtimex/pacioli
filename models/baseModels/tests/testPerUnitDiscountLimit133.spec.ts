/**
 * Pacioli (task bg1, #133, rd2 follow-up 1): a line's discount amount is per
 * unit (rd2: every posting path multiplies it by the quantity), but its
 * validator compared it with the whole line. So 1,500 off each of 2 × 1,000
 * passed, and the line went to −1,000 (2 × (1,000 − 1,500)). The limit is
 * now the rate: equal to it passes (the line is free), one cent over is
 * refused, on an invoice and on a note (whose line amount is negative while
 * its rate is not). Synthetic US company.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-03-10');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;

const OVER =
  /^Discount Amount \(.+\) is taken off each unit, so it cannot be greater than the rate \(.+\)\. Enter the discount for one unit, or use Discount Percent\.$/;

test('setup: a US company, discounting on', async () => {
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
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Service',
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Sample Customer', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
});

/** A draft invoice of `quantity` × `rate`, its line set to a per-unit amount. */
async function draft(kind: Kind, rate: number, quantity: number) {
  const doc = fyo.doc.getNewDoc(kind, {
    party: 'Sample Customer',
    account: kind === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    items: [
      {
        item: 'Sample Service',
        rate: fyo.pesa(rate),
        quantity,
        setItemDiscountAmount: true,
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  return doc;
}

/** A draft note returning both units of a posted 2 × 1,000 invoice. */
async function draftNote(kind: Kind) {
  const inv = await draft(kind, 1000, 2);
  await inv.sync();
  await inv.submit();
  const doc = withReturnReason(await inv.getReturnDoc())!;
  doc.date = DATE;
  await doc.runFormulas();
  await doc.items![0].set('setItemDiscountAmount', true);
  return doc;
}

async function setOutcome(doc: Invoice, perUnit: number) {
  try {
    await doc.items![0].set('itemDiscountAmount', fyo.pesa(perUnit));
    return 'accepted';
  } catch (e) {
    return (e as Error).message;
  }
}

for (const kind of [SI, PI] as const) {
  test(`bg1 ${kind}: 1,500 off each of 2 × 1,000 is refused (the line would be −1,000)`, async (t) => {
    const doc = await draft(kind, 1000, 2);
    t.equal(doc.items![0].amount!.float, 2000, 'the line is 2,000');
    t.match(await setOutcome(doc, 1500), OVER, '1,500 per unit: refused');
    t.match(
      await setOutcome(doc, 1500),
      /^Discount Amount \(\$ 1,500\.00\) .* the rate \(\$ 1,000\.00\)\./,
      'names the discount and the rate'
    );
  });

  for (const quantity of [1, 2, 7]) {
    test(`bg1 ${kind}: ${quantity} × 1,000, the boundary is the rate`, async (t) => {
      const doc = await draft(kind, 1000, quantity);
      t.equal(await setOutcome(doc, 1000), 'accepted', '1,000 per unit');
      await doc.runFormulas();
      t.equal(
        doc.items![0].itemDiscountedTotal!.float,
        0,
        'the line is free, not below zero'
      );
      t.match(await setOutcome(doc, 1000.01), OVER, '1,000.01 per unit');
      t.equal(await setOutcome(doc, 999.99), 'accepted', '999.99 per unit');
    });
  }

  test(`bg1 ${kind}: a rate with cents, 3 × 12.34`, async (t) => {
    const doc = await draft(kind, 12.34, 3);
    t.equal(await setOutcome(doc, 12.34), 'accepted', '12.34 per unit');
    t.match(await setOutcome(doc, 12.35), OVER, '12.35 per unit');
  });

  test(`bg1 ${kind}: a note of 2 × 1,000 (line −2,000) refuses more than the rate`, async (t) => {
    const doc = await draftNote(kind);
    const line = doc.items![0];
    t.equal(line.amount!.float, -2000, 'the line is −2,000');
    t.equal(line.rate!.float, 1000, 'the rate is 1,000');
    t.equal(await setOutcome(doc, 1000), 'accepted', '1,000 per unit');
    t.match(await setOutcome(doc, 1000.01), OVER, '1,000.01 per unit');
    t.match(await setOutcome(doc, 1500), OVER, '1,500 per unit');
    t.match(
      await setOutcome(doc, 1500),
      /the rate \(\$ 1,000\.00\)\./,
      'names the rate by its size'
    );
    t.equal(await setOutcome(doc, 100), 'accepted', '100 per unit');
  });
}

test('cleanup', async () => {
  await fyo.close();
});
