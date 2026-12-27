import { h } from 'vue';
import HeldSignIn from '../../../src/components/till/HeldSignIn.vue';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { defineEntry } from '../../types';

const steps = (who: SampleSession, name = 'Bea (sample approver)') =>
  as(who, () => h(HeldSignIn, { name, invoice: 'SINV-1005' }));

export default defineEntry({
  id: 'till-held-sign-in',
  title: 'Held at the till: a sign-in the owner’s key hasn’t signed',
  group: 'Till',
  source: 'till/HeldSignIn.vue',
  about:
    'Inside the notice on a held return or sale, where the session was approved with a sign-in that the owner’s key hasn’t signed: why nothing posts, then the owner’s two steps. What the first one costs is read before its link, which only the owner has.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'For the owner, with the link',
      render: () => steps(SIGNED_IN.owner),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Open sign-ins',
      focus: '[data-test="till-held-sign-ins"]',
      render: () => steps(SIGNED_IN.owner),
    },
    {
      id: 'named-approver',
      kind: 'other',
      label: 'For a named approver: no link',
      render: () => steps(SIGNED_IN.namedApprover),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, with a long name',
      render: () =>
        steps(
          { ...SIGNED_IN.owner, lang: 'pl' },
          'Aleksandra Przykładowa-Wzorcowska (sample approver)'
        ),
    },
  ],
  notApplicable: {
    disabled: 'words and a link, never turned off',
    loading: 'shown with the session',
    error: 'part of a warning, not an error',
  },
});
