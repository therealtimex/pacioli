/**
 * Issue 192: a return that gives back more than was paid can't post
 * (models/baseModels/Invoice/returnLimit.ts, which the save and the submit
 * ask). A draft made before that check still has the figures, so no approval
 * is requested for one, and one already waiting can only be rejected.
 * Issue 213: nor can a draft saved with a positive quantity, whatever it
 * gives back.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  returnOverLimit,
  returnOverLimitWords,
} from 'models/baseModels/Invoice/returnLimit';
import {
  movedLinesRefusal,
  waitsForLines,
} from 'models/baseModels/Invoice/returnOfMoved';
import type { Money } from 'pesa';
import { AgentToolError } from './errors';
import { moneyToString } from './money';
import { notPostable } from './outflowsPostable';
import type { PointsReturn } from './redeemedReturn';

/** Whether a return that can't post is one of issue 213's. */
export const savedPositive = (doc: Doc) =>
  !!(doc as Partial<Invoice>).hasPositiveReturnLine?.();

/** The core's words for a return over what was paid, or null. */
export async function overReturnRefusal(doc: Doc): Promise<string | null> {
  if (!doc.isReturn || !doc.returnAgainst || !('getReturnTakes' in doc)) {
    return null;
  }
  const limit = await returnOverLimit(doc as Invoice);
  return limit && returnOverLimitWords(doc as Invoice, limit);
}

/** That, or issue 384's: its invoice's lines aren't what was charged. */
export async function returnRefusal(doc: Doc): Promise<string | null> {
  if (!doc.isReturn || !doc.returnAgainst || !('getReturnTakes' in doc))
    return null;
  return (
    (await movedLinesRefusal(doc as Invoice)) ?? (await overReturnRefusal(doc))
  );
}

/**
 * A till's return over the limit, worked out now: what it paid back, and what
 * of it was too much. Null for a right one, also where it only waits for its
 * sale's lines (issue 384).
 */
export async function overReturnOf(
  doc: Doc,
  paidBack: Money
): Promise<PointsReturn | null> {
  if (!(await overReturnRefusal(doc))) return null;
  if (await waitsForLines(doc as Invoice)) return null;
  const limit = (await returnOverLimit(doc as Invoice))!;
  // Where the sale still owed money, the return took that off first: less was
  // paid back than it gives, and a right one would have paid back less still.
  // One saved with a positive quantity (issue 213) can have given too little.
  const less = limit.gives.lt(limit.most);
  const over = less ? doc.fyo.pesa(0) : limit.gives.sub(limit.most);
  return {
    invoice: doc.name as string,
    returnAgainst: doc.returnAgainst as string,
    paidBack: moneyToString(paidBack),
    tooMuch: moneyToString(over.lt(paidBack) ? over : paidBack),
    overSale: true,
    ...(limit.over === 'sign' ? { positive: true as const } : {}),
  };
}

const refusal = (doc: Doc, field: string, message: string) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason: 'RETURN_OVER_SALE',
    schemaName: doc.schemaName,
    name: doc.name as string,
  });

/** One approval's request. */
export async function assertNotOverReturn(
  doc: Doc,
  field: string
): Promise<void> {
  const words = await returnRefusal(doc);
  if (words) {
    throw refusal(
      doc,
      field,
      `${field}: ${notPostable(doc, words)} No approval was requested.`
    );
  }
}

/** The decision to approve `what` ("Approval APR-…", "Approval batch APB-…"). */
export async function assertOverReturnNotApproved(
  doc: Doc,
  what: string,
  batch: boolean
): Promise<void> {
  const words = await returnRefusal(doc);
  if (words) {
    throw refusal(
      doc,
      'id',
      `${what} can't be approved: ${notPostable(
        doc,
        words
      )} Nothing was approved; ${
        (await waitsForLines(doc as Invoice))
          ? `once the line is back, approve ${batch ? 'the batch' : 'it'}`
          : `reject ${batch ? 'the batch' : 'it'}`
      }.`
    );
  }
}

/**
 * Issue 222: a till return of an approved session, paid back at the figure it
 * was saved at, that works out at another one now: recorded as a part return
 * while an earlier return of the same sale in the session wasn't posted yet,
 * before the till counted those (Invoice.pendingTillReturnsBefore). Posted
 * after it, it is the last and takes what is left, so it can't post as
 * approved, and the session would never end. Null for anything else: an open
 * session's such draft is refused at the close (DRAFT_TOTAL_CHANGED), where
 * it is discarded and recorded again in the same session.
 */
export async function staleReturnOf(
  doc: Doc,
  paidBack: Money,
  sessionStatus: string
): Promise<PointsReturn | null> {
  if (
    sessionStatus !== 'approved' ||
    !doc.isReturn ||
    !doc.returnAgainst ||
    !doc.tillSession ||
    doc.submitted
  )
    return null;
  const saved = (doc.grandTotal as Money | undefined) ?? doc.fyo.pesa(0);
  if (!paidBack.eq(saved.abs())) return null;
  // A copy of its own: the stored figures stay on `doc` for the other checks.
  const fresh = await doc.fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    doc.name as string,
    { skipDocumentCache: true }
  );
  await fresh.runFormulas();
  const now = ((fresh.grandTotal as Money | undefined) ?? saved).abs();
  if (now.eq(saved.abs())) return null;
  const over = paidBack.sub(now);
  return {
    invoice: doc.name as string,
    returnAgainst: doc.returnAgainst as string,
    paidBack: moneyToString(paidBack),
    tooMuch: moneyToString(over.isPositive() ? over : doc.fyo.pesa(0)),
    overSale: true,
    stale: { now: moneyToString(now) },
  };
}
