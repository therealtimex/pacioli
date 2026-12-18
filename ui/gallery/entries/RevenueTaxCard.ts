import { h } from 'vue';
import RevenueTaxCard from '../../src/components/RevenueTaxCard.vue';
import type { RevenueTaxSpan } from '../../src/lib/revenueTax';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { REVENUE_TAX_GROUPS, REVENUE_TAX_Q4 } from '../sample/revenueTax';

const card = (span: RevenueTaxSpan, several = false) =>
  h(RevenueTaxCard, { span, several });
const Q4 = REVENUE_TAX_Q4.spans[0];
const [, CIT_ONLY, NEITHER] = REVENUE_TAX_GROUPS.spans;

export default defineEntry({
  id: 'revenue-tax-card',
  title: 'Tax on revenue, by kind of business',
  group: 'Statements',
  source: 'RevenueTaxCard.vue',
  about:
    'A micro-enterprise’s VAT and corporate income tax on its revenue while one tax group is in force (issue 116), a preview. The result first with what it leaves out, then what only the owner can know, never in a fold. One row per kind of business with its lines and rates; revenue with no kind yet is listed with its amount and no tax. A tax that isn’t on revenue in the group has no column.',
  notApplicable: {
    focus: 'One fold; its focus ring is the browser’s.',
    disabled: 'Read-only: nothing to turn off.',
    loading: 'The page’s StateBlock shows it.',
    error: 'The page’s StateBlock shows it.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Group 1: every kind, agents with no VAT figure, some to sort',
      render: () => card(Q4),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long business line with an unbroken word, a large amount',
      render: () =>
        card({
          ...Q4,
          tax: {
            ...Q4.tax!,
            kinds: Q4.tax!.kinds.slice(0, 2).map((k) => ({
              ...k,
              businessLines: [...k.businessLines, `Sửa chữa ${LONG_WORD}`],
              revenue: '987654321098.00',
            })),
          },
        }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No revenue in these days',
      render: () =>
        card({
          ...Q4,
          tax: {
            ...Q4.tax!,
            kinds: [],
            toSort: [],
            totals: {
              revenue: '0.00',
              vat: '0.00',
              cit: '0.00',
              vatComplete: true,
              citComplete: true,
            },
          },
        }),
    },
    {
      id: 'cit-only',
      kind: 'other',
      label:
        'Group 3 for part of the quarter: CIT only, financial income beside it, a return to sort by its sale’s year',
      render: () => card(CIT_ONLY, true),
    },
    {
      id: 'neither',
      kind: 'other',
      label: 'Group 4: neither tax is on revenue, in words',
      render: () => card(NEITHER, true),
    },
  ],
});
