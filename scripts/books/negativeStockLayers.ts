/**
 * Pacioli (#63, lead core2-task r47): in an existing company file, the
 * items and locations whose stock the valuation replay leaves in layers
 * valued below zero (models/inventory/valuation.ts negativeStockLayers).
 * Such goods go out at a cost of 0 (issue 208; refused before). Before #63 a receipt posted back-dated, before
 * outflows already posted, could leave one.
 *
 * It only reads: the file is opened read-only with SQLite, not through fyo
 * (whose open can run migrations). The replay is the core's own, run on
 * the rows read. It repairs nothing.
 */
import BetterSQLite3 from 'better-sqlite3';
import type { Fyo } from 'fyo';
import {
  DEFAULT_DISPLAY_PRECISION,
  DEFAULT_INTERNAL_PRECISION,
} from 'fyo/utils/consts';
import { inStockOrder, STOCK_DATES_BY_DAY } from 'models/inventory/stockOrder';
import { negativeStockLayers } from 'models/inventory/valuation';
import { getMoneyMaker } from 'pesa';

export type NegativeLayerRow = {
  item: string;
  location: string;
  batch: string;
  quantity: number;
  /** In the company currency, as stored (a string). */
  value: string;
};

const FIELDS = [
  'name',
  'date',
  'item',
  'location',
  'batch',
  'serialNumber',
  'quantity',
  'rate',
  'value',
  'referenceType',
  'referenceName',
  'lot',
  'lots',
  'created',
];

export function negativeStockLayersIn(dbPath: string): NegativeLayerRow[] {
  const db = new BetterSQLite3(dbPath, { readonly: true, fileMustExist: true });
  try {
    const has = (table: string) =>
      !!db
        .prepare(
          `select 1 from sqlite_master where type = 'table' and name = ?`
        )
        .get(table);
    if (!has('StockLedgerEntry')) {
      return [];
    }
    const single = (parent: string, fieldname: string) =>
      has('SingleValue')
        ? (
            db
              .prepare(
                `select value from SingleValue where parent = ? and fieldname = ?`
              )
              .get(parent, fieldname) as { value?: string } | undefined
          )?.value
        : undefined;
    const columns = new Set(
      (
        db.prepare(`pragma table_info("StockLedgerEntry")`).all() as {
          name: string;
        }[]
      ).map((c) => c.name)
    );
    const fields = FIELDS.map((f) =>
      columns.has(f) ? `"${f}"` : `null as "${f}"`
    ).join(', ');
    const rows = db
      .prepare(
        `select ${fields} from "StockLedgerEntry" order by "date", "created", "name"`
      )
      .all() as Record<string, unknown>[];
    // When the file began to store stock dates as days (issue 184).
    const run = has('PatchRun')
      ? (db
          .prepare(`select created from PatchRun where name = ?`)
          .get(STOCK_DATES_BY_DAY) as { created?: string } | undefined)
      : undefined;
    // The replay needs only money values and two settings, as fyo has them.
    const currency = single('SystemSettings', 'currency') || 'USD';
    const fyo = {
      pesa: getMoneyMaker({
        currency,
        precision: DEFAULT_INTERNAL_PRECISION,
        display: DEFAULT_DISPLAY_PRECISION,
      }),
      singles: {
        SystemSettings: { currency },
        InventorySettings: {
          valuationMethod: single('InventorySettings', 'valuationMethod'),
        },
      },
    } as unknown as Fyo;
    return negativeStockLayers(
      fyo,
      inStockOrder(rows, run?.created ?? null)
    ).map((l) => ({
      item: l.item,
      location: l.location,
      batch: l.batch,
      quantity: l.quantity,
      value: l.value.store,
    }));
  } finally {
    db.close();
  }
}
