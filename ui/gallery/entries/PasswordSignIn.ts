import { h } from 'vue';
import PasswordSignIn from '../../src/components/PasswordSignIn.vue';
import Card from '../../src/components/ui/Card.vue';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const TYPED: [string, string][] = [
  ['#signin-user', 'Sample Owner'],
  ['#signin-password', 'four quiet boats'],
];
const SENT = [...TYPED, '[data-test=signin-password-submit]'];
const form =
  (
    answers: Answers = {},
    presses: (string | [string, string])[] = [],
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, signedOut: true, lang }, () =>
      answered(answers, () =>
        steps(presses, () =>
          h(Card, { class: 'p-5 sm:p-6' }, () => h(PasswordSignIn, {}))
        )
      )
    );
const wait = refused(429, 'SIGN_IN_WAIT', 'wait', { waitSeconds: 32 });
const which = (long = '') => ({
  passwordSignIn: {
    wrongTries: 0,
    chooseFrom: [
      { id: 'main', name: `Larkspur Coffee Roasters (sample)${long}` },
      { id: 'larkspur-cafe', name: 'Larkspur Café (sample)' },
    ],
  },
});

const first = {
  passwordSignIn: {
    choosePassword: true as const,
    company: 'main',
    companyName: 'Larkspur Coffee Roasters (sample)',
    name: 'Mai Sample',
  },
};

export default defineEntry({
  id: 'password-sign-in',
  title: 'Sign in with a name and a password',
  group: 'Setup',
  source: 'PasswordSignIn.vue',
  about:
    'The sign-in page’s form where somebody has a password (issue 414). Wrong name and wrong password have the same words. After five wrong tries the button counts down the wait. A key still works, one press away.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The first screen',
      render: form(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Typing the password',
      render: form({}, TYPED),
      focus: '#signin-password',
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being checked',
      render: form({ passwordSignIn: WAITING }, SENT),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The name and the password don’t fit',
      render: form(
        { passwordSignIn: refused(401, 'SIGN_IN_REFUSED', 'no') },
        SENT
      ),
      alone: true,
    },
    {
      id: 'wait',
      kind: 'disabled',
      label: 'Too many wrong tries: the wait',
      render: form({ passwordSignIn: wait }, SENT),
      alone: true,
    },
    {
      id: 'which',
      kind: 'other',
      label: 'They fit more than one company',
      render: form(which(), SENT),
      alone: true,
    },
    {
      id: 'first',
      kind: 'other',
      label: 'With a temporary passphrase: choose your own password',
      render: form(first, SENT),
      alone: true,
    },
    {
      id: 'first-weak',
      kind: 'other',
      label: 'The new password is easy to guess',
      render: form(
        {
          passwordSignIn: ({ newPassword }) =>
            newPassword === undefined
              ? first.passwordSignIn
              : refused(400, 'VALIDATION_ERROR', 'no', {
                  field: 'newPassword',
                  reason: 'guessable',
                }),
        },
        [
          ...SENT,
          ['#signin-own', 'password password'],
          '[data-test=signin-first-save]',
        ]
      ),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A company with a long name',
      render: form(which(` ${LONG_WORD}`), SENT),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, the wait',
      render: form({ passwordSignIn: wait }, SENT, 'vi'),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: form({}, [], 'pl'),
      alone: true,
    },
  ],
});
