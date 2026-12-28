import { h } from 'vue';
import UsersPeople from '../../src/components/UsersPeople.vue';
import type { UserView } from '../../src/lib/users';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import {
  APPROVER,
  BOTH,
  CHANGED,
  IN,
  KEY_ONLY,
  LATE,
  NEW_APPROVER,
  NEW_IN,
  PASSPHRASE,
  UNSIGNED,
  USERS,
  WAITS,
} from '../sample/users';
import { answered, refused, WAITING } from '../sampleApi';
import { STATES_OFF, STATES_ON } from '../sample/usersStates414';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const ALL = [BOTH, WAITS, LATE, IN, NEW_IN, KEY_ONLY];
const page =
  (
    users: UserView[],
    more: {
      answers?: Answers;
      presses?: (string | [string, string])[];
      props?: Record<string, unknown>;
      isCopy?: boolean;
      lang?: 'vi' | 'pl';
      route?: string;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: more.lang, route: more.route }, () =>
      answered(
        {
          ...USERS(users, more.isCopy),
          agentAccess: WAITING,
          ...more.answers,
        },
        () => steps(more.presses ?? [], () => h(UsersPeople, more.props ?? {}))
      )
    );
const row = (u: UserView, act: string) =>
  `[data-id="${u.signIn}"] [data-test=user-${act}]`;

export default defineEntry({
  id: 'users-people',
  title: 'Users: people with a password',
  group: 'Setup',
  source: 'UsersPeople.vue',
  about:
    'Issue 414: on the Users page, below the owner’s own account. Everybody who comes in with a name and a password, by role, with what the owner can do, and the way to add one. Somebody with an old key goes on; the page only offers a password. A passphrase is shown once.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Six people',
      render: page(ALL),
      alone: true,
    },
    {
      id: 'states-off',
      kind: 'other',
      label: 'Every approver state, as the server says it (passkeys off)',
      render: page(STATES_OFF.users, { answers: { users: STATES_OFF } }),
      alone: true,
    },
    {
      id: 'states-on',
      kind: 'other',
      label: 'Every approver state, as the server says it (passkeys on)',
      render: page(STATES_ON.users, { answers: { users: STATES_ON } }),
      alone: true,
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nobody yet',
      render: page([]),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'From the till: a cashier is meant',
      render: page([], { props: { cashiers: true } }),
      focus: '#users-name',
      alone: true,
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A copy of the company: nobody gets a password',
      render: page([IN], { isCopy: true }),
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being read',
      render: page([], { answers: { users: WAITING } }),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be read',
      render: page([], { answers: { users: refused(500, 'INTERNAL', 'no') } }),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: page([{ ...BOTH, name: `Mai ${LONG_WORD}` }]),
      alone: true,
    },
    {
      id: 'old',
      kind: 'other',
      label: 'Sign-ins that the owner’s key hasn’t signed',
      render: page([UNSIGNED, CHANGED]),
      alone: true,
    },
    {
      id: 'approvers',
      kind: 'other',
      label: 'Approvers with a password: one waits for the owner’s tap',
      render: page([NEW_APPROVER, APPROVER, WAITS]),
      alone: true,
    },
    {
      id: 'not-them',
      kind: 'other',
      label: '“It wasn’t them” from Home: what they approved lapses',
      render: page([APPROVER, WAITS], {
        props: { person: APPROVER.signIn },
        route: `/settings/sign-ins?person=${APPROVER.signIn}&why=notThem`,
        presses: [row(APPROVER, 'passphrase')],
      }),
      alone: true,
    },
    {
      id: 'made',
      kind: 'other',
      label: 'Just made: the passphrase, once',
      render: page([WAITS], {
        presses: [row(WAITS, 'passphrase')],
        answers: { userPassphrase: PASSPHRASE },
      }),
      alone: true,
    },
    {
      id: 'closed',
      kind: 'other',
      label: 'The passphrase was closed: “Make a new one” beside the person',
      render: page([WAITS], {
        presses: [row(WAITS, 'passphrase'), '[data-test=passphrase-close]'],
        answers: { userPassphrase: PASSPHRASE },
      }),
      alone: true,
    },
    {
      id: 'forgotten',
      kind: 'other',
      label: 'A forgotten password: asked first',
      render: page([IN], { presses: [row(IN, 'passphrase')] }),
      alone: true,
    },
    {
      id: 'make-new',
      kind: 'other',
      label: 'A new sign-in in an old one’s place, with an open till session',
      render: page([UNSIGNED], { presses: [row(UNSIGNED, 'make-new')] }),
      alone: true,
    },
    {
      id: 'end-old-key',
      kind: 'other',
      label: 'End the old key: asked first',
      render: page([BOTH], { presses: [row(BOTH, 'end-old-key')] }),
      alone: true,
    },
    {
      id: 'remove',
      kind: 'other',
      label: 'Remove: asked first, with a reason',
      render: page([IN], { presses: [row(IN, 'remove')] }),
      alone: true,
    },
    {
      id: 'cloud',
      kind: 'other',
      label: 'At a RealTimeX cloud address',
      render: page([WAITS], {
        props: { hostname: 'sample.cloud.realtimex.ai' },
      }),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: page(ALL, { lang: 'vi' }),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: page(ALL, { lang: 'pl' }),
      alone: true,
    },
  ],
});
