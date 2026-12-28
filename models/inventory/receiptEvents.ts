/**
 * Issue 346: what happened to the units of a receipt, from the books, for the
 * rule in billParts.ts: in the order it was posted, as a bill's part is worked
 * out from what is entered then, not from the documents' dates. Followed
 * through the lots each outflow recorded, as receiptUnits.ts does.
 *
 * The bills count by their documents, not by their stock entries: one whose
 * VAT is as much as its discount has none. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { isAllBack, OpenByPrice } from './averagePrices';
import { madePlace, SOLD, withoutThose } from './billParts';
import type { BillOn, UnitEvent } from './billParts';
import {
  billedLinesOf,
  billedOf,
  PostedNotes,
  postedAt,
} from './receiptBilling';
import { isPostedEven, isPostedOn, rowsByLine } from './billInParts';
import {
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { issuedOf, movementsOf } from './receiptUnits';
import type { IssuedTo } from './receiptUnits';
import { MovementTypeEnum } from './types';
import { isAtPrice } from './lineUnits';
import { LineStory } from './noteLines';
import { storedSwaps } from './noteSwaps';
import { isNothing } from './quantities';
import { isAverageRest } from './stockOrder';
import { noteUnits } from './noteUnits';
import { returnedShipments } from './returnedGoods';
import {
  decimalsOf,
  sourceOf,
  valuationMethodOf,
  valuedEntries,
} from './valuation';
import type { UnitsAt, ValuedEntry } from './valuation';

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const dayOf = (date: unknown) =>
  storedCalendarDate(date as Date | string) ?? String(date ?? '').slice(0, 10);

/** Units in stock: a location, and the lot they are in there. */
export const stockPlace = (location: string, lot: string) =>
  JSON.stringify(['stock', location, lot]);
export const stockPlaceOf = (place: string) => {
  const [, location, lot] = JSON.parse(place) as string[];
  return { location, lot };
};
/** The units one document took out of a lot. */
export const outOf = (document: string, place: string) =>
  JSON.stringify([document, place]);
/** Units issued to an account. */
export const issuedPlace = (to: IssuedTo) =>
  JSON.stringify(['issued', to.account, to.costCenter, to.project]);

/** Billed goods that went back at their own line's price (issue 355). */
const isBackByLine = (e: UnitEvent) =>
  e.kind === 'billedBack' && !e.noted && !!e.byLine && e.units > 0;

/** The first `n` units of `runs`, and the others. */
function cutAt(runs: UnitsAt[], n: number): [UnitsAt[], UnitsAt[]] {
  const first: UnitsAt[] = [];
  const rest: UnitsAt[] = [];
  let left = n;
  for (const r of runs) {
    const its = Math.min(left, r.units);
    left = round(left - its);
    // Its last ones are the nearest to the lot's end.
    const after = round(r.units - its);
    if (its > 0)
      first.push({ ...r, units: its, behind: round(r.behind + after) });
    if (after > 0) rest.push({ ...r, units: after });
  }
  return [first, rest];
}

const hasPrices = (events: UnitEvent[]) =>
  new Set(events.flatMap((e) => (e.kind === 'in' ? [e.price ?? 0] : []))).size >
  1;

/**
 * Whether the bill that `note` is against put VAT or a discount on goods of
 * `key`. Before issue 355 a bill for some of those at several prices left it on
 * goods received, not yet invoiced: its note is for no units then.
 */
async function isOnGoods(
  fyo: Fyo,
  note: string,
  key: string
): Promise<boolean> {
  const type = ModelNameEnum.PurchaseInvoice;
  const bill = (await fyo.getValue(type, note, 'returnAgainst')) as string;
  const doc = (await fyo.doc.getDoc(type, bill)) as Invoice;
  return (await receiptLineDiscounts(doc)).some((l) => {
    const { item, batch } = doc.items?.[l.index] ?? {};
    const its = `${String(item ?? '')}\u0000${(batch as string) || ''}`;
    return its === key && !l.discount.isZero();
  });
}

/** A bill with several lines for the same goods. */
const isByLine = (e: UnitEvent) => e.kind === 'bill' && Boolean(e.lines);

/**
 * Per `item\u0000batch` of `receipt`, its units' events. Not in it when they
 * can't be told: an outflow without its lots, a debit note whose amounts don't
 * say its units, or without `notes` any debit note of these goods. `except`:
 * the document that asks; `toDate`: only what is dated so far.
 */
export async function receiptEvents(
  fyo: Fyo,
  receipt: string,
  items: string[],
  opts: {
    except?: string;
    toDate?: string;
    /** Issue 348: with its debit notes, instead of not telling. */
    notes?: boolean;
    /** What the caller read of them already. */
    read?: PostedNotes;
    /** Issue 337: for noteLines.ts, which needs every note. */
    byLine?: boolean;
    /** Issue 358: for linePrices.ts: goods returns with the units they name. */
    byPrice?: boolean;
  } = {}
): Promise<Map<string, UnitEvent[]>> {
  const account = receivedNotBilledAccount(fyo);
  const out = new Map<string, UnitEvent[]>();
  if (!account) return out;
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const standing = { submitted: true, cancelled: false };
  const type = ModelNameEnum.PurchaseInvoice;
  const unknown = new Set<string>();
  const read = opts.read ?? new PostedNotes(fyo);
  const days = new Map<string, string>();
  const rates = new Map<string, number>();
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst', 'date', 'exchangeRate'],
      filters: { backReference: receipt, ...standing },
    })) as {
      name: string;
      returnAgainst: string | null;
      date: string;
      exchangeRate: number | null;
    }[]
  )
    .filter(
      (b) =>
        !b.returnAgainst &&
        b.name !== opts.except &&
        !(opts.toDate && dayOf(b.date) > opts.toDate)
    )
    .map((b) => {
      days.set(b.name, dayOf(b.date));
      rates.set(b.name, Number(b.exchangeRate) || 1);
      return b.name;
    });
  const notes: string[] = [];
  if (bills.length) {
    const found = (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date', 'exchangeRate'],
      filters: { returnAgainst: ['in', bills], ...standing },
    })) as { name: string; date: string; exchangeRate: number | null }[];
    for (const n of found) rates.set(n.name, Number(n.exchangeRate) || 1);
    if (opts.notes || opts.byPrice)
      notes.push(
        ...found
          .filter(
            (n) =>
              n.name !== opts.except &&
              !(opts.toDate && dayOf(n.date) > opts.toDate)
          )
          .map((n) => (days.set(n.name, dayOf(n.date)), n.name))
      );
    for (const n of opts.notes || opts.byPrice ? [] : found)
      for (const [key] of await billedOf(fyo, n.name, account))
        unknown.add(key);
  }

  const all = (await valuedEntries(fyo, opts.toDate, items)).filter(
    (e) => e.referenceName !== opts.except
  );
  const entries = all.filter((e) => e.quantity);
  const movements = await movementsOf(fyo, [
    ...new Set(
      entries
        .filter((e) => e.referenceType === ModelNameEnum.StockMovement)
        .map((e) => e.referenceName)
    ),
  ]);
  const times = await postedAt(fyo, [...bills, ...notes]);
  const returns = await returnedShipments(fyo);
  const steps: { at: string; run: () => void | Promise<void> }[] = [];
  /** Places where a bill's entry says which units it is for. */
  const named = new Set<string>();
  for (const e of all)
    for (const l of e.quantity ? [] : e.lots ?? [])
      if (l.at)
        steps.push({
          at: e.created,
          run: () => {
            const place = stockPlace(e.location, l.source);
            named.add(`${e.item}\u0000${e.batch}\u0000${place}`);
          },
        });

  const least = 10 ** -decimalsOf(fyo);
  /** Issue 404: returns with a stock entry of their own, by goods and place. */
  const rests = new Map<
    string,
    {
      value: number;
      from: string;
      lines: number;
      part: number;
      units: number;
      isEmpty: boolean;
    }
  >();
  const restKey = (e: ValuedEntry) =>
    [e.referenceType, e.referenceName, e.item, e.location, e.batch].join(
      '\u0000'
    );
  /** When the first of them posted, by goods and place. */
  const firstRest = new Map<string, string>();
  const goodsAt = (e: ValuedEntry) =>
    [e.item, e.location, e.batch].join('\u0000');
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  const linesOf = new Map<string, number>();
  for (const e of entries)
    linesOf.set(restKey(e), (linesOf.get(restKey(e)) ?? 0) + 1);
  for (const e of all) {
    const mark = isAverageRest(e.lots) ? e.lots![0].average : undefined;
    if (e.quantity || !mark) continue;
    const first = firstRest.get(goodsAt(e));
    if (!first || e.created < first) firstRest.set(goodsAt(e), e.created);
    const from =
      mark.account === cost && !mark.costCenter && !mark.project
        ? SOLD
        : issuedPlace({
            account: mark.account,
            costCenter: mark.costCenter ?? null,
            project: mark.project ?? null,
          });
    const lines = linesOf.get(restKey(e)) ?? 0;
    const none = { part: 0, units: 0, isEmpty: !mark.left };
    rests.set(restKey(e), { value: e.value.float, from, lines, ...none });
  }
  /**
   * At the return's last line: what its own entry settles (billParts.ts). A
   * line told by its price isn't counted, so a return with one settles nothing
   * and is read as one without an entry.
   */
  const settledAt = (e: ValuedEntry, noted: number, billed: number) => {
    const its = rests.get(restKey(e));
    if (!its) return undefined;
    const prices = came.get(`${e.item}\u0000${e.batch}`) ?? [];
    // They went back at their price, these with a whole unit's part of a bill.
    if (prices.length === 1)
      its.part += -e.value.float + prices[0].price * e.quantity;
    its.units += noted + billed;
    if (--its.lines) return undefined;
    const each = its.units > 0 ? its.part / its.units : 0;
    // The other way round it is for the price: how much is a bill's isn't told.
    const units =
      Math.abs(each) < least ? 0 : Math.max(0, round(its.value / each));
    return { units, from: its.from };
  };
  /**
   * `e` has a stock entry of its own, or a return of these goods from there
   * had one before it. Without, they are read as before issue 404: a bill that
   * was posted then is where that reading puts it.
   */
  const isSinceRest = (e: ValuedEntry): boolean =>
    rests.has(restKey(e)) ||
    (firstRest.get(goodsAt(e)) ?? '\uffff') < e.created;
  /** Up to one smallest unit can be left of a value that was rounded. */
  const roundedOff = 1.5 * least;
  /**
   * No goods and no value are left at its place after `e`: what the stock was
   * short of there has gone with them, whichever return left it so.
   */
  const isEmptied = (e: ValuedEntry): boolean => {
    if (!isAverage || !isNothing(e.balanceQuantity, 1)) return false;
    const its = rests.get(restKey(e));
    return its
      ? its.isEmpty
      : Math.abs(e.balanceValue.float) < roundedOff && isSinceRest(e);
  };
  /** Units in stock by place, sold by place, and billed so far. */
  const held = new Map<string, number>();
  const sold = new Map<string, number>();
  const open = new Map<string, number>();
  /** Issue 355: of the open ones, by price; without goods that don't tell. */
  const openAt = new Map<string, { price: number; units: number }[]>();
  /** Less `lines` of a bill or a goods return: how many of them were open. */
  const openLess = (
    key: string,
    lines: { units: number; price?: number }[]
  ) => {
    const its = openAt.get(key);
    let n = 0;
    for (const { units, price } of lines) {
      const own = its?.find(
        (x) =>
          isAtPrice(x.price, price ?? NaN, units, least) ||
          Math.abs(x.price - (price ?? NaN)) < 0.01
      );
      if (!own) {
        openAt.delete(key);
        return null;
      }
      const taken = Math.min(units, own.units);
      own.units = round(own.units - taken);
      n = round(n + taken);
    }
    return n;
  };
  /** Issue 348: gone, and off their bill by a debit note. */
  const reopened = new Map<string, number>();
  /** Issue 355: those that didn't go back, wherever they are. */
  const kept = new Map<string, number>();
  const carried = new Map<string, { place: string; units: number }[]>();
  /** Issue 426: what each sale took, of any lot, less what came back. */
  const taken = new Map<string, { place: string; units: number }[]>();
  const add = (m: Map<string, number>, k: string, n: number) =>
    m.set(k, round((m.get(k) ?? 0) + n));
  const priced = new Set<string>();
  const tell = (key: string, e: UnitEvent) => {
    out.set(key, [...(out.get(key) ?? []), e]);
  };

  /** Lines of a bill or a debit note, at what the company's books have. */
  const atPrices = (name: string, its: { units: number; rate: number }[]) =>
    its.map(({ units, rate }) => ({
      units,
      price: rate * (rates.get(name) ?? 1),
    }));
  for (const name of bills)
    steps.push({
      at: times.get(name) ?? '',
      run: async () => {
        for (const [key, all] of await billedLinesOf(fyo, name, account)) {
          if (!out.has(key)) continue;
          const units = all.reduce((a, l) => a + l.units, 0);
          const each = all.map(({ row, units, rate }) => ({
            row,
            units,
            price: rate * rates.get(name)!,
          }));
          // Issue 358: after goods went back at their own line's price, one
          // line isn't for units at the receipt's average price either.
          const isOne = all.length === 1 && !priced.has(key);
          const lines = isOne ? {} : { lines: each };
          const day = days.get(name);
          openLess(key, each);
          if (!notes.length) {
            tell(key, { kind: 'bill', units, of: name, day, each, ...lines });
            add(open, key, -units);
            continue;
          }
          // As receiptBilling.billUnits: those without a part of a bill first.
          const never = Math.min(units, Math.max(0, open.get(key) ?? 0));
          const again = Math.min(units - never, reopened.get(key) ?? 0);
          add(open, key, -never);
          add(reopened, key, -again);
          const placed = {
            units: never + again,
            asked: units,
            again,
            each,
            ...lines,
          };
          tell(key, { kind: 'bill', ...placed, of: name, day });
        }
      },
    });
  for (const name of notes)
    steps.push({
      at: times.get(name) ?? '',
      run: async () => {
        if (opts.byPrice) {
          for (const [key, its] of await billedLinesOf(fyo, name, account))
            tell(key, {
              kind: 'note',
              units: round(its.reduce((a, l) => a + l.units, 0)),
              each: atPrices(name, its),
              of: name,
            });
          return;
        }
        const told = await noteUnits(fyo, name, read);
        // Of a bill that put nothing on the goods, it posted nothing there.
        // Nor for goods that had all gone back: that is known by line only.
        const lines = await billedLinesOf(fyo, name, account);
        const eachOf = (key: string) => ({
          each: atPrices(name, lines.get(key) ?? []),
        });
        for (const [key] of lines)
          if (told.has(key)) continue;
          else if (
            (opts.byLine && out.get(key)?.some(isByLine)) ||
            out.get(key)?.some(isBackByLine) ||
            (hasPrices(out.get(key) ?? []) &&
              (isAllBack(out.get(key)!, eachOf(key).each, least) ||
                !(await isOnGoods(fyo, name, key))))
          )
            tell(key, {
              kind: 'note',
              units: 0,
              ...eachOf(key),
              of: name,
              day: days.get(name),
            });
          else unknown.add(key);
        for (const [key, n] of told) {
          if (n.unknown) unknown.add(key);
          const { gone: units, issued, made } = n;
          tell(key, {
            kind: 'note',
            units,
            ...eachOf(key),
            of: name,
            posted: { issued, made },
            day: days.get(name),
          });
          add(reopened, key, units);
        }
      },
    });
  // Issue 358: a line's value is rounded once, so two lines of one price can
  // come out a little apart per unit. They have the first one's.
  const isAverage = valuationMethodOf(fyo) !== 'FIFO';
  const came = new Map<string, { price: number; units: number }[]>();
  const priceOf = (key: string, value: number, units: number) => {
    const price = value / units;
    const its = came.get(key) ?? [];
    came.set(key, its);
    const same = its.find(
      (x) =>
        Math.abs(x.price - price) < 0.49 * least * (1 / x.units + 1 / units)
    );
    if (!same) its.push({ price, units });
    return same?.price ?? price;
  };
  for (const e of entries) {
    const key = `${e.item}\u0000${e.batch}`;
    const at = (lot: string) => stockPlace(e.location, lot);
    const id = (lot: string) => `${key}\u0000${at(lot)}`;
    const movement =
      e.referenceType === ModelNameEnum.StockMovement
        ? movements.get(e.referenceName)
        : undefined;
    const comesIn = () => {
      if (sourceOf(e.referenceType, e.referenceName) === own) {
        const price = priceOf(key, e.value.float, e.quantity);
        tell(key, {
          kind: 'in',
          place: at(own),
          units: e.quantity,
          price,
          day: e.date,
        });
        add(held, id(own), e.quantity);
        add(kept, key, e.quantity);
        add(open, key, e.quantity);
        const its = openAt.get(key) ?? [];
        const same = its.find((x) => x.price === price);
        if (same) same.units = round(same.units + e.quantity);
        else openAt.set(key, [...its, { price, units: e.quantity }]);
      } else if (e.referenceType === ModelNameEnum.Shipment) {
        const sale = returns.get(e.referenceName) ?? '';
        // Issue 426: brought to another place than they were sold from: a lot
        // of their own there. What the sale took last comes back first.
        const lot = sourceOf(e.referenceType, e.referenceName);
        let left =
          e.lots?.length || !opts.byPrice || !isAverage ? 0 : e.quantity;
        for (const x of [
          ...(taken.get(`${sale}\u0000${key}`) ?? []),
        ].reverse()) {
          const units = Math.min(left, x.units);
          if (!(units > 0)) continue;
          x.units = round(x.units - units);
          left = round(left - units);
          const by = outOf(sale, x.place);
          const its = Math.min(units, sold.get(key + by) ?? 0);
          if (!(its > 0)) continue;
          tell(key, {
            kind: 'back',
            place: at(lot),
            units: its,
            from: SOLD,
            by,
            with: lot,
            day: e.date,
          });
          add(sold, key + by, -its);
          add(held, id(lot), its);
        }
        const comesBack = (source: string, place: string, n: number) => {
          const by = outOf(sale, place);
          const units = Math.min(n, sold.get(key + by) ?? 0);
          if (!(units > 0)) return;
          tell(key, {
            kind: 'back',
            place: at(source),
            units,
            from: SOLD,
            by,
            with: lot,
            day: e.date,
          });
          add(sold, key + by, -units);
          add(held, id(source), units);
        };
        for (const l of e.lots ?? []) {
          const its = taken.get(`${sale}\u0000${key}`) ?? [];
          let short = l.quantity;
          const takes = (x: { units: number }) => {
            const units = Math.min(short, x.units);
            x.units = round(x.units - units);
            short = round(short - units);
            return units;
          };
          const mine = its.filter((x) => x.place === at(l.source));
          const isPriced = opts.byPrice && isAverage;
          for (const x of isPriced ? mine : mine.slice(0, 1)) takes(x);
          comesBack(l.source, at(l.source), l.quantity);
          // Issue 426: an earlier return to another place has had some of
          // those: then it is others of the sale that come back here.
          if (!isPriced || !mine.length) continue;
          for (const x of [...its].reverse())
            comesBack(l.source, x.place, takes(x));
        }
      } else if (movement) {
        const lot = sourceOf(ModelNameEnum.StockMovement, e.referenceName);
        let left = e.quantity;
        for (const c of carried.get(`${e.referenceName}\u0000${key}`) ?? []) {
          const units = Math.min(left, c.units);
          if (!(units > 0)) continue;
          tell(key, {
            kind: 'move',
            place: c.place,
            units,
            to: at(lot),
            day: e.date,
          });
          add(held, id(lot), units);
          c.units = round(c.units - units);
          left = round(left - units);
        }
      }
    };
    let went = rests.get(restKey(e))?.from ?? SOLD;
    const goesOut = () => {
      if (e.lot) {
        // A return to the supplier: units without a bill first.
        if (sourceOf(ModelNameEnum.PurchaseReceipt, e.lot) !== own) {
          // Issue 404: at average cost, another receipt's goods went back when
          // it had no more here: these stand for some that were sold.
          for (const l of e.others && isSinceRest(e) ? e.others : []) {
            const units = Math.min(l.quantity, held.get(id(l.source)) ?? 0);
            if (!(units > 0)) continue;
            const place = at(l.source);
            const by = outOf(e.referenceName, place);
            tell(key, { kind: 'out', place, units, to: SOLD, by, day: e.date });
            add(held, id(l.source), -units);
          }
          return;
        }
        if (opts.byPrice) {
          const its = e.lots?.find((l) => l.own);
          const units = its && { at: its.rest ?? [], ...its.own };
          tell(key, {
            kind: 'returned',
            place: at(own),
            units: -e.quantity,
            of: e.referenceName,
            cost: -e.value.float,
            ...(units ? { own: units, atOwn: true } : {}),
          });
          add(held, id(own), e.quantity);
          return;
        }
        // Those a note took off come first, with their part (issue 323).
        const noted = notes.length
          ? (e.lots ?? []).reduce((a, l) => a + (l.noted ?? 0), 0)
          : 0;
        const itsPart = e.lots?.find((l) => l.own);
        // Issue 355: by the price of its line, not by their number.
        const others = round(Math.max(0, -e.quantity - noted));
        const price = itsPart?.own?.price;
        const isTold = price !== undefined && openAt.has(key);
        if (!isTold) openAt.delete(key);
        const ofIts =
          isTold && openLess(key, [{ units: others, price: Number(price) }]);
        if (itsPart?.never !== undefined && itsPart.never !== ofIts)
          openAt.delete(key);
        // Not more billed ones than there are, whatever price it says.
        const most = Math.max(0, (kept.get(key) ?? 0) - (open.get(key) ?? 0));
        const never =
          itsPart?.never ??
          (typeof ofIts === 'number'
            ? Math.max(ofIts, round(others - most))
            : Math.min(others, Math.max(0, open.get(key) ?? 0)));
        add(kept, key, e.quantity);
        // Issue 404: it says more than were open: a note took those off their
        // bill after they had gone (NeverBilled.offTheirBill).
        const says = (e.lots ?? []).reduce((a, l) => a + (l.never ?? 0), 0);
        const off = !itsPart
          ? Math.min(
              Math.max(0, round(says - never)),
              reopened.get(key) ?? 0,
              round(others - never)
            )
          : 0;
        const billed = round(-e.quantity - noted - never - off);
        const marked = e.lots?.some((l) => l.never !== undefined);
        // Issue 358: at its own line's price, with the units it names.
        if (itsPart) priced.add(key);
        const its = e.lots?.find((l) => l.at)?.at;
        // Those that no bill was for are the first of them (issue 355).
        const [ofNever, ofBilled] = cutAt(itsPart?.rest ?? [], never);
        const isNamed = !!itsPart?.rest && (!noted || !!its);
        const from = {
          place: at(own),
          day: e.date,
          apart: marked || named.has(id(own)),
          // Not marked: at the receipt's average price (valuation.ts).
          atOwn: marked || !!itsPart,
        };
        const old = !marked;
        const of = e.referenceName;
        const settled =
          price === undefined ? settledAt(e, noted, billed) : undefined;
        tell(key, {
          kind: 'billedBack',
          units: noted,
          noted: true,
          of,
          ...(price === undefined ? {} : { byLine: true, linePrice: price }),
          ...(its ? { at: its } : {}),
          ...from,
        });
        tell(key, {
          kind: 'returned',
          // Issue 379: together (NeverBilled.eventsOf).
          units: isAverage ? never : round(never + off),
          old,
          of,
          ...(isNamed
            ? { own: { at: withoutThose(ofNever, its ?? []), ...itsPart.own } }
            : itsPart?.own && isAverage
            ? { own: { at: [], ...itsPart.own } }
            : {}),
          ...from,
        });
        tell(key, {
          kind: 'billedBack',
          units: billed,
          of,
          ...(price === undefined ? {} : { byLine: true }),
          ...(price === undefined ? {} : { price }),
          ...(isNamed
            ? { at: withoutThose(ofBilled, [...(its ?? []), ...ofNever]) }
            : {}),
          ...from,
          ...(settled ? { settled } : {}),
        });
        if (off && isAverage)
          tell(key, { kind: 'returned', units: off, old, of, ...from });
        add(reopened, key, -off);
        add(held, id(own), e.quantity);
        add(open, key, -never);
        return;
      }
      // Before its lots were recorded: it may have been these units.
      if (
        !e.lots?.length &&
        [...held].some(([k, n]) => n > 0 && k.startsWith(`${key}\u0000`))
      )
        unknown.add(key);
      for (const l of e.lots ?? []) {
        if (e.referenceType === ModelNameEnum.Shipment) {
          const k = `${e.referenceName}\u0000${key}`;
          const its = { place: at(l.source), units: l.quantity };
          taken.set(k, [...(taken.get(k) ?? []), its]);
        }
        const units = Math.min(l.quantity, held.get(id(l.source)) ?? 0);
        if (!(units > 0)) continue;
        const place = at(l.source);
        add(held, id(l.source), -units);
        if (movement?.type === MovementTypeEnum.MaterialTransfer) {
          const k = `${e.referenceName}\u0000${key}`;
          carried.set(k, [...(carried.get(k) ?? []), { place, units }]);
          continue;
        }
        if (e.referenceType === ModelNameEnum.Shipment)
          add(sold, key + outOf(e.referenceName, place), units);
        let to = SOLD;
        if (movement?.type === MovementTypeEnum.MaterialIssue) {
          const issued = issuedOf(movement, e);
          if (issued.account)
            to = issuedPlace({ ...issued, account: issued.account });
        } else if (movement) to = madePlace(e.referenceName);
        went = to;
        const by = outOf(e.referenceName, place);
        tell(key, { kind: 'out', place, units, to, by, day: e.date });
      }
    };
    const settlesAll = () => {
      // Moved goods take along what they are short of.
      const isMove = movement?.type === MovementTypeEnum.MaterialTransfer;
      if (opts.byPrice || isMove || !out.has(key) || !isEmptied(e)) return;
      tell(key, {
        kind: 'billedBack',
        units: 0,
        place: at(own),
        day: e.date,
        settled: { units: 0, from: went, all: true },
      });
    };
    steps.push({ at: e.created, run: e.quantity > 0 ? comesIn : goesOut });
    if (e.quantity < 0) steps.push({ at: e.created, run: settlesAll });
  }
  // In the order they posted; the rows of one document as the books have them.
  steps.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const s of steps) await s.run();
  for (const key of unknown) out.delete(key);
  if (!opts.byPrice && !isAverage)
    for (const [key, own] of out) await giveUnits(fyo, key, own, least);
  // Issue 355: those of its price that went back before a bill aren't here.
  if (!opts.byPrice && isAverage)
    for (const [key, own] of out) {
      const story = new OpenByPrice(least);
      const isMixed = hasPrices(own);
      const came = own.reduce((a, x) => (x.kind === 'in' ? a + x.units : a), 0);
      /** Freed by goods going back: a bill can be for as many more now. */
      let more = 0;
      for (const [i, e] of own.entries()) {
        if (e.kind !== 'bill') {
          const freed = story.add(e);
          if (freed && e.kind === 'returned' && isMixed) {
            e.freed = freed;
            more = round(more + freed);
          }
          // Units still in stock keep their part, unless it posted other lines'.
          if (freed && e.kind === 'note' && e.of) {
            const load = fyo.doc.getDoc(type, e.of);
            if ((await storedSwaps(await load)).length) e.freed = freed;
          }
          continue;
        }
        const { back } = story.bill(e.each ?? []);
        const n = back.reduce((a, x) => a + x, 0);
        const asked = e.asked ?? e.units;
        const extra = Math.min(more, round(asked - e.units));
        if (extra > 0) {
          more = round(more - extra);
          Object.assign(e, { units: round(e.units + extra), asked });
        }
        if (n > 0 && asked < came)
          Object.assign(e, {
            units: Math.min(e.units, round(asked - n)),
            asked,
          });
        if (isMixed && (await isPostedEven(fyo, key, own.slice(0, i), e)))
          e.isEven = true;
      }
    }
  return out;
}

/**
 * Issue 355: first in, first out, which units each bill for some of them is
 * for, where its lines' prices tell. One from before the rule has others:
 * those stay as `BillParts` places them.
 */
async function giveUnits(
  fyo: Fyo,
  key: string,
  events: UnitEvent[],
  least: number
): Promise<void> {
  if (!hasPrices(events)) return;
  const story = LineStory.byItsPrices(least);
  for (const e of events) {
    if (e.kind === 'bill' && e.each && e.of) {
      const { of, each } = e;
      const isIts = (x: BillOn[] | null) =>
        x && isPostedOn(fyo, of, key, each, x);
      let on = story.byPrice(each);
      if (on && !(await isIts(on))) {
        // An earlier bill was cancelled since: its own rows say which.
        const rows = await rowsByLine(fyo, of, key, each);
        on = rows && story.byPrice(each, rows);
        if (!(await isIts(on))) on = null;
      }
      if (on) {
        const units = round(
          on
            .flatMap(({ placed }) => [
              ...[...placed.stock.values()].map((s) => s.units),
              ...[...placed.gone.values()].map((g) => g.units),
            ])
            .reduce((a, n) => a + n, 0)
        );
        const asked = round(e.each.reduce((a, l) => a + l.units, 0));
        Object.assign(e, { on, lines: e.each, units, asked });
      }
    }
    if (!story.add(e)) return;
    if (e.kind === 'note' && e.each) story.noteAt(e.each);
  }
}
