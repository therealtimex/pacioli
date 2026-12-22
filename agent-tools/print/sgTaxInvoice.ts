/**
 * #120 SG6: what a Singapore tax invoice prints, and what one still lacks.
 *
 * A print is a Singapore tax invoice (the SG6 contract) when the company is
 * Singapore's, it has a GST registration number (SG5), and the document is
 * a SalesInvoice: an invoice, or a credit note (`returnAgainst`). Any state
 * counts; a draft keeps its DRAFT watermark. Only such a print's model
 * carries `sgTaxInvoice`; every other print's model is unchanged.
 *
 * IRAS (Record Keeping Guide 5.1.1, 5.1.4, 5.5.2): a tax invoice shows the
 * words "tax invoice", the business's GST registration number, each line's
 * quantity and amount excluding GST, any discount, the total excluding GST,
 * the GST rate and amount, the total including GST, and a breakdown of
 * exempt, zero-rated or other supplies. A simplified tax invoice (a total of
 * S$1,000 or less including GST, never for zero-rated or exempt supplies)
 * shows the lines and the total including GST with "Price payable includes
 * GST". A credit note also gives the original invoice's number and date.
 *
 * The figures are the document's stored values, placed so the paper adds
 * up (models/baseModels/Invoice/Invoice.ts: netTotal is the lines' amounts,
 * grandTotal = netTotal + the tax rows − every discount). Issue 120: its
 * discounts are read with the discounting it posted with, or a draft's
 * with the discounting it will post with (sgGstF5.ts `asPosted`, the F5's
 * one reading), so a discount it never posted isn't shown:
 * - **A line's amount excluding GST** is its stored amount less its own
 *   discount before tax, as the invoice took it off the line's GST base
 *   (`getDiscountAmount`, the figure `getTaxItems` and the grand total use).
 *   With the discount after tax, the line's full amount: GST was on it.
 * - **The kinds** (standard-rated, zero-rated, exempt, out of scope, no
 *   code) are sums of those amounts, shown only when kinds mix; with a
 *   discount before GST, less its share (`kindsOf`, below).
 * - **A discount before GST** is the invoice-level discount
 *   (`getInvoiceDiscountAmount`): the lines less it are the total excluding
 *   GST.
 * - **GST** is the stored tax rows. One row per rate the lines' own
 *   templates charge, its base the amounts of the lines at that rate. With
 *   one rate (Singapore's codes have only SR's 9%) the row is the stored tax
 *   total. With several, each rate's GST as the invoice computed it,
 *   rounded, the residue against the stored total on the largest.
 * - **The total including GST** is the total excluding GST plus GST, which
 *   is the stored grandTotal. With the discount after tax, the discount
 *   comes after it, and then the amount payable, grandTotal.
 *
 * #122: GST is on the discounted price. An invoice-level discount is
 * spread over the lines, and each rate's GST row has as its base its lines'
 * GST bases (Invoice.lineTaxBase), less their shares. A discount after tax
 * carries its own GST, so it is shown before GST at what it posted, less
 * that GST (getCarvedTotalDiscount): the total including GST is then the
 * amount payable. Points redeemed stay a way of paying in Singapore until
 * plan-120 Q10 is answered (lead's L-1, amended): GST is on the full lines,
 * and their row, after the total including GST, is their value as posted.
 *
 * Issue 120 (Product/UX's option A): when kinds mix and there is a discount
 * before GST, each kind is the sum of its lines' GST bases, so less its share
 * of that discount. It is then what IRAS asks for, "A breakdown of exempt,
 * zero-rated or other supplies, stating separately the gross total amount
 * payable in respect of each type of supply" [S2 §7.1.4(k)], in Pacioli's
 * reading: IRAS doesn't say how a discount on the whole invoice is split
 * between types, so it stays a preview until an accountant answers. The
 * standard-rated kind is then the base on its GST row, the F5's Box 1 and
 * InvoiceNow's TaxableAmount. `totalBeforeDiscount`, the lines' sum, is the
 * row above the discount.
 *
 * A document saved before #122 (Invoice.taxBaseWay 'old': an invoice-level
 * discount before tax saved before SG4b, or a discount after tax) had its
 * GST worked out before its discount. Its rows still add up as above, with
 * the GST on the undiscounted base and a discount after tax after the total
 * including GST, and `SG_TAX_INVOICE_GST_BEFORE_DISCOUNT` says so (as SG7's
 * INVOICE_DISCOUNT_GST does).
 *
 * The SGD figures of a foreign-currency invoice (the company's currency
 * SGD): a posted invoice's as posted (its GST account's ledger amount, and
 * `baseGrandTotal`); a draft's (or a cancelled one's) converted as the
 * posting converts them (`foreignBaseAmounts`: each row rounded on its own
 * at the stored rate). Excluding GST is including less GST, so the three
 * add up.
 *
 * #120 SG9a (part 2; Product/UX's answers on SG9a): every sales code is
 * marked. SRLVG is standard-rated wherever SR is (its kind, its subtotal,
 * the GST row, the simplified check). SRCA-S, the supplier's side of
 * customer accounting, has a kind of its own, `customerAccounting`: such an
 * invoice (any SRCA-S line) shows the customer's GST registration number
 * (print sweep 2: as signed at posting; see `customerGstRegistrationNumber`),
 * has no "Total including GST" row (on the
 * SGD block either), ends with the amount payable, and states the GST the
 * customer accounts for: the SRCA-S lines' GST base (less their share of
 * any discount, as an SR line's GST row base is) at the GST rate on the
 * invoice's date (sweep 2: `sgGstRateOn`, 7%, 8% or 9%), to the cent, in
 * SGD on a foreign-currency invoice [S23 6.2]. A credit note shows the
 * number and no total including GST, and (print sweep 1) IRAS's own
 * statement for a credit given, of the GST on the credit [S23 §9.5.2,
 * §9.5.3(a)], at the rate on its original invoice's date, never the
 * invoice's sentence (Q-SG9c-16). Sweep 2: a document whose rate date is
 * before 1 Jan 2019, when customer accounting began, states nothing
 * (`SG_CUSTOMER_ACCOUNTING_BEFORE_2019`), and the paper states nothing
 * when the GST rounds to 0.00. A credit note that brings its original's
 * SRCA-S value to S$10,000 or less, but not to 0.00 (the whole sale
 * credited), warns the agent
 * (`SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD`, S23 §9.5.3), by
 * `sgCustomerAccountingBelowThreshold`, the rule the InvoiceNow
 * preparation's note shares (#120 ca-threshold). The
 * simplified paper refuses it: it isn't standard-rated.
 *
 * Print sweep 1: a GST-registered Singapore company's Receipt (a Payment
 * received) carries the company's GST registration number
 * (`withSgPaymentReceipt`), by the same check as the tax invoice.
 *
 * The lacks are never drawn: print_document returns them as `warnings`,
 * and the page words them itself. SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED,
 * and since sweep 2 SG_CUSTOMER_ACCOUNTING_BEFORE_2019 and
 * SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD, are the agent's only:
 * the page has no words for them (it leaves out a code it doesn't know).
 */
import { toBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { parseSnapshotGstNumber } from 'models/baseModels/Invoice/invoiceNow';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  isSingaporeCompany,
  SG_GST_RATE,
  SG_GST_SALES_CODES,
  SgSalesCode,
} from 'regional/sg';
import { roundHalfAwayFromZero } from 'utils/currency';
import { parseUnits, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { companyCurrency } from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { sgIdentifiers } from '../sgIdentifiers';
import {
  asPosted,
  SG_CA_REGARDLESS_OF_VALUE,
  sgIsRounding,
  sgRoundingLimit,
  SRCA_S_THRESHOLD,
} from '../tools/sgGstF5';
import { formatAmount } from './numberFormat';
import type { PrintModel } from './printModel';

export type SgTaxInvoiceLackCode =
  | 'SG_TAX_INVOICE_NO_COMPANY_ADDRESS'
  | 'SG_TAX_INVOICE_NO_PARTY_ADDRESS'
  | 'SG_TAX_INVOICE_UNCODED_LINES'
  | 'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'
  | 'SG_CREDIT_NOTE_NO_REASON'
  | 'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'
  | 'SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED'
  | 'SG_CUSTOMER_ACCOUNTING_BEFORE_2019'
  | 'SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD';

export interface SgTaxInvoiceLack {
  code: SgTaxInvoiceLackCode;
  /** English, for the agent: what is missing, why, and the way out (names the tool). */
  text: string;
  /** SG_TAX_INVOICE_UNCODED_LINES: the lines' numbers, 1-based, in order; [] otherwise. */
  lines: number[];
  /** NO_PARTY_ADDRESS and NO_PARTY_GST_NUMBER: the party's name; null otherwise. */
  party: string | null;
  /** SG_TAX_INVOICE_UNCODED_LINES: whether the document is a draft (the way out differs); false otherwise. */
  draft: boolean;
  /**
   * NO_COMPANY_ADDRESS / NO_PARTY_ADDRESS: true when the document is posted
   * and keeps the addresses it was posted with (#50's snapshot, printModel's
   * printedAddress), so adding the address now won't change this print;
   * false otherwise (a draft, or an invoice posted before #50, which prints
   * the current address). Always false for other codes.
   *
   * NO_PARTY_GST_NUMBER (print sweep 2) is always false too: it arises only
   * where the print reads the customer's number as it is now (a draft, or a
   * document posted with none recorded), so adding one reaches this print.
   * A posted document with one recorded prints that and lacks nothing.
   */
  fixed: boolean;
  /**
   * Sweep 5 (L26): NO_PARTY_GST_NUMBER only, always present on it: true
   * when the owner's page Confirm older invoices’ UEN lists this posted
   * document (`onConfirmPage`), so the owner can confirm the number from
   * the original document there; false otherwise (a draft, a document the
   * page doesn't list, a cancelled one or a till sale, or when the page's
   * read fails). The text names the page exactly when it is true. Absent
   * on the other codes.
   */
  confirmPage?: boolean;
}

/**
 * A line's kind of supply, by its code; `none`: no Singapore supply code.
 * #120 SG9a: `customerAccounting`, SRCA-S.
 */
export type SgSupplyKind =
  | 'standard'
  | 'zero'
  | 'exempt'
  | 'outOfScope'
  | 'customerAccounting'
  | 'none';

/** The kinds in the order the paper lists them. */
export const SG_SUPPLY_KINDS: readonly SgSupplyKind[] = [
  'standard',
  'zero',
  'exempt',
  'outOfScope',
  'customerAccounting',
  'none',
];

/** #120 SG9a: SRLVG is standard-rated wherever SR is. */
const KIND_OF: Record<SgSalesCode, SgSupplyKind> = {
  SR: 'standard',
  ZR: 'zero',
  ES33: 'exempt',
  ESN33: 'exempt',
  OS: 'outOfScope',
  SRLVG: 'standard',
  'SRCA-S': 'customerAccounting',
};

/** A template's Singapore sales code, or null (none, or another template). */
const salesCodeOf = (template: string): SgSalesCode | null =>
  (SG_GST_SALES_CODES as readonly string[]).includes(template)
    ? (template as SgSalesCode)
    : null;

export interface SgTaxInvoiceLine {
  /** 1-based, as `lines` in the print model. */
  line: number;
  /** The line's Singapore supply code; null when it has none. */
  code: SgSalesCode | null;
  /** The line's template when it isn't one of the sales codes; else null. */
  otherTemplate: string | null;
  kind: SgSupplyKind;
  /** The rate its own template stores, in percent; null without a template. */
  rate: number | null;
  /** Its amount excluding GST: the stored amount less its discount before tax. */
  amount: string;
  /** That discount before tax, as the invoice took it; null when none. */
  discount: string | null;
  /**
   * Print sweep 2 (B, rd2 follow-up): when that discount is given as an
   * amount, the amount off each unit (InvoiceItem.itemDiscountAmount, per
   * unit since rd2, #133), signed as `discount`; the paper says "per unit"
   * after it. Null otherwise: a percentage discount, or none. rd2's test,
   * as printModel's line `discount`: the line sets its discount amount, and
   * it isn't zero.
   */
  discountPerUnit: string | null;
}

export interface SgTaxInvoice {
  /** The company's GST registration number, as stored (SG5). */
  gstRegistrationNumber: string;
  /**
   * #120 SG9a (Product/UX S3-2): the customer's GST registration number;
   * null when none. The Bill to block prints it as "GST Reg. No." on every
   * tax invoice and credit note, with no other tax id row for the customer.
   *
   * Print sweep 2 (gstn follow-up 2): a posted (or cancelled) invoice or
   * credit note prints the number signed at posting (task gstn: the legal
   * snapshot's `gstRegistrationNumber`, `parseSnapshotGstNumber`), or the
   * one the owner confirmed later from the original invoice on a document
   * posted before the snapshot existed (gstn piece 2: the same key, with
   * `confirmed-later` provenance), never the party's now. A draft reads its Party Tax ID as it is now, trimmed:
   * the number posting will sign. A posted one with none signed reads the
   * Party Tax ID as it is now, as before gstn: Pacioli can't tell one posted
   * before gstn from one posted since for a customer with none (the
   * snapshot and the signed content are the same bytes), so an older
   * document keeps printing the number added since.
   */
  customerGstRegistrationNumber: string | null;
  /** print_document's `simplified`: a simplified tax invoice (IRAS 5.1.4). */
  simplified: boolean;
  lines: SgTaxInvoiceLine[];
  /**
   * The subtotal of each kind present, in order; [] unless kinds mix. With
   * `totalBeforeDiscount`, each less its share of the discount (its lines'
   * GST bases); otherwise the lines' amounts as shown.
   */
  kinds: { kind: SgSupplyKind; amount: string }[];
  /**
   * Issue 120: the lines' sum, before `discount`, when kinds mix and each is
   * shown less its share of it: the paper then starts with it, the discount
   * under it, and sets the kinds in from the amount column. Null otherwise.
   */
  totalBeforeDiscount: string | null;
  /**
   * Issue 120: whether `kinds`, each rounded on its own, add up to a little
   * more or less than `totals.excludingGst`. The paper then says so in a
   * small line under its totals.
   */
  kindsRounded: boolean;
  /**
   * An invoice-level discount before GST (off the lines' sum), or a discount
   * after tax (off the total including GST); null when none.
   */
  discount: { amount: string; applies: 'beforeGst' | 'afterTax' } | null;
  /**
   * A sale that redeems loyalty points: how many, and what they take off
   * the total including GST (after any discount after tax) to give the
   * stored grandTotal. Null otherwise.
   */
  loyalty: { points: number; amount: string } | null;
  /** GST per rate its lines charge, with its base; one row at 0% when none. */
  gst: { rate: number; base: string; amount: string }[];
  totals: {
    excludingGst: string;
    gst: string;
    includingGst: string;
    /** After a discount after tax or loyalty points: grandTotal. Null otherwise. */
    amountPayable: string | null;
  };
  /**
   * A foreign-currency invoice of a company in SGD: the stored rate and the
   * three totals in SGD (`posted`: as the ledger has them; `converted`: a
   * draft's, as the posting will convert them). Null otherwise.
   */
  sgd: {
    currency: string;
    rate: number;
    source: 'posted' | 'converted';
    excludingGst: string;
    gst: string;
    includingGst: string;
  } | null;
  /** A credit note: the original invoice's number and date. */
  creditNote: { invoice: string; date: string | null } | null;
  /**
   * #120 SG9a: an invoice or credit note with an SRCA-S line (customer
   * accounting, IRAS S23); null otherwise. Its paper has no "Total including
   * GST" row; an invoice's ends with the statement of `gst` (`sgd.gst` on a
   * foreign-currency invoice), a credit note's (print sweep 1) with IRAS's
   * statement of the same figure, negative there, as its magnitude.
   */
  customerAccounting: {
    /** The customer's GST registration number, as the Bill to block's (`SgTaxInvoice.customerGstRegistrationNumber`); null when none. */
    customerGstRegistrationNumber: string | null;
    /** The SRCA-S lines' GST base (excluding GST, less their share of any discount), in the invoice's currency. */
    value: string;
    /**
     * Sweep 2: the GST rate in percent on the original invoice's date (an
     * invoice's own date, a credit note's original's), `sgGstRateOn`: 7, 8
     * or 9. Null when that date is before 1 Jan 2019, when customer
     * accounting began: Pacioli states no rate, and the paper no statement.
     */
    rate: number | null;
    /** The GST the customer accounts for: `rate`% of `value`, to the cent; null when `rate` is. */
    gst: string | null;
    /** A foreign-currency invoice: `value` in SGD at the stored rate, and `rate`% of it, to the cent (null when `rate` is); null otherwise. */
    sgd: { value: string; gst: string | null } | null;
    /** The invoice also has lines not under customer accounting. */
    mixed: boolean;
  } | null;
  /** What a tax invoice still lacks, in the contract's order; never drawn. */
  lacks: SgTaxInvoiceLack[];
}

export interface SgPrintOptions {
  /** print_document only: a simplified tax invoice. */
  simplified?: boolean;
}

/** IRAS 5.1.4: a simplified tax invoice for a total up to S$1,000 incl. GST. */
export const SG_SIMPLIFIED_LIMIT = '1000';

/** Customer accounting began on 1 Jan 2019 [S23 4.1]. */
export const SG_CUSTOMER_ACCOUNTING_FROM = '2019-01-01';

/**
 * Sweep 2 (the lead's B1): Singapore's GST rate in percent on `date`
 * (YYYY-MM-DD), for the customer-accounting statements, from when customer
 * accounting began. IRAS's GST rate change: 7% until 31 Dec 2022, 8% from
 * 1 Jan 2023, 9% from 1 Jan 2024 (S23's revision history, its 6th and 7th
 * editions; S2, 15th ed.). Null before 1 Jan 2019 [S23 4.1]: no customer
 * accounting, so no rate is stated. A supply that straddles a rate change
 * isn't modelled (IRAS's time-of-supply rules): the rate follows the date.
 * No other helper existed (`git grep`: regional/sg.ts has only today's 9%).
 */
export function sgGstRateOn(date: string): number | null {
  if (date < SG_CUSTOMER_ACCOUNTING_FROM) return null;
  if (date < '2023-01-01') return 7;
  if (date < '2024-01-01') return 8;
  return SG_GST_RATE;
}

/* ------------------------------------------------------------------ */
/* The lacks' words                                                    */
/* ------------------------------------------------------------------ */

const andList = (words: string[]) =>
  words.length <= 1
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** [2] "2"; [2, 3] "2 and 3"; [2, 3, 5] "2, 3 and 5". */
export const numberList = (n: number[]) => andList(n.map(String));

const lack = (
  code: SgTaxInvoiceLackCode,
  text: string,
  more: Partial<
    Pick<SgTaxInvoiceLack, 'lines' | 'party' | 'draft' | 'fixed'>
  > = {}
): SgTaxInvoiceLack => ({
  code,
  text,
  lines: more.lines ?? [],
  party: more.party ?? null,
  draft: more.draft ?? false,
  fixed: more.fixed ?? false,
});

/** The words of a kind, in a refusal. */
const KIND_WORDS: Record<SgSupplyKind, string> = {
  standard: 'standard-rated',
  zero: 'zero-rated',
  exempt: 'exempt',
  outOfScope: 'out of scope',
  customerAccounting: 'customer accounting',
  none: 'no GST code',
};

/** SG_SIMPLIFIED_UNCODED_LINES's words: the lines, and the way out. */
function simplifiedUncodedText(lines: number[], draft: boolean): string {
  const one = lines.length === 1;
  const what = one
    ? `Line ${lines[0]} has no GST code, so Pacioli can't show that its price includes GST, as a simplified tax invoice says.`
    : `Lines ${numberList(
        lines
      )} have no GST code, so Pacioli can't show that their prices include GST, as a simplified tax invoice says.`;
  const way = draft
    ? `Give ${
        one ? 'it' : 'each'
      } a GST code before the invoice is posted, or print the full tax invoice.`
    : `A posted invoice can't be edited: correct it with a credit note and a new invoice, for the owner to approve, or print the full tax invoice.`;
  return `${what} ${way}`;
}

function uncodedText(lines: number[], draft: boolean): string {
  const one = lines.length === 1;
  const what = one
    ? `Line ${lines[0]} has no GST code, so its GST cell prints "—".`
    : `Lines ${numberList(
        lines
      )} have no GST code, so their GST cells print "—".`;
  const way = draft
    ? `Give ${one ? 'it' : 'each'} a GST code before the invoice is posted.`
    : `A posted invoice can't be edited: correct it with a credit note and a new invoice, for the owner to approve.`;
  return `${what} ${way}`;
}

const NO_COMPANY_ADDRESS =
  "The company's address isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_company_contact, then print again.";
const noPartyAddress = (party: string) =>
  `The customer's address (${party}) isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_party_contact, then print again.`;
/** A posted invoice that keeps the addresses it was posted with (#50). */
const NO_COMPANY_ADDRESS_FIXED =
  "The company's address isn't on this invoice: it was posted without one, and a posted invoice keeps the addresses it was posted with. IRAS asks a tax invoice to show it. Add it with set_company_contact for later invoices; to correct this one, issue a credit note and a new invoice, for the owner to approve.";
const noPartyAddressFixed = (party: string) =>
  `The customer's address (${party}) isn't on this invoice: it was posted without one, and a posted invoice keeps the addresses it was posted with. IRAS asks a tax invoice to show it. Add it with set_party_contact for later invoices; to correct this one, issue a credit note and a new invoice, for the owner to approve.`;
/** A credit note's: it says credit note, and its way out is the accountant. */
const CN_NO_COMPANY_ADDRESS =
  "The company's address isn't recorded, and IRAS asks a credit note to show it. Add it with set_company_contact, then print again.";
const cnNoPartyAddress = (party: string) =>
  `The customer's address (${party}) isn't recorded, and IRAS asks a credit note to show it. Add it with set_party_contact, then print again.`;
const CN_NO_COMPANY_ADDRESS_FIXED =
  "The company's address isn't on this credit note: it was posted without one, and a posted credit note keeps the addresses it was posted with. IRAS asks a credit note to show it. Add it with set_company_contact for later documents; the owner should ask their accountant how to correct this one.";
const cnNoPartyAddressFixed = (party: string) =>
  `The customer's address (${party}) isn't on this credit note: it was posted without one, and a posted credit note keeps the addresses it was posted with. IRAS asks a credit note to show it. Add it with set_party_contact for later documents; the owner should ask their accountant how to correct this one.`;

/** The address lacks' texts: an invoice's, and a credit note's. */
const ADDRESS_TEXTS = {
  invoice: {
    company: NO_COMPANY_ADDRESS,
    companyFixed: NO_COMPANY_ADDRESS_FIXED,
    party: noPartyAddress,
    partyFixed: noPartyAddressFixed,
  },
  creditNote: {
    company: CN_NO_COMPANY_ADDRESS,
    companyFixed: CN_NO_COMPANY_ADDRESS_FIXED,
    party: cnNoPartyAddress,
    partyFixed: cnNoPartyAddressFixed,
  },
};

/**
 * #120 SG9a (c): an SRCA-S document prints no customer's GST registration
 * number. set_party_gst_registration_number adds it (SG9a part 2) to the
 * party. Print sweep 2: the way out depends on what the print reads. A
 * draft reads the party now, and posting records the number with it (gstn
 * refuses to post an SRCA-S invoice without one; never a credit note). A
 * posted one with none recorded reads the party now, so adding it reaches
 * this print. An SRCA-S invoice posted since gstn always has one, so a
 * posted invoice without one is older; a credit note can be either. A
 * posted document with one recorded has no such lack.
 *
 * Sweep 4b (print verifier S4-2): adding it to the customer prints the
 * number the customer has now. Where the owner's confirm page lists the
 * document (`onConfirmPage`), the words also name the other way: the owner
 * confirms the number from the original document, with the customer's
 * UEN, and Pacioli keeps it with the document, for its print (read before
 * the party's, above) and its InvoiceNow file (which then carries IBT-048,
 * so its preparation no longer refuses it, INVOICENOW_CUSTOMER_ACCOUNTING).
 * Elsewhere the words are as before.
 */
const noPartyGstNumber = (
  party: string,
  draft: boolean,
  creditNote: boolean,
  confirmable = false
) => {
  const what = `The customer's GST registration number (${party}). IRAS asks a customer-accounting tax invoice to show it [S23 6.2].`;
  if (draft)
    return creditNote
      ? `${what} Add it with set_party_gst_registration_number before this credit note is posted; posting records the number with the credit note, and its print keeps that number.`
      : `${what} Add it with set_party_gst_registration_number before this invoice is posted (Pacioli won't post it without one); posting records the number with the invoice, and its print keeps that number.`;
  const posted = creditNote
    ? `${what} This credit note was posted with no customer's number recorded with it (before Pacioli recorded it, or the customer had none then), so its print reads the number from the customer as it is now: add it with set_party_gst_registration_number, then print again.`
    : `${what} This invoice was posted before Pacioli recorded the customer's number with each invoice, so its print reads the number from the customer as it is now: add it with set_party_gst_registration_number, then print again.`;
  if (!confirmable) return posted;
  const doc = creditNote ? 'credit note' : 'invoice';
  return `${posted} That prints the number the customer has now. Instead, the owner can confirm the number from the original ${doc}, with the customer's UEN, on Pacioli's page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
    party
  )}, the owner's sign-in only; an agent can't). Pacioli then keeps that number with the ${doc}, for its print and its InvoiceNow file.`;
};

/**
 * Sweep 4b (print verifier S4-2): whether the owner's page Confirm older
 * invoices' UEN lists this posted sale, by the page's own read
 * (invoiceNowOlderIdentity.ts olderIdentityOf, not copied): no stored
 * identity, dated from 1 November 2025, not cancelled, no prepared file,
 * not a till sale, in InvoiceNow's scope. Every document it would list
 * counts, past its first 200 too (the page offers the rest next). Loaded
 * when asked: its loader (sgInvoiceNow/document.ts) imports printModel,
 * which imports this module.
 *
 * Sweep 4b verifier S3-1: the route is a hint, so the print never fails
 * for it. Any error from the import or the page's read (another of the
 * party's documents the InvoiceNow loader can't read, say) counts as not
 * listed, and the words are as before.
 *
 * Sweep 5 (4b verifier S4-3): the page never lists a cancelled document,
 * nor a till sale (no PARTY_LEGAL_ID_NOT_CONFIRMED on one: readiness.ts
 * skips a till sale's party lacks), so neither is looked up.
 */
async function onConfirmPage(
  fyo: Fyo,
  party: string,
  doc: { name: string; cancelled?: boolean; tillSession?: unknown }
): Promise<boolean> {
  const { name } = doc;
  if (
    doc.cancelled ||
    (typeof doc.tillSession === 'string' && doc.tillSession.trim())
  )
    return false;
  try {
    const { olderIdentityOf } = await import('../invoiceNowOlderIdentity');
    const { documents } = await olderIdentityOf(
      fyo,
      party,
      Number.POSITIVE_INFINITY
    );
    return documents.some(
      (d) => d.schemaName === ModelNameEnum.SalesInvoice && d.name === name
    );
  } catch {
    return false;
  }
}
/** #120 SG9a: an invoice mixing SRCA-S lines with others (agent words only). */
const customerAccountingMixed = (invoice: string) =>
  `${invoice} mixes customer-accounting (SRCA-S) lines with other lines. IRAS suggests a separate tax invoice for the goods under customer accounting; this one is valid as printed.`;
/**
 * Sweep 2 (B1): an SRCA-S document whose rate date (an invoice's own, a
 * credit note's original's) is before 1 Jan 2019 (agent words only).
 */
const customerAccountingBefore2019 = (
  name: string,
  original: string | null,
  date: string
) =>
  original
    ? `${name} credits ${original}, dated ${date}, before customer accounting began on 1 January 2019, so Pacioli doesn't state a GST rate for it, and this credit note prints no customer-accounting statement. Check how the sale was accounted for with the owner or their accountant.`
    : `${name} is dated ${date}, before customer accounting began on 1 January 2019, so Pacioli doesn't state a GST rate for it, and it prints no customer-accounting statement. Check how the sale was accounted for with the owner or their accountant.`;
/**
 * #120 ca-threshold: the words print's below-threshold warning shares with
 * the InvoiceNow preparation's note (sgInvoiceNow/prepare.ts), so the two
 * can't drift: what this credit leaves [S23 §9.5.3], `remaining` as
 * `sgCustomerAccountingBelowThreshold` formats it.
 */
export const sgBelowThresholdLeft = (original: string, remaining: string) =>
  `This credit brings the value of ${original} under customer accounting to S$${remaining} before GST, at or below IRAS's S$10,000 threshold [S23 §9.5.3].`;
/**
 * IRAS's two ways out [S23 §9.5.3], in print's words; `b` is what the
 * parenthetical after 9.5.3(b) says. Print sweep 2 (C, the ca-threshold
 * verifier's S4-4): the exception is IRAS's option to apply customer
 * accounting regardless of value [S23 §9.3.3], which needs all four of its
 * conditions: a supply over S$10,000 to that customer in the preceding
 * calendar year (a), a written agreement (b), the two jointly notifying
 * the Comptroller in writing (c), and at least 6 purchases in the
 * preceding calendar year or 6 a year on average over the preceding 3
 * (d); (a) and (d) are assessed yearly. In short, not listed at length.
 * Sweep 4b: the clause is SG_CA_REGARDLESS_OF_VALUE (tools/sgGstF5.ts),
 * which the F5's SRCA_S_NOT_OVER_THRESHOLD reads too.
 */
export const sgBelowThresholdWays = (original: string, b: string) =>
  `IRAS then expects either the whole of ${original} to be credited and a standard-rated tax invoice issued for the revised value, with GST charged (9.5.3(a)), or one credit note to show both the supplier's and the customer's output tax adjustments (${b}), unless ${SG_CA_REGARDLESS_OF_VALUE}.`;
/**
 * Sweep 2 (A, the lead's L18): a credit note leaving its original's SRCA-S
 * value at S$10,000 or less [S23 §9.5.3] (agent words only).
 */
const customerAccountingBelowThreshold = (
  original: string,
  remaining: string
) =>
  `${sgBelowThresholdLeft(original, remaining)} ${sgBelowThresholdWays(
    original,
    "9.5.3(b), which Pacioli doesn't print"
  )} Check with the owner or their accountant before sending this credit note.`;

const NO_REASON =
  'IRAS asks a credit note to state the reason for the credit. This one was saved before Pacioli asked for a reason, so it has none. Tell the owner to state it on the credit note before sending it.';
/**
 * SG4b allows a credit note returning all of an invoice saved before it:
 * the credit note reverses that invoice's GST.
 */
const CN_GST_BEFORE_DISCOUNT =
  "The invoice this credit note returns was saved before Pacioli's Singapore discount check, and its GST was worked out before its discount, so this credit note reverses more GST than IRAS counts. The owner should ask their accountant how to correct it.";
const GST_BEFORE_DISCOUNT =
  "This invoice was saved before Pacioli's Singapore discount check, and its GST was worked out before its discount, so it charges more GST than IRAS counts. The owner should ask their accountant how to correct it.";

/* ------------------------------------------------------------------ */
/* Simplified: the refusals                                            */
/* ------------------------------------------------------------------ */

export type SgSimplifiedRefusal =
  | 'SG_SIMPLIFIED_NOT_ALLOWED'
  | 'SG_SIMPLIFIED_OVER_LIMIT'
  | 'SG_SIMPLIFIED_NOT_STANDARD_RATED'
  | 'SG_SIMPLIFIED_UNCODED_LINES';

/** In the print module's refusal style (FONT_MISSING): a code in details. */
function refuseSimplified(
  printCode: SgSimplifiedRefusal,
  message: string,
  more: Record<string, unknown> = {}
): AgentToolError {
  return new AgentToolError('VALIDATION_ERROR', message, {
    field: 'simplified',
    issues: [{ field: 'simplified', message }],
    printCode,
    ...more,
  });
}

/**
 * Whether an invoice allows a simplified tax invoice, and why not:
 * print_document's refusal (its code, message and details) when it doesn't.
 */
export type SgSimplifiedCheck =
  | { allowed: true }
  | {
      allowed: false;
      printCode: SgSimplifiedRefusal;
      message: string;
      details: Record<string, unknown>;
    };

/**
 * #120 SG6b-2: the one check of a simplified tax invoice (IRAS 5.1.4), read
 * from the stored document: a GST-registered Singapore company's SGD sales
 * invoice, not a credit note, of S$1,000 or less including GST, every line
 * standard-rated (SR, or since SG9a SRLVG: Product/UX S4-2; SRCA-S is not,
 * so a customer-accounting invoice is refused). print_document refuses with its answer (withSgTaxInvoice), and the
 * document view offers the page's second print by it. Checked in this
 * order: the company and the document (SG_SIMPLIFIED_NOT_ALLOWED), a credit
 * note, the currency, the total, a line not SR, a line with no code. Any
 * state: a draft prints watermarked (the page offers it only once posted).
 */
export async function sgSimplifiedCheck(
  fyo: Fyo,
  doc: Doc
): Promise<SgSimplifiedCheck> {
  const no = (
    printCode: SgSimplifiedRefusal,
    message: string,
    details: Record<string, unknown> = {}
  ): SgSimplifiedCheck => ({ allowed: false, printCode, message, details });
  const allowed = await eligibility(fyo, doc.schemaName);
  if ('why' in allowed)
    return no(
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${allowed.why} Print it without simplified.`,
      { reason: 'not_sg_tax_invoice' }
    );
  const name = String(doc.name ?? '');
  if (typeof doc.returnAgainst === 'string' && doc.returnAgainst.trim())
    return no(
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${name} is a credit note, and a simplified tax invoice is only for a sale. Print the full credit note.`,
      { reason: 'credit_note' }
    );
  // IRAS 5.1.9: a foreign-currency tax invoice shows its totals in SGD,
  // which a simplified one has no place for. The currency as the print
  // model reads it.
  const currency =
    typeof doc.currency === 'string' && doc.currency.trim()
      ? doc.currency
      : companyCurrency(fyo);
  if (currency !== 'SGD')
    return no(
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${name} is in ${currency}, and a simplified tax invoice can't show the SGD totals IRAS asks of a foreign-currency tax invoice. Print the full tax invoice.`,
      { reason: 'foreign_currency' }
    );
  // IRAS 5.1.4: "does not exceed $1,000", in SGD (the stored baseGrandTotal).
  const total = money(doc.baseGrandTotal, fyo);
  if (total.gt(fyo.pesa(SG_SIMPLIFIED_LIMIT))) {
    const shown = formatAmount(moneyToString(total), {
      locale: 'en-SG',
      decimals: 2,
    });
    return no(
      'SG_SIMPLIFIED_OVER_LIMIT',
      `A simplified tax invoice is only for a total of S$1,000 or less including GST; this one is S$${shown}. Print the full tax invoice.`,
      { totalIncludingGstSgd: moneyToString(total), limit: '1000.00' }
    );
  }
  const lines = ((doc.items ?? []) as Doc[]).map((item, i) => {
    const code = salesCodeOf((item.tax as string | undefined) || '');
    const kind: SgSupplyKind = code ? KIND_OF[code] : 'none';
    return { line: i + 1, code, kind };
  });
  // It says the whole price includes GST: every line standard-rated (SR or
  // SRLVG). IRAS rules out ZR and exempt supplies; OS and SRCA-S bear no
  // GST either.
  const notStandard = lines.filter((l) => l.code && l.kind !== 'standard');
  if (notStandard.length) {
    const words = notStandard.map(
      (l) => `line ${l.line} is ${l.code ?? ''} (${KIND_WORDS[l.kind]})`
    );
    return no(
      'SG_SIMPLIFIED_NOT_STANDARD_RATED',
      `A simplified tax invoice is only for standard-rated supplies, because it says the whole price includes GST: IRAS rules out zero-rated and exempt supplies, and an out-of-scope or customer-accounting line bears no GST either. Here ${andList(
        words
      )}. Print the full tax invoice.`,
      { lines: notStandard.map((l) => ({ line: l.line, code: l.code })) }
    );
  }
  // A line with no Singapore code (none, or another template): its
  // treatment is unknown, so the paper can't say its price includes GST.
  const uncodedLines = lines.filter((l) => !l.code).map((l) => l.line);
  if (uncodedLines.length)
    return no(
      'SG_SIMPLIFIED_UNCODED_LINES',
      simplifiedUncodedText(
        uncodedLines,
        !doc.submitted && !doc.cancelled // the print model's 'draft'
      ),
      { lines: uncodedLines }
    );
  return { allowed: true };
}

/**
 * #120 SG4b, S4-5: whether a credit note returns its whole invoice: every
 * line, the whole quantity, and the same totals. Such a note nets its
 * invoice to zero, GST included (#122: a return follows its invoice), so
 * it reverses no more GST than the invoice charged.
 */
async function returnsWholeInvoice(fyo: Fyo, note: Invoice): Promise<boolean> {
  if (!note.returnAgainst) return false;
  let original: Invoice;
  try {
    original = (await fyo.doc.getDoc(
      ModelNameEnum.SalesInvoice,
      note.returnAgainst
    )) as Invoice;
  } catch {
    return false;
  }
  const theirs = (original.items ?? []) as Doc[];
  const left = [...((note.items ?? []) as Doc[])];
  if (!theirs.length || theirs.length !== left.length) return false;
  for (const line of theirs) {
    const i = left.findIndex(
      (l) =>
        l.item === line.item &&
        Math.abs(
          Math.abs(Number(l.quantity ?? 0)) -
            Math.abs(Number(line.quantity ?? 0))
        ) < 1e-9
    );
    if (i < 0) return false;
    left.splice(i, 1);
  }
  const same = (a: unknown, b: unknown) =>
    money(a, fyo).abs().eq(money(b, fyo).abs());
  const taxes = (d: Invoice) =>
    sum(
      fyo,
      ((d.taxes ?? []) as Doc[]).map((t) => money(t.amount, fyo))
    );
  return (
    same(note.netTotal, original.netTotal) &&
    same(taxes(note), taxes(original)) &&
    same(note.grandTotal, original.grandTotal)
  );
}

/* ------------------------------------------------------------------ */
/* The model                                                           */
/* ------------------------------------------------------------------ */

const zero = (fyo: Fyo) => fyo.pesa(0);
const sum = (fyo: Fyo, values: Money[]) =>
  values.reduce((a, b) => a.add(b), zero(fyo));
const money = (v: unknown, fyo: Fyo): Money =>
  v && typeof (v as Money).add === 'function'
    ? (v as Money)
    : fyo.pesa(String(v ?? 0));
/** `amount` with the sign of the document's own amounts (a return's are negative). */
const signedLike = (amount: Money, negative: boolean) =>
  negative ? amount.abs().neg() : amount.abs();

/** The template's stored rate (its details summed); null when unreadable. */
async function templateRate(
  invoice: Invoice,
  template: string
): Promise<number | null> {
  try {
    const tax = await invoice.getTax(template);
    return ((tax.details as Doc[] | undefined) ?? []).reduce(
      (a, d) => a + Number(d.rate ?? 0),
      0
    );
  } catch {
    return null;
  }
}

/**
 * Each line's GST as the invoice computed it (getTaxItems, in order), for
 * a split by rate. Lines without a template have none.
 */
async function lineGst(invoice: Invoice): Promise<Money[]> {
  const fyo = invoice.fyo;
  const items = await invoice.getTaxItems();
  const out: Money[] = [];
  let next = 0;
  for (const item of (invoice.items ?? []) as Doc[]) {
    let gst = zero(fyo);
    const template = (item.tax as string | undefined) || '';
    if (template) {
      const count = (
        ((await invoice.getTax(template)).details as Doc[] | undefined) ?? []
      ).length;
      for (let d = 0; d < count; d++) gst = gst.add(items[next++].taxAmount);
    }
    out.push(gst);
  }
  return out;
}

type TaxBase = Awaited<ReturnType<Invoice['loadTaxBase']>>;

/**
 * A line's figures (see the header): its discount before tax (`off`, as
 * the invoice took it; none with the discount after tax), its amount
 * excluding GST (`value`, its stored amount less `off`) and its GST base
 * (`base`, #122: less its share of the discounts and points when the
 * invoice spread them, else `value`).
 */
function lineFigures(
  invoice: Invoice,
  item: Doc,
  i: number,
  taxBase: TaxBase
): { off: Money; value: Money; base: Money } {
  const fyo = invoice.fyo;
  const amount = money(item.amount, fyo);
  const off = invoice.discountAfterTax
    ? zero(fyo)
    : invoice.getDiscountAmount(item as never).abs();
  const value = amount.isNegative() ? amount.add(off) : amount.sub(off);
  const base =
    taxBase.way === 'spread'
      ? invoice.lineTaxBase(item as never, taxBase.lines[i])
      : value;
  return { off, value, base };
}

/**
 * The subtotals by kind, [] unless kinds mix, and whether each is `netted`:
 * less its share of the discount before GST. `excluding` is the total
 * excluding GST when there is such a discount to share (a document whose GST
 * is on the discounted price, #122), else null.
 *
 * Issue 120: netted, a kind is the sum of its lines' GST bases. With the
 * discount before tax those add up to `excluding`. After tax they can be a
 * cent off it, and more with many lines: the invoice carves the GST out of
 * the discount once, rounded (Invoice.getCarvedTotalDiscount), and each
 * line's share is rounded on its own (taxBase.ts). That is left, never moved
 * onto a kind, so the standard-rated kind stays the base its GST row and the
 * F5 show; `rounded` has the paper say so under its totals (Product/UX S4-1).
 *
 * Further apart than rounding can put them (sgRoundingLimit), the discount
 * posted isn't the one the bases leave out: a credit note after tax posted
 * before #158, whose amount and percentage discounts netted, or the note that
 * completes its invoice after one. Then the kinds are the lines' amounts, as
 * without a discount.
 */
async function kindsOf(
  invoice: Invoice,
  kindOfLine: readonly SgSupplyKind[],
  values: readonly Money[],
  bases: readonly Money[],
  excluding: Money | null
): Promise<{
  kinds: SgTaxInvoice['kinds'];
  netted: boolean;
  rounded: boolean;
}> {
  const { fyo } = invoice;
  const present = SG_SUPPLY_KINDS.filter((k) => kindOfLine.includes(k));
  if (present.length < 2) return { kinds: [], netted: false, rounded: false };
  const netted =
    excluding !== null &&
    sgIsRounding(
      parseUnits(
        sum(fyo, [...bases])
          .sub(excluding)
          .toString()
      ) ?? ZERO,
      await sgRoundingLimit(invoice)
    );
  const of = netted ? bases : values;
  return {
    kinds: present.map((kind) => ({
      kind,
      amount: moneyToString(
        sum(
          fyo,
          of.filter((_, i) => kindOfLine[i] === kind)
        )
      ),
    })),
    netted,
    rounded: netted && !sum(fyo, [...bases]).eq(excluding!),
  };
}

/**
 * `value` in SGD at the document's stored rate, to the cent, as the
 * customer-accounting statement's SGD figure is: only for a
 * foreign-currency document of a company in SGD; null otherwise.
 */
function inSgd(
  fyo: Fyo,
  invoice: Invoice,
  currency: string,
  value: Money
): Money | null {
  const rate = Number(invoice.exchangeRate ?? 0);
  const foreign = companyCurrency(fyo) === 'SGD' && currency !== 'SGD';
  return foreign && rate > 0 ? toBooks(value, rate, 2) : null;
}

/**
 * Sweep 2 (A): a stored sales invoice's or credit note's SRCA-S value
 * before GST, in SGD, as its own print's `customerAccounting` reads it:
 * its SRCA-S lines' GST base (`lineFigures`), in SGD at its stored rate on
 * a foreign-currency document (`inSgd`). A credit note's is negative; zero
 * without an SRCA-S line.
 */
async function customerAccountingSgd(
  fyo: Fyo,
  stored: Invoice
): Promise<Money> {
  // Issue 120: read as it posted, or as a draft will post (asPosted).
  const invoice = await asPosted(stored);
  const taxBase = await invoice.loadTaxBase();
  let value = zero(fyo);
  for (const [i, item] of ((invoice.items ?? []) as Doc[]).entries())
    if (salesCodeOf((item.tax as string | undefined) || '') === 'SRCA-S')
      value = value.add(lineFigures(invoice, item, i, taxBase).base);
  const currency =
    typeof invoice.currency === 'string' && invoice.currency.trim()
      ? invoice.currency
      : companyCurrency(fyo);
  return inSgd(fyo, invoice, currency, value) ?? value;
}

/**
 * Sweep 2 (A, the lead's L18): what is left of a credit note's original
 * under customer accounting, in SGD: the original's SRCA-S value, plus
 * (they are negative) each earlier credit's and this note's (`own`, as its
 * print computes it). The earlier credits are read in one query of the
 * posted rows: the credit notes of the original, submitted and not
 * cancelled; for a draft being printed, every one (it posts after them);
 * for a posted note, those before it by date, then number, so a later
 * credit doesn't change its print. Null when the original can't be read.
 */
async function customerAccountingLeft(
  fyo: Fyo,
  note: Invoice,
  own: Money
): Promise<{ original: Money; remaining: Money } | null> {
  const against = String(note.returnAgainst ?? '');
  let original: Invoice;
  try {
    original = (await fyo.doc.getDoc(
      ModelNameEnum.SalesInvoice,
      against
    )) as Invoice;
  } catch {
    return null;
  }
  const originalSgd = await customerAccountingSgd(fyo, original);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'date'],
    filters: { returnAgainst: against, submitted: true, cancelled: false },
  })) as { name: string; date: unknown }[];
  const name = String(note.name ?? '');
  const date = dateToISO(note.date) ?? '';
  const posted = Boolean(note.submitted);
  let remaining = originalSgd.add(own);
  for (const r of rows) {
    if (r.name === name) continue;
    const on = dateToISO(r.date) ?? '';
    if (posted && (on > date || (on === date && r.name > name))) continue;
    const earlier = (await fyo.doc.getDoc(
      ModelNameEnum.SalesInvoice,
      r.name
    )) as Invoice;
    remaining = remaining.add(await customerAccountingSgd(fyo, earlier));
  }
  return { original: originalSgd, remaining };
}

/** What `sgCustomerAccountingBelowThreshold` finds. */
export interface SgCustomerAccountingBelowThreshold {
  /** The original invoice (the note's returnAgainst). */
  invoice: string;
  /** Its SRCA-S value before GST, in SGD. */
  original: Money;
  /** What is left of it under customer accounting, in SGD, this note's credit included. */
  remaining: Money;
  /** `remaining` as the words write it: en-SG, 2 decimals ("9,000.00"). */
  remainingText: string;
}

/**
 * Sweep 2 (A, the lead's L18), the one rule since #120 ca-threshold: a
 * sales credit note that leaves its original's SRCA-S value at S$10,000 or
 * less before GST [S23 §9.5.3]. Print warns with it
 * (SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD), and the InvoiceNow
 * preparation adds it to a credit note's manifest notes (prepare.ts), from
 * this one function, so the two can't disagree. Null unless:
 * - the note credits an invoice (returnAgainst) and has an SRCA-S line;
 * - it isn't cancelled (a cancelled note counts for nothing);
 * - the rate date (the original's date, the note's own if that can't be
 *   read, as print's statement reads it) is from 1 Jan 2019, when customer
 *   accounting began;
 * - the original can be read, and its SRCA-S value is over S$10,000;
 * - what is left (customerAccountingLeft: a draft after every posted
 *   credit, a posted note after the earlier ones by date, then number) is
 *   S$10,000 or less, but above 0.00 to the cent: crediting the whole sale
 *   is what IRAS asks first.
 * `own` is the note's SRCA-S value in SGD as its print computes it; null
 * reads it as an earlier credit's is read (customerAccountingSgd).
 */
export async function sgCustomerAccountingBelowThreshold(
  fyo: Fyo,
  note: Invoice,
  own: Money | null = null
): Promise<SgCustomerAccountingBelowThreshold | null> {
  const invoice =
    typeof note.returnAgainst === 'string' ? note.returnAgainst : '';
  if (!invoice || note.cancelled) return null;
  const srcaS = ((note.items ?? []) as Doc[]).some(
    (item) => salesCodeOf((item.tax as string | undefined) || '') === 'SRCA-S'
  );
  if (!srcaS) return null;
  const rateDate =
    dateToISO(
      await fyo.getValue(ModelNameEnum.SalesInvoice, invoice, 'date')
    ) ??
    dateToISO(note.date) ??
    '';
  if (sgGstRateOn(rateDate) === null) return null;
  const left = await customerAccountingLeft(
    fyo,
    note,
    own ?? (await customerAccountingSgd(fyo, note))
  );
  const threshold = fyo.pesa(SRCA_S_THRESHOLD);
  if (
    !left ||
    !left.original.gt(threshold) ||
    left.remaining.gt(threshold) ||
    !roundHalfAwayFromZero(left.remaining, 2).gt(zero(fyo))
  )
    return null;
  return {
    invoice,
    original: left.original,
    remaining: left.remaining,
    remainingText: formatAmount(moneyToString(left.remaining), {
      locale: 'en-SG',
      decimals: 2,
    }),
  };
}

/** The SGD block, or null (see the header). */
async function sgdOf(
  fyo: Fyo,
  invoice: Invoice,
  model: PrintModel,
  afterTax: boolean
): Promise<SgTaxInvoice['sgd']> {
  if (companyCurrency(fyo) !== 'SGD' || model.currency === 'SGD') return null;
  const rate = Number(invoice.exchangeRate ?? 0);
  if (!(rate > 0)) return null;
  const converted = foreignBaseAmounts(invoice);
  let gst: Money;
  let including: Money;
  let source: 'posted' | 'converted';
  if (model.status === 'submitted') {
    // What was posted: the GST account's ledger amount, and baseGrandTotal.
    const accounts = [
      ...new Set(
        ((invoice.taxes ?? []) as Doc[]).map((t) => t.account as string)
      ),
    ];
    const rows = accounts.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['debit', 'credit'],
          filters: {
            referenceType: invoice.schemaName,
            referenceName: invoice.name as string,
            account: ['in', accounts],
            reverted: false,
          } as never,
        })) as { debit: unknown; credit: unknown }[])
      : [];
    gst = sum(
      fyo,
      rows.map((r) => money(r.credit, fyo).sub(money(r.debit, fyo)))
    );
    including = money(invoice.baseGrandTotal, fyo);
    source = 'posted';
  } else {
    gst = sum(fyo, converted.taxes);
    including = converted.total;
    source = 'converted';
  }
  // A discount after tax comes after the total including GST (as above):
  // its SGD amount as the posting converts it.
  if (afterTax) including = including.add(converted.discount);
  return {
    currency: model.currency,
    rate,
    source,
    excludingGst: moneyToString(including.sub(gst)),
    gst: moneyToString(gst),
    includingGst: moneyToString(including),
  };
}

/**
 * Whether the company is a GST-registered Singapore company (SG5: Singapore's,
 * with a GST registration number in Settings), and why not when it isn't.
 * The one check of the tax invoice (`eligibility`) and, since print sweep 1,
 * of the Receipt's GST Reg. No. row (`withSgPaymentReceipt`).
 */
async function registration(
  fyo: Fyo
): Promise<{ number: string } | { why: string }> {
  if (!isSingaporeCompany(fyo)) {
    const country = String(fyo.singles.AccountingSettings?.country ?? '');
    return {
      why: `A simplified tax invoice is Singapore's, and this company isn't set up as a Singapore company${
        country ? ` (its country is ${country})` : ''
      }.`,
    };
  }
  const number = (await sgIdentifiers(fyo))?.gstRegistrationNumber;
  if (!number)
    return {
      why: 'A simplified tax invoice is for a GST-registered business, and this company has no GST registration number in Settings.',
    };
  return { number };
}

/** Whether this print is a Singapore tax invoice, and why not when it isn't. */
async function eligibility(
  fyo: Fyo,
  schemaName: string
): Promise<{ number: string } | { why: string }> {
  const registered = await registration(fyo);
  if ('why' in registered) return registered;
  const { number } = registered;
  if (schemaName !== ModelNameEnum.SalesInvoice)
    return {
      why: `A simplified tax invoice is a sales invoice, and this is a ${schemaName}.`,
    };
  return { number };
}

/**
 * #120 print sweep 1 (the lead's judgement on S4-5): a GST-registered
 * Singapore company's Receipt (a Payment received, printModel's `titleOf`
 * 'Receipt') carries the company's GST registration number, which the From
 * block prints as "GST Reg. No." after the UEN, as on the tax invoice. IRAS
 * lets a business issue a receipt instead of a tax invoice to a customer
 * who isn't GST-registered [S2 §7.3.1–7.3.2]; the row isn't strictly
 * required. Registered as for the tax invoice (`registration`). Every other
 * print's model is unchanged, with no new key: a Payment (Pay), another
 * document, an unregistered or a non-Singapore company.
 */
export async function withSgPaymentReceipt(
  fyo: Fyo,
  model: PrintModel
): Promise<PrintModel> {
  if (model.schemaName !== ModelNameEnum.Payment || model.title !== 'Receipt')
    return model;
  const registered = await registration(fyo);
  if ('why' in registered) return model;
  return {
    ...model,
    sgPaymentReceipt: { gstRegistrationNumber: registered.number },
  };
}

/**
 * The print model with its Singapore tax invoice block, when it is one
 * (otherwise the same model, with no new key). `options.simplified` asks
 * for a simplified tax invoice, refused when IRAS doesn't allow one.
 * `keepsAddresses`: the document prints the addresses it was posted with
 * (printModel's keepsIssuedAddresses, where printedAddress decides).
 */
export async function withSgTaxInvoice(
  fyo: Fyo,
  doc: Doc,
  model: PrintModel,
  options: SgPrintOptions = {},
  keepsAddresses = false
): Promise<PrintModel> {
  const simplified = options.simplified === true;
  // #120 SG6b-2: the refusals are the one check's (sgSimplifiedCheck).
  if (simplified) {
    const check = await sgSimplifiedCheck(fyo, doc);
    if (!check.allowed)
      throw refuseSimplified(check.printCode, check.message, check.details);
  }
  const allowed = await eligibility(fyo, model.schemaName);
  if ('why' in allowed) return model;

  const stored = doc as Invoice;
  // Verifier S2-1 on SG7, and issue 120: read with the discounting it
  // posted with, or a draft with the discounting it will post with (the
  // F5's one reading, sgGstF5.ts asPosted), through a view.
  const invoice = await asPosted(stored);
  const items = (invoice.items ?? []) as Doc[];
  const afterTax = Boolean(invoice.discountAfterTax);
  const negative = Boolean(money(invoice.netTotal, fyo).isNegative());
  // #122: how the invoice's GST was worked out (Invoice.taxBaseWay): its
  // discounts and points came off each line's GST base ('spread'), or it
  // was saved before #122 and they didn't ('old').
  const taxBase = await invoice.loadTaxBase();
  const spread = taxBase.way === 'spread';

  // Each line: its code, its template's rate, its amount excluding GST.
  const lines: SgTaxInvoiceLine[] = [];
  /** Each line's amount excluding GST, as Money (by index). */
  const values: Money[] = [];
  /** Each line's GST base (#122: less its share of the discounts and points). */
  const bases: Money[] = [];
  for (const [i, item] of items.entries()) {
    const template = (item.tax as string | undefined) || '';
    const code = salesCodeOf(template);
    const { off, value, base } = lineFigures(invoice, item, i, taxBase);
    lines.push({
      line: i + 1,
      code,
      otherTemplate: template && !code ? template : null,
      kind: code ? KIND_OF[code] : 'none',
      rate: template ? await templateRate(invoice, template) : null,
      amount: moneyToString(value),
      discount: off.isZero() ? null : moneyToString(signedLike(off, negative)),
      discountPerUnit:
        off.isZero() ||
        !item.setItemDiscountAmount ||
        money(item.itemDiscountAmount, fyo).isZero()
          ? null
          : moneyToString(
              signedLike(money(item.itemDiscountAmount, fyo), negative)
            ),
    });
    values.push(value);
    bases.push(base);
  }

  // The discounts: an invoice-level one before GST, or every one after tax.
  // #122: a discount after tax carries its own GST, which the GST row
  // leaves out, so on an invoice posted since it is shown before GST at
  // what it posted, less that GST (getCarvedTotalDiscount).
  const linesTotal = sum(fyo, values);
  const before = !afterTax
    ? signedLike(invoice.getInvoiceDiscountAmount(), negative)
    : spread
    ? signedLike(invoice.getCarvedTotalDiscount(), negative)
    : zero(fyo);
  const after =
    afterTax && !spread
      ? signedLike(invoice.getTotalDiscount(), negative)
      : zero(fyo);

  // GST: the stored tax rows, by the rate of the lines' own templates.
  const taxes = sum(
    fyo,
    ((invoice.taxes ?? []) as Doc[]).map((t) => money(t.amount, fyo))
  );
  const rates = [
    ...new Set(
      lines.filter((l) => (l.rate ?? 0) > 0).map((l) => l.rate as number)
    ),
  ].sort((a, b) => b - a);
  const baseAt = (rate: number) =>
    sum(
      fyo,
      bases.filter((_, i) => (lines[i].rate ?? 0) === rate)
    );
  let gst: SgTaxInvoice['gst'];
  if (rates.length <= 1) {
    const rate = rates[0] ?? 0;
    gst = [
      { rate, base: moneyToString(baseAt(rate)), amount: moneyToString(taxes) },
    ];
  } else {
    const perLine = await lineGst(invoice);
    const parts = rates.map((rate) => ({
      rate,
      base: baseAt(rate),
      amount: invoice.roundToMinorUnit(
        sum(
          fyo,
          lines.filter((l) => l.rate === rate).map((l) => perLine[l.line - 1])
        )
      ),
    }));
    const residue = taxes.sub(
      sum(
        fyo,
        parts.map((p) => p.amount)
      )
    );
    const largest = parts.reduce((a, p) =>
      p.amount.abs().gt(a.amount.abs()) ? p : a
    );
    largest.amount = largest.amount.add(residue);
    gst = parts.map((p) => ({
      rate: p.rate,
      base: moneyToString(p.base),
      amount: moneyToString(p.amount),
    }));
  }

  const excluding = linesTotal.sub(before);
  const { kinds, netted, rounded } = await kindsOf(
    invoice,
    lines.map((l) => l.kind),
    values,
    bases,
    spread && !before.isZero() ? excluding : null
  );
  const including = excluding.add(taxes);
  const grandTotal = money(invoice.grandTotal, fyo);
  // Loyalty points redeemed (a sale's; the core refuses them on a return
  // and on a foreign-currency invoice): the stored grandTotal is the total
  // less any discount after tax less the points' value
  // (Invoice.getLPAddedBaseGrandTotal), the value the posting debits to the
  // loyalty expense account. Their row is that difference, so the chain
  // ends exactly at grandTotal.
  const points = Number(invoice.loyaltyPoints ?? 0);
  const redeems =
    !model.returnAgainst && Boolean(invoice.redeemLoyaltyPoints) && points > 0;
  const pointsOff = redeems ? including.sub(after).sub(grandTotal) : zero(fyo);
  // #120 SG9a: the customer's GST number; the Bill to prints it on every
  // tax invoice (Product/UX S3-2). Print sweep 2 (gstn follow-up 2): a
  // posted document's as signed at posting, or confirmed later by the
  // owner, never the party's now; a draft's, or a posted one's with none
  // stored, read live from the party (see
  // SgTaxInvoice.customerGstRegistrationNumber).
  const party = typeof invoice.party === 'string' ? invoice.party : '';
  const draft = model.status === 'draft';
  const signedGst = draft
    ? null
    : parseSnapshotGstNumber(stored.partyLegalRegistrationSnapshot);
  const customerGst =
    signedGst ??
    ((party
      ? String(
          (await fyo.getValue(ModelNameEnum.Party, party, 'taxId')) ?? ''
        ).trim()
      : '') ||
      null);
  const creditNote = model.returnAgainst
    ? {
        invoice: model.returnAgainst,
        date: dateToISO(
          await fyo.getValue(
            ModelNameEnum.SalesInvoice,
            model.returnAgainst,
            'date'
          )
        ),
      }
    : null;

  // Customer accounting (any SRCA-S line).
  const ca = lines.filter((l) => l.kind === 'customerAccounting');
  let customerAccounting: SgTaxInvoice['customerAccounting'] = null;
  /** Sweep 2: the date the rate is read on, when it is before 2019. */
  let before2019: string | null = null;
  /** Sweep 2 (A): this document's SRCA-S value in SGD, as compared. */
  let caSgd: Money | null = null;
  if (ca.length) {
    const value = sum(
      fyo,
      ca.map((l) => bases[l.line - 1])
    );
    // Sweep 2 (B1): the rate on the original invoice's date: an invoice's
    // own, a credit note's original's (its own if that can't be read).
    const own = dateToISO(invoice.date) ?? '';
    const rateDate = creditNote ? creditNote.date ?? own : own;
    const caRate = sgGstRateOn(rateDate);
    if (caRate === null) before2019 = rateDate;
    const gstOf = (m: Money) =>
      caRate === null
        ? null
        : moneyToString(roundHalfAwayFromZero(m.mul(caRate).div(100), 2));
    const sgdValue = inSgd(fyo, invoice, model.currency, value);
    caSgd = sgdValue ?? value;
    customerAccounting = {
      customerGstRegistrationNumber: customerGst,
      value: moneyToString(value),
      rate: caRate,
      gst: gstOf(value),
      sgd: sgdValue
        ? { value: moneyToString(sgdValue), gst: gstOf(sgdValue) }
        : null,
      mixed: ca.length < lines.length,
    };
  }
  // With a discount after tax or points, grandTotal is what is payable
  // after them. (Otherwise including is grandTotal; were it not, the
  // stored grandTotal still prints, as payable.) #120 SG9a: a
  // customer-accounting invoice always ends with the amount payable.
  const payable =
    (afterTax && !spread) ||
    redeems ||
    !including.eq(grandTotal) ||
    customerAccounting
      ? grandTotal
      : null;

  // The lacks, in the contract's order.
  const lacks: SgTaxInvoiceLack[] = [];
  // A posted invoice keeping the addresses it was posted with (#50): adding
  // one now won't reach this print, so the way out is a credit note (for a
  // credit note, the accountant).
  const fixed = keepsAddresses;
  const words = model.returnAgainst
    ? ADDRESS_TEXTS.creditNote
    : ADDRESS_TEXTS.invoice;
  if (!model.company.address?.lines.length)
    lacks.push(
      lack(
        'SG_TAX_INVOICE_NO_COMPANY_ADDRESS',
        fixed ? words.companyFixed : words.company,
        { fixed }
      )
    );
  // IRAS doesn't ask a simplified tax invoice for the customer's address.
  if (!simplified && model.party && !model.party.address?.lines.length)
    lacks.push(
      lack(
        'SG_TAX_INVOICE_NO_PARTY_ADDRESS',
        fixed
          ? words.partyFixed(model.party.name)
          : words.party(model.party.name),
        { party: model.party.name, fixed }
      )
    );
  // #120 SG9a (c): a customer-accounting tax invoice shows the customer's
  // GST number [S23 6.2]; after the customer's address. Print sweep 2: its
  // words by what the print reads (noPartyGstNumber); never `fixed`, since
  // it arises only where the number is read as it is now. Sweep 4b: a
  // posted one the owner's confirm page lists names that page too. Sweep 5
  // (L26): and says so in `confirmPage`, for the print page's own words.
  if (
    customerAccounting &&
    !customerAccounting.customerGstRegistrationNumber &&
    model.party
  ) {
    const confirmPage =
      !draft &&
      !!stored.name &&
      (await onConfirmPage(fyo, model.party.name, {
        name: stored.name,
        cancelled: Boolean(stored.cancelled),
        tillSession: stored.tillSession,
      }));
    lacks.push({
      ...lack(
        'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER',
        noPartyGstNumber(
          model.party.name,
          draft,
          Boolean(model.returnAgainst || stored.isReturn),
          confirmPage
        ),
        { party: model.party.name }
      ),
      confirmPage,
    });
  }
  const uncoded = lines.filter((l) => !l.code).map((l) => l.line);
  if (uncoded.length) {
    lacks.push(
      lack('SG_TAX_INVOICE_UNCODED_LINES', uncodedText(uncoded, draft), {
        lines: uncoded,
        draft,
      })
    );
  }
  // task rsn: only a note stored without a reason still lacks one.
  if (creditNote && !model.returnReason)
    lacks.push(lack('SG_CREDIT_NOTE_NO_REASON', NO_REASON));
  // Only an invoice saved before #122 charged GST before its discounts.
  // S4-5: a credit note returning all of such an invoice reverses exactly
  // the GST it charged (the two net to zero), so it lacks nothing here; a
  // partial return keeps the lack.
  if (
    !spread &&
    (!before.isZero() || !after.isZero()) &&
    !(creditNote && (await returnsWholeInvoice(fyo, stored)))
  )
    lacks.push(
      lack(
        'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT',
        creditNote ? CN_GST_BEFORE_DISCOUNT : GST_BEFORE_DISCOUNT
      )
    );
  // #120 SG9a: IRAS suggests a separate tax invoice for the goods under
  // customer accounting [S23]; a warning for the agent, never a lack the
  // page words.
  if (customerAccounting?.mixed && !creditNote)
    lacks.push(
      lack(
        'SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED',
        customerAccountingMixed(model.name)
      )
    );
  // Sweep 2 (B1): before customer accounting began, no rate is stated;
  // for the agent only.
  if (customerAccounting && before2019 !== null)
    lacks.push(
      lack(
        'SG_CUSTOMER_ACCOUNTING_BEFORE_2019',
        customerAccountingBefore2019(
          model.name,
          creditNote?.invoice ?? null,
          before2019
        )
      )
    );
  // Sweep 2 (A, the lead's L18): a credit note, a draft being printed or
  // posted (a cancelled one counts for nothing), that leaves its
  // original's SRCA-S value at S$10,000 or less; a warning, never a
  // refusal, for the agent only. Not when nothing is left (0.00 or
  // less): the whole sale is credited, which is what IRAS asks first.
  // #120 ca-threshold: the rule is sgCustomerAccountingBelowThreshold's,
  // shared with the InvoiceNow preparation; this print's own SRCA-S value
  // is what it compares.
  const below = await sgCustomerAccountingBelowThreshold(fyo, stored, caSgd);
  if (below)
    lacks.push(
      lack(
        'SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD',
        customerAccountingBelowThreshold(below.invoice, below.remainingText)
      )
    );

  const sgTaxInvoice: SgTaxInvoice = {
    gstRegistrationNumber: allowed.number,
    customerGstRegistrationNumber: customerGst,
    simplified,
    lines,
    kinds,
    totalBeforeDiscount: netted ? moneyToString(linesTotal) : null,
    kindsRounded: rounded,
    discount: !before.isZero()
      ? { amount: moneyToString(before), applies: 'beforeGst' }
      : !after.isZero()
      ? { amount: moneyToString(after), applies: 'afterTax' }
      : null,
    loyalty: redeems ? { points, amount: moneyToString(pointsOff) } : null,
    gst,
    totals: {
      excludingGst: moneyToString(excluding),
      gst: moneyToString(taxes),
      includingGst: moneyToString(including),
      amountPayable: payable ? moneyToString(payable) : null,
    },
    sgd: await sgdOf(fyo, invoice, model, afterTax && !spread),
    creditNote,
    customerAccounting,
    lacks,
  };
  return {
    ...model,
    // IRAS: the words "tax invoice"; a credit note keeps its own title.
    title: model.returnAgainst ? model.title : 'Tax Invoice',
    // SG6b-2 (Product/UX S3-1): the company's UEN is labelled "UEN" in every
    // language, as in en. vi's "Mã số thuế (UEN)" and pl's "Numer podatkowy
    // (UEN)", beside "GST Reg. No.", read as the GST number. Only the tax
    // invoice's: every other print keeps taxIdLabel's.
    taxIdLabel: 'UEN',
    sgTaxInvoice,
  };
}
