import { h } from 'vue';
import TillReceipt from '../../../src/components/till/TillReceipt.vue';
import { RECEIPT } from '../../sample/till';
import { defineEntry } from '../../types';
import { LONG, LONG_WORD } from '../../demo';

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
