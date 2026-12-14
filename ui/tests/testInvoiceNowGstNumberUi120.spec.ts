/** task gstn (#120): the signed customer GST number and the SRCA-S refusal on the page. Synthetic. */
import test from 'tape';
import { refusalWords } from '../src/lib/ownDraft';
import { LANGS, translate, TABLES } from '../src/lib/i18n';

test('an SRCA-S sale without the customer GST number: owner words in each language', (t) => {
  for (const lang of LANGS) {
    const words = refusalWords(
      'BUSINESS_RULE_VIOLATION',
      { coreCode: 'SG_SRCA_S_NO_CUSTOMER_GST', field: 'party' },
      (key: string) => translate(lang, key)
    );
    t.equal(
      words,
      TABLES[lang]['own.refused.srcaSNoCustomerGst'],
      `${lang}: words`
    );
    t.match(String(words), /SRCA-S/, `${lang}: names the code`);
    t.notEqual(words, 'own.refused.srcaSNoCustomerGst', `${lang}: real words`);
    t.notEqual(
      translate(lang, 'field.partyGstRegistrationNumber'),
      'field.partyGstRegistrationNumber',
      `${lang}: summary label`
    );
  }
  t.end();
});

test('the approval summary shows the customer GST number only when signed, only on a sale', async (t) => {
  const { documentView } = await import('../src/lib/view');
  const identity = {
    legalRegistrationNumber: '202612345A',
    isIndividual: false,
  };
  const sale = {
    schemaName: 'SalesInvoice',
    name: 'SINV-SYNTHETIC',
    currency: 'SGD',
    invoiceNow: {
      partyLegalIdentity: identity,
      partyGstRegistrationNumber: 'M21234567K',
    },
  };
  const fields = (snapshot: Record<string, unknown>) =>
    Object.fromEntries(documentView(snapshot, 'SGD', 'en').fields);
  t.equal(
    fields(sale)['field.partyGstRegistrationNumber'],
    'M21234567K',
    'as signed'
  );
  t.equal(
    fields(sale)['field.legalRegistrationNumber'],
    '202612345A',
    'UEN row kept'
  );
  t.notOk(
    'field.partyGstRegistrationNumber' in
      fields({ ...sale, invoiceNow: { partyLegalIdentity: identity } }),
    'none signed: no row'
  );
  t.notOk(
    'field.partyGstRegistrationNumber' in
      fields({
        ...sale,
        schemaName: 'PurchaseInvoice',
        name: 'PINV-SYNTHETIC',
      }),
    'a purchase: no row'
  );
  t.end();
});
