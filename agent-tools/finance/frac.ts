/**
 * Exact fractions over BigInt, for figures that must not drift: issue 236's
 * cash weights (pro rata, spec 03 correction M2) and the cash conversion
 * cycle's sums. Displayed half away from zero, as kpis.ts's ratio().
 */
import { parseUnits, Units } from '../decimal';

/** n ÷ d, d > 0, in lowest terms. */
export interface Frac {
  n: bigint;
  d: bigint;
}

const absB = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint): bigint {
  a = absB(a);
  b = absB(b);
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}
export function frac(n: bigint, d = 1n): Frac {
  if (d === 0n) throw new Error('a fraction over 0');
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
export const F0: Frac = { n: 0n, d: 1n };
export const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Frac, b: Frac) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const times = (a: Frac, k: bigint) => frac(a.n * k, a.d);
export const over = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n);
export const positive = (a: Frac) => a.n > 0n;

/** `f` rounded half away from zero to `places`, as a fixed-point string. */
export function roundFrac(f: Frac, places: number): string {
  const scaled = f.n * 10n ** BigInt(places);
  const r = (2n * absB(scaled) + f.d) / (2n * f.d);
  const digits = r.toString().padStart(places + 1, '0');
  const out = places
    ? `${digits.slice(0, -places)}.${digits.slice(-places)}`
    : digits;
  return scaled < 0n && r !== 0n ? `-${out}` : out;
}

/**
 * The whole number nearest `f`, half away from zero (4.4): the k with
 * |2N − 2kW| ≤ W for f = N ÷ W, a tie going away from zero.
 */
export function nearestWhole(f: Frac): number {
  const r = (2n * absB(f.n) + f.d) / (2n * f.d);
  return Number(f.n < 0n ? -r : r);
}

/** `f` (of 12-decimal units) rounded half away from zero to a whole unit. */
export function roundUnits(f: Frac): Units {
  const r = (2n * absB(f.n) + f.d) / (2n * f.d);
  return f.n < 0n ? -r : r;
}

/** A money string (or Units) as an exact fraction of the 12-decimal units. */
export function fracOf(v: string | Units): Frac {
  return frac(typeof v === 'string' ? parseUnits(v) ?? 0n : v);
}
