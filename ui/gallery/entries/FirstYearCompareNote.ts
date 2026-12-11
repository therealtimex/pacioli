import { h } from 'vue';
import FirstYearCompareNote from '../../src/components/FirstYearCompareNote.vue';
import { defineEntry } from '../types';

const year = (months: number, days: number) => ({
  comparative: {
    fiscalYear: {
      start: '2025-10-15',
      end: '2026-12-31',
      otherLength: true as const,
      length: { months, days },
    },
  },
});
const note = (data: unknown) =>
  h(FirstYearCompareNote, { data: data as never });

export default defineEntry({
  id: 'first-year-compare-note',
  title: 'Statements: the first year compared with',
  group: 'Statements',
  source: 'FirstYearCompareNote.vue',
  about:
    'Under a statement’s compare range (P&L, cash flow, changes in equity; core2 r165): with “previous year”, a year compared with that isn’t 12 months, by its dates and the server’s length (the page never counts); or, on a whole first year that isn’t 12 months, that there’s no earlier year. Nothing for a 12-month year.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The year before: 14 months and 17 days',
      render: () => note(year(14, 17)),
    },
    {
      id: 'whole-months',
      kind: 'other',
      label: 'Whole months: “14 months, not 12 months”',
      render: () => note(year(14, 0)),
    },
    {
      id: 'short',
      kind: 'other',
      label: 'A short first year: 2 months and 17 days',
      render: () => note(year(2, 17)),
    },
    {
      id: 'no-earlier-year',
      kind: 'other',
      label: 'The first year itself: no earlier year',
      render: () =>
        note({
          comparative: null,
          noComparison: { compare: 'previousYear', note: 'server English' },
        }),
    },
  ],
  notApplicable: {
    focus: 'A line of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the statement’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
    long: 'One sentence from fixed parts (two dates, a length); it wraps at 390 as the compare range does.',
  },
});
