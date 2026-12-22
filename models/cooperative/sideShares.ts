/**
 * Pacioli (issue 265, task co1 round 2 step 4): the exact arithmetic of a
 * cooperative's split. Pure, in the currency's smallest unit.
 *
 * - The ledger is the amount; an entry's lines only give the shares. So a
 *   row shared over its lines always adds up to the row (shareByLines).
 * - Never more than the year's income is distributed: the indivisible fund
 *   first, members at most what is left, then others (payOut).
 */
import { gcd, Q } from 'models/ownership/dayShares';
import type { CooperativeSide } from 'models/cooperative/linePurposes';

export type SideAmounts = Record<CooperativeSide, bigint>;

const abs = (n: bigint) => (n < 0n ? -n : n);

/** n/d to the nearest whole, half away from zero; d above zero. */
function nearest(n: bigint, d: bigint): bigint {
  const whole = (2n * abs(n) + d) / (2n * d);
  return n < 0n ? -whole : whole;
}

/**
 * `total` over lines by their signed weights, adding up to it exactly. A
 * line can go the other way (a journal entry with 130 and −30 on one
 * account posts 100, and gives 130 and −30). Units left by rounding go to
 * the heaviest lines, the earlier first. Null when there is nothing to
 * share by: no lines, or weights that cancel out.
 */
export function shareByLines(
  total: bigint,
  weights: readonly bigint[]
): bigint[] | null {
  const sum = weights.reduce((s, w) => s + w, 0n);
  if (!sum) return null;
  const sign = sum < 0n ? -1n : 1n;
  const out = weights.map((w) => nearest(total * w * sign, abs(sum)));
  let left = total - out.reduce((s, v) => s + v, 0n);
  const heaviest = weights
    .map((w, i) => ({ w: abs(w), i }))
    .filter((x) => x.w > 0n)
    .sort((a, b) => (a.w === b.w ? a.i - b.i : a.w > b.w ? -1 : 1));
  for (let k = 0; left; k = (k + 1) % heaviest.length) {
    const step = left < 0n ? -1n : 1n;
    out[heaviest[k].i] += step;
    left -= step;
  }
  return out;
}

/** Whole weights in the proportion of `weight × share`, exactly. */
export function wholeWeights(
  parts: readonly { weight: bigint; share: Q }[]
): bigint[] {
  const common = parts.reduce(
    (m, p) => (m / gcd(m, p.share.d)) * p.share.d,
    1n
  );
  return parts.map((p) => p.weight * p.share.n * (common / p.share.d));
}

const within = (v: bigint, most: bigint) => (v < 0n ? 0n : v > most ? most : v);

/**
 * What each side is paid of a year's income (above zero): the fund up to
 * all of it, members up to what is left, others the rest. A side below
 * zero is paid nothing, and the sides after the fund bear it.
 */
export function payOut(sides: SideAmounts): SideAmounts {
  const income = sides.fund + sides.members + sides.others;
  if (income <= 0n) return { fund: 0n, members: 0n, others: 0n };
  const fund = within(sides.fund, income);
  const members = within(sides.members, income - fund);
  return { fund, members, others: income - fund - members };
}
