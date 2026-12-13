import { INVOICE_NOW_PURCHASE } from '../gallery/sample/invoiceNow';
import test from 'tape';
import { refusalWords } from '../src/lib/ownDraft';
import { LANGS, translate, TABLES } from '../src/lib/i18n';
test('prepared InvoiceNow refusal is localized on single and batch approval surfaces', (t) => {
  for (const lang of LANGS) {
    const t9n = (key: string) => translate(lang, key);
    t.equal(
      refusalWords(
        'BUSINESS_RULE_VIOLATION',
        { coreCode: 'INVOICENOW_PREPARED' },
        t9n
      ),
      TABLES[lang]['own.refused.invoiceNowPrepared'],
      `${lang}: owner words`
    );
    t.notEqual(
      TABLES[lang]['own.refused.invoiceNowPrepared'],
      'own.refused.invoiceNowPrepared',
      'real words'
    );
  }
  t.equal(
    refusalWords('BUSINESS_RULE_VIOLATION', {}, (k) => k),
    null,
    'unrelated refusals unchanged'
  );
  t.end();
});

test('the approval summary shows the signed identity and purchase provenance', async (t) => {
  const { documentView } = await import('../src/lib/view');
  const snapshot = {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-SYNTHETIC',
    currency: 'SGD',
    invoiceNow: {
      partyLegalIdentity: {
        legalRegistrationNumber: '202612345A',
        isIndividual: false,
      },
      receivedByPeppol: true,
      supplierDocumentUuid: '12345678-1234-4234-8234-123456789abc',
    },
  };
  const fields = Object.fromEntries(documentView(snapshot, 'SGD', 'en').fields);
  t.equal(
    fields['field.legalRegistrationNumber'],
    '202612345A',
    'the number as signed'
  );
  t.equal(
    fields['field.receivedByPeppol'],
    '__YES__',
    'receipt flag as signed'
  );
  t.equal(
    fields['field.supplierDocumentUuid'],
    snapshot.invoiceNow.supplierDocumentUuid,
    'supplier UUID as signed'
  );
  const missing = Object.fromEntries(
    documentView(
      { ...snapshot, invoiceNow: { partyLegalIdentity: null } },
      'SGD'
    ).fields
  );
  t.equal(
    missing['field.legalRegistrationNumber'],
    '__INVOICENOW_IDENTITY_MISSING__',
    'missing snapshot explicit'
  );
  const individual = Object.fromEntries(
    documentView(
      {
        ...snapshot,
        invoiceNow: {
          partyLegalIdentity: {
            isIndividual: true,
            legalRegistrationNumber: null,
          },
        },
      },
      'SGD'
    ).fields
  );
  t.equal(
    individual['field.legalRegistrationNumber'],
    '__INVOICENOW_INDIVIDUAL__',
    'individual stated without inventing a number'
  );
  const ordinary = Object.fromEntries(
    documentView({ schemaName: 'SalesInvoice', name: 'SINV-SYNTHETIC' }, 'USD')
      .fields
  );
  t.notOk(
    ordinary['field.legalRegistrationNumber'],
    'no extra field for an old non-Singapore snapshot'
  );
  t.end();
});

test('the actual InvoiceNow gallery purchase has balanced ledger lines', async (t) => {
  const { documentView } = await import('../src/lib/view');
  const shown = documentView(INVOICE_NOW_PURCHASE, 'SGD', 'en');
  t.equal(shown.balanced, true, 'normal sample shows no red imbalance');
  t.deepEqual(shown.totals, { debit: '100.00', credit: '100.00' });
  t.end();
});
