/**
 * issue 112 part 1 (task 112): a Vietnamese household business's page, as
 * `GET /api/view/household?from&to` gives it (agent-tools VIEW.md): the
 * revenue threshold (1 billion đồng, Decree 141/2026), the tax status,
 * money in and out, and the revenue book S1a-HKD. Read-only.
 */
import { formatDay } from './i18n';
import type { OwnerMoneyCard } from './householdOwner';
import type { CompanyView } from './views';
import type { HouseholdTaxCard } from './householdTax';
import type { HouseholdReturnsCard } from './householdReturns';

export const isHousehold = (cv: CompanyView | null | undefined) =>
  cv?.organizationType === 'household';

/** Words the server gives in three languages. */
export interface Words3 {
  en: string;
  vi: string;
  pl: string;
}

export type ThresholdStatus = 'under' | 'near' | 'crossed' | 'overAllYear';

export interface HouseholdThreshold {
  asOf: string;
  year: number;
  currency: string;
  revenueToDate: string;
  threshold: {
    amount: string;
    from: string;
    basis: string;
    /** task 112 v2: the basis in the page's words. */
    basisWords: Words3;
    url: string;
    note: string;
  };
  table: {
    amount: string;
    from: string;
    inForce: boolean;
    basis: string;
    basisWords: Words3;
    url: string;
    note: string;
  }[];
  checked: { from: string; through: string };
  remaining: string;
  percentOfThreshold: number;
  nearAt: string;
  status: ThresholdStatus;
  crossedOn: string | null;
  priorYear: { year: number; revenue: string; over: boolean };
  months: { month: string; revenue: string; cumulative: string }[];
  rule: Words3;
  duty: {
    applies: boolean;
    words: Words3;
    /** issue 140 (task hh6): once the year crosses 1 billion, the date to
     *  register for e-invoices by; null otherwise. */
    registration: {
      period: { key: string; from: string; to: string; words: Words3 };
      by: string;
      basis: string;
      words: Words3;
    } | null;
    /** Decree 254/2026 Art. 6(1)(c)–(d), from 1 July 2026; null before. */
    otherTriggers: Words3 | null;
  };
  preview: boolean;
  note: string;
}

export const HOUSEHOLD_TAX_STATUSES = [
  'notSubject',
  'revenuePercent',
  'taxableIncome',
] as const;
export type HouseholdTaxStatusValue = typeof HOUSEHOLD_TAX_STATUSES[number];

export interface HouseholdTaxStatus {
  asOf: string;
  status: HouseholdTaxStatusValue | null;
  effectiveFrom: string | null;
  words: (Words3 & { books: string[] }) | null;
  history: {
    status: HouseholdTaxStatusValue;
    effectiveFrom: string;
    approverId: string;
    reason: string;
    actionId: string | null;
    seq: number;
  }[];
}

export interface RevenueBookRow {
  kind: string;
  cells: Record<string, string>;
  reference?: { referenceType: string; referenceName: string };
}

export interface RevenueBook {
  book: {
    id: string;
    name: { local: string; en: string };
    status: 'preview' | 'reviewed';
    statusNote: string;
  };
  fromDate: string;
  toDate: string;
  currency: string;
  columns: {
    key: string;
    code: string;
    label: { local: string; en: string };
    amount: boolean;
  }[];
  sections: { key: string; heading: string; rows: RevenueBookRow[] }[];
  checks: {
    id: string;
    label: { local: string; en: string };
    ties: boolean;
    differences: string[];
  }[];
  tie?: { till: string; other: string; total: string };
}

export interface HouseholdView {
  from: string;
  to: string;
  threshold: HouseholdThreshold | null;
  thresholdRefusal: string | null;
  taxStatus: HouseholdTaxStatus;
  /**
   * task 112 v2: the book of the status in force at the period's end
   * (S1a-HKD not subject, S2a-HKD % of revenue, S2b-HKD taxable income,
   * core2 r131); null when no status is set: `book` then holds the
   * revenue lines only. `changes`: a status taking effect inside the period.
   */
  bookFor: {
    status: HouseholdTaxStatusValue | null;
    book: string | null;
    changes: { status: HouseholdTaxStatusValue; effectiveFrom: string }[];
  };
  cash: { in: string; out: string; net: string; note: string };
  book: RevenueBook;
  /**
   * task 112b: the period cut where the status in force changes, each
   * span with its status, its book (null before any status, or for
   * taxable income) and that book read for the span alone. One part when
   * nothing changes. Older answers (and some samples) have none: see
   * `householdParts`.
   */
  parts?: HouseholdPart[];
  /**
   * issue 134: the tax card's quarter, its VAT and PIT (a preview) and the
   * owner's sector groups. Older answers (and some samples) have none.
   */
  taxCard?: HouseholdTaxCard | null;
  /** issue 135 (task hh3): the returns card, a preview. */
  returns?: HouseholdReturnsCard | null;
  /** issue 138 (task vn9): the owner's money, over the returns' year. */
  ownerMoney?: OwnerMoneyCard | null;
}

export interface HouseholdPart {
  from: string;
  to: string;
  status: HouseholdTaxStatusValue | null;
  book: string | null;
  /**
   * core2 r131b (Product/UX S2-1): the status's other books (S2c, S2d,
   * S2e-HKD under S2b-HKD), read over this part's days on Accounting books.
   */
  otherBooks?: { id: string; name: { local: string; en: string } }[];
  read: RevenueBook;
}

/** The view's parts; without any, the whole period as one (task 112b). */
export function householdParts(h: HouseholdView): HouseholdPart[] {
  if (h.parts?.length) return h.parts;
  return [
    {
      from: h.from,
      to: h.to,
      status: h.bookFor.status,
      book: h.bookFor.book,
      read: h.book,
    },
  ];
}

/**
 * task 112b (Product/UX S4-1): the day the year's revenue is "to": the
 * threshold's day, but never after today (a period ending later).
 */
export const revenueDay = (asOf: string, today: string) =>
  asOf > today ? { day: today, isToday: true } : { day: asOf, isToday: false };

/**
 * task 112b (Product/UX S4-2): Pacioli's 80 % line shows while it helps:
 * under the threshold with some revenue, or near it; not once over it,
 * and not at 0.
 */
export const showNearRule = (th: HouseholdThreshold) =>
  (th.status === 'under' || th.status === 'near') && th.percentOfThreshold > 0;

/**
 * The server's three-language words in the page's language (else English).
 * They write a day as 30/04/2027; the page shows it its own way, as beside
 * them (Product/UX vn12 ask 1 S4-2).
 */
export function wordsIn(w: Words3, lang: string): string {
  // task hh6: a book's code keeps its hyphen on one line: task ga8, by
  // the page showing it in WholeText, no longer by word joiners here.
  return (lang === 'vi' ? w.vi : lang === 'pl' ? w.pl : w.en).replace(
    /\b(\d{2})\/(\d{2})\/(\d{4})\b/g,
    (_, d: string, m: string, y: string) => formatDay(lang, `${y}-${m}-${d}`)
  );
}

/** The status's key in the locales, and its badge. */
export const THRESHOLD_STATUS: Record<
  ThresholdStatus,
  { key: string; variant: 'success' | 'warning' | 'danger' }
> = {
  under: { key: 'household.status.under', variant: 'success' },
  near: { key: 'household.status.near', variant: 'warning' },
  crossed: { key: 'household.status.crossed', variant: 'danger' },
  overAllYear: { key: 'household.status.overAllYear', variant: 'danger' },
};

/** The bar's width, 0–100. */
export const barWidth = (percent: number) =>
  Math.max(0, Math.min(100, percent));

/** An amount cell holds a figure (else words, such as "rates not confirmed"). */
export const isFigure = (v: string) => /^-?\d+(\.\d+)?$/.test(v);

/**
 * A label's words in the book's language. Read by destructuring: the
 * gallery's build check takes "x.local" for a local host name.
 */
export const localText = ({ local }: { local: string }) => local;

/**
 * ui r153 (verifier-2 r113 S4-2): the server's NOT_HOUSEHOLD refusal (the
 * household page, its PDF, the tax status) in the reader's words, never
 * "BUSINESS_RULE_VIOLATION: This company is not a household business …";
 * null for any other error.
 */
/**
 * issue 136 follow-up 5 (task hh6): the tax status refusals the server
 * words itself (en/vi/pl in `details.words`), in the page's language; null
 * for any other refusal, or one without its words.
 */
export const HOUSEHOLD_WORDED_REFUSALS = [
  'INCOME_METHOD_LOCKED',
  'REVENUE_METHOD_ENDED',
  // task hh6: correcting a row entered by mistake.
  'CORRECTION_NOT_LATEST',
  'CORRECTION_SAME_STATUS',
  'CORRECTION_TOO_LATE',
  // task hh7: a second status for a recorded day.
  'STATUS_DATE_TAKEN',
] as const;
export function householdRefusalWords(
  err: unknown,
  lang: string
): string | null {
  const d = ((err as { details?: unknown } | null)?.details ?? null) as {
    reason?: unknown;
    words?: Partial<Words3>;
  } | null;
  if (
    !d ||
    !(HOUSEHOLD_WORDED_REFUSALS as readonly unknown[]).includes(d.reason) ||
    typeof d.words?.en !== 'string'
  )
    return null;
  return wordsIn(d.words as Words3, lang);
}

export function notHouseholdWords(
  err: unknown,
  t: (key: string, vars?: Record<string, string>) => string,
  typeWordsOf: (type: string | null | undefined) => string,
  /** ui r154: the first day after `asOf` the company is one, when known. */
  householdFrom: (asOf: string) => string | null = () => null
): string | null {
  const e = err as { code?: unknown; details?: unknown } | null;
  const d = (e?.details ?? null) as {
    reason?: unknown;
    organizationType?: unknown;
    asOf?: unknown;
  } | null;
  if (d?.reason !== 'NOT_HOUSEHOLD') return null;
  const type =
    typeof d.organizationType === 'string' && d.organizationType
      ? typeWordsOf(d.organizationType)
      : t('forms.otherType.noType');
  if (typeof d.asOf !== 'string') return t('household.notHousehold', { type });
  const from = householdFrom(d.asOf);
  return from
    ? t('household.notHouseholdUntil', { date: d.asOf, type, from })
    : t('household.notHouseholdOn', { date: d.asOf, type });
}
