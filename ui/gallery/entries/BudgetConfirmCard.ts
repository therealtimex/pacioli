import { h } from 'vue';
import type { VNodeChild } from 'vue';
import BudgetConfirmCard from '../../src/components/BudgetConfirmCard.vue';
import type { BudgetApprovalFacts } from '../../../agent-tools/viewTypes';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { approval } from '../sample/approvals';
import { defineEntry } from '../types';

const months = (
  periods: string[],
  before: string | null,
  after: string | null,
  difference: string
) => periods.map((period) => ({ period, before, after, difference }));
const YEAR = Array.from(
  { length: 12 },
  (_, i) => `2026-${String(i + 1).padStart(2, '0')}`
);
const REVISION: BudgetApprovalFacts = {
  name: 'Kế hoạch 2026 (điều chỉnh 2)',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  description: 'Sau họp quý 3 (sample)',
  revises: {
    name: 'Kế hoạch 2026',
    status: 'official',
    officialSince: '2026-03-02T02:00:00.000Z',
    approvedBy: 'Chị Lan (sample)',
    supersededBy: null,
    supersededAt: null,
  },
  status: 'draft',
  changes: [
    {
      account: '5111 Doanh thu bán hàng hóa',
      costCenter: null,
      project: null,
      rootType: 'Income',
      before: '2400000000',
      after: '2160000000',
      difference: '-240000000',
      moved: false,
      months: months(YEAR.slice(6), '200000000', '160000000', '-40000000'),
    },
    {
      account: '6422 Chi phí thuê mặt bằng',
      costCenter: 'Cửa hàng Quận 1 (sample)',
      project: null,
      rootType: 'Expense',
      before: '360000000',
      after: '360000000',
      difference: '0',
      moved: true,
      months: [
        {
          period: '2026-01',
          before: '30000000',
          after: '60000000',
          difference: '30000000',
        },
        {
          period: '2026-12',
          before: '30000000',
          after: null,
          difference: '-30000000',
        },
      ],
    },
  ],
  unchanged: 4,
  accountsChanging: 2,
  totals: {
    income: {
      before: '2400000000',
      after: '2160000000',
      difference: '-240000000',
    },
    expense: { before: '1500000000', after: '1500000000', difference: '0' },
    net: { before: '900000000', after: '660000000', difference: '-240000000' },
  },
  officialBeside: [],
  baseSuperseded: null,
};
const NEW: BudgetApprovalFacts = {
  ...REVISION,
  name: 'Sự kiện Tết 2026',
  description: null,
  revises: null,
  changes: [
    {
      account: '6418 Chi phí sự kiện',
      costCenter: null,
      project: 'Hội chợ Tết (sample)',
      rootType: 'Expense',
      before: null,
      after: '120000000',
      difference: '120000000',
      moved: false,
      months: months(['2026-01', '2026-02'], null, '60000000', '60000000'),
    },
  ],
  unchanged: 0,
  accountsChanging: 1,
  totals: {
    income: { before: null, after: '0', difference: null },
    expense: { before: null, after: '120000000', difference: null },
    net: { before: null, after: '-120000000', difference: null },
  },
  officialBeside: ['Kế hoạch 2026'],
};
const card =
  (budget: BudgetApprovalFacts, lang?: 'vi', status = 'pending') =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(BudgetConfirmCard, {
        approval: approval({
          id: 'APR-1102',
          schemaName: 'Budget',
          name: budget.name,
          action: 'confirm',
          status: status as 'pending',
          effectiveStatus: status as 'pending',
          documentStatus: null,
          budget,
        }),
      })
    );

export default defineEntry({
  id: 'budget-confirm-card',
  title: 'Approvals: making a budget official',
  group: 'Document',
  source: 'BudgetConfirmCard.vue',
  about:
    'Issue 233 round 2 (Product/UX PRODUCTUX-233b-approval): a budget approval’s card. The year, what it revises, what happens once approved in plain words, a link to the revision against actuals; then per changed account the year before and after and the difference, “months moved” when the year stays the same, and its changed months behind a closed disclosure; how many accounts are unchanged; the income and expense totals. A base replaced since, or a budget already official beside a new one, is said before the table.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A revision: two accounts change, one only moves months',
      render: card(REVISION),
    },
    {
      id: 'new',
      kind: 'other',
      label: 'A budget of its own, beside the year’s official one',
      render: card(NEW),
    },
    {
      id: 'base-gone',
      kind: 'other',
      label: 'Its base was replaced by another revision since: said, linked',
      render: card({
        ...REVISION,
        baseSuperseded: {
          base: 'Kế hoạch 2026',
          by: 'Kế hoạch 2026 (điều chỉnh 3)',
        },
      }),
    },
    {
      id: 'approved',
      kind: 'other',
      label:
        'Approved: its base now superseded by it, still said as official from … until …',
      render: card(
        {
          ...REVISION,
          status: 'official',
          revises: {
            ...REVISION.revises!,
            status: 'superseded',
            supersededBy: REVISION.name,
            supersededAt: '2026-10-05T03:00:00.000Z',
          },
        },
        undefined,
        'approved'
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long account name with one word longer than the line: it wraps, the table stays in its box (cards below 640 px)',
      render: card({
        ...REVISION,
        changes: [
          {
            ...REVISION.changes[0],
            account: `5113 Doanh thu cung cấp dịch vụ tư vấn ${LONG_WORD}`,
          },
          REVISION.changes[1],
        ],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card(REVISION, 'vi'),
    },
  ],
  notApplicable: {
    focus:
      'Only its links and the months’ disclosures take focus, as every link does.',
    disabled: 'What is signed: nothing to act on.',
    loading: 'Shown with the approval, never on its own.',
    error: 'The approval page shows its own errors.',
  },
});
