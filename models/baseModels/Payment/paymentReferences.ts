/**
 * Pacioli (Spike 06 core-task r2, the verifier's P1): a payment's `for` rows
 * are re-checked at submit against each invoice's live (stored) outstanding,
 * the same rule as a journal-entry line against an invoice
 * (models/baseModels/JournalEntry/journalReference.ts).
 *
 * Upstream checks a payment's references at save only, so a payment drafted
 * on an unpaid invoice could still post after the invoice was settled by
 * another payment or a journal entry, leaving the invoice negative. Drafts
 * can wait days between approval and `submit_batch`.
 *
 * At submit, for each invoice the payment's rows reference (summed per
 * invoice):
 * - `PAYMENT_REFERENCE_NOT_POSTED`: the invoice is no longer submitted, or is
 *   cancelled (nothing is outstanding on it);
 * - `PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING`: the rows add up to more than its
 *   outstanding (for a return, more than what is owed back);
 * - `PAYMENT_REFERENCE_PARTIAL`: partial payments are off, the payment has no
 *   write-off, and the rows add up to less than the outstanding (the save
 *   rule in Payment.beforeSync, which also exempts a write-off).
 *
 * It runs in validate during submit's own sync (the payment is `submitted`
 * in memory but stored as a draft), which is before the posting gate
 * (models/posting/gate.ts): a refused submit leaves a draft and does not use
 * its approval. A payment stored as submitted (cancel, later re-syncs) is not
 * re-checked.
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Money } from 'pesa';
import { tillBatchSettles } from 'models/inventory/Point of Sale/tillSessionCore';
import {
  ExceedsOutstanding,
  outstandingKey,
  PendingOutstanding,
} from './pendingOutstanding';

export class PaymentReferenceError extends ValidationError {
  code: string;
  exceeds?: ExceedsOutstanding;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'PaymentReferenceError';
  }
}

/** True when the document's stored row is submitted. */
export async function isStoredAsSubmitted(doc: Doc): Promise<boolean> {
  if (!doc.name || !(await doc.fyo.db.exists(doc.schemaName, doc.name))) {
    return false;
  }

  const [row] = (await doc.fyo.db.getAllRaw(doc.schemaName, {
    fields: ['submitted'],
    filters: { name: doc.name },
  })) as { submitted?: unknown }[];
  return !!row?.submitted;
}

type RawInvoice = {
  returnAgainst?: string;
  submitted?: unknown;
  cancelled?: unknown;
  outstandingAmount?: string | number;
};

export async function assertReferencesWithinOutstanding(
  payment: Doc,
  before?: PendingOutstanding
) {
  const fyo = payment.fyo;
  const totals = new Map<
    string,
    { schemaName: string; name: string; amount: Money }
  >();
  for (const row of (payment.for ?? []) as Doc[]) {
    const schemaName = row.referenceType as string | undefined;
    const name = row.referenceName as string | undefined;
    if (!schemaName || !name) {
      continue;
    }

    const key = `${schemaName}:${name}`;
    const amount = ((row.amount as Money | undefined) ?? fyo.pesa(0)).abs();
    const prev = totals.get(key);
    totals.set(key, {
      schemaName,
      name,
      amount: prev ? prev.amount.add(amount) : amount,
    });
  }

  const partial = !!fyo.singles.AccountingSettings?.enablePartialPayment;
  const writeoff = (payment.writeoff as Money | undefined) ?? fyo.pesa(0);
  const label = payment.name ?? 'Payment';
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  // As agents read amounts, not in the notation of the company's country.
  const plain = (m: Money) => `${String(m.float)} ${currency}`.trim();
  for (const ref of totals.values()) {
    const [invoice] = (await fyo.db.getAllRaw(ref.schemaName, {
      fields: ['returnAgainst', 'submitted', 'cancelled', 'outstandingAmount'],
      filters: { name: ref.name },
    })) as RawInvoice[];

    const pending = before?.get(outstandingKey(ref.schemaName, ref.name));
    if (pending === null) continue;
    if ((!invoice?.submitted && !pending) || invoice?.cancelled) {
      throw new PaymentReferenceError(
        'PAYMENT_REFERENCE_NOT_POSTED',
        `${label}: ${ref.name} is ${
          !invoice
            ? 'missing'
            : invoice.cancelled
            ? 'cancelled'
            : 'not submitted'
        }, so nothing is outstanding on it. The payment was not posted.`
      );
    }

    // A return's outstanding is <= 0 (owed back to the party).
    const stored = pending ?? fyo.pesa(invoice.outstandingAmount ?? 0);
    const outstanding = invoice.returnAgainst ? stored.neg() : stored;
    const amount = fyo.format(ref.amount, 'Currency');
    const open = outstanding.isNegative() ? fyo.pesa(0) : outstanding;
    const left = fyo.format(open, 'Currency');
    if (ref.amount.gt(outstanding)) {
      const error = new PaymentReferenceError(
        'PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING',
        `${label}: its rows against ${ref.name} come to ${plain(
          ref.amount
        )}, more than its outstanding ${plain(open)} now. Something else ` +
          `settled it since the payment was drafted, or an update put right ` +
          `what is open on it. The payment was not posted; re-draft it for ` +
          `what is left.`
      );
      error.exceeds = {
        invoice: ref.name,
        amount,
        owes: left,
        nothingLeft: !outstanding.isPositive(),
        currency,
        takes: ref.amount.store,
        left: open.store,
      };
      throw error;
    }

    if (
      !partial &&
      writeoff.isZero() &&
      ref.amount.lt(outstanding) &&
      // Pacioli (#21, lead r12 item 1): split tender at a till, settled
      // together by its session's current batch.
      !(
        payment.tillSession &&
        (await tillBatchSettles(fyo, {
          payment: String(payment.name),
          session: String(payment.tillSession),
          invoiceType: ref.schemaName,
          invoice: ref.name,
          amount: ref.amount,
          outstanding,
        }))
      )
    ) {
      throw new PaymentReferenceError(
        'PAYMENT_REFERENCE_PARTIAL',
        `${label}: its rows against ${ref.name} come to ${plain(
          ref.amount
        )}, less ` +
          `than its outstanding ${plain(
            open
          )}, and partial payments are off. The ` +
          `payment was not posted.`
      );
    }
  }
}
