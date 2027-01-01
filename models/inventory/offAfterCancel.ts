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
import { costOf, exactValuer, postedTimes } from './costsTaken';
import { isNothing } from './quantities';
import { postedAt } from './receiptBilling';
import { enteredAt, postedBefore } from './stockOrder';
import { MovementTypeEnum, ValuationMethod } from './types';
import {
  parseLots,
  rawEntries,
  replayRow,
  sourceOf,
  Valuer,
  valuationMethodOf,
} from './valuation';

const { Shipment, PurchaseInvoice, PurchaseReceipt, StockMovement } =
  ModelNameEnum;
type Row = Record<string, unknown>;

export interface OffAfterCancel {
  item: string;
  /** Above 0: the stock is worth too much. Null: it can't be said. */
  off: Money | null;
  /** Why not. */
  unsure: 'late' | 'changed' | 'made' | 'from' | 'same' | null;
  /** `made`: the goods that were made from it. */
  made?: string[];
  /** Cancelled after goods of the item had gone out; `same`: or before. */
  documents: string[];
}

interface Cancelled {
  name: string;
  date: string;
  /** Posted; where that can't be read, first saved as a draft. */
  entered?: number;
  cancelled: number;
  /** A goods return: its receipt. */
  of?: string;
  /** A goods receipt, whose later sales stay only if they can't be cancelled. */
  isReceipt?: boolean;
  /** A bill for that receipt came while the return stood. */
  isBilled?: boolean;
}

/** `ask` for some of `names` at a time: a query takes at most 32,766. */
export async function inParts<T>(
  names: string[],
  ask: (some: string[]) => Promise<T[]>
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += 5000)
    for (const x of await ask(names.slice(i, i + 5000))) out.push(x);
  return out;
}

const postedIn = (fyo: Fyo, names: string[]) =>
  inParts(names, async (some) => [...(await postedAt(fyo, some))]);

/**
 * A bill counts the goods that had gone back by then, so without the return it
 * would have put its VAT or discount elsewhere.
 */
async function markBilled(fyo: Fyo, returns: Cancelled[]): Promise<void> {
  const bills = await inParts(
    [...new Set(returns.map((r) => r.of!))],
    async (some) =>
      (await fyo.db.getAllRaw(PurchaseInvoice, {
        fields: ['name', 'backReference'],
        filters: {
          submitted: true,
          cancelled: false,
          backReference: ['in', some],
        },
      })) as { name: string; backReference: string }[]
  );
  const posted = new Map(
    await postedIn(
      fyo,
      bills.map((b) => b.name)
    )
  );
  for (const r of returns)
    r.isBilled = bills.some((b) => {
      const at = enteredAt({ created: posted.get(b.name) }) ?? 0;
      return (
        b.backReference === r.of && at >= (r.entered ?? 0) && at <= r.cancelled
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
      const date = storedCalendarDate(d.date) ?? '9999';
      if (date > to) continue;
      // Its last change is the cancel, on the server's day. Were it changed
      // again, it could be named for longer; the amount doesn't go by it.
      if ((storedCalendarDate(d.modified) ?? '') < from) continue;
      const cancelled = enteredAt({ created: d.modified });
      if (cancelled === undefined) continue;
      const name = String(d.name);
      const of = d.returnAgainst ?? undefined;
      its.set(name, {
        ...{ name, date, cancelled, of },
        entered: enteredAt(d),
        isReceipt: isReceipt && !of,
      });
    }
    const names = [...its.keys()];
    for (const [name, created] of await postedIn(fyo, names)) {
      const one = its.get(name)!;
      one.entered = enteredAt({ created }) ?? one.entered;
    }
    if (!its.size) continue;
    const returns = [...its.values()].filter((c) => c.of);
    if (isReceipt && returns.length) await markBilled(fyo, returns);
    const lines = await inParts(
      names,
      async (some) =>
        (await fyo.db.getAllRaw(`${type}Item`, {
          fields: ['parent', 'item'],
          filters: { parent: ['in', some] },
        })) as { parent: string; item: string }[]
    );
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

/** A stock movement that makes goods from others: a line is one or the other. */
interface Making {
  id: string;
  name: string;
  used: Set<string>;
  made: Set<string>;
}

/** The earliest first. */
async function makings(fyo: Fyo): Promise<Making[]> {
  const docs = (await fyo.db.getAllRaw(StockMovement, {
    fields: ['name'],
    filters: {
      ...{ movementType: MovementTypeEnum.Manufacture },
      ...{ submitted: true, cancelled: false },
    },
    orderBy: ['date', 'created'],
    order: 'asc',
  })) as { name: string }[];
  if (!docs.length) return [];
  const all = new Map<string, Making>(
    docs.map(({ name }) => [
      name,
      {
        ...{ id: sourceOf(StockMovement, name), name },
        ...{ used: new Set(), made: new Set() },
      },
    ])
  );
  const lines = (await fyo.db.getAllRaw(`${StockMovement}Item`, {
    fields: ['parent', 'item', 'toLocation'],
    filters: { parent: ['in', [...all.keys()]] },
  })) as { parent: string; item: string; toLocation: string | null }[];
  for (const { parent, item, toLocation } of lines)
    all.get(parent)![toLocation ? 'made' : 'used'].add(item);
  return [...all.values()];
}

/** What is made in `from`, and what is made from that, and so on. */
function madeSince(all: Making[], from: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const m of all)
    if (from.has(m.id) || [...m.used].some((item) => out.has(item)))
      for (const item of m.made) out.add(item);
  return out;
}

/**
 * Issue 491: a goods return also changes the value of what had been made from
 * its goods by then, so its cancel can leave a wrong cost there, too: it is
 * added to `cancelled` for those goods.
 */
async function addMadeBefore(
  fyo: Fyo,
  cancelled: Map<string, Cancelled[]>,
  all: Making[]
): Promise<void> {
  const returns = [...cancelled].flatMap(([item, docs]) =>
    docs.filter((c) => c.of).map((c) => ({ item, c }))
  );
  if (!returns.length || !all.length) return;
  // By its stock entries: one that only makes stock from stock posts nothing
  // to the accounts.
  const posted = await postedTimes(
    fyo,
    all.map((m) => ({ referenceType: StockMovement, referenceName: m.name }))
  );
  const at = (m: Making) => enteredAt({ created: posted.get(m.id) }) ?? 0;
  for (const { item, c } of returns) {
    const before = all.filter((m) => at(m) <= (c.entered ?? 0));
    const from = before.filter((m) => m.used.has(item)).map((m) => m.id);
    for (const made of madeSince(before, new Set(from))) {
      const its = cancelled.get(made) ?? [];
      if (!its.includes(c)) cancelled.set(made, [...its, c]);
    }
  }
}

interface Compared {
  /** Null: nothing of the item is left, or its value is as it should be. */
  is: OffAfterCancel | null;
  /** What took a wrong cost of it. */
  into: Set<string>;
  documents: string[];
}

/**
 * Whether goods that went out can have counted those of a goods receipt: not on
 * an earlier day, and first in, first out only where its entry says so.
 */
function canCount(fyo: Fyo, r: Row, { name, date }: Cancelled): boolean {
  if (String(r.calendarDate) < date) return false;
  const lots = parseLots(r.lots);
  const isAverage = valuationMethodOf(fyo) === ValuationMethod.MovingAverage;
  if (isAverage || !lots) return true;
  return lots.some((l) => l.source === sourceOf(PurchaseReceipt, name));
}

/** One item: `rows` are its entries up to the day. */
function compare(
  fyo: Fyo,
  item: string,
  rows: Row[],
  all: Cancelled[],
  saleOf: Map<string, string>
): Compared | null {
  // Goods of the item went out between its entry and its cancel.
  const wentOutOf = (c: Cancelled, isBefore: (at: number) => boolean) =>
    rows.some((r) => {
      const at = enteredAt(r);
      return (
        Number(r.quantity) < 0 &&
        at !== undefined &&
        isBefore(at) &&
        !(c.entered !== undefined && at < c.entered) &&
        !(c.isReceipt && !canCount(fyo, r, c))
      );
    });
  const documents = all.filter((c) => wentOutOf(c, (at) => at <= c.cancelled));
  if (!documents.length) return null;
  // Those that went out in the moment of the cancel can have been before it.
  const sure = documents.filter((c) => wentOutOf(c, (at) => at < c.cancelled));
  const since = Math.min(...documents.map((c) => c.entered ?? 0));
  const stored = new Valuer(fyo);
  const again = exactValuer(fyo);
  /** By document: what it costs more than it was posted with, and its units. */
  const more = new Map<string, { value: Money; units: number }>();
  const places = new Set<string>();
  /** One that was itself entered after a later-dated one. */
  const isLate = documents.some((c) =>
    rows.some(
      (r) =>
        String(r.calendarDate) > c.date &&
        (enteredAt(r) ?? 0) < (c.entered ?? 0)
    )
  );
  let unsure: OffAfterCancel['unsure'] = isLate
    ? 'late'
    : documents.some((c) => c.isBilled)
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
    const at = enteredAt(r);
    if (isShared && at !== undefined && at >= since) unsure ??= 'changed';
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
  if (!sure.length) unsure = 'same';
  const names = (sure.length ? sure : documents).map((c) => c.name);
  // The ledger rounded each cost.
  const minor = fyo.pesa(1).div(String(10 ** stored.decimals));
  const isSame = (m: Money, n: number) =>
    m.abs().lte(minor.mul(Math.ceil(Math.max(n, wentOut, 5))));
  const into = new Set(
    [...more].flatMap(([id, m]) => (!isSame(m.value, m.units) ? [id] : []))
  );
  const is =
    isNothing(units, held) || isSame(off, units)
      ? null
      : { item, off: unsure ? null : off, unsure, documents: names };
  return { is, into, documents: names };
}

/** Of `items`, those with goods left on the day. */
async function stillThere(
  fyo: Fyo,
  items: Set<string>,
  to: string
): Promise<Set<string>> {
  const units = new Map<string, number>();
  if (items.size)
    for (const r of await rawEntries(fyo, [...items]))
      if (String(r.calendarDate) <= to) {
        const item = String(r.item);
        units.set(item, (units.get(item) ?? 0) + Number(r.quantity));
      }
  return new Set([...units].flatMap(([i, n]) => (isNothing(n, n) ? [] : [i])));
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
  const all = await makings(fyo);
  await addMadeBefore(fyo, cancelled, all);
  const byItem = new Map<string, Row[]>();
  for (const r of await rawEntries(fyo, [...cancelled.keys()])) {
    if (String(r.calendarDate) > toDate) continue;
    const item = String(r.item);
    const its = byItem.get(item);
    if (its) its.push(r);
    else byItem.set(item, [r]);
  }
  const saleOf = await salesReturned(fyo);
  const its = new Map<string, Compared>();
  for (const [item, rows] of byItem) {
    const docs = cancelled.get(item) ?? [];
    const one = compare(fyo, item, rows, docs, saleOf);
    if (one) its.set(item, one);
  }
  // A part of the difference can be in what was made from it and is left: the
  // item's own isn't all then, and nor is that of goods made from others.
  const madeOf = (x: Compared) => madeSince(all, x.into);
  const every = new Set([...its.values()].flatMap((x) => [...madeOf(x)]));
  const left = await stillThere(fyo, every, toDate);
  const out: OffAfterCancel[] = [];
  for (const [item, x] of its) {
    const made = [...madeOf(x)].filter((i) => i !== item && left.has(i)).sort();
    const { is, documents } = x;
    if (made.length)
      out.push({ item, off: null, unsure: 'made', made, documents });
    else if (is && every.has(item))
      out.push({ ...is, off: null, unsure: 'from' });
    else if (is) out.push(is);
  }
  return out.sort((a, b) => a.item.localeCompare(b.item));
}
