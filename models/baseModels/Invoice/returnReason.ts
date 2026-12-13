/**
 * Pacioli (task rsn): a credit or debit note's reason.
 *
 * IRAS (Singapore GST guide 5.5.2) asks a credit note to state the reason
 * for the credit, and Vietnam's adjustment invoices (Circular 91/2026)
 * state theirs. So a new return (a SalesInvoice or PurchaseInvoice with
 * `returnAgainst`) is refused without one when it is first saved.
 *
 * A return stored before the field existed has none and stays valid: it
 * opens, saves, submits, prints, cancels and reports as before (the check
 * runs only before the first insert; nothing is backfilled).
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';

export const RETURN_REASON_REQUIRED =
  'A credit or debit note needs a reason: say why it is given. It prints on the note.';

/** The reason as stored: trimmed, or null when blank. */
export function returnReasonOf(doc: Doc): string | null {
  const v = doc.get('returnReason');
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length ? trimmed : null;
}

export class ReturnReasonError extends ValidationError {
  field = 'returnReason';
  constructor() {
    super(RETURN_REASON_REQUIRED);
    this.name = 'ValidationError';
  }
}

/** Refuse a new return without a reason; stored returns are left alone. */
export function validateReturnReason(doc: Doc): void {
  if (!doc.get('returnAgainst') || !doc.notInserted) return;
  if (!returnReasonOf(doc)) throw new ReturnReasonError();
}
