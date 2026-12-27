/**
 * issue 135 (task hh3): the Household page's returns card, as `GET
 * /api/view/household?…&return` gives it (`returns`, agent-tools VIEW.md):
 * the year's returns with their due dates, one return opened in its form's
 * boxes, and the 01/BK-STK bank list. A preview: nothing is filed or sent.
 * Pure types and helpers for HouseholdReturnsCard.
 */
import type { HouseholdTaxStatusValue, Words3 } from './household';
import type { NotByBank, WrongAmountList } from './view';

export type ReturnForm =
  | '01/TKN-CNKD'
  | '01/CNKD'
  | '01/BK-STK'
  | '02/CNKD-TNCN-QTT';
export type ReturnPeriodKind = 'year' | 'quarter' | 'month';

export interface ReturnNote {
  key: string;
  words: Words3;
  /** Issue 388: the sales that `leftoverDiscounts` is about. */
  invoices?: string[];
}

export interface ReturnEntry {
  /**
   * The `?return=` value: "2026", "2026-Q3", "2026-07", "2026-bkstk" or
   * "2026-qtt" (issue 136: the PIT settlement).
   */
  key: string;
  form: ReturnForm;
  formWords: Words3;
  period: {
    kind: ReturnPeriodKind;
    key: string;
    from: string;
    to: string;
    words: Words3;
  };
  due: string;
  dueBasis: string;
  dueBasisWords: Words3;
  dueWords: Words3;
  /** Pacioli never says filed or late: past, the next one due, later. */
  when: 'past' | 'next' | 'later';
  /** 01/BK-STK only: Bank accounts, and how many lack details. */
  accounts?: number;
  missing?: number;
}

export interface ReturnsCalendar {
  year: number;
  asOf: string;
  filing: { kind: 'quarter' | 'month'; lastYearRevenue: string; basis: string };
  over: boolean;
  entries: ReturnEntry[];
}

export interface CnkdCells {
  revenue: string | null;
  notSubject: string | null;
  zeroRated: string | null;
  vat: string | null;
  taxableRevenue: string | null;
  deducted: string | null;
  pit: string | null;
}

export interface ReturnColumn {
  key: string;
  code: string;
  en: string;
  vi: string;
  pl: string;
}

export interface CnkdRow {
  row: string;
  letter: string;
  words: Words3;
  groups: string[];
  rates: { group: string; vatPercent: string; pitPercent: string }[];
  cells: CnkdCells;
}

/** A difference a check found: what the return shows, and what it should. */
export interface CheckItem {
  row?: string;
  shown: string;
  worked: string;
  percent?: string;
}

export interface CheckLine {
  id: string;
  ties: boolean;
  /** The server's own lines, for agents; the page words `items`. */
  differences: string[];
  items: CheckItem[];
}

interface ReturnBase {
  period: {
    kind: ReturnPeriodKind;
    key: string;
    from: string;
    to: string;
    due: string;
    words: Words3;
    inProgress: boolean;
    asOf: string;
  };
  filing: { kind: 'quarter' | 'month'; lastYearRevenue: string; basis: string };
  header: {
    taxpayer: string | null;
    taxCode: string | null;
    taxCodeLabel: string;
    pitMethod: 'revenue' | 'taxableIncome';
    status: HouseholdTaxStatusValue | null;
  };
  reading: Words3;
  notes: ReturnNote[];
  due?: { date: string; basis: string; basisWords: Words3; words: Words3 };
}

export interface CnkdReturn extends ReturnBase {
  form: '01/CNKD';
  formWords: Words3;
  reason: null;
  span: { from: string; to: string };
  columns: ReturnColumn[];
  rows: CnkdRow[];
  totals: {
    total: Words3 & {
      code: string;
      revenue: string;
      vat: string;
      taxableRevenue: string | null;
      deducted: string | null;
      pit: string | null;
    };
    exempted: Words3 & { code: string; vat: string; pit: string | null };
    due: Words3 & { code: string; vat: string; pit: string | null };
  };
  /** issue 136: Decree 398/2026's 30 % under the totals. */
  reduction?: ReturnReduction | null;
  /**
   * issue 188: Form 01 of Decree 174/2025's Appendix III, a preview by
   * sector group; null with no revenue entered as invoiced with the cut.
   */
  vatCut?: {
    full: string;
    cut: string;
    net: string;
    periods: string[];
    rows: {
      group: string;
      words: Words3;
      revenue: string;
      percent: string;
      percentAfter: string;
      cut: string;
    }[];
    totals: { revenue: string; cut: string };
  } | null;
  allowanceLeft: string | null;
  agents: { revenue: string; row: null } | null;
  unplaced: {
    amount: string;
    lines: { line: string; amount: string }[];
  } | null;
  complete: boolean;
  checks: CheckLine[];
}

export interface TknLine {
  line: string;
  group?: number;
  words: Words3;
  cells: { revenue: string; notSubject: string; zeroRated: string };
}

export interface TknReturn extends ReturnBase {
  form: '01/TKN-CNKD';
  formWords: Words3;
  reason: null;
  columns: ReturnColumn[];
  lines: TknLine[];
  agents: TknLine | null;
  total: Words3 & { code: string; revenue: string };
  unplaced: {
    amount: string;
    lines: { line: string; amount: string }[];
  } | null;
  /** The year went back to 1 bn or less: the 01/CNKD that gives it back. */
  givenBack: {
    declaredThrough: string;
    by: string;
    vat: string;
    pit: string | null;
    /** Task vn8: the taxes given back at 50,000 or less, offset. */
    offset?: CitedOffset & { taxes: ('vat' | 'pit')[] };
  } | null;
  complete: boolean;
  checks: CheckLine[];
}

export interface NoReturn extends ReturnBase {
  form: null;
  reason: 'under' | 'beforeCrossing' | 'over';
  crossing?: { key: string; words: Words3 } | null;
  notice?: { key: string; due: string; words: Words3 };
}

export type HouseholdReturn = CnkdReturn | TknReturn | NoReturn;

/** issue 136: Decree 398/2026's 30 % on 01/CNKD (form 01; form 03 pays back). */
export interface ReturnReduction {
  percent: string;
  applies: boolean;
  amount: string;
  net: string;
  payBack: string | null;
  lostOn: string | null;
  basis: string;
}

/** Task vn8: a 50,000 đồng rule of Decree 252/2026 and its signed text. */
export interface CitedOffset {
  upTo: string;
  basis: string;
  basisWords: Words3;
  url: string;
}

/** issue 136: one line of 02/CNKD-TNCN-QTT's Section A. */
export interface SettlementLine {
  code: string;
  sub: boolean;
  words: Words3;
  amount: string | null;
  percent?: string;
}

export interface SettlementCheck {
  id: string;
  ties: boolean;
  /** The server's own lines, for agents; the page words `items`. */
  differences: string[];
  items?: { shown: string; worked: string | null }[];
  words?: Words3;
}

/** issue 136 (task hh4): 02/CNKD-TNCN-QTT, the household's PIT settlement. */
export interface HouseholdIncomeSettlement {
  year: number;
  period: { from: string; to: string; inProgress: boolean; asOf: string };
  preview: true;
  reading: Words3;
  header: {
    taxpayer: string | null;
    taxCode: string | null;
    taxCodeLabel: string;
    pitMethod: 'taxableIncome';
    status: HouseholdTaxStatusValue | null;
  };
  due: { date: string; basis: string; basisWords: Words3; words: Words3 };
  form: '02/CNKD-TNCN-QTT' | null;
  formWords: Words3 | null;
  reason: 'notIncomeYear' | null;
  notes: ReturnNote[];
  /** Issue 312: the note of the same key, by line and with links. */
  wrongAmounts?: WrongAmountList;
  /** Issue 293: big purchases paid in cash: the year's, then last year's. */
  notByBank?: NotByBank[];
  band?: { percent: string; basis: string };
  lines?: SettlementLine[];
  refundCodes?: string[];
  /** Task vn8: [18]'s exemption, its basis and words. */
  exempt?: CitedOffset & { words: Words3 };
  /** Task vn8: the year overpaid by 50,000 or less: offset, not refunded. */
  offset?:
    | (CitedOffset & {
        amount: string;
        on: '20' | 'reduction';
        /** The note's words with {amount} for the page to fill (S3-1). */
        template: Words3;
      })
    | null;
  reduction?: {
    percent: string;
    basis: string;
    applies: boolean;
    amount: string;
    net: string;
    stillDue: string;
    overpaid: string;
  } | null;
  sectionB?: {
    words: Words3;
    columns: { code: string; key: string; words: Words3 }[];
    rows: {
      no: number;
      item: string;
      opening: string;
      in: string;
      out: string;
      closing: string;
    }[];
    totals: Record<
      'opening' | 'in' | 'out' | 'closing',
      { code: string; value: string }
    >;
    /** task hh6: the stock ledger's items only, said. */
    note?: Words3;
    /** task hh6: no item, but the stock accounts hold this on the day. */
    ledgerOnly?: { asOf: string; stockAccounts: string; words: Words3 } | null;
  };
  checks?: SettlementCheck[];
}

export type BkstkStatus = 'first' | 'changed' | 'closed' | 'notified';

export interface BankRow {
  account: string;
  details: {
    kind: 'bank' | 'eWallet';
    number: string;
    holder: string;
    institution: string;
    closedOn: string | null;
  } | null;
  missing: boolean;
  status: BkstkStatus;
  statusWords: Words3;
  notifiedOn: string | null;
  setBy: string | null;
  setAt: string | null;
  history: number;
}

export interface BankList {
  asOf: string;
  rows: BankRow[];
  toNotify: number;
  complete: boolean;
  words: Words3;
  numbers: 'whole' | 'lastFour';
}

export interface HouseholdReturnsCard {
  /** The year shown: the year of the next return due (Product/UX S2-2). */
  year: number;
  /** Each year with a return, and the return it opens on. */
  years?: { year: number; key: string }[];
  tableYears: number[];
  /** Today's year isn't in the table: the year shown is the last that is. */
  tableOnly: Words3 | null;
  calendar: ReturnsCalendar | null;
  openedKey: string | null;
  opened: HouseholdReturn | null;
  /** issue 136: the opened 02/CNKD-TNCN-QTT ("<year>-qtt"). */
  settlement?: HouseholdIncomeSettlement | null;
  askedIgnored: string | null;
  refused: { reason: string; year: number; words: Words3 } | null;
  bank: BankList;
  reading: Words3;
}

/** 01/CNKD's columns as the card draws them: [12] and [13] are one line. */
export const CNKD_DRAWN: readonly (keyof CnkdCells)[] = [
  'revenue',
  'vat',
  'taxableRevenue',
  'deducted',
  'pit',
];

/** The columns that are 0 in every row (Product/UX S3-6: one line, not columns). */
export function zeroColumns(rows: CnkdRow[]): (keyof CnkdCells)[] {
  return (['notSubject', 'zeroRated'] as const).filter((k) =>
    rows.every((r) => r.cells[k] === null || Number(r.cells[k]) === 0)
  );
}

/** The opened return's notes, by where they go (Product/UX S3-4). */
export const NOTE_PLACES = {
  /** Directly above the table: it changes how every figure reads. */
  above: ['crossingSpan', 'crossingSpanAgain', 'backUnder', 'inProgress'],
  /** Warn: the owner must act. */
  attention: ['leftoverDiscounts', 'noGroup', 'vatCutDropped'],
  /** Under the table. */
  below: [
    'vatCut',
    'vatCutColumn',
    'vatCutEntered',
    'vatCutEnteredBack',
    'vatCutMissing',
    'vatCutPartDates',
    'vatCutOtherKind',
    'cutReturnedColumn',
    'cutReturned',
    'cutReturnMayBeLow',
    'cutReturnNoSale',
    'cutReturn2025',
    'returnOfYearWithoutVat',
    'returnsKeepUnder',
    'agentsNoRow',
    'allowanceLeft',
    'pitOnIncome',
    'provisionalOnIncome',
    'reduction398',
    'reductionNone10bn',
    'mealsExempt',
    'revenueOnly',
    'monthly',
    'quarterly',
  ],
} as const;

/**
 * issue 136 (Product/UX hh4 S2-2): 01/CNKD's 30 % block shows when there
 * is a reduction or a pay-back; after the year passed 10 billion only the
 * note says so.
 */
export const reductionShown = (r: ReturnReduction | null | undefined) =>
  !!r && (r.payBack !== null || !/^-?0+(\.0+)?$/.test(r.amount));

/** issue 136: the settlement's notes, by where they go (Product/UX Q3). */
export const SETTLEMENT_NOTES = {
  /** Directly above the table: they change how every figure reads. */
  above: ['inProgress', 'mixedYear', 'lateBills', 'wrongAmounts'],
  /** Issue 272: under [10e]'s row: payments closed for less, in [10]. */
  line10: ['costsNotPaid', 'costsLetOff', 'costsNotPaidBack'],
  /** Under [13]'s row, where its 0 needs them (S4-5). */
  line13: ['underOnIncome', 'loss'],
  /**
   * The muted lines right after the table: [15]'s (S3-2), then [21]–[24]'s
   * (`refundOwner`, drawn by the card itself).
   */
  after: ['provisionalWorkedOut'],
  /** Inside the 30 % block, muted. */
  reduction: ['afterReduction', 'overAfterReduction'],
  /** Under the table. */
  below: [
    'band',
    'outsideCosts',
    'ownerToCheck',
    'reduction398',
    'reductionNone10bn',
  ],
} as const;

/** Task vn8: a piece of a cited sentence; `nowrap` keeps it on one line. */
export interface CitedPart {
  text: string;
  nowrap: boolean;
}

/**
 * Task vn8 (Product/UX ask 1 S3-1): a decree number ("252/2026/NĐ-CP"), an
 * article ("32(2)(b)") and a code range ("[21]–[24]") stay whole on one
 * line; spans, not word joiners, so a copied number stays clean.
 */
const WHOLE =
  /(\d+\/\d{4}\/\S*[^\s.,;:)]|\d+(?:\(\d+\))+(?:\([a-zđ]\))?|\[\d+[a-zđ]?\]–\[\d+[a-zđ]?\])/;
export function citedParts(text: string): CitedPart[] {
  // split() with a group: the matches are at the odd places.
  return text
    .split(WHOLE)
    .map((t, i) => ({ text: t, nowrap: i % 2 === 1 }))
    .filter((p) => p.text !== '');
}

/**
 * Task vn8: a sentence that cites `basis` (its words in the reader's
 * language) split around it, so the page links the basis to its signed
 * text. No basis in the sentence: all of it in `before`, no link.
 */
export function citedSentence(text: string, basis: string) {
  const i = basis ? text.indexOf(basis) : -1;
  if (i < 0) return { before: citedParts(text), link: null, after: [] };
  return {
    before: citedParts(text.slice(0, i)),
    link: citedParts(basis),
    after: citedParts(text.slice(i + basis.length)),
  };
}

/**
 * Whether a return just opened takes the focus: not on the page's first
 * read, and not when it was chosen in the year's select, where focus stays.
 */
export const openedTakesFocus = (
  before: string | null | undefined,
  now: string | null | undefined,
  focusedId: string | null | undefined
): boolean =>
  before !== undefined &&
  now !== before &&
  focusedId !== 'household-returns-year';
