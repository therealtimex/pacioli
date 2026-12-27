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
  /** issue 188, with a cut: the VAT before it and what it takes off. */
  vatFull?: string;
  vatCut?: string;
  /** issue 188: in the VAT for goods sold with the cut that came back. */
  vatCutBack?: string;
  /** issue 136: the provisional PIT under the income method. */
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
  // Task vn12 (issues 188, 189).
  | 'methodUnsure'
  | 'methodTakeBack'
  | 'lastYearOver'
  | 'vatCut'
  // issue 188: the cut the owner entered.
  | 'vatCutEntered'
  | 'vatCutEnteredBack'
  | 'vatCutMissing'
  | 'vatCutDropped'
  | 'vatCutPartDates'
  | 'vatCutOtherKind'
  // issue 188: goods back after the period of their sale.
  | 'cutReturned'
  | 'cutReturnMayBeLow'
  | 'cutReturnNoSale'
  | 'cutReturn2025'
  | 'returnOfYearWithoutVat'
  | 'returnsKeepUnder'
  | 'mealsExempt'
  | 'pitOnIncome'
  | 'notSubject'
  // issue 136 (task hh4): the income method, Decree 398/2026.
  | 'provisionalOnIncome'
  | 'underOnIncome'
  | 'reduction398'
  | 'reductionLost'
  | 'reductionNone10bn'
  // Issue 388: sales with a discount that was never charged.
  | 'leftoverDiscounts'
  | 'mustSwitch';

/** issue 188: one group's revenue the owner entered for one period. */
export interface VatCutLine {
  period: string;
  group: SectorGroup;
  entered: string;
  revenue: string;
  vatPercent: string;
  vatPercentAfter: string;
  cut: string;
  enteredBy: string;
}

/** issue 188: the VAT before the temporary cut, the cut, and after it. */
export interface VatCut {
  kind: 'quarter' | 'month';
  full: string;
  cut: string;
  net: string;
  lines: VatCutLine[];
  dropped: VatCutLine[];
  missing: string[];
  partDates: string[];
  otherKind: string[];
}

/** issue 188: what the owner's form shows (agent-tools householdVatCutEntry). */
export interface VatCutEntry {
  kind: 'quarter' | 'month';
  periods: {
    key: string;
    kind: 'quarter' | 'month';
    from: string;
    to: string;
    /** Its return's due date: the one that carries its VAT. */
    due: string;
    words: Words3;
    returnWords: Words3;
    late: boolean;
    /** It began before the household was subject to VAT here. */
    beforeVat: boolean;
    seen: string | null;
    enteredBy: string | null;
    groups: {
      group: SectorGroup;
      words: Words3;
      vatPercent: string;
      vatPercentAfter: string;
      revenue: string;
      entered: string | null;
    }[];
  }[];
  otherKind: {
    period: string;
    lines: { sectorGroup: SectorGroup; revenue: string }[];
  }[];
}

/** issue 136: Decree 398/2026's 30 % off the period's PIT. */
export interface TaxReduction {
  percent: string;
  basis: string;
  revenueLimit: string;
  /** False once the year's revenue is over 10 billion. */
  applies: boolean;
  /** The period's reduction; negative when earlier ones are paid back. */
  amount: string;
  /** The PIT after it. */
  net: string;
  /** Only in the period the year passes 10 billion (form 03). */
  payBack: string | null;
  lostOn: string | null;
}

export interface HouseholdTax {
  fromDate: string;
  toDate: string;
  year: number;
  quarter?: string;
  currency: string;
  preview: true;
  reading: Words3;
  /** issue 136: the income method's reading (VN-Q2), or null. */
  incomeReading?: Words3 | null;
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
  /** issue 136: the days the PIT column covers (S2-1). */
  pitSpan?: { from: string; to: string };
  reduction?: TaxReduction | null;
  /** issue 188: null after 2026. */
  vatCut?: VatCut | null;
  /** issue 188: what stays in the VAT when goods sold with the cut come back. */
  cutReturned?: { full: string; amount: string; net: string } | null;
  /** issue 136: last year over 3 billion, still PIT on revenue. */
  mustSwitch?: {
    year: number;
    revenue: string;
    words: Words3;
    factWords: Words3;
  } | null;
  flags: {
    under: boolean;
    catchUp: boolean;
    backUnder: boolean;
    overLimit: boolean;
    mustSwitch?: boolean;
    methodUnsure?: boolean;
  };
  totals: { vat: string; pit: string | null; complete: boolean };
  allowance: {
    amount: string;
    mode: 'default' | 'lowestTax' | 'own';
    chosen: boolean;
    used: { group: SectorGroup; amount: string }[];
  };
  notes: { key: TaxNoteKey; words: Words3; invoices?: string[] }[];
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
    /** Last year's, while this year has none saved. */
    lastYearGroup?: SectorGroup | null;
  }[];
  lastYear?: number | null;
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
  /** issue 188: the owner's entry of revenue invoiced with the cut. */
  vatCut?: VatCutEntry | null;
}

/** "2026-11-30" → "2026-Q4". */
export const quarterOfDay = (d: string) =>
  `${d.slice(0, 4)}-Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`;

/** "2026-Q3" → "Q3 2026". */
export const quarterName = (key: string) =>
  `${key.slice(5)} ${key.slice(0, 4)}`;

/**
 * issue 136 (Product/UX hh4 ask 3 S3-3): a span's dates never break at
 * their hyphens ("2026-09-" / "30)"). Task ga8 (issue 169): a page keeps
 * them whole in WholeText's spans; a card's cell label alone can't hold a
 * span (tbl-cards writes `data-label` in a ::before, which nobody can
 * select or copy), so there an ISO date's hyphens get word joiners
 * (U+2060) instead. For `data-label` only.
 */
export const cardLabel = (label: string) =>
  label.replace(/(\d{4})-(\d{2})-(\d{2})/g, '$1\u2060-\u2060$2\u2060-\u2060$3');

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
  'underOnIncome',
  'lastYearOver',
  'catchUp',
  'backUnder',
  'vatCut',
  'vatCutEntered',
  'vatCutEnteredBack',
  'vatCutMissing',
  'vatCutPartDates',
  'vatCutOtherKind',
  'cutReturned',
  'cutReturnMayBeLow',
  'cutReturnNoSale',
  'cutReturn2025',
  'returnOfYearWithoutVat',
  'returnsKeepUnder',
  'provisionalOnIncome',
  'reduction398',
  'reductionNone10bn',
  'mealsExempt',
  'allowanceMoved',
  'defaultSpread',
  'lowestTaxChosen',
  'chosenSpread',
  'overLimit',
  'methodUnsure',
  'notSubject',
  'pitOnIncome',
];

/**
 * issue 136 (Product/UX hh4 Q2, S2-2, S3-1): the rows under the table's
 * total for Decree 398/2026's 30 %: none when there is no PIT and no
 * reduction, or in a period after the year passed 10 billion; the pay-back
 * (form 03) only in the period it passed; else the reduction and the PIT
 * after it. Figures as the column shows them (the reduction negative).
 */
export function reductionRows(
  tax: Pick<HouseholdTax, 'reduction' | 'totals'>
): { kind: 'off' | 'payBack'; figure: string; net: string } | null {
  const r = tax.reduction;
  if (!r) return null;
  if (r.payBack !== null)
    return { kind: 'payBack', figure: r.payBack, net: r.net };
  if (dong(r.amount) === 0n) return null;
  return { kind: 'off', figure: negated(r.amount), net: r.net };
}

/** "400000.00" → "-400000.00" and back. */
const negated = (v: string) => (v.startsWith('-') ? v.slice(1) : `-${v}`);

/**
 * issue 188: the rows under the table's total for the temporary VAT cut:
 * the full VAT (the total's own), what comes off, what stays for goods sold
 * with it that came back, and the VAT after both. null: none counts here.
 */
export function vatCutRows(tax: Pick<HouseholdTax, 'vatCut' | 'cutReturned'>): {
  full: string;
  off?: string;
  stays?: string;
  net: string;
} | null {
  const c = tax.vatCut && dong(tax.vatCut.cut) !== 0n ? tax.vatCut : null;
  const back = tax.cutReturned ?? null;
  const from = c ?? back;
  return (
    from && {
      full: from.full,
      ...(c ? { off: negated(c.cut) } : {}),
      ...(back ? { stays: back.amount } : {}),
      net: from.net,
    }
  );
}

/** issue 188: what the cut takes off on an amount, 20 % of the rate, whole đồng. */
export function vatCutOn(revenue: bigint, vatPercent: string): bigint {
  const hundredths = BigInt(Math.round(Number(vatPercent) * 100));
  return (revenue * hundredths * 20n + 500_000n) / 1_000_000n;
}

/** issue 136: the PIT the summary shows: after the 30 % when it applies. */
export function pitToPay(
  tax: Pick<HouseholdTax, 'reduction' | 'totals'>
): string | null {
  return reductionRows(tax) ? tax.reduction!.net : tax.totals.pit;
}
