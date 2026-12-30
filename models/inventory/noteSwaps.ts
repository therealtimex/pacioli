/**
 * Issue 337: what a debit note posts when it names another line than the one
 * whose goods went back before it (noteLines.ts), and what a goods return
 * posts when it takes other goods than a debit note before it named: the
 * difference between the two goes from goods received, not yet invoiced, to
 * the goods, in stock, sold, used or made into others. First in, first out.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ValidationError } from 'fyo/utils/errors';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import {
  hasGoodsReturn,
  isOnRuns,
  markAsPlaced,
  partsOf,
  postedUnits,
  severalPrices,
} from './billInParts';
import type { RunsByLine } from './billInParts';
import { SOLD } from './billParts';
import type { PostedAt } from './averagePrices';
import type { UnitEvent } from './billParts';
import type { GonePart } from './goneGoods';
import { PriceStory } from './linePrices';
import { isAtPrice } from './lineUnits';
import { LineStory, NEVER } from './noteLines';
import type { LineSwap } from './noteLines';
import {
  receiptLineDiscounts,
  receivedNotBilledAccount,
  writeDiscountStock,
} from './receiptDiscount';
import type { ReceiptDiscountPart } from './receiptDiscount';
import { noteCents } from './noteCents';
import { inOneRead } from './readOnce';
import { receiptEvents, stockPlace } from './receiptEvents';
import { unitsGone } from './receiptUnits';
import { ValuationMethod } from './types';
import type { IssuedAmount, UnitsGone } from './receiptUnits';
import { noteBackParts, PostedNotes } from './receiptBilling';
import type { StockTransferItem } from './StockTransferItem';
import {
  decimalsOf,
  isSwap,
  parseLots,
  sourceOf,
  valuationMethodOf,
} from './valuation';
import type { SwapGone, SwapSold, UnitsAt } from './valuation';
import { quantityText } from './quantities';

export interface NoteSwap {
  /** The line of the note, or of the goods return. */
  index: number;
  units: number;
  /** What the goods are worth more, or less: goods received has it. */
  amount: Money;
  /** Of it, on goods in stock and on goods in stock made of the units. */
  inStock: Money;
  /** The rest, by account, as a debit. */
  gone: {
    account: string;
    amount: Money;
    dims: Omit<SwapGone, 'amount' | 'account'>;
  }[];
  /** Of one that isn't posted yet. */
  parts?: ReceiptDiscountPart[];
  sold?: SwapSold[];
  /** Only rounding (noteCents.ts), and for which receipt. */
  cents?: { receipt: string; location?: string };
}

/** What a note put on goods of one sale: `GonePart`'s fields for a return. */
export interface SwapPart
  extends Pick<
    GonePart,
    'referenceType' | 'referenceName' | 'item' | 'batch' | 'created' | 'amount'
  > {
  out: Pick<
    GonePart['out'],
    'referenceType' | 'referenceName' | 'location' | 'lot'
  >;
}

type Row = Record<string, unknown>;
const keyOf = (item: unknown, batch: unknown) =>
  `${String(item ?? '')}\u0000${(batch as string) || ''}`;

/** A line of a bill or a note on goods received: its price, and what is on it. */
export interface Line {
  index: number;
  row: string;
  key: string;
  units: number;
  rate: number;
  /** VAT less discount, for each unit. */
  part: number;
  /** Whether it has any, though they may come to nothing. */
  hasPart: boolean;
}

export async function linesOf(doc: Invoice, account: string): Promise<Line[]> {
  const on = await receiptLineDiscounts(doc);
  return (doc.items ?? []).flatMap((l, index) => {
    const units = Math.abs(Number(l.quantity ?? 0));
    if (l.account !== account || !units) return [];
    const its = on.find((x) => x.index === index);
    return [
      {
        index,
        row: String(l.name ?? ''),
        key: keyOf(l.item, l.batch),
        units,
        rate: (l.rate?.float ?? 0) * (doc.exchangeRate || 1),
        part: its ? -its.discount.float / its.quantity : 0,
        hasPart: !!its,
      },
    ];
  });
}

interface NamedLine {
  index: number;
  line: number;
  units: number;
  /** Of a posted note: those here then, credited with their part. */
  noted?: number;
}

/** Which of the bill's lines a note's line is for: the same price and VAT. */
function named(note: Line[], bill: Line[]) {
  const out: NamedLine[] = [];
  for (const l of note) {
    const line = bill.findIndex(
      (b) =>
        Math.abs(b.rate - l.rate) < 0.01 &&
        // Each of the two is rounded once, as a whole.
        Math.abs(b.part - l.part) < 1 / l.units + 1 / b.units
    );
    if (line < 0) return null;
    out.push({ index: l.index, line, units: l.units });
  }
  return out;
}

/** The units of `key` by their line, and what each line's are worth. */
interface Told {
  story: LineStory;
  worth: number[];
  /** Of it, what the bill put on them. */
  part: number[];
  /** Whether any did: else linePrices.ts has these goods (issue 358). */
  hasPart: boolean;
  /** Which lines of its bill those of a debit note are for. */
  named: (note: Invoice) => Promise<ReturnType<typeof named>>;
}

/** Null where it can't be told, or each bill has one line only. */
async function storyOf(
  fyo: Fyo,
  account: string,
  key: string,
  events: UnitEvent[] | undefined,
  read: PostedNotes
): Promise<Told | null> {
  if (!events?.some((e) => e.kind === 'bill' && e.lines)) return null;
  const load = async (name: string) =>
    (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice;
  const stored = async (name: string) => read.bill(await load(name));
  // One from before issue 337 has its VAT on other units.
  if (!(await markAsPlaced(fyo, events, key, stored))) return null;
  const mine = async (doc: Invoice) =>
    (await linesOf(doc, account)).filter((l) => l.key === key);
  const worth: number[] = [];
  const part: number[] = [];
  const most = Math.max(...events.map((e) => e.units));
  const least = 10 ** -decimalsOf(fyo);
  const story = new LineStory((a, b, byPrice) => {
    const of = byPrice ? worth : part;
    return isAtPrice(of[a], of[b], most, least);
  }, least);
  /** By bill: its lines, the first with this number among all. */
  const bills = new Map<string, { first: number; lines: Line[] }>();
  const of = async (note: Invoice) => {
    const bill = bills.get(String(note.returnAgainst ?? ''));
    const its = bill && named(await mine(note), bill.lines);
    return its?.map((x) => ({ ...x, line: x.line + bill!.first })) ?? null;
  };
  for (const e of events) {
    if (e.kind === 'bill' && e.of && story.waiting() > 0)
      e.hasMoved = (await storedSwaps(await load(e.of))).length > 0;
    if (!story.add(e)) return null;
    if (e.kind === 'bill' && e.of) {
      const lines = await mine(await load(e.of));
      const each = worthOf(events, lines, story.ranges.slice(worth.length));
      if (!each) return null;
      if (!(await isOnUnits(fyo, e.of, key, runsOf(story, lines)))) return null;
      bills.set(e.of, { first: worth.length, lines });
      worth.push(...each);
      part.push(...lines.map((l) => l.part));
      if (e.hasMoved)
        story.meetBilled(lines.map((l) => ({ units: l.units, price: l.rate })));
    }
    if (e.kind !== 'note' || !e.of) continue;
    const note = await load(e.of);
    const its = await of(note);
    if (!its) return null;
    const noted = notedOf(await read.parts(note));
    story.note(
      its.map((x) => ({ ...x, noted: noted.get(x.index) ?? 0 })),
      (await storedSwaps(note)).length > 0
    );
  }
  const hasPart = [...bills.values()].some((b) =>
    b.lines.some((l) => l.hasPart)
  );
  return { story, worth, part, hasPart, named: of };
}

/** How many units of each line of a debit note were still here. */
function notedOf(parts: { index: number; noted?: number }[]) {
  const out = new Map<number, number>();
  for (const { index, noted = 0 } of parts)
    out.set(index, (out.get(index) ?? 0) + noted);
  return out;
}

/** Whether a bill's stock entries are on those units, by its line. */
const isOnUnits = async (
  fyo: Fyo,
  bill: string,
  key: string,
  lines: RunsByLine
) => isOnRuns(await postedUnits(fyo, bill, key), lines);

/** Where the last bill in `story` has its lines' units; null: no part. */
const runsOf = (story: LineStory, lines: Line[]): RunsByLine =>
  new Map(
    lines.map((l, i) => [
      l.row,
      l.part ? story.runsOf(story.ranges.length - lines.length + i) : null,
    ])
  );

/**
 * How the bills' lines tell which units they are for: as they posted, in their
 * lines' order (before issue 358), with a debit note that waits (issue 379), or
 * only with the goods that debit notes named.
 */
export type LineReading = 'bills' | 'order' | 'waiting' | 'notes';

/**
 * Whether a bill has several lines for the goods, and each bill's VAT is on its
 * lines' own units, and what tells it. Null for bills posted before issue 337:
 * goods of those go back, and are credited, as they were then.
 */
export async function readByLine(
  fyo: Fyo,
  key: string,
  events: UnitEvent[] | undefined
): Promise<LineReading | null> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !events?.some((e) => e.kind === 'bill' && e.lines))
    return null;
  // Issue 358: one posted before it may have the units in its lines' order.
  const inOrder = events.map((e) =>
    e.kind === 'bill' ? { ...e, inOrder: true } : e
  );
  if (await isByLine(fyo, account, key, events)) return 'bills';
  if (await isByLine(fyo, account, key, inOrder)) return 'order';
  const own = { isWaiting: false, isAverage: false };
  if (!(await isByLine(fyo, account, key, events, own))) return null;
  // Issue 379: a waiting debit note says which units went back.
  if (own.isWaiting) return 'waiting';
  // One went back at the receipt's average: those after it go by that, too, or
  // the two differences wouldn't meet.
  return own.isAverage ? null : 'notes';
}

async function isByLine(
  fyo: Fyo,
  account: string,
  key: string,
  events: UnitEvent[],
  /** With the goods that debit notes named; what it finds on the way. */
  own?: { isWaiting: boolean; isAverage: boolean }
): Promise<boolean> {
  const story = new LineStory((a, b) => a === b, 10 ** -decimalsOf(fyo));
  let isTold = true;
  // Goods went back at another price, and the note still waits: only from now on.
  const load = async (name: string) =>
    (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice;
  for (const e of events) {
    if (e.kind === 'bill' && e.of && story.waiting() > 0)
      e.hasMoved = (await storedSwaps(await load(e.of))).length > 0;
    isTold &&= story.add(e);
    if (own) {
      own.isWaiting ||= e.kind === 'returned' && story.waiting() > 0;
      own.isAverage ||= e.kind === 'billedBack' && e.units > 0 && !e.atOwn;
      if (e.kind === 'note' && e.each) story.noteAt(e.each);
    }
    if (e.kind !== 'bill' || !e.of) continue;
    const lines = (await linesOf(await load(e.of), account)).filter(
      (l) => l.key === key
    );
    const runs = isTold ? runsOf(story, lines) : null;
    const posted = await postedUnits(fyo, e.of, key);
    if (runs ? !isOnRuns(posted, runs) : !posted) return false;
    if (isTold && e.hasMoved)
      story.meetBilled(lines.map((l) => ({ units: l.units, price: l.rate })));
  }
  return true;
}

/** A goods return that is being posted, for one of its goods. */
export class ReturnByLine {
  /** Until some of its own units can't be told by their line. */
  private isTold = true;

  private constructor(
    private readonly doc: Doc,
    private readonly receipt: string,
    private readonly key: string,
    private readonly told: Told
  ) {}

  /** Null where its units can't be told by the lines of their bills. */
  static async of(
    doc: Doc,
    receipt: string,
    key: string,
    read: PostedNotes
  ): Promise<ReturnByLine | null> {
    const { fyo } = doc;
    const account = receivedNotBilledAccount(fyo);
    if (!account || valuationMethodOf(fyo) !== 'FIFO') return null;
    const events = await receiptEvents(fyo, receipt, [key.split('\u0000')[0]], {
      except: doc.name,
      notes: true,
      byLine: true,
      read,
    });
    const told = await storyOf(fyo, account, key, events.get(key), read);
    return told && new ReturnByLine(doc, receipt, key, told);
  }

  /**
   * Which `units` at `place` go back for those that debit notes named: of its
   * line, not simply the first with a part.
   */
  notedAt(place: string, units: number, price?: number): UnitsAt[] | null {
    if (!this.isTold) return null;
    return this.told.story.notedAt(place, units, price);
  }

  /** Issue 379: how many of `units` at `price` can be debit notes' ones. */
  notedOf(price: number, units: number): number {
    return this.isTold ? this.told.story.notedOf(price, units) : units;
  }

  /** Issue 379: of `noted` ones, those that wait for no goods. */
  metOf(noted: number): number {
    return this.isTold ? this.told.story.metOf(noted) : 0;
  }

  /** Which go back after those: `never` that no bill was for, and `billed`. */
  restAt(place: string, at: UnitsAt[], never: number, billed: number) {
    if (!this.isTold) return null;
    return this.told.story.restAt(place, at, never, billed);
  }

  /** Issue 355: the same for `units` at the price of their own line. */
  atPrice(place: string, at: UnitsAt[], price: number, units: number) {
    if (!this.isTold) return null;
    return this.told.story.atPrice(place, at, price, units);
  }

  /** What changes for the others when line `index` sends these back. */
  async send(index: number, events: UnitEvent[]): Promise<NoteSwap[]> {
    const { fyo } = this.doc;
    const out: NoteSwap[] = [];
    let gone: UnitsGone | undefined;
    for (const e of events) {
      this.isTold &&= this.told.story.add(e);
      if (!this.isTold) return out;
      for (const swap of this.told.story.swaps) {
        const change = changeOf(fyo, this.told, swap);
        if (change.isZero()) continue;
        gone ??= await unitsGone(fyo, this.receipt, [
          this.key.split('\u0000')[0],
        ]);
        const x = { key: this.key, index, change, swap, gone };
        const moved = asPosted(this.doc, this.receipt, x);
        if (moved.parts?.length) out.push(moved);
      }
    }
    return out;
  }
}

/** What the goods left are worth more, or less, by `s`. */
function changeOf(fyo: Fyo, { worth, part }: Told, s: LineSwap): Money {
  const each = (line: number, price = 0) =>
    line === NEVER ? (s.atOwn ? price : 0) : (s.atOwn ? worth : part)[line];
  // Of units that were gone, the note has taken the bill's part off already.
  const less = s.isGone ? part[s.to] : 0;
  const from = each(s.from, s.fromPrice);
  // A note's units that no bill was for, it seemed, take its line's place.
  const to = each(s.toPrice === undefined ? s.to : NEVER, s.toPrice);
  return roundHalfAwayFromZero(
    fyo.pesa(quantityText(s.units * (from - to + less))),
    decimalsOf(fyo)
  );
}

/** What `note` changes, of its goods with several lines on its bill. */
export function noteSwaps(
  ...args: Parameters<typeof swapsOf>
): ReturnType<typeof swapsOf> {
  return inOneRead(args[0].fyo, () => swapsOf(...args));
}

/** Those of an unposted note between goods at two prices: not its rounding. */
export const priceSwaps = async (note: Invoice): Promise<NoteSwap[]> => [
  ...(note.isReturn ? await byBill(note) : await byClosing(note)),
  ...(await byReceipt(note)),
];

async function swapsOf(note: Invoice): Promise<NoteSwap[]> {
  if (note.isReturn && !note.returnAgainst) return [];
  if (note.submitted || note.cancelled) return storedSwaps(note, 'cents');
  const swaps = await priceSwaps(note);
  if (!note.isReturn || !note.isMultiCurrency || swaps.length) return swaps;
  const read = new PostedNotes(note.fyo);
  return noteCents(note, await noteBackParts(note, read), read);
}

/**
 * Issue 379: debit notes, being posted, that wait beside goods at another price
 * that no bill was for. An older version reads what posts after them wrongly.
 */
/** Issue 426: notes and bills that tell the goods of several places apart. */
const byPlace = new WeakSet<Doc>();
export const isByPlace = (doc: Doc) => byPlace.has(doc);

const held = new WeakSet<Doc>();
export const isHeld = (note: Doc) => held.has(note);

/** Debit notes, being posted, whose goods only debit notes' own goods told. */
const byNotes = new WeakSet<Doc>();
export const isToldByNotes = (note: Doc) => byNotes.has(note);
export const toldByNotes = (note: Doc) => void byNotes.add(note);

/**
 * Issue 358: of goods that its receipt has at several prices, what a debit
 * note changes, or a bill that leaves out what went back.
 */
async function byReceipt(note: Invoice): Promise<NoteSwap[]> {
  const { fyo } = note;
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const receipt = note.isReturn
    ? ((await fyo.getValue(
        ModelNameEnum.PurchaseInvoice,
        note.returnAgainst!,
        'backReference'
      )) as string | null)
    : note.backReference;
  if (!receipt) return [];
  const out: NoteSwap[] = [];
  for (const key of new Set(
    (note.items ?? [])
      .filter((l) => l.account === account)
      .map((l) => keyOf(l.item, l.batch))
  )) {
    // Null if a bill put VAT or a discount on them: `byBill` has those.
    const story = await PriceStory.of(note, receipt, key);
    if (note.isReturn) {
      out.push(...((await story?.credit(note)) ?? []));
      if (story?.isHeld) held.add(note);
    }
    if (!note.isReturn) out.push(...((await story?.close(note)) ?? []));
    if (story?.isOwnWay) byPlace.add(note);
  }
  return out;
}

/**
 * Issue 355: first in, first out, what a further bill changes that leaves out
 * other goods than went back, where a bill before it put VAT or a discount on
 * them. `byReceipt` has the others.
 */
async function byClosing(bill: Invoice): Promise<NoteSwap[]> {
  const { fyo } = bill;
  const account = receivedNotBilledAccount(fyo);
  const receipt = bill.backReference;
  if (!account || !receipt || !isVietnamCompany(fyo)) return [];
  if (valuationMethodOf(fyo) !== 'FIFO') return [];
  const several = await severalPrices(fyo, receipt);
  if (!several.size || !(await hasGoodsReturn(fyo, receipt))) return [];
  const mine = (await linesOf(bill, account)).filter((l) => several.has(l.key));
  if (!mine.length) return [];
  const items = [...new Set(mine.map((l) => l.key.split('\u0000')[0]))];
  const read = new PostedNotes(fyo);
  const all = await receiptEvents(fyo, receipt, items, {
    except: bill.name,
    notes: true,
    byLine: true,
    read,
  });
  const out: NoteSwap[] = [];
  for (const key of new Set(mine.map((l) => l.key))) {
    const told = await storyOf(fyo, account, key, all.get(key), read);
    if (!told?.hasPart) continue;
    const its = mine.filter((l) => l.key === key);
    const lines = its.map(({ units, rate }) => ({ units, price: rate }));
    const closing = told.story.closeWith(lines);
    const first = told.worth.length;
    told.worth.push(...its.map((l) => l.rate + l.part));
    told.part.push(...its.map((l) => l.part));
    for (const swap of [...closing, ...told.story.billedSoon(lines, first)]) {
      const change = changeOf(fyo, told, swap);
      if (change.isZero()) continue;
      const gone = await unitsGone(fyo, receipt, items);
      const x = { key, index: its[0].index, change, swap, gone };
      const moved = asPosted(bill, receipt, x);
      if (moved.parts?.length) out.push(moved);
    }
  }
  return out;
}

async function byBill(note: Invoice): Promise<NoteSwap[]> {
  const { fyo } = note;
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  if (valuationMethodOf(fyo) !== 'FIFO') return [];
  const bill = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    note.returnAgainst
  )) as Invoice;
  const receipt = bill.backReference;
  if (!receipt) return [];
  const apart = await onSeveralLines(fyo, receipt, account);
  // Issue 355: also when each bill has one line, at another price.
  for (const key of await severalPrices(fyo, receipt)) apart.add(key);
  if (!apart.size) return [];
  const mine = (await linesOf(note, account)).filter((l) => apart.has(l.key));
  if (!mine.length) return [];
  const items = [...new Set(mine.map((l) => l.key.split('\u0000')[0]))];
  const read = new PostedNotes(fyo);
  const all = await receiptEvents(fyo, receipt, items, {
    except: note.name,
    notes: true,
    byLine: true,
    read,
  });
  let gone: UnitsGone | undefined;
  let noted: Map<number, number> | undefined;
  const out: NoteSwap[] = [];
  for (const key of new Set(mine.map((l) => l.key))) {
    const told = await storyOf(fyo, account, key, all.get(key), read);
    const its = await told?.named(note);
    if (!told?.hasPart || !its) continue;
    // Only for those it matters which of its units are still here.
    const hasNever = told.story.hasNever();
    if (hasNever) noted ??= notedOf(await noteBackParts(note, read));
    const open = hasNever
      ? its.map((x) => ({ ...x, noted: noted!.get(x.index) ?? 0 }))
      : its;
    for (const s of told.story.note(open)) {
      const change = changeOf(fyo, told, s);
      if (change.isZero()) continue;
      gone ??= await unitsGone(fyo, receipt, items);
      const { index } = its.find((x) => x.line === s.to)!;
      const moved = asPosted(note, receipt, {
        key,
        index,
        change,
        swap: s,
        gone,
      });
      // Units in no place have none; the rule names only units that are somewhere.
      if (moved.parts?.length) out.push(moved);
    }
    if (told.story.isHeld()) held.add(note);
  }
  return out;
}

/** The goods that one of a receipt's bills has on several lines. */
async function onSeveralLines(
  fyo: Fyo,
  receipt: string,
  account: string
): Promise<Set<string>> {
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name'],
    filters: { backReference: receipt, submitted: true, cancelled: false },
  })) as { name: string }[];
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['parent', 'item', 'batch'],
    filters: { parent: ['in', bills.map((b) => b.name)], account },
  })) as Row[];
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const l of lines) {
    const key = keyOf(l.item, l.batch);
    const id = `${String(l.parent)}\u0000${key}`;
    if (seen.has(id)) out.add(key);
    seen.add(id);
  }
  return out;
}

/** The goods that `bill` has on several of its lines. */
export function severalLines(bill: Invoice, account: string): Set<string> {
  const all = (bill.items ?? [])
    .filter((l) => l.account === account && Number(l.quantity ?? 0))
    .map((l) => keyOf(l.item, l.batch));
  return new Set(all.filter((k, i) => all.indexOf(k) !== i));
}

/** What a unit of each line is worth; null if a line came in at two prices. */
function worthOf(
  events: UnitEvent[],
  lines: Line[],
  ranges: LineStory['ranges']
): number[] | null {
  let from = 0;
  const came = events.flatMap((e) => {
    if (e.kind !== 'in') return [];
    const at = { from, to: from + e.units, price: e.price ?? 0 };
    from = at.to;
    return [at];
  });
  if (lines.length !== ranges.length) return null;
  const worth: number[] = [];
  for (const [i, l] of lines.entries()) {
    const prices = came
      .filter((c) =>
        ranges[i].some(
          (r) => c.from < r.from + r.units - 1e-6 && c.to > r.from + 1e-6
        )
      )
      .map((c) => c.price);
    if (!prices.length || prices.some((p) => Math.abs(p - prices[0]) > 0.01))
      return null;
    worth.push(prices[0] + l.part);
  }
  return worth;
}

export function asPosted(
  doc: Doc,
  receipt: string,
  x: {
    key: string;
    index: number;
    change: Money;
    swap: Pick<LineSwap, 'units' | 'placed'>;
    gone: UnitsGone;
  }
): NoteSwap {
  const { fyo } = doc;
  const zero = fyo.pesa(0);
  const line = lineOf(doc, x.index);
  // As a bill's part: what it takes off the goods is more than nothing.
  const parts = partsOf(
    fyo,
    receipt,
    {
      index: x.index,
      row: String(line.name ?? ''),
      item: String(line.item ?? ''),
      discount: x.change.neg(),
    },
    x.swap.placed,
    {
      key: x.key,
      asked: x.swap.units,
      gone: x.gone,
      fifo: valuationMethodOf(fyo) === 'FIFO',
      location:
        placeOf(x.swap) ??
        String(fyo.singles.InventorySettings?.defaultLocation ?? ''),
    }
  );
  const made = parts.flatMap((p) => p.made ?? []);
  const issued = parts.flatMap((p) => p.issued ?? []);
  const sum = (list: Money[]) => list.reduce((a, m) => a.add(m), zero);
  const inMade = sum(made.map((m) => m.amount));
  const sold = sum(parts.map((p) => p.sold))
    .sub(inMade)
    .sub(sum(issued.map((i) => i.amount)));
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold as string;
  return {
    index: x.index,
    units: x.swap.units,
    amount: x.change,
    inStock: sum(parts.map((p) => p.inStock))
      .add(inMade)
      .neg(),
    gone: [
      ...issued.map(({ account, costCenter, project, amount }) => ({
        account,
        amount: amount.neg(),
        dims: { costCenter, project },
      })),
      {
        account: cost,
        amount: sold.neg(),
        dims: { costCenter: line.costCenter, project: line.project },
      },
    ].filter((g) => !g.amount.isZero()),
    parts,
    sold: soldOf(fyo, x.swap, sold.neg()),
  };
}

/** A line of a debit note, or of a goods return. */
const lineOf = (doc: Doc, index: number) =>
  (doc.get('items') as (InvoiceItem | StockTransferItem)[])[index];

/** `amount` by sale, as the units went. */
function soldOf(
  fyo: Fyo,
  { placed }: Pick<LineSwap, 'placed'>,
  amount: Money
): SwapSold[] {
  const outs = [...(placed.gone.get(SOLD)?.outs ?? [])];
  let units = outs.reduce((a, [, n]) => a + n, 0);
  let rest = amount;
  return outs.map(([by, n]) => {
    const its = roundHalfAwayFromZero(
      rest.mul(String(n)).div(String(units)),
      decimalsOf(fyo)
    );
    rest = rest.sub(its);
    units -= n;
    const [shipment, place] = JSON.parse(by) as [string, string];
    const [, location, lot] = JSON.parse(place) as string[];
    return { shipment, location, lot, amount: its.store };
  });
}

/** The posted documents that can have swapped goods of these receipts. */
export async function swappers(
  fyo: Fyo,
  receipts: string[]
): Promise<Swappers> {
  const live = { submitted: true, cancelled: false };
  const names = async (type: string, filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst'],
      filters: { ...filters, ...live } as never,
    })) as { name: string; returnAgainst: string | null }[];
  const nameOf = (r: { name: string }) => r.name;
  const type = ModelNameEnum.PurchaseInvoice;
  // A debit note has its bill's receipt, too.
  const all = await names(type, { backReference: ['in', receipts] });
  const bills = all.filter((r) => !r.returnAgainst).map(nameOf);
  const notes = bills.length
    ? await names(type, { returnAgainst: ['in', bills] })
    : [];
  const returns = await names(ModelNameEnum.PurchaseReceipt, {
    returnAgainst: ['in', receipts],
  });
  return { bills, notes: notes.map(nameOf), returns: returns.map(nameOf) };
}

interface Swappers {
  bills: string[];
  notes: string[];
  returns: string[];
}

const isCents = (r: Row) => !!parseLots(r.lots)?.[0]?.swap?.cents;

/** All rows that the documents of these receipts wrote for them. */
async function swapRowsOf(fyo: Fyo, receipts: string[]): Promise<Row[]> {
  const { bills, notes, returns } = await swappers(fyo, receipts);
  const invoices = [...bills, ...notes];
  return [
    ...(await swapRows(fyo, ModelNameEnum.PurchaseInvoice, invoices)),
    ...(await swapRows(fyo, ModelNameEnum.PurchaseReceipt, returns)),
  ];
}

/** Whether any did, also on goods in stock alone. */
export const hasSwaps = async (fyo: Fyo, receipts: string[]) =>
  (await swapRowsOf(fyo, receipts)).length > 0;

/** What the notes and goods returns of these receipts put on goods sold. */
export async function swapsOnSales(
  fyo: Fyo,
  receipts: string[]
): Promise<SwapPart[]> {
  return (await swapRowsOf(fyo, receipts)).flatMap((r) =>
    (parseLots(r.lots)![0].swap!.sold ?? []).map((x) => ({
      referenceType: r.referenceType as SwapPart['referenceType'],
      referenceName: String(r.referenceName),
      item: String(r.item),
      batch: String(r.batch ?? ''),
      created: String(r.created),
      amount: fyo.pesa(x.amount),
      out: {
        referenceType: ModelNameEnum.Shipment,
        referenceName: x.shipment,
        location: x.location,
        lot: x.lot,
      },
    }))
  );
}

const placeOf = (s: Pick<LineSwap, 'placed'>) => {
  const [place] = s.placed.stock.keys();
  return place && String((JSON.parse(place) as string[])[1]);
};

/** The rows that notes, or goods returns, wrote for them. */
async function swapRows(
  fyo: Fyo,
  referenceType: string,
  names: string[]
): Promise<Row[]> {
  if (!names.length) return [];
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: [
        'referenceType',
        'referenceName',
        'value',
        'lots',
        'created',
        'item',
        'batch',
      ],
      filters: {
        referenceType,
        referenceName: ['in', names],
        quantity: ['in', [0]],
      },
    })) as Row[]
  ).filter((r) => isSwap(parseLots(r.lots)));
}

/** What each of these documents put on other goods, sold ones too. */
export async function movedBy(
  fyo: Fyo,
  referenceType: string,
  names: string[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await swapRows(fyo, referenceType, names)) {
    const { gone = [] } = parseLots(r.lots)![0].swap!;
    const name = String(r.referenceName);
    const sum = gone.reduce((a, x) => a + Number(x.amount), Number(r.value));
    out.set(name, (out.get(name) ?? 0) + sum);
  }
  return out;
}

/**
 * Those of a posted note or goods return, as its rows say. `withCents`: also a
 * note's rounding, which moves no value between goods, but is on the accounts.
 */
export async function storedSwaps(
  doc: Doc,
  withCents?: 'cents'
): Promise<NoteSwap[]> {
  const { fyo } = doc;
  const out = new Map<number, NoteSwap>();
  for (const r of await swapRows(fyo, doc.schemaName, [doc.name!])) {
    if (isCents(r) && !withCents) continue;
    const [{ source, swap }] = parseLots(r.lots)!;
    const { line, units, gone = [] } = swap!;
    const at = out.get(line) ?? {
      ...(isCents(r)
        ? { cents: { receipt: source.slice(source.indexOf(':') + 1) } }
        : {}),
      index: line,
      units: 0,
      amount: fyo.pesa(0),
      inStock: fyo.pesa(0),
      gone: [],
    };
    const value = fyo.pesa(String(r.value ?? 0));
    at.units = Math.round((at.units + units) * 1e6) / 1e6;
    at.inStock = at.inStock.add(value);
    at.amount = at.amount.add(value);
    for (const { account, amount, ...dims } of gone) {
      at.gone.push({ account, amount: fyo.pesa(amount), dims });
      at.amount = at.amount.add(fyo.pesa(amount));
    }
    out.set(line, at);
  }
  return [...out.values()];
}

/**
 * Issue 426: what a posted document put on a receipt's goods at each location,
 * and on those that are gone, as its rows say. Null when one of its lines did
 * it for another receipt, too.
 */
export async function swapsAt(
  doc: Doc,
  receipt: string,
  { item, batch }: { item: string; batch: string },
  /** A bill for the receipt: with what it put on the goods itself. */
  isBill = false
): Promise<PostedAt | null> {
  const all = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['value', 'lots', 'item', 'batch', 'location'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name!,
      quantity: ['in', [0]],
    },
  })) as Row[];
  const rows = all.flatMap((r) => {
    const [lot] = parseLots(r.lots) ?? [];
    return lot?.swap ? [{ r, lot, swap: lot.swap }] : [];
  });
  const at = new Map<string, number>();
  const isIts = (r: Row) => r.item === item && String(r.batch || '') === batch;
  const add = (r: Row) => {
    const place = String(r.location);
    at.set(place, (at.get(place) ?? 0) + Number(r.value ?? 0));
  };
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  // The bill can have another receipt, made from it: that has rows of its own.
  if (isBill)
    for (const r of all) {
      const lots = parseLots(r.lots);
      if (isIts(r) && !isSwap(lots) && lots?.[0]?.source === own) add(r);
    }
  // The last row of a swap has its units, and its receipt.
  const its = new Map<number, Set<string>>();
  for (const { swap, lot } of rows)
    if (swap.units)
      its.set(
        swap.line,
        (its.get(swap.line) ?? new Set<string>()).add(lot.source)
      );
  let sum = 0;
  for (const { r, swap } of rows) {
    const line = lineOf(doc, swap.line);
    if (line?.item !== item || (line.batch || '') !== batch) continue;
    const from = its.get(swap.line);
    if (!from?.has(own)) continue;
    if (from.size > 1) return null;
    sum += Number(r.value ?? 0);
    for (const x of swap.gone ?? []) sum += Number(x.amount);
    if (isIts(r)) add(r);
  }
  return { at, all: sum };
}

/** What was put on accounts, without what those moved. */
export function lessSwapped(
  issued: IssuedAmount[],
  swaps: NoteSwap[]
): IssuedAmount[] {
  const gone = swaps.flatMap((s) => s.gone);
  return issued
    .map((x) => {
      const its = gone.filter(
        (g) =>
          g.account === x.account &&
          (g.dims.costCenter || null) === (x.costCenter || null) &&
          (g.dims.project || null) === (x.project || null)
      );
      return { ...x, amount: its.reduce((a, g) => a.sub(g.amount), x.amount) };
    })
    .filter((x) => !x.amount.isZero());
}

/** Their stock entries: one for each place, and one that says the rest. */
export async function writeSwaps(doc: Doc, swaps: NoteSwap[]): Promise<void> {
  for (const s of swaps) {
    const mark = { line: s.index, units: 0 };
    await writeDiscountStock(
      doc,
      (s.parts ?? []).map((p) => ({ ...p, swap: mark }))
    );
    const line = lineOf(doc, s.index);
    await doc.fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: line.item,
        location: s.cents?.location ?? s.parts?.[0]?.location,
        batch: line.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: doc.fyo.pesa(0),
        value: doc.fyo.pesa(0),
        lots: JSON.stringify([
          {
            source: sourceOf(
              ModelNameEnum.PurchaseReceipt,
              s.cents?.receipt ?? s.parts![0].receipt
            ),
            quantity: 0,
            swap: {
              ...mark,
              units: s.units,
              gone: s.gone.map(({ account, amount, dims }) => ({
                account,
                amount: amount.store,
                ...(dims.costCenter ? { costCenter: dims.costCenter } : {}),
                ...(dims.project ? { project: dims.project } : {}),
              })),
              ...(s.sold?.length ? { sold: s.sold } : {}),
              ...(s.cents ? { cents: true } : {}),
            },
          },
        ]),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      } as DocValueMap)
      .sync();
  }
}

/**
 * Issue 415: the refusal of a cancel that later documents counted on, with those
 * to cancel first, the newest first.
 */
export class LaterGoodsError extends ValidationError {
  cancelFirst: { schemaName: string; name: string }[];
  constructor(message: string, cancelFirst: LaterGoodsError['cancelFirst']) {
    super(message);
    this.cancelFirst = cancelFirst;
  }
}

/**
 * A goods return can't be cancelled while a debit note, or another return, that
 * posted after it has moved such a difference: it counted on these goods having
 * gone back. Nor a debit note while such a return stands: it went by the note.
 * Nor a bill while one stands that counted what this one is for (issue 358).
 */
export async function assertNoSwapStands(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const { fyo } = doc;
  const against = doc.get('returnAgainst') as string | undefined;
  const isInvoice = doc.schemaName === ModelNameEnum.PurchaseInvoice;
  const isNote = isInvoice && !!against;
  if (!receivedNotBilledAccount(fyo)) return;
  const receipt = isNote
    ? ((await fyo.getValue(
        ModelNameEnum.PurchaseInvoice,
        against,
        'backReference'
      )) as string | undefined)
    : isInvoice
    ? (doc as Invoice).backReference
    : against;
  if (!receipt) return;
  const { bills, notes, returns } = await swappers(fyo, [receipt]);
  // One that changed nothing itself: only a later bill counted on it.
  const isPlain = isInvoice && !isNote && !(await storedSwaps(doc)).length;
  const type = ModelNameEnum.PurchaseReceipt;
  const own = sourceOf(doc.schemaName, doc.name!);
  const invoices = isNote || isPlain ? bills : [...bills, ...notes];
  const rows = [
    ...(await swapRows(fyo, ModelNameEnum.PurchaseInvoice, invoices)),
    ...(isPlain ? [] : await swapRows(fyo, type, returns)),
  ].filter((r) => {
    const source = sourceOf(String(r.referenceType), String(r.referenceName));
    return source !== own && !without?.has(source) && !isCents(r);
  });
  const at = rows.length ? await postedOn(doc) : '';
  // The newest first: in that order each can be cancelled.
  const keyOf = (r: Row) => `${String(r.created)} ${String(r.referenceName)}`;
  const after = rows
    .filter((r) => String(r.created) > at)
    .sort((a, b) => (keyOf(a) < keyOf(b) ? 1 : -1));
  const counted =
    isInvoice || after.length
      ? []
      : await countedPast(
          doc,
          returns.filter((name) => !without?.has(sourceOf(type, name)))
        );
  if (counted.length)
    throw new LaterGoodsError(
      `First cancel goods return ${counted.join(', ')}, then ${String(
        doc.name
      )}: which goods went back later was counted without these.`,
      counted.map((name) => ({ schemaName: type, name }))
    );
  if (!after.length) return;
  const kindOf = (r: Row) =>
    r.referenceType === type
      ? 'goods return'
      : bills.includes(String(r.referenceName))
      ? 'bill'
      : 'debit note';
  const named = [
    ...new Set(after.map((r) => `${kindOf(r)} ${String(r.referenceName)}`)),
  ];
  throw new LaterGoodsError(
    `First cancel ${named.join(', ')}, then ${String(
      doc.name
    )}: what other goods cost was changed, because ${
      isNote
        ? 'this note was for goods that went back'
        : isInvoice
        ? 'this bill said which goods went back'
        : 'these went back'
    }.`,
    [...new Map(after.map((r) => [String(r.referenceName), r])).values()].map(
      (r) => ({
        schemaName: String(r.referenceType),
        name: String(r.referenceName),
      })
    )
  );
}

/**
 * First in, first out: the later goods returns that say which units went by how
 * many were behind them, some of which this one took. With those back in the
 * lot, they would mean others. The last one comes first.
 */
async function countedPast(doc: Doc, returns: string[]): Promise<string[]> {
  const { fyo } = doc;
  if (valuationMethodOf(fyo) !== ValuationMethod.FIFO) return [];
  const type = ModelNameEnum.PurchaseReceipt;
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: [
        'referenceName',
        'item',
        'batch',
        'location',
        'quantity',
        'lots',
        'created',
      ],
      filters: { referenceType: type, referenceName: ['in', returns] },
      orderBy: 'created',
      order: 'asc',
    })) as Row[]
  ).filter((r) => Number(r.quantity) < 0);
  const runsOf = (r: Row) =>
    (parseLots(r.lots) ?? [])
      .flatMap((l) => [...(l.at ?? []), ...(l.rest ?? [])])
      .filter((x) => !x.back);
  const placeOf = (r: Row) => JSON.stringify([r.item, r.batch, r.location]);
  const out = new Set<string>();
  for (const [i, own] of rows.entries()) {
    if (own.referenceName !== doc.name) continue;
    // Without runs its units were the first of the lot. A later one counts from
    // the lot's end, so it means the same units with or without those.
    let least = Math.min(...runsOf(own).map((x) => x.behind));
    for (const r of rows.slice(i + 1)) {
      const name = String(r.referenceName);
      if (placeOf(r) !== placeOf(own) || name === doc.name) continue;
      if (runsOf(r).some((x) => x.behind + x.units > least)) out.add(name);
      least += Number(r.quantity);
    }
  }
  return [...out].reverse();
}

/** When its first ledger row was written; goods at price 0 have stock rows. */
export async function postedOn(doc: Doc): Promise<string> {
  const all: string[] = [];
  for (const type of [
    ModelNameEnum.AccountingLedgerEntry,
    ModelNameEnum.StockLedgerEntry,
  ])
    for (const r of (await doc.fyo.db.getAllRaw(type, {
      fields: ['created'],
      filters: { referenceType: doc.schemaName, referenceName: doc.name! },
    })) as { created: string }[])
      all.push(String(r.created));
  return all.sort()[0] ?? '';
}
