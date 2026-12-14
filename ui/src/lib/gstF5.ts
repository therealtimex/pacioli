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

import type { InjectionKey } from 'vue';
import { SG_TWO_SIDED_CODES } from './sgGst';

export { isSingapore } from './sgGst';

/** One of the 21 rows, in IRAS's order. */
export interface GstF5Box {
  box: number;
  /** IRAS's English label. */
  label: string;
  /**
   * The figure to type: whole dollars (1–5, 9, 13, 14, 17) or cents (6–8);
   * null when not from the books, and Box 14's or 17's when its answer is
   * no.
   */
  toEnter: string | null;
  /** The books' amount to the cent; null when not from the books (or Box 17's no). */
  exact: string | null;
  /**
   * Issue 120 SG9a part 2: Box 17's answer, yes whenever the period has an
   * SRLVG line (even at zero or below), else no; the page only words it
   * (Product/UX S4-1). Issue 120 SG9b: Box 14's the same way for TXRC-TS
   * lines, only when the company has a TXRC-TS template (else Box 14 isn't
   * from the books).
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
  /**
   * Issue 120 SG9a: the codes whose GST is compared, the same in every
   * period. Issue 120 SG9b: TXCA and TXRC-TS only where the company has
   * the template.
   */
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
  /**
   * Issue 120 sweep-3a2 (S3-3): an own TXCA or TXRC-TS of another shape, a
   * template with an IRAS code's name that isn't set up as that code.
   */
  namedAsCode?: boolean;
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
  /**
   * An invoice in scope with posted, uncancelled notes against it (credit
   * notes on a sale, debit notes on a purchase): how far they credit it.
   * Amounts are strings with 2 decimals in `currency`, the invoice's own;
   * the notes by date, then name.
   */
  credits?: {
    notes: { name: string; date: string; grandTotal: string }[];
    currency: string;
    total: string;
    credited: string;
    /** What isn't credited yet, never below 0.00. */
    left: string;
    full: boolean;
  };
  /**
   * Reversed: an invoice its notes credit in full that needs a correction,
   * or a listed note of such an invoice, which leaves with it. It keeps its
   * lacks and gets no InvoiceNow file. The page reads this flag, never
   * works it out.
   */
  reversed?: true;
  /** On a note that leaves with its reversed invoice: that invoice's name. */
  reverses?: string;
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
    /**
     * Of withLacks, the reversed ones (each with `reversed: true`), the
     * notes that leave with their invoices included. Missing in an answer
     * from before the view passed it: none.
     */
    reversed?: number;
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
 * under a yes (Product/UX on the F5 page ask). Issue 120 SG9b: Box 14's
 * value under a yes, as Box 17's.
 */
export const WHOLE_DOLLAR_BOXES: readonly number[] = [
  1, 2, 3, 4, 5, 9, 13, 14, 17,
];

/**
 * The yes-or-no boxes, shown as the view's answer with the value under a
 * yes: Box 17 (Issue 120 SG9a part 2) and Box 14 (Issue 120 SG9b), in the
 * same words.
 */
export const ANSWER_BOXES: readonly number[] = [14, 17];

/**
 * The boxes shown with their figure only, never the books' amount (on the
 * page, on paper and in the CSV): Box 4 is the sum of the entered Boxes 1
 * to 3, so "2,034 from 2,035.06" would read as a rounding error
 * (Product/UX S3-2 on SG7).
 */
export const FIGURE_ONLY_BOXES: readonly number[] = [4];

/**
 * Issue 120 SG9b (Product/UX S4-1 A): the two-sided codes the view names in
 * the tie, those whose template the company has, in the view's order
 * (TXCA, TXRC-TS); none for a company with neither.
 */
export function tieTwoSidedCodes(r: Pick<GstF5Return, 'tie'>): string[] {
  return SG_TWO_SIDED_CODES.filter((c) =>
    r.tie.some((a) => (a.codes ?? []).includes(c))
  );
}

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
  /**
   * Issue 120 SG9a part 2: Box 17's answer in words ("Yes", "No"); since
   * SG9b Box 14's too.
   */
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
 * alone, empty for no. Issue 120 SG9b: Box 14 the same, when from the
 * books.
 */
export function gstF5Csv(r: GstF5Return, words: GstF5CsvWords): string {
  const rows: string[][] = [
    ...(words.incomplete ? [[words.incomplete], []] : []),
    [words.box, words.label, words.toEnter, words.inBooks],
    ...r.boxes.map((b) => [
      String(b.box),
      b.box === 8 && b.fromBooks && words.box8Direction
        ? `${words.labelOf(b)} (${words.box8Direction})`
        : ANSWER_BOXES.includes(b.box) && b.fromBooks && b.answer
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

/* ------------------------------------------------------------------ */
/* Issue 120, InvoiceNow slice 1 (its screen): the readiness           */
/* ------------------------------------------------------------------ */

/**
 * The status line in the InvoiceNow note: the first that applies (the
 * lane's brief, section 2):
 * - `companyAndDocuments`: the company lacks something and documents
 *   lack data of their own;
 * - `company`: only the company lacks something (its documents wait on it);
 * - `documents`: documents lack data of their own;
 * - `uncoded`: none of those, but documents whose scope isn't known;
 * - `ready`: documents in scope, none lacking;
 * - `none`: nothing in scope.
 * The first three are "not ready", with the section at the page's end.
 */
export type GstF5InvoiceNowState =
  | 'companyAndDocuments'
  | 'company'
  | 'documents'
  | 'uncoded'
  | 'ready'
  | 'none';

export interface GstF5InvoiceNowStatus {
  state: GstF5InvoiceNowState;
  /**
   * In scope with lacks of their own ("{n} of {total}"): the documents that
   * wait only on the company aren't counted here, the company's own words
   * cover them (Product/UX's sketch: "your company's address and 5 of 14").
   */
  n: number;
  /** In scope. */
  total: number;
  /** Their scope not known (a line with no GST code). */
  uncoded: number;
  /**
   * Reversed, so in no group and not in `n`: a ready period with some
   * names them in its sentence; a not-ready one leaves them to the section.
   */
  reversed: number;
}

export function invoiceNowStatus(r: GstF5InvoiceNow): GstF5InvoiceNowStatus {
  const c = r.counts;
  const company = r.companyLacks.length > 0;
  const reversed = c.reversed ?? 0;
  // Only the documents still to act on: a reversed one is in no group.
  const n = Math.max(0, c.withLacks - reversed);
  const state: GstF5InvoiceNowState =
    company && n > 0
      ? 'companyAndDocuments'
      : company
      ? 'company'
      : n > 0
      ? 'documents'
      : c.uncoded > 0
      ? 'uncoded'
      : c.inScope > 0
      ? 'ready'
      : 'none';
  return { state, n, total: c.inScope, uncoded: c.uncoded, reversed };
}

/** The states that are "not ready": the section shows only with them. */
export const INVOICENOW_NOT_READY: readonly GstF5InvoiceNowState[] = [
  'companyAndDocuments',
  'company',
  'documents',
];

/**
 * The status line is at most 3 lines at 390 px (Product/UX S4): the
 * uncoded count goes in it as one more sentence only while the whole line,
 * its link included, has at most this many characters; otherwise the
 * section says it. Measured in Chromium at 390 px in the gallery (the line
 * 336 px wide, 14 px system-ui) in en, vi and pl: the longest line on 3
 * lines had 142 characters, the shortest on 4 had 139, so 130 leaves room
 * for a wider font.
 */
export const INVOICENOW_STATUS_MAX_CHARS = 130;

/** Whether `parts`, joined by spaces, fit the status line's 3 lines. */
export const fitsInvoiceNowStatus = (parts: readonly string[]) =>
  parts.join(' ').length <= INVOICENOW_STATUS_MAX_CHARS;

/**
 * The groups of documents with lacks of their own (in scope), in the
 * section's order:
 * - `correction`: a lack in the document itself, which a posted document
 *   can't change (a line, the rate, no party, an address it was posted
 *   with), so a correction is the way out;
 * - `customer` (the lane's S2-2): a sale whose only such lacks are the
 *   customer's address as it was posted or (Issue 120 in1c) its UEN as it
 *   was posted (PARTY_NO_LEGAL_ID). A sale to a private person needs no
 *   correction for now, so it isn't sent to be replaced; a sale with any
 *   other such lack is in `correction`, since the new invoice carries
 *   everything, and so is a purchase posted without its supplier's UEN;
 * - `details`: every lack is cleared by data outside the document, which
 *   it reads as it is now (the supplier's GST registration number, a
 *   party's address not kept from posting, in1c's unit codes), or by the
 *   owner's one-time confirmation of an older document's UEN
 *   (PARTY_LEGAL_ID_NOT_CONFIRMED, which an agent can't do) next to one
 *   of those, a customer GST number not signed among them;
 * - `confirm` (Issue 120 in1c, Product/UX's as-built S3-1), the last: a
 *   document whose only lack is that confirmation, so the owner's work
 *   per party isn't listed under the agent's line, one row per party.
 * Each document is in one group. In1c's DOCUMENT_NO_UUID is in
 * `correction`, its words saying to report it. Issue 120 L20 (the lead,
 * 12-14): LINE_RATE_MISMATCH is in `correction`; a draft's
 * CUSTOMER_NO_GST_NUMBER, cleared by the party's number, is a detail.
 * L30: a customer GST number not signed at posting
 * (CUSTOMER_GST_NUMBER_NOT_SIGNED) is a detail only beside an older UEN
 * the owner confirms (its row's own line: the number is confirmed on the
 * same page); with an identity stored nothing outside the document reaches
 * it, so it is to correct (`toCorrectOf`), the new invoice signing it.
 */
export type GstF5InvoiceNowGroup =
  | 'correction'
  | 'customer'
  | 'details'
  | 'confirm';
export const INVOICENOW_GROUPS: readonly GstF5InvoiceNowGroup[] = [
  'correction',
  'customer',
  'details',
  'confirm',
];

/** The party's address lacks (the whole address, or one part of it). */
export const INVOICENOW_PARTY_ADDRESS: readonly string[] = [
  'PARTY_NO_ADDRESS',
  'PARTY_NO_ADDRESS_LINE',
  'PARTY_NO_POSTAL_CODE',
  'PARTY_NO_COUNTRY',
];

/**
 * Issue 120 in1c: an older document's UEN, which only the owner's one-time
 * confirmation of the original invoice adds (no agent tool).
 */
export const INVOICENOW_OWNER_CONFIRMS = 'PARTY_LEGAL_ID_NOT_CONFIRMED';

/**
 * Issue 120 L20: an SRCA-S document posted without its customer's GST
 * registration number. A change to the customer won't reach it: the
 * owner confirms it with an older document's UEN (no link of its own),
 * else (L30) it is corrected with a credit note and a new invoice.
 */
export const INVOICENOW_NOT_SIGNED = 'CUSTOMER_GST_NUMBER_NOT_SIGNED';

/** A lack the agent clears with data outside the document, reaching it at once. */
const agentAdds = (l: GstF5InvoiceNowLack) =>
  l.code === 'SUPPLIER_NO_GST_NUMBER' ||
  l.code === 'CUSTOMER_NO_GST_NUMBER' ||
  l.code === 'LINE_NO_UNIT_CODE' ||
  (INVOICENOW_PARTY_ADDRESS.includes(l.code) && !l.fixed);

/**
 * A lack data outside the document clears, or the owner's confirmation
 * does; and a number not signed, which the owner confirms with an older
 * document's UEN (where there is none to confirm, `toCorrectOf` keeps it).
 */
export const clearedOutside = (l: GstF5InvoiceNowLack) =>
  agentAdds(l) ||
  l.code === INVOICENOW_OWNER_CONFIRMS ||
  l.code === INVOICENOW_NOT_SIGNED;

/**
 * Issue 120 L30: a document's lacks to correct, for its group and both
 * "Need a correction" openers (correctionRates, the section's way line):
 * every lack nothing outside the document clears. A customer GST number
 * not signed counts unless the document also waits on its older UEN,
 * whose confirmation adds the number on the same page: with an identity
 * stored nothing reaches it, and only a credit note and a new invoice,
 * which signs the number, do.
 */
export const toCorrectOf = (d: GstF5InvoiceNowDocument) =>
  d.lacks.filter(
    (l) =>
      !clearedOutside(l) ||
      (l.code === INVOICENOW_NOT_SIGNED &&
        !d.lacks.some((x) => x.code === INVOICENOW_OWNER_CONFIRMS))
  );

/**
 * A sale's lack the owner checks against the customer (a business is
 * corrected, a private person needs no correction for now): its address
 * or (in1c) its UEN, as it was posted.
 */
const customerCheck = (l: GstF5InvoiceNowLack) =>
  (INVOICENOW_PARTY_ADDRESS.includes(l.code) && l.fixed) ||
  l.code === 'PARTY_NO_LEGAL_ID';

/**
 * A document's group; null for one that isn't a row (uncoded, or none) and
 * for a reversed one: every group is something to do, and a reversed
 * document has nothing left (the section's tail names it).
 */
export function invoiceNowGroup(
  d: GstF5InvoiceNowDocument
): GstF5InvoiceNowGroup | null {
  if (d.scope !== 'in' || !d.lacks.length || d.reversed) return null;
  const toCorrect = toCorrectOf(d);
  if (!toCorrect.length)
    return d.lacks.every((l) => l.code === INVOICENOW_OWNER_CONFIRMS)
      ? 'confirm'
      : 'details';
  if (d.side === 'sales' && toCorrect.every(customerCheck)) return 'customer';
  return 'correction';
}

/** The rows, by group, each by date (the view's order within a day). */
export function invoiceNowGroups(
  r: GstF5InvoiceNow
): Record<GstF5InvoiceNowGroup, GstF5InvoiceNowDocument[]> {
  const out: Record<GstF5InvoiceNowGroup, GstF5InvoiceNowDocument[]> = {
    correction: [],
    customer: [],
    details: [],
    confirm: [],
  };
  for (const d of r.documents) {
    const g = invoiceNowGroup(d);
    if (g) out[g].push(d);
  }
  for (const g of INVOICENOW_GROUPS)
    out[g] = out[g]
      .map((d, i) => ({ d, i }))
      .sort((a, b) =>
        a.d.date === b.d.date ? a.i - b.i : a.d.date < b.d.date ? -1 : 1
      )
      .map((x) => x.d);
  return out;
}

/**
 * The reversed invoices, by date (the view's order within a day), for the
 * section's tail: each with its notes' names, from its credits, and the
 * listed notes that leave with it (`reverses` its name, the same side),
 * which keep their lacks so the tail can say them. A leaving note whose
 * invoice the view didn't list still gets its line, under that invoice's
 * name, so it is never dropped.
 */
export function invoiceNowReversed(r: GstF5InvoiceNow): {
  schemaName: string;
  name: string;
  date: string;
  /** The notes that credit it, by date then name. */
  notes: string[];
  /** Its listed notes that leave with it, with their own lacks. */
  leaving: GstF5InvoiceNowDocument[];
}[] {
  const out: ReturnType<typeof invoiceNowReversed> = [];
  const key = (schemaName: string, name: string) => `${schemaName}:${name}`;
  const byKey = new Map<string, ReturnType<typeof invoiceNowReversed>[0]>();
  for (const d of r.documents)
    if (d.reversed && !d.reverses) {
      const row = {
        schemaName: d.schemaName,
        name: d.name,
        date: d.date,
        notes: (d.credits?.notes ?? []).map((m) => m.name),
        leaving: [],
      };
      out.push(row);
      byKey.set(key(d.schemaName, d.name), row);
    }
  for (const d of r.documents) {
    if (!d.reversed || !d.reverses) continue;
    let row = byKey.get(key(d.schemaName, d.reverses));
    if (!row) {
      row = {
        schemaName: d.schemaName,
        name: d.reverses,
        date: d.date,
        notes: [],
        leaving: [],
      };
      out.push(row);
      byKey.set(key(d.schemaName, d.reverses), row);
    }
    row.leaving.push(d);
    if (!row.notes.includes(d.name)) row.notes.push(d.name);
  }
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) =>
      a.x.date === b.x.date ? a.i - b.i : a.x.date < b.x.date ? -1 : 1
    )
    .map((y) => y.x);
}

/**
 * Issue 120 sweep-3a2 (Product/UX S4-2): Back from a document to the same
 * F5 (the same period, `key`) goes back to the place (`y`) with the groups
 * "Show all" opened still open. Kept across visits in this module, not in
 * storage, as the approvals list keeps its place (lib/inbox.ts inboxKept).
 */
export const gstF5Kept: {
  key: string;
  y: number;
  open: Record<GstF5InvoiceNowGroup, boolean>;
} = {
  key: '',
  y: 0,
  open: { correction: false, customer: false, details: false, confirm: false },
};

/**
 * The page's kept open groups, provided to its InvoiceNow section (the
 * delta verifier's S3-A): a section with no page above it, drawn on its
 * own, keeps its own, starting closed, never what an earlier visit left.
 */
export const GST_F5_KEPT_OPEN: InjectionKey<
  Record<GstF5InvoiceNowGroup, boolean>
> = Symbol('gstF5KeptOpen');

/** "Need details added" names the details when they are all suppliers' GST numbers. */
export const onlySupplierGst = (docs: readonly GstF5InvoiceNowDocument[]) =>
  docs.length > 0 &&
  docs.every((d) => d.lacks.every((l) => l.code === 'SUPPLIER_NO_GST_NUMBER'));

/**
 * Issue 120 L20: "Need details added" with nothing the agent can add (its
 * rows lack only numbers not signed, beside an older UEN the owner
 * confirms): its line says the agent can't, not to ask the agent.
 */
export const nothingAgentAdds = (docs: readonly GstF5InvoiceNowDocument[]) =>
  docs.length > 0 && docs.every((d) => !d.lacks.some(agentAdds));

/**
 * Issue 120 L20: what "Need a correction" corrects, for its line. 'only':
 * every row's lacks to correct are lines posted at a rate other than their
 * codes' (nothing is missing, so not "posted without it"); 'mixed': such
 * rows beside rows posted without data; null: no rate to correct. A lack
 * cleared outside the document (an older UEN, a unit code, a number not
 * signed confirmed with that UEN) isn't what the correction is for, so it
 * doesn't count; L30: a number not signed that nothing clears does, as
 * posted without data (`toCorrectOf`).
 */
export function correctionRates(
  docs: readonly GstF5InvoiceNowDocument[]
): 'only' | 'mixed' | null {
  const toCorrect = docs.map(toCorrectOf);
  const rate = (l: GstF5InvoiceNowLack) => l.code === 'LINE_RATE_MISMATCH';
  if (!toCorrect.some((ls) => ls.some(rate))) return null;
  return toCorrect.every((ls) => ls.every(rate)) ? 'only' : 'mixed';
}

/**
 * Issue 120 L20: a document posted without its customer's GST number
 * signed. In "Check the customer" or "Need details added" (L30: only
 * where it also waits on its older UEN) its row gets its own muted line,
 * with no link of its own: the owner confirms both on that link's page.
 */
export const notSigned = (d: GstF5InvoiceNowDocument) =>
  d.lacks.some((l) => l.code === INVOICENOW_NOT_SIGNED);

/**
 * Issue 120 in1c: a document the owner confirms the UEN of, next to other
 * lacks: its row gets the owner's line ("Check the customer", "Need
 * details added"; `confirm` says it once, for the group).
 */
export const ownerConfirms = (d: GstF5InvoiceNowDocument) =>
  d.lacks.some((l) => l.code === INVOICENOW_OWNER_CONFIRMS);

/** Rows shown in a group before its "Show all". */
export const INVOICENOW_ROWS_SHOWN = 10;

const LACK = 'gstF5.invoiceNowData.lack';

/** The company's lacks and the party's address parts, by code: their words' key. */
const COMPANY_LACK_KEYS: Record<string, string> = {
  COMPANY_NO_UEN: 'companyNoUen',
  COMPANY_NO_PEPPOL_ID: 'companyNoPeppolId',
  COMPANY_PEPPOL_ID_FORM: 'companyPeppolIdForm',
  COMPANY_NO_ADDRESS: 'companyNoAddress',
  COMPANY_NO_ADDRESS_LINE: 'companyNoStreet',
  COMPANY_NO_POSTAL_CODE: 'companyNoPostalCode',
  COMPANY_NO_COUNTRY: 'companyNoCountry',
};
const PARTY_LACK_KEYS: Record<string, string> = {
  PARTY_NO_NAME: 'partyNoName',
  PARTY_NO_ADDRESS: 'partyNoAddress',
  PARTY_NO_ADDRESS_LINE: 'partyNoStreet',
  PARTY_NO_POSTAL_CODE: 'partyNoPostalCode',
  PARTY_NO_COUNTRY: 'partyNoCountry',
  PARTY_NO_LEGAL_ID: 'partyNoLegalId',
  PARTY_LEGAL_ID_NOT_CONFIRMED: 'partyLegalIdNotConfirmed',
};
/** Issue 120 L20: the customer's GST number, a sale's only: one side. */
const CUSTOMER_LACK_KEYS: Record<string, string> = {
  CUSTOMER_GST_NUMBER_NOT_SIGNED: 'customerGstNumberNotSigned',
  CUSTOMER_NO_GST_NUMBER: 'customerNoGstNumber',
};
/** Issue 120 in1c: lacks said in one tense, never "Fixed". */
const ONE_TENSE: readonly string[] = [
  'COMPANY_NO_UEN',
  'COMPANY_NO_PEPPOL_ID',
  'COMPANY_PEPPOL_ID_FORM',
  'PARTY_NO_NAME',
  'PARTY_NO_LEGAL_ID',
  'PARTY_LEGAL_ID_NOT_CONFIRMED',
  'CUSTOMER_GST_NUMBER_NOT_SIGNED',
  'CUSTOMER_NO_GST_NUMBER',
  'LINE_RATE_MISMATCH',
];
const LINE_LACK_KEYS: Record<string, string> = {
  LINE_NO_GST_CODE: 'lineNoGstCode',
  LINE_NOT_SG_GST_CODE: 'lineNotSgGstCode',
  LINE_NO_ITEM_NAME: 'lineNoItemName',
  LINE_NEGATIVE_ON_INVOICE: 'lineNegative',
  LINE_NO_UNIT_CODE: 'lineNoUnitCode',
  LINE_RATE_MISMATCH: 'lineRateMismatch',
};

/**
 * A lack's words, as an i18n key (the lane's S2-1: never the check's
 * English): `plural` for a line lack, said with `tn` by its lines' count
 * and `{lines}` their numbers. A fixed address (kept from posting) in the
 * past tense, else the present; customer or supplier by the document's
 * side. An unknown code, or a line lack naming no line, gets the generic
 * line.
 */
export function invoiceNowLackKey(
  l: GstF5InvoiceNowLack,
  side: 'sales' | 'purchase' | null
): { key: string; plural: boolean } {
  const unknown = { key: `${LACK}.unknown`, plural: false };
  const fixed = l.fixed && !ONE_TENSE.includes(l.code) ? 'Fixed' : '';
  if (COMPANY_LACK_KEYS[l.code])
    return {
      key: `${LACK}.${COMPANY_LACK_KEYS[l.code]}${fixed}`,
      plural: false,
    };
  if (PARTY_LACK_KEYS[l.code] && side) {
    const who = side === 'sales' ? 'customer' : 'supplier';
    return {
      key: `${LACK}.${PARTY_LACK_KEYS[l.code]}.${who}${fixed}`,
      plural: false,
    };
  }
  if (l.code === 'SUPPLIER_NO_GST_NUMBER')
    return { key: `${LACK}.supplierNoGstNumber`, plural: false };
  if (CUSTOMER_LACK_KEYS[l.code])
    return { key: `${LACK}.${CUSTOMER_LACK_KEYS[l.code]}`, plural: false };
  if (l.code === 'DOCUMENT_NO_EXCHANGE_RATE')
    return { key: `${LACK}.noExchangeRate`, plural: false };
  if (l.code === 'DOCUMENT_NO_UUID')
    return { key: `${LACK}.noUuid`, plural: false };
  if (LINE_LACK_KEYS[l.code] && l.lines.length)
    return { key: `${LACK}.${LINE_LACK_KEYS[l.code]}`, plural: true };
  return unknown;
}

/** Why documents are out of InvoiceNow's scope, by the check's reason: their words' key. */
const REASON_KEYS: Record<string, string> = {
  OUT_OF_SCOPE_SUPPLY: 'outOfScopeSupply',
  REVERSE_CHARGE: 'reverseCharge',
  EXEMPT_PURCHASE: 'exemptPurchase',
  OUT_OF_SCOPE_PURCHASE: 'outOfScopePurchase',
  NON_REGISTERED_SUPPLIER: 'nonRegisteredSupplier',
  BLOCKED_INPUT_TAX: 'blockedInputTax',
  IMPORT_PERMIT: 'importPermit',
};
export const invoiceNowReasonKey = (reason: string) =>
  `gstF5.invoiceNowData.reason.${REASON_KEYS[reason] ?? 'unknown'}`;
