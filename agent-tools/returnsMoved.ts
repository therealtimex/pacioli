/**
 * Issues 273 and 288: why a return no longer posts what was approved, when it
 * wasn't edited: another return of the same invoice posted, or was cancelled,
 * since. What each comes to is worked out from those before it, so its money
 * (and its points or their worth) can change with them.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';

export interface ReturnsMoved {
  sale: string;
  posted: string[];
  cancelled: string[];
  /** It gives loyalty points back too. */
  points: boolean;
}

/** Null when none did, and for any other document. */
export async function returnsMovedSince(
  doc: Doc,
  since: string | null
): Promise<ReturnsMoved | null> {
  const ret = doc as Invoice;
  if (
    !since ||
    (ret.schemaName !== ModelNameEnum.SalesInvoice &&
      ret.schemaName !== ModelNameEnum.PurchaseInvoice) ||
    !ret.isReturn ||
    !ret.returnAgainst
  )
    return null;
  const { db } = ret.fyo;
  const others = (
    (await db.getAllRaw(ret.schemaName, {
      fields: ['name'],
      filters: { returnAgainst: ret.returnAgainst, submitted: true },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((name) => name !== ret.name);
  if (!others.length) return null;
  const entries = (await db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'created', 'reverts'],
    filters: { referenceType: ret.schemaName, referenceName: ['in', others] },
  })) as { referenceName: string; created: unknown; reverts: unknown }[];
  const from = Date.parse(since);
  const after = (reverts: boolean) =>
    others.filter((name) =>
      entries.some(
        (e) =>
          e.referenceName === name &&
          !!e.reverts === reverts &&
          new Date(e.created as string).getTime() >= from
      )
    );
  const cancelled = after(true);
  const posted = after(false).filter((name) => !cancelled.includes(name));
  return posted.length || cancelled.length
    ? {
        sale: ret.returnAgainst,
        posted,
        cancelled,
        points: !!ret.redeemsPoints,
      }
    : null;
}

const list = (names: string[], did: string) =>
  names.length ? [`${names.join(', ')} ${did}`] : [];

/** " Since then …", with its leading space; empty when there is nothing to say. */
export function returnsMovedSentence(moved: ReturnsMoved | null): string {
  if (!moved) return '';
  const what = [
    ...list(moved.posted, 'posted'),
    ...list(
      moved.cancelled,
      moved.cancelled.length > 1 ? 'were cancelled' : 'was cancelled'
    ),
  ].join(', and ');
  const several = moved.posted.length + moved.cancelled.length > 1;
  return ` Since approval was asked for, ${
    several ? 'other returns' : 'another return'
  } of ${moved.sale} changed: ${what}. What this one ${
    moved.points ? 'gives back (money, points or their worth)' : 'comes to'
  } is worked out from the returns before it.`;
}
