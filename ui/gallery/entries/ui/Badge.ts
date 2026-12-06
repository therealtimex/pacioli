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
          h(Badge, null, () => 'Draft'),
          h(Badge, { variant: 'outline' }, () => 'JournalEntry')
        ),
    },
    {
      id: 'status',
      kind: 'other',
      label: 'Statuses',
      render: () =>
        row(
          h(Badge, { variant: 'info' }, () => 'Waiting'),
          h(Badge, { variant: 'success' }, () => 'Posted'),
          h(Badge, { variant: 'warning' }, () => 'Changed')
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
