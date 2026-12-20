import { h } from 'vue';
import CitTrueUp from '../../src/components/CitTrueUp.vue';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED_CHOICE = { value: '15000000', actionId: 'APA-0236' };
const AMOUNT = '[data-test=cit-true-up-amount]';
const SAVE = '[data-test=cit-true-up-save]';
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0236',
  citReturnChoicesRequest: {
    year: '2026',
    changed: true,
    actionId: 'APA-0236',
    words: 'Saved.',
  },
};
const show =
  (
    saved: typeof SAVED_CHOICE | null,
    act: (string | [string, string])[] = [],
    a: Answers = { setApprovalSettings: SAVED },
    owner = true
  ) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      answered(a, () =>
        steps(act, () => h(CitTrueUp, { year: '2026', saved, owner }))
      )
    );

export default defineEntry({
  id: 'cit-true-up',
  title: 'CIT return: the 31 December true-up',
  group: 'Statements',
  source: 'CitTrueUp.vue',
  about:
    'On the CIT return page, issue 235 round 4: the CIT the owner trued up by 31 December above the four quarters. The tax calendar moves it, up to Q4’s amount, from Q4 to the year’s remainder. The owner saves it; others read it. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'None stated',
      render: show(null),
    },
    {
      id: 'stated',
      kind: 'other',
      label: 'Stated: 15,000,000',
      render: show(SAVED_CHOICE),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'A named approver reads it',
      render: show(SAVED_CHOICE, [], {}, false),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Not an amount',
      render: show(null, [[AMOUNT, 'fifteen'], SAVE]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the amount',
      focus: AMOUNT,
      render: show(null),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: show(null, [[AMOUNT, '15000000'], SAVE], {
        setApprovalSettings: WAITING,
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: show(null, [[AMOUNT, '15000000'], SAVE], {
        setApprovalSettings: refused(0, 'NETWORK', 'offline'),
      }),
    },
  ],
  notApplicable: {
    disabled: 'Save shows its own loading state; nothing else is disabled.',
    long: 'One amount, at most 18 digits.',
  },
});
