/**
 * issue 111 (task vn11; Product/UX vn11 ask 1): what the Foreign
 * contractors page and the owner's form share. The view is
 * `GET /api/view/foreign-contractors`, the save `foreignContractorTerms` on
 * POST /api/approvals/settings (agent-tools/fctTermsOwner.ts).
 */
import { ApiError } from './api';
import { pack } from '../locales';
import type { GoodsState } from './fctGoods';

export type UndecidedTerm =
  | 'vatGroup'
  | 'citLine'
  | 'priceIncludesTax'
  | 'borneTaxAccount';
/**
 * The CIT line that takes in securities transfers and reinsurance, at one
 * rate. Reinsurance is declared on a form of its own, 01/TBH, by quarter
 * (Circular 89/2026 Art. 30.2(đ)), so the return asks which it is.
 */
export const SECURITIES_LINE = 'securitiesReinsurance';
export type SecuritiesKind = 'reinsurance' | 'securitiesTransfer';
export interface FctTerms {
  foreignContractor: boolean;
  vatGroup: string | null;
  citLine: string | null;
  /** Which of the two the CIT line SECURITIES_LINE means; null: not decided. */
  securitiesKind: SecuritiesKind | null;
  priceIncludesTax: boolean | null;
  treatyCitReliefPercent: number;
  borneTaxAccount: string | null;
}
export interface FctContractor {
  party: string;
  terms: FctTerms;
  vatPercent: number | null;
  citPercent: number | null;
  notDecided: UndecidedTerm[];
  returnMonths: string[];
  lastChange: {
    on: string | null;
    by: string | null;
    byOwner: boolean;
    reason: string | null;
  } | null;
  /** issue 382: goods and services priced separately, or not. */
  goods?: GoodsState;
}
export interface FctOther {
  party: string;
  currency: string | null;
  withheld: boolean;
  onVatReturn: boolean;
  terms: FctTerms;
  returnMonths: string[];
}
export interface FctRate {
  key: string;
  percent: number | null;
}
export interface ForeignContractors {
  contractors: FctContractor[];
  others: FctOther[] | null;
  paidMonths: { party: string; returnMonths: string[] }[] | null;
  booksCurrency: string;
  vatRates: FctRate[];
  citRates: FctRate[];
  borneTaxAccounts: string[];
}

/** A supplier the page knows nothing about: nothing decided. */
export const NO_TERMS: FctTerms = {
  foreignContractor: false,
  vatGroup: null,
  citLine: null,
  securitiesKind: null,
  priceIncludesTax: null,
  treatyCitReliefPercent: 0,
  borneTaxAccount: null,
};

/** A supplier as the form opens on it. */
export interface FctNow {
  party: string;
  terms: FctTerms;
  returnMonths: string[];
}

const sameName = (a: string, b: string) => a.trim() === b.trim();
/** What the page knows of `party`: its terms and its months. */
export function knownAs(v: ForeignContractors, party: string): FctNow {
  const found =
    v.contractors.find((c) => sameName(c.party, party)) ??
    v.others?.find((c) => sameName(c.party, party));
  if (found)
    return {
      party: found.party,
      terms: found.terms,
      returnMonths: found.returnMonths,
    };
  return {
    party,
    terms: NO_TERMS,
    returnMonths:
      v.paidMonths?.find((c) => sameName(c.party, party))?.returnMonths ?? [],
  };
}

/* ---- words ---- */

type Words = (key: string, params?: Record<string, string>) => string;

/** "0,1%" in Vietnamese, "0.1%" in English. */
export const percentWords = (n: number, lang: string) =>
  `${n.toLocaleString(pack(lang).locale, { maximumFractionDigits: 2 })}%`;

/**
 * "5% · Services": the percent first (Product/UX S2-1), since a closed
 * Select cuts the end off.
 */
export function rateWords(
  kind: 'vat' | 'cit',
  key: string,
  percent: number | null,
  lang: string,
  t: Words
): string {
  const what = t(`fctTerms.${kind}.${key}.name`);
  return percent === null ? what : `${percentWords(percent, lang)} · ${what}`;
}

/** Runs of months in a row: ["2026-08","2026-09","2026-12"] → 2 runs. */
export function monthRuns(months: string[]): { from: string; to: string }[] {
  const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const out: { from: string; to: string }[] = [];
  for (const m of [...new Set(months)].sort()) {
    const last = out[out.length - 1];
    if (last && n(m) === n(last.to) + 1) last.to = m;
    else out.push({ from: m, to: m });
  }
  return out;
}

/** "August 2026", "March to October 2026", "December 2026 to May 2027". */
export function runWords(
  run: { from: string; to: string },
  lang: string,
  t: Words
): string {
  const words = (m: string, year: boolean) => {
    const out = new Date(`${m}-01T00:00:00Z`).toLocaleString(
      pack(lang).locale,
      {
        month: 'long',
        ...(year ? { year: 'numeric' } : {}),
        timeZone: 'UTC',
      }
    );
    // Inside a sentence: "Tháng 8" alone has a capital, "tháng 8 năm 2026"
    // hasn't; only English writes months with one.
    return lang === 'en' ? out : out.charAt(0).toLowerCase() + out.slice(1);
  };
  if (run.from === run.to) return words(run.from, true);
  return t('fctTerms.months.range', {
    from: words(run.from, run.from.slice(0, 4) !== run.to.slice(0, 4)),
    to: words(run.to, true),
  });
}

/** Product/UX S3-3: more groups than this and the rest open on request. */
export const MONTH_GROUPS_SHOWN = 3;

/**
 * Recorded when the owner types no reason: an approver action must have one,
 * and Pacioli never writes one for them. The server reads it back as none
 * (agent-tools/fctTermsOwner.ts NO_REASON_GIVEN, the same words).
 */
export const NO_REASON_GIVEN = 'No reason given.';

/* ---- the owner's form ---- */

export interface FctPicks {
  party: string;
  foreignContractor: boolean;
  /** "" is "Not decided yet". */
  vatGroup: string;
  citLine: string;
  /** Kept when the rate changes, so changing it back keeps the answer. */
  securitiesKind: '' | SecuritiesKind;
  price: '' | 'includes' | 'excludes';
  relief: string;
  borneTaxAccount: string;
  why: string;
}

/** The form opens on Yes: it's opened to mark a supplier, or change one. */
export const picksOf = (now: FctNow): FctPicks => ({
  party: now.party,
  foreignContractor: true,
  vatGroup: now.terms.vatGroup ?? '',
  citLine: now.terms.citLine ?? '',
  securitiesKind: now.terms.securitiesKind ?? '',
  price:
    now.terms.priceIncludesTax === null
      ? ''
      : now.terms.priceIncludesTax
      ? 'includes'
      : 'excludes',
  relief: String(now.terms.treatyCitReliefPercent),
  borneTaxAccount: now.terms.borneTaxAccount ?? '',
  why: '',
});

const RELIEF = /^\d{1,3}$/;
/** What's wrong before sending, as [field, i18n key], or null. */
export function picksProblem(p: FctPicks): [string, string] | null {
  if (!p.party.trim()) return ['party', 'fctTerms.r.party'];
  if (!p.foreignContractor) return null;
  const relief = p.relief.trim();
  if (relief && (!RELIEF.test(relief) || Number(relief) > 100))
    return ['treatyCitReliefPercent', 'fctTerms.r.relief'];
  return null;
}

export interface FctTermsBody {
  party: string;
  foreignContractor?: boolean;
  vatGroup?: string | null;
  citLine?: string | null;
  securitiesKind?: SecuritiesKind | null;
  priceIncludesTax?: boolean | null;
  treatyCitReliefPercent?: number;
  borneTaxAccount?: string | null;
}

/**
 * The save's body: only what changed, or null when nothing did. With No,
 * the terms aren't sent (the server keeps them).
 */
export function fctTermsBody(was: FctTerms, p: FctPicks): FctTermsBody | null {
  const out: FctTermsBody = { party: p.party.trim() };
  if (p.foreignContractor !== was.foreignContractor)
    out.foreignContractor = p.foreignContractor;
  if (p.foreignContractor) {
    if ((p.vatGroup || null) !== was.vatGroup)
      out.vatGroup = p.vatGroup || null;
    if ((p.citLine || null) !== was.citLine) out.citLine = p.citLine || null;
    // With another rate the server drops the answer itself.
    if (
      p.citLine === SECURITIES_LINE &&
      (p.securitiesKind || null) !== was.securitiesKind
    )
      out.securitiesKind = p.securitiesKind || null;
    const price = p.price === '' ? null : p.price === 'includes';
    if (price !== was.priceIncludesTax) out.priceIncludesTax = price;
    const relief = Number(p.relief.trim() || '0');
    if (relief !== was.treatyCitReliefPercent)
      out.treatyCitReliefPercent = relief;
    // The account is asked only when the price excludes the taxes.
    if (
      p.price === 'excludes' &&
      (p.borneTaxAccount || null) !== was.borneTaxAccount
    )
      out.borneTaxAccount = p.borneTaxAccount || null;
  }
  return Object.keys(out).length > 1 ? out : null;
}

/**
 * The months whose returns read differently once this is saved. The account
 * for the tax the company bears is for the drafted entry only: no return
 * reads it.
 */
export function monthsChanged(now: FctNow, p: FctPicks): string[] {
  const body = fctTermsBody(now.terms, p);
  if (!body) return [];
  const moves = Object.keys(body).some(
    (k) => k !== 'party' && k !== 'borneTaxAccount'
  );
  return moves ? now.returnMonths : [];
}

/** The first term still to decide, for focus from a return's link. */
export function firstUndecided(
  p: FctPicks
): UndecidedTerm | 'securitiesKind' | null {
  if (!p.vatGroup) return 'vatGroup';
  if (!p.citLine) return 'citLine';
  if (p.citLine === SECURITIES_LINE && !p.securitiesKind)
    return 'securitiesKind';
  if (!p.price) return 'priceIncludesTax';
  if (p.price === 'excludes' && !p.borneTaxAccount) return 'borneTaxAccount';
  return null;
}

/** The server's refusal, as [field, i18n key], or null (an error). */
export function fctTermsRefusal(err: unknown): [string, string] | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const field = String(d.field ?? '').replace(/^foreignContractorTerms\.?/, '');
  if (field === 'party') return ['party', 'fctTerms.r.noParty'];
  if (field === 'treatyCitReliefPercent') return [field, 'fctTerms.r.relief'];
  if (field === 'borneTaxAccount') return [field, 'fctTerms.r.account'];
  return null;
}

/** The read's refusal shown as a note: a company outside Vietnam. */
export const contractorsRefusalKey = (err: unknown): string | null =>
  err instanceof ApiError && err.code === 'BUSINESS_RULE_VIOLATION'
    ? 'fctTerms.notVietnam'
    : null;

/* ---- a return's link, and the way back ---- */

/** The returns that open this page at a contractor, and their words. */
const TERMS_FROM = {
  'vat-return': {
    path: '/vat-return',
    period: /^\d{4}-(\d{2}|Q[1-4])$/,
    label: 'nav.vatReturn',
    back: 'fctTerms.backToVat',
  },
  // issue 109 (Product/UX vn11 ask 5, S3-5): and its month.
  'contractor-return': {
    path: '/contractor-return',
    period: /^\d{4}-\d{2}$/,
    label: 'nav.contractorReturn',
    back: 'fctTerms.backToReturn',
  },
} as const;
export type TermsFrom = keyof typeof TERMS_FROM;

/** The page at `party`, remembering the return's period for the way back. */
export const termsLink = (
  party: string,
  period: string,
  from: TermsFrom = 'vat-return',
  /** The contractor tax return of one payment (lib/fctReturn payKey). */
  payment?: string
) => ({
  path: '/contractor-tax',
  query: { party, from, period, ...(payment ? { payment } : {}) },
});
export interface TermsBack {
  to: { path: string; query: Record<string, string> };
  /** The header's link, and the saved line's. */
  label: string;
  back: string;
}
/** The return it was opened from, or null. */
export function returnBack(query: Record<string, unknown>): TermsBack | null {
  const from = String(query.from ?? '');
  if (!Object.prototype.hasOwnProperty.call(TERMS_FROM, from)) return null;
  const r = TERMS_FROM[from as TermsFrom];
  const period = String(query.period ?? '');
  const one: Record<string, string> =
    from === 'contractor-return' && typeof query.payment === 'string'
      ? { payment: query.payment }
      : {};
  return {
    to: {
      path: r.path,
      query: r.period.test(period) ? { period, ...one } : {},
    },
    label: r.label,
    back: r.back,
  };
}
/** Product/UX S3-4: other suppliers shown before "Show all". */
export const OTHERS_SHOWN = 10;

/**
 * H-111-11: whether the 2026 VAT cut reaches a withheld contractor isn't
 * settled. Said until the return of 2026's last month is due.
 */
export const saysVatCut = (today: string): boolean => today <= '2027-01-31';
