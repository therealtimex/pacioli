/**
 * Pacioli (issue 111 C2, task vn11, a preview): the forms page's "In VND"
 * for a Vietnamese company on Circular 99 keeping its books in another
 * currency. What GET /api/view/vnd-statement-rates says the year's three
 * statements need, read into fields; what the owner types, read in the
 * page's language (Product/UX 18 S2-3); and the body of the owner's save
 * (POST /api/approvals/settings vndStatementRates).
 */
import { addDays } from './periodClose';
import type { Lang } from '../locales';
import { pack } from '../locales';
import { inDong, isFar, typedRate } from './vndRates';
import type { TypedRate } from './vndRates';

/** The forms read in VND, as the server names them. */
export const VND_FORMS = ['VN-B01-DN', 'VN-B02-DN', 'VN-B03-DN'] as const;

export type StatementInput =
  | 'closingRate'
  | 'averageRate'
  | 'openingRate'
  | 'comparativeAverageRate'
  | 'comparativeOpeningRate'
  | 'spotRates'
  | 'equityAtStart';

/** The year's own rates, in the order the section asks them. */
export const YEAR_RATES = [
  'closingRate',
  'averageRate',
  'openingRate',
  'comparativeAverageRate',
  'comparativeOpeningRate',
] as const;
export type YearRate = typeof YEAR_RATES[number];

export interface Span {
  fromDate: string;
  toDate: string;
}
export interface StatementNeed {
  input: StatementInput;
  /** The server's words (English): only for the agent, never shown. */
  words: string;
  /** A movement's day (spotRates). */
  date?: string;
  /** An equity account, by number (equityAtStart). */
  account?: string;
  /** The books' figure the rate applies to, credit positive. */
  usd?: string;
  /** Issue 111 C3: equity not worked out, this year's rates incomplete. */
  chainStops?: Span;
  forms: string[];
}
export interface UsedStatementRate {
  input: StatementInput;
  key: string;
  value: string;
  savedOn: string | null;
  fromYearBefore?: true;
  /** Issue 111 C3: equity at the start worked out from that year's statement. */
  fromStatement?: Span;
  /** Issue 111 C3: saved, and the year before's statement gives this. */
  workedOut?: string;
}
export interface StatementRatesView {
  fiscalYear: Span;
  ended: boolean;
  /** The years that have ended, newest first. */
  years: Span[];
  /** While no year has ended: the day the first one does. */
  firstEnds: string | null;
  booksCurrency: string;
  needs: StatementNeed[];
  missing: StatementNeed[];
  complete: boolean;
  /** Issue 111 C3: the year short of rates that stops equity being worked out. */
  chainStops?: Span | null;
  forms: { form: string; refused?: { code: string; message: string } }[];
  saved: {
    used: UsedStatementRate[];
    savedOn: string | null;
    replacedOn: string | null;
    earlier: {
      input: StatementInput;
      key: string;
      value: string;
      savedOn: string | null;
    }[];
  };
}

/** One field's key: its input and its day or account. */
/**
 * Issue 111 C2 (verifier v37 S3-1): the day the opening rate is for, the year
 * before's last day, as the server's rates line and the CSV and PDF say it
 * (and the year before's closing rate fills it).
 */
export const openingDay = (yearStart: string) => addDays(yearStart, -1);

/**
 * Issue 111 C3 (Product/UX 20 S3-2, S3-3): a saved equity figure against
 * the one last year's statement gives: which way, and by how much (whole
 * đồng, well inside a double's exact range).
 */
export const gapOf = (used: string, worked: string) => {
  const d = Number(worked) - Number(used);
  return { above: d > 0, gap: String(Math.abs(d)) };
};

export const needKey = (n: {
  input: string;
  date?: string;
  account?: string;
  key?: string;
}) => `${n.input}|${n.date ?? n.account ?? n.key ?? ''}`;

/* ---- the year (S2-1) ---- */

/**
 * The year the page opens on in VND: the ended year holding `day` (the
 * bar's end date in the books' currency), else the latest that has ended.
 */
export function preselectYear(years: Span[], day: string): Span | null {
  return (
    years.find((y) => y.fromDate <= day && day <= y.toDate) ?? years[0] ?? null
  );
}

/* ---- the fields ---- */

export type FieldKind = 'rate' | 'dong';
export interface StatementField {
  key: string;
  input: StatementInput;
  kind: FieldKind;
  date?: string;
  account?: string;
  usd?: string;
  /** In force now: saved for this year, or (fromYearBefore) the year before's. */
  saved?: UsedStatementRate;
  /** Missing now (never saved, cleared, or stale). */
  missing: boolean;
  /** Issue 111 C3: not worked out from a statement: that year is short. */
  chainStops?: Span;
}

const ORDER: Record<StatementInput, number> = {
  closingRate: 0,
  averageRate: 1,
  openingRate: 2,
  comparativeAverageRate: 3,
  comparativeOpeningRate: 4,
  spotRates: 5,
  equityAtStart: 6,
};

/**
 * Everything the year's three forms need, in the order the section asks
 * it (the year's rates, the equity days, equity at the start), each with
 * what is saved for it and whether it is missing.
 */
export function fieldsOf(view: StatementRatesView): StatementField[] {
  const used = new Map(view.saved.used.map((u) => [needKey(u), u]));
  const missing = new Set(view.missing.map(needKey));
  return [...view.needs]
    .sort(
      (a, b) =>
        ORDER[a.input] - ORDER[b.input] ||
        (a.date ?? a.account ?? '').localeCompare(b.date ?? b.account ?? '')
    )
    .map((n) => {
      const key = needKey(n);
      const stillMissing = view.missing.find((m) => needKey(m) === key);
      return {
        key,
        input: n.input,
        kind: n.input === 'equityAtStart' ? 'dong' : 'rate',
        ...(n.date ? { date: n.date } : {}),
        ...(n.account ? { account: n.account } : {}),
        ...((stillMissing?.usd ?? n.usd) !== undefined
          ? { usd: stillMissing?.usd ?? n.usd }
          : {}),
        ...(used.get(key) ? { saved: used.get(key) } : {}),
        missing: missing.has(key),
        ...(stillMissing?.chainStops
          ? { chainStops: stillMissing.chainStops }
          : {}),
      };
    });
}

/* ---- what is typed (S2-3) ---- */

export type TypedDong =
  | { dong: string }
  | { problem: 'empty' | 'format' | 'decimals' | 'long' }
  | { problem: 'twoWays'; grouped: string; decimal: string };

/** At most 15 digits, as the owner's save takes. */
const MAX_DONG_DIGITS = 15;
const GROUPED = /^[1-9]\d{0,2}(?:([.,\s])\d{3})(?:\1\d{3})*$/;

/**
 * A VND amount as typed, in whole đồng, read the way typedRate reads a
 * rate: with both marks the last is the decimal mark (only zeros may
 * follow it); one mark before groups of three groups thousands where the
 * page's language writes them so, and is otherwise refused with both
 * readings; a space always groups. A sign may lead.
 */
export function typedDong(text: string, lang: Lang): TypedDong {
  let s = text.trim().replace(/\s/g, ' ');
  if (!s) return { problem: 'empty' };
  const sign = s.startsWith('-') ? '-' : '';
  s = s.slice(sign.length).trim();
  if (!/^\d[\d., ]*$/.test(s)) return { problem: 'format' };
  const done = (digits: string): TypedDong => {
    const whole = digits.replace(/^0+(?=\d)/, '');
    if (whole.length > MAX_DONG_DIGITS) return { problem: 'long' };
    return { dong: whole === '0' ? '0' : `${sign}${whole}` };
  };
  if (/^\d+$/.test(s))
    return /^(0|[1-9]\d*)$/.test(s) ? done(s) : { problem: 'format' };
  const marks = new Set(s.replace(/\d/g, ''));
  if (marks.size === 1 && GROUPED.test(s)) {
    const mark = [...marks][0];
    const digits = s.replace(/\D/g, '');
    if (mark === ' ' || s.split(mark).length > 2) return done(digits);
    if (pack(lang).numbers.group === mark) return done(digits);
    return {
      problem: 'twoWays',
      grouped: `${sign}${digits}`,
      decimal: `${sign}${s.replace(mark, '.')}`,
    };
  }
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const int = s.slice(0, last);
  const frac = s.slice(last + 1);
  if (!/^\d+$/.test(frac) || int.includes(s[last]))
    return { problem: 'format' };
  const intDigits = /^(0|[1-9]\d*)$/.test(int)
    ? int
    : GROUPED.test(int)
    ? int.replace(/\D/g, '')
    : null;
  if (intDigits === null) return { problem: 'format' };
  if (!/^0+$/.test(frac)) return { problem: 'decimals' };
  return done(intDigits);
}

export type FieldRead =
  | { key: string; value: string }
  | { key: string; problem: string; grouped?: string; decimal?: string };

/** A field's typed text, read; null for one left empty. */
export function readField(
  f: Pick<StatementField, 'key' | 'kind'>,
  text: string | undefined,
  lang: Lang
): FieldRead | null {
  if (!text?.trim()) return null;
  const r: TypedRate | TypedDong =
    f.kind === 'rate' ? typedRate(text, lang) : typedDong(text, lang);
  if ('rate' in r) return { key: f.key, value: r.rate };
  if ('dong' in r) return { key: f.key, value: r.dong };
  return { key: f.key, ...r };
}

/* ---- the read-back (S2-3) and the doubt (S3-2) ---- */

/** A year rate's read-back figure, in the books' currency. */
export const SAMPLE = '1000';

/**
 * Under a rate: a figure from these books in both currencies at it (a
 * movement's own amount; for a year rate, 1,000 of the books' currency).
 * Under equity at the start: the rate it implies against the books'
 * figure for that account, when the books have one.
 */
export function readBack(
  f: Pick<StatementField, 'kind' | 'usd'>,
  value: string
): { usd: string; vnd: string } | { implied: string } | null {
  if (f.kind === 'rate') {
    const usd = f.usd && Number(f.usd) !== 0 ? f.usd.replace(/^-/, '') : SAMPLE;
    return { usd, vnd: inDong(usd, value) };
  }
  if (!f.usd || Number(f.usd) === 0) return null;
  return { implied: (Number(value) / Number(f.usd)).toFixed(2) };
}

/**
 * S3-2: a rate (or the rate equity implies) far from every other rate of
 * the year, saved or typed, and the year before's: a digit missing or one
 * too many. Nothing to compare with: no doubt.
 */
export function isDoubtful(rate: string, others: string[]): boolean {
  const near = others.filter((o) => o && Number(o) > 0);
  if (!near.length || !(Number(rate) > 0)) return false;
  return near.every((o) => isFar(rate, o));
}

/* ---- the save ---- */

export interface VndStatementRatesBody {
  fiscalYear: string;
  closingRate?: string | null;
  averageRate?: string | null;
  openingRate?: string | null;
  comparativeAverageRate?: string | null;
  comparativeOpeningRate?: string | null;
  spotRates?: { date: string; rate: string | null }[];
  equityAtStart?: { account: string; amount: string | null }[];
}

/**
 * The owner's save: each field read with a value, as the server takes it.
 * Fields left empty are left out (saving part is allowed, Product/UX Q4);
 * one emptied while changing a saved value clears it (null).
 */
export function bodyOf(
  year: Span,
  fields: StatementField[],
  reads: Map<string, FieldRead | null>,
  clear: Set<string> = new Set()
): VndStatementRatesBody {
  const body: VndStatementRatesBody = { fiscalYear: year.fromDate };
  for (const f of fields) {
    const r = reads.get(f.key);
    const value =
      r && 'value' in r ? r.value : clear.has(f.key) ? null : undefined;
    if (value === undefined) continue;
    if (f.input === 'spotRates')
      (body.spotRates ??= []).push({ date: f.date!, rate: value });
    else if (f.input === 'equityAtStart')
      (body.equityAtStart ??= []).push({ account: f.account!, amount: value });
    else body[f.input] = value;
  }
  return body;
}

/** How many will still be missing after a save of `reads`. */
export function missingAfter(
  fields: StatementField[],
  reads: Map<string, FieldRead | null>
): number {
  return fields.filter((f) => {
    if (!f.missing) return false;
    const r = reads.get(f.key);
    return !(r && 'value' in r);
  }).length;
}
