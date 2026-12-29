/**
 * Issue 358: goods that one receipt has at several prices go back to the
 * supplier at the price of their own line, and a debit note for another line
 * moves the difference to the goods kept, sold or used. In every country,
 * first in, first out. The units are followed as in issue 337 (noteLines.ts),
 * by the receipt's lines instead of a bill's. At average cost: averagePrices.ts.
 *
 * Not where a bill put VAT or a discount on these goods, first in, first out:
 * noteSwaps.ts has those, with the price in what each unit is worth. At average
 * cost they are here, when one bill is for all that came in.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { AverageStory, isPart } from './averagePrices';
import { BillParts } from './billParts';
import type { AverageLine, AverageSwap, PostedAt } from './averagePrices';
import { isAsDelivered, isAtPrice } from './lineUnits';
import { LineStory } from './noteLines';
import type { LineSwap } from './noteLines';
import { asPosted, linesOf, storedSwaps, swapsAt } from './noteSwaps';
import type { Line, NoteSwap } from './noteSwaps';
import type { UnitEvent } from './billParts';
import { goesByOwnLines } from './ownLines';
import { noteBackParts } from './receiptBilling';
import {
  receiptDiscountParts,
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { receiptEvents, stockPlace } from './receiptEvents';
import { unitsGone } from './receiptUnits';
import { decimalsOf, sourceOf, valuationMethodOf } from './valuation';
import type { LotPart, UnitsAt } from './valuation';

const keyOf = (item: unknown, batch: unknown) =>
  `${String(item ?? '')}\u0000${(batch as string) || ''}`;

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const dayOf = (date: unknown) =>
  storedCalendarDate(date as Date | string) ?? String(date ?? '').slice(0, 10);

/** Whether `invoice` puts VAT or a discount on these goods. */
const hasPart = async (invoice: Invoice, key: string) =>
  (await receiptLineDiscounts(invoice)).some(
    (l) => keyOf(l.item, invoice.items?.[l.index]?.batch) === key
  );

/** What a receipt has of some goods, by its lines as they came in. */
interface Prices {
  each: number[];
  units: number[];
  /** The fewest units of a line at the price: its value was rounded once. */
  told?: number[];
}

const pricesOf = (lines: AverageLine[], came: Came[]): Prices => ({
  each: lines.map((l) => l.price),
  units: lines.map((l) => l.units),
  told: lines.map((l) =>
    Math.min(
      l.units,
      ...came.flatMap((c) =>
        c.price === l.price && c.units > 0 ? c.units : []
      )
    )
  ),
});

type Came = UnitEvent & { kind: 'in' };
const cameIn = (events: UnitEvent[]) =>
  events.flatMap((e): Came[] => (e.kind === 'in' ? [e] : []));

/**
 * Whether goods can have a cancelled bill's VAT yet (keptVat.ts): `item` moved
 * while a bill of the receipt stood that is cancelled now.
 */
async function hasCancelledPart(
  fyo: Fyo,
  receipt: string,
  item: string
): Promise<boolean> {
  const type = ModelNameEnum.PurchaseInvoice;
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst'],
      filters: { backReference: receipt, cancelled: true },
    })) as { name: string; returnAgainst: string | null }[]
  ).filter((b) => !b.returnAgainst);
  if (!bills.length) return false;
  const stood = new Map<string, { from: string; to: string }>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'created', 'reverts'],
    filters: {
      referenceType: type,
      referenceName: ['in', bills.map((b) => b.name)],
    },
  })) as { referenceName: string; created: string; reverts?: string }[]) {
    const at = stood.get(r.referenceName) ?? { from: '', to: '' };
    const side = r.reverts ? 'to' : 'from';
    if (!at[side] || r.created < at[side]) at[side] = r.created;
    stood.set(r.referenceName, at);
  }
  const moved = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['created'],
      filters: { item },
    })) as { created: string }[]
  ).map((r) => r.created);
  return bills.some(({ name }) => {
    const { from, to } = stood.get(name) ?? { from: '', to: '' };
    return !from || !to || moved.some((at) => from <= at && at <= to);
  });
}

/** The receipt's line with this price; none if none or several fit. */
export function lineOf(fyo: Fyo, prices: Prices, price: number) {
  const { each, units, told = units } = prices;
  const least = 10 ** -decimalsOf(fyo);
  // A line's value is rounded once, as a whole.
  const its = each.flatMap((p, i) =>
    isAtPrice(p, price, told[i], least) ? [i] : []
  );
  const isOne = its.every((i) => each[i] === each[its[0]]);
  return its.length && isOne ? its[0] : undefined;
}

/** What a goods return posts: its units, and what that changes for others. */
interface Sent {
  at: UnitsAt[];
  own: LotPart['own'];
  swaps: NoteSwap[];
  /**
   * At average cost: what the units leave the stock at. `swaps` are then for
   * all lines of the goods return so far.
   */
  leaves?: Money;
  /** Issue 355: how many no bill was for, where the bills are for some. */
  never?: number;
  /** Issue 379: units that notes waited for before these went back. */
  waits: number;
  /** Issue 379: an older version would read it another way. */
  isHeld: boolean;
  /** Issue 426: an older version has one average for all places. */
  isOwnWay: boolean;
  /** Issue 426: as `AverageStory.isUnsure`. */
  isUnsure: boolean;
}

/** What goods kept have of a bill for all: its lines, and `put` by a draft. */
interface OneBill {
  lines: AverageLine[];
  put?: number;
  /** Issue 426: the same, by location; `all` with those gone. */
  base?: PostedAt;
  /** Issue 355: bills for some of the goods only, or several. */
  inParts?: boolean;
}

/**
 * The lines of a bill for all that came in, by the receipt's prices; those
 * alike as one. Null when it isn't, or every unit has the same.
 */
function billedLines(events: UnitEvent[], bill: Line[]): AverageLine[] | null {
  const open = new Map<number, number>();
  for (const e of events)
    if (e.kind === 'in')
      open.set(e.price ?? 0, round((open.get(e.price ?? 0) ?? 0) + e.units));
  const out: Required<Omit<AverageLine, 'isOpen'>>[] = [];
  for (const l of bill) {
    const price = [...open.keys()].find((p) => isSame(p, l.rate));
    if (price === undefined) return null;
    open.set(price, round(open.get(price)! - l.units));
    const same = out.find((x) => x.price === price && isPart(x, l));
    if (!same) {
      out.push({ price, part: l.part, units: l.units });
      continue;
    }
    const units = round(same.units + l.units);
    same.part = (same.part * same.units + l.part * l.units) / units;
    same.units = units;
  }
  return out.length > 1 && [...open.values()].every((n) => !n) ? out : null;
}

const isSame = (a: number, b: number) => Math.abs(a - b) < 0.01;
const isMore = (s: LineSwap | AverageSwap) => 'isMore' in s && !!s.isMore;

/**
 * Issue 379: documents that didn't move what the rule says: whether the way
 * from before it is nearer, and how far off the first way was.
 */
const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
/** By kind and name: a series of one's own can give two the same name. */
type Ways = Map<string, { isOld: boolean; off: number; isKept?: boolean }>;

export class PriceStory {
  /** At average cost, with what the bill put on the goods. */
  private bill?: OneBill;

  private constructor(
    private readonly fyo: Fyo,
    private readonly receipt: string,
    private readonly key: string,
    private readonly story: LineStory | AverageStory,
    private readonly prices: Prices
  ) {}

  /**
   * Null where the receipt has one price for `key`, or it can't be told. Nor
   * for goods on which a bill put VAT or a discount, first in, first out:
   * noteSwaps.ts has those.
   */
  static async of(
    doc: Doc,
    receipt: string,
    key: string,
    /** Issue 415: false for a line that can't go at its own price. */
    byOwnLines = true
  ): Promise<PriceStory | null> {
    // Issue 379: each document as it posted, so again from the start for each
    // that an earlier version posted another way.
    // They are of one reading: another tells other amounts.
    const none = (): Ways => new Map();
    const ways: [Ways, Ways, Ways] = [none(), none(), none()];
    const said = () => JSON.stringify(ways.map((w) => [...w]));
    if (byOwnLines) {
      const own = await PriceStory.read(doc, receipt, key, ways, true);
      // Null if a goods return so far moved anything but what its line says.
      if (own) return own;
      for (const w of ways) w.clear();
    }
    for (;;) {
      const before = said();
      const own = await PriceStory.read(doc, receipt, key, ways);
      if (said() === before) return own;
    }
  }

  private static async read(
    doc: Doc,
    receipt: string,
    key: string,
    [ofAll, ofParts, ways]: [Ways, Ways, Ways],
    isByOwn = false
  ): Promise<PriceStory | null> {
    const { fyo } = doc;
    const isFifo = valuationMethodOf(fyo) === 'FIFO';
    const [item] = key.split('\u0000');
    const told = (
      await receiptEvents(fyo, receipt, [item], {
        except: doc.name,
        byPrice: true,
      })
    ).get(key);
    // Issue 415: then its bills and debit notes say nothing about the units.
    if (isByOwn && !(told && (await goesByOwnLines(doc, receipt, key, told))))
      return null;
    const events = isByOwn
      ? told?.filter((e) => e.kind !== 'bill' && e.kind !== 'note')
      : told;
    const came = cameIn(events ?? []);
    const each = came.map((e) => e.price ?? 0);
    const billed =
      events &&
      !isByOwn &&
      !isFifo &&
      (await PriceStory.billed(doc, receipt, key, events, ofAll));
    if (billed) return billed;
    const inParts =
      events &&
      !isByOwn &&
      !isFifo &&
      (await PriceStory.inParts(doc, receipt, key, events, ofParts));
    if (inParts) return inParts;
    if (!events || each.every((p) => p === each[0])) return null;
    const lines = [...new Set(each)].map((price) => ({
      price,
      units: came.reduce((a, e) => (e.price === price ? a + e.units : a), 0),
    }));
    const prices = isFifo
      ? { each, units: came.map((e) => e.units) }
      : pricesOf(lines, came);
    const least = 10 ** -decimalsOf(fyo);
    const story = isFifo
      ? new LineStory(
          (a, b, byPrice) => !byPrice || each[a] === each[b],
          least,
          each.map(String)
        )
      : new AverageStory(lines, least);
    const own = new PriceStory(fyo, receipt, key, story, prices);
    own.ways = ways;
    own.isByOwn = isByOwn;
    for (const [i, e] of events.entries()) {
      if (!own.add(e)) return null;
      if (e.kind === 'returned' && !(await own.isAsPosted(e, events[i + 1])))
        return null;
      own.events.push(e);
      own.isAfterOlder ||= e.kind === 'returned' && !e.own;
      if ((e.kind !== 'note' && e.kind !== 'bill') || !e.of) continue;
      own.forget();
      const load = fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, e.of);
      const invoice = (await load) as Invoice;
      if (e.kind === 'bill') {
        // At average cost those are on every unit alike, beside the price.
        if (isFifo && (await hasPart(invoice, key))) return null;
        const gone = own.goneOf(invoice);
        const rest = await own.closedBy(invoice);
        // At average cost what went back before this rule is told by itself.
        const isPosted =
          !isFifo || (rest && (await storedSwaps(invoice)).length > 0);
        if (rest) story.note(rest, !!isPosted, true);
        else own.billedSince(gone);
        if (!(await own.readAt(invoice))) return null;
        continue;
      }
      const its = own.named(invoice);
      if (!its) return null;
      own.noted(its);
      const swaps = story.note(its, true, own.isOld(PurchaseInvoice, e.of));
      if (!(await own.isIts(invoice, swaps))) return null;
      if (!(await own.readAt(invoice))) return null;
    }
    return own;
  }

  /** Issue 379: which posted documents went by the rule from before it. */
  private ways: Ways = new Map();

  private isOld(schemaName: string, name = ''): boolean {
    return !!this.ways.get(sourceOf(schemaName, name))?.isOld;
  }

  /** Issue 415: its bills and debit notes change nothing (ownLines.ts). */
  isByOwn = false;

  private moved = 0;

  /** A goods return: what all its lines moved. */
  private async isAsPosted(
    e: UnitEvent & { kind: 'returned' },
    next?: UnitEvent
  ): Promise<boolean> {
    const { story } = this;
    const isByPlace = story instanceof AverageStory && story.isByPlace;
    // Issue 426: at which average it left is what its rows say.
    if (isByPlace && e.cost !== undefined) story.leftAt(e.cost);
    if (!e.of || !e.own) return true;
    if (story instanceof LineStory) this.moved += this.sumOf(story.swaps);
    else this.moved = story.moves;
    if (next?.kind === 'returned' && next.of === e.of) return true;
    const { moved } = this;
    this.moved = 0;
    const isKept = this.ways.get(sourceOf(PurchaseReceipt, e.of))?.isKept;
    if (isKept && !isByPlace) return true;
    const sent = await this.fyo.doc.getDoc(PurchaseReceipt, e.of);
    if (!isKept && !(await this.compare(sent, moved))) return false;
    return await this.readAt(sent);
  }

  /** Issue 426: what a posted document did in each place, as its rows say. */
  private async readAt(doc: Doc): Promise<boolean> {
    const { story } = this;
    if (!(story instanceof AverageStory) || !story.isByPlace) return true;
    const [item, batch] = this.key.split('\u0000');
    const isBill = doc.schemaName === PurchaseInvoice && !doc.isReturn;
    const withPart = isBill && !!this.bill;
    const goods = { item, batch };
    const posted = await swapsAt(doc, this.receipt, goods, withPart);
    // The bill's part of the goods that are gone has no row of its own.
    if (posted && withPart) posted.all = story.changed;
    if (posted) story.postedAt(posted);
    return !!posted;
  }

  private async isIts(
    note: Invoice,
    swaps: (LineSwap | AverageSwap)[]
  ): Promise<boolean> {
    if (this.ways.get(sourceOf(PurchaseInvoice, note.name!))?.isKept)
      return true;
    return await this.compare(note, this.sumOf(swaps));
  }

  private sumOf(swaps: (LineSwap | AverageSwap)[]): number {
    return this.changesOf(swaps).reduce((a, m) => a + m.float, 0);
  }

  /** Issue 426: of one change in several places, the whole is rounded once. */
  private changesOf(swaps: (LineSwap | AverageSwap)[]): Money[] {
    let sum = 0;
    let told = this.fyo.pesa(0);
    return swaps.map((s, i) => {
      if (!isMore(s)) [sum, told] = [0, this.fyo.pesa(0)];
      const next = swaps[i + 1];
      if (!isMore(s) && !(next && isMore(next))) return this.changeOf(s);
      const { was, now } = s as AverageSwap;
      sum += was - now;
      const its = this.money(sum).sub(told);
      told = told.add(its);
      return its;
    });
  }

  /**
   * Whether a posted document moved `amount`. If not, it is read the way from
   * before issue 379, if that is nearer to what its rows say.
   */
  private async compare(doc: Doc, amount: number): Promise<boolean> {
    const keys = ((doc.items ?? []) as { item?: string; batch?: string }[]).map(
      (l) => keyOf(l.item, l.batch)
    );
    const posted = (await storedSwaps(doc))
      .filter((s) => keys[s.index] === this.key)
      .reduce((a, s) => a + s.amount.float, 0);
    const off = Math.abs(posted - amount);
    const id = sourceOf(doc.schemaName, doc.name!);
    const was = this.ways.get(id);
    const least = 5.5 * 10 ** -decimalsOf(this.fyo);
    if (!was && off <= least) return true;
    // Kept: this way or the other, it isn't asked again.
    if (!was) this.ways.set(id, { isOld: true, off });
    else if (off < was.off - least) was.isKept = true;
    else this.ways.set(id, { isOld: false, off, isKept: true });
    return !!was && was.isKept === true;
  }

  /**
   * At average cost, the goods of a receipt with one bill for all that came in,
   * which put VAT or a discount on some of them, or not the same on all. Null
   * when it isn't so, or no story tells it. What a document from before this
   * rule left stays: each later one moves only its own difference.
   */
  private static async billed(
    doc: Doc,
    receipt: string,
    key: string,
    events: UnitEvent[],
    ways: Ways
  ): Promise<PriceStory | null> {
    const { fyo } = doc;
    const account = receivedNotBilledAccount(fyo);
    const type = ModelNameEnum.PurchaseInvoice;
    const load = async (name: string) =>
      (await fyo.doc.getDoc(type, name)) as Invoice;
    const mine = doc.schemaName === type && !doc.isReturn;
    const all = events.flatMap((e) => (e.kind === 'bill' ? [e] : []));
    if (!account || !isVietnamCompany(fyo)) return null;
    if (all.length + Number(mine) !== 1) return null;
    const bill = mine ? (doc as Invoice) : await load(all[0].of!);
    const its = (await linesOf(bill, account)).filter((l) => l.key === key);
    const lines = its.some((l) => l.hasPart) && billedLines(events, its);
    if (!lines) return null;
    if (await hasCancelledPart(fyo, receipt, key.split('\u0000')[0]))
      return null;
    // Before its bill: at the cost of that day.
    if (doc.schemaName === ModelNameEnum.PurchaseReceipt)
      if (dayOf(doc.date) < dayOf(bill.date)) return null;
    const story = new AverageStory(lines, 10 ** -decimalsOf(fyo));
    const prices = pricesOf(lines, cameIn(events));
    const own = new PriceStory(fyo, receipt, key, story, prices);
    own.bill = { lines };
    own.ways = ways;
    const isOnePrice = lines.every((l) => l.price === lines[0].price);
    const price = String(lines[0].price);
    let isBilled = false;
    for (const [i, e] of events.entries()) {
      const isBack = e.kind === 'returned';
      const isOlder = isBack && !e.own;
      own.isAfterOlder ||= isOlder && isBilled;
      const isIts = isOlder && isOnePrice;
      if (!story.add(isIts ? { ...e, own: { at: [], price } } : e)) return null;
      // Of several prices, it went at their average: the stock has the rest.
      if (isBack && isBilled && (e.own || isIts))
        if (!(await own.leftAs(e, events[i + 1]))) return null;
      own.forget(e);
      if (e.kind === 'bill') {
        isBilled = true;
        story.bill();
        if (!(await own.readAt(bill))) return null;
      }
      if (e.kind === 'note') {
        const note = await load(e.of!);
        const named = await own.namedPart(note);
        if (!named) return null;
        story.note(named);
        if (!(await own.readAt(note))) return null;
      }
    }
    if (mine) {
      const parts = (await receiptDiscountParts(bill)).filter(
        (p) => keyOf(p.item, p.batch) === key
      );
      own.bill.put = parts.reduce(
        (a, p) => a - p.inStock.float - p.sold.float,
        0
      );
      const at = new Map<string, number>();
      for (const p of parts)
        at.set(p.location, (at.get(p.location) ?? 0) - p.inStock.float);
      own.bill.base = { at, all: own.bill.put };
    }
    return own;
  }

  /**
   * Issue 355: the same with bills for some of the goods only, or several: each
   * of their lines is for units that came in at its price. A line's units have
   * the price of the receipt, and with their bill its VAT less its discount.
   */
  private static async inParts(
    doc: Doc,
    receipt: string,
    key: string,
    events: UnitEvent[],
    ways: Ways
  ): Promise<PriceStory | null> {
    const { fyo } = doc;
    const account = receivedNotBilledAccount(fyo);
    if (!account || !isVietnamCompany(fyo)) return null;
    const came = cameIn(events);
    const each = [...new Set(came.map((e) => e.price ?? 0))];
    if (each.length < 2 || !events.some((e) => e.kind === 'bill')) return null;
    if (await hasCancelledPart(fyo, receipt, key.split('\u0000')[0]))
      return null;
    const load = async (name: string) =>
      (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice;
    const lines: AverageLine[] = each.map((price) => ({
      price,
      units: came.reduce((a, e) => (e.price === price ? a + e.units : a), 0),
      isOpen: true,
    }));
    const prices = pricesOf([...lines], came);
    const story = new AverageStory(lines, 10 ** -decimalsOf(fyo));
    const own = new PriceStory(fyo, receipt, key, story, prices);
    own.bill = { lines, inParts: true };
    own.ways = ways;
    let hasPart = false;
    for (const [i, e] of events.entries()) {
      // From before the rule: at an average, and it isn't told of which.
      if (e.kind === 'returned' && !e.own) return null;
      if (!own.add(e)) return null;
      if (e.kind === 'returned') {
        const next = events[i + 1];
        if (!(await own.leftAs(e, next))) return null;
        if (!(await own.isAsPosted(e, next))) return null;
      }
      own.forget(e);
      if (e.kind === 'bill') {
        const bill = await load(e.of!);
        if (doc.schemaName === ModelNameEnum.PurchaseReceipt)
          if (dayOf(doc.date) < dayOf(bill.date)) return null;
        const some = await own.partsOf(bill);
        if (!some) return null;
        hasPart ||= some.some((l) => l.hasPart);
        // Those that it leaves out are what went back, whatever that said.
        const rest = await own.closedBy(bill);
        if (rest) story.note(rest, true, true);
        if (!story.billSome(some, true)) return null;
        // Issue 379: it moved what a waiting debit note differs by.
        if (!rest && (await storedSwaps(bill)).length) story.meetOwed();
        if (!(await own.readAt(bill))) return null;
      }
      if (e.kind === 'note') {
        const note = await load(e.of!);
        const named = await own.namedPart(note);
        // By the receipt's lines here: `namedPart` tells those with a bill.
        const at = own.named(note);
        if (!named || !at) return null;
        own.noted(at);
        story.note(named);
        if (!(await own.readAt(note))) return null;
      }
    }
    return hasPart ? own : null;
  }

  /** The goods return whose cost isn't the average that is known now. */
  private astray?: string;

  /**
   * At average cost: whether this posted goods return took what the story says,
   * at the average of then. A document cancelled since can have changed that
   * one; then what the return moved as well has to make up for it.
   */
  private async leftAs(
    e: UnitEvent & { kind: 'returned' },
    next?: UnitEvent
  ): Promise<boolean> {
    const { fyo, key, story } = this;
    if (!(story instanceof AverageStory)) return false;
    const least = 5.5 * 10 ** -decimalsOf(fyo);
    const cost = e.cost ?? 0;
    if (Math.abs(cost - story.leaves) > least) {
      if (!e.of) return false;
      this.astray = e.of;
    }
    story.leftAt(cost);
    // Told once for all lines of it.
    if (!e.of || (this.astray !== e.of && !story.isByPlace)) return true;
    if (next?.kind === 'returned' && next.of === e.of) return true;
    const sent = await fyo.doc.getDoc(ModelNameEnum.PurchaseReceipt, e.of);
    const keys = (sent.items as { item: string; batch?: string }[]).map((l) =>
      keyOf(l.item, l.batch)
    );
    const moved = (await storedSwaps(sent))
      .filter((s) => keys[s.index] === key)
      .reduce((a, s) => a + s.amount.float, 0);
    if (this.astray === e.of && Math.abs(story.moves - moved) > least)
      return false;
    return await this.readAt(sent);
  }

  /**
   * The lines of the bill that a debit note's are for. Null too when some went
   * back neither before nor after it: it takes their part off the cost itself.
   */
  private async namedPart(note: Invoice) {
    const account = receivedNotBilledAccount(this.fyo)!;
    const { lines } = this.bill!;
    const out: { index: number; line: number; units: number }[] = [];
    for (const l of await linesOf(note, account)) {
      if (l.key !== this.key) continue;
      const line = lines.findIndex(
        (x) => !x.isOpen && isSame(x.price, l.rate) && isPart(x, l)
      );
      if (line < 0) return null;
      out.push({ index: l.index, line, units: l.units });
    }
    const isOff = (await noteBackParts(note)).some(
      (p) => keyOf(p.item, p.batch) === this.key && p.rated > 0
    );
    return isOff ? null : out;
  }

  /** Goods went back as before this rule, so the stock may be short of it. */
  isAfterOlder = false;
  /** First in, first out: what happened to the units. */
  private readonly events: UnitEvent[] = [];

  /**
   * First in, first out: units that `left` the stock at another value than they
   * are worth, since goods went back before this rule at the average price. The
   * goods kept, sold or used take the difference.
   */
  private restOf(left: Money): AverageSwap[] {
    const { story } = this;
    if (!(story instanceof LineStory)) return [];
    const now = story.took.reduce(
      (a, u) => a + u.units * (this.prices.each[u.line ?? -1] ?? NaN),
      0
    );
    const { parts } = BillParts.of(
      'FIFO',
      this.events
        .filter((e) => e.kind !== 'bill' && e.kind !== 'note')
        .map((e) => ({ ...e, day: undefined }))
    );
    const units = round(parts.places().reduce((a, p) => a + p.units, 0));
    const placed = parts.add({ kind: 'bill', units });
    if (!placed || Number.isNaN(now)) return [];
    return [{ to: 0, units, placed, was: left.float, now }];
  }

  /** Units of each line that the bills so far are for; null: can't be told. */
  private billed: Map<number, number> | null = new Map();

  /**
   * With this bill, every unit that came in is billed or went back. Then what
   * the bills leave out of each line is what went back, by line.
   */
  private async closedBy(bill: Invoice) {
    // Issue 379: a waiting debit note is for goods that had gone back before
    // the bill leaves out others.
    const isMet = this.story.waiting() > 0 && this.goneOf(bill).length > 0;
    const its = this.billed && this.named(bill);
    if (!its) this.billed = null;
    if (!its || !this.billed) return null;
    for (const { line, units } of its)
      this.billed.set(line, round((this.billed.get(line) ?? 0) + units));
    const came = new Map<number, number>();
    for (const [i, units] of this.prices.units.entries()) {
      const line = this.prices.each.indexOf(this.prices.each[i]);
      came.set(line, round((came.get(line) ?? 0) + units));
    }
    const rest = [...came]
      .map(([line, units]) => ({
        line,
        units: round(units - (this.billed!.get(line) ?? 0)),
      }))
      .filter((x) => x.units);
    if (isMet) return null;
    const open = rest.reduce((a, x) => round(a + x.units), 0);
    if (!rest.length || rest.some((x) => x.units < 0)) return null;
    if (open !== this.story.unnamed()) return null;
    const at = [...came].map(([line, units]) => ({
      came: units,
      left: round(
        units - (this.billed!.get(line) ?? 0) + (this.credited.get(line) ?? 0)
      ),
      back: this.backOpen.get(line) ?? 0,
    }));
    const isTold = at.reduce((a, x) => round(a + x.back), 0) === open;
    // Units that had a bill when they went back wait for their debit note, and
    // so do those on a bill for all that was delivered. A bill that an earlier
    // version posted counted them, too: its rows say it.
    if ([...this.backBilled.values()].every((n) => !n))
      if (!isTold || !isAsDelivered(at)) return rest;
    return (await storedSwaps(bill)).length ? rest : null;
  }

  /** Units of each line that had a bill when they went back; no note yet. */
  private readonly backBilled = new Map<number, number>();
  private readonly backOpen = new Map<number, number>();
  /** Units of each line that a debit note took off though none had gone back. */
  private readonly credited = new Map<number, number>();

  /** Adds a document but a bill or a note, which `closedBy` and `noted` have. */
  private add(e: UnitEvent): boolean {
    const before = this.story.unnamed();
    if (!this.story.add(this.withOpen(e))) return false;
    const units = round(this.story.unnamed() - before);
    const price = e.kind === 'returned' ? e.own?.price : undefined;
    if (!(units > 0) || price === undefined) return true;
    const { each, units: came } = this.prices;
    const line = lineOf(this.fyo, this.prices, Number(price));
    if (line === undefined) return false;
    const all = came.reduce(
      (a, n, i) => (each[i] === each[line] ? a + n : a),
      0
    );
    const of = (m: Map<number, number>) => m.get(line) ?? 0;
    const billed = this.billed?.get(line) ?? 0;
    // Those without a bill go first. More than came in at its price are others.
    const open = Math.max(0, round(all - billed - of(this.backOpen)));
    const never = Math.min(units, open);
    const its = Math.min(
      round(units - never),
      Math.max(0, round(billed - of(this.backBilled)))
    );
    this.backOpen.set(line, round(of(this.backOpen) + never));
    this.backBilled.set(line, round(of(this.backBilled) + its));
    return true;
  }

  /**
   * Issue 379: of `backOpen`, those that a debit note for their line named. It
   * took them off the bill, so as many that are here have none again.
   */
  private readonly reopened = new Map<number, number>();
  /** And those that a bill was for after they had gone back. */
  private readonly billedLater = new Map<number, number>();
  private readonly laterNoted = new Map<number, number>();
  private goneAt(line: number): number {
    const back = this.backOpen.get(line) ?? 0;
    const of = (m: Map<number, number>) => m.get(line) ?? 0;
    return Math.max(0, round(back - of(this.reopened) - of(this.billedLater)));
  }

  /** Units of a line that came in and that no bill was for so far. */
  private openAt(line: number): number {
    const { each, units } = this.prices;
    const all = units.reduce(
      (a, n, i) => (each[i] === each[line] ? a + n : a),
      0
    );
    const billed = this.billed?.get(line) ?? 0;
    return Math.max(0, round(all - billed - this.goneAt(line)));
  }

  /** Issue 379: a goods return, with how many of its price had no bill. */
  private withOpen(e: UnitEvent): UnitEvent {
    if (e.kind !== 'returned' || !e.own?.price) return e;
    if (this.isOld(PurchaseReceipt, e.of))
      return { ...e, without: 0, isOld: true };
    if (this.bill) return e;
    const line = lineOf(this.fyo, this.prices, Number(e.own.price));
    return line === undefined ? e : { ...e, without: this.openAt(line) };
  }

  /** Issue 379: of a bill's units, by line, those that had gone back. */
  private goneOf(bill: Invoice): { line: number; units: number }[] {
    const left = new Map<number, number>();
    return (this.billed && this.named(bill) ? this.named(bill)! : []).flatMap(
      ({ line, units }) => {
        const gone = Math.min(
          left.get(line) ?? this.goneAt(line),
          Math.max(0, round(units - this.openAt(line)))
        );
        left.set(line, round((left.get(line) ?? this.goneAt(line)) - gone));
        return gone > 0 ? [{ line, units: gone }] : [];
      }
    );
  }

  /** They have a bill now: a debit note at another price can be for them. */
  private billedSince(gone: { line: number; units: number }[]) {
    return gone.flatMap(({ line, units }): (LineSwap | AverageSwap)[] => {
      const add = (m: Map<number, number>, n: number) =>
        m.set(line, Math.max(0, round((m.get(line) ?? 0) + n)));
      add(this.billedLater, units);
      return this.story.billedSince(line, units);
    });
  }

  private noted(named: { line: number; units: number }[]) {
    for (const { line, units } of named) {
      const its = this.backBilled.get(line) ?? 0;
      this.backBilled.set(line, Math.max(0, round(its - units)));
      const kept = Math.max(0, round(units - its));
      this.credited.set(line, round((this.credited.get(line) ?? 0) + kept));
      // First those whose bill came after them.
      const had = this.laterNoted.get(line) ?? 0;
      const later = Math.min(
        kept,
        round((this.billedLater.get(line) ?? 0) - had)
      );
      this.laterNoted.set(line, round(had + later));
      const again = Math.min(round(kept - later), this.goneAt(line));
      this.reopened.set(line, round((this.reopened.get(line) ?? 0) + again));
    }
  }

  /** Issue 355: a bill's lines, each with what it puts on a unit. */
  private async partsOf(bill: Invoice) {
    const out: {
      price: number;
      part: number;
      units: number;
      hasPart: boolean;
    }[] = [];
    const account = receivedNotBilledAccount(this.fyo);
    for (const l of account ? await linesOf(bill, account) : []) {
      if (l.key !== this.key) continue;
      const line = lineOf(this.fyo, this.prices, l.rate);
      if (line === undefined) return null;
      const { part, units, hasPart } = l;
      out.push({ price: this.prices.each[line], part, units, hasPart });
    }
    return out;
  }

  /**
   * Issue 379: a further bill for goods that had gone back: a debit note at
   * another price can have been for them.
   */
  private async billMore(bill: Invoice): Promise<AverageSwap[]> {
    const some = await this.partsOf(bill);
    const { story } = this;
    if (!some || !(story instanceof AverageStory)) return [];
    return story.billSome(some) ? story.meetOwed() : [];
  }

  /** What a bill changes when it closes the receipt. */
  async close(bill: Invoice): Promise<NoteSwap[]> {
    if (this.isByOwn) return [];
    this.forget();
    const index = (bill.items ?? []).findIndex(
      (l) => keyOf(l.item, l.batch) === this.key
    );
    if (this.bill && !this.bill.inParts) {
      const { put, base } = this.bill;
      const { story } = this;
      if (!(story instanceof AverageStory)) return [];
      return await this.posted(bill, index, story.bill(put, base));
    }
    const gone = this.bill ? [] : this.goneOf(bill);
    const rest = await this.closedBy(bill);
    const swaps = rest
      ? this.story.note(rest, true, true)
      : this.bill
      ? await this.billMore(bill)
      : this.billedSince(gone);
    return await this.posted(bill, index, swaps);
  }

  /** The receipt's lines that a debit note's are for, by their price. */
  private named(note: Invoice) {
    const account = receivedNotBilledAccount(this.fyo);
    const out: { index: number; line: number; units: number }[] = [];
    for (const [index, l] of (note.items ?? []).entries()) {
      const units = Math.abs(Number(l.quantity ?? 0));
      if (l.account !== account || keyOf(l.item, l.batch) !== this.key)
        continue;
      if (!units) continue;
      const price = (l.rate?.float ?? 0) * (note.exchangeRate || 1);
      const line = lineOf(this.fyo, this.prices, price);
      if (line === undefined) return null;
      out.push({ index, line, units });
    }
    return out;
  }

  /** A line of a goods return: which units go, and what it changes for others. */
  async send(
    doc: Doc,
    index: number,
    location: string,
    units: number,
    rate: number,
    /** At average cost: what they can leave the stock at. */
    fit = (leaves: Money) => leaves,
    /** First in, first out: what those units are worth in the lot now. */
    worthOf?: (at: UnitsAt[]) => Money
  ): Promise<Sent | null> {
    const lot = sourceOf(ModelNameEnum.PurchaseReceipt, this.receipt);
    const place = stockPlace(location, lot);
    const line = lineOf(this.fyo, this.prices, rate);
    const price =
      line === undefined ? {} : { price: String(this.prices.each[line]) };
    const { story } = this;
    const at =
      story instanceof LineStory
        ? story.pick(
            place,
            units,
            price.price,
            line === undefined ? 0 : this.openAt(line)
          )
        : [];
    if (!at) return null;
    const own = { at, ...price };
    const e: UnitEvent = {
      kind: 'returned',
      place,
      units,
      atOwn: true,
      own,
      of: doc.name,
    };
    const waits = story.waiting();
    if (!story.add(this.withOpen(e))) return null;
    let leaves: Money | undefined;
    if (story instanceof AverageStory) {
      leaves = fit(this.money(story.leaves));
      story.leftAt(leaves.float);
    }
    this.events.push(e);
    const rest = this.isAfterOlder && worthOf ? this.restOf(worthOf(at)) : [];
    const swaps = await this.posted(doc, index, [...story.swaps, ...rest]);
    const never = this.bill?.inParts
      ? (story as AverageStory).never
      : undefined;
    return {
      at,
      own: price,
      swaps,
      leaves,
      never,
      waits,
      isHeld: story.isHeld(),
      isOwnWay: this.isOwnWay,
      isUnsure: story instanceof AverageStory && story.isUnsure,
    };
  }

  /** Issue 426: the last document told the goods of several places apart. */
  get isOwnWay(): boolean {
    return this.story instanceof AverageStory && this.story.isOwnWay;
  }

  /** A bill or a note is next: what the one before changed is told. */
  private forget(e?: UnitEvent) {
    if (e && e.kind !== 'bill' && e.kind !== 'note') return;
    if (this.story instanceof AverageStory) this.story.begin();
  }

  /** Issue 426: as `AverageStory.takesRest`. */
  get takesRest(): boolean {
    return this.story instanceof AverageStory && this.story.takesRest;
  }

  /** Issue 426: what they are worth in stock at a location, as posted. */
  worthAt(location: string): number | null {
    const { story } = this;
    return story instanceof AverageStory ? story.worthAt(location) : null;
  }

  /** Issue 355: with bills for some of the goods only, or several. */
  get isInParts(): boolean {
    return !!this.bill?.inParts;
  }

  /** Whether it tells what a bill put on the goods, too. */
  get isBilled(): boolean {
    return !!this.bill;
  }

  /** Issue 379: as `LineStory.isHeld`. */
  get isHeld(): boolean {
    return this.story.isHeld();
  }

  /** What a debit note changes. */
  async credit(note: Invoice): Promise<NoteSwap[]> {
    // Every unit that went took its own line's price: none waits for a note.
    if (this.isByOwn) return [];
    this.forget();
    const its = this.bill ? await this.namedPart(note) : this.named(note);
    const out: NoteSwap[] = [];
    const swaps = its ? this.story.note(its) : [];
    for (const [i, s] of swaps.entries()) {
      if (isMore(s)) continue;
      const { index } = its!.find((x) => x.line === s.to)!;
      const end = swaps.findIndex((x, j) => j > i && !isMore(x));
      const same = swaps.slice(i, end < 0 ? undefined : end);
      out.push(...(await this.posted(note, index, same)));
    }
    return out;
  }

  /** What the goods kept are worth more. */
  private changeOf(s: LineSwap | AverageSwap): Money {
    const { each } = this.prices;
    return 'was' in s
      ? this.money(s.was).sub(this.money(s.now))
      : this.money(s.units * (each[s.from] - each[s.to]));
  }

  private money(n: number): Money {
    // Rounded first: pesa can't read a number like 1e-12.
    return roundHalfAwayFromZero(this.fyo.pesa(round(n)), decimalsOf(this.fyo));
  }

  private async posted(
    doc: Doc,
    index: number,
    swaps: (LineSwap | AverageSwap)[]
  ) {
    const { fyo, receipt, key } = this;
    const out: NoteSwap[] = [];
    const changes = this.changesOf(swaps);
    for (const [i, swap] of swaps.entries()) {
      const change = changes[i];
      if (change.isZero()) continue;
      const gone = await unitsGone(fyo, receipt, [key.split('\u0000')[0]]);
      const moved = asPosted(doc, receipt, { key, index, change, swap, gone });
      if (moved.parts?.length) out.push(moved);
    }
    return out;
  }
}
