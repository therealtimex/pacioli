/**
 * Issue 221 S3 (team/task/vn12/DESIGN-221-s3.md, the lead's OK): what a
 * receipt's units are, per item and batch, at a date, read from the
 * receipt's own history: nothing new is stored.
 *
 * - `unbilled`: units received and not invoiced (what 3389 holds at the
 *   receipt's rate): the receipt's units, less those returns took as
 *   unbilled and those invoices billed, plus those a debit note took back
 *   at the receipt's rate (billed no longer).
 * - `atNet`: billed units already gone back to the supplier at the price
 *   less their discount and not yet taken back by a debit note: those a
 *   receipt return took as billed, and those an invoice billed beyond what
 *   the receipt still held after its returns (their discount stayed on
 *   3389).
 *
 * The rule: a receipt return takes unbilled units first, at the receipt's
 * rate, then billed ones at the rate less their discount per unit; a debit
 * note takes back at net what is `atNet`, and the rest at the receipt's
 * rate, its discount going back to stock (or the cost of goods sold).
 *
 * Each posted document says what it did: a return by its stock value
 * (FIFO takes the lot's head, unlowered units first; an earlier moving-
 * average return went at the net rate), a note by its debits to stock and
 * the cost of goods sold. An invoice's units beyond the receipt are worked
 * out as its posting worked them out. Read-only.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { ModelNameEnum } from 'models/types';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  discountOnGoods,
  handOut,
  receiptDiscountParts,
  receiptDiscountPerUnit,
  receiptLineDiscounts,
  ownSplitPosted,
  within,
  writeMadeStock,
  receiptOf,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { billedSome } from './averagePrices';
import { storedCents } from './noteCents';
import { readByLine, severalLines, toldByNotes } from './noteSwaps';
import { NoteFrom } from './noteUnits';
import { receiptEvents } from './receiptEvents';
import { inGoodsMade, shareGone, unitsGone } from './receiptUnits';
import type { IssuedAmount, MadeAmount } from './receiptUnits';
import {
  decimalsOf,
  isSwap,
  parseLots,
  receiptLotsLeft,
  receiptRatesOf,
  valuationMethodOf,
  sourceOf,
  valuedEntries,
} from './valuation';
import { quantityText } from './quantities';

export interface ReceiptBilling {
  /** The receipt's rate per unit (its stock entries). */
  rate: Money;
  /** Its invoices' discount per unit up to the date (0 with none). */
  perUnit: Money;
  received: number;
  unbilled: number;
  /**
   * Issue 343: of `unbilled`, those that no bill was ever for. The others are
   * units a debit note took off after they had left. It only goes down.
   */
  never: number;
  atNet: number;
  /**
   * Issue 323: billed units that a debit note took back while they were still
   * in stock. They keep their value there until they go back, and the note
   * credited 3389 with all of it: `notedOff` is their discount in it (signed,
   * less than nothing for VAT).
   */
  noted: number;
  notedOff: Money;
  /**
   * Issue 324: units that went back at the receipt's rate though a bill was
   * for them too: what it put on them is on goods left in stock (the bill
   * came first), or on the cost of goods sold (it came after them, and an
   * older Pacioli counted them as sold).
   */
  onStock: number;
  onCost: number;
}

/** Of `off`, what is for `take` of its `of` units. */
export function shareOff(
  fyo: Fyo,
  off: Money,
  take: number,
  of: number
): Money {
  if (!(take > 0) || !(of > 0)) return fyo.pesa(0);
  if (take >= of) return off;
  return roundHalfAwayFromZero(
    off.mul(String(take)).div(String(of)),
    decimalsOf(fyo)
  );
}

/**
 * What `quantity` units billed now are, and takes them off `s`: units not
 * billed yet, then noted ones that the supplier bills again (issue 323), and
 * `beyond` the rest, which went back at net.
 */
export function billUnits(
  fyo: Fyo,
  s: ReceiptBilling,
  quantity: number,
  /** Issue 371: how many of them went back, where their price tells. */
  back = 0
): { beyond: number; noted: number; off: Money } {
  const fresh = Math.min(units(quantity - back), Math.max(0, s.unbilled));
  const noted = Math.min(units(quantity - back - fresh), s.noted);
  const off = shareOff(fyo, s.notedOff, noted, s.noted);
  s.unbilled = units(s.unbilled - fresh);
  s.noted = units(s.noted - noted);
  s.notedOff = s.notedOff.sub(off);
  return { beyond: units(quantity - fresh - noted), noted, off };
}

/** Units, rounded off money's leftovers (a thousandth of a unit). */
const units = (x: number) => Math.round(x * 1000) / 1000;
export const keyOf = (item: string, batch: unknown) =>
  `${item}\u0000${(batch as string) || ''}`;
const dayOf = (d: unknown) =>
  storedCalendarDate(d as Date | string) ?? String(d ?? '').slice(0, 10);

/**
 * Verifier v38 S2-1: what the replay worked out for each posted document,
 * so a posted note's or invoice's split is read the way it was posted:
 * a note's units at the receipt's rate per line (in `noteLines`' order),
 * an invoice's units billed beyond what the receipt held, per item\0batch.
 */
export interface ReplaySeen {
  notes: Map<string, number[]>;
  invoices: Map<string, Map<string, number>>;
}

interface Event {
  date: string;
  created: string;
  /** When it posted: the replay goes by it (issue 324). */
  posted: string;
  kind: 'return' | 'invoice' | 'note';
  name: string;
}

/** Every document, whatever its date. */
export const EVERY_DAY = '9999-12-31';

/** What the replay worked out for a posted note: units per line, in order. */
export interface NoteRead {
  rated: number[];
  noted: number[];
}

/**
 * Per `item\u0000batch`, the receipt's units after every posted document
 * dated on or before `upTo`, but `exclude` (the document being posted), in
 * the order they posted. Empty outside a Vietnam company keeping 3389.
 *
 * Issue 324: a bill and a note ask for `EVERY_DAY`: what is entered counts,
 * not its date. Until then they asked for their own day, and one posted so is
 * read so, where what it posted says it.
 */
/** How many replays ran (receiptBilling calls): tests pin it linear. */
export const replayRuns = { count: 0 };

export async function receiptBilling(
  fyo: Fyo,
  receipt: string,
  upTo: string,
  exclude?: { schemaName: string; name?: string | null },
  /** Filled in: what the replay worked out for each note and invoice. */
  seen?: ReplaySeen,
  /**
   * Verifier v39: only documents posted before this time (their first
   * ledger row's `created`), so the state a posted document's draft saw
   * (postedAt), whatever posted after it, dated before it or not.
   */
  postedBefore?: string,
  /**
   * Verifier v40: each posted note's split, worked out once. It never
   * changes (it is what the note posted, read with what its draft saw), so
   * the replays nested for one reading share it, and each note's
   * draft-state replay runs once: linear in the notes, not doubling.
   */
  splits: Map<string, NoteRead> = new Map(),
  /** What its notes posted, as far as the caller read it. */
  known = new PostedNotes(fyo),
  /** Issue 488: `sourceOf` of more documents that don't count. */
  without?: Set<string>
): Promise<Map<string, ReceiptBilling>> {
  replayRuns.count++;
  const out = new Map<string, ReceiptBilling>();
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return out;
  const rates = await receiptRatesOf(fyo, receipt);
  if (!rates.size) return out;
  const perUnitNow = await receiptDiscountPerUnit(
    fyo,
    receipt,
    upTo,
    postedBefore
  );
  const zero = fyo.pesa(0);
  for (const [k, r] of rates)
    out.set(k, {
      rate: r.rate,
      perUnit: perUnitNow.get(k) ?? zero,
      received: r.received,
      unbilled: r.received,
      never: r.received,
      atNet: 0,
      noted: 0,
      notedOff: zero,
      onStock: 0,
      onCost: 0,
    });
  const skip = (schemaName: string, name: unknown) =>
    (exclude?.schemaName === schemaName && exclude.name === String(name)) ||
    !!without?.has(sourceOf(schemaName, String(name)));

  const events: Event[] = [];
  const live = { submitted: true, cancelled: false };
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date', 'created'],
    filters: { returnAgainst: receipt, ...live },
  })) as Record<string, unknown>[]) {
    if (skip(ModelNameEnum.PurchaseReceipt, r.name)) continue;
    events.push({
      date: dayOf(r.date),
      created: String(r.created ?? ''),
      posted: '',
      kind: 'return',
      name: String(r.name),
    });
  }
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'created', 'returnAgainst'],
    filters: { backReference: receipt, ...live },
  })) as Record<string, unknown>[];
  const billing = invoices.filter((i) => !i.returnAgainst).map((i) => i.name);
  for (const i of invoices) {
    if (i.returnAgainst || skip(ModelNameEnum.PurchaseInvoice, i.name))
      continue;
    events.push({
      date: dayOf(i.date),
      created: String(i.created ?? ''),
      posted: '',
      kind: 'invoice',
      name: String(i.name),
    });
  }
  if (billing.length)
    for (const n of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'date', 'created'],
      filters: { returnAgainst: ['in', billing as string[]], ...live },
    })) as Record<string, unknown>[]) {
      if (skip(ModelNameEnum.PurchaseInvoice, n.name)) continue;
      events.push({
        date: dayOf(n.date),
        created: String(n.created ?? ''),
        posted: '',
        kind: 'note',
        name: String(n.name),
      });
    }
  const times = await postedAt(
    fyo,
    events.map((e) => e.name)
  );
  for (const e of events) e.posted = times.get(e.name) ?? '';
  const order = (e: Event) => [e.posted || e.created, e.date, e.created];
  events.sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    const i = x.findIndex((v, n) => v !== y[n]);
    return i < 0 ? 0 : x[i] < y[i] ? -1 : 1;
  });

  for (const e of events) {
    if (e.date > upTo) continue;
    if (postedBefore && !(e.posted && e.posted < postedBefore)) continue;
    if (e.kind === 'return') {
      const perUnit = await receiptDiscountPerUnit(
        fyo,
        receipt,
        e.date,
        e.posted || undefined
      );
      for (const [k, q, value, marked, never, met] of await returnedOf(
        fyo,
        e.name
      )) {
        const s = out.get(k);
        if (!s) continue;
        const p = perUnit.get(k) ?? zero;
        const off = s.rate.mul(String(q)).sub(value);
        // Issue 323: noted units go back first. One that the note of was
        // cancelled since is a billed one that went back.
        const noted = Math.min(q, s.noted, marked);
        const its = shareOff(fyo, s.notedOff, noted, s.noted);
        s.noted = units(s.noted - noted);
        s.notedOff = s.notedOff.sub(its);
        // Issue 379: units a note named that wait for nothing are open again.
        const open = Math.min(met, s.noted);
        s.notedOff = s.notedOff.sub(shareOff(fyo, s.notedOff, open, s.noted));
        s.noted = units(s.noted - open);
        s.unbilled = units(s.unbilled + open);
        const rest = units(q - noted);
        // Issue 287: billed at the receipt's own rate (its VAT is as much as
        // its discount), the value can't tell them: units not yet billed go
        // back first.
        const told = p.isZero()
          ? perUnit.has(k)
            ? Math.max(0, units(rest - s.unbilled))
            : 0
          : Math.max(0, units(off.sub(its).float / p.float));
        const all =
          never === null
            ? Math.min(rest, Math.max(told, units(marked - noted)))
            : Math.max(0, units(rest - never));
        // One that goes back itself for such a note is that note's.
        const billed = units(all - Math.min(all, open));
        const atRate = units(rest - billed);
        s.onStock = units(s.onStock + Math.max(0, atRate - s.unbilled));
        s.unbilled = Math.max(0, units(s.unbilled - atRate));
        s.atNet = units(s.atNet + billed);
      }
    } else if (e.kind === 'invoice') {
      const beyond = new Map<string, number>();
      const saw = await billSaw(e);
      const back = saw ? new Map<string, number>() : await backByPrice(e);
      for (const [k, q] of await billedOf(fyo, e.name, account)) {
        const s = out.get(k);
        if (!s) continue;
        const its = back.get(k) ?? 0;
        s.never = Math.max(0, units(s.never - (q - its)));
        const now = billUnits(fyo, s, q, its);
        const then = saw?.get(k);
        const gone = then ? billUnits(fyo, then, q).beyond : now.beyond;
        s.atNet = units(s.atNet + Math.min(gone, now.beyond));
        s.onCost = units(s.onCost + Math.max(0, now.beyond - gone));
        beyond.set(k, gone);
      }
      seen?.invoices.set(e.name, beyond);
    } else {
      const lines = await known.lines(e.name);
      const read = splits.get(e.name) ?? (await noteSplit(e, lines));
      splits.set(e.name, read);
      seen?.notes.set(e.name, read.rated);
      // Issue 343: of goods that no bill put VAT or a discount on, a note
      // posted nothing that says so: its units are open again too.
      const nothingOn = lines.some((l) => l.perUnit === 0 && !l.even)
        ? await receiptDiscountPerUnit(
            fyo,
            receipt,
            EVERY_DAY,
            e.posted || undefined
          )
        : null;
      for (const [i, l] of lines.entries()) {
        const s = out.get(l.key);
        if (!s) continue;
        const noted = read.noted[i];
        const rated =
          nothingOn && !nothingOn.has(l.key)
            ? units(l.units - noted)
            : read.rated[i];
        s.atNet = Math.max(0, units(s.atNet - (l.units - rated - noted)));
        s.noted = units(s.noted + noted);
        s.notedOff = s.notedOff.add(shareOff(fyo, l.off, noted, l.units));
        const stock = Math.min(rated, s.onStock);
        const cost = Math.min(units(rated - stock), s.onCost);
        s.onStock = units(s.onStock - stock);
        s.onCost = units(s.onCost - cost);
        s.unbilled = units(s.unbilled + rated - stock - cost);
      }
    }
    for (const s of out.values()) s.never = Math.min(s.never, s.unbilled);
  }
  return out;

  /** What was posted before `e` and dated after it: it may not have seen it. */
  function unseen(e: Event) {
    return events.some(
      (x) => x !== e && x.posted && x.posted < e.posted && x.date > e.date
    );
  }

  /** The receipt as `e` found it, going by its own day (before issue 324). */
  function byDay(e: Event) {
    return receiptBilling(
      fyo,
      receipt,
      e.date,
      { schemaName: ModelNameEnum.PurchaseInvoice, name: e.name },
      undefined,
      e.posted,
      splits,
      known
    );
  }

  /**
   * Issue 324: the receipt as an older Pacioli's bill saw it, when that says
   * what the bill posted and all that was entered doesn't; else nothing.
   */
  async function billSaw(e: Event) {
    if (!unseen(e)) return undefined;
    const posted = await billPosted(e);
    if (!posted || posted.isLike(out)) return undefined;
    return await byDay(e);
  }

  /** What a posted bill left on 3389, against what a state of the units says. */
  async function billPosted(e: Event) {
    const bill = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      e.name
    )) as Invoice;
    const lines = await receiptLineDiscounts(bill);
    if (!lines.length) return null;
    const { total } = await ownSplitPosted(bill, account!);
    const kept = lines.reduce((a, l) => a.add(l.discount), total);
    const isNear = (want: Money) => want.sub(kept).abs().lte(lines.length);
    const keyIn = (l: { item: string; index: number }) =>
      keyOf(l.item, bill.items?.[l.index]?.batch);
    return {
      isLike: (state: Map<string, ReceiptBilling>) => {
        const copy = new Map([...state].map(([k, s]) => [k, { ...s }]));
        return isNear(
          lines.reduce((a, l) => {
            const s = copy.get(keyIn(l));
            return s ? a.add(keptOf(fyo, s, l)) : a;
          }, zero)
        );
      },
      /** `back`: by goods, of each of its lines, units that had gone back. */
      isLikeBack: (back: Map<string, number[]>) => {
        const copy = new Map([...out].map(([k, s]) => [k, { ...s }]));
        const nth = new Map<string, number>();
        const lineOf = new Map<number, number>();
        for (const [i, l] of (bill.items ?? []).entries()) {
          if (l.account !== account) continue;
          const key = keyOf(String(l.item), l.batch);
          lineOf.set(i, nth.get(key) ?? 0);
          nth.set(key, (nth.get(key) ?? 0) + 1);
        }
        return isNear(
          lines.reduce((a, l) => {
            const s = copy.get(keyIn(l));
            const its = back.get(keyIn(l))?.[lineOf.get(l.index)!];
            return s ? a.add(keptOf(fyo, s, l, its)) : a;
          }, zero)
        );
      },
    };
  }

  /**
   * Issue 371: of a bill's units, those that had gone back, by the price of its
   * lines: free goods, or those of another price, are still without a bill
   * then. Only where the bill posted so: an earlier version counted them all
   * alike.
   */
  async function backByPrice(e: Event): Promise<Map<string, number>> {
    const none = new Map<string, number>();
    const several = [...rates].filter(
      ([, { each }]) =>
        new Set(each.map((x) => x.value.float / x.units)).size > 1
    );
    const isAfter = events
      .slice(0, events.indexOf(e))
      .some((x) => x.kind === 'return');
    if (!several.length || !isAfter) return none;
    const all = await known.byPrice(receipt, exclude?.name ?? undefined);
    const least = 10 ** -decimalsOf(fyo);
    const back = new Map<string, number[]>();
    for (const [key] of several) {
      const own = all.get(key) ?? [];
      const i = own.findIndex((x) => x.kind === 'bill' && x.of === e.name);
      const its = own[i];
      if (its?.kind !== 'bill' || !its.each) continue;
      const { back: gone, again } = billedSome(
        own.slice(0, i),
        its.each,
        least
      );
      const some = gone.map((n, l) => units(n - again[l]));
      if (some.some((n) => n > 0)) back.set(key, some);
    }
    if (!back.size) return none;
    const posted = await billPosted(e);
    if (posted && !posted.isLikeBack(back)) return none;
    return new Map(
      [...back].map(([k, l]) => [k, units(l.reduce((a, n) => a + n, 0))])
    );
  }

  async function noteSplit(e: Event, lines: NoteLine[]): Promise<NoteRead> {
    const done = await known.posted(e.name);
    const here = new Map(done.noted);
    const noted = lines.map((l) => {
      const n = Math.min(l.units, here.get(l.key) ?? 0);
      here.set(l.key, units((here.get(l.key) ?? 0) - n));
      return n;
    });
    const others = lines.map((l, i) => ({
      ...l,
      units: units(l.units - noted[i]),
    }));
    // Which lines its cost-of-goods-sold debit was for is told by the
    // rule, from the state its draft saw (not what posted after it).
    // Needed only when two or more lines could have taken it.
    const inStock = new Map(done.stock);
    const could = others.filter((l) => {
      const r = Math.min(l.units, Math.max(0, inStock.get(l.key) ?? 0));
      inStock.set(l.key, units((inStock.get(l.key) ?? 0) - r));
      return l.perUnit !== 0 && r < l.units;
    }).length;
    const rules = [out];
    if (
      e.posted &&
      unseen(e) &&
      ((Math.abs(done.sales) > lines.length && could > 1) || byRule(lines))
    )
      rules.push(await byDay(e));
    const rated = splitNote(
      others,
      done,
      ...rules.map((state) => (k: string) => state.get(k)?.atNet ?? 0)
    );
    return { rated, noted };
  }
}

/** What a bill's line keeps on 3389 of its discount: takes it off `s`. */
export function keptOf(
  fyo: Fyo,
  s: ReceiptBilling,
  line: { quantity: number; discount: Money },
  back = 0
): Money {
  const q = Math.abs(line.quantity);
  const { beyond, off } = billUnits(fyo, s, q, back);
  return shareOff(fyo, line.discount, beyond, q).add(off);
}

/** A receipt return's units and stock value out, per item and batch. */
export async function returnedOf(
  fyo: Fyo,
  name: string
): Promise<[string, number, Money, number, number | null, number][]> {
  const by = new Map<
    string,
    { q: number; v: Money; noted: number; never: number | null; met: number }
  >();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: name,
    },
  })) as Record<string, unknown>[]) {
    const q = Number(r.quantity);
    if (!(q < 0)) continue;
    const k = keyOf(String(r.item), r.batch);
    const at = by.get(k) ?? {
      q: 0,
      v: fyo.pesa(0),
      noted: 0,
      never: null,
      met: 0,
    };
    // Issue 323: how many of them a note had taken back.
    // Issue 346: and how many no bill was for, when it says so.
    for (const l of parseLots(r.lots) ?? []) {
      at.noted += l.noted ?? 0;
      at.met += l.met ?? 0;
      if (l.never !== undefined) at.never = (at.never ?? 0) + l.never;
    }
    at.q += -q;
    at.v = at.v.add(fyo.pesa(String(r.value ?? 0)).abs());
    by.set(k, at);
  }
  return [...by].map(([k, x]) => [k, x.q, x.v, x.noted, x.never, x.met]);
}

/** An invoice's units on 3389, per item and batch. */
export async function billedOf(
  fyo: Fyo,
  name: string,
  account: string
): Promise<[string, number][]> {
  return [...(await billedLinesOf(fyo, name, account))].map(([k, lines]) => [
    k,
    lines.reduce((a, l) => a + l.units, 0),
  ]);
}

/** The same, line by line. */
export async function billedLinesOf(
  fyo: Fyo,
  name: string,
  account: string
): Promise<Map<string, { row: string; units: number; rate: number }[]>> {
  const by = new Map<string, { row: string; units: number; rate: number }[]>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['name', 'item', 'batch', 'quantity', 'rate', 'account'],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[]) {
    if (r.account !== account) continue;
    const k = keyOf(String(r.item), r.batch);
    const units = Math.abs(Number(r.quantity ?? 0));
    const its = { row: String(r.name), units, rate: Number(r.rate ?? 0) };
    by.set(k, [...(by.get(k) ?? []), its]);
  }
  return by;
}

/**
 * When each document posted: the `created` of its first ledger row (the
 * document's own `created` is when its draft was first saved).
 */
export async function postedAt(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, string>> {
  return new Map(
    [...(await postedTimes(fyo, names))].map(([name, { at }]) => [name, at])
  );
}

/** The same, and when it was cancelled: its first row that reverts another. */
export async function postedTimes(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, { at: string; cancelled: string | null }>> {
  const out = new Map<string, { at: string; cancelled: string | null }>();
  if (!names.length) return out;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'created', 'reverts'],
    filters: { referenceName: ['in', names] },
  })) as Record<string, unknown>[]) {
    const name = String(r.referenceName);
    const at = String(r.created ?? '');
    const time = out.get(name) ?? { at, cancelled: null };
    if (at < time.at) time.at = at;
    if (r.reverts && (!time.cancelled || at < time.cancelled))
      time.cancelled = at;
    out.set(name, time);
  }
  return out;
}

/**
 * What a posted debit note took back at the receipt's rate, as it posted
 * it: per item and batch, the units its value-only stock entries raised
 * (1561), and its debit to the cost of goods sold (632), which carries no
 * item.
 */
export async function notePosted(
  fyo: Fyo,
  name: string,
  read: PostedNotes
): Promise<{
  stock: Map<string, number>;
  sales: number;
  /** Issue 323: units it left in stock as they were. */
  noted: Map<string, number>;
}> {
  const stock = new Map<string, number>();
  const noted = new Map<string, number>();
  let inStock = 0;
  let onMade = 0;
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: name,
    },
  })) as Record<string, unknown>[]) {
    if (Number(e.quantity ?? 0) !== 0) continue;
    const k = keyOf(String(e.item), e.batch);
    const lots = parseLots(e.lots) ?? [];
    if (isSwap(lots)) continue;
    const left = lots.reduce((a, l) => a + (l.noted ?? 0), 0);
    if (left) {
      noted.set(k, units((noted.get(k) ?? 0) + left));
      continue;
    }
    // Issue 302: on goods made of its units, which had left the stock.
    if ((await inGoodsMade(fyo, [lots[0]?.source])).size) {
      onMade += Number(e.value ?? 0);
      continue;
    }
    inStock += Number(e.value ?? 0);
    stock.set(
      k,
      units((stock.get(k) ?? 0) + lots.reduce((a, l) => a + l.quantity, 0))
    );
  }
  // Issues 287, 302: a note may post to the accounts the goods were issued to
  // as well. `sales`: all of it but the stock.
  const split = await read.split(name);
  if (split.vat) return { stock, sales: split.total.float - inStock, noted };
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold as string;
  const sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: name,
        account: cost || '',
        reverted: false,
      },
    })) as Record<string, unknown>[]
  ).reduce((a, r) => a + Number(r.debit ?? 0) - Number(r.credit ?? 0), 0);
  const issued = split.issued.reduce((a, x) => a + x.amount.float, 0);
  return {
    stock,
    sales: sales - split.swapped.float + issued + onMade,
    noted,
  };
}

/** `splitPosted` of a note; `vat`: its VAT is in the cost (issue 287). */
async function noteSplitPosted(fyo: Fyo, name: string) {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['vatPostedTo'],
      filters: { name },
    })) as { vatPostedTo?: string | null }[]
  )[0];
  const note = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name);
  const account = receivedNotBilledAccount(fyo)!;
  const split = await ownSplitPosted(note as Invoice, account);
  return {
    ...split,
    vat: row?.vatPostedTo === 'Cost',
  };
}

/**
 * How many of a posted note's units, per line, it took back at the
 * receipt's rate (verifier v38 S2-1, v39 S3-1), read from what it posted,
 * not worked out again: a document dated before the note but posted after
 * it changes the replay's state, not what the note did.
 *
 * Its value-only stock entries give, per item, the units it raised in
 * stock; they go to its lines of that item in order. The rest of its
 * units at the rate went to the cost of goods sold, one debit with no
 * item. Which lines those were: the rule's split (the replay's state
 * before the note, `atNetOf`) when it adds up to that debit; else in line
 * order. An older note (before S3) posted neither, so it took all its
 * units at net.
 */
export function splitNote(
  lines: Omit<NoteLine, 'item' | 'off'>[],
  posted: { stock: Map<string, number>; sales: number },
  /** The first that adds up to what it posted; the last if none does. */
  ...rules: ((key: string) => number)[]
): number[] {
  const near = (a: number, b: number) => Math.abs(a - b) <= lines.length;
  const inStock = new Map(posted.stock);
  const rated = lines.map((l) => {
    const r = Math.min(l.units, Math.max(0, inStock.get(l.key) ?? 0));
    inStock.set(l.key, units((inStock.get(l.key) ?? 0) - r));
    return r;
  });
  const cap = lines.map((l, i) => units(l.units - rated[i]));
  const of = (g: number[]) =>
    g.reduce((a, x, i) => a + x * lines[i].perUnit, 0);
  const byState = (atNetOf: (key: string) => number) => {
    const left = new Map<string, number>();
    return lines.map((l, i) => {
      const p = left.has(l.key) ? left.get(l.key)! : atNetOf(l.key);
      const atNet = Math.min(l.units, Math.max(0, p));
      left.set(l.key, units(p - atNet));
      return Math.min(cap[i], Math.max(0, units(l.units - atNet - rated[i])));
    });
  };
  const all = rules.map(byState);
  const rule =
    all.find((g) => near(posted.sales, of(g))) ?? all[all.length - 1];
  // Issue 287: a line with nothing per unit posted nothing to read back.
  const add = (g: number[]) =>
    rated.map((r, i) => units(r + (lines[i].even ? rule[i] : g[i])));
  if (byRule(lines) && near(posted.sales, of(rule))) return add(rule);
  if (near(posted.sales, 0)) return add(lines.map(() => 0));
  if (near(posted.sales, of(rule))) return add(rule);
  let rest = posted.sales;
  return add(
    lines.map((l, i) => {
      const g =
        rest / l.perUnit > 0 ? Math.min(cap[i], units(rest / l.perUnit)) : 0;
      rest -= g * l.perUnit;
      return g;
    })
  );
}

/** A debit note's line on 3389. */
export interface NoteLine {
  key: string;
  item: string;
  units: number;
  /** The discount per unit, less the VAT added to the goods (issue 287). */
  perUnit: number;
  /** The same of all its units, as the books have it, less its rounding. */
  off: Money;
  /** Issue 287: those two are equal, so `perUnit` is 0 though both are there. */
  even?: boolean;
}

/**
 * Issue 287: what the note posted to the cost of goods sold can't tell its
 * lines' units apart: a line posts nothing, or two post opposite ways. The
 * rule (the state its draft saw) does.
 */
const byRule = (lines: { perUnit: number; even?: boolean }[]) =>
  lines.some((l) => l.even) ||
  (lines.some((l) => l.perUnit < 0) && lines.some((l) => l.perUnit > 0));

/** A debit note's lines on 3389: units and discount per unit, in order. */
export async function noteLines(fyo: Fyo, name: string): Promise<NoteLine[]> {
  const account = receivedNotBilledAccount(fyo);
  const out: NoteLine[] = [];
  const note = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    name
  )) as Invoice;
  const discounts = await receiptLineDiscounts(note);
  const cents = await storedCents(note);
  for (const [index, item] of (
    (note.items ?? []) as Record<string, unknown>[]
  ).entries()) {
    if (item.account !== account) continue;
    const n = Math.abs(Number(item.quantity ?? 0));
    const d = discounts.find((x) => x.index === index);
    const its = cents.find((x) => x.index === index);
    out.push({
      key: keyOf(String(item.item), item.batch),
      item: String(item.item),
      units: n,
      perUnit: d && n ? d.discount.float / Number(item.quantity) : 0,
      off:
        d && n ? d.discount.neg().sub(its?.amount ?? fyo.pesa(0)) : fyo.pesa(0),
      ...(d && d.discount.isZero() ? { even: true } : {}),
    });
  }
  return out;
}

/**
 * Issue 221 S3: what a debit note against an invoice made from a receipt
 * takes back at the receipt's rate, per line and place: its units beyond
 * those already gone back at net (`atNet`). Their discount (`extra`) is
 * credited to 3389 with the line, and debited to the cost of goods sold
 * (`toSales`).
 *
 * Issue 323: units still in stock keep their value until they go back
 * (`noted`): the note credits 3389 with all of it, as for `atNet`. Before
 * that it took their discount or VAT off the lot (`toStock`, a value-only
 * entry raising its first lowered units: Valuer.raise), and a sale between
 * the note and the goods' return went out at the wrong cost. Only units that
 * went back at the receipt's rate though the bill was for them still do that
 * (`onStock`).
 * Empty when the invoice's discount wasn't split (posted before issue 221,
 * or none). A posted note's is what it posted.
 */
export interface NoteBackPart {
  index: number;
  item: string;
  location: string;
  batch: string;
  receipt: string;
  units: number;
  atNet: number;
  rated: number;
  extra: Money;
  stockUnits: number;
  toStock: Money;
  toSales: Money;
  /** Issue 287: nothing to post, but the units are no longer billed. */
  even?: boolean;
  /** Issue 287: the lot of units moved to `location`; else the receipt's. */
  lot?: string;
  /**
   * Issue 323: units still in stock at `location`. They keep their value
   * until they go back, and none of this row's amounts are for them.
   */
  noted?: number;
  /** Issue 302: of `toSales`, what goes to accounts units were issued to. */
  issued?: IssuedAmount[];
  /** Issue 302: of `toSales`, what goes on goods in stock made of its units. */
  made?: MadeAmount[];
}

/** Issue 337: goods that the bill has on several lines, each on its own units. */
async function linesApart(
  note: Invoice,
  bill: Invoice,
  receipt: string,
  account: string,
  read: PostedNotes
): Promise<Set<string>> {
  const { fyo } = note;
  const out = new Set<string>();
  const keys =
    valuationMethodOf(fyo) === 'FIFO' ? severalLines(bill, account) : out;
  if (!keys.size) return out;
  const items = [...new Set([...keys].map((k) => k.split('\u0000')[0]))];
  const events = await receiptEvents(fyo, receipt, items, {
    except: note.name,
    notes: true,
    byLine: true,
    read,
  });
  for (const key of keys) {
    const told = await readByLine(fyo, key, events.get(key));
    if (told) out.add(key);
    if (told === 'notes') toldByNotes(note);
  }
  return out;
}

/**
 * What a receipt's posted debit notes posted, each read once for one question:
 * its replays go through all of them, and which units a note is for is read by
 * a replay. Only as long as nothing posts; what it gives isn't to be changed.
 */
export class PostedNotes {
  private readonly all = new Map<string, Promise<unknown>>();

  constructor(private readonly fyo: Fyo) {}

  /** What the replay of all of `receipt`'s documents worked out. */
  replay(receipt: string): Promise<ReplaySeen> {
    return this.once('replay', receipt, async () => {
      const seen: ReplaySeen = { notes: new Map(), invoices: new Map() };
      await receiptBilling(
        this.fyo,
        receipt,
        EVERY_DAY,
        undefined,
        seen,
        undefined,
        undefined,
        this
      );
      return seen;
    });
  }

  lines(note: string): Promise<NoteLine[]> {
    return this.once('lines', note, () => noteLines(this.fyo, note));
  }

  posted(note: string): ReturnType<typeof notePosted> {
    return this.once('posted', note, () => notePosted(this.fyo, note, this));
  }

  split(note: string): ReturnType<typeof noteSplitPosted> {
    return this.once('split', note, () => noteSplitPosted(this.fyo, note));
  }

  /** `noteBackParts` of a posted note. */
  parts(note: Invoice): Promise<NoteBackPart[]> {
    return this.once('parts', note.name!, () => noteBackParts(note, this));
  }

  /** Issue 371: the receipt's units by price, but for document `except`. */
  byPrice(receipt: string, except?: string): ReturnType<typeof receiptEvents> {
    return this.once('byPrice', `${receipt}\u0000${except ?? ''}`, async () => {
      const items = new Set(
        [...(await receiptRatesOf(this.fyo, receipt)).keys()].map(
          (k) => k.split('\u0000')[0]
        )
      );
      const opts = { byPrice: true, except };
      return receiptEvents(this.fyo, receipt, [...items], opts);
    });
  }

  /** `receiptDiscountParts` of a posted bill. */
  bill(bill: Invoice): ReturnType<typeof receiptDiscountParts> {
    return this.once('bill', bill.name!, () => receiptDiscountParts(bill));
  }

  private once<T>(what: string, name: string, read: () => Promise<T>) {
    const key = `${what}\u0000${name}`;
    const own = (this.all.get(key) as Promise<T> | undefined) ?? read();
    this.all.set(key, own);
    return own;
  }
}

/** Issue 488: a posted note, read again by the rule its draft was read by. */
export interface AsEntered {
  /** When it posted: only what was entered before counts. */
  before: string;
  /** `sourceOf` of documents before it that don't count either. */
  without?: Set<string>;
  /** Per item and batch, what notes before it would have had more of. */
  more?: Map<string, { atNet: number; noted: number }>;
  /** How each posted note's units were read, with all documents there. */
  splits?: Map<string, NoteRead>;
}

export async function noteBackParts(
  note: Invoice,
  read = new PostedNotes(note.fyo),
  asEntered?: AsEntered
): Promise<NoteBackPart[]> {
  const fyo = note.fyo;
  if (note.schemaName !== ModelNameEnum.PurchaseInvoice) return [];
  if (!note.isReturn || !note.returnAgainst) return [];
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const invoice = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    note.returnAgainst
  )) as Invoice;
  const receipt = await receiptOf(invoice);
  if (!receipt) return [];
  const billParts = await read.bill(invoice);
  if (!billParts.length) return [];
  if (!asEntered && (note.submitted || note.cancelled))
    return storedNoteBack(note, receipt, read);

  const billing = await receiptBilling(
    fyo,
    receipt,
    EVERY_DAY,
    { schemaName: note.schemaName, name: note.name },
    undefined,
    asEntered?.before,
    asEntered?.splits,
    read,
    asEntered?.without
  );
  for (const [key, more] of asEntered?.more ?? []) {
    const s = billing.get(key);
    if (!s) continue;
    s.atNet = Math.max(0, units(s.atNet - more.atNet));
    s.noted = units(s.noted + more.noted);
  }
  const discounts = await receiptLineDiscounts(note);
  const byLine = await linesApart(note, invoice, receipt, account, read);
  // Issues 287, 302: it goes back to where the goods are now, if the bill
  // took it from there. One posted before that took it off the cost of goods
  // sold, so it goes back there.
  const onGoods = discountOnGoods(invoice);
  const items = [...new Set(discounts.map((d) => d.item))];
  const follow = discounts.some((d) => d.raised || onGoods)
    ? await unitsGone(
        fyo,
        receipt,
        items,
        EVERY_DAY,
        asEntered &&
          ((its) =>
            valuedEntries(fyo, EVERY_DAY, its, undefined, asEntered.before))
      )
    : null;
  // Which account its units went to isn't asked for then.
  const from =
    !asEntered && follow && new NoteFrom(note, receipt, follow, items, read);
  const decimals = decimalsOf(fyo);
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const zero = fyo.pesa(0);
  const lot = `${ModelNameEnum.PurchaseReceipt}:${receipt}`;
  const out: NoteBackPart[] = [];
  for (const [index, line] of (note.items ?? []).entries()) {
    if (line.account !== account) continue;
    const item = String(line.item ?? '');
    const batch = (line.batch as string) || '';
    const s = billing.get(keyOf(item, batch));
    const n = Math.abs(Number(line.quantity ?? 0));
    if (!s || !n) continue;
    const atNet = Math.min(n, s.atNet);
    s.atNet = units(s.atNet - atNet);
    const onStock = Math.min(units(n - atNet), s.onStock);
    const onCost = Math.min(units(n - atNet - onStock), s.onCost);
    // Issue 287: signed; less than nothing takes the VAT back off the goods.
    const mine = discounts.find((x) => x.index === index);
    // Issue 337: a line with nothing on it, beside another for the goods: which
    // of them go back is told by their line.
    const isPlain = !mine && byLine.has(keyOf(item, batch));
    const d = isPlain ? zero : mine?.discount.neg();
    if (atNet >= n || !d) continue;
    const raised = mine?.raised || onGoods ? follow : null;
    const even = d.isZero() ? { even: true } : {};
    let given = zero;
    const places: { location: string; left: number; lot?: string }[] = [
      ...(
        await receiptLotsLeft(fyo, [item], lot, EVERY_DAY, asEntered?.before)
      ).filter((p) => p.batch === batch && p.left > 0),
      ...(raised?.moved ?? []).filter((p) => p.key === keyOf(item, batch)),
    ];
    // Issue 323: those still here, but for what earlier notes left here.
    let taken = units(s.noted + onStock);
    let open = units(n - atNet - onStock - onCost);
    const stays: { location: string; units: number; lot?: string }[] = [];
    for (const p of places) {
      const before = Math.min(taken, p.left);
      taken = units(taken - before);
      const here = Math.min(open, units(p.left - before));
      if (!(here > 0)) continue;
      open = units(open - here);
      stays.push({ location: p.location, units: here, lot: p.lot });
    }
    const noted = stays.reduce((a, p) => units(a + p.units), 0);
    const rated = units(n - atNet - noted);
    if (isPlain && !noted) continue;
    s.onStock = units(s.onStock - onStock);
    s.onCost = units(s.onCost - onCost);
    s.noted = units(s.noted + noted);
    s.unbilled = units(s.unbilled + open);
    const extra = shareOff(fyo, d, rated, n);
    // Where the lot still holds units, by place; the rest went to sales.
    let want = isPlain ? 0 : onStock;
    const parts: NoteBackPart[] = stays.map((p) => ({
      index,
      item,
      location: p.location,
      batch,
      receipt,
      units: n,
      atNet,
      rated,
      extra,
      stockUnits: 0,
      toStock: zero,
      toSales: zero,
      noted: p.units,
      ...(p.lot ? { lot: p.lot } : {}),
    }));
    for (const p of places) {
      if (want <= 0) break;
      const take = Math.min(want, p.left);
      want = units(want - take);
      const toStock =
        want <= 0 && onStock >= rated
          ? extra.sub(given)
          : round(extra.mul(String(take)).div(String(rated)));
      given = given.add(toStock);
      parts.push({
        index,
        item,
        location: p.location,
        batch,
        receipt,
        units: n,
        atNet,
        rated,
        extra,
        stockUnits: take,
        toStock,
        toSales: zero,
        ...even,
        ...(p.lot ? { lot: p.lot } : {}),
      });
    }
    if (isPlain) {
      out.push(...parts);
      continue;
    }
    const rest = extra.sub(given);
    want = units(want + onCost + open);
    if (!rest.isZero() || !parts.length) {
      const location =
        String(
          (
            (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
              fields: ['location'],
              filters: { parent: receipt, item },
            })) as Record<string, unknown>[]
          )[0]?.location ?? ''
        ) || '';
      parts.push({
        index,
        item,
        location,
        batch,
        receipt,
        units: n,
        atNet,
        rated,
        extra,
        stockUnits: 0,
        toStock: zero,
        toSales: rest,
      });
      if (raised && from && want > 0) {
        const last = parts[parts.length - 1];
        const { issued, made } = shareGone(
          fyo,
          await from.of(keyOf(item, batch), want),
          keyOf(item, batch),
          want,
          rest
        );
        if (issued.length) last.issued = asTheBill(issued, billParts);
        if (made.length) last.made = made;
      }
    }
    out.push(...parts);
  }
  return out;
}

/**
 * Issue 302: an account's part goes back under the cost centre and project
 * its bill has it under there, when the bill has none of the issue's own.
 */
function asTheBill(
  issued: IssuedAmount[],
  billParts: { issued?: IssuedAmount[] }[]
): IssuedAmount[] {
  const its = billParts.flatMap((p) => p.issued ?? []);
  return issued.map((x) => {
    const there = its.filter((b) => b.account === x.account);
    const same = there.some(
      (b) => b.costCenter === x.costCenter && b.project === x.project
    );
    if (same || !there.length) return x;
    const { costCenter, project } = there[0];
    return { ...x, costCenter, project };
  });
}

/** A posted note's: its value-only stock entries and its debit to sales. */
async function storedNoteBack(
  note: Invoice,
  receipt: string,
  read: PostedNotes
): Promise<NoteBackPart[]> {
  const fyo = note.fyo;
  const zero = fyo.pesa(0);
  const settings = fyo.singles.InventorySettings;
  let sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceType: note.schemaName,
        referenceName: note.name!,
        account: (settings?.costOfGoodsSold as string) || '',
        reverted: false,
      },
    })) as Record<string, unknown>[]
  ).reduce(
    (a, r) =>
      a
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0))),
    zero
  );
  const all = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['item', 'location', 'batch', 'value', 'lots'],
      filters: { referenceType: note.schemaName, referenceName: note.name! },
    })) as Record<string, unknown>[]
  ).filter((e) => !isSwap(parseLots(e.lots)));
  const lotsOf = (e: Record<string, unknown>) => parseLots(e.lots) ?? [];
  const stays = all.filter((e) => lotsOf(e)[0]?.noted);
  const madeLots = await inGoodsMade(
    fyo,
    all.map((e) => lotsOf(e)[0]?.source)
  );
  const made: MadeAmount[] = all
    .filter((e) => madeLots.has(lotsOf(e)[0]?.source))
    .map((e) => ({
      item: String(e.item),
      location: String(e.location),
      batch: (e.batch as string) || '',
      lot: lotsOf(e)[0].source,
      left: lotsOf(e).reduce((a, l) => a + l.quantity, 0),
      amount: fyo.pesa(String(e.value ?? 0)),
    }));
  const entries = all.filter(
    (e) => !madeLots.has(lotsOf(e)[0]?.source) && !stays.includes(e)
  );
  // Issues 287, 302: and the accounts its units were issued to.
  const posted = await read.split(note.name!);
  if (posted.vat)
    sales = entries.reduce(
      (a, e) => a.sub(fyo.pesa(String(e.value ?? 0))),
      posted.total
    );
  else
    sales = [...posted.issued, ...made].reduce(
      (a, x) => a.add(x.amount),
      sales.sub(posted.swapped)
    );
  const lines = await read.lines(note.name!);
  const seen = await read.replay(receipt);
  const split = seen.notes.get(note.name!) ?? lines.map(() => 0);
  const rated = lines.map(
    (l, i) => [l.key, l.units, split[i] ?? 0] as [string, number, number]
  );
  const out: NoteBackPart[] = [];
  let salesLeft = sales;
  const here = stays.map((e) => ({
    key: keyOf(String(e.item), e.batch),
    location: String(e.location),
    lot: lotsOf(e)[0],
    units: lotsOf(e)[0].noted!,
  }));
  for (const [i, l] of lines.entries()) {
    const [, n, r] = rated[i] ?? [l.key, l.units, 0];
    let open = units(n - r);
    const own: NoteBackPart[] = [];
    for (const h of here.filter((x) => x.key === l.key)) {
      const noted = Math.min(open, h.units);
      if (!(noted > 0)) continue;
      h.units = units(h.units - noted);
      open = units(open - noted);
      own.push({
        index: i,
        item: l.item,
        location: h.location,
        batch: l.key.split('\u0000')[1],
        receipt,
        units: n,
        atNet: 0,
        rated: r,
        extra: zero,
        stockUnits: 0,
        toStock: zero,
        toSales: zero,
        noted,
        ...(h.lot.source === `${ModelNameEnum.PurchaseReceipt}:${receipt}`
          ? {}
          : { lot: h.lot.source }),
      });
    }
    for (const p of own) p.atNet = open;
    out.push(...own);
    if (!r) continue;
    const mine = entries.filter((e) => String(e.item) === l.item);
    for (const e of mine) {
      const lots = JSON.parse(String(e.lots ?? '[]')) as { quantity: number }[];
      out.push({
        index: i,
        item: l.item,
        location: String(e.location),
        batch: (e.batch as string) || '',
        receipt,
        units: n,
        atNet: open,
        rated: r,
        extra: zero,
        stockUnits: lots.reduce((a, x) => a + x.quantity, 0),
        toStock: fyo.pesa(String(e.value ?? 0)),
        toSales: zero,
      });
    }
    const share = fyo.pesa(quantityText(r * l.perUnit));
    const fromStock = out
      .filter((p) => p.item === l.item)
      .reduce((a, p) => a.add(p.toStock), zero);
    const toSales = within(share.sub(fromStock), salesLeft);
    if (!toSales.isZero()) {
      salesLeft = salesLeft.sub(toSales);
      out.push({
        index: i,
        item: l.item,
        location: '',
        batch: '',
        receipt,
        units: n,
        atNet: open,
        rated: r,
        extra: zero,
        stockUnits: 0,
        toStock: zero,
        toSales,
      });
    }
  }
  handOut(
    out.map((p) => ({ p, item: p.item, rest: p.toSales })),
    // A copy: they are kept (`PostedNotes`), and this takes them up.
    posted.issued.map((x) => ({ ...x })),
    made,
    madeLots
  );
  for (const p of out)
    p.extra = out
      .filter((x) => x.index === p.index)
      .reduce((a, x) => a.add(x.toStock).add(x.toSales), zero);
  return out;
}

/** The note's value-only stock entries: its discount back on the lot. */
export async function writeNoteStock(
  doc: Invoice,
  parts: NoteBackPart[]
): Promise<void> {
  await writeMadeStock(doc, parts, (m) => m);
  for (const p of parts) {
    // Issue 287: one of 0 still takes the units' mark off (Valuer.raise).
    // Issue 323: it says which units stay, and changes nothing of theirs.
    const quantity = p.noted ?? p.stockUnits;
    if ((p.toStock.isZero() && !p.even && !p.noted) || !quantity) continue;
    await doc.fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: p.item,
        location: p.location,
        batch: p.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: doc.fyo.pesa(0),
        value: p.toStock,
        lots: JSON.stringify([
          {
            source: p.lot ?? `${ModelNameEnum.PurchaseReceipt}:${p.receipt}`,
            quantity,
            ...(p.noted ? { noted: p.noted } : {}),
          },
        ]),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      } as DocValueMap)
      .sync();
  }
}
