import { h } from 'vue';
import UserRow from '../../src/components/UserRow.vue';
import type { Cashier } from '../../src/lib/cashiers';
import type { UserView } from '../../src/lib/users';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import {
  BOTH,
  CASHIER_ROWS,
  CHANGED,
  IN,
  KEY_ONLY,
  LATE_APPROVER,
  PASSKEYS_APPROVER,
  UNSIGNED,
  WAITS,
} from '../sample/users';
import { defineEntry } from '../types';

const row =
  (user: UserView, more: { cashier?: Cashier; busy?: boolean } = {}) =>
  () =>
    as(SIGNED_IN.owner, () => h('ul', null, [h(UserRow, { user, ...more })]));

export default defineEntry({
  id: 'user-row',
  title: 'Users: one person',
  group: 'Setup',
  source: 'UserRow.vue',
  about:
    'Issue 414: how somebody signs in, when they were last here, their browsers with End, and what the owner can do. The likeliest step is the filled button.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A cashier with a password',
      render: row(IN),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Waits for the first sign-in',
      render: row(WAITS),
      focus: '[data-test=user-passphrase]',
    },
    {
      id: 'both',
      kind: 'other',
      label: 'A password and an old key; wrong tries',
      render: row(BOTH),
    },
    {
      id: 'key',
      kind: 'other',
      label: 'A key, as before',
      render: row(KEY_ONLY),
    },
    {
      id: 'unsigned',
      kind: 'other',
      label: 'Not signed by the owner’s key',
      render: row(UNSIGNED, { cashier: CASHIER_ROWS.unsigned }),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Changed in the company file: removing comes first',
      render: row(CHANGED, { cashier: CASHIER_ROWS.changed }),
    },
    {
      id: 'passkeys',
      kind: 'other',
      label:
        'An approver from before passkeys: waits; what was approved, also where they signed out',
      render: row(PASSKEYS_APPROVER),
    },
    {
      id: 'tap-late',
      kind: 'other',
      label: 'An approver nobody confirmed in a day: a new passphrase',
      render: row(LATE_APPROVER),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While something is done',
      render: row(BOTH, { busy: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: row({ ...IN, name: `Lan ${LONG_WORD}` }),
    },
  ],
  notApplicable: {
    loading: 'The list shows that it is being read.',
    error: 'The list says what went wrong.',
  },
});
