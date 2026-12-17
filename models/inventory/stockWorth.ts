/**
 * Issue 208: no document leaves goods worth less than nothing.
 *
 * Posted costs never change. So when a receipt whose goods went out is
 * cancelled, or an outflow is dated back, every later balance moves by that
 * document's own value, and goods still in stock can end up below 0. The
 * next outflow is then refused, by which time nobody knows why. Such a
 * document is refused here instead, with what to do.
 *
 * - Only a document that lowers the value is refused, so a receipt or a
 *   customer's return never is, and stock already below 0 isn't blamed on
 *   a document that doesn't make it worse.
 * - With no goods left too: the next lot takes what was left behind
 *   (valuation.ts, `waiting`), so it would be worth too little. More than
 *   nothing left with no goods isn't refused.
 * - Where more went out than was there (by an older version), the quantity
 *   check speaks (StockManager, issue 194), not this one.
 * - Tolerance: one minor unit (a cent; a dong) for each later entry and each
 *   of the document's own there, as each was rounded once.
 * - A till's sale is never refused: the goods and the money have changed
 *   hands.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isShort, SHORT, Total } from './quantities';
import { postedInvoicesFrom } from './stockLinkChecks';
import type { ValuedEntry } from './valuation';

/** What the check needs of an entry. */
export type StoredEntry = Pick<
  ValuedEntry,
  | 'date'
  | 'item'
  | 'location'
  | 'batch'
  | 'quantity'
  | 'value'
  | 'referenceType'
  | 'referenceName'
>;

/** One entry the document makes, or takes away when it is cancelled. */
export interface WorthChange {
  item: string;
  location: string;
  batch: string;
  quantity: number;
  value: Money;
}

interface BelowZero {
  item: string;
  location: string;
  date: string;
  quantity: number;
  value: Money;
  /** Outflows after the document, up to there. */
  outflows: StoredEntry[];
}

/**
 * The first balance worth less than 0 that `doc` would make or
 * lower. `entries`: every live entry, in valuation order. Posting, `changes`
 * come after the entries of `date`; a cancel takes the document's own away.
 */
export function firstBelowZero(
  fyo: Fyo,
  doc: { schemaName: string; name?: string },
  entries: StoredEntry[],
  date: string,
  decimals: number,
  changes?: WorthChange[]
): BelowZero | null {
  const isOwn = (e: StoredEntry) =>
    e.referenceType === doc.schemaName && e.referenceName === doc.name;
  const key = (e: { item: string; location: string; batch: string }) =>
    `${e.item}\u0000${e.location}\u0000${e.batch}`;
  // Only where the document takes value away.
  const touched = new Set(
    changes
      ? changes.filter((c) => c.value.isNegative()).map(key)
      : entries.filter((e) => isOwn(e) && !e.value.isNegative()).map(key)
  );
  const minor = 10 ** decimals;
  for (const k of touched) {
    const [item, location, batch] = k.split('\u0000');
    const mine = entries.filter(
      (e) => e.item === item && e.location === location && e.batch === batch
    );
    const quantity = new Total();
    const value = new Total();
    const moved = new Total();
    let started = false;
    /** Entries rounded so far: the document's own and the later ones. */
    let rounded = 0;
    const outflows: StoredEntry[] = [];
    const check = (at: string): BelowZero | null => {
      // In minor units: stored values are whole ones.
      const worth = Math.round(value.value * minor);
      if (worth >= -rounded || Math.round(moved.value * minor) >= 0)
        return null;
      const units = quantity.value;
      // More went out than was there: the quantity check's (issue 194).
      if (isShort(0, units)) return null;
      return {
        item,
        location,
        date: at,
        quantity: units < SHORT ? 0 : Number(units.toFixed(6)),
        value: fyo.pesa(worth).div(minor),
        outflows,
      };
    };
    const post = () => {
      started = true;
      for (const c of changes ?? []) {
        if (key(c) !== k) continue;
        quantity.add(c.quantity);
        value.add(c.value.float);
        moved.add(c.value.float);
        rounded++;
      }
      return check(date);
    };
    for (const e of mine) {
      if (changes && !started && e.date > date) {
        const found = post();
        if (found) return found;
      }
      if (isOwn(e)) {
        // Posting: there are none. A cancel: this one goes.
        started = true;
        moved.add(-e.value.float);
        rounded++;
        continue;
      }
      quantity.add(e.quantity);
      value.add(e.value.float);
      if (!started) continue;
      rounded++;
      if (e.quantity < 0) outflows.push(e);
      const found = check(e.date);
      if (found) return found;
    }
    if (changes && !started) {
      const found = post();
      if (found) return found;
    }
  }
  return null;
}

/** Whether `doc` is a till's sale (its session's, or the older till's). */
async function isTillSale(fyo: Fyo, doc: Doc): Promise<boolean> {
  if (doc.schemaName !== ModelNameEnum.Shipment) return false;
  if (doc.tillSession) return true;
  if (!doc.backReference) return false;
  const invoice = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['tillSession', 'isPOS'],
    filters: { name: String(doc.backReference) },
  })) as { tillSession?: string | null; isPOS?: unknown }[];
  return !!invoice[0]?.tillSession || !!Number(invoice[0]?.isPOS ?? 0);
}

const list = (names: string[]) =>
  names.length > 5
    ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more`
    : names.join(', ');

/** Why a later outflow can't be cancelled and posted again; null if it can. */
async function whyFixed(
  fyo: Fyo,
  e: StoredEntry,
  lockDate: string | null
): Promise<string | null> {
  const label = `${e.referenceType} ${e.referenceName}`;
  if (lockDate && e.date <= lockDate)
    return `${label} is dated ${e.date}, and the books are closed up to ${lockDate}`;
  if (e.referenceType === ModelNameEnum.StockMovement) return null;
  const doc = await fyo.doc.getDoc(e.referenceType, e.referenceName);
  if (await isTillSale(fyo, doc)) return `${label} is a sale at the till`;
  const returns = await fyo.db.getAllRaw(e.referenceType, {
    fields: ['name'],
    filters: { returnAgainst: e.referenceName, cancelled: false },
  });
  if (returns.length) return `goods of ${label} were returned`;
  // The cancel's own test, so the two can't disagree.
  const invoices = await postedInvoicesFrom(fyo, doc);
  if (invoices.length) return `${label} was invoiced (${list(invoices)})`;
  return null;
}

/** The invoice a shipment was made from: it is made again from there. */
async function invoiceOf(fyo: Fyo, e: StoredEntry): Promise<string | null> {
  if (e.referenceType !== ModelNameEnum.Shipment) return null;
  const doc = await fyo.doc.getDoc(e.referenceType, e.referenceName);
  return doc.returnAgainst || !doc.backReference
    ? null
    : String(doc.backReference);
}

/** Refuses `doc` when it would leave goods worth less than nothing. */
export async function assertWorthKept(
  doc: Doc,
  entries: StoredEntry[],
  date: string,
  decimals: number,
  changes?: WorthChange[]
): Promise<void> {
  const fyo = doc.fyo;
  const below = firstBelowZero(fyo, doc, entries, date, decimals, changes);
  if (!below || (changes && (await isTillSale(fyo, doc)))) return;
  const cancelling = !changes;
  const label = `${doc.schemaName} ${String(doc.name ?? '')}`.trim();
  const worth = fyo.format(below.value, 'Currency');
  const goods = below.quantity
    ? `${below.quantity} of ${below.item} in ${below.location} worth ${worth}`
    : `no ${below.item} in ${below.location}, but a value of ${worth}`;
  const what = `${
    cancelling ? 'Cancelling' : 'Posting'
  } ${label} would leave ${goods} on ${below.date}, less than nothing.`;
  const nothing = `Nothing was ${cancelling ? 'cancelled' : 'posted'}.`;
  const accountant = cancelling
    ? 'Leave this document as it is, and ask your accountant for a correcting entry.'
    : 'Leave this one as a draft, and ask your accountant for a correcting entry.';
  const { lockDate } = await getPeriodLock(fyo);
  const names = new Map<string, StoredEntry>();
  for (const e of below.outflows)
    names.set(`${e.referenceType} ${e.referenceName}`, e);
  for (const e of names.values()) {
    const fixed = await whyFixed(fyo, e, lockDate);
    if (fixed)
      throw new ValidationError(
        `${what} ${nothing} The goods went out later at a cost that counted on it, and that can't be done again: ${fixed}. ${accountant}`
      );
  }
  if (!names.size)
    throw new ValidationError(
      `${what} ${nothing} The goods there cost less than this document takes out. ${accountant}`
    );
  const from: string[] = [];
  for (const [name, e] of names) {
    const invoice = await invoiceOf(fyo, e);
    if (!invoice) continue;
    from.push(
      names.size > 1
        ? `${name} from its invoice ${invoice}`
        : `from its invoice ${invoice}`
    );
  }
  const again = !from.length
    ? ''
    : names.size > 1
    ? ` (${list(from)})`
    : `, ${from[0]}`;
  throw new ValidationError(
    `${what} ${nothing} The goods went out later at a cost that counted on it. First cancel ${list(
      [...names.keys()]
    )}. Then ${cancelling ? 'cancel' : 'post'} this one, and post ${
      names.size > 1 ? 'those' : 'that one'
    } again${again}.`
  );
}
