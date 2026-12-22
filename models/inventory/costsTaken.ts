/**
 * Issue 281: the later documents whose cost counted `doc`, for its cancel.
 *
 * Posted costs never change. So when a receipt is cancelled after its goods
 * went out, and other goods cover the quantity, the later sale keeps a cost
 * that is no longer in the books. Nothing showed it: the stock and the ledger
 * still agree.
 *
 * **Goods that came in** (a receipt, a transfer or a manufacture where they
 * arrived, a customer's return). The cancel is refused while the later
 * documents can be cancelled and made again, with their order. One that can't
 * (invoiced, a till's sale, returned: stockWorth.ts) stays, and the cancel
 * goes ahead: the approver is told which keep their cost. So does what its
 * goods came through, or went into.
 *
 * Which are they? One read of the stock ledger, by its own replay:
 * - First in, first out: an outflow that takes units the document put there.
 *   A customer's return puts units back into the receipt's lot, so the stored
 *   `lots` don't say it; the replay does (`Layer.placedBy`). Its record
 *   still decides: what a replay takes beyond it, where an older version let
 *   stock go below 0, isn't what it cost.
 * - Average cost: every later outflow there, until nothing of it is left: no
 *   goods, none owed (`gap`), no value waiting for the next ones.
 * - Under first in, first out the average's rule holds too from the moment the
 *   document's value goes into other goods: a receipt of too few units to make
 *   a lot, a cost that differs from what was taken, value below 0 made up for.
 *   That can name a document too many, never one too few.
 * - A transfer's goods and a manufacture's products carry it on to where they
 *   went, and so does a customer's return of such a sale.
 * - Never one posted before the document was, though its date is later (a
 *   delivery entered days after it came): its cost was worked out without it.
 *
 * **Goods that went out** (a shipment, an issue, a return to the supplier, a
 * transfer or a manufacture where they left). Every later cost is of goods
 * that really came in; only the split between what was sold and what is left
 * moves. The cancel goes ahead, and the later documents that would have cost
 * something else without it are named (`outflowsWithout`), at that place only.
 *
 * Either way later sales even the difference out, as the stock left carries
 * it. A journal entry for it would leave the stock account and the stock
 * apart for good, so no text here offers one.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { isNothing, isShort, SHORT } from './quantities';
import {
  addLine,
  fromTheirInvoices,
  invoicesBehind,
  labelOf,
  laterDocuments,
  LaterDocument,
  LaterDocumentsError,
  list,
  NO_STEPS,
  rowsAmong,
  Stays,
  StockDocument,
  TooFewGoodsError,
  TooFewLeftError,
  whyItStays,
  whyTheyStay,
  WorthBelow,
} from './stockWorth';
import { postedBefore } from './stockOrder';
import type { Transfer } from './Transfer';
import { ValuationMethod } from './types';
import {
  cancelWorthBelow,
  keyOf,
  LotPart,
  parseLots,
  rawEntries,
  replayRow,
  sourceOf,
  storedEntries,
  Took,
  Valuer,
  valuedEntries,
} from './valuation';

/** Why a later document keeps its cost. */
export type KeepsWhy =
  | Stays
  /**
   * Its goods went into, or came through, one that keeps its cost too. `by`:
   * that one, only when it was asked and can't be cancelled (`whyTheyStay`):
   * nothing else is ever said to stay.
   */
  | { why: 'USED_BY' | 'CAME_THROUGH'; by?: string }
  /** The cancelled document took goods out: nothing has to be done again. */
  | { why: 'GOODS_WENT_OUT' };

export type KeepsCost = LaterDocument & KeepsWhy;

export interface CancelCosts {
  /** To cancel before `doc`, the latest first. */
  cancelFirst: LaterDocument[];
  /** Those that keep their cost, in the order of the stock ledger. */
  keeps: KeepsCost[];
}

type Used = LaterDocument & { id: string };

interface Walked {
  /** In the order of the stock ledger; `through`: ids, `doc`'s among them. */
  used: Used[];
  /** Each customer's return that carried it on, with its shipment. */
  returnOf: Map<string, string>;
}

/** A lot's source, `<schema>:<name>`, in its two parts. */
const partsOf = (source: string): [string, string] => {
  const at = source.indexOf(':');
  return [source.slice(0, at), source.slice(at + 1)];
};

const STOCK: string[] = [
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
];

/** A document's id, as the stock ledger's lots have it. */
const idOf = (d: Omit<StockDocument, 'date'>) =>
  sourceOf(d.referenceType, d.referenceName);

/**
 * What one search has read and worked out: it asks many documents about the
 * same ledger, and its walk asks most of it again.
 */
class Known {
  rows = new Map<string, ReturnType<typeof rawEntries>>();
  stored = new Map<string, ReturnType<typeof storedEntries>>();
  costs = new Map<string, CancelCosts>();

  readRows = (fyo: Fyo, items: string[]) =>
    this.once(this.rows, items, () => rawEntries(fyo, items));
  readStored: typeof storedEntries = (fyo, items) =>
    this.once(this.stored, items, () => storedEntries(fyo, items));

  private once<T>(all: Map<string, T>, items: string[], read: () => T): T {
    const key = JSON.stringify([...items].sort());
    const known = all.get(key) ?? read();
    all.set(key, known);
    return known;
  }
}

/** What cancelling `doc`, posted, does to later documents' costs. Reads only. */
export async function costsOfCancel(
  doc: Doc,
  of: {
    /** As if these (`sourceOf`) were cancelled already. */
    without?: Set<string>;
    /** Found to stay when their own cancel was asked (`stepsThatFail`). */
    stay?: Map<string, KeepsWhy>;
    /** Only those that counted it: not who else would have cost something. */
    counted?: boolean;
    known?: Known;
  } = {}
): Promise<CancelCosts> {
  const none: CancelCosts = { cancelFirst: [], keeps: [] };
  if (!STOCK.includes(doc.schemaName) || !doc.name) return none;
  const { fyo } = doc;
  const own = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'quantity'],
    filters: { referenceType: doc.schemaName, referenceName: doc.name },
  })) as { item: string; quantity: number }[];
  const itemsWith = (sign: number) =>
    new Set(
      own.filter((r) => Number(r.quantity) * sign > 0).map((r) => r.item)
    );
  const asked = sourceOf(doc.schemaName, doc.name);
  const { used, returnOf } = await usedLater(
    fyo,
    asked,
    itemsWith(1),
    of.without,
    of.known
  );
  const { lockDate } = await getPeriodLock(fyo);
  const why = new Map<string, KeepsWhy>();
  const stays = await whyTheyStay(fyo, used, lockDate);
  for (const u of used) {
    const s = stays.get(labelOf(u)) ?? of.stay?.get(u.id);
    if (s) why.set(u.id, s);
  }
  const label = (id: string) => id.replace(':', ' ');
  const behind = (u: Used) => u.through.map((p) => returnOf.get(p) ?? p);
  const by = (all: string[]) => {
    const one = all.map(label).find((l) => stays.has(l));
    return one ? { by: one } : {};
  };
  for (const u of [...used].reverse())
    if (why.has(u.id))
      for (const p of behind(u))
        if (p !== asked && !why.has(p))
          why.set(p, { why: 'USED_BY', ...by([u.id]) });
  for (const u of used)
    if (!why.has(u.id) && behind(u).every((p) => why.has(p)))
      why.set(u.id, { why: 'CAME_THROUGH', ...by(behind(u)) });

  const said = ({ id, ...u }: Used): LaterDocument => ({
    ...u,
    through: u.through.filter((p) => p !== asked && p !== id).map(label),
  });
  const known = new Set(used.map((u) => u.id));
  const without = of.counted
    ? []
    : await outflowsWithout(fyo, asked, itemsWith(-1), of.without, of.known);
  const out = without.filter((u) => !known.has(u.id));
  return {
    cancelFirst: used
      .filter((u) => !why.has(u.id))
      .reverse()
      .map(said),
    keeps: [
      ...used.flatMap((u) => {
        const w = why.get(u.id);
        return w ? [{ ...said(u), ...w }] : [];
      }),
      ...out.map((u) => ({ ...said(u), why: 'GOODS_WENT_OUT' as const })),
    ],
  };
}

/** Why `k` keeps its cost, in words; its name alone without a known reason. */
export function whyItKeeps(k: KeepsCost): string {
  switch (k.why) {
    case 'USED_BY':
      return k.by
        ? `goods of ${labelOf(k)} went on into ${k.by}, which stays`
        : labelOf(k);
    case 'CAME_THROUGH':
      return k.by
        ? `the goods of ${labelOf(k)} came through ${k.by}, which stays`
        : labelOf(k);
    case 'GOODS_WENT_OUT':
      return `nothing has to be done again for ${labelOf(k)}`;
    default:
      return whyItStays(k, k);
  }
}

/**
 * Why a cancel of `doc` would leave too few goods for the later documents
 * (issue 194) once `without` (`sourceOf`) are cancelled, or null.
 */
async function tooFewLeft(
  doc: Doc,
  without: Set<string>
): Promise<ValidationError | null> {
  // By its shape: a transfer's class would be a circle of imports.
  const stock = doc as Partial<Transfer> & Doc;
  if (typeof stock.assertEnoughLeft !== 'function') return null;
  try {
    await stock.assertEnoughLeft(without);
    return null;
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    return e;
  }
}

/**
 * The later documents that would be short by `e`, to cancel first as well:
 * all up to the first that stays, in one go.
 */
async function shortOnes(
  fyo: Fyo,
  e: ValidationError,
  kept: Map<string, string>
): Promise<LaterDocument[]> {
  if (!(e instanceof TooFewGoodsError) || !e.allShort.length) return [];
  const { lockDate } = await getPeriodLock(fyo);
  const stays = await whyTheyStay(fyo, e.allShort, lockDate);
  const end = e.allShort.findIndex(
    (d) => stays.has(labelOf(d)) || kept.has(labelOf(d))
  );
  const open = new Set(
    (end < 0 ? e.allShort : e.allShort.slice(0, end)).map(idOf)
  );
  if (!open.size) return [];
  const own = (await storedEntries(fyo, [e.item])).filter(
    (r) => r.quantity < 0 && open.has(idOf(r))
  );
  return laterDocuments(fyo, own);
}

/** The refusal for too few goods, where no steps are named. */
function tooFewError(
  doc: Doc,
  e: ValidationError,
  steps: boolean,
  keeps: KeepsCost[]
): TooFewLeftError {
  const stay = keeps.filter((k) => k.why !== 'GOODS_WENT_OUT');
  // Where the stock was below 0 before, the stock manager says what to do.
  if (!(e instanceof TooFewGoodsError))
    return new TooFewLeftError(e.message, stay);
  // Its own words where nothing else stays: they name who would be short.
  if (!(steps || stay.length))
    return new TooFewLeftError(`${e.message} ${NO_STEPS}`, stay);
  const { short, item, location, date, later } = e;
  return new TooFewLeftError(
    [
      `Cancelling ${doc.schemaName} ${String(
        doc.name
      )} would leave ${short} too few of ${item} in ${location}${
        later
          ? ` for ${later.referenceType} ${later.referenceName} (${date})`
          : ` on ${date}`
      }. Nothing was cancelled.`,
      ...(stay.length
        ? [
            `${
              stay.length > 1 ? 'These keep their cost' : 'This keeps its cost'
            }: ${list(stay.map(whyItKeeps))}.`,
          ]
        : []),
      NO_STEPS,
    ].join(' '),
    stay
  );
}

/**
 * The most documents that are named to cancel first: each is walked before it
 * is named, and nobody should cancel more than these by hand.
 */
export const MOST_STEPS = 50;
/**
 * Said instead of a longer list. True though not each of them was asked: each
 * counted it, or would be short without it.
 */
export const TOO_MANY_STEPS = `More than ${MOST_STEPS} later documents depend on it, so Pacioli didn't work out steps. Ask your accountant before you cancel or change anything.`;
/** The most times all is asked again because one more turned up. */
export const ROUNDS_ASKED = 20;

interface Steps {
  /** To cancel before `doc`, the latest first; each can be, in this order. */
  first: LaterDocument[];
  keeps: KeepsCost[];
  /** What it would leave worth less than nothing as it is (issue 208). */
  below: WorthBelow | null;
  /** One of `first` is there for its goods, not for its cost. */
  goods: boolean;
}

/** `all`, the latest in the ledger first: goods go from one to the next. */
async function latestFirst(
  fyo: Fyo,
  all: LaterDocument[]
): Promise<LaterDocument[]> {
  const items = all.flatMap((d) => d.lines.map((l) => l.item));
  const at = new Map<string, number>();
  for (const [i, r] of (await rawEntries(fyo, [...new Set(items)])).entries()) {
    const id = sourceOf(String(r.referenceType), String(r.referenceName));
    if (!at.has(id)) at.set(id, i);
  }
  const place = (d: LaterDocument) => at.get(idOf(d)) ?? 0;
  return [...all].sort((a, b) => place(b) - place(a));
}

/** Those of `all` that brought goods in somewhere. */
async function broughtIn(
  fyo: Fyo,
  all: LaterDocument[]
): Promise<LaterDocument[]> {
  const rows = await rowsAmong<{
    referenceType: string;
    referenceName: string;
    quantity: number;
  }>(
    fyo,
    ModelNameEnum.StockLedgerEntry,
    ['referenceType', 'referenceName', 'quantity'],
    'referenceName',
    all.map((d) => d.referenceName)
  );
  const ids = new Set(rows.filter((r) => Number(r.quantity) > 0).map(idOf));
  return all.filter((d) => ids.has(idOf(d)));
}

/** Who took the goods `step` needs, by its refusal `e`; none is known at times. */
async function whoNeeds(
  fyo: Fyo,
  step: LaterDocument,
  e: unknown,
  without: Set<string>
): Promise<StockDocument | undefined> {
  const of = e instanceof TooFewGoodsError ? e : undefined;
  if (of?.later) return { ...of.later, date: of.date };
  const items = new Set(of ? [of.item] : step.lines.map((l) => l.item));
  // On the step's own day the refusal names nobody: the last to take some.
  return (await entriesOf(fyo, items, without))
    .filter(
      (r) =>
        Number(r.quantity) < 0 &&
        (!of ||
          (r.location === of.location && String(r.calendarDate) <= of.date))
    )
    .map((r) => ({
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      date: String(r.calendarDate),
    }))
    .filter((r) => idOf(r) !== idOf(step))
    .at(-1);
}

/** Who counted `doc`, as `costsOfCancel` has it, worked out once. */
async function costsOf(
  doc: Doc,
  without: Set<string>,
  stay: Map<string, KeepsWhy>,
  known: Known
): Promise<CancelCosts> {
  const key = JSON.stringify([
    sourceOf(doc.schemaName, String(doc.name)),
    [...without].sort(),
    [...stay],
  ]);
  const costs =
    known.costs.get(key) ??
    (await costsOfCancel(doc, { without, stay, counted: true, known }));
  known.costs.set(key, costs);
  return costs;
}

/**
 * Asks each of the steps `first` what a cancel of `doc` is asked, with those
 * before it cancelled: `more` are later documents it needs cancelled as well;
 * those in `fail` can't be cancelled, and why. `base`: cancelled before all.
 */
async function stepsThatFail(
  fyo: Fyo,
  first: LaterDocument[],
  base: Set<string>,
  stay: Map<string, KeepsWhy>,
  kept: Map<string, string>,
  known: Known
) {
  const more: LaterDocument[] = [];
  const fail = new Map<string, KeepsWhy>();
  const { lockDate } = await getPeriodLock(fyo);
  const fixed = async (d: StockDocument) =>
    (await whyTheyStay(fyo, [d], lockDate)).size > 0;
  // The others only took goods out: that is never refused for any of it.
  for (const d of await broughtIn(fyo, first)) {
    const at = first.indexOf(d);
    const without = new Set([...base, ...first.slice(0, at).map(idOf)]);
    const step = await fyo.doc.getDoc(d.referenceType, d.referenceName);
    const below = await cancelWorthBelow(step, without, kept, known.readStored);
    if (below?.final) {
      const { by } = below;
      fail.set(idOf(d), {
        why: 'USED_BY',
        ...(by && (await fixed(by)) ? { by: labelOf(by) } : {}),
      });
      continue;
    }
    more.push(...(below?.cancelFirst ?? []));
    // Also one that was found by its cost: who counted it can be others once
    // those before it are cancelled, at a place that was empty in between.
    more.push(...(await costsOf(step, without, stay, known)).cancelFirst);
    // Its goods only once what it needs is on the list: on one day the
    // refusal names nobody. The next round asks it again.
    const had = new Set(first.map(idOf));
    if (more.some((m) => !had.has(idOf(m)))) continue;
    const e = await tooFewLeft(step, without);
    if (!e) continue;
    const short = (await shortOnes(fyo, e, kept)).filter(
      (s) => !had.has(idOf(s))
    );
    if (short.length) {
      more.push(...short);
      continue;
    }
    // On one day the refusal names nobody: the last to take some joins the
    // list when it can go, and is asked and walked like the others.
    const by = await whoNeeds(fyo, d, e, without);
    const stays = !!by && (await fixed(by));
    if (by && !stays && !had.has(idOf(by)) && !kept.has(labelOf(by))) {
      const items = [...new Set(d.lines.map((l) => l.item))];
      const took = (await known.readStored(fyo, items)).filter(
        (r) => r.quantity < 0 && idOf(r) === idOf(by)
      );
      if (took.length) {
        more.push(...laterDocuments(fyo, took));
        continue;
      }
    }
    fail.set(idOf(d), {
      why: 'USED_BY',
      ...(stays ? { by: labelOf(by) } : {}),
    });
  }
  return { more, fail };
}

/**
 * Walks the list before it is named: each of `first` in its order, then `doc`,
 * asked what its own cancel asks (`search`), as if those before it were
 * cancelled. Null when all go through; else what the first one that doesn't
 * names, none when no steps are known for it.
 */
async function walkSteps(
  doc: Doc,
  first: LaterDocument[],
  known: Known
): Promise<LaterDocument[] | null> {
  const { fyo } = doc;
  // What only took goods out is never refused for any of it.
  const asked = new Set((await broughtIn(fyo, first)).map(idOf));
  const gone = new Set<string>();
  const refused = async (d: Doc) => {
    try {
      const needs = (await search(d, gone, false, known)).first;
      return needs.length ? needs : null;
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      return [];
    }
  };
  for (const d of first) {
    if (asked.has(idOf(d))) {
      const step = await fyo.doc.getDoc(d.referenceType, d.referenceName);
      const needs = await refused(step);
      if (needs) return needs;
    }
    gone.add(idOf(d));
  }
  return refused(doc);
}

/** The refusal when no list is named; `end`: why not, and what to do. */
function noListError(
  doc: Doc,
  below: WorthBelow | null,
  keeps: KeepsCost[],
  end: string
): ValidationError {
  if (below)
    return new ValidationError(
      `${below.what} The goods went out later at a cost that counted on it. ${end}`
    );
  return new TooFewLeftError(
    `Cancelling ${doc.schemaName} ${String(
      doc.name
    )} would leave later documents short of goods, or with a cost that counted it. Nothing was cancelled. ${end}`,
    keeps.filter((k) => k.why !== 'GOODS_WENT_OUT')
  );
}

/**
 * What has to be cancelled before `doc`, so that its cancel then goes
 * through. **One question, asked of the documents left once those are
 * cancelled**: does it leave enough goods (issue 194), worth nothing less
 * than 0 (issue 208), and no cost that counted it (issue 281)? By the same
 * code its cancel runs. What turns up and can be made again joins them, and
 * all is asked again, until nothing changes. Each of them is asked it too; one
 * that can't be cancelled stays, as an invoiced one does.
 *
 * Refuses when something that stays is in the way: no steps are named that
 * would be for nothing. `base`: as if these were cancelled before all of it.
 * `walk`: the list is walked before it is given (`walkSteps`), whatever the
 * search missed; one that doesn't go through is never named.
 */
async function search(
  doc: Doc,
  base: Set<string>,
  walk: boolean,
  known = new Known()
): Promise<Steps> {
  const { fyo } = doc;
  const stay = new Map<string, KeepsWhy>();
  const asIs = await cancelWorthBelow(
    doc,
    base,
    new Map<string, string>(),
    known.readStored
  );
  let goods = false;
  let rounds = 0;
  for (;;) {
    const costs = walk
      ? await costsOfCancel(doc, { without: base, stay, known })
      : await costsOf(doc, base, stay, known);
    const kept = new Map<string, string>();
    for (const [id, why] of stay) {
      const [referenceType, referenceName] = partsOf(id);
      const d = { referenceType, referenceName, date: '', lines: [] };
      const k = { ...d, cost: fyo.pesa(0), through: [], ...why };
      kept.set(labelOf(k), whyItKeeps(k));
    }
    for (const k of costs.keeps)
      if (k.why === 'USED_BY') kept.set(labelOf(k), whyItKeeps(k));
    let first = costs.cancelFirst;
    // Until nothing more turns up, or a step can't be cancelled.
    for (;;) {
      const n = first.length;
      const has = new Set([...base, ...first.map(idOf)]);
      const keeps = costs.keeps.filter((k) => !has.has(idOf(k)));
      const tooMany = n > MOST_STEPS;
      if ((++rounds > ROUNDS_ASKED && n) || (tooMany && !walk)) {
        if (walk) throw noListError(doc, asIs, keeps, NO_STEPS);
        return { first, keeps, below: asIs, goods };
      }
      const add = async (more: LaterDocument[]) => {
        const all = new Map(first.map((d) => [idOf(d), d]));
        for (const d of more) if (!all.has(idOf(d))) all.set(idOf(d), d);
        if (all.size > first.length)
          first = await latestFirst(fyo, [...all.values()]);
      };
      // Of too many, only `doc` itself is asked: something that stays can be
      // in its way however many are cancelled.
      const steps = await stepsThatFail(
        fyo,
        tooMany ? [] : first,
        base,
        stay,
        kept,
        known
      );
      if (steps.fail.size) {
        for (const [id, why] of steps.fail) stay.set(id, why);
        break;
      }
      await add(steps.more);
      const below =
        n || kept.size
          ? await cancelWorthBelow(doc, has, kept, known.readStored)
          : asIs;
      if (below?.final) throw new ValidationError(below.final);
      await add(below?.cancelFirst ?? []);
      if (first.length > n) continue;
      const e = await tooFewLeft(doc, has);
      if (e) {
        await add(await shortOnes(fyo, e, kept));
        if (first.length === n) throw tooFewError(doc, e, n > 0, keeps);
        goods = true;
        continue;
      }
      if (tooMany) throw noListError(doc, asIs, keeps, TOO_MANY_STEPS);
      if (n) await add((await costsOf(doc, has, stay, known)).cancelFirst);
      if (first.length > n) continue;
      const needs = walk && n ? await walkSteps(doc, first, known) : null;
      if (needs) {
        await add(needs);
        if (first.length === n) throw noListError(doc, asIs, keeps, NO_STEPS);
        continue;
      }
      return { first, keeps, below: asIs, goods };
    }
  }
}

/** The draft returns of `doc`: while there is one, it can't be cancelled. */
async function draftReturns(doc: Doc): Promise<string[]> {
  if (doc.schemaName === ModelNameEnum.StockMovement) return [];
  const drafts = await rowsAmong<{ name: string }>(
    doc.fyo,
    doc.schemaName,
    ['name'],
    'returnAgainst',
    [String(doc.name)],
    { submitted: false, cancelled: false }
  );
  return drafts.map((d) => d.name);
}

/**
 * Refuses a cancel of `doc` that would leave too few goods for what followed
 * (issue 194), goods worth less than nothing (issue 208), or later documents
 * with a cost that counted it while they can be cancelled and made again
 * (issue 281). Else gives those that keep their cost. Reads only: the cancel
 * runs it, and a request asks it before anyone decides.
 *
 * It names documents to cancel first only when that makes this cancel
 * possible (`search`).
 */
export async function assertCancelCosts(doc: Doc): Promise<KeepsCost[]> {
  const {
    first: cancelFirst,
    keeps,
    below,
    goods,
  } = await search(doc, new Set(), true);
  if (!cancelFirst.length) return keeps;
  const drafts = await draftReturns(doc);
  const draftFirst = drafts.length
    ? [
        `Before anything else, delete its draft return ${list(
          drafts
        )}: this can't be cancelled while there is one.`,
      ]
    : [];
  if (below) {
    const all = cancelFirst.map(labelOf);
    throw new LaterDocumentsError(
      'STOCK_WORTH_BELOW_ZERO',
      [
        below.what,
        ...draftFirst,
        `The goods went out later at a cost that counted on it. First cancel ${list(
          all
        )}${
          all.length > 1 ? ', in that order' : ''
        }. Then cancel this one, and post ${
          all.length > 1 ? 'those again, the earliest first' : 'that one again'
        }${fromTheirInvoices(
          all,
          await invoicesBehind(doc.fyo, cancelFirst)
        )}.`,
      ].join(' '),
      cancelFirst,
      keeps
    );
  }
  const { fyo } = doc;
  const n = cancelFirst.length;
  const label = `${doc.schemaName} ${String(doc.name)}`;
  const all = cancelFirst.map(labelOf);
  const costs = cancelFirst.map(
    (d) => `${labelOf(d)} (${d.date}, ${fyo.format(d.cost, 'Currency')})`
  );
  const cameIn =
    doc.schemaName === ModelNameEnum.PurchaseReceipt ||
    doc.movementType === 'MaterialReceipt';
  const invoices = fromTheirInvoices(
    all,
    await invoicesBehind(fyo, cancelFirst)
  );
  throw new LaterDocumentsError(
    'GOODS_USED_LATER',
    [
      `Cancelling ${label} would leave ${
        n > 1 ? `${n} later documents` : 'a later document'
      } ${
        goods ? 'short of goods, or ' : ''
      }with a cost that counted it. Nothing was cancelled.`,
      ...draftFirst,
      n > 1
        ? `First cancel these, in this order: ${list(costs)}.`
        : `First cancel ${costs[0]}.`,
      `Then cancel this one. ${
        cameIn ? 'If the goods did come' : 'If it did happen'
      }, make it again as it should be.`,
      n > 1
        ? `Then make the others again, the earliest first, each with its own date${invoices}.`
        : `Then make ${all[0]} again with its own date${invoices}.`,
      ...(n > 5
        ? [
            'If that is too many to do again, ask your accountant first about taking the stock out and bringing it back at the right price instead.',
          ]
        : []),
      ...(keeps.length
        ? [
            `${keeps.length} more ${
              keeps.length > 1 ? 'keep their cost' : 'keeps its cost'
            } in any case: ${list(keeps.map(whyItKeeps))}.`,
          ]
        : []),
    ].join(' '),
    cancelFirst,
    keeps
  );
}

/** A posted outflow that took goods of a document cancelled since. */
export interface CostOfCancelled {
  referenceType: string;
  referenceName: string;
  date: string;
  item: string;
  location: string;
  quantity: number;
  cost: Money;
  /** The cancelled documents, "<schema> <name>". */
  cancelled: string[];
}

/**
 * Posted documents up to `asOf` whose record says they took goods of a
 * document that is cancelled now, for the stock check: while goods of the item
 * or a value are left then. With goods the difference goes with the last of
 * them; a value with no goods stays until more come in. Some are missed: an
 * average counted goods its record doesn't name, and a customer's return puts
 * its goods back under the receipt's name.
 */
export async function costsOfCancelled(
  fyo: Fyo,
  asOf: string
): Promise<CostOfCancelled[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: [
      'item',
      'location',
      'date',
      'quantity',
      'value',
      'lots',
      'referenceType',
      'referenceName',
    ],
    orderBy: ['date', 'created'],
    order: 'asc',
  })) as Record<string, unknown>[];
  const left = new Map<string, number>();
  const taken: { r: Record<string, unknown>; sources: string[] }[] = [];
  const asked = new Map<string, Set<string>>();
  for (const r of rows) {
    if ((storedCalendarDate(r.date as string) ?? '') > asOf) continue;
    const item = String(r.item);
    left.set(item, (left.get(item) ?? 0) + Number(r.quantity));
    if (Number(r.quantity) >= 0) continue;
    const sources = (parseLots(r.lots) ?? []).map((l) => l.source);
    if (!sources.length) continue;
    taken.push({ r, sources });
    for (const s of sources) {
      const [type, name] = partsOf(s);
      asked.set(type, (asked.get(type) ?? new Set()).add(name));
    }
  }
  const gone = new Set<string>();
  for (const [type, names] of asked) {
    if (!STOCK.includes(type)) continue;
    for (const { name } of await rowsAmong<{ name: string }>(
      fyo,
      type,
      ['name'],
      'name',
      [...names],
      { cancelled: true }
    ))
      gone.add(sourceOf(type, name));
  }
  const found = taken.flatMap(({ r, sources }) => {
    const from = sources.filter((s) => gone.has(s));
    return from.length ? [{ r, from }] : [];
  });
  const none = (item: string) => isNothing(left.get(item) ?? 0, 0);
  const soldOut = new Set(found.map(({ r }) => String(r.item)).filter(none));
  const worth = await worthWithNoGoods(fyo, asOf, [...soldOut]);
  const out = new Map<string, CostOfCancelled>();
  for (const { r, from } of found) {
    if (none(String(r.item)) && !worth.has(String(r.item))) continue;
    const { referenceType, referenceName, item, location } = r as Record<
      string,
      string
    >;
    const key = [referenceType, referenceName, item, location].join('\u0000');
    const one = out.get(key) ?? {
      referenceType,
      referenceName,
      date: storedCalendarDate(r.date as string) ?? '',
      item,
      location,
      quantity: 0,
      cost: fyo.pesa(0),
      cancelled: [],
    };
    one.quantity -= Number(r.quantity);
    one.cost = one.cost.sub(fyo.pesa(r.value as string));
    for (const s of from) {
      const said = partsOf(s).join(' ');
      if (!one.cancelled.includes(said)) one.cancelled.push(said);
    }
    out.set(key, one);
  }
  return [...out.values()];
}

/** Those of `items`, sold out on `asOf`, with a value left all the same. */
async function worthWithNoGoods(
  fyo: Fyo,
  asOf: string,
  items: string[]
): Promise<Set<string>> {
  if (!items.length) return new Set();
  const left = new Map<string, { item: string; value: Money }>();
  for (const e of await valuedEntries(fyo, asOf, items))
    left.set(keyOf(e.item, e.location, e.batch), {
      item: e.item,
      value: e.balanceValue,
    });
  return new Set(
    [...left.values()].filter((l) => !l.value.isZero()).map((l) => l.item)
  );
}

/** The later documents whose cost counted `asked`, which brought in `items`. */
async function usedLater(
  fyo: Fyo,
  asked: string,
  items: Set<string>,
  without?: Set<string>,
  known?: Known
): Promise<Walked> {
  if (!items.size) return { used: [], returnOf: new Map() };
  // Again with a manufacture's products, when there are any.
  for (;;) {
    const found = await walk(fyo, asked, items, without, known);
    const reached = await itemsOf(fyo, found.used);
    const more = [...reached].filter((i) => !items.has(i));
    if (!more.length) return found;
    items = new Set([...items, ...more]);
  }
}

/** The items of the stock movements among `used`. */
async function itemsOf(fyo: Fyo, used: Used[]): Promise<Set<string>> {
  const names = used
    .filter((u) => u.referenceType === ModelNameEnum.StockMovement)
    .map((u) => u.referenceName);
  if (!names.length) return new Set();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item'],
    filters: {
      referenceType: ModelNameEnum.StockMovement,
      referenceName: ['in', names],
    },
  })) as { item: string }[];
  return new Set(rows.map((r) => r.item));
}

/** Each customer's return among `rows`, with the shipment it returns. */
async function returnsAmong(
  fyo: Fyo,
  rows: Record<string, unknown>[]
): Promise<Map<string, string>> {
  const names = new Set<string>();
  for (const r of rows)
    if (r.referenceType === ModelNameEnum.Shipment && Number(r.quantity) > 0)
      names.add(String(r.referenceName));
  if (!names.size) return new Map();
  const returns = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name', 'returnAgainst'],
    filters: { name: ['in', [...names]] },
  })) as { name: string; returnAgainst?: string | null }[];
  return new Map(
    returns
      .filter((r) => r.returnAgainst)
      .map((r) => [
        sourceOf(ModelNameEnum.Shipment, r.name),
        sourceOf(ModelNameEnum.Shipment, String(r.returnAgainst)),
      ])
  );
}

/** The stock ledger of `items`, as if `without` (`sourceOf`) were cancelled. */
async function entriesOf(
  fyo: Fyo,
  items: Set<string>,
  without?: Set<string>,
  known?: Known
) {
  const rows = await (known?.readRows ?? rawEntries)(fyo, [...items]);
  if (!without?.size) return rows;
  return rows.filter(
    (r) =>
      !without.has(sourceOf(String(r.referenceType), String(r.referenceName)))
  );
}

async function walk(
  fyo: Fyo,
  asked: string,
  items: Set<string>,
  cancelled?: Set<string>,
  known?: Known
): Promise<Walked> {
  const v = new Valuer(fyo);
  const average = v.method === ValuationMethod.MovingAverage;
  const minor = fyo.pesa(1).div(String(10 ** v.decimals));
  const rows = await entriesOf(fyo, items, cancelled, known);
  const returns = await returnsAmong(fyo, rows);
  const returnOf = new Map<string, string>();
  /** The document asked about, and those that carry its costs. */
  const carriers = new Set([asked]);
  /** Where each document put goods, and its first row there. */
  const placed = new Map<string, Set<string>>();
  const arrived = new Map<string, Record<string, unknown>>();
  /** Per place, the carriers with something of theirs still there. */
  const there = new Map<string, Set<string>>();
  /** Places under first in, first out that go by the average's rule. */
  const mixed = new Set<string>();
  const used = new Map<string, Used>();

  const touch = (key: string, id: string) =>
    there.set(key, (there.get(key) ?? new Set()).add(id));
  const carry = (id: string) => {
    if (carriers.has(id)) return;
    carriers.add(id);
    for (const key of placed.get(id) ?? []) touch(key, id);
  };

  for (const r of rows) {
    const id = sourceOf(String(r.referenceType), String(r.referenceName));
    const took: Took[] = [];
    const s = v.state(
      keyOf(String(r.item), String(r.location), (r.batch as string) || '')
    );
    const waited = s.waiting;
    const { item, location, batch, quantity, key, value, lot, lots } =
      replayRow(v, r, took);
    if (quantity > 0) {
      placed.set(id, (placed.get(id) ?? new Set()).add(key));
      if (!arrived.has(id)) arrived.set(id, r);
      const shipment = returns.get(id);
      if (shipment && used.has(shipment)) {
        returnOf.set(id, shipment);
        carry(id);
      }
      if (carriers.has(id)) {
        touch(key, id);
        // Too few units to make a lot (valuation.ts, `settle`): its value
        // waits for the next goods.
        if (s.waiting.gt(waited)) mixed.add(key);
      }
    } else if (quantity < 0 && id !== asked) {
      // Posted before it, so its cost didn't count it.
      const unknown = (c: string) => postedBefore(r, arrived.get(c) ?? {});
      const theirs = took.filter((x) => x.placedBy && carriers.has(x.placedBy));
      const counted = theirs.filter((x) => !unknown(x.placedBy!));
      const byAverage = average || mixed.has(key);
      const through = new Set<string>();
      if (!average) {
        const recorded = (source?: string) =>
          !lots?.length || lots.some((l) => l.source === source);
        for (const x of counted)
          if (lot || recorded(x.source)) through.add(x.placedBy!);
        // On its record, though no longer there for the replay to take.
        for (const l of lots ?? []) {
          const got = took
            .filter((x) => x.source === l.source)
            .filter((x) => counted.includes(x) || !theirs.includes(x))
            .reduce((a, x) => a + x.quantity, 0);
          if (carriers.has(l.source) && isShort(l.quantity, got))
            through.add(l.source);
        }
      }
      // A return of it to the supplier: that has to go first in any case.
      if (lot && sourceOf(ModelNameEnum.PurchaseReceipt, lot) === asked)
        through.add(asked);
      if (byAverage && !lot)
        for (const c of there.get(key) ?? []) if (!unknown(c)) through.add(c);
      if (through.size) {
        const one = used.get(id) ?? {
          referenceType: String(r.referenceType),
          referenceName: String(r.referenceName),
          date: String(r.calendarDate),
          lines: [],
          cost: fyo.pesa(0),
          through: [],
          id,
        };
        addLine(one, { item, location, batch, quantity }, value.neg());
        one.through = [...new Set([...one.through, ...through])];
        used.set(id, one);
        carry(id);
      }
      // Its cost isn't what the goods it took were worth: the difference went
      // to the others there.
      const worth = took.reduce((a, x) => a.add(x.value), fyo.pesa(0));
      if (theirs.length && !worth.add(value).abs().lt(minor)) mixed.add(key);
    }
    // What was below 0 was made up for by the others there.
    if (s.wasBelow && there.has(key)) mixed.add(key);
    s.wasBelow = false;
    if (
      there.has(key) &&
      isNothing(Math.abs(s.quantity.exact), 0) &&
      Math.abs(s.gap.exact) < SHORT &&
      s.waiting.abs().lt(minor)
    ) {
      there.delete(key);
      mixed.delete(key);
    }
  }
  return { used: [...used.values()], returnOf };
}

/** Worked out without rounding: two of these differ by what they were told. */
class Exact extends Valuer {
  override round(v: Money) {
    return v;
  }
}

/**
 * The later outflows of `items` that would have cost something else if
 * `asked` hadn't taken goods out there: the ledger replayed with it and
 * without it, each outflow costed again in both. Not one posted before it.
 */
async function outflowsWithout(
  fyo: Fyo,
  asked: string,
  items: Set<string>,
  cancelled?: Set<string>,
  known?: Known
): Promise<Used[]> {
  if (!items.size) return [];
  const rows = await entriesOf(fyo, items, cancelled, known);
  const stored = new Valuer(fyo);
  const withIt = new Exact(fyo);
  const without = new Exact(fyo);
  const minor = fyo.pesa(1).div(String(10 ** stored.decimals));
  const places = new Set<string>();
  let own: Record<string, unknown> = {};
  const used = new Map<string, Used>();
  for (const r of rows) {
    const id = sourceOf(String(r.referenceType), String(r.referenceName));
    const { item, location, batch, quantity, key, value, lot, lots } =
      replayRow(stored, r);
    const opts: { source: string; lot?: string; lots?: LotPart[] } = {
      source: id,
      lot: lot ? sourceOf(ModelNameEnum.PurchaseReceipt, lot) : undefined,
    };
    if (id === asked && quantity < 0) {
      places.add(key);
      own = r;
    }
    if (quantity >= 0 || lot) {
      // What came in keeps its value; so does what goes back to a supplier.
      withIt.apply(key, quantity, value, { ...opts, lots });
      if (id !== asked) without.apply(key, quantity, value, { ...opts, lots });
      continue;
    }
    const [was, is] = [withIt, without].map((v) => {
      const cost = v.cost(key, -quantity);
      if (v === withIt || id !== asked)
        v.apply(key, quantity, cost.neg(), { ...opts, costing: true });
      return cost;
    });
    if (id === asked || !places.has(key) || postedBefore(r, own)) continue;
    if (was.sub(is).abs().lt(minor)) continue;
    const one = used.get(id) ?? {
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      date: String(r.calendarDate),
      lines: [],
      cost: fyo.pesa(0),
      through: [],
      id,
    };
    addLine(one, { item, location, batch, quantity }, value.neg());
    used.set(id, one);
  }
  return [...used.values()];
}
