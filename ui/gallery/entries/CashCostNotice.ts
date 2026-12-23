import { h } from 'vue';
import CashCostNotice from '../../src/components/CashCostNotice.vue';
import type { CashCost } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import {
  CASH_COST,
  CASH_COST_HOUSEHOLD,
  CASH_COST_PART,
  CASH_COSTS_MANY,
} from '../sample/notByBank';
import { defineEntry } from '../types';

const show = (costs: CashCost[], lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(CashCostNotice, { costs }));

export default defineEntry({
  id: 'cash-cost-notice',
  title: 'Paying in cash may cost tax',
  group: 'Document',
  source: 'CashCostNotice.vue',
  about:
    'In Vietnam: before a supplier’s bills of 5 million đồng or more are paid in cash, the VAT and cost that may not be deductible (issue 293). Above the decision on an approval or a batch, and on the draft’s own page. It never refuses.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One payment',
      render: show([CASH_COST]),
    },
    {
      id: 'part',
      kind: 'other',
      label: 'Part paid in cash before, an old bill',
      render: show([CASH_COST_PART]),
    },
    {
      id: 'household',
      kind: 'other',
      label: 'A household business',
      render: show([CASH_COST_HOUSEHOLD]),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'A batch of many',
      render: show(CASH_COSTS_MANY),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show([CASH_COST], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show([CASH_COST], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
