/**
 * Issue 303: posting or approving a batch checks that all of it is whole at
 * each of its documents. Every row is still read each time. What is kept is
 * the text and numbers of the rows that were last found whole, so that rows
 * equal to them, value for value, needn't be parsed and hashed again.
 *
 * The values themselves are compared, not a hash, a length or a token of
 * SQLite's: whatever changed the file, the next read shows it. They are used
 * for nothing else, and can't be reached from outside this class.
 */
export type RawRow = Record<string, unknown>;

/** Above this many characters nothing is kept: the rows are hashed each time. */
export const KEPT_CHARACTERS = 64 * 1024 * 1024;

const plain = (value: unknown) =>
  value === null || typeof value === 'string' || typeof value === 'number';

export class KeptRows {
  #values: unknown[] | null = null;

  constructor(
    private readonly fields: readonly string[],
    private readonly most = KEPT_CHARACTERS
  ) {}

  /** Whether `head` and `rows` are the kept ones: each value, order and count. */
  same(head: readonly unknown[], rows: readonly RawRow[]): boolean {
    const kept = this.#values;
    if (!kept || kept.length !== head.length + rows.length * this.fields.length)
      return false;
    let at = 0;
    for (const value of head) if (!Object.is(kept[at++], value)) return false;
    for (const row of rows)
      for (const field of this.fields)
        if (!Object.is(kept[at++], row[field])) return false;
    return true;
  }

  /** Keeps a copy of rows found whole, if they are plain values and not too many. */
  keep(head: readonly unknown[], rows: readonly RawRow[]) {
    this.drop();
    const values: unknown[] = [...head];
    for (const row of rows)
      for (const field of this.fields) values.push(row[field]);
    let characters = 0;
    for (const value of values) {
      if (!plain(value)) return;
      if (typeof value === 'string') characters += value.length;
      if (characters > this.most) return;
    }
    this.#values = values;
  }

  drop() {
    this.#values = null;
  }
}
