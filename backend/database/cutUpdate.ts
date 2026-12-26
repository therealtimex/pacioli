/**
 * An update of the tables that was cut off (a power cut, a kill).
 *
 * To give a table another shape, Pacioli fills a new one, `__SalesInvoice`,
 * drops `SalesInvoice` and gives the new one its name. Until v0.4.68 these
 * were three steps: cut off before the last, the table was gone, Pacioli made
 * an empty one at the next start, and the next such update deleted the rows
 * for good. Now all of it is one transaction (core.ts), and what an older
 * version left is looked at before the file is connected:
 *
 * - The table is gone: the new one is whole as the update read the table,
 *   since it is filled in a transaction of its own before the old one is
 *   dropped. It gets the name.
 * - Both are there, and the leftover has nothing that the table lacks: it was
 *   cut off before the drop. The next update may delete it, as ever.
 * - The same, but the owner went back to an older version, which left it there
 *   and changed or deleted rows. The table has a row that was made at the same
 *   moment as the leftover's of that name: one that was made empty has none.
 * - Both are there, no such row, and the leftover has something that the table
 *   lacks: the file was opened after the loss. Nobody but the owner knows what
 *   was entered since, so the file isn't opened.
 */
import BetterSQLite3, { Database } from 'better-sqlite3';
import fs from 'fs-extra';
import path from 'path';
import { getSchemas } from 'schemas';
import regionalSchemas from 'schemas/regional';

export interface TakenBack {
  table: string;
  rows: number;
}

export class CutUpdateError extends Error {
  readonly code = 'UPDATE_CUT_OFF';
  readonly reason = 'update_cut_off' as const;
  readonly shownAs = 'update_cut_off' as const;
  constructor(
    readonly file: string,
    readonly table: string,
    /** In the table, and those that only the leftover has. */
    readonly rows: number,
    readonly missing: number,
    /** The latest backup that has rows of this table. */
    readonly backup: { file: string; rows: number } | null
  ) {
    super(
      `An update of Pacioli was cut off earlier, and rows of ${table} are missing: the table has ${rows}, and ${missing} are only in the leftover table __${table} of the same file. Nothing was changed or deleted, and Pacioli doesn't open the file, so that they aren't lost. ` +
        (backup
          ? `The latest backup that has this table's rows is ${backup.file} (${backup.rows}); it lacks what was entered after it was made. `
          : 'No backup beside the file has rows of this table. ') +
        `Keep a copy of the file, and ask whoever set up Pacioli before you put a backup in its place. (${file})`
    );
    this.name = 'CutUpdateError';
  }

  /** For an answer. */
  get details() {
    const { file, table, rows, missing, backup } = this;
    return { file, table, rows, missing, backup };
  }
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const countOf = (db: Database, table: string) =>
  db
    .prepare(`select count(*) from ${quoted(table)}`)
    .pluck()
    .get() as number;

/** The tables of which a leftover is there. */
function leftIn(db: Database): { table: string; isThere: boolean }[] {
  const tables = new Set(
    db
      .prepare("select name from sqlite_master where type = 'table'")
      .pluck()
      .all() as string[]
  );
  const left = [...tables].filter((name) => name.startsWith('__'));
  if (!left.length) return [];
  // Of every country: some tables are only one's.
  const known = new Set(
    ['-', ...Object.keys(regionalSchemas)].flatMap((country) =>
      Object.values(getSchemas(country, [])).flatMap((schema) =>
        schema && !schema.isSingle ? [schema.name] : []
      )
    )
  );
  return left
    .map((name) => name.slice(2))
    .filter((table) => known.has(table))
    .map((table) => ({ table, isThere: tables.has(table) }));
}

/**
 * How many of the leftover's rows the table doesn't have just so; none where
 * the table is the one that the leftover was filled from.
 */
function onlyLeft(db: Database, table: string): number {
  const columns = (name: string) =>
    (db.pragma(`table_info(${quoted(name)})`) as { name: string }[]).map((c) =>
      quoted(c.name)
    );
  const has = new Set(columns(table));
  const shared = columns(`__${table}`).filter((c) => has.has(c));
  // A line has no time, but a name at random, and its document.
  const same = ['name', 'created', 'parent']
    .map(quoted)
    .filter((c) => shared.includes(c));
  const goesOn =
    same.length > 1 &&
    db
      .prepare(
        `select 1 from ${quoted(`__${table}`)} l join ${quoted(
          table
        )} t on ${same.map((c) => `l.${c} = t.${c}`).join(' and ')} limit 1`
      )
      .get();
  if (goesOn) return 0;
  const both = shared.join(', ');
  return db
    .prepare(
      `select count(*) from (select ${both} from ${quoted(
        `__${table}`
      )} except select ${both} from ${quoted(table)})`
    )
    .pluck()
    .get() as number;
}

function backupWith(file: string, table: string): CutUpdateError['backup'] {
  const folder = path.join(path.dirname(file), 'backups');
  if (!fs.existsSync(folder)) return null;
  const latest = fs
    .readdirSync(folder)
    .filter((name) => name.endsWith('.db'))
    .map((name) => path.join(folder, name))
    .map((backup) => ({ backup, at: fs.statSync(backup).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const { backup } of latest) {
    try {
      const db = new BetterSQLite3(backup, { readonly: true });
      try {
        const rows = countOf(db, table);
        if (rows) return { file: backup, rows };
      } finally {
        db.close();
      }
    } catch {
      // Not a company file, or one without this table: the one before it.
    }
  }
  return null;
}

function look(file: string, takesBack: boolean): TakenBack[] {
  if (!file || file === ':memory:' || !fs.existsSync(file)) return [];
  const db = new BetterSQLite3(file, { fileMustExist: true, timeout: 5000 });
  try {
    const left = leftIn(db);
    for (const { table, isThere } of left) {
      const missing = isThere ? onlyLeft(db, table) : 0;
      if (missing)
        throw new CutUpdateError(
          file,
          table,
          countOf(db, table),
          missing,
          backupWith(file, table)
        );
    }
    const gone = left.filter((l) => !l.isThere).map(({ table }) => table);
    if (!gone.length || !takesBack) return [];
    return db.transaction(() =>
      gone.map((table) => {
        db.exec(
          `alter table ${quoted(`__${table}`)} rename to ${quoted(table)}`
        );
        return { table, rows: countOf(db, table) };
      })
    )();
  } catch (error) {
    // Not a company file: opening it says so.
    if ((error as { code?: string }).code === 'SQLITE_NOTADB') return [];
    throw error;
  } finally {
    db.close();
  }
}

/** Throws CutUpdateError when rows of `file` are lost; reads only. */
export function refuseCutUpdate(file: string): void {
  look(file, false);
}

/**
 * Before the file is connected: gives the tables that an update left without
 * their name back, and says which. Throws as refuseCutUpdate.
 */
export function takeBackCutTables(file: string): TakenBack[] {
  return look(file, true);
}
