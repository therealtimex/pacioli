import { h } from 'vue';
import TaxDueLine from '../../src/components/TaxDueLine.vue';
import { deadlineOn } from '../sample/taxDue';
import { defineEntry } from '../types';

const line =
  (dueOn: string, today: string, onHoliday = false) =>
  () =>
    h(TaxDueLine, { deadline: deadlineOn(dueOn, onHoliday), today });

export default defineEntry({
  id: 'tax-due-line',
  title: 'When a tax return is due',
  group: 'Statements',
  source: 'TaxDueLine.vue',
  about:
    'On Vietnam’s VAT, payroll and corporate tax returns (issue 109): the last day for the form and its tax, the server’s date with weekends already moved, and what can still move it. The first quarter’s last day is always a public holiday, so it is said in words.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Still to come',
      render: line('2027-02-01', '2027-01-12'),
    },
    {
      id: 'passed',
      kind: 'other',
      label: 'The day has passed',
      render: line('2027-02-01', '2027-02-02'),
    },
    {
      id: 'holiday',
      kind: 'long',
      label: 'The first quarter: after 30 April and 1 May, the longest line',
      render: line('2027-04-30', '2027-04-12', true),
    },
  ],
  notApplicable: {
    focus: 'Text only.',
    disabled: 'Text only.',
    loading: 'The page shows its own loading block.',
    error: 'The page shows its own error block.',
  },
});
