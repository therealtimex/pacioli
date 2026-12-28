/**
 * Pacioli approval UI: exact decimal handling for display.
 *
 * Amounts arrive from the approver API as decimal strings ("1500000.00",
 * "-12.5"). They are compared and summed as scaled BigInts, never as
 * floating point, and formatted without rounding away non-zero digits: an
 * approver must see exactly what was hashed.
 */

import { pack } from '../locales';
import type { Lang } from '../locales';

export type { Lang };

const SCALE = 12;
const TEN_SCALE = 10n ** BigInt(SCALE);

/** Exact units (value × 10^12) of a decimal string or number; null if not a plain decimal. */
export function toUnits(value: unknown): bigint | null {
  if (value === null || value === undefined || value === '') {
    return 0n;
  }

  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string') {
    return null;
  }

  // A typed or pasted true minus (U+2212) reads as "-" (ui r140).
  const m = /^\s*([-\u2212]?)(\d*)(?:\.(\d*))?\s*$/.exec(text);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) {
    return null;
  }

  const frac = (m[3] ?? '').padEnd(SCALE, '0');
  if (frac.length > SCALE && /[1-9]/.test(frac.slice(SCALE))) {
    return null; // more precision than we can hold exactly
  }

  const units = BigInt(m[2] || '0') * TEN_SCALE + BigInt(frac.slice(0, SCALE));
  return m[1] ? -units : units;
}

/** Units back to a plain decimal string with at least `minDecimals` places. */
export function unitsToString(units: bigint, minDecimals = 2): string {
  const negative = units < 0n;
  const abs = (negative ? -units : units).toString().padStart(SCALE + 1, '0');
  let frac = abs.slice(-SCALE).replace(/0+$/, '');
  if (frac.length < minDecimals) {
    frac = frac.padEnd(minDecimals, '0');
  }

  const int = abs.slice(0, -SCALE);
  const out = frac ? `${int}.${frac}` : int;
  return negative && units !== 0n ? `-${out}` : out;
}

/** Units rounded, half away from zero, to so many decimals. */
export function roundUnits(units: bigint, decimals: number): bigint {
  const step = 10n ** BigInt(Math.max(SCALE - decimals, 0));
  const half = units < 0n ? -step / 2n : step / 2n;
  return ((units + half) / step) * step;
}

export function sumUnits(values: unknown[]): bigint {
  let total = 0n;
  for (const v of values) {
    total += toUnits(v) ?? 0n;
  }

  return total;
}

export function sameAmount(a: unknown, b: unknown): boolean {
  const x = toUnits(a);
  const y = toUnits(b);
  return x !== null && y !== null && x === y;
}

/** Display decimals of an ISO currency (VND 0, JPY 0, USD 2); 2 if unknown. */
export function currencyDecimals(code: string | null | undefined): number {
  if (!code) {
    return 2;
  }

  try {
    const digits = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: code,
    }).resolvedOptions().maximumFractionDigits;
    return typeof digits === 'number' ? digits : 2;
  } catch {
    return 2;
  }
}

/**
 * Format an exact decimal for display: grouped thousands, at least
 * `decimals` places, and any further non-zero digits kept (never rounded
 * away). Returns '' for zero when `blankZero` is set, and the raw text when
 * the value is not a plain decimal.
 */
export function formatAmount(
  value: unknown,
  decimals: number,
  lang: Lang = 'en',
  options: { blankZero?: boolean } = {}
): string {
  if (value === null || value === undefined || value === '') {
    return options.blankZero ? '' : formatAmount('0', decimals, lang);
  }

  const units = toUnits(value);
  if (units === null) {
    return String(value);
  }

  if (units === 0n && options.blankZero) {
    return '';
  }

  const plain = unitsToString(units, decimals);
  const negative = plain.startsWith('-');
  const [int, frac] = (negative ? plain.slice(1) : plain).split('.');
  // The language's own marks (locales/<lang>.ts); a short number stays
  // ungrouped where the locale says so (Polish: "1234", "12 345").
  const { group, decimal, minimumGroupingDigits } = pack(lang).numbers;
  const grouped =
    int.length < 3 + minimumGroupingDigits
      ? int
      : int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  // ui r140 (lead, Product/UX): on screen a negative has the true minus
  // (U+2212), as #93 did for Projects compared; the value sent or put in a
  // CSV stays plain (unitsToString, the view's own strings).
  return `${negative ? '\u2212' : ''}${grouped}${
    frac ? `${decimal}${frac}` : ''
  }`;
}

/** A rate or quantity: exact, grouped, no forced decimals. */
export function formatNumber(value: unknown, lang: Lang = 'en'): string {
  return formatAmount(value, 0, lang);
}

/**
 * A dollar amount typed on a page ("5,000.00", " 300 ") as plain digits:
 * 0 or more, at most two decimals; null when it isn't one. Schedule C's
 * 1099 forms and Form 1120's tax depreciation read it.
 */
export function typedAmount(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? s : null;
}
