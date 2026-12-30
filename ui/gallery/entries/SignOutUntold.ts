import { h } from 'vue';
import type { VNodeChild } from 'vue';
import SignOutUntold from '../../src/components/SignOutUntold.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/**
 * Issue 414: on the sign-in page, a sign-out that Pacioli couldn't be told
 * of. On the page the state is lib/leave's; here each state gives its own.
 */
const shown =
  (
    state: { trying: boolean; inFront?: boolean } | null,
    o: { told?: boolean; lang?: 'vi' | 'pl' } = {}
  ) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.cashier, signedOut: true, lang: o.lang }, () =>
      h('div', { class: 'max-w-md space-y-4' }, [
        h(SignOutUntold, { shown: o.told ? 'told' : state }),
      ])
    );

export default defineEntry({
  id: 'sign-out-untold',
  title: 'Sign-in: a sign-out that Pacioli wasn’t told of',
  group: 'Setup',
  source: 'SignOutUntold.vue',
  about:
    'After Sign out, when Pacioli couldn’t be told, or gave no answer within 10 seconds: this browser’s sign-in still works at Pacioli until it ends by itself, so the sign-in page says so and offers Sign out again. Busy until there is an answer. When it took, a short status says that Pacioli ended it. Nothing shows when the sign-out reached Pacioli.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not told: said, and offered again',
      render: shown({ trying: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Sign out again, with focus',
      render: shown({ trying: false }),
      focus: '[data-test=sign-out-again]',
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Sign out again: waiting for the answer',
      render: shown({ trying: true }),
    },
    {
      id: 'in-front',
      kind: 'other',
      label: 'The web address in front asked for its own password',
      render: shown({ trying: false, inFront: true }),
    },
    {
      id: 'told',
      kind: 'other',
      label: 'It took: Pacioli ended it (a status)',
      render: shown(null, { told: true }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: shown({ trying: false }, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, waiting',
      render: shown({ trying: true }, { lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing withholds it: while it waits it is busy (loading), not off.',
    error: 'It is itself the warning; a refusal again keeps it as it is.',
    long: 'Its own words only: no names, keys or amounts.',
  },
});
