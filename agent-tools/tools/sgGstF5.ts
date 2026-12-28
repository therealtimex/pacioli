/**
 * Pacioli (#120 SG7, preview): `get_gst_f5_return`, Singapore's GST F5
 * return as a read-only summary for a month, a calendar quarter or the
 * dates given. Pacioli never files or submits it.
 *
 * The form: IRAS, "Completing GST returns (F5/F8)" (S4 in plan-120, updated
 * 9 Dec 2026). It was first read through a summary of its body. The
 * verifier then read the page itself (SG7, second round) and quoted:
 * - the rounding: "For all other boxes, omit the cents and report
 *   whole-dollar amounts" (all but Boxes 6 and 7);
 * - Box 4's label: "Total value of boxes (1) + (2) + (3)";
 * - Box 5: TX and ZP;
 * - discounts: Box 1 is "Sale of goods to customers (at net discounted
 *   price if discount is given)", and Boxes 1 and 6 deduct "Discounts and
 *   rebates".
 * The labels of Boxes 1 to 8 and 13 match the page. Those of Boxes 9 to 12
 * and 14 to 17 came only from the summary: to confirm. The IGDS boxes (18
 * to 21; Product/UX S3-1 on SG7, each its own label): 19 and 21 as IRAS's
 * IGDS e-Tax guide (11th ed., 30 Jan 2026, Appendix D's example) names
 * them; 18 and 20 not read anywhere, labelled as the section's earlier
 * boxes (14 to 17 before the 2023 renumbering), to confirm.
 *
 * Figures are in the company's currency. They come from submitted,
 * not-cancelled sales and purchase invoices posted in the period, by each
 * line's IRAS code (regional/sg.ts, SG4: a line's tax template is named by
 * its code). A credit note or return counts negative.
 * - A line's value is the base its posted GST was computed on, excluding
 *   GST: Invoice.getTaxItems' fullAmount, with a line discount before tax
 *   taken off, at the invoice's exchange rate. It is summed per code per
 *   invoice and rounded to the cent, as reports/vn/vatInvoiceList derives
 *   it. Its GST is the same items' tax on the side's GST account. The
 *   invoice's rounding residue against what it posted there goes to its
 *   largest part, as there too, so an invoice's parts add up to its
 *   posting.
 * - Box 1 SR, SRCA-S and SRLVG; Box 2 ZR; Box 3 ES33 and ESN33; Box 4 =
 *   1 + 2 + 3.
 * - Box 5 TX, ZP and ME (the page, read by the verifier, for TX and ZP):
 *   standard-rated purchases on which GST is claimed, and zero-rated
 *   purchases, excluding GST, less credit notes received. EP, OP and NR
 *   are not in it.
 * - Box 9 ME: the value of goods imported with GST suspended.
 * - Box 17 `answer` "yes" when a posted SRLVG line falls in the period,
 *   else "no"; with yes, the SRLVG lines' net value in whole dollars
 *   (toEnter) and to the cent (exact) [S29 6.17.1].
 * - Box 6 output tax: GST-Output's movement in the period (credit − debit).
 *   Box 7 input tax: GST-Input's (debit − credit). Box 8 = 6 − 7.
 *   Entries that only settle GST are left out of both and listed in
 *   `settlements`, as get_vat_return leaves out entries that only settle
 *   VAT: an entry other than an invoice that only debits GST-Output and
 *   credits GST-Input, against each other (the offset) or against a bank or
 *   cash account (a payment to IRAS, or a refund from it).
 * - Box 13 revenue: the period's movement on income accounts (credit −
 *   debit), with closing entries left out as get_profit_and_loss leaves
 *   them. It is a preview figure (plan-120 Q9). The summary of S4 asks for
 *   the main revenue, without non-operating income such as disposals and
 *   grants; the accountant takes those out. A negative Box 13 is an issue
 *   (BOX_13_NEGATIVE): IRAS doesn't accept negative revenue.
 *
 * Whole dollars: "For all other boxes, omit the cents and report
 * whole-dollar amounts" (the page, quoted by the verifier):
 * - Boxes 6, 7 and 8 to the cent.
 * - Boxes 1 to 5, 9 and 13 in whole dollars, the cents dropped (toward zero:
 *   300.50 is 300, −100.75 is −100), each with its exact amount to the cent
 *   beside it (`exact`).
 * - Box 4 is the sum of Boxes 1 to 3 as entered, each already without its
 *   cents.
 *
 * Discounts: IRAS counts a supply at its discounted price ("at net
 * discounted price if discount is given"; Boxes 1 and 6 deduct "Discounts
 * and rebates"). Since #122 the core takes every discount, before or after
 * tax, off the lines' GST base, so the boxes are at the discounted price.
 * An invoice posted before #122 (read back from its stored rows,
 * Invoice.storedTaxBaseWay) had GST on the undiscounted amount: it is named
 * in `issues` (INVOICE_DISCOUNT_GST: document, date, party, the discount),
 * for the accountant to adjust. Redeemed points stay a way of paying in
 * Singapore until plan-120 Q10 is answered (lead's L-1, amended): GST is on
 * the full lines, so every sale redeeming points is named
 * (INVOICE_LOYALTY_GST: the points and their value as posted). The boxes
 * aren't adjusted.
 *
 * The tie: Box 6 is checked against the GST on SR and SRLVG lines, and
 * Box 7 against the GST on TX lines, as the invoices computed it. Every
 * document whose movement on the account isn't that GST is named, never
 * hidden: a journal entry posting GST-Output that isn't a settlement, or a
 * line with another template on the account. The tie's `code` stays SR on
 * GST-Output (the page's label); `codes` lists every code it counts.
 *
 * #120 SG9a: three more codes (regional/sg.ts). Their boxes are those of
 * IRAS's Guide on Recommended Digital Products/Features for ASR+ (4th ed.,
 * 30 Jan 2026, Appendix 2):
 * - SRLVG: Box 1 its value, Box 6 its GST (posted to GST-Output, so in the
 *   account's movement and in the tie with SR's), Box 17 "yes". A
 *   GST-registered local supplier charges GST "on his direct sales of LVG
 *   to customers who are not GST-registered in Singapore" (GST: Taxing
 *   imported low-value goods by way of the overseas vendor registration
 *   regime, 5th ed., 30 Jan 2026, 5.5.3). IRAS's "How do I prepare my GST
 *   return?" (11th ed., 30 Jan 2026, 6.17.1) also asks for the value in
 *   Box 17: "indicate 'Yes' and include the value of the low-value goods
 *   subject to GST in Box 17". The row's `answer` is yes or no; with yes,
 *   its toEnter is the SRLVG lines' net value in whole dollars and its
 *   exact that value to the cent (part 2; Product/UX S4-1 on the F5 page:
 *   yes whenever the period has an SRLVG line, even when the value nets to
 *   zero or below, as a period with only a credit note does).
 * - SRCA-S: Box 1 only. The supplier "must not report output tax under Box
 *   6" (S3 p.12; GST: Customer Accounting for Prescribed Goods, 10th ed.,
 *   30 Jan 2026, 6.5 and 6.6). Two warnings, never refusals, in `issues`,
 *   for a posted sale (a credit note is tested for neither: the threshold
 *   is tested on the invoice, when the supply is made, 9.3.1):
 *   SRCA_S_CUSTOMER_NOT_REGISTERED, its customer has no GST registration
 *   number (the party's Tax ID, as it stands), since a sale to "a
 *   non-GST-registered customer ... will continue to be standard-rated"
 *   (4.2); SRCA_S_NOT_OVER_THRESHOLD, its SRCA-S lines come to S$10,000 or
 *   less before GST, since customer accounting applies when the
 *   GST-exclusive value "exceeds $10,000" (3.2.1), unless the supplier
 *   applies it to that customer regardless of value under IRAS's option,
 *   with a written agreement jointly notified to the Comptroller and the
 *   yearly conditions met (9.3.3; SG_CA_REGARDLESS_OF_VALUE). An invoice
 *   that would raise both raises only SRCA_S_CUSTOMER_NOT_REGISTERED
 *   (Product/UX S4-3 on the F5 page): without a GST-registered customer the
 *   threshold doesn't arise.
 * - ME: Box 5 and Box 9 its value, nothing in Box 7: "As there is no import
 *   GST payable, there is no input tax credit to be made in Box 7" (GST:
 *   Major Exporter Scheme, 18th ed., 3 Aug 2026, Appendix B (a)).
 *
 * #120 SG9b: two purchase codes that post both output and input tax, each
 * a template of two rows, GST-Input at +9% and GST-Output at -9% (the
 * supplier is owed the net; regional/sg.ts). A line's value is its base
 * excluding GST, as for any code; its input GST is the GST-Input row's,
 * its output GST (`outputGst` on its part) the GST-Output row's, said as a
 * positive output tax. Its output side is IRAS's supply code, so the value
 * is in Box 1 as well as Box 5 [S3 App 2]:
 * - TXCA (output side SRCA-C), customer accounting on the buyer's side:
 *   Box 1 and Box 5 its value, Box 6 its output GST, Box 7 its input GST.
 *   S23 Example 1: memory cards of $10,500 give the customer "Box 1:
 *   $10,500, Box 6: $945, Box 5: $10,500, Box 7: $945" (GST: Customer
 *   Accounting for Prescribed Goods, 10th ed., 30 Jan 2026, 7.3 and 7.4).
 * - TXRC-TS (output side SRRC), reverse charge on imported services and
 *   low-value goods: Boxes 1, 5, 6 and 7 the same way, and Box 14 (GST:
 *   Reverse charge, 11.1.1).
 * - Box 14 is from the books only when the company has a TXRC-TS template
 *   (the agent adds it when the owner says the company is under reverse
 *   charge): `answer` "yes" when a posted TXRC-TS line falls in the period,
 *   with their net value in whole dollars (toEnter) and to the cent
 *   (exact), negative with only a debit note, as Box 17; else "no". IRAS:
 *   "indicate 'Yes' for this box and state the value ... The same amount
 *   should also be included in the total value of standard-rated supplies
 *   reported in Box 1" ("How do I prepare my GST return?", 11th ed., 30 Jan
 *   2026, Box 14). Without the template it isn't from the books.
 * - Boxes 6 and 7 stay the GST accounts' movements: the two rows post to
 *   them, so the tie counts the TXCA and TXRC-TS lines' output GST against
 *   GST-Output and their input GST against GST-Input.
 * - Box 13 doesn't move: the lines are purchases, not income (whether the
 *   Box 1 value counts as turnover is the accountant's, plan-120
 *   Q-SG9c-11).
 * - A debit note reverses both: its value, output and input GST, and Box
 *   14's value, negative.
 *
 * Refused:
 * - a company outside Singapore (GST_F5_NOT_SINGAPORE);
 * - a period starting before 2024-01-01 (GST_F5_PERIOD_BEFORE_2024;
 *   plan-120 Q4: the rates before 2024 were not read).
 * A Singapore company whose chart has no GST-Output or GST-Input is not
 * refused: that box is 0, with an issue naming the account
 * (GST_ACCOUNT_MISSING).
 *
 * The answer is the page's data contract (Product/UX, PRODUCTUX-sg7-sketch,
 * "The data contract"): the page computes no figure.
 * - `period`: fromDate, toDate, and `ended` (toDate is before the
 *   company's today, models/companyTimeZone).
 * - `registered`: a GST registration number is stored, once trimmed, as
 *   SG4's invoice check reads it. The boxes are computed either way: the
 *   page decides what to show.
 * - `boxes`: all 21 rows in IRAS's order, each {box, label, toEnter, exact,
 *   fromBooks, source}. Box 17 adds `answer`, "yes" or "no"; with no, its
 *   toEnter and exact are null.
 *   Boxes 10 to 12, 14 to 16 and 18 to 21 aren't from the books (toEnter
 *   and exact null, the reason in source), except Box 14 with a TXRC-TS
 *   template (SG9b), which adds `answer` as Box 17. Caller-stated answers
 *   for them are a later follow-up.
 * - `box8Direction`: payable, claimable or nil.
 * - `tie`: per account, its books, its SR and SRLVG (TX) lines' GST (and
 *   since SG9b the TXCA and TXRC-TS lines' output (input) GST), and each
 *   other document that differs, with a short label. `codes` names TXCA
 *   and TXRC-TS only where the company has the template (Product/UX S4-1).
 * - `uncodedLines`: each line with no GST code, or with a template that
 *   isn't this side's IRAS code, with its status. A posted invoice's are
 *   left out of Boxes 1 to 5. A draft dated in the period is listed too
 *   ("draft") but never counts in the boxes. Each is also an issue
 *   (LINE_WITHOUT_GST_CODE, LINE_NOT_SG_GST_CODE) with a way out: a draft
 *   can take its code; a posted invoice can't be edited, so the agent
 *   corrects it with a credit note and a new invoice, for the owner to
 *   approve.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  readAnewIssue,
  TAXABLE_AMOUNT_NO_TAX,
} from 'models/baseModels/Invoice/taxableAmountRead';
import { companyToday } from 'models/companyTimeZone';
import { calendarDateString } from 'models/posting/postingContent';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  isSingaporeCompany,
  SG_GST_INPUT_ACCOUNT,
  SG_GST_OUTPUT_ACCOUNT,
  SG_GST_PURCHASE_CODES,
  SG_GST_SALES_CODES,
  SgGstCode,
  sgGstCodeRows,
  sgGstCodesFor,
  sgGstCodeSide,
  SgGstSide,
} from 'regional/sg';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  WHOLE,
  ZERO,
} from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { sgIdentifiers } from '../sgIdentifiers';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { vatPeriod } from './taxPeriod';
import { sgTwoSidedPackCodes } from './taxTemplates';

/**
 * #120 SG9a part 2: the interim InvoiceNow line (pacioli-sg
 * invoicenow-interim-note.md, the lead's "doesn't send"), in the answer
 * when a GST registration number is stored [IRAS S15 5.5].
 */
export const GST_F5_INVOICENOW =
  "InvoiceNow: a company that registered for GST voluntarily on or after 1 April 2026 (a newly incorporated company: on or after 1 November 2025) must send its invoice data to IRAS through an InvoiceNow-Ready Solution from its registration date. Pacioli doesn't send invoice data, so tell the owner. Other GST-registered businesses join from 1 April 2028 or later, by size (IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026, 5.5).";

export const GST_F5_PREVIEW_NOTE =
  'Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return.';

/** plan-120 Q4: the first day the F5 is read for (9% from 1 Jan 2024). */
export const GST_F5_FROM = '2024-01-01';

export const GST_F5_SOURCE = {
  form: 'GST F5, IRAS "Completing GST returns (F5/F8)", updated 9 Dec 2026',
  read: 'Read on IRAS\'s "Completing GST returns (F5/F8)" page itself (the verifier, SG7 second round): the whole-dollar rule ("For all other boxes, omit the cents and report whole-dollar amounts"), Box 4\'s label, Box 5 (TX and ZP), the discount rule, and the labels of Boxes 1 to 8 and 13. The labels of Boxes 9 to 12 and 14 to 17 are from an earlier summary of the page, to confirm. The IGDS boxes: 19 ("Deferred import GST payable") and 21 ("Total value of goods imported under this scheme") as IRAS\'s e-Tax guide "GST: Import GST Deferment Scheme" (11th ed., 30 Jan 2026, Appendix D) names them; 18 and 20 weren\'t read (the page covers 18 to 21 together, for businesses approved under IGDS only), labelled as the section\'s earlier boxes, to confirm.',
  codes:
    'IRAS tax codes with effect from 1 Jan 2024 and their F5 boxes: Guide on Recommended Digital Products/Features for ASR+, 4th ed., 30 Jan 2026, Appendices 1 and 2 (plan-120 S3, SG4).',
  sg9a: 'SRLVG, SRCA-S and ME (SG9a): their boxes from the same Appendix 2; IRAS\'s e-Tax guides "GST: Taxing imported low-value goods by way of the overseas vendor registration regime" (5th ed., 30 Jan 2026), "GST: Customer Accounting for Prescribed Goods" (10th ed., 30 Jan 2026; the warnings, 3.2.1, 4.2 and 9.3.3) and "GST: Major Exporter Scheme" (18th ed., 3 Aug 2026).',
  sg9b: 'TXCA and TXRC-TS (SG9b, preview): their boxes and their output sides\' (SRCA-C and SRRC: Boxes 1 and 6, and 14 for SRRC) from the same Appendix 2; "GST: Customer Accounting for Prescribed Goods" (10th ed., 30 Jan 2026, 7.3, 7.4 and Example 1), "GST: Reverse charge" (11.1.1) and "How do I prepare my GST return?" (11th ed., 30 Jan 2026, Box 14).',
};

/**
 * The boxes' labels, IRAS's "Completing GST returns (F5/F8)": Boxes 1 to 8
 * and 13 as the page has them; 9 to 12 and 14 to 17 from a summary of it,
 * to confirm. The IGDS boxes: 19 and 21 from IRAS's IGDS e-Tax guide
 * (Appendix D); 18 and 20 not read, to confirm (see the header).
 */
export const GST_F5_LABELS: Record<number, string> = {
  1: 'Total value of standard-rated supplies',
  2: 'Total value of zero-rated supplies',
  3: 'Total value of exempt supplies',
  4: 'Total value of boxes (1) + (2) + (3)',
  5: 'Total value of taxable purchases',
  6: 'Output tax due',
  7: 'Input tax and refunds claimed',
  8: 'Net GST to be paid to or claimed from IRAS',
  9: 'Total value of goods imported under the MES/ A3PL/ other approved schemes',
  10: 'Did you claim GST you refunded to tourists?',
  11: 'Did you make any bad debt relief claims and/or refund claims for reverse charge transactions?',
  12: 'Did you make any pre-registration claims?',
  13: 'Revenue',
  14: 'Did you import services and/or Low-Value Goods subject to GST under reverse charge?',
  15: 'Did you operate an electronic marketplace to supply remote services subject to GST on behalf of third-party suppliers?',
  16: 'Are you a redeliverer or electronic marketplace operator supplying imported Low-Value Goods on behalf of third-party suppliers?',
  17: 'Did you supply imported Low-Value Goods that is subject to GST?',
  18: 'Net GST per box 8 above',
  19: 'Deferred import GST payable',
  20: 'Total tax to be paid to or claimed from IRAS',
  21: 'Total value of goods imported under this scheme',
};

/**
 * Each code's value box, as plan-120 maps S3's codes; null: not reported.
 * SG9a's: SRCA-S and SRLVG in Box 1, ME in Box 5 (and Box 9, below).
 * SG9b's: TXCA and TXRC-TS in Box 5 (and Box 1, their output side, below).
 */
export const GST_F5_CODE_BOX: Record<string, number | null> = {
  SR: 1,
  ZR: 2,
  ES33: 3,
  ESN33: 3,
  OS: null,
  SRLVG: 1,
  'SRCA-S': 1,
  TX: 5,
  ZP: 5,
  EP: null,
  OP: null,
  NR: null,
  ME: 5,
  TXCA: 5,
  'TXRC-TS': 5,
};

/**
 * The codes whose GST Box 6 (output tax) and Box 7 (input tax) tie to: on
 * sales SR and SRLVG; on purchases TX, and since SG9b TXCA and TXRC-TS
 * (their input row), whose output row ties to Box 6 too.
 */
export const GST_F5_OUTPUT_TAX_CODES: readonly string[] = ['SR', 'SRLVG'];
export const GST_F5_INPUT_TAX_CODES: readonly string[] = [
  'TX',
  'TXCA',
  'TXRC-TS',
];
/**
 * #120 SG9b: the purchase codes that post output tax too (their output
 * side, IRAS's SRCA-C and SRRC): their value is in Box 1 as well as Box 5,
 * their output GST in Box 6.
 */
export const GST_F5_TWO_SIDED_CODES: readonly string[] = ['TXCA', 'TXRC-TS'];
/**
 * #120 SG9b: Box 14, from the books when the company has the TXRC-TS
 * template: "yes" when one of these lines falls in the period.
 */
export const GST_F5_BOX_14_CODES: readonly string[] = ['TXRC-TS'];
export const GST_F5_BOX_14_TEMPLATE = 'TXRC-TS';
/** Box 9: imports with GST suspended (MES, A3PL or another approved scheme). */
export const GST_F5_BOX_9_CODES: readonly string[] = ['ME'];
/** Box 17: "yes" when one of these lines falls in the period. */
export const GST_F5_BOX_17_CODES: readonly string[] = ['SRLVG'];
/** Customer accounting applies above this GST-exclusive value [S23 3.2.1]. */
export const SRCA_S_THRESHOLD = '10000.00';
/**
 * Sweep 4b: the exception to the threshold, IRAS's option to apply
 * customer accounting regardless of value [S23 §9.3.3], in the words print
 * sweep 2 gave it (C): all four conditions, a supply over S$10,000 to that
 * customer in the preceding calendar year (a), a written agreement (b), the
 * two jointly notifying the Comptroller in writing (c), and at least 6
 * purchases in the preceding calendar year or 6 a year on average over the
 * preceding 3 (d), in short; (a) and (d) are assessed yearly. One text:
 * the F5's SRCA_S_NOT_OVER_THRESHOLD and print's sgBelowThresholdWays
 * (print/sgTaxInvoice.ts, which already imports from here) read it.
 */
export const SG_CA_REGARDLESS_OF_VALUE =
  "the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met [S23 §9.3.3]";

/** Why the books don't tell each box Pacioli doesn't fill (its row's source). */
const NOT_FROM_BOOKS_WHY: [number[], string][] = [
  [
    [10],
    'Tourist refunds (the Tourist Refund Scheme): the books don’t record them.',
  ],
  [
    [11],
    'Bad debt relief and reverse-charge refund claims: no code for them is made.',
  ],
  [
    [12],
    'Pre-registration claims (the first GST return only): the books don’t mark them.',
  ],
  [
    [14],
    'Reverse charge on imported services and low-value goods: no reverse-charge code is set up (TXRC-TS; the agent adds it with create_tax_template when the owner says the company is under reverse charge).',
  ],
  [
    [15, 16],
    'Electronic marketplaces and redeliverers: no code for them is made.',
  ],
  [
    [18, 19, 20, 21],
    'The Import GST Deferment Scheme (IGDS): no code for it is made.',
  ],
];
const NOT_FROM_BOOKS: Record<number, string> = Object.fromEntries(
  NOT_FROM_BOOKS_WHY.flatMap(([ids, why]) => ids.map((box) => [box, why]))
);

const money = (u: Units) => formatUnits(roundHalfAwayFromZero(u, 2), 2);
/**
 * IRAS: "omit the cents and report whole-dollar amounts". The amount to the
 * cent, its cents dropped (toward zero), not rounded.
 */
const dropCents = (u: Units) => (roundHalfAwayFromZero(u, 2) / WHOLE) * WHOLE;
const whole = (u: Units) => formatUnits(u, 0);
const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
// Money.toString() is the exact decimal at pesa's inner precision.
const fromMoney = (m: Money | undefined | null) =>
  m ? parseUnits(m.toString()) ?? ZERO : ZERO;

export const gstF5Input = s.object({
  period: s.optional(
    s.string({
      max: 7,
      description:
        'A month "YYYY-MM" or a calendar quarter "YYYY-Qn" (e.g. 2026-04 or 2026-Q2). Or give fromDate and toDate instead, for GST quarters that follow the financial year end (with a 31 March year end: April to June, July to September, October to December and January to March). From 2024-01.',
    })
  ),
  fromDate: s.optional(
    s.date('The period’s first day, with toDate, instead of period.')
  ),
  toDate: s.optional(
    s.date('The period’s last day (inclusive), with fromDate.')
  ),
});
export type GstF5Args = InferShape<typeof gstF5Input.shape>;

function refuse(reason: string, message: string, field: string) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason,
    preview: GST_F5_PREVIEW_NOTE,
  });
}

/** The period: exactly one of `period` or `fromDate` and `toDate`. */
export function periodOf(args: GstF5Args): {
  fromDate: string;
  toDate: string;
  field: string;
} {
  const dates = args.fromDate !== undefined || args.toDate !== undefined;
  if (args.period !== undefined && dates)
    throw fieldError(
      'period',
      'give either period or fromDate and toDate, not both'
    );
  if (args.period !== undefined) {
    const p = vatPeriod(args.period);
    return { fromDate: p.fromDate, toDate: p.toDate, field: 'period' };
  }
  if (!dates)
    throw fieldError(
      'period',
      'give a month "YYYY-MM" or a quarter "YYYY-Qn", or fromDate and toDate'
    );
  if (args.fromDate === undefined)
    throw fieldError('fromDate', 'give the period’s first day with toDate');
  if (args.toDate === undefined)
    throw fieldError('toDate', 'give the period’s last day with fromDate');
  if (args.fromDate > args.toDate)
    throw fieldError(
      'toDate',
      `${args.toDate} is before fromDate ${args.fromDate}`
    );
  return { fromDate: args.fromDate, toDate: args.toDate, field: 'fromDate' };
}

export interface Part {
  key: string;
  code: string | null;
  base: Units;
  gst: Units;
  /**
   * #120 SG9b, purchases only: what its lines' templates post to
   * GST-Output, as output tax (credit − debit): a TXCA or TXRC-TS line's
   * output row. Absent on sales.
   */
  outputGst?: Units;
}

/** Whether a line's invoice is posted (in the boxes) or a draft (never). */
export type GstF5LineStatus = 'draft' | 'posted';

export interface InvoiceRecord {
  name: string;
  date: string;
  party?: string | null;
  exchangeRate?: number | null;
}

export interface LineIssue {
  code: 'LINE_WITHOUT_GST_CODE' | 'LINE_NOT_SG_GST_CODE';
  schemaName: string;
  name: string;
  date: string;
  party: string | null;
  line: number;
  item: string | null;
  tax: string | null;
  amount: string;
  status: GstF5LineStatus;
  /**
   * #120 sweep-3a2 (the verifier's S3-3): true on a purchase line on an own
   * TXCA or TXRC-TS of another shape, a template with the code's name but
   * not its rows, so the page says so; absent otherwise.
   */
  namedAsCode?: true;
  message: string;
}

export interface InvoiceParts {
  schemaName: string;
  name: string;
  date: string;
  party: string | null;
  isReturn: boolean;
  parts: Part[];
  /**
   * The discount the GST wasn't computed after, in company currency (a
   * credit note's negative): an invoice-level discount, or with the
   * discount after tax every discount. Null when there is none.
   */
  discount: { amount: Units; afterTax: boolean } | null;
  /** Issue 133: its base is read from its tax; it was shown lower before. */
  readAnew: Awaited<ReturnType<typeof readAnewIssue>>;
  /**
   * A sale that redeems loyalty points: how many, and their value as the
   * invoice posted it (null when that can't be read). Null otherwise.
   */
  loyalty: { points: number; value: Units | null } | null;
}

export interface ScannedLine {
  /** 1-based. */
  line: number;
  item: string | null;
  template: string;
  /**
   * The template is one of this side's IRAS codes: for TXCA and TXRC-TS,
   * only in the pack's shape (`packTwoSided`).
   */
  own: boolean;
  base: Units;
  gst: Units;
}

/**
 * Each line of an invoice, in company currency: the base its GST was
 * computed on (excluding GST, a line discount before tax taken off) and
 * that GST on `account`. `packTwoSided`: the two-sided codes whose template
 * has the pack's shape (sgTwoSidedPackCodes, read once per F5 or listing);
 * a line on another template so named is uncoded, as before SG9b (#120
 * sweep-3a2, the SG9b verifier's S3-2).
 */
export async function scanLines(
  invoice: Invoice,
  side: SgGstSide,
  account: string,
  rate: number,
  packTwoSided: ReadonlySet<string>
): Promise<ScannedLine[]> {
  const fyo = invoice.fyo;
  const taxItems = await invoice.getTaxItems();
  const out: ScannedLine[] = [];
  let next = 0;
  for (const [i, item] of ((invoice.items ?? []) as Doc[]).entries()) {
    const template = (item.tax as string | undefined) || '';
    let base = fyo.pesa(0);
    let gst = fyo.pesa(0);
    if (template) {
      const count = (
        ((await invoice.getTax(template)).details as Doc[] | undefined) ?? []
      ).length;
      for (let d = 0; d < count; d++) {
        const taxItem = taxItems[next++];
        if (d === 0) base = taxItem.fullAmount;
        if (taxItem.details.account === account)
          gst = gst.add(taxItem.taxAmount);
      }
    } else {
      // #122: less its share of the invoice's discounts, as a taxed line's.
      base = invoice.lineTaxBase(
        item as Parameters<Invoice['lineTaxBase']>[0],
        invoice.taxBaseState.lines[i]
      );
    }
    out.push({
      line: i + 1,
      item: (item.item as string | undefined) ?? null,
      template,
      own:
        Boolean(template) &&
        sgGstCodeSide(template) === side &&
        (!GST_F5_TWO_SIDED_CODES.includes(template) ||
          packTwoSided.has(template)),
      base: fromMoney(inBooks(base, rate)),
      gst: fromMoney(inBooks(gst, rate)),
    });
  }
  return out;
}

/**
 * #120 SG9a part 2 (the approval page, display only): a Singapore sale's
 * SRCA-S lines' value excluding GST, in SGD (at the invoice's exchange
 * rate), when it comes to S$10,000 or less: SRCA_S_NOT_OVER_THRESHOLD's
 * test [S23 3.2.1, 9.3.3], read on the draft an approval is about. Null for
 * no SRCA-S line, a value over S$10,000, a credit note, another country or
 * a company whose currency isn't SGD. describeApproval carries it beside
 * the document; it is neither hashed nor signed.
 */
export async function customerAccountingNotOverThreshold(
  doc: Doc
): Promise<{ value: string } | null> {
  const fyo = doc.fyo;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  if (!isSingaporeCompany(fyo)) return null;
  if (companyCurrency(fyo) !== 'SGD') return null;
  const invoice = doc as Invoice;
  if (invoice.isReturn || invoice.returnAgainst) return null;
  const rate = Number(invoice.exchangeRate ?? 0) || 1;
  // A sale: the two-sided codes are purchase codes, never its own.
  const noTwoSided = new Set<string>();
  const lines = (
    await scanLines(invoice, 'sales', SG_GST_OUTPUT_ACCOUNT, rate, noTwoSided)
  ).filter((l) => l.template === 'SRCA-S');
  if (!lines.length) return null;
  const value = roundHalfAwayFromZero(
    lines.reduce((a, l) => a + l.base, ZERO),
    2
  );
  return value <= u(SRCA_S_THRESHOLD) ? { value: money(value) } : null;
}

/**
 * A line without this side's IRAS code, in words with a way out: a draft
 * can take its code; a posted invoice can't be edited, so a credit note
 * and a new invoice correct it.
 */
function lineIssue(
  side: SgGstSide,
  schemaName: string,
  record: InvoiceRecord,
  line: ScannedLine,
  status: GstF5LineStatus
): LineIssue {
  const sales = side === 'sales';
  const amount = money(line.base);
  const doc = sales ? 'sale' : 'purchase';
  const where = `${
    status === 'draft' ? `Draft ${doc}` : sales ? 'Sale' : 'Purchase'
  } ${record.name}, line ${line.line} (${amount})`;
  // #120 sweep-3a2: a purchase line on an own TXCA or TXRC-TS, whose name
  // is in the list but whose rows aren't the pack's.
  const twoSidedName = !sales && GST_F5_TWO_SIDED_CODES.includes(line.template);
  const what = !line.template
    ? 'has no GST code'
    : twoSidedName
    ? `is on the tax template "${line.template}", which isn't the IRAS code ${
        line.template
      }: its rows aren't the pack's: ${sgGstCodeRows(line.template as SgGstCode)
        .map((r) => `${r.account} at ${r.rate}%`)
        .join(', then ')}, with no payment account`
    : `is on the tax template "${
        line.template
      }", which isn't one of the IRAS codes for ${
        sales ? 'sales' : 'purchases'
      } (${sgGstCodesFor(side).join(', ')})`;
  const itsCode = line.template
    ? 'its IRAS code (the accountant says which)'
    : `its code (${
        sales
          ? 'for example OS for a sale outside the scope of GST'
          : 'for example NR for a purchase from a supplier not registered for GST'
      })`;
  const wayOut =
    status === 'draft'
      ? `A draft isn't in the return until it is posted: give the line ${itsCode} before posting it.`
      : `${
          sales
            ? 'It is left out of Boxes 1 to 4 (Box 13 still counts it as revenue)'
            : 'It is left out of Box 5'
        }. A posted invoice can't be edited: the agent can correct it with a credit note and a new invoice that gives the line ${itsCode}, for the owner to approve.`;
  return {
    code: line.template ? 'LINE_NOT_SG_GST_CODE' : 'LINE_WITHOUT_GST_CODE',
    schemaName,
    name: record.name,
    date: record.date,
    party: record.party ?? null,
    line: line.line,
    item: line.item,
    tax: line.template || null,
    amount,
    status,
    ...(twoSidedName ? { namedAsCode: true as const } : {}),
    message: `${where} ${what}. ${wayOut}`,
  };
}

/**
 * Issue 120: the most that rounding alone can put between what `invoice`
 * posted and its lines' GST bases plus GST. With a discount after tax, each
 * line's share of it is rounded on its own (taxBase.ts) and the GST inside it
 * once (Invoice.getCarvedTotalDiscount): at most 0.545 (0.5 × 1.09) of the
 * currency's smallest unit a line and one more for the GST, so in whole units
 * never more than one a line (a cent; a yen).
 *
 * A credit note that completes its invoice takes what is left of both
 * figures (#167), so it carries the rounding of the invoice and of each note
 * before it: their lines count too. Not when one of those is itself further
 * apart than its own rounding (a note after tax posted before #158): the
 * completing note then carries that, which isn't rounding either.
 *
 * Further apart, the document's discount isn't the one its bases leave out.
 */
export async function sgRoundingLimit(invoice: Invoice): Promise<Units> {
  const decimals = invoice.minorUnitDecimals ?? 2;
  const unit = WHOLE / 10n ** BigInt(decimals);
  const own = unit * BigInt(invoice.items?.length ?? 0);
  const completion = await invoice.completionContext();
  if (!completion) return own;
  let limit = own;
  // Each stood before this one, so this ends.
  for (const before of [completion.original, ...completion.earlier]) {
    const its = await sgRoundingLimit(before);
    if (!sgIsRounding(await discountGap(before), its)) return own;
    limit += its;
  }
  return limit;
}

/** A document's lines' GST bases less what it posted excluding GST. */
async function discountGap(invoice: Invoice): Promise<Units> {
  const bases = invoice.basesOf(await invoice.loadTaxBase());
  const posted = invoice.netTotal!.sub(invoice.getCarvedTotalDiscount());
  const units = (m: Money) => parseUnits(m.toString()) ?? ZERO;
  return bases.reduce((a, b) => a + units(b), ZERO) - units(posted);
}

/** Whether `difference` is within `limit` (sgRoundingLimit), either way. */
export const sgIsRounding = (difference: Units, limit: Units) =>
  abs(difference) <= limit;

/**
 * Verifier S2-1, and issue 120 (Q4 sweep): an invoice read with the
 * discounting it posted with, or a draft with the discounting it will post
 * with. The tax invoice, the F5, the listings and InvoiceNow share this
 * one reading. Its discount getters return 0 while
 * AccountingSettings.enableDiscounting is off, and the owner may have
 * switched it since. Reading every posted invoice with discounting on was
 * wrong twice over: a till sale takes a line discount whatever the setting
 * (till/tillWrites.ts), and a draft discounted while it was on posts with
 * none once it is off. Both post at full price while their lines still
 * carry the discount, so they read 10% lower than they posted.
 *
 * It is the model's reading (Invoice.loadPostedDiscounting), the one the
 * posting and the receipt (sgReceipt.ts) read, taken on a view:
 * - A posted invoice, cancelled or not, is read by the discounting it
 *   stored when it was submitted, or that was read from its ledger when
 *   the company was opened (Invoice.postedDiscounting, task pd1 of issue
 *   167). Where that doesn't tell, by its own stored totals
 *   (Invoice.postedWithDiscountingFromTotals): on where they say its
 *   discount posted, off where they say it didn't; then on. One that
 *   carries no discount reads the same either way, so it is read on
 *   without working any of that out (carriesDiscount).
 * - A draft is read as it will post: a saved till sale by its saved
 *   totals, a return as its invoice posted, any other by the setting.
 * The view takes the reading and every tax base worked out on it, so the
 * invoice itself, the cached document and the setting are unchanged.
 */
export async function asPosted(invoice: Invoice): Promise<Invoice> {
  const view = Object.create(invoice) as Invoice;
  await view.loadPostedDiscounting();
  return view;
}

/**
 * A posted invoice's parts by code: the base its GST was computed on and
 * that GST on `account`, in company currency, rounded to the cent, the
 * residue against what it posted on `account` on its largest part.
 */
async function invoiceParts(
  fyo: Fyo,
  schemaName: string,
  record: InvoiceRecord,
  side: SgGstSide,
  account: string,
  issues: LineIssue[],
  packTwoSided: ReadonlySet<string>
): Promise<InvoiceParts> {
  const invoice = await asPosted(
    (await fyo.doc.getDoc(schemaName, record.name)) as Invoice
  );
  const rate = record.exchangeRate || 1;
  const parts = new Map<string, Part>();
  const lines = await scanLines(invoice, side, account, rate, packTwoSided);
  // #120 SG9b: on a purchase, what each line's template posts to
  // GST-Output (a TXCA or TXRC-TS line's output row, its tax negative).
  const outLines =
    side === 'purchase'
      ? await scanLines(
          invoice,
          side,
          SG_GST_OUTPUT_ACCOUNT,
          rate,
          packTwoSided
        )
      : null;
  for (const [n, line] of lines.entries()) {
    if (!line.own)
      issues.push(lineIssue(side, schemaName, record, line, 'posted'));
    const key = line.own
      ? line.template
      : line.template
      ? `other:${line.template}`
      : 'none';
    const part: Part = parts.get(key) ?? {
      key,
      code: line.own ? line.template : null,
      base: ZERO,
      gst: ZERO,
      ...(outLines ? { outputGst: ZERO } : {}),
    };
    part.base += line.base;
    part.gst += line.gst;
    if (outLines) part.outputGst = (part.outputGst ?? ZERO) - outLines[n].gst;
    parts.set(key, part);
  }

  // What the invoice posted on `on` (sales: credit − debit; purchases:
  // debit − credit; `credit` true: credit − debit whatever the side).
  const postedOn = async (on: string, credit: boolean) => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceType: schemaName,
        referenceName: record.name,
        account: on,
        reverted: false,
      },
    })) as { debit: unknown; credit: unknown }[];
    let sum = ZERO;
    for (const r of rows)
      sum += credit ? u(r.credit) - u(r.debit) : u(r.debit) - u(r.credit);
    return sum;
  };
  const posted = await postedOn(account, side === 'sales');

  const list: Part[] = [...parts.values()].map((p) => ({
    ...p,
    base: roundHalfAwayFromZero(p.base, 2),
    gst: roundHalfAwayFromZero(p.gst, 2),
    ...(p.outputGst === undefined
      ? {}
      : { outputGst: roundHalfAwayFromZero(p.outputGst, 2) }),
  }));
  const residue = list.reduce((a, p) => a - p.gst, posted);
  if (residue !== ZERO && list.length) {
    const largest = list.reduce((best, p) =>
      abs(p.gst) > abs(best.gst) ? p : best
    );
    largest.gst += residue;
  }
  // SG9b: the same for the output GST a purchase posted on GST-Output.
  if (outLines && list.length) {
    const out = (p: Part) => p.outputGst ?? ZERO;
    const postedOut = await postedOn(SG_GST_OUTPUT_ACCOUNT, true);
    const left = list.reduce((a, p) => a - out(p), postedOut);
    if (left !== ZERO) {
      const largest = list.reduce((best, p) =>
        abs(out(p)) > abs(out(best)) ? p : best
      );
      largest.outputGst = out(largest) + left;
    }
  }

  // The core takes a line discount before tax off the line's base (in
  // fullAmount above). Since #122 it takes every discount and redeemed
  // points off too: only an invoice posted before that (its stored rows
  // say so, Invoice.storedTaxBaseWay) has GST on more than the discounted
  // price, and is named as an issue.
  const taxBase = await invoice.loadTaxBase();
  const oldWay = taxBase.way === 'old';
  const pointsPaid = taxBase.lines.every((l) => l.loyaltyExTax.isZero());
  const afterTax = Boolean(invoice.discountAfterTax);
  const outside = !oldWay
    ? fyo.pesa(0)
    : afterTax
    ? invoice.getTotalDiscount()
    : invoice.getInvoiceDiscountAmount();
  const off = abs(roundHalfAwayFromZero(fromMoney(inBooks(outside, rate)), 2));
  return {
    schemaName,
    name: record.name,
    date: record.date,
    party: record.party ?? null,
    isReturn: Boolean(invoice.isReturn),
    parts: list,
    discount:
      off === ZERO ? null : { amount: invoice.isReturn ? -off : off, afterTax },
    readAnew: await readAnewIssue(invoice),
    // Points that took nothing off the lines' bases (posted before #122,
    // or a Singapore sale since: they stay payment until plan-120 Q10)
    // still have GST on them, and are named (INVOICE_LOYALTY_GST).
    loyalty: pointsPaid ? await loyaltyOf(fyo, schemaName, invoice) : null,
  };
}

/**
 * A sale that redeems loyalty points (redeemLoyaltyPoints on, points
 * above 0): the points, and their value as posted, the invoice's debit on
 * its loyalty expense account (the one it stored, else its program's).
 * The core charges GST on the full lines (SalesInvoice.getPosting).
 */
async function loyaltyOf(
  fyo: Fyo,
  schemaName: string,
  invoice: Invoice
): Promise<InvoiceParts['loyalty']> {
  const points = Number(invoice.loyaltyPoints ?? 0);
  if (
    schemaName !== ModelNameEnum.SalesInvoice ||
    !invoice.redeemLoyaltyPoints ||
    !(points > 0)
  )
    return null;
  const program = invoice.loyaltyProgram;
  const account =
    invoice.loyaltyExpenseAccount ||
    (program
      ? ((await fyo.getValue(
          ModelNameEnum.LoyaltyProgram,
          program,
          'expenseAccount'
        )) as string | undefined)
      : undefined);
  if (!account) return { points, value: null };
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: invoice.name as string,
      account,
      reverted: false,
    },
  })) as { debit: unknown; credit: unknown }[];
  if (!rows.length) return { points, value: null };
  const value = rows.reduce((a, r) => a + u(r.debit) - u(r.credit), ZERO);
  return { points, value: roundHalfAwayFromZero(value, 2) };
}

/**
 * A draft's lines without this side's IRAS code, listed with status
 * "draft". A draft never counts in the boxes.
 */
async function draftLines(
  fyo: Fyo,
  schemaName: string,
  record: InvoiceRecord,
  side: SgGstSide,
  account: string,
  issues: LineIssue[],
  packTwoSided: ReadonlySet<string>
): Promise<void> {
  const invoice = (await fyo.doc.getDoc(schemaName, record.name)) as Invoice;
  const rate = record.exchangeRate || 1;
  for (const line of await scanLines(
    invoice,
    side,
    account,
    rate,
    packTwoSided
  ))
    if (!line.own)
      issues.push(lineIssue(side, schemaName, record, line, 'draft'));
}

const byDateThenName = (
  a: { date: string; name: string },
  b: { date: string; name: string }
) =>
  a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1;

/** The side's invoices dated in the period, by `filters`. */
async function recordsOf(
  fyo: Fyo,
  schemaName: string,
  filters: Record<string, boolean>,
  fromDate: string,
  toDate: string
): Promise<InvoiceRecord[]> {
  return (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'party', 'exchangeRate'],
      filters,
    })) as {
      name: string;
      date: unknown;
      party?: string | null;
      exchangeRate?: number | null;
    }[]
  )
    .map((r) => ({ ...r, date: calendarDateString(r.date) ?? '' }))
    .filter((r) => r.date >= fromDate && r.date <= toDate)
    .sort(byDateThenName);
}

/**
 * The side's posted invoices (submitted, not cancelled) in the period, by
 * part. Drafts dated in the period are read only for their lines without
 * a code: they never count in the boxes. `packTwoSided` as scanLines'.
 */
export async function invoicesOf(
  fyo: Fyo,
  side: SgGstSide,
  fromDate: string,
  toDate: string,
  issues: LineIssue[],
  packTwoSided: ReadonlySet<string>
): Promise<InvoiceParts[]> {
  const schemaName =
    side === 'sales'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;
  const account =
    side === 'sales' ? SG_GST_OUTPUT_ACCOUNT : SG_GST_INPUT_ACCOUNT;
  const out: InvoiceParts[] = [];
  const posted = { submitted: true, cancelled: false };
  for (const r of await recordsOf(fyo, schemaName, posted, fromDate, toDate))
    out.push(
      await invoiceParts(
        fyo,
        schemaName,
        r,
        side,
        account,
        issues,
        packTwoSided
      )
    );
  const drafts = { submitted: false, cancelled: false };
  for (const r of await recordsOf(fyo, schemaName, drafts, fromDate, toDate))
    await draftLines(fyo, schemaName, r, side, account, issues, packTwoSided);
  return out;
}

/**
 * #120 InvoiceNow 3b-2 (3b plan §5.4): one posted invoice's parts by code,
 * exactly as the F5 counts it. A thin wrapper over invoiceParts, unchanged:
 * the side and its GST account from the schema, the record's fields as
 * recordsOf reads them, and the pack's two-sided codes as gstF5ReturnOf
 * reads them. An InvoiceNow file takes its breakdown from here, so it
 * tallies with the F5 by construction (IRAS S15 §12.1). `lineIssues`: the
 * document's lines without this side's IRAS code, as the F5 lists them.
 * Refused (VALIDATION_ERROR): another schema, a missing document, a draft
 * or a cancelled one (the F5 counts none of them).
 */
export async function postedPartsOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<InvoiceParts & { lineIssues: LineIssue[] }> {
  const side: SgGstSide | null =
    schemaName === ModelNameEnum.SalesInvoice
      ? 'sales'
      : schemaName === ModelNameEnum.PurchaseInvoice
      ? 'purchase'
      : null;
  if (!side)
    throw fieldError(
      'schemaName',
      `${schemaName} has no GST F5 parts: give SalesInvoice or PurchaseInvoice.`
    );
  const row = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'party',
        'exchangeRate',
        'submitted',
        'cancelled',
      ],
      filters: { name },
    })) as {
      name: string;
      date: unknown;
      party?: string | null;
      exchangeRate?: number | null;
      submitted?: unknown;
      cancelled?: unknown;
    }[]
  )[0];
  if (!row || !row.submitted || row.cancelled)
    throw fieldError(
      'name',
      `${schemaName} ${name} ${
        !row ? 'does not exist' : row.cancelled ? 'is cancelled' : 'is a draft'
      }: the GST F5 counts only posted, not-cancelled invoices.`
    );
  const lineIssues: LineIssue[] = [];
  const parts = await invoiceParts(
    fyo,
    schemaName,
    {
      name: row.name,
      date: calendarDateString(row.date) ?? '',
      party: row.party,
      exchangeRate: row.exchangeRate,
    },
    side,
    side === 'sales' ? SG_GST_OUTPUT_ACCOUNT : SG_GST_INPUT_ACCOUNT,
    lineIssues,
    await sgTwoSidedPackCodes(fyo)
  );
  return { ...parts, lineIssues };
}

interface LedgerRow {
  account: string;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

const docKey = (r: { referenceType: string; referenceName: string }) =>
  `${r.referenceType}\u0000${r.referenceName}`;

/** The period's live ledger rows on `accounts`. */
async function periodRows(
  fyo: Fyo,
  accounts: string[],
  fromDate: string,
  toDate: string
): Promise<LedgerRow[]> {
  if (!accounts.length) return [];
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: [
        'account',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
        'date',
      ],
      filters: { account: ['in', accounts], reverted: false } as never,
    })) as unknown as LedgerRow[]
  ).filter((r) => {
    const d = calendarDateString(r.date) ?? '';
    return d >= fromDate && d <= toDate;
  });
}

interface Settlement {
  schemaName: string;
  name: string;
  date: string;
  kind: 'payment' | 'refund' | 'offset';
  amount: string;
  gstOutputDebited: string;
  gstInputCredited: string;
}

/**
 * The entries among `rows` that only settle GST, as get_vat_return finds
 * those that only settle VAT: an entry other than an invoice whose
 * GST-Output movement is a debit and GST-Input movement a credit (one may
 * be nil), with every other row of it on a bank or cash account. Against
 * each other alone it is the offset; with the bank or cash paying out, a
 * payment to IRAS; receiving, a refund from IRAS.
 */
async function findSettlements(
  fyo: Fyo,
  rows: LedgerRow[]
): Promise<{ settlements: Settlement[]; settled: Set<string> }> {
  const isInvoice = (t: string) =>
    t === ModelNameEnum.SalesInvoice || t === ModelNameEnum.PurchaseInvoice;
  const byDoc = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    if (isInvoice(r.referenceType)) continue;
    const key = docKey(r);
    byDoc.set(key, [...(byDoc.get(key) ?? []), r]);
  }
  const settlements: Settlement[] = [];
  const settled = new Set<string>();
  if (!byDoc.size) return { settlements, settled };
  const moneyAccounts = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  for (const [key, docRows] of byDoc) {
    let outNet = ZERO; // credit − debit on GST-Output
    let inNet = ZERO; // debit − credit on GST-Input
    for (const r of docRows) {
      if (r.account === SG_GST_OUTPUT_ACCOUNT)
        outNet += u(r.credit) - u(r.debit);
      else inNet += u(r.debit) - u(r.credit);
    }
    if (outNet > ZERO || inNet > ZERO) continue;
    if (outNet === ZERO && inNet === ZERO) continue;
    const [schemaName, name] = key.split('\u0000');
    const all = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        referenceType: schemaName,
        referenceName: name,
        reverted: false,
      },
    })) as unknown as LedgerRow[];
    let bank = ZERO; // debit − credit on bank and cash
    let only = true;
    for (const r of all) {
      if (
        r.account === SG_GST_OUTPUT_ACCOUNT ||
        r.account === SG_GST_INPUT_ACCOUNT
      )
        continue;
      if (!moneyAccounts.has(r.account)) only = false;
      bank += u(r.debit) - u(r.credit);
    }
    if (!only) continue;
    const kind = bank < ZERO ? 'payment' : bank > ZERO ? 'refund' : 'offset';
    settled.add(key);
    settlements.push({
      schemaName,
      name,
      date: calendarDateString(docRows[0].date) ?? '',
      kind,
      amount: money(kind === 'offset' ? -outNet : abs(bank)),
      gstOutputDebited: money(-outNet),
      gstInputCredited: money(-inNet),
    });
  }
  settlements.sort((a, b) =>
    a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1
  );
  return { settlements, settled };
}

/** A document on a GST account other than its SR and SRLVG (TX) lines' GST. */
interface TieDifference {
  schemaName: string;
  name: string;
  date: string;
  /** Its movement on the account less its SR and SRLVG (TX) lines' GST. */
  amount: string;
  /** A short name: the number, with the entry's remark or party. */
  label: string;
}

/**
 * A short name for an entry, for the page: its number, with a journal
 * entry's remark (its first line) or the party, when there is one.
 */
async function entryLabel(
  fyo: Fyo,
  schemaName: string,
  name: string,
  party: string | null | undefined
): Promise<string> {
  const has = (field: string) =>
    !!fyo.schemaMap[schemaName]?.fields.some((f) => f.fieldname === field);
  let extra = party ?? '';
  for (const field of ['userRemark', 'party'])
    if (!extra && has(field))
      extra = String((await fyo.getValue(schemaName, name, field)) ?? '');
  extra = extra.split('\n')[0].trim();
  if (extra.length > 80) extra = `${extra.slice(0, 79)}…`;
  return extra ? `${name} (${extra})` : name;
}

/**
 * One GST account's movement against its codes' GST (SR and SRLVG on
 * GST-Output, TX on GST-Input; since SG9b the TXCA and TXRC-TS lines'
 * output GST on GST-Output and their input GST on GST-Input), by document:
 * `gstOf` gives each invoice's. `code` is the page's label, `codes` every
 * code counted.
 */
async function tie(
  fyo: Fyo,
  account: string,
  box: 6 | 7,
  rows: LedgerRow[],
  sign: 1n | -1n,
  invoices: InvoiceParts[],
  code: 'SR' | 'TX',
  codes: readonly string[],
  gstOf: (inv: InvoiceParts) => Units
) {
  const declared = new Map<string, Units>();
  const known = new Map<string, InvoiceParts>();
  let fromLines = ZERO;
  for (const inv of invoices) {
    const gst = gstOf(inv);
    fromLines += gst;
    const key = docKey({
      referenceType: inv.schemaName,
      referenceName: inv.name,
    });
    declared.set(key, gst);
    known.set(key, inv);
  }
  const byDoc = new Map<string, Units>();
  const dates = new Map<string, string>();
  let books = ZERO;
  for (const r of rows) {
    const m = sign * (u(r.debit) - u(r.credit));
    books += m;
    const key = docKey(r);
    byDoc.set(key, (byDoc.get(key) ?? ZERO) + m);
    if (!dates.has(key)) dates.set(key, calendarDateString(r.date) ?? '');
  }
  for (const key of declared.keys()) if (!byDoc.has(key)) byDoc.set(key, ZERO);
  const differences: TieDifference[] = [];
  for (const [key, m] of byDoc) {
    const d = declared.get(key) ?? ZERO;
    if (m === d) continue;
    const [schemaName, name] = key.split('\u0000');
    const inv = known.get(key);
    differences.push({
      schemaName,
      name,
      date: dates.get(key) || inv?.date || '',
      amount: money(m - d),
      label: await entryLabel(fyo, schemaName, name, inv?.party),
    });
  }
  differences.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : `${a.schemaName} ${a.name}` < `${b.schemaName} ${b.name}`
      ? -1
      : 1
  );
  return {
    account,
    box,
    code,
    codes: [...codes],
    books: money(books),
    fromLines: money(fromLines),
    difference: money(books - fromLines),
    differences,
  };
}

/**
 * The boxes an invoice's undiscounted lines are in: each code's box, Box 9
 * for ME, and Box 6 (7) for SR and SRLVG (TX), whose GST was computed
 * before the discount. With them the boxes made from them: Box 4 (1 + 2 +
 * 3) and Box 8 (6 − 7), which move too (the SG7 verifier's S4-5). SG9b:
 * TXCA and TXRC-TS also Boxes 1 and 6, TXRC-TS Box 14.
 */
function discountBoxes(inv: InvoiceParts): number[] {
  const boxes = new Set<number>();
  for (const p of inv.parts) {
    const box = p.code ? GST_F5_CODE_BOX[p.code] : null;
    if (!p.code || !box) continue;
    boxes.add(box);
    if (GST_F5_BOX_9_CODES.includes(p.code)) boxes.add(9);
    if (GST_F5_OUTPUT_TAX_CODES.includes(p.code)) boxes.add(6);
    if (GST_F5_INPUT_TAX_CODES.includes(p.code)) boxes.add(7);
    if (GST_F5_TWO_SIDED_CODES.includes(p.code)) {
      boxes.add(1);
      boxes.add(6);
    }
    if (GST_F5_BOX_14_CODES.includes(p.code)) boxes.add(14);
  }
  if (boxes.has(1) || boxes.has(2) || boxes.has(3)) boxes.add(4);
  if (boxes.has(6) || boxes.has(7)) boxes.add(8);
  return [...boxes].sort((a, b) => a - b);
}

/** [1, 6] → "Boxes 1 and 6"; [5] → "Box 5". */
function boxWords(boxes: number[]): string {
  if (boxes.length === 1) return `Box ${boxes[0]}`;
  return `Boxes ${boxes.slice(0, -1).join(', ')} and ${
    boxes[boxes.length - 1]
  }`;
}

/** One of the 21 rows, in IRAS's order. */
export interface GstF5Box {
  box: number;
  label: string;
  /**
   * The figure to type: whole dollars (1–5, 9, 13) or cents (6–8); "yes" or
   * "no" (17); null when not from the books.
   */
  toEnter: string | null;
  /** The books' amount to the cent; null when not from the books. */
  exact: string | null;
  fromBooks: boolean;
  /** Where the figure comes from, or why the books don't tell it. */
  source: string;
  [more: string]: unknown;
}

/** Box 8's direction: payable to IRAS (above 0), claimable (below) or nil. */
export type GstF5Box8Direction = 'payable' | 'claimable' | 'nil';

/**
 * The F5 for `args`. `opts.today` stands in for the company's today
 * (tests); the tool reads the company's own.
 */
export async function gstF5ReturnOf(
  ctx: ToolContext,
  args: GstF5Args,
  opts: { today?: string } = {}
) {
  const { fyo } = ctx;
  if (!isSingaporeCompany(fyo)) {
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    throw refuse(
      'GST_F5_NOT_SINGAPORE',
      `The GST F5 return is Singapore's, and this company isn't set up as a Singapore company${
        country && country !== 'Singapore' ? ` (its country is ${country})` : ''
      }, so Pacioli doesn't prepare one for it. Nothing was read. Open a Singapore company's books to see its GST F5.`,
      'period'
    );
  }
  const p = periodOf(args);
  if (p.fromDate < GST_F5_FROM)
    throw refuse(
      'GST_F5_PERIOD_BEFORE_2024',
      `The period starts on ${p.fromDate}, before 1 January 2024, when GST went to 9%. Pacioli has read IRAS's rules only from 2024, so it doesn't prepare an F5 for an earlier period. Choose a period from 2024-01 on, or ask the accountant for periods before 2024.`,
      p.field
    );
  const { fromDate, toDate } = p;
  const today = opts.today ?? (await companyToday(fyo));
  const currency = (fyo.singles.SystemSettings?.currency as string) || '';
  // As SG4's invoice check reads it: a number is stored, once trimmed.
  const registered = Boolean((await sgIdentifiers(fyo))?.gstRegistrationNumber);

  // #120 sweep-3a2: TXCA and TXRC-TS count only in the pack's shape (read
  // once): the lines, Box 14's gate and the tie's list.
  const packTwoSided = await sgTwoSidedPackCodes(fyo);
  const lineIssues: LineIssue[] = [];
  const sales = await invoicesOf(
    fyo,
    'sales',
    fromDate,
    toDate,
    lineIssues,
    packTwoSided
  );
  const purchases = await invoicesOf(
    fyo,
    'purchase',
    fromDate,
    toDate,
    lineIssues,
    packTwoSided
  );
  lineIssues.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.schemaName !== b.schemaName
      ? a.schemaName < b.schemaName
        ? -1
        : 1
      : a.name !== b.name
      ? a.name < b.name
        ? -1
        : 1
      : a.line - b.line
  );

  const byCode = (invoices: InvoiceParts[], codes: readonly string[]) =>
    codes.map((code) => {
      let base = ZERO;
      let gst = ZERO;
      let outputGst = ZERO;
      let count = 0;
      for (const inv of invoices)
        for (const part of inv.parts)
          if (part.code === code) {
            base += part.base;
            gst += part.gst;
            outputGst += part.outputGst ?? ZERO;
            count += 1;
          }
      return {
        code,
        box: GST_F5_CODE_BOX[code],
        invoices: count,
        base,
        gst,
        outputGst,
      };
    });
  const salesCodes = byCode(sales, SG_GST_SALES_CODES);
  const purchaseCodes = byCode(purchases, SG_GST_PURCHASE_CODES);
  const baseOf = (
    list: { code: string; base: Units }[],
    codes: readonly string[]
  ) =>
    list
      .filter((c) => codes.includes(c.code))
      .reduce((a, c) => a + c.base, ZERO);
  /** The codes whose value is in `box`. */
  const inBox = (box: number) =>
    Object.keys(GST_F5_CODE_BOX).filter((c) => GST_F5_CODE_BOX[c] === box);

  // SG9b: Box 1 takes the TXCA and TXRC-TS purchases' value too (their
  // output side, SRCA-C and SRRC).
  const e1 =
    baseOf(salesCodes, inBox(1)) +
    baseOf(purchaseCodes, GST_F5_TWO_SIDED_CODES);
  const e2 = baseOf(salesCodes, inBox(2));
  const e3 = baseOf(salesCodes, inBox(3));
  const e5 = baseOf(purchaseCodes, inBox(5));
  const e9 = baseOf(purchaseCodes, GST_F5_BOX_9_CODES);
  const v1 = dropCents(e1);
  const v2 = dropCents(e2);
  const v3 = dropCents(e3);
  const v4 = v1 + v2 + v3;
  const v5 = dropCents(e5);
  const v9 = dropCents(e9);
  // Box 17: any posted line on SRLVG in the period, a credit note's too;
  // with yes, their net value (negative with only a credit note).
  const box17 = salesCodes.some(
    (c) => GST_F5_BOX_17_CODES.includes(c.code) && c.invoices > 0
  )
    ? 'yes'
    : 'no';
  const e17 = baseOf(salesCodes, GST_F5_BOX_17_CODES);
  // SG9b: Box 14 from the books only with a TXRC-TS template (sweep-3a2:
  // in the pack's shape); then as Box 17, any posted TXRC-TS line in the
  // period, a debit note's too.
  const box14FromBooks = packTwoSided.has(GST_F5_BOX_14_TEMPLATE);
  const box14 = purchaseCodes.some(
    (c) => GST_F5_BOX_14_CODES.includes(c.code) && c.invoices > 0
  )
    ? 'yes'
    : 'no';
  const e14 = baseOf(purchaseCodes, GST_F5_BOX_14_CODES);

  // Boxes 6 and 7: the GST accounts, entries that only settle GST apart.
  const gstRows = await periodRows(
    fyo,
    [SG_GST_OUTPUT_ACCOUNT, SG_GST_INPUT_ACCOUNT],
    fromDate,
    toDate
  );
  const { settlements, settled } = await findSettlements(fyo, gstRows);
  const kept = gstRows.filter((r) => !settled.has(docKey(r)));
  // SG9b (Product/UX S4-1 A): the tie names a two-sided code only when the
  // company has its template, as Box 14 is read (TXRC-TS is added on
  // request; a company made before SG9b has no TXCA until the agent adds
  // it), so the list is the same in every period. Their lines count either
  // way: without the template no line carries the code. Sweep-3a2: the
  // template in the pack's shape, as a line's code is read.
  const twoSidedHere = GST_F5_TWO_SIDED_CODES.filter((c) =>
    packTwoSided.has(c)
  );
  const gstOn = (inv: InvoiceParts, codes: readonly string[]) =>
    inv.parts
      .filter((p) => p.code !== null && codes.includes(p.code))
      .reduce((a, p) => a + p.gst, ZERO);
  // SG9b: the TXCA and TXRC-TS purchases' output GST ties to Box 6.
  const outputOn = (inv: InvoiceParts) =>
    inv.parts
      .filter((p) => p.code !== null && GST_F5_TWO_SIDED_CODES.includes(p.code))
      .reduce((a, p) => a + (p.outputGst ?? ZERO), ZERO);
  const outputTie = await tie(
    fyo,
    SG_GST_OUTPUT_ACCOUNT,
    6,
    kept.filter((r) => r.account === SG_GST_OUTPUT_ACCOUNT),
    -1n,
    [...sales, ...purchases],
    'SR',
    [...GST_F5_OUTPUT_TAX_CODES, ...twoSidedHere],
    (inv) =>
      inv.schemaName === ModelNameEnum.SalesInvoice
        ? gstOn(inv, GST_F5_OUTPUT_TAX_CODES)
        : outputOn(inv)
  );
  const inputTie = await tie(
    fyo,
    SG_GST_INPUT_ACCOUNT,
    7,
    kept.filter((r) => r.account === SG_GST_INPUT_ACCOUNT),
    1n,
    purchases,
    'TX',
    ['TX', ...twoSidedHere],
    (inv) => gstOn(inv, GST_F5_INPUT_TAX_CODES)
  );
  const v6 = u(outputTie.books);
  const v7 = u(inputTie.books);
  const v8 = v6 - v7;

  // Box 13: the income accounts' movement, closing entries left out.
  const income = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { rootType: 'Income', isGroup: false } as never,
    })) as { name: string }[]
  ).map((a) => a.name);
  const closing = await closingEntryNamesForStatements(fyo);
  let e13 = ZERO;
  const closingLeftOut = new Set<string>();
  for (const r of await periodRows(fyo, income, fromDate, toDate)) {
    if (r.referenceType === 'JournalEntry' && closing.has(r.referenceName)) {
      closingLeftOut.add(r.referenceName);
      continue;
    }
    e13 += u(r.credit) - u(r.debit);
  }
  const v13 = dropCents(e13);

  const dollars = (
    box: number,
    entered: Units,
    exact: Units,
    source: string,
    more: Record<string, unknown> = {}
  ): GstF5Box => ({
    box,
    label: GST_F5_LABELS[box],
    toEnter: whole(entered),
    exact: money(exact),
    fromBooks: true,
    source,
    ...more,
  });
  const cents = (box: number, value: Units, source: string): GstF5Box => ({
    box,
    label: GST_F5_LABELS[box],
    toEnter: money(value),
    exact: money(value),
    fromBooks: true,
    source,
  });
  const filled: Record<number, GstF5Box> = {
    1: dollars(
      1,
      v1,
      e1,
      'SR, SRCA-S and SRLVG lines, and TXCA and TXRC-TS purchases (their output side, SRCA-C and SRRC): the base excluding GST'
    ),
    2: dollars(2, v2, e2, 'ZR lines'),
    3: dollars(3, v3, e3, 'ES33 and ESN33 lines'),
    4: dollars(4, v4, e1 + e2 + e3, 'Boxes 1 + 2 + 3 as entered'),
    5: dollars(
      5,
      v5,
      e5,
      'TX, ZP, ME, TXCA and TXRC-TS lines: the base excluding GST'
    ),
    6: cents(
      6,
      v6,
      `${SG_GST_OUTPUT_ACCOUNT}: the period's movement, credit − debit, settlements left out`
    ),
    7: cents(
      7,
      v7,
      `${SG_GST_INPUT_ACCOUNT}: the period's movement, debit − credit, settlements left out`
    ),
    8: cents(8, v8, 'Box 6 − Box 7'),
    9: dollars(
      9,
      v9,
      e9,
      'ME lines: the value of goods imported with GST suspended (the Major Exporter Scheme or another approved scheme), excluding GST'
    ),
    13: dollars(
      13,
      v13,
      e13,
      'Income accounts: the period’s movement, credit − debit, closing entries left out',
      {
        preview: true,
        caveat:
          'Every income account, as the books have it. IRAS asks for the main revenue, without non-operating income such as gains on disposals and grants: the accountant takes those out.',
        closingEntriesLeftOut: [...closingLeftOut].sort(),
      }
    ),
    17: {
      box: 17,
      label: GST_F5_LABELS[17],
      answer: box17,
      toEnter: box17 === 'yes' ? whole(dropCents(e17)) : null,
      exact: box17 === 'yes' ? money(e17) : null,
      fromBooks: true,
      source:
        'SRLVG lines: answer "yes" when a posted SRLVG line falls in the period, else "no"; with yes, their value excluding GST, credit notes negative',
    },
  };
  // SG9b: only with the TXRC-TS template; else not from the books.
  if (box14FromBooks)
    filled[14] = {
      box: 14,
      label: GST_F5_LABELS[14],
      answer: box14,
      toEnter: box14 === 'yes' ? whole(dropCents(e14)) : null,
      exact: box14 === 'yes' ? money(e14) : null,
      fromBooks: true,
      source:
        'TXRC-TS lines (reverse charge; their output side is SRRC): answer "yes" when a posted TXRC-TS line falls in the period, else "no"; with yes, their value excluding GST, debit notes negative. The same value is in Boxes 1 and 5.',
    };
  const boxes: GstF5Box[] = Array.from({ length: 21 }, (_, i) => {
    const box = i + 1;
    return (
      filled[box] ?? {
        box,
        label: GST_F5_LABELS[box],
        toEnter: null,
        exact: null,
        fromBooks: false,
        source: NOT_FROM_BOOKS[box],
      }
    );
  });
  const box8Direction: GstF5Box8Direction =
    v8 > ZERO ? 'payable' : v8 < ZERO ? 'claimable' : 'nil';

  const issues: Record<string, unknown>[] = lineIssues.map((x) => ({ ...x }));
  for (const [account, box, what] of [
    [SG_GST_OUTPUT_ACCOUNT, 6, 'output tax, the GST on sales'],
    [SG_GST_INPUT_ACCOUNT, 7, 'input tax, the GST on purchases'],
  ] as const) {
    if (await fyo.db.exists(ModelNameEnum.Account, account)) continue;
    issues.push({
      code: 'GST_ACCOUNT_MISSING',
      account,
      box,
      message: `This company's chart has no ${account} account, where Pacioli reads Box ${box} (${what}) from, so Box ${box} is 0. Singapore's chart has it. If the company posts that GST to another account, ask the accountant for Box ${box}.`,
    });
  }
  for (const inv of [...sales, ...purchases]) {
    if (!inv.discount) continue;
    const sale = inv.schemaName === ModelNameEnum.SalesInvoice;
    const affected = discountBoxes(inv);
    const amount = money(inv.discount.amount);
    const noTax = inv.readAnew?.code === TAXABLE_AMOUNT_NO_TAX;
    issues.push({
      code: 'INVOICE_DISCOUNT_GST',
      schemaName: inv.schemaName,
      name: inv.name,
      date: inv.date,
      party: inv.party,
      discount: amount,
      afterTax: inv.discount.afterTax,
      // Issue 133: Frappe Books posted no GST on it.
      ...(noTax ? { noTax } : {}),
      boxes: affected,
      message: `${sale ? 'Sale' : 'Purchase'} ${inv.name} (${inv.date}${
        inv.party ? `, ${inv.party}` : ''
      }) has ${
        inv.discount.afterTax
          ? `a discount of ${amount}, given after tax`
          : `an invoice-level discount of ${amount}`
      }. IRAS counts a supply at its discounted price, but ${
        noTax
          ? 'no GST was posted here, and its lines are at the undiscounted amount'
          : 'the GST here was computed before the discount'
      }${
        affected.length
          ? `, so ${boxWords(affected)} ${
              affected.length > 1 ? 'include' : 'includes'
            } the undiscounted amount. The accountant should adjust ${
              affected.length > 1 ? 'them' : 'it'
            }`
          : `${
              noTax
                ? '. None'
                : ', so its lines would be at the undiscounted amount; none'
            } of them is in Boxes 1 to 7, so no box changes`
      }. Pacioli doesn't adjust the boxes.`,
    });
  }
  for (const inv of [...sales, ...purchases]) {
    if (!inv.readAnew) continue;
    issues.push({
      code: inv.readAnew.code,
      schemaName: inv.schemaName,
      name: inv.name,
      date: inv.date,
      party: inv.party,
      boxes: discountBoxes(inv),
      message: `${inv.name}: ${inv.readAnew.note}`,
    });
  }
  for (const inv of sales) {
    if (!inv.loyalty) continue;
    const affected = discountBoxes(inv);
    const value = inv.loyalty.value === null ? null : money(inv.loyalty.value);
    issues.push({
      code: 'INVOICE_LOYALTY_GST',
      schemaName: inv.schemaName,
      name: inv.name,
      date: inv.date,
      party: inv.party,
      points: inv.loyalty.points,
      value,
      boxes: affected,
      message: `Sale ${inv.name} (${inv.date}${
        inv.party ? `, ${inv.party}` : ''
      }) redeems ${inv.loyalty.points} loyalty points${
        value === null ? '' : ` (worth ${value})`
      }. GST here was charged on the full lines. If the business's own points, redeemed on its own supplies, count as a discount, IRAS would want GST on the price after the points; Pacioli hasn't confirmed that reading. ${
        affected.length
          ? `The accountant confirms it, and adjusts ${boxWords(
              affected
            )} if so`
          : 'None of its lines is in Boxes 1 to 6, so no box would change'
      }. Pacioli doesn't adjust the boxes.`,
    });
  }
  // #120 SG9a: customer accounting's two warnings, never refusals [S23].
  // A credit note is tested for neither (the header).
  const threshold = u(SRCA_S_THRESHOLD);
  for (const inv of sales) {
    if (inv.isReturn) continue;
    const parts = inv.parts.filter((p) => p.code === 'SRCA-S');
    if (!parts.length) continue;
    const party = inv.party ?? '';
    const taxId = party
      ? String(
          (await fyo.getValue(ModelNameEnum.Party, party, 'taxId')) ?? ''
        ).trim()
      : '';
    const about = {
      schemaName: inv.schemaName,
      name: inv.name,
      date: inv.date,
      party: inv.party,
    };
    // Product/UX S4-3 on the F5 page: both would apply: only this one.
    if (!taxId) {
      issues.push({
        code: 'SRCA_S_CUSTOMER_NOT_REGISTERED',
        ...about,
        message: `${inv.name} is coded SRCA-S (customer accounting), but its customer ${party} has no GST registration number. IRAS applies customer accounting only to a GST-registered customer; a sale to anyone else is standard-rated (SR). Check the customer's number or the code. A missing number can be added with set_party_gst_registration_number.`,
      });
      continue;
    }
    const value = parts.reduce((a, p) => a + p.base, ZERO);
    if (value <= threshold)
      issues.push({
        code: 'SRCA_S_NOT_OVER_THRESHOLD',
        ...about,
        value: money(value),
        message: `${inv.name}'s customer-accounting lines come to ${money(
          value
        )} before GST, which is S$10,000 or less. IRAS applies customer accounting above S$10,000, unless ${SG_CA_REGARDLESS_OF_VALUE}. Check the code with the owner or their accountant.`,
      });
  }
  const differences = [...outputTie.differences, ...inputTie.differences];
  if (u(outputTie.difference) !== ZERO || u(inputTie.difference) !== ZERO)
    issues.push({
      code: 'GST_LEDGER_DIFFERS',
      entries: differences.map((e) => ({
        schemaName: e.schemaName,
        name: e.name,
      })),
      message: `The GST accounts don't match the invoices' GST: ${SG_GST_OUTPUT_ACCOUNT} moved ${
        outputTie.books
      } against the SR and SRLVG lines' and the TXCA and TXRC-TS lines' output GST, ${
        outputTie.fromLines
      }, ${SG_GST_INPUT_ACCOUNT} ${
        inputTie.books
      } against the TX, TXCA and TXRC-TS lines' ${
        inputTie.fromLines
      }. Boxes 6 and 7 are the accounts' movements, so they include ${differences
        .map((e) => `${e.schemaName} ${e.name} (${e.amount})`)
        .join(
          ', '
        )}. Entries that only pay, refund or offset GST are already left out (settlements). If one of these isn't GST of this period, the accountant takes it out of Box 6 or 7.`,
    });
  if (v13 < ZERO)
    issues.push({
      code: 'BOX_13_NEGATIVE',
      value: whole(v13),
      exact: money(e13),
      message: `Box 13 (revenue) is ${whole(
        v13
      )} for this period: the income accounts went down more than up, for example because credit notes exceed sales. IRAS doesn't accept a negative revenue figure, so the accountant must look at it and say what to enter.`,
    });

  const codeRows = (list: typeof salesCodes) =>
    list.map((c) => ({
      code: c.code,
      box: c.box,
      invoices: c.invoices,
      base: money(c.base),
      gst: money(c.gst),
      // SG9b: a two-sided code's output GST (its value is in Box 1 too).
      ...(GST_F5_TWO_SIDED_CODES.includes(c.code)
        ? { outputGst: money(c.outputGst), boxes: [1, 5] }
        : {}),
    }));

  return {
    preview: GST_F5_PREVIEW_NOTE,
    form: 'GST F5',
    source: GST_F5_SOURCE,
    period: { fromDate, toDate, ended: toDate < today },
    currency,
    registered,
    boxes,
    box8Direction,
    byCode: {
      sales: codeRows(salesCodes),
      purchases: codeRows(purchaseCodes),
    },
    settlements,
    tie: [outputTie, inputTie],
    uncodedLines: lineIssues.map((x) => ({
      schemaName: x.schemaName,
      name: x.name,
      date: x.date,
      party: x.party,
      line: x.line,
      item: x.item,
      tax: x.tax,
      amount: x.amount,
      status: x.status,
      ...(x.namedAsCode ? { namedAsCode: true } : {}),
    })),
    issues,
    // #120 SG9a part 2: for the agent to tell the owner, with a GST number.
    ...(registered ? { invoiceNow: GST_F5_INVOICENOW } : {}),
    note: GST_F5_PREVIEW_NOTE,
  };
}

export const getGstF5ReturnTool: ReadTool = {
  name: 'get_gst_f5_return',
  kind: 'read',
  description:
    'Singapore (#120 SG7, preview): the GST F5 return for a month ("YYYY-MM"), a calendar quarter ("YYYY-Qn") or fromDate..toDate (GST quarters that follow the financial year end), read-only, in the company’s currency, from submitted, not-cancelled sales and purchase invoices posted in the period (credit notes negative) by each line’s IRAS code, and the ledger. Every figure a page shows is in the answer. `period`: {fromDate, toDate, ended} (ended: toDate is before the company’s today). `registered`: a GST registration number is set (the boxes are computed either way). `boxes`: all 21 rows in IRAS’s order, each {box, label, toEnter, exact, fromBooks, source}. From the books: 1 SR + SRCA-S + SRLVG + TXCA + TXRC-TS (the last two are purchases: their output side, IRAS’s SRCA-C and SRRC), 2 ZR, 3 ES33 + ESN33, 4 = 1 + 2 + 3, 5 TX + ZP + ME + TXCA + TXRC-TS (each a line’s base excluding GST), 6 GST-Output’s movement (credit − debit), 7 GST-Input’s (debit − credit) (a TXCA or TXRC-TS line posts its output GST to GST-Output and the same input GST to GST-Input, so it is in both), 8 = 6 − 7, 9 ME (imports with GST suspended under the Major Exporter Scheme or another approved scheme), 13 the income accounts’ movement, closing entries left out (preview; its row adds caveat and closingEntriesLeftOut), 17 `answer` "yes" when a posted SRLVG line falls in the period (a credit note’s too, so the value may be 0 or negative), else "no"; with yes, toEnter is the SRLVG lines’ net value in whole dollars and exact to the cent (IRAS: "indicate ‘Yes’ and include the value"), with no both null; 14 (#120 SG9b, preview), only when the company has the TXRC-TS template in the pack’s shape, GST-Input at +9% then GST-Output at −9% (reverse charge, which setup never makes): `answer` "yes" when a posted TXRC-TS line falls in the period (a debit note’s too), else "no"; with yes, toEnter and exact the TXRC-TS lines’ net value as Box 17’s (IRAS: the same value is also in Box 1; it is in Box 5 too); without the template, not from the books. `toEnter` is the figure to type: Boxes 1 to 5, 9, 13, 14 and 17 in whole dollars, the cents dropped (IRAS: "omit the cents"; 300.50 is 300), Box 4 the sum of 1 to 3 as entered; 6 to 8 to the cent. `exact` is the books’ amount to the cent. Boxes 10 to 12, 14 (without a TXRC-TS template), 15, 16 and 18 to 21: fromBooks false, toEnter and exact null, `source` saying why (caller-stated answers are a later follow-up). `box8Direction`: payable (Box 8 above 0), claimable (below) or nil. `settlements`: entries that only settle GST (GST-Output debited and GST-Input credited, against each other or a bank or cash account: the offset, a payment to IRAS, a refund from it), left out of Boxes 6 and 7 (document, date, kind, amount). `byCode`: each code’s base and GST, OS, EP, OP and NR (not reported) included; TXCA and TXRC-TS add outputGst (their output row’s GST) and boxes [1, 5]. `tie`: per account, GST-Output (Box 6) against the SR and SRLVG lines’ GST and the TXCA and TXRC-TS lines’ output GST, and GST-Input (Box 7) against the TX, TXCA and TXRC-TS lines’ GST (`codes` names TXCA and TXRC-TS only when the company has the template in the pack’s shape, so the list is the same in every period), {account, box, code (SR or TX), codes (the codes compared), books, fromLines, difference, differences: [{schemaName, name, date, amount, label}]}, each other document that differs named (e.g. a journal entry crediting GST-Output; label: its number with its remark or party). `uncodedLines`: each line with no GST code or another template (an own TXCA or TXRC-TS of another shape too, with namedAsCode true), {schemaName, name, date, party, line, item, tax, amount, status, namedAsCode?}: "posted" (left out of Boxes 1 to 5) or "draft" (a draft dated in the period; drafts never count in the boxes). `issues`: LINE_WITHOUT_GST_CODE and LINE_NOT_SG_GST_CODE (each uncoded line, with its status and a way out: a draft takes its code; a posted invoice can’t be edited, so the agent corrects it with a credit note and a new invoice, for the owner to approve), TAXABLE_AMOUNT_READ (an invoice from Frappe Books whose taxable amount is read from the tax it posted; v0.4.19 and later showed it lower until this was put right, so a filed return can differ: the accountant decides), TAXABLE_AMOUNT_NO_TAX (an invoice or bill from Frappe Books with its option Apply Discount After Tax ticked, on which no GST was posted, though its lines have a rate; its taxable amount is shown in full, and the message says what to ask the accountant and whether it was shown lower before), INVOICE_DISCOUNT_GST (an invoice with an invoice-level discount, or a discount after tax: IRAS counts a supply at its discounted price, but the GST was computed before the discount, so its boxes include the undiscounted amount; document, date, party, discount, boxes; the boxes aren’t adjusted), INVOICE_LOYALTY_GST (a sale that redeems loyalty points, GST charged on the full lines: if the business’s own points count as a discount, IRAS would want GST on the price after them, a reading not confirmed; document, date, party, points, value as posted, boxes; for the accountant to confirm, the boxes aren’t adjusted), SRCA_S_CUSTOMER_NOT_REGISTERED (a posted sale on SRCA-S, customer accounting, whose customer has no GST registration number, the party’s Tax ID: IRAS applies customer accounting only to a GST-registered customer, so such a sale is standard-rated; a warning, never a refusal; document, date, party), SRCA_S_NOT_OVER_THRESHOLD (a posted sale whose SRCA-S lines come to S$10,000 or less before GST: IRAS applies customer accounting above S$10,000, unless ' +
    SG_CA_REGARDLESS_OF_VALUE +
    '; document, date, party, value; a credit note is tested for neither; an invoice that would raise both raises only SRCA_S_CUSTOMER_NOT_REGISTERED), GST_LEDGER_DIFFERS, BOX_13_NEGATIVE (IRAS doesn’t accept negative revenue) and GST_ACCOUNT_MISSING (a chart without GST-Output or GST-Input: that box is 0). Labels and rules from IRAS’s "Completing GST returns (F5/F8)" page; the labels of Boxes 9 to 12 and 14 to 17 from a summary of it, those of 19 and 21 from IRAS’s IGDS e-Tax guide, and those of 18 and 20 the IGDS section’s earlier labels, to confirm. `invoiceNow` (only with a GST registration number): the InvoiceNow rule to tell the owner (Pacioli doesn’t send invoice data). `note`: "Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return." Refused (BUSINESS_RULE_VIOLATION, details.reason): a company outside Singapore (GST_F5_NOT_SINGAPORE); a period starting before 2024-01-01 (GST_F5_PERIOD_BEFORE_2024). Give period, or fromDate and toDate, not both (VALIDATION_ERROR).',
  input: gstF5Input,
  run: (ctx, args: GstF5Args) => gstF5ReturnOf(ctx, args),
};
