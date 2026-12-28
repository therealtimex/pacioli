import { h } from 'vue';
import AddUser from '../../src/components/AddUser.vue';
import Card from '../../src/components/ui/Card.vue';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SEND = '[data-test=users-add-send]';
const NAME: [string, string] = ['#users-name', 'Mai Sample'];
const form =
  (
    props: Record<string, unknown> = {},
    presses: (string | [string, string])[] = [],
    answers: Answers = {}
  ) =>
  () =>
    as(SIGNED_IN.owner, () =>
      answered(answers, () =>
        steps(presses, () => h(Card, null, () => h(AddUser, props)))
      )
    );

export default defineEntry({
  id: 'add-user',
  title: 'Users: add a person',
  group: 'Setup',
  source: 'AddUser.vue',
  about:
    'Issue 414: a role and a name; the passphrase comes next. An approver (U3) is told they approve at this computer until a passkey or a long key, and that the owner checks their number; at a RealTimeX cloud address nobody gets in with a password. Both are said before anything is filled in.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A viewer',
      render: form(),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'A cashier, from the till',
      render: form({ role: 'cashier' }),
      focus: '#users-name',
      alone: true,
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'An approver: at this computer, and the owner’s tap',
      render: form({ role: 'approver' }),
      alone: true,
    },
    {
      id: 'agent',
      kind: 'other',
      label: 'The first person: the agent needs its key',
      render: form({ agent: 'willNeed' }),
      alone: true,
    },
    {
      id: 'cloud',
      kind: 'other',
      label: 'At a RealTimeX cloud address',
      render: form({ hostname: 'sample.cloud.realtimex.ai' }),
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being made',
      render: form({}, [NAME, SEND], { newUser: WAITING }),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Somebody has this name',
      render: form({}, [NAME, SEND], {
        newUser: refused(400, 'VALIDATION_ERROR', 'taken', {
          field: 'fullName',
          reason: 'taken',
        }),
      }),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: form({}, [['#users-name', `Mai ${LONG_WORD}`]]),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'In a copy the form isn’t shown at all.',
  },
});
