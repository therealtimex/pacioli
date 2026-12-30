import { h } from 'vue';
import EarlierLossesTable from '../../src/components/EarlierLossesTable.vue';
import type { EarlierLine } from '../../src/lib/earlierReturns';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const LINES: EarlierLine[] = [
  {
    ...{ year: 2021, loss: '40000000', before: '0', now: '30000000' },
    ...{ left: '0', lastYear: 2026, ends: '10000000' },
  },
  {
    ...{ year: 2023, loss: '50000000', before: '0', now: '0' },
    ...{ left: '50000000', lastYear: 2028, ends: '0' },
  },
];
const table = (lines: EarlierLine[], taken: string, lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(EarlierLossesTable, { lines, taken })
  );

export default defineEntry({
  id: 'earlier-losses-table',
  title: 'Income tax: appendix 03-2, losses taken off',
  group: 'Statements',
  source: 'EarlierLossesTable.vue',
  about:
    'Each earlier loss by the columns of appendix 03-2 (issue 277), its total [C3a], and what of a loss can’t be used any more. Cards on a phone. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two losses, the older in its last year',
      render: () => table(LINES, '30000000'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Large amounts, in Vietnamese',
      render: () =>
        table(
          LINES.map((l) => ({ ...l, loss: '987654321000000' })),
          '987654321000000',
          'vi'
        ),
    },
  ],
  notApplicable: {
    focus: 'Words and figures only: nothing to focus.',
    disabled: 'Words and figures only: nothing to press.',
    loading: 'It comes with the return, which has its own loading state.',
    error: 'It comes with the return, which has its own error state.',
  },
});
