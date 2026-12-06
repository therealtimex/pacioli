import { h } from 'vue';
import Icon from '../../../src/components/ui/Icon.vue';
import type { IconName } from '../../../src/components/ui/types';
import { defineEntry } from '../../types';

/** Every glyph Icon.vue draws (types.ts IconName). */
const NAMES: IconName[] = [
  'info',
  'check-circle',
  'warning',
  'warning-circle',
  'x',
  'user',
  'agent',
  'shield',
  'spinner',
  'folder-open',
  'sun',
  'moon',
  'monitor',
  'calendar',
];

const tile = (name: IconName) =>
  h('li', { class: 'flex items-center gap-2 text-sm' }, [
    h(Icon, { name }),
    h('code', { class: 'font-mono text-text-muted' }, name),
  ]);

export default defineEntry({
  id: 'icon',
  title: 'Icon',
  group: 'Base components',
  source: 'ui/Icon.vue',
  about:
    'Pacioli’s own line glyphs, in the current text colour; decorative (the text beside says the same).',
  states: [
    {
      id: 'all',
      kind: 'default',
      label: 'Every glyph',
      render: () =>
        h(
          'ul',
          { class: 'grid grid-cols-2 sm:grid-cols-4 gap-3' },
          NAMES.map(tile)
        ),
    },
    {
      id: 'spinner',
      kind: 'loading',
      label: 'The spinner (turns)',
      render: () =>
        h('p', { class: 'flex items-center gap-2' }, [
          h(Icon, { name: 'spinner' }),
          h('span', null, 'Loading'),
        ]),
    },
  ],
  notApplicable: {
    focus: 'decorative: hidden from screen readers, never focused',
    disabled: 'decorative',
    error:
      'the error glyph (warning-circle) is under "Every glyph"; Alert uses it',
    long: 'no text',
  },
});
