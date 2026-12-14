/**
 * issue 134 (task hh2): the Household page's tax card, as `GET
 * /api/view/household?…&quarter` gives it (`taxCard`, agent-tools VIEW.md):
 * a quarter's VAT and PIT as a % of revenue, a preview, and the owner's
 * sector groups and allowance spread. Pure helpers for the card and form.
 */
import type { HouseholdTaxStatusValue, Words3 } from './household';

export const SECTOR_GROUPS = [
  'goods',
  'services',
  'leasing',
  'agents',
  'production',
  'digital',
  'other',
] as const;
export type SectorGroup = typeof SECTOR_GROUPS[number];

export interface TaxGroupRow {
  group: SectorGroup;
  words: Words3;
  vatPercent: string;
  pitPercent: string;
  vatBasis: string;
  pitBasis: string;
  reading?: Words3;
  /** Set when the VAT rate is unconfirmed: `vat` is null. */
  vatUnconfirmed?: Words3;
  businessLines: string[];
  revenue: string;
  revenueYearToDate: string;
  allowanceUsed: string;
  vat: string | null;
  pit: string | null;
}

export type TaxNoteKey =
  | 'noGroup'
  | 'noLine'
  | 'defaultSpread'
  | 'lowestTaxChosen'
  | 'chosenSpread'
  | 'under'
  | 'catchUp'
  | 'backUnder'
  | 'allowanceMoved'
  | 'overLimit'
  | 'pitOnIncome'
  | 'notSubject';

export interface HouseholdTax {
  fromDate: string;
  toDate: string;
  year: number;
  quarter?: string;
  currency: string;
  preview: true;
  reading: Words3;
  status: HouseholdTaxStatusValue | null;
  pitMethod: 'revenue' | 'taxableIncome';
  yearToDate: { revenue: string; over: boolean; crossedOn: string | null };
  groups: TaxGroupRow[];
  unassigned: {
    businessLine: string;
    revenue: string;
    revenueYearToDate: string;
  }[];
  noLine: { revenue: string; revenueYearToDate: string } | null;
  vatSpan: { from: string; to: string };
  flags: {
    under: boolean;
    catchUp: boolean;
    backUnder: boolean;
    overLimit: boolean;
  };
  totals: { vat: string; pit: string | null; complete: boolean };
  allowance: {
    amount: string;
    mode: 'default' | 'lowestTax' | 'own';
    chosen: boolean;
    used: { group: SectorGroup; amount: string }[];
  };
  notes: { key: TaxNoteKey; words: Words3 }[];
}

export interface TaxSetupGroup {
  group: SectorGroup;
  words: Words3;
  short: Words3;
  examples: Words3;
  vatPercent: string;
  pitPercent: string;
}

export interface TaxSetupView {
  year: number;
  asOf: string;
  inTable: boolean;
  allowanceLimit: string;
  groups: TaxSetupGroup[];
  lines: {
    businessLine: string;
    revenueYearToDate: string;
    sectorGroup: SectorGroup | null;
  }[];
  noLineRevenue: string | null;
  allowanceMode: 'lowestTax' | 'own' | null;
  allowances: { sectorGroup: SectorGroup; amount: string }[];
  lowestTaxSplit: { sectorGroup: SectorGroup; amount: string }[];
  setBy: { approverId: string; reason: string; actionId: string | null } | null;
}

export interface TaxQuarter {
  quarter: string;
  from: string;
  to: string;
  due: string;
  inTable: boolean;
}

export interface HouseholdTaxCard {
  quarter: {
    key: string;
    from: string;
    to: string;
    inProgress: boolean;
    asOf: string;
    dueDate: string;
    dueWords: Words3;
  };
  quarters: TaxQuarter[];
  tax: HouseholdTax | null;
  refused: { reason: string; year: number; words: Words3 } | null;
  /** The address's quarter when it wasn't one or hadn't started. */
  askedIgnored?: string | null;
  setup: TaxSetupView | null;
}

/** "2026-Q3" → "Q3 2026". */
export const quarterName = (key: string) =>
  `${key.slice(5)} ${key.slice(0, 4)}`;

/** "1.5" → "1,5" in vi and pl. */
export const percentText = (p: string, lang: string) =>
  lang === 'en' ? p : p.replace('.', ',');

/** Whole đồng of an amount string ("900000000.00" → 900000000n). */
export function dong(v: string | null | undefined): bigint {
  const m = /^(-?)(\d+)/.exec(String(v ?? '').trim());
  if (!m) return 0n;
  return m[1] ? -BigInt(m[2]) : BigInt(m[2]);
}

/**
 * Product/UX hh2 S3-5: đồng as the reader writes them. Whole đồng only, so
 * dots, commas and spaces are digit groups ("600.000.000" in vi,
 * "600,000,000" in en, "600 000 000" in pl): stripped. Empty is 0. null:
 * not an amount.
 */
export function parseDong(text: string): bigint | null {
  const v = text.replace(/[\s.,'\u00a0\u202f]/g, '');
  if (!v) return 0n;
  if (!/^\d+$/.test(v)) return null;
  return BigInt(v);
}

/**
 * The lowest-tax split (Decree 68/2026 Art. 4(3)): the allowance to the
 * groups by PIT rate, highest first (the table's order on a tie), each up
 * to its revenue. Mirrors agent-tools/householdTax.ts spreadAllowance with
 * no choice, for the form's live "fill with today's split".
 */
export function lowestTaxSplit(
  revenue: Map<SectorGroup, bigint>,
  limit: bigint,
  pitPercent: (g: SectorGroup) => number
): Map<SectorGroup, bigint> {
  const order = [...SECTOR_GROUPS].sort(
    (a, b) => pitPercent(b) - pitPercent(a)
  );
  const out = new Map<SectorGroup, bigint>();
  let left = limit;
  for (const g of order) {
    const r = revenue.get(g) ?? 0n;
    if (r <= 0n || left <= 0n) continue;
    const take = r < left ? r : left;
    out.set(g, take);
    left -= take;
  }
  return out;
}

/**
 * Product/UX hh2 S3-3: the allowance is a choice only under the % of
 * revenue status, with groups of two or more different PIT rates.
 */
export function allowanceIsAChoice(
  status: HouseholdTaxStatusValue | null,
  groups: SectorGroup[],
  pitPercent: (g: SectorGroup) => number
): boolean {
  if (status !== 'revenuePercent') return false;
  return new Set(groups.map(pitPercent)).size >= 2;
}

/** The notes the card shows under its table, in this order. */
export const CARD_NOTES: readonly TaxNoteKey[] = [
  'under',
  'catchUp',
  'backUnder',
  'allowanceMoved',
  'defaultSpread',
  'lowestTaxChosen',
  'chosenSpread',
  'overLimit',
  'notSubject',
  'pitOnIncome',
];
