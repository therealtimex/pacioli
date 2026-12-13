/**
 * G3 S10b: an approval request's parts, as the approval page reads them
 * from GET /api/approvals/:id (lib/view.ts Approval, Decision, Lapse):
 * the decision, the posting it signed, a lapse and its refused submits.
 * The Vietnamese payment is the same request as the Document Screen's
 * (APR-1068, PAY-1412); the US invoice is the sample company's. Synthetic
 * only.
 */
import type {
  Approval,
  Decision,
  Lapse,
  PostingLine,
  SubmitRefusal,
} from '../../src/lib/view';
import { PARTIES, VN_PARTIES } from './company';

const BANK = '1121 · Bank account (sample)';
const PAYABLE = '331 · Payable to suppliers';

/** An approval request with every field the page reads; `o` sets the rest. */
export function approval(o: Partial<Approval> = {}): Approval {
  return {
    id: 'APR-1068',
    schemaName: 'Payment',
    name: 'PAY-1412',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'sample',
    currentContentHash: 'sample',
    documentStatus: 'Draft',
    requestedBy: PARTIES.agent,
    requestReason:
      'The bank line of 2026-12-11 (FT26345) pays Nông trại Đồi Thông (sample) 35,790,000 VND, which is PINV-1199 in full.',
    requestedAt: '2026-12-12T11:32:00.000Z',
    decision: null,
    posted: null,
    snapshot: {},
    imbalance: null,
    ...o,
  };
}

/** What the payment posts, as the core signs it: per account and party. */
export const VN_POSTING: PostingLine[] = [
  {
    account: PAYABLE,
    party: VN_PARTIES.supplier,
    debit: '35790000',
    credit: '0',
  },
  { account: BANK, party: VN_PARTIES.supplier, debit: '0', credit: '35790000' },
];

/** A US sales invoice's posting: receivable, sales and sales tax. */
export const US_POSTING: PostingLine[] = [
  {
    account: '1200 · Accounts receivable',
    party: PARTIES.customer,
    debit: '1080.00',
    credit: '0',
  },
  {
    account: '4000 · Sales',
    party: null,
    debit: '0',
    credit: '1000.00',
    costCenter: 'Downtown store (sample)',
    project: 'Holiday catering (sample)',
  },
  {
    account: '2200 · Sales tax payable',
    party: null,
    debit: '0',
    credit: '80.00',
  },
];

/** The owner approved it with the company's approver key. */
export const APPROVED: Decision = {
  decision: 'approve',
  approverId: VN_PARTIES.owner,
  approverKind: 'human',
  reason: 'Matches the bank statement',
  decidedAt: '2026-12-12T11:40:00.000Z',
  signatureValid: true,
  signatureCheck: 'valid',
  approverCredential: 'owner',
  approverCredentialName: null,
};

/** The owner rejected it. */
export const REJECTED: Decision = {
  ...APPROVED,
  decision: 'reject',
  reason:
    'The supplier’s bank account on the statement isn’t the one on file. Ask them first.',
};

/** A Delegate approved it under a written policy. */
export const DELEGATE: Decision = {
  ...APPROVED,
  approverId: 'delegate:spend-policy-v1',
  approverKind: 'delegate',
  reason:
    'On the authority of Nguyễn Văn An (sample owner): a supplier payment under 50,000,000 VND that pays one posted invoice in full.',
  approverCredential: undefined,
};

/** A named approver whose sign-in was revoked after deciding. */
export const NAMED_REVOKED: Decision = {
  ...APPROVED,
  approverId: 'Trần Thị Bích (sample approver)',
  approverCredential: 'APC-0002',
  approverCredentialName: 'Trần Thị Bích (sample approver)',
  credentialRevokedAt: '2026-12-12T14:05:00.000Z',
};

/** The draft was discarded after a submit under the approval was refused. */
export const LAPSE: Lapse = {
  at: '2026-12-12T13:10:00.000Z',
  code: 'PERIOD_LOCKED',
  discarded: { schemaName: 'Payment', name: 'PAY-1412' },
  by: PARTIES.agent,
};

/** The refused submits the lapse followed: one known code, one not. */
export const REFUSALS: SubmitRefusal[] = [
  {
    at: '2026-12-12T12:58:00.000Z',
    schemaName: 'Payment',
    name: 'PAY-1412',
    code: 'PERIOD_LOCKED',
    message: 'The books are closed to 2026-11-30; 2026-11-28 is before that.',
  },
  {
    at: '2026-12-12T13:02:00.000Z',
    schemaName: 'Payment',
    name: 'PAY-1412',
    code: 'BANK_LINE_TAKEN',
    message: 'The bank line FT26345 is already matched to PAY-1409.',
  },
];

/** A named approver's sign-in revoked before the approval posted. */
export const LAPSE_REVOKED: Lapse = {
  at: '2026-12-12T14:05:00.000Z',
  code: 'APPROVER_REVOKED',
  discarded: { schemaName: 'Payment', name: 'PAY-1412' },
  by: null,
  message:
    'APC-0002 (Trần Thị Bích (sample approver)) was revoked by Nguyễn Văn An (sample owner): no longer works here.',
};
