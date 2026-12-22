/**
 * Issue 276: an amount at a document's rate, exactly.
 *
 * `exchangeRate` is the company-currency amount of one unit of the document's
 * currency. For dong on books kept in USD it is 1 ÷ the rate the bank prints:
 * 1/25400 = 0.00003937007874015748. Money keeps 11 decimals, so multiplying
 * cuts that to 0.00003937008, and 25.4 billion dong came to 1,000,000.03 USD.
 *
 * A number stored as 1/q gives q back: when 1 ÷ (its inverse to 6 decimals)
 * is the very same number, q is the rate that was printed, and the amount is
 * divided by q, in whole numbers and rounded once. Every other rate goes the
 * way it always did (`atStoredRate`): one with 11 decimals or fewer, which is
 * every rate a tool could give before issue 276, and one that doesn't come
 * back.
 */
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';

/**
 * The rate (a Float field) as a plain decimal string, which pesa takes.
 * `String(n)` writes a number below 1e-6 or from 1e21 in exponent form
 * (`1e-7`), which pesa refuses: an invoice in a very weak currency in a
 * company in a strong one.
 */
export function rateString(rate: unknown): string {
  const n = Number(rate ?? 0);
  if (!Number.isFinite(n)) {
    return '0';
  }

  const text = String(n);
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/i.exec(text);
  if (!match) {
    return text;
  }

  const [, minus, int, frac = '', exp] = match;
  const digits = (int + frac).replace(/^0+(?=\d)/, '');
  const point = int.replace(/^0+(?=\d)/, '').length + Number(exp);
  const plain =
    point <= 0
      ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length
      ? digits + '0'.repeat(point - digits.length)
      : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return minus + plain;
}

/** The decimals money is kept to (fyo/utils/consts.ts). */
const KEPT = 11;
/** The decimals a printed rate may have. */
export const PRINTED_RATE_DECIMALS = 6;

const decimalsOf = (text: string) => (text.split('.')[1] ?? '').length;

/** The rate the bank printed (units for one), when `rate` is stored as 1/it. */
export function printedRate(rate: unknown): string | null {
  const stored = Number(rate ?? 0);
  if (!(stored > 0)) return null;
  const printed = (1 / stored).toFixed(PRINTED_RATE_DECIMALS);
  if (!(Number(printed) > 0) || 1 / Number(printed) !== stored) return null;
  return printed.replace(/\.?0+$/, '');
}

/**
 * The printed rate to divide by, for a stored rate money would cut (more
 * than 11 decimals); null for every other, which is multiplied as before.
 */
export function divisorOf(rate: unknown): string | null {
  return decimalsOf(rateString(rate)) > KEPT ? printedRate(rate) : null;
}

/** `text`, a plain decimal, as a whole number of 10^-decimals. */
function whole(text: string, decimals: number): bigint {
  const [int, frac = ''] = text.replace('-', '').split('.');
  return BigInt(int + frac.padEnd(decimals, '0'));
}

/** amount × top ÷ bottom at `decimals` places, half away from zero, once. */
function scaled(
  amount: Money,
  top: bigint,
  bottom: bigint,
  decimals: number
): Money {
  const n =
    whole(amount.abs().round(KEPT), KEPT) * top * 10n ** BigInt(decimals);
  const d = bottom * 10n ** BigInt(KEPT);
  const units = (2n * n + d) / (2n * d);
  const digits = units.toString().padStart(decimals + 1, '0');
  const at = digits.length - decimals;
  const text = decimals ? `${digits.slice(0, at)}.${digits.slice(at)}` : digits;
  const out = amount.mul(0).add(text);
  return amount.isNegative() ? out.neg() : out;
}

const ONE = 10n ** BigInt(PRINTED_RATE_DECIMALS);

/**
 * An amount × the rate as stored, cut to 11 decimals, rounded: how every
 * amount was worked out before issue 276. A draft saved then keeps it.
 */
export function atStoredRate(
  amount: Money,
  rate: unknown,
  decimals: number
): Money {
  return roundHalfAwayFromZero(amount.mul(rateString(rate)), decimals);
}

/** An amount in the document's currency, in the company's, rounded. */
export function toBooks(amount: Money, rate: unknown, decimals: number): Money {
  const printed = divisorOf(rate);
  return printed
    ? scaled(amount, ONE, whole(printed, PRINTED_RATE_DECIMALS), decimals)
    : atStoredRate(amount, rate, decimals);
}

/** The same, not rounded: a price per unit, or a part of a sum rounded later. */
export function inBooks(amount: Money, rate: unknown): Money {
  const printed = divisorOf(rate);
  return printed
    ? scaled(amount, ONE, whole(printed, PRINTED_RATE_DECIMALS), KEPT)
    : amount.mul(rateString(rate));
}

/** An amount in the company's currency, in the document's: the way back. */
export function fromBooks(amount: Money, rate: unknown): Money {
  const printed = divisorOf(rate);
  return printed
    ? scaled(amount, whole(printed, PRINTED_RATE_DECIMALS), ONE, KEPT)
    : amount.div(rateString(rate));
}
