/**
 * Pacioli #104 P3b (agent-dev; team/core-dev/plan-104.md §P3b.2, the
 * contract agreed with core-dev 12-11): an assessment period split over an
 * HOA's units. Pure: no fyo, no database. core-dev's P3a reads it by SHA
 * (models/hoa/units.ts gives the units: activeUnitsOn).
 *
 * - **equal:** every unit is billed `perUnit`.
 * - **share:** `periodTotal × share ÷ 100`, in integer minor units (BigInt),
 *   each the floor of its exact part; the minor units left over go one each
 *   by largest remainder, ties in plain code-unit name order (a < b, not
 *   localeCompare). So a period totals exactly `periodTotal`.
 * - Shares are percents with at most 4 decimals ("2.5000"), compared
 *   exactly as integers of 1/10000 %: SHARES_DONT_ADD_UP when they don't
 *   add up to 100.0000, SHARE_MISSING for a unit with no share. Nothing is
 *   split then.
 * - Amounts are decimal strings in, Money out (`pesa` makes one from a
 *   decimal string); `decimals` is the currency's minor unit (2 for USD).
 */
import type { Money } from 'pesa';

export interface SplitUnit {
  name: string;
  /** Percent of interest, at most 4 decimals; null when the unit has none. */
  share: string | null;
}

export type SplitBasis =
  | { basis: 'equal'; perUnit: string }
  | { basis: 'share'; periodTotal: string };

export interface SplitOptions {
  /** The currency's minor unit: 2 for USD, 0 for VND. */
  decimals: number;
  /** Makes a Money from a decimal string (fyo.pesa). */
  pesa: (value: string) => Money;
  /** The period's date, named in SHARES_DONT_ADD_UP. */
  date: string;
}

export interface SplitLine {
  unit: string;
  amount: Money;
  /** The same amount in minor units, exact. */
  minor: bigint;
}

export type SplitErrorCode = 'SHARE_MISSING' | 'SHARES_DONT_ADD_UP';

export class SplitError extends Error {
  constructor(
    readonly code: SplitErrorCode,
    readonly details: Record<string, string>,
    message: string
  ) {
    super(message);
    this.name = 'SplitError';
  }
}

/** 100% in 1/10000 of a percent. */
export const WHOLE_SHARE = 1_000_000n;

const byCodeUnit = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

/** A decimal string with at most `places` decimals as an integer scaled by 10^places. */
export function scaled(value: string, places: number, what: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) {
    throw new Error(`${what} must be a decimal number, not "${value}"`);
  }
  const frac = m[3] ?? '';
  if (frac.length > places && /[1-9]/.test(frac.slice(places))) {
    throw new Error(`${what} has more than ${places} decimals: "${value}"`);
  }
  const digits = m[2] + frac.slice(0, places).padEnd(places, '0');
  const n = BigInt(digits);
  return m[1] === '-' ? -n : n;
}

/** Minor units back to a decimal string. */
export function unscaled(minor: bigint, places: number): string {
  const sign = minor < 0n ? '-' : '';
  const abs = (minor < 0n ? -minor : minor).toString();
  if (places === 0) return sign + abs;
  const padded = abs.padStart(places + 1, '0');
  return `${sign}${padded.slice(0, -places)}.${padded.slice(-places)}`;
}

/** A sum of shares (1/10000 %) as a percent string with 4 decimals. */
const shareString = (n: bigint): string => unscaled(n, 4);

export function splitAssessment(
  units: readonly SplitUnit[],
  basis: SplitBasis,
  options: SplitOptions
): SplitLine[] {
  const { decimals, pesa } = options;
  const sorted = [...units].sort((a, b) => byCodeUnit(a.name, b.name));
  const line = (unit: string, minor: bigint): SplitLine => ({
    unit,
    minor,
    amount: pesa(unscaled(minor, decimals)),
  });

  if (basis.basis === 'equal') {
    const each = scaled(basis.perUnit, decimals, 'perUnit');
    return sorted.map((u) => line(u.name, each));
  }

  const missing = sorted.find((u) => u.share === null || u.share === '');
  if (missing) {
    throw new SplitError(
      'SHARE_MISSING',
      { unit: missing.name, date: options.date },
      `${missing.name} has no share on ${options.date}, so a split by share can't bill it. Give it a share; the next drafting of due assessments bills the period.`
    );
  }
  const shares = sorted.map((u) => ({
    name: u.name,
    share: scaled(u.share as string, 4, `${u.name}'s share`),
  }));
  const sum = shares.reduce((s, u) => s + u.share, 0n);
  if (sum !== WHOLE_SHARE) {
    const shown = shareString(sum).replace(/\.?0+$/, '');
    throw new SplitError(
      'SHARES_DONT_ADD_UP',
      { sum: shareString(sum), date: options.date },
      `The units' shares add up to ${shown}%, not 100%, on ${options.date}. Correct the shares so they add up to 100%; the next drafting of due assessments bills the period.`
    );
  }

  const total = scaled(basis.periodTotal, decimals, 'periodTotal');
  const sign = total < 0n ? -1n : 1n;
  const abs = total * sign;
  const parts = shares.map((u) => {
    const exact = abs * u.share;
    const floor = exact / WHOLE_SHARE;
    return { name: u.name, floor, rem: exact - floor * WHOLE_SHARE };
  });
  let left = abs - parts.reduce((s, p) => s + p.floor, 0n);
  const order = [...parts].sort((a, b) =>
    a.rem === b.rem ? byCodeUnit(a.name, b.name) : a.rem > b.rem ? -1 : 1
  );
  const extra = new Set<string>();
  for (const p of order) {
    if (left <= 0n) break;
    extra.add(p.name);
    left -= 1n;
  }
  return parts.map((p) =>
    line(p.name, (p.floor + (extra.has(p.name) ? 1n : 0n)) * sign)
  );
}
