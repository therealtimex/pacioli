import { h } from 'vue';
import TillReceipt from '../../../src/components/till/TillReceipt.vue';
import type { Receipt } from '../../../src/lib/till';
import { as, SIGNED_IN } from '../../as';
import { RECEIPT } from '../../sample/till';
import { defineEntry } from '../../types';
import { LONG, LONG_WORD } from '../../demo';

/**
 * Issue 120 (L43): a sale discounted after tax, 2 × 100.00 of each item at
 * 10% tax, one 10.00 off each unit, one 10% off: each line's discount on
 * its own row, including its tax (20.00, and 22.00 of 220.00 with tax);
 * the Discount row 42.00 less the 3.82 of tax it carries.
 */
const DISCOUNTED: Receipt = {
  ...RECEIPT,
  number: 'SINV-0104',
  lines: [
    {
      itemName: 'Coffee grinder (sample)',
      quantity: '2',
      unit: 'Unit',
      rate: '100.00',
      discount: '20.00',
      discountIncludesTax: true,
      amount: '200.00',
    },
    {
      itemName: 'Gift hamper (sample)',
      quantity: '2',
      unit: 'Unit',
      rate: '100.00',
      discount: '22.00',
      discountIncludesTax: true,
      amount: '200.00',
    },
  ],
  netTotal: '400.00',
  discountTotal: '38.18',
  taxTotal: '36.18',
  grandTotal: '398.00',
  payments: [{ method: 'Cash', amount: '400.00' }],
  change: '2.00',
};

/**
 * A GST-registered Singapore company's sale, 10% off after tax: 21.80 of
 * 218.00 with GST on the line; the Discount row 20.00 (less its 1.80 of
 * GST), GST 9% 16.20, total 196.20.
 */
const DISCOUNTED_SG: Receipt = {
  ...RECEIPT,
  company: {
    name: 'Sample Kopi Trading Pte. Ltd.',
    address: ['1 Sample Road', 'Singapore 123456'],
    taxId: null,
  },
  number: 'SINV-0105',
  currency: 'SGD',
  lines: [
    {
      itemName: 'Kopi beans 1 kg (sample)',
      quantity: '2',
      unit: 'Unit',
      rate: '100.00',
      discount: '21.80',
      discountIncludesTax: true,
      amount: '200.00',
    },
  ],
  netTotal: '200.00',
  discountTotal: '20.00',
  taxTotal: '16.20',
  grandTotal: '196.20',
  payments: [{ method: 'Cash', amount: '200.00' }],
  change: '3.80',
  sg: {
    gstRegistrationNumber: 'M91234567X',
    uen: '202612345K',
    lines: [{ code: 'SR', rate: '9', kind: 'standard' }],
    gst: [{ rate: '9', base: null, amount: '16.20' }],
    mixed: false,
    allStandardRated: true,
    anyUncoded: false,
    priceIncludesGst: true,
  },
};

export default defineEntry({
  id: 'till-receipt',
  title: 'Receipt',
  group: 'Till',
  source: 'till/TillReceipt.vue',
  about:
    'The customer’s receipt as the till shows and prints it (#73): the company, the lines, the totals, how it was paid and the change.',
  states: [
    {
      id: 'sale',
      kind: 'default',
      label: 'A sale paid in cash, with change',
      render: () => h(TillReceipt, { receipt: RECEIPT }),
    },
    {
      id: 'return',
      kind: 'other',
      label: 'A return',
      render: () =>
        h(TillReceipt, {
          receipt: {
            ...RECEIPT,
            number: 'SINV-0103',
            isReturn: true,
            lines: [{ ...RECEIPT.lines[1], quantity: '-1', amount: '-2.00' }],
            netTotal: '-2.00',
            taxTotal: '-0.16',
            grandTotal: '-2.16',
            payments: [{ method: 'Cash', amount: '-2.16' }],
            change: '0.00',
          },
        }),
    },
    {
      id: 'return-points',
      kind: 'other',
      label:
        'A return of a sale paid partly with points (issue 201): the points given back',
      render: () =>
        h(TillReceipt, {
          receipt: {
            ...RECEIPT,
            number: 'SINV-0106',
            isReturn: true,
            lines: [
              {
                itemName: 'Coffee grinder (sample)',
                quantity: '-1',
                unit: 'Unit',
                rate: '100.00',
                discount: '0.00',
                discountIncludesTax: false,
                amount: '-100.00',
              },
            ],
            netTotal: '-100.00',
            discountTotal: '0.00',
            taxTotal: '-9.55',
            loyaltyReturned: { points: '5', amount: '4.55', worth: '5.00' },
            grandTotal: '-105.00',
            payments: [{ method: 'Cash', amount: '-105.00' }],
            change: '0.00',
          },
        }),
    },
    {
      id: 'discounts',
      kind: 'other',
      label:
        'Issue 120 (L43): a sale discounted after tax: each line’s discount on its own row under the line, “Discount incl. tax” (20.00, 22.00), as on paper; the Discount row 38.18, tax 36.18, total 398.00',
      render: () => h(TillReceipt, { receipt: DISCOUNTED }),
    },
    {
      id: 'discounts-sg',
      kind: 'other',
      label:
        'Singapore, GST-registered: the line’s row “Discount incl. GST” 21.80; the Discount row 20.00, GST 9% 16.20, total 196.20',
      render: () => h(TillReceipt, { receipt: DISCOUNTED_SG }),
    },
    {
      id: 'discounts-vi',
      kind: 'other',
      label:
        'Vietnamese: the same as Discounts, the longest label beside its amount',
      render: () =>
        as({ ...SIGNED_IN.cashier, lang: 'vi' }, () =>
          h(TillReceipt, { receipt: DISCOUNTED })
        ),
      alone: true,
    },
    {
      id: 'discounts-pl',
      kind: 'other',
      label: 'Polish: the same as Discounts',
      render: () =>
        as({ ...SIGNED_IN.cashier, lang: 'pl' }, () =>
          h(TillReceipt, { receipt: DISCOUNTED })
        ),
      alone: true,
    },
    {
      id: 'return-discounted',
      kind: 'other',
      label:
        'A refund of a sale discounted before tax: before tax −400.00, each line’s discount 20.00 and the Discount row 40.00 with no minus (they give part of the refund back), tax −36.00, total −396.00',
      render: () =>
        h(TillReceipt, {
          receipt: {
            ...RECEIPT,
            number: 'SINV-0106',
            isReturn: true,
            lines: DISCOUNTED.lines.map((l) => ({
              ...l,
              quantity: '-2',
              discount: '20.00',
              discountIncludesTax: false,
              amount: '-200.00',
            })),
            netTotal: '-400.00',
            discountTotal: '40.00',
            taxTotal: '-36.00',
            grandTotal: '-396.00',
            payments: [{ method: 'Cash', amount: '-396.00' }],
            change: '0.00',
          },
        }),
    },
    {
      id: 'vat-follows',
      kind: 'other',
      label: 'Vietnam: in VND, the VAT invoice follows',
      render: () =>
        h(TillReceipt, {
          receipt: {
            ...RECEIPT,
            currency: 'VND',
            lines: [
              {
                ...RECEIPT.lines[0],
                rate: '1190000',
                amount: '1190000',
              },
            ],
            netTotal: '1190000',
            taxTotal: '95000',
            grandTotal: '1285000',
            payments: [{ method: 'Cash', amount: '1500000' }],
            change: '215000',
            vatInvoiceFollows: true,
          },
        }),
    },
    {
      id: 'long',
      kind: 'long',
      // ui r140: an unbroken name too (task 77 S3: it pushed 390 and 560).
      label: 'A long item, company and customer name, one unbroken (it wraps)',
      render: () =>
        h(TillReceipt, {
          receipt: {
            ...RECEIPT,
            // RECEIPT.company is optional in Receipt: its fields, then the name.
            company: {
              address: [],
              taxId: null,
              ...RECEIPT.company,
              name: LONG_WORD,
            },
            customer: LONG_WORD,
            lines: [{ ...RECEIPT.lines[0], itemName: LONG }],
          },
        }),
    },
  ],
  notApplicable: {
    focus: 'it is read; nothing in it takes focus',
    disabled: 'it is read, not used',
    loading: 'shown once the sale is recorded',
    error: 'a sale that isn’t recorded has no receipt (Not recorded)',
  },
});
