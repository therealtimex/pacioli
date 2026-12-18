import { h } from 'vue';
import type { VNodeChild } from 'vue';
import BudgetRequestLine from '../../src/components/BudgetRequestLine.vue';
import type { BudgetSummary } from '../../src/lib/budgets';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const DRAFT: BudgetSummary = {
  name: 'Kế hoạch 2026 (điều chỉnh 2)',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  description: null,
  lineCount: 72,
  accountCount: 6,
  status: 'draft',
  revises: 'Kế hoạch 2026',
};
const request = (o: Partial<NonNullable<BudgetSummary['request']>>) => ({
  id: 'APR-1102',
  status: 'pending',
  requestedAt: '2026-12-16T02:10:00.000Z',
  decidedAt: null,
  approverId: null,
  decisionReason: null,
  lapsed: false,
  ...o,
});
const line = (budget: BudgetSummary, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(BudgetRequestLine, { budget }));

export default defineEntry({
  id: 'budget-request-line',
  title: 'Budgets: a draft’s approval request',
  group: 'Document',
  source: 'BudgetRequestLine.vue',
  about:
    'Issue 233 round 2: on a budget’s card, where a draft stands with its approval: not asked yet, waiting, rejected with the approver’s reason, or lapsed. A request links to its approval page. Nothing for an official, superseded or set-before budget.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Waiting for approval (links to it)',
      render: line({ ...DRAFT, request: request({}) }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'Not asked for approval yet',
      render: line({ ...DRAFT, request: null }),
    },
    {
      id: 'rejected',
      kind: 'other',
      label: 'Rejected, with the reason',
      render: line({
        ...DRAFT,
        request: request({
          status: 'rejected',
          decidedAt: '2026-12-17T03:00:00.000Z',
          approverId: 'Chị Lan (sample)',
          decisionReason: 'Doanh thu quý 4 quá lạc quan (sample)',
        }),
      }),
    },
    {
      id: 'lapsed',
      kind: 'other',
      label: 'Lapsed (the draft changed, or another became official)',
      render: line({ ...DRAFT, request: request({ lapsed: true }) }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long rejection reason with one word longer than the line',
      render: line({
        ...DRAFT,
        request: request({
          status: 'rejected',
          decisionReason: `Chi phí thuê mặt bằng cần tách theo cửa hàng ${LONG_WORD}`,
        }),
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: line({ ...DRAFT, request: request({}) }, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Only the link takes focus, as every link does.',
    disabled: 'A line of words: nothing to disable.',
    loading: 'Shown with the budgets list, never on its own.',
    error: 'The Budgets page shows its own errors.',
  },
});
