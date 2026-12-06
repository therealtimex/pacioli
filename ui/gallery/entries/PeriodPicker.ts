import { h } from 'vue';
import PeriodPicker from '../../src/components/PeriodPicker.vue';
import { defineEntry } from '../types';

const picker = (from: string, to: string, idBase: string) =>
  h(PeriodPicker, { from, to, idBase });

export default defineEntry({
  id: 'period-picker',
  title: 'Period picker',
  group: 'Statements',
  source: 'PeriodPicker.vue',
  about:
    'From and To in the address, as date fields; a whole date applies at once, with no Show button (#72).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The year to date',
      render: () => picker('2026-01-01', '2026-11-30', 'g-pp-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on From',
      focus: '#g-pp-2-from',
      render: () => picker('2026-01-01', '2026-11-30', 'g-pp-2'),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'To before From: said, not applied',
      render: () => picker('2026-11-30', '2026-01-01', 'g-pp-3'),
    },
  ],
  notApplicable: {
    disabled: 'a period can always be changed',
    loading: 'shown at once, from the address; the statement below loads',
    long: 'two dates of ten characters each; it wraps below 560 px',
  },
});
