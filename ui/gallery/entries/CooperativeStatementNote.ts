import { h } from 'vue';
import CooperativeStatementNote from '../../src/components/CooperativeStatementNote.vue';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'cooperative-statement-note',
  title: 'Statements: a cooperative’s follow another rule',
  group: 'Statements',
  source: 'CooperativeStatementNote.vue',
  about:
    'Issue 269: cooperatives must use Circular 71/2024 for years from 2025, and Pacioli’s statements follow Circular 133. Right above a cooperative’s balance sheet, profit and loss, cash flow, changes in equity and statutory forms, and printed with them. Nothing for anyone else.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Above a cooperative’s statement',
      render: () =>
        h(CooperativeStatementNote, {
          data: { cooperativeNote: 'server English' },
        }),
    },
  ],
  notApplicable: {
    focus: 'A line of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the statement’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
    long: 'One fixed sentence; it wraps.',
  },
});
