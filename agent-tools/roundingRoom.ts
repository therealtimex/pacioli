/**
 * Issue 425: how much several bills of one supplier's invoice can come to more
 * (or less) than its printed total by rounding alone. Each bill rounds each line, each
 * tax row and its discount to the currency's smallest unit; the supplier did
 * so once, for the whole invoice, or cut the fraction off. So it grows with
 * the bills: 12 deliveries of 10 005 at 10% are 6 đồng more than the invoice
 * for all of them.
 *
 * Counted: what each line and tax row was really rounded up by (one rounded
 * down makes a bill less, and the supplier may have rounded that one alike),
 * half a unit for a discount and the tax beside it, and for the invoice itself
 * up to one unit for each amount that it had to round.
 *
 * Arithmetic only, on stored amounts: nothing is written and no bill changes.
 */
import { SCALE, ZERO, parseUnits, roundHalfAwayFromZero } from './decimal';
import type { Units } from './decimal';

export interface RoundedLine {
  item: string;
  quantity: Units;
  rate: Units;
  /** In percent, of each part of its tax; none for 0%. */
  taxRates: string[];
  /** It has a discount of its own, rounded too. */
  isDiscounted: boolean;
}
export interface RoundedBill {
  lines: RoundedLine[];
  /** The bill has a discount on all of it. */
  isDiscounted: boolean;
}

const ONE = 10n ** BigInt(SCALE);
/** `amount` and `percent` of it. */
const percentOf = (amount: Units, percent: Units) =>
  (amount * percent) / (100n * ONE);

export function roundingRoom(
  bills: RoundedBill[],
  decimals: number,
  /** Whether the bills are more than the invoice, or less. */
  way: 'more' | 'less' = 'more'
): Units {
  const unit = 10n ** BigInt(SCALE - decimals);
  const by = (exact: Units) => {
    const n = roundHalfAwayFromZero(exact, decimals) - exact;
    const its = way === 'more' ? n : -n;
    return its > ZERO ? its : ZERO;
  };
  let room = ZERO;
  // What the invoice itself has to round: each of them once.
  const own = new Map<string, Units>();
  for (const bill of bills) {
    const isOff = bill.isDiscounted || bill.lines.some((l) => l.isDiscounted);
    const taxed = new Map<string, Units>();
    for (const l of bill.lines) {
      const exact = (l.quantity * l.rate) / ONE;
      const amount = roundHalfAwayFromZero(exact, decimals);
      // A line that is more has more tax too.
      const withTax = (u: Units) =>
        l.taxRates.reduce((a, r) => a + percentOf(u, parseUnits(r) ?? ZERO), u);
      const line = `${l.item}\n${String(l.rate)}`;
      if (amount !== exact) {
        room += withTax(by(exact));
        own.set(`line ${line}`, withTax(unit));
      }
      if (l.isDiscounted) {
        room += withTax(unit) / 2n;
        own.set(`off ${line}`, withTax(unit));
      }
      for (const r of l.taxRates) taxed.set(r, (taxed.get(r) ?? ZERO) + amount);
    }
    for (const [r, base] of taxed) {
      // The base beside a discount isn't worked out here: half a unit.
      room += isOff ? unit / 2n : by(percentOf(base, parseUnits(r) ?? ZERO));
      own.set(`tax ${r}`, unit);
    }
    if (bill.isDiscounted) {
      room += unit / 2n;
      own.set('discount', unit);
    }
  }
  return [...own.values()].reduce((a, u) => a + u, room);
}
