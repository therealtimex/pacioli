/**
 * #6 printing: `GET /api/view/print/:schemaName/:name` (approver token)
 * gives the PDF as base64 with its fileName, bytes, pages and sha256. The
 * page saves it; nothing is stored. A draft prints watermarked DRAFT. No
 * Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts).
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
