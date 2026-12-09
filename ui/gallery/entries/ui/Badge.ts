import { h } from 'vue';
import Badge from '../../../src/components/ui/Badge.vue';
import { LONG_WORD, PARTIES } from '../../demo';
import { defineEntry } from '../../types';

const row = (...children: ReturnType<typeof h>[]) =>
  h('div', { class: 'flex flex-wrap items-center gap-2' }, children);

export default defineEntry({
  id: 'badge',
  title: 'Badge',
  group: 'Base components',
  source: 'ui/Badge.vue',
  about:
    'A rounded label: a status, or who decided (Human, Delegate dashed) or who speaks (agent).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Default and outline',
      render: () =>
        row(
          h(Badge, null, () => 'Closed'),
          h(Badge, { variant: 'outline' }, () => 'JournalEntry')
        ),
    },
    {
      id: 'status',
      kind: 'other',
      // #76 S4-3: the status set every page uses (lib/statusTone for a
      // document, StatusBadge for an approval).
      label: 'Statuses: Draft, Waiting, Posted, Cancelled, Not used',
      render: () =>
        row(
          h(Badge, { variant: 'outline' }, () => 'Draft'),
          h(Badge, { variant: 'warning' }, () => 'Waiting'),
          h(Badge, { variant: 'success' }, () => 'Posted'),
          h(Badge, { variant: 'danger' }, () => 'Cancelled'),
          h(Badge, { variant: 'default' }, () => 'Not used'),
          h(Badge, { variant: 'info' }, () => 'Confirmed')
        ),
    },
    {
      id: 'danger',
      kind: 'error',
      label: 'Danger (rejected, refused)',
      render: () => row(h(Badge, { variant: 'danger' }, () => 'Rejected')),
    },
    {
      id: 'roles',
      kind: 'other',
      label: 'Roles: Human, Delegate, agent',
      render: () =>
        row(
          h(Badge, { variant: 'human' }, () => PARTIES.owner),
          h(Badge, { variant: 'human', dashed: true }, () => 'Delegate'),
          h(Badge, { variant: 'agent' }, () => PARTIES.agent)
        ),
    },
    {
      id: 'compact',
      kind: 'other',
      label: 'Compact (a count)',
      render: () => row(h(Badge, { size: 'compact' }, () => '7')),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () => row(h(Badge, { variant: 'outline' }, () => LONG_WORD)),
    },
  ],
  notApplicable: {
    focus: 'not a control',
    disabled: 'not a control',
    loading: 'no loading form',
  },
});
