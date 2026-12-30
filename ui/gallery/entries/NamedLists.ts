import { h } from 'vue';
import NamedLists from '../../src/components/NamedLists.vue';
import { as, SIGNED_IN, steps } from '../as';
import { defineEntry } from '../types';

/** Issues 258 and 462: named lists in a settings row. Made-up names. */
const many = Array.from({ length: 14 }, (_x, i) => `Xăng mẫu số ${i + 1}`);
const LISTS = [
  { key: 'items', label: 'Items (2):', names: ['Xăng A95', 'Dầu diesel'] },
  { key: 'orders', label: 'Open orders (1):', names: ['SO-1004'] },
];
const LONG = [{ key: 'items', label: 'Items (14):', names: many }];

const list =
  (lists: typeof LISTS, act: string[] = []) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      steps(act, () => h(NamedLists, { lists, idBase: 'sample' }))
    );

export default defineEntry({
  id: 'named-lists',
  title: 'Named lists in a settings row',
  group: 'Setup',
  source: 'NamedLists.vue',
  about:
    'What a setting concerns, by name (issues 258 and 462): ten names a list, then “and n more” and a button that shows every one.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two short lists',
      render: list(LISTS),
    },
    { id: 'long', kind: 'long', label: '14 names', render: list(LONG) },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Show all, focused',
      render: list(LONG),
      focus: '[data-test=sample-toggle-items]',
    },
    {
      id: 'all',
      kind: 'other',
      label: 'Every one of the 14',
      render: list(LONG, ['[data-test=sample-toggle-items]']),
    },
  ],
  notApplicable: {
    disabled: 'Its one button is never off.',
    loading: 'The page that holds it loads the names.',
    error: 'The page that holds it says so.',
  },
});
