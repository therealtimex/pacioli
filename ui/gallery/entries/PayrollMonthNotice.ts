import { h } from 'vue';
import PayrollMonthNotice from '../../src/components/PayrollMonthNotice.vue';
import type { PayrollMonth } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import {
  BOTH_WAYS,
  BY_OLDER_RULES,
  DAY_MISSING,
  HAS_ONE,
  ONE_RUN,
  PAID_TOGETHER,
  TOLD,
  TOLD_OTHERWISE,
} from '../sample/payrollMonth';
import { defineEntry } from '../types';

const show = (payrollMonth: PayrollMonth, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(PayrollMonthNotice, { entries: [{ payrollMonth }] })
  );

export default defineEntry({
  id: 'payroll-month-notice',
  title: 'A payroll draft whose month needs a look',
  group: 'Document',
  source: 'PayrollMonthNotice.vue',
  about:
    'The month has a payroll entry already, or an older Pacioli drafted this one by rules that had ended (issue 438). Above the decision on an approval or a batch, and on the draft’s own page. Also when the same people are paid by another payroll in that month, so that too little tax is withheld. It never refuses.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The month has two entries already',
      render: show(HAS_ONE),
    },
    {
      id: 'older',
      kind: 'long',
      label: 'Drafted by rules that had ended',
      render: show(BY_OLDER_RULES),
    },
    {
      id: 'both-ways',
      kind: 'long',
      label: 'Too little and too much',
      render: show(BOTH_WAYS),
    },
    {
      id: 'together',
      kind: 'long',
      label: 'The same people paid twice in one month',
      render: show(PAID_TOGETHER),
    },
    {
      id: 'one-run',
      kind: 'long',
      label: 'Paid twice, neither is posted',
      render: show(ONE_RUN),
    },
    {
      id: 'told',
      kind: 'long',
      label: 'Paid earlier, as the agent said and Pacioli has it',
      render: show(TOLD),
    },
    {
      id: 'told-otherwise',
      kind: 'long',
      label: 'Paid earlier, but Pacioli has something else',
      render: show(TOLD_OTHERWISE),
    },
    {
      id: 'vi-told-otherwise',
      kind: 'long',
      label: 'Paid earlier, something else in Vietnamese',
      render: show(TOLD_OTHERWISE, 'vi'),
    },
    {
      id: 'pl-told-otherwise',
      kind: 'long',
      label: 'Paid earlier, something else in Polish',
      render: show(TOLD_OTHERWISE, 'pl'),
    },
    {
      id: 'day-missing',
      kind: 'long',
      label: 'A day of payment is missing',
      render: show(DAY_MISSING),
    },
    {
      id: 'vi-day-missing',
      kind: 'long',
      label: 'A day is missing, in Vietnamese',
      render: show(DAY_MISSING, 'vi'),
    },
    {
      id: 'pl-day-missing',
      kind: 'long',
      label: 'A day is missing, in Polish',
      render: show(DAY_MISSING, 'pl'),
    },
    {
      id: 'vi-together',
      kind: 'long',
      label: 'Paid twice in Vietnamese',
      render: show(PAID_TOGETHER, 'vi'),
    },
    {
      id: 'pl-together',
      kind: 'long',
      label: 'Paid twice in Polish',
      render: show(PAID_TOGETHER, 'pl'),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'Two entries in Vietnamese',
      render: show(HAS_ONE, 'vi'),
    },
    {
      id: 'vi-older',
      kind: 'long',
      label: 'The ended rules in Vietnamese',
      render: show(BY_OLDER_RULES, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'Two entries in Polish',
      render: show(HAS_ONE, 'pl'),
    },
    {
      id: 'pl-older',
      kind: 'long',
      label: 'The ended rules in Polish',
      render: show(BY_OLDER_RULES, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
