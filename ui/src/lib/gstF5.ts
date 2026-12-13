/**
 * issue 120 SG7: Singapore's GST F5 return, as `GET /api/view/gst-f5` gives
 * it (agent-tools get_gst_f5_return): a read-only preview, never filed or
 * submitted. Every figure is the view's; this file only picks the period
 * (the financial year's quarters, its months, or other dates), says a
 * refusal or an issue in words, and writes the plain CSV.
 *
 * The period picker (the lead's decision (a), PRODUCTUX-sg7-sketch): there
 * is no stored GST cycle, so the quarters follow the financial year's start
 * (the company view's `fiscalYearStart`): the first quarter starts on that
 * day, each next one three months later. A quarter is labelled by its
 * dates, never "Q1".
 */

export { isSingapore } from './sgGst';

/** One of the 21 rows, in IRAS's order. */
export interface GstF5Box {
  box: number;
  /** IRAS's English label. */
  label: string;
  /**
   * The figure to type: whole dollars (1–5, 9, 13, 17) or cents (6–8); null
   * when not from the books, and Box 17's when its answer is no.
   */
  toEnter: string | null;
  /** The books' amount to the cent; null when not from the books (or Box 17's no). */
  exact: string | null;
  /**
   * Issue 120 SG9a part 2: Box 17's answer, yes whenever the period has an
   * SRLVG line (even at zero or below), else no; the page only words it
   * (Product/UX S4-1).
   */
  answer?: 'yes' | 'no';
  fromBooks: boolean;
  /** Where the figure comes from, or why the books don't tell it (the tool's English). */
  source: string;
  preview?: boolean;
  caveat?: string;
  closingEntriesLeftOut?: string[];
}

export type GstF5Box8Direction = 'payable' | 'claimable' | 'nil';

/** A document on a GST account other than its SR (TX) lines' GST. */
export interface GstF5TieDifference {
  schemaName: string;
  name: string;
  date: string;
  amount: string;
  /** Its number, with a journal entry's remark or the party. */
  label: string;
}

export interface GstF5Tie {
  account: string;
  box: number;
  code: string;
  /** Issue 120 SG9a: the codes whose GST is compared, the same in every period. */
  codes: string[];
  books: string;
  fromLines: string;
  difference: string;
  differences: GstF5TieDifference[];
}

export interface GstF5UncodedLine {
  schemaName: string;
  name: string;
  date: string;
  party: string | null;
  line: number;
  item: string | null;
  tax: string | null;
  amount: string;
  status: 'draft' | 'posted';
}

export interface GstF5Settlement {
  schemaName: string;
  name: string;
  date: string;
  kind: 'payment' | 'refund' | 'offset';
  amount: string;
  gstOutputDebited?: string;
  gstInputCredited?: string;
}

export interface GstF5Issue {
  code: string;
  message: string;
  [more: string]: unknown;
}

export interface GstF5Return {
  preview: string;
  form: string;
  source?: Record<string, string>;
  period: { fromDate: string; toDate: string; ended: boolean };
  currency: string;
  registered: boolean;
  boxes: GstF5Box[];
  box8Direction: GstF5Box8Direction;
  byCode?: unknown;
  settlements: GstF5Settlement[];
  tie: GstF5Tie[];
  uncodedLines: GstF5UncodedLine[];
  issues: GstF5Issue[];
  /** Issue 120 SG9a part 2: the agent's InvoiceNow line, with a GST number. */
  invoiceNow?: string;
  note: string;
}

/**
 * Issue 120, InvoiceNow slice 1 (its screen): one thing a document or the
 * company lacks for InvoiceNow, by its code. The view never sends the
 * check's English words (the lane's S2-1): the page words it from `code`.
 */
export interface GstF5InvoiceNowLack {
  code: string;
  level: string;
  /** The lines' numbers for a line lack, in order; [] otherwise. */
  lines: number[];
  /**
   * An address the document kept from when it was posted: adding it now
   * won't reach this document.
   */
  fixed: boolean;
}

/** A document with lacks of its own, or whose scope isn't known (uncoded). */
export interface GstF5InvoiceNowDocument {
  schemaName: string;
  /** Its title as its print names it (Sales Invoice, Credit Note, …). */
  type: string;
  name: string;
  date: string;
  party: string | null;
  scope: 'in' | 'uncoded';
  /** A credit note (sales) or debit note (purchases). */
  isReturn: boolean;
  side: 'sales' | 'purchase';
  lacks: GstF5InvoiceNowLack[];
}

/**
 * Issue 120, InvoiceNow slice 1 (its screen): `GET /api/view/gst-f5`'s
 * `invoiceNow`, beside the return, from check_invoicenow_readiness for the
 * same period: only for a GST-registered company and a period ending on
 * or after 1 November 2025, never on a refusal.
 */
export interface GstF5InvoiceNow {
  ready: boolean;
  counts: {
    inScope: number;
    ready: number;
    /** In scope, with lacks of their own. */
    withLacks: number;
    /** In scope, none of their own, but the company lacks something. */
    waitingOnCompany: number;
    uncoded: number;
    outOfScope: number;
    /** A document with two reasons counts under each. */
    outOfScopeByReason: { reason: string; documents: number }[];
    notCounted: { drafts: number; cancelled: number };
  };
  /** The company as it stands now: said once, not per document. */
  companyLacks: { code: string }[];
  /** At most 200, by date. */
  documents: GstF5InvoiceNowDocument[];
  documentsListed: number;
  documentsToList: number;
}

/** A period by its first and last day (YYYY-MM-DD, inclusive). */
export interface GstF5Period {
  from: string;
  to: string;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date "YYYY-MM-DD". */
function isDay(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = DAY.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (
    d.getUTCFullYear() === +m[1] &&
    d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3]
  );
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The month's length (1–12). */
const monthDays = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * `day` moved by `n` months, keeping its day of the month where the month
 * has it, else the month's last day (31 January + 1 month: 28 or 29
 * February).
 */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const months = y * 12 + (m - 1) + n;
  const ny = Math.floor(months / 12);
  const nm = (months % 12) + 1;
  return iso(new Date(Date.UTC(ny, nm - 1, Math.min(d, monthDays(ny, nm)))));
}

/** The day before `day`. */
export function dayBefore(day: string): string {
  return iso(new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000));
}

/**
 * The financial year's first day as "MM-DD", from the company view's
 * `fiscalYearStart` ("YYYY-MM-DD"); the calendar year without one.
 */
export function fiscalStartOf(fiscalYearStart: string | null | undefined) {
  return isDay(fiscalYearStart) ? fiscalYearStart.slice(5) : '01-01';
}

/** The first day of the financial year with `monthDay` in a given year. */
function startIn(year: number, monthDay: string): string {
  const [m, d] = monthDay.split('-').map(Number);
  const day = Math.min(d, monthDays(year, m));
  return `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(
    2,
    '0'
  )}`;
}

/** The financial year that `day` is in, by its first day ("MM-DD"). */
export function financialYearOf(day: string, monthDay: string): GstF5Period {
  const y = Number(day.slice(0, 4));
  const from =
    startIn(y, monthDay) <= day
      ? startIn(y, monthDay)
      : startIn(y - 1, monthDay);
  return {
    from,
    to: dayBefore(startIn(Number(from.slice(0, 4)) + 1, monthDay)),
  };
}

/**
 * The financial year's four quarters: the first from its first day, each
 * next one three months later; each ends the day before the next starts
 * (the last, on the year's last day).
 */
export function fiscalQuarters(year: GstF5Period): GstF5Period[] {
  return [0, 1, 2, 3].map((k) => ({
    from: addMonths(year.from, 3 * k),
    to: k === 3 ? year.to : dayBefore(addMonths(year.from, 3 * (k + 1))),
  }));
}

/**
 * The financial year's months: the twelve calendar months from the one it
 * starts in, each from its 1st to its last day.
 */
export function fiscalMonths(year: GstF5Period): GstF5Period[] {
  const first = `${year.from.slice(0, 7)}-01`;
  return Array.from({ length: 12 }, (_, k) => {
    const from = addMonths(first, k);
    const [y, m] = from.split('-').map(Number);
    return { from, to: `${from.slice(0, 8)}${monthDays(y, m)}` };
  });
}

/** A month by its name in the reader's language: "February 2026", "luty 2026". */
export function monthLabel(from: string, locale: string): string {
  const [y, m] = from.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(y, m - 1, 1));
}

/** plan-120 Q4: the F5 is read from 1 January 2024 (the view refuses before). */
export const GST_F5_FROM = '2024-01-01';

/**
 * The default: the last quarter of the financial year that has ended
 * before `today` (the company's), not the one in progress.
 */
export function lastEndedQuarter(today: string, monthDay: string): GstF5Period {
  const year = financialYearOf(today, monthDay);
  const ended = fiscalQuarters(year).filter((q) => q.to < today);
  if (ended.length) return ended[ended.length - 1];
  return fiscalQuarters(financialYearOf(dayBefore(year.from), monthDay))[3];
}

/**
 * The financial years the picker offers, the latest first: from the one
 * 1 January 2024 is in to the one today is in, and the shown period's
 * year whichever side of them it is.
 */
export function financialYears(
  today: string,
  monthDay: string,
  shown: GstF5Period
): GstF5Period[] {
  const first = [GST_F5_FROM, shown.from].sort()[0];
  const last = [today, shown.from].sort()[1];
  const out: GstF5Period[] = [];
  let year = financialYearOf(last, monthDay);
  while (year.to >= first) {
    out.push(year);
    year = financialYearOf(dayBefore(year.from), monthDay);
  }
  return out;
}

/** The address's period (`?from=&to=`), or null when it gives none. */
export function gstF5PeriodOf(query: {
  from?: unknown;
  to?: unknown;
}): GstF5Period | null {
  const { from, to } = query;
  return isDay(from) && isDay(to) && from <= to ? { from, to } : null;
}

/** A period as the picker's value: "2026-02-01..2026-04-30". */
export const periodKey = (p: GstF5Period) => `${p.from}..${p.to}`;

/** The refusals the view gives in its details.reason, in words (keys). */
export const GST_F5_REFUSALS: Record<string, string> = {
  GST_F5_PERIOD_BEFORE_2024: 'gstF5.refused.before2024',
  GST_F5_NOT_SINGAPORE: 'gstF5.refused.notSingapore',
};

/** A refusal's words (an i18n key), or null for another error. */
export function gstF5RefusalKey(err: unknown): string | null {
  const d = (err as { details?: { reason?: unknown } } | null)?.details;
  const reason = typeof d?.reason === 'string' ? d.reason : '';
  return GST_F5_REFUSALS[reason] ?? null;
}

/**
 * The state line (Product/UX's sketch): the first that applies, between
 * the picker and the boxes. `notRegistered` shows no boxes, tie, Print or
 * CSV; `notEnded` and `uncoded` show the boxes under them. The two
 * refusals are the page's (there is no return to read them from). A period
 * not ended with uncoded lines shows the uncoded warning under it too
 * (GstF5Sheet; Product/UX S4-1 on SG7).
 */
export type GstF5State = 'notRegistered' | 'notEnded' | 'uncoded' | null;

export function gstF5State(r: GstF5Return): GstF5State {
  if (!r.registered) return 'notRegistered';
  if (!r.period.ended) return 'notEnded';
  if (r.uncodedLines.length) return 'uncoded';
  return null;
}

/**
 * The boxes Pacioli fills with whole dollars, the books' cents beside.
 * Issue 120 SG9a part 2: Box 9 (the ME lines' value), and Box 17's value
 * under a yes (Product/UX on the F5 page ask).
 */
export const WHOLE_DOLLAR_BOXES: readonly number[] = [1, 2, 3, 4, 5, 9, 13, 17];

/**
 * The boxes shown with their figure only, never the books' amount (on the
 * page, on paper and in the CSV): Box 4 is the sum of the entered Boxes 1
 * to 3, so "2,034 from 2,035.06" would read as a rounding error
 * (Product/UX S3-2 on SG7).
 */
export const FIGURE_ONLY_BOXES: readonly number[] = [4];

/** A box's own words in vi and pl (IRAS's English label is the view's). */
export const boxKey = (box: number) => `gstF5.box.${box}`;

/**
 * A box's label as the page shows it: IRAS's English label from the view
 * in English; in Vietnamese and Polish the box's own words (the box number
 * is the same), or IRAS's when a box is new to the page.
 */
export function boxLabel(
  b: Pick<GstF5Box, 'box' | 'label'>,
  lang: string,
  tr: (key: string) => string
): string {
  if (lang === 'en') return b.label;
  const key = boxKey(b.box);
  const words = tr(key);
  return words === key ? b.label : words;
}

/** Box 8's figure to show beside its direction in words: without its sign. */
export const unsigned = (v: string) => v.replace(/^-/, '');

/** The issues the page lists under "To look at" (uncoded lines have their own list). */
export const LINE_ISSUES: readonly string[] = [
  'LINE_WITHOUT_GST_CODE',
  'LINE_NOT_SG_GST_CODE',
];

/** A CSV cell, quoted when it must be (RFC 4180). */
function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** The CSV's words, in the page's language. */
export interface GstF5CsvWords {
  /** The incomplete-lines sentence, or null when every line has its code. */
  incomplete: string | null;
  box: string;
  label: string;
  toEnter: string;
  inBooks: string;
  notFromBooks: string;
  /** A box's label as the table shows it. */
  labelOf: (b: GstF5Box) => string;
  /**
   * Box 8's direction in words, as the page shows it beside the figure;
   * null when it shows none (Product/UX S4-5 on SG7).
   */
  box8Direction: string | null;
  /** Issue 120 SG9a part 2: Box 17's answer in words ("Yes", "No"). */
  box17Answer: { yes: string; no: string };
}

/**
 * The return as a CSV, in IRAS's order: the incomplete-lines sentence
 * first when it applies, then box, label, figure to enter and the amount
 * in the books. Figures are the view's own strings, plain ("-" if
 * negative, never the screen's "−", no grouping); a box not from the books
 * says so where the figure would be. Box 8's label carries its direction in
 * words, the figure its sign; Box 4 has no amount in the books (S3-2).
 * Issue 120 SG9a part 2 (Product/UX S4-2): Box 17's label carries its
 * answer in words, as Box 8's its direction; its figure is the value
 * alone, empty for no.
 */
export function gstF5Csv(r: GstF5Return, words: GstF5CsvWords): string {
  const rows: string[][] = [
    ...(words.incomplete ? [[words.incomplete], []] : []),
    [words.box, words.label, words.toEnter, words.inBooks],
    ...r.boxes.map((b) => [
      String(b.box),
      b.box === 8 && b.fromBooks && words.box8Direction
        ? `${words.labelOf(b)} (${words.box8Direction})`
        : b.box === 17 && b.fromBooks && b.answer
        ? `${words.labelOf(b)} (${words.box17Answer[b.answer]})`
        : words.labelOf(b),
      b.fromBooks ? b.toEnter ?? '' : words.notFromBooks,
      b.fromBooks && !FIGURE_ONLY_BOXES.includes(b.box) ? b.exact ?? '' : '',
    ]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** The CSV's file name: "GST-F5-2026-02-01-2026-04-30.csv". */
export const gstF5FileName = (r: GstF5Return) =>
  `GST-F5-${r.period.fromDate}-${r.period.toDate}.csv`;
