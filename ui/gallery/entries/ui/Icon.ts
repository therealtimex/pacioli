import { h } from 'vue';
import Icon from '../../../src/components/ui/Icon.vue';
import { ALIASES, PATHS } from '../../../src/components/ui/icons/phosphor';
import type { IconName } from '../../../src/components/ui/types';
import { defineEntry } from '../../types';

/** Every icon Icon.vue draws, by its Phosphor name (icons/phosphor.ts). */
const NAMES = Object.keys(PATHS) as IconName[];

const tile = (name: IconName, also?: string) =>
  h('li', { class: 'flex items-center gap-2 min-w-0 text-sm' }, [
    h(Icon, { name }),
    h(Icon, { name, style: { width: '1.25rem', height: '1.25rem' } }),
    h('code', { class: 'font-mono text-xs text-text-muted break-all' }, [
      name,
      also ? ` (${also})` : '',
    ]),
  ]);

export default defineEntry({
  id: 'icon',
  title: 'Icon',
  group: 'Base components',
  source: 'ui/Icon.vue',
  about:
    'Phosphor Icons, regular weight, in the current text colour, always beside a word; decorative (hidden from screen readers). Each at 16 px, the default, and 20 px.',
  states: [
    {
      id: 'all',
      kind: 'default',
      label: 'Every icon at 16 and 20 px, then the older names',
      render: () =>
        h('div', { class: 'space-y-4' }, [
          h(
            'ul',
            {
              class:
                'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-2',
            },
            NAMES.map((name) => tile(name))
          ),
          h(
            'ul',
            { class: 'grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2' },
            Object.entries(ALIASES).map(([name, phosphor]) =>
              tile(name as IconName, phosphor)
            )
          ),
        ]),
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
      'the error icon (warning-circle) is under "Every icon"; Alert uses it',
    long: 'no text',
  },
});
