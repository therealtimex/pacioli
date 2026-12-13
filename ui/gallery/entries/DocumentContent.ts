import { h } from 'vue';
import DocumentContent from '../../src/components/DocumentContent.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_INVOICE, VN_INVOICE, VN_PAYMENT } from '../sample/documentPage';
import type { SampleSnapshot } from '../sample/documentPage';
import { defineEntry } from '../types';

/**
 * G3 S9: DocumentContent's own entry (due under D1), so the Document
 * Screen can use it: the Vietnamese sample's invoice and waiting payment.
 */
const content = (snapshot: SampleSnapshot, lines = false) =>
  as(SIGNED_IN.vnOwner, () =>
    h('div', { class: 'ui-card p-4' }, [
      h(DocumentContent, { snapshot, lines }),
    ])
  );

export default defineEntry({
  id: 'document-content',
  title: 'Document content',
  group: 'Document',
  source: 'DocumentContent.vue',
  about:
    'What a document says (#69): its fields, its lines and taxes, its references and, with `lines`, the ledger lines it makes. The same on its own page (in a Card) and in an approval.',
  states: [
    ...(['en', 'vi', 'pl'] as const).flatMap((lang) =>
      (['business', 'individual', 'missing'] as const).map((identity) => ({
        id: `invoicenow-${lang}-${identity}`,
        kind: 'other' as const,
        alone: true,
        label: `Singapore purchase: ${identity}, ${lang}`,
        render: () =>
          as(
            {
              ...SIGNED_IN.owner,
              lang,
              companyView: {
                ...SIGNED_IN.vnOwner.companyView!,
                currency: 'SGD',
                currencyDecimals: 2,
                country: 'Singapore',
                companyName: 'Synthetic InvoiceNow Pte Ltd',
              },
            },
            () =>
              h('div', { class: 'ui-card p-4' }, [
                h(DocumentContent, {
                  snapshot: {
                    schemaName: 'PurchaseInvoice',
                    name: 'PINV-SAMPLE-1',
                    party: 'Synthetic Supplier',
                    currency: 'SGD',
                    date: '2026-03-10',
                    netTotal: '100.00',
                    grandTotal: '100.00',
                    baseGrandTotal: '100.00',
                    items: [],
                    taxes: [],
                    invoiceNow: {
                      partyLegalIdentity:
                        identity === 'missing'
                          ? null
                          : {
                              legalRegistrationNumber:
                                identity === 'business' ? '202612345A' : null,
                              isIndividual: identity === 'individual',
                            },
                      receivedByPeppol: identity === 'business',
                      supplierDocumentUuid:
                        identity === 'business'
                          ? '12345678-1234-4234-8234-123456789abc'
                          : null,
                    },
                  },
                }),
              ])
          ),
      }))
    ),
    {
      id: 'default',
      kind: 'default',
      label: 'A sales invoice, VAT 10% (VND)',
      render: () => content(VN_INVOICE),
    },
    {
      id: 'payment',
      kind: 'other',
      label: 'A payment made, with the ledger lines it posts (an approval)',
      render: () => content(VN_PAYMENT, true),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long customer and item name',
      render: () => content(LONG_INVOICE),
    },
  ],
  notApplicable: {
    focus: 'Read only: nothing in it takes focus (the page adds the links)',
    disabled: 'Read only: nothing in it can be turned off',
    loading:
      'Drawn once the document has loaded; the page shows its loading until then (StateBlock)',
    error:
      'No error of its own: a document that fails to load is said by the page',
  },
});
