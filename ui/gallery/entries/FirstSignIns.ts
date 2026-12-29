import { h } from 'vue';
import FirstSignIns from '../../src/components/FirstSignIns.vue';
import type { UserView } from '../../src/lib/users';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import {
  LATE_APPROVER,
  NEW_APPROVER,
  NEW_IN,
  NEW_VIEWER,
  USERS,
} from '../sample/users';
import { answered, refused, WAITING } from '../sampleApi';
import { STATES_OFF, STATES_ON } from '../sample/usersStates414';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SEEN = '[data-test=first-seen]';
const notice =
  (
    users: UserView[],
    presses: string[] = [],
    answers: Answers = {},
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      answered({ users: USERS(users).users, ...answers }, () =>
        steps(presses, () => h(FirstSignIns))
      )
    );

export default defineEntry({
  id: 'first-sign-ins',
  title: 'Home: who signed in for the first time',
  group: 'Setup',
  source: 'FirstSignIns.vue',
  about:
    'Issue 414: under “Needs you”, until the owner says “Seen”. They are in already. End signs that browser out only, and says so; if it wasn’t them, a new passphrase is one press away, on the Users page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One cashier',
      render: notice([NEW_IN]),
      alone: true,
    },
    {
      id: 'states-off',
      kind: 'other',
      label: 'Every approver state, as the server says it (passkeys off)',
      render: notice(STATES_OFF.users),
      alone: true,
    },
    {
      id: 'states-on',
      kind: 'other',
      label: 'Every approver state, as the server says it (passkeys on)',
      render: notice(STATES_ON.users),
      alone: true,
    },
    {
      id: 'several',
      kind: 'other',
      label: 'More than one, in one notice',
      render: notice([NEW_IN, NEW_VIEWER]),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Seen',
      render: notice([NEW_IN]),
      focus: SEEN,
      alone: true,
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While it is written down',
      render: notice([NEW_IN], [SEEN], { userAct: WAITING }),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be done',
      render: notice([NEW_IN], [SEEN], {
        userAct: refused(500, 'INTERNAL', 'no'),
      }),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: notice([{ ...NEW_IN, name: `Hoa ${LONG_WORD}` }]),
      alone: true,
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'An approver: the owner checks their number',
      render: notice([NEW_APPROVER, NEW_IN]),
      alone: true,
    },
    {
      id: 'tap-late',
      kind: 'other',
      label: 'An approver nobody confirmed in a day: a new passphrase',
      render: notice([LATE_APPROVER, NEW_APPROVER]),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: notice([NEW_IN, NEW_VIEWER], [], {}, 'vi'),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: notice([NEW_IN, NEW_VIEWER], [], {}, 'pl'),
      alone: true,
    },
  ],
  notApplicable: { loading: 'Nothing is shown before it is read.' },
});
