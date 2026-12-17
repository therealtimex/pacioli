/**
 * Issue 192: a return that gives back more than was paid can't post
 * (models/baseModels/Invoice/returnLimit.ts, which the save and the submit
 * ask). A draft made before that check still has the figures, so no approval
 * is requested for one, and one already waiting can only be rejected.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  returnOverLimit,
  returnOverLimitWords,
} from 'models/baseModels/Invoice/returnLimit';
import type { Money } from 'pesa';
import { AgentToolError } from './errors';
import { moneyToString } from './money';
import { notPostable } from './outflowsPostable';
import type { PointsReturn } from './redeemedReturn';

/** The core's words for a return over what was paid, or null. */
export async function overReturnRefusal(doc: Doc): Promise<string | null> {
  if (!doc.isReturn || !doc.returnAgainst || !('getReturnTakes' in doc)) {
    return null;
  }
  const limit = await returnOverLimit(doc as Invoice);
  return limit && returnOverLimitWords(doc as Invoice, limit);
}

/**
 * A till's return over the limit, worked out now: what it paid back, and what
 * of it was too much. Null for a right one.
 */
export async function overReturnOf(
  doc: Doc,
  paidBack: Money
): Promise<PointsReturn | null> {
  if (!(await overReturnRefusal(doc))) return null;
  const limit = (await returnOverLimit(doc as Invoice))!;
  // Where the sale still owed money, the return took that off first: less was
  // paid back than it gives, and a right one would have paid back less still.
  const over = limit.gives.sub(limit.most);
  return {
    invoice: doc.name as string,
    returnAgainst: doc.returnAgainst as string,
    paidBack: moneyToString(paidBack),
    tooMuch: moneyToString(over.lt(paidBack) ? over : paidBack),
    overSale: true,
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
  const words = await overReturnRefusal(doc);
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
  const words = await overReturnRefusal(doc);
  if (words) {
    throw refusal(
      doc,
      'id',
      `${what} can't be approved: ${notPostable(
        doc,
        words
      )} Nothing was approved; reject ${batch ? 'the batch' : 'it'}.`
    );
  }
}
