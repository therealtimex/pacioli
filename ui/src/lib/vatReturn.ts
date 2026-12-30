/**
 * issue 109 part 1 (ui r141): Vietnam's VAT return 01/GTGT, as
 * `GET /api/view/vat-return` gives it (agent-tools get_vat_return, agent
 * r181/r182): a read-only preview, never filed or submitted. The indicators
 * come in the form's own order, by its numbers, each with the printed
 * Vietnamese label; this file only reads them, picks the period, says a
 * refusal in words and writes the plain CSV.
 */

import { monthWords } from './controlFindings';
import { formatNumber } from './money';
import { isSingapore, sgTaxesForSide } from './sgGst';
import type { VatFctPart } from './fctChoices';
import type { TaxDeadline } from './taxDue';
import type { StatedChoice } from './vatStated';
import type { NotByBank } from './view';

/** One indicator ("chỉ tiêu") of the form, by its printed number. */
export interface VatReturnIndicator {
  /** "21" … "43", "32a", "39a", "40a", "40b": as printed. */
  id: string;
  /** The form's printed label (Vietnamese). */
  label: string;
  /** An amount as a decimal string; [21] is true/false; null: not known. */
  value: string | boolean | null;
  /** The printed formula, when the form computes the line. */
  formula?: string;
  /** [32]/[33]: "secondary" when 8% sales are in them (see reducedRate). */
  basis?: 'form' | 'secondary';
  /** [22]: "ledger" or "stated"; [37]–[42]: "stated" or "not stated: 0". */
  source?: string;
  /** [22] from the ledger: the accounts besides 1331 in it (issue 291). */
  otherAccounts?: string[];
  /** And those that hold sales VAT for 33311 (issue 296). */
  heldOutputAccounts?: string[];
  /** [22] by the records up to one, and Pacioli's returns since (427). */
  byReturns?: { since: string; made: string };
  /** [22] stated: what the ledger would have given. */
  fromLedger?: string;
  /** [23]–[25] (issue 128): the foreign contractors' part, in VND. */
  ofWhichFct?: string;
}

export interface VatReturnTieSide {
  account: string;
  /** Issues 291, 296: the others in it (1332, or held on 1388 or 3388). */
  otherAccounts?: string[];
  ledger: string;
  declared28?: string;
  declared24?: string;
  difference: string;
}

/** An entry on 33311 or 1331 that isn't an invoice in the VAT lists. */
export interface VatReturnLedgerEntry {
  schemaName: string;
  name: string;
  /** credit − debit on 33311. */
  outputVat: string;
  /** debit − credit on 1331. */
  inputVat: string;
  /** settlementsLeftOut only. */
  kind?: 'offset' | 'payment';
  /** The parties on the entry's payable lines (a withholding's supplier). */
  payableParties?: string[];
}

/** issue 128 (task fc1): a foreign contractor's entry, left out of [28]. */
export interface VatReturnFctEntry {
  schemaName: string;
  name: string;
  parties: string[];
  vatWithheld: string;
  inputVat: string;
}

export interface VatReturnLedgerTie {
  currency?: string;
  ties: boolean;
  outputVat: VatReturnTieSide;
  inputVat: VatReturnTieSide;
  differences: VatReturnLedgerEntry[];
  settlementsLeftOut: VatReturnLedgerEntry[];
  fct?: { entries: VatReturnFctEntry[]; inputVat: string };
}

/** issue 403: a sentence of the return's, with its amounts (đồng) and names. */
export interface SaidSentence {
  words: Record<'en' | 'vi' | 'pl', string>;
  amounts: Record<string, string>;
  names?: Record<string, string>;
  /** Rates, as recorded. */
  rates?: Record<string, string>;
  /** It starts a paragraph of its own. */
  apart?: boolean;
}

export interface VatReturnIssue {
  /** Issue 261: the invoices on the wrong lines or on none, and why. */
  documents?: string[];
  /** Issue 470: those with another VND rate since the return was recorded. */
  changed?: { referenceType: string; referenceName: string }[];
  account?: string;
  vat?: string;
  /** Issue 299: a charge that isn't VAT, and what earlier versions counted. */
  charge?: string;
  /** What of `charge` is on an account for VAT. */
  known?: string;
  vatAccount?: string;
  netBefore?: string;
  vatBefore?: string;
  /** The totals are the same, on other lines of the return. */
  linesOnly?: true;
  notes?: true;
  /** Issue 298: the lines as earlier versions showed them, and now. */
  earlier?: { lines: { id: string; before: string; now: string }[] };
  /** One of these sales was made at the till. */
  till?: true;
  /** Issue 258: the 8% rate's last day. */
  through?: string;
  /** Issue 390: entries that took VAT off 33311 and name nobody. */
  entries?: string[];
  /** Issue 402: contractors' VAT put on 1331 against 33311, which is wrong. */
  against33311?: string[];
  /** Linked to the withholding, but not counted for what else is on them. */
  notCounted?: string[];
  /** On 1331 without a link: it may be the deduction, or it booked twice. */
  maybe?: { entry: string; amount: string; twice?: true; linked?: true }[];
  amount?: string;
  /** Issue 390: [22] was higher in earlier versions, not lower. */
  higher?: true;
  /** Issues 390 and 391: why it was another figure, each with its amount. */
  reasons?: { why: string; amount: string }[];
  /** Issue 390: [22] as earlier versions had it, and now. */
  before?: string;
  now?: string;
  /** This return is recorded as filed, with other figures than now. */
  recorded?: RecordedBeside;
  /** Issue 435: how much too low an earlier version showed `period`'s [22]. */
  by?: string;
  /** Issue 391: whose VAT an entry on 1331 counts as; `on`: it put it there. */
  countedAs?: 'own' | 'contractors';
  /** Issue 402: the same VAT can be on 1331 by another entry too. */
  twice?: true;
  on?: true;
  /** Issue 391: withheld and not on 1331, by contractor, and from when on. */
  contractors?: { party: string; amount: string; months: string[] }[];
  from?: string;
  /** Issue 391: `from` is the day of a change back to the deduction method. */
  afterMethod?: true;
  /** Issue 391: of a refund booked in the period, what became of it. */
  ownRefund?: string;
  takenOff22?: string;
  beyond22?: string;
  asks42?: true;
  parties?: string[];
  inReturn?: string;
  on1331?: string;
  /** Issue 381: this return was filed with the VAT that is off [25] now. */
  filed?: true;
  /** Issue 381: the return an amount belongs in, and what [25] was. */
  period?: string;
  lines?: { id: string; before: string; now: string }[];
  /** Issue 381: each bill's price on fixed assets, and VAT over the limit. */
  bills?: { invoice: string; net: string; vat: string }[];
  /** Issue 403: sentences in each language, their amounts and names apart. */
  say?: SaidSentence[];
  /** Issue 427: what the sentences are of, period by period. */
  periods?: unknown[];
  code: string;
  message: string;
  invoices?: string[];
  net?: string;
}

/** Issues 289, 291: why a line isn't what earlier versions showed. */
export interface VatReturnChangeCause {
  why:
    | 'ownTemplate'
    | 'inputVat'
    | 'reverseCharge'
    | 'notPaid'
    | 'contractorVat'
    | 'mixedSale'
    | 'besideCharge';
  documents: string[];
  net?: string;
  vat?: string;
}

/** What the owner recorded as filed, beside what Pacioli has now. */
export interface RecordedBeside {
  as: 'before' | 'other';
  filed: { 40: string; 43: string };
  now: { 40: string; 43: string };
}
/** What changed since `version`; never what was filed. */
export interface VatReturnChanges {
  /** The period is recorded as filed, with other figures than now. */
  recorded?: RecordedBeside;
  version: string;
  period: string;
  lines: { id: string; before: string; now: string }[];
  causes: VatReturnChangeCause[];
  effect:
    | 'tooLittle'
    | 'tooMuch'
    | 'tooMuchSales'
    | 'carried'
    | 'both'
    | 'selfPaid'
    | null;
  amount?: string;
  /** With `selfPaid`: the period has other changes too. */
  otherChanges?: true;
  /** A held sale is counted: the month it was paid may need correcting too. */
  paidMonthToo?: true;
  carried?: { before: string; now: string };
  /** [22] differs too, because of an earlier period. */
  carriedForwardChanged?: true;
  message: string;
}

/** Product/UX, issue 289: up to so many changed lines, all are shown. */
const CHANGED_LINES_SHOWN = 9;
const KEY_LINES = ['22', '23', '24', '25', '32', '33', '40', '43'];

/** The changed lines to show first: all, or the key ones of a long list. */
export function changedLinesFirst(lines: VatReturnChanges['lines']) {
  return lines.length > CHANGED_LINES_SHOWN
    ? lines.filter((l) => KEY_LINES.includes(l.id))
    : lines;
}

/** Issue 298: the contractors, or their terms, changed after the deadline. */
export interface VatReturnContractorChanges {
  /** The return's last day to file. */
  day: string;
  added: string[];
  takenOff: string[];
  otherTerms: string[];
  /** `before`: with the contractors as they were on that day. */
  lines: VatReturnChanges['lines'];
  message: string;
}

/** Issue 258: a sale delivered in one VAT period and invoiced in another. */
export interface SaleAcross {
  name: string;
  party: string;
  invoiceDate: string;
  /** The last day some of it was delivered: in the period, or before it. */
  delivered: string;
  vat: string;
  /** Before tax (issue 336). */
  net: string;
}
export interface SalesAcross {
  count: number;
  vat: string;
  net: string;
  currency: string;
  /** At most 50. */
  sales: SaleAcross[];
}
/** Issue 450: agent-tools/boughtBeforeDeduction.ts. */
export type BoughtBeforeDeduction =
  import('../../../agent-tools/viewTypes').BoughtBeforeDeduction;
/** Issue 226: agent-tools/contractorTaxDays.ts. */
export type ContractorTaxDays =
  import('../../../agent-tools/viewTypes').ContractorTaxDays;
export type GoodsNotInvoiced =
  import('../../../agent-tools/viewTypes').GoodsNotInvoiced;
/** What a VAT return asks about them; in none of its figures. */
export interface SalesAcrossPeriods {
  invoicedLater?: SalesAcross;
  /** Issue 336: delivered before the change to the direct method. */
  beforeDirect?: SalesAcross;
  /** The same as a question: the books don't know the day. */
  maybeBeforeDirect?: SalesAcross & { since: string };
  /** The agent gave a day after the change: said, not asked. */
  saidAfterDirect?: SalesAcross & { since: string };
  deliveredEarlier?: SalesAcross;
  /** Delivered before the change from the direct method. */
  beforeDeduction?: SalesAcross;
  notInvoiced?: GoodsNotInvoiced;
  /** For the agent, in English. */
  message: string;
}

/** Issue 411: a household's or a landlord's invoices, all of them. */
export interface TheirInvoices {
  invoices: string[];
  count: number;
  net: string;
  vat: string;
}

/** Lines that the return leaves empty, or at 0, and why. */
export interface NotFilled {
  ids: string[];
  why: string;
  nothingBefore?: boolean;
  /** Issue 427: it goes by returns filed before that VAT counted. */
  below33311?: boolean;
  /** The return to record first. */
  period?: string;
  /** It is an old one: how many more of them come after it. */
  more?: number;
}

/** Issue 455: what the notices name for [37] or [38], in no figure here. */
export interface VatNamedFor {
  line: '37' | '38';
  amounts: { period: string; amount: string }[];
  /** Something for the line has no amount yet. */
  undecided?: true;
}
/** The lines that are worked out from [37] and [38], and get copied. */
const WITHOUT_NAMED = ['40', '41', '43'];

export interface VatReturn extends VatFctPart {
  /** Issue 455: by line; not where the line is stated, or the return filed. */
  namedFor?: VatNamedFor[];
  /** And where the owner stated them: by whom, when, and what is named. */
  choices?: VatFctPart['choices'] & {
    adjustmentDown?: StatedChoice;
    adjustmentUp?: StatedChoice;
  };
  /** Issue 427: so much of [28] is on accounts below 33311. */
  below33311?: {
    accounts: string[];
    vat: string;
    /** From before it counted, and its return isn't recorded. */
    old?: boolean;
  };
  /** Issues 289, 291: only when the period differs from earlier versions. */
  changes?: VatReturnChanges;
  /** Issue 298: only when a line differs. */
  contractorChanges?: VatReturnContractorChanges;
  /** issue 116: days in tax group 1 or 2, which the figures include. */
  percentOfRevenueDays?: { fromDate: string; toDate: string; group: number }[];
  /** issue 287: days on the direct method, which the figures include too. */
  directMethodDays?: { fromDate: string; toDate: string }[];
  /** Issue 411: what a household or a landlord declares, not the company. */
  ownDeclaration?: {
    days?: {
      fromDate: string;
      toDate: string;
      organizationType: 'household' | 'landlord';
    }[];
    purchases?: TheirInvoices;
    /** On 1331 by v0.4.44 or earlier: in [22] from the books, at most. */
    purchasesIn22?: Omit<TheirInvoices, 'net'>;
    /** Likewise: in [23] to [25]; and what went back, below zero. */
    purchasesWithVat?: TheirInvoices;
    purchasesBack?: TheirInvoices;
    /** Without VAT: in no line. */
    sales?: TheirInvoices;
    /** Still in the lines, as 33311 has them. */
    salesWithVat?: TheirInvoices;
    message: string;
  };
  /** issue 293: purchases not paid by bank; in no figure. */
  notByBank?: NotByBank | null;
  /** issue 287: purchases whose VAT is in the cost, not in [24] and [25]. */
  vatInCost?: { invoices: number; net: string; vat: string };
  /** issue 287: the owner hasn't saved the VAT method. */
  vatMethodNotSaved?: { message: string; before?: string };
  preview: string;
  form: string;
  source?: Record<string, string>;
  period: string;
  declares: 'monthly' | 'quarterly';
  periodLabel: string;
  fromDate: string;
  toDate: string;
  /** issue 109 F: when the form and its tax are due. */
  deadline: TaxDeadline | null;
  currency: string;
  vndFrom?: {
    asEntered: number;
    converted: number;
    documents: {
      referenceType: string;
      referenceName: string;
      rate: string;
      source: string | null;
      history: { rate: string; source: string }[];
    }[];
  };
  indicators: VatReturnIndicator[];
  reducedRate?: {
    rate: string;
    basis: string;
    invoices: number;
    net: string;
    vat: string;
    tenPercent?: { invoices: number; net: string; vat: string };
    note?: string;
  };
  /** Issue 258: 8% invoices dated after the rate ended, to check. */
  vatCut?: {
    invoices: {
      schemaName: string;
      name: string;
      party: string;
      invoiceDate: string;
      ended: boolean;
    }[];
  };
  /** Issue 258: sales of two periods, and goods without an invoice. */
  salesAcross?: SalesAcrossPeriods;
  /** Issue 450: goods from before the deduction method, billed after it. */
  boughtBefore?: BoughtBeforeDeduction;
  /** Issue 226: when the contractors' VAT in [24] was paid. */
  fctInput?: { taxDays?: ContractorTaxDays } | null;
  purchasesWithoutVat?: { rate: string; invoices: number; net: string }[];
  /** `nothingBefore`: no return before it that could be recorded (419). */
  notFilled: NotFilled[];
  ledger: VatReturnLedgerTie;
  issues: VatReturnIssue[];
  note?: string;
}

/** issue 109: a Vietnamese company (the VAT return's link shows for it only). */
export const isVietnam = (country: string | null | undefined) =>
  country === 'Vietnam';

/**
 * ui r183 (core2 r179; Product/UX words-core2-r179 Q2, the SG4 rule): a
 * Vietnamese invoice's tax picker offers its own side's VAT templates
 * only: VAT-<category>-OUT on a sale, -IN on a purchase (regional/vn.ts's
 * names; the server refuses the other side at save, for the agent and
 * imports). Another country's templates, and any name that isn't a VAT
 * template, are offered as before.
 */
export function taxesForSide(
  names: readonly string[],
  side: 'sales' | 'purchase',
  country: string | null | undefined
): string[] {
  // issue 120 SG4: a Singapore invoice offers its own side's GST codes.
  if (isSingapore(country)) return sgTaxesForSide(names, side);
  if (!isVietnam(country)) return [...names];
  const other = side === 'sales' ? 'IN' : 'OUT';
  const rank = (n: string) => {
    const m = VAT_TEMPLATE.exec(n);
    if (!m) return 2 * VAT_ORDER.length;
    // Fixed assets' after the everyday ones, so they aren't taken by habit.
    return VAT_ORDER.indexOf(m[1]) + (m[3] ? VAT_ORDER.length : 0);
  };
  // ui r185 (Product/UX r183 S4): the rates in their order, 10, 8, 5, 0,
  // then KCT and KKKNT (regional/vn.ts's VAT_CATEGORIES), not by name;
  // any other name after them, as given.
  return names
    .filter((n) => {
      const m = VAT_TEMPLATE.exec(n);
      return !m || m[2] !== other;
    })
    .map((n, i) => ({ n, i, r: rank(n) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.n);
}
const VAT_ORDER = ['10', '8', '5', '0', 'KCT', 'KKKNT'];
/** With -TSCD: purchase VAT on fixed assets, 1332 (issue 291). */
const VAT_TEMPLATE = /^VAT-(10|8|5|0|KCT|KKKNT)-(OUT|IN)(-TSCD)?$/;

/** The first year the Circular 89/2026 form applies in (from 2026-07). */
export const VAT_RETURN_FIRST_YEAR = 2026;

export type Declares = 'monthly' | 'quarterly';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const QUARTER = /^(\d{4})-Q([1-4])$/;

/** A period in the address, or null: "2026-10" or "2026-Q4". */
export function vatPeriodOf(v: unknown): string | null {
  return typeof v === 'string' && (MONTH.test(v) || QUARTER.test(v)) ? v : null;
}

/** Monthly for "YYYY-MM", quarterly for "YYYY-Qn". */
export function declaresOf(period: string): Declares {
  return QUARTER.test(period) ? 'quarterly' : 'monthly';
}

/**
 * The period just ended before `today` (YYYY-MM-DD): last month, or last
 * quarter for a quarterly declarer; what is due to be declared now.
 */
export function lastPeriod(today: string, declares: Declares): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  if (declares === 'monthly') {
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  }
  const q = Math.ceil(m / 3);
  return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
}

/**
 * The same time, said the other way: a month's quarter, or a quarter's
 * last month (switching between monthly and quarterly keeps the year).
 */
export function switchDeclares(period: string, to: Declares): string {
  const m = MONTH.exec(period);
  const q = QUARTER.exec(period);
  if (to === 'quarterly' && m) return `${m[1]}-Q${Math.ceil(Number(m[2]) / 3)}`;
  if (to === 'monthly' && q)
    return `${q[1]}-${String(Number(q[2]) * 3).padStart(2, '0')}`;
  return period;
}

/** The year and the month ("01"–"12") or quarter ("1"–"4") of a period. */
export function periodParts(period: string): { year: string; part: string } {
  const m = MONTH.exec(period);
  if (m) return { year: m[1], part: m[2] };
  const q = QUARTER.exec(period);
  return q ? { year: q[1], part: q[2] } : { year: '', part: '' };
}

/** A period's last day ("YYYY-MM-DD"), or '' for a period it doesn't read. */
export function vatPeriodTo(period: string): string {
  const m = MONTH.exec(period);
  const q = QUARTER.exec(period);
  const y = Number(m?.[1] ?? q?.[1]);
  const month = m ? Number(m[2]) : q ? Number(q[2]) * 3 : 0;
  if (!y || !month) return '';
  const last = new Date(Date.UTC(y, month, 0)).getUTCDate();
  return `${y}-${String(month).padStart(2, '0')}-${String(last).padStart(
    2,
    '0'
  )}`;
}

/** Issue 261: the codes named by document, each with its words. */
const SIDE_CODES = [
  'FILED_WITH_OLDER_22',
  'BILLS_ON_SALES_VAT',
  'BILLS_VAT_HELD',
  'BILLS_VAT_MOVED_WRONG',
  'BILLS_OWE_VAT',
  // Issue 423.
  'BILLS_MAY_OWE_VAT',
  'BILLS_PRICE_ANEW',
  // Issue 419.
  'BILLS_ON_UNKNOWN_ACCOUNT',
  'BILLS_OWE_UNKNOWN_VAT',
  'CONTRACTOR_BILL_VAT',
  'CONTRACTOR_VAT_INVOICE',
  'CONTRACTOR_OWN_VAT',
  'CONTRACTOR_VAT_IN_22',
  'CONTRACTOR_NOT_NAMED',
  'CONTRACTOR_TAX_WAS_IN_22',
  'CONTRACTOR_TAX_PAYMENT_UNNAMED',
  // Issue 391.
  'CONTRACTOR_VAT_ADDED_TO_22',
  'CONTRACTOR_VAT_NOT_IN_22',
  'CONTRACTOR_VAT_ENTRY_UNNAMED',
  'VAT_OFF_1331_IN_PERIOD',
  'VAT_ON_1331_WAS_IN_22',
  // Issue 402.
  'UNPAID_VAT_IN_22',
  // Issue 435.
  'UNPAID_VAT_NOT_IN_22',
  'VAT_REFUND_NOT_BOOKED',
  // Issue 427.
  'SALES_VAT_NOT_IN_22',
  'SALES_VAT_NOT_IN_FILED',
  'SALES_ON_PURCHASE_VAT',
  'SALES_ON_PURCHASE_VAT_COUNTED',
  'SALES_ON_OWN_TEMPLATE',
  'SALES_ON_OWN_CUT_TEMPLATE',
  'SALES_ON_UNKNOWN_TEMPLATE',
  'SALES_ON_UNKNOWN_ACCOUNT',
  'SALES_WITH_CHARGE',
  'SALES_BESIDE_HELD_VAT',
  'SALES_BESIDE_CHARGE',
  // Issue 384.
  'TAX_PUT_BACK',
  // Issue 133.
  'SALES_NO_VAT_POSTED',
  'BILLS_NO_VAT_POSTED',
  // Issue 388.
  'LEFTOVER_DISCOUNT',
  'BILLS_LEFTOVER_DISCOUNT',
  // Issue 381.
  'BILLS_CAR_LIMIT',
  'CAR_LIMIT_APPLIED',
  'CAR_LIMIT_IN_37',
  'CAR_LIMIT_ELSEWHERE',
  'CAR_LIMIT_37_BEFORE',
  'CAR_LIMIT_22_UNKNOWN',
  'CAR_LIMIT_IN_22',
  'CAR_LIMIT_ENTRY_UNCLEAR',
  'CAR_LIMIT_ENTRY_TOO_MUCH',
  'CAR_LIMIT_UNDECIDED',
  'CAR_LIMIT_ASK_AGAIN',
  'CAR_LIMIT_NOTE_ASK',
  'CAR_LIMIT_NOTE',
];
/** The words' key; `.notes`: of a note whose invoice is in another period. */
export const sideIssueKey = (i: VatReturnIssue): string | null =>
  SIDE_CODES.includes(i.code)
    ? `vatReturn.issue.${i.code}${
        i.afterMethod
          ? '.method'
          : i.notes
          ? '.notes'
          : i.linesOnly
          ? '.lines'
          : i.recorded
          ? '.recorded'
          : i.higher
          ? '.higher'
          : ''
      }${i.by ? '.shownLow' : ''}${i.on ? '.on' : ''}${
        i.countedAs ? `.${i.countedAs}` : ''
      }${i.twice ? '.twice' : ''}`
    : null;

/** The amounts of `recorded` for its sentence. */
export const recordedParts = (
  r: RecordedBeside | undefined,
  money: (v: string) => string
): Record<string, string> =>
  r
    ? {
        filed40: money(r.filed[40]),
        filed43: money(r.filed[43]),
        now40: money(r.now[40]),
        now43: money(r.now[43]),
      }
    : {};

/** Issues 390 and 391: why [22] was another figure, as keys with amounts. */
export const was22Reasons = (i: VatReturnIssue) =>
  (i.reasons ?? []).map(({ why, amount }) => ({
    key: `vatReturn.issue.was22.${why}`,
    amount,
  }));

/** Issue 391: what more a refund booked in the period needs said, in order. */
export const refundIssueKeys = (i: VatReturnIssue): string[] => {
  if (i.code !== 'VAT_OFF_1331_IN_PERIOD') return [];
  const has = (v?: string) => Number(v ?? 0) > 0;
  return [
    ...(has(i.ownRefund) ? ['own'] : []),
    ...(has(i.takenOff22) ? ['off'] : []),
    ...(i.asks42 ? ['ask'] : []),
    ...(has(i.beyond22) ? ['beyond'] : []),
  ].map((part) => `vatReturn.issue.${i.code}.${part}`);
};

/**
 * ui r149 (Product/UX's v0.4.9 check S3, issues 112 and 116): which VAT
 * form a household or a micro-enterprise files instead of 01/GTGT, as an
 * i18n key; '' when 01/GTGT is its own (a micro in group 3 or 4, VAT by
 * deduction) or the type isn't one of them. `group`: the micro's tax group
 * on the period's last day (null: none set; undefined: not read yet);
 * `next`: the group recorded to apply from a later day, if any.
 */
export function vatNotTheirsKey(
  hidden: string | null,
  group: number | null | undefined,
  next?: { group: number; effectiveFrom: string } | null
): string {
  if (hidden === 'household') return 'vatReturn.notTheirs.household';
  // issue 139 (task hh5): a landlord declares rent's VAT on 01/BĐS.
  if (hidden === 'landlord') return 'vatReturn.notTheirs.landlord';
  if (hidden !== 'micro' || group === undefined) return '';
  // tools r151 (verify2 r108 S4): none applies, but one is recorded for a
  // later day (a Circular 132 year's, tools r147c): say which, and when.
  if (group === null)
    return next
      ? 'vatReturn.notTheirs.microRecorded'
      : 'vatReturn.notTheirs.microNoGroup';
  return group === 1 || group === 2 ? 'vatReturn.notTheirs.microPercent' : '';
}

/** A period from its year and part, as `declares` writes it. */
export function periodFrom(
  declares: Declares,
  year: string,
  part: string
): string | null {
  const p =
    declares === 'monthly'
      ? `${year}-${part.padStart(2, '0')}`
      : `${year}-Q${part}`;
  return vatPeriodOf(p);
}

/** The refusals the view gives in its details.reason, in words (keys). */
export const VAT_RETURN_REFUSALS: Record<string, string> = {
  VAT_RETURN_FORM_NOT_VERIFIED: 'vatReturn.refused.beforeForm',
  // Task vn12 (issue 116): a micro-enterprise in group 1 or 2 all period.
  VAT_RETURN_NOT_BY_DEDUCTION: 'vatReturn.refused.notByDeduction',
  VAT_RETURN_NOT_VIETNAM_TT133: 'vatReturn.refused.notVietnam',
  // ui r185 (core2 r175; words-r185 W7): books kept in another currency;
  // `{currency}` is the company's, from the session.
  VND_RATE_MISSING: 'vatReturn.refused.missingRates',
};

/** A refusal's words (an i18n key), or null for another error. */
export function vatReturnRefusalKey(err: unknown): string | null {
  const d = (err as { details?: { reason?: unknown } } | null)?.details;
  const reason = typeof d?.reason === 'string' ? d.reason : '';
  // issue 287: a household or a landlord has no tax group; its own form.
  const type = (d as { organizationType?: unknown } | undefined)
    ?.organizationType;
  if (reason === 'VAT_RETURN_TWO_TAXPAYERS')
    return type === 'landlord'
      ? 'vatReturn.refused.becameCompany.landlord'
      : 'vatReturn.refused.becameCompany.household';
  if (
    reason === 'VAT_RETURN_NOT_BY_DEDUCTION' &&
    (type === 'household' || type === 'landlord')
  )
    return `vatReturn.refused.${type}`;
  // Or its VAT method decides it.
  if (
    reason === 'VAT_RETURN_NOT_BY_DEDUCTION' &&
    (d as { vatMethod?: unknown }).vatMethod === 'direct'
  )
    return 'vatReturn.refused.direct';
  return VAT_RETURN_REFUSALS[reason] ?? null;
}

/** True for the refusals saying 01/GTGT isn't the company's return. */
export const isNotByDeduction = (key: string | null) =>
  key === 'vatReturn.refused.notByDeduction' ||
  key === 'vatReturn.refused.household' ||
  key === 'vatReturn.refused.landlord' ||
  key === 'vatReturn.refused.becameCompany.household' ||
  key === 'vatReturn.refused.becameCompany.landlord' ||
  key === 'vatReturn.refused.direct';

/** An indicator's own words (en/pl translations of the printed label). */
export const indicatorKey = (id: string) => `vatReturn.line.${id}`;

/**
 * An account's code from its name ("33311 - Thuế GTGT đầu ra" → "33311"):
 * the tie's columns name the account the way the form's notes do, so they
 * fit a phone.
 */
export const accountCode = (name: string) =>
  name.split(' - ')[0].trim() || name;

/** A side's accounts by number: "1331", or "1331 + 1332". */
export const accountCodes = (account: string, others: string[] = []) =>
  [account, ...others].map(accountCode).join(' + ');

/** A "not filled" entry's words, by its first indicator. */
export const notFilledKey = ({
  ids,
  nothingBefore = false,
  below33311 = false,
  more,
}: Pick<NotFilled, 'ids' | 'nothingBefore' | 'below33311' | 'more'>) =>
  // Issue 419: with the lines that go by it. Issue 427: for another reason.
  ids[0] === '22' && ids.length > 1
    ? `vatReturn.notFilled.${
        nothingBefore
          ? below33311
            ? '22belowNothingBefore'
            : '22nothingBefore'
          : below33311
          ? more === undefined
            ? '22below'
            : more
            ? '22belowOldMore'
            : '22belowOld'
          : '22notKnown'
      }`
    : `vatReturn.notFilled.${ids[0] ?? ''}`;

/**
 * issue 128 (task fc1): a tie difference that credits 33311 on a
 * supplier's payable: VAT withheld for a party, maybe a foreign
 * contractor's. Its parties, for the "choose the contractor above" link.
 */
export const withheldParties = (d: VatReturnLedgerEntry) =>
  d.payableParties?.length && Number(d.outputVat) > 0 ? d.payableParties : [];

/** "[23a], [24a]". */
export const bracketIds = (ids: string[]) =>
  ids.map((i) => `[${i}]`).join(', ');

/** True when the return marks a line as from a secondary source. */
export const isSecondary = (i: VatReturnIndicator) => i.basis === 'secondary';

/**
 * Issue 455: what is said under a line of the form, on the page, on the paper
 * and in the file: an amount that isn't in the figures, or that they are
 * without it.
 */
export function namedWords(
  r: Pick<VatReturn, 'namedFor' | 'indicators'>,
  id: string,
  t: (key: string, vars?: Record<string, string>) => string,
  amount: (value: string) => string,
  period: (p: string) => string
): string[] {
  const all = r.namedFor ?? [];
  if (WITHOUT_NAMED.includes(id)) {
    const value = r.indicators.find((i) => i.id === id)?.value ?? null;
    return value !== null && all.some((x) => x.amounts.length)
      ? [t('vatReturn.named.without')]
      : [];
  }
  return all
    .filter((x) => x.line === id)
    .flatMap((x) => [
      ...x.amounts.map((a) =>
        t('vatReturn.named.amount', {
          amount: amount(a.amount),
          period: period(a.period),
        })
      ),
      ...(x.undecided ? [t('vatReturn.named.undecided')] : []),
    ]);
}

/** A CSV cell, quoted when it must be (shared by the tax returns). */
export function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * The return as a CSV, in the form's order: indicator, printed label,
 * value. Plain values, exactly as the view gives them ("-" if ever
 * negative, never the screen's "−", no grouping); [21] is "x" when nothing
 * was bought or sold, else empty, as the form ticks it.
 */
export function vatReturnCsv(r: VatReturn, notices: string[] = []): string {
  const rows: string[][] = [
    ['form', r.form],
    ['period', r.period],
    ['periodLabel', r.periodLabel],
    ['currency', r.currency],
    ['preview', r.preview],
    // Issue 397: whoever gets only the file hears of the page's notices.
    ...notices.map((words) => ['notice', words]),
    [],
    ['indicator', 'label', 'value', 'basis'],
    ...r.indicators.map((i) => [
      `[${i.id}]`,
      i.label,
      typeof i.value === 'boolean' ? (i.value ? 'x' : '') : i.value ?? '',
      i.basis === 'secondary' ? 'secondary' : '',
    ]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** The CSV's file name: "01GTGT-2026-10.csv". */
export const vatReturnFileName = (r: VatReturn) =>
  `${r.form.replace(/\W+/g, '')}-${r.period}.csv`;

/** A period in words: "October 2026", "quarter 4 of 2026". */
export function vatPeriodWords(
  period: string,
  lang: string,
  quarter: (n: string, year: string) => string
): string {
  const q = QUARTER.exec(period);
  return q ? quarter(q[2], q[1]) : monthWords(period, lang);
}

/**
 * issue 403: those sentences in one language, a line for each paragraph. Without `accounts`, for an owner
 * whose pages have no account numbers: one that is about accounts is left out.
 */
/** Issue 427: one month of what can't be told of filed returns. */
export interface UnclearMonth {
  period: string;
  /** `…Note`: more on credit notes, so too much tax may have been paid. */
  kind:
    | ('vat' | 'note' | 'said' | 'saidNote' | 'before' | 'beforeNote')
    /** Papers one by one: together they come to nothing, or are cancelled. */
    | ('papers' | 'papersBefore' | 'gap')
    /** One was cancelled after the return: this one stays. */
    | 'cancelled'
    /** Bills that a further return can lack. */
    | 'bills'
    | 'late'
    | ('which22' | 'wrong22');
  vat?: string;
  shown?: string;
  filed?: string;
  say: SaidSentence[];
  /** Its return can be opened: one before July 2026 has no page. */
  opens: boolean;
  /** For `gap`: the return to record, which is opened instead. */
  record?: string;
  /** What the owner is asked there: the sales, or which [22]. */
  asks?: 'Sales' | '22';
  /** Beside another kind: bills that a further return can lack. */
  hasBills?: boolean;
}

/** By month, each with its own sentences; null: not such a notice. */
export function unclearMonths(i: VatReturnIssue): UnclearMonth[] | null {
  const is22 = i.code === 'FILED_22_NOT_CARRIED';
  if (!is22 && i.code !== 'SALES_VAT_MAYBE_NOT_FILED') return null;
  const groups: SaidSentence[][] = [];
  for (const s of i.say ?? []) {
    if (s.apart || !groups.length) groups.push([]);
    groups[groups.length - 1].push(s);
  }
  const periods = (i.periods ?? []) as {
    period: string;
    vat?: string;
    why?: string;
    shown?: string;
    filed?: string;
    wrong?: boolean;
    documents?: string[];
    bills?: string[];
    record?: string;
  }[];
  if (!groups.length || groups.length !== periods.length) return null;
  return periods.map((x, k) => {
    const { period, vat, why, shown, filed, wrong, documents, record } = x;
    const its = {
      ...{ period, vat, shown, filed, say: groups[k], opens: true },
      ...(x.bills?.length && why !== 'bills' ? { hasBills: true } : {}),
    };
    if (why === 'gap') return { ...its, kind: 'gap', record };
    if (why === 'cancelled' || why === 'bills' || why === 'late')
      return { ...its, kind: why };
    if (is22)
      return { ...its, kind: wrong ? 'wrong22' : 'which22', asks: '22' };
    const isNote = !!vat?.startsWith('-');
    if (why === 'before') {
      const kind = isNote ? 'beforeNote' : 'before';
      return { ...its, kind: documents ? 'papersBefore' : kind, opens: false };
    }
    if (why === 'said')
      return { ...its, kind: isNote ? 'saidNote' : 'said', asks: 'Sales' };
    return {
      ...its,
      kind: documents ? 'papers' : isNote ? 'note' : 'vat',
      ...(why === 'unclear' ? { asks: 'Sales' as const } : {}),
    };
  });
}

export const saidWords = (
  say: SaidSentence[],
  lang: 'en' | 'vi' | 'pl',
  money: (amount: string) => string,
  accounts: boolean
): string =>
  say
    .map((s) => ({
      ...s,
      text: accounts ? s.words[lang] : s.words[lang].replace(' (33312)', ''),
    }))
    .filter((s) => accounts || !/\b(133\d?|33312)\b/.test(s.text))
    .map(({ text, amounts, names, rates, apart }, k) => {
      const said = text.replace(/\{(\w+)\}/g, (all, key: string) =>
        amounts[key] !== undefined
          ? money(amounts[key])
          : rates?.[key] !== undefined
          ? formatNumber(rates[key], lang)
          : names?.[key] ?? all
      );
      return k ? `${apart ? '\n' : ' '}${said}` : said;
    })
    .join('');
