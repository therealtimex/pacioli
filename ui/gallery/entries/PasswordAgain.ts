import { h, onBeforeUnmount } from 'vue';
import PasswordAgain from '../../src/components/PasswordAgain.vue';
import { asking } from '../../src/lib/passwordAgain';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const Asked = {
  setup() {
    asking.open = true;
    onBeforeUnmount(() => (asking.open = false));
    return () => h(PasswordAgain);
  },
};
const SENT: (string | [string, string])[] = [
  ['#password-again-now', 'four quiet boats'],
  '[data-test=password-again-yes]',
];
const dialog =
  (
    answers: Answers = {},
    presses: (string | [string, string])[] = [],
    lang?: 'vi'
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      answered(answers, () => steps(presses, () => h(Asked)))
    );

export default defineEntry({
  id: 'password-again',
  title: 'The password once more',
  group: 'Setup',
  source: 'PasswordAgain.vue',
  about:
    'Issue 414: signed in with the password for more than a quarter of an hour, the owner wants something that lasts longer than the sign-in (the agent’s key). Pacioli asks for the password again, then does what was wanted.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Asked',
      render: dialog(),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Ready to type',
      render: dialog(),
      focus: '#password-again-now',
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being checked',
      render: dialog({ confirmOwnerPassword: WAITING }, SENT),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The wrong password',
      render: dialog(
        {
          confirmOwnerPassword: refused(400, 'VALIDATION_ERROR', 'wrong', {
            field: 'password',
            reason: 'wrong',
          }),
        },
        SENT
      ),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: dialog({}, [], 'vi'),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'Both buttons can always be pressed.',
  },
});
