/**
 * Pacioli (#122, task b122): the tax base of each invoice line once the
 * invoice's own discounts and redeemed loyalty points are taken off.
 *
 * Lead's OK on team/task/b122/plan.md (L-1..L-6): in every country the
 * seller's own unconditional discount, before or after tax, and its own
 * redeemed points reduce the base.
 *
 * - **An invoice-level discount before tax** is spread over the lines, pro
 *   rata by each line's amount after its own discount (every line, taxed or
 *   not), in whole minor units by largest remainder (ties: the earlier
 *   line), so the shares add up to the discount exactly. A line's base is
 *   its amount less its share.
 * - **A discount after tax** (a line's own, and the invoice's, spread the
 *   same way over the lines' tax-inclusive totals) and **redeemed points**
 *   (spread over what is left of those totals) come off what the customer
 *   pays, as before. Each line's share holds tax: its tax-exclusive part,
 *   share / (1 + rate), rounded to the minor unit, comes off the line's
 *   base. The tax this takes off is worked out by the invoice
 *   (Invoice.getTaxCarve), so the discount and loyalty rows post the rest
 *   and the amount payable doesn't move.
 *
 * Pure: amounts in and out are whole minor units (bigint); moneyUnits and
 * unitsMoney convert.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';

/** `amount` in whole units of `decimals` places, rounded half away. */
export function moneyUnits(
  amount: Money | undefined,
  decimals: number
): bigint {
  if (!amount) return 0n;
  const text = roundHalfAwayFromZero(amount, decimals).round(decimals);
  return BigInt(text.replace('.', ''));
}

/** `units` whole units of `decimals` places, as Money. */
export function unitsMoney(fyo: Fyo, units: bigint, decimals: number): Money {
  const sign = units < 0n ? '-' : '';
  const digits = (units < 0n ? -units : units)
    .toString()
    .padStart(decimals + 1, '0');
  const text = decimals
    ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`
    : digits;
  return fyo.pesa(`${sign}${text}`);
}

/** One line, as magnitudes in minor units. */
export interface TaxBaseLine {
  /** The line's amount less its own discount before tax. */
  amount: bigint;
  /** The line's own discount after tax (tax-inclusive); 0n if none. */
  afterTaxDiscount: bigint;
  /** The line's total tax rate in percent (all its tax details). */
  rate: number;
}

export interface TaxBaseInput {
  lines: TaxBaseLine[];
  /** The invoice-level discount before tax. */
  invoiceDiscountBeforeTax: bigint;
  /** The invoice-level discount after tax (tax-inclusive). */
  invoiceDiscountAfterTax: bigint;
  /** The value of the loyalty points redeemed (tax-inclusive). */
  loyalty: bigint;
  /**
   * Issues 195, 196: each line's share of the invoice-level discount, where
   * it is known: a return's lines take theirs from the invoice's lines.
   */
  invoiceShares?: bigint[];
}

export interface TaxBaseLineResult {
  /** The line's share of the invoice-level discount before tax. */
  beforeTaxShare: bigint;
  /** Its share of the invoice-level discount after tax (tax-inclusive). */
  afterTaxShare: bigint;
  /** The tax-exclusive part of the line's discounts after tax. */
  afterTaxExTax: bigint;
  /** The tax-exclusive part of the line's share of the points. */
  loyaltyExTax: bigint;
  /** amount − beforeTaxShare: the base with no after-tax reductions. */
  baseBeforeAfterTax: bigint;
  /** baseBeforeAfterTax − afterTaxExTax: the base before the points. */
  baseBeforeLoyalty: bigint;
  /** The line's tax base: baseBeforeLoyalty − loyaltyExTax. */
  base: bigint;
}

/**
 * `total` split over `weights` in proportion, each part a whole unit, the
 * parts adding up to `total` exactly: each takes the floor of its exact
 * share, and the units left go one each to the largest remainders (ties:
 * the earlier weight). A weight may be negative (a negative line), as long
 * as they add up to more than 0; if they don't, everything goes to the
 * largest weight (the first of them).
 */
export function largestRemainderSplit(
  total: bigint,
  weights: bigint[]
): bigint[] {
  if (!weights.length) return [];
  const sign = total < 0n ? -1n : 1n;
  const abs = total * sign;
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) {
    const top = weights.reduce(
      (best, x, i) => (x > weights[best] ? i : best),
      0
    );
    return weights.map((_, i) => (i === top ? total : 0n));
  }

  // Floor division, so remainders are in [0, sum) for negative weights too.
  const floorDiv = (a: bigint, b: bigint) => {
    const q = a / b;
    return a % b !== 0n && a < 0n ? q - 1n : q;
  };
  const floors = weights.map((x) => floorDiv(abs * x, sum));
  const rems = weights.map((x, i) => abs * x - floors[i] * sum);
  let left = abs - floors.reduce((a, b) => a + b, 0n);
  const order = rems
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const out = [...floors];
  for (const { i } of order) {
    if (left <= 0n) break;
    out[i] += 1n;
    left -= 1n;
  }

  return out.map((x) => x * sign);
}

/** a / b, rounded half away from zero, for b > 0. */
function divRound(a: bigint, b: bigint): bigint {
  if (a < 0n) return -divRound(-a, b);
  return (2n * a + b) / (2n * b);
}

/** Rates in percent as an exact fraction over 10^6 (6 decimals of a %). */
const RATE_SCALE = 1_000_000n;
function inclusiveDivisor(rate: number): bigint {
  // 100% + rate, in millionths of a percent.
  return BigInt(Math.round((100 + rate) * Number(RATE_SCALE)));
}

/** The tax-exclusive part of a tax-inclusive `amount` at `rate` percent. */
export function exclusivePart(amount: bigint, rate: number): bigint {
  if (amount === 0n) return 0n;
  if (!rate) return amount;
  return divRound(amount * 100n * RATE_SCALE, inclusiveDivisor(rate));
}

/** A tax-inclusive total: `amount` × (1 + rate), rounded to the unit. */
export function inclusiveTotal(amount: bigint, rate: number): bigint {
  if (!rate) return amount;
  return divRound(amount * inclusiveDivisor(rate), 100n * RATE_SCALE);
}

/** Each line's shares and tax base (see the file's head). */
export function lineTaxBases(input: TaxBaseInput): TaxBaseLineResult[] {
  const { lines, invoiceShares } = input;
  const split = (total: bigint, weights: bigint[]) =>
    total !== 0n && invoiceShares
      ? invoiceShares
      : largestRemainderSplit(total, weights);
  const beforeShares = split(
    input.invoiceDiscountBeforeTax,
    lines.map((l) => l.amount)
  );
  const before = lines.map((l, i) => l.amount - beforeShares[i]);

  // After tax: each line's tax-inclusive total less its own discount.
  const taxed = lines.map((l, i) => inclusiveTotal(before[i], l.rate));
  const invoiceAfter = split(
    input.invoiceDiscountAfterTax,
    taxed.map((x, i) => x - lines[i].afterTaxDiscount)
  );
  const afterTaxInclusive = lines.map(
    (l, i) => l.afterTaxDiscount + invoiceAfter[i]
  );
  const afterTaxExTax = lines.map((l, i) =>
    exclusivePart(afterTaxInclusive[i], l.rate)
  );

  const left = taxed.map((x, i) => x - afterTaxInclusive[i]);
  const loyaltyShares = largestRemainderSplit(input.loyalty, left);
  const loyaltyExTax = lines.map((l, i) =>
    exclusivePart(loyaltyShares[i], l.rate)
  );

  return lines.map((_, i) => {
    const baseBeforeLoyalty = before[i] - afterTaxExTax[i];
    return {
      beforeTaxShare: beforeShares[i],
      afterTaxShare: invoiceAfter[i],
      afterTaxExTax: afterTaxExTax[i],
      loyaltyExTax: loyaltyExTax[i],
      baseBeforeAfterTax: before[i],
      baseBeforeLoyalty,
      base: baseBeforeLoyalty - loyaltyExTax[i],
    };
  });
}
