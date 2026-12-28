/**
 * Task lp1: what invoices will owe once the documents before this one in a
 * batch have posted, for the checks a posting makes against an invoice's
 * outstanding (paymentReferences.ts, journalReference.ts) to be asked before
 * posting. Posting itself passes none and reads the stored figures.
 *
 * Per invoice: what it will owe (a return's is <= 0, as stored); null where
 * that isn't known, so it isn't judged. An invoice named here counts as
 * posted.
 */
import type { Money } from 'pesa';

export type PendingOutstanding = Map<string, Money | null>;

export const outstandingKey = (schemaName: string, name: string) =>
  `${schemaName}:${name}`;

/** What a settlement takes, and what the invoice owes, as shown. */
export type ExceedsOutstanding = {
  invoice: string;
  amount: string;
  owes: string;
  nothingLeft: boolean;
  /** The same two as plain decimals, for a page to write its own way. */
  currency: string;
  takes: string;
  left: string;
  /** Issue 432: Frappe Books recorded these on a foreign invoice. */
  oldPayments?: string[];
  /** Issue 317: `invoice` is the refund a tie names, not an invoice. */
  refund?: true;
};
