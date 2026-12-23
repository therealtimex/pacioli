import { h } from 'vue';
import FirstFive from '../../src/components/FirstFive.vue';
import { defineEntry } from '../types';

const show = (count: number) => () =>
  h(
    FirstFive as never,
    { items: Array.from({ length: count }, (_, k) => `PINV-${1051 + k}`) },
    { default: ({ item }: { item: string }) => item }
  );

export default defineEntry({
  id: 'first-five',
  title: 'The first five of a list',
  group: 'Document',
  source: 'FirstFive.vue',
  about:
    'A long list in a notice: five, then a button that shows the rest. The focus goes to the first one that is new (issue 293).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'More than five',
      render: show(12),
    },
    { id: 'few', kind: 'other', label: 'Five or fewer', render: show(3) },
  ],
  notApplicable: {
    long: 'Its rows wrap as the words given to it do.',
    focus: 'Its button has the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It is part of a notice, never on its own.',
    error: 'It is part of a notice, never on its own.',
  },
});
