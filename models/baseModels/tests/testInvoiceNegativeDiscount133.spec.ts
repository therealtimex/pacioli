/**
 * Pacioli (task rd2, #133, the lead's decision): an invoice line refuses a
 * discount amount below zero. Upstream took one, which raised the price (a
 * surcharge in effect); a return line refuses it since rd1. Set on a line,
 * it is refused at once; a draft stored with one before still opens, and
 * is refused when it is saved or posted, with a plain message naming the
 * line. A document posted with one before is left alone: it still cancels.
 * A note against it is refused, since it would credit more than was
 * charged (the lead's call, plan-p3 §5). Synthetic US company.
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
const SQ = ModelNameEnum.SalesQuote;
type Kind = typeof SI | typeof PI | typeof SQ;
const ITEM_TABLE: Record<Kind, string> = {
  [SI]: 'SalesInvoiceItem',
  [PI]: 'PurchaseInvoiceItem',
  [SQ]: 'SalesQuoteItem',
};

const errorOf = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

/** A draft with two lines; the second has 100 off each unit. */
async function draft(kind: Kind) {
  const doc = fyo.doc.getNewDoc(kind, {
    party: 'Sample Customer',
    ...(kind === SQ ? {} : { account: kind === SI ? 'Debtors' : 'Creditors' }),
    date: DATE,
    items: [
      { item: 'Sample Service', rate: fyo.pesa(1000), quantity: 1 },
      {
        item: 'Sample Service',
        rate: fyo.pesa(1000),
        quantity: 2,
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(100),
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

/** As if saved before this change: line 2's discount written as −100. */
async function storeNegative(doc: Invoice): Promise<Invoice> {
  const row = doc.items![1];
  await fyo.db.update(ITEM_TABLE[doc.schemaName as Kind], {
    name: row.name!,
    itemDiscountAmount: fyo.pesa(-100),
  });
  return (await fyo.doc.getDoc(doc.schemaName, doc.name!, {
    skipDocumentCache: true,
  })) as Invoice;
}

/**
 * As if posted before this change: the check is skipped for this one
 * submit, so the invoice holds −100 per unit on line 2.
 */
async function postedWithSurcharge(kind: Kind): Promise<Invoice> {
  const doc = await draft(kind);
  await doc.items![1].set('itemDiscountAmount', fyo.pesa(0));
  doc.items![1].itemDiscountAmount = fyo.pesa(-100);
  const own = doc as unknown as { validateLineDiscountAmounts: () => void };
  own.validateLineDiscountAmounts = async () => undefined;
  await doc.runFormulas();
  await doc.submit();
  return (await fyo.doc.getDoc(kind, doc.name!, {
    skipDocumentCache: true,
  })) as Invoice;
}

const LINE_MESSAGE =
  "Line 2 (Sample Service): the discount amount ($ -100.00) is below zero. A discount can't raise the price: set it to 0 or more, or raise the rate.";

test('setup: a US company, discounting on, Discounts account', async () => {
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

for (const kind of [SI, PI, SQ] as Kind[]) {
  test(`rd2 ${kind}: a line refuses a discount amount below zero when it is set`, async (t) => {
    const doc = await draft(kind);
    const line = doc.items![1];
    for (const v of [-100, -0.01, -2000]) {
      t.equal(
        await errorOf(() => line.set('itemDiscountAmount', fyo.pesa(v))),
        `Discount Amount (${fyo.format(
          fyo.pesa(v),
          'Currency'
        )}) cannot be less than zero.`,
        `${v} refused`
      );
      t.equal(line.itemDiscountAmount!.float, 100, `${v}: the line keeps 100`);
    }
    await line.set('itemDiscountAmount', fyo.pesa(0));
    t.equal(line.itemDiscountAmount!.float, 0, '0 accepted');
    // Task bg1 (#133): the amount is per unit, so its top is the rate
    // (1,000), no longer the line (2,000).
    await line.set('itemDiscountAmount', fyo.pesa(1000));
    t.equal(line.itemDiscountAmount!.float, 1000, 'the rate accepted');
  });

  test(`rd2 ${kind}: a draft stored with one opens, and saving it is refused`, async (t) => {
    const stored = await storeNegative(await draft(kind));
    t.equal(
      stored.items![1].itemDiscountAmount!.float,
      -100,
      'it opens, with −100 on line 2'
    );
    t.equal(stored.items![0].amount!.float, 1000, 'line 1 reads as stored');
    t.equal(
      await errorOf(() => stored.sync()),
      LINE_MESSAGE,
      'saving: refused'
    );

    // The way out the message names: 0 or more (reopened: a refused save
    // leaves the instance's modified time moved, as any refusal in
    // validate does upstream).
    const again = (await fyo.doc.getDoc(kind, stored.name!, {
      skipDocumentCache: true,
    })) as Invoice;
    await again.items![1].set('itemDiscountAmount', fyo.pesa(50));
    await again.sync();
    const saved = (await fyo.doc.getDoc(kind, stored.name!, {
      skipDocumentCache: true,
    })) as Invoice;
    t.equal(saved.items![1].itemDiscountAmount!.float, 50, '50 saves');
  });
}

for (const kind of [SI, PI] as Kind[]) {
  test(`rd2 ${kind}: posting a draft stored with one is refused`, async (t) => {
    const stored = await storeNegative(await draft(kind));
    t.equal(
      await errorOf(() => stored.submit()),
      LINE_MESSAGE,
      'posting: refused'
    );
    const rows = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      filters: { referenceName: stored.name! },
    });
    t.equal(rows.length, 0, 'nothing posted');
    const [row] = (await fyo.db.getAllRaw(kind, {
      fields: ['submitted'],
      filters: { name: stored.name! },
    })) as { submitted: unknown }[];
    t.notOk(Number(row.submitted), 'still a draft');
  });

  test(`rd2 ${kind}: a note against a document posted with one is refused`, async (t) => {
    const posted = await postedWithSurcharge(kind);
    t.ok(posted.submitted, 'posted');
    t.equal(posted.items![1].itemDiscountAmount!.float, -100, 'with −100');

    // The note copies the invoice's terms, −100 included. It takes a
    // discount by size, so it would credit more than was charged (base:
    // −2,800 against 3,200): refused (the lead's call (a), plan-p3 §5).
    const note = withReturnReason(await posted.getReturnDoc())!;
    note.date = DATE;
    await note.runFormulas();
    const name = posted.name!;
    t.equal(
      await errorOf(() => note.sync()),
      `Line 2 (Sample Service): the discount amount ($ -100.00) is below zero, a surcharge on ${name}. A note can't return it: it would credit more than was charged. Cancel ${name} if nothing has been filed on it; otherwise make an adjusting entry with your accountant.`,
      'saving its note: refused, with the way out'
    );
    const notes = await fyo.db.getAllRaw(kind, {
      filters: { returnAgainst: name },
    });
    t.equal(notes.length, 0, 'no note saved');
  });

  test(`rd2 ${kind}: a document posted with one before still cancels`, async (t) => {
    const posted = await postedWithSurcharge(kind);
    t.equal(await errorOf(() => posted.cancel()), null, 'it cancels');
    t.ok(posted.cancelled, 'cancelled');
  });
}

test('cleanup', async () => {
  await fyo.close();
});
