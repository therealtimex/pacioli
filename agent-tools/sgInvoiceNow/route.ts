/**
 * #120, InvoiceNow slice 4 step 4a: which way each posted sales document
 * of a period goes to IRAS, as a pure function. It reads nothing from the
 * database: the loader (aggregateData.ts) hands it one document's data,
 * and gets its route and the reason. It builds no file and sends nothing
 * (the Human's decision A: prepare only).
 *
 * The source: IRAS e-Tax Guide "Adopting GST InvoiceNow Requirement for
 * GST-Registered Businesses" (3rd ed., 7 Dec 2026), S15 in pacioli-sg
 * sources/note-invoicenow.md:
 * - 7.10: a point-of-sale (POS) system's transactions "may be submitted on
 *   an aggregated basis", with its three indicators (recorded at checkout,
 *   customer anonymous, payment at the point of sale);
 * - 7.11 and 7.12: a sale of S$1,000 or less, including GST, for which no
 *   regular tax invoice was issued may be totalled too ("STI"), whatever
 *   paper was issued;
 * - 7.13 and Example 13: such totals are sent daily, coded "POS" or "STI".
 *
 * The routes:
 * - `pos`: into the day's POS total; `sti`: into the day's STI total;
 * - `document`: sent per document (slice 3);
 * - `out`: out of InvoiceNow's scope, by slice 1's own rule
 *   (readiness.ts invoiceNowScope), so the two never disagree.
 * Each carries a reason from `INVOICENOW_ROUTE_REASONS`, and `kind`:
 * `sales` for an invoice, `returns` for a credit note.
 *
 * The owner's choices are input, made at each export and stored nowhere
 * (the lead's L-S4-1): `{ pos, sti }`. With both off every in-scope
 * document is `document`, the default, because it is always valid.
 *
 * A sale (not a credit note), the first rule that applies deciding:
 * 1. Out of scope by its codes (slice 1): `out`, OUT_OF_SCOPE, with slice
 *    1's reasons.
 * 2. A line with no GST code, or on a template that isn't one of the IRAS
 *    sales codes: `document`, UNCODED. The aggregator holds back the
 *    total it would have joined (aggregate.ts).
 * 3. POS (`pos` on, a till sale: `tillSession` set): `pos` when it is sold
 *    to the till's default customer (POSProfile.posCustomer of the
 *    session's till, as stored now: plan section 2, indicator 2), in the
 *    company's currency, with no SRCA-S line and nothing outstanding.
 *    POS has no amount limit. Otherwise it falls through to STI.
 * 4. STI (`sti` on): `sti` when its total payable including GST in SGD
 *    (`baseGrandTotal`) is S$1,000.00 or less, it is in SGD (a total is
 *    SGD only, plan 5.5), with no SRCA-S line and nothing outstanding.
 *    - No code test: 7.11 states none (IRAS's Q-IN-S4-6 is pending), so a
 *      ZR or ES33 sale can be STI-totalled though it can't print as a
 *      simplified tax invoice.
 *    - A till sale: the till's paper is never a regular tax invoice
 *      (receipt.ts says so on the paper).
 *    - A sale made outside the till: Pacioli doesn't record which paper
 *      was issued, so the owner's `sti` choice at export is their statement
 *      that they issued no regular tax invoice for such sales (plan 4,
 *      provisional; a per-sale marker would be a schema need).
 * 5. Otherwise `document`, with the reason below.
 *
 * Which test's conditions are checked first, and the reason kept when a
 * sale goes per document (the precedence, written down):
 * - Within a test, the conditions every total shares come first, in the
 *   order FOREIGN_CURRENCY, SRCA_S, OUTSTANDING (no choice at export can
 *   total such a sale), then the test's own: NAMED_CUSTOMER for POS,
 *   OVER_STI_LIMIT for STI.
 * - A till sale: the STI failure when `sti` is on (STI was the last total
 *   that could take it); else the POS failure when `pos` is on; else
 *   POS_OFF.
 * - A sale made outside the till: the STI failure when `sti` is on; else
 *   NOT_TILL when `pos` is on (the owner asked for POS totals, which take
 *   till sales only); else STI_OFF (the only total that could take it).
 *
 * A credit note follows its original (plan 5.4):
 * - its own codes count first: out of scope by them, `out`; an uncoded
 *   line, `document`/UNCODED; an SRCA-S line, `document`/SRCA_S (SRCA-S
 *   never goes in a total, plan 5.2);
 * - no original (`returnAgainst` empty, or the original not read):
 *   `document`/NO_ORIGINAL;
 * - else the original is classified with the same options: `pos` or `sti`
 *   puts the note in that route's returns, on the note's own date
 *   (ORIGINAL_POS, ORIGINAL_STI); anything else, ORIGINAL_PER_DOCUMENT.
 *
 * What the data can't say: the till's default customer at the time of the
 * sale isn't stored, only its current one; and `outstandingAmount` is as
 * stored now (a return applied to an unpaid sale lowers it, Invoice.ts
 * _applyReturnToOriginal).
 */
import { invoiceNowScope, InvoiceNowOutReason } from './readiness';
import {
  abs,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';

export type InvoiceNowRoute = 'pos' | 'sti' | 'document' | 'out';
export type InvoiceNowRouteKind = 'sales' | 'returns';

/** The closed list of reasons, each with its words. */
export const INVOICENOW_ROUTE_REASONS = {
  POS_TOTAL:
    'A till sale to the till’s default customer, in SGD, paid in full, with no SRCA-S line: in the day’s POS total [S15 7.10].',
  STI_TOTAL:
    'S$1,000 or less including GST, in SGD, paid in full, with no SRCA-S line, and no regular tax invoice issued: in the day’s STI total [S15 7.11].',
  ORIGINAL_POS:
    'A credit note whose original sale is in a POS total: in the POS returns of the note’s own date.',
  ORIGINAL_STI:
    'A credit note whose original sale is in an STI total: in the STI returns of the note’s own date.',
  OUT_OF_SCOPE:
    'Out of InvoiceNow’s scope by its GST codes, as the readiness check reads them [S15 7.3].',
  UNCODED:
    'A line has no GST code, or a template that isn’t an IRAS sales code: per document, and it holds back the total it would have joined.',
  NAMED_CUSTOMER:
    'A till sale to a customer other than the till’s default: not in the POS total until the accountant says otherwise (Q-IN-S4-2).',
  FOREIGN_CURRENCY:
    'Not in SGD: a total is in SGD only, so it goes per document with its SGD totals.',
  SRCA_S: 'A customer-accounting (SRCA-S) line: it never goes in a total.',
  OUTSTANDING:
    'An amount is still outstanding: payment wasn’t collected at the point of sale [S15 7.10].',
  OVER_STI_LIMIT:
    'Over S$1,000 including GST: too large for an STI total [S15 7.11].',
  POS_OFF: 'A till sale, and POS totals weren’t chosen for this export.',
  STI_OFF:
    'Made outside the till, and STI totals weren’t chosen for this export.',
  NOT_TILL:
    'Made outside the till: POS totals take till sales only, and STI totals weren’t chosen for this export.',
  NO_ORIGINAL: 'A credit note with no original sale to follow: per document.',
  ORIGINAL_PER_DOCUMENT:
    'A credit note whose original sale goes per document (or is out of scope): it goes per document too.',
} as const;

export type InvoiceNowRouteReason = keyof typeof INVOICENOW_ROUTE_REASONS;

/** The owner's choices at export (L-S4-1): nothing is stored. */
export interface InvoiceNowRouteOptions {
  pos: boolean;
  sti: boolean;
}

/** Per document, the default: both off. */
export const INVOICENOW_ROUTE_DEFAULT: InvoiceNowRouteOptions = {
  pos: false,
  sti: false,
};

/** The STI limit, including GST, in SGD [S15 7.11]. */
export const INVOICENOW_STI_LIMIT = '1000.00';
const STI_LIMIT = parseUnits(INVOICENOW_STI_LIMIT) as Units;

/** The code whose lines never go in a total (plan 5.2). */
const SRCA_S = 'SRCA-S';
/** The only currency a total is in (plan 5.5). */
const SGD = 'SGD';

/** One posted sales document, as the loader reads it. */
export interface InvoiceNowRouteInput {
  name: string;
  schemaName: string;
  /** The document's date, in company time, as the F5 reads it. */
  date: string;
  /** A credit note. */
  isReturn: boolean;
  returnAgainst: string | null;
  tillSession: string | null;
  /** The session's till (a POSProfile), when the session names one. */
  till: string | null;
  /** That till's default customer (POSProfile.posCustomer), as stored now. */
  tillCustomer: string | null;
  party: string | null;
  currency: string | null;
  /** Including GST, in the company's currency (SGD). */
  baseGrandTotal: Units;
  outstandingAmount: Units;
  /**
   * Each line's code, from the F5's figures: its IRAS sales code, or null
   * for a line with no code or another template (sgGstF5.ts parts).
   */
  codes: (string | null)[];
  /**
   * The GST its uncoded lines carry now (the F5's GST-Output tax on the
   * parts with no code), in company currency; zero or absent when none.
   * Only the "if coded" pass reads it (invoiceNowRouteIfCoded).
   */
  uncodedTax?: Units;
  /** A credit note's original, read the same way; null otherwise. */
  original: InvoiceNowRouteInput | null;
}

export interface InvoiceNowRouteResult {
  route: InvoiceNowRoute;
  reason: InvoiceNowRouteReason;
  kind: InvoiceNowRouteKind;
  /** OUT_OF_SCOPE: slice 1's reasons, in its order. */
  outReasons?: InvoiceNowOutReason[];
  /** A credit note that followed its original: the original's route. */
  original?: { route: InvoiceNowRoute; reason: InvoiceNowRouteReason };
}

const blank = (v: string | null | undefined) => !v || !v.trim();

/** Slice 1's scope of a document's codes (readiness.ts). */
function scopeOf(codes: (string | null)[]) {
  return invoiceNowScope('sales', codes);
}

/**
 * A line with no code or another template: slice 1 reads such a line as
 * uncoded (invoiceNowLineScope), even beside an in-scope line.
 */
function hasUncoded(codes: (string | null)[]) {
  return (
    !codes.length ||
    codes.some((c) => blank(c) || scopeOf([c]).kind === 'uncoded')
  );
}

/**
 * The conditions POS and STI share, in order: the first that fails.
 * `ifCoded` (the "if coded" pass, a document with an uncoded line; sweep 2,
 * slice 4 verifier's S3): an amount outstanding no larger than the GST its
 * uncoded lines carry now may be that GST left unpaid, which a coding (ZR,
 * ES33 or OS: no GST) would clear, so it doesn't count as outstanding; a
 * larger amount still does. The plain pass tests the amount as it is.
 */
function sharedFailure(
  doc: InvoiceNowRouteInput,
  ifCoded = false
): InvoiceNowRouteReason | null {
  if ((doc.currency ?? SGD) !== SGD) return 'FOREIGN_CURRENCY';
  if (doc.codes.includes(SRCA_S)) return 'SRCA_S';
  const owed = roundHalfAwayFromZero(doc.outstandingAmount, 2);
  const clearable =
    ifCoded &&
    hasUncoded(doc.codes) &&
    owed > ZERO &&
    owed <= roundHalfAwayFromZero(abs(doc.uncodedTax ?? ZERO), 2);
  if (owed !== ZERO && !clearable) return 'OUTSTANDING';
  return null;
}

/** POS's conditions: null when it goes in the POS total. */
function posFailure(
  doc: InvoiceNowRouteInput,
  ifCoded = false
): InvoiceNowRouteReason | null {
  const shared = sharedFailure(doc, ifCoded);
  if (shared) return shared;
  if (blank(doc.tillCustomer) || doc.party !== doc.tillCustomer)
    return 'NAMED_CUSTOMER';
  return null;
}

/**
 * STI's conditions: null when it goes in the STI total. `ifCoded` (the
 * "if coded" pass, a document with an uncoded line): the limit is tested
 * on the lowest total a coding could give it, its grand total less the
 * GST its uncoded lines carry now (coded ZR, ES33 or OS they carry none),
 * so a total it could join is never missed.
 */
function stiFailure(
  doc: InvoiceNowRouteInput,
  ifCoded = false
): InvoiceNowRouteReason | null {
  const shared = sharedFailure(doc, ifCoded);
  if (shared) return shared;
  const lowest =
    ifCoded && hasUncoded(doc.codes)
      ? doc.baseGrandTotal - abs(doc.uncodedTax ?? ZERO)
      : doc.baseGrandTotal;
  if (roundHalfAwayFromZero(lowest, 2) > STI_LIMIT) return 'OVER_STI_LIMIT';
  return null;
}

/**
 * A sale's route once its codes are known to be in scope and coded (rules
 * 3 to 5).
 */
function totalOrDocument(
  doc: InvoiceNowRouteInput,
  options: InvoiceNowRouteOptions,
  ifCoded: boolean
): { route: InvoiceNowRoute; reason: InvoiceNowRouteReason } {
  const till = !blank(doc.tillSession);
  let posWhy: InvoiceNowRouteReason | null = null;
  if (options.pos && till) {
    posWhy = posFailure(doc, ifCoded);
    if (!posWhy) return { route: 'pos', reason: 'POS_TOTAL' };
  }
  if (options.sti) {
    const why = stiFailure(doc, ifCoded);
    return why
      ? { route: 'document', reason: why }
      : { route: 'sti', reason: 'STI_TOTAL' };
  }
  if (till)
    return { route: 'document', reason: options.pos ? posWhy! : 'POS_OFF' };
  return { route: 'document', reason: options.pos ? 'NOT_TILL' : 'STI_OFF' };
}

/** A sale's route (rules 1 to 5). */
function classifySale(
  doc: InvoiceNowRouteInput,
  options: InvoiceNowRouteOptions,
  skipUncoded: boolean
): Omit<InvoiceNowRouteResult, 'kind'> {
  const scope = scopeOf(doc.codes);
  if (scope.kind === 'out')
    return { route: 'out', reason: 'OUT_OF_SCOPE', outReasons: scope.reasons };
  if (!skipUncoded && hasUncoded(doc.codes))
    return { route: 'document', reason: 'UNCODED' };
  return totalOrDocument(doc, options, skipUncoded);
}

/** A credit note's route: its own codes, then its original's. */
function classifyReturn(
  doc: InvoiceNowRouteInput,
  options: InvoiceNowRouteOptions,
  skipUncoded: boolean
): Omit<InvoiceNowRouteResult, 'kind'> {
  const scope = scopeOf(doc.codes);
  if (scope.kind === 'out')
    return { route: 'out', reason: 'OUT_OF_SCOPE', outReasons: scope.reasons };
  if (!skipUncoded && hasUncoded(doc.codes))
    return { route: 'document', reason: 'UNCODED' };
  if (doc.codes.includes(SRCA_S))
    return { route: 'document', reason: 'SRCA_S' };
  const original = doc.original;
  if (blank(doc.returnAgainst) || !original)
    return { route: 'document', reason: 'NO_ORIGINAL' };
  const theirs = original.isReturn
    ? { route: 'document' as const, reason: 'ORIGINAL_PER_DOCUMENT' as const }
    : classifySale(original, options, skipUncoded);
  const followed = { route: theirs.route, reason: theirs.reason };
  if (theirs.route === 'pos')
    return { route: 'pos', reason: 'ORIGINAL_POS', original: followed };
  if (theirs.route === 'sti')
    return { route: 'sti', reason: 'ORIGINAL_STI', original: followed };
  return {
    route: 'document',
    reason: 'ORIGINAL_PER_DOCUMENT',
    original: followed,
  };
}

/** One posted sales document's route, its reason and its kind. */
export function invoiceNowRoute(
  doc: InvoiceNowRouteInput,
  options: InvoiceNowRouteOptions = INVOICENOW_ROUTE_DEFAULT
): InvoiceNowRouteResult {
  const kind: InvoiceNowRouteKind = doc.isReturn ? 'returns' : 'sales';
  const r = doc.isReturn
    ? classifyReturn(doc, options, false)
    : classifySale(doc, options, false);
  return { ...r, kind };
}

/**
 * Where a document held back by an uncoded line would have gone had its
 * lines been coded: its route with rule 2 skipped, on itself and, for a
 * credit note, on its original too. The aggregator holds back the total
 * this names (`pos` or `sti`), and nothing when it names `document` or
 * `out`. It errs towards holding back, never towards missing a total:
 * - a code decides a route only by keeping a document out of a total
 *   (SRCA-S, or every line out of scope), so skipping the codes can only
 *   name a total coding would leave;
 * - the other way coding counts is the STI limit, through the GST the
 *   uncoded lines carry: the limit is tested on the grand total less that
 *   GST (stiFailure), the lowest a coding could give, so a S$1,050.00 sale
 *   whose mis-templated line becomes ZR (S$963.30) holds back STI;
 * - and the amount outstanding, through the same GST (sweep 2): an amount
 *   no larger than it may be that GST unpaid, which the coding clears
 *   (sharedFailure), so the same sale paid S$963.30, S$86.70 outstanding,
 *   still holds back STI; S$86.71 outstanding doesn't;
 * - not covered: GST an uncoded line's template posts to an account other
 *   than GST-Output, which the F5 doesn't read either.
 */
export function invoiceNowRouteIfCoded(
  doc: InvoiceNowRouteInput,
  options: InvoiceNowRouteOptions = INVOICENOW_ROUTE_DEFAULT
): InvoiceNowRoute {
  return (
    doc.isReturn
      ? classifyReturn(doc, options, true)
      : classifySale(doc, options, true)
  ).route;
}
