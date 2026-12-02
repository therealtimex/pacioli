/**
 * Pacioli (#21, lead core2-task r41): in an existing company file, the items
 * that share a code, as a barcode or an item code, in any spelling
 * (utils/barcode.ts barcodeKey: a GTIN compared as 14 digits; lead r46, r51).
 * The core refuses to save an item whose barcode or item code another item
 * has, so in a file that already holds such a pair, the item saved second
 * can't be saved again until one of them changes its code. This names
 * them.
 *
 * It only reads: the file is opened read-only with SQLite, not through fyo
 * (whose open can run migrations). It changes nothing; which barcode to
 * change is the Human's call.
 */
import BetterSQLite3 from 'better-sqlite3';
import { barcodeKey } from 'utils/barcode';

export type DuplicateBarcode = {
  /** The key the items share: a GTIN as 14 digits (utils/barcode.ts). */
  key: string;
  /** Each item, the column its code is in and the code as stored, by name. */
  items: { name: string; column: 'barcode' | 'itemCode'; code: string }[];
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
    const columns = new Set(
      (db.prepare(`pragma table_info("Item")`).all() as { name: string }[]).map(
        (c) => c.name
      )
    );
    // Lead r51: a scan finds an item by its barcode or its item code, so a
    // code in either column counts.
    const rows: DuplicateBarcode['items'] = [];
    for (const column of ['barcode', 'itemCode'] as const) {
      if (!columns.has(column)) continue;
      for (const r of db
        .prepare(
          `select name, "${column}" as code from "Item"
            where "${column}" is not null and "${column}" != ''
            order by name`
        )
        .all() as { name: string; code: string }[]) {
        rows.push({ name: r.name, column, code: r.code });
      }
    }
    const byKey = new Map<string, DuplicateBarcode['items']>();
    for (const row of rows) {
      const key = barcodeKey(row.code);
      byKey.set(key, [...(byKey.get(key) ?? []), row]);
    }
    return [...byKey.entries()]
      .filter(([, items]) => new Set(items.map((i) => i.name)).size > 1)
      .map(([key, items]) => ({ key, items }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } finally {
    db.close();
  }
}
