/**
 * Printing (#6), the agent side, read-only:
 * - `get_print_data`: the print model (agent-tools/print/printModel.ts), the
 *   stored values a PDF of the document shows;
 * - `print_document`: the PDF itself (agent-tools/print/pdfEngine.ts), as
 *   base64 with its size, page count and SHA-256, and the model it drew.
 * - `print_till_receipt` (#21): a till sale's 80 mm receipt
 *   (print/tillReceiptModel.ts, print/receipt.ts).
 * - `print_party_statement` (#45): a party's statement as an A4 PDF
 *   (print/statementPdf.ts).
 * Nothing is written: a PDF is made on request and not stored.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import path from 'path';
import { copyFileName, PrintedCopy, printedCopy } from '../print/copyStamp';
import { getPdfEngine } from '../print/pdfEngine';
import { PRINT_LANGUAGES, PrintLanguage } from '../print/language';
import {
  PRINTABLE,
  Printable,
  PrintModel,
  printModel,
} from '../print/printModel';
import { RECEIPT_LANGUAGES, renderReceipt } from '../print/receipt';
import { SgTaxInvoiceLack } from '../print/sgTaxInvoice';
import {
  TillReceipt,
  TillReceiptOptions,
  tillReceiptModel,
} from '../print/tillReceiptModel';
import {
  STATEMENT_LANGUAGES,
  StatementLanguage,
  StatementPrintModel,
  renderStatement,
  statementPrintModel,
} from '../print/statementPdf';
import { openAmountsInDoubt } from '../openAmountsList';
import { fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const input = s.object({
  schemaName: s.enum(
    PRINTABLE,
    'SalesInvoice, PurchaseInvoice, Payment, SalesOrder (printed as an order confirmation) or PurchaseOrder.'
  ),
  name: s.string({ max: 200, description: 'The document name.' }),
  language: s.optional(
    s.enum(
      PRINT_LANGUAGES,
      "The labels' language: en, vi or pl. Default: the company country's (Vietnam vi, Poland pl, otherwise en)."
    )
  ),
});

export const getPrintDataTool: ReadTool = {
  name: 'get_print_data',
  kind: 'read',
  description:
    "What a sales invoice, purchase invoice (credit and debit notes included) or payment prints: its stored values only (lines, taxes, totals at the currency's minor unit; never recomputed; tax rows one per account and rate, a stored row whose lines are at different rates given as its parts from the lines, adding up to it), the company's and party's name, tax ID, email, phone and address with its printable lines, a payment with a write-off (#262) has `payment.money` { paymentType, moved, writtenOff, settled }: `moved` is the money received or paid and the paper's main amount, while `payment.amount` is what it settles: say `money.moved`, never `payment.amount`, as what was received or paid (every other payment has no `money`, and its `payment.amount` is the money), and `watermark`: DRAFT for a draft, CANCELLED for a cancelled document, null once submitted. A Singapore GST-registered company's sales invoice or credit note (#120 SG6) is a tax invoice: its title is \"Tax Invoice\" (a credit note keeps \"Credit Note\"), and `sgTaxInvoice` holds what its paper adds (the GST registration number, each line's code and amount excluding GST (its discount before GST, and `discountPerUnit` when that discount is given as an amount off each unit), the kinds when they mix (with a discount before GST, each less its share of it, and `totalBeforeDiscount` the lines' sum before it; null otherwise), GST per rate with its base, the three totals, any discount and where it applies, the SGD totals of a foreign-currency invoice, the credited invoice's number and date; #120 SG9a: `customerAccounting` for an invoice with an SRCA-S line, customer accounting, with the customer's GST registration number (a posted document's as recorded at posting or confirmed later by the owner, never the customer's now; a draft's, or a posted one's with none recorded, from its Tax ID as it is now), the SRCA-S lines' value and the GST the customer accounts for, at the rate on the original invoice's date (7% 2019–2022, 8% 2023, 9% from 2024; none before 2019), also in SGD on a foreign-currency invoice) and `lacks`, what it still lacks (print_document's `warnings`, with SG_TAX_INVOICE_NO_PARTY_GST_NUMBER's `confirmPage`: true when the owner's page Confirm older invoices’ UEN lists the posted document, else false); every other print has no `sgTaxInvoice`. Such a company's receipt (a payment received) has `sgPaymentReceipt`, the company's GST registration number, which prints as \"GST Reg. No.\" after its UEN; every other print has none. A Vietnamese company's payment printed in Vietnamese has `vnPaymentPaper`: its `title` as printed (\"Phiếu thu\" or \"Phiếu chi\" only when the money moved on a cash account, `movedOn`: call a bank payment by its own title, never a phiếu), the money that moved in words, the accounts, the reason and who signs; every other print has none. Unknown document NOT_FOUND on name.",
  input,
  async run(ctx, i: InferShape<typeof input.shape>) {
    return printModel(ctx.fyo, i.schemaName, i.name, 'name', i.language);
  },
};

/**
 * The data directory's `fonts/` folder (next to the company file), where a
 * font for Japanese, Chinese or Korean text goes. None for an in-memory
 * database.
 */
export function dataFontDirs(fyo: Fyo): string[] {
  const file = fyo.db.dbPath;
  return file && file !== ':memory:'
    ? [path.join(path.dirname(file), 'fonts')]
    : [];
}

/** How a PDF of this company is made: its fonts, and whether it is a copy. */
export async function printOptions(
  fyo: Fyo,
  fontDirs = dataFontDirs(fyo)
): Promise<{ fontDirs: string[]; copy: PrintedCopy | null }> {
  return { fontDirs, copy: await printedCopy(fyo) };
}

export interface PrintedPdf {
  fileName: string;
  contentType: 'application/pdf';
  bytes: number;
  pages: number;
  sha256: string;
  watermark: PrintModel['watermark'];
  engine: string;
  fonts: string[];
  pdfBase64: string;
  print: PrintModel;
  /**
   * issue 120 SG6: what a Singapore tax invoice still lacks, for the paper
   * printed (a simplified one doesn't need the customer's address); [] for
   * every other print.
   */
  warnings: SgTaxInvoiceLack[];
}

export async function printPdf(
  fyo: Fyo,
  schemaName: Printable,
  name: string,
  field = 'name',
  fontDirs = dataFontDirs(fyo),
  language?: PrintLanguage,
  options: { simplified?: boolean } = {}
): Promise<PrintedPdf> {
  const model = await printModel(
    fyo,
    schemaName,
    name,
    field,
    language,
    options
  );
  const engine = getPdfEngine();
  const made = await printOptions(fyo, fontDirs);
  const out = await engine.render(model, made);
  const buffer = Buffer.from(out.bytes);
  const safe = model.name.replace(/[^A-Za-z0-9._-]+/g, '-');
  // issue 120 SG6b-2: the simplified paper has its own name, the watermark
  // after it ("SINV-1001-simplified-DRAFT.pdf"); the full paper's is as before.
  const paper = model.sgTaxInvoice?.simplified ? '-simplified' : '';
  return {
    fileName: copyFileName(
      made.copy,
      `${safe}${paper}${model.watermark ? `-${model.watermark}` : ''}.pdf`
    ),
    contentType: 'application/pdf',
    bytes: buffer.length,
    pages: out.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    watermark: model.watermark,
    engine: engine.id,
    fonts: out.fonts,
    pdfBase64: buffer.toString('base64'),
    print: model,
    warnings: model.sgTaxInvoice?.lacks ?? [],
  };
}

/** print_document's input: get_print_data's, and `simplified` (#120 SG6). */
const printDocumentInput = s.object({
  ...input.shape,
  simplified: s.optional(
    s.boolean(
      'A Singapore GST-registered company only: a simplified tax invoice (IRAS, for a total of S$1,000 or less including GST), its lines without amounts and "Price payable includes GST" under the total. Default false.'
    )
  ),
});

export const printDocumentTool: ReadTool = {
  name: 'print_document',
  kind: 'read',
  description:
    'A PDF of a sales invoice, purchase invoice (credit and debit notes included) or payment, drawn from its stored values (get_print_data) and nothing else: base64 in `pdfBase64`, with fileName, bytes, pages and sha256. A draft is watermarked DRAFT and a cancelled document CANCELLED. The labels are in `language` (en, vi or pl), by default the company language (#59). Nothing is stored or posted. Text the bundled font (Noto Sans: Latin, Vietnamese, Greek, Cyrillic) cannot show, such as Japanese, Chinese or Korean, needs a TrueType font in the data folder’s fonts/; without one the document is refused (FONT_MISSING, naming the characters and the font to add), never printed with blank boxes. Unknown document NOT_FOUND on name. A Singapore GST-registered company’s sales invoice prints as a tax invoice (#120 SG6): "Tax Invoice" (a credit note stays "Credit Note" and names the invoice it credits, with its date), "GST Reg. No." under the UEN, the customer’s GST registration number as its "GST Reg. No." with no other tax id row for it (#120 SG9a S3-2): a posted invoice’s or credit note’s as recorded when it was posted (or as the owner confirmed it later from the original invoice), never the customer’s now; a draft’s, or a posted one’s with none recorded (posted before Pacioli recorded it, or for a customer with none then), the customer’s Tax ID as it is now; none when there is none, each line’s amount excluding GST and its GST treatment and code (SRLVG standard-rated as SR; SRCA-S "Customer accounting"), with its discount before GST under it (one given as an amount: the amount off each unit, “Discount {amount} per unit”), the subtotals by kind when kinds mix (with a discount before GST: “Total before discount” and the discount first, then each kind less its share, set in), GST per rate (with its base when kinds mix), the totals excluding and including GST, and for a foreign-currency invoice the totals in SGD at its stored rate. An invoice with an SRCA-S line (customer accounting, #120 SG9a) has no total including GST (in the SGD block either), ends with the amount payable, and states “Sale made under customer accounting. Customer to account for GST of {amount}.” (the SRCA-S lines’ value at the rate on the original invoice’s date: 7% 2019–2022, 8% 2023, 9% from 2024; no statement before 2019; in SGD on a foreign-currency invoice); a credit note states “Customer accounting: Customer to account for output tax adjustment of -{amount} to IRAS.” instead. No statement prints when that GST is 0.00. `simplified: true` prints a simplified tax invoice (lines without amounts, the total including GST and "Price payable includes GST"), saved as `<number>-simplified.pdf` (a draft’s `<number>-simplified-DRAFT.pdf`); refused, with details.printCode, for anything but a Singapore GST-registered company’s sales invoice, for a credit note, or for an invoice in a currency other than SGD, whose tax invoice must show its totals in SGD (SG_SIMPLIFIED_NOT_ALLOWED), a total over S$1,000 including GST (SG_SIMPLIFIED_OVER_LIMIT), a line that isn’t standard-rated (SR or SRLVG), since the paper says the whole price includes GST: ZR, ES33, ESN33, OS or SRCA-S (SG_SIMPLIFIED_NOT_STANDARD_RATED, details.lines [{line, code}]), or a line with no Singapore GST code, no tax or another template (SG_SIMPLIFIED_UNCODED_LINES, details.lines, 1-based); checked in that order, details.reason foreign_currency for the currency. `warnings`: what the paper printed still lacks (a simplified one doesn’t need the customer’s address), never drawn on it (SG_TAX_INVOICE_NO_COMPANY_ADDRESS, SG_TAX_INVOICE_NO_PARTY_ADDRESS (party), SG_TAX_INVOICE_NO_PARTY_GST_NUMBER (party: an SRCA-S invoice or credit note that prints no customer’s GST registration number, never a posted one with one recorded; set_party_gst_registration_number adds it to the customer, which reaches the print of a draft (posting then records it) and of a posted one with none recorded; for a posted one the owner’s page Confirm older invoices’ UEN lists (no stored identity, dated from 1 November 2025, not cancelled, not a till sale, no prepared InvoiceNow file), the text also names that page, /invoicenow/confirm?party=<party>, where the owner confirms the number from the original document, with the customer’s UEN, and Pacioli then keeps it with the document for its print and InvoiceNow file (an agent can’t); confirmPage: true exactly when the text names that page, false otherwise, also when the page’s read fails), SG_TAX_INVOICE_UNCODED_LINES (lines, draft), SG_CREDIT_NOTE_NO_REASON, SG_TAX_INVOICE_GST_BEFORE_DISCOUNT, SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED (an invoice mixing SRCA-S lines with others: IRAS suggests a separate tax invoice for them; valid as printed), SG_CUSTOMER_ACCOUNTING_BEFORE_2019 (SRCA-S on a sale dated before customer accounting began, 1 Jan 2019: no statement), SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD (a credit note that brings the invoice under customer accounting to S$10,000 or less before GST, short of crediting all of it: check with the accountant before sending)), each with `text` naming the way out and `fixed`: true for an address lack on a posted invoice that keeps the addresses it was posted with, so adding the address won’t change this print (correct it with a credit note and a new invoice), never for the GST number’s; [] for every other print.',
  input: printDocumentInput,
  async run(ctx, i: InferShape<typeof printDocumentInput.shape>) {
    return printPdf(
      ctx.fyo,
      i.schemaName,
      i.name,
      'name',
      dataFontDirs(ctx.fyo),
      i.language,
      { simplified: i.simplified }
    );
  },
};

/* ------------------------------------------------------------------ */
/* #21: the till receipt                                               */
/* ------------------------------------------------------------------ */

export interface PrintedReceipt {
  fileName: string;
  contentType: 'application/pdf';
  bytes: number;
  pages: number;
  sha256: string;
  fonts: string[];
  pdfBase64: string;
  receipt: TillReceipt;
}

export async function tillReceiptPdf(
  fyo: Fyo,
  invoice: string,
  options: TillReceiptOptions = {},
  fontDirs = dataFontDirs(fyo)
): Promise<PrintedReceipt> {
  const model = await tillReceiptModel(fyo, invoice, options);
  const made = await printOptions(fyo, fontDirs);
  const out = await renderReceipt(model, made);
  const buffer = Buffer.from(out.bytes);
  const safe = model.number.replace(/[^A-Za-z0-9._-]+/g, '-');
  return {
    fileName: copyFileName(made.copy, `receipt-${safe}.pdf`),
    contentType: 'application/pdf',
    bytes: buffer.length,
    pages: out.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    fonts: out.fonts,
    pdfBase64: buffer.toString('base64'),
    receipt: model,
  };
}

export const receiptInput = s.object({
  invoice: s.string({
    max: 200,
    description: 'The till sale: its SalesInvoice (a return too), by name.',
  }),
  language: s.optional(
    s.enum(
      RECEIPT_LANGUAGES,
      "en, vi or pl; default the company country's (Vietnam vi, Poland pl, else en)."
    )
  ),
  cashTendered: s.optional(
    s.money({
      description:
        "Not needed: the receipt reads the cash tendered stored on the sale's cash payment and shows the change. If given, it must equal the stored value (refused otherwise). Only for a sale whose payment stores none (recorded before the sale route stored it) does a given value show, not less than the cash paid.",
    })
  ),
});

export const printTillReceiptTool: ReadTool = {
  name: 'print_till_receipt',
  kind: 'read',
  description:
    "The 80 mm receipt of a till sale (#21): a PDF (base64 in `pdfBase64`, with fileName, bytes and sha256) and its model. It shows the invoice's own number (the one that posts), the session, the time, the lines, discounts, coupon and loyalty as the invoice holds them (a line's discount is the invoice's own for that line, as posting takes it: an amount off each unit times the quantity, or its percentage of the line, of the line with tax when the discount is after tax), the taxes and total, and the session's payments against it (split tender: one line per method; cash as tendered with the change when the cash payment stores cashTendered, on every reprint). No DRAFT mark, and never called a tax or VAT invoice: it says it is not one, and in Vietnam that the VAT invoice (e-invoice) is issued separately. en/vi/pl. Refused: a sales invoice without tillSession (NOT_A_TILL_SALE; use print_document), a cancelled one (CONFLICT), a cashTendered that disagrees with the stored value, on a refund, without cash, or when the cash payment also pays another sale (PAYMENT_SHARED: print without it). Nothing is stored or posted.",
  input: receiptInput,
  async run(ctx, i: InferShape<typeof receiptInput.shape>) {
    return tillReceiptPdf(ctx.fyo, i.invoice, {
      language: i.language,
      cashTendered: i.cashTendered,
    });
  },
};

/* ------------------------------------------------------------------ */
/* #45: a party's statement as a PDF                                   */
/* ------------------------------------------------------------------ */

export interface PrintedStatement {
  fileName: string;
  contentType: 'application/pdf';
  bytes: number;
  pages: number;
  sha256: string;
  fonts: string[];
  pdfBase64: string;
  statement: StatementPrintModel;
}

export async function statementPdf(
  fyo: Fyo,
  input: {
    party: string;
    fromDate: string;
    toDate: string;
    side?: 'receivable' | 'payable';
    language?: StatementLanguage;
  },
  fontDirs = dataFontDirs(fyo)
): Promise<PrintedStatement> {
  if (input.toDate < input.fromDate)
    throw fieldError(
      'toDate',
      `must be on or after fromDate (${input.fromDate})`
    );
  const model = await statementPrintModel(fyo, input);
  const made = await printOptions(fyo, fontDirs);
  const out = await renderStatement(model, made);
  const buffer = Buffer.from(out.bytes);
  // verifier-2 r22 note 2: diacritics folded first ("Khách Hàng" →
  // "Khach-Hang"), then anything else outside [A-Za-z0-9._-] → "-".
  const safe = model.party.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9._-]+/g, '-');
  return {
    fileName: copyFileName(
      made.copy,
      `statement-${safe}-${model.fromDate}-${model.toDate}.pdf`
    ),
    contentType: 'application/pdf',
    bytes: buffer.length,
    pages: out.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    fonts: out.fonts,
    pdfBase64: buffer.toString('base64'),
    statement: model,
  };
}

const statementInput = s.object({
  party: s.string({ max: 200, description: 'The customer or supplier.' }),
  fromDate: s.date('First day (inclusive).'),
  toDate: s.date(
    'Last day (inclusive): the closing balance and the ageing date.'
  ),
  side: s.optional(
    s.enum(
      ['receivable', 'payable'] as const,
      "Which side, for a party that is both; default the party's role."
    )
  ),
  language: s.optional(
    s.enum(
      STATEMENT_LANGUAGES,
      "en, vi or pl; default the company country's (Vietnam vi, Poland pl, else en)."
    )
  ),
});

export const printPartyStatementTool: ReadTool = {
  name: 'print_party_statement',
  kind: 'read',
  description:
    "A customer's or supplier's statement of account (#45) as an A4 PDF: the statement get_party_statement gives (unchanged), drawn with the company and the party, the period, the opening balance, each line with its running balance (a payment with a write-off, #262, is two lines: the money, then \"Difference closed\"), the closing balance, the open items by due date (date, due date, days overdue, outstanding; their total is the ageing total) and the ageing table. en/vi/pl, in the company's number format. Returns pdfBase64 with fileName, bytes, pages and sha256, and the print model. Where `statement.underReview` names notes, their total is wrong or unknown (get_note_totals) and the paper says that the balance may change; `statement.correctedLater` names those corrected after toDate, whose correction the balance doesn't have, and the paper says that too. Tell the Human before it is sent. With `openAmountsInDoubt` (get_open_amounts) the paper says nothing, but tell the Human its words before it is sent. Nothing is stored or posted. Refusals as get_party_statement's (an unknown party NOT_FOUND), and FONT_MISSING for text the fonts cannot draw.",
  input: statementInput,
  async run(ctx, i: InferShape<typeof statementInput.shape>) {
    const printed = await statementPdf(ctx.fyo, i);
    // Issue 416: beside the paper, whose figures are right, and not on it.
    const { party, toDate } = printed.statement;
    return {
      ...printed,
      ...(await openAmountsInDoubt(ctx.fyo, toDate, party.name, i.side)),
    };
  },
};
