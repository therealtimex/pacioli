/**
 * Task lp1 (Refs #179): a return of a sale that redeemed loyalty points can't
 * post (Invoice.redeemedReturnRefusal, which the submit asks too), and its
 * draft's figures are wrong. So no approval is requested for one, and one
 * already waiting can only be rejected.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { AgentToolError } from './errors';
import { moneyToString } from './money';
import { notPostable } from './outflowsPostable';

/** The core's words for why `doc` can't post, or null. */
export function redeemedReturnRefusal(doc: Doc): string | null {
  return (doc as Partial<Invoice>).redeemedReturnRefusal?.() ?? null;
}

const refusal = (doc: Doc, field: string, message: string) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason: 'REDEEMED_RETURN',
    schemaName: doc.schemaName,
    name: doc.name as string,
  });

/** One approval's request. */
export function assertNotRedeemedReturn(doc: Doc, field: string): void {
  const words = redeemedReturnRefusal(doc);
  if (words)
    throw refusal(
      doc,
      field,
      `${field}: ${notPostable(doc, words)} No approval was requested.`
    );
}

/** The decision to approve `what` ("Approval APR-…", "Approval batch APB-…"). */
export function assertRedeemedReturnNotApproved(
  doc: Doc,
  what: string,
  batch: boolean
): void {
  const words = redeemedReturnRefusal(doc);
  if (words)
    throw refusal(
      doc,
      'id',
      `${what} can't be approved: ${notPostable(
        doc,
        words
      )} Nothing was approved; reject ${batch ? 'the batch' : 'it'}.`
    );
}

/** A till's return of a points sale: what it paid back, and what of it was too much. */
export type PointsReturn = {
  invoice: string;
  returnAgainst: string;
  paidBack: string;
  tooMuch: string;
};

/**
 * Too much = paid back less the returned goods' share, by value, of what the
 * customer paid for the sale (its total, after the points). Said to the owner,
 * never posted: how such a return should split money and points is for the
 * plan that supports them.
 */
export async function pointsReturnOf(
  fyo: Fyo,
  doc: Doc,
  paidBack: Money
): Promise<PointsReturn | null> {
  if (!redeemedReturnRefusal(doc) || !doc.returnAgainst) return null;
  const sale = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    doc.returnAgainst as string
  )) as Invoice;
  const sold = sale.netTotal?.float ?? 0;
  const share = sold
    ? Math.min(1, Math.abs((doc as Invoice).netTotal?.float ?? 0) / sold)
    : 1;
  const due = (sale.grandTotal ?? fyo.pesa(0)).mul(share);
  const over = paidBack.sub(due);
  return {
    invoice: doc.name as string,
    returnAgainst: sale.name as string,
    paidBack: moneyToString(paidBack),
    tooMuch: moneyToString(over.isPositive() ? over : fyo.pesa(0)),
  };
}

/**
 * The returns of points sales discarded from a till session, from its
 * records. `stillCounted`: the batch whose figures are shown (`items`) was
 * asked for before the discard, so they still count the return.
 */
export async function discardedPointsReturns(
  fyo: Fyo,
  session: string,
  items: { name: string }[]
): Promise<(PointsReturn & { stillCounted?: true })[]> {
  const records = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['note'],
    filters: {
      targetType: ModelNameEnum.TillSession,
      targetName: session,
      kind: 'TillSaleDiscarded',
    },
    orderBy: 'created',
    order: 'asc',
  })) as { note?: unknown }[];
  return records.flatMap((r) => {
    try {
      const note = JSON.parse(String(r.note ?? '{}')) as {
        pointsReturn?: PointsReturn;
      };
      const gone = note.pointsReturn;
      if (!gone) return [];
      return items.some((i) => i.name === gone.invoice)
        ? [{ ...gone, stillCounted: true as const }]
        : [gone];
    } catch {
      return [];
    }
  });
}
