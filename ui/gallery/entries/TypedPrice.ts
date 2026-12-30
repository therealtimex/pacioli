import { h } from 'vue';
import TypedPrice from '../../src/components/TypedPrice.vue';
import type { Marks } from '../../src/lib/typedNumber';
import { defineEntry } from '../types';

const price =
  (text: string, field: string, marks: Marks = {}) =>
  () =>
    h('div', { class: 'max-w-xs' }, [
      h(TypedPrice, { text, field, marks, currency: 'VND' }),
    ]);

export default defineEntry({
  id: 'typed-price',
  title: 'Typed price',
  group: 'Document',
  source: 'TypedPrice.vue',
  about:
    'Under a price field: what the price was read as, or the question when it can mean two amounts. One answer holds for all prices of the document.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'It can mean two prices',
      render: price('500.000', 'gallery-price-1'),
    },
    {
      id: 'answered',
      kind: 'other',
      label: 'Answered, for all prices of the document',
      render: price('500.000', 'gallery-price-2', { '.': 'thousands' }),
    },
    {
      id: 'clear',
      kind: 'other',
      label: 'Only one reading',
      render: price('1.500.000', 'gallery-price-3'),
    },
  ],
  notApplicable: {
    focus: 'Its buttons are the shared ones (Button).',
    disabled: 'Nothing here is ever switched off.',
    loading: 'It reads what is typed at once.',
    error:
      'The field above says it, when the draft is saved without an answer.',
    long: 'Two numbers, as long as the field takes.',
  },
});
