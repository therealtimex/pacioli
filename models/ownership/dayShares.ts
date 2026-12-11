/**
 * Pacioli (#100 P2, core2 r144; plan-100-partnership.md §1): the day engine
 * shared by every kind of ownership: an S corporation's shareholders
 * (models/sCorp/shareholding.ts, #101) and a partnership's partners (the
 * close, models/closing/yearEnd.ts, #100). Neutral: no entity's types.
 *
 * - **Stretches:** a range cut at the days the holdings change; each
 *   stretch has every party's integer units that day (shares, or a
 *   partner's share in hundredths of a percent).
 * - **Fractions:** each party's Σ over days (their units ÷ all units that
 *   day) ÷ the days, exact as a rational (BigInt): nothing is lost to
 *   rounding before the end.
 * - **Allocation:** an amount in cents split by those fractions, by
 *   largest remainder, so the parts add up to the amount exactly.
 *
 * Moved from models/sCorp/shareholding.ts unchanged (its exports and
 * figures stay; the S corporation specs pin them).
 */

/** An ISO day plus n days (UTC arithmetic, no zone). */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The days from `from` to `to`, both counted. */
export function daysBetween(from: string, to: string): number {
  return (
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000
    ) + 1
  );
}

/** An exact fraction, BigInt over BigInt. */
export interface Q {
  n: bigint;
  d: bigint;
}
export const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
};
export const q = (n: bigint, d: bigint): Q => {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
export const add = (a: Q, b: Q): Q => q(a.n * b.d + b.n * a.d, a.d * b.d);

/**
 * Largest remainder: `total` units split by exact fractions (summing to 1),
 * each the floor of its share plus one for the largest remainders (ties:
 * the earlier party by name). `total` may be negative (a loss).
 */
export function largestRemainder(
  total: bigint,
  parts: { party: string; f: Q }[]
): Map<string, bigint> {
  const sign = total < 0n ? -1n : 1n;
  const abs = total * sign;
  const floors = parts.map((p) => {
    const exact = { n: abs * p.f.n, d: p.f.d };
    const floor = exact.n / exact.d;
    return {
      party: p.party,
      floor,
      rem: q(exact.n - floor * exact.d, exact.d),
    };
  });
  let left = abs - floors.reduce((s, x) => s + x.floor, 0n);
  const order = [...floors].sort((a, b) => {
    const c = b.rem.n * a.rem.d - a.rem.n * b.rem.d;
    return c > 0n ? 1 : c < 0n ? -1 : a.party.localeCompare(b.party);
  });
  const out = new Map(floors.map((x) => [x.party, x.floor]));
  for (const x of order) {
    if (left <= 0n) break;
    out.set(x.party, out.get(x.party)! + 1n);
    left -= 1n;
  }
  return new Map([...out].map(([k, v]) => [k, v * sign]));
}

/** One stretch of days with the same holdings. */
export interface Stretch {
  fromDate: string;
  toDate: string;
  days: number;
  /** All parties' units on those days (0: no one held any). */
  totalUnits: number;
}

/**
 * Each party's exact fraction over `fromDate`..`toDate`: the range cut at
 * `cuts` (the days holdings change), each stretch's holdings read on its
 * first day by `holdingsAt` (party → units, none at 0). Days when no one
 * holds anything count in `daysWithout` and give no one a part.
 */
export function fractionsOver(
  cuts: string[],
  holdingsAt: (day: string) => Map<string, number>,
  fromDate: string,
  toDate: string
): {
  days: number;
  stretches: Stretch[];
  daysWithout: number;
  unitDays: Map<string, number>;
  f: Map<string, Q>;
} {
  const days = daysBetween(fromDate, toDate);
  const starts = [
    fromDate,
    ...[...new Set(cuts.filter((d) => d > fromDate && d <= toDate))].sort(),
  ];
  const stretches: Stretch[] = [];
  const unitDays = new Map<string, number>();
  const f = new Map<string, Q>();
  let daysWithout = 0;
  starts.forEach((start, i) => {
    const end = i + 1 < starts.length ? addDays(starts[i + 1], -1) : toDate;
    const n = daysBetween(start, end);
    const held = holdingsAt(start);
    const total = [...held.values()].reduce((s, v) => s + v, 0);
    stretches.push({
      fromDate: start,
      toDate: end,
      days: n,
      totalUnits: total,
    });
    if (!total) {
      daysWithout += n;
      return;
    }
    for (const [party, units] of held) {
      unitDays.set(party, (unitDays.get(party) ?? 0) + units * n);
      const part = q(BigInt(units * n), BigInt(total * days));
      f.set(party, f.has(party) ? add(f.get(party)!, part) : part);
    }
  });
  return { days, stretches, daysWithout, unitDays, f };
}
