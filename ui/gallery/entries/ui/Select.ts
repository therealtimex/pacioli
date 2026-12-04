import { h } from 'vue';
import Label from '../../../src/components/ui/Label.vue';
import Select from '../../../src/components/ui/Select.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

const LANGS: [string, string][] = [
  ['en', 'English'],
  ['vi', 'Tiếng Việt'],
  ['pl', 'Polski'],
];
const field = (id: string, attrs: Record<string, unknown> = {}, long = false) =>
  h('div', { class: 'space-y-1' }, [
    h(Label, { for: id }, () => 'Language'),
    h(Select, { id, modelValue: 'en', ...attrs }, () => [
      ...LANGS.map(([v, l]) => h('option', { value: v }, l)),
      ...(long ? [h('option', { value: 'long' }, LONG)] : []),
    ]),
  ]);

export default defineEntry({
  id: 'select',
  title: 'Select',
  group: 'Base components',
  source: 'ui/Select.vue',
  about: 'A native select, for small header controls: the language, the theme.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Default',
      render: () => field('g-se-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: 'select',
      render: () => field('g-se-2'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Disabled',
      render: () => field('g-se-3', { disabled: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long option',
      render: () => field('g-se-4', {}, true),
    },
  ],
  notApplicable: {
    loading: 'its options are known before it shows',
    error: 'a choice from a fixed list: nothing to get wrong',
  },
});
