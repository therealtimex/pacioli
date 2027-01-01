/**
 * Pacioli (#459, #460): which billed units had another price than the goods
 * that came in, by item, over the goods receipts and bills that belong
 * together (receivedNotBilled.ts).
 *
 * Units billed at a price at which as many came are right. Only what is left
 * over on both sides is compared, in the order of the documents. Two items
 * never even each other out: each one's value is wrong then.
 *
 * A supplier's debit note takes units off the bill, or money off its price:
 * `afterNotes`.
 */
import type { Money } from 'pesa';

export interface CameLine {
  item: string;
  rate: Money;
  quantity: number;
  /** Its storage place and batch. */
  place: string;
  /** The bill that its goods receipt was made from. */
  from?: string;
}

export interface BilledLine {
  item: string;
  invoice: string;
  rate: Money;
  quantity: number;
  /**
   * Issue 434: of a bill in a foreign currency, how far its rate can be from the
   * receipt's, which was rounded to the company's currency.
   */
  near?: number;
  /**
   * The price with its VAT, where that was posted to the cost: goods received
   * from their bill come in at it (issue 287). Rounded for each unit: `near`.
   */
  withVat?: { rate: Money; near: number };
  /**
   * What the line posted for each unit, where a discount took something off
   * (issues 221 and 253) or its VAT went to the cost (issue 287). Goods received
   * from this bill come in at it; goods that were here first are brought to it
   * by the bill, and keep `rate`.
   */
  own?: { rate: Money; near: number };
}

export interface PriceDifference {
  item: string;
  invoice: string;
  receiptRate: Money;
  invoiceRate: Money;
  quantity: number;
  difference: Money;
}

/** A line of a debit note against one of the bills. */
export type NoteLine = Pick<
  BilledLine,
  'item' | 'invoice' | 'rate' | 'quantity'
>;

const LEAST = 1e-6;
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function priceDifferencesOf(
  came: CameLine[],
  billed: BilledLine[]
): PriceDifference[] {
  return comparePrices(came, billed).differences;
}

/**
 * The same, with what is left on each side: units that no bill is for yet, and
 * units billed that haven't come. `justCame`: these aren't compared, as they
 * come in at the bill's price.
 */
export function comparePrices(
  came: CameLine[],
  billed: BilledLine[],
  justCame = false
): {
  differences: PriceDifference[];
  notBilled: CameLine[];
  notCome: BilledLine[];
} {
  const out: PriceDifference[] = [];
  const left = came.map((l) => ({ ...l }));
  const more = billed.map((l) => ({ ...l }));
  for (const item of new Set(billed.map((l) => l.item))) {
    const lines = came.filter((l) => l.item === item);
    if (!lines.length) continue;
    const its = differencesOfItem(
      left.filter((l) => l.item === item),
      more.filter((l) => l.item === item),
      justCame
    );
    if (!evensOut(lines, its)) out.push(...its);
  }
  return {
    differences: out,
    notBilled: left.filter((l) => l.quantity > LEAST),
    notCome: more.filter((l) => l.quantity > LEAST),
  };
}

/** What purchase orders say of the goods that their bills can be for. */
export interface OfOrders {
  /** Items of which some is still to come. */
  toCome: Set<string>;
  /** All that came for them, by goods receipt. */
  came: { receipt: string; item: string; rate: Money }[];
  /** What came of it is the bills': new goods for those that went back. */
  isSure?: boolean;
}

/** Of a bill, units that went back and wait for their debit note. */
export interface Waiting {
  invoice: string;
  item: string;
  units: number;
}

/**
 * The billed units without those that wait for a debit note, and these. The
 * goods that came for the rest of an order aren't theirs, so they aren't
 * compared with each other. Of their bill first, its last lines first.
 */
export function withoutWaiting(
  billed: BilledLine[],
  waiting: Waiting[]
): { billed: BilledLine[]; waits: BilledLine[] } {
  const left = billed.map((l) => ({ ...l }));
  const waits: BilledLine[] = [];
  for (const w of waiting) {
    let units = w.units;
    const its = left.filter((l) => l.item === w.item).reverse();
    for (const isOwn of [true, false])
      for (const l of its) {
        if ((l.invoice === w.invoice) !== isOwn) continue;
        const off = Math.min(units, l.quantity);
        if (off <= LEAST) continue;
        waits.push({ ...l, quantity: off });
        l.quantity = round(l.quantity - off);
        units = round(units - off);
      }
  }
  return { billed: left.filter((l) => l.quantity > LEAST), waits };
}

/**
 * Whether a difference may only seem one, where the bills have an order but no
 * goods receipt: the item is still to come, so a bill can be for goods on their
 * way; or it came at more than one price, and some of it waits for a bill, or
 * came with a goods receipt that isn't one of `receipts`.
 */
export function isUnsure(
  item: string,
  came: CameLine[],
  notBilled: CameLine[],
  receipts: string[],
  of: OfOrders
): boolean {
  if (of.isSure) return false;
  if (of.toCome.has(item)) return true;
  const its = of.came.filter((l) => l.item === item);
  const rates = [...came.filter((l) => l.item === item), ...its];
  return (
    rates.some((l) => !l.rate.eq(rates[0].rate)) &&
    (notBilled.some((l) => l.item === item) ||
      its.some((l) => !receipts.includes(l.receipt)))
  );
}

/** What came, less what went back: at its own price, else of the same goods. */
export function afterReturns(
  came: CameLine[],
  back: Pick<CameLine, 'item' | 'rate' | 'quantity'>[]
): CameLine[] {
  const left = came.map((l) => ({ ...l }));
  for (const b of back) {
    let units = b.quantity;
    const its = left.filter((l) => l.item === b.item);
    for (const isSame of [true, false])
      for (const l of its) {
        if (isSame && !l.rate.eq(b.rate)) continue;
        const off = Math.min(units, l.quantity);
        l.quantity = round(l.quantity - off);
        units = round(units - off);
      }
  }
  return left.filter((l) => l.quantity > LEAST);
}

/**
 * From which amount on it is another price: a price rounded to the smallest
 * amount is off by half of it for each unit, and a line by one more.
 */
export const isRounding = (x: PriceDifference, decimals: number): boolean =>
  Math.abs(x.difference.float) <=
  (0.5 * x.quantity + 1) * 10 ** -decimals + LEAST;

/**
 * Issue 434: of a bill in another currency, whether its exchange rate alone can
 * be the reason: the goods receipt has no price in that currency, so nobody can
 * tell the two apart. Above 5 percent it is another price, as in rateCheck.ts.
 */
export const canBeRate = (
  x: Pick<PriceDifference, 'receiptRate' | 'invoiceRate'>
): boolean =>
  Math.abs(x.invoiceRate.sub(x.receiptRate).float) <=
  0.05 * Math.abs(x.invoiceRate.float) + LEAST;

/**
 * Issue 434: of a bill in another currency, a goods receipt that has the bill's
 * own price, rounded to tens: no rate or price is behind it. Only in a currency
 * without decimals, as ten cents can be another price, and at most 1 in 1,000.
 */
export const isToTens = (x: PriceDifference, decimals: number): boolean =>
  decimals === 0 &&
  x.receiptRate.eq(Math.round(x.invoiceRate.float / 10) * 10) &&
  Math.abs(x.difference.float) <=
    (Math.abs(x.invoiceRate.float) * x.quantity) / 1000 + LEAST;

/**
 * What is billed after the debit notes, and which notes are for the price. At a
 * price of the bill a note takes units off; at another one it is for the price,
 * unless it has more than the bill's units differ by from those that came.
 */
export function afterNotes(
  came: CameLine[],
  billed: BilledLine[],
  notes: NoteLine[]
): { billed: BilledLine[]; forPrice: NoteLine[] } {
  const left = billed.map((l) => ({ ...l }));
  const forPrice: NoteLine[] = [];
  const takeOff = (its: BilledLine[], quantity: number) => {
    let units = quantity;
    for (const b of its) {
      const off = Math.min(units, b.quantity);
      b.quantity = round(b.quantity - off);
      units = round(units - off);
    }
  };
  const others: NoteLine[] = [];
  for (const n of notes) {
    const its = left.filter((b) => b.item === n.item);
    const own = its.filter((b) => b.invoice === n.invoice);
    const same = (own.length ? own : its).filter((b) => b.rate.eq(n.rate));
    if (same.length) takeOff(same, n.quantity);
    else if (its.length) others.push(n);
  }
  for (const n of others) {
    const its = left.filter((b) => b.item === n.item);
    const most = priceDifferencesOf(came, its).reduce(
      (a, x) => a + Math.max(x.difference.float, 0),
      0
    );
    const before = forPrice
      .filter((x) => x.item === n.item)
      .reduce((a, x) => a + x.rate.float * x.quantity, 0);
    if (before + n.rate.float * n.quantity <= most + LEAST) forPrice.push(n);
    else takeOff(its, n.quantity);
  }
  return { billed: left.filter((b) => b.quantity > LEAST), forPrice };
}

function differencesOfItem(
  came: CameLine[],
  billed: BilledLine[],
  justCame: boolean
): PriceDifference[] {
  const first = came[0];
  const isNear = (b: BilledLine, rate: Money) =>
    !!b.near && Math.abs(b.rate.sub(rate).float) <= b.near;
  const isBy = (x: BilledLine['own'], rate: Money) =>
    !!x && Math.abs(x.rate.sub(rate).float) <= x.near;
  /** What its bill has for goods that were received from it. */
  const ownOf = (b: BilledLine, c: CameLine) =>
    c.from && c.from === b.invoice ? b.own : undefined;
  const isAt = (b: BilledLine, c: CameLine) =>
    ownOf(b, c)
      ? isBy(ownOf(b, c), c.rate)
      : b.rate.eq(c.rate) || isNear(b, c.rate) || isBy(b.withVat, c.rate);
  const use = (b: BilledLine, c: CameLine) => {
    const units = round(Math.min(b.quantity, c.quantity));
    b.quantity = round(b.quantity - units);
    c.quantity = round(c.quantity - units);
    return units;
  };
  // Goods that were received from a bill are its own before any others.
  for (const b of billed)
    for (const c of came) if (ownOf(b, c) && isAt(b, c)) use(b, c);
  for (const b of billed)
    for (const c of came) if (c.rate.eq(b.rate) && !ownOf(b, c)) use(b, c);
  for (const b of billed) for (const c of came) if (isAt(b, c)) use(b, c);
  const out: PriceDifference[] = [];
  const add = (b: BilledLine, c: CameLine, quantity: number) => {
    if (isAt(b, c)) return;
    const { rate: receiptRate } = c;
    const invoiceRate = ownOf(b, c)?.rate ?? b.rate;
    const same = out.find(
      (x) =>
        x.invoice === b.invoice &&
        x.invoiceRate.eq(invoiceRate) &&
        x.receiptRate.eq(receiptRate)
    );
    const units = round((same?.quantity ?? 0) + quantity);
    const difference = invoiceRate.sub(receiptRate).mul(units);
    if (same) Object.assign(same, { quantity: units, difference });
    else {
      const { item, invoice } = b;
      const quantity = units;
      out.push({
        item,
        invoice,
        receiptRate,
        invoiceRate,
        quantity,
        difference,
      });
    }
  };
  for (const b of billed) {
    for (const c of came) {
      if (b.quantity <= LEAST) break;
      if (c.quantity > LEAST) add(b, c, use(b, c));
    }
    // More billed than came: right at a price that they came at.
    if (!justCame && b.quantity > LEAST && !came.some((c) => isAt(b, c)))
      add(b, first, b.quantity);
  }
  return out;
}

/** One item's differences that sum to 0, in one place and batch. */
function evensOut(came: CameLine[], its: PriceDifference[]): boolean {
  if (its.length < 2 || new Set(came.map((l) => l.place)).size > 1)
    return false;
  const [one, ...rest] = its;
  return rest.reduce((a, x) => a.add(x.difference), one.difference).isZero();
}
