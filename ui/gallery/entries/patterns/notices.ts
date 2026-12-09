import { h } from 'vue';
import Alert from '../../../src/components/ui/Alert.vue';
import Button from '../../../src/components/ui/Button.vue';
import { t } from '../../../src/lib/session';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { defineEntry } from '../../types';

const notices = (who: SampleSession = SIGNED_IN.viewer) =>
  as(who, () =>
    h('div', { class: 'space-y-3' }, [
      h(Alert, { tone: 'info' }, () => t('viewer.banner', { name: who.name })),
      h(Alert, { tone: 'warn' }, () => [
        h('strong', null, t('till.ownerRun')),
        ' ',
        t('till.ownerRunHelp'),
      ]),
      h(Alert, { tone: 'ok' }, () => 'Approved. The agent posts it next.'),
      h(Alert, { tone: 'error' }, () => t('app.unreachable')),
    ])
  );

/** The new-build line under the bar: a status strip, not a box. */
const strip = () =>
  h(
    'div',
    {
      class:
        'bg-status-info-surface border-b border-status-info-border text-status-info-fg',
      role: 'status',
    },
    [
      h(
        'div',
        {
          class:
            'px-3 sm:px-6 py-2 flex flex-wrap items-center gap-x-3 gap-y-1',
        },
        [
          h('span', { class: 'font-semibold' }, t('app.newBuild')),
          h(Button, { size: 'sm' }, () => t('app.reload')),
        ]
      ),
    ]
  );

export default defineEntry({
  id: 'pattern-notices',
  title: 'Notices by tone',
  group: 'Patterns',
  source: 'components/ui/Alert.vue',
  about:
    'How pages use Alert: info for who you are (a viewer’s banner), warn for something to watch (the owner at the till), ok for done, error in the person’s words; and the shell’s status strip. Alert’s own tones are on its page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Info, warn, ok and error, as pages use them',
      render: () => notices(),
    },
    {
      id: 'strip',
      kind: 'other',
      label: 'A status strip (a newer build)',
      render: () => as(SIGNED_IN.viewer, strip),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the strip’s Reload',
      focus: 'button',
      render: () => as(SIGNED_IN.viewer, strip),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'An error, in the person’s words, never a code',
      render: () =>
        as(SIGNED_IN.viewer, () =>
          h(Alert, { tone: 'error' }, () => t('app.unreachable'))
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: () => notices({ ...SIGNED_IN.viewer, lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled: 'a notice is read, not used',
    loading: 'a page’s loading is a skeleton (Loading, error, empty)',
  },
});
