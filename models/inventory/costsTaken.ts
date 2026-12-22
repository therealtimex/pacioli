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
import { isNothing, isShort, SHORT, Total } from './quantities';
import {
  ACCOUNTANT,
  addLine,
  firstBelowZero,
  fromTheirInvoices,
  invoicesBehind,
  labelOf,
  laterDocuments,
  LaterDocument,
  LaterDocumentsError,
  list,
  rowsAmong,
  Stays,
  StockDocument,
  StoredEntry,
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
  decimalsOf,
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
  /** What its goods went into stays. */
  | { why: 'USED_BY'; by: string }
  /** What its goods came through stays. */
  | { why: 'CAME_THROUGH'; by: string }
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

/** What cancelling `doc`, posted, does to later documents' costs. Reads only. */
export async function costsOfCancel(
  doc: Doc,
  of: {
    /** As if these (`sourceOf`) were cancelled already. */
    without?: Set<string>;
    /** Found to stay when their own cancel was asked (`stepsThatFail`). */
    stay?: Map<string, KeepsWhy>;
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
    of.without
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
  for (const u of [...used].reverse())
    if (why.has(u.id))
      for (const p of behind(u))
        if (p !== asked && !why.has(p))
          why.set(p, { why: 'USED_BY', by: labelOf(u) });
  for (const u of used)
    if (!why.has(u.id) && behind(u).every((p) => why.has(p)))
      why.set(u.id, { why: 'CAME_THROUGH', by: label(behind(u)[0]) });

  const said = ({ id, ...u }: Used): LaterDocument => ({
    ...u,
    through: u.through.filter((p) => p !== asked && p !== id).map(label),
  });
  const known = new Set(used.map((u) => u.id));
  const out = (
    await outflowsWithout(fyo, asked, itemsWith(-1), of.without)
  ).filter((u) => !known.has(u.id));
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

/** Why `k` keeps its cost, in words. */
export function whyItKeeps(k: KeepsCost): string {
  switch (k.why) {
    case 'USED_BY':
      return `goods of ${labelOf(k)} went on into ${k.by}, which stays`;
    case 'CAME_THROUGH':
      return `the goods of ${labelOf(k)} came through ${k.by}, which stays`;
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

/**
 * Whether it is proved that no cancel of other documents makes the cancel of
 * `doc` possible, which is refused as things are. Everything that came in is
 * left, and of what went out only what is invoiced, sold at a till or in a
 * closed period: whatever else is cancelled, there is never more than that.
 * If goods or value are short even so, they always are. (Goods that came back
 * prove nothing: the return can be cancelled, or its draft deleted.)
 */
async function neverCancelled(doc: Doc): Promise<boolean> {
  const { fyo } = doc;
  const me = `${doc.schemaName} ${String(doc.name)}`;
  const date = storedCalendarDate(doc.date as Date | string) ?? '';
  const items = new Set(
    (
      await rowsAmong<{ item: string; referenceType: string }>(
        fyo,
        ModelNameEnum.StockLedgerEntry,
        ['item', 'referenceType'],
        'referenceName',
        [String(doc.name)]
      )
    )
      .filter((r) => r.referenceType === doc.schemaName)
      .map((r) => r.item)
  );
  const all = await storedEntries(fyo, [...items]);
  const { lockDate } = await getPeriodLock(fyo);
  const stays = await whyTheyStay(
    fyo,
    all.filter((e) => e.quantity < 0 && labelOf(e) !== me),
    lockDate
  );
  const left = all.filter((e) => {
    const why = stays.get(labelOf(e))?.why;
    return e.quantity > 0 || labelOf(e) === me || (!!why && why !== 'RETURNED');
  });
  const { schemaName, name } = doc;
  if (firstBelowZero(fyo, { schemaName, name }, left, date, decimalsOf(fyo)))
    return true;
  const key = (e: StoredEntry) => [e.item, e.location, e.batch].join('\u0000');
  /** What it brought in, in all, and what is there without it. */
  const own = new Map<string, Total>();
  for (const e of left.filter((r) => labelOf(r) === me))
    own.set(key(e), (own.get(key(e)) ?? new Total()).add(e.quantity));
  for (const [k, brought] of own) {
    if (!isShort(0, -brought.value)) continue;
    const balance = new Total();
    const others = left.filter((e) => key(e) === k && labelOf(e) !== me);
    for (const [i, e] of others.entries()) {
      balance.add(e.quantity);
      // At the end of a day: within one, the order isn't known.
      if (e.date < date || others[i + 1]?.date === e.date) continue;
      if (isShort(0, balance.value)) return true;
    }
  }
  return false;
}

/** What to do where no steps are named: `leave` only where that is proved. */
const noSteps = async (doc: Doc, leave: string): Promise<string> =>
  (await neverCancelled(doc))
    ? leave
    : 'Pacioli found no steps that make this cancel work. Ask your accountant before you cancel or change anything.';

/** The refusal for too few goods, where no steps are named. */
async function tooFewError(
  doc: Doc,
  e: ValidationError,
  first: Set<string>,
  keeps: KeepsCost[]
): Promise<TooFewLeftError> {
  const stay = keeps.filter(
    (k) => k.why !== 'GOODS_WENT_OUT' && !first.has(idOf(k))
  );
  // The stock manager's own words say what to do where nothing of issue 281
  // comes into it, and where the stock was below 0 before.
  if (!(e instanceof TooFewGoodsError) || !(first.size || stay.length))
    return new TooFewLeftError(e.message, stay);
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
            `${stay.length > 1 ? 'These stay' : 'This stays'}: ${list(
              stay.map(whyItKeeps)
            )}.`,
          ]
        : []),
      ...(first.size
        ? [
            'Cancelling the other documents whose cost counted it would not change that.',
          ]
        : []),
      await noSteps(
        doc,
        'Leave this document as it is, and ask your accountant.'
      ),
    ].join(' '),
    stay
  );
}

/**
 * The most steps whose own cancel is asked in advance: only of those that
 * brought goods in somewhere, as the others' can't fail for their goods.
 */
export const STEPS_ASKED = 30;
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
  /** Set when not all could be asked in advance: in words. */
  more?: string;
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

/** Who leaves too few goods once `step` is cancelled, by its refusal `e`. */
async function whoNeeds(
  fyo: Fyo,
  step: LaterDocument,
  e: unknown,
  without: Set<string>
): Promise<string> {
  const of = e instanceof TooFewGoodsError ? e : undefined;
  if (of?.later) return labelOf({ ...of.later, date: of.date });
  const items = new Set(of ? [of.item] : step.lines.map((l) => l.item));
  // On the step's own day the refusal names nobody: the last to take some.
  const last = (await entriesOf(fyo, items, without))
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
  return labelOf(last ?? step);
}

/**
 * Asks each of the steps `first` what a cancel of `doc` is asked, with those
 * before it cancelled: `more` are later documents it needs cancelled as well;
 * those in `fail` can't be cancelled, and why. `counted`: found by their costs;
 * who counted those is on the list with them, so that isn't asked again (it
 * reads the whole ledger).
 */
async function stepsThatFail(
  fyo: Fyo,
  first: LaterDocument[],
  counted: LaterDocument[],
  stay: Map<string, KeepsWhy>,
  kept: Map<string, string>
) {
  const more: LaterDocument[] = [];
  const fail = new Map<string, KeepsWhy>();
  const all = await broughtIn(fyo, first);
  for (const d of all.slice(0, STEPS_ASKED)) {
    const at = first.indexOf(d);
    const without = new Set(first.slice(0, at).map(idOf));
    const step = await fyo.doc.getDoc(d.referenceType, d.referenceName);
    const below = await cancelWorthBelow(step, without, kept);
    if (below?.final) {
      fail.set(idOf(d), { why: 'USED_BY', by: below.by ?? labelOf(d) });
      continue;
    }
    more.push(...(below?.cancelFirst ?? []));
    if (!counted.some((c) => idOf(c) === idOf(d)))
      more.push(...(await costsOfCancel(step, { without, stay })).cancelFirst);
    // Its goods only once what it needs is on the list: on one day the
    // refusal names nobody. The next round asks it again.
    const had = new Set(first.map(idOf));
    if (more.some((m) => !had.has(idOf(m)))) continue;
    const e = await tooFewLeft(step, without);
    if (!e) continue;
    const short = (await shortOnes(fyo, e, kept)).filter(
      (s) => !had.has(idOf(s))
    );
    if (short.length) more.push(...short);
    else
      fail.set(idOf(d), {
        why: 'USED_BY',
        by: await whoNeeds(fyo, d, e, without),
      });
  }
  return { more, fail, unasked: all.length > STEPS_ASKED };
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
 * would be for nothing.
 */
async function stepsBefore(doc: Doc): Promise<Steps> {
  const { fyo } = doc;
  const stay = new Map<string, KeepsWhy>();
  const asIs = await cancelWorthBelow(doc);
  let goods = false;
  let rounds = 0;
  for (;;) {
    const costs = await costsOfCancel(doc, { stay });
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
      const has = new Set(first.map(idOf));
      const keeps = costs.keeps.filter((k) => !has.has(idOf(k)));
      if (++rounds > ROUNDS_ASKED && first.length) {
        const more =
          'More may follow: not everything could be looked at in advance.';
        return { first, keeps, below: asIs, goods, more };
      }
      const add = async (more: LaterDocument[]) => {
        const all = new Map(first.map((d) => [idOf(d), d]));
        for (const d of more) if (!all.has(idOf(d))) all.set(idOf(d), d);
        if (all.size > first.length)
          first = await latestFirst(fyo, [...all.values()]);
      };
      const steps = await stepsThatFail(
        fyo,
        first,
        costs.cancelFirst,
        stay,
        kept
      );
      if (steps.fail.size) {
        for (const [id, why] of steps.fail) stay.set(id, why);
        break;
      }
      await add(steps.more);
      const below =
        has.size || kept.size ? await cancelWorthBelow(doc, has, kept) : asIs;
      if (below?.final)
        throw new ValidationError(
          `${below.final} ${await noSteps(
            doc,
            `Leave this document as it is, and ${ACCOUNTANT}`
          )}`
        );
      await add(below?.cancelFirst ?? []);
      if (first.length > has.size) continue;
      const e = await tooFewLeft(doc, has);
      if (e) {
        // With no steps, and nothing that stays, the stock manager's words
        // name who would be short.
        const ask =
          has.size > 0 || costs.keeps.some((k) => k.why !== 'GOODS_WENT_OUT');
        await add(ask ? await shortOnes(fyo, e, kept) : []);
        if (first.length === has.size)
          throw await tooFewError(doc, e, has, costs.keeps);
        goods = true;
        continue;
      }
      if (first.length)
        await add(
          (
            await costsOfCancel(doc, { without: has, stay })
          ).cancelFirst
        );
      if (first.length > has.size) continue;
      const more = steps.unasked
        ? `Only the first ${STEPS_ASKED} that brought goods in were looked at in advance: another may ask for more to be cancelled when it is its turn.`
        : undefined;
      return { first, keeps, below: asIs, goods, more };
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
 * possible (`stepsBefore`).
 */
export async function assertCancelCosts(doc: Doc): Promise<KeepsCost[]> {
  const {
    first: cancelFirst,
    keeps,
    below,
    goods,
    more,
  } = await stepsBefore(doc);
  if (!cancelFirst.length) return keeps;
  const mayFollow = more ? [more] : [];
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
        ...mayFollow,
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
            'If that is too many to do again, leave this document as it is, and ask your accountant about taking the stock out and bringing it back at the right price.',
          ]
        : []),
      ...mayFollow,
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
  without?: Set<string>
): Promise<Walked> {
  if (!items.size) return { used: [], returnOf: new Map() };
  // Again with a manufacture's products, when there are any.
  for (;;) {
    const found = await walk(fyo, asked, items, without);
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
async function entriesOf(fyo: Fyo, items: Set<string>, without?: Set<string>) {
  const rows = await rawEntries(fyo, [...items]);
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
  cancelled?: Set<string>
): Promise<Walked> {
  const v = new Valuer(fyo);
  const average = v.method === ValuationMethod.MovingAverage;
  const minor = fyo.pesa(1).div(String(10 ** v.decimals));
  const rows = await entriesOf(fyo, items, cancelled);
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
  cancelled?: Set<string>
): Promise<Used[]> {
  if (!items.size) return [];
  const rows = await entriesOf(fyo, items, cancelled);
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
