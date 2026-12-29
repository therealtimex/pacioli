import { h } from 'vue';
import PayrollMonthNotice from '../../src/components/PayrollMonthNotice.vue';
import type { PayrollMonth } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { BOTH_WAYS, BY_OLDER_RULES, HAS_ONE } from '../sample/payrollMonth';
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
    'The month has a payroll entry already, or an older Pacioli drafted this one by rules that had ended (issue 438). Above the decision on an approval or a batch, and on the draft’s own page. It never refuses: a bonus or another group of staff is normal.',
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
