/**
 * Pacioli (#54 item 1, lead core2-task r30): in an existing company file,
 * the documents stored as submitted (not cancelled) that have no ledger
 * rows: what a refused submit left behind before submits were made all or
 * nothing (models/Transactional/Transactional.ts). It only reads: the file
 * is opened read-only with SQLite, not through fyo (whose open can run
 * migrations). It repairs nothing; a fix to a company file is the Human's.
 *
 * A document with a zero total can legitimately post nothing, so it is
 * listed with `zeroTotal: true` rather than left out.
 */
import BetterSQLite3 from 'better-sqlite3';
import { POSTING_SCHEMAS } from 'models/posting/gate';

export type UnpostedSubmitted = {
  schemaName: string;
  name: string;
  date: string | null;
  total: string | null;
  zeroTotal: boolean;
};

const TOTAL_COLUMN: Record<string, string> = {
  SalesInvoice: 'grandTotal',
  PurchaseInvoice: 'grandTotal',
  Shipment: 'grandTotal',
  PurchaseReceipt: 'grandTotal',
  Payment: 'amount',
  StockMovement: 'amount',
};

function tableExists(db: BetterSQLite3.Database, table: string) {
  return !!db
    .prepare(`select 1 from sqlite_master where type = 'table' and name = ?`)
    .get(table);
}

export function submittedWithoutLedger(dbPath: string): UnpostedSubmitted[] {
  const db = new BetterSQLite3(dbPath, { readonly: true, fileMustExist: true });
  try {
    const out: UnpostedSubmitted[] = [];
    for (const schemaName of POSTING_SCHEMAS) {
      if (!tableExists(db, schemaName)) {
        continue;
      }
      const total =
        schemaName === 'JournalEntry'
          ? `(select sum(cast(debit as real)) from "JournalEntryAccount" a where a.parent = d.name)`
          : `d."${TOTAL_COLUMN[schemaName]}"`;
      const rows = db
        .prepare(
          `select d.name as name, d.date as date, ${total} as total
             from "${schemaName}" d
            where d.submitted = 1 and coalesce(d.cancelled, 0) = 0
              and not exists (
                select 1 from "AccountingLedgerEntry" l
                 where l.referenceType = ? and l.referenceName = d.name
              )
            order by d.date, d.name`
        )
        .all(schemaName) as {
        name: string;
        date: string | null;
        total: unknown;
      }[];
      for (const r of rows) {
        const total =
          r.total === null || r.total === undefined ? null : String(r.total);
        out.push({
          schemaName,
          name: r.name,
          date: r.date ? String(r.date).slice(0, 10) : null,
          total,
          zeroTotal: total === null || Number(total) === 0,
        });
      }
    }
    return out;
  } finally {
    db.close();
  }
}
