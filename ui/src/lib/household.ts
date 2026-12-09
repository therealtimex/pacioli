/**
 * issue 112 part 1 (task 112): a Vietnamese household business's page, as
 * `GET /api/view/household?from&to` gives it (agent-tools VIEW.md): the
 * revenue threshold (1 billion đồng, Decree 141/2026), the tax status,
 * money in and out, and the revenue book S1a-HKD. Read-only.
 */
import type { CompanyView } from './views';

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
    url: string;
    note: string;
  };
  table: {
    amount: string;
    from: string;
    inForce: boolean;
    basis: string;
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
  duty: { applies: boolean; words: Words3 };
  preview: boolean;
  note: string;
}

export type HouseholdTaxStatusValue =
  | 'notSubject'
  | 'revenuePercent'
  | 'taxableIncome';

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
  cash: { in: string; out: string; net: string; note: string };
  book: RevenueBook;
}

/** The server's three-language words in the page's language (else English). */
export function wordsIn(w: Words3, lang: string): string {
  return lang === 'vi' ? w.vi : lang === 'pl' ? w.pl : w.en;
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
