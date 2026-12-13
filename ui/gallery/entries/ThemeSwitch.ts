import { h } from 'vue';
import ThemeSwitch from '../../src/components/ThemeSwitch.vue';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'theme-switch',
  title: 'Theme switch',
  group: 'Shell',
  source: 'ThemeSwitch.vue',
  about:
    'Dark, light, or like this device (the default), in the account menu: a monitor, a sun and a moon in a row, each saying its choice as a tooltip and to screen readers. They are radio buttons, so the arrow keys move between them. In the gallery the review bar’s Theme sets the page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Like this device',
      render: () => h(ThemeSwitch),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the choice',
      focus: 'input:checked',
      render: () => h(ThemeSwitch),
    },
  ],
  notApplicable: {
    disabled: 'always open',
    loading: 'drawn at once',
    error: 'every choice is valid',
    long: 'three icons, the same in every language; the words are tooltips',
  },
});
