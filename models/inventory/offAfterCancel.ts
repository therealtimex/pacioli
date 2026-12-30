/**
 * Issue 467: a stock document that was cancelled after goods of its item had
 * gone out leaves them the cost they were posted with. This compares the value
 * of the stock on a day with what it would be if each sale, use and transfer
 * were costed again from the goods documents that stand. It reads what is
 * posted, and changes nothing.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { costOf, exactValuer } from './costsTaken';
import { isNothing } from './quantities';
import { enteredAt, postedBefore } from './stockOrder';
import { ValuationMethod } from './types';
import { rawEntries, replayRow, sourceOf, Valuer } from './valuation';

const { Shipment, PurchaseInvoice, PurchaseReceipt, StockMovement } =
  ModelNameEnum;
type Row = Record<string, unknown>;

export interface OffAfterCancel {
  item: string;
  /** Above 0: the stock is worth too much. Null: it can't be said. */
  off: Money | null;
  /** Why not. */
  unsure: 'late' | 'changed' | null;
  /** Cancelled after goods of the item had gone out. */
  documents: string[];
}

interface Cancelled {
  name: string;
  entered?: number;
  cancelled: number;
  /** A goods return: its receipt. */
  of?: string;
  /** A bill for that receipt came while the return stood. */
  isBilled?: boolean;
}

/**
 * A bill counts the goods that had gone back by then, so without the return it
 * would have put its VAT or discount elsewhere.
 */
async function markBilled(fyo: Fyo, returns: Cancelled[]): Promise<void> {
  const bills = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['backReference', 'created'],
    filters: {
      submitted: true,
      cancelled: false,
      backReference: ['in', [...new Set(returns.map((r) => r.of!))]],
    },
  })) as { backReference: string; created: string }[];
  for (const r of returns)
    r.isBilled = bills.some((b) => {
      const at = enteredAt(b) ?? 0;
      return (
        b.backReference === r.of && at > (r.entered ?? 0) && at < r.cancelled
      );
    });
}

/** By item: what was cancelled since `from`, of the documents up to `to`. */
async function cancelledSince(
  fyo: Fyo,
  from: string,
  to: string
): Promise<Map<string, Cancelled[]>> {
  const out = new Map<string, Cancelled[]>();
  for (const type of [Shipment, StockMovement, PurchaseReceipt]) {
    const isReceipt = type === PurchaseReceipt;
    const docs = (await fyo.db.getAllRaw(type, {
      fields: [
        ...['name', 'date', 'created', 'modified'],
        ...(isReceipt ? ['returnAgainst'] : []),
      ],
      filters: { cancelled: true },
      orderBy: ['date', 'created'],
      order: 'asc',
    })) as Record<string, string | null>[];
    const its = new Map<string, Cancelled>();
    for (const d of docs) {
      // A goods receipt has its later documents cancelled first.
      if (isReceipt && !d.returnAgainst) continue;
      if ((storedCalendarDate(d.date) ?? '9999') > to) continue;
      // Its last change is the cancel, on the server's day. Were it changed
      // again, it could be named for longer; the amount doesn't go by it.
      if ((storedCalendarDate(d.modified) ?? '') < from) continue;
      const cancelled = enteredAt({ created: d.modified });
      if (cancelled === undefined) continue;
      const name = String(d.name);
      const of = d.returnAgainst ?? undefined;
      its.set(name, { name, entered: enteredAt(d), cancelled, of });
    }
    if (!its.size) continue;
    if (isReceipt) await markBilled(fyo, [...its.values()]);
    const lines = (await fyo.db.getAllRaw(`${type}Item`, {
      fields: ['parent', 'item'],
      filters: { parent: ['in', [...its.keys()]] },
    })) as { parent: string; item: string }[];
    for (const { parent, item } of lines) {
      const all = out.get(item) ?? [];
      const one = its.get(parent)!;
      if (!all.includes(one)) all.push(one);
      out.set(item, all);
    }
  }
  return out;
}

/** By customer's return: its sale. */
async function salesReturned(fyo: Fyo): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(Shipment, {
    fields: ['name', 'returnAgainst'],
  })) as { name: string; returnAgainst: string | null }[];
  return new Map(
    rows.flatMap((r) =>
      r.returnAgainst
        ? [[sourceOf(Shipment, r.name), sourceOf(Shipment, r.returnAgainst)]]
        : []
    )
  );
}

/** One item: `rows` are its entries up to the day. */
function compare(
  fyo: Fyo,
  item: string,
  rows: Row[],
  all: Cancelled[],
  saleOf: Map<string, string>
): OffAfterCancel | null {
  // Goods of the item went out between its entry and its cancel.
  const documents = all.filter((c) =>
    rows.some((r) => {
      const at = enteredAt(r);
      return (
        Number(r.quantity) < 0 &&
        at !== undefined &&
        at < c.cancelled &&
        !(c.entered !== undefined && at < c.entered)
      );
    })
  );
  if (!documents.length) return null;
  const since = Math.min(...documents.map((c) => c.entered ?? 0));
  const stored = new Valuer(fyo);
  const again = exactValuer(fyo);
  /** By document: what it costs more than it was posted with, and its units. */
  const more = new Map<string, { value: Money; units: number }>();
  const places = new Set<string>();
  let unsure: OffAfterCancel['unsure'] = documents.some((c) => c.isBilled)
    ? 'changed'
    : null;
  let newest: Row | null = null;
  let wentOut = 0;
  for (const r of rows) {
    const id = sourceOf(String(r.referenceType), String(r.referenceName));
    const { quantity, key, value, lot, lots } = replayRow(stored, r);
    places.add(key);
    // Its cost, or that of those after it, was worked out without the other.
    if (newest && postedBefore(r, newest)) unsure = 'late';
    else newest = r;
    // How much of a bill's difference the stock gets goes by the goods left at
    // the time, and so does what a goods return leaves there at average cost.
    const isShared =
      !quantity || (lot && stored.method === ValuationMethod.MovingAverage);
    if (isShared && (enteredAt(r) ?? 0) > since) unsure ??= 'changed';
    const opts = {
      source: id,
      entered: enteredAt(r),
      lot: lot ? sourceOf(PurchaseReceipt, lot) : undefined,
      note: r.note as boolean | undefined,
    };
    if (quantity >= 0 || lot) {
      // What came in keeps its value, but goods that come back from a sale or
      // another place come at the cost they left with.
      const from = quantity > 0 && more.get(saleOf.get(id) ?? id);
      const is = from
        ? value.add(from.value.mul(quantity).div(from.units))
        : value;
      again.apply(key, quantity, is, { ...opts, lots });
      continue;
    }
    wentOut++;
    const cost = costOf(again, key, quantity, undefined, opts.entered);
    const one = more.get(id) ?? { value: fyo.pesa(0), units: 0 };
    more.set(id, {
      value: one.value.add(cost.add(value)),
      units: one.units - quantity,
    });
    again.apply(key, quantity, cost.neg(), { ...opts, costing: true });
  }
  let off = fyo.pesa(0);
  let [units, held] = [0, 0];
  for (const key of places) {
    const was = stored.state(key);
    off = off.add(was.value.sub(again.state(key).value));
    units += was.quantity.value;
    held += Math.abs(was.quantity.value);
  }
  if (isNothing(units, held)) return null;
  // The ledger rounded each cost.
  const minor = fyo.pesa(1).div(String(10 ** stored.decimals));
  if (off.abs().lte(minor.mul(Math.ceil(Math.max(units, wentOut, 5)))))
    return null;
  const names = documents.map((c) => c.name);
  return { item, off: unsure ? null : off, unsure, documents: names };
}

/**
 * The items with goods left on `toDate` whose value there is off, where a
 * document of theirs was cancelled since `fromDate`, until today.
 */
export async function offAfterCancel(
  fyo: Fyo,
  { fromDate, toDate }: { fromDate: string; toDate: string }
): Promise<OffAfterCancel[]> {
  const cancelled = await cancelledSince(fyo, fromDate, toDate);
  if (!cancelled.size) return [];
  const byItem = new Map<string, Row[]>();
  for (const r of await rawEntries(fyo, [...cancelled.keys()])) {
    if (String(r.calendarDate) > toDate) continue;
    const item = String(r.item);
    const its = byItem.get(item);
    if (its) its.push(r);
    else byItem.set(item, [r]);
  }
  const saleOf = await salesReturned(fyo);
  const out: OffAfterCancel[] = [];
  for (const [item, rows] of byItem) {
    const one = compare(fyo, item, rows, cancelled.get(item) ?? [], saleOf);
    if (one) out.push(one);
  }
  return out.sort((a, b) => a.item.localeCompare(b.item));
}
