/**
 * Task lp1 (follow-ups 28 and 29): a payment, or a journal line against an
 * invoice, that would take more than the invoice still owes can't post. The
 * request and the decision say so too, so no approval is spent on it.
 *
 * It asks posting's own checks (assertReferencesWithinOutstanding,
 * validateJournalReferences) and refuses only what can't come right by
 * itself: more than is owed, or a cancelled invoice. An invoice still a
 * draft may post first, and a part payment may fit once a credit note has
 * posted, so those are left to posting. Posting keeps its check: an invoice
 * can be settled between the approval and posting.
 *
 * In a batch each document is judged after the ones before it, as posting
 * reaches it (`Settled`). A till session's documents are judged together by
 * its own batch (tillPaymentProblems), so not here.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  JournalReferenceError,
  journalReferences,
  validateJournalReferences,
} from 'models/baseModels/JournalEntry/journalReference';
import {
  assertReferencesWithinOutstanding,
  PaymentReferenceError,
} from 'models/baseModels/Payment/paymentReferences';
import {
  outstandingKey,
  PendingOutstanding,
} from 'models/baseModels/Payment/pendingOutstanding';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { AgentToolError } from './errors';

export type SettledRefusal = {
  invoice: string;
  /** What the document takes, and what the invoice owes when it posts. */
  amount: string;
  owes: string;
  nothingLeft: boolean;
  /** The document holds more than this: only the invoice's part is wrong. */
  part: boolean;
  words: string;
  /** The same for a page to word (ui/src/lib/settledSince.ts). */
  cancelled?: true;
  afterOthers?: true;
  currency?: string;
  takes?: string;
  left?: string;
  /** Issue 317: `invoice` is a credit or debit note. */
  isReturn?: true;
  /** Issue 317: `invoice` is the refund a tie names. */
  refund?: true;
};

const INVOICES: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

/** The invoices `doc` settles. */
function settledBy(doc: Doc): { schemaName: string; name: string }[] {
  if (doc.schemaName === ModelNameEnum.JournalEntry)
    return journalReferences(doc);
  if (doc.schemaName !== ModelNameEnum.Payment) return [];
  return ((doc.for ?? []) as Doc[])
    .filter((r) => r.referenceType && r.referenceName)
    .map((r) => ({
      schemaName: String(r.referenceType),
      name: String(r.referenceName),
    }));
}

/** Whether `doc` settles other invoices too, or is an entry with other lines. */
const holdsMore = (doc: Doc, refs: { schemaName: string; name: string }[]) =>
  new Set(refs.map((r) => outstandingKey(r.schemaName, r.name))).size > 1 ||
  (doc.schemaName === ModelNameEnum.JournalEntry &&
    ((doc.accounts ?? []) as Doc[]).length > 2);

async function cancelledAmong(
  fyo: Fyo,
  refs: { schemaName: string; name: string }[]
): Promise<string | null> {
  for (const { schemaName, name } of refs)
    if (
      INVOICES.includes(schemaName) &&
      (await fyo.getValue(schemaName, name, 'cancelled'))
    )
      return name;
  return null;
}

const isNote = async (fyo: Fyo, r: { schemaName: string; name: string }) =>
  INVOICES.includes(r.schemaName) &&
  !!(await fyo.getValue(r.schemaName, r.name, 'returnAgainst'));

/** Issue 317: the refund a tie names, when it was cancelled. */
async function cancelledRefund(fyo: Fyo, doc: Doc): Promise<string | null> {
  for (const link of (doc.links ?? []) as Doc[])
    if (
      link.linkedType &&
      link.linkedName &&
      (await fyo.getValue(
        String(link.linkedType),
        String(link.linkedName),
        'cancelled'
      ))
    )
      return String(link.linkedName);
  return null;
}

/** What is left of `what`, in a sentence that began with it. */
function leftWords(r: {
  nothingLeft: boolean;
  owes: string;
  isReturn?: boolean;
  refund?: boolean;
  oldPayments?: string[];
}): string {
  if (r.oldPayments)
    return (
      'which owes nothing more, with what Frappe Books recorded on it ' +
      `(${r.oldPayments.join(', ')})`
    );
  if (r.refund)
    return r.nothingLeft
      ? 'of which nothing is left to tie'
      : `of which only ${r.owes} isn't tied yet`;
  if (r.isReturn)
    return r.nothingLeft
      ? 'which has nothing left to refund'
      : `which has only ${r.owes} left to refund`;
  return r.nothingLeft
    ? 'which owes nothing more'
    : `which owes only ${r.owes}`;
}

/** Why posting `doc` now, after `before`, would be refused for its invoice. */
export async function settledRefusal(
  fyo: Fyo,
  doc: Doc,
  before: PendingOutstanding = new Map()
): Promise<SettledRefusal | null> {
  if (doc.tillSession || doc.submitted || doc.cancelled) return null;
  const refs = settledBy(doc);
  if (!refs.length) return null;
  const label = `${doc.schemaName} ${String(doc.name)}`;
  // An entry on a note is all of it: a tie, or the refund itself (issue 317).
  const onNote = await isNote(fyo, refs[0]);
  const part = onNote
    ? new Set(refs.map((r) => outstandingKey(r.schemaName, r.name))).size > 1
    : holdsMore(doc, refs);
  try {
    if (doc.schemaName === ModelNameEnum.Payment)
      await assertReferencesWithinOutstanding(doc, before);
    else await validateJournalReferences(doc, before);
    return null;
  } catch (err) {
    if (
      !(err instanceof PaymentReferenceError) &&
      !(err instanceof JournalReferenceError)
    )
      throw err;
    if (err.exceeds) {
      const { invoice, amount, refund } = err.exceeds;
      const ref = refs.find((r) => r.name === invoice);
      const isReturn = !refund && !!ref && (await isNote(fyo, ref));
      const verb = refund ? 'ties' : isReturn ? 'refunds' : 'settles';
      const inBatch = refs.some(
        (r) =>
          r.name === invoice && before.has(outstandingKey(r.schemaName, r.name))
      );
      return {
        ...err.exceeds,
        part,
        ...(inBatch ? { afterOthers: true as const } : {}),
        ...(isReturn ? { isReturn: true as const } : {}),
        words: `${label} ${verb} ${amount} of ${invoice}, ${leftWords({
          ...err.exceeds,
          isReturn,
        })}${inBatch ? ' after the documents before it in this batch' : ''}.`,
      };
    }
    if (!err.code.endsWith('_NOT_POSTED')) return null;
    const refund =
      err.code === 'JOURNAL_REFUND_NOT_POSTED'
        ? await cancelledRefund(fyo, doc)
        : null;
    const invoice = refund ?? (await cancelledAmong(fyo, refs));
    if (!invoice) return null;
    const owes = fyo.format(fyo.pesa(0), 'Currency');
    return {
      invoice,
      amount: '',
      owes,
      nothingLeft: true,
      cancelled: true,
      part: refund ? false : part,
      ...(refund ? { refund: true as const } : {}),
      words: `${label} ${
        refund ? 'ties' : 'settles'
      } ${invoice}, which was cancelled.`,
    };
  }
}

/** Count `doc` as posted in `before`, as its submit moves what is owed. */
export async function countSettled(
  fyo: Fyo,
  doc: Doc,
  before: PendingOutstanding
): Promise<void> {
  if (doc.tillSession || doc.submitted || doc.cancelled) return;
  const now = async (schemaName: string, name: string) => {
    const key = outstandingKey(schemaName, name);
    if (before.has(key)) return before.get(key)!;
    const [row] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['submitted', 'cancelled', 'outstandingAmount'],
      filters: { name },
    })) as Record<string, unknown>[];
    return row?.submitted && !row.cancelled
      ? fyo.pesa((row.outstandingAmount as string) ?? 0)
      : undefined;
  };
  const set = (schemaName: string, name: string, owes: Money | null) =>
    before.set(outstandingKey(schemaName, name), owes);

  if (INVOICES.includes(doc.schemaName)) {
    const inv = doc as Invoice;
    const total = (inv.baseGrandTotal ?? fyo.pesa(0)).abs();
    // What posting makes of these isn't worked out here: not judged.
    const unknown = !!inv.makeAutoPayment || !!inv.redeemLoyaltyPoints;
    if (!inv.returnAgainst)
      return void set(doc.schemaName, doc.name!, unknown ? null : total);
    // As Invoice._applyReturnToOriginal.
    const owed = await now(doc.schemaName, inv.returnAgainst);
    if (unknown || !owed) {
      set(doc.schemaName, doc.name!, null);
      set(doc.schemaName, inv.returnAgainst, null);
      return;
    }
    const applied = !owed.isPositive()
      ? fyo.pesa(0)
      : owed.lt(total)
      ? owed
      : total;
    set(doc.schemaName, inv.returnAgainst, owed.sub(applied));
    set(doc.schemaName, doc.name!, total.sub(applied).neg());
    return;
  }

  if (doc.schemaName === ModelNameEnum.Payment) {
    // As Payment.updateReferenceDocOutstanding.
    for (const row of (doc.for ?? []) as Doc[]) {
      if (!row.referenceType || !row.referenceName) continue;
      const [schemaName, name] = [
        String(row.referenceType),
        String(row.referenceName),
      ];
      const owed = await now(schemaName, name);
      if (!owed) continue;
      const amount = (row.amount as Money | undefined) ?? fyo.pesa(0);
      set(
        schemaName,
        name,
        (await fyo.getValue(schemaName, name, 'returnAgainst'))
          ? owed.abs().sub(amount.abs()).neg()
          : owed.sub(amount)
      );
    }
    return;
  }

  if (doc.schemaName === ModelNameEnum.JournalEntry)
    // As updateReferencedInvoices.
    for (const ref of journalReferences(doc)) {
      const owed = await now(ref.schemaName, ref.name);
      if (owed) set(ref.schemaName, ref.name, owed.sub(ref.amount));
    }
}

const details = (doc: Doc, r: SettledRefusal, field: string) => ({
  field,
  reason: 'SETTLED_SINCE',
  schemaName: doc.schemaName,
  name: doc.name as string,
  invoice: r.invoice,
  owes: r.owes,
});

/** How to draft it again; null when nothing of it is left to draft. */
const again = (r: SettledRefusal) =>
  r.part
    ? r.nothingLeft
      ? `without ${r.invoice}`
      : `with ${r.owes} or less for ${r.invoice}`
    : r.nothingLeft
    ? null
    : `for ${r.owes} or less`;

const nextStep = (r: SettledRefusal) => {
  const how = again(r);
  return how ? `draft it again ${how}` : 'discard the draft (discard_draft)';
};

/** One approval's request. */
export async function assertSettlesWhatIsOwed(
  fyo: Fyo,
  doc: Doc,
  field: string
): Promise<void> {
  const r = await settledRefusal(fyo, doc);
  if (!r) return;
  const next = nextStep(r);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${r.words} Posting would refuse it, so no approval was requested: ${next}.`,
    details(doc, r, field)
  );
}

/** A batch's request: the words for one of its documents. */
export const settledIssue = (r: SettledRefusal) =>
  `${r.words} Posting would refuse it: ${nextStep(r)}`;

/**
 * The decision to approve `what` ("Approval APR-…", "Approval batch APB-…").
 * Not APPROVAL_STALE: the page words that one itself, as "the draft changed",
 * and the approver has to read which invoice was settled.
 */
export function settledAtDecision(
  doc: Doc,
  r: SettledRefusal,
  what: string,
  /** A batch's documents; null for one approval. */
  documents: number | null
): AgentToolError {
  const how = again(r);
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} can't be approved: ${r.words} Nothing was approved. Reject ${
      documents ? 'the batch' : 'it'
    }; then ${String(doc.name)} is ${
      how ? `drafted again ${how}` : 'discarded'
    }${(documents ?? 0) > 1 ? ', and the rest is asked for again' : ''}.`,
    {
      ...details(doc, r, 'id'),
      at: documents ? 'batch' : 'single',
      ...(documents ? { documents } : {}),
      ...(doc.paymentType ? { paymentType: doc.paymentType as string } : {}),
      part: r.part,
      nothingLeft: r.nothingLeft,
      ...(r.cancelled ? { cancelled: true } : {}),
      ...(r.afterOthers ? { afterOthers: true } : {}),
      ...(r.isReturn ? { isReturn: true } : {}),
      ...(r.refund ? { refund: true } : {}),
      ...(r.takes
        ? { currency: r.currency, takes: r.takes, left: r.left }
        : {}),
    }
  );
}
