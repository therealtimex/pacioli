import { h } from 'vue';
import MyPassword from '../../src/components/MyPassword.vue';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SENT: (string | [string, string])[] = [
  ['#my-present', 'four quiet boats'],
  ['#my-password', 'a lamp by the harbour'],
  '[data-test=my-password-save]',
];
const form =
  (
    answers: Answers = {},
    presses: (string | [string, string])[] = [],
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.cashier, lang }, () =>
      answered(answers, () => steps(presses, () => h(MyPassword)))
    );

export default defineEntry({
  id: 'my-password',
  title: 'Settings: a viewer’s or cashier’s own password',
  group: 'Setup',
  source: 'MyPassword.vue',
  about:
    'Issue 414: under Settings, This device, for somebody who signed in with a password. They stay signed in here; their other browsers end.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not typed yet',
      render: form(),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The present one',
      render: form(),
      focus: '#my-present',
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being saved',
      render: form({ changeMyPassword: WAITING }, SENT),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The present one is wrong',
      render: form(
        {
          changeMyPassword: refused(400, 'VALIDATION_ERROR', 'no', {
            field: 'present',
            reason: 'wrong',
          }),
        },
        SENT
      ),
      alone: true,
    },
    {
      id: 'done',
      kind: 'other',
      label: 'Changed',
      render: form({ changeMyPassword: { endedBrowsers: 1 } }, SENT),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      render: form({}, [], 'pl'),
      alone: true,
    },
  ],
  notApplicable: { disabled: 'The form can always be sent.' },
});
