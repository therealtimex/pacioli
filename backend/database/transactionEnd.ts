import type { Database } from 'better-sqlite3';
import type { Knex } from 'knex';
import { NotSavedError } from 'utils/sqlError';

const say = (...words: unknown[]) =>
  // eslint-disable-next-line no-console
  console.error('[pacioli] database:', ...words);

/**
 * The savepoints that are open on a company file's one connection, whoever
 * opened them (models/dbTransaction.ts, a posting's rehearsal). The first one
 * is SQLite's transaction. After an error that one must never stay open: what
 * is written then is said to be done, no other program can read the file, and
 * it is all gone when Pacioli closes. So:
 *
 * - The undo of the first one is a ROLLBACK, which needs no lock on the file.
 *   Its release would be a commit, refused while another program reads.
 * - Where SQLite itself ended the transaction (a full disk, say), or an inner
 *   undo failed, whoever caught that error may go on writing. That goes into a
 *   transaction which can only be undone.
 * - Nothing is written on a connection that is still inside one at the start.
 */
export class TransactionEnd {
  #open: string[] = [];
  /** SQLite has begun the first one: until then a new connection is fine. */
  #begun = false;
  /** Only to be undone as a whole. */
  #lost = false;

  constructor(
    readonly knex: Knex,
    readonly connection: () => Database,
    /** In the first one, right before it is released. */
    readonly beforeEnd: () => void,
    /** After it was released: what it wrote is in the file. */
    readonly afterEnd: () => void = () => undefined
  ) {
    // Told before whoever asked the query hears of it.
    knex.on('query-error', (error: Error, query: { sql?: string }) =>
      this.#failed(error, query.sql ?? '')
    );
  }

  /** Whether one is open, or asked for. */
  get open() {
    return this.#open.length > 0;
  }

  /** The transaction is gone, though its savepoints haven't ended. */
  #gone(why: string) {
    this.#lost = true;
    say('the transaction ended by itself; it is undone:', why);
    this.#send('BEGIN');
  }

  /** knex made the connection again: it is in no transaction. */
  connected() {
    if (this.#begun) this.#gone('a new connection');
  }

  #failed(error: Error, sql: string) {
    const connection = this.connection();
    if (this.#open.length && !connection.inTransaction) {
      this.#gone(error.message);
    } else if (
      !this.#open.length &&
      connection.inTransaction &&
      /^COMMIT\b/i.test(sql)
    ) {
      // knex.transaction (backend/patches) says it failed, and stays inside.
      this.#send('ROLLBACK');
    }
  }

  /** Never hides the error that led here. */
  #send(sql: string) {
    try {
      this.connection().exec(sql);
    } catch (error) {
      say(`${sql} failed:`, error);
    }
  }

  /** Whether one was still open that no savepoint here has opened: undone. */
  async undoLeftOpen(): Promise<boolean> {
    if (this.#open.length || !this.connection().inTransaction) return false;
    await this.knex.raw('ROLLBACK');
    say('a transaction was still open; what was written in it is undone');
    return true;
  }

  async savepoint(name: string) {
    if (await this.undoLeftOpen())
      throw new NotSavedError(
        'Pacioli had to undo a change that had not ended. Nothing of this step was saved. Compare the last entries with your documents, then try again.'
      );
    this.#refuseLost();
    // Known before it is sent: another act that starts now must not take it
    // for one that was left open.
    this.#open.push(name);
    try {
      await this.knex.raw(`SAVEPOINT ${name}`);
      this.#begun = true;
    } catch (error) {
      if (this.#open.lastIndexOf(name) === 0) await this.rollbackTo(name);
      else this.#ended(name);
      throw error;
    }
  }

  async release(name: string) {
    this.#refuseLost();
    const first = this.#open.lastIndexOf(name) === 0;
    if (first) this.beforeEnd();
    await this.knex.raw(`RELEASE SAVEPOINT ${name}`);
    this.#ended(name);
    if (first) this.afterEnd();
  }

  /** Undoes everything since the savepoint, then ends it. */
  async rollbackTo(name: string) {
    const first = this.#open.lastIndexOf(name) === 0;
    this.#ended(name);
    if (first) {
      this.#lost = false;
      if (this.connection().inTransaction) await this.knex.raw('ROLLBACK');
      return;
    }
    if (this.#lost) return;
    try {
      await this.knex.raw(`ROLLBACK TO SAVEPOINT ${name}`);
      await this.knex.raw(`RELEASE SAVEPOINT ${name}`);
    } catch (error) {
      if (!this.#open.length) throw error;
      this.#lost = true;
      say('an undo failed; the whole transaction is undone:', error);
    }
  }

  #refuseLost() {
    // Ended by itself, and no query has failed since.
    if (this.#open.length && !this.connection().inTransaction)
      this.#gone('found at a savepoint or its end');
    if (this.#lost)
      throw new NotSavedError(
        'Pacioli could not finish this after an error in the database. Nothing of this step was saved. The details are in the server log.'
      );
  }

  /** It, and those opened after it. */
  #ended(name: string) {
    const at = this.#open.lastIndexOf(name);
    if (at >= 0) this.#open.length = at;
    if (!this.#open.length) this.#begun = false;
  }
}
