/**
 * Pacioli (#21, lead core2-task r29, r46): one product code, several
 * spellings. By GS1's own rule a GTIN is compared as 14 digits, right-
 * aligned and padded with zeros: an EAN-8, a UPC-A (12), an EAN-13 and a
 * GTIN-14 with indicator 0 of the same item share one key (036000291452,
 * 0036000291452 and 00036000291452 are one code); indicators 1–8 stay other
 * items, by construction. A scanner may read any of them.
 *
 * Codes are stored as typed; the key is what they are compared by: an
 * item's barcode and item code (models/baseModels/Item/Item.ts), the
 * agent tools' check, and `books:duplicate-barcodes`. A code that isn't a
 * numeric GTIN length (a shop's own item code, a weight barcode's item
 * part) is its own key, as typed.
 */

const GTIN = /^(\d{8}|\d{12}|\d{13}|\d{14})$/;

/** A code's key: a numeric GTIN (8, 12, 13 or 14 digits) as 14 digits; others as they are. */
export function barcodeKey(code: string): string {
  return GTIN.test(code) ? code.padStart(14, '0') : code;
}

/** Every spelling an item may store for the same key as `code`. */
export function barcodeSpellings(code: string): string[] {
  const key = barcodeKey(code);
  if (!/^\d{14}$/.test(key)) return [key];
  const out = [key];
  for (const length of [13, 12, 8]) {
    if (/^0+$/.test(key.slice(0, 14 - length)))
      out.push(key.slice(14 - length));
  }
  return out;
}

/** The GTIN format a code is written in (for messages), or null. */
export function barcodeFormat(code: string): string | null {
  return (
    { 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13', 14: 'GTIN-14' }[
      GTIN.test(code) ? code.length : 0
    ] ?? null
  );
}
