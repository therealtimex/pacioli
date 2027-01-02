/**
 * Issue 478: goods went back to the supplier, and a sale, use, move or
 * production dated before that day posts only now, whether it was entered
 * before that return or after. First in, first out, Pacioli can cost it at the
 * price of units that went back. This finds such a
 * draft: its goods cost something else on the day of the last return after it
 * than on its own day, both by Pacioli's own valuation. It names the returns,
 * not an amount: the cost on that day isn't always the right one either. It
 * changes and stores nothing.
 *
 * Silent at average cost, and where a customer's return put goods there since
 * the place was last empty: which units are left then isn't known well enough.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import type { StockMovement } from './StockMovement';
import type { StockTransfer } from './StockTransfer';
import { ValuationMethod } from './types';
import {
  decimalsOf,
  documentLineValues,
  keyOf,
  pendingEntries,
  valuationMethodOf,
  valuedEntries,
} from './valuation';
import type { ValuedEntry } from './valuation';

export interface BeforeReturn {
  item: string;
  /** The document's own day. */
  date: string;
  /** A goods return dated later that is in the books, or earlier in the batch. */
  return: string;
  returnDate: string;
}

const NONE = 1e-6;
const isBack = (e: { referenceType: string; quantity: number }) =>
  e.referenceType === ModelNameEnum.PurchaseReceipt && e.quantity < 0;

/** One cheap look, before the stock is replayed: whether any went back later. */
export async function wentBackAfter(
  fyo: Fyo,
  items: string[],
  date: string
): Promise<boolean> {
  if (!items.length || valuationMethodOf(fyo) !== ValuationMethod.FIFO)
    return false;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['date', 'quantity', 'referenceType'],
    filters: {
      item: ['in', items],
      referenceType: ModelNameEnum.PurchaseReceipt,
      date: ['>=', date],
    },
  })) as { date: string; quantity: number; referenceType: string }[];
  const drafts = pendingEntries(fyo).filter((e) => items.includes(e.item));
  return [...rows, ...drafts].some(
    (e) => isBack(e) && (storedCalendarDate(e.date) ?? '') > date
  );
}

/** What went back after `date` and still is, by document. */
function returnsAfter(its: ValuedEntry[], date: string) {
  const left = new Map<string, { quantity: number; date: string }>();
  for (const e of its) {
    if (e.referenceType !== ModelNameEnum.PurchaseReceipt) continue;
    const r = left.get(e.referenceName) ?? { quantity: 0, date: e.date };
    r.quantity += e.quantity;
    left.set(e.referenceName, r);
  }
  return [...left]
    .filter(([, r]) => r.quantity < -NONE && r.date > date)
    .map(([name, r]) => ({ name, date: r.date }));
}

/** Whether a customer's return put goods here since none were left. */
function hasCustomerReturn(its: ValuedEntry[], until: string) {
  let has = false;
  for (const e of its) {
    if (e.date > until) break;
    if (e.referenceType === ModelNameEnum.Shipment && e.quantity > 0)
      has = true;
    if (e.balanceQuantity < NONE) has = false;
  }
  return has;
}

/** By goods, place and batch: what the document's goods cost on `day`. */
async function costsOn(doc: StockTransfer | StockMovement, day?: string) {
  // A copy: the approval reads its content from the document itself.
  const its = day
    ? (Object.create(doc, { date: { value: day } }) as typeof doc)
    : doc;
  const lines = doc._getTransferDetails();
  const values = await documentLineValues(its as Doc, lines);
  const costs = new Map<string, Money>();
  for (const [i, { out }] of values.entries()) {
    const { item, fromLocation, batch } = lines[i];
    if (!out || !fromLocation) continue;
    const key = keyOf(item, fromLocation, batch);
    costs.set(key, (costs.get(key) ?? doc.fyo.pesa(0)).add(out));
  }
  return costs;
}

export async function datedBeforeReturn(
  doc: StockTransfer | StockMovement
): Promise<BeforeReturn[]> {
  const { fyo } = doc;
  const date = storedCalendarDate(doc.date as Date | string);
  if (!date || doc.submitted || doc.cancelled || doc.isReturn) return [];
  const lines = doc._getTransferDetails().filter((l) => l.fromLocation);
  const items = [...new Set(lines.map((l) => l.item))];
  if (!(await wentBackAfter(fyo, items, date))) return [];

  const entries = await valuedEntries(fyo, '9999-12-31', items);
  const asks = new Map<string, ReturnType<typeof returnsAfter>>();
  for (const { item, fromLocation, batch } of lines) {
    const key = keyOf(item, fromLocation!, batch);
    const its = entries.filter(
      (e) => keyOf(e.item, e.location, e.batch) === key
    );
    const returns = returnsAfter(its, date);
    if (returns.length && !hasCustomerReturn(its, lastOf(returns)))
      asks.set(key, returns);
  }
  if (!asks.size) return [];

  const now = await costsOn(doc);
  const then = new Map<string, Map<string, Money>>();
  const out = new Map<string, BeforeReturn>();
  const least = 0.5 * 10 ** -decimalsOf(fyo);
  for (const [key, returns] of asks) {
    const day = lastOf(returns);
    const costs = then.get(day) ?? (await costsOn(doc, day));
    then.set(day, costs);
    const [a, b] = [now.get(key), costs.get(key)];
    if (!a || !b || a.sub(b).abs().float < least) continue;
    const item = key.split('\u0000')[0];
    for (const r of returns)
      out.set(`${item}\u0000${r.name}`, {
        item,
        date,
        return: r.name,
        returnDate: r.date,
      });
  }
  return [...out.values()];
}

const lastOf = (returns: { date: string }[]) =>
  returns.reduce((a, r) => (r.date > a ? r.date : a), '');
