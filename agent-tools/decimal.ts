/**
 * Exact decimal arithmetic on strings, for summaries and imports.
 *
 * Values are held as BigInt units at a fixed scale of 12 decimals, which
 * covers the core's money precision and the fractions of a đồng in source
 * files. Nothing here goes through a JS float. Parsing accepts plain decimal
 * strings ("-1234.5"), and also numbers when a file reader produced them;
 * a number is converted through its shortest round-trip string, so
 * 31415.300000000003 stays exactly that. Digits beyond the 12th decimal are
 * rounded half away from zero.
 */
export const SCALE = 12;
const ONE = 10n ** BigInt(SCALE);

export type Units = bigint;

const DECIMAL = /^([+-])?(\d+)(?:\.(\d*))?$/;
const EXPONENT = /^([+-])?(\d+)(?:\.(\d*))?[eE]([+-]?\d+)$/;

/** Parse a decimal string or finite number; null if it is not one. */
export function parseUnits(value: unknown): Units | null {
  if (typeof value === 'bigint') return value * ONE;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return parseUnits(String(value));
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;

  const exp = EXPONENT.exec(text);
  if (exp) {
    const [, sign, int, frac = '', e] = exp;
    const digits = BigInt(int + frac);
    const shift = Number(e) - frac.length + SCALE;
    if (shift < 0) {
      const div = 10n ** BigInt(-shift);
      const rounded = digits / div + ((digits % div) * 2n >= div ? 1n : 0n);
      return (sign === '-' ? -1n : 1n) * rounded;
    }
    return (sign === '-' ? -1n : 1n) * digits * 10n ** BigInt(shift);
  }

  const m = DECIMAL.exec(text);
  if (!m) return null;
  const [, sign, int, frac = ''] = m;
  let units =
    BigInt(int) * ONE +
    BigInt((frac + '0'.repeat(SCALE)).slice(0, SCALE) || '0');
  // Digits beyond SCALE (binary noise from a spreadsheet float) are rounded
  // half away from zero.
  if (frac.length > SCALE && Number(frac[SCALE]) >= 5) units += 1n;
  return sign === '-' ? -units : units;
}

/** Units → decimal string with trailing zeros trimmed, at least `minDecimals`. */
export function formatUnits(units: Units, minDecimals = 2): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const int = abs / ONE;
  let frac = (abs % ONE).toString().padStart(SCALE, '0').replace(/0+$/, '');
  if (frac.length < minDecimals) frac = frac.padEnd(minDecimals, '0');
  const out = frac ? `${int}.${frac}` : `${int}`;
  return negative && abs !== 0n ? `-${out}` : out;
}

export const ZERO: Units = 0n;
export const abs = (u: Units) => (u < 0n ? -u : u);

/**
 * Round to `decimals` places (0: whole units, e.g. whole đồng), half away
 * from zero.
 */
export function roundHalfAwayFromZero(units: Units, decimals = 0): Units {
  const step = 10n ** BigInt(SCALE - Math.max(0, Math.min(SCALE, decimals)));
  const sign = units < 0n ? -1n : 1n;
  const a = abs(units);
  const whole = a / step;
  const rest = a % step;
  return sign * (rest * 2n >= step ? whole + 1n : whole) * step;
}

/** Units of exactly one whole (1.000…). */
export const WHOLE: Units = ONE;
