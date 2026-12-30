/**
 * Issue 355: a bill for only some of the units of a receipt that has the same
 * goods at several prices. Compared with the receipt's average price it is
 * never right, so each of its lines goes against the receipt's lines.
 */
import type { Fyo } from 'fyo';
import { isAtPrice } from './lineUnits';
import { decimalsOf } from './valuation';
import type { ReceivedAt } from './valuation';

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** The same goods at one price, over a receipt's lines. */
export interface AtPrice {
  price: number;
  /** Of the line that told the price: its value is rounded once. */
  told: number;
  units: number;
}

/** What a receipt's stock entries brought in of the same goods, by price. */
export function byPrice(entries: ReceivedAt[], least: number): AtPrice[] {
  const out: AtPrice[] = [];
  for (const { units, value } of entries) {
    const price = value.float / units;
    // Two lines of one price, each rounded, can be a little apart per unit.
    const same = out.find(
      (x) => Math.abs(x.price - price) < 0.49 * least * (1 / x.told + 1 / units)
    );
    if (same) same.units = round(same.units + units);
    else out.push({ price, told: units, units });
  }
  return out;
}

/** A line of a bill: `price` of one, and the VAT of all its units. */
export interface PricedLine {
  units: number;
  price: number;
  vat: number;
  /**
   * Issue 434: of a bill in a foreign currency, how far its price for one can be
   * from the receipt's, which was rounded to the company's currency.
   */
  near?: number;
}

export const isNearly = (a: number, b: number, l: PricedLine) =>
  l.near !== undefined && Math.abs(a - b) <= l.near;

/** Whether a receipt's prices have no VAT, or have it. */
export type Way = 'net' | 'withVat';
export type Fits = Record<Way, boolean>;

export const priceOf: Record<Way, (l: PricedLine) => number> = {
  net: (l) => l.price,
  withVat: (l) => l.price + l.vat / l.units,
};

/**
 * Whether every line of a bill has the price of a line of its receipt, without
 * its VAT or with it, and there are as many units at that price: over all its
 * lines, and less those of `others`. Null when neither, or the receipt has one
 * price for the goods. Without `others` the units aren't counted.
 */
export async function atLinePrices(
  fyo: Fyo,
  /** The receipt's stock entries for the goods (`receiptRatesOf`). */
  received: ReceivedAt[],
  bill: PricedLine[],
  others: (() => Promise<(PricedLine & { isBack: boolean })[]>) | null,
  /** Also for goods that it has at one price. */
  isAnyPrice = false
): Promise<Fits | null> {
  const least = 10 ** -decimalsOf(fyo);
  const prices = byPrice(received, least);
  if (prices.length < 2 && !isAnyPrice) return null;
  // In a currency without minor units, two low prices one unit apart can both
  // match; the first is taken.
  const at = (l: PricedLine, way: Way) =>
    prices.find(
      (p) =>
        isAtPrice(p.price, priceOf[way](l), p.told, least) ||
        isAtPrice(p.price, priceOf[way](l), l.units, least) ||
        isNearly(p.price, priceOf[way](l), l)
    );
  const lines = bill.filter((l) => l.units);
  const isAt = (way: Way) => lines.every((l) => at(l, way));
  if (!lines.length || !(isAt('net') || isAt('withVat'))) return null;
  const taken = (await others?.()) ?? null;
  const isOpen = (way: Way) => {
    if (!isAt(way)) return false;
    if (!taken) return true;
    const left = new Map(prices.map((p) => [p, p.units]));
    const take = (l: PricedLine, sign: number) => {
      const p = l.units ? at(l, way) : undefined;
      if (p) left.set(p, round(left.get(p)! - sign * l.units));
    };
    for (const l of lines) take(l, 1);
    for (const l of taken) take(l, l.isBack ? -1 : 1);
    return [...left.values()].every((n) => n >= 0);
  };
  const fits = { net: isOpen('net'), withVat: isOpen('withVat') };
  return fits.net || fits.withVat ? fits : null;
}

/** Units at a price that `at` has: billed, billed back, or sent back. */
export interface TakenAt {
  units: number;
  price: number;
}

/**
 * Issue 421: which lines of a bill are for goods that its receipt still has to
 * be billed, when others are for goods still to come: by their place in `bill`,
 * and of how many units of each the receipt has.
 * At every price of which the receipt has units left, the lines at that price
 * are for at least those. The other units can only be still to come. Null when
 * a price has too few: it can be a price that changed.
 */
export function linesOfReceipt(
  fyo: Fyo,
  received: ReceivedAt[],
  bill: PricedLine[],
  way: Way,
  /** What is no longer to be billed; with less than 0 units, given back. */
  taken: TakenAt[],
  /**
   * Issue 425: free ones that the bill has are counted too. Not for a bill's
   * VAT: what is posted went by the count without them.
   */
  withFree = false
): Map<number, number> | null {
  const told = leftAtPrices(fyo, received, bill, way, taken);
  if (!told) return null;
  const { left, at } = told;
  const out = new Map<number, number>();
  let isFree = false;
  let isPriced = false;
  for (const [p, n] of left) {
    if (n <= 0) continue;
    const its = at.flatMap((x, i) => (x === p ? [i] : []));
    // Goods that came for free often aren't on the bill at all.
    if (!p.price && !its.length) continue;
    if (round(its.reduce((a, i) => a + bill[i].units, 0) - n) < 0) return null;
    if (!p.price && !withFree) continue;
    if (p.price) isPriced = true;
    else isFree = true;
    let rest = n;
    for (const i of its) {
      out.set(i, Math.min(bill[i].units, rest));
      rest = round(rest - out.get(i)!);
    }
  }
  if (isPriced) return out.size ? out : null;
  // Only free ones are left, and the bill has them: its lines at no price of
  // the receipt are still to come.
  return isFree && bill.some((l, i) => l.units && !at[i]) ? out : null;
}

/** Issue 425: units that went back before a bill, at a price of its receipt. */
export interface BackAtPrice extends TakenAt {
  /** The bill has no more units at that price than stayed: they aren't on it. */
  isLeftOff: boolean;
}

/**
 * Issue 425: whether goods that went back before a bill are on it, as its
 * prices say. Null when they don't: no line for a price at which goods stayed.
 */
export function backAtPrices(
  fyo: Fyo,
  received: ReceivedAt[],
  bill: PricedLine[],
  way: Way,
  others: TakenAt[],
  back: TakenAt[]
): BackAtPrice[] | null {
  const taken = [...others, ...back];
  if (!linesOfReceipt(fyo, received, bill, way, taken, true)) return null;
  const { left, at, priceAt } = leftAtPrices(fyo, received, bill, way, taken)!;
  const by = new Map<AtPrice, number>();
  for (const { units, price } of back) {
    const p = priceAt(price, units)!;
    by.set(p, round((by.get(p) ?? 0) + units));
  }
  return [...by]
    .filter(([, units]) => units > 0)
    .map(([p, units]) => {
      const on = bill.reduce((a, l, i) => (at[i] === p ? a + l.units : a), 0);
      const isLeftOff = round(on - Math.max(0, left.get(p)!)) <= 0;
      return { units, price: p.price, isLeftOff };
    });
}

/** What a receipt has left at each of its prices, and that of each line. */
function leftAtPrices(
  fyo: Fyo,
  received: ReceivedAt[],
  bill: PricedLine[],
  way: Way,
  taken: TakenAt[]
) {
  const least = 10 ** -decimalsOf(fyo);
  const prices = byPrice(received, least);
  const isAt = (p: AtPrice, price: number, n: number) =>
    isAtPrice(p.price, price, p.told, least) ||
    isAtPrice(p.price, price, n, least);
  const left = new Map(prices.map((p) => [p, p.units]));
  const priceAt = (price: number, units: number) =>
    prices.find((x) => isAt(x, price, Math.abs(units)));
  for (const { units, price } of taken) {
    if (!units) continue;
    const p = priceAt(price, units);
    // At no price of the receipt: which units they were isn't known.
    if (!p) return null;
    left.set(p, round(left.get(p)! - units));
  }
  const at = bill.map((l) =>
    l.units
      ? prices.find(
          (p) =>
            isAt(p, priceOf[way](l), l.units) ||
            isNearly(p.price, priceOf[way](l), l)
        )
      : undefined
  );
  return { left, at, priceAt };
}
