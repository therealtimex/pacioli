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
import { ApiError } from './api';
import { isIsoDate } from './format';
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

/** How many digits each side of the mark may hold. */
export interface DigitLimits {
  int: number;
  frac: number;
}

function finish(limits: DigitLimits, int: string, frac = ''): TypedRate {
  if (frac.length > limits.frac) return { problem: 'decimals' };
  const rate = frac ? `${int}.${frac}` : int;
  if (!/[1-9]/.test(rate)) return { problem: 'zero' };
  return int.length > limits.int ? { problem: 'long' } : { rate };
}

/**
 * Issue 241: other figures typed on a page (a covenant's limit, an amount)
 * are read the same way, with their own limits.
 */
export function typedRate(
  text: string,
  lang: Lang,
  limits: DigitLimits = { int: MAX_DIGITS, frac: MAX_DIGITS }
): TypedRate {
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
      if (!once || pack(lang).numbers.group === mark)
        return finish(limits, grouped);
      return {
        problem: 'twoWays',
        grouped,
        decimal: `${s.replace(mark, '.')}0`,
      };
    }
  }
  if (last < 0) {
    const int = plain(s);
    return int === null ? { problem: 'format' } : finish(limits, int);
  }
  const int = plain(s.slice(0, last));
  const frac = s.slice(last + 1);
  // The decimal mark can't also group the digits before it.
  if (int === null || !/^\d+$/.test(frac) || s.indexOf(s[last]) !== last)
    return { problem: 'format' };
  return finish(limits, int, frac);
}

/* ------------------------------------------------------------------ */
/* What the server says (agent-tools/vndRateOwner.ts)                   */
/* ------------------------------------------------------------------ */

export type Side = 'in' | 'out';
export type Method = 'one' | 'two';
/** One field's slot: one rate for all, or one for each direction. */
export type Slot = 'both' | Side;

export interface RateDocument {
  referenceType: string;
  referenceName: string;
  date: string;
  party: string | null;
  currency: string;
  amount: string;
  side: Side | null;
  /** A journal entry not posted yet. */
  draft?: boolean;
  advances?: { payment: string; date: string; amount: string }[];
}
export interface RecordedRate extends RateDocument {
  name: string;
  rate: string;
  source: string;
  recordedBy: string;
  recordedAt: string;
  earlier: number;
  /** Issue 470: the recorded VAT return that it is on, and its rate then. */
  filed?: { period: string; rate: string };
}
export interface VndRatesView {
  booksCurrency: string;
  from: string;
  to: string;
  perSave: number;
  choice: {
    method: Method;
    sources: { both?: string; in?: string; out?: string };
  } | null;
  missing: RateDocument[];
  recorded: RecordedRate[];
  last: { currency: string; side: Side | null; rate: string; date: string }[];
}
export interface VndRatesBody {
  method?: Method;
  sources?: { both?: string; in?: string; out?: string };
  rates: {
    referenceType: string;
    referenceName: string;
    rate: string;
    source: string;
    seen: string | null;
    side?: Side;
  }[];
}

export const docKey = (d: { referenceType: string; referenceName: string }) =>
  `${d.referenceType}/${d.referenceName}`;

/* ---- the days ---- */

export interface RateField {
  key: string;
  date: string;
  currency: string;
  slot: Slot;
  docs: RateDocument[];
}
export interface RateDay {
  date: string;
  docs: RateDocument[];
  fields: RateField[];
  /** Two rates: the documents that don't say their side. */
  asks: RateDocument[];
}

/**
 * The documents by day, in order. With one rate a day has a field per
 * currency; with two, a field per direction its documents take. A document
 * with no side of its own is asked about, and has no field until answered.
 */
export function rateDays(
  docs: RateDocument[],
  method: Method | '',
  sides: Record<string, Side | undefined>
): RateDay[] {
  const days = new Map<string, RateDay>();
  for (const d of docs) {
    const day = days.get(d.date) ?? {
      date: d.date,
      docs: [],
      fields: [],
      asks: [],
    };
    days.set(d.date, day);
    day.docs.push(d);
    if (!method) continue;
    if (method === 'two' && !d.side) day.asks.push(d);
    const slot = method === 'one' ? 'both' : d.side ?? sides[docKey(d)];
    if (!slot) continue;
    const key = `${d.date}|${d.currency}|${slot}`;
    const field = day.fields.find((f) => f.key === key);
    if (field) field.docs.push(d);
    else
      day.fields.push({
        key,
        date: d.date,
        currency: d.currency,
        slot,
        docs: [d],
      });
  }
  const order: Slot[] = ['both', 'in', 'out'];
  for (const day of days.values())
    day.fields.sort(
      (a, b) =>
        a.currency.localeCompare(b.currency) ||
        order.indexOf(a.slot) - order.indexOf(b.slot)
    );
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/* ---- money ---- */

/** round(amount × rate) to the đồng, half away from zero, exact. */
export function inDong(amount: string, rate: string): string {
  const parse = (v: string): [bigint, number] => {
    const [int, frac = ''] = v.replace('-', '').split('.');
    return [BigInt(int + frac), frac.length];
  };
  const [a, x] = parse(amount);
  const [r, y] = parse(rate);
  const scale = 10n ** BigInt(x + y);
  const whole = (2n * a * r + scale) / (2n * scale);
  return `${amount.startsWith('-') && whole ? '-' : ''}${whole}`;
}

/* ---- what is being typed ---- */

export interface RateDraft {
  method: Method | '';
  /** The sources above the list, without a date. */
  sources: { both: string; in: string; out: string };
  /** Words in place of each day's date ("average for August 2026"). */
  dateWords: string;
  typed: Record<string, string | undefined>;
  /** A day's own source, whole, with its date. */
  own: Record<string, string | undefined>;
  sides: Record<string, Side | undefined>;
  /** The doubt the owner said is right, as it stood. */
  sure: Record<string, string | undefined>;
}
export const newDraft = (): RateDraft => ({
  method: '',
  sources: { both: '', in: '', out: '' },
  dateWords: '',
  typed: {},
  own: {},
  sides: {},
  sure: {},
});

export const slotsOf = (method: Method | ''): Slot[] =>
  method === 'one' ? ['both'] : method === 'two' ? ['in', 'out'] : [];

/** The longest source the record takes. */
export const SOURCE_MAX = 200;

/** A field's source: the day's own, else the one above with its date. */
export function sourceOf(draft: RateDraft, f: RateField): string {
  const own = draft.own[f.key];
  if (own !== undefined) return own.trim();
  const base = draft.sources[f.slot].trim();
  return base ? `${base}, ${draft.dateWords.trim() || f.date}` : '';
}

/** Further than this from the last one: the owner is asked. */
const FAR = 0.05;

export interface Doubt {
  /** i18n key under `rates.doubt.`. */
  kind: 'far' | 'swapped';
  rate: string;
  date: string;
}

/**
 * What looks wrong with a rate that can be read: far from the last one of
 * the same side (this save's earlier days too: a first save has no other),
 * or money in above money out on one day (a bank buys for less than it
 * sells).
 */
export function doubtsOf(
  f: RateField,
  rate: string,
  fields: { field: RateField; rate: string }[],
  view: Pick<VndRatesView, 'recorded' | 'last'>
): Doubt[] {
  const out: Doubt[] = [];
  const sameSide = (side: Side | null) => f.slot === 'both' || side === f.slot;
  const before = [
    ...view.last
      .filter((l) => l.currency === f.currency && sameSide(l.side))
      .map((l) => ({ date: l.date, rate: l.rate })),
    ...view.recorded
      .filter((r) => r.currency === f.currency && sameSide(r.side))
      .map((r) => ({ date: r.date, rate: r.rate })),
    ...fields
      .filter((x) => x.field.currency === f.currency && x.field.slot === f.slot)
      .filter((x) => x.field.key !== f.key)
      .map((x) => ({ date: x.field.date, rate: x.rate })),
  ].filter((x) => x.date <= f.date);
  const last = before.reduce<{ date: string; rate: string } | null>(
    (a, b) => (!a || b.date >= a.date ? b : a),
    null
  );
  if (last && isFar(rate, last.rate)) out.push({ kind: 'far', ...last });
  if (f.slot === 'in') {
    const sold = fields.find(
      (x) =>
        x.field.date === f.date &&
        x.field.currency === f.currency &&
        x.field.slot === 'out'
    );
    if (sold && Number(rate) > Number(sold.rate))
      out.push({ kind: 'swapped', rate: sold.rate, date: f.date });
  }
  return out;
}
export const isFar = (rate: string, last: string) =>
  Math.abs(Number(rate) - Number(last)) > FAR * Number(last);

/** The doubt as it stood: a tick counts for this rate and these doubts. */
export const doubtMark = (rate: string, doubts: Doubt[]) =>
  doubts.length
    ? [rate, ...doubts.map((d) => `${d.kind} ${d.rate}`)].join('|')
    : '';

/* ---- one field, read ---- */

export interface FieldRead {
  field: RateField;
  text: string;
  /** null: nothing typed. */
  read: TypedRate | null;
  rate: string | null;
  source: string;
  doubts: Doubt[];
  /** What stops the save here, or null. */
  stop: 'rate' | 'doubt' | 'source' | 'long' | null;
}

/** Every field on screen, read together (a doubt looks at the others). */
export function readFields(
  days: RateDay[],
  draft: RateDraft,
  view: Pick<VndRatesView, 'recorded' | 'last'>,
  lang: Lang
): Map<string, FieldRead> {
  const first = days
    .flatMap((d) => d.fields)
    .map((field) => {
      const text = draft.typed[field.key] ?? '';
      const read = text.trim() ? typedRate(text, lang) : null;
      return {
        field,
        text,
        read,
        rate: read && 'rate' in read ? read.rate : null,
      };
    });
  const good = first.flatMap((x) =>
    x.rate ? [{ field: x.field, rate: x.rate }] : []
  );
  return new Map(
    first.map((x) => {
      const doubts = x.rate ? doubtsOf(x.field, x.rate, good, view) : [];
      const source = sourceOf(draft, x.field);
      const stop = !x.read
        ? null
        : !x.rate
        ? 'rate'
        : doubts.length && draft.sure[x.field.key] !== doubtMark(x.rate, doubts)
        ? 'doubt'
        : !source
        ? 'source'
        : source.length > SOURCE_MAX
        ? 'long'
        : null;
      return [x.field.key, { ...x, source, doubts, stop }];
    })
  );
}

/** The save's body: every field on screen with a rate. */
export function ratesBody(reads: FieldRead[], draft: RateDraft): VndRatesBody {
  const sources: Record<string, string> = {};
  for (const slot of slotsOf(draft.method))
    if (draft.sources[slot].trim()) sources[slot] = draft.sources[slot].trim();
  return {
    ...(draft.method ? { method: draft.method, sources } : {}),
    rates: reads.flatMap((x) =>
      x.rate
        ? x.field.docs.map((d) => ({
            referenceType: d.referenceType,
            referenceName: d.referenceName,
            rate: x.rate as string,
            source: x.source,
            seen: null,
            ...(x.field.slot !== 'both' && !d.side
              ? { side: x.field.slot }
              : {}),
          }))
        : []
    ),
  };
}

/* ---- Recorded: one row per day, currency, rate and source ---- */

export interface RecordedGroup {
  key: string;
  date: string;
  currency: string;
  rate: string;
  source: string;
  docs: RecordedRate[];
}
export function recordedGroups(rows: RecordedRate[]): RecordedGroup[] {
  const out = new Map<string, RecordedGroup>();
  for (const r of rows) {
    const key = [r.date, r.currency, Number(r.rate), r.source].join('|');
    const g = out.get(key);
    if (g) g.docs.push(r);
    else
      out.set(key, {
        key,
        date: r.date,
        currency: r.currency,
        rate: r.rate,
        source: r.source,
        docs: [r],
      });
  }
  return [...out.values()];
}

/**
 * A recorded rate being changed. The page holds it, so it lives through a
 * change of tab or period, and leaving asks about it (Product/UX 4).
 */
export interface RateEdit {
  group: RecordedGroup | null;
  rate: string;
  source: string;
  why: string;
  sure: boolean;
}
export const newEdit = (): RateEdit => ({
  group: null,
  rate: '',
  source: '',
  why: '',
  sure: false,
});
/** Whether anything was typed, against the rate as the page wrote it. */
export const edited = (e: RateEdit, rateText: string) =>
  !!e.group &&
  (e.rate !== rateText || e.source !== e.group.source || !!e.why.trim());

/* ---- the returns' link, and the way back ---- */

export const RETURNS = {
  'vat-return': { path: '/vat-return', query: 'period', key: 'nav.vatReturn' },
  'pit-return': { path: '/pit-return', query: 'period', key: 'nav.pitReturn' },
  'cit-return': { path: '/cit-return', query: 'year', key: 'nav.citReturn' },
  'cit-quarters': {
    path: '/cit-quarters',
    query: 'year',
    key: 'nav.citQuarters',
  },
  // issue 109 (task vn11): the contractor tax return's month.
  'contractor-return': {
    path: '/contractor-return',
    query: 'period',
    key: 'nav.contractorReturn',
  },
  // issue 111 A (task vn11): the year's transactions with related parties.
  'related-year': {
    path: '/related-parties/year',
    query: 'year',
    key: 'relYear.title',
  },
} as const;
export type ReturnKind = keyof typeof RETURNS;

/** "2026-08", "2026-Q3" or "2026": its first and last day, or null. */
export function periodDays(
  period: string
): { from: string; to: string } | null {
  const m = /^(\d{4})(?:-(?:(0[1-9]|1[0-2])|Q([1-4])))?$/.exec(period);
  if (!m) return null;
  const [, year, month, quarter] = m;
  const first = month ? Number(month) : quarter ? Number(quarter) * 3 - 2 : 1;
  const last = month ? first : quarter ? first + 2 : 12;
  const two = (n: number) => String(n).padStart(2, '0');
  const end = new Date(Date.UTC(Number(year), last, 0)).getUTCDate();
  return {
    from: `${year}-${two(first)}-01`,
    to: `${year}-${two(last)}-${two(end)}`,
  };
}

/**
 * The documents the return named, kept for the page it links to (too many
 * for an address). After a reload they are gone: the page then shows the
 * whole period's, and doesn't call them the return's.
 */
let named: { for: ReturnKind; period: string; docs: Set<string> } | null = null;
export function nameDocuments(
  kind: ReturnKind,
  period: string,
  docs: { referenceType?: string; referenceName: string }[]
) {
  named = {
    for: kind,
    period,
    docs: new Set(
      docs.map((d) =>
        docKey({
          referenceType: d.referenceType ?? '',
          referenceName: d.referenceName,
        })
      )
    ),
  };
}
/**
 * The page for a return's documents, with their first and last day: a
 * return also names documents outside its own period (CIT by quarter reads
 * the year before's income, a PIT return a payroll entry posted later).
 */
export function ratesLink(
  kind: ReturnKind,
  period: string,
  docs: { date?: string }[],
  /** The contractor tax return of one payment (lib/fctReturn payKey). */
  payment?: string
) {
  const dates = docs.map((d) => d.date ?? '').filter(isIsoDate);
  dates.sort();
  return {
    path: '/vnd-rates',
    query: {
      for: kind,
      period,
      ...(dates.length ? { from: dates[0], to: dates[dates.length - 1] } : {}),
      ...(payment ? { payment } : {}),
    },
  };
}

export interface FromReturn {
  kind: ReturnKind;
  period: string;
  from: string;
  to: string;
  /** The documents it named; null after a reload. */
  docs: Set<string> | null;
  back: { path: string; query: Record<string, string> };
}
export function fromReturn(query: Record<string, unknown>): FromReturn | null {
  const kind = String(query.for ?? '') as ReturnKind;
  const period = String(query.period ?? '');
  const days = periodDays(period);
  if (!Object.prototype.hasOwnProperty.call(RETURNS, kind) || !days)
    return null;
  const r = RETURNS[kind];
  const from = String(query.from ?? '');
  const to = String(query.to ?? '');
  // Its documents' own days; an address without them: the return's period.
  const own = isIsoDate(from) && isIsoDate(to) && from <= to;
  return {
    kind,
    period,
    ...(own ? { from, to } : days),
    docs:
      named && named.for === kind && named.period === period
        ? named.docs
        : null,
    back: {
      path: r.path,
      query: {
        [r.query]: period,
        ...(kind === 'contractor-return' && typeof query.payment === 'string'
          ? { payment: query.payment }
          : {}),
      },
    },
  };
}

/* ---- refusals ---- */

/** The read's refusal shown as a note: VND books, or outside Vietnam. */
export const ratesRefusalKey = (err: unknown): string | null =>
  err instanceof ApiError && err.code === 'BUSINESS_RULE_VIOLATION'
    ? 'rates.notHere'
    : null;

export interface Meanwhile {
  referenceType: string;
  referenceName: string;
  /** The row recorded: what a save that replaces it has seen. */
  name: string | null;
  rate: string | null;
  source: string | null;
  recordedBy: string | null;
}
/** The documents that got a rate after the page was read, or null. */
export function meanwhileOf(err: unknown): Meanwhile[] | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as { reason?: string; documents?: Meanwhile[] };
  return d.reason === 'VND_RATE_RECORDED_MEANWHILE' && d.documents?.length
    ? d.documents
    : null;
}
/** The document a refusal is about: its place in the rates sent, or null. */
export function refusedRate(err: unknown): number | null {
  if (!(err instanceof ApiError)) return null;
  const field = String((err.details as { field?: unknown })?.field ?? '');
  const m = /^vndRates\.rates\[(\d+)\]/.exec(field);
  return m ? Number(m[1]) : null;
}
