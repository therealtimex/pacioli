import { h } from 'vue';
import CostsNothingNote from '../../src/components/CostsNothingNote.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const tea = { item: 'Green tea', location: 'Shop', quantity: 2 };
const note = (
  rows: {
    item: string;
    location: string;
    worth: string | null;
    reason?: 'BELOW_ZERO' | 'MADE_UP';
    posted?: boolean;
  }[],
  posting: unknown[] = []
) =>
  h(CostsNothingNote, {
    rows: rows.map((r) => ({
      quantity: 1,
      reason: 'BELOW_ZERO' as const,
      posted: false,
      ...r,
    })),
    content: { posting },
    currency: 'USD',
  });

export default defineEntry({
  id: 'costs-nothing-note',
  title: 'Goods out at a cost of 0',
  group: 'Document',
  source: 'CostsNothingNote.vue',
  about:
    'A shipment or stock movement whose goods go out at a cost of 0, because the stock there is worth less than nothing, or their value made up for that (issue 208). On its approval, in a batch (also while its lines are closed) and on its own page. Once posted, in the past tense and without the value.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One item, nothing else posts',
      render: () => note([{ ...tea, worth: '-39.30' }]),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'Several items, other lines post',
      render: () =>
        note(
          [
            { ...tea, worth: '-39.30' },
            {
              item: 'Black tea',
              location: 'Store room',
              worth: null,
              reason: 'MADE_UP',
            },
          ],
          [{ account: 'Cost of Goods Sold', debit: '12.00', credit: '0' }]
        ),
    },
    {
      id: 'posted',
      kind: 'other',
      label: 'Posted',
      render: () => note([{ ...tea, worth: null, posted: true }]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names (wraps at 390)',
      render: () =>
        note([
          { item: LONG_WORD, location: LONG_WORD, worth: '-1234567.89' },
          { item: LONG_WORD, location: 'Shop', worth: '-39.30' },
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
