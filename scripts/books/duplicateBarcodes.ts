/**
 * Pacioli (#21, lead core2-task r41): in an existing company file, the items
 * that share a barcode, in either spelling (utils/barcode.ts barcodeKey: a
 * 12-digit UPC-A is its EAN-13 with a leading 0). Since lead r29 the core
 * refuses to save an item whose barcode another item has, so in a file that
 * already holds such a pair, the item saved second can't be saved again
 * until one of them changes its barcode. This names them.
 *
 * It only reads: the file is opened read-only with SQLite, not through fyo
 * (whose open can run migrations). It changes nothing; which barcode to
 * change is the Human's call.
 */
import BetterSQLite3 from 'better-sqlite3';
import { barcodeKey } from 'utils/barcode';

export type DuplicateBarcode = {
  /** The key the items share (a UPC-A as its EAN-13 spelling). */
  key: string;
  /** Each item and its barcode as stored, by name. */
  items: { name: string; barcode: string }[];
};

export function duplicateBarcodes(dbPath: string): DuplicateBarcode[] {
  const db = new BetterSQLite3(dbPath, { readonly: true, fileMustExist: true });
  try {
    const hasItems = db
      .prepare(
        `select 1 from sqlite_master where type = 'table' and name = 'Item'`
      )
      .get();
    if (!hasItems) {
      return [];
    }
    const rows = db
      .prepare(
        `select name, barcode from "Item"
          where barcode is not null and barcode != ''
          order by name`
      )
      .all() as { name: string; barcode: string }[];
    const byKey = new Map<string, { name: string; barcode: string }[]>();
    for (const row of rows) {
      const key = barcodeKey(row.barcode);
      byKey.set(key, [...(byKey.get(key) ?? []), row]);
    }
    return [...byKey.entries()]
      .filter(([, items]) => items.length > 1)
      .map(([key, items]) => ({ key, items }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } finally {
    db.close();
  }
}
