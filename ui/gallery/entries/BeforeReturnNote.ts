import { h } from 'vue';
import BeforeReturnNote from '../../src/components/BeforeReturnNote.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const row = {
  item: 'Green tea',
  date: '2026-11-05',
  return: 'PREC-1002',
  returnDate: '2026-11-10',
};
const note = (rows = [row]) => h(BeforeReturnNote, { rows });

export default defineEntry({
  id: 'before-return-note',
  title: 'A stock document dated before goods went back',
  group: 'Document',
  source: 'BeforeReturnNote.vue',
  about:
    'Issue 478: beside a sale, use, move or production dated before a goods return to the supplier that is in the books already, or comes first in the batch, where its goods may take the price of units that went back. It names the return and says what to check before approving. On its approval, and in a batch.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One return',
      render: () => note(),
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
      label: 'Seven returns: the first five, then “Show all”',
      render: () =>
        note(
          [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...row, return: `PREC-100${n}` }))
        ),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'In a batch: under its document, set in from the left',
      render: () =>
        h('div', { class: 'card p-3', 'data-test': 'batch-card' }, [
          h('p', 'Shipment SHPM-1002'),
          // BatchDetail.vue's own.
          h(BeforeReturnNote, { rows: [row], class: 'mt-2 ml-0 sm:ml-11' }),
        ]),
    },
  ],
  notApplicable: {
    focus: 'Only “Show all” takes focus: see the first five of a long list.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
