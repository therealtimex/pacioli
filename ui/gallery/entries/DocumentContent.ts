import { INVOICE_NOW_PURCHASE } from '../sample/invoiceNow';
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

/**
 * Task gst1 (issue 175): an India sale at 0, 5, 12 and 18% GST. The GST-n
 * templates all post to CGST and SGST, so the read has one row per account
 * with each rate in `rates`; the page shows a row per account and rate (the
 * 0% line's part has no tax and no row). Synthetic.
 */
const MIXED_GST_INVOICE: SampleSnapshot = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  party: 'Mix Buyer Local (sample)',
  date: '2026-07-10',
  account: 'Debtors',
  currency: 'INR',
  exchangeRate: '1',
  items: [
    ['Rice, 1 kg (sample)', '100.00', 'GST-0'],
    ['Packaged tea (sample)', '1000.00', 'GST-5'],
    ['Notebooks (sample)', '1000.00', 'GST-12'],
    ['Printer (sample)', '1000.00', 'GST-18'],
  ].map(([item, amount, tax]) => ({
    item,
    account: 'Sales',
    quantity: '1',
    rate: amount,
    amount,
    tax,
  })),
  taxes: ['CGST', 'SGST'].map((account) => ({
    account,
    rate: null,
    amount: '175.00',
    rates: [
      { rate: 0, base: '100.00', amount: '0.00' },
      { rate: 2.5, base: '1000.00', amount: '25.00' },
      { rate: 6, base: '1000.00', amount: '60.00' },
      { rate: 9, base: '1000.00', amount: '90.00' },
    ],
  })),
  netTotal: '3100.00',
  grandTotal: '3450.00',
  baseGrandTotal: '3450.00',
  outstandingAmount: '3450.00',
};

/**
 * Task pr1 (issue 175): the same sale on its approval. What is signed has one
 * row per account with the first line's rate (0%); the rates come beside it
 * (`taxRates`, not signed), or none once the draft's tax changed.
 */
const SIGNED_MIXED: SampleSnapshot = {
  ...MIXED_GST_INVOICE,
  taxes: ['CGST', 'SGST'].map((account) => ({
    account,
    rate: '0',
    amount: '175.00',
  })),
};
const signedRates = (known: boolean) =>
  ['CGST', 'SGST'].map((account) => ({
    account,
    rate: null,
    rates: known
      ? [
          { rate: 0, base: '100.00', amount: '0.00' },
          { rate: 2.5, base: '1000.00', amount: '25.00' },
          { rate: 6, base: '1000.00', amount: '60.00' },
          { rate: 9, base: '1000.00', amount: '90.00' },
        ]
      : null,
  }));
const onApproval = (known: boolean) =>
  as(
    {
      ...SIGNED_IN.owner,
      companyView: {
        ...SIGNED_IN.vnOwner.companyView!,
        currency: 'INR',
        currencyDecimals: 2,
        country: 'India',
        companyName: 'Mixed Rate Synthetic Pvt Ltd',
      },
    },
    () =>
      h('div', { class: 'ui-card p-4' }, [
        h(DocumentContent, {
          snapshot: SIGNED_MIXED,
          lines: false,
          enteredOnApproval: true,
          taxRates: signedRates(known),
        }),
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
                    ...INVOICE_NOW_PURCHASE,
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
    ...(['en', 'vi', 'pl'] as const).map((lang) => ({
      id: `gst-mixed-rates-${lang}`,
      kind: 'other' as const,
      label: `India: GST at 0, 5, 12 and 18% (a row per rate), ${lang}`,
      render: () =>
        as(
          {
            ...SIGNED_IN.owner,
            lang,
            companyView: {
              ...SIGNED_IN.vnOwner.companyView!,
              currency: 'INR',
              currencyDecimals: 2,
              country: 'India',
              companyName: 'Mixed Rate Synthetic Pvt Ltd',
            },
          },
          () =>
            h('div', { class: 'ui-card p-4' }, [
              h(DocumentContent, { snapshot: MIXED_GST_INVOICE, lines: true }),
            ])
        ),
    })),
    {
      id: 'gst-mixed-approval',
      kind: 'other',
      label: 'India, on an approval: a row per rate beside the signed rows',
      render: () => onApproval(true),
    },
    {
      id: 'gst-mixed-approval-changed',
      kind: 'other',
      label: 'The same, the draft changed since: the rate is left empty',
      render: () => onApproval(false),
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
