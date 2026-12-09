/**
 * The sample company's approvals inbox (GET /api/approvals?kind=all, #70):
 * one journal entry waiting. Synthetic only (shared rule 9); no real hash
 * or key. Pure data: only `import type`. Typed with the server's own view
 * types (agent-tools/viewTypes.ts, types only), so a change of shape there
 * fails the gallery's type check; ui/tests/testApprovalUi.spec.ts also
 * compares its keys with a real answer from the suite's server.
 */
import type { ApprovalView, InboxAnswer } from '../../../agent-tools/viewTypes';
import { COMPANY, PARTIES } from './company';

export const WAITING_JOURNAL: ApprovalView = {
  id: 'APR-0007',
  schemaName: 'JournalEntry',
  name: 'JV-1007',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  current: true,
  snapshotValid: true,
  contentHash: 'sample-content-hash',
  currentContentHash: 'sample-content-hash',
  documentStatus: 'draft',
  requestedBy: PARTIES.agent,
  requestReason: 'October roaster maintenance, accrued (sample)',
  requestKey: 'sample-request-7',
  requestedAt: '2026-10-31T16:05:00.000Z',
  draftedBy: PARTIES.agent,
  draftedFor: null,
  draftedForName: null,
  askedBy: null,
  askedAgain: null,
  askedAgainAs: null,
  selfApproved: false,
  decision: null,
  posted: null,
  lapsed: null,
  submitRefusals: [],
  snapshot: {
    name: 'JV-1007',
    date: '2026-10-31',
    entryType: 'Journal Entry',
    userRemark: 'Roaster maintenance, October (sample)',
    accounts: [
      { account: 'Repairs and Maintenance', debit: '420.00', credit: '0' },
      { account: 'Creditors', debit: '0', credit: '420.00' },
    ],
  },
  posting: [
    {
      account: 'Repairs and Maintenance',
      party: null,
      debit: '420.00',
      credit: '0.00',
    },
    { account: 'Creditors', party: null, debit: '0.00', credit: '420.00' },
  ],
  postsDifferently: null,
  unused: null,
  postingChecked: true,
  imbalance: null,
  overview: {
    kind: 'journal',
    documents: 1,
    postedCount: 0,
    byType: [
      {
        schemaName: 'JournalEntry',
        isReturn: false,
        paymentType: null,
        count: 1,
        total: '420.00',
        currency: COMPANY.currency,
      },
    ],
    total: { amount: '420.00', currency: COMPANY.currency },
    parties: { first: null, more: 0 },
    dateRange: { from: '2026-10-31', to: '2026-10-31' },
  },
};

export const INBOX: InboxAnswer = {
  count: 1,
  total: 1,
  waitingCount: 1,
  offset: 0,
  limit: 50,
  requests: [{ ...WAITING_JOURNAL, kind: 'single' }],
};
