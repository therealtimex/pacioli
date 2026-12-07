/** Display helpers bound to the session's language and company currency. */
import { currencyDecimals, formatAmount, formatNumber, toUnits } from './money';
import { session, t } from './session';
import { formatDay } from './i18n';

/** The company's own decimals (company view) for its currency; Intl's otherwise. */
export function decimalsFor(code: string | null) {
  const cv = session.companyView;
  if (cv && code === cv.currency && typeof cv.currencyDecimals === 'number') {
    return cv.currencyDecimals;
  }
  return currencyDecimals(code);
}

/** An amount in `currency` (default: the company's), grouped, exact. */
export function amt(
  value: unknown,
  currency?: string | null,
  blankZero = false
) {
  const code = currency ?? session.company?.currency ?? null;
  return formatAmount(value, decimalsFor(code), session.lang, { blankZero });
}

/** A signed balance (debit positive) as "1,234 Dr" / "1,234 Cr"; zero as "0". */
export function drcr(balance: unknown, currency?: string | null) {
  const u = toUnits(balance);
  if (u === null) return String(balance ?? '');
  if (u === 0n) return amt('0', currency);
  const text = String(balance).trim();
  const abs = text.startsWith('-') ? text.slice(1) : text;
  return `${amt(abs, currency)} ${u > 0n ? t('side.dr') : t('side.cr')}`;
}

/** True for a decimal that is not zero (exact; '' and null are zero). */
export function nonZero(value: unknown) {
  const u = toUnits(value);
  return u !== null && u !== 0n;
}

export function num(value: unknown) {
  if (value === null || value === undefined || value === '') return '';
  return formatNumber(value, session.lang);
}

/** A calendar date (YYYY-MM-DD) the session language's way (formatDay). */
export function day(
  iso: string | null | undefined,
  lang: string = session.lang
): string {
  return iso ? formatDay(lang, iso) : '';
}

/** An ISO timestamp in the viewer's time zone: its date (as `day`) HH:mm. */
export function when(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `${day(date)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A view's period label: a month ("2026-10") as it is, a range
 *  ("2026-10-15..2026-11-14") as "from – to", each date the language's way. */
export function periodText(label: string): string {
  return label
    .split('..')
    .map((d) => day(d))
    .join(' – ');
}

export function dateRange(from: string | null, to: string | null) {
  if (!from && !to) return '';
  return from === to ? day(from) : `${day(from)} – ${day(to)}`;
}

/** Today in the viewer's time zone, YYYY-MM-DD. */
export function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * #72 R1: a whole, real date as `YYYY-MM-DD` (2026-02-30 isn't one), as
 * the date field accepts it.
 */
export function isIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    y >= 1 &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d
  );
}
