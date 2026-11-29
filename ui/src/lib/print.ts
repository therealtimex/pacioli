/**
 * #6 printing: `GET /api/view/print/:schemaName/:name` (approver token)
 * gives the PDF as base64 with its fileName, bytes, pages and sha256. The
 * page saves it; nothing is stored. A draft prints watermarked DRAFT. No
 * Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts).
 */
import type { ApiError } from './api';

export interface PrintResult {
  fileName: string;
  contentType: string;
  bytes: number;
  pages: number;
  sha256: string;
  watermark: string | null;
  pdfBase64: string;
}

export const PRINTABLE = ['SalesInvoice', 'PurchaseInvoice', 'Payment'];

/** Printed: posted (submitted) or draft (watermarked); not a cancelled one. */
export function canPrint(
  schemaName: string,
  state: 'draft' | 'posted' | 'cancelled' | null
): boolean {
  return (
    PRINTABLE.includes(schemaName) && (state === 'draft' || state === 'posted')
  );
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
