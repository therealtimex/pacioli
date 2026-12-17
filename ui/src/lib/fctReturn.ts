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
import type { ForeignContractors } from './fctTerms';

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
}
export interface FctWithholding extends FctRow {
  vat: string;
  cit: string;
}
export interface FctReturnContractor {
  party: string;
  movement: boolean;
  vatGroup: string;
  citLine: string;
  priceIncludesTax: boolean;
  columns: {
    '5': string;
    '7': string;
    '8': number;
    '9': string;
    '10': string;
    '11': number;
    '12': string;
    '13': string;
    '14': string;
  };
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
export interface FctPossible {
  party: string;
  currency: string;
  paid: string;
  payments: FctPayment[];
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
  currency: string;
  contractors: FctReturnContractor[];
  totals: { '9': string; '12': string; '13': string; '14': string };
  undecided: FctUndecided[];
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
const step = (m: string, by: number) => {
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
/** For an empty month: the latest of `months` up to today's, or null. */
export const latestMonth = (
  months: Set<string>,
  today: string
): string | null =>
  [...months]
    .filter((m) => m <= today.slice(0, 7))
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
  inReturn(r).filter((c) => !c.ledger.ties);
/** Marked contractors with nothing in the month, by name. */
export const nothingPaid = (r: FctReturn) =>
  [...r.contractors, ...r.undecided]
    .filter((c) => !c.movement)
    .map((c) => c.party);
/** Nothing of a marked contractor's in the month. */
export const isEmptyMonth = (r: FctReturn) =>
  !inReturn(r).length && !leftOut(r).length;
/**
 * Payments to contractors in the month, each once: two contractors may share
 * one. Those left out count too: their payments need a return as well.
 */
export const paymentsIn = (r: FctReturn) =>
  new Set(
    [...inReturn(r), ...leftOut(r)].flatMap((c) =>
      c.payments.map((p) => `${p.schemaName}/${p.name}`)
    )
  ).size;

/** Declared by month: due on the 20th of the next (Decree 252/2026 Art. 10(2)). */
export const monthDue = (month: string) => `${step(month, 1)}-20`;
/**
 * Contractors whose CIT line takes in reinsurance, which goes on 01/TBH by
 * quarter, not on this form (Circular 89/2026 Art. 30.2(đ), Appendix I 15.6).
 */
export const maybeReinsurers = (r: FctReturn) =>
  inReturn(r).filter((c) => c.citLine === 'securitiesReinsurance');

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

/** What the books should show and what they do, in the books' currency. */
export function tieLines(c: FctReturnContractor, currency: string) {
  return {
    currency: c.ledger.currency ?? currency,
    vat: {
      books: c.ledger.vat,
      expected: c.ledger.expectedVat ?? c.columns['9'],
    },
    cit: {
      books: c.ledger.cit,
      expected: c.ledger.expectedCit ?? c.columns['13'],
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
/**
 * One payment, so its own return has the month's figures. Only when nothing
 * puts them in doubt: nobody left out, no tax without a contractor, the books
 * tie, and the tax is in the payment's own entry. A tax entry of its own may
 * be for another month's payment, even when it ties.
 */
export function sameAsOwnReturn(r: FctReturn): boolean {
  const all = inReturn(r);
  return (
    all.length > 0 &&
    paymentsIn(r) === 1 &&
    !leftOut(r).length &&
    !r.ledger.unattributed.length &&
    all.every(
      (c) =>
        c.ledger.ties &&
        c.withholdings.every((w) =>
          c.payments.some(
            (x) => x.schemaName === w.schemaName && x.name === w.name
          )
        )
    )
  );
}
/** Equal as money: "500" and "500.00". Both are the server's own text. */
export const sameMoney = (a: string, b: string) => Number(a) === Number(b);

/** Product/UX S3-4: suppliers not marked, shown before "Show all". */
export const POSSIBLE_SHOWN = 5;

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
