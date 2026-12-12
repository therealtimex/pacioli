/**
 * issue 100 P5 (ui r162, words-r162 with Product/UX's notes): the Form 1065
 * page's helpers, on `GET /api/view/form-1065-summary` (tools r170: as
 * agent-tools get_form_1065_summary, tools r163–r166). The page shares Form
 * 1120's year, refusals and never-signed ties (lib/form1120.ts); this adds
 * the answer's shape, who sees the page, and the checks' names.
 */
import { isUs } from './donors';
import type { Form1120, ScheduleLLine } from './form1120';

/** Schedule L's line; null figures: the preparer's (listed), with a note. */
export type Form1065LLine = Omit<ScheduleLLine, 'beginning' | 'end'> & {
  beginning: string | null;
  end: string | null;
  note?: string | null;
};
import type { PartnerType } from './api';
import type { CompanyView } from './views';

export const PARTNERSHIP = 'partnership';

/** An account on a line; `by` only where the server says how it was placed. */
export interface Form1065Account {
  account: string;
  accountNumber: string | null;
  amount: string;
  by?: string;
  from?: string;
}
export interface Form1065Line {
  line: string;
  label: string;
  kind: string;
  /** null: listed, the preparer's. */
  amount: string | null;
  note: string | null;
  accounts: Form1065Account[];
}
export interface Form1065Check {
  check: string;
  partner: string | null;
  amount: string | null;
  note: string;
}
export interface Form1065K1 {
  partner: string;
  partnerType: PartnerType | string;
  /** false: named on a partner account, not recorded as a partner. */
  recorded: boolean;
  itemG: string;
  itemJ: {
    profit: { beginning: string; end: string };
    loss: { beginning: string; end: string };
    capital: {
      beginning: { percent: string | null; note: string | null };
      end: { percent: string | null; note: string | null };
      note: string;
    };
  };
  /** issue 123: amount null: the preparer's (the year's allocation unresolved). */
  boxes: { box: string; kLine: string; label: string; amount: string | null }[];
  /** Box 14 code A; amount null: the preparer's (an LLC member). */
  selfEmployment: { amount: string | null; note: string };
  itemL: {
    beginning: string;
    contributed: string;
    currentYear: string;
    other: string;
    withdrawals: string;
    ending: string;
    perBooks: string;
    basisNote: string;
    /** null once the year's close is posted. */
    currentYearNote: string | null;
  };
  note: string;
}
export interface Form1065Tie {
  ties: boolean;
  difference: string;
  note: string;
}

export interface Form1065 {
  status: 'preview';
  complete: boolean;
  statusNote: string;
  taxYear: string;
  fromDate: string;
  toDate: string;
  months: number;
  currency: string;
  source: {
    form: string;
    instructions: string;
    k1Form: string;
    k1Instructions: string;
    checkedOn: string;
  };
  page1: Form1065Line[];
  meals: {
    line: string;
    total: string;
    percent: number;
    deductible: string;
    notDeductible: string;
  };
  scheduleK: Form1065Line[];
  analysis: {
    line1: string;
    line2: {
      generalPartners: string | null;
      limitedPartners: string | null;
      llcMembers: string | null;
      note: string;
    };
  };
  tie: {
    netIncomePerBooks: string;
    analysisLine1: string;
    differences: { kind: string; amount: string; why: string }[];
  } & Form1065Tie;
  outside: Form1120['outside'];
  unmapped: Form1120['unmapped'];
  scheduleL: {
    lines: Form1065LLine[];
    unmapped: Form1120['scheduleL']['unmapped'];
    tie: {
      totalAssets: { beginning: string; end: string };
      line14: { beginning: string; end: string };
      line22: { beginning: string; end: string };
      ties: boolean;
      note: string;
    };
  };
  scheduleM1: {
    lines: {
      line: string;
      label: string;
      kind: string;
      amount: string | null;
      note: string | null;
    }[];
    items: { line: string; amount: string; rule: string }[];
    tie: { line9: string; analysisLine1: string } & Form1065Tie;
  };
  scheduleM2: {
    lines: {
      line: string;
      label: string;
      amount: string;
      note: string | null;
    }[];
    items: {
      line: string;
      date: string;
      party: string | null;
      referenceName: string;
      amount: string;
      note: string;
    }[];
    tie: { line9: string; line21: string } & Form1065Tie;
  };
  schedules: {
    question4?: {
      totalReceipts: string;
      totalAssets: string;
      a: boolean;
      b: boolean;
      ask: string;
      note: string;
    };
    M3?: 'required' | 'notRequired' | string;
    limits?: ({ id: string; amount: string } & Record<string, unknown>)[];
  } & Record<string, unknown>;
  k1: Form1065K1[];
  k1Note: string;
  checks: Form1065Check[];
  forThePreparer: Form1120['forThePreparer'];
  /**
   * issue 123 (task u126, Product/UX u126 B-S3-3): how the year is split
   * when the shares change; `one-part`: they didn't. Absent from an older
   * server.
   */
  allocation?: {
    status: 'one-part' | 'prorated' | 'unresolved' | 'split';
    method: 'interim-closing' | 'proration';
    selectedOn: string | null;
    recorded: boolean;
  };
}

/** Reports → Form 1065: a US company whose type is partnership. */
export const isPartnership = (
  c: Pick<CompanyView, 'country' | 'organizationType'> | null | undefined
) => !!c && isUs(c.country) && c.organizationType === PARTNERSHIP;

export const form1065FileName = (r: Pick<Form1065, 'taxYear'>) =>
  `form-1065-${r.taxYear}-preview.csv`;

/**
 * Product/UX words-r162: each check's name in the owner's words (the
 * server lists only failures); the server's note follows, in English.
 */
export const CHECK_NAMES: Record<string, string> = {
  'box1-total': 'f1065.check.box1Total',
  'item-l-total': 'f1065.check.itemLTotal',
  'm1-tie': 'f1065.check.m1Tie',
  'capital-stock-or-dividends': 'f1065.check.capitalStock',
  'capital-not-named': 'f1065.check.capitalNotNamed',
  'drawings-not-named': 'f1065.check.drawingsNotNamed',
  'guaranteed-payments-not-named': 'f1065.check.gpNotNamed',
  'not-a-partner': 'f1065.check.notAPartner',
};
/** Product/UX: the four the books can fix, by a correction the agent drafts. */
export const AGENT_FIXES = new Set([
  'capital-stock-or-dividends',
  'capital-not-named',
  'drawings-not-named',
  'guaranteed-payments-not-named',
]);

/** Item L's rows, in the K-1's order. */
/**
 * The "For the preparer" items the view can send (usForm1065.ts), each with
 * its title f1065.preparer.<item> (Product/UX r162 S2-1; pinned).
 */
export const PREPARER_ITEMS = [
  'tax-basis-capital',
  'special-allocations',
  'liabilities-and-built-in-gain',
  'other-schedules',
  'due-date',
  'varying-interests',
  'self-employment',
  'health-insurance',
  'property-distribution',
  'property-contribution',
  'drawings-still-owed',
  'earlier-years-not-closed',
  'form-1125-a',
  'form-4562',
  'meals-exceptions',
  'short-tax-year',
] as const;

export const ITEM_L = [
  'beginning',
  'contributed',
  'currentYear',
  'other',
  'withdrawals',
  'ending',
  'perBooks',
] as const;
/**
 * Item L's row's words. "other" is f1065.itemL.otherChange: a key ending in
 * .other reads as a plural form (ui issue 23's check).
 */
export const itemLKey = (row: typeof ITEM_L[number]) =>
  row === 'other' ? 'f1065.itemL.otherChange' : `f1065.itemL.${row}`;

/**
 * The year's own refusals the page says in the server's English (P2's,
 * through the summary: no partners recorded for the year, income before
 * the first partner); the owner can record the partners in Settings.
 */
export function partnersRefusalOf(err: unknown): string | null {
  const e = err as {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  } | null;
  const reason = e?.details?.reason;
  return e?.code === 'BUSINESS_RULE_VIOLATION' &&
    (reason === 'CLOSING_PARTNERS_MISSING' ||
      reason === 'CLOSING_PARTNERS_LATE') &&
    typeof e.message === 'string'
    ? e.message
    : null;
}
