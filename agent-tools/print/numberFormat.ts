/**
 * How a printed document shows its amounts (#6, lead tools-task r7):
 * grouped in the company country's convention, at the document currency's
 * minor unit. Vietnam `360.000` (VND), the United States `360,000.00`,
 * India `3,60,000.00`, Japan `360,000` (JPY). A foreign-currency document
 * keeps the company's separators with its own currency's decimals.
 *
 * Formatting only: the print model keeps the stored decimal strings, and
 * nothing here rounds. A value with more significant decimals than the
 * minor unit (a stock rate such as 10.2875) keeps them; only trailing zeros
 * beyond the minor unit go. The integer part is grouped by Intl on a
 * BigInt, so large amounts stay exact.
 */
import { getCurrencyMinorUnit } from 'utils/currency';

export interface AmountStyle {
  /** BCP 47, from the company's country (countryInfo `locale`). */
  locale: string;
  /** The document currency's minor unit: VND 0, USD 2, KWD 3. */
  decimals: number;
}

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

const symbols = new Map<
  string,
  { group: Intl.NumberFormat; decimal: string }
>();

function localeSymbols(locale: string) {
  let s = symbols.get(locale);
  if (!s) {
    let group: Intl.NumberFormat;
    try {
      group = new Intl.NumberFormat(locale, { useGrouping: true });
    } catch {
      group = new Intl.NumberFormat('en-US', { useGrouping: true });
    }
    const decimal =
      group.formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
    s = { group, decimal };
    symbols.set(locale, s);
  }
  return s;
}

/** A stored decimal string (`"360000.00"`) as printed (`"360.000"`). */
export function formatAmount(value: string, style: AmountStyle): string {
  const m = DECIMAL.exec(value.trim());
  if (!m) return value;
  const [, sign, int, frac = ''] = m;
  const significant = frac.replace(/0+$/, '').length;
  const keep = Math.max(style.decimals, significant);
  const { group, decimal } = localeSymbols(style.locale);
  const grouped = group.format(BigInt(int));
  const digits = frac.padEnd(keep, '0').slice(0, keep);
  const negative = sign === '-' && /[1-9]/.test(int + frac);
  return `${negative ? '-' : ''}${grouped}${keep ? decimal + digits : ''}`;
}

/** A quantity (a plain number) in the same convention, up to 6 places. */
export function formatQuantity(value: number, style: AmountStyle): string {
  try {
    return new Intl.NumberFormat(style.locale, {
      maximumFractionDigits: 6,
    }).format(value);
  } catch {
    return String(value);
  }
}

/** The style for a document: the company's locale, the currency's decimals. */
export function amountStyle(locale: string, currency: string): AmountStyle {
  return {
    locale: locale || 'en-US',
    decimals: getCurrencyMinorUnit(currency)?.decimals ?? 2,
  };
}
