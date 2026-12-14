/**
 * task gstn (#120, L16): the customer's GST registration number signed at
 * posting on Singapore sales, and L-gstn-1 = A (an SRCA-S sale posts only
 * with it). Synthetic data only: no real company data.
 */
import test from 'tape';
import type { DocValueMap } from 'fyo/core/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { Invoice } from '../Invoice/Invoice';
import {
  parseSnapshotGstNumber,
  srcaSNoCustomerGst,
} from '../Invoice/invoiceNow';
import { canonicalJSON, postingContent } from 'models/posting/postingContent';

const fyo = getTestFyo();
const WITH = 'Synthetic GST Buyer';
const WITHOUT = 'Synthetic Unregistered Buyer';
const SUPPLIER = 'Synthetic GST Supplier';
const ITEM = 'Synthetic goods';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const sale = async (
  party: string,
  tax: string | null,
  extra: Row = {}
): Promise<Invoice> => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party,
    account: 'Debtors',
    date: new Date(2026, 2, 10),
    items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(12000), tax }],
    ...extra,
  }) as Invoice;
  await doc.sync();
  return doc;
};
const stored = async (schemaName: string, name: string) =>
  (await fyo.db.get(schemaName, name)) as Row;
const invoiceNowOf = (doc: Invoice) =>
  (postingContent(doc).invoiceNow ?? null) as Row | null;

test('setup: a GST-registered Singapore company, two customers and a supplier', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Synthetic gstn Pte Ltd',
      country: 'Singapore',
      currency: 'SGD',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('gstRegistrationNumber', 'M91234567X');
  for (const [name, role, taxId] of [
    [WITH, 'Customer', ' M21234567K '],
    [WITHOUT, 'Customer', null],
    [SUPPLIER, 'Supplier', '201912345C'],
  ] as const)
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role,
        taxId,
        legalRegistrationNumber: '202612345A',
      } as DocValueMap)
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: ITEM,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  t.ok(await fyo.db.exists('Tax', 'SRCA-S'), 'SRCA-S template made');
  t.end();
});

test('1. an SRCA-S sale signs the customer GST number in its draft and keeps it posted', async (t) => {
  const doc = await sale(WITH, 'SRCA-S');
  t.equal(
    invoiceNowOf(doc)?.partyGstRegistrationNumber,
    'M21234567K',
    'draft content signs the number, trimmed'
  );
  t.deepEqual(
    invoiceNowOf(doc)?.partyLegalIdentity,
    { legalRegistrationNumber: '202612345A', isIndividual: false },
    'legal identity beside it unchanged'
  );
  await doc.submit();
  const row = await stored('SalesInvoice', doc.name!);
  t.equal(
    parseSnapshotGstNumber(row.partyLegalRegistrationSnapshot),
    'M21234567K',
    'stored snapshot keeps the number'
  );
  const signed = canonicalJSON(postingContent(doc));
  // A later change on the party moves nothing posted.
  await fyo.db.update('Party', { name: WITH, taxId: 'M29999999Z' });
  const again = (await fyo.doc.getDoc('SalesInvoice', doc.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  await again.sync();
  t.equal(
    canonicalJSON(postingContent(again)),
    signed,
    'posted content byte-identical after the party changed'
  );
  t.equal(
    invoiceNowOf(again)?.partyGstRegistrationNumber,
    'M21234567K',
    'the signed number, not today’s'
  );
  await fyo.db.update('Party', { name: WITH, taxId: 'M21234567K' });
  t.end();
});

test('2. a draft follows the party until posted', async (t) => {
  const doc = await sale(WITH, 'SR');
  t.equal(invoiceNowOf(doc)?.partyGstRegistrationNumber, 'M21234567K');
  await fyo.db.update('Party', { name: WITH, taxId: 'M28888888Y' });
  await doc.set('date', new Date(2026, 2, 11));
  await doc.sync();
  t.equal(
    invoiceNowOf(doc)?.partyGstRegistrationNumber,
    'M28888888Y',
    'draft re-reads the party'
  );
  await fyo.db.update('Party', { name: WITH, taxId: 'M21234567K' });
  t.end();
});

test('3. no number, a purchase, an older snapshot: no key, bytes as before', async (t) => {
  const plain = await sale(WITHOUT, 'SR');
  t.deepEqual(
    Object.keys(invoiceNowOf(plain) ?? {}),
    ['partyLegalIdentity'],
    'party without a number: only the legal identity'
  );
  t.equal(
    plain.partyLegalRegistrationSnapshot,
    JSON.stringify({
      legalRegistrationNumber: '202612345A',
      isIndividual: false,
    }),
    'snapshot bytes as in2a wrote them'
  );
  const purchase = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: SUPPLIER,
    account: 'Creditors',
    date: new Date(2026, 2, 10),
    items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(100), tax: 'TX' }],
  }) as Invoice;
  await purchase.sync();
  t.notOk(
    'partyGstRegistrationNumber' in (invoiceNowOf(purchase) ?? {}),
    'purchase: no key'
  );
  t.notOk(
    parseSnapshotGstNumber(purchase.partyLegalRegistrationSnapshot),
    'purchase snapshot has no number'
  );
  // A sale posted before gstn: its stored snapshot has no number.
  const old = await sale(WITH, 'SR');
  await old.submit();
  const before = JSON.stringify({
    legalRegistrationNumber: '202612345A',
    isIndividual: false,
  });
  await fyo.db.update('SalesInvoice', {
    name: old.name!,
    partyLegalRegistrationSnapshot: before,
  });
  const reread = (await fyo.doc.getDoc('SalesInvoice', old.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  await reread.sync();
  t.equal(
    reread.partyLegalRegistrationSnapshot,
    before,
    'older snapshot kept: no live fallback'
  );
  t.deepEqual(
    invoiceNowOf(reread),
    {
      partyLegalIdentity: {
        legalRegistrationNumber: '202612345A',
        isIndividual: false,
      },
    },
    'older document signs what it signed before'
  );
  t.equal(parseSnapshotGstNumber('{not json'), null, 'bad JSON: null');
  t.equal(parseSnapshotGstNumber(null), null, 'null: null');
  t.equal(
    parseSnapshotGstNumber('{"gstRegistrationNumber":"  "}'),
    null,
    'blank: null'
  );
  t.end();
});

test('4. L-gstn-1: an SRCA-S sale without the customer GST number is refused at posting; drafts save', async (t) => {
  const doc = await sale(WITHOUT, 'SRCA-S');
  t.ok(doc.name, 'the draft saves');
  t.equal(
    (await srcaSNoCustomerGst(doc))?.code,
    'SG_SRCA_S_NO_CUSTOMER_GST',
    'the check names it'
  );
  let err: Row | null = null;
  try {
    await doc.submit();
  } catch (e) {
    err = e as Row;
  }
  t.equal(err?.code, 'SG_SRCA_S_NO_CUSTOMER_GST', 'posting refused');
  t.equal(err?.field, 'party', 'on the party');
  t.match(
    String(err?.message),
    /set_party_gst_registration_number.*another GST code.*Nothing was posted\.$/,
    'the way out in the words'
  );
  const row = await stored('SalesInvoice', doc.name!);
  t.notOk(row.submitted, 'nothing stored as posted');
  t.notOk(row.documentUuid, 'no UUID given');
  const entries = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    filters: { referenceName: doc.name! },
  });
  t.equal(entries.length, 0, 'no ledger rows');
  // An SR sale for the same customer posts.
  const sr = await sale(WITHOUT, 'SR');
  await sr.submit();
  t.ok((await stored('SalesInvoice', sr.name!)).submitted, 'SR posts');
  t.end();
});

test('5. a credit note against an SRCA-S sale is never refused', async (t) => {
  const original = await sale(WITH, 'SRCA-S');
  await original.submit();
  // The customer's number is gone since (a deregistration).
  await fyo.db.update('Party', { name: WITH, taxId: null });
  const note = (await original.getReturnDoc()) as Invoice;
  await note.set('returnReason', 'Synthetic goods returned');
  await note.sync();
  t.equal(
    await srcaSNoCustomerGst(note),
    null,
    'the check skips a credit note'
  );
  await note.submit();
  const row = await stored('SalesInvoice', note.name!);
  t.ok(row.submitted, 'the credit note posts');
  t.notOk(
    parseSnapshotGstNumber(row.partyLegalRegistrationSnapshot),
    'and signs no number, as the party has none now'
  );
  await fyo.db.update('Party', { name: WITH, taxId: 'M21234567K' });
  const original2 = await sale(WITH, 'SRCA-S');
  await original2.submit();
  const note2 = (await original2.getReturnDoc()) as Invoice;
  await note2.set('returnReason', 'Synthetic goods returned');
  await note2.sync();
  t.equal(
    invoiceNowOf(note2)?.partyGstRegistrationNumber,
    'M21234567K',
    'a credit note signs the number when the party has one'
  );
  t.end();
});

test('teardown', async (t) => {
  await fyo.close();
  t.end();
});

test('6. a non-Singapore company is unchanged', async (t) => {
  const other = getTestFyo();
  try {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Synthetic Other Co',
        country: 'United States',
        currency: 'USD',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      },
      other
    );
    await other.doc
      .getNewDoc('Party', {
        name: WITH,
        role: 'Customer',
        taxId: '12-3456789',
      } as DocValueMap)
      .sync();
    // A customer with no number: the check must skip it for the country.
    await other.doc
      .getNewDoc('Party', { name: WITHOUT, role: 'Customer' } as DocValueMap)
      .sync();
    const accounts = (await other.db.getAllRaw('Account', {
      fields: ['name', 'rootType'],
      filters: { isGroup: false },
    })) as Row[];
    await other.doc
      .getNewDoc('Item', {
        name: ITEM,
        for: 'Both',
        itemType: 'Service',
        incomeAccount: accounts.find((a) => a.rootType === 'Income')!.name,
        expenseAccount: accounts.find((a) => a.rootType === 'Expense')!.name,
      })
      .sync();
    const receivable = accounts.find((a) => a.rootType === 'Asset')!.name;
    const doc = other.doc.getNewDoc('SalesInvoice', {
      party: WITH,
      account: receivable,
      date: new Date(2026, 2, 10),
      items: [{ item: ITEM, quantity: 1, rate: other.pesa(100), tax: null }],
    }) as Invoice;
    await doc.sync();
    t.notOk(postingContent(doc).invoiceNow, 'no InvoiceNow block');
    t.notOk(doc.partyLegalRegistrationSnapshot, 'no snapshot');
    doc.items![0].tax = 'SRCA-S';
    doc.party = WITHOUT;
    t.equal(
      await srcaSNoCustomerGst(doc),
      null,
      'a template named SRCA-S elsewhere is not refused'
    );
  } finally {
    await other.close();
  }
  t.end();
});
