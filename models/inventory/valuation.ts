/**
 * Pacioli (#18, lead core2-task r7 item 4): one valuation rule everywhere.
 *
 * Every stock ledger entry carries its value (`StockLedgerEntry.value`,
 * signed like its quantity, in the company currency, rounded to its minor
 * unit). It is computed once, when the document posts, and the posting,
 * the stock ledger, the stock balance and the tie all read it:
 *
 * - **An outward entry** (a shipment, a material issue, the "from" side of
 *   a transfer, a manufacture's consumed lines) costs
 *   what the company's method (`InventorySettings.valuationMethod`, FIFO or
 *   MovingAverage) gives from the stock ledger as at the document's
 *   calendar date (in the company's time zone), entries of the same date in
 *   posting order, per item, location and batch; rounded per line. Taking
 *   all that is left takes exactly its value.
 * - **An inward entry** is valued at what came in: a purchase receipt's or
 *   a material receipt's line (quantity × rate, rounded); the "to" side of
 *   a transfer at the cost of its "from" side; a shipment return at the
 *   returned shipment's cost per unit; a manufacture's produced lines at
 *   the consumed lines' cost (split by their amounts, the last line taking
 *   the rest), so it nets to 0.
 *
 * - **A purchase return** (lead r10 item 1) reverses its receipt: at the
 *   receipt's rate × the quantity returned, rounded per line, out of that
 *   receipt's lot (the entry's `lot`); under moving average the rest's
 *   average follows from what's left. Under FIFO, refused when the lot has
 *   fewer units left than are returned; under moving average, when the
 *   receipt's quantity less its earlier returns is (lead r11, ERPNext's
 *   check). Returns posted before keep their stored value (no `lot`: they
 *   were taken from the head).
 *
 * Entries posted before this rule have no stored value; they are valued as
 * Frappe Books did (inward at their rate, outward by the method at replay)
 * so the reads go on working for them.
 */
import { companyTodaySync } from 'models/companyTimeZone';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import {
  isNothing,
  isShort,
  quantityText,
  SHORT,
  shortBy,
  takeOf,
  Total,
} from './quantities';
import {
  enteredAt,
  inStockOrder,
  isAverageRest,
  stockDatesUpdatedAt,
  stockEntriesInOrder,
} from './stockOrder';
import { averageLots, AverageRests } from './averageRest';
import type { AverageRest } from './averageRest';
import { receiptDiscountPerUnit } from './receiptDiscount';
import { NeverBilled, lessItsPlace } from './neverBilledBack';
import { PriceStory } from './linePrices';
import type { NoteSwap } from './noteSwaps';
import {
  EVERY_DAY,
  PostedNotes,
  receiptBilling,
  shareOff,
} from './receiptBilling';
import type { ReceiptBilling } from './receiptBilling';
import type { ReceiptDiscountPart } from './receiptDiscount';
import { billedSince } from './returnedGoods';
import { ownPartsInSale } from './returnedShare';
import type { SoldRow } from './returnedShare';
import {
  assertWorthKept,
  list,
  StoredEntry,
  WorthBelow,
  WorthChange,
  worthOnCancel,
  WorthAlones,
} from './stockWorth';
import type { WorthAlone } from './stockWorth';
import { ValuationMethod } from './types';

export const decimalsOf = (fyo: Fyo) =>
  getCurrencyMinorUnit(
    (fyo.singles.SystemSettings?.currency as string) || 'USD'
  )?.decimals ?? 2;

export function valuationMethodOf(fyo: Fyo): ValuationMethod {
  return (
    (fyo.singles.InventorySettings?.valuationMethod as ValuationMethod) ||
    ValuationMethod.FIFO
  );
}

export interface ValuedEntry {
  name: string;
  /** When it was posted, as stored; '' for one that isn't yet. */
  created: string;
  date: string;
  item: string;
  location: string;
  batch: string;
  serialNumber: string;
  quantity: number;
  /** Signed like the quantity. */
  value: Money;
  referenceType: string;
  referenceName: string;
  /** A linked purchase return's receipt: the lot its units come out of. */
  lot: string;
  /**
   * Issue 404: at average cost it can be for more units than its receipt has
   * here: what it took of other lots then.
   */
  others?: { source: string; quantity: number }[];
  /** A customer return's units put back into its shipment's lots (r12). */
  lots?: LotPart[];
  /** A value-only entry of a debit note (markNotes). */
  note?: boolean;
  /** Balance of this item, location and batch after the entry. */
  balanceQuantity: number;
  balanceValue: Money;
}

interface Layer {
  quantity: number;
  value: Money;
  /** The document that brought it in (`PurchaseReceipt:PREC-1001`). */
  source?: string;
  /**
   * Issue 281: the document that put these units here. A customer's return
   * puts them back into the receipt's lot (`source`), so it isn't that one.
   * In memory only: costsTaken.ts asks for it, and `layersAt`.
   */
  placedBy?: string;
  /** Issue 344: what it came in with, for a unit's price. In memory only. */
  came?: { quantity: number; value: Money };
  /** Issue 208: its value went to what was below 0 there. */
  levelled?: boolean;
  /**
   * Issue 221 S3: a purchase invoice's value-only entry changed it (its
   * discount on units still in stock, or since issue 287 its VAT). In memory
   * only: a debit note takes its units from these first.
   */
  lowered?: boolean;
  /** Issue 346: by an entry that says which units it is for. */
  named?: boolean;
  /** Issue 301: the first entry (YearMark) that changed it. In memory only. */
  movedBy?: string;
}

/**
 * Issue 333: a value-only entry not on its lots yet. A bill's amount was
 * split when it was entered: what the goods gone by then had of it went to
 * their cost, the rest is for the goods there. So its lots take it just
 * before the first row, in the order of days, that was entered after it. A
 * row dated later but entered before it, up to there, doesn't meet an amount
 * that its cost doesn't have, and leaves none on goods that aren't its own.
 * The stock's value counts it from its own day.
 */
interface Held {
  entered: number;
  lots: LotPart[];
  value: Money;
  note?: boolean;
}

interface KeyState {
  /** As the stock ledger has it. */
  quantity: Total;
  value: Money;
  layers: Layer[];
  /**
   * Issue 187: the ledger's quantity less the lots', so the two never part.
   * More than 0: float error dropped with a lot. Less: what an outflow still
   * wanted when the lots were used up. The next lot takes it up.
   */
  gap: Total;
  /**
   * Value with no goods: of receipts that only filled the gap, or left when
   * the last unit went (issue 208). The next lot takes it.
   */
  waiting: Money;
  /**
   * Issue 208: it, or a lot of it, was worth less than 0 at some time. Never
   * so: no goods of it can go out at a cost of 0 for that reason.
   */
  wasBelow?: boolean;
}

/** Issue 281: what an outflow took from a layer, unrounded. */
export interface Took {
  source?: string;
  placedBy?: string;
  quantity: number;
  value: Money;
  /** Issue 344: what its layer came in with. */
  came?: Layer['came'];
}

/** A part of a line's quantity, by the document that brought it in. */
export interface LotPart {
  source: string;
  quantity: number;
  /** Issue 301: on a value-only row of an entry that moves a year's part. */
  year?: YearMark;
  /**
   * Issue 323: of these units, those a debit note took back while they were
   * in stock. On the note's row (quantity 0) they keep their value; on the
   * row of their return to the supplier they go at it.
   */
  noted?: number;
  /**
   * Issue 379: on a goods return, so many units that debit notes named wait no
   * longer. Goods at the note's own price had left before it without a bill:
   * it took them for its own, and its units here are open at their price. Not
   * units of this return: a return of one unit can say it of several.
   */
  met?: number;
  /**
   * Issue 346: on a bill's value-only row, which units of the lot it is for,
   * when not its last ones: some of those have an earlier bill. In order,
   * each so many `units` with so many `behind` them in the lot. Counted from
   * the end, since what leaves is taken from the head. Units that a customer
   * brought back are counted apart, by the document that did (`back`).
   * Issue 337: on a goods return, the `noted` ones, of a bill's several lines.
   */
  at?: UnitsAt[];
  /**
   * Issue 337: on a goods return of a bill's several lines, which the others
   * are, those that no bill was for first. As `at`: before any of them went.
   */
  rest?: UnitsAt[];
  /**
   * Issue 358: on a goods return of goods that the receipt has at several
   * prices: the price of its line, when that is one of the receipt's. `rest`
   * are its units, and they went at their own worth.
   */
  own?: { price?: string };
  /** Issue 346: units it is for, where those in `quantity` are billed in part. */
  billed?: number;
  /**
   * Issue 346: on a goods return, of its units those that no bill was for:
   * they went back at the receipt's price, whatever they carried of a bill.
   * 0 (issue 337): a bill with several lines for the goods was for them all.
   */
  never?: number;
  /**
   * Issue 337: with `never`, after those units the rest went in the lot's order.
   * A return without it (v0.4.51) took all units without a part first.
   */
  inOrder?: true;
  /** Issue 346: the bill's line, on a bill beside another of its receipt. */
  line?: string;
  /**
   * Issue 379: on a bill's row: its lines were given their units by price. A
   * bill without this, at average cost, gave them out in the lines' order.
   */
  byPrice?: true;
  /**
   * Issue 421: on a bill's row: beside goods still to come, its lines put
   * their VAT on the goods that came. A bill without this put none on them.
   */
  vatByLine?: true;
  /** Issue 337: a debit note's row that only moves value (noteSwaps.ts). */
  swap?: SwapMark;
  /** Issue 404: on a goods return's row with 0 units (averageRest.ts). */
  average?: AverageMark;
}

/** Issue 404: where a return's difference to the average cost went. */
export interface AverageMark {
  account: string;
  costCenter?: string;
  project?: string;
  /** Units that stayed, and what they were worth then. */
  left: number;
  worth: string;
  /** Some goods were used, for several accounts or for other goods. */
  ask?: true;
}

export interface SwapMark {
  /** The note's line, and how many units (0 on the rows for each place). */
  line: number;
  units: number;
  /** What went on units that are gone, as debits. */
  gone?: SwapGone[];
  /** Of it, on goods sold: for a customer who brings them back. */
  sold?: SwapSold[];
  /** Only the rounding of a note in another currency (noteCents.ts). */
  cents?: true;
}

export interface SwapSold {
  shipment: string;
  location: string;
  lot: string;
  amount: string;
}

export interface SwapGone {
  account: string;
  amount: string;
  costCenter?: string | null;
  project?: string | null;
}

/** Units of a receipt's lot at one place. */
export interface LotLeft {
  item: string;
  location: string;
  batch: string;
  left: number;
  /** In their order; `back`: the customer's return that brought them. */
  runs: { units: number; back?: string }[];
}

export interface UnitsAt {
  behind: number;
  units: number;
  back?: string;
}

/**
 * Issue 301: a bill's part for goods that left in a later year is moved there
 * by two entries. The first changes the value of exactly the units that
 * leave later: `after` of their lot leave before them. The second, dated in
 * the later year, changes the same units back before any leaves on its day.
 * Stored in the row's `lots`, which an older Pacioli keeps.
 */
export interface YearMark {
  /** The first entry's name, on the rows of both. */
  move: string;
  /** The bill or debit note: an older Pacioli drops the entry's link to it. */
  of?: string;
  part: 'first' | 'second';
  /** The day these units left, for the stock books. */
  left?: string;
  after?: number;
}

export const parseLots = (value: unknown): LotPart[] | undefined => {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(String(value)) as LotPart[];
    return Array.isArray(parsed) && parsed.length ? parsed : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Issue 337: whether a stock row of a debit note only moves value between the
 * lines' goods. It is for no units of the note, and has one lot part.
 */
export const isSwap = (lots?: LotPart[]) => lots?.[0]?.swap !== undefined;

/** The units of a goods return that its row names. */
const unitsOf = (l: LotPart): UnitsAt[] => [...(l.at ?? []), ...(l.rest ?? [])];

export const sourceOf = (referenceType: string, referenceName: string) =>
  `${referenceType}:${referenceName}`;

/** #63 (verifier-2 r62): `lots`' units, one per unit, split in order over `quantities`. */
export function splitLotsOverUnits(
  lots: LotPart[] | undefined | null,
  quantities: number[]
): (LotPart[] | null)[] {
  // Issue 337: a row that names its units is one row's.
  if (quantities.length === 1 && lots?.some((l) => l.at || l.rest))
    return [[...lots]];
  const units: string[] = [];
  const noted = new Set<number>();
  /** Issue 346: 1 for a unit that no bill was for, on rows that say it. */
  const never = new Map<number, number>();
  const inOrder = Boolean(lots?.some((l) => l.inOrder));
  const own = lots?.find((l) => l.own)?.own;
  /** Issue 337: which unit of the lot each one is, where the row says it. */
  const named = new Map<number, UnitsAt>();
  for (const l of lots ?? []) {
    const oneByOne = (runs: UnitsAt[] = []) =>
      runs.flatMap((r) =>
        Array.from({ length: r.units }, (_, i) => ({
          ...r,
          behind: r.behind + r.units - 1 - i,
          units: 1,
        }))
      );
    const ofNoted = oneByOne(l.at);
    const ofRest = oneByOne(l.rest);
    const went: UnitsAt[] = [];
    for (let i = 0; i < l.quantity; i++) {
      const isNoted = i < (l.noted ?? 0);
      const its = isNoted ? ofNoted[i] : ofRest[i - (l.noted ?? 0)];
      if (its) {
        // Each row takes its unit after the rows before it took theirs.
        const less = went.filter(
          (x) => x.back === its.back && x.behind < its.behind
        );
        named.set(units.length, { ...its, behind: its.behind - less.length });
        went.push(its);
      }
      if (isNoted) noted.add(units.length);
      // As a return takes them: the noted ones, these, the billed ones.
      const after = i - (l.noted ?? 0);
      if (l.never !== undefined)
        never.set(units.length, after >= 0 && after < l.never ? 1 : 0);
      units.push(l.source);
    }
  }
  let at = 0;
  return quantities.map((q) => {
    const mine = units.slice(at, at + Math.abs(q));
    const out: LotPart[] = [];
    for (const [i, source] of mine.entries()) {
      let last = out[out.length - 1];
      if (last?.source === source) last.quantity += 1;
      else out.push((last = { source, quantity: 1 }));
      if (noted.has(at + i)) last.noted = (last.noted ?? 0) + 1;
      const its = named.get(at + i);
      const as = noted.has(at + i) ? 'at' : 'rest';
      if (its) last[as] = [...(last[as] ?? []), its];
      if (own) last.own = own;
      const n = never.get(at + i);
      if (n !== undefined) last.never = (last.never ?? 0) + n;
      if (n !== undefined && inOrder) last.inOrder = true;
    }
    at += Math.abs(q);
    return out.length ? out : null;
  });
}

/**
 * #63 (verifier-2 r62): each stock ledger row's own lots. A serial-numbered
 * line has one row per unit, and before this each row stored the whole
 * line's lots: such rows (one document, item, location and batch, 1 unit
 * each, the same lots adding up to their count) get their own units, in
 * order. Any other row's lots are capped at its own quantity.
 */
export function lotsByRow(
  rows: Record<string, unknown>[]
): (LotPart[] | undefined)[] {
  const out: (LotPart[] | undefined)[] = rows.map((r) => {
    const lots = parseLots(r.lots);
    if (!lots) return undefined;
    // Issue 221: a value-only entry (quantity 0) names the units it lowers;
    // there is no quantity to cap them at.
    if (Number(r.quantity) === 0) return lots.map((l) => ({ ...l }));
    return takeLots(
      lots.map((l) => ({ ...l })),
      Math.abs(Number(r.quantity))
    );
  });
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => {
    if (!r.lots || Math.abs(Number(r.quantity)) !== 1) return;
    const g = [
      r.referenceType,
      r.referenceName,
      r.item,
      r.location,
      r.batch ?? '',
      Number(r.quantity) < 0 ? '-' : '+',
      String(r.lots),
    ].join('\u0000');
    groups.set(g, [...(groups.get(g) ?? []), i]);
  });
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const lots = parseLots(rows[members[0]].lots) ?? [];
    if (lots.reduce((a, l) => a + l.quantity, 0) !== members.length) continue;
    const split = splitLotsOverUnits(
      lots,
      members.map(() => 1)
    );
    members.forEach((m, j) => (out[m] = split[j] ?? undefined));
  }
  return out;
}

export const keyOf = (item: string, location: string, batch?: string | null) =>
  `${item}\u0000${location}\u0000${batch ?? ''}`;

/**
 * Pacioli (#21, lead r11 item 7 condition 1): a batch is projected in
 * posting order. While `withPendingStockEntries` runs, the stock entries of
 * the batch's earlier drafts count as posted (after every posted entry of
 * their date), so a later item's cost is what it will be when the batch
 * reaches it: two shipments of one item crossing a FIFO lot, or a till's
 * tenth sale of an item. Nothing is written. As withPendingForeignRows
 * (models/baseModels/JournalEntry/foreignCurrency.ts) for book rates.
 */
export interface PendingStockEntry {
  date: string;
  item: string;
  location: string;
  batch: string;
  serialNumber: string;
  quantity: number;
  /** Signed like the quantity. */
  value: Money;
  referenceType: string;
  referenceName: string;
  lot: string;
  lots?: LotPart[];
  /** Why it goes out at a cost of 0, where value below 0 is why (208). */
  nothing?: WhyNothing;
}

const pendingStock = new WeakMap<Fyo, PendingStockEntry[]>();

/** Runs `fn` with `entries` counted in every stock read of `fyo`. */
export async function withPendingStockEntries<T>(
  fyo: Fyo,
  entries: PendingStockEntry[],
  fn: () => Promise<T>
): Promise<T> {
  const before = pendingStock.get(fyo);
  pendingStock.set(fyo, entries);
  try {
    return await fn();
  } finally {
    if (before) {
      pendingStock.set(fyo, before);
    } else {
      pendingStock.delete(fyo);
    }
  }
}

/** Issue 440: the stock entries that count as posted now, in their order. */
export const pendingEntries = (fyo: Fyo): PendingStockEntry[] =>
  pendingStock.get(fyo) ?? [];

/** Issue 364: the documents of a type whose entries count as posted now. */
export const pendingDocuments = (fyo: Fyo, schemaName: string): Set<string> =>
  new Set(
    (pendingStock.get(fyo) ?? [])
      .filter((e) => e.referenceType === schemaName)
      .map((e) => e.referenceName)
  );

/**
 * The stock entries a stock draft would write (Shipment, PurchaseReceipt,
 * StockMovement), valued as it would post now (within any projection);
 * none for another document.
 */
export async function pendingStockEntriesOf(
  doc: Doc
): Promise<PendingStockEntry[]> {
  const getLines = (
    doc as unknown as { _getTransferDetails?: () => TransferLine[] }
  )._getTransferDetails;
  if (
    ![
      ModelNameEnum.Shipment,
      ModelNameEnum.PurchaseReceipt,
      ModelNameEnum.StockMovement,
    ].includes(doc.schemaName as ModelNameEnum) ||
    typeof getLines !== 'function'
  ) {
    return [];
  }
  const lines = getLines.call(doc);
  const values = await documentLineValues(doc, lines);
  const date =
    storedCalendarDate(doc.date as Date | string) ?? companyTodaySync(doc.fyo);
  const out: PendingStockEntry[] = [];
  const zero = doc.fyo.pesa(0);
  for (const [i, line] of lines.entries()) {
    const v = values[i];
    const q = Number(line.quantity ?? 0);
    const base = {
      date,
      item: line.item,
      batch: line.batch ?? '',
      serialNumber: line.serialNumber ?? '',
      referenceType: doc.schemaName,
      referenceName: String(doc.name ?? ''),
    };
    if (line.fromLocation && q) {
      out.push({
        ...base,
        location: line.fromLocation,
        quantity: -q,
        value: -q < 0 ? (v.out ?? zero).neg() : v.in ?? zero,
        lot: '',
        // A return's lots put back, or (#63) the lots an outflow took.
        ...(v.lots?.length ? { lots: v.lots } : {}),
        ...(q > 0 && v.nothing ? { nothing: v.nothing } : {}),
      });
    }
    if (line.toLocation && q) {
      out.push({
        ...base,
        location: line.toLocation,
        quantity: q,
        value: q > 0 ? v.in ?? zero : (v.out ?? zero).neg(),
        lot: q < 0 ? v.lot ?? '' : '',
        // #63: an unlinked purchase return's lots taken (not a transfer's
        // inward side, which takes none).
        ...(q < 0 && v.lots?.length ? { lots: v.lots } : {}),
        ...(q < 0 && v.nothing ? { nothing: v.nothing } : {}),
      });
    }
    if (v.rest)
      out.push({
        ...base,
        location: v.rest.location,
        serialNumber: '',
        quantity: 0,
        value: v.rest.amount.neg(),
        lot: '',
        lots: averageLots(doc, v.rest),
      });
  }
  return out;
}

/**
 * The live stock ledger entries, in valuation order: all of them, or
 * (issue 218) those of `items` only. Costs are kept by item, location and
 * batch, so another item's entries change nothing of theirs.
 */
export async function rawEntries(
  fyo: Fyo,
  items?: string[],
  /** Issue 488: only what was entered before this time, drafts not. */
  before?: string
) {
  const all: Record<string, unknown>[] = await stockEntriesInOrder(
    fyo,
    [
      'item',
      'location',
      'batch',
      'serialNumber',
      'quantity',
      'rate',
      'value',
      'referenceType',
      'referenceName',
      'lot',
      'lots',
    ],
    // No goods: no entries (an empty "in" is left to no database).
    items ? { item: ['in', items.length ? items : ['']] } : {}
  );
  const rows = before ? all.filter((r) => String(r.created) < before) : all;
  // A batch's earlier drafts (withPendingStockEntries), after the posted
  // entries of their date.
  const drafts = before ? [] : pendingStock.get(fyo) ?? [];
  for (const [n, e] of drafts.entries()) {
    if (items && !items.includes(e.item)) continue;
    rows.push({
      name: `pending:${e.referenceType}:${e.referenceName}:${n}`,
      pending: true,
      date: e.date,
      item: e.item,
      location: e.location,
      batch: e.batch,
      serialNumber: e.serialNumber,
      quantity: e.quantity,
      rate: null,
      value: e.value.store,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      lot: e.lot,
      lots: e.lots ? JSON.stringify(e.lots) : null,
    });
  }
  const own = lotsByRow(rows);
  rows.forEach((r, i) => {
    r.lots = own[i] ? JSON.stringify(own[i]) : null;
  });
  await markNotes(fyo, rows);
  return inStockOrder(rows, await stockDatesUpdatedAt(fyo));
}

/**
 * Issue 287: `note` on each value-only row of a purchase invoice: whether a
 * debit note wrote it. Its sign can't tell since a bill may raise its goods
 * by their VAT and lower them by a discount. Looked up once per read, so
 * older rows have it too.
 */
async function markNotes(fyo: Fyo, rows: Record<string, unknown>[]) {
  // Issue 346: a goods return's entry goes on units as a bill's does.
  for (const r of rows)
    if (
      Number(r.quantity) === 0 &&
      r.referenceType === ModelNameEnum.PurchaseReceipt
    )
      r.note = false;
  const mine = rows.filter(
    (r) =>
      Number(r.quantity) === 0 &&
      r.referenceType === ModelNameEnum.PurchaseInvoice
  );
  if (!mine.length) return;
  const names = [...new Set(mine.map((r) => String(r.referenceName)))];
  const notes = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['name', 'returnAgainst'],
        filters: { name: ['in', names] },
      })) as { name: string; returnAgainst?: string | null }[]
    ).flatMap((r) => (r.returnAgainst ? [r.name] : []))
  );
  // Issue 337: one that names its units goes on those, as a bill's does.
  for (const r of mine)
    r.note = notes.has(String(r.referenceName)) && !isSwap(parseLots(r.lots));
}

export class Valuer {
  fyo: Fyo;
  method: ValuationMethod;
  decimals: number;
  states = new Map<string, KeyState>();
  /** By key, in the order they were entered. */
  held = new Map<string, Held[]>();
  /**
   * Issue 355: lots a value-only entry named more units of than were there, so
   * a part of its value went to other goods. In memory only, for
   * wrongAmountsProof.ts; no value goes by it.
   */
  readonly astray = new Set<string>();

  constructor(fyo: Fyo) {
    this.fyo = fyo;
    this.method = valuationMethodOf(fyo);
    this.decimals = decimalsOf(fyo);
  }

  round(v: Money) {
    return roundHalfAwayFromZero(v, this.decimals);
  }

  /**
   * A key's state, for a row entered at `entered` (as a number; default now):
   * the value-only entries entered before it are on their lots.
   */
  state(key: string, entered?: number): KeyState {
    const s = this.balance(key);
    const held = this.held.get(key);
    if (!held) return s;
    const now = (h: Held) => !(Number(entered) < h.entered);
    const rest = held.filter((h) => !now(h));
    for (const h of held) if (now(h)) this.lower(s, h.lots, h.value, h.note);
    if (rest.length) this.held.set(key, rest);
    else this.held.delete(key);
    return s;
  }

  /** Every key's state, with nothing held. */
  settled(): Map<string, KeyState> {
    for (const key of [...this.held.keys()]) this.state(key);
    return this.states;
  }

  /** Its quantity and value; the lots may lack what is held. */
  balance(key: string): KeyState {
    let s = this.states.get(key);
    if (!s) {
      s = {
        quantity: new Total(),
        value: this.fyo.pesa(0),
        layers: [],
        gap: new Total(),
        waiting: this.fyo.pesa(0),
      };
      this.states.set(key, s);
    }
    return s;
  }

  /** `part` of `whole` units' value (not rounded). */
  share(value: Money, part: number, whole: number): Money {
    return value.mul(quantityText(part)).div(quantityText(whole));
  }

  /** The cost of taking `quantity` out, by the method (not applied). */
  cost(key: string, quantity: number, entered?: number): Money {
    const s = this.state(key, entered);
    const zero = this.fyo.pesa(0);
    const worth = (this.held.get(key) ?? []).reduce(
      (a, h) => a.sub(h.value),
      s.value
    );
    const held = s.quantity.value;
    // Stock worth less than 0 (an older version's) goes out at 0, the last
    // unit too: what is below 0 waits for the next goods (issue 208).
    if (quantity <= 0 || held <= 0 || worth.isNegative()) {
      return zero;
    }
    if (takeOf(quantity, held) === held) {
      // All that is left: exactly its value (more is not available; the
      // stock manager refuses it). Rounded: what later outflows hold was set
      // aside to a fraction of a cent (reserve), so what is left may have one
      // (issue 187).
      return this.round(worth);
    }
    if (this.method === ValuationMethod.MovingAverage) {
      return this.round(this.share(worth, quantity, held));
    }
    let left = quantity;
    let total = zero;
    for (const l of s.layers) {
      if (isNothing(left, quantity)) break;
      const take = takeOf(left, l.quantity);
      total = total.add(
        take === l.quantity ? l.value : this.share(l.value, take, l.quantity)
      );
      left -= take;
    }
    return this.round(total);
  }

  /** Why taking `quantity` out costs 0, where value below 0 is why (208). */
  whyNothing(
    key: string,
    quantity: number,
    entered?: number
  ): WhyNothing | null {
    const s = this.state(key, entered);
    if (s.quantity.value <= 0 || !this.cost(key, quantity, entered).isZero())
      return null;
    if (s.value.isNegative()) return { reason: 'BELOW_ZERO', worth: s.value };
    // A quantity so small that its cost rounds to 0 isn't what made up.
    if (this.method === ValuationMethod.MovingAverage && !s.value.isZero())
      return null;
    let left = quantity;
    for (const l of s.layers) {
      if (isNothing(left, quantity)) break;
      if (l.levelled && l.value.isZero())
        return { reason: 'MADE_UP', worth: null };
      left -= takeOf(left, l.quantity);
    }
    return null;
  }

  /** The units left in a lot (a receipt's layer) of this key. */
  lotRuns(key: string, source: string): LotLeft['runs'] {
    return this.state(key)
      .layers.filter((l) => l.source === source && l.quantity > 0)
      .map((l) => ({
        units: l.quantity,
        ...(l.placedBy && l.placedBy !== source ? { back: l.placedBy } : {}),
      }));
  }

  lotLeft(key: string, lot: string): number {
    return this.state(key)
      .layers.filter((l) => l.source === lot)
      .reduce((a, l) => a + l.quantity, 0);
  }

  /**
   * #63 (lead r47, fallback C): add `diff` to `layers` in proportion to
   * their value (by quantity when they hold none), rounded, the last taking
   * the rest. A negative difference no larger than their value leaves every
   * layer at 0 or more.
   */
  spread(layers: Layer[], diff: Money) {
    const total = layers.reduce((a, l) => a.add(l.value), this.fyo.pesa(0));
    const units = layers.reduce((a, l) => a + l.quantity, 0);
    let given = this.fyo.pesa(0);
    layers.forEach((l, i) => {
      const part =
        i === layers.length - 1
          ? diff.sub(given)
          : total.isZero()
          ? this.round(this.share(diff, l.quantity, units))
          : this.round(diff.mul(l.value.float).div(total.float));
      l.value = l.value.add(part);
      given = given.add(part);
    });
  }

  /**
   * Issue 221: what `quantity` units taken from the head of `lot`'s layers
   * are worth (as `apply` takes them for a linked purchase return), rounded.
   */
  lotHeadValue(
    key: string,
    lot: string,
    quantity: number,
    /** Issue 323: without so many billed units, taken before them. */
    noted = 0,
    /** Issue 346: how many of them no bill was for, where that is known. */
    never?: number,
    /** Issue 337: which units those before them are; they count, too. */
    at?: UnitsAt[] | null,
    inOrder = false
  ): Money {
    let left = quantity;
    let total = this.fyo.pesa(0);
    let before = at ? 0 : noted;
    const s = at ? this.copyOf(key) : this.state(key);
    if (at) {
      const its = this.layersAt(s, { source: lot, quantity: noted, at });
      total = its.reduce((a, l) => a.add(l.value), total);
      s.layers = s.layers.filter((l) => !its.includes(l));
    }
    for (const { layer, skip, most } of this.toSendBack(
      s,
      lot,
      never,
      inOrder
    )) {
      if (isNothing(left, quantity)) break;
      if (layer.quantity - skip <= 0) continue;
      const x = skip
        ? {
            ...layer,
            quantity: layer.quantity - skip,
            value: layer.value.sub(
              this.share(layer.value, skip, layer.quantity)
            ),
          }
        : layer;
      let l = x;
      if (before > 0 && x.lowered) {
        const gone = takeOf(before, x.quantity);
        before -= gone;
        if (gone === x.quantity) continue;
        l = {
          ...x,
          quantity: x.quantity - gone,
          value: x.value.sub(this.share(x.value, gone, x.quantity)),
        };
      }
      const take = takeOf(Math.min(left, most), l.quantity);
      total = total.add(
        take === l.quantity ? l.value : this.share(l.value, take, l.quantity)
      );
      left -= take;
    }
    return this.round(total);
  }

  /** Issue 337: what those units of `lot` are worth, rounded. */
  valueAt(key: string, lot: string, at: UnitsAt[]): Money {
    const its = this.layersAt(this.copyOf(key), {
      source: lot,
      quantity: 0,
      at,
    });
    return this.round(its.reduce((a, l) => a.add(l.value), this.fyo.pesa(0)));
  }

  /** Issue 379: of `lot`, what is there without `units` worth `value`. */
  staysOf(
    key: string,
    lot: string,
    units: number,
    value: Money,
    { rate }: { rate: Money }
  ): { units: number; value: Money; rate: Money } {
    const its = this.state(key).layers.filter((l) => l.source === lot);
    const all = its.reduce((a, l) => a + l.quantity, 0);
    const worth = its.reduce((a, l) => a.add(l.value), this.fyo.pesa(0));
    return {
      units: Math.round((all - units) * 1e6) / 1e6,
      value: worth.sub(value),
      rate,
    };
  }

  copyOf(key: string, entered?: number): KeyState {
    const s = this.state(key, entered);
    return {
      quantity: s.quantity.copy(),
      value: s.value,
      layers: s.layers.map((l) => ({ ...l })),
      gap: s.gap.copy(),
      waiting: s.waiting,
    };
  }

  /**
   * #63: set aside up to `quantity` units of `source`'s layers (with their
   * value), claimed by a later-dated outflow's record, so a back-dated
   * document doesn't take them too. For costing only.
   */
  reserve(key: string, source: string, quantity: number): number {
    const s = this.state(key);
    let left = quantity;
    for (const l of s.layers) {
      if (isNothing(left, quantity)) break;
      if (l.source !== source || l.quantity <= 0) continue;
      const take = takeOf(left, l.quantity);
      const part =
        take === l.quantity ? l.value : this.share(l.value, take, l.quantity);
      l.quantity -= take;
      l.value = l.value.sub(part);
      s.quantity.add(-take);
      s.value = s.value.sub(part);
      left -= take;
    }
    s.layers = s.layers.filter((l) => l.quantity > 0);
    return quantity - left;
  }

  /**
   * Apply an entry with its (signed) value. An inward entry is a layer
   * from `source`; an outward one takes from the head, or from `lot`'s
   * layers first (a linked purchase return, lead r10 item 1).
   */
  apply(
    key: string,
    quantity: number,
    value: Money,
    opts: {
      source?: string;
      lot?: string;
      lots?: LotPart[];
      /** The line being costed now: it took exactly the head (#63). */
      costing?: boolean;
      /** A value-only entry of a debit note (markNotes). */
      note?: boolean;
      /** Issue 281: filled with what an outflow takes, by who put it there. */
      took?: Took[];
      /** When it was entered; default now (a draft). */
      entered?: number;
    } = {}
  ): LotPart[] {
    // A year's pair (issue 301) names units by their place on its own day.
    // Issue 404's needs no others held back: at average cost only the sum
    // counts, so `!isRest` in `holds` says it and changes no figure.
    const isRest = !quantity && isAverageRest(opts.lots);
    const holds =
      !quantity &&
      !isRest &&
      Boolean(opts.lots?.length) &&
      !Number.isNaN(Number(opts.entered)) &&
      !opts.lots?.some((l) => l.year || l.noted);
    const s = holds ? this.balance(key) : this.state(key, opts.entered);
    const taken: LotPart[] = [];
    if (quantity > 0) {
      // Lead r12 item 2: units back into the lots they were taken from
      // (a customer return), its value split by quantity; the rest (none
      // recorded) is a layer of this document.
      let rest = quantity;
      let restValue = value;
      const parts = (opts.lots ?? []).filter((l) => l.quantity > 0);
      for (const [i, l] of parts.entries()) {
        if (isNothing(rest, quantity)) break;
        const q = isNothing(rest - l.quantity, quantity) ? rest : l.quantity;
        const last = i === parts.length - 1 && q === rest;
        const part = last
          ? restValue
          : this.round(this.share(value, q, quantity));
        s.layers.push({
          quantity: q,
          value: part,
          source: l.source,
          placedBy: opts.source,
        });
        rest -= q;
        restValue = restValue.sub(part);
      }
      if (rest > 0 && (!parts.length || !isNothing(rest, quantity))) {
        s.layers.push({
          quantity: rest,
          value: restValue,
          source: opts.source,
          placedBy: opts.source,
          came: { quantity: rest, value: restValue },
        });
      }
      this.settle(s);
    } else if (quantity < 0) {
      let left = -quantity;
      let removed = this.fyo.pesa(0);
      let last: Layer | undefined;
      const takeFrom = (l: Layer, most: number) => {
        const wants = Math.min(left, most);
        if (isNothing(wants, -quantity) || l.quantity <= 0) return 0;
        const take = takeOf(wants, l.quantity);
        const part =
          take === l.quantity ? l.value : this.share(l.value, take, l.quantity);
        l.quantity -= take;
        l.value = l.value.sub(part);
        removed = removed.add(part);
        left -= take;
        s.gap.add(take);
        last = l;
        opts.took?.push({
          source: l.source,
          placedBy: l.placedBy,
          quantity: take,
          value: part,
          came: l.came,
        });
        if (l.source) {
          // Recorded as wanted: float error isn't goods.
          const gave = Math.min(wants, take);
          const t = taken.find((x) => x.source === l.source);
          if (t) t.quantity += gave;
          else taken.push({ source: l.source, quantity: gave });
        }
        return take;
      };
      // A linked purchase return: its receipt's lot first (lead r10).
      if (opts.lot) {
        // Issue 323: of it, billed units that a debit note took back.
        const its = opts.lots?.find((x) => x.source === opts.lot);
        let noted = its?.noted ?? 0;
        if (its?.rest)
          for (const l of this.layersAt(s, { ...its, at: unitsOf(its) }))
            takeFrom(l, Infinity);
        else if (its?.at)
          for (const l of this.layersAt(s, its)) noted -= takeFrom(l, noted);
        else if (noted > 0)
          for (const l of s.layers.filter((x) => x.source === opts.lot))
            if (l.lowered) noted -= takeFrom(l, noted);
        const says = (opts.lots ?? []).filter((x) => x.never !== undefined);
        const never = says.length
          ? says.reduce((a, x) => a + x.never!, 0)
          : undefined;
        const inOrder = says.some((x) => x.inOrder);
        for (const { layer, most } of this.toSendBack(
          s,
          opts.lot,
          never,
          inOrder
        ))
          takeFrom(layer, most);
      }
      // #63 (lead r47): an outflow takes again the lots it recorded when it
      // posted, so a receipt dated before it (back-dated since) is left in
      // stock, as the record says. Each lot at most as recorded.
      const recorded = (opts.lots ?? []).filter((x) => x.quantity > 0);
      const wanted = left;
      for (const part of recorded) {
        let most = part.quantity;
        for (const l of s.layers.filter((x) => x.source === part.source)) {
          most -= takeFrom(l, most);
        }
      }
      // Its record held: all it recorded (up to its quantity) was there.
      const recordTotal = recorded.reduce((a, x) => a + x.quantity, 0);
      const honoured =
        recorded.length > 0 &&
        !isShort(Math.min(wanted, recordTotal), wanted - left);
      // The rest (all of it for an outflow without a record): the head.
      for (const l of s.layers) {
        takeFrom(l, Infinity);
      }
      // The layers carry what the stored value took, so they keep adding
      // up to the balance value. With a record that held (or for the line
      // being costed) the difference is rounding: it stays with the layer
      // taken from while it has units. Without one (an outflow posted
      // before #63), or with one that couldn't be held (its lots taken by
      // an outflow back-dated before #63), the units taken aren't the ones
      // it valued: the difference is spread over what is left by value, so
      // no layer goes negative (lead r47, fallback C).
      const kept = s.layers.filter((l) => l.quantity > 0);
      const diff = removed.add(value);
      if (!diff.isZero() && kept.length) {
        const lastLayer = last;
        // A rounding residue is under one minor unit. More, even with the
        // record held, means the layers' values moved since it posted
        // (fallback C elsewhere): spread that too.
        const rounding = diff
          .abs()
          .lt(this.fyo.pesa(1).div(String(10 ** this.decimals)));
        if (opts.costing || (honoured && rounding)) {
          // As before #63: the layer taken from while it has units, else
          // the head.
          const to = lastLayer && lastLayer.quantity > 0 ? lastLayer : kept[0];
          to.value = to.value.add(diff);
        } else {
          this.spread(kept, diff);
        }
      } else if (!kept.length) {
        // All the stock is out. What its cost left behind (a document dated
        // back since, or value that waited for a lot) stays in the stock's
        // value, so the next lot has it (issue 208).
        s.waiting = s.waiting.add(diff);
      }
      s.layers = kept;
      this.level(s);
      s.gap.add(quantity);
    } else if (isRest) {
      // Issue 404: for all goods there alike; with none, what waited for them.
      if (s.layers.length) this.spread(s.layers, value);
      else s.waiting = s.waiting.add(value);
      this.level(s);
    } else if (opts.lots?.length) {
      // Issue 221: a value-only entry. No units move, so it stays out of the
      // gap and of settle.
      if (holds)
        this.held.set(
          key,
          [
            ...(this.held.get(key) ?? []),
            {
              entered: Number(opts.entered),
              lots: opts.lots,
              value,
              note: opts.note,
            },
          ].sort((a, b) => a.entered - b.entered)
        );
      else if (opts.lots.some((l) => l.year))
        this.moveYear(s, opts.lots, value);
      else if (!opts.lots.some((l) => l.noted))
        this.lower(s, opts.lots, value, opts.note);
    }
    s.quantity.add(quantity);
    s.value = s.value.add(value);
    if (s.value.isNegative()) s.wasBelow = true;
    return taken;
  }

  /**
   * Issue 221 (agreed with tz1): a value-only entry changes the value of
   * the **last** units of each lot it names (a purchase invoice's discount
   * on goods of its receipt still in stock), split off as a layer of their
   * own. The lot's earlier units keep their value: in a replay at the
   * invoice's date, units that leave later (from the head) are the ones
   * the invoice's cost-of-sales part already paid for. Under moving average
   * only the stock's value counts, but the layers are kept the same way, so
   * `lotLeft` and returns read them as before.
   *
   * Units of the lot not there at this point (a shipment dated back before
   * the invoice but posted after it took them) get their share in
   * `waiting`: it lowers what is there now, the first lot first (`level`),
   * so the stock's value and its lots still add up.
   *
   * Issue 287: `value` may be positive too: VAT the company can't deduct,
   * on the same last units. So who wrote it says what to do, not its sign;
   * rows read without that (`negativeStockLayers`) go by the sign as before.
   *
   * Issue 346: a row that says which units it is for (`at`) changes those.
   */
  lower(
    s: KeyState,
    lots: LotPart[],
    value: Money,
    note = value.isPositive() && !value.isZero()
  ) {
    const zero = this.fyo.pesa(0);
    if (note) {
      const rest = this.raise(s, lots, value);
      if (!rest.length) return;
      lots = rest.map((r) => r.part);
      value = rest.reduce((a, r) => a.add(r.value), zero);
    }
    const parts = lots.filter((l) => l.quantity > 0);
    const units = parts.reduce((a, l) => a + l.quantity, 0);
    if (!units) return;
    let given = zero;
    parts.forEach((part, pi) => {
      const partValue =
        pi === parts.length - 1
          ? value.sub(given)
          : this.share(value, part.quantity, units);
      given = given.add(partValue);
      let want = part.quantity;
      const tail: Layer[] = part.at ? this.layersAt(s, part) : [];
      if (part.at) want -= tail.reduce((a, l) => a + l.quantity, 0);
      for (let i = s.layers.length - 1; i >= 0 && !part.at; i--) {
        if (isNothing(want, part.quantity)) break;
        const l = s.layers[i];
        if (l.source !== part.source || l.quantity <= 0) continue;
        const take = takeOf(want, l.quantity);
        if (take === l.quantity) {
          tail.unshift(l);
        } else {
          const v = this.share(l.value, take, l.quantity);
          const t: Layer = { ...l, quantity: take, value: v };
          l.quantity -= take;
          l.value = l.value.sub(v);
          s.layers.splice(i + 1, 0, t);
          tail.unshift(t);
        }
        want -= take;
      }
      const found = isNothing(want, part.quantity)
        ? part.quantity
        : part.quantity - want;
      const here =
        found === part.quantity
          ? partValue
          : this.share(partValue, found, part.quantity);
      s.waiting = s.waiting.add(partValue.sub(here));
      if (!partValue.eq(here)) this.astray.add(part.source);
      let put = zero;
      tail.forEach((l, j) => {
        const p =
          j === tail.length - 1
            ? here.sub(put)
            : this.share(here, l.quantity, found);
        l.value = l.value.add(p);
        if (!note && !part.swap) l.lowered = true;
        if (part.at && !part.swap) l.named = true;
        put = put.add(p);
      });
    });
    this.level(s);
  }

  /**
   * Issue 301: a value-only entry of a pair (YearMark). The first changes
   * units inside their lot, the second only those the first changed. What
   * finds no units waits as in `lower`, so the stock's value still adds up.
   */
  moveYear(s: KeyState, lots: LotPart[], value: Money) {
    const zero = this.fyo.pesa(0);
    const parts = lots.filter((l) => l.quantity > 0 && l.year);
    const units = parts.reduce((a, l) => a + l.quantity, 0);
    if (!units) return;
    let given = zero;
    parts.forEach((part, pi) => {
      const mark = part.year!;
      const partValue =
        pi === parts.length - 1
          ? value.sub(given)
          : this.share(value, part.quantity, units);
      given = given.add(partValue);
      let skip = mark.part === 'first' ? mark.after ?? 0 : 0;
      let want = part.quantity;
      const mine: Layer[] = [];
      for (let i = 0; i < s.layers.length; i++) {
        if (isNothing(want, part.quantity)) break;
        const l = s.layers[i];
        if (l.source !== part.source || l.quantity <= 0) continue;
        if (mark.part === 'second' && l.movedBy !== mark.move) continue;
        if (skip > 0 && !isNothing(skip, part.quantity)) {
          const passed = takeOf(skip, l.quantity);
          skip -= passed;
          if (passed === l.quantity) continue;
          this.splitOff(s, i, passed);
          continue;
        }
        const take = takeOf(want, l.quantity);
        if (take < l.quantity) this.splitOff(s, i, take);
        mine.push(s.layers[i]);
        want -= take;
      }
      const found = isNothing(want, part.quantity)
        ? part.quantity
        : part.quantity - want;
      const here = !mine.length
        ? zero
        : found === part.quantity
        ? partValue
        : this.share(partValue, found, part.quantity);
      s.waiting = s.waiting.add(partValue.sub(here));
      let put = zero;
      mine.forEach((l, j) => {
        const p =
          j === mine.length - 1
            ? here.sub(put)
            : this.share(here, l.quantity, found);
        l.value = l.value.add(p);
        if (mark.part === 'first') l.movedBy = mark.move;
        else delete l.movedBy;
        put = put.add(p);
      });
    });
    this.level(s);
  }

  /**
   * A lot's layers as its receipt's return takes them: from the head, where
   * the units without a bill's part are. Issue 346: not where an entry named
   * its units, so there those without a part come first. Issue 337: only as
   * many as the return says no bill was for (`never`), then in their order: a
   * line without VAT has no part, and is billed all the same. `inOrder`: the
   * return says so; one from v0.4.51 is read as it posted.
   * `skip`: units of the layer that are in the list before.
   */
  private toSendBack(
    s: KeyState,
    lot: string,
    never?: number,
    inOrder = false
  ): { layer: Layer; skip: number; most: number }[] {
    const own = s.layers.filter((l) => l.source === lot);
    const whole = (layer: Layer) => ({ layer, skip: 0, most: Infinity });
    const plain = own.filter((l) => !l.lowered);
    if (never === undefined) {
      if (!own.some((l) => l.named)) return own.map(whole);
    }
    if (never === undefined || (never > 0 && !inOrder))
      return [...plain, ...own.filter((l) => l.lowered)].map(whole);
    const out: ReturnType<typeof whole>[] = [];
    const first = new Map<Layer, number>();
    let left = never;
    for (const layer of plain) {
      const most = Math.min(left, layer.quantity);
      if (!(most > 0)) continue;
      left = Math.round((left - most) * 1e6) / 1e6;
      first.set(layer, most);
      out.push({ layer, skip: 0, most });
    }
    for (const layer of own)
      out.push({ ...whole(layer), skip: first.get(layer) ?? 0 });
    return out;
  }

  /**
   * Issue 346: the units `part.at` names, each layer split off as needed. The
   * receipt's own units are counted from the last one, and those of each
   * customer's return apart: it may be entered or dated on either side of the
   * bill. One that isn't there yet has its share in `waiting`, as any units
   * not there: the next goods to come in take it, or the last to leave.
   */
  private layersAt(s: KeyState, part: LotPart): Layer[] {
    const out: Layer[] = [];
    for (const back of new Set(part.at!.map((x) => x.back)))
      out.push(...this.layersOf(s, part, back));
    return s.layers.filter((l) => out.includes(l));
  }

  private layersOf(s: KeyState, part: LotPart, back?: string): Layer[] {
    const out: Layer[] = [];
    let passed = 0;
    let i = s.layers.length - 1;
    const mine = (l: Layer) =>
      l.source === part.source &&
      (back ? l.placedBy === back : (l.placedBy ?? l.source) === l.source);
    for (const { behind, units } of part
      .at!.filter((x) => x.back === back)
      .sort((a, b) => a.behind - b.behind)) {
      let want = units;
      while (i >= 0 && !isNothing(want, units)) {
        const l = s.layers[i];
        if (!mine(l) || l.quantity <= 0) {
          i--;
          continue;
        }
        const skip = behind - passed;
        if (skip > 0 && !isNothing(skip, l.quantity)) {
          const by = takeOf(skip, l.quantity);
          passed += by;
          // Its last units are passed: they become a layer behind it.
          if (by === l.quantity) i--;
          else this.splitOff(s, i, l.quantity - by);
          continue;
        }
        const take = takeOf(want, l.quantity);
        if (take < l.quantity) {
          this.splitOff(s, i, l.quantity - take);
          out.push(s.layers[i + 1]);
        } else {
          out.push(l);
          i--;
        }
        passed += take;
        want -= take;
      }
    }
    return out;
  }

  /** Splits `quantity` units off the head of layer `i`, as layer `i`. */
  private splitOff(s: KeyState, i: number, quantity: number) {
    const l = s.layers[i];
    const value = this.share(l.value, quantity, l.quantity);
    s.layers.splice(i, 0, { ...l, quantity, value });
    l.quantity -= quantity;
    l.value = l.value.sub(value);
  }

  /**
   * Issue 221 S3: a debit note's value-only entry puts a discount back onto
   * units it takes back at the receipt's rate (or takes their VAT off, issue
   * 287): the lot's **first** lowered units, so the units not yet invoiced stay at
   * the lot's head, where a receipt return takes them. Gives back what it
   * found no lowered units for (an older ledger), for `lower`'s tail rule.
   */
  raise(
    s: KeyState,
    lots: LotPart[],
    value: Money
  ): { part: LotPart; value: Money }[] {
    const zero = this.fyo.pesa(0);
    const parts = lots.filter((l) => l.quantity > 0);
    const units = parts.reduce((a, l) => a + l.quantity, 0);
    const rest: { part: LotPart; value: Money }[] = [];
    if (!units) return rest;
    let given = zero;
    parts.forEach((part, pi) => {
      const partValue =
        pi === parts.length - 1
          ? value.sub(given)
          : this.share(value, part.quantity, units);
      given = given.add(partValue);
      let want = part.quantity;
      const head: Layer[] = [];
      for (let i = 0; i < s.layers.length; i++) {
        if (isNothing(want, part.quantity)) break;
        const l = s.layers[i];
        if (l.source !== part.source || l.quantity <= 0 || !l.lowered) continue;
        const take = takeOf(want, l.quantity);
        if (take === l.quantity) head.push(l);
        else {
          const v = this.share(l.value, take, l.quantity);
          const t: Layer = { ...l, quantity: take, value: v };
          l.quantity -= take;
          l.value = l.value.sub(v);
          s.layers.splice(i, 0, t);
          head.push(t);
          i++;
        }
        want -= take;
      }
      const found = isNothing(want, part.quantity)
        ? part.quantity
        : part.quantity - want;
      const here = !head.length
        ? zero
        : found === part.quantity
        ? partValue
        : this.share(partValue, found, part.quantity);
      let put = zero;
      head.forEach((l, j) => {
        const p =
          j === head.length - 1
            ? here.sub(put)
            : this.share(here, l.quantity, found);
        l.value = l.value.add(p);
        delete l.lowered;
        put = put.add(p);
      });
      if (found < part.quantity)
        rest.push({
          part: {
            ...part,
            quantity: part.quantity - (head.length ? found : 0),
          },
          value: partValue.sub(here),
        });
    });
    return rest;
  }

  /**
   * Issue 208: no lot is worth less than 0, so no outflow costs less than 0.
   * What is below 0 comes off the lots down to 0, the first one first; the
   * remainder waits for the next goods. The lots and what waits still add up
   * to the stock's value.
   */
  level(s: KeyState) {
    const zero = this.fyo.pesa(0);
    for (const l of s.layers) {
      if (!l.value.isNegative()) continue;
      s.waiting = s.waiting.add(l.value);
      l.value = zero;
      l.levelled = true;
      s.wasBelow = true;
    }
    for (const l of s.layers) {
      if (!s.waiting.isNegative()) return;
      if (l.value.isZero()) continue;
      const both = l.value.add(s.waiting);
      l.levelled = true;
      l.value = both.isNegative() ? zero : both;
      s.waiting = both.isNegative() ? both : zero;
    }
  }

  /**
   * Issue 187: the lot just brought in takes up the gap, and keeps its whole
   * value. One no larger than what is owed makes no lot: its value waits for
   * the next. A gap of SHORT or more is stock really taken below zero, which
   * the check refuses (posted before it was: issue 194): left as it was.
   */
  settle(s: KeyState) {
    const lot = s.layers.at(-1);
    const gap = s.gap.exact;
    if (!lot || gap <= -SHORT) return;
    const quantity = lot.quantity + gap;
    if (isNothing(quantity, lot.quantity)) {
      s.layers.pop();
      s.waiting = s.waiting.add(lot.value);
      s.gap = new Total(quantity);
      return;
    }
    lot.quantity = quantity;
    if (s.waiting.isPositive()) {
      lot.value = lot.value.add(s.waiting);
      s.waiting = this.fyo.pesa(0);
    }
    // The other lots are level already.
    if (s.waiting.isNegative() || lot.value.isNegative()) this.level(s);
    s.gap = new Total();
  }
}

/**
 * Issue 218: a stock ledger entry whose stored figure can't be read. Every
 * read of the whole stock (the stock balance, the tie to the ledger, the
 * reports) and every document with these goods stops on it and names it;
 * other goods' documents don't read it. A plain Error, as pesa's was before:
 * not a rule of the books (a ValidationError reads as valuation refusing a
 * draft, and some callers take that as "nothing to say").
 */
function unreadableEntry(r: Record<string, unknown>, field: string) {
  const where = `${String(r.item)} in ${String(r.location)}`;
  return new Error(
    `Stock entry ${String(r.name)} (${where}, from ${String(
      r.referenceType
    )} ${String(
      r.referenceName
    )}) has a ${field} that can't be read: ${JSON.stringify(
      r[field]
    )}. Stock costs of ${String(
      r.item
    )} can't be worked out until it is repaired, and nothing was changed. The company file needs repairing there: ask whoever supports your Pacioli.`
  );
}

/** `r[field]` as money, or the entry named (issue 218). */
function readMoney(fyo: Fyo, r: Record<string, unknown>, field: string): Money {
  try {
    return fyo.pesa(String(r[field] ?? 0));
  } catch {
    throw unreadableEntry(r, field);
  }
}

/** Applies one stock ledger row (as rawEntries gives it) to `v`. */
export function replayRow(
  v: Valuer,
  r: Record<string, unknown>,
  /** Issue 281: filled with what it takes. */
  took?: Took[]
) {
  const item = String(r.item);
  const location = String(r.location);
  const batch = (r.batch as string) || '';
  const quantity = Number(r.quantity);
  if (!Number.isFinite(quantity)) throw unreadableEntry(r, 'quantity');
  const key = keyOf(item, location, batch);
  let value: Money;
  if (r.value !== null && r.value !== undefined && r.value !== '') {
    value = readMoney(v.fyo, r, 'value');
  } else if (quantity > 0) {
    value = v.round(readMoney(v.fyo, r, 'rate').mul(quantityText(quantity)));
  } else {
    value = v.cost(key, -quantity, enteredAt(r)).neg();
  }
  const lot = (r.lot as string) || '';
  // A customer return's lots put back; #63: an outflow's lots taken.
  const lots = parseLots(r.lots);
  v.apply(key, quantity, value, {
    source: sourceOf(String(r.referenceType), String(r.referenceName)),
    lot: lot ? sourceOf(ModelNameEnum.PurchaseReceipt, lot) : undefined,
    lots,
    note: r.note as boolean | undefined,
    took,
    entered: enteredAt(r),
  });
  return { item, location, batch, quantity, key, value, lot, lots };
}

/**
 * Issue 221: the units of `source`'s lot (`PurchaseReceipt:<name>`) still
 * in stock after every live entry of `items`, by item, location and batch.
 */
export async function receiptLotsLeft(
  fyo: Fyo,
  items: string[],
  source: string,
  /** Issue 221: at the end of this day (YYYY-MM-DD); default every row. */
  toDate = '9999-12-31',
  /** Issue 488: as it was before this time (`rawEntries`). */
  before?: string
): Promise<LotLeft[]> {
  const v = new Valuer(fyo);
  const seen = new Map<
    string,
    { item: string; location: string; batch: string }
  >();
  for (const r of await rawEntries(fyo, items, before)) {
    if (r.calendarDate > toDate) break;
    const { item, location, batch, key } = replayRow(v, r);
    if (!seen.has(key)) seen.set(key, { item, location, batch });
  }
  return [...seen.entries()].map(([key, where]) => ({
    ...where,
    left: v.lotLeft(key, source),
    runs: v.lotRuns(key, source),
  }));
}

/** An item's lots at a location (and batch), as the costs have them. */
export interface StockLots {
  key: string;
  /** As the stock ledger has it: the lots and the gap (issue 187). */
  quantity: number;
  gap: number;
  value: Money;
  waiting: Money;
  lots: { source?: string; quantity: number; value: Money }[];
}

/** Every item's lots after the whole stock ledger. Read-only. */
export async function stockLots(fyo: Fyo): Promise<StockLots[]> {
  const v = new Valuer(fyo);
  for (const r of await rawEntries(fyo)) replayRow(v, r);
  return [...v.settled()].map(([key, s]) => ({
    key,
    quantity: s.quantity.exact,
    gap: s.gap.exact,
    value: s.value,
    waiting: s.waiting,
    lots: s.layers.map((l) => ({ ...l })),
  }));
}

export interface NegativeStockLayer {
  item: string;
  location: string;
  batch: string;
  /** The units there, and what the stock is worth. */
  quantity: number;
  value: Money;
}

/**
 * #63 (lead r47): replays a company's stock ledger rows (`inStockOrder`)
 * by the rule above and lists each item, location and batch with goods whose
 * stock is worth less than nothing. They go out at a cost of 0, and what is
 * below 0 waits for the next goods (issue 208). For
 * `books:negative-stock-layers`; it reads only the rows it is given.
 */
export function negativeStockLayers(
  fyo: Fyo,
  rows: Record<string, unknown>[]
): NegativeStockLayer[] {
  const v = new Valuer(fyo);
  // As rawEntries reads them (verifier-2 r63 note 2): each row its own lots.
  const own = lotsByRow(rows);
  rows.forEach((r, i) =>
    replayRow(v, { ...r, lots: own[i] ? JSON.stringify(own[i]) : null })
  );
  const out: NegativeStockLayer[] = [];
  for (const [key, s] of v.settled()) {
    const quantity = s.layers.reduce((a, l) => a + l.quantity, 0);
    if (quantity <= 0 || !s.value.isNegative()) continue;
    const [item, location, batch] = key.split('\u0000');
    out.push({ item, location, batch, quantity, value: s.value });
  }
  return out.sort((a, b) =>
    `${a.item}\u0000${a.location}\u0000${a.batch}` <
    `${b.item}\u0000${b.location}\u0000${b.batch}`
      ? -1
      : 1
  );
}

/**
 * The live entries of `items` with the values they were posted with, in
 * valuation order. No costs are worked out again, unless one was posted
 * before values were stored.
 */
export async function storedEntries(
  fyo: Fyo,
  items: string[]
): Promise<StoredEntry[]> {
  const rows = await stockEntriesInOrder(
    fyo,
    [
      'item',
      'location',
      'batch',
      'quantity',
      'value',
      'referenceType',
      'referenceName',
    ],
    { item: ['in', items] }
  );
  const stored = (v: unknown) => v !== null && v !== undefined && v !== '';
  if (!rows.every((r) => stored(r.value))) {
    return (await valuedEntries(fyo)).filter((e) => items.includes(e.item));
  }
  return rows.map((r) => ({
    date: r.calendarDate,
    item: String(r.item),
    location: String(r.location),
    batch: (r.batch as string) || '',
    quantity: Number(r.quantity),
    value: readMoney(fyo, r, 'value'),
    referenceType: String(r.referenceType),
    referenceName: String(r.referenceName),
  }));
}

/**
 * Every live stock ledger entry to `toDate` (or all), valued, with the
 * balance of its item, location and batch after it.
 */
export async function valuedEntries(
  fyo: Fyo,
  toDate = '9999-12-31',
  /** Issue 218: those of these items only. */
  items?: string[],
  /** A new one of the caller's, for the stock after them. */
  v = new Valuer(fyo),
  /** Issue 488: as it was before this time (`rawEntries`). */
  before?: string
): Promise<ValuedEntry[]> {
  const out: ValuedEntry[] = [];
  for (const r of await rawEntries(fyo, items, before)) {
    if (r.calendarDate > toDate) break;
    const took: Took[] = [];
    const { item, location, batch, quantity, key, value, lot, lots } =
      replayRow(v, r, r.lot ? took : undefined);
    const s = v.balance(key);
    const own = lot && sourceOf(ModelNameEnum.PurchaseReceipt, lot);
    const others = took.flatMap(({ source, quantity }) =>
      source && source !== own ? [{ source, quantity }] : []
    );
    out.push({
      ...(others.length ? { others } : {}),
      name: String(r.name),
      created: String(r.created ?? ''),
      date: r.calendarDate,
      item,
      location,
      batch,
      serialNumber: (r.serialNumber as string) || '',
      quantity,
      value,
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      lot,
      ...(lots ? { lots } : {}),
      ...(r.note !== undefined ? { note: r.note as boolean } : {}),
      balanceQuantity: s.quantity.value,
      balanceValue: s.value,
    });
  }
  return out;
}

export interface TransferLine {
  item: string;
  rate?: Money;
  quantity: number;
  batch?: string;
  serialNumber?: string;
  fromLocation?: string;
  toLocation?: string;
  isReturn?: boolean;
}

/**
 * Why goods go out at a cost of 0 (issue 208): the stock there is worth less
 * than nothing (`worth`), or it was, and their value went to make up for it.
 */
export interface WhyNothing {
  reason: 'BELOW_ZERO' | 'MADE_UP';
  worth: Money | null;
}

/** Each line's value out of its "from" side and into its "to" side. */
export interface LineValues {
  out: Money | null;
  in: Money | null;
  /** A linked purchase return's receipt (stored on its entry as `lot`). */
  lot?: string | null;
  /**
   * Lead r12 item 2: a shipment's outward line records the lots (sources)
   * it took; a customer return linked to it puts its units back into those
   * lots (stored on the entry as `lots`, JSON).
   */
  lots?: LotPart[] | null;
  /** Issue 208: why the outflow costs 0, where value below 0 is why. */
  nothing?: WhyNothing;
  /**
   * Issue 221 S3: a receipt return's units taken as not yet invoiced (at
   * the receipt's rate) and as invoiced (at the rate less their discount).
   */
  receiptSplit?: {
    unbilled: number;
    billed: number;
    rate: Money;
    net: Money;
    /** Issue 337: what an invoiced one leaves at, when it goes by its line. */
    each?: Money;
  };
  /**
   * Issue 346: a receipt return's units that no bill was for: where the part
   * of a bill on them goes (neverBilledBack.ts), signed as a credit.
   */
  carried?: ReceiptDiscountPart[];
  /**
   * Issue 379, first in, first out: an older Pacioli would read this return
   * wrongly. A debit note had taken units off their bill before they went
   * back, or a part went to goods sold that it would look for in stock.
   */
  needsNewer?: true;
  /** Issue 421: by rounding, `out` and this together are the goods' own cost. */
  rounding?: Money;
  /** Issue 426: an older version would read what went back otherwise. */
  isInstead?: true;
  /** Issue 379: the same, of a version that knows no debit note that waits. */
  isHeld?: true;
  /** Issue 379: one that takes such goods at the receipt's average. */
  byNotes?: true;
  /** Issue 337: what it moves between the lines' goods (noteSwaps.ts). */
  swaps?: NoteSwap[];
  /** Issue 404: on its goods' last line, the difference to the average. */
  rest?: AverageRest;
}

interface ValueOptions {
  posting?: boolean;
  /** Only whether it would post: a refusal looks for no way on. */
  isTrial?: boolean;
  /** Issue 380: what posting leaves without goods, when there is no way. */
  onAlone?: (alone: WorthAlone | null) => void;
  /** Issue 426: a receipt whose goods can be of several places' prices. */
  onUnsure?: (receipt: string) => void;
}

/**
 * The values a document's lines will post, by the rule above, as at its
 * calendar date: the stock ledger replayed to that date (its own entries,
 * if any, left out), then its lines in order.
 */
export async function documentLineValues(
  doc: Doc,
  lines: TransferLine[],
  /**
   * #63: posting (submit) refuses an outflow that later records hold (lead
   * r52 (c)) or that leaves stock worth less than nothing (208); a preview
   * (a draft, an approval, a batch) never refuses, and where posting would,
   * it costs from all the stock there.
   */
  opts: ValueOptions = {}
): Promise<LineValues[]> {
  // Issue 415: by receipt and goods, all lines of a document go one way. Where
  // one can't go at its own price, the document is valued anew from the start.
  const notByOwn = new Set<string>();
  for (;;)
    try {
      return await lineValuesOf(doc, lines, opts, notByOwn);
    } catch (e) {
      if (!(e instanceof NotByOwnLines) || notByOwn.has(e.id)) throw e;
      notByOwn.add(e.id);
    }
}

/** Issue 415: a line whose units aren't worth what they came in at. */
class NotByOwnLines extends Error {
  constructor(readonly id: string) {
    super(`not at its own price: ${id}`);
  }
}

/** Rounded amounts that are less apart than this are the same. */
const leastOff = (decimals: number) => 5.5 * 10 ** -decimals;

async function lineValuesOf(
  doc: Doc,
  lines: TransferLine[],
  opts: ValueOptions,
  notByOwn: Set<string>
): Promise<LineValues[]> {
  const fyo = doc.fyo;
  const v = new Valuer(fyo);
  const date =
    storedCalendarDate(doc.date as Date | string) ?? companyTodaySync(doc.fyo);
  const later: ValuedEntry[] = [];
  const others: ValuedEntry[] = [];
  // Issue 344: what the sale that is returned took of each lot.
  const sold: SoldRow[] = [];
  const isSale = (e: ValuedEntry) =>
    Boolean(doc.isReturn && doc.returnAgainst) &&
    doc.schemaName === ModelNameEnum.Shipment &&
    v.method === ValuationMethod.FIFO &&
    e.referenceType === ModelNameEnum.Shipment &&
    e.referenceName === doc.returnAgainst &&
    e.quantity < 0;
  // Issue 218: only the entries of the document's own goods. Costs are kept
  // by item, location and batch, so other goods change nothing here, and
  // reading the whole stock ledger for each document made batches slow.
  const items = [...new Set(lines.map((l) => l.item).filter(Boolean))];
  for (const e of await valuedEntries(fyo, '9999-12-31', items)) {
    if (e.referenceType === doc.schemaName && e.referenceName === doc.name) {
      continue;
    }
    others.push(e);
    if (e.date > date) {
      later.push(e);
      continue;
    }
    const took: Took[] | undefined = isSale(e) ? [] : undefined;
    v.apply(keyOf(e.item, e.location, e.batch), e.quantity, e.value, {
      source: sourceOf(e.referenceType, e.referenceName),
      lot: e.lot ? sourceOf(ModelNameEnum.PurchaseReceipt, e.lot) : undefined,
      lots: e.lots,
      note: e.note,
      entered: enteredAt(e),
      took,
    });
    if (took)
      sold.push({
        item: e.item,
        location: e.location,
        batch: e.batch,
        value: e.value.neg(),
        created: String(e.created ?? ''),
        lots: e.lots ?? [],
        took,
      });
  }
  // #63 (lead r47, by the record), FIFO only: a later-dated outflow posted
  // already keeps the lots it recorded; a document dated before it
  // (back-dated) takes only what that leaves. Lead r52 (c): when what's
  // left can't cover its lines, it is refused, naming the later outflows:
  // taking their units would value them twice (and reposting them is not
  // done). Lead r54: moving average has no unit identity, so nothing is
  // held there: a back-dated outflow costs the average at its date, as
  // before #63, and (c) never applies (its lots are still recorded, for
  // customer returns).
  const need = new Map<string, number>();
  const rates = await returnedReceiptRates(doc);
  for (const line of lines) {
    const q = Number(line.quantity ?? 0);
    const add = (location: string | undefined, n: number) => {
      if (!location || n <= 0) return;
      const key = keyOf(line.item, location, line.batch);
      need.set(key, (need.get(key) ?? 0) + n);
    };
    add(line.fromLocation, q);
    // A purchase return too, linked or not: the stock manager's forward
    // check runs first at posting, so a return that would leave a later
    // entry short still gets its words (lead r11 decision 3).
    add(line.toLocation, -q);
  }
  const holders = new Map<string, Set<string>>();
  const unreserved = new Map<string, KeyState>();
  for (const e of later) {
    if (e.quantity >= 0 || v.method !== ValuationMethod.FIFO) continue;
    const key = keyOf(e.item, e.location, e.batch);
    if (!unreserved.has(key)) unreserved.set(key, v.copyOf(key));
    for (const part of e.lots ?? []) {
      if (v.reserve(key, part.source, part.quantity) > 0) {
        if (!holders.has(key)) holders.set(key, new Set());
        holders.get(key)!.add(`${e.referenceType} ${e.referenceName}`);
      }
    }
  }
  for (const [key, needed] of need) {
    const unheld = v.state(key).quantity.value;
    const short = shortBy(needed, unheld);
    if (!short || !holders.has(key)) continue;
    if (!opts.posting) {
      v.states.set(key, unreserved.get(key)!);
      continue;
    }
    const [item, location] = key.split('\u0000');
    const held = [...holders.get(key)!].join(', ');
    throw new ValidationError(
      `${needed} of ${item} out of ${location} on ${date}: only ${unheld} there then aren't already used by later outflows, by their record (${held}); ${short} short. Taking theirs would value the same units twice, so nothing was posted. Check this document's date, the later documents ${held} and any receipts or transfers missing from the books. If ${date} is correct, keep it. If the stock still doesn't cover this movement, ask your accountant before cancelling or re-entering anything.`
    );
  }

  const returnedCost = await returnedUnitCosts(doc);
  // Lead r12 item 2: a customer return's units go back into the lots its
  // shipment took (what earlier returns haven't put back yet).
  const shipmentLots = await returnedShipmentLots(doc);
  // Issue 221: what purchase invoices took off those lots per unit after the
  // shipment posted (their discount on goods still in stock).
  const loweredSince = await lotLoweredSince(doc);
  // Issue 312: and what bills and notes put on the units that were sold.
  const since = await billedSince(doc);
  // Issue 344: and the part of its own receipt that each unit had in the sale.
  const ownParts =
    since && sold.length ? await ownPartsInSale(fyo, sold) : null;
  // Issue 221: lots a value-only entry lowered.
  const loweredLots = new Set(
    others
      .filter((e) => e.quantity === 0)
      // Issue 323: units a debit note left in stock keep their value.
      .flatMap((e) => (e.lots ?? []).filter((l) => !l.noted))
      .map((l) => l.source)
  );
  const receiptRates = rates;
  // Issue 221: per receipt, its invoices' discount per unit (moving average).
  const perUnit = new Map<string, Map<string, Money>>();
  const discountPerUnit = async (receipt: string) => {
    if (!perUnit.has(receipt))
      perUnit.set(receipt, await receiptDiscountPerUnit(fyo, receipt, date));
    return perUnit.get(receipt)!;
  };
  /** At average cost: the last line that went back, of the same goods. */
  /** Issue 379: by receipt's goods, `met` and what went back at net so far. */
  const metBack = new Map<string, { met: number; net: number }>();
  const averaged = new Map<string, LineValues>();
  /** Issue 404: its goods' last line by place, and what refuses them. */
  const lastOf = new Map<string, number>();
  const refusals = new Map<string, () => Promise<ValidationError>>();
  for (const [i, l] of lines.entries())
    if (l.toLocation) lastOf.set(keyOf(l.item, l.toLocation, l.batch), i);
  // Issue 221 S3: per receipt, its units at this date without this
  // document (receiptBilling); its earlier lines move them.
  const notesRead = new PostedNotes(fyo);
  const billings = new Map<string, Map<string, ReceiptBilling>>();
  const billingOf = async (receipt: string) => {
    if (!billings.has(receipt))
      billings.set(
        receipt,
        await receiptBilling(
          fyo,
          receipt,
          date,
          { schemaName: doc.schemaName, name: doc.name },
          undefined,
          undefined,
          undefined,
          notesRead
        )
      );
    return billings.get(receipt)!;
  };
  // Issue 323: and the units that a debit note left in stock, whatever its
  // date: they go back at what it credited 3389 with.
  const notes = new Map<string, Map<string, ReceiptBilling>>();
  const notedOf = async (receipt: string) => {
    if (!notes.has(receipt))
      notes.set(
        receipt,
        await receiptBilling(
          fyo,
          receipt,
          EVERY_DAY,
          { schemaName: doc.schemaName, name: doc.name },
          undefined,
          undefined,
          undefined,
          notesRead
        )
      );
    return notes.get(receipt)!;
  };
  // Issue 346: units that no bill was for.
  const neverBilled = new Map<string, NeverBilled>();
  const neverBilledOf = (receipt: string) => {
    const own =
      neverBilled.get(receipt) ??
      new NeverBilled(doc, receipt, items, notesRead);
    neverBilled.set(receipt, own);
    return own;
  };
  // Issue 358: goods that the receipt has at several prices.
  const priceStories = new Map<string, Promise<PriceStory | null>>();
  /**
   * Whether what is posted for the units, and the stock left, would be less
   * than nothing: after a goods return from before the rule. Then they go as
   * they did before, and so do the document's other lines of these goods.
   */
  const costed = new Map<string, Money>();
  const isBelow = (
    key: string,
    id: string,
    { cost, swaps }: { cost: Money; swaps: NoteSwap[] },
    /** What it carries of a bill, which goes to other goods. */
    parts: ReceiptDiscountPart[] = []
  ) => {
    const least = leastOff(v.decimals);
    const sum = (of: (s: NoteSwap) => Money) =>
      swaps.reduce((a, s) => a.add(of(s)), fyo.pesa(0));
    // At average cost `swaps` are for all its lines so far.
    const all = cost.add(costed.get(id) ?? fyo.pesa(0));
    const off = (of: (p: ReceiptDiscountPart) => Money) =>
      parts.reduce((a, p) => a.add(of(p)), fyo.pesa(0));
    const posted = all.sub(sum((s) => s.amount)).add(off((p) => p.discount));
    const { value } = v.state(key);
    const left = value
      .sub(cost)
      .add(sum((s) => s.inStock))
      .sub(off((p) => p.inStock));
    const isNow = posted.float < -least || left.float < -least;
    if (isNow) priceStories.set(id, Promise.resolve(null));
    return isNow;
  };
  const pricesOf = (receipt: string, key: string) => {
    const id = `${receipt}\u0000${key}`;
    const own =
      priceStories.get(id) ??
      PriceStory.of(doc, receipt, key, !notByOwn.has(id));
    priceStories.set(id, own);
    return own;
  };
  // Per receipt item (and batch): units returned against the receipt
  // already, and by this document's earlier lines (moving average).
  const returning = await earlierReturnsOf(doc);
  const ownSource = sourceOf(doc.schemaName, String(doc.name ?? ''));
  const zero = fyo.pesa(0);
  const manufacture = doc.movementType === 'Manufacture';
  const out: LineValues[] = [];
  for (const [index, line] of lines.entries()) {
    const q = Number(line.quantity ?? 0);
    const value: LineValues = { out: null, in: null };
    // A side's entry quantity: −q from, +q to (a return's q is negative).
    if (line.fromLocation) {
      const qty = -q;
      const key = keyOf(line.item, line.fromLocation, line.batch);
      if (qty < 0) {
        const cost = v.cost(key, -qty);
        const nothing = cost.isZero() ? v.whyNothing(key, -qty) : null;
        if (nothing) value.nothing = nothing;
        const taken = v.apply(key, qty, cost.neg(), { costing: true });
        value.out = cost;
        // #63 (lead r47): every outflow records the lots it took (a
        // shipment's since lead r12), so a replay takes them again.
        if (taken.length) value.lots = taken;
      } else if (qty > 0) {
        const back = takeLots(shipmentLots.get(key), qty);
        // Issue 221 (agreed with tz1): units back into a lot a purchase
        // invoice lowered after the shipment come back lowered too; the
        // invoice's cost-of-sales part already took their share. Rounded
        // once per line.
        const less = back.reduce(
          (a, l) =>
            since?.has(l.source)
              ? a
              : a.add(
                  (loweredSince.get(l.source) ?? zero).mul(
                    quantityText(l.quantity)
                  )
                ),
          zero
        );
        const worth = inwardValue(line, qty)
          .sub(v.round(less))
          .add(since?.take(key, back, qty) ?? zero)
          .add(
            v.round(
              back.reduce(
                (a, l) =>
                  a.add(
                    (ownParts?.get(`${key}\u0000${l.source}`) ?? zero).mul(
                      quantityText(l.quantity)
                    )
                  ),
                zero
              )
            )
          );
        // Goods that cost nothing now: what was rounded isn't below that.
        const isNone =
          worth.isNegative() && worth.abs().float < leastOff(v.decimals);
        const inValue = isNone ? zero : worth;
        v.apply(key, qty, inValue, { source: ownSource, lots: back });
        value.in = inValue;
        if (back.length) value.lots = back;
      }
    }
    if (line.toLocation) {
      const qty = q;
      const key = keyOf(line.item, line.toLocation, line.batch);
      const rate = receiptRates.get(`${line.item}\u0000${line.batch ?? ''}`);
      if (qty > 0) {
        const inValue =
          line.fromLocation && value.out ? value.out : inwardValue(line, qty);
        v.apply(key, qty, inValue, { source: ownSource });
        value.in = inValue;
      } else if (qty < 0 && rate) {
        // Pacioli (lead r10 item 1): a purchase return linked to its
        // receipt reverses it, at the receipt's rate, out of that
        // receipt's lot; refused when the lot has fewer units left.
        const lot = sourceOf(ModelNameEnum.PurchaseReceipt, rate.receipt);
        const rateKey = `${line.item}\u0000${line.batch ?? ''}`;
        // Issue 221 S3 (DESIGN-221-s3.md): the receipt's units not yet
        // invoiced first, at its rate; then invoiced ones at the rate less
        // their discount per unit, the price their debit note clears. FIFO
        // does it through the lot (the invoice lowered its last units; a
        // return takes its head); moving average from the receipt's
        // history (receiptBilling), never what a lot's layers hold.
        const perUnit =
          (await discountPerUnit(rate.receipt)).get(rateKey) ?? zero;
        const net = rate.rate.sub(perUnit);
        // The units it takes: the lot's head (the invoice lowered its last
        // units, the billed ones it found in stock). Billed = what the head
        // is lowered by, over the discount per unit. FIFO takes what the
        // layers hold; moving average the receipt's rate for unbilled units
        // and the rate less the discount for billed ones.
        const unbilled =
          v.method === ValuationMethod.MovingAverage
            ? (await billingOf(rate.receipt)).get(rateKey)?.unbilled ?? 0
            : 0;
        const its = (await notedOf(rate.receipt)).get(rateKey);
        const notedUnits = its?.noted ?? 0;
        // Issue 379: goods at another price than a debit note's aren't its
        // goods, as long as no bill was for them.
        const most =
          its?.noted && v.method === ValuationMethod.FIFO
            ? await neverBilledOf(rate.receipt).notedOf(
                rateKey,
                (line.rate ?? zero).float,
                -qty
              )
            : Infinity;
        const metUnits =
          its?.noted && v.method === ValuationMethod.FIFO
            ? await neverBilledOf(rate.receipt).metOf(rateKey, its.noted)
            : 0;
        const offOf = (noted: number) =>
          its ? shareOff(fyo, its.notedOff, noted, its.noted) : zero;
        const offMet = (met: number) =>
          its ? shareOff(fyo, its.notedOff, met, its.noted) : zero;
        const takeBack = (all: number) => {
          const noted = Math.min(all, notedUnits, most);
          const off = offOf(noted);
          const n = all - noted;
          const atRate = v.round(rate.rate.mul(quantityText(n)));
          const head = loweredLots.has(lot)
            ? v.lotHeadValue(key, lot, n, noted)
            : atRate;
          const fromLot = perUnit.isZero()
            ? 0
            : Math.min(
                n,
                Math.max(
                  0,
                  Math.round((atRate.sub(head).float / perUnit.float) * 1000) /
                    1000
                )
              );
          // Moving average: the layers' values aren't the receipt's prices
          // once receipts mix, so the split is the receipt's history
          // (receiptBilling): its unbilled units first, the rest billed.
          const billed =
            v.method === ValuationMethod.MovingAverage && !perUnit.isZero()
              ? Math.min(n, Math.max(0, n - Math.max(0, unbilled)))
              : fromLot;
          const cost =
            v.method === ValuationMethod.MovingAverage
              ? v.round(
                  rate.rate
                    .mul(quantityText(n - billed))
                    .add(net.mul(quantityText(billed)))
                )
              : head;
          return {
            cost: cost.add(
              v.round(rate.rate.mul(quantityText(noted))).sub(off)
            ),
            billed: billed + noted,
            noted,
            off,
          };
        };
        // Issue 346: units that no bill was for, at the receipt's price.
        const goesApart = async (
          all: number,
          before: { cost: Money; noted: number; off: Money }
        ) => {
          const story = neverBilledOf(rate.receipt);
          // Issue 348: those a debit note took off a bill go first, as noted.
          const { noted } = before;
          const rest = Math.round((all - noted) * 1e6) / 1e6;
          const fifo = v.method === ValuationMethod.FIFO;
          const open = await story.of(rateKey, rest);
          // Issue 404: and those whose bill a debit note took off.
          const off = Math.min(
            Math.round((rest - open) * 1e6) / 1e6,
            await story.offTheirBill(rateKey)
          );
          const never = Math.round((open + off) * 1e6) / 1e6;
          const billed = Math.round((rest - never) * 1e6) / 1e6;
          const inOrder = fifo && (await story.isByLine(rateKey));
          const location = line.toLocation!;
          const at = inOrder
            ? await story.notedAt(rateKey, location, noted)
            : null;
          const mine = { index, key: rateKey, location, noted, at };
          // Issue 337: which the others are, so both know the same ones. Not
          // when the notes' lines can't be told: then they go as the lot has
          // them, and only the noted ones' cost is from their notes.
          const its =
            inOrder && (at || !noted)
              ? await story.restAt({ ...mine, never, billed })
              : null;
          // The lot takes exactly these: all of the row's units, or none named.
          const count = [...(at ?? []), ...(its?.never ?? [])]
            .concat(its?.billed ?? [])
            .reduce((a, r) => a + r.units, 0);
          const named = isNothing(count - all, all) ? its : null;
          const others = named && [...named.never, ...named.billed];
          const ofUnits = (its: UnitsAt[]) => v.valueAt(key, lot, its);
          /** What leaves for the noted ones. */
          const ofNoted = at
            ? v.lotHeadValue(key, lot, 0, noted, 0, at)
            : v.round(rate.rate.mul(quantityText(noted))).sub(before.off);
          if (!never) {
            // Issue 337: the lines' units differ, and what each is worth
            // doesn't tell that they are billed. So the return says it.
            if (!inOrder || (!at && !(rest > 0))) return null;
            const cost = others
              ? ofUnits([...(at ?? []), ...others])
              : v.lotHeadValue(key, lot, rest, noted, 0, at);
            return {
              cost: at ? cost : cost.add(ofNoted),
              billed: billed + noted,
              never,
              parts: [],
              at,
              others,
              inOrder,
              swaps: await story.swaps({ ...mine, never, billed }),
            };
          }
          const atPrice = v.round(
            rate.rate
              .mul(quantityText(never))
              .add(net.mul(quantityText(billed)))
          );
          const taken = others
            ? ofUnits([...(at ?? []), ...others])
            : fifo
            ? v.lotHeadValue(key, lot, rest, noted, never, at, inOrder)
            : atPrice;
          const own = at ? taken.sub(ofNoted) : taken;
          // Issue 337: by line, the billed ones aren't worth an average.
          const ofNever = () => {
            const atRate = v.round(rate.rate.mul(quantityText(never)));
            if (named) return ofUnits(named.never).sub(atRate);
            const its = v.lotHeadValue(key, lot, never, noted, never, at, true);
            return (at ? its.sub(ofNoted) : its).sub(atRate);
          };
          const cost = own.add(ofNoted);
          // A bill dated after it: not at its price yet.
          const ofNone = unbilled - (await story.reopened(rateKey)) + off;
          const known =
            fifo || billed === Math.max(0, rest - Math.max(off, ofNone));
          const sent = known
            ? await story.send({
                ...mine,
                never,
                off,
                billed,
                carried: inOrder ? ofNever() : fifo ? own.sub(atPrice) : null,
                ...(fifo
                  ? { stays: v.staysOf(key, lot, all, cost, rate) }
                  : {}),
              })
            : null;
          if (!sent) story.forget(rateKey);
          // Issue 337: by line, the return says it also when no value moves:
          // the units that stay in their place are billed now.
          const isSame = !sent?.parts.length && cost.eq(before.cost);
          if (!sent || (isSame && !inOrder && !off)) return null;
          const counts = { billed: billed + noted, never };
          if (fifo)
            return {
              cost,
              ...counts,
              needsNewer: off > 0 || Boolean(sent.isMoved),
              parts: sent.parts,
              at,
              others,
              inOrder,
              swaps: await story.swaps({ ...mine, never, billed }),
            };
          const { leaves, parts } = lessItsPlace(sent, location);
          return {
            cost: cost.add(leaves),
            ...counts,
            parts,
            at: null,
            others: null,
            inOrder,
            swaps: [],
          };
        };
        /**
         * Issue 355: the same beside bills that put VAT or a discount on them:
         * the units take their own part of it along.
         */
        const atItsLine = async (all: number, { noted }: { noted: number }) => {
          if (v.method !== ValuationMethod.FIFO) return null;
          const story = neverBilledOf(rate.receipt);
          if (!(await story.isByLine(rateKey))) return null;
          const location = line.toLocation!;
          const price = (line.rate ?? zero).float;
          const at = await story.notedAt(rateKey, location, noted, price);
          if (noted && !at) return null;
          const units = Math.round((all - noted) * 1e6) / 1e6;
          const mine = { index, key: rateKey, location, noted, at };
          const own = await story.atPrice(mine, price, units);
          if (!own) return null;
          const count = (its: UnitsAt[]) =>
            Math.round(its.reduce((a, r) => a + r.units, 0) * 1e6) / 1e6;
          const sent = {
            ...mine,
            never: count(own.never),
            billed: count(own.billed),
            own: { ...own, price: String(price) },
          };
          const others = [...own.never, ...own.billed];
          const cost = v.valueAt(key, lot, [...(at ?? []), ...others]);
          await story.sendOwn(sent);
          return {
            cost,
            billed: sent.billed + noted,
            never: sent.never,
            parts: [],
            at,
            others,
            inOrder: true,
            own: { price: String(price) },
            swaps: await story.swaps(sent),
          };
        };
        // Issue 358: the units of its own line, at what they came in at.
        const atItsPrice = async (all: number) => {
          if (v.method !== ValuationMethod.FIFO) return null;
          if (isShort(all, v.lotLeft(key, lot))) return null;
          const story = await pricesOf(rate.receipt, rateKey);
          const price = (line.rate ?? zero).float;
          const sent = await story?.send(
            doc,
            index,
            line.toLocation!,
            all,
            price,
            undefined,
            (its) => v.valueAt(key, lot, its)
          );
          if (!story || !sent) return null;
          const { at, own, swaps, isHeld } = sent;
          const cost = v.valueAt(key, lot, at);
          const id = `${rate.receipt}\u0000${rateKey}`;
          // Issue 415: units that a document cancelled since left at another
          // value than they came in at.
          const posted = swaps.reduce((a, s) => a.sub(s.amount), cost);
          const its = v.round((line.rate ?? zero).mul(quantityText(all)));
          const off = posted.sub(its).abs().float;
          if (story.isByOwn && off > leastOff(v.decimals))
            throw new NotByOwnLines(id);
          if (story.isAfterOlder && isBelow(key, id, { cost, swaps }))
            return null;
          return {
            cost,
            billed: 0,
            noted: 0,
            off: zero,
            apart: {
              own,
              swaps,
              never: undefined,
              isBilled: false,
              parts: [],
              at: null,
              others: at,
              inOrder: false,
              isHeld,
            },
          };
        };
        /** The same at average cost: beside what a bill put on them. */
        const atItsAverage = async (
          all: number,
          before: Money,
          billed: number,
          parts?: ReceiptDiscountPart[]
        ) => {
          if (v.method !== ValuationMethod.MovingAverage) return null;
          const story = await pricesOf(rate.receipt, rateKey);
          const price = (line.rate ?? zero).float;
          const at = line.toLocation!;
          const atRate = v.round(rate.rate.mul(quantityText(all)));
          const isBilled = !!story?.isBilled;
          const other = isBilled ? zero : before.sub(atRate);
          // The last units take all that is left, and none more than that,
          // whatever was rounded before.
          const { quantity, value: left } = v.state(key);
          const isLast = isNothing(quantity.value - all, all);
          const fit = (leaves: Money) => {
            const isRounded =
              other.add(leaves).sub(left).abs().float <
              leastOff(decimalsOf(fyo));
            const isMore = !left.isNegative() && other.add(leaves).gt(left);
            // What is left can be less than nothing by rounding; a return's
            // cost can't: it would post the other way round.
            const rest = left.isNegative() ? zero : left;
            // Issue 426: no goods, no value: what a place keeps without units
            // is for the receipt's goods elsewhere, or sold (`AverageStory`).
            if (isLast && story?.takesRest && rest.gte(other))
              return rest.sub(other);
            return isRounded && (isLast || isMore) ? rest.sub(other) : leaves;
          };
          const sent = await story?.send(doc, index, at, all, price, fit);
          if (!sent?.leaves) return null;
          const { own, swaps, leaves, isHeld, waits, isOwnWay } = sent;
          // At average cost only, so in no try that is thrown away.
          if (sent.isUnsure) opts.onUnsure?.(rate.receipt);
          const cost = other.add(leaves);
          // Goods that went back before this rule can have left the stock short
          // of it. The last ones then go as they did before.
          if (story?.isAfterOlder && cost.gt(left) && !before.gt(left))
            return null;
          const id = `${rate.receipt}\u0000${rateKey}`;
          if (story?.isAfterOlder && !isBilled)
            if (isBelow(key, id, { cost, swaps }, parts)) return null;
          costed.set(id, cost.add(costed.get(id) ?? zero));
          // So what they left at isn't read for how many of them a bill had.
          const never = sent.never ?? Math.round((all - billed) * 1e6) / 1e6;
          const more = isBilled ? { never } : {};
          return { own, swaps, cost, isHeld, isOwnWay, waits, ...more };
        };
        const goesBack = async () => {
          const priced = await atItsPrice(-qty);
          if (priced) return priced;
          const before = takeBack(-qty);
          const byLine = await atItsLine(-qty, before);
          // Issue 355: at average cost its lines' prices tell all of it.
          const prices =
            v.method === ValuationMethod.MovingAverage
              ? await pricesOf(rate.receipt, rateKey)
              : null;
          if (prices?.isInParts) {
            const its = await atItsAverage(-qty, before.cost, before.billed);
            if (its) {
              const billed = Math.round((-qty - (its.never ?? 0)) * 1e6) / 1e6;
              // Issue 379: those that no bill was for aren't a note's.
              const noted = Math.min(before.noted, billed);
              return {
                ...before,
                noted,
                met: Math.max(0, notedUnits - Math.max(noted, its.waits)),
                off: offOf(noted),
                cost: its.cost,
                billed,
                apart: {
                  never: its.never,
                  isBilled: true,
                  parts: [],
                  at: null,
                  others: null,
                  inOrder: false,
                  swaps: its.swaps,
                  isHeld: its.isHeld,
                  isOwnWay: its.isOwnWay,
                  own: its.own,
                },
              };
            }
          }
          const apart = byLine ?? (await goesApart(-qty, before));
          const { cost, billed } = apart ?? before;
          const its = await atItsAverage(-qty, cost, billed, apart?.parts);
          return {
            ...before,
            ...apart,
            cost: its?.cost ?? cost,
            apart:
              apart || its
                ? {
                    never: apart?.never ?? its?.never,
                    isBilled: its?.never !== undefined,
                    parts: apart?.parts ?? [],
                    at: apart?.at ?? null,
                    others: apart?.others ?? null,
                    inOrder: apart?.inOrder ?? false,
                    isHeld:
                      Boolean(its?.isHeld) || Math.min(-qty, notedUnits) > most,
                    needsNewer: Boolean(
                      apart && 'needsNewer' in apart && apart.needsNewer
                    ),
                    isOwnWay: Boolean(its?.isOwnWay),
                    swaps: [...(apart?.swaps ?? []), ...(its?.swaps ?? [])],
                    own: byLine?.own ?? its?.own,
                  }
                : null,
          };
        };
        let goes: Awaited<ReturnType<typeof goesBack>> | undefined;
        if (v.method === ValuationMethod.MovingAverage) {
          // Lead r11 decision 2 (ERPNext's check): up to the receipt's
          // quantity less its earlier returns; what's in stock at the
          // location is the stock manager's check. "Oldest first" is FIFO's.
          const left = rate.received - (returning.get(rateKey) ?? 0);
          if (isShort(-qty, left)) {
            throw new ValidationError(
              `Row ${index + 1}: ${rate.receipt} has ${left} of ${
                line.item
              } left to return (${-qty} returned): ${rate.received} received, ${
                rate.received - left
              } returned already.`
            );
          }
          // verifier-2 r35 item 1: at the receipt's rate it must not take
          // more value than the location holds, or the stock goes negative
          // (a credit at zero quantity) and the next issue breaks the tie.
          goes = await goesBack();
          const returned = goes.cost;
          const onHand = v.state(key).value;
          // Issue 404: what the average can't cover goes to the goods that are
          // gone, once all lines are known (below).
          if (returned.gt(onHand) && !returned.isZero() && !refusals.has(key)) {
            const { noted } = goes;
            const what = `Row ${index + 1}: ${-qty} of ${line.item}`;
            const receipt = rate.receipt;
            const place = line.toLocation;
            refusals.set(key, async () => {
              const fmt = (m: Money) => fyo.format(m, 'Currency');
              const stock = `${fmt(onHand)} of stock at ${place} on ${date}`;
              const way = noted ? await notedWayOut(fyo, receipt, date) : null;
              if (way)
                return new ValidationError(
                  `${what} goes back at ${fmt(
                    returned
                  )}, more than the ${stock}. Nothing was posted. ${way}`
                );
              return new ValidationError(
                `${what} at ${receipt}'s rate is ${fmt(
                  returned
                )}, more than the ${stock} (moving average): the stock left was issued at a lower average.`
              );
            });
          }
        } else {
          const left = v.lotLeft(key, lot);
          if (isShort(-qty, left)) {
            // Lead r11 decision 1 / r12 item 2: a customer return puts its
            // units back into its shipment's lots; one of a shipment posted
            // before lots were recorded can't, and the message says so.
            const customerReturned = v
              .state(key)
              .layers.filter(
                (l) =>
                  l.quantity > 0 &&
                  l.source?.startsWith(`${ModelNameEnum.Shipment}:`)
              )
              .reduce((a, l) => a + l.quantity, 0);
            throw new ValidationError(
              `Row ${index + 1}: ${rate.receipt} has ${left} of ${
                line.item
              } left to return (${-qty} returned); the rest has been issued or returned already.${
                customerReturned
                  ? ` ${customerReturned} that customers returned are in stock, but they came back against a shipment posted before its lots were recorded, so they can't be sent back against the original receipt.`
                  : ''
              }`
            );
          }
        }
        returning.set(rateKey, (returning.get(rateKey) ?? 0) - qty);
        // Issue 221: a lot a purchase invoice lowered (its discount on
        // goods still in stock) goes back at what the units taken from it
        // are worth, so 3389 takes back what the invoice cleared.
        const back = goes ?? (await goesBack());
        const { cost, billed, noted, off, apart } = back;
        const met = Math.min(
          (back as { met?: number }).met ?? metUnits,
          Math.max(0, notedUnits - noted)
        );
        const lots: LotPart[] =
          noted || met || apart
            ? [
                {
                  source: lot,
                  quantity: -qty,
                  ...(noted ? { noted } : {}),
                  ...(met ? { met } : {}),
                  ...(apart?.never === undefined ? {} : { never: apart.never }),
                  ...(apart?.own ? { own: apart.own } : {}),
                  ...(apart?.never && apart.inOrder ? { inOrder: true } : {}),
                  ...(apart?.at ? { at: apart.at } : {}),
                  ...(apart?.others?.length ? { rest: apart.others } : {}),
                },
              ]
            : [];
        v.apply(key, qty, cost.neg(), { lot, lots, costing: true });
        value.out = cost;
        if (apart) {
          // Issue 358: at average cost the last line tells it for all.
          if (v.method === ValuationMethod.MovingAverage) {
            const last = averaged.get(rateKey);
            if (last) delete last.swaps;
            averaged.set(rateKey, value);
          }
          value.lots = lots;
          if (apart.parts.length) value.carried = apart.parts;
          if ('needsNewer' in apart && apart.needsNewer)
            value.needsNewer = true;
          if ('isHeld' in apart && apart.isHeld) value.isHeld = true;
          if (apart.swaps.length) value.swaps = apart.swaps;
        }
        if (its && (noted || met)) {
          value.lots = lots;
          its.noted -= noted;
          its.notedOff = its.notedOff.sub(off);
          its.notedOff = its.notedOff.sub(offMet(met));
          its.noted -= met;
        }
        // An older version would take them for units that wait.
        if (met) value.isHeld = true;
        if (apart && 'isOwnWay' in apart && apart.isOwnWay)
          value.isInstead = true;
        if (apart && (await neverBilledOf(rate.receipt).isByNotes(rateKey)))
          value.byNotes = true;
        value.lot = rate.receipt;
        const state = (await billingOf(rate.receipt)).get(rateKey);
        if (state) {
          // Over all of this return's lines for these goods, as it is read back.
          const its = metBack.get(rateKey) ?? { met: 0, net: 0 };
          const was = Math.min(its.met, its.net);
          its.met += met;
          its.net += billed - noted;
          metBack.set(rateKey, its);
          const isMet = Math.min(its.met, its.net) - was;
          state.unbilled += met - isMet - (-qty - billed);
          state.unbilled = Math.max(0, state.unbilled);
          state.atNet += billed - noted - isMet;
        }
        value.receiptSplit = {
          unbilled: -qty - billed,
          billed,
          rate: rate.rate,
          net,
          ...((apart?.inOrder || apart?.isBilled) && billed > 0
            ? {
                each: v.round(
                  cost
                    .sub(rate.rate.mul(quantityText(-qty - billed)))
                    .div(quantityText(billed))
                ),
              }
            : {}),
        };
        if (
          v.method === ValuationMethod.MovingAverage &&
          lastOf.get(key) === index
        ) {
          const { quantity, value: worth } = v.state(key);
          const refusal = refusals.get(key);
          // More units than there are: as before, that is all there is to say.
          if (refusal && isShort(0, quantity.value)) throw await refusal();
          const goods = {
            item: line.item,
            location: line.toLocation,
            batch: line.batch ?? '',
          };
          const rest = await AverageRests.of(
            fyo,
            goods,
            { quantity: quantity.value, value: worth },
            others,
            { date, receipt: rate.receipt }
          );
          if (rest && 'amount' in rest) {
            value.rest = rest;
            const lots = averageLots(doc, rest);
            v.apply(key, 0, rest.amount.neg(), { lots });
          } else if (rest?.why === 'asset' || rest?.why === 'before')
            throw await noRestError(rest, goods, refusal);
          else if (
            !worth.isZero() &&
            isRoundedOff(goods, quantity.value, worth)
          ) {
            // Issue 421: sent back in parts, each rounded, the last ones would
            // cost a little more than is left, or less: they take just that.
            // Also with goods elsewhere, or later ones here: this place has none
            // on that day, and what it takes back is this receipt's own.
            value.out = cost.add(worth);
            value.rounding = worth.neg();
            v.apply(key, 0, worth.neg(), {});
          } else if (refusal) throw await noRestError(rest, goods, refusal);
        }
      } else if (qty < 0) {
        const cost = v.cost(key, -qty);
        const nothing = cost.isZero() ? v.whyNothing(key, -qty) : null;
        if (nothing) value.nothing = nothing;
        const taken = v.apply(key, qty, cost.neg(), { costing: true });
        value.out = cost;
        if (taken.length) value.lots = taken;
      }
    }
    out.push(value);
  }

  if (manufacture) {
    // Produced lines (a "to" side only) take the consumed lines' cost.
    const consumed = out
      .filter((_, i) => lines[i].fromLocation && !lines[i].toLocation)
      .reduce((a, x) => a.add(x.out ?? zero), zero);
    const produced = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.toLocation && !l.fromLocation);
    const weights = produced.map(({ l }) =>
      v.round((l.rate ?? zero).mul(quantityText(Number(l.quantity ?? 0))))
    );
    const weightTotal = weights.reduce((a, w) => a.add(w), zero);
    let given = zero;
    produced.forEach(({ i }, j) => {
      const share =
        j === produced.length - 1
          ? consumed.sub(given)
          : weightTotal.isZero()
          ? v.round(consumed.div(String(produced.length)))
          : v.round(consumed.mul(weights[j].float).div(weightTotal.float));
      given = given.add(share);
      out[i].in = share;
    });
  }
  if (opts.posting) {
    const changes: WorthChange[] = [];
    for (const [i, line] of lines.entries()) {
      const q = Number(line.quantity ?? 0);
      for (const [location, quantity] of [
        [line.fromLocation, -q],
        [line.toLocation, q],
      ] as const) {
        if (!location || !quantity) continue;
        const value =
          quantity > 0 ? out[i].in ?? zero : (out[i].out ?? zero).neg();
        const { item } = line;
        changes.push({
          item,
          location,
          batch: line.batch ?? '',
          quantity,
          value,
        });
      }
      const { rest } = out[i];
      if (rest)
        changes.push({
          item: rest.item,
          location: rest.location,
          batch: rest.batch,
          quantity: 0,
          value: rest.amount.neg(),
        });
    }
    const noted = lines.findIndex((_, i) => out[i].lots?.some((l) => l.noted));
    await assertWorthKept(doc, others, date, v.decimals, changes, async (its) =>
      noted < 0 || !out[noted].lot
        ? laterWay(its, changes)
        : (await notedWayOut(fyo, out[noted].lot!, date)) ??
          (await laterWay(its, changes))
    );
    if (doc.schemaName === ModelNameEnum.PurchaseReceipt && doc.isReturn) {
      const alone = await WorthAlones.assertNone(
        doc,
        others,
        date,
        v.decimals,
        changes,
        (its) => laterWay(its, changes, true),
        (e) => pendingDocuments(fyo, e.referenceType).has(e.referenceName)
      );
      // After all lines, so in no try that is thrown away.
      opts.onAlone?.(alone);
    }
  }
  return out;

  /**
   * Issue 404: goods left at the average cost after this return's day, which it
   * would change. Dated on the last day they moved, or later, it changes only
   * what is there then. Null when too few are left by then.
   */
  async function laterWay(
    outflows: StoredEntry[],
    changes: WorthChange[],
    /** Another year is no way: what it leaves is asked about instead. */
    isSameYear = false
  ): Promise<string | null> {
    if (doc.schemaName !== ModelNameEnum.PurchaseReceipt || !doc.isReturn)
      return null;
    if (opts.isTrial || !outflows.length) return null;
    const its = (e: { item: string; batch: string }) =>
      outflows.some((x) => x.item === e.item && x.batch === e.batch);
    const all = [...others, ...changes].filter(its);
    const left = new Map<string, number>();
    for (const e of all)
      left.set(e.location, (left.get(e.location) ?? 0) + e.quantity);
    if ([...left.values()].some((n) => n < -SHORT)) return null;
    const last = others
      .filter(its)
      .reduce((a, e) => (e.date > a ? e.date : a), date);
    if (
      isSameYear &&
      (await fiscalYearStartOn(fyo, date)) !==
        (await fiscalYearStartOn(fyo, last))
    )
      return null;
    return last > date && (await postsOn(last))
      ? await dateAgain(fyo, date, last, outflows[0].item, true)
      : null;
  }

  /** Issue 380: a day is only named once the same checks have passed it. */
  async function postsOn(day: string): Promise<boolean> {
    const { lockDate } = await getPeriodLock(fyo);
    if (lockDate && day <= lockDate) return false;
    const its = Object.create(doc, { date: { value: day } }) as Doc;
    let isClean = true;
    const onAlone = (x: WorthAlone | null) => (isClean = !x);
    const how = { posting: true, isTrial: true, onAlone };
    try {
      await documentLineValues(its, lines, how);
      return isClean;
    } catch (error) {
      if (error instanceof ValidationError) return false;
      throw error;
    }
  }

  /**
   * No goods are left at that place, and what is left of their value, or is
   * missing, is no more than rounding can have made. Each row there since the
   * place was last without goods (then the value was settled) rounds its value
   * once, by half the smallest unit at most: what went out, this document's own
   * lines, and what a bill put on the goods. What came in is a whole price for all of it,
   * so it is no difference between what the parts and all of them cost.
   */
  function isRoundedOff(
    goods: { item: string; location: string; batch: string },
    quantity: number,
    worth: Money
  ): boolean {
    if (!isNothing(quantity, 1)) return false;
    const isIts = (e: { item: string; batch?: string | null }) =>
      e.item === goods.item && (e.batch || '') === goods.batch;
    let units = 0;
    let rows = 0;
    for (const e of others) {
      if (!isIts(e) || e.location !== goods.location || e.date > date) continue;
      units += e.quantity;
      if (e.quantity <= 0) rows += 1;
      if (isNothing(Math.abs(units), 1)) rows = 0;
    }
    rows += lines.filter(
      (l) => isIts(l) && l.toLocation === goods.location
    ).length;
    return AverageRests.isRounding(worth, rows, v.decimals);
  }

  /** Issue 404: why the return can't post, and the way on. */
  async function noRestError(
    rest: Awaited<ReturnType<typeof AverageRests.of>>,
    { item, location }: { item: string; location: string },
    refusal?: () => Promise<ValidationError>
  ): Promise<ValidationError> {
    const start =
      (await refusal?.())?.message ??
      `${item} at ${location} on ${date}: the stock has these goods at an average, not at the price they go back at.`;
    if (!rest || !('why' in rest))
      return new ValidationError(
        `${start} Nothing was posted. Ask your accountant how to put it right.`
      );
    const way =
      rest.why === 'elsewhere'
        ? `Pacioli shows more ${item} in ${rest.location}. The difference relates to that stock. Check where the goods actually went back from. If a transfer to ${location} took place but is missing, record it once on its actual date. If the records are right, keep them and ask your accountant how to enter this return.`
        : rest.why === 'later'
        ? await dateAgain(fyo, date, rest.date, item)
        : rest.why === 'tooFew'
        ? tooFewLeft(item, location, rest.elsewhere)
        : rest.why === 'before'
        ? `No ${item} was left at ${location} when the goods that are there now came in, on ${rest.date}, so none of them came with that receipt. Return them against the receipt that they came with, or from the warehouse where that receipt's goods are.`
        : `The goods that are gone went to ${
            rest.account
          }, an asset, and the difference is part of its cost. First cancel ${list(
            rest.movements.map((m) => `${ModelNameEnum.StockMovement} ${m}`)
          )}, then post this return, then enter the issue again.`;
    return new ValidationError(`${start} Nothing was posted. ${way}`);
  }

  function inwardValue(line: TransferLine, qty: number): Money {
    const unit = returnedCost.get(`${line.item}\u0000${line.batch ?? ''}`);
    if (doc.isReturn && unit) {
      return v.round(unit.mul(quantityText(qty)));
    }
    return v.round((line.rate ?? zero).mul(quantityText(qty)));
  }
}

/** Goods that go out, or went out, at a cost of 0, and why. */
export interface CostsNothing extends WhyNothing {
  item: string;
  location: string;
  quantity: number;
}

/**
 * Issue 208: what a stock document takes out, or took out, at a cost of 0
 * because of value below 0 there, one row per item and location. For the
 * approver, who would else read it as a missing cost. Once posted without
 * `worth`, which can have changed since.
 */
export async function costsNothingOf(doc: Doc): Promise<CostsNothing[]> {
  const getLines = (
    doc as unknown as { _getTransferDetails?: () => TransferLine[] }
  )._getTransferDetails;
  if (typeof getLines !== 'function' || doc.cancelled) return [];
  if (doc.submitted) {
    const taken: CostsNothing[] = [];
    const own = { referenceType: doc.schemaName, referenceName: doc.name };
    const stored = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['quantity', 'value'],
      filters: own as Record<string, string>,
    })) as { quantity: number; value: string | null }[];
    // Rare, so the whole ledger is read only then.
    if (!stored.some((r) => r.quantity < 0 && Number(r.value ?? 1) === 0))
      return [];
    const v = new Valuer(doc.fyo);
    for (const r of await rawEntries(doc.fyo)) {
      const item = String(r.item);
      const location = String(r.location);
      const quantity = -Number(r.quantity);
      if (
        r.referenceType === own.referenceType &&
        r.referenceName === own.referenceName &&
        quantity > 0 &&
        Number(r.value ?? 1) === 0
      ) {
        const key = keyOf(item, location, (r.batch as string) || '');
        const why = v.whyNothing(key, quantity, enteredAt(r));
        if (why) taken.push({ item, location, quantity, ...why, worth: null });
      }
      replayRow(v, r);
    }
    return perPlace(taken);
  }
  try {
    return costsNothingIn(await pendingStockEntriesOf(doc));
  } catch (err) {
    // Valuation refuses it (goods to return to a supplier, sold since): it
    // costs nothing yet, and its own warning says why.
    if (err instanceof ValidationError) return [];
    throw err;
  }
}

/**
 * The same from what a draft would write. A batch has that for each of its
 * drafts, with the earlier ones counted as posted, as what it signs is: so
 * the two can't differ.
 */
export function costsNothingIn(entries: PendingStockEntry[]): CostsNothing[] {
  return perPlace(
    entries.flatMap(({ item, location, quantity, nothing }) =>
      nothing ? [{ item, location, quantity: -quantity, ...nothing }] : []
    )
  );
}

/** One row per item and location. */
function perPlace(all: CostsNothing[]): CostsNothing[] {
  const rows = new Map<string, CostsNothing>();
  for (const row of all) {
    const key = keyOf(row.item, row.location);
    const same = rows.get(key);
    if (same) same.quantity += row.quantity;
    else rows.set(key, row);
  }
  return [...rows.values()];
}

/**
 * Issue 208: the items whose stock somewhere was worth less than nothing at
 * some time, from one read of the stock ledger. Only goods of these can go
 * out at a cost of 0 because of it.
 */
export async function itemsOnceBelowZero(fyo: Fyo): Promise<Set<string>> {
  const v = new Valuer(fyo);
  for (const r of await rawEntries(fyo)) replayRow(v, r);
  return new Set(
    [...v.settled()]
      .filter(([, s]) => s.wasBelow)
      .map(([key]) => key.split('\u0000')[0])
  );
}

/**
 * #63 (lead r53/r56): whether posting `doc` would be refused by valuation,
 * read-only: it throws as posting would (lead r52 (c) under FIFO, the
 * stock left worth less than nothing, a linked purchase return's lot checks) and
 * writes nothing. For a request for approval, before a Human decides.
 * Valuation only: the stock manager's quantity forward check stays at
 * submit. A no-op for anything but a Shipment, PurchaseReceipt or
 * StockMovement. In a batch, call it inside the batch's projection
 * (withPendingStockEntries), so earlier drafts count as posting will.
 */
export async function assertOutflowsPostable(doc: Doc): Promise<void> {
  const getLines = (
    doc as unknown as { _getTransferDetails?: () => TransferLine[] }
  )._getTransferDetails;
  if (
    ![
      ModelNameEnum.Shipment,
      ModelNameEnum.PurchaseReceipt,
      ModelNameEnum.StockMovement,
    ].includes(doc.schemaName as ModelNameEnum) ||
    typeof getLines !== 'function'
  ) {
    return;
  }
  await documentLineValues(doc, getLines.call(doc), { posting: true });
}

/**
 * Issue 380: the value a goods return, posted now, leaves where no goods are,
 * or null. Only when there is no way around it: else posting is refused.
 */
export async function worthAloneOf(
  doc: Doc,
  onUnsure?: (receipt: string) => void
): Promise<WorthAlone | null> {
  const getLines = (
    doc as unknown as { _getTransferDetails?: () => TransferLine[] }
  )._getTransferDetails;
  const isBack =
    doc.schemaName === ModelNameEnum.PurchaseReceipt && doc.returnAgainst;
  if (!isBack || doc.submitted || doc.cancelled || !getLines) return null;
  let alone: WorthAlone | null = null;
  const onAlone = (x: WorthAlone | null) => (alone = x);
  try {
    const how = { posting: true, onAlone, onUnsure };
    await documentLineValues(doc, getLines.call(doc), how);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return null;
  }
  return alone;
}

/**
 * Issue 380: a day on which a posted goods return, cancelled, can be entered
 * again and leaves no value without goods: at average cost the last day that
 * its goods moved in that year, else its own. Null when there is none. As the
 * books are now; reads only.
 */
export async function dayToEnterAgain(
  doc: Doc,
  /** It can't be drafted before this day (`firstDayAgain`). */
  from: string | null = null
): Promise<string | null> {
  const { fyo } = doc;
  const getLines = (
    doc as unknown as { _getTransferDetails?: () => TransferLine[] }
  )._getTransferDetails;
  if (!getLines) return null;
  const lines = getLines.call(doc);
  const own = storedCalendarDate(doc.date as Date | string) ?? '';
  const { lockDate } = await getPeriodLock(fyo);
  const year = await fiscalYearStartOn(fyo, own);
  const items = [...new Set(lines.map((l) => l.item))];
  const after = new Set<string>(from && from > own ? [from] : []);
  for (const e of await valuedEntries(fyo, '9999-12-31', items))
    if (e.date > own) after.add(e.date);
  const days = [];
  for (const day of [...after].sort())
    if ((await fiscalYearStartOn(fyo, day)) === year) days.push(day);
  const last = days.at(-1) ?? own;
  const isFifo = valuationMethodOf(fyo) === ValuationMethod.FIFO;
  // First in, first out: then a few in between, the latest first. At average
  // cost the last day is the best one, and each trial takes long.
  const tried = isFifo
    ? [own, last, ...days.reverse().slice(0, 10)]
    : [last, own];
  for (const day of new Set(tried)) {
    if ((lockDate && day <= lockDate) || (from && day < from)) continue;
    const its = Object.create(doc, { date: { value: day } }) as Doc;
    let isClean = true;
    const onAlone = (x: WorthAlone | null) => (isClean = !x);
    try {
      const how = { posting: true, isTrial: true, onAlone };
      await documentLineValues(its, lines, how);
      if (isClean) return day;
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
    }
  }
  return null;
}

/**
 * Issue 208: what a cancel of `doc` would leave worth less than nothing, or
 * null. Reads only.
 */
export async function cancelWorthBelow(
  doc: Doc,
  /** Issue 281: as if these (`sourceOf`) were cancelled already. */
  without: Set<string> = new Set(),
  /** Why others stay, in words (`worthOnCancel`). */
  kept: Map<string, string> = new Map(),
  /** Reads the ledger, for who asks it of many documents at once. */
  read: typeof storedEntries = storedEntries
): Promise<WorthBelow | null> {
  if (
    ![
      ModelNameEnum.Shipment,
      ModelNameEnum.PurchaseReceipt,
      ModelNameEnum.StockMovement,
      // One that raised the value of goods in stock (issues 221, 287).
      ModelNameEnum.PurchaseInvoice,
    ].includes(doc.schemaName as ModelNameEnum)
  ) {
    return null;
  }
  const { fyo } = doc;
  const own = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'quantity', 'value'],
    filters: { referenceType: doc.schemaName, referenceName: String(doc.name) },
  })) as { item: string; quantity: number; value: string }[];
  // Only goods it brought in, or added value to, have a value that its cancel
  // takes away.
  const items = own
    .filter(
      (r) =>
        Number(r.quantity) > 0 ||
        (Number(r.quantity) === 0 && Number(r.value) > 0)
    )
    .map((r) => r.item);
  if (!items.length) return null;
  const entries = await read(fyo, [...new Set(items)]);
  return worthOnCancel(
    doc,
    entries.filter(
      (e) => !without.has(sourceOf(e.referenceType, e.referenceName))
    ),
    storedCalendarDate(doc.date as Date | string) ?? '',
    decimalsOf(fyo),
    kept,
    without
  );
}

/**
 * Pacioli (lead r10 item 1): a purchase return linked to its receipt goes
 * out at that receipt's rate per item (and batch): its lines' rate when
 * they agree, else their value over their quantity. From the receipt's
 * stored entries (inward), their rate for one posted before values were
 * stored.
 */
async function returnedReceiptRates(
  doc: Doc
): Promise<Map<string, { receipt: string; rate: Money; received: number }>> {
  const out = new Map<
    string,
    { receipt: string; rate: Money; received: number }
  >();
  if (
    doc.schemaName !== ModelNameEnum.PurchaseReceipt ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  return receiptRatesOf(doc.fyo, String(doc.returnAgainst));
}

/** What one stock entry of a receipt brought in. */
export interface ReceivedAt {
  units: number;
  value: Money;
}

export interface ReceiptRate {
  receipt: string;
  /** The average of its lines. */
  rate: Money;
  received: number;
  /** Issue 355: line by line. */
  each: ReceivedAt[];
  /** At how many prices: more than one, and `rate` is their average. */
  prices: number;
}

/**
 * Issue 221 S3: a receipt's rate and units received per item (and batch),
 * as returnedReceiptRates reads them for a return against it.
 */
export async function receiptRatesOf(
  fyo: Fyo,
  receipt: string
): Promise<Map<string, ReceiptRate>> {
  const out = new Map<string, ReceiptRate>();
  const doc = { fyo };
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['name', 'item', 'batch', 'quantity', 'rate', 'value'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: receipt,
    },
  })) as Record<string, unknown>[];
  const by = new Map<
    string,
    {
      q: number;
      v: Money;
      rates: Set<string>;
      each: (ReceivedAt & { entry: number })[];
    }
  >();
  for (const r of rows) {
    const q = Number(r.quantity);
    if (!(q > 0)) continue;
    const k = `${String(r.item)}\u0000${(r.batch as string) || ''}`;
    const rate = doc.fyo.pesa(String(r.rate ?? 0));
    const value =
      r.value === null || r.value === undefined || r.value === ''
        ? rate.mul(quantityText(q))
        : doc.fyo.pesa(String(r.value));
    const s = by.get(k) ?? {
      q: 0,
      v: doc.fyo.pesa(0),
      rates: new Set(),
      each: [],
    };
    s.q += q;
    s.v = s.v.add(value);
    s.rates.add(rate.store);
    s.each.push({ units: q, value, entry: Number(r.name) });
    by.set(k, s);
  }
  for (const [k, s] of by) {
    const rate =
      s.rates.size === 1
        ? doc.fyo.pesa([...s.rates][0])
        : s.v.div(quantityText(s.q));
    // Rows written at the same moment are read in any order; these are as entered.
    s.each.sort((a, b) => a.entry - b.entry);
    out.set(k, {
      receipt,
      rate,
      received: s.q,
      each: s.each,
      prices: s.rates.size,
    });
  }
  return out;
}

/**
 * Units of a purchase return's receipt (per item and batch) returned
 * against it by other posted returns: their stock entries.
 */
async function earlierReturnsOf(doc: Doc): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (
    doc.schemaName !== ModelNameEnum.PurchaseReceipt ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  const others = (
    (await doc.fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name'],
      filters: {
        returnAgainst: String(doc.returnAgainst),
        submitted: true,
        cancelled: false,
      },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => n !== doc.name);
  if (!others.length) return out;
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: ['in', others],
    },
  })) as Record<string, unknown>[];
  for (const r of rows) {
    const k = `${String(r.item)}\u0000${(r.batch as string) || ''}`;
    out.set(k, (out.get(k) ?? 0) - Number(r.quantity));
  }
  return out;
}

/** A goods return can't be on its day, nor on a later one: the way on. */
const tooFewLeft = (item: string, location: string, from: string[]) =>
  `${item} moved again after that day, and too few are left at ${location} since. ${
    from.length
      ? `Pacioli shows more stock in ${list(
          from
        )}. Check where the goods actually went back from and on what date. If they moved to ${location} first, record that transfer on its actual date only if it's missing. Keep the actual return date. If Pacioli won't accept the return from the right warehouse on that date, ask your accountant before proceeding.`
      : 'If the goods really went back, a receipt may be missing, or something may be entered twice: check that first, or ask your accountant.'
  }`;

/**
 * A goods return can't be on its day. Its date stays when it is the actual one:
 * `date` is no advice to use it. It only says how far the later records go,
 * where the failure itself names no day (`isSaid`).
 */
async function dateAgain(
  fyo: Fyo,
  from: string,
  date: string,
  item: string,
  isSaid = false
) {
  const isNextYear =
    (await fiscalYearStartOn(fyo, from)) !==
    (await fiscalYearStartOn(fyo, date));
  return `Pacioli has a later stock movement or bill for ${item}.${
    isSaid ? '' : ` Check the later records for ${item} through ${date}.`
  } Check the return date against your records. If ${from} is correct, keep that date. Show your accountant the receipt, both returns if there are two, any bill or debit note and this message before cancelling or re-entering anything.${
    isNextYear
      ? ' The later date falls in another financial year. Ask your accountant before changing anything.'
      : ''
  } If the draft date is wrong, discard the draft and make a new one with the actual return date.`;
}

/**
 * Issue 323: noted units go back at what their note credited, also on a day
 * before the bill put its VAT on the goods. With too little there to take it
 * from, that is refused: what to do then, or null when no bill is dated later.
 */
async function notedWayOut(
  fyo: Fyo,
  receipt: string,
  date: string
): Promise<string | null> {
  const names = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['name', 'date', 'returnAgainst'],
        filters: { ...filters, submitted: true, cancelled: false } as never,
        orderBy: 'name',
        order: 'asc',
      })) as { name: string; date: string; returnAgainst: string | null }[]
    ).map((x) => ({ ...x, day: storedCalendarDate(x.date) ?? '' }));
  const later = (await names({ backReference: receipt })).filter(
    (b) => !b.returnAgainst && b.day > date
  );
  if (!later.length) return null;
  const bills = later.map((b) => b.name);
  const notes = (await names({ returnAgainst: ['in', bills] })).map(
    (n) => n.name
  );
  if (!notes.length) return null;
  return `Units on debit note ${list(notes)} go back with what bill ${list(
    bills
  )} put on them, and that bill is dated later. Check both dates against your records. If the goods went back on ${date}, keep that date and ask your accountant how to enter the return.`;
}

/** Up to `quantity` from `lots` (taken in order; what is taken is removed). */
function takeLots(lots: LotPart[] | undefined, quantity: number): LotPart[] {
  const out: LotPart[] = [];
  let rest = quantity;
  for (const l of lots ?? []) {
    if (isNothing(rest, quantity)) break;
    const q = Math.min(l.quantity, rest);
    if (q <= 0) continue;
    out.push({
      source: l.source,
      quantity: q,
      ...(l.noted ? { noted: Math.min(l.noted, q) } : {}),
      ...(l.never === undefined ? {} : { never: Math.min(l.never, q) }),
      ...(l.inOrder ? { inOrder: true as const } : {}),
      // Issue 337: which of them they are, while all of them go together.
      ...(l.at && q === l.quantity ? { at: l.at } : {}),
      ...(l.rest && q === l.quantity ? { rest: l.rest } : {}),
      ...(l.own ? { own: l.own } : {}),
    });
    if (l.never) l.never = Math.max(0, l.never - q);
    l.quantity -= q;
    rest -= q;
  }
  return out;
}

/**
 * Lead r12 item 2: the lots a returned shipment took (its entries' `lots`,
 * per item, location and batch), less what its other posted returns put
 * back. Empty for anything but a customer return of a shipment that
 * recorded them (shipments posted before r12 didn't).
 */
async function returnedShipmentLots(doc: Doc): Promise<Map<string, LotPart[]>> {
  const out = new Map<string, LotPart[]>();
  if (
    doc.schemaName !== ModelNameEnum.Shipment ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  const fyo = doc.fyo;
  const rowsOf = async (names: string[]) =>
    names.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
          fields: [
            'item',
            'location',
            'batch',
            'lots',
            'quantity',
            'referenceType',
            'referenceName',
          ],
          filters: {
            referenceType: ModelNameEnum.Shipment,
            referenceName: ['in', names],
          },
        })) as Record<string, unknown>[])
      : [];
  const shipped = await rowsOf([String(doc.returnAgainst)]);
  const shippedLots = lotsByRow(shipped);
  for (const [i, r] of shipped.entries()) {
    const key = keyOf(String(r.item), String(r.location), r.batch as string);
    const list = out.get(key) ?? [];
    for (const l of shippedLots[i] ?? []) {
      const t = list.find((x) => x.source === l.source);
      if (t) t.quantity += l.quantity;
      else list.push({ ...l });
    }
    out.set(key, list);
  }
  // A return undoes its shipment from the most recent take: the lots it
  // took last are put back first.
  for (const list of out.values()) list.reverse();
  if (!out.size) return out;
  const others = (
    (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
      fields: ['name'],
      filters: {
        returnAgainst: String(doc.returnAgainst),
        submitted: true,
        cancelled: false,
      },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => n !== doc.name);
  const returned = await rowsOf(others);
  const returnedLots = lotsByRow(returned);
  for (const [i, r] of returned.entries()) {
    const key = keyOf(String(r.item), String(r.location), r.batch as string);
    const list = out.get(key);
    for (const l of returnedLots[i] ?? []) {
      const t = list?.find((x) => x.source === l.source);
      if (t) t.quantity = Math.max(0, t.quantity - l.quantity);
    }
  }
  return out;
}

/**
 * Issue 221 (agreed with tz1): for a customer return, the per-unit lowering
 * (−value ÷ units: VAT that raised the lot, issue 287, and a debit note's
 * entry count the other way) of each lot by the value-only entries after the returned
 * shipment in the stock order (issue 184's, the one every reader takes), by
 * lot. A shipment after such an entry took its units at their lowered cost
 * already (its stored values), and one from before #63 recorded no lots:
 * nothing for either.
 */
async function lotLoweredSince(doc: Doc): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (
    doc.schemaName !== ModelNameEnum.Shipment ||
    !doc.isReturn ||
    !doc.returnAgainst
  ) {
    return out;
  }
  const fyo = doc.fyo;
  const shipped = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item'],
    filters: {
      referenceType: ModelNameEnum.Shipment,
      referenceName: String(doc.returnAgainst),
    },
  })) as { item: string }[];
  if (!shipped.length) return out;
  const items = [...new Set(shipped.map((r) => r.item))];
  const rows = await stockEntriesInOrder(
    fyo,
    ['quantity', 'value', 'lots', 'referenceType', 'referenceName'],
    { item: ['in', items] }
  );
  let after = -1;
  for (const [i, r] of rows.entries())
    if (
      r.referenceType === ModelNameEnum.Shipment &&
      r.referenceName === String(doc.returnAgainst)
    )
      after = i;
  for (const r of rows.slice(after + 1)) {
    if (Number(r.quantity) !== 0) continue;
    const lots = parseLots(r.lots) ?? [];
    // Issue 301: what the one entry of a pair changes, the other changes back,
    // and no sale's cost is different for them.
    if (lots.some((l) => l.year)) continue;
    const units = lots.reduce((a, l) => a + l.quantity, 0);
    if (!units) continue;
    const perUnit = readMoney(fyo, r, 'value').neg().div(quantityText(units));
    for (const l of lots) {
      out.set(l.source, (out.get(l.source) ?? fyo.pesa(0)).add(perUnit));
    }
  }
  return out;
}

/**
 * A shipment return's goods come back at the returned shipment's cost per
 * unit (its stored values; none for one posted before the rule).
 */
async function returnedUnitCosts(doc: Doc): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!doc.isReturn || !doc.returnAgainst) {
    return out;
  }
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: String(doc.returnAgainst),
    },
  })) as Record<string, unknown>[];
  const sums = new Map<string, { q: number; v: Money }>();
  for (const r of rows) {
    if (r.value === null || r.value === undefined || r.value === '') continue;
    const k = `${String(r.item)}\u0000${(r.batch as string) || ''}`;
    const s = sums.get(k) ?? { q: 0, v: doc.fyo.pesa(0) };
    s.q += Math.abs(Number(r.quantity));
    s.v = s.v.add(doc.fyo.pesa(String(r.value)).abs());
    sums.set(k, s);
  }
  for (const [k, s] of sums) {
    if (s.q > 0) out.set(k, s.v.div(quantityText(s.q)));
  }
  return out;
}

/** The values this document's own stored entries hold, per line side. */
export async function postedEntryValues(doc: Doc): Promise<{
  inward: Money;
  outward: Money;
  complete: boolean;
}> {
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['quantity', 'value'],
    filters: { referenceType: doc.schemaName, referenceName: String(doc.name) },
  })) as Record<string, unknown>[];
  let inward = doc.fyo.pesa(0);
  let outward = doc.fyo.pesa(0);
  let complete = rows.length > 0;
  for (const r of rows) {
    if (r.value === null || r.value === undefined || r.value === '') {
      complete = false;
      continue;
    }
    const value = doc.fyo.pesa(String(r.value));
    if (Number(r.quantity) > 0) inward = inward.add(value);
    else outward = outward.add(value.neg());
  }
  return { inward, outward, complete };
}

export interface LaterEntry {
  date: string;
  quantity: number;
  referenceType: string;
  referenceName: string;
}

/**
 * Pacioli (#18, r7 item 4; verifier-2 r21): the quantity of an item at a
 * location (and batch) by calendar date in the company's time zone: on or
 * before `date` (entries of that day already posted count, posting order),
 * and the later entries in order (calendar date, then posting order), so a
 * back-dated outward entry can be checked against the running balance at
 * every later date, not only the net of them.
 */
export async function stockQuantityAround(
  fyo: Fyo,
  input: {
    item: string;
    location: string;
    batch?: string;
    serialNumber?: string;
    date: string;
    /** Issue 281: as if these (`sourceOf`) were cancelled. */
    without?: Set<string>;
  }
): Promise<{ before: number; after: number | null; later: LaterEntry[] }> {
  const posted = await stockEntriesInOrder(
    fyo,
    ['quantity', 'batch', 'serialNumber', 'referenceType', 'referenceName'],
    { item: input.item, location: input.location }
  );
  // Issue 215: and a batch's earlier drafts (withPendingStockEntries), last
  // on their date, as rawEntries counts them (issue 184: the same order).
  const pending = (pendingStock.get(fyo) ?? [])
    .filter((e) => e.item === input.item && e.location === input.location)
    .map((e) => ({ ...e, pending: true }));
  const rows = (pending.length
    ? inStockOrder<Record<string, unknown>>(
        [...posted, ...pending],
        await stockDatesUpdatedAt(fyo)
      )
    : posted) as unknown as {
    calendarDate: string;
    quantity: number;
    batch?: string | null;
    serialNumber?: string | null;
    referenceType: string;
    referenceName: string;
  }[];
  const before = new Total();
  let after: Total | null = null;
  const later: LaterEntry[] = [];
  for (const r of rows) {
    if (input.batch && (r.batch || '') !== input.batch) continue;
    if (input.serialNumber && r.serialNumber !== input.serialNumber) continue;
    if (input.without?.has(sourceOf(r.referenceType, r.referenceName)))
      continue;
    const d = r.calendarDate;
    if (d <= input.date) {
      before.add(Number(r.quantity));
    } else {
      after = (after ?? new Total()).add(Number(r.quantity));
      later.push({
        date: d,
        quantity: Number(r.quantity),
        referenceType: r.referenceType,
        referenceName: r.referenceName,
      });
    }
  }
  return {
    before: before.value,
    after: after?.value ?? null,
    later,
  };
}

/**
 * Pacioli (#18, verifier-2 r20): what a stock document will post, as the
 * approval signs it: the rows its getPosting() builds (account, debit,
 * credit), merged per account and side, sorted. Kept on the document as
 * `postingPreview` (a read-only formula, so a save and request_approval's
 * projection both refresh it); a valuation or an account that changes after
 * approval changes it, and the gate finds the approval stale.
 */
export async function postingPreviewOf(doc: {
  getPosting(): Promise<{
    entries: { account?: string; debit?: Money; credit?: Money }[];
  } | null>;
  fyo: Fyo;
}): Promise<string> {
  const posting = await doc.getPosting();
  const rows = new Map<
    string,
    { account: string; debit: Money; credit: Money }
  >();
  for (const e of posting?.entries ?? []) {
    const account = String(e.account ?? '');
    const r = rows.get(account) ?? {
      account,
      debit: doc.fyo.pesa(0),
      credit: doc.fyo.pesa(0),
    };
    r.debit = r.debit.add(e.debit ?? 0);
    r.credit = r.credit.add(e.credit ?? 0);
    rows.set(account, r);
  }
  const d = decimalsOf(doc.fyo);
  return JSON.stringify(
    [...rows.values()]
      .sort((a, b) =>
        a.account < b.account ? -1 : a.account > b.account ? 1 : 0
      )
      .map((r) => ({
        account: r.account,
        debit: r.debit.round(d),
        credit: r.credit.round(d),
      }))
  );
}
