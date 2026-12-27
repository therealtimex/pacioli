/**
 * Issue 310: each write about asking people, together or not at all, and
 * nothing it replaces stays in the file's bytes. An address is written again
 * when it is approved, and an answer when it was shown, so clearing up only
 * where one goes would leave the earlier places.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';

/** While one runs: the tables that something of a person went from. */
const went = new WeakMap<Fyo, Set<string>>();

export async function inOneGo<T>(fyo: Fyo, fn: () => Promise<T>): Promise<T> {
  if (went.has(fyo)) return await withDbTransaction(fyo, fn);
  const tables = new Set<string>();
  went.set(fyo, tables);
  try {
    await fyo.db.overwriteFreed(true);
    return await withDbTransaction(fyo, async () => {
      const done = await fn();
      await fyo.db.writeAnew([...tables]);
      return done;
    });
  } finally {
    went.delete(fyo);
    await fyo.db.overwriteFreed(false);
  }
}

/** Their address, its mark, or what they wrote: the table is written anew. */
export function goesFrom(fyo: Fyo, table: string): void {
  const tables = went.get(fyo);
  if (!tables) throw new Error(`${table}: written outside inOneGo`);
  tables.add(table);
}
