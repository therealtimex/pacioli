/**
 * Pacioli (task bg1, rd2 follow-up 2): a saved document whose next save is
 * refused can be saved again from the same instance, without reloading.
 * Doc._update moves the instance's modified time before _preSync; only a
 * posting-gate refusal put it back. A refusal in _preSync (a missing value,
 * a field's validator, the document's own validate) left it moved, so the
 * next save compared it with the stored one and said "modified after
 * loading, please reload entry", though nothing had been written.
 * Synthetic US company.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-03-10');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;

const errorOf = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

/** The stored modified time, as an ISO string. */
async function storedModified(schemaName: string, name: string) {
  const row = await fyo.db.get(schemaName, name, ['modified']);
  return (row.modified as Date).toISOString();
}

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

async function savedDraft() {
  const doc = fyo.doc.getNewDoc(SI, {
    party: 'Sample Customer',
    account: 'Debtors',
    date: DATE,
    items: [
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

test('bg1: refused in validate (a discount below zero), saved on the next try', async (t) => {
  const doc = await savedDraft();
  const before = (doc.modified as Date).toISOString();
  const by = doc.modifiedBy;
  // As if loaded with a stored surcharge: assigned past the line's own
  // validator, so Invoice.validate is what refuses it (rd2).
  doc.items![0].itemDiscountAmount = fyo.pesa(-100);
  t.match(
    String(await errorOf(() => doc.sync())),
    /^Line 1 \(Sample Service\): the discount amount \(\$ -100\.00\) is below zero\./,
    'saving: refused by validate'
  );
  t.equal(
    (doc.modified as Date).toISOString(),
    before,
    'the instance keeps its modified time'
  );
  t.equal(doc.modifiedBy, by, 'and who modified it');
  t.equal(await storedModified(SI, doc.name!), before, 'nothing was written');

  // The way out the message names, on the same instance: no reload.
  await doc.items![0].set('itemDiscountAmount', fyo.pesa(50));
  t.equal(await errorOf(() => doc.sync()), null, '50: saves');
  const saved = (await fyo.doc.getDoc(SI, doc.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  t.equal(saved.items![0].itemDiscountAmount!.float, 50, '50 is stored');
  t.notEqual(
    await storedModified(SI, doc.name!),
    before,
    'the save moved the stored modified time'
  );
  t.equal(
    await errorOf(() => doc.sync()),
    null,
    'and the instance saves again after that'
  );
});

test('bg1: refused for a missing value, saved on the next try', async (t) => {
  const doc = await savedDraft();
  const before = (doc.modified as Date).toISOString();
  doc.party = undefined;
  t.match(
    String(await errorOf(() => doc.sync())),
    /^Value missing for/,
    'saving without a party: refused'
  );
  t.equal(
    (doc.modified as Date).toISOString(),
    before,
    'the instance keeps its modified time'
  );
  // The account follows the party (its formula cleared it): both back.
  await doc.set({ party: 'Sample Customer', account: 'Debtors' });
  t.equal(await errorOf(() => doc.sync()), null, 'with the party: saves');
});

test("bg1: refused by a field's validator, saved on the next try", async (t) => {
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, 'Sample Customer');
  const before = (party.modified as Date).toISOString();
  // Assigned past `set`, so _preSync's field validation is what refuses it.
  party.email = 'not an email';
  t.ok(
    String(await errorOf(() => party.sync())).includes('not an email'),
    'saving a bad email: refused'
  );
  t.equal(
    (party.modified as Date).toISOString(),
    before,
    'the instance keeps its modified time'
  );
  await party.set('email', 'customer@example.com');
  t.equal(await errorOf(() => party.sync()), null, 'a good email: saves');
  t.equal(
    (await fyo.db.get(ModelNameEnum.Party, 'Sample Customer', ['email'])).email,
    'customer@example.com',
    'stored'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
