import { h } from 'vue';
import Skeleton from '../../../src/components/ui/Skeleton.vue';
import { defineEntry } from '../../types';

export default defineEntry({
  id: 'skeleton',
  title: 'Skeleton',
  group: 'Base components',
  source: 'ui/Skeleton.vue',
  about:
    'Grey blocks where content is loading, with one "Loading…" status for screen readers.',
  states: [
    {
      id: 'default',
      kind: 'loading',
      label: 'Three lines (the default)',
      render: () => h(Skeleton, { label: 'Loading…' }),
    },
    {
      id: 'one',
      kind: 'other',
      label: 'One line',
      render: () => h(Skeleton, { label: 'Loading…', lines: 1 }),
    },
  ],
  notApplicable: {
    default: 'it is the loading state itself',
    focus: 'not a control',
    disabled: 'not a control',
    error: 'when loading fails the page shows an Alert instead',
    long: 'no text shown (its status is for screen readers)',
  },
});
