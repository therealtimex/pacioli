import { h } from 'vue';
import OwnerAccount from '../../src/components/OwnerAccount.vue';
import type { OwnerAccountView } from '../../src/lib/ownerAccount';
import { as, SIGNED_IN, steps } from '../as';
import type { SampleSession } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { ACCOUNT } from '../sample/ownerAccount';
import { defineEntry } from '../types';

type Presses = (string | [string, string])[];
const section =
  (
    account: OwnerAccountView | Error | typeof WAITING,
    more: {
      byPassword?: boolean;
      answers?: Answers;
      presses?: Presses;
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () => {
    const who: SampleSession = { ...SIGNED_IN.owner, lang: more.lang };
    if (more.byPassword) who.byPassword = true;
    return as(who, () =>
      answered(
        { ownerAccount: account as OwnerAccountView, ...more.answers },
        () => steps(more.presses ?? [], () => h(OwnerAccount))
      )
    );
  };
const OPEN = '[data-test=owner-account-open]';
const SAVE = '[data-test=owner-account-save]';
const NEW: [string, string] = ['#owner-password', 'four quiet boats'];

export default defineEntry({
  id: 'owner-account',
  title: 'The owner’s name and password',
  group: 'Setup',
  source: 'OwnerAccount.vue',
  about:
    'On the Sign-ins page, the owner’s only (issue 414). Made once with the approver key, which can then be put away; changed with the password itself; forgotten, made anew with the key. Below, every browser signed in with it, with End.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'With the key, no password yet',
      render: section(ACCOUNT.none),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'With the key, the first password',
      render: section(ACCOUNT.none, { presses: [OPEN] }),
      focus: '#owner-password',
      alone: true,
    },
    {
      id: 'no-name',
      kind: 'other',
      label: 'With the key, the name isn’t recorded yet',
      render: section(ACCOUNT.noName, { presses: [OPEN] }),
      alone: true,
    },
    {
      id: 'made',
      kind: 'other',
      label: 'With the key, just made: the next step',
      render: section(ACCOUNT.none, {
        presses: [OPEN, NEW, SAVE],
        answers: {
          prepareOwnerAccount: { ticket: 'sample' },
          makeOwnerAccount: { name: 'Sample Owner', lapsed: [] },
        },
      }),
      alone: true,
    },
    {
      id: 'browsers',
      kind: 'other',
      label: 'With the password: three browsers, and wrong tries',
      render: section(ACCOUNT.busy, { byPassword: true }),
      alone: true,
    },
    {
      id: 'end',
      kind: 'other',
      label: 'Ending a browser in which something was approved',
      render: section(ACCOUNT.busy, {
        byPassword: true,
        presses: ['[data-test=owner-browser-end]'],
      }),
      alone: true,
    },
    {
      id: 'change',
      kind: 'other',
      label: 'With the password: a new one',
      render: section(ACCOUNT.made, { byPassword: true, presses: [OPEN] }),
      alone: true,
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The new password is easy to guess',
      render: section(ACCOUNT.made, {
        byPassword: true,
        presses: [
          OPEN,
          ['#owner-present', 'four quiet boats'],
          ['#owner-password', 'password12345'],
          SAVE,
        ],
        answers: {
          changeOwnerPassword: refused(400, 'VALIDATION_ERROR', 'guessable', {
            field: 'password',
            reason: 'guessable',
          }),
        },
      }),
      alone: true,
    },
    {
      id: 'forgotten',
      kind: 'other',
      label: 'Forgotten: made anew with the key',
      render: section(ACCOUNT.busy, { presses: [OPEN] }),
      alone: true,
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being read',
      render: section(WAITING),
      alone: true,
    },
    {
      id: 'copy',
      kind: 'disabled',
      label: 'In a copy of a company',
      render: section(ACCOUNT.copy),
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, in one word',
      render: section(
        { ...ACCOUNT.busy, name: LONG_WORD },
        { presses: [OPEN] }
      ),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, no password yet',
      render: section(ACCOUNT.none, { presses: [OPEN], lang: 'vi' }),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, three browsers',
      render: section(ACCOUNT.busy, { byPassword: true, lang: 'pl' }),
      alone: true,
    },
  ],
});
