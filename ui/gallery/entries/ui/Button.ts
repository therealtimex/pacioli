import { h } from 'vue';
import Button from '../../../src/components/ui/Button.vue';
import { LONG_LABEL } from '../../demo';
import { defineEntry } from '../../types';

const row = (...children: ReturnType<typeof h>[]) =>
  h('div', { class: 'flex flex-wrap items-center gap-2' }, children);

export default defineEntry({
  id: 'button',
  title: 'Button',
  group: 'Base components',
  source: 'ui/Button.vue',
  about:
    'Primary (the default), destructive, outline, secondary, ghost and link; sizes sm, default, lg and icon; a router link with `to`.',
  states: [
    {
      id: 'variants',
      kind: 'default',
      label: 'Variants',
      render: () =>
        row(
          h(Button, null, () => 'Approve'),
          h(Button, { variant: 'destructive' }, () => 'Reject'),
          h(Button, { variant: 'outline' }, () => 'Cancel'),
          h(Button, { variant: 'secondary' }, () => 'Show more'),
          h(Button, { variant: 'ghost' }, () => 'Hide'),
          h(Button, { variant: 'link' }, () => 'Open the document')
        ),
    },
    {
      id: 'sizes',
      kind: 'other',
      label: 'Sizes and as a link',
      render: () =>
        row(
          h(Button, { size: 'sm' }, () => 'Small'),
          h(Button, null, () => 'Default'),
          h(Button, { size: 'lg' }, () => 'Large'),
          h(Button, { size: 'icon', 'aria-label': 'Close' }, () => '×'),
          h(Button, { to: '/approvals', variant: 'outline' }, () => 'Approvals')
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: 'button',
      render: () => row(h(Button, null, () => 'Approve')),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Disabled (alike in every variant)',
      render: () =>
        row(
          h(Button, { disabled: true }, () => 'Approve'),
          h(Button, { disabled: true, variant: 'destructive' }, () => 'Reject')
        ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading (busy, disabled)',
      render: () => row(h(Button, { loading: true }, () => 'Sending…')),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long label (as long as a translation gets)',
      render: () => row(h(Button, null, () => LONG_LABEL)),
    },
  ],
  notApplicable: {
    error:
      'a button has no error of its own: the action’s error is an Alert or a FieldError beside it',
  },
});
