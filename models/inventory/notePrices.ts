/**
 * Issue 379: the goods of a debit note go back from the line that its bill's
 * line was for. The receipt can have another price for them than the note, so a
 * line is found by, in this order:
 *
 * - its place, where the bill has these goods in as many lines as the receipt,
 *   for as many units each, with the dearer ones in the same places;
 * - where the receipt was made from the bill, what that put on a unit: with VAT
 *   that can't be deducted, less the discount (Invoice.getStockTransfer);
 * - the price on the bill.
 *
 * None of them fits: the caller takes the goods as before.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Source, SourceLine } from './goodsBack';
import { goodsKey, q, rateOf } from './goodsBack';
import { PriceStory } from './linePrices';
import { billedAfterNote } from './ownLines';
import { receiptLineAmounts } from './receiptDiscount';
import { decimalsOf } from './valuation';

/** Units of a debit note's lines for one line of the bill. */
export interface NotedPrice {
  units: number;
  /** On the bill, in the company's money. */
  price: number;
  /** What the bill put on a unit. */
  cost: number;
  /** Its line's place in `billed`, if it is known. */
  place?: number;
  /** Issue 415: what it came in at, for a bill after a debit note. */
  after?: { prices: number[]; notes: string[] };
  /** The bill's lines of these goods. */
  billed: { units: number; price: number; cost: number }[];
}

/** By line of the note: which line of its bill it is of. */
export async function notedPrices(
  fyo: Fyo,
  note: Invoice
): Promise<(row: { name?: string }) => NotedPrice | undefined> {
  const bill = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    String(note.returnAgainst)
  )) as Invoice;
  const costs = async (doc: Invoice) => {
    const posted = new Map(
      (await receiptLineAmounts(doc)).map((l) => [l.row, l.posted])
    );
    return (doc.items ?? []).map((l) => {
      const units = Math.abs(Number(l.quantity ?? 0));
      const price = (l.rate?.float ?? 0) * (doc.exchangeRate || 1);
      const all = posted.get(String(l.name));
      return {
        row: String(l.name),
        key: goodsKey(l),
        units,
        price,
        cost: all && units ? Math.abs(all.float) / units : price,
      };
    });
  };
  const [lines, own] = [await costs(bill), await costs(note)];
  const after = new Map<string, NotedPrice['after']>();
  const receipt = String(bill.backReference ?? '');
  for (const key of receipt ? new Set(own.map((l) => l.key)) : []) {
    // Only where goods go by the receipt's own lines already (ownLines.ts).
    const back = fyo.doc.getNewDoc(ModelNameEnum.PurchaseReceipt);
    if ((await PriceStory.of(back, receipt, key))?.isByOwn)
      after.set(key, await billedAfterNote(bill, receipt, key));
  }
  return (row) => {
    const l = own.find((x) => x.row === row.name);
    if (!l) return undefined;
    const its = lines.filter((x) => x.key === l.key);
    // Two of them at one price can differ by their discount or their VAT.
    const [at] = its
      .filter((x) => x.price === l.price)
      .sort((a, b) => Math.abs(a.cost - l.cost) - Math.abs(b.cost - l.cost));
    return {
      units: l.units,
      price: l.price,
      cost: (at ?? l).cost,
      ...(at ? { place: its.indexOf(at) } : {}),
      after: after.get(l.key),
      billed: its,
    };
  };
}

/** Whether the bill has these goods at several prices, or costs of a unit. */
export function isAtSeveral(fyo: Fyo, { billed }: NotedPrice): boolean {
  const costs = billed.map((b) => b.cost);
  const apart = Math.max(...costs) - Math.min(...costs);
  // A line's cost is rounded, so for a unit it can be that much off.
  return (
    new Set(billed.map((b) => b.price)).size > 1 ||
    apart > 10 ** -decimalsOf(fyo)
  );
}

/**
 * The prices that fit that of a line of `of` units; none if they are several.
 * What a line costs is rounded as a whole, so two lines at one price can be a
 * little apart for a unit: each by half of the smallest amount for all of its
 * units. So of one unit each, two prices the smallest amount apart are one.
 */
export function fitting(
  fyo: Fyo,
  { each, units }: { each: number[]; units: number[] },
  price: number,
  of: number
): number[] {
  const least = 10 ** -decimalsOf(fyo);
  const margin = 1e-9 * Math.max(1, Math.abs(price));
  const its = each.filter(
    (p, i) =>
      units[i] > 0 &&
      of > 0 &&
      Math.abs(p - price) <= (least / 2) * (1 / units[i] + 1 / of) + margin
  );
  return Math.max(...its) - Math.min(...its) > least ? [] : its;
}

/**
 * What the note's goods came in at, by a receipt's lines of the item. `by`: 0
 * for the place or the first of the two prices, 1 for the other one, which is
 * only for what the first finds on none of the receipts: it can be what another
 * line of the bill put on a unit.
 */
export function ratesIn(
  fyo: Fyo,
  source: Source,
  its: SourceLine[],
  noted: NotedPrice,
  by: 0 | 1
): number[] {
  const prices = { each: its.map(rateOf), units: its.map((l) => l.units) };
  const { place, billed, cost, price, after } = noted;
  if (after?.prices.length) return by ? [] : after.prices;
  const isAlike =
    billed.length === its.length &&
    billed.every(
      (b, i) =>
        b.units === its[i].units &&
        billed.every(
          (x, k) =>
            Math.sign(x.price - b.price) ===
            Math.sign(prices.each[k] - prices.each[i])
        )
    );
  if (isAlike && place !== undefined) return by ? [] : [prices.each[place]];
  const of = place === undefined ? noted.units : billed[place].units;
  const [first, second] = source.isOfBill ? [cost, price] : [price, cost];
  return fitting(fyo, prices, by ? second : first, of);
}

/**
 * Takes units off those that went back at their own price first, then off those
 * at the other one, then off the rest in the order of the note's lines: also
 * where nobody can tell at which price they went back.
 */
export function takeOff(
  prices: NotedPrice[],
  units: number,
  isIt: (x: NotedPrice, by: 0 | 1) => boolean
): void {
  let left = units;
  const rank = (x: NotedPrice) => (isIt(x, 0) ? 0 : isIt(x, 1) ? 1 : 2);
  const ranked = prices.map((x) => ({ x, at: rank(x) }));
  for (const { x } of ranked.sort((a, b) => a.at - b.at)) {
    const off = Math.min(left, x.units);
    x.units = q(x.units - off);
    left = q(left - off);
  }
}
