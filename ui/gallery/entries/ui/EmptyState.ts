import { h } from 'vue';
import Button from '../../../src/components/ui/Button.vue';
import EmptyState from '../../../src/components/ui/EmptyState.vue';
import { LONG, LONG_WORD } from '../../demo';
import { defineEntry } from '../../types';

export default defineEntry({
  id: 'empty-state',
  title: 'EmptyState',
  group: 'Base components',
  source: 'ui/EmptyState.vue',
  about: 'What is empty, and what to do: an icon, a line, a description.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Compact (the default)',
      render: () =>
        h(EmptyState, null, {
          default: () => 'Nothing waiting',
          description: () => 'Requests from the agent show here.',
        }),
    },
    {
      id: 'full',
      kind: 'other',
      label: 'Full height',
      render: () =>
        h(
          EmptyState,
          { compact: false, icon: 'check-circle' },
          () => 'All done'
        ),
    },
    {
      id: 'action',
      kind: 'other',
      label: 'With an action (G3 S2)',
      render: () =>
        h(EmptyState, null, {
          default: () => 'No sales invoices yet',
          description: () =>
            'Your agent drafts them from your orders, or you can start one.',
          action: () =>
            h(Button, { to: '/new/sales-invoice' }, () => 'New sales invoice'),
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () =>
        h(EmptyState, null, {
          default: () => LONG_WORD,
          description: () => LONG,
        }),
    },
  ],
  notApplicable: {
    focus: 'not a control',
    disabled: 'not a control',
    loading: 'shown once loading is over; loading is a Skeleton',
    error: 'an error is an Alert, never "empty"',
  },
});
