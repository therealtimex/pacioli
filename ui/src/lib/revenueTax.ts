/**
 * Task vn12 (issue 116): a micro-enterprise's VAT and corporate income tax
 * as a % of revenue, as `GET /api/view/micro-revenue-tax?quarter=` gives
 * them (agent-tools/microRevenueTaxPage.ts). A preview.
 */
import type { Words3 } from './household';
import type { SectorGroup } from './householdTax';

export interface KindRate {
  percent: string;
  article: Words3;
  /** Why there is no figure, when there is none. */
  noFigure: Words3 | null;
}
export interface KindTax {
  kind: SectorGroup;
  words: Words3;
  short: Words3;
  businessLines: string[];
  revenue: string;
  vat: KindRate & { amount: string | null };
  cit: KindRate & { amount: string | null };
}
export interface ToSort {
  /** null: the items have no business line. */
  line: string | null;
  /** The year whose kinds it goes by (a return's: its sale's); null: unknown. */
  year: number | null;
  revenue: string;
}
export type RevenueTaxNote =
  | 'vatCondition'
  | 'vatCut'
  | 'citConditions'
  | 'citExempt'
  | 'interest'
  | 'noGroup';
export interface RevenueTaxSpan {
  fromDate: string;
  toDate: string;
  group: number | null;
  missing: Words3 | null;
  vatOnRevenue: boolean;
  citOnRevenue: boolean;
  tax: {
    fromDate: string;
    toDate: string;
    kinds: KindTax[];
    toSort: ToSort[];
    totals: {
      revenue: string;
      vat: string;
      cit: string;
      vatComplete: boolean;
      citComplete: boolean;
    };
  } | null;
  financialIncome: string | null;
  notes: Partial<Record<RevenueTaxNote, Words3>>;
}
export interface KindsOfYear {
  year: number;
  asOf: string;
  lines: {
    businessLine: string;
    revenueYearToDate: string;
    kind: SectorGroup | null;
    lastYearKind: SectorGroup | null;
  }[];
  lastYear: number | null;
  noLineRevenue: string | null;
  kinds: {
    kind: SectorGroup;
    words: Words3;
    short: Words3;
    examples: Words3;
    vat: KindRate;
    cit: KindRate;
  }[];
  setBy: { approverId: string; reason: string; actionId: string | null } | null;
}
export interface RevenueTaxView {
  quarter: string;
  from: string;
  to: string;
  /** The days worked out: the quarter's, or to today. */
  fromDate: string;
  toDate: string;
  wholeQuarter: boolean;
  /** A quarter asked for that the page can't show: today's is given. */
  askedIgnored: string | null;
  quarters: { quarter: string; from: string; to: string }[];
  preview: Words3;
  spans: RevenueTaxSpan[];
  kinds: KindsOfYear[];
}

/**
 * The years whose kinds the owner may need to choose from here, the
 * quarter's own first: a return's are its sale's year's.
 */
export function kindYears(v: RevenueTaxView): number[] {
  const taxed = v.spans.filter((s) => s.tax);
  if (!taxed.length) return [];
  const wanted = new Set([Number(v.quarter.slice(0, 4))]);
  for (const s of taxed)
    for (const r of s.tax!.toSort)
      if (r.line !== null && r.year !== null) wanted.add(r.year);
  return [...wanted].filter((y) => v.kinds.some((k) => k.year === y));
}
