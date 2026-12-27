/**
 * Issue 361: what a person can be known by never stands in the record of the
 * books, only a hash of it. A link can't be changed afterwards, so what it
 * says stays for good; but who deletes a row in Pacioli wants it gone.
 *
 * Each row of `BOOK_TABLES` has a random key here, that its hashes are made
 * with, and an id, by which the links call it where its name can be a
 * person's. **Both go with the row** (`LedgerRecord.settle`): nobody can try
 * out names or numbers on what is left then. A row that another program took
 * out keeps them until the owner accepts that.
 */
import type { Database, Statement } from 'better-sqlite3';
import { createHash, randomBytes } from 'crypto';
import type { BookTable } from './recordTables';

export const ROW_KEY = 'LedgerRowKey';
/** `main`: the company file. `temp`: this connection's own, for the tests. */
export type Where = 'main' | 'temp';
export interface RowKey {
  id: string;
  key: string;
}

export const shaOf = (text: string) =>
  createHash('sha256').update(text).digest('base64');

/**
 * A row by its `name`, in words. Another program can store what Pacioli never
 * does: nothing, or bytes, also beside the text with the same letters.
 */
export const labelOf = (name: unknown): string =>
  name === null || name === undefined
    ? '(none)'
    : Buffer.isBuffer(name)
    ? `x'${name.toString('hex')}'`
    : // The same letters as text.
      String(name).replace(/^(?=\\|x'|\(none\))/, '\\');
/** The `name` in the file that `labelOf` said so. */
export const nameOf = (label: string): string | Buffer | null =>
  label === '(none)'
    ? null
    : /^x'[0-9a-f]*'$/.test(label)
    ? Buffer.from(label.slice(2, -1), 'hex')
    : label.replace(/^\\/, '');

const random = (bytes: number) => randomBytes(bytes).toString('base64');
/** For a row that has no key and can get none now: another at each start. */
const STRANGE = random(16);
const strangeId = (table: string, label: string) =>
  `#?${shaOf(JSON.stringify([STRANGE, table, label]))}`;

type Does = 'of' | 'by' | 'put' | 'drop' | 'all';

export class RowKeys {
  #does: Record<Does, Statement> | null = null;
  /** Rows without a key, by the id that they got here. */
  #strange = new Map<string, string>();

  /** `makes`: Pacioli writes the row, so one without a key gets it. */
  constructor(
    readonly db: Database,
    readonly where: Where,
    readonly makes = false
  ) {}

  make() {
    this.db.exec(
      `create table if not exists ${this.where}.${ROW_KEY} (tbl text not null, "row" text not null, id text not null unique, "key" text not null, primary key (tbl, "row")) without rowid`
    );
  }

  /** The record is off: nothing would take out the keys of what is deleted. */
  static takeOut(db: Database, where: Where) {
    db.exec(`drop table if exists ${where}.${ROW_KEY}`);
  }

  #statements() {
    const at = `${this.where}.${ROW_KEY}`;
    const { db } = this;
    return (this.#does ??= {
      of: db.prepare(`select id, "key" from ${at} where tbl = ? and "row" = ?`),
      by: db.prepare(`select "row" from ${at} where tbl = ? and id = ?`),
      put: db.prepare(
        `insert into ${at} (tbl, "row", id, "key") values (?, ?, ?, ?)`
      ),
      drop: db.prepare(`delete from ${at} where tbl = ? and "row" = ?`),
      all: db.prepare(`select "row" from ${at} where tbl = ?`).pluck(),
    });
  }

  /** As Pacioli makes it, or with something more. */
  #isWhole() {
    const there = this.db
      .prepare(`select name from pragma_table_info(?, ?)`)
      .pluck()
      .all(ROW_KEY, this.where);
    return ['tbl', 'row', 'id', 'key'].every((c) => there.includes(c));
  }

  /**
   * Another program can have taken the table out, or made it in its way: then
   * it is made anew. After any other error the keys that are there stay.
   */
  #run<T>(work: (does: Record<Does, Statement>) => T, none: T): T {
    try {
      return work(this.#statements());
    } catch (error) {
      if ((error as { code?: string }).code !== 'SQLITE_ERROR') throw error;
      if (this.#isWhole()) throw error;
      this.#does = null;
      if (!this.makes) return none;
      RowKeys.takeOut(this.db, this.where);
      this.make();
      return work(this.#statements());
    }
  }

  of(table: BookTable, label: string): RowKey {
    const kept = this.#run(
      ({ of }) => of.get(table, label) as RowKey | undefined,
      undefined
    );
    if (kept) return kept;
    if (this.makes) {
      const made = { id: `#${random(9)}`, key: random(16) };
      this.#run(({ put }) => put.run(table, label, made.id, made.key), null);
      return made;
    }
    const id = strangeId(table, label);
    this.#strange.set(`${table} ${id}`, label);
    return { id, key: STRANGE };
  }

  /** Null: it has none, or there are no keys at all. */
  has(table: BookTable, label: string): boolean | null {
    return this.#run(({ of }) => !!of.get(table, label), null);
  }

  /**
   * The id of a row that a line names as its parent. It gets no key where it
   * isn't in the file: nothing would take that out again.
   */
  idOfParent(table: BookTable, label: string): string | null {
    if (this.makes && !this.has(table, label)) {
      try {
        const there = this.db
          .prepare(`select 1 from main."${table}" where name is ?`)
          .get(nameOf(label));
        if (!there) return null;
      } catch {
        // Another program took the whole table out.
        return null;
      }
    }
    return this.of(table, label).id;
  }

  /** The row that has this id; null once it was deleted in Pacioli. */
  labelOf(table: BookTable, id: string): string | null {
    if (id.startsWith('#?')) return this.#strangeBy(table, id);
    const row = this.#run(
      ({ by }) => by.get(table, id) as { row: string } | undefined,
      undefined
    );
    return row?.row ?? null;
  }

  /** In a copy that is only read, one that another program added there. */
  #strangeBy(table: BookTable, id: string): string | null {
    const at = `${table} ${id}`;
    if (!this.#strange.has(at))
      for (const name of this.db
        .prepare(`select name from main."${table}"`)
        .pluck()
        .iterate())
        this.#strange.set(
          `${table} ${strangeId(table, labelOf(name))}`,
          labelOf(name)
        );
    return this.#strange.get(at) ?? null;
  }

  drop(table: BookTable, label: string) {
    this.#run(({ drop }) => drop.run(table, label), null);
  }

  /** Of rows that aren't there any more, which the owner accepted. */
  dropOthers(table: BookTable, there: Set<string>) {
    const all = this.#run(({ all }) => all.all(table) as string[], []);
    for (const label of all) if (!there.has(label)) this.drop(table, label);
  }
}
