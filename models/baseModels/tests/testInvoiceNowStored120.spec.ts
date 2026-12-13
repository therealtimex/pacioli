/** Synthetic InvoiceNow data: no real company data. */
import test from 'tape';
import { rejects } from 'assert';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { Invoice } from '../Invoice/Invoice';
import {
  markInvoiceNowPrepared,
  assertInvoiceNowCancellable,
} from '../Invoice/invoiceNow';
import { postingContent } from 'models/posting/postingContent';
const fyo = getTestFyo();
test('InvoiceNow setup and stored schema contract', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Synthetic Stored Pte Ltd',
      country: 'Singapore',
      currency: 'SGD',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  for (const [model, fields] of Object.entries({
    Party: ['legalRegistrationNumber', 'isIndividual'],
    SalesInvoice: [
      'documentUuid',
      'partyLegalRegistrationSnapshot',
      'invoiceNowPreparedAt',
      'invoiceNowPreparedBy',
      'invoiceNowGstAtPreparation',
    ],
    PurchaseInvoice: ['receivedByPeppol', 'supplierDocumentUuid'],
    AccountingSettings: ['peppolId'],
    UOM: ['uneceCode'],
  })) {
    for (const field of fields)
      t.ok(fyo.getField(model, field), `${model}.${field}`);
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Synthetic Buyer',
      role: 'Both',
      legalRegistrationNumber: '202612345A',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Synthetic service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('gstRegistrationNumber', 'M91234567X');
  t.end();
});
const draft = async () => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Synthetic Buyer',
    account: 'Debtors',
    date: new Date(2026, 2, 10),
    items: [{ item: 'Synthetic service', quantity: 1, rate: fyo.pesa(100) }],
  }) as Invoice;
  await doc.sync();
  return doc;
};
test('legal identity is signed and frozen; UUID survives same record, duplicate gets a new one', async (t) => {
  const doc = await draft();
  const before = postingContent(doc);
  t.ok(before.invoiceNow, 'Singapore identity in approval');
  t.notOk(doc.documentUuid, 'draft has no UUID');
  await doc.submit();
  const uuid = doc.documentUuid;
  t.match(String(uuid), /^[0-9a-f-]{36}$/i, 'first posting UUID');
  const snapshot = doc.partyLegalRegistrationSnapshot;
  const party = await fyo.doc.getDoc('Party', 'Synthetic Buyer');
  await party.setAndSync('legalRegistrationNumber', '202698765B');
  await doc.runFormulas();
  t.equal(
    doc.partyLegalRegistrationSnapshot,
    snapshot,
    'posted identity frozen'
  );
  t.equal(doc.documentUuid, uuid, 'UUID fixed');
  const copy = doc.duplicate() as Invoice;
  t.notOk(copy.documentUuid, 'new copy does not reuse UUID');
  t.end();
});
test('prepared GST document refuses cancellation even after settings change and in-memory marker clearing', async (t) => {
  const doc = await draft();
  await doc.submit();
  await fyo.db.update('SalesInvoice', {
    name: doc.name,
    invoiceNowPreparedAt: new Date().toISOString(),
    invoiceNowPreparedBy: 'synthetic-preparer',
    invoiceNowGstAtPreparation: true,
  });
  doc.invoiceNowPreparedAt = null;
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync('gstRegistrationNumber', null);
  await rejects(
    doc.cancel(),
    /credit note/i,
    'prepared document cannot cancel'
  );
  t.notOk(doc.cancelled, 'no cancellation');
  const ordinary = await draft();
  await ordinary.submit();
  await ordinary.cancel();
  t.ok(ordinary.cancelled, 'unprepared cancellation unchanged');
  t.end();
});
test('prepared cancellation matrix, immutable marker, and same-record UUID on cancellation', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  for (const registered of [false, true]) {
    for (const gstAtPreparation of [false, true]) {
      const doc = await draft();
      await doc.submit();
      await fyo.db.update('SalesInvoice', {
        name: doc.name,
        invoiceNowPreparedAt: new Date().toISOString(),
        invoiceNowPreparedBy: 'synthetic-preparer',
        invoiceNowGstAtPreparation: gstAtPreparation,
      });
      await settings.setAndSync(
        'gstRegistrationNumber',
        registered ? 'M91234567X' : null
      );
      if (!registered) await fyo.db.delete('AccountingSettings', 'gstRegistrationNumber');
      if (registered || gstAtPreparation) {
        await rejects(doc.cancel(), /credit note/i);
        await rejects(doc.setAndSync('cancelled', true), /credit note/i);
        await doc.load();
        t.notOk(
          doc.cancelled,
          `GST now=${registered}, at preparation=${gstAtPreparation}: kept posted`
        );
      } else {
        const uuid = doc.documentUuid;
        await doc.cancel();
        t.equal(
          doc.documentUuid,
          uuid,
          'non-GST prepared record may cancel; UUID remains'
        );
      }
    }
  }
  await settings.setAndSync('gstRegistrationNumber', 'M91234567X');
  const marked = await draft();
  await marked.submit();
  await markInvoiceNowPrepared(
    fyo,
    'SalesInvoice',
    String(marked.name),
    'synthetic-preparer'
  );
  await marked.load();
  const at = String(marked.invoiceNowPreparedAt);
  const uuid = marked.documentUuid;
  marked.invoiceNowPreparedAt = null;
  marked.invoiceNowPreparedBy = null;
  marked.invoiceNowGstAtPreparation = false;
  marked.documentUuid = 'forged';
  await marked.sync();
  t.equal(
    String(marked.invoiceNowPreparedAt),
    at,
    'ordinary save cannot clear preparation time'
  );
  t.equal(
    marked.invoiceNowPreparedBy,
    'synthetic-preparer',
    'ordinary save cannot clear preparer'
  );
  t.equal(
    marked.invoiceNowGstAtPreparation,
    true,
    'ordinary save cannot clear GST provenance'
  );
  t.equal(marked.documentUuid, uuid, 'ordinary save cannot replace UUID');
  await markInvoiceNowPrepared(
    fyo,
    'SalesInvoice',
    String(marked.name),
    'second-preparer'
  );
  await marked.load();
  t.equal(
    String(marked.invoiceNowPreparedAt),
    at,
    'repeat preparation keeps first timestamp'
  );
  t.equal(
    marked.invoiceNowPreparedBy,
    'synthetic-preparer',
    'repeat keeps first preparer'
  );
  const system = fyo.singles.SystemSettings!;
  const country = system.countryCode;
  system.countryCode = 'us';
  try {
    await assertInvoiceNowCancellable(marked);
    t.pass('other country is outside rule');
  } finally {
    system.countryCode = country;
  }
  const fresh = await draft();
  await rejects(
    markInvoiceNowPrepared(
      fyo,
      'SalesInvoice',
      String(fresh.name),
      'synthetic-preparer'
    ),
    /posted invoice/i
  );
  t.end();
});
test('close InvoiceNow stored test', async (t) => {
  await fyo.close();
  t.end();
});
