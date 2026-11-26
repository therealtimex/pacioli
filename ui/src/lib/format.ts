/** Display helpers bound to the session's language and company currency. */
import { currencyDecimals, formatAmount, formatNumber } from './money';
import { session } from './session';

/** An amount in `currency` (default: the company's), grouped, exact. */
export function amt(
  value: unknown,
  currency?: string | null,
  blankZero = false
) {
  const code = currency ?? session.company?.currency ?? null;
  return formatAmount(value, currencyDecimals(code), session.lang, {
    blankZero,
  });
}

export function num(value: unknown) {
  if (value === null || value === undefined || value === '') return '';
  return formatNumber(value, session.lang);
}

/** An ISO timestamp in the viewer's time zone: YYYY-MM-DD HH:mm. */
export function when(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(
    d.getHours()
  )}:${p(d.getMinutes())}`;
}

export function dateRange(from: string | null, to: string | null) {
  if (!from && !to) return '';
  return from === to ? String(from) : `${from ?? ''} – ${to ?? ''}`;
}
