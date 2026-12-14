import { h } from 'vue';
import ListSearchBox from '../../src/components/ListSearchBox.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const box = (id: string, modelValue = '', label = 'Quote number or customer') =>
  h(ListSearchBox, { id, label, modelValue });

export default defineEntry({
  id: 'list-search-box',
  title: 'List search box',
  group: 'Sales',
  source: 'ListSearchBox.vue',
  about:
    'A list’s search (issue 148): part of a number or a party, kept in the address; 18 rem from 640 px of content, full width below.',
  notApplicable: {
    disabled: 'The box is never disabled: a list can always be searched.',
    loading:
      'The box has no loading state: while a search reads, the list under it is dimmed (the page’s).',
    error:
      'The box has no error: the server takes any text up to 200 characters, and the box stops there.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Empty',
      render: () => box('g-lsb-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus in the box',
      focus: '#g-lsb-2',
      render: () => box('g-lsb-2'),
    },
    {
      id: 'typed',
      kind: 'other',
      label: 'A search typed',
      render: () => box('g-lsb-3', 'Nguyễn Văn An'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long label and text',
      render: () =>
        box('g-lsb-4', LONG_WORD, 'Document number, party or request'),
    },
  ],
});
