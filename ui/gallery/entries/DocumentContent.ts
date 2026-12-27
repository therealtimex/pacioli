import { INVOICE_NOW_PURCHASE } from '../sample/invoiceNow';
import { h } from 'vue';
import DocumentContent from '../../src/components/DocumentContent.vue';
import type { AfterTaxDiscount } from '../../src/lib/view';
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

/**
 * Issue 245 round 2 (task dw2): the Amounts box, for Product/UX's as-built
 * look. Product/UX's APR-0034 and APR-0035 shapes, a pl invoice with line
 * discounts beside the whole-invoice one (the long combined label), and
 * the as-entered forms. Synthetic.
 */
const SALE_245: SampleSnapshot = {
  schemaName: 'SalesInvoice',
  name: 'SINV-SYN-245',
  party: 'Synthetic Buyer (sample)',
  date: '2026-12-15',
  account: 'Debtors',
  currency: 'VND',
  exchangeRate: '1',
  discountAmount: '5000.00',
  discountPercent: '0',
  discountAfterTax: false,
  items: [
    {
      item: 'Synthetic service (sample)',
      account: 'Sales',
      quantity: '1',
      rate: '100000.00',
      amount: '100000.00',
      tax: 'VAT-10',
    },
  ],
  taxes: [{ account: 'VAT out', rate: '10', amount: '9500.00' }],
  netTotal: '100000.00',
  grandTotal: '104500.00',
  baseGrandTotal: '104500.00',
};
/** Issue 133: 5,000 off after tax: 4,545 of it is off the price. */
const AFTER_TAX_133: SampleSnapshot = {
  ...SALE_245,
  name: 'SINV-SYN-133',
  discountAfterTax: true,
  taxes: [{ account: 'VAT out', rate: '10', amount: '9545.00' }],
  grandTotal: '105000.00',
  baseGrandTotal: '105000.00',
};
/** Of an invoice from before issue 122: its tax is on the full price. */
const OLD_NOTE_133: SampleSnapshot = {
  ...AFTER_TAX_133,
  name: 'SINV-SYN-134',
  isReturn: true,
  returnAgainst: 'SINV-SYN-122',
  returnReason: 'Returned (sample)',
  items: [
    {
      item: 'Synthetic service (sample)',
      account: 'Sales',
      quantity: '-1',
      rate: '100000.00',
      amount: '-100000.00',
      tax: 'VAT-10',
    },
  ],
  taxes: [{ account: 'VAT out', rate: '10', amount: '-10000.00' }],
  netTotal: '-100000.00',
  grandTotal: '-105000.00',
  baseGrandTotal: '-105000.00',
};
/** Its field has the invoice's 5,000; 1,000 of that was left. */
const REST_NOTE_133: SampleSnapshot = {
  ...OLD_NOTE_133,
  name: 'SINV-SYN-135',
  returnAgainst: 'SINV-SYN-133',
  taxes: [{ account: 'VAT out', rate: '10', amount: '-9909.00' }],
  grandTotal: '-109000.00',
  baseGrandTotal: '-109000.00',
};
const MIXED_245: SampleSnapshot = {
  ...SALE_245,
  name: 'FV-SYN-245',
  currency: 'PLN',
  discountAmount: '0.00',
  discountPercent: '5',
  items: [
    {
      item: 'Usługa testowa (sample)',
      account: 'Sprzedaż',
      quantity: '1',
      rate: '1000.00',
      amount: '1000.00',
      tax: 'VAT-23',
      itemDiscountPercent: '3',
    },
  ],
  taxes: [{ account: 'VAT należny', rate: '23', amount: '211.95' }],
  netTotal: '1000.00',
  grandTotal: '1133.45',
  baseGrandTotal: '1133.45',
};
const RECEIPT_245: SampleSnapshot = {
  schemaName: 'Payment',
  name: 'PAY-SYN-245',
  party: 'Synthetic Buyer (sample)',
  paymentType: 'Receive',
  date: '2026-12-16',
  account: 'Debtors',
  paymentAccount: 'Bank',
  paymentMethod: 'Bank',
  amount: '110000.00',
  writeoff: '1000.00',
  for: [
    {
      referenceType: 'SalesInvoice',
      referenceName: 'SINV-SYN-245',
      amount: '110000.00',
    },
  ],
};
const PAID_OUT_245: SampleSnapshot = {
  ...RECEIPT_245,
  name: 'PAY-SYN-246',
  party: 'Synthetic Supplier (sample)',
  paymentType: 'Pay',
  account: 'Bank',
  paymentAccount: 'Creditors',
  for: [
    {
      referenceType: 'PurchaseInvoice',
      referenceName: 'PINV-SYN-245',
      amount: '110000.00',
    },
  ],
};
type Lang245 = 'en' | 'vi' | 'pl';
const amounts245 = (
  snapshot: SampleSnapshot,
  lang: Lang245,
  approval: boolean,
  currency = 'VND',
  batch = false,
  afterTaxDiscount?: AfterTaxDiscount
) =>
  as(
    {
      ...SIGNED_IN.owner,
      lang,
      companyView: {
        ...SIGNED_IN.vnOwner.companyView!,
        currency,
        currencyDecimals: currency === 'VND' ? 0 : 2,
      },
    },
    () =>
      h('div', { class: 'ui-card p-4' }, [
        h(DocumentContent, {
          snapshot,
          // Task dw2 v2: a batch item draws its lines; the others are an
          // approval page's, whose signed rows are its own card.
          lines: batch,
          postedInBatch: batch,
          enteredOnApproval: approval,
          onApproval: approval,
          afterTaxDiscount,
        }),
      ])
  );
const AMOUNTS_245: {
  id: string;
  label: string;
  snapshot: SampleSnapshot;
  approval: boolean;
  currency?: string;
  batch?: boolean;
  afterTaxDiscount?: AfterTaxDiscount;
}[] = [
  {
    id: 'invoice',
    label: '5,000 off the whole invoice before tax (an approval)',
    snapshot: SALE_245,
    approval: true,
  },
  {
    id: 'mixed',
    label: 'Line discounts and 5% off the whole invoice (long label)',
    snapshot: MIXED_245,
    approval: true,
    currency: 'PLN',
  },
  {
    id: 'receipt',
    label: 'A receipt with a write-off (an approval)',
    snapshot: RECEIPT_245,
    approval: true,
  },
  {
    id: 'paid-out',
    label: 'Money out with a write-off (a draft page)',
    snapshot: PAID_OUT_245,
    approval: false,
  },
  {
    id: 'after-tax',
    label: 'After tax: the discount as entered',
    snapshot: { ...SALE_245, discountAfterTax: true },
    approval: true,
  },
  {
    id: 'after-tax-less',
    label: 'Issue 133, after tax: worked out, less the tax in it',
    snapshot: AFTER_TAX_133,
    approval: true,
    afterTaxDiscount: { tax: 'less' },
  },
  {
    id: 'after-tax-full',
    label: 'Issue 133, a credit note of an old invoice: tax on the full price',
    snapshot: OLD_NOTE_133,
    approval: true,
    afterTaxDiscount: { tax: 'full' },
  },
  {
    id: 'after-tax-rest',
    label: 'Issue 133, a credit note that takes the rest',
    snapshot: REST_NOTE_133,
    approval: true,
    afterTaxDiscount: { tax: 'less', rest: true },
  },
  {
    id: 'unchecked-approval',
    label: 'Totals that disagree, on an approval: attention',
    snapshot: { ...SALE_245, grandTotal: '105500.00' },
    approval: true,
  },
  {
    id: 'batch-item',
    label: 'A batch item, 5,000 off: its lines are in the batch’s signed rows',
    snapshot: SALE_245,
    approval: true,
    batch: true,
  },
  {
    id: 'unchecked-draft',
    label: 'Totals that disagree, on a draft page: attention',
    snapshot: { ...SALE_245, grandTotal: '105500.00' },
    approval: false,
  },
];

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
    ...AMOUNTS_245.flatMap((c) =>
      (['en', 'vi', 'pl'] as const).map((lang) => ({
        id: `amounts-${c.id}-${lang}`,
        kind: 'other' as const,
        label: `Issue 245, Amounts: ${c.label}, ${lang}`,
        render: () =>
          amounts245(
            c.snapshot,
            lang,
            c.approval,
            c.currency,
            c.batch,
            c.afterTaxDiscount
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
