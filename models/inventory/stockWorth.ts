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
import { storedCalendarDate } from 'utils/dates';
import { isShort, SHORT, Total } from './quantities';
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

/** Issue 281: one of the later documents to cancel first, or that stays. */
export interface LaterDocument extends StockDocument {
  /** What it took out, one row per item, location and batch. */
  lines: {
    item: string;
    location: string;
    batch: string;
    quantity: number;
    cost: Money;
  }[];
  /** What all of that cost. */
  cost: Money;
  /** The transfers and manufactures its goods came through. */
  through: string[];
}

/**
 * The refusal of a cancel because of later documents (issues 208, 281), with
 * those to cancel first, the latest first, for who has to do it.
 */
export class LaterDocumentsError extends ValidationError {
  reason: 'STOCK_WORTH_BELOW_ZERO' | 'GOODS_USED_LATER' | 'BILL_STANDS';
  cancelFirst: LaterDocument[];
  /** Those that keep their cost in any case (costsTaken.ts: KeepsCost). */
  keeps: LaterDocument[];
  constructor(
    reason: LaterDocumentsError['reason'],
    message: string,
    cancelFirst: LaterDocument[],
    keeps: LaterDocument[] = []
  ) {
    super(message);
    this.reason = reason;
    this.cancelFirst = cancelFirst;
    this.keeps = keeps;
  }
}

/**
 * Issue 281: the refusal of a cancel that leaves too few goods for later
 * documents, also once those that can be made again are cancelled. So it
 * names nothing to cancel first.
 */
export class TooFewLeftError extends ValidationError {
  /** Those that keep their cost in any case (costsTaken.ts: KeepsCost). */
  keeps: LaterDocument[];
  /** How many later documents are known to depend on it: at least these. */
  dependents?: number;
  constructor(message: string, keeps: LaterDocument[], dependents?: number) {
    super(message);
    this.keeps = keeps;
    this.dependents = dependents;
  }
}

/**
 * The same where goods would be left worth less than nothing (issue 208), and
 * no steps are named.
 */
export class WorthLeftError extends ValidationError {
  /** How many that can be made again depend on it: at least these. */
  dependents: number;
  /** Those that stay, because of which (costsTaken.ts: KeepsCost). */
  keeps: LaterDocument[];
  constructor(
    message: string,
    dependents: number,
    keeps: LaterDocument[] = []
  ) {
    super(message);
    this.dependents = dependents;
    this.keeps = keeps;
  }
}

/** Too few goods for a document, or for a later one if it is cancelled. */
export class TooFewGoodsError extends ValidationError {
  short: number;
  item: string;
  location: string;
  date: string;
  /** The later document that would be short, where one is. */
  later?: { referenceType: string; referenceName: string };
  /** Issue 281: it, and those still short once the ones before are cancelled. */
  allShort: StockDocument[];
  constructor(
    message: string,
    of: Pick<
      TooFewGoodsError,
      'short' | 'item' | 'location' | 'date' | 'later'
    > & { allShort?: StockDocument[] }
  ) {
    super(message);
    this.short = of.short;
    this.item = of.item;
    this.location = of.location;
    this.date = of.date;
    this.later = of.later;
    this.allShort = of.allShort ?? [];
  }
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

/** A value that stays where no goods are left. */
export interface WorthAlone {
  item: string;
  location: string;
  /** Since when no goods are there. */
  date: string;
  value: Money;
  /** What took the goods after the document, up to there. */
  outflows: StoredEntry[];
}

/**
 * Issue 380: the first place where `changes`, posted on `date`, leave a value
 * although the goods are gone: what took them later went out at a cost that
 * didn't know of them. No document and no journal entry moves it from there.
 * It is all that is left there. A value that lay there before isn't this
 * document's: goods that came in since took a part of it with them, so only
 * more than that, either way, counts. One that changes sign and ends nearer 0
 * passes, as before. What is named includes what lay there: one entry clears
 * both.
 */
function worthWithoutGoods(
  fyo: Fyo,
  entries: StoredEntry[],
  date: string,
  decimals: number,
  changes: WorthChange[]
): WorthAlone | null {
  const key = (e: { item: string; location: string; batch: string }) =>
    `${e.item}\u0000${e.location}\u0000${e.batch}`;
  const minor = 10 ** decimals;
  for (const k of new Set(changes.map(key))) {
    const mine = entries.filter((e) => key(e) === k);
    const quantity = new Total();
    const value = new Total();
    /** What was there without goods already. */
    let before = 0;
    for (const e of mine) {
      if (e.date > date) continue;
      quantity.add(e.quantity);
      value.add(e.value.float);
      if (Math.abs(quantity.value) < SHORT) before = value.value;
    }
    let rounded = 0;
    const outflows: StoredEntry[] = [];
    const check = (at: string): WorthAlone | null => {
      if (Math.abs(quantity.value) >= SHORT) return null;
      const worth = Math.round(value.value * minor);
      const had = Math.abs(Math.round(before * minor));
      if (Math.abs(worth) <= had + rounded) return null;
      const [item, location] = k.split('\u0000');
      const left = fyo.pesa(worth).div(minor);
      return { item, location, date: at, value: left, outflows };
    };
    for (const c of changes) {
      if (key(c) !== k) continue;
      quantity.add(c.quantity);
      value.add(c.value.float);
      rounded++;
    }
    let found = check(date);
    for (const e of mine) {
      if (found) return found;
      if (e.date <= date) continue;
      quantity.add(e.quantity);
      value.add(e.value.float);
      rounded++;
      if (e.quantity < 0) outflows.push(e);
      found = check(e.date);
    }
    if (found) return found;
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

export const list = (names: string[]) =>
  names.length > 5
    ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more`
    : names.join(', ');

/** What a posted document is called in the ledger. */
export type StockDocument = Pick<
  StoredEntry,
  'date' | 'referenceType' | 'referenceName'
>;

/** Why a later document isn't cancelled and posted again (issues 208, 281). */
export type Stays =
  | { why: 'CLOSED'; lockDate: string }
  | { why: 'TILL_SALE' }
  | { why: 'RETURNED'; returns: string[] }
  | { why: 'INVOICED'; invoices: string[] };

export const labelOf = (e: StockDocument) =>
  `${e.referenceType} ${e.referenceName}`;

/** The rows of `schemaName` with `field` among `names`, a part at a time. */
export async function rowsAmong<T>(
  fyo: Fyo,
  schemaName: string,
  fields: string[],
  field: string,
  names: string[],
  filters: Record<string, string | boolean> = {}
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += 5000)
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields,
        filters: { ...filters, [field]: ['in', names.slice(i, i + 5000)] },
        orderBy: 'name',
        order: 'asc',
      })) as unknown as T[])
    );
  return out;
}

/**
 * Which of `documents` can't be cancelled and posted again, and why, by
 * `labelOf`. A shop's receipt can have thousands of sales after it, so all of
 * them are asked at once.
 */
export async function whyTheyStay(
  fyo: Fyo,
  documents: StockDocument[],
  lockDate: string | null,
  /** `<schema>:<name>`: a return among these holds nothing any more. */
  without?: Set<string>
): Promise<Map<string, Stays>> {
  const stays = new Map<string, Stays>();
  for (const schemaName of [
    ModelNameEnum.Shipment,
    ModelNameEnum.PurchaseReceipt,
  ]) {
    const names = [
      ...new Set(
        documents
          .filter((e) => e.referenceType === schemaName)
          .map((e) => e.referenceName)
      ),
    ];
    if (!names.length) continue;
    const label = (name: string) => `${schemaName} ${name}`;
    const sales = schemaName === ModelNameEnum.Shipment;
    const rows = await rowsAmong<{
      name: string;
      returnAgainst?: string | null;
      backReference?: string | null;
      tillSession?: string | null;
    }>(
      fyo,
      schemaName,
      [
        'name',
        'returnAgainst',
        'backReference',
        ...(sales ? ['tillSession'] : []),
      ],
      'name',
      names
    );
    // As postedInvoicesFrom, the cancel's own test, has it.
    const billed = rows.filter((r) => !r.returnAgainst).map((r) => r.name);
    const invoices = await rowsAmong<{ name: string; backReference: string }>(
      fyo,
      sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
      ['name', 'backReference'],
      'backReference',
      billed,
      { submitted: true, cancelled: false }
    );
    const invoicesOf = new Map<string, string[]>();
    for (const i of invoices)
      invoicesOf.set(i.backReference, [
        ...(invoicesOf.get(i.backReference) ?? []),
        i.name,
      ]);
    for (const [name, of] of invoicesOf)
      stays.set(label(name), { why: 'INVOICED', invoices: of });
    for (const r of await rowsAmong<{ name: string; returnAgainst: string }>(
      fyo,
      schemaName,
      ['name', 'returnAgainst'],
      'returnAgainst',
      names,
      { cancelled: false }
    )) {
      if (without?.has(`${schemaName}:${r.name}`)) continue;
      const of = stays.get(label(r.returnAgainst));
      stays.set(label(r.returnAgainst), {
        why: 'RETURNED',
        returns: [...(of?.why === 'RETURNED' ? of.returns : []), r.name],
      });
    }
    if (!sales) continue;
    const from = await rowsAmong<{
      name: string;
      tillSession?: string | null;
      isPOS?: unknown;
    }>(
      fyo,
      ModelNameEnum.SalesInvoice,
      ['name', 'tillSession', 'isPOS'],
      'name',
      [
        ...new Set(
          rows.map((r) => r.backReference).filter((n): n is string => !!n)
        ),
      ]
    );
    const tills = new Set(
      from
        .filter((i) => !!i.tillSession || !!Number(i.isPOS ?? 0))
        .map((i) => i.name)
    );
    for (const r of rows)
      if (r.tillSession || (r.backReference && tills.has(r.backReference)))
        stays.set(label(r.name), { why: 'TILL_SALE' });
  }
  if (lockDate)
    for (const e of documents)
      if (e.date <= lockDate)
        stays.set(labelOf(e), { why: 'CLOSED', lockDate });
  return stays;
}

/** Why `e` stays, in words. */
export function whyItStays(e: StockDocument, stays: Stays): string {
  const label = labelOf(e);
  switch (stays.why) {
    case 'CLOSED':
      return `${label} is dated ${e.date}, and the books are closed up to ${stays.lockDate}`;
    case 'TILL_SALE':
      return `${label} is a sale at the till`;
    case 'RETURNED':
      return `goods of ${label} were returned`;
    case 'INVOICED':
      return `${label} was invoiced (${list(stays.invoices)})`;
  }
}

/** The invoices shipments were made from: they are made again from there. */
export async function invoicesBehind(
  fyo: Fyo,
  documents: StockDocument[]
): Promise<Map<string, string>> {
  const { Shipment } = ModelNameEnum;
  const names = documents
    .filter((e) => e.referenceType === Shipment)
    .map((e) => e.referenceName);
  const rows = await rowsAmong<{
    name: string;
    returnAgainst?: string | null;
    backReference?: string | null;
  }>(fyo, Shipment, ['name', 'returnAgainst', 'backReference'], 'name', names);
  return new Map(
    rows
      .filter((r) => r.backReference && !r.returnAgainst)
      .map((r) => [`${Shipment} ${r.name}`, String(r.backReference)])
  );
}

/** ` (A from its invoice I, …)`, or `, from its invoice I` for one alone. */
export function fromTheirInvoices(
  names: string[],
  invoices: Map<string, string>
): string {
  const from = names.flatMap((name) => {
    const invoice = invoices.get(name);
    if (!invoice) return [];
    return names.length > 1
      ? [`${name} from its invoice ${invoice}`]
      : [`from its invoice ${invoice}`];
  });
  if (!from.length) return '';
  return names.length > 1 ? ` (${list(from)})` : `, ${from[0]}`;
}

/** The entries of `out` by document, as they are listed for whoever cancels. */
export function laterDocuments(fyo: Fyo, out: StoredEntry[]): LaterDocument[] {
  const all = new Map<string, LaterDocument>();
  for (const e of out) {
    const cost = e.value.neg();
    const one = all.get(labelOf(e)) ?? {
      date: e.date,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      lines: [],
      cost: fyo.pesa(0),
      through: [],
    };
    addLine(one, e, cost);
    all.set(labelOf(e), one);
  }
  return [...all.values()];
}

/** Adds what `e` took out, at `cost`, to its document. */
export function addLine(
  to: LaterDocument,
  e: Pick<StoredEntry, 'item' | 'location' | 'batch' | 'quantity'>,
  cost: Money
) {
  const { item, location, batch } = e;
  const line = to.lines.find(
    (l) => l.item === item && l.location === location && l.batch === batch
  );
  if (line) {
    line.quantity -= e.quantity;
    line.cost = line.cost.add(cost);
  } else to.lines.push({ item, location, batch, quantity: -e.quantity, cost });
  to.cost = to.cost.add(cost);
}

/** What `doc` would leave worth less than nothing, in words. */
function worthWords(doc: Doc, below: BelowZero, cancelling: boolean): string {
  const worth = doc.fyo.format(below.value, 'Currency');
  const goods = below.quantity
    ? `${below.quantity} of ${below.item} in ${below.location} worth ${worth}`
    : `no ${below.item} in ${below.location}, but a value of ${worth}`;
  return `${cancelling ? 'Cancelling' : 'Posting'} ${`${
    doc.schemaName
  } ${String(doc.name ?? '')}`.trim()} would leave ${goods} on ${
    below.date
  }, less than nothing. Nothing was ${cancelling ? 'cancelled' : 'posted'}.`;
}

/** Why nothing can be put right first, in words. */
const staysWords = (why: string) =>
  `The goods went out later at a cost that counted on it, and that can't be done again: ${why}.`;
const DEARER = 'The goods there cost less than this document takes out.';
const ACCOUNTANT = 'Ask your accountant how to put it right.';
/**
 * How a cancel's refusal ends when it names no steps (issue 281). It claims no
 * more than that: whether there are none isn't known.
 */
export const NO_STEPS =
  'Pacioli found no steps that make this cancel work. Ask your accountant before you cancel or change anything.';

/** Refuses to post `doc` when it would leave goods worth less than nothing. */
export async function assertWorthKept(
  doc: Doc,
  entries: StoredEntry[],
  date: string,
  decimals: number,
  changes: WorthChange[],
  /** What to do instead of the steps below, if there is something (323). */
  wayOut?: (outflows: StoredEntry[]) => Promise<string | null>
): Promise<void> {
  const { fyo } = doc;
  const below = firstBelowZero(fyo, doc, entries, date, decimals, changes);
  if (!below || (await isTillSale(fyo, doc))) return;
  const what = worthWords(doc, below, false);
  const way = await wayOut?.(below.outflows);
  if (way) throw new ValidationError(`${what} ${way}`);
  if (!below.outflows.length) {
    const parts = await otherParts(doc, entries, below);
    if (parts.length) throw new ValidationError(`${what} ${partsWords(parts)}`);
  }
  await refuseWithSteps(doc, what, below.outflows);
}

/** Refuses with the later documents to cancel first, or why there are none. */
async function refuseWithSteps(
  doc: Doc,
  what: string,
  outflows: StoredEntry[],
  /** They are dated before `doc`: it has to come before them again. */
  isBefore = false
): Promise<never> {
  const { fyo } = doc;
  const leave = `Leave this one as a draft. ${ACCOUNTANT}`;
  const names = new Map<string, StockDocument>();
  for (const e of outflows) names.set(labelOf(e), e);
  if (!names.size) throw new ValidationError(`${what} ${DEARER} ${leave}`);
  const { lockDate } = await getPeriodLock(fyo);
  const stays = await whyTheyStay(fyo, [...names.values()], lockDate);
  for (const [label, e] of names) {
    const fixed = stays.get(label);
    if (fixed)
      throw new ValidationError(
        `${what} ${staysWords(whyItStays(e, fixed))} ${leave}`
      );
  }
  const all = [...names.keys()];
  const those = all.length > 1 ? 'those' : 'that one';
  throw new ValidationError(
    `${what} ${
      isBefore
        ? `The goods went out before it, at a cost that didn't count on it. First cancel ${list(
            all
          )}. Then draft this return again on the day the goods went back, post it, and post ${those}`
        : `The goods went out later at a cost that counted on it. First cancel ${list(
            all
          )}. Then post this one, and post ${those}`
    } again${fromTheirInvoices(
      all,
      await invoicesBehind(fyo, [...names.values()])
    )}.`
  );
}

/**
 * Issue 380: refuses to post `doc` when a value would stay without goods and
 * there is another way: a day that was tried, or a few later documents that
 * can be cancelled. Goods that did go back have to get into the books, so
 * without a way it says what stays, for the page to ask, and posts.
 */
async function assertNoWorthAlone(
  doc: Doc,
  entries: StoredEntry[],
  date: string,
  decimals: number,
  changes: WorthChange[],
  /** The day it can be posted on instead, in words. */
  wayOut: (outflows: StoredEntry[]) => Promise<string | null>,
  /** Whether an entry is an earlier draft's of the same batch. */
  inBatch: (e: StoredEntry) => boolean
): Promise<WorthAlone | null> {
  const { fyo } = doc;
  const alone = worthWithoutGoods(fyo, entries, date, decimals, changes);
  if (!alone) return null;
  const { item, location, value, outflows } = alone;
  const what = `Posting ${doc.schemaName} ${String(
    doc.name
  )} would leave no ${item} in ${location} on ${
    alone.date
  }, but a value of ${fyo.format(
    value,
    'Currency'
  )}. A journal entry alone doesn't put that right. Nothing was posted.`;
  // Gone already on its day, it can still be a bill after that which leaves it.
  const isHere = (e: StoredEntry) => e.item === item && e.location === location;
  const later = entries.filter((e) => isHere(e) && e.date > date);
  const day = await wayOut(outflows.length ? outflows : later);
  if (day) throw new ValidationError(`${what} ${day}`);
  // The page of a batch is read before its others post: it can't say this.
  const its = entries.filter((e) => isHere(e) && inBatch(e)).map(labelOf);
  if (its.length)
    throw new ValidationError(
      `${what} That is because of ${list([
        ...new Set(its),
      ])} in the same batch. Take ${String(
        doc.name
      )} out of the batch, and ask for it by itself (request_approval) once the others are posted.`
    );
  // All were gone already on its day: that has a way only where the return had
  // an earlier day before. Else they did go first, in the order that is posted.
  const isGone = !outflows.length;
  const had = isGone ? await earlierDay(doc, item, date) : null;
  if (isGone && !had) return alone;
  const parts = await otherParts(doc, entries, alone);
  // What took them from that day on.
  const took = isGone
    ? tookSince(doc, entries, item, location).filter((e) => e.date >= had!)
    : outflows;
  if (!took.length) return alone;
  // Entered again after it, they would leave a later bill's VAT or discount
  // where it is.
  const since = took.reduce((a, e) => (e.date < a ? e.date : a), took[0].date);
  const isBilled = (e: StoredEntry) =>
    !e.quantity &&
    e.referenceType === ModelNameEnum.PurchaseInvoice &&
    e.date >= since;
  if (entries.some((e) => isHere(e) && isBilled(e))) return alone;
  const first = new Map([...parts, ...took].map((e) => [labelOf(e), e]));
  if (!first.size || first.size > FEW) return alone;
  const { lockDate } = await getPeriodLock(fyo);
  if ((await whyTheyStay(fyo, [...first.values()], lockDate)).size)
    return alone;
  if (parts.length) throw new ValidationError(`${what} ${partsWords(parts)}`);
  return refuseWithSteps(doc, what, took, isGone);
}

/** Called through this, so that a spec can post as before issue 380. */
export const WorthAlones = { assertNone: assertNoWorthAlone };
/** So many documents can still be cancelled and entered again by hand. */
const FEW = 10;

/** The first day of a cancelled return of the same goods, up to `date`. */
async function earlierDay(
  doc: Doc,
  item: string,
  date: string
): Promise<string | null> {
  const type = ModelNameEnum.PurchaseReceipt;
  const returnAgainst = doc.get('returnAgainst') as string | undefined;
  if (!returnAgainst) return null;
  const its = (await doc.fyo.db.getAllRaw(type, {
    fields: ['name', 'date'],
    filters: { returnAgainst, cancelled: true },
  })) as { name: string; date: string }[];
  if (!its.length) return null;
  const lines = (await doc.fyo.db.getAllRaw('PurchaseReceiptItem', {
    fields: ['parent'],
    filters: { parent: ['in', its.map((x) => x.name)], item },
  })) as { parent: string }[];
  const days = its
    .filter((x) => lines.some((l) => l.parent === x.name))
    .map((x) => storedCalendarDate(x.date) ?? '')
    .filter((on) => on && on <= date);
  return days.sort()[0] ?? null;
}

/** What took goods since the receipt came that `doc` returns; no returns. */
function tookSince(
  doc: Doc,
  entries: StoredEntry[],
  item: string,
  location: string
): StoredEntry[] {
  const its = entries.filter((e) => e.item === item && e.location === location);
  const came = its.findIndex(
    (e) =>
      e.referenceType === doc.schemaName &&
      e.referenceName === doc.get('returnAgainst')
  );
  // Moved here from where they came in: since the day of the receipt.
  const receipt = entries.find(
    (e) =>
      e.referenceType === doc.schemaName &&
      e.referenceName === doc.get('returnAgainst')
  );
  const from = came < 0 ? receipt?.date ?? '' : '';
  return its.filter(
    (e, i) =>
      i > came &&
      e.date >= from &&
      e.quantity < 0 &&
      e.referenceType !== ModelNameEnum.PurchaseReceipt
  );
}

/**
 * Issue 380: other returns of these goods, entered after they were sold too:
 * each took its part of what that left. In one return it is told right.
 */
async function otherParts(
  doc: Doc,
  entries: StoredEntry[],
  { item, location }: { item: string; location: string }
): Promise<StoredEntry[]> {
  const receipt = doc.get('returnAgainst');
  const type = ModelNameEnum.PurchaseReceipt;
  if (doc.schemaName !== type || !receipt) return [];
  const [first] = tookSince(doc, entries, item, location);
  if (!first) return [];
  const parts = entries.filter(
    (e) =>
      e.referenceType === type &&
      e.item === item &&
      e.location === location &&
      e.quantity < 0 &&
      e.date >= first.date
  );
  if (!parts.length) return [];
  const its = (await doc.fyo.db.getAllRaw(type, {
    fields: ['name'],
    filters: {
      name: ['in', [...new Set(parts.map((e) => e.referenceName))]],
      returnAgainst: String(receipt),
    },
  })) as { name: string }[];
  return parts.filter((e) => its.some((x) => x.name === e.referenceName));
}

function partsWords(parts: StoredEntry[]): string {
  const names = [...new Set(parts.map((e) => e.referenceName))];
  return `Goods of the same receipt went back with ${list(
    names.map((name) => `goods return ${name}`)
  )}, also entered after others were sold. First cancel ${
    names.length > 1 ? 'those' : 'that one'
  }. Then enter all that went back in one goods return.`;
}

/** What a cancel would leave worth less than nothing (`worthOnCancel`). */
export interface WorthBelow {
  /** What it would leave, in words. */
  what: string;
  /** Set when no steps are known: the refusal, in words. */
  final?: string;
  /** With `final`: the later document it is because of. */
  by?: StockDocument;
  /** Else those to cancel first. */
  cancelFirst: LaterDocument[];
}

/**
 * The first goods a cancel of `doc` would leave worth less than nothing, and
 * the later documents it is because of; null when there are none. `entries`:
 * without those of documents cancelled before it. `kept`: why others stay
 * than `whyTheyStay` knows of, in words, by `labelOf` (issue 281).
 */
export async function worthOnCancel(
  doc: Doc,
  entries: StoredEntry[],
  date: string,
  decimals: number,
  kept: Map<string, string>,
  without?: Set<string>
): Promise<WorthBelow | null> {
  const { fyo } = doc;
  const below = firstBelowZero(fyo, doc, entries, date, decimals);
  if (!below) return null;
  const what = worthWords(doc, below, true);
  const cancelFirst = laterDocuments(fyo, below.outflows);
  if (!cancelFirst.length)
    return { what, final: `${what} ${DEARER} ${NO_STEPS}`, cancelFirst };
  const { lockDate } = await getPeriodLock(fyo);
  const stays = await whyTheyStay(fyo, cancelFirst, lockDate, without);
  const whys = cancelFirst.map((d) => {
    const fixed = stays.get(labelOf(d));
    return fixed ? whyItStays(d, fixed) : kept.get(labelOf(d));
  });
  // Without those that can go it may be enough: that is asked again.
  const open = cancelFirst.filter((d, i) => !whys[i]);
  if (open.length) return { what, cancelFirst: open };
  // Only of one that was asked and stays: that it can't be done again.
  const why = whys[0] ?? '';
  const said = stays.has(labelOf(cancelFirst[0]))
    ? staysWords(why)
    : `The goods went out later at a cost that counted on it: ${why}.`;
  return {
    what,
    final: `${what} ${said} ${NO_STEPS}`,
    by: cancelFirst[0],
    cancelFirst: [],
  };
}
