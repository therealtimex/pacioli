import { h } from 'vue';
import SignInsNotice from '../../src/components/SignInsNotice.vue';
import type { Credential } from '../../src/lib/credentials';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

const signIn = (id: string, fullName: string): Credential => ({
  id,
  kind: 'approver',
  fullName,
  madeAt: '2026-11-02T03:00:00.000Z',
  madeBy: 'Sample Owner',
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  doesNotCount: 'unverified',
});
const TWO = [signIn('APC-0001', 'Sample Ann'), signIn('APC-0002', 'Sample Bo')];

/** Issue 365: sign-ins that the owner's key hasn't signed, on Home. */
const home = (credentials: Credential[], lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered({ credentials: { credentials } }, () => h(SignInsNotice))
  );

export default defineEntry({
  id: 'sign-ins-notice',
  title: 'Sign-ins that don’t count any more',
  group: 'Setup',
  source: 'SignInsNotice.vue',
  about:
    'For the owner only (issue 365): named approvers and viewers who can’t get in any more, because the owner’s key hasn’t signed their sign-in, with what to do. On Home it has a button to the Sign-ins page; at the top of that page it has none, since each row has its own. Nothing shows when every sign-in counts, or when the read fails (the page says that).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On Home, two people',
      render: home(TWO),
    },
    {
      id: 'page',
      kind: 'other',
      label: 'On the Sign-ins page',
      render: () =>
        as(SIGNED_IN.vnOwner, () => h(SignInsNotice, { credentials: TWO })),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: home([signIn('APC-0001', LONG_WORD)]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: home(TWO, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: home(TWO, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its one control is a Button, shown there.',
    disabled: 'Its one control always opens the Sign-ins page.',
    loading: 'It shows nothing until there is something to say.',
    error: 'A read that fails says nothing here; the Sign-ins page says it.',
  },
});
