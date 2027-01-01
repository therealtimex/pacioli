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
 * **A bill that changed the cost of its goods** (by VAT that can't be
 * deducted, issue 287, or by a discount, issue 221), and a debit note against
 * one: it brought in no goods, but what it did to the value of those in stock
 * went out with later ones. They are the later outflows that would have cost
 * something else without it, and the customers' returns that came back with
 * it; from there on it is as for goods that came in.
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
import { householdAmountWords } from 'regional/vnHouseholdTax';
import { getCurrencyMinorUnit } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { discountGoes, losesDiscount, withLostDiscount } from './billDiscount';
import { canGoNow } from './cancelOrder';
import { onMadeGoods, takenSince } from './madeStays';
import { postedOn } from './noteSwaps';
import { isNothing, isShort, quantityText, SHORT } from './quantities';
import type { DocumentRef } from './standsFirst';
import { creditFirst } from './creditFirst';
import { BillStaysError, NoStepsError } from './standsFirst';
import { swapsThatStay } from './swapStays';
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
  WorthLeftError,
} from './stockWorth';
import { postedAt } from './receiptBilling';
import { enteredAt, postedBefore } from './stockOrder';
import { returnsWithPartOf } from './returnedGoods';
import type { StockTransfer } from './StockTransfer';
import type { Transfer } from './Transfer';
import { MovementTypeEnum, ValuationMethod } from './types';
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
import {
  CORRECTION,
  VatReader,
  vatReaders,
  vatReadersMemo,
} from './vatReaders';

/** Why a later document keeps its cost. */
export type KeepsWhy =
  | Stays
  /**
   * Its goods went into, or came through, one that keeps its cost too. `by`:
   * that one, only when it was asked and can't be cancelled (`whyTheyStay`):
   * nothing else is ever said to stay.
   */
  | { why: 'USED_BY' | 'CAME_THROUGH'; by?: string }
  /** Issue 287: a bill's VAT or discount was put where it says the goods went. */
  | {
      why: 'BILL_STANDS';
      by: string;
      bill: DocumentRef;
      puts: string;
      because: string;
    }
  /** The cancelled document took goods out: nothing has to be done again. */
  | ({ why: 'GOODS_WENT_OUT' } & CostWithout);

/** What a later cost would have been without the cancelled document. */
export interface CostWithout {
  /**
   * `cost` without it: `cost` itself where the difference is less than the
   * smallest amount for each unit, as rounding does as much. Null: that can't
   * be told from the stock ledger.
   */
  right: Money | null;
  /** Where its goods went; moved or made into others, they are in stock. */
  went: 'SOLD' | 'USED' | 'MOVED' | 'MADE' | 'SENT_BACK';
  /**
   * What all of them are off by is what the books are off by: every one is
   * known, and no goods came back or went on with such a cost. One that isn't
   * named is then right to the smallest amount: only new goods and other
   * outflows followed, which the replay costs as they were costed.
   */
  isWhole: boolean;
}

export type KeepsCost = LaterDocument & KeepsWhy;

export interface CancelCosts {
  /** To cancel before `doc`, the latest first. */
  cancelFirst: LaterDocument[];
  /** Those that keep their cost, in the order of the stock ledger. */
  keeps: KeepsCost[];
}

/** Issues 221, 287: its stock entries, if any, only change a value. */
const isBill = (doc: Doc) => doc.schemaName === ModelNameEnum.PurchaseInvoice;

type Used = LaterDocument & { id: string };
type UsedWithout = Used & CostWithout;

interface Walked {
  /** In the order of the stock ledger; `through`: ids, `doc`'s among them. */
  used: Used[];
  /** Each customer's return that carried it on, with its shipment. */
  returnOf: Map<string, string>;
}

const refOf = (d: StockDocument): DocumentRef => ({
  schemaName: d.referenceType,
  name: d.referenceName,
});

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
  /** Issue 287: what the bills read. */
  bills = vatReadersMemo();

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

/**
 * Issue 491: the goods whose value its entries change without moving any. Of
 * a goods return: what was made from the goods it sends back.
 */
function onlyValued(
  rows: { item: string; quantity: number | string }[]
): Set<string> {
  const moved = new Set(
    rows.filter((r) => Number(r.quantity)).map((r) => r.item)
  );
  return new Set(rows.map((r) => r.item).filter((i) => !moved.has(i)));
}

const isGoodsReturn = (doc: Doc) =>
  doc.schemaName === ModelNameEnum.PurchaseReceipt && !!doc.returnAgainst;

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
    /** Issue 491: what took goods made is only named, as no steps are known. */
    namesMade?: boolean;
    known?: Known;
  } = {}
): Promise<CancelCosts> {
  const none: CancelCosts = { cancelFirst: [], keeps: [] };
  if ((!STOCK.includes(doc.schemaName) && !isBill(doc)) || !doc.name)
    return none;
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
  const bill = isBill(doc);
  // Issue 312: a bill can have put all of it on goods that were sold.
  const took = bill ? await returnsWithPartOf(fyo, doc.name) : [];
  const made = isGoodsReturn(doc) ? onlyValued(own) : new Set<string>();
  const items = bill
    ? new Set([...own, ...took].map((r) => r.item))
    : isGoodsReturn(doc)
    ? of.namesMade
      ? new Set<string>()
      : made
    : itemsWith(1);
  const { used, returnOf } = await usedLater(
    fyo,
    asked,
    items,
    of.without,
    bill || items === made
      ? new Set([
          ...(await countedBill(fyo, asked, items, of.without, of.known)),
          ...took
            .filter((t) => !of.without?.has(t.id))
            .map((t) => atPlace(t.id, t.key)),
        ])
      : undefined,
    of.known
  );
  const { lockDate } = await getPeriodLock(fyo);
  const why = new Map<string, KeepsWhy>();
  const stays = await whyTheyStay(fyo, used, lockDate, of.without);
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

  const said = <T extends Used>({ id, ...u }: T) => ({
    ...u,
    through: u.through.filter((p) => p !== asked && p !== id).map(label),
  });
  const without: UsedWithout[] = [];
  if (!of.counted)
    for (const its of [itemsWith(-1), made])
      without.push(
        ...(await outflowsWithout(fyo, asked, its, of.without, of.known))
      );
  // Of goods made, one that stays is named with what it would have cost.
  const known = new Set(
    used.filter((u) => !made.size || !why.has(u.id)).map((u) => u.id)
  );
  const out = inOne(without.filter((u) => !known.has(u.id)));
  const isOut = new Set(out.map((u) => u.id));
  return {
    cancelFirst: used
      .filter((u) => !why.has(u.id))
      .reverse()
      .map(said),
    keeps: [
      ...used.flatMap((u) => {
        const w = isOut.has(u.id) ? undefined : why.get(u.id);
        return w ? [{ ...said(u), ...w }] : [];
      }),
      ...out.map((u) => ({ ...said(u), why: 'GOODS_WENT_OUT' as const })),
    ],
  };
}

/** One for each document: it can have taken goods sent back and goods made. */
function inOne(all: UsedWithout[]): UsedWithout[] {
  const out = new Map<string, UsedWithout>();
  for (const u of all) {
    const was = out.get(u.id);
    out.set(
      u.id,
      was
        ? {
            ...was,
            lines: [...was.lines, ...u.lines],
            cost: was.cost.add(u.cost),
            right: was.right && u.right ? was.right.add(u.right) : null,
          }
        : u
    );
  }
  const isWhole = all.every((u) => u.isWhole);
  return [...out.values()].map((u) => ({ ...u, isWhole }));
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
    case 'BILL_STANDS':
      return `the ${k.puts} on ${k.by}, which stays, ${
        k.puts.includes(' and ') ? 'were' : 'was'
      } put where ${labelOf(k)} says the goods went (${k.because.replace(
        /\.$/,
        ''
      )})`;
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
  kept: Map<string, string>,
  without: Set<string>
): Promise<LaterDocument[]> {
  if (!(e instanceof TooFewGoodsError) || !e.allShort.length) return [];
  const { lockDate } = await getPeriodLock(fyo);
  const stays = await whyTheyStay(fyo, e.allShort, lockDate, without);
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
 * The refusal for too few goods, where no steps are named. `steps`: how many
 * later documents were found all the same. `kept`: why others stay, by
 * `labelOf`.
 */
function tooFewError(
  doc: Doc,
  e: ValidationError,
  steps: number,
  keeps: KeepsCost[],
  kept: Map<string, string>
): TooFewLeftError {
  const found = steps || undefined;
  const stay = keeps.filter((k) => k.why !== 'GOODS_WENT_OUT');
  // Where the stock was below 0 before, the stock manager says what to do.
  if (!(e instanceof TooFewGoodsError))
    return new TooFewLeftError(e.message, stay, found);
  // Its own words where nothing else stays: they name who would be short.
  if (!(steps || stay.length))
    return new TooFewLeftError(`${e.message} ${NO_STEPS}`, stay);
  const { short, item, location, date, later } = e;
  // Why the one that would be short stays, unless it is said below.
  const label = later && `${later.referenceType} ${later.referenceName}`;
  const why =
    label && !stay.some((k) => labelOf(k) === label) && kept.get(label);
  return new TooFewLeftError(
    [
      `Cancelling ${doc.schemaName} ${String(
        doc.name
      )} would leave ${short} too few of ${item} in ${location}${
        later
          ? ` for ${later.referenceType} ${later.referenceName} (${date})`
          : ` on ${date}`
      }. Nothing was cancelled.`,
      // Its name alone (`whyItKeeps`) would be no reason.
      ...(why && why !== label ? [`It can't be cancelled first: ${why}.`] : []),
      ...(stay.length
        ? [
            `${
              stay.length > 1 ? 'These keep their cost' : 'This keeps its cost'
            }: ${list(stay.map(whyItKeeps))}.`,
          ]
        : []),
      NO_STEPS,
    ].join(' '),
    stay,
    found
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
/** From six on. */
export const ANOTHER_WAY =
  'If that is too many to do again, ask your accountant first about taking the stock out and bringing it back at the right price instead.';
/** Only where a bill or a debit note is among them. */
export const BILLS_FILED =
  'Is one of the bills or debit notes named here on a VAT return, or another tax return, that is filed already? Then cancel nothing before the accountant has agreed.';
/** Before steps that cancel: whoever works from the top has begun by then. */
export const YEAR_FILED =
  'Is one of these documents dated in a year whose accounts or tax return are filed already? Then cancel nothing before the accountant has agreed.';
const beforeSteps = (bills: boolean, n: number) => [
  `Read all the steps before you cancel anything, and cancel only if all of them are wanted. ${YEAR_FILED}`,
  ...(bills ? [BILLS_FILED] : []),
  ...(n > 5 ? [ANOTHER_WAY] : []),
];
/** Those whose cost stays as it is, after the steps. */
export const keepWords = (keeps: KeepsCost[]) =>
  `${keeps.length} more ${
    keeps.length > 1 ? 'keep their cost' : 'keeps its cost'
  } in any case: ${list(keeps.map(whyItKeeps))}.`;

/** An amount in an English sentence. */
export function amountText(fyo: Fyo, m: Money): string {
  const currency = fyo.singles.SystemSettings?.currency || 'VND';
  if (currency === 'VND') return `${householdAmountWords(m.round(0)).en} đồng`;
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  return `${m.round(decimals)} ${currency}`;
}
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
  /** Some of `first` counted `doc`; else they are there for its bills. */
  counted: boolean;
  /** Issue 287: the bills among `first`, with what they read. */
  bills: VatReader[];
}

/**
 * `all`, the latest in the ledger first: goods go from one to the next. A
 * bill among them goes by when it was posted, whatever its date: after those
 * posted later, which can have counted it, and before those posted earlier,
 * which it can have read.
 */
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
  const bills = all.filter(isBillStep);
  if (!bills.length) return [...all].sort((a, b) => place(b) - place(a));
  const posted = await postedTimes(fyo, all);
  const time = (d: LaterDocument) => posted.get(idOf(d)) ?? '';
  /** How many of the bills were posted after it. */
  const under = new Map(
    all.map((d) => [d, bills.filter((b) => time(b) > time(d)).length])
  );
  return [...all].sort(
    (a, b) =>
      under.get(a)! - under.get(b)! ||
      Number(isBillStep(a)) - Number(isBillStep(b)) ||
      place(b) - place(a)
  );
}

const isBillStep = (d: Pick<StockDocument, 'referenceType'>) =>
  d.referenceType === ModelNameEnum.PurchaseInvoice;

/** When each of `all` was posted, by `sourceOf`. */
export async function postedTimes(
  fyo: Fyo,
  all: Pick<StockDocument, 'referenceType' | 'referenceName'>[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const names = (bills: boolean) =>
    all.filter((d) => isBillStep(d) === bills).map((d) => d.referenceName);
  for (const [name, time] of await postedAt(fyo, names(true)))
    out.set(sourceOf(ModelNameEnum.PurchaseInvoice, name), time);
  for (const r of await rowsAmong<{
    referenceType: string;
    referenceName: string;
    created: string;
  }>(
    fyo,
    ModelNameEnum.StockLedgerEntry,
    ['referenceType', 'referenceName', 'created'],
    'referenceName',
    names(false)
  )) {
    const id = sourceOf(r.referenceType, r.referenceName);
    const was = out.get(id);
    if (!was || r.created < was) out.set(id, r.created);
  }
  return out;
}

/** Of a goods return that was cancelled itself, after its steps. */
export const RETURN_AGAIN =
  'If the goods actually went back and no other record covers that return, re-enter the corrected goods return once, with the actual return date and quantities.';

export const RETURN_CHECK =
  "Before cancelling anything, if you'll need to record a corrected return of billed units, check that a debit note covers those units and that you can record the return against it. If you're unsure, cancel nothing and ask your accountant.";

/**
 * Before the steps of a goods return `doc` of billed goods: the corrected one
 * can be entered only for a debit note (creditFirst.ts). One that was entered
 * twice, or never happened, needs none, so this asks only for the corrected.
 */
export async function returnCheck(doc: Doc): Promise<string[]> {
  if (!isGoodsReturn(doc)) return [];
  const own = { schemaName: doc.schemaName, name: String(doc.name) };
  if (!(await creditFirst(doc.fyo, [own]))) return [];
  return [RETURN_CHECK];
}

/** `again`, in the order posted, after the corrected goods return. */
export const restoreWords = (
  again: DocumentRef[],
  invoices = '',
  /** Bills among them that lose their discount (billDiscount.ts). */
  lost: string[] = []
) =>
  again.length === 1
    ? `Restore ${again[0].name}${
        lost.length
          ? `. ${keepLinks(again, lost, invoices)}`
          : ` with its original date, details and links${invoices}.`
      }`
    : `Restore the later documents in this order — ${again
        .map((d) => d.name)
        .join(', ')}${
        lost.length
          ? `. ${keepLinks(again, lost, invoices)}`
          : ` — each with its original date, details and links${invoices}.`
      }`;

/** After a list with bills that can't be entered again as they were. */
export const keepLinks = (
  again: DocumentRef[],
  lost: string[],
  invoices = ''
) =>
  [
    `Keep the original dates and links${invoices}.`,
    ...(again.length > lost.length
      ? ['Restore the other documents with their original details.']
      : []),
    `For ${list(
      again.map((d) => d.name).filter((name) => lost.includes(name))
    )}, use only the method your accountant agreed to for recording the discounted price.`,
  ].join(' ');

/** After what a discount loses, before any step. */
export const NO_METHOD =
  'If no workable method has been agreed, cancel nothing.';

/**
 * What to ask before the first of `steps`, where a bill or a debit note is
 * among them or is cancelled itself; which of them are bills, not notes; and
 * the bills that lose their discount.
 */
export async function askedOfBills(
  fyo: Fyo,
  steps: DocumentRef[],
  isInvoice: boolean
): Promise<{ asked: string[]; bills: string[]; lost: string[] }> {
  const { PurchaseInvoice } = ModelNameEnum;
  const names = steps
    .filter((d) => d.schemaName === PurchaseInvoice)
    .map((d) => d.name);
  const rows = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { name: ['in', names] },
  })) as { name: string; returnAgainst: string | null }[];
  const notes = rows.filter((r) => r.returnAgainst).map((r) => r.name);
  const bills = names.filter((name) => !notes.includes(name));
  const lost = await withLostDiscount(fyo, bills);
  return {
    asked: [
      ...(isInvoice || names.length ? [BILLS_FILED] : []),
      ...(lost.length ? [discountGoes(lost), NO_METHOD] : []),
    ],
    bills,
    lost,
  };
}

/** `latestFirst`, a list to cancel, as it is entered again: as it was posted. */
export async function toEnterAgain(
  fyo: Fyo,
  latestFirst: DocumentRef[]
): Promise<DocumentRef[]> {
  const idOf = (d: DocumentRef) => sourceOf(d.schemaName, d.name);
  const times = await postedTimes(
    fyo,
    latestFirst.map((d) => ({
      referenceType: d.schemaName,
      referenceName: d.name,
    }))
  );
  const at = (d: DocumentRef) => times.get(idOf(d)) ?? '';
  return [...latestFirst]
    .reverse()
    .sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1));
}

/**
 * Those of `all` that brought goods in somewhere, or value: a bill, and a goods
 * return on what was made from its goods (issue 491).
 */
async function broughtIn(
  fyo: Fyo,
  all: LaterDocument[]
): Promise<LaterDocument[]> {
  const rows = await rowsAmong<{
    referenceType: string;
    referenceName: string;
    quantity: number;
    item: string;
  }>(
    fyo,
    ModelNameEnum.StockLedgerEntry,
    ['referenceType', 'referenceName', 'quantity', 'item'],
    'referenceName',
    all.map((d) => d.referenceName)
  );
  const ids = new Set(rows.filter((r) => Number(r.quantity) > 0).map(idOf));
  const onMade = (d: LaterDocument) =>
    d.referenceType === ModelNameEnum.PurchaseReceipt &&
    onlyValued(rows.filter((r) => idOf(r) === idOf(d))).size > 0;
  return all.filter((d) => isBillStep(d) || ids.has(idOf(d)) || onMade(d));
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
 * `into`: of those that stay as their goods went on, the document that stays
 * for good at the end of it, by `labelOf`.
 */
async function stepsThatFail(
  fyo: Fyo,
  first: LaterDocument[],
  base: Set<string>,
  stay: Map<string, KeepsWhy>,
  kept: Map<string, string>,
  into: Map<string, string>,
  known: Known
) {
  const more: LaterDocument[] = [];
  const fail = new Map<string, KeepsWhy>();
  const { lockDate } = await getPeriodLock(fyo);
  const fixed = async (d: StockDocument) =>
    (await whyTheyStay(fyo, [d], lockDate)).size > 0;
  const staying = async (d?: StockDocument) => {
    const by = d && ((await fixed(d)) ? labelOf(d) : into.get(labelOf(d)));
    return by ? { by } : {};
  };
  // The others only took goods out: that is never refused for any of it. (A
  // goods return can be, for what was made from its goods: issue 491.)
  for (const d of await broughtIn(fyo, first)) {
    const at = first.indexOf(d);
    const without = new Set([...base, ...first.slice(0, at).map(idOf)]);
    const step = await fyo.doc.getDoc(d.referenceType, d.referenceName);
    const below = await cancelWorthBelow(step, without, kept, known.readStored);
    if (below?.final) {
      fail.set(idOf(d), { why: 'USED_BY', ...(await staying(below.by)) });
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
    const short = (await shortOnes(fyo, e, kept, without)).filter(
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
    fail.set(idOf(d), { why: 'USED_BY', ...(await staying(by)) });
  }
  return { more, fail };
}

/**
 * Walks the list before it is named: each of `first` in its order, then `doc`,
 * asked what its own cancel asks (`search`), as if those before it, and
 * `base`, were cancelled. Null when all go through; else what the first one that doesn't
 * names, none when no steps are known for it.
 */
async function walkSteps(
  doc: Doc,
  first: LaterDocument[],
  base: Set<string>,
  known: Known,
  asking: Set<string>
): Promise<LaterDocument[] | null> {
  const { fyo } = doc;
  // What only took goods out is never refused for any of it, only for a bill
  // that reads it (issue 287).
  const asked = new Set((await broughtIn(fyo, first)).map(idOf));
  const gone = new Set(base);
  /** `more` go before `d`, too; none where one of them can't as it is. */
  const withThose = async (d: Doc, more: DocumentRef[]) => {
    // Each has to go as it is, once those before it have: else no list.
    const ids = new Set<string>();
    const items = new Set<string>();
    let hasBill = false;
    for (const m of more) {
      const isFree = await canGoNow(fyo, m, new Set([...gone, ...ids]), asking);
      if (!isFree) return [];
      ids.add(sourceOf(m.schemaName, m.name));
      const it = await fyo.doc.getDoc(m.schemaName, m.name);
      for (const i of (it.items ?? []) as Doc[]) items.add(String(i.item));
      hasBill ||=
        m.schemaName === (ModelNameEnum.PurchaseInvoice as string) &&
        !it.get('returnAgainst');
    }
    const taken = await takenSince(
      fyo,
      [...items],
      more,
      new Set([
        ...[...gone, ...ids, ...first.map(idOf)],
        ...[d, doc].map((x) => sourceOf(x.schemaName, String(x.name))),
      ]),
      [d, doc].map((x) => String(x.name)),
      hasBill
    );
    if (taken.length) return [];
    return laterDocuments(
      fyo,
      (await known.readStored(fyo, [...items])).filter(
        (r) =>
          ids.has(idOf(r)) &&
          (r.quantity < 0 || r.referenceType === ModelNameEnum.PurchaseInvoice)
      )
    );
  };
  /**
   * Issue 484: what put a difference between prices on the account of goods
   * that `d` took out. With `d` cancelled it would stay there.
   */
  const putOnIts = async (d: Doc) => {
    const { Shipment, StockMovement } = ModelNameEnum;
    if (![Shipment, StockMovement].includes(d.schemaName as never)) return null;
    const asked = { schemaName: d.schemaName, name: String(d.name) };
    // All of the list but this one: a goods return can be further down in it.
    const listed = new Set([...gone, ...first.map(idOf)]);
    listed.delete(sourceOf(asked.schemaName, asked.name));
    const { stays } = await swapsThatStay(fyo, {
      asked,
      gone: listed,
      orShared: true,
    });
    const all = new Map(
      stays.flatMap((s) =>
        s.sources.map((x) => [sourceOf(x.schemaName, x.name), x] as const)
      )
    );
    if (!all.size) return null;
    // The latest first: an earlier one may stay for it.
    const times = new Map<string, string>();
    for (const [id, x] of all)
      times.set(id, await postedOn(await fyo.doc.getDoc(x.schemaName, x.name)));
    const ids = [...all.keys()].sort((a, b) =>
      times.get(a)! < times.get(b)! ? 1 : -1
    );
    return withThose(
      d,
      ids.map((id) => all.get(id)!)
    );
  };
  const refused = async (d: Doc) => {
    try {
      // Issue 480: goods returns that have a value on the goods it made.
      const onMade = await onMadeGoods(d, gone);
      if (onMade.length) return await withThose(d, onMade);
      const needs = (await search(d, gone, false, known)).first;
      return needs.length ? needs : null;
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      return [];
    }
  };
  for (const d of first) {
    const step = await fyo.doc.getDoc(d.referenceType, d.referenceName);
    const put = await putOnIts(step);
    if (put) return put;
    if (asked.has(idOf(d))) {
      const needs = await refused(step);
      if (needs) return needs;
    } else {
      const bills = await vatReaders(
        step,
        [],
        () => undefined,
        known.bills,
        gone
      );
      if (bills.length) return bills.some((b) => b.stays) ? [] : bills;
    }
    gone.add(idOf(d));
  }
  return (await putOnIts(doc)) ?? refused(doc);
}

/**
 * The refusal when no list is named; `end`: why not, and what to do. `found`:
 * how many later documents were found; there can be more.
 */
function noListError(
  doc: Doc,
  below: WorthBelow | null,
  keeps: KeepsCost[],
  end: string,
  found: number
): ValidationError {
  if (below)
    return new WorthLeftError(
      `${below.what} The goods went out later at a cost that counted on it. ${end}`,
      found,
      keeps
    );
  return new TooFewLeftError(
    `Cancelling ${doc.schemaName} ${String(
      doc.name
    )} would leave later documents short of goods, or with a cost that counted it. Nothing was cancelled. ${end}`,
    keeps.filter((k) => k.why !== 'GOODS_WENT_OUT'),
    found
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
 * Issue 287: a bill whose VAT was put where `doc`, or one of them, says the
 * goods went (vatReaders.ts) goes before that one. Where the bill can't be
 * cancelled as it is, a step it read stays, and `doc` isn't cancelled.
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
  known = new Known(),
  /** Issue 480: whose own cancel is being asked, and waits for this. */
  asking = new Set<string>()
): Promise<Steps> {
  const all = [doc, base, walk, known, asking] as const;
  if (!isGoodsReturn(doc)) return searchFor(...all);
  try {
    return await searchFor(...all);
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    // Issue 491: no steps for who took goods made from what it sent back. They
    // are named then, and it can be cancelled, unless something else stops it.
    return searchFor(...all, true);
  }
}

async function searchFor(
  doc: Doc,
  base: Set<string>,
  walk: boolean,
  known: Known,
  asking: Set<string>,
  namesMade = false
): Promise<Steps> {
  const { fyo } = doc;
  const stay = new Map<string, KeepsWhy>();
  const asIs = await cancelWorthBelow(
    doc,
    base,
    new Map<string, string>(),
    known.readStored
  );
  const stands = (id: string) => {
    const why = stay.get(id);
    return why && 'by' in why ? why.by : undefined;
  };
  let goods = false;
  let rounds = 0;
  let bills: VatReader[] = [];
  for (;;) {
    const costs = walk
      ? await costsOfCancel(doc, { without: base, stay, namesMade, known })
      : namesMade
      ? { cancelFirst: [], keeps: [] }
      : await costsOf(doc, base, stay, known);
    const kept = new Map<string, string>();
    const into = new Map<string, string>();
    for (const [id, why] of stay) {
      const [referenceType, referenceName] = partsOf(id);
      const d = { referenceType, referenceName, date: '', lines: [] };
      const k = { ...d, cost: fyo.pesa(0), through: [], ...why };
      kept.set(labelOf(k), whyItKeeps(k));
      if (why.why === 'USED_BY' && why.by) into.set(labelOf(k), why.by);
    }
    for (const k of costs.keeps) {
      if (k.why !== 'USED_BY') continue;
      kept.set(labelOf(k), whyItKeeps(k));
      if (k.by) into.set(labelOf(k), k.by);
    }
    let first = costs.cancelFirst;
    const counted = first.length > 0;
    // Until nothing more turns up, or a step can't be cancelled.
    for (;;) {
      const n = first.length;
      const has = new Set([...base, ...first.map(idOf)]);
      const keeps = costs.keeps.filter((k) => !has.has(idOf(k)));
      const tooMany = n > MOST_STEPS;
      if ((++rounds > ROUNDS_ASKED && n) || (tooMany && !walk)) {
        if (walk) throw noListError(doc, asIs, keeps, NO_STEPS, n);
        return { first, keeps, below: asIs, goods, counted, bills };
      }
      const add = async (more: LaterDocument[]) => {
        const all = new Map(first.map((d) => [idOf(d), d]));
        for (const d of more) if (!all.has(idOf(d))) all.set(idOf(d), d);
        if (all.size > first.length)
          first = await latestFirst(fyo, [...all.values()]);
      };
      // Of too many, only `doc` itself is asked: something that stays can be
      // in its way however many are cancelled.
      const ask = tooMany ? [] : first;
      bills = await vatReaders(doc, ask, stands, known.bills, base);
      const ofDoc = bills.filter((b) => b.reads.includes(String(doc.name)));
      // Its own return goes before anything else is named (by its shape).
      if (walk && ofDoc.length && doc.schemaName === ModelNameEnum.Shipment)
        await (doc as Doc & Partial<StockTransfer>).assertNoReturnDocs?.(base);
      const fixed = bills.filter((b) => b.stays);
      const under = ofDoc.filter((b) => b.stays);
      if (under.length)
        throw billStandsError(doc, under, await askFirst(doc, first));
      if (fixed.length) {
        for (const b of fixed)
          for (const d of first)
            if (!isBillStep(d) && b.reads.includes(d.referenceName))
              stay.set(idOf(d), {
                why: 'BILL_STANDS',
                by: labelOf(b),
                bill: refOf(b),
                puts: puts([b]),
                because: b.stays!,
              });
        break;
      }
      await add(bills);
      if (first.length > n) continue;
      const steps = await stepsThatFail(
        fyo,
        ask,
        base,
        stay,
        kept,
        into,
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
      if (below?.final) {
        const { by } = below;
        const its = keeps.filter((k) => by && labelOf(k) === labelOf(by));
        throw new WorthLeftError(below.final, n, its);
      }
      await add(below?.cancelFirst ?? []);
      if (first.length > n) continue;
      const e = await tooFewLeft(doc, has);
      if (e) {
        await add(await shortOnes(fyo, e, kept, has));
        if (first.length === n) throw tooFewError(doc, e, n, keeps, kept);
        goods = true;
        continue;
      }
      if (tooMany) throw noListError(doc, asIs, keeps, TOO_MANY_STEPS, n);
      if (n && !namesMade)
        await add((await costsOf(doc, has, stay, known)).cancelFirst);
      if (first.length > n) continue;
      const needs =
        walk && n ? await walkSteps(doc, first, base, known, asking) : null;
      if (needs) {
        await add(needs);
        if (first.length === n)
          throw noListError(doc, asIs, keeps, NO_STEPS, n);
        continue;
      }
      return { first, keeps, below: asIs, goods, counted, bills };
    }
  }
}

/**
 * What to cancel before `doc`, the latest first, with `gone` cancelled, and
 * those that keep their cost in any case.
 */
export const stepsBefore = (
  doc: Doc,
  gone: Set<string>,
  asking?: Set<string>
): Promise<{ first: LaterDocument[]; keeps: KeepsCost[] }> =>
  search(doc, gone, true, undefined, asking);

const standWords = (name: string, bills: VatReader[]) => {
  const one = bills.length === 1;
  const names = list(bills.map((b) => b.referenceName));
  const stand = `${name} can't be cancelled while ${names} ${
    one ? 'stands' : 'stand'
  }: `;
  // Issue 330: of bills without VAT of their own.
  if (puts(bills) === CORRECTION)
    return `${stand}${names} also corrected a cancelled bill's VAT in the goods' cost, and that correction was put where ${name} says the goods went.`;
  return `${stand}${
    puts(bills) === 'VAT'
      ? `the VAT on ${one ? 'it' : 'them'} is part of the goods' cost, and it`
      : `the ${puts(bills)} on ${
          one ? 'it' : 'them'
        } changed the goods' cost, and it`
  } was put where ${name} says the goods went.`;
};

const puts = (bills: VatReader[]) =>
  [...new Set(bills.flatMap((b) => b.puts))].sort().join(' and ');

/**
 * Issue 287: `bills` read `doc`, and can't be cancelled as they are. `warning`
 * goes before what they say to cancel first, such as a payment.
 */
const billStandsError = (doc: Doc, bills: VatReader[], warning: string[]) => {
  const isTold = bills.every((b) => b.told);
  // Without steps for all of them, those of one are none either.
  const why = (b: VatReader) =>
    b.told && !isTold
      ? `${b.referenceName} can't be cancelled as the books are now.`
      : b.stays!;
  const words = [
    standWords(String(doc.name), bills),
    ...warning,
    ...new Set(bills.map(why)),
    'Nothing was cancelled.',
    ...(isTold ? [] : [NO_STEPS]),
  ].join(' ');
  return new (isTold ? BillStaysError : NoStepsError)(words, bills.map(refOf));
};

/** Why bills are among the steps, in words. */
const billsWords = (bills: VatReader[]) =>
  bills.length
    ? [
        `${
          puts(bills) === 'VAT'
            ? "VAT that is part of the goods' cost"
            : `A bill's ${puts(bills)}`
        } was put where the goods had gone, so ${list(
          bills.map((b) => `${b.referenceName} goes before ${list(b.reads)}`)
        )}.`,
      ]
    : [];

/**
 * Issue 467: what to know first, if items of the goods return `doc` also went
 * out while it stood, in documents that stay: their cost stays as it is when
 * the bill is made again, and the stock is off by it.
 */
async function askFirst(doc: Doc, first: LaterDocument[]): Promise<string[]> {
  if (doc.schemaName !== ModelNameEnum.PurchaseReceipt || !doc.returnAgainst)
    return [];
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, String(doc.name));
  const steps = new Set(first.map(idOf));
  const items = ((doc.items ?? []) as Doc[]).map((i) => String(i.item ?? ''));
  const rows = (await rawEntries(doc.fyo, [...new Set(items)])).map((r) => ({
    id: sourceOf(String(r.referenceType), String(r.referenceName)),
    item: String(r.item),
    isOut: Number(r.quantity) < 0,
    at: enteredAt(r) ?? -Infinity,
  }));
  const since = Math.min(...rows.map((r) => (r.id === own ? r.at : Infinity)));
  const out = rows.filter(
    (r) => r.isOut && r.id !== own && !steps.has(r.id) && r.at >= since
  );
  if (!out.length) return [];
  const names = list([...new Set(out.map((r) => r.item))].sort());
  return [
    out.some((r) => r.at > since)
      ? `Some of ${names} went out while ${String(doc.name)} was in effect.`
      : `Some of ${names} went out at the same recorded time as ${String(
          doc.name
        )}, so Pacioli can't tell whether it was in effect then.`,
    'Stop and tell the owner to ask their accountant before cancelling anything. Entering the bill again can clear the account for goods received, not yet invoiced, while leaving the stock and the cost of goods sold or used wrong.',
  ];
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
    counted,
    bills,
  } = await search(doc, new Set(), true);
  if (!cancelFirst.length) return keeps;
  const drafts = await draftReturns(doc);
  const credit = await creditFirst(
    doc.fyo,
    cancelFirst.map((d) => ({
      schemaName: d.referenceType,
      name: d.referenceName,
    }))
  );
  const before = [
    ...beforeSteps(
      doc.schemaName === ModelNameEnum.PurchaseInvoice ||
        cancelFirst.some(isBillStep),
      cancelFirst.length
    ),
    ...(credit ? [credit.words] : []),
    ...(await returnCheck(doc)),
  ];
  const first = drafts.length
    ? `Otherwise, before anything else, delete its draft return ${list(
        drafts
      )}: this can't be cancelled while there is one. Then cancel`
    : 'Otherwise, first cancel';
  // Issue 335: a discount that can't be entered again, on this bill or on one
  // of those to cancel first.
  const ownDiscount = await losesDiscount(doc);
  const discounts = [
    ...(ownDiscount ? [String(doc.name)] : []),
    ...(await withLostDiscount(
      doc.fyo,
      cancelFirst.filter(isBillStep).map((d) => d.referenceName)
    )),
  ];
  // Before the steps, as in askedOfBills.
  if (discounts.length) before.push(discountGoes(discounts), NO_METHOD);
  const reads = bills.some((b) => b.reads.includes(String(doc.name)));
  const warning = reads ? await askFirst(doc, cancelFirst) : [];
  if (below) {
    const all = cancelFirst.map(labelOf);
    throw new LaterDocumentsError(
      'STOCK_WORTH_BELOW_ZERO',
      [
        `${below.what} The goods went out later at a cost that counted on it.`,
        ...warning,
        ...before,
        `${first} ${list(all)}${
          all.length > 1 ? ', in that order' : ''
        }. Then cancel this one, and post ${
          all.length > 1 ? 'those again, the earliest first' : 'that one again'
        }${fromTheirInvoices(
          all,
          await invoicesBehind(doc.fyo, cancelFirst)
        )}.`,
        ...billsWords(bills),
      ].join(' '),
      cancelFirst,
      keeps
    );
  }
  const { fyo } = doc;
  const n = cancelFirst.length;
  const used = cancelFirst.filter((d) => !isBillStep(d)).length;
  const label = `${doc.schemaName} ${String(doc.name)}`;
  const all = cancelFirst.map(labelOf);
  const costs = cancelFirst.map((d) =>
    isBillStep(d)
      ? `${labelOf(d)} (${d.date})`
      : `${labelOf(d)} (${d.date}, ${amountText(fyo, d.cost)})`
  );
  const onlyBills = !counted && !goods;
  const cameIn =
    doc.schemaName === ModelNameEnum.PurchaseReceipt ||
    doc.movementType === 'MaterialReceipt';
  const invoices = fromTheirInvoices(
    all,
    await invoicesBehind(fyo, cancelFirst)
  );
  throw new LaterDocumentsError(
    onlyBills ? 'BILL_STANDS' : 'GOODS_USED_LATER',
    [
      onlyBills
        ? `${standWords(
            String(doc.name),
            bills.filter((b) => b.reads.includes(String(doc.name)))
          )} Nothing was cancelled.`
        : `Cancelling ${label} would leave ${
            used > 1 ? `${used} later documents` : 'a later document'
          } ${
            goods ? 'short of goods, or ' : ''
          }with a cost that counted it. Nothing was cancelled.`,
      ...warning,
      ...before,
      n > 1
        ? `${first} these, in this order: ${list(costs)}.`
        : `${first} ${costs[0]}.`,
      `Then cancel this one.${
        isGoodsReturn(doc)
          ? ` ${RETURN_AGAIN}`
          : ownDiscount
          ? ''
          : ` ${
              cameIn ? 'If the goods did come' : 'If it did happen'
            }, make it again as it should be.`
      }`,
      isGoodsReturn(doc)
        ? restoreWords(
            await toEnterAgain(
              fyo,
              cancelFirst.map((d) => ({
                schemaName: d.referenceType,
                name: d.referenceName,
              }))
            ),
            invoices,
            discounts
          )
        : n > 1
        ? `Then make the others again, the earliest first, each with its own date${invoices}.`
        : `Then make ${all[0]} again with its own date${invoices}.`,
      ...(onlyBills ? [] : billsWords(bills)),
      ...(keeps.length ? [keepWords(keeps)] : []),
    ].join(' '),
    cancelFirst,
    keeps
  );
}

/**
 * The later documents that keep their cost if `doc` is cancelled, as its
 * cancel finds them; or, while it would be refused, as the refusal has them.
 */
export async function keepsOfCancel(doc: Doc): Promise<KeepsCost[]> {
  try {
    return await assertCancelCosts(doc);
  } catch (e) {
    if (e instanceof LaterDocumentsError || e instanceof TooFewLeftError)
      return e.keeps as KeepsCost[];
    if (!(e instanceof ValidationError)) throw e;
    return (await costsOfCancel(doc)).keeps;
  }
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
  byBill?: Set<string>,
  known?: Known
): Promise<Walked> {
  if (!items.size || byBill?.size === 0)
    return { used: [], returnOf: new Map() };
  // Again with a manufacture's products, when there are any.
  for (;;) {
    const found = await walk(fyo, asked, items, without, byBill, known);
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

/** A document at one place, for `countedBill`. */
const atPlace = (id: string, key: string) => `${id}\u0000${key}`;

/**
 * Issues 221, 287: where a later document's cost counted what the bill (or
 * debit note) `asked` did to the value of its goods, by document and place.
 * An outflow that would have cost something else without it; a customer's
 * return of goods sold before it, that came back with it (valuation.ts,
 * `lotLoweredSince`).
 */
async function countedBill(
  fyo: Fyo,
  asked: string,
  items: Set<string>,
  without?: Set<string>,
  known?: Known
): Promise<Set<string>> {
  const out = new Set<string>();
  for (const u of await outflowsWithout(fyo, asked, items, without, known))
    for (const l of u.lines)
      out.add(atPlace(u.id, keyOf(l.item, l.location, l.batch)));
  const rows = await entriesOf(fyo, items, without, known);
  const returns = await returnsAmong(fyo, rows);
  const last = new Map<string, number>();
  /** What it wrote, by item: the place in the ledger and the lots. */
  const own: { at: number; r: Record<string, unknown>; lots: LotPart[] }[] = [];
  for (const [i, r] of rows.entries()) {
    const id = sourceOf(String(r.referenceType), String(r.referenceName));
    last.set(id, i);
    if (id === asked) own.push({ at: i, r, lots: parseLots(r.lots) ?? [] });
  }
  for (const r of rows) {
    const id = sourceOf(String(r.referenceType), String(r.referenceName));
    const shipment = returns.get(id);
    if (!shipment || Number(r.quantity) <= 0) continue;
    const lots = parseLots(r.lots) ?? [];
    if (
      own.some(
        (o) =>
          o.r.item === r.item &&
          o.at > (last.get(shipment) ?? 0) &&
          !postedBefore(r, o.r) &&
          o.lots.some((l) => lots.some((x) => x.source === l.source))
      )
    )
      out.add(
        atPlace(
          id,
          keyOf(String(r.item), String(r.location), (r.batch as string) || '')
        )
      );
  }
  return out;
}

async function walk(
  fyo: Fyo,
  asked: string,
  items: Set<string>,
  cancelled?: Set<string>,
  /** Issue 287: those that counted a bill (`countedBill`). */
  byBill = new Set<string>(),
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
    const s = v.balance(
      keyOf(String(r.item), String(r.location), (r.batch as string) || '')
    );
    const waited = s.waiting;
    const { item, location, batch, quantity, key, value, lot, lots } =
      replayRow(v, r, took);
    const ofBill = byBill.has(atPlace(id, key));
    if (quantity > 0) {
      placed.set(id, (placed.get(id) ?? new Set()).add(key));
      if (!arrived.has(id)) arrived.set(id, r);
      if (ofBill) {
        const one = used.get(id) ?? {
          referenceType: String(r.referenceType),
          referenceName: String(r.referenceName),
          date: String(r.calendarDate),
          lines: [],
          cost: fyo.pesa(0),
          through: [asked],
          id,
        };
        // What came back, as it is named.
        addLine(one, { item, location, batch, quantity: -quantity }, value);
        used.set(id, one);
        carry(id);
      }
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
      if (ofBill) through.add(asked);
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

/**
 * Worked out without rounding: two of these differ by what they were told.
 * Not a class of its own: this file and valuation.ts load in a circle, so
 * there may be no `Valuer` yet to extend while this one is read.
 */
export function exactValuer(fyo: Fyo): Valuer {
  const v = new Valuer(fyo);
  v.round = (value) => value;
  return v;
}

/**
 * What `quantity` (below 0) costs in `v`. Under first in, first out, from the
 * lots it recorded (issue 63), as `apply` takes them: goods dated before them
 * and entered later are at the head, but aren't the ones it took.
 */
export function costOf(
  v: Valuer,
  key: string,
  quantity: number,
  lots?: LotPart[],
  entered?: number
): Money {
  const s = v.state(key, entered);
  if (
    v.method === ValuationMethod.MovingAverage ||
    !lots?.length ||
    s.value.isNegative() ||
    // All that is left costs all it is worth, waiting value too.
    !(s.quantity.value + quantity > 0) ||
    isNothing(s.quantity.value + quantity, -quantity)
  )
    return v.cost(key, -quantity, entered);
  const took: Took[] = [];
  v.states.set(key, v.copyOf(key, entered));
  v.apply(key, quantity, v.fyo.pesa(0), { lots, took, entered });
  v.states.set(key, s);
  const units = took.reduce((a, x) => a + x.quantity, 0);
  return isShort(-quantity, units)
    ? v.cost(key, -quantity, entered)
    : took.reduce((a, x) => a.add(x.value), v.fyo.pesa(0));
}

/**
 * Whether `own`, a row of a goods return to a supplier, was posted before a
 * bill or a debit note for the goods receipt it returns.
 */
async function billedSince(
  fyo: Fyo,
  own?: Record<string, unknown>
): Promise<boolean> {
  if (own?.referenceType !== ModelNameEnum.PurchaseReceipt) return false;
  const receipt = await fyo.getValue(
    ModelNameEnum.PurchaseReceipt,
    String(own.referenceName),
    'returnAgainst'
  );
  if (!receipt) return false;
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name'],
    filters: {
      backReference: receipt as string,
      submitted: true,
      cancelled: false,
    },
  })) as { name: string }[];
  if (!bills.length) return false;
  const posted = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['created'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: ['in', bills.map((b) => b.name)],
    },
  });
  return posted.some((p) => !postedBefore(p, own));
}

/** The kind of each stock movement among `rows`, by `sourceOf`. */
async function movementTypes(
  fyo: Fyo,
  rows: Record<string, unknown>[]
): Promise<Map<string, string>> {
  const schemaName = ModelNameEnum.StockMovement;
  const names = new Set(
    rows
      .filter((r) => r.referenceType === schemaName)
      .map((r) => String(r.referenceName))
  );
  if (!names.size) return new Map();
  const found = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'movementType'],
    filters: { name: ['in', [...names]] },
  })) as { name: string; movementType: string }[];
  return new Map(
    found.map((m) => [sourceOf(schemaName, m.name), m.movementType])
  );
}

const wentTo = (schemaName: string, movement?: string): CostWithout['went'] => {
  if (schemaName === ModelNameEnum.Shipment) return 'SOLD';
  if (schemaName === ModelNameEnum.PurchaseReceipt) return 'SENT_BACK';
  if (movement === MovementTypeEnum.MaterialIssue) return 'USED';
  return movement === MovementTypeEnum.Manufacture ? 'MADE' : 'MOVED';
};

/**
 * The later outflows of `items` that would have cost something else if
 * `asked` hadn't taken goods out there, or changed their value as a bill
 * does: the ledger replayed with it and without it, each outflow costed
 * again in both. Not one posted before it.
 *
 * What came in or back is replayed at the value it has. Without `asked` that
 * can be another one: a customer's return comes back at its sale's cost, a
 * transfer brings its own, a goods return or a bill puts right what was sold.
 * So from there on no amount is told at that place (`unsure`), nor where the
 * replay doesn't give the cost the ledger has. Nor after a goods return whose
 * goods were billed since: the VAT or the discount of what went back isn't in
 * the ledger of the stock at all, and would be.
 */
async function outflowsWithout(
  fyo: Fyo,
  asked: string,
  items: Set<string>,
  cancelled?: Set<string>,
  known?: Known
): Promise<UsedWithout[]> {
  if (!items.size) return [];
  const rows = await entriesOf(fyo, items, cancelled, known);
  const stored = new Valuer(fyo);
  const withIt = exactValuer(fyo);
  const without = exactValuer(fyo);
  const minor = fyo.pesa(1).div(String(10 ** stored.decimals));
  const idOfRow = (r: Record<string, unknown>) =>
    sourceOf(String(r.referenceType), String(r.referenceName));
  // What moves none of these goods (a bill, or a goods return for goods made
  // from others): without it each outflow takes the same lots. Without an
  // outflow, those after it would have taken others.
  const movesNone = !rows.some(
    (r) => idOfRow(r) === asked && Number(r.quantity) !== 0
  );
  const places = new Set<string>();
  let own: Record<string, unknown> = {};
  const used = new Map<string, UsedWithout>();
  const types = await movementTypes(fyo, rows);
  /** New goods, at a price of their own. */
  const isNew = (r: Record<string, unknown>, id: string) =>
    Number(r.quantity) > 0 &&
    !r.lot &&
    (r.referenceType === ModelNameEnum.PurchaseReceipt ||
      types.get(id) === MovementTypeEnum.MaterialReceipt);
  const isBilledSince = await billedSince(
    fyo,
    rows.find((r) => idOfRow(r) === asked)
  );
  const unsure = new Set<string>();
  /** The documents with a row there. */
  const guessed = new Set<string>();
  /** The last one posted at each place, of those so far. */
  const last = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const id = idOfRow(r);
    const { item, location, batch, quantity, key, value, lot, lots } =
      replayRow(stored, r);
    const opts: {
      source: string;
      lot?: string;
      lots?: LotPart[];
      note?: boolean;
      entered?: number;
    } = {
      source: id,
      entered: enteredAt(r),
      lot: lot ? sourceOf(ModelNameEnum.PurchaseReceipt, lot) : undefined,
      // Issue 287: a bill's own entry may raise its goods too (markNotes).
      note: r.note as boolean | undefined,
    };
    if (id === asked && quantity <= 0) {
      places.add(key);
      own = r;
      // Dated before it and posted after: its cost didn't count `asked`, but
      // what is left did.
      if (isBilledSince || (last.has(key) && !postedBefore(last.get(key)!, r)))
        unsure.add(key);
    } else if (id !== asked) {
      if (!last.has(key) || postedBefore(last.get(key)!, r)) last.set(key, r);
    }
    const isLater = id !== asked && places.has(key) && !postedBefore(r, own);
    if (quantity >= 0 || lot) {
      if (isLater && !isNew(r, id)) unsure.add(key);
      // What came in keeps its value; so does what goes back to a supplier.
      withIt.apply(key, quantity, value, { ...opts, lots });
      if (id !== asked) without.apply(key, quantity, value, { ...opts, lots });
      continue;
    }
    const recorded = movesNone ? lots : undefined;
    const [was, is] = [withIt, without].map((v) => {
      const cost = costOf(v, key, quantity, recorded, opts.entered);
      if (v === withIt || id !== asked)
        v.apply(key, quantity, cost.neg(), {
          ...opts,
          lots: recorded,
          costing: true,
        });
      return cost;
    });
    if (!isLater) continue;
    // The replay carries whole values where the ledger rounded each one: a
    // few of those are no other cost.
    if (was.add(value).abs().gt(minor.mul(5))) unsure.add(key);
    if (unsure.has(key)) guessed.add(id);
    if (was.sub(is).abs().lt(minor)) continue;
    const one = used.get(id) ?? {
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      date: String(r.calendarDate),
      lines: [],
      cost: fyo.pesa(0),
      through: [],
      id,
      right: fyo.pesa(0),
      went: wentTo(String(r.referenceType), types.get(id)),
      isWhole: true,
    };
    addLine(one, { item, location, batch, quantity }, value.neg());
    one.right = one.right!.add(stored.round(is));
    used.set(id, one);
  }
  const all = [...used.values()];
  const isWhole =
    !unsure.size && all.every((u) => u.went === 'SOLD' || u.went === 'USED');
  return all.map((u) => {
    const units = u.lines.reduce((n, l) => n + l.quantity, 0);
    const isSame = u.cost
      .sub(u.right!)
      .abs()
      .lt(minor.mul(quantityText(units)));
    const right = isSame ? u.cost : u.right;
    return { ...u, right: guessed.has(u.id) ? null : right, isWhole };
  });
}
