/**
 * An update of the tables that was cut off (a power cut, a kill).
 *
 * To give a table another shape, Pacioli fills a new one, `__SalesInvoice`,
 * drops `SalesInvoice` and gives the new one its name. Up to v0.4.68 these
 * were three steps: cut off before the last, the table was gone, Pacioli made
 * an empty one at the next start, and the next such update deleted the rows
 * for good. Now all of it is one transaction (core.ts), and what an older
 * version left is looked at before the file is connected:
 *
 * - The table is gone: the new one is whole as the update read the table,
 *   since it is filled in a transaction of its own before the old one is
 *   dropped. It gets the name.
 * - Both are there, and every row of the leftover is in the table just so: it
 *   was cut off before the drop. The leftover is dropped at that opening. If it
 *   stayed, it would look like a loss once the last of its rows is deleted.
 * - The same, but the owner went back to an older version, which left it there
 *   and changed or deleted rows. The table has a row that was made at the same
 *   moment as the leftover's of that name: one that was made empty has none.
 *   The leftover stays, and the next update may delete it, as ever.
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
 * How many of the leftover's rows the table doesn't have just so, whether the
 * table is the one that the leftover was filled from (`goesOn`), and whether
 * it has all of the leftover, columns too (`hasAll`).
 */
function compared(db: Database, table: string) {
  const columns = (name: string) =>
    (db.pragma(`table_info(${quoted(name)})`) as { name: string }[]).map((c) =>
      quoted(c.name)
    );
  const has = new Set(columns(table));
  const left = columns(`__${table}`);
  const shared = left.filter((c) => has.has(c));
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
  const both = shared.join(', ');
  const missing = db
    .prepare(
      `select count(*) from (select ${both} from ${quoted(
        `__${table}`
      )} except select ${both} from ${quoted(table)})`
    )
    .pluck()
    .get() as number;
  return {
    missing,
    goesOn: !!goesOn,
    hasAll: !missing && shared.length === left.length,
  };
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

/** `tell` is given where the file may be changed. */
function look(file: string, tell?: (words: string) => void): TakenBack[] {
  if (!file || file === ':memory:' || !fs.existsSync(file)) return [];
  const db = new BetterSQLite3(file, { fileMustExist: true, timeout: 5000 });
  try {
    if (!leftIn(db).length) return [];
    const judge = () => {
      // Read again: here nobody else writes any more.
      const left = leftIn(db).map((l) => ({
        ...l,
        ...(l.isThere ? compared(db, l.table) : null),
      }));
      for (const { table, missing, goesOn } of left)
        if (missing && !goesOn)
          throw new CutUpdateError(
            file,
            table,
            countOf(db, table),
            missing,
            backupWith(file, table)
          );
      return left;
    };
    if (!tell) {
      judge();
      return [];
    }
    const said: string[] = [];
    const takenBack = db
      .transaction(() =>
        judge().flatMap(({ table, isThere, hasAll, missing = 0 }) => {
          const leftover = `__${table}`;
          if (!isThere) {
            db.exec(
              `alter table ${quoted(leftover)} rename to ${quoted(table)}`
            );
            return [{ table, rows: countOf(db, table) }];
          }
          const rows = countOf(db, leftover);
          if (hasAll) db.exec(`drop table ${quoted(leftover)}`);
          said.push(
            hasAll
              ? `the leftover table ${leftover} is deleted: all of its ${rows} rows are in ${table}`
              : `the leftover table ${leftover} stays: ${
                  missing
                    ? `${missing} of its ${rows} rows aren't in ${table} just so, which went on after it`
                    : `it has a column that ${table} has not`
                }`
          );
          return [];
        })
      )
      .immediate();
    said.forEach(tell);
    return takenBack;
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
  look(file);
}

/**
 * Before the file is connected: gives the tables that an update left without
 * their name back, and says which. Deletes a leftover of which the table has
 * every row, and says that in the log. Throws as refuseCutUpdate.
 */
export function takeBackCutTables(
  file: string,
  tell: (words: string) => void = () => undefined
): TakenBack[] {
  return look(file, tell);
}
