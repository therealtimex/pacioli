/**
 * issue 109 (task vn11; Product/UX vn11 ask 5): the contractor tax return,
 * 01/NTNN, by month. The figures are `POST /api/view/fct-return`
 * (agent-tools/tools/fctReturn.ts), from the terms saved for each
 * contractor; the months that have something, and when terms last changed,
 * are `GET /api/view/foreign-contractors`.
 *
 * Circular 89/2026 Art. 30.2(a), read in the signed text (pp. 72–73): the
 * tax is declared for each payment; a company that pays a contractor
 * several times in a month may register to declare by month instead.
 * When (Decree 252/2026, signed text, Gazette No. 401): for each payment,
 * the 10th day counted from the day after it (Art. 10(1)); by month, the
 * 20th of the next month (Art. 10(2)); a day off moves it to the next
 * working day (Art. 3(7)). The tax is due the same day (Law 108/2025
 * Art. 14(1)(a)).
 */
import { ApiError } from './api';
import { SECURITIES_LINE } from './fctTerms';
import type { ForeignContractors, SecuritiesKind } from './fctTerms';

/** The form's first month (Circular 89/2026, in force 1 July 2026). */
export const FCT_FIRST_MONTH = '2026-07';

export interface FctRow {
  schemaName: string;
  name: string;
  date: string;
  settled?: string;
  shared?: boolean;
}
export interface FctPayment extends FctRow {
  paid: string;
  /** When its return is due; the month's date if declared by month. */
  dueOn: string;
  /** false: the books don't say which tax is this payment's. */
  figures?: boolean;
}
export interface FctWithholding extends FctRow {
  vat: string;
  cit: string;
  /** vn11: the payment the owner said this tax is for, and when. */
  linkedTo?: DocRef;
  linkedOn?: string | null;
  /** Linked, and posted in another month: that month, YYYY-MM. */
  postedIn?: string;
}
export interface DocRef {
  schemaName: string;
  name: string;
}
/**
 * vn11 (issue 109): the owner said which payment a tax entry is for
 * (agent-tools/fctTaxForPayment.ts); it posts nothing.
 */
export interface FctLink {
  party: string;
  withholding: DocRef & { date?: string };
  payment: DocRef & { date?: string };
  savedOn: string | null;
  actionId: string | null;
  /** Moved to its payment's month: where 01/GTGT keeps its VAT, or null. */
  vatStaysIn?: string | null;
}
/** A saved link that no longer holds, and why. */
export interface FctStaleLink extends FctLink {
  why: string;
  reason:
    | 'withholdingGone'
    | 'paymentGone'
    | 'notOnlyTax'
    | 'notPaying'
    | 'dates';
}
export interface FctTaxLinks {
  /** Links whose payment is in this month. */
  here: FctLink[];
  /** Entries of the next month counted here. */
  linkedIn: FctLink[];
  /** Entries of this month counted in their payment's month. */
  linkedOut: FctLink[];
  stale: FctStaleLink[];
}
/** One payment a tax entry can be linked to. */
export interface FctLinkChoice extends DocRef {
  date: string;
  paid: string;
}
/** A tax entry the owner can say is a payment's, with its choices. */
export interface FctLinkEntry {
  withholding: DocRef & { date: string };
  vat: string;
  cit: string;
  linkedTo: DocRef | null;
  /** What saving accepts: this payment first, then the newest. */
  choices: FctLinkChoice[];
}
export interface FctLinkQuestion {
  party: string;
  entries: FctLinkEntry[];
}
/** Columns (5) to (14) of the form, a row of it. */
export interface FctColumns {
  '5': string;
  '7': string;
  '8': number;
  '9': string;
  '10': string;
  '11': number;
  '12': string;
  '13': string;
  '14': string;
}
export interface FctReturnContractor {
  party: string;
  movement: boolean;
  vatGroup: string;
  citLine: string;
  /** With the line that takes in reinsurance only; null: not decided. */
  securitiesKind?: SecuritiesKind | null;
  priceIncludesTax: boolean;
  columns: FctColumns;
  /** issue 382: goods with prices of their own; `columns` is the services. */
  goods?: { columns: FctColumns };
  payments: FctPayment[];
  withholdings: FctWithholding[];
  ledger: {
    vat: string;
    cit: string;
    /** Books in another currency: the tie is in it. */
    currency?: string;
    expectedVat?: string;
    expectedCit?: string;
    ties: boolean;
    /** false, one payment: which tax is its own isn't known, so no tie. */
    compared?: boolean;
    elsewhere?: FctRow[];
  };
}
export interface FctUndecided {
  party: string;
  movement: boolean;
  missing: string[];
  paid: string;
  payments: FctPayment[];
  withholdings: FctWithholding[];
}
/** Reinsurance: declared on 01/TBH by quarter, not in these figures. */
export interface FctOtherForm {
  party: string;
  movement: boolean;
  paid: string;
  payments: FctPayment[];
}
/** One payment without figures: the books don't say which tax is its own. */
export interface FctUnlinked {
  party: string;
  reason: 'TAX_APART' | 'TAX_NOT_RECORDED';
  booksClosed: boolean;
  paid: string;
  payments: FctPayment[];
  withholdings: FctWithholding[];
  /** The month's other payments with no tax: it may be theirs too. */
  otherPayments: FctRow[];
}
export interface ByMonth {
  /** Whether this month is declared by month. */
  inForce: boolean;
  /** `stop`: the first month declared for each payment again. */
  periods: { from: string; stop: string | null }[];
}
export interface FctPossible {
  party: string;
  currency: string;
  paid: string;
  payments: { name: string }[];
}
export interface FctUnattributed extends FctRow {
  amount: string;
  vndAmount?: string;
  account: string;
}
export interface FctShared extends FctRow {
  parties: string[];
}
export interface FctReturn {
  period: string;
  fromDate: string;
  toDate: string;
  /** Declared by month: a weekend already moved to Monday. */
  dueOn: string;
  declareByMonth: ByMonth;
  /** One payment's return; absent: the month's. */
  payment?: {
    schemaName: string;
    name: string;
    date: string;
    dueOn: string;
    /** vn11: the entries the owner said hold its tax. */
    linkedTax?: FctLink[];
    /** vn11: which payment each tax entry is for, to ask. */
    linkQuestion?: FctLinkQuestion[];
  };
  /** vn11: the owner's links that touch this month. */
  taxLinks?: FctTaxLinks;
  unlinked?: FctUnlinked[];
  currency: string;
  contractors: FctReturnContractor[];
  totals: { '9': string; '12': string; '13': string; '14': string };
  undecided: FctUndecided[];
  otherForm: FctOtherForm[];
  possibleContractors: FctPossible[];
  ledger: {
    currency?: string;
    vatAccount: string;
    citAccount: string;
    ties: boolean;
    unattributed: FctUnattributed[];
    sharedEntries: FctShared[];
  };
  vndFrom?: {
    documents: {
      referenceType: string;
      referenceName: string;
      rate: string;
      history: { rate: string; source: string }[];
    }[];
  };
  vatCut?: string;
  issues?: { code: string; parties?: string[]; entries?: string[] }[];
}

/* ---- the month ---- */

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** The address's month, when the page can show it, or null. */
export function contractorMonthOf(v: unknown, today: string): string | null {
  const m = typeof v === 'string' ? v : '';
  return MONTH.test(m) && m >= FCT_FIRST_MONTH && m <= today.slice(0, 7)
    ? m
    : null;
}
/** `by` months after (or before) a month. */
export const step = (m: string, by: number) => {
  const n = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
};
/** The month just ended, the form's first at the earliest. */
export function lastMonth(today: string): string {
  const m = step(today.slice(0, 7), -1);
  return m < FCT_FIRST_MONTH ? FCT_FIRST_MONTH : m;
}
/** This month first, back to the form's first. */
export function contractorMonths(today: string): string[] {
  const out: string[] = [];
  for (let m = today.slice(0, 7); m >= FCT_FIRST_MONTH; m = step(m, -1))
    out.push(m);
  return out.length ? out : [FCT_FIRST_MONTH];
}
/** The months in which a marked contractor was paid or had tax withheld. */
export const monthsWithReturn = (v: ForeignContractors): Set<string> =>
  new Set(
    v.contractors
      .flatMap((c) => c.returnMonths)
      .filter((m) => m >= FCT_FIRST_MONTH)
  );
/**
 * For an empty month: the latest of `months` up to today's, or null; never
 * `shown`, the month on screen (a month whose only entry a link moved to its
 * payment's month still has it in `returnMonths`: Product/UX ask 17 S3-3).
 */
export const latestMonth = (
  months: Set<string>,
  today: string,
  shown?: string
): string | null =>
  [...months]
    .filter((m) => m <= today.slice(0, 7) && m !== shown)
    .sort()
    .pop() ?? null;

/* ---- what the page says of a month ---- */

/** Contractors with something in the month, by name: a block each. */
export const inReturn = (r: FctReturn) =>
  r.contractors
    .filter((c) => c.movement)
    .sort((a, b) => a.party.localeCompare(b.party));
/** Paid or withheld for in the month, but a term isn't decided. */
export const leftOut = (r: FctReturn) => r.undecided.filter((c) => c.movement);
export const differing = (r: FctReturn) =>
  inReturn(r).filter((c) => !c.ledger.ties && c.ledger.compared !== false);
/** Reinsurers paid or withheld for in the month: another form's. */
export const onOtherForm = (r: FctReturn) =>
  r.otherForm.filter((c) => c.movement);
/** Marked contractors with nothing in the month, by name. */
export const nothingPaid = (r: FctReturn) =>
  [...r.contractors, ...r.undecided, ...r.otherForm]
    .filter((c) => !c.movement)
    .map((c) => c.party);
/** Nothing of a marked contractor's in the month. */
export const isEmptyMonth = (r: FctReturn) =>
  !r.payment &&
  !inReturn(r).length &&
  !leftOut(r).length &&
  !onOtherForm(r).length;
/** Counted, though it isn't decided whether they are reinsurers. */
export const maybeReinsurers = (r: FctReturn) =>
  inReturn(r).filter((c) => c.citLine === SECURITIES_LINE && !c.securitiesKind);

/** Terms changed after the month ended: by party, the day. */
export function changedSince(
  r: FctReturn,
  v: ForeignContractors
): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of v.contractors) {
    const on = c.lastChange?.on;
    if (on && on > r.toDate) out.set(c.party, on);
  }
  return out;
}

/** Two amounts of the form: whole đồng, so a number holds them. */
const added = (a: string, b?: string) =>
  b === undefined ? a : (Number(a) + Number(b)).toFixed(2);

/** A row of the form: services and goods apart, or (null) all in one. */
export interface FctFormRow {
  part: 'services' | 'goods' | null;
  columns: FctColumns;
}
/** issue 382: a contractor's rows of the form: services, then goods. */
export const rowsOf = (c: FctReturnContractor): FctFormRow[] => [
  { part: c.goods ? 'services' : null, columns: c.columns },
  ...(c.goods ? [{ part: 'goods' as const, columns: c.goods.columns }] : []),
];
/** Why goods weren't split, though the owner said they have own prices. */
export const GOODS_ISSUES = [
  'FCT_GOODS_NO_BILL',
  'FCT_GOODS_TWO_BILLS',
  'FCT_GOODS_UNSPLIT_RATE',
] as const;
export const goodsIssues = (r: FctReturn) =>
  (r.issues ?? []).filter((i) =>
    (GOODS_ISSUES as readonly string[]).includes(i.code)
  );

/** What the books should show and what they do, in the books' currency. */
export function tieLines(c: FctReturnContractor, currency: string) {
  return {
    currency: c.ledger.currency ?? currency,
    vat: {
      books: c.ledger.vat,
      expected:
        c.ledger.expectedVat ?? added(c.columns['9'], c.goods?.columns['9']),
    },
    cit: {
      books: c.ledger.cit,
      expected:
        c.ledger.expectedCit ?? added(c.columns['13'], c.goods?.columns['13']),
    },
  };
}
/**
 * The books' tax may be in another month (the lead, 2026-12-17). `low`: they
 * have less than these figures ask. `high`: more, as when the month also has
 * an earlier month's late tax. `taxOnly`: a tax entry and no payment, so it
 * is likely for another month's. Any of these entries may be right, so the
 * next step is to look there before one is corrected or recorded again.
 */
function gapOf(c: FctReturnContractor): 'low' | 'high' | 'taxOnly' | null {
  if (c.ledger.ties) return null;
  if (!c.payments.length) return c.withholdings.length ? 'taxOnly' : null;
  const tie = tieLines(c, '');
  const books = Number(tie.vat.books) + Number(tie.cit.books);
  const asked = Number(tie.vat.expected) + Number(tie.cit.expected);
  return books < asked ? 'low' : books > asked ? 'high' : null;
}
/**
 * Whether these figures may be wrong for that. Only when the price includes
 * the taxes: the base is then what was paid with the tax in the month's
 * books. A price before tax is worked out from what was paid.
 */
export const inDoubt = (c: FctReturnContractor) =>
  c.priceIncludesTax ? gapOf(c) : null;
/** What the month's box and the paper say of a contractor that differs. */
export const differKey = (c: FctReturnContractor) => {
  const doubt = inDoubt(c);
  return doubt ? `fctReturn.${doubt}` : 'fctReturn.booksDiffer';
};
/** What to do about it; null when the sentence before it says so. */
export function nextKey(c: FctReturnContractor): string | null {
  const gap = gapOf(c);
  if (!gap || gap === 'high') return 'fctReturn.differs.next';
  if (!c.priceIncludesTax) return `fctReturn.${gap}NextNet`;
  return gap === 'low' ? 'fctReturn.lowNext' : null;
}
/** Equal as money: "500" and "500.00". Both are the server's own text. */
export const sameMoney = (a: string, b: string) => Number(a) === Number(b);

/** What the accountant still does, a line each (Product/UX ask 7, S4-3). */
export const ACCOUNTANT = ['columns', 'kinds', 'airlines', 'final'] as const;

/** Product/UX S3-4: suppliers not marked, shown before "Show all". */
export const POSSIBLE_SHOWN = 5;

/* ---- one payment ---- */

/** A payment in the address: "JournalEntry/JV-1004". */
export const payKey = (p: { schemaName: string; name: string }) =>
  `${p.schemaName}/${p.name}`;
export const payLinkId = (p: { schemaName: string; name: string }) =>
  `fct-return-own-${encodeURIComponent(payKey(p)).replace(/%/g, '_')}`;
/** The address's payment, or null: the month. */
export function paymentOf(
  v: unknown
): { schemaName: string; name: string } | null {
  const m = /^([A-Za-z]+)\/(.+)$/.exec(typeof v === 'string' ? v : '');
  return m && { schemaName: m[1], name: m[2] };
}
/** The server's: the entry was cancelled, or pays nobody in that month. */
export const isPaymentGone = (err: unknown): boolean =>
  err instanceof ApiError &&
  (err.details as { reason?: string } | undefined)?.reason ===
    'FCT_PAYMENT_NOT_FOUND';
/** The entry is in the books all the same, such as a cancelled one. */
export const isEntryThere = (err: unknown): boolean =>
  err instanceof ApiError &&
  (err.details as { found?: boolean } | undefined)?.found === true;
/** The setting's heading (FctByMonth), where the sheet's links go. */
export const BY_MONTH_ID = 'fct-by-month-title';
let opened: string | null = null;
/** Remembered, so coming back to the month finds the payment's line. */
export const openedPayment = (p: { schemaName: string; name: string }) => {
  opened = payLinkId(p);
};
/** The link to go back to, once. */
export function takeOpenedPayment(): string | null {
  const id = opened;
  opened = null;
  return id;
}

/* ---- declared by month: the owner's answer ---- */

/** A row of the form; '' is not picked, or still by month. */
export interface ByMonthRow {
  from: string;
  stop: string;
}
/** The form's first month to a year ahead, as the server takes them. */
export function byMonthMonths(today: string): string[] {
  const out: string[] = [];
  const last = step(today.slice(0, 7), 12);
  for (let m = FCT_FIRST_MONTH; m <= last; m = step(m, 1)) out.push(m);
  return out;
}
/** What's wrong before sending, at which row (the server checks the same). */
export function byMonthIssue(
  rows: ByMonthRow[]
): { row: number; key: string } | null {
  for (const [i, r] of rows.entries()) {
    const before = rows[i - 1];
    if (!r.from) return { row: i, key: 'fctReturn.byMonth.r.from' };
    if (r.stop && r.stop <= r.from)
      return { row: i, key: 'fctReturn.byMonth.r.order' };
    if (before && (!before.stop || r.from <= before.stop))
      return { row: i, key: 'fctReturn.byMonth.r.again' };
  }
  return null;
}
export const byMonthBody = (rows: ByMonthRow[]) =>
  rows.map((r) => ({ from: r.from, stop: r.stop || null }));

/* ---- refusals ---- */

export interface MissingRates {
  documents: { referenceType?: string; referenceName: string; date?: string }[];
  count: number;
}
/** Books in another currency with payments that have no VND rate, or null. */
export function missingRatesOf(err: unknown): MissingRates | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as {
    reason?: string;
    documents?: MissingRates['documents'];
    count?: number;
  };
  if (d.reason !== 'VND_RATE_MISSING') return null;
  const documents = d.documents ?? [];
  return { documents, count: d.count ?? documents.length };
}
