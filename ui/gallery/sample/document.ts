/**
 * #69 D1 (ui r124): an invoice's payments and credits and its history, as
 * the document view gives them (agent-tools/VIEW.md, "One document"), for
 * the gallery's Payments and credits and History entries. Synthetic only
 * (shared rule 9); pure data, typed with the view API's own types.
 *
 * A sample case: an invoice of 330.00, a credit note of
 * 110.00 and a part payment of 100.00 posted, a payment of 20.00 waiting
 * for its approval: 120.00 still owed.
 */
import type {
  DocumentApprovalRow,
  DocumentBatchRow,
  HistoryEventView,
  InvoiceSettlementsView,
} from '../../../agent-tools/viewTypes';
import { PARTIES } from './company';

type InvoiceSample = InvoiceSettlementsView & {
  schemaName: 'SalesInvoice';
  name: string;
  party: string;
  currency: string;
  dueDate: string;
  /** A foreign invoice (#5): the company currency, and what is owed in its own. */
  companyCurrency?: string;
  foreignOutstanding?: string;
};

export const INVOICE: InvoiceSample = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1004',
  party: PARTIES.customer,
  currency: 'USD',
  dueDate: '2026-11-30',
  settlements: [
    {
      date: '2026-11-12',
      kind: 'creditNote',
      schemaName: 'SalesInvoice',
      name: 'SINV-1005',
      method: null,
      amount: '110.00',
    },
    {
      date: '2026-11-20',
      kind: 'payment',
      schemaName: 'Payment',
      name: 'PAY-1002',
      method: 'Bank transfer',
      amount: '100.00',
    },
  ],
  waitingPayments: [
    {
      date: '2026-12-02',
      kind: 'payment',
      schemaName: 'Payment',
      name: 'PAY-1003',
      method: 'Bank transfer',
      amount: '20.00',
      approval: {
        id: 'APR-0007',
        kind: 'single',
        status: 'pending',
        effectiveStatus: 'pending',
      },
    },
  ],
  stillOwed: '120.00',
  owedTies: true,
  daysOverdue: 6,
};

/** The same invoice paid in a foreign currency, settled by a journal entry. */
export const FOREIGN_INVOICE: InvoiceSample = {
  ...INVOICE,
  name: 'SINV-1011',
  currency: 'EUR',
  companyCurrency: 'USD',
  foreignOutstanding: '92.59',
  settlements: [
    {
      date: '2026-11-25',
      kind: 'journal',
      schemaName: 'JournalEntry',
      name: 'JV-1042',
      method: null,
      amount: '216.00',
      foreignAmount: '200.00',
    },
    {
      date: '2026-11-30',
      kind: 'revaluation',
      schemaName: 'JournalEntry',
      name: 'JV-1050',
      method: null,
      amount: '-3.20',
      foreignAmount: '0.00',
    },
  ],
  waitingPayments: [
    {
      date: '2026-12-03',
      kind: 'journal',
      schemaName: 'JournalEntry',
      name: 'JV-1057',
      method: null,
      amount: '32.40',
      foreignAmount: '30.00',
      approval: null,
    },
  ],
  stillOwed: '100.00',
  owedTies: false,
  daysOverdue: null,
};

/** A credit note: what it took off its original, a refund, owed back. */
export const CREDIT_NOTE: InvoiceSample = {
  ...INVOICE,
  name: 'SINV-1005',
  settlements: [
    {
      date: '2026-11-15',
      kind: 'payment',
      schemaName: 'Payment',
      name: 'PAY-1004',
      method: 'Cash',
      amount: '10.00',
    },
  ],
  waitingPayments: [],
  stillOwed: '0.00',
  daysOverdue: null,
  appliedToOriginal: { name: 'SINV-1004', amount: '100.00' },
};

/** A posted invoice nothing has settled yet. */
export const UNPAID_INVOICE: InvoiceSample = {
  ...INVOICE,
  name: 'SINV-1012',
  settlements: [],
  waitingPayments: [],
  stillOwed: '330.00',
  daysOverdue: null,
};

type ApprovalSample = Pick<
  DocumentApprovalRow,
  'id' | 'action' | 'decision' | 'unused'
>;
type BatchSample = Pick<
  DocumentBatchRow,
  'id' | 'position' | 'itemCount' | 'decision'
>;

/**
 * The invoice's history: drafted by the agent; a single approval
 * approved but never used; a batch approved by a Delegate and posted.
 */
export const INVOICE_HISTORY: {
  history: HistoryEventView[];
  approvals: ApprovalSample[];
  batches: BatchSample[];
} = {
  history: [
    {
      at: '2026-11-10T02:15:00.000Z',
      event: 'drafted',
      by: PARTIES.agent,
      ref: null,
    },
    {
      at: '2026-11-10T02:16:00.000Z',
      event: 'requested',
      by: PARTIES.agent,
      ref: 'APR-0003',
      effectiveStatus: 'unused',
    },
    {
      at: '2026-11-10T03:00:00.000Z',
      event: 'approved',
      by: PARTIES.owner,
      ref: 'APR-0003',
    },
    {
      at: '2026-11-10T04:30:00.000Z',
      event: 'requested',
      by: PARTIES.agent,
      ref: 'APB-0002',
      effectiveStatus: 'posted',
    },
    {
      at: '2026-11-10T05:00:00.000Z',
      event: 'approved',
      by: 'delegate-sample',
      ref: 'APB-0002',
    },
    {
      at: '2026-11-10T05:01:00.000Z',
      event: 'posted',
      by: PARTIES.agent,
      ref: 'APB-0002',
    },
  ],
  approvals: [
    {
      id: 'APR-0003',
      action: 'submit',
      decision: {
        decision: 'approve',
        approverKind: 'human',
        approverId: PARTIES.owner,
        reason: 'checked',
        decidedAt: '2026-11-10T03:00:00.000Z',
      } as DocumentApprovalRow['decision'],
      unused: {
        because: 'posted',
        by: null,
        message: 'Posted under another approval.',
      } as DocumentApprovalRow['unused'],
    },
  ],
  batches: [
    {
      id: 'APB-0002',
      position: 1,
      itemCount: 3,
      decision: {
        approverId: 'delegate-sample',
        approverKind: 'delegate',
        reason: 'within the delegate mandate',
        decidedAt: '2026-11-10T05:00:00.000Z',
      },
    },
  ],
};
