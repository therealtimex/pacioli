/**
 * Pacioli (#21, lead core2-task r29): one product code, two spellings. A
 * 12-digit UPC-A is the EAN-13 with a leading 0 (036000291452 is
 * 0036000291452), and a scanner may read either. Barcodes are stored as
 * typed; this key is what they are compared by: an item's uniqueness
 * (models/baseModels/Item/Item.ts) and, offered, a lookup by scan.
 */

/** A barcode's key: a 12-digit UPC-A as its 13-digit form, others as they are. */
export function barcodeKey(code: string): string {
  return /^\d{12}$/.test(code) ? `0${code}` : code;
}

/** Every spelling an item may store for the same key as `code`. */
export function barcodeSpellings(code: string): string[] {
  const key = barcodeKey(code);
  return /^0\d{12}$/.test(key) ? [key, key.slice(1)] : [key];
}
