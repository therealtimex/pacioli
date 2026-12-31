/**
 * What wrongAmounts.ts and its steps share: the receipts with their bills'
 * parts, and units of them wherever they are.
 */
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { postedBefore } from './stockOrder';

export type CantTell =
  /** Average cost: a price or a return was entered after a later outflow. */
  | 'late'
  /** Units that left before Pacioli recorded which goods an outflow takes. */
  | 'noLots'
  /** Goods were made of them. */
  | 'made'
  /** Its bills aren't for all units that weren't sent back before them. */
  | 'partlyBilled'
  /** Goods came or went back among those of a debit note. */
  | 'returned'
  /** A bill's line fits no one line of the receipt. */
  | 'lines'
  /**
   * Two ways to share the bills differ. Average cost: by day, or the true
   * average (issue 305); first in, first out: a customer's return (issue 344).
   */
  | 'twoAverages'
  /**
   * Issue 424: goods of several places went back, or only some are billed, and
   * a unit's part of the bills isn't the same at each place.
   */
  | 'places'
  /** A bill at another price than its receipt, after a cancelled one. */
  | 'price'
  /** Issue 368: goods at several prices went back, and a document is to come. */
  | 'waits'
  /** The places don't add up to the bill's part. */
  | 'unclear';

export interface WrongAmounts {
  /** More than one when an outflow's part can't be split between them. */
  receipts: string[];
  /** Their posted bills and debit notes. */
  documents: string[];
  /** Cancelled bills with an amount left behind, and none entered since. */
  cancelled: string[];
  /** The receipts of those. */
  unbilled: string[];
  /** Too much (more than 0) or too little, by account and financial year. */
  cost: { account: string; yearStart: string; amount: Money }[];
  stock: {
    item: string;
    location: string;
    batch: string;
    units: number;
    /** What the units are worth in the books, and what is right. */
    booked: Money;
    right: Money;
    /**
     * First in, first out, when they don't all cost the same: what is right by
     * unit cost, the oldest first. Together they are `right`.
     */
    lots: { units: number; right: Money }[];
  }[];
  /** On 3389, by receipt: more than 0 is too much on its debit side. */
  open: { receipt: string; amount: Money }[];
  /** Then there are no amounts. */
  cant: CantTell | null;
  /**
   * Bills with a part of another year that an amount above counts as moved
   * (issue 301), posted or not: of the stock (null), or of a year's cost.
   */
  moved: { document: string; yearStart: string | null }[];
  /** The financial years of its bills, and those its goods left in. */
  years: string[];
  /** Whether goods of its receipts are still there. */
  left: boolean;
  /**
   * Issue 368: receipts whose goods at several prices went back. For these
   * `open` is what the documents left on 3389; none there means nothing.
   */
  byDocuments: string[];
  /** The papers of each receipt: an entry can have their number. */
  papersOf: { receipt: string; documents: string[] }[];
  /** Then their goods returns, which an entry can name. */
  returns: string[];
  /** The documents say something else than the walk: no stock, no cost. */
  isUnchecked: boolean;
  /** Free goods went back, and no debit note has them. */
  hasFreeBack: boolean;
  /**
   * For `waits`, when it is for others: receipts of the same goods that some
   * went back of, and what is to come for each.
   */
  waitsFor: { receipt: string; missing: 'bill' | 'note' | 'both' }[];
  /** Other receipts of the same goods: an entry for one can be for these. */
  kin: string[];
  /** Only the documents say it: listed where an entry for its `kin` is. */
  isApart: boolean;
  /**
   * Issue 476: others came for the goods that went back, so its amounts are
   * right in the books. Only for an entry that was made for them.
   */
  isReplaced?: boolean;
}

export const near = (n: number) => Math.round(n * 1e6) / 1e6;
export const dayOf = (d: unknown) =>
  storedCalendarDate(d as Date | string) ?? String(d ?? '').slice(0, 10);
export const goodsKey = (item: string, batch: string) =>
  `${item}\u0000${batch}`;
export const placeOf = (e: { item: string; location: string; batch: string }) =>
  `${e.item}\u0000${e.location}\u0000${e.batch}`;

/** Units of one line of a receipt, wherever they are. */
export interface Piece {
  receipt: string;
  /** Its line, by the order of the receipt's lines of those goods. */
  line: number;
  /** The lot they are in, as the stock ledger names it. */
  source: string;
  units: number;
  /** A unit's price on the receipt. */
  price: number;
  /**
   * A unit's part of the bills, when it isn't its line's: a customer's
   * return of units of several lots comes back at the sale's average.
   */
  up?: number;
  /** A customer brought it back. */
  isBack?: boolean;
  /** Of `up`, the bills after this return are its own line's. */
  since?: { date: string; created: string };
  /** The same when all bills are counted, whatever day they have. */
  whole?: number;
  /** Then: a receipt with a bill, when its own has none (`ownerOf`). */
  owner?: string;
}

export interface Put {
  bill: string;
  date: string;
  created: string;
  units: number;
  up: number;
}

export interface Line {
  /** Units received on it, and billed. */
  units: number;
  price: number;
  billed: number;
  /** The bills' part of it: more than 0 when it makes the goods dearer. */
  up: number;
  /** The same by bill, with its day and when it was posted. */
  puts: Put[];
  /** The first day of the bill's financial year. */
  year: string;
}

export interface Goods {
  item: string;
  batch: string;
  lines: Line[];
  /** Units sent back to the supplier. */
  sent: number;
  /** Bills for units that a debit note opened again (issue 343). */
  again: Put[];
  notes: { date: string; created: string; units: number }[];
  /** Units its notes credited, and of those, by day, what was where. */
  noted: { back: number; here: number; gone: number };
  /** Instead of `noted`, where that can't be told by day (issue 348). */
  notesRead?: NotesRead;
}

/** Issue 348: what debit notes left, from what they posted. */
export interface NotesRead {
  /** Units still in stock, off goods received, not yet invoiced. */
  here: number;
  /** Units gone, off the cost. */
  off: { account: string; year: string; units: number }[];
}

export interface Right {
  /** By account and year. */
  cost: Map<string, number>;
  /** By place; `base`: the units at the receipts' price. */
  stock: Map<string, { units: number; base: number; amount: number }>;
}

export interface Receipt {
  name: string;
  bills: string[];
  notes: { name: string; date: string }[];
  goods: Map<string, Goods>;
  cant: CantTell | null;
  /** Issue 358: it is right, whatever the walk says (wrongAmountsProof.ts). */
  isRight?: boolean;
  /**
   * Issue 379: goods went back on a return entered after a bill of a later day,
   * and their debit note isn't in: it takes the bill's part off the goods kept.
   */
  waitsForNote?: boolean;
  /**
   * Of such goods, where others came for them from the order: no note comes,
   * and the bill's part on them rightly stays on the goods, off 3389.
   */
  replaced?: number;
  /** Its cancelled bills, when none stands. */
  cancelled: string[];
  /** In the books, of the bills' part: by account and year, by place, 3389. */
  cost: Map<string, number>;
  booked: Map<string, number>;
  open: number;
  /** By place, or account and year: bills with a part counted as moved. */
  moved: Map<string, Set<string>>;
  /** What is right. */
  right: Right;
  /** By the true average, wherever `right` has a sale's average of its day. */
  whole: Right;
  /**
   * Issue 344: which units a customer's return is of can't be told for sure:
   * its sale had units that came back before, or of several lines.
   */
  isUnsure?: boolean;
  rightOpen: number;
  /** Stored amounts in it: each is rounded. */
  rows: number;
}

export interface InvoiceRead {
  name: string;
  date: string;
  backReference: string | null;
  returnAgainst: string | null;
  vatPostedTo?: string | null;
  discountPostedTo?: string | null;
}

export const add = <K>(m: Map<K, number>, k: K, n: number) =>
  m.set(k, (m.get(k) ?? 0) + n);

/** A billed unit's part of the bills, over all lines. */
export const eachOf = (g: Goods): number => {
  const billed = g.lines.reduce((a, l) => a + l.billed, 0);
  return billed ? g.lines.reduce((a, l) => a + l.up, 0) / billed : 0;
};

export const unitsOf = (g: Goods): number =>
  g.lines.reduce((a, l) => a + l.units, 0);

/** A unit's price on the receipt, over all lines. */
export const priceOf = (g: Goods): number =>
  g.lines.reduce((a, l) => a + l.price * l.units, 0) /
  g.lines.reduce((a, l) => a + l.units, 0);

/** By day, and within a day as posted. */
export const isEarlier = (
  a: { date: string; created: string },
  b: { date: string; created: string }
) => (a.date === b.date ? postedBefore({ ...a }, { ...b }) : a.date < b.date);

/** The receipt that a unit's part of the bills is counted for. */
export const ownerOf = (p: Piece) => p.owner ?? p.receipt;

/**
 * Takes `rest` off what is open the other way round, by receipt; none is open
 * when together they are nothing. Gives what is then left of it.
 */
export function settleOpen(
  open: Map<string, number>,
  rest: number,
  slack: number
): number {
  const inAll = [...open.values()].reduce((a, n) => a + n, rest);
  if (Math.abs(inAll) <= slack) {
    for (const receipt of open.keys()) open.set(receipt, 0);
    rest = inAll;
  }
  for (const [receipt, n] of open) {
    if (n * rest >= 0) continue;
    const taken = Math.abs(n) < Math.abs(rest) ? -n : rest;
    open.set(receipt, n + taken);
    rest -= taken;
  }
  return rest;
}

/** The first `units` of `pieces`, taken off them. */
export function take(
  pieces: Piece[],
  units: number,
  ok: (p: Piece) => boolean
) {
  const out: Piece[] = [];
  let rest = units;
  for (const p of pieces) {
    if (!(near(rest) > 0)) break;
    if (!(p.units > 0) || !ok(p)) continue;
    const n = Math.min(rest, p.units);
    out.push({ ...p, units: n });
    p.units = near(p.units - n);
    rest = near(rest - n);
  }
  return { out, short: near(rest) };
}
