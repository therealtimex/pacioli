import { h } from 'vue';
import AverageRestNote from '../../src/components/AverageRestNote.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const row = {
  item: 'Green tea',
  location: 'Shop',
  credit: '500000.00',
  books: '550000.00',
  diff: '50000.00',
  account: '632 - Cost of goods sold',
  left: 0,
};
const less = { ...row, credit: '480000.00', books: '450000.00' };
const note = (rests: Record<string, unknown>[] = [row]) =>
  h(AverageRestNote, { rests: rests as typeof row[], currency: 'VND' });

export default defineEntry({
  id: 'average-rest-note',
  title: 'Goods sent back at average cost',
  group: 'Document',
  source: 'AverageRestNote.vue',
  about:
    'Issue 404: beside a goods return to a supplier, when stock is valued at average cost and the books have the goods at another price than the supplier credits. It says where the difference goes. On its approval, and in a batch.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Dearer in the books, none left',
      render: () => note(),
    },
    {
      id: 'less',
      kind: 'other',
      label: 'Cheaper in the books, one left',
      render: () =>
        note([{ ...less, diff: '-30000.00', left: 1, each: '100000.00' }]),
    },
    {
      id: 'ask',
      kind: 'other',
      label: 'Used, not sold, for several accounts',
      render: () => note([{ ...row, ask: true }]),
    },
    {
      id: 'several',
      kind: 'long',
      label: 'Several goods, a long name',
      render: () => note([row, { ...row, item: LONG_WORD, ask: true }]),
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
