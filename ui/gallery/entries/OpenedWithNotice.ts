import { h } from 'vue';
import OpenedWithNotice from '../../src/components/OpenedWithNotice.vue';
import type { SessionSignIn } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 398: about the cashier's sign-in a till session was opened with. */
const note =
  (why: SessionSignIn['why'], fullName = 'Sample Ann', lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(OpenedWithNotice, {
        openedWith: { cashier: 'CSH-00000001', fullName, why },
      })
    );

export default defineEntry({
  id: 'opened-with-notice',
  title: 'The sign-in a till session was opened with',
  group: 'Document',
  source: 'OpenedWithNotice.vue',
  about:
    'On the request of a till session that waits (issue 398). An old sign-in is usual, so that is a quiet note. A sign-in that was changed in the company file, that isn’t there, or that was revoked before the session was opened is an attention. It locks nothing, and nothing is said for a signed one: a session made up in the file can name a real cashier.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An old sign-in',
      render: note('none'),
    },
    {
      id: 'earlier-key',
      kind: 'other',
      label: 'Signed with an earlier key',
      render: note('earlierKey'),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Changed in the company file',
      render: note('changed'),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'No such sign-in',
      render: note('unknown'),
    },
    {
      id: 'revoked',
      kind: 'other',
      label: 'Revoked before',
      render: note('revokedBefore'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: note('changed', LONG_WORD),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: note('changed', 'Sample Ann', 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: note('changed', 'Sample Ann', 'pl'),
    },
  ],
  notApplicable: {
    focus: 'It has no control.',
    disabled: 'It has no control.',
    loading: 'It comes with the request.',
    error: 'It comes with the request.',
  },
});
