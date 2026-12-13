/**
 * G3 S9: the Document Screen's sample data (ui/gallery/screens/
 * DocumentPage.vue), for the Vietnamese sample company (VND). Synthetic
 * only; pure data, typed with the view API's own types.
 *
 * - A sales invoice, VAT 10%, paid in full by one bank payment.
 * - The payment made that waits for the owner on Home and in Approvals
 *   (APR-1068, PAY-1412, 35,790,000 VND to the sample supplier), and the
 *   same request once approved and posted.
 */
import type {
  DocumentApprovalRow,
  HistoryEventView,
  InvoiceSettlementsView,
} from '../../../agent-tools/viewTypes';
import { PARTIES, VN_PARTIES } from './company';
import { LONG_PARTY } from './decided';
import { LONG_SUPPLIER } from './home';

/** What a document's page reads: its snapshot (documentView). */
export type SampleSnapshot = Record<string, unknown> & {
  schemaName: string;
  name: string;
};

/** A ledger entry, as the document page's "Ledger entries" lists it. */
export interface SampleEntry {
  date: string;
  account: string;
  party: string | null;
  debit: string;
  credit: string;
}

/** What the decision panel needs: the request and who is asked. */
export interface SampleRequest {
  id: string;
  /** Who asked, and when (ISO). */
  requestedBy: string;
  requestedAt: string;
  /** The agent's reason for the request, in its own words. */
  agentReason: string;
  /** Once decided: who, when and why. */
  decidedBy?: string;
  decidedAt?: string;
  reason?: string;
}

/** A history the page gives DocumentHistory (lib/settlements historyOf). */
export interface SampleHistory {
  history: HistoryEventView[];
  approvals?: Pick<DocumentApprovalRow, 'id' | 'action' | 'decision'>[];
}

const RECEIVABLE = '131 · Receivable from customers';
const SALES = '5111 · Sales of goods';
const OUTPUT_VAT = '33311 · Output VAT';
const BANK = '1121 · Bank account (sample)';
const PAYABLE = '331 · Payable to suppliers';

/** A sales invoice of the Vietnamese sample, paid in full. */
export const VN_INVOICE: SampleSnapshot = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1388',
  party: VN_PARTIES.customer,
  date: '2026-11-24',
  dueDate: '2026-12-24',
  account: RECEIVABLE,
  currency: 'VND',
  exchangeRate: '1',
  items: [
    {
      item: 'Cà phê Robusta rang, 1 kg (sample)',
      description: 'Rang mộc, nguyên hạt',
      account: SALES,
      quantity: '12',
      rate: '285000',
      amount: '3420000',
    },
    {
      item: 'Trà ô long, 500 g (sample)',
      account: SALES,
      quantity: '6',
      rate: '190000',
      amount: '1140000',
    },
  ],
  taxes: [{ account: OUTPUT_VAT, rate: '10', amount: '456000' }],
  netTotal: '4560000',
  grandTotal: '5016000',
  baseGrandTotal: '5016000',
  outstandingAmount: '0',
};

/** Its payments and credits (lib/settlements settlementsOf reads it). */
export const VN_INVOICE_PAID: InvoiceSettlementsView & {
  schemaName: 'SalesInvoice';
  name: string;
  dueDate: string;
} = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1388',
  dueDate: '2026-12-24',
  settlements: [
    {
      date: '2026-12-02',
      kind: 'payment',
      schemaName: 'Payment',
      name: 'PAY-1396',
      method: 'Bank',
      amount: '5016000',
    },
  ],
  waitingPayments: [],
  stillOwed: '0',
  owedTies: true,
  daysOverdue: null,
};

/** What it posted. */
export const VN_INVOICE_ENTRIES: SampleEntry[] = [
  {
    date: '2026-11-24',
    account: RECEIVABLE,
    party: VN_PARTIES.customer,
    debit: '5016000',
    credit: '0',
  },
  {
    date: '2026-11-24',
    account: SALES,
    party: null,
    debit: '0',
    credit: '4560000',
  },
  {
    date: '2026-11-24',
    account: OUTPUT_VAT,
    party: null,
    debit: '0',
    credit: '456000',
  },
];

/** Drafted by the agent, approved by the owner, posted. */
export const VN_INVOICE_HISTORY: SampleHistory = {
  history: [
    {
      at: '2026-11-24T02:10:00.000Z',
      event: 'drafted',
      by: PARTIES.agent,
      ref: null,
    },
    {
      at: '2026-11-24T02:10:30.000Z',
      event: 'requested',
      by: PARTIES.agent,
      ref: 'APR-0961',
      effectiveStatus: 'posted',
    },
    {
      at: '2026-11-24T03:05:00.000Z',
      event: 'approved',
      by: VN_PARTIES.owner,
      ref: 'APR-0961',
    },
    {
      at: '2026-11-24T03:05:20.000Z',
      event: 'posted',
      by: PARTIES.agent,
      ref: 'APR-0961',
    },
  ],
  approvals: [
    {
      id: 'APR-0961',
      action: 'submit',
      decision: {
        decision: 'approve',
        approverKind: 'human',
        approverId: VN_PARTIES.owner,
        reason: 'Đã đối chiếu đơn hàng',
        decidedAt: '2026-11-24T03:05:00.000Z',
      } as DocumentApprovalRow['decision'],
    },
  ],
};

/** The payment made that waits (Home's first card, Approvals' oldest). */
export const VN_PAYMENT: SampleSnapshot = {
  schemaName: 'Payment',
  name: 'PAY-1412',
  party: VN_PARTIES.supplier,
  paymentType: 'Pay',
  date: '2026-12-11',
  account: BANK,
  paymentAccount: PAYABLE,
  amount: '35790000',
  currency: 'VND',
  exchangeRate: '1',
  paymentMethod: 'Bank',
  referenceId: 'FT26345 (sample)',
  for: [
    {
      referenceType: 'PurchaseInvoice',
      referenceName: 'PINV-1199',
      amount: '35790000',
    },
  ],
};

export const VN_REQUEST: SampleRequest = {
  id: 'APR-1068',
  requestedBy: PARTIES.agent,
  requestedAt: '2026-12-12T11:32:00.000Z',
  agentReason:
    'The bank line of 2026-12-11 (FT26345) pays Nông trại Đồi Thông (sample) 35,790,000 VND, which is PINV-1199 in full.',
};

/** The same request, approved and posted. */
export const VN_REQUEST_DECIDED: SampleRequest = {
  ...VN_REQUEST,
  decidedBy: VN_PARTIES.owner,
  decidedAt: '2026-12-12T11:40:00.000Z',
  reason: 'Matches the bank statement',
};
export const VN_PAYMENT_HISTORY: SampleHistory = {
  history: [
    {
      at: '2026-12-12T11:32:00.000Z',
      event: 'drafted',
      by: PARTIES.agent,
      ref: null,
    },
    {
      at: '2026-12-12T11:32:00.000Z',
      event: 'requested',
      by: PARTIES.agent,
      ref: 'APR-1068',
      effectiveStatus: 'posted',
    },
    {
      at: '2026-12-12T11:40:00.000Z',
      event: 'approved',
      by: VN_PARTIES.owner,
      ref: 'APR-1068',
    },
    {
      at: '2026-12-12T11:40:30.000Z',
      event: 'posted',
      by: PARTIES.agent,
      ref: 'APR-1068',
    },
  ],
  approvals: [
    {
      id: 'APR-1068',
      action: 'submit',
      decision: {
        decision: 'approve',
        approverKind: 'human',
        approverId: VN_PARTIES.owner,
        reason: 'Matches the bank statement',
        decidedAt: '2026-12-12T11:40:00.000Z',
      } as DocumentApprovalRow['decision'],
    },
  ],
};

/** The long state: names as long as real ones get. */
export const LONG_INVOICE: SampleSnapshot = {
  ...VN_INVOICE,
  party: LONG_PARTY,
  items: [
    {
      ...(VN_INVOICE.items as Record<string, unknown>[])[0],
      item: 'Cà phê Robusta rang mộc nguyên hạt Cầu Đất Lâm Đồng loại đặc biệt, túi van một chiều 1 kg (sample)',
    },
    (VN_INVOICE.items as Record<string, unknown>[])[1],
  ],
};
export const LONG_PAYMENT: SampleSnapshot = {
  ...VN_PAYMENT,
  party: LONG_SUPPLIER,
};
export const LONG_REQUEST: SampleRequest = {
  ...VN_REQUEST,
  agentReason: `The bank line of 2026-12-11 (FT26345) pays ${LONG_SUPPLIER} 35,790,000 VND, which is PINV-1199 in full. The supplier’s name on the bank line is cut at 70 characters, so I matched it by the invoice number in the transfer’s description.`,
};
