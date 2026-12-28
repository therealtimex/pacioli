/**
 * Issue 346: where a bill's VAT or discount goes when another bill of the same
 * receipt is posted: on the units that no bill is for yet (billParts.ts). For
 * a draft; a posted bill is read by what it posted.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { billedSome } from './averagePrices';
import { BillParts, madePlace, SOLD } from './billParts';
import { keptGoods } from './keptVat';
import { unplaced } from './lineUnits';
import { placesByLine, unitsByPrice } from './noteLines';
import type { BillOn, PlacedBill, UnitEvent } from './billParts';
import {
  issuedPlace,
  receiptEvents,
  stockPlace,
  stockPlaceOf,
} from './receiptEvents';
import { billUnits, EVERY_DAY, receiptBilling } from './receiptBilling';
import type { PostedNotes, ReceiptBilling } from './receiptBilling';
import {
  areNeverBilled,
  receiptDiscountParts,
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import type {
  PlacedAmount,
  ReceiptDiscountPart,
  ReceiptLineDiscount,
} from './receiptDiscount';
import { shareGone, unitsGone } from './receiptUnits';
import type { UnitsGone } from './receiptUnits';
import {
  decimalsOf,
  isSwap,
  parseLots,
  receiptRatesOf,
  sourceOf,
  valuationMethodOf,
} from './valuation';
import type { ReceivedAt, UnitsAt } from './valuation';

const units = (n: number) => Math.round(n * 1e6) / 1e6;
const keyOf = (l: { item?: unknown; batch?: unknown }) =>
  `${String(l.item ?? '')}\u0000${(l.batch as string) || ''}`;

/** Other standing bills of `receipt`; notes aside. */
export async function hasOtherBill(
  fyo: Fyo,
  receipt: string,
  except?: string
): Promise<boolean> {
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { backReference: receipt, submitted: true, cancelled: false },
  })) as { name: string; returnAgainst: string | null }[];
  return bills.some((b) => !b.returnAgainst && b.name !== except);
}

/** Goods that `receipt` has at more than one price (or lines rounded apart). */
export async function severalPrices(
  fyo: Fyo,
  receipt: string
): Promise<Set<string>> {
  const at = [...(await receiptRatesOf(fyo, receipt))];
  const each = (x: ReceivedAt) => x.value.float / x.units;
  return new Set(
    at.flatMap(([key, { each: its }]) =>
      its.some((x) => each(x) !== each(its[0])) ? [key] : []
    )
  );
}

export async function hasGoodsReturn(
  fyo: Fyo,
  receipt: string
): Promise<boolean> {
  const count = await fyo.db.count(ModelNameEnum.PurchaseReceipt, {
    filters: { returnAgainst: receipt, submitted: true, cancelled: false },
  });
  return count > 0;
}

/**
 * The parts of `lines` whose goods another bill of `receipt` is for, by line;
 * and first in, first out those of a first bill with several lines for the same
 * goods, each on units of its own (issue 337, lineUnits.ts).
 * None for the others, nor where what happened to the units can't be told
 * (inPartsUnknown refuses those), nor for goods whose sale kept the VAT of a
 * cancelled bill (issue 330): those post as before, and the draft says so.
 */
export async function partsBesideBills(
  invoice: Invoice,
  receipt: string,
  lines: ReceiptLineDiscount[],
  locations: Map<number, string>,
  toDate?: string,
  /** Issue 421: units of a line that the receipt doesn't have. */
  toCome = new Map<number, number>()
): Promise<Map<number, ReceiptDiscountPart[]>> {
  const { fyo } = invoice;
  const out = new Map<number, ReceiptDiscountPart[]>();
  const account = receivedNotBilledAccount(fyo);
  if (!account) return out;
  const method = valuationMethodOf(fyo);
  const least = 10 ** -decimalsOf(fyo);
  /** Of each line, those of its units that came, where that is told. */
  const cameOf = (index: number, l: { quantity?: number }) =>
    units(Math.abs(Number(l.quantity ?? 0)) - (toCome.get(index) ?? 0));
  const lineUnits = new Map<string, Map<number, number>>();
  for (const [index, l] of (invoice.items ?? []).entries())
    if (l.account === account)
      lineUnits.set(
        keyOf(l),
        (lineUnits.get(keyOf(l)) ?? new Map<number, number>()).set(
          index,
          cameOf(index, l)
        )
      );
  /** Issue 358: went back at their own line's price, so one line counts too. */
  const priced = new Set<string>();
  const isShared = (key: string) =>
    method === 'FIFO' &&
    ((lineUnits.get(key)?.size ?? 0) > 1 || priced.has(key));
  // Issue 355: a bill for some of those is for units at its lines' prices.
  const several = await severalPrices(fyo, receipt);
  const isBack =
    (method === 'FIFO' || several.size > 0) &&
    (await hasGoodsReturn(fyo, receipt));
  if (
    ![...lineUnits.keys()].some((k) => isShared(k) || several.has(k)) &&
    !(await hasOtherBill(fyo, receipt, invoice.name)) &&
    !(method === 'FIFO' && isBack)
  )
    return out;
  const items = [...new Set(lines.map((l) => l.item))];
  const events = await receiptEvents(fyo, receipt, items, {
    except: invoice.name,
    toDate,
    notes: true,
  });
  for (const [key, own] of events)
    if (own.some((e) => e.kind === 'returned' && e.own)) priced.add(key);
  const kept = await keptGoods(invoice, receipt);
  const byUnits = new Set<string>();
  /** At average cost, of each line: units that went back before it. */
  const wentBack = new Map<number, number>();
  /** Of a first bill: what each of its lines has. */
  const byLine = new Map<number, PlacedBill | null>();
  for (const [key, own] of events) {
    if (kept.has(key)) continue;
    const lines = lineUnits.get(key);
    const each = [...(lines ?? [])].map(([index, units]) => ({
      units,
      price:
        (invoice.items![index].rate?.float ?? 0) * (invoice.exchangeRate || 1),
    }));
    const on =
      method === 'FIFO' && lines && several.has(key)
        ? unitsByPrice(own, each, least)
        : null;
    if (method !== 'FIFO' && lines && several.has(key)) {
      // Issue 355: at average cost only how many of them are here.
      const { back } = billedSome(own, each, least);
      const sum = (list: number[]) => units(list.reduce((a, n) => a + n, 0));
      const came = sum(own.map((e) => (e.kind === 'in' ? e.units : 0)));
      if (sum(back) > 0 && sum(each.map((l) => l.units)) < came) {
        [...lines.keys()].forEach((index, i) => wentBack.set(index, back[i]));
        byUnits.add(key);
      }
    }
    if (on) {
      byUnits.add(key);
      [...lines!.keys()].forEach((index, i) => byLine.set(index, on[i].placed));
      continue;
    }
    if (!own.some((e) => e.kind === 'bill')) {
      if (method !== 'FIFO' && lines && several.has(key)) {
        const count = (its: number[]) => units(its.reduce((a, n) => a + n, 0));
        const came = count(own.map((e) => (e.kind === 'in' ? e.units : 0)));
        if (count(each.map((l) => l.units)) < came) byUnits.add(key);
      }
      if (!lines || !isShared(key)) continue;
      const all = BillParts.of(method, own).parts.add({
        kind: 'bill',
        units: units(each.reduce((a, l) => a + l.units, 0)),
      });
      const its = all && placesByLine(own, all, each, least);
      if (!its) continue;
      byUnits.add(key);
      [...lines.keys()].forEach((index, i) => byLine.set(index, its[i]));
      continue;
    }
    if (
      !own.some((e) => e.kind === 'note') ||
      (await isByUnits(invoice, receipt, key, events))
    )
      byUnits.add(key);
  }
  const beside = (key: string) => byUnits.has(key);
  const wanted = new Map(lines.map((l) => [l.index, l]));
  if (!lines.some((l) => beside(keyOf(invoice.items?.[l.index] ?? {}))))
    return out;

  const gone = await unitsGone(fyo, receipt, items, toDate);
  const day =
    storedCalendarDate(invoice.date as Date) ??
    String(invoice.date ?? '').slice(0, 10);
  const story = new Map<string, BillParts>();
  const without = new Map<string, number>();
  // Issue 337: at average cost its lines are for the same units.
  const here = (index: number, l: { quantity?: number }) =>
    units(cameOf(index, l) - (wentBack.get(index) ?? 0));
  const asOne = new Map<string, { units: number; placed: PlacedBill | null }>();
  if (method !== 'FIFO')
    for (const [index, l] of (invoice.items ?? []).entries()) {
      const key = keyOf(l);
      if (l.account !== account || !beside(key)) continue;
      const at = asOne.get(key) ?? { units: 0, placed: null };
      at.units += here(index, l);
      asOne.set(key, at);
    }
  // Every line counts, also one that puts nothing on the goods.
  for (const [index, l] of (invoice.items ?? []).entries()) {
    const key = keyOf(l);
    if (l.account !== account || !beside(key)) continue;
    const parts =
      story.get(key) ?? BillParts.of(method, events.get(key)!).parts;
    story.set(key, parts);
    const asked = Math.abs(Number(l.quantity ?? 0));
    if (isShared(key) && !without.has(key))
      without.set(
        key,
        unplaced(events.get(key)!, [...lineUnits.get(key)!.values()])
      );
    const came = cameOf(index, l);
    const none = Math.min(came, without.get(key) ?? 0);
    without.set(key, units((without.get(key) ?? 0) - none));
    const all = asOne.get(key);
    if (all)
      all.placed ??= parts.add({
        kind: 'bill',
        units: all.units,
        day,
        isEven: several.has(key),
      });
    const placed =
      byLine.get(index) ??
      (all
        ? all.units
          ? all.placed && shareOf(all.placed, here(index, l) / all.units)
          : NOWHERE
        : none >= came
        ? NOWHERE
        : parts.add({ kind: 'bill', units: units(came - none), day }));
    const line = wanted.get(index);
    if (!placed || !line) continue;
    out.set(
      index,
      partsOf(fyo, receipt, line, placed, {
        key,
        asked,
        gone,
        fifo: method === 'FIFO',
        location: locations.get(index) ?? '',
      })
    );
  }
  return out;
}

/** Of a line whose units all went back: what is on them stays on 3389. */
const NOWHERE: PlacedBill = { stock: new Map(), gone: new Map() };

/** A line's share of the units its bill is for. */
const shareOf = (all: PlacedBill, share: number): PlacedBill => {
  const part = (n: number) => units(n * share);
  return {
    stock: new Map(
      [...all.stock].map(([place, s]) => [
        place,
        {
          units: part(s.units),
          runs: s.runs.map((r) => ({ ...r, billed: part(r.billed) })),
        },
      ])
    ),
    gone: new Map(
      [...all.gone].map(([place, g]) => [
        place,
        {
          units: part(g.units),
          outs: new Map([...g.outs].map(([by, n]) => [by, part(n)])),
        },
      ])
    ),
  };
};

/** What one line of `asked` units puts in each place. */
export function partsOf(
  fyo: Fyo,
  receipt: string,
  line: Pick<ReceiptLineDiscount, 'index' | 'row' | 'item' | 'discount'> &
    Partial<ReceiptLineDiscount>,
  placed: PlacedBill,
  by: {
    key: string;
    asked: number;
    gone: UnitsGone;
    fifo: boolean;
    /** The receipt's place, for what is on no stock. */
    location: string;
  }
): ReceiptDiscountPart[] {
  const zero = fyo.pesa(0);
  const decimals = decimalsOf(fyo);
  const share = (whole: Money, n: number, of: number) =>
    n >= of
      ? whole
      : roundHalfAwayFromZero(whole.mul(String(n)).div(String(of)), decimals);
  const [, batch] = by.key.split('\u0000');
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const part = (location: string, more: Partial<ReceiptDiscountPart>) => ({
    index: line.index,
    row: line.row,
    item: line.item,
    location,
    batch,
    receipt,
    units: 0,
    left: 0,
    discount: zero,
    inStock: zero,
    sold: zero,
    back: zero,
    ...(line.raised ? { raised: true } : {}),
    ...(line.came ? { vatByLine: true as const } : {}),
    ...(line.raised && line.discount.isZero() ? { even: true } : {}),
    ...more,
  });

  // The last place takes what rounding leaves.
  let leftUnits = by.asked;
  let rest = line.discount;
  const take = (n: number) => {
    const amount = share(rest, n, leftUnits);
    leftUnits = units(leftUnits - n);
    rest = rest.sub(amount);
    return amount;
  };
  const out: ReceiptDiscountPart[] = [];
  for (const [place, at] of placed.stock) {
    const { location, lot } = stockPlaceOf(place);
    const amount = take(at.units);
    let toGo = amount;
    let open = at.units;
    const rows: PlacedAmount[] = [];
    const add = (n: number, runs: typeof at.runs) => {
      const value = share(toGo, n, open);
      toGo = toGo.sub(value);
      open = units(open - n);
      rows.push({
        units: n,
        amount: value,
        ...(by.fifo
          ? {
              at: runs.map(({ behind, units, back }) => ({
                behind,
                units,
                ...(back ? { back } : {}),
              })),
            }
          : {}),
      });
    };
    // A unit billed in part has another amount than the whole ones.
    const whole = at.runs.filter((r) => !by.fifo || r.billed >= r.units);
    if (whole.length)
      add(
        by.fifo ? units(whole.reduce((a, r) => a + r.units, 0)) : at.units,
        whole
      );
    for (const r of at.runs) if (!whole.includes(r)) add(r.billed, [r]);
    out.push(
      part(location, {
        units: at.units,
        left: at.units,
        discount: amount,
        inStock: amount,
        placed: rows,
        ...(lot === own ? {} : { lot }),
      })
    );
  }
  const away = units(
    [...placed.gone.values()].reduce((a, g) => a + g.units, 0)
  );
  if (away > 0 || leftUnits > 0) {
    const sold = take(away);
    // Billed beyond what came in: it stays on the account.
    const back = rest;
    const { issued, made } = shareGone(
      fyo,
      onlyPlaced(by.gone, by.key, placed),
      by.key,
      away,
      sold
    );
    // The same part as `readByLine` (receiptDiscount.ts) reads it from.
    const [own] = out
      .filter((p) => !p.lot)
      .sort((a, b) => (a.location < b.location ? -1 : 1));
    const to = own ?? out[out.push(part(by.location, {})) - 1];
    // Parts of a unit: what rounding leaves isn't goods.
    if (away + leftUnits > 1e-5) to.units = units(to.units + away + leftUnits);
    to.discount = to.discount.add(sold).add(back);
    to.sold = sold;
    to.back = back;
    if (issued.length) to.issued = issued;
    if (made.length) to.made = made;
  }
  return out;
}

/** Of the units gone, those this bill is for, in the order of places. */
export function onlyPlaced(gone: UnitsGone, key: string, placed: PlacedBill) {
  const at = (place: string) => placed.gone.get(place)?.units ?? 0;
  const issued = (gone.issued.get(key) ?? []).map((x) => ({
    ...x,
    units: at(issuedPlace(x)),
  }));
  const made = (gone.made.get(key) ?? []).map((x) => ({
    ...x,
    units: at(madePlace(x.movement)),
  }));
  return {
    ...gone,
    issued: new Map([[key, issued]]),
    made: new Map([[key, made]]),
  };
}

/**
 * Whether a bill of `key`'s goods beside another can't be placed: what
 * happened to the units isn't in the books, or an earlier bill has its part
 * elsewhere than the rule puts it (posted before issue 346).
 */
export async function inPartsUnknown(
  invoice: Invoice,
  receipt: string,
  keys: string[],
  storedParts: (bill: string) => Promise<ReceiptDiscountPart[]>
): Promise<string | null> {
  const { fyo } = invoice;
  const items = [...new Set(keys.map((k) => k.split('\u0000')[0]))];
  const events = await receiptEvents(fyo, receipt, items, {
    except: invoice.name,
    notes: true,
  });
  for (const key of keys) {
    const own = events.get(key);
    if (!own) return key;
    if (!(await markAsPlaced(fyo, own, key, storedParts))) return key;
  }
  return null;
}

/**
 * Whether each bill in `events` posted where the rule puts it. Also **marks**
 * in `events` a first bill posted before issue 358, whose lines have the units
 * in their order (`inOrder`). So a story of posted bills (LineStory,
 * placesByLine) needs this first, with the same `events`.
 */
export async function markAsPlaced(
  fyo: Fyo,
  events: UnitEvent[],
  key: string,
  storedParts: (bill: string) => Promise<ReceiptDiscountPart[]>
): Promise<boolean> {
  const method = valuationMethodOf(fyo);
  const story = new BillParts(method);
  for (const [i, e] of events.entries()) {
    const placed = story.add(e);
    if (e.kind !== 'bill' || !placed || !e.of) continue;
    const own = (await storedParts(e.of)).filter((p) => keyOf(p) === key);
    // Units billed beyond what came in are in no place.
    const n = [...placed.stock.values(), ...placed.gone.values()].reduce(
      (a, x) => a + x.units,
      0
    );
    if (own.every((p) => p.discount.sub(p.back).isZero()) || !(n > 0)) continue;
    // Issue 337: first in, first out each line is for units of its own.
    const before = events.slice(0, i);
    const { lines } = e;
    const placesOf = (inOrder?: boolean) =>
      method === 'FIFO' && lines && !e.again
        ? linePlaces(
            { method, least: 10 ** -decimalsOf(fyo) },
            before,
            { ...e, inOrder },
            lines,
            placed
          )
        : null;
    const isRight = (its: ReturnType<typeof placesOf>) =>
      isOnPlaces(fyo, own, placed, its, n);
    let its = placesOf(e.inOrder);
    const other = e.inOrder ? null : placesOf(true);
    if (its && other && textOf(its) !== textOf(other)) {
      const posted = await postedUnits(fyo, e.of, key);
      const isOn = (x: LinePlaces[]) =>
        isRight(x) &&
        isOnRuns(
          posted,
          new Map(
            x.map((l) => {
              const has = own.some(
                (p) => p.row === l.row && !p.discount.isZero()
              );
              return [l.row, has ? l.runs : null];
            })
          )
        );
      if (!isOn(its) && (isOn(other) || (!isRight(its) && isRight(other)))) {
        e.inOrder = true;
        its = other;
      }
    }
    if (!isRight(its)) return false;
  }
  return !story.unsure;
}

/**
 * Issue 355: whether a posted bill for some of goods at several prices, at
 * average cost, is on every unit alike (`isEven`). Before that rule its units
 * were those in stock first. Where both are the same, it is.
 */
export async function isPostedEven(
  fyo: Fyo,
  key: string,
  before: UnitEvent[],
  e: UnitEvent & { kind: 'bill' }
): Promise<boolean> {
  const placedAs = (isEven: boolean) =>
    BillParts.of('MovingAverage', before).parts.add({ ...e, isEven });
  const [even, first] = [placedAs(true), placedAs(false)];
  if (!even || !first || !e.of) return true;
  const textOf = (p: PlacedBill) =>
    JSON.stringify([
      [...p.stock].map(([at, x]) => [at, units(x.units)]),
      [...p.gone].map(([at, x]) => [at, units(x.units)]),
    ]);
  if (textOf(even) === textOf(first)) return true;
  const bill = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    e.of
  )) as Invoice;
  const own = (await receiptDiscountParts(bill)).filter(
    (p) => keyOf(p) === key
  );
  if (own.every((p) => p.discount.sub(p.back).isZero())) return true;
  return isOnPlaces(fyo, own, even, null, e.units);
}

const textOf = (lines: LinePlaces[]) =>
  JSON.stringify(
    lines.map((l) => [
      [...l.at],
      [...l.runs].map(([p, r]) => [p, unitsText(r)]),
    ])
  );

/** Whether the amounts of a posted bill are where its units are. */
function isOnPlaces(
  fyo: Fyo,
  own: ReceiptDiscountPart[],
  placed: PlacedBill,
  lines: LinePlaces[] | null,
  n: number
): boolean {
  const sum = (of: (p: ReceiptDiscountPart) => Money) =>
    own.reduce((a, p) => a.add(of(p)), fyo.pesa(0));
  const all = sum((p) => p.discount).sub(sum((p) => p.back));
  const amountOf = (row: string) =>
    own.reduce((a, p) => (p.row === row ? a.add(p.discount) : a), fyo.pesa(0));
  const right = (its: number, places: string[]) =>
    lines
      ? lines.reduce(
          (a, l) =>
            a.add(
              amountOf(l.row)
                .mul(String(places.reduce((x, p) => x + (l.at.get(p) ?? 0), 0)))
                .div(String(l.units))
            ),
          fyo.pesa(0)
        )
      : all.mul(String(its)).div(String(n));
  const near = (amount: Money, its: number, places: string[]) =>
    amount
      .sub(right(its, places))
      .abs()
      .lte(2 + own.length);
  for (const location of new Set(
    [...placed.stock.keys()].map((p) => stockPlaceOf(p).location)
  )) {
    const mine = [...placed.stock.keys()].filter(
      (p) => stockPlaceOf(p).location === location
    );
    const here = mine.reduce((a, p) => a + placed.stock.get(p)!.units, 0);
    const there = sum((p) =>
      p.location === location ? p.inStock : fyo.pesa(0)
    );
    if (!near(there, here, mine)) return false;
  }
  const issued = own.flatMap((p) => p.issued ?? []);
  let used = 0;
  for (const [place, g] of placed.gone) {
    if (place === SOLD || place.startsWith('["made"')) continue;
    used += g.units;
    const there = issued
      .filter((x) => issuedPlace(x) === place)
      .reduce((a, x) => a.add(x.amount), fyo.pesa(0));
    if (!near(there, g.units, [place])) return false;
  }
  if (!used && issued.length && ![...placed.gone.keys()].some(isMade))
    return false;
  return true;
}

/** Units in a lot, those next to each other as one. */
export function unitsText(runs: UnitsAt[]): string {
  const out: UnitsAt[] = [];
  const of = (r: UnitsAt) => r.back ?? '';
  for (const r of [...runs].sort((a, b) =>
    of(a) === of(b) ? a.behind - b.behind : of(a) < of(b) ? -1 : 1
  )) {
    const last = out[out.length - 1];
    if (
      last &&
      of(last) === of(r) &&
      Math.abs(last.behind + last.units - r.behind) < 1e-6
    )
      last.units += r.units;
    else out.push({ ...r });
  }
  return out
    .map((r) => [of(r), r.behind.toFixed(4), r.units.toFixed(4)].join())
    .join(';');
}

/** By line of a bill, and place; null: a line that put nothing on them. */
export type RunsByLine = Map<string, Map<string, UnitsAt[]> | null>;

/**
 * By line and place, the units that a posted bill's stock entries are on. Null
 * when they don't name any: before issue 337 the VAT of all lines was on the
 * units that came in last.
 */
export async function postedUnits(
  fyo: Fyo,
  bill: string,
  key: string
): Promise<Map<string, UnitsAt[]> | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'location', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: bill,
      quantity: ['in', [0]],
    },
  })) as Record<string, unknown>[];
  const posted = new Map<string, UnitsAt[]>();
  for (const r of rows) {
    if (keyOf(r) !== key) continue;
    // Issue 358: what it moved between the lines' goods is on no units of it.
    if (isSwap(parseLots(r.lots))) continue;
    for (const l of parseLots(r.lots) ?? []) {
      if (!l.at || !l.line) return null;
      const k = lineAt(l.line, stockPlace(String(r.location), l.source));
      posted.set(k, [...(posted.get(k) ?? []), ...l.at]);
    }
  }
  return posted;
}

const lineAt = (line: string, place: string) => `${line}\u0000${place}`;

/** Whether those are just the units of `lines`. */
export function isOnRuns(
  posted: Map<string, UnitsAt[]> | null,
  lines: RunsByLine
): boolean {
  if (!posted) return false;
  let count = 0;
  for (const [line, places] of lines)
    for (const [place, runs] of places ?? []) {
      const its = posted.get(lineAt(line, place));
      if (!its || unitsText(its) !== unitsText(runs)) return false;
      count++;
    }
  return count === posted.size;
}

/**
 * Issue 355: whether what a posted bill put on goods is on those units. Also
 * when it put nothing anywhere: then nothing says otherwise.
 */
export async function isPostedOn(
  fyo: Fyo,
  bill: string,
  key: string,
  lines: { row: string }[],
  on: BillOn[]
): Promise<boolean> {
  const doc = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    bill
  )) as Invoice;
  const put = new Set(
    (await receiptLineDiscounts(doc))
      .filter((l) => !l.discount.isZero())
      .map((l) => l.row)
  );
  const its = new Map<string, UnitsAt[]>();
  for (const [i, { row }] of lines.entries())
    if (put.has(row))
      for (const [place, { runs }] of on[i].placed.stock)
        its.set(place, [...(its.get(place) ?? []), ...runs]);
  if (![...lines].some((l) => put.has(l.row))) return true;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'location', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: bill,
      quantity: ['in', [0]],
    },
  })) as Record<string, unknown>[];
  const posted = new Map<string, UnitsAt[]>();
  for (const r of rows) {
    const lots = parseLots(r.lots) ?? [];
    if (keyOf(r) !== key || isSwap(lots)) continue;
    for (const l of lots) {
      if (!l.at) return false;
      const place = stockPlace(String(r.location), l.source);
      posted.set(place, [...(posted.get(place) ?? []), ...l.at]);
      const i = lines.findIndex((x) => x.row === l.line);
      if (l.line && i < 0) return false;
      const mine = i < 0 ? l.at : on[i].placed.stock.get(place)?.runs ?? [];
      if (!l.at.every((r) => isWithin(r, mine))) return false;
    }
  }
  return (
    posted.size === its.size &&
    [...its].every(
      ([place, runs]) => unitsText(posted.get(place) ?? []) === unitsText(runs)
    )
  );
}

/** Issue 355: the units in stock that a posted bill's rows name, by line. */
export async function rowsByLine(
  fyo: Fyo,
  bill: string,
  key: string,
  lines: { row: string }[]
): Promise<Map<number, Map<string, UnitsAt[]>> | null> {
  const posted = await postedUnits(fyo, bill, key);
  if (!posted?.size) return null;
  const out = new Map<number, Map<string, UnitsAt[]>>();
  for (const [at, runs] of posted) {
    const [row, place] = [
      at.split('\u0000')[0],
      at.slice(at.indexOf('\u0000') + 1),
    ];
    const i = lines.findIndex((l) => l.row === row);
    if (i < 0) return null;
    out.set(i, (out.get(i) ?? new Map<string, UnitsAt[]>()).set(place, runs));
  }
  return out;
}

const isWithin = (r: UnitsAt, runs: UnitsAt[]) =>
  Math.abs(
    runs.reduce(
      (a, x) =>
        x.back === r.back
          ? a +
            Math.max(
              0,
              Math.min(r.behind + r.units, x.behind + x.units) -
                Math.max(r.behind, x.behind)
            )
          : a,
      0
    ) - r.units
  ) < 1e-6;

interface LinePlaces {
  row: string;
  units: number;
  /** How many of them are in each place, and which of those in stock. */
  at: Map<string, number>;
  runs: Map<string, UnitsAt[]>;
}

/**
 * How many units each line of a bill has in each place, as partsBesideBills
 * places them. A further bill's lines follow each other as the bills do.
 */
function linePlaces(
  { method, least }: { method: 'FIFO' | 'MovingAverage'; least: number },
  before: UnitEvent[],
  bill: UnitEvent & { kind: 'bill' },
  lines: { row: string; units: number; price?: number }[],
  placed: PlacedBill
): LinePlaces[] {
  const runsAt = (x: PlacedBill) =>
    new Map([...x.stock].map(([p, s]): [string, UnitsAt[]] => [p, s.runs]));
  const unitsAt = (x: PlacedBill) => [
    ...[...x.stock].map(([p, s]): [string, number] => [p, s.units]),
    ...[...x.gone].map(([p, g]): [string, number] => [p, g.units]),
  ];
  if (bill.on)
    return lines.map((l, i) => ({
      ...l,
      at: new Map(unitsAt(bill.on![i].placed)),
      runs: runsAt(bill.on![i].placed),
    }));
  if (before.some((e) => e.kind === 'bill')) {
    const { parts } = BillParts.of(method, before);
    let without = unplaced(
      before,
      lines.map((l) => l.units)
    );
    return lines.map((l) => {
      const none = Math.min(l.units, without);
      without = units(without - none);
      const n = units(l.units - none);
      const its = parts.add({ ...bill, units: n, lines: undefined });
      return {
        ...l,
        at: new Map(its ? unitsAt(its) : []),
        runs: its ? runsAt(its) : new Map<string, UnitsAt[]>(),
      };
    });
  }
  const its = placesByLine(before, placed, lines, least, bill.inOrder);
  return lines.map((l, i) => ({
    ...l,
    at: new Map(its ? unitsAt(its[i]) : []),
    runs: its ? runsAt(its[i]) : new Map<string, UnitsAt[]>(),
  }));
}

const isMade = (place: string) => place.startsWith('["made"');

/**
 * Issue 348: whether a new bill beside a debit note goes by the units: those
 * without a part of a bill, wherever they are, and last the noted ones still
 * in stock, which have theirs. For these it clears what the note left on goods
 * received, not yet invoiced. Not when the books don't tell the units, or the
 * bill has another VAT or discount for noted ones (issue 343 puts the
 * difference on the goods, loweredByNotes.ts).
 */
export async function isByUnits(
  invoice: Invoice,
  receipt: string,
  key: string,
  events?: Map<string, UnitEvent[]>,
  /** `receiptBilling` without `invoice`, when it was read already. */
  billing?: Map<string, ReceiptBilling>
): Promise<boolean> {
  const { fyo } = invoice;
  const [item] = key.split('\u0000');
  const except = invoice.name;
  events ??= await receiptEvents(fyo, receipt, [item], { except, notes: true });
  const own = events.get(key);
  if (!own) return false;
  const stored = async (name: string) =>
    receiptDiscountParts(
      (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice
    );
  if (!(await markAsPlaced(fyo, own, key, stored))) return false;
  if (await areNeverBilled(invoice, receipt, key)) return true;
  billing ??= await receiptBilling(fyo, receipt, EVERY_DAY, {
    schemaName: invoice.schemaName,
    name: except,
  });
  const s = billing.get(key);
  if (!s) return false;
  const asked = (invoice.items ?? [])
    .filter((l) => keyOf(l) === key)
    .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
  const { noted, off } = billUnits(fyo, { ...s }, asked);
  if (!(noted > 0)) return true;
  const its = (await receiptLineDiscounts(invoice))
    .filter((l) => keyOf(invoice.items?.[l.index] ?? {}) === key)
    .reduce((a, l) => a.add(l.discount), fyo.pesa(0));
  // To the smallest amount of the currency: `off` is rounded.
  const other = its.mul(String(noted)).div(String(asked)).sub(off).abs();
  return other.float <= 10 ** -decimalsOf(fyo);
}

/**
 * Per outflow (`outOf`), the units each bill of `receipt` is for, by the rule,
 * and those that a goods return put a part of a bill on, or that a debit note
 * took one off: document, then
 * `item\u0000batch`. At average cost a sale takes a part of the bills before
 * it, so its units aren't billed one after another. Without the goods of which
 * that can't be told.
 */
export async function goneByRule(
  fyo: Fyo,
  receipt: string,
  items: string[],
  read: PostedNotes
): Promise<Map<string, Map<string, Map<string, number>>>> {
  const events = await receiptEvents(fyo, receipt, items, {
    notes: true,
    read,
  });
  const out = new Map<string, Map<string, Map<string, number>>>();
  for (const [key, own] of events) {
    const parts = new BillParts(valuationMethodOf(fyo));
    if (BillParts.of(valuationMethodOf(fyo), own).parts.unsure) continue;
    for (const e of own) {
      const placed = parts.add(e);
      if (e.kind !== 'bill' && e.kind !== 'returned' && e.kind !== 'note')
        continue;
      if (!placed || !e.of) continue;
      const outs = new Map<string, number>();
      for (const g of placed.gone.values())
        for (const [by, n] of g.outs) outs.set(by, (outs.get(by) ?? 0) + n);
      if (!out.has(e.of)) out.set(e.of, new Map());
      out.get(e.of)!.set(key, outs);
    }
  }
  return out;
}
