import { h } from 'vue';
import OwnerRunLine from '../../../src/components/till/OwnerRunLine.vue';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

export default defineEntry({
  id: 'till-owner-run',
  title: 'The owner at the till',
  group: 'Till',
  source: 'till/OwnerRunLine.vue',
  about:
    'When the owner, not a cashier, runs the till: said above it, since its sales are then the owner’s (#65).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The owner at the till',
      render: () => as(SIGNED_IN.owner, () => h(OwnerRunLine)),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'pl' }, () => h(OwnerRunLine)),
    },
  ],
  notApplicable: {
    focus: 'a notice is read, not focused',
    disabled: 'a notice is read, not used',
    loading: 'shown with the till',
    error: 'a warning, not an error',
  },
});
