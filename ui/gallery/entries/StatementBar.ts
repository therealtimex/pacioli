import { h } from 'vue';
import StatementBar from '../../src/components/StatementBar.vue';
import { defineEntry } from '../types';

const PL_COMPARE = ['none', 'previousPeriod', 'previousYear'];
const BS_COMPARE = ['none', 'previousPeriodEnd', 'sameDateLastYear', 'date'];
const COLUMNS = ['none', 'monthly', 'quarterly', 'yearly'];

const pl = (idBase: string, extra: Record<string, unknown> = {}) =>
  h(StatementBar, {
    idBase,
    from: '2026-01-01',
    to: '2026-11-30',
    compare: 'none',
    compareOptions: PL_COMPARE,
    compareWords: 'pl.compare',
    columns: 'none',
    columnOptions: COLUMNS,
    ...extra,
  });

export default defineEntry({
  id: 'statement-bar',
  title: 'Statement bar',
  group: 'Statements',
  source: 'StatementBar.vue',
  about:
    'One bar on every statement (#72): the period (or As at), Compare with and Columns; a change applies at once.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Profit and loss: the year to date, one column',
      render: () => pl('g-sb-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Columns',
      focus: '#g-sb-2-columns',
      render: () => pl('g-sb-2'),
    },
    {
      id: 'by-centre',
      kind: 'other',
      label: 'By cost centre: no comparison',
      render: () =>
        pl('g-sb-3', {
          compareOptions: [],
          columns: 'costCenter',
          columnOptions: [...COLUMNS, 'costCenter', 'project'],
        }),
    },
    {
      id: 'balance-sheet',
      kind: 'other',
      label: 'Balance sheet: As at, compared with a date',
      render: () =>
        h(StatementBar, {
          idBase: 'g-sb-4',
          date: '2026-11-30',
          compare: 'date',
          compareOptions: BS_COMPARE,
          compareWords: 'bs.compare',
          compareDate: '2025-11-30',
        }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'To before From',
      render: () => pl('g-sb-5', { from: '2026-11-30', to: '2026-01-01' }),
    },
  ],
  notApplicable: {
    disabled: 'a statement can always be asked differently',
    loading: 'shown at once, from the address; the statement below loads',
    long: 'its words are the app’s own and short; at narrow widths each field takes its own line',
  },
});
