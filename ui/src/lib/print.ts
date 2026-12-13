/**
 * #6 printing: `GET /api/view/print/:schemaName/:name` (approver token)
 * gives the PDF as base64 with its fileName, bytes, pages and sha256. The
 * page saves it; nothing is stored. A draft prints watermarked DRAFT. No
 * Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts). issue 120 SG6:
 * a Singapore tax invoice's answer also says what it still lacks
 * (`warnings`; ui/tests/testSgTaxInvoicePage120.spec.ts). issue 120
 * SG6b-2: `?simplified=true` prints the simplified tax invoice, offered by
 * the document view (ui/tests/testSgSimplifiedPrint120.spec.ts).
 */
import type { ApiError } from './api';
import { isOrderSchema } from './orders';

export interface PrintResult {
  fileName: string;
  contentType: string;
  bytes: number;
  pages: number;
  sha256: string;
  watermark: string | null;
  pdfBase64: string;
  /**
   * issue 120 SG6: what a Singapore tax invoice still lacks; [] for every
   * other print. Optional: an older server's answer has none.
   */
  warnings?: SgTaxInvoiceLack[];
  /**
   * issue 120 SG6: the print's model (the server's PrintModel), as far as
   * the page reads it: a credit note's `returnAgainst` is the invoice it
   * credits, null for an invoice. Optional: an older answer has none.
   */
  print?: { returnAgainst?: string | null };
}

/**
 * issue 120 SG6: the codes of what a Singapore tax invoice lacks, in the
 * order the server lists them (agent-tools/print/sgTaxInvoice.ts; the UI
 * keeps its own copy and never imports agent-tools code).
 */
export const SG_TAX_INVOICE_LACKS = [
  'SG_TAX_INVOICE_NO_COMPANY_ADDRESS',
  'SG_TAX_INVOICE_NO_PARTY_ADDRESS',
  // Issue 120 SG9a part 2: an SRCA-S invoice's customer has no GST number.
  'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER',
  'SG_TAX_INVOICE_UNCODED_LINES',
  'SG_CREDIT_NOTE_NO_REASON',
  'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT',
] as const;
export type SgTaxInvoiceLackCode = typeof SG_TAX_INVOICE_LACKS[number];

/** issue 120 SG6: one thing a Singapore tax invoice lacks. */
export interface SgTaxInvoiceLack {
  code: SgTaxInvoiceLackCode;
  /** English, for the agent: the page never shows it (it words the code). */
  text: string;
  /** SG_TAX_INVOICE_UNCODED_LINES: the lines' numbers, 1-based, in order. */
  lines: number[];
  /** NO_PARTY_ADDRESS and NO_PARTY_GST_NUMBER: the party's name; else null. */
  party: string | null;
  /** SG_TAX_INVOICE_UNCODED_LINES: a draft (the way out differs). */
  draft: boolean;
  /**
   * NO_COMPANY_ADDRESS and NO_PARTY_ADDRESS: posted, keeping the addresses
   * it was posted with (issue 50's snapshot), so adding the address now
   * won't change this print. Missing in an answer (an earlier server's):
   * false.
   */
  fixed?: boolean;
}

/** issue 120 SG6: whether the print is a credit note (its model says so). */
export function isCreditNotePrint(p: Pick<PrintResult, 'print'>): boolean {
  const against = p.print?.returnAgainst;
  return typeof against === 'string' && against.trim() !== '';
}

/**
 * issue 120 SG6: the lacks the page words, in the answer's order: a code
 * the page doesn't know (a newer server's) is left out; no list, none.
 */
export function sgLacksOf(
  p: Pick<PrintResult, 'warnings'>
): SgTaxInvoiceLack[] {
  const known: readonly string[] = SG_TAX_INVOICE_LACKS;
  return (Array.isArray(p.warnings) ? p.warnings : []).filter(
    (w) => !!w && known.includes(w.code)
  );
}

/**
 * issue 120 SG6b-2: the document view's `simplifiedTaxInvoice`, on a
 * Singapore company's sales invoice (agent-tools/viewHttp.ts): `offered`
 * when print_document would print a simplified tax invoice and the invoice
 * is posted; `refusal` its printCode when it wouldn't print one.
 */
export interface SimplifiedTaxInvoiceOffer {
  offered: boolean;
  refusal: string | null;
}

/**
 * issue 120 SG6b-2: whether the page shows "Print simplified tax invoice":
 * the view offers it, on a posted sales invoice that isn't a credit note.
 * Never on a draft, an order or a purchase invoice; no answer, none.
 */
export function offersSimplified(
  doc: Record<string, unknown> | null | undefined,
  state: 'draft' | 'posted' | 'cancelled' | null
): boolean {
  if (!doc || doc.schemaName !== 'SalesInvoice' || state !== 'posted')
    return false;
  const against = doc.returnAgainst;
  if (doc.isReturn === true || (typeof against === 'string' && against.trim()))
    return false;
  const offer = doc.simplifiedTaxInvoice as
    | Partial<SimplifiedTaxInvoiceOffer>
    | null
    | undefined;
  return offer?.offered === true;
}

/**
 * issue 120 SG6b-2 (Product/UX Q5): the full print's list ends with the way
 * out (the simplified print needs no customer's address) only when every
 * lack it lists is the customer's address.
 */
export function onlyPartyAddress(lacks: SgTaxInvoiceLack[]): boolean {
  return (
    lacks.length > 0 &&
    lacks.every((w) => w.code === 'SG_TAX_INVOICE_NO_PARTY_ADDRESS')
  );
}

export const PRINTABLE = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  // #47 (lead r56): an order confirmation and a purchase order.
  'SalesOrder',
  'PurchaseOrder',
];

/**
 * Printed: a posted (submitted) or draft (watermarked) invoice or payment,
 * not a cancelled one. An order prints in every status (tools-dev's r41: a
 * draft says Draft; a closed or cancelled one says so, and why).
 */
export function canPrint(
  schemaName: string,
  state: 'draft' | 'posted' | 'cancelled' | null
): boolean {
  if (!PRINTABLE.includes(schemaName)) return false;
  if (isOrderSchema(schemaName)) return true;
  return state === 'draft' || state === 'posted';
}

/** The PDF's bytes from base64. */
export function pdfBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A PDF starts "%PDF-". */
export function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 && String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-'
  );
}

/** PNG bytes start with \x89PNG\r\n\x1a\n. */
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && PNG.every((x, i) => bytes[i] === x);
}

/** A printed page as a picture (#21 the till receipt; PdfFrame mode print). */
export interface PrintImage {
  png: Uint8Array;
  /** The page's size in points (1/72 inch). */
  width: number;
  height: number;
}

/** A page's width in millimetres from points, for printing at true size. */
export function pointsToMm(points: number): string {
  return `${Math.round((points * 25.4 * 10) / 72) / 10}mm`;
}

/**
 * FONT_MISSING: text (Japanese, Chinese, Korean) the bundled font cannot
 * show. The core names the characters, the font to add and the folder.
 */
export function fontMissing(
  err: ApiError
): { characters: string; font: string; folder: string } | null {
  const d = (err.details ?? {}) as Record<string, unknown>;
  if (err.code !== 'FONT_MISSING' && d.printCode !== 'FONT_MISSING')
    return null;
  return {
    characters: Array.isArray(d.characters) ? d.characters.join(' ') : '',
    font: typeof d.suggestedFont === 'string' ? d.suggestedFont : '',
    folder: typeof d.fontDir === 'string' ? d.fontDir : '',
  };
}
