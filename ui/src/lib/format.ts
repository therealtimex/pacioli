/** Display helpers bound to the session's language and company currency. */
import {
  currencyDecimals,
  formatAmount,
  formatNumber,
  roundUnits,
  toUnits,
  unitsToString,
} from './money';
import { session, t } from './session';
import { formatDay } from './i18n';
import { shownZone, zonedParts, zoneLabel } from './zone';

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

/**
 * A price for each that was divided out, such as 105714.28571428571: two
 * decimals more than the currency has. One that somebody typed stays exact.
 */
export function amtEach(value: unknown, currency?: string | null) {
  const units = toUnits(value);
  const frac = String(value ?? '').split('.')[1] ?? '';
  if (units === null || frac.length <= 6) return amt(value, currency);
  const code = currency ?? session.company?.currency ?? null;
  return amt(unitsToString(roundUnits(units, decimalsFor(code) + 2)), currency);
}

/**
 * An amount within a sentence, to the currency's own decimals: books from
 * Frappe Books can hold more (21355.09761). What is signed is shown exactly.
 */
export function amtShort(value: unknown, currency?: string | null) {
  const units = toUnits(value);
  if (units === null) return amt(value, currency);
  const code = currency ?? session.company?.currency ?? null;
  const short = roundUnits(units, decimalsFor(code));
  return amt(short === 0n ? value : unitsToString(short), currency);
}

/** `amt`, naming the currency when it isn't the books' own (issue 318). */
export function amtNamed(value: unknown, currency: string | null | undefined) {
  const books = session.company?.currency;
  const text = amt(value, currency);
  return currency && books && currency !== books ? `${text} ${currency}` : text;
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

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/**
 * Task small75: a calendar date (YYYY-MM-DD) as the server's own sentences
 * write it (agent-tools/lateBills.ts dayWords), for a list beneath one:
 * 10 Dec 2026, 10/12/2026, 10.12.2026.
 */
export function dayInWords(iso: string, lang: string = session.lang): string {
  const [y, m, d] = iso.split('-');
  if (lang === 'vi') return `${d}/${m}/${y}`;
  if (lang === 'pl') return `${d}.${m}.${y}`;
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** A calendar date alone (YYYY-MM-DD): no time, so no zone. */
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * #84: the zone this page's times are in: the company's, from
 * `/api/session` (every role, ui r135) or the company view (the same
 * function on the server; Settings keeps both when it changes). The
 * browser's when neither gives one (an older server, or the tries failed).
 */
export function zone(): string {
  return shownZone(session.company?.timeZone ?? session.companyView?.timeZone);
}

/** #84: that zone's name for people, in the session's language. */
export function zoneName(): string {
  return zoneLabel(zone(), session.lang);
}

/**
 * #84: an ISO timestamp in the company's time zone, its date (as `day`) and
 * HH:mm, without the zone's name: for a table whose column heading names it
 * (`zoned`). Anywhere else, `when`.
 */
export function whenBare(iso: string | null | undefined) {
  if (!iso) return '';
  // ui r135 (core-dev-2 r105): a calendar date (a receipt with no time
  // stored) has no zone: the date as it is, never a made-up time.
  if (CALENDAR_DATE.test(iso)) return day(iso);
  const p = zonedParts(iso, zone());
  return p ? `${day(p.date)} ${p.time}` : iso;
}

/**
 * An ISO timestamp in the company's time zone (#84), its date (as `day`),
 * HH:mm and the zone named: "2026-12-07 14:05 (Ho Chi Minh)".
 */
export function when(iso: string | null | undefined) {
  if (iso && CALENDAR_DATE.test(iso)) return day(iso);
  const bare = whenBare(iso);
  if (!bare || bare === iso) return bare;
  return t('time.zoned', { time: bare, zone: zoneName() });
}

/**
 * #95: an ISO timestamp's date in the company's time zone (#84), as `day`
 * writes it: "the sign-in revoked 2026-12-08".
 */
export function zonedDay(iso: string | null | undefined) {
  if (!iso) return '';
  if (CALENDAR_DATE.test(iso)) return day(iso);
  const p = zonedParts(iso, zone());
  return p ? day(p.date) : iso;
}

/**
 * Task 70: `when` in two pieces, for a line that keeps each whole and may
 * break between them: the date and time, then the zone's words ("(Ho Chi
 * Minh)", vi "(giờ Hồ Chí Minh)"). A language whose words don't start with
 * the time gets it all as one piece.
 */
export function whenParts(iso: string | null | undefined): {
  time: string;
  zone: string;
} {
  const time = whenBare(iso);
  const whole = when(iso);
  return time && whole !== time && whole.startsWith(`${time} `)
    ? { time, zone: whole.slice(time.length + 1) }
    : { time: whole, zone: '' };
}

/** #84: a column heading naming the zone its times are in: "When (Ho Chi Minh)". */
export function zoned(heading: string) {
  return t('time.heading', { heading, zone: zoneName() });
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

/**
 * Task ga6 (Product/UX ga6 ask 4, S3-2 and S4-1): a sentence's parts, its
 * values that would break at a hyphen apart (`whole`), so a page keeps each
 * in a nowrap span (WholeText): "2025-01-" over "01" reads as two things.
 *
 * Task ga8 (issue 169, Product/UX ga8 ask 1): the one way to keep a value
 * whole in a sentence. Spans, never word joiners: a joiner is copied with
 * the text into a bank reference, a spreadsheet or a tax portal. Measured
 * in Chrome and WebKit, only hyphen-joined values break, so only these are
 * kept whole (dates with slashes or dots, times and amounts never break):
 * - an ISO date or month: 2026-12-15, 2026-12;
 * - a document number: capitals or digits joined by hyphens, ending in
 *   digits: SINV-1003, JV-SAMPLE-2001, HTX-PB-0001;
 * - a legal reference: 252/2026/NĐ-CP, 32(2)(b);
 * - a line range: [21]–[24];
 * - a Vietnamese book's code: S2c-HKD, S1-DNSN (task ga8 piece 3, for
 *   translate()'s word joiners, retired); not inside a book id
 *   ("VN-S2a-HKD"), which is data, not words;
 * - a Vietnamese statement's code: B01-DNSN, B01a-DNN, B09a-DN (task ga8
 *   follow-up, Product/UX ga8 ask 5 S4-2), the same way.
 * Ordinary hyphenated words ("non-taxable") keep breaking like words, and
 * a range's spaced dash ("2026-04 – 2027-03") and the space before a time
 * stay break points.
 */
export const WHOLE = new RegExp(
  [
    String.raw`\d+(?:\/\d+)*\/\p{Lu}+(?:-\p{Lu}+)+`,
    String.raw`\d+(?:\([\p{L}\d]+\)){2,}`,
    String.raw`\[\d+\][–-]\[\d+\]`,
    String.raw`(?<![\p{L}\d-])[SB]\d+\p{Ll}?-(?:HKD|DNSN|DNN|DN)(?![\p{L}\d])`,
    String.raw`\p{Lu}[\p{Lu}\d]*(?:-[\p{Lu}\d]+)*-\d[\p{Lu}\d]*`,
    String.raw`\d{4}-\d{2}(?:-\d{2})?(?![\d-])`,
  ].join('|'),
  'gu'
);
/**
 * Task ga9 (issue 169, sg lane's `unbroken`): `keep` names more words kept
 * whole as they are, before the rule above runs on the rest: an ordinary
 * hyphenated word the caller knows must not split ("separate-source" in
 * "the separate-source list", as a list's name). Matched exactly (case and
 * every character), leftmost first and, at one place, the longest; never
 * overlapping, whatever the order given. Empty strings are ignored. The
 * parts join back to the text unchanged, so a copy is the text itself.
 * Without `keep`, the parts are the rule's alone, as before ga9.
 */
export function wholeParts(
  text: string,
  keep: readonly string[] = []
): { text: string; whole: boolean }[] {
  const words = [...new Set(keep.filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );
  if (!words.length) return wholeByRule(text);
  const parts: { text: string; whole: boolean }[] = [];
  let rest = text;
  while (rest) {
    let first = -1;
    let word = '';
    for (const w of words) {
      const i = rest.indexOf(w);
      if (i >= 0 && (first < 0 || i < first)) [first, word] = [i, w];
    }
    if (first < 0) break;
    parts.push(...wholeByRule(rest.slice(0, first)));
    parts.push({ text: word, whole: true });
    rest = rest.slice(first + word.length);
  }
  parts.push(...wholeByRule(rest));
  return parts;
}

function wholeByRule(text: string): { text: string; whole: boolean }[] {
  const parts: { text: string; whole: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(WHOLE)) {
    const i = m.index ?? 0;
    if (i > at) parts.push({ text: text.slice(at, i), whole: false });
    parts.push({ text: m[0], whole: true });
    at = i + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), whole: false });
  return parts;
}

/**
 * Task ga6 (Product/UX ga6 S4-1): dateRange's days, one or two, for a page
 * that keeps each date whole (a nowrap span each, joined by " – "), so a
 * narrow cell breaks at the dash, never inside a date.
 */
export function dateRangeDays(
  from: string | null,
  to: string | null
): string[] {
  if (!from && !to) return [];
  return from === to ? [day(from)] : [day(from), day(to)];
}

/** Today in the company's time zone (#84; the browser's until it is known), YYYY-MM-DD. */
export function today() {
  return zonedParts(new Date(), zone())!.date;
}

/**
 * Task sw2 (ck1 F1): the first day of the calendar year `start` falls in,
 * or of this year in the company's zone (`today`), not the UTC clock's.
 */
export function calendarYearStart(start?: string | null): string {
  return `${(start || today()).slice(0, 4)}-01-01`;
}

/**
 * Task 70 v2 (Product/UX S4 on v1): how many calendar days before today an
 * ISO timestamp was, both days in the company's time zone (#84); null on
 * today, a later day, a calendar date or nothing.
 */
export function daysAgo(
  iso: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!iso || CALENDAR_DATE.test(iso)) return null;
  const then = zonedParts(iso, zone());
  const at = zonedParts(now, zone());
  if (!then || !at) return null;
  const days = Math.round(
    (Date.parse(`${at.date}T00:00:00Z`) -
      Date.parse(`${then.date}T00:00:00Z`)) /
      86_400_000
  );
  return days >= 1 ? days : null;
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
