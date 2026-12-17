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

/**
 * A till's return that can't post: what it paid back, and what of it was too
 * much. Of a points sale, or (`overSale`, issue 192) one that gave back more
 * than was paid (overReturn.ts).
 */
export type PointsReturn = {
  invoice: string;
  returnAgainst: string;
  paidBack: string;
  tooMuch: string;
  overSale?: true;
  /** What of it was paid from the drawer: the count is short by it. */
  inCash?: string;
  /** What of it wasn't, by payment method. */
  outsideDrawer?: { method: string; amount: string }[];
};

/**
 * Money a till paid back outside the drawer for a return that was then
 * discarded: it left the bank, the cash count can't show it, and the books
 * don't hold it. It has to be recorded (lead, 12-16).
 */
export type OutsideBooks = {
  invoice: string;
  returnAgainst: string;
  method: string;
  amount: string;
  /** Issue 192: what of it was too much. The return is made again for the rest. */
  tooMuch?: string;
  /** Issue 192: from the drawer. Only of a return that gave back too much. */
  cash?: true;
};

/** The session's, from its discards' records, whatever its status. */
export async function outsideBooksOf(
  fyo: Fyo,
  session: string
): Promise<OutsideBooks[]> {
  return (await discardedPointsReturns(fyo, session, [])).flatMap((r) =>
    outsideBooks(r)
  );
}

/**
 * A return that gave back too much is made again, so its cash is said too
 * (Product/UX, 12-17): the shortage alone doesn't tell anyone to do it, nor
 * that the customer already has the money.
 */
export function outsideBooks(r: PointsReturn): OutsideBooks[] {
  const of = {
    invoice: r.invoice,
    returnAgainst: r.returnAgainst,
    ...(r.overSale ? { tooMuch: r.tooMuch } : {}),
  };
  return [
    ...(r.overSale && Number(r.inCash ?? 0) > 0
      ? [
          {
            ...of,
            method: 'Cash',
            amount: r.inCash as string,
            cash: true as const,
          },
        ]
      : []),
    ...(r.outsideDrawer ?? []).map((o) => ({ ...of, ...o })),
  ];
}

/** The same, in words for an agent; empty when there is none. */
export function outsideBooksWords(rows: OutsideBooks[]): string {
  return rows
    .map((o) => {
      const by = o.cash ? 'in cash' : `by ${o.method}`;
      const paid = ` ${o.amount} was paid back ${by} for ${o.returnAgainst}. Discarding the return doesn't record that`;
      const record =
        'when the bank line comes in, or with a journal entry the owner approves.';
      if (!o.tooMuch)
        return `${paid}: if the books don't have it yet, record it ${record}`;
      return `${paid}. If it hasn't been made again yet, make the return again once, paid back ${by}. Hand over nothing: the customer already has the money. ${
        o.cash
          ? `The next count will be over by the new return's amount.`
          : `Record the other ${o.tooMuch} ${record}`
      }`;
    })
    .join('');
}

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
