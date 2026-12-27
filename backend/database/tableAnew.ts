/**
 * Issue 310: what goes from a table goes from the file's bytes too.
 *
 * SQLite only marks as free what is deleted or changed; `secure_delete`
 * overwrites it. That alone isn't enough: when the table grew its rows were
 * moved, and a page can still have one where it stood before. So once
 * something went, the table is emptied, which overwrites each of its pages,
 * and its rows are written again. (rowKeys.ts does the same for the keys.)
 */
import type { Database } from 'better-sqlite3';

/** Within a transaction, with `secure_delete` on. */
export function writeAnew(db: Database, table: string): void {
  if (!db.inTransaction || db.pragma('secure_delete', { simple: true }) !== 1)
    throw new Error(`${table}: what goes wouldn't be overwritten`);
  const at = `main."${table}"`;
  const columns = [
    'rowid',
    ...(db
      .prepare('select name from pragma_table_info(?, ?)')
      .pluck()
      .all(table, 'main') as string[]),
  ]
    .map((c) => `"${c.replace(/"/g, '""')}"`)
    .join(', ');
  // In memory only: SQLite's own temporary tables can be files.
  const rows = db
    .prepare(`select ${columns} from ${at} order by rowid`)
    .raw()
    .safeIntegers()
    .all() as unknown[][];
  // Without a condition SQLite empties page by page, not row by row.
  db.exec(`delete from ${at}`);
  if (!rows.length) return;
  const put = db.prepare(
    `insert into ${at} (${columns}) values (${rows[0].map(() => '?').join()})`
  );
  for (const row of rows) put.run(...row);
}

/** Whether somebody can have been entered here, also if nobody is left. */
export const canAsk = (db: Database): boolean =>
  !!(db.pragma('main.table_info(AskContact)') as unknown[]).length;
