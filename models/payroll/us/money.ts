/**
 * Pacioli (#103): money as cents (BigInt) for the US payroll checks and
 * previews; no floating point. Rates are decimal strings ("0.062").
 */

/** Cents as a BigInt from a decimal string ("1234.5" → 123450n). */
export function cents(v: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim());
  if (!m) throw new Error(`not an amount: ${v}`);
  const c = BigInt(m[2]) * 100n + BigInt((m[3] ?? '').padEnd(2, '0') || '0');
  return m[1] ? -c : c;
}

export function toAmount(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}

export type Rate = [num: bigint, den: bigint];

/** A decimal rate ("0.062") as a fraction. */
export function fraction(rate: string): Rate {
  const [i, f = ''] = rate.split('.');
  const den = 10n ** BigInt(f.length);
  return [BigInt(i) * den + BigInt(f || '0'), den];
}

export const plus = (a: Rate, b: Rate, sign = 1n): Rate => [
  a[0] * b[1] + sign * b[0] * a[1],
  a[1] * b[1],
];

/** round(amount × rate) to the cent, half away from zero. */
export function times(amount: bigint, rate: string | Rate): bigint {
  const [num, den] = typeof rate === 'string' ? fraction(rate) : rate;
  const x = amount * num * 2n;
  const q = x / den;
  return (q + (q >= 0n ? 1n : -1n)) / 2n;
}

/** A rate as a percentage for the words: 0.006 → "0.6%". */
export function pct(rate: string | Rate): string {
  const [num, den] = typeof rate === 'string' ? fraction(rate) : rate;
  const tenThousandths = (num * 1000000n) / den; // percent × 10^4
  const whole = tenThousandths / 10000n;
  const frac = String(tenThousandths % 10000n)
    .padStart(4, '0')
    .replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''}%`;
}

/**
 * Cents from a stored ledger amount (a Currency column's raw value, which
 * may carry more decimals than cents), rounded half away from zero.
 */
export function ledgerCents(v: unknown): bigint {
  const s = String(v ?? '0').trim() || '0';
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) throw new Error(`not a stored amount: ${s}`);
  const f = (m[3] ?? '').padEnd(3, '0');
  let c = BigInt(m[2] || '0') * 100n + BigInt(f.slice(0, 2));
  if (Number(f[2]) >= 5) c += 1n;
  return m[1] ? -c : c;
}
