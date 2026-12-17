import { h } from 'vue';
import FctByMonth from '../../src/components/FctByMonth.vue';
import type { ByMonth } from '../../src/lib/fctReturn';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const EACH: ByMonth = { inForce: false, periods: [] };
const TWICE: ByMonth = {
  inForce: true,
  periods: [
    { from: '2026-08', stop: '2027-02' },
    { from: '2027-06', stop: null },
  ],
};
const OPEN = '[data-test=fct-by-month-change]';
const SAVE = '[data-test=fct-by-month-save]';
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0420',
  fctDeclareByMonthRequest: { changed: true, actionId: 'APA-0420' },
};
const show =
  (
    value: ByMonth,
    act: (string | [string, string])[] = [],
    a: Answers = { setApprovalSettings: SAVED },
    owner = true
  ) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      answered(a, () =>
        steps(act, () => h(FctByMonth, { value, owner, today: '2027-07-10' }))
      )
    );

export default defineEntry({
  id: 'fct-by-month',
  title: 'Contractor tax return: declared by month, and in which months',
  group: 'Statements',
  source: 'FctByMonth.vue',
  about:
    'Under a month of the contractor tax return (issue 109): whether the company declares for each payment, the rule, or has registered to declare by month, and for which months. The owner changes it; it moves due dates, never a figure. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'For each payment, the rule',
      render: show(EACH),
    },
    {
      id: 'twice',
      kind: 'other',
      label: 'By month, stopped, and started again',
      render: show(TWICE),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'A named approver reads it',
      render: show(TWICE, [], {}, false),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The owner’s form: both stretches',
      render: show(TWICE, [OPEN]),
    },
    {
      id: 'form-refused',
      kind: 'other',
      label: 'A stretch added without its first month',
      render: show(EACH, [OPEN, SAVE]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: OPEN,
      render: show(EACH),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: show(TWICE, [OPEN, SAVE], { setApprovalSettings: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: show(TWICE, [OPEN, SAVE], {
        setApprovalSettings: refused(0, 'NETWORK', 'offline'),
      }),
    },
  ],
  notApplicable: {
    disabled: 'Cancel is off only while saving (the loading state).',
    long: 'Months only: nothing typed.',
  },
});
