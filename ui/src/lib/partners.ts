/**
 * ui r162 (issue 100 P5; words: team/ui-dev/words-r162.md with Product/UX's
 * notes): a partnership's partners card, its pure parts. The server (core
 * r115, agent-tools/partners.ts) records one change at a time: every
 * partner from a day, with their shares of profit and of losses and their
 * type, the shares adding up to 100%. The card checks what it can before
 * sending, in the owner's language; the server judges.
 */
import { ApiError } from './api';
import type { PartnersSettings, PartnerType } from './api';

export const PARTNERSHIP = 'partnership';
export const PARTNER_TYPES: readonly PartnerType[] = [
  'general',
  'limited',
  'llc-member',
];
/** The locale key of a partner type ("llc-member" → llcMember). */
export const typeKey = (type: PartnerType) =>
  `partners.type.${type === 'llc-member' ? 'llcMember' : type}`;
/** ui r165: the type as it reads inside a change's line ("general"). */
export const typeInKey = (type: PartnerType) =>
  `partners.typeIn.${type === 'llc-member' ? 'llcMember' : type}`;

/** 100% in hundredths of a percent, as the server counts. */
export const WHOLE = 10000;

/**
 * A share as the owner typed it, in hundredths of a percent: 0 to 100 with
 * at most two decimals, a comma read as the decimal point (vi, pl); else
 * null. "33.33" is 3333 exactly, read by its digits.
 */
export function shareHundredths(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return h > WHOLE ? null : h;
}

/** The server's form of a share: "60", "33.33". */
export function shareText(h: number): string {
  const whole = Math.floor(h / 100);
  const cents = h % 100;
  return cents
    ? `${whole}.${String(cents).padStart(2, '0').replace(/0$/, '')}`
    : String(whole);
}

/** The server's "60%" / "33.33%" as a number, for the owner's language. */
export function percentNumber(server: string): number {
  return Number(server.replace('%', '').trim());
}

export interface PartnerRow {
  party: string;
  partnerType: PartnerType;
  profit: string;
  /** Empty: the same as profit. */
  losses: string;
}

/** The form's rows from today's partners; one empty row when none. */
export function rowsFrom(p: PartnersSettings | null): PartnerRow[] {
  const today = p?.partners ?? [];
  if (!today.length) return [emptyRow()];
  return today.map((x) => {
    const profit = x.profitPercent.replace('%', '');
    const losses = x.lossPercent.replace('%', '');
    return {
      party: x.party,
      partnerType: x.partnerType,
      profit,
      losses: losses === profit ? '' : losses,
    };
  });
}

export const emptyRow = (): PartnerRow => ({
  party: '',
  partnerType: 'general',
  profit: '',
  losses: '',
});

export interface RowIssues {
  party: 'missing' | 'twice' | null;
  profit: boolean;
  losses: boolean;
}

/** Each row's issues, before sending. */
export function rowIssues(rows: PartnerRow[]): RowIssues[] {
  const names = rows.map((r) => r.party.trim());
  return rows.map((r, i) => ({
    party: !names[i]
      ? 'missing'
      : names.indexOf(names[i]) !== i
      ? 'twice'
      : null,
    profit: shareHundredths(r.profit) === null,
    losses: r.losses.trim() !== '' && shareHundredths(r.losses) === null,
  }));
}

/**
 * The shares' totals, in hundredths, once every share reads; null while
 * one doesn't (its own field says so).
 */
export function totals(
  rows: PartnerRow[]
): { profit: number; losses: number } | null {
  let profit = 0;
  let losses = 0;
  for (const r of rows) {
    const p = shareHundredths(r.profit);
    const l = r.losses.trim() === '' ? p : shareHundredths(r.losses);
    if (p === null || l === null) return null;
    profit += p;
    losses += l;
  }
  return { profit, losses };
}

/** The write's partners, in the server's form. */
export function partnersWrite(rows: PartnerRow[]) {
  return rows.map((r) => {
    const profit = shareHundredths(r.profit)!;
    const losses = r.losses.trim() === '' ? null : shareHundredths(r.losses)!;
    return {
      party: r.party.trim(),
      partnerType: r.partnerType,
      profitPercent: shareText(profit),
      ...(losses === null ? {} : { lossPercent: shareText(losses) }),
    };
  });
}

/** The latest change's first day, else null (changes come latest first). */
export const latestFrom = (p: PartnersSettings | null): string | null =>
  p?.changes[0]?.effectiveFrom ?? null;

/** Every name on the card, for the partner field's suggestions. */
export function namesOf(p: PartnersSettings | null): string[] {
  return [
    ...new Set([
      ...(p?.partners ?? []).map((x) => x.party),
      ...(p?.left ?? []).map((x) => x.party),
    ]),
  ];
}

/**
 * Product/UX words-r162 Q2: a name that isn't a party is worded (the
 * refusal an owner meets first); the closed year and "not a partnership on
 * that day" stay the server's English. Null: not this one.
 */
export function partnersRefusal(
  err: unknown,
  t: (key: string, params?: Record<string, string>) => string,
  rows: PartnerRow[]
): string | null {
  if (!(err instanceof ApiError) || err.code !== 'NOT_FOUND') return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const m = /^partnerShares\.partners\[(\d+)\]\.party$/.exec(
    typeof d.field === 'string' ? d.field : ''
  );
  if (!m) return null;
  return t('partners.refused.noParty', {
    party: rows[Number(m[1])]?.party.trim() ?? '',
  });
}

/**
 * The server's own sentence for a refusal it explains (the closed year,
 * not a partnership on that day), without its code; null for any other
 * error (a refused sign-in, no server), which handleError words.
 */
export function serverSentence(err: unknown): string | null {
  return err instanceof ApiError &&
    (err.code === 'BUSINESS_RULE_VIOLATION' || err.code === 'VALIDATION_ERROR')
    ? err.message
    : null;
}

/* ---- task u126 (issue 123, p123 follow-up 1): the allocation method ---- */

/** Form 1065's first year in Pacioli (regional/forms/usForm1065 FORM_1065_YEARS). */
export const FIRST_1065_YEAR = 2025;

/** A year's first and last day, by the company's fiscal year start (MM-DD). */
export function taxYearSpan(
  taxYear: number,
  fiscalYearStart: string | null | undefined
): { from: string; to: string } {
  const md = /^\d{4}-(\d{2})-(\d{2})/.exec(fiscalYearStart ?? '');
  const m = md ? Number(md[1]) : 1;
  const d = md ? Number(md[2]) : 1;
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const from = new Date(Date.UTC(taxYear, m - 1, d));
  const to = new Date(Date.UTC(taxYear + 1, m - 1, d - 1));
  return { from: iso(from), to: iso(to) };
}

/**
 * The return's due date with extensions: the 15th day of the 9th month
 * after the year ends (as agent-tools/partnershipAllocation.ts).
 */
export function dueWithExtensions(yearEnd: string): string {
  const y = Number(yearEnd.slice(0, 4));
  const m = Number(yearEnd.slice(5, 7)) + 9;
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((m - 1) % 12) + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-15`;
}

/**
 * The years the owner may record a method for: Form 1065's first year
 * through the fiscal year `today` is in, latest first.
 */
export function allocationYears(
  today: string,
  fiscalYearStart: string | null | undefined
): number[] {
  let year = Number(today.slice(0, 4));
  if (today < taxYearSpan(year, fiscalYearStart).from) year -= 1;
  const out: number[] = [];
  for (let y = year; y >= FIRST_1065_YEAR; y--) out.push(y);
  return out;
}

export interface AllocationForm {
  taxYear: string;
  method: 'interim-closing' | 'proration';
  selectedOn: string;
  why: string;
}
export type AllocationIssueField = 'selectedOn' | 'why';
/**
 * What the card checks before sending, as locale keys (the server judges
 * again): proration needs its date, in its window; a reason always.
 */
export function allocationIssues(
  f: AllocationForm,
  fiscalYearStart: string | null | undefined
): {
  field: AllocationIssueField;
  key: string;
  params?: Record<string, string>;
}[] {
  const out: {
    field: AllocationIssueField;
    key: string;
    params?: Record<string, string>;
  }[] = [];
  if (f.method === 'proration') {
    const span = taxYearSpan(Number(f.taxYear), fiscalYearStart);
    const due = dueWithExtensions(span.to);
    if (!f.selectedOn)
      out.push({ field: 'selectedOn', key: 'partners.alloc.dateMissing' });
    else if (f.selectedOn > due)
      out.push({
        field: 'selectedOn',
        key: 'partners.alloc.dateLate',
        params: { year: f.taxYear, due },
      });
    else if (f.selectedOn < span.from)
      out.push({
        field: 'selectedOn',
        key: 'partners.alloc.dateEarly',
        params: { year: f.taxYear, from: span.from },
      });
  }
  if (!f.why.trim())
    out.push({ field: 'why', key: 'partners.alloc.whyMissing' });
  return out;
}

/** The POST body's `partnershipAllocation`: a date only for proration. */
export function allocationWrite(f: AllocationForm) {
  return {
    taxYear: f.taxYear,
    method: f.method,
    ...(f.method === 'proration' ? { selectedOn: f.selectedOn } : {}),
    why: f.why.trim(),
  };
}

/* ---- task set5 (issue 147): shared by Settings' row and the card ---- */
type Words = (key: string, params?: Record<string, string>) => string;
/** Each recorded year's method, latest first (any other: interim closing). */
export const recordedAllocations = (p: PartnersSettings | null | undefined) =>
  (p?.allocation ?? []).filter((a) => a.recorded);
/**
 * Product/UX u126 Q1: how a year is split matters only once the shares
 * changed (more than the first record), or a year is recorded.
 */
export const allocationMatters = (p: PartnersSettings | null | undefined) =>
  !!p && (p.changes.length > 1 || recordedAllocations(p).length > 0);
/** "2026", or "2026 (1 Jul 2026 – 30 Jun 2027)" off a calendar year. */
export function allocationYearLabel(
  y: string,
  fiscalYearStart: string | null | undefined,
  t: Words,
  day: (iso: string) => string
): string {
  const span = taxYearSpan(Number(y), fiscalYearStart);
  return span.from.endsWith('-01-01')
    ? y
    : t('partners.alloc.yearSpan', {
        year: y,
        from: day(span.from),
        to: day(span.to),
      });
}
/** One recorded year in words: its method, with the day it was selected. */
export function allocationLine(
  a: { taxYear: string; method: string; selectedOn: string | null },
  fiscalYearStart: string | null | undefined,
  t: Words,
  day: (iso: string) => string
): string {
  const year = allocationYearLabel(a.taxYear, fiscalYearStart, t, day);
  return a.method === 'proration'
    ? t('partners.alloc.year.proration', {
        year,
        date: day(a.selectedOn ?? ''),
      })
    : t('partners.alloc.year.interim', { year });
}
