/**
 * Pacioli (lead agent-task r77, verifier-2 r71 note 2): in an existing
 * company file, the record names that aren't in Unicode NFC.
 *
 * Since NFC at the tools' boundary (agent-tools/spec.ts), every name a tool
 * writes or looks up is composed. A record stored decomposed before that
 * (a Vietnamese name typed with combining marks) is then missed by an exact
 * lookup of its composed form; parties fold the two forms for uniqueness,
 * items and accounts don't. This lists them, so it can be seen whether a
 * real book has any.
 *
 * What it reads: the `name` of every record table (a table with a `name`
 * column and no `parent`, so not a child table) — the key every lookup by
 * name uses, for Item, Account, Party and the rest — plus the name-like
 * columns a tool also looks up by (NAME_LIKE). A name whose composed form is
 * also stored, as another record, is marked `collides`: the two would be
 * one name to a tool.
 *
 * It only reads: the file is opened read-only with SQLite, not through fyo
 * (whose open can run migrations). It repairs nothing; a fix to a company
 * file is the Human's.
 */
import BetterSQLite3 from 'better-sqlite3';

export type NotNfc = {
  table: string;
  column: string;
  value: string;
  /** The value's composed form is stored too (another record). */
  collides: boolean;
};

/** Columns besides `name` that tools look records up by. */
const NAME_LIKE: Record<string, string[]> = {
  Item: ['itemCode', 'barcode'],
  Party: ['taxId'],
};

const isNfc = (s: string) => s === s.normalize('NFC');

function columnsOf(db: BetterSQLite3.Database, table: string): Set<string> {
  return new Set(
    (
      db.prepare(`select name from pragma_table_info(?)`).all(table) as {
        name: string;
      }[]
    ).map((c) => c.name)
  );
}

export function namesNotNfc(dbPath: string): NotNfc[] {
  const db = new BetterSQLite3(dbPath, { readonly: true, fileMustExist: true });
  try {
    const tables = (
      db
        .prepare(
          `select name from sqlite_master
            where type = 'table' and name not like 'sqlite_%'
            order by name`
        )
        .all() as { name: string }[]
    ).map((t) => t.name);
    const out: NotNfc[] = [];
    for (const table of tables) {
      const cols = columnsOf(db, table);
      if (!cols.has('name') || cols.has('parent')) continue;
      for (const column of ['name', ...(NAME_LIKE[table] ?? [])]) {
        if (!cols.has(column)) continue;
        const values = (
          db
            .prepare(
              `select "${column}" as v from "${table}"
                where "${column}" is not null and "${column}" <> ''`
            )
            .all() as { v: unknown }[]
        )
          .map((r) => r.v)
          .filter((v): v is string => typeof v === 'string');
        const stored = new Set(values);
        for (const value of values) {
          if (isNfc(value)) continue;
          out.push({
            table,
            column,
            value,
            collides: stored.has(value.normalize('NFC')),
          });
        }
      }
    }
    return out;
  } finally {
    db.close();
  }
}

/** Counts per table and column, in table order. */
export function countsOf(found: NotNfc[]) {
  const counts = new Map<
    string,
    { table: string; column: string; count: number; collides: number }
  >();
  for (const f of found) {
    const k = `${f.table}.${f.column}`;
    const c = counts.get(k) ?? {
      table: f.table,
      column: f.column,
      count: 0,
      collides: 0,
    };
    c.count += 1;
    if (f.collides) c.collides += 1;
    counts.set(k, c);
  }
  return [...counts.values()];
}
