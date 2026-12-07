import { h } from 'vue';
import DateField from '../../../src/components/ui/DateField.vue';
import Label from '../../../src/components/ui/Label.vue';
import { defineEntry } from '../../types';

const field = (id: string, attrs: Record<string, unknown> = {}) =>
  h('div', { class: 'space-y-1' }, [
    h(Label, { for: id }, () => 'As at'),
    h(DateField, { id, modelValue: '2026-11-30', size: 'sm', ...attrs }),
  ]);

export default defineEntry({
  id: 'date-field',
  title: 'Date field',
  group: 'Base components',
  source: 'ui/DateField.vue',
  about:
    'A date as YYYY-MM-DD, typed or picked from the calendar button, in every browser locale (#72); only a whole, real date is applied.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A date',
      render: () => field('g-df-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: 'input[type=text]',
      render: () => field('g-df-2'),
    },
    {
      id: 'focus-pick',
      kind: 'other',
      label: 'Focus on the calendar button',
      focus: '[data-test=date-pick]',
      render: () => field('g-df-3'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Disabled',
      render: () => field('g-df-4', { disabled: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A problem the form found',
      render: () => field('g-df-5', { error: 'To is before From.' }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Optional, empty',
      render: () => field('g-df-6', { modelValue: '', optional: true }),
    },
  ],
  notApplicable: {
    loading:
      'a field never loads: the page shows a Skeleton until it has its data',
    long: 'a date is always ten characters; the field keeps its width',
  },
});
