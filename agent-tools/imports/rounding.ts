/**
 * Rounding an entry to the company currency's minor unit (lead's rule,
 * Spike 04 brief WP2.3/WP2.4):
 *
 * 1. Round each line half away from zero (for VND: to whole đồng).
 * 2. If the rounded entry no longer balances, put the difference on the
 *    line with the largest rounding remainder (the first such line on a tie).
 * 3. Report every line whose amount changed, before and after.
 *
 * No line is added and no new account is used. Amounts are signed: debit
 * positive, credit negative.
 */
import {
  Units,
  ZERO,
  abs,
  formatUnits,
  roundHalfAwayFromZero,
} from '../decimal';

export interface RoundingChange {
  /** Index of the line in the input. */
  index: number;
  before: string;
  after: string;
  /** Why it changed: `rounded`, or `balanced` (it also took the difference). */
  reason: 'rounded' | 'balanced';
}

export function roundBalanced(
  amounts: Units[],
  decimals: number
): { amounts: Units[]; changes: RoundingChange[]; imbalance: Units } {
  const rounded = amounts.map((a) => roundHalfAwayFromZero(a, decimals));
  const imbalance = rounded.reduce((s, a) => s + a, ZERO);
  const out = [...rounded];
  let balancedAt = -1;

  if (imbalance !== ZERO) {
    let best = -1;
    let bestRest = -1n;
    amounts.forEach((a, i) => {
      const rest = abs(a - rounded[i]);
      if (rest > bestRest) {
        best = i;
        bestRest = rest;
      }
    });
    out[best] -= imbalance;
    balancedAt = best;
  }

  const changes: RoundingChange[] = [];
  amounts.forEach((a, i) => {
    if (out[i] !== a) {
      changes.push({
        index: i,
        before: formatUnits(a, 0),
        after: formatUnits(out[i], 0),
        reason: i === balancedAt ? 'balanced' : 'rounded',
      });
    }
  });
  return { amounts: out, changes, imbalance };
}
