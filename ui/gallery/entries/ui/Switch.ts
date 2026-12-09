import { h } from 'vue';
import Label from '../../../src/components/ui/Label.vue';
import Switch from '../../../src/components/ui/Switch.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

const field = (
  id: string,
  checked: boolean,
  label = 'Require a second approver',
  attrs: Record<string, unknown> = {}
) =>
  h('div', { class: 'flex items-center gap-3 max-w-xl' }, [
    h(Switch, { id, checked, ...attrs }),
    h(Label, { for: id }, () => label),
  ]);

export default defineEntry({
  id: 'switch',
  title: 'Switch',
  group: 'Base components',
  source: 'ui/Switch.vue',
  about:
    'An on/off setting (#76). Pressing it asks the page, which confirms (and asks the reason the audit keeps) before anything changes.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Off',
      render: () => field('g-sw-1', false),
    },
    {
      id: 'on',
      kind: 'other',
      label: 'On',
      render: () => field('g-sw-2', true),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: 'button',
      render: () => field('g-sw-3', false),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Disabled',
      render: () => field('g-sw-4', true, undefined, { disabled: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long label',
      render: () => field('g-sw-5', false, LONG),
    },
  ],
  notApplicable: {
    loading:
      'a switch never loads: the page shows a Skeleton until it has the setting',
    error:
      'a switch has no wrong value: a refused change is said in the confirmation',
  },
});
