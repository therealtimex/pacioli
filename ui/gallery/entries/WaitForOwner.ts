import { h } from 'vue';
import WaitForOwner from '../../src/components/WaitForOwner.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const LAN = {
  name: 'Lan Sample',
  companyName: 'Sample Trading Co',
  owner: 'Sample Owner',
  number: '4821',
  until: '2026-12-29T03:32:00.000Z',
};
const wait =
  (more: object = {}, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(WaitForOwner, { ...LAN, ...more })
    );

export default defineEntry({
  id: 'wait-for-owner',
  title: 'Sign-in: an approver waits for the owner',
  group: 'Setup',
  source: 'WaitForOwner.vue',
  about:
    'Issue 414: on the sign-in page, right after an approver chose a password. It shows the number that the owner’s page shows too, and nothing of the books. It asks the server every few seconds and goes on by itself; a No, or a day without an answer, ends the password.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Waits',
      render: wait(),
      alone: true,
    },
    {
      id: 'again',
      kind: 'other',
      label: 'After a new password',
      render: wait({ again: true }),
      alone: true,
    },
    {
      id: 'passkeys',
      kind: 'other',
      label: 'Passkeys on: no number; it waits for a version that confirms it',
      render: wait({ why: 'peopleConfirmed', number: '' }),
      alone: true,
    },
    {
      id: 'passkeys-vi',
      kind: 'other',
      label: 'Passkeys on, in Vietnamese',
      render: wait({ why: 'peopleConfirmed', number: '' }, 'vi'),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Sign out, focused',
      render: wait(),
      focus: '[data-test=wait-sign-out]',
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Pacioli can’t be reached just now',
      render: wait({ offline: true }),
      alone: true,
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'The owner said no, or the day is over',
      render: wait({ ended: true }),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names',
      render: wait({
        name: `Lan ${LONG_WORD}`,
        companyName: `Sample ${LONG_WORD}`,
      }),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: wait({}, 'vi'),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: wait({}, 'pl'),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is ever off.',
    loading: 'The page waits as a whole; that is its default state.',
  },
});
