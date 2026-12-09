import { h } from 'vue';
import Alert from '../../../src/components/ui/Alert.vue';
import Button from '../../../src/components/ui/Button.vue';
import Card from '../../../src/components/ui/Card.vue';
import EmptyState from '../../../src/components/ui/EmptyState.vue';
import Skeleton from '../../../src/components/ui/Skeleton.vue';
import { t } from '../../../src/lib/session';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { defineEntry } from '../../types';

/** A page's heading over what it shows. */
const page = (
  body: () => ReturnType<typeof h>,
  who: SampleSession = SIGNED_IN.owner
) =>
  as(who, () =>
    h('div', { class: 'space-y-3' }, [
      h('h1', { class: 'text-xl font-semibold' }, t('tb.title')),
      h(Card, { class: 'p-4 sm:p-6' }, () => body()),
    ])
  );

const loading = () => h(Skeleton, { label: t('app.loading'), lines: 4 });
const error = () =>
  h('div', { class: 'space-y-2' }, [
    h(Alert, { tone: 'error' }, () => t('app.unreachable')),
    h(Button, { variant: 'outline', size: 'sm' }, () => t('inbox.retry')),
  ]);
const empty = () => h(EmptyState, null, () => t('tb.empty'));

export default defineEntry({
  id: 'pattern-states',
  title: 'Loading, error, empty',
  group: 'Patterns',
  source: 'components/ui/Skeleton.vue',
  about:
    'What a page shows before and instead of its content: a skeleton while it loads, the error in the person’s words with Try again (never a code), or an empty state that says what would be here. Each piece has its own page under Base components.',
  states: [
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading: a skeleton, read out as Loading',
      render: () => page(loading),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Error: what went wrong, in words, and Try again',
      render: () => page(error),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Try again',
      focus: 'button',
      render: () => page(error),
    },
    {
      id: 'empty',
      kind: 'default',
      label: 'Empty: nothing to show in this period',
      render: () => page(empty),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: () =>
        page(() => h('div', { class: 'space-y-4' }, [error(), empty()]), {
          ...SIGNED_IN.owner,
          lang: 'pl',
        }),
    },
  ],
  notApplicable: {
    disabled: 'Try again is always open; a page that can’t load says why',
  },
});
