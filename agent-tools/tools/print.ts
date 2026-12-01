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
import { getPdfEngine } from '../print/pdfEngine';
import { PRINT_LANGUAGES, PrintLanguage } from '../print/language';
import {
  PRINTABLE,
  Printable,
  PrintModel,
  printModel,
} from '../print/printModel';
import { RECEIPT_LANGUAGES, renderReceipt } from '../print/receipt';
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
    "What a sales invoice, purchase invoice (credit and debit notes included) or payment prints: its stored values only (lines, taxes, totals at the currency's minor unit; never recomputed), the company's and party's name, tax ID, email, phone and address with its printable lines, and `watermark`: DRAFT for a draft, CANCELLED for a cancelled document, null once submitted. Unknown document NOT_FOUND on name.",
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
}

export async function printPdf(
  fyo: Fyo,
  schemaName: Printable,
  name: string,
  field = 'name',
  fontDirs = dataFontDirs(fyo),
  language?: PrintLanguage
): Promise<PrintedPdf> {
  const model = await printModel(fyo, schemaName, name, field, language);
  const engine = getPdfEngine();
  const out = await engine.render(model, { fontDirs });
  const buffer = Buffer.from(out.bytes);
  const safe = model.name.replace(/[^A-Za-z0-9._-]+/g, '-');
  return {
    fileName: `${safe}${model.watermark ? `-${model.watermark}` : ''}.pdf`,
    contentType: 'application/pdf',
    bytes: buffer.length,
    pages: out.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    watermark: model.watermark,
    engine: engine.id,
    fonts: out.fonts,
    pdfBase64: buffer.toString('base64'),
    print: model,
  };
}

export const printDocumentTool: ReadTool = {
  name: 'print_document',
  kind: 'read',
  description:
    'A PDF of a sales invoice, purchase invoice (credit and debit notes included) or payment, drawn from its stored values (get_print_data) and nothing else: base64 in `pdfBase64`, with fileName, bytes, pages and sha256. A draft is watermarked DRAFT and a cancelled document CANCELLED. The labels are in `language` (en, vi or pl), by default the company language (#59). Nothing is stored or posted. Text the bundled font (Noto Sans: Latin, Vietnamese, Greek, Cyrillic) cannot show, such as Japanese, Chinese or Korean, needs a TrueType font in the data folder’s fonts/; without one the document is refused (FONT_MISSING, naming the characters and the font to add), never printed with blank boxes. Unknown document NOT_FOUND on name.',
  input,
  async run(ctx, i: InferShape<typeof input.shape>) {
    return printPdf(
      ctx.fyo,
      i.schemaName,
      i.name,
      'name',
      dataFontDirs(ctx.fyo),
      i.language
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
  const out = await renderReceipt(model, { fontDirs });
  const buffer = Buffer.from(out.bytes);
  const safe = model.number.replace(/[^A-Za-z0-9._-]+/g, '-');
  return {
    fileName: `receipt-${safe}.pdf`,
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
    "The 80 mm receipt of a till sale (#21): a PDF (base64 in `pdfBase64`, with fileName, bytes and sha256) and its model. It shows the invoice's own number (the one that posts), the session, the time, the lines, discounts, coupon and loyalty as the invoice holds them, the taxes and total, and the session's payments against it (split tender: one line per method; cash as tendered with the change when the cash payment stores cashTendered, on every reprint). No DRAFT mark, and never called a tax or VAT invoice: it says it is not one, and in Vietnam that the VAT invoice (e-invoice) is issued separately. en/vi/pl. Refused: a sales invoice without tillSession (NOT_A_TILL_SALE; use print_document), a cancelled one (CONFLICT), a cashTendered that disagrees with the stored value, on a refund, without cash, or when the cash payment also pays another sale (PAYMENT_SHARED: print without it). Nothing is stored or posted.",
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
  const out = await renderStatement(model, { fontDirs });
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
    fileName: `statement-${safe}-${model.fromDate}-${model.toDate}.pdf`,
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
    "A customer's or supplier's statement of account (#45) as an A4 PDF: the statement get_party_statement gives (unchanged), drawn with the company and the party, the period, the opening balance, each line with its running balance, the closing balance, the open items by due date (date, due date, days overdue, outstanding; their total is the ageing total) and the ageing table. en/vi/pl, in the company's number format. Returns pdfBase64 with fileName, bytes, pages and sha256, and the print model. Nothing is stored or posted. Refusals as get_party_statement's (an unknown party NOT_FOUND), and FONT_MISSING for text the fonts cannot draw.",
  input: statementInput,
  async run(ctx, i: InferShape<typeof statementInput.shape>) {
    return statementPdf(ctx.fyo, i);
  },
};
