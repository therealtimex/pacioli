import { h } from 'vue';
import TypedNumber from '../../src/components/TypedNumber.vue';
import { defineEntry } from '../types';

const said = (text: string, decimals: number, currency: string | null) => () =>
  h('div', { class: 'max-w-xs' }, [
    h(TypedNumber, { text, how: decimals, currency }),
  ]);

export default defineEntry({
  id: 'typed-number',
  title: 'Typed number',
  group: 'Document',
  source: 'TypedNumber.vue',
  about:
    'What an amount, a price or a quantity was read as, under its field, before anything is saved: "500.000" is half a million đồng. What can be read two ways is asked about at the field, and nothing is said here.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An amount typed with dots, in đồng',
      render: said('500.000', 0, 'VND'),
    },
    {
      id: 'quantity',
      kind: 'other',
      label: 'A quantity with a decimal comma',
      render: said('1,5', 6, null),
    },
  ],
  notApplicable: {
    focus: 'A line of text: it takes no focus.',
    disabled: 'A line of text.',
    loading: 'It reads what is typed at once.',
    error: 'The field itself says what is wrong or not clear; this is empty.',
    long: 'One number, as long as the field takes.',
  },
});
