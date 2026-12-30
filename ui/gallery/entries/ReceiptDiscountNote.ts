import { h } from 'vue';
import ReceiptDiscountNote from '../../src/components/ReceiptDiscountNote.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const row = {
  item: 'Green tea',
  location: 'Shop',
  units: 10,
  left: 6,
  discount: '100000.00',
  inStock: '60000.00',
  sold: '40000.00',
};
const note = (extra: Record<string, unknown> = {}, rows = [row]) =>
  h(ReceiptDiscountNote, {
    discount: { receipt: 'PREC-1001', posted: false, rows, ...extra },
    currency: 'VND',
  });

export default defineEntry({
  id: 'receipt-discount-note',
  title: 'Purchase discount taken off the goods',
  group: 'Document',
  source: 'ReceiptDiscountNote.vue',
  about:
    'Vietnam (issue 221): beside a purchase invoice made from a receipt, why its discount before tax posts to stock and to the cost of goods sold, split between units still in stock and those gone; beside the journal entry that corrects an invoice posted before that, what it corrects and the stock change of each place. On its approval. Once posted, in the past tense. A preview while VN-Q12 is open. For a company that can’t deduct VAT (issue 287), how the bill’s VAT changes what the goods cost.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Some in stock, some gone',
      render: () => note(),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'Two places',
      render: () =>
        note({}, [row, { ...row, location: 'Store room', left: 2, units: 5 }]),
    },
    {
      id: 'correction',
      kind: 'other',
      label: 'Correction of an older invoice',
      render: () => note({ corrects: 'PINV-1001' }),
    },
    {
      id: 'posted',
      kind: 'other',
      label: 'Posted',
      render: () => note({ posted: true }),
    },
    {
      id: 'return-average',
      kind: 'other',
      label: 'A goods return at average cost',
      render: () =>
        note(
          {
            ...{ kind: 'return', vat: true, posted: true },
            ...{ otherLine: '-36000.00', ownCost: '252000.00' },
          },
          [
            {
              ...{ ...row, units: 2, left: 0, unbilled: 1, billed: 1 },
              ...{ discount: '0', inStock: '0', sold: '0' },
              ...{ rate: '108000.00', net: '108000.00', leftAt: 'average' },
            } as typeof row,
          ]
        ),
    },
    {
      id: 'return-no-bill',
      kind: 'other',
      label: 'A goods return at average cost, no bill yet',
      render: () =>
        note(
          {
            ...{ kind: 'return', posted: true, atAverage: true },
            ...{ otherLine: '20000.00', ownCost: '80000.00' },
            ownOut: '100000.00',
          },
          []
        ),
    },
    {
      id: 'vat',
      kind: 'other',
      label: 'The bill’s VAT added to the goods, some issued',
      render: () =>
        note({ vat: true }, [
          {
            ...row,
            discount: '-100000.00',
            inStock: '-60000.00',
            sold: '-40000.00',
            issued: [{ account: '6422 - Office costs', amount: '-20000.00' }],
          } as typeof row,
        ]),
    },
    {
      id: 'carried',
      kind: 'other',
      label: 'Goods never billed go back, some billed ones sold',
      render: () =>
        note({ vat: true, kind: 'return', carried: '20000.00' }, [
          {
            ...row,
            units: 4,
            left: 0,
            unbilled: 4,
            billed: 0,
            rate: '100000.00',
            net: '110000.00',
          } as typeof row,
        ]),
    },
    {
      id: 'other-line',
      kind: 'other',
      label: 'A debit note for another line than the goods sent back',
      render: () =>
        note({ vat: true, kind: 'note', otherLine: '-20000.00' }, []),
    },
    {
      id: 'note-rounding',
      kind: 'other',
      label: 'A debit note in dollars: its rounding and the bill’s differ',
      render: () =>
        note(
          {
            vat: true,
            kind: 'note',
            rounding: { amount: '-21.00', currency: 'USD' },
          },
          [
            {
              ...row,
              units: 1,
              left: 0,
              discount: '0.00',
              inStock: '0.00',
              sold: '0.00',
              atNet: 0,
              rated: 0,
              noted: 1,
            } as typeof row,
          ]
        ),
    },
    {
      id: 'return-other-line',
      kind: 'other',
      label: 'Goods go back after a debit note for another line',
      render: () =>
        note({ vat: true, kind: 'return', otherLine: '-20000.00' }, [
          {
            ...row,
            units: 2,
            left: 0,
            unbilled: 0,
            billed: 2,
            rate: '100000.00',
            net: '105000.00',
          } as typeof row,
        ]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names (wraps at 390)',
      render: () =>
        note({ corrects: LONG_WORD }, [
          { ...row, item: LONG_WORD, location: LONG_WORD },
        ]),
    },
  ],
  notApplicable: {
    focus: 'Lines of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
