import { h } from 'vue';
import ReturnPriceNote from '../../src/components/ReturnPriceNote.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const row = {
  item: 'Green tea',
  account: '3389 - Goods received, not yet invoiced',
  posts: '80000.00',
  atPrice: '120000.00',
};
const note = (rows = [row]) => h(ReturnPriceNote, { rows, currency: 'VND' });

export default defineEntry({
  id: 'return-price-note',
  title: 'A goods return that posts another amount than its prices',
  group: 'Document',
  source: 'ReturnPriceNote.vue',
  about:
    'Issue 489: beside a goods return to a supplier whose posting differs from its units at the prices it states. It gives both amounts and says to show them to the accountant before approving. On its approval, and in a batch.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Too little is debited',
      render: () => note(),
    },
    {
      id: 'credit',
      kind: 'other',
      label: 'It is credited instead',
      render: () => note([{ ...row, posts: '-50000.00' }]),
    },
    {
      id: 'nothing',
      kind: 'other',
      label: 'Nothing is posted for it',
      render: () => note([{ ...row, posts: '0.00' }]),
    },
    {
      id: 'several',
      kind: 'long',
      label: 'Several goods, a long name',
      render: () => note([row, { ...row, item: LONG_WORD }]),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Seven goods: the first five, then “Show all”',
      render: () =>
        note([1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...row, item: `Tea ${n}` }))),
    },
  ],
  notApplicable: {
    focus: 'Only “Show all” takes focus: see the first five of a long list.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
