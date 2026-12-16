/**
 * Pacioli (issue 111, task vn11, a preview): the VND rates page's reading of
 * what the owner types.
 *
 * The lead: "a rate typed as 25.432,5 must never be read as 25", and what can
 * be read two ways is refused. So:
 * - with both marks, the last one is the decimal mark: 25.432,5 and 25,432.5
 *   have one reading each, in every language;
 * - with one mark that could be either (25.432), it groups thousands when
 *   that is how the page's language writes them; otherwise it is refused,
 *   with both readings.
 */
import { pack } from '../locales';
import type { Lang } from '../locales';

export type TypedRate =
  | { rate: string }
  | { problem: 'empty' | 'format' | 'zero' | 'decimals' | 'long' }
  /** Both readings, as plain digits: 25432 and 25.4320. */
  | { problem: 'twoWays'; grouped: string; decimal: string };

/** At most 9 digits on each side of the mark, as set_vnd_rates takes. */
const MAX_DIGITS = 9;

const GROUPS = /^[1-9]\d{0,2}(?:([.,\s])\d{3})(?:\1\d{3})*$/;

function finish(int: string, frac = ''): TypedRate {
  if (frac.length > MAX_DIGITS) return { problem: 'decimals' };
  const rate = frac ? `${int}.${frac}` : int;
  if (!/[1-9]/.test(rate)) return { problem: 'zero' };
  return int.length > MAX_DIGITS ? { problem: 'long' } : { rate };
}

export function typedRate(text: string, lang: Lang): TypedRate {
  // Any space groups thousands (Polish uses a no-break one).
  const s = text.trim().replace(/\s/g, ' ');
  if (!s) return { problem: 'empty' };
  if (!/^\d[\d., ]*$/.test(s)) return { problem: 'format' };

  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const marks = new Set(s.replace(/[\d ]/g, ''));
  const plain = (int: string): string | null =>
    /^(0|[1-9]\d*)$/.test(int)
      ? int
      : GROUPS.test(int)
      ? int.replace(/\D/g, '')
      : null;

  if (marks.size === 1) {
    const mark = [...marks][0];
    const grouped = GROUPS.test(s) ? s.replace(/\D/g, '') : null;
    if (grouped !== null) {
      const once = s.split(mark).length === 2;
      if (!once || pack(lang).numbers.group === mark) return finish(grouped);
      return {
        problem: 'twoWays',
        grouped,
        decimal: `${s.replace(mark, '.')}0`,
      };
    }
  }
  if (last < 0) {
    const int = plain(s);
    return int === null ? { problem: 'format' } : finish(int);
  }
  const int = plain(s.slice(0, last));
  const frac = s.slice(last + 1);
  // The decimal mark can't also group the digits before it.
  if (int === null || !/^\d+$/.test(frac) || s.indexOf(s[last]) !== last)
    return { problem: 'format' };
  return finish(int, frac);
}
