import { h } from 'vue';
import TiedBy from '../../src/components/TiedBy.vue';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'tied-by',
  title: 'Tied by',
  group: 'Document',
  source: 'TiedBy.vue',
  about:
    'Under a refund (issue 317): the journal entry that ties it to its credit or debit note, on a line of its own.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The entry, linked',
      render: () => h(TiedBy, { name: 'JV-1012' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the link',
      render: () => h(TiedBy, { name: 'JV-1012' }),
      focus: '[data-test="tied-by"] a',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long number',
      render: () => h(TiedBy, { name: 'JOURNAL-ENTRY-2026-0000001012' }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but the link.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
