/**
 * Printing (#6), the agent side, read-only:
 * - `get_print_data`: the print model (agent-tools/print/printModel.ts), the
 *   stored values a PDF of the document shows;
 * - `print_document`: the PDF itself (agent-tools/print/pdfEngine.ts), as
 *   base64 with its size, page count and SHA-256, and the model it drew.
 * - `print_till_receipt` (#21): a till sale's 80 mm receipt
 *   (print/tillReceiptModel.ts, print/receipt.ts).
 * Nothing is written: a PDF is made on request and not stored.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import path from 'path';
import { getPdfEngine } from '../print/pdfEngine';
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
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const input = s.object({
  schemaName: s.enum(PRINTABLE, 'SalesInvoice, PurchaseInvoice or Payment.'),
  name: s.string({ max: 200, description: 'The document name.' }),
});

export const getPrintDataTool: ReadTool = {
  name: 'get_print_data',
  kind: 'read',
  description:
    "What a sales invoice, purchase invoice (credit and debit notes included) or payment prints: its stored values only (lines, taxes, totals at the currency's minor unit; never recomputed), the company's and party's name, tax ID, email, phone and address with its printable lines, and `watermark`: DRAFT for a draft, CANCELLED for a cancelled document, null once submitted. Unknown document NOT_FOUND on name.",
  input,
  async run(ctx, i: InferShape<typeof input.shape>) {
    return printModel(ctx.fyo, i.schemaName, i.name);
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
  fontDirs = dataFontDirs(fyo)
): Promise<PrintedPdf> {
  const model = await printModel(fyo, schemaName, name, field);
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
    'A PDF of a sales invoice, purchase invoice (credit and debit notes included) or payment, drawn from its stored values (get_print_data) and nothing else: base64 in `pdfBase64`, with fileName, bytes, pages and sha256. A draft is watermarked DRAFT and a cancelled document CANCELLED. Nothing is stored or posted. Text the bundled font (Noto Sans: Latin, Vietnamese, Greek, Cyrillic) cannot show, such as Japanese, Chinese or Korean, needs a TrueType font in the data folder’s fonts/; without one the document is refused (FONT_MISSING, naming the characters and the font to add), never printed with blank boxes. Unknown document NOT_FOUND on name.',
  input,
  async run(ctx, i: InferShape<typeof input.shape>) {
    return printPdf(ctx.fyo, i.schemaName, i.name);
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
        'The cash the customer handed over, when the sale was paid in cash (not stored by the core): the cash payments then show as tendered, with the change. Not less than the cash paid.',
    })
  ),
});

export const printTillReceiptTool: ReadTool = {
  name: 'print_till_receipt',
  kind: 'read',
  description:
    "The 80 mm receipt of a till sale (#21): a PDF (base64 in `pdfBase64`, with fileName, bytes and sha256) and its model. It shows the invoice's own number (the one that posts), the session, the time, the lines, discounts, coupon and loyalty as the invoice holds them, the taxes and total, and the session's payments against it (split tender: one line per method; with cashTendered, cash as tendered and the change). No DRAFT mark, and never called a tax or VAT invoice: it says it is not one, and in Vietnam that the VAT invoice (e-invoice) is issued separately. en/vi/pl. Refused: a sales invoice without tillSession (NOT_A_TILL_SALE; use print_document), a cancelled one (CONFLICT), cashTendered on a refund, without cash, below the cash paid, or when the cash payment also pays another sale (PAYMENT_SHARED: print without it). Nothing is stored or posted.",
  input: receiptInput,
  async run(ctx, i: InferShape<typeof receiptInput.shape>) {
    return tillReceiptPdf(ctx.fyo, i.invoice, {
      language: i.language,
      cashTendered: i.cashTendered,
    });
  },
};
