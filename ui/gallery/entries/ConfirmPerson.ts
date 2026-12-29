import { h } from 'vue';
import ConfirmPerson from '../../src/components/ConfirmPerson.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const LAN = {
  name: 'Lan Sample',
  number: '4821',
  at: '2026-12-28T03:32:00.000Z',
  until: '2026-12-29T03:32:00.000Z',
};
const ask =
  (more: object = {}, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(ConfirmPerson, { ...LAN, ...more })
    );

export default defineEntry({
  id: 'confirm-person',
  title: 'The owner’s tap on an approver’s sign-in',
  group: 'Setup',
  source: 'ConfirmPerson.vue',
  about:
    'Issue 414: opened from Home’s “Needs you”, on a page of its own. An approver chose a password and waits. The owner compares one number with that person’s screen and presses Yes or No; nothing is typed, and the two are the same size. No ends the password and the browser. Without an answer it ends after a day.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The first sign-in',
      render: ask(),
      alone: true,
    },
    {
      id: 'again',
      kind: 'other',
      label: 'After a forgotten password: what this Yes lets post',
      render: ask({ again: true, waiting: ['APR-0007', 'APB-0002'] }),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'No, focused',
      render: ask(),
      focus: '[data-test=confirm-no]',
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'While Yes is written down (or the passkey asked for)',
      render: ask({ busy: 'yes' }),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be done',
      render: ask({ error: 'Pacioli couldn’t be reached. Try again.' }),
      alone: true,
    },
    {
      id: 'yes',
      kind: 'other',
      label: 'Yes, done',
      render: ask({ done: 'yes' }),
    },
    { id: 'no', kind: 'other', label: 'No, done', render: ask({ done: 'no' }) },
    {
      id: 'no-again',
      kind: 'other',
      label: 'No, done, after a new password',
      render: ask({ done: 'no', again: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: ask({ name: `Lan ${LONG_WORD}` }),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: ask({}, 'vi'),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: ask({}, 'pl'),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'Both buttons are off only while an answer is sent (loading).',
  },
});
