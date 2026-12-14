/**
 * Task c145 (bg1 piece 1 follow-ups 1 and 2, #133): a line's discount
 * amount is per unit, so it can't be more than the rate. InvoiceItem
 * refuses one when it is set (bg1), but these got past that and posted a
 * line below zero:
 * - a line built with the amount (getNewDoc, as model code does);
 * - a draft stored before bg1;
 * - the rate lowered after the discount was set.
 * Invoice.validateLineDiscountAmounts now refuses them at save and at
 * posting, naming the line, with the way out; the refused instance keeps
 * its modified time (bg1 piece 3), so it saves once fixed. A posted
 * document is left alone (cancelling it works); a note against an invoice
 * posted with one is refused (the lead's (b), as rd2's negative case).
 * Synthetic US company.
 */
import type { DocValueMap } from 'fyo/core/types';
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
const ITEM_SCHEMA: Record<Kind, string> = {
  [SI]: ModelNameEnum.SalesInvoiceItem,
  [PI]: ModelNameEnum.PurchaseInvoiceItem,
};

const over = (amount: string, rate: string) =>
  `Line 1 (Sample Service): the discount amount (${amount}) is taken off each unit, so it can't be more than the rate (${rate}). Lower the discount to ${rate} or less, raise the rate, or use Discount Percent.`;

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

/** A draft of 2 × 1,000 with `perUnit` off each unit, built in one go. */
function built(kind: Kind, perUnit: number, line: DocValueMap = {}) {
  return fyo.doc.getNewDoc(kind, {
    party: 'Sample Customer',
    account: kind === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    items: [
      {
        item: 'Sample Service',
        rate: fyo.pesa(1000),
        quantity: 2,
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(perUnit),
        ...line,
      },
    ],
  }) as Invoice;
}

async function errorOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'no error';
  } catch (error) {
    return (error as Error).message;
  }
}

const count = async (kind: Kind) =>
  ((await fyo.db.getAllRaw(kind, { fields: ['name'] })) as []).length;

const load = async (kind: Kind, name: string) =>
  (await fyo.doc.getDoc(kind, name, { skipDocumentCache: true })) as Invoice;

/** Writes the line's stored discount straight to the database. */
async function storeLine(kind: Kind, doc: Invoice, values: DocValueMap) {
  await fyo.db.update(ITEM_SCHEMA[kind], {
    name: doc.items![0].name!,
    ...values,
  });
  return load(kind, doc.name!);
}

const ledgerRows = async (name: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { referenceName: name },
    })) as []
  ).length;

for (const kind of [SI, PI] as Kind[]) {
  test(`${kind}: a line built with more than the rate off is refused at the first save`, async (t) => {
    const before = await count(kind);
    const doc = built(kind, 1500);
    await doc.runFormulas();
    t.equal(
      await errorOf(() => doc.sync()),
      over('$ 1,500.00', '$ 1,000.00'),
      'refused, naming the line, the discount and the rate'
    );
    t.equal(await count(kind), before, 'nothing was stored');

    const exact = built(kind, 1000);
    await exact.runFormulas();
    await exact.sync();
    t.equal(
      exact.grandTotal!.float,
      0,
      'exactly the rate saves: the line is free'
    );
  });

  test(`${kind}: a draft stored with more than the rate off opens, and saving it is refused`, async (t) => {
    const draft = built(kind, 100);
    await draft.runFormulas();
    await draft.sync();
    const stored = await storeLine(kind, draft, {
      itemDiscountAmount: fyo.pesa(1500),
    });
    t.equal(
      stored.items![0].itemDiscountAmount!.float,
      1500,
      'it opens, with 1,500 off'
    );
    const modified = (stored.modified as Date).toISOString();
    t.equal(
      await errorOf(() => stored.sync()),
      over('$ 1,500.00', '$ 1,000.00'),
      'saving: refused, with the way out'
    );
    t.equal(
      (stored.modified as Date).toISOString(),
      modified,
      'the refused instance keeps its modified time'
    );

    // The way out the message names, on the same instance.
    await stored.items![0].set('itemDiscountAmount', fyo.pesa(900));
    await stored.sync();
    const saved = await load(kind, stored.name!);
    t.equal(saved.items![0].itemDiscountAmount!.float, 900, '900 saves');
  });

  test(`${kind}: posting a draft stored with more than the rate off is refused`, async (t) => {
    const draft = built(kind, 100);
    await draft.runFormulas();
    await draft.sync();
    const stored = await storeLine(kind, draft, {
      itemDiscountAmount: fyo.pesa(1000.01),
    });
    t.equal(
      await errorOf(() => stored.submit()),
      over('$ 1,000.01', '$ 1,000.00'),
      'posting: refused, a cent over'
    );
    t.equal(await ledgerRows(stored.name!), 0, 'nothing posted');
    const [row] = (await fyo.db.getAllRaw(kind, {
      fields: ['submitted'],
      filters: { name: stored.name! },
    })) as { submitted: unknown }[];
    t.notOk(Number(row.submitted), 'still a draft');
  });

  test(`${kind}: lowering the rate below the discount is refused at save`, async (t) => {
    const doc = built(kind, 1000);
    await doc.runFormulas();
    await doc.sync();
    await doc.items![0].set('rate', fyo.pesa(900));
    t.equal(
      doc.items![0].rate!.float,
      900,
      'the rate itself is accepted when set'
    );
    const modified = (doc.modified as Date).toISOString();
    t.equal(
      await errorOf(() => doc.sync()),
      over('$ 1,000.00', '$ 900.00'),
      'saving: refused, naming the new rate'
    );
    t.equal(
      (doc.modified as Date).toISOString(),
      modified,
      'the refused instance keeps its modified time'
    );
    await doc.items![0].set('rate', fyo.pesa(1000));
    await doc.sync();
    t.equal(
      (await load(kind, doc.name!)).items![0].rate!.float,
      1000,
      'the rate back: saves'
    );
  });

  test(`${kind}: an amount kept while the line is on a percentage isn't refused`, async (t) => {
    const draft = built(kind, 0, {
      setItemDiscountAmount: false,
      itemDiscountPercent: 10,
    });
    await draft.runFormulas();
    await draft.sync();
    const stored = await storeLine(kind, draft, {
      itemDiscountAmount: fyo.pesa(1500),
    });
    await stored.sync();
    t.pass('saves: the amount is not used');
    await stored.submit();
    t.ok(stored.submitted, 'and posts');
  });

  test(`${kind}: a document posted with more than the rate off is left alone, and cancels`, async (t) => {
    const doc = built(kind, 100);
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    const posted = await storeLine(kind, doc, {
      itemDiscountAmount: fyo.pesa(1500),
    });
    t.equal(posted.items![0].itemDiscountAmount!.float, 1500, 'it opens');
    await posted.cancel();
    t.ok(posted.cancelled, 'cancelling still works');
  });
}

test('a note against an invoice posted with more than the rate off is refused', async (t) => {
  // As if posted before bg1: the check is skipped for this one submit (as
  // rd2's spec does), so the invoice posts 1,500 off each unit.
  const inv = built(SI, 100);
  await inv.runFormulas();
  await inv.sync();
  inv.items![0].itemDiscountAmount = fyo.pesa(1500);
  const own = inv as unknown as { validateLineDiscountAmounts: () => void };
  own.validateLineDiscountAmounts = async () => undefined;
  await inv.runFormulas();
  await inv.submit();
  const posted = await load(SI, inv.name!);
  t.equal(
    posted.items![0].itemDiscountAmount!.float,
    1500,
    'posted with 1,500 off'
  );
  const note = withReturnReason(await posted.getReturnDoc())!;
  note.date = DATE;
  await note.runFormulas();
  const before = await count(SI);
  const name = posted.name!;
  t.equal(
    await errorOf(() => note.sync()),
    `Line 1 (Sample Service): the discount amount ($ 1,500.00) is more than the rate ($ 1,000.00) on ${name}, so that line was charged below zero. A note can't return it. Cancel ${name} if nothing has been filed on it; otherwise make an adjusting entry with your accountant.`,
    'refused, with the way out'
  );
  t.equal(await count(SI), before, 'nothing was stored');
});

test('a note whose own rate is lowered under the discount gets the invoice words, not blame for its invoice', async (t) => {
  // Verifier c145 v1 S2: the invoice was posted correctly (100 off each of
  // 2 × 1,000); the owner lowers the note's rate to 50, under the copied
  // 100 off. The fix is on the note, so the words say so.
  const inv = built(SI, 100);
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();
  const posted = await load(SI, inv.name!);
  const note = withReturnReason(await posted.getReturnDoc())!;
  note.date = DATE;
  await note.runFormulas();
  await note.items![0].set('rate', fyo.pesa(50));
  t.equal(
    note.items![0].rate!.float,
    50,
    'the lower rate is accepted when set'
  );
  const before = await count(SI);
  const message = await errorOf(() => note.sync());
  t.equal(message, over('$ 100.00', '$ 50.00'), 'refused with the line words');
  t.notOk(message.includes(posted.name!), 'the invoice is not named');
  t.equal(await count(SI), before, 'nothing was stored');

  await note.items![0].set('itemDiscountAmount', fyo.pesa(50));
  await note.sync();
  t.ok(
    note.name && (await fyo.db.exists(SI, note.name)),
    'with the discount lowered to the rate, the note saves'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
