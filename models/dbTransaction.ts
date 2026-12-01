/**
 * Pacioli (Spike 06 core-task r3): run several fyo writes as one database
 * transaction, so they commit or roll back together.
 *
 *   await withDbTransaction(fyo, async () => {
 *     await releaseDraftedBankLine(fyo, line, { expectedDocument });
 *     await draft.delete();
 *   });
 *
 * If `fn` throws, every write made through `fyo.db` since the start is
 * undone, the error is rethrown, and fyo's document cache is emptied (models
 * and observers are kept), so no instance holding a rolled-back value is
 * served again. On success the writes are committed.
 *
 * It is a SQLite savepoint (backend/database/bespoke.ts). knex's SQLite pool
 * holds one connection, so every query between the start and the end runs
 * inside it, including reads, which see the uncommitted writes. Nested calls
 * get their own savepoint: an inner rollback undoes only the inner writes.
 *
 * Use it only from code the server runs in its write queue (server/http.ts:
 * every route except those registered `{ concurrent: true }`, which are
 * read-only), so no other request writes in the middle of it.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import Observable from 'fyo/utils/observable';

const depth = new WeakMap<Fyo, number>();
let counter = 0;

/** True while `withDbTransaction` runs on this fyo. */
export function inDbTransaction(fyo: Fyo): boolean {
  return (depth.get(fyo) ?? 0) > 0;
}

export async function withDbTransaction<T>(
  fyo: Fyo,
  fn: () => Promise<T>
): Promise<T> {
  const name = `pacioli_tx_${++counter}`;
  await fyo.db.savepoint(name);
  depth.set(fyo, (depth.get(fyo) ?? 0) + 1);
  try {
    const result = await fn();
    await fyo.db.releaseSavepoint(name);
    return result;
  } catch (error) {
    await fyo.db.rollbackToSavepoint(name);
    // Cached docs may hold values that were rolled back.
    // Pacioli (#54, found by the farm on the all-or-nothing submit): single
    // documents (the settings) keep their instances, reloaded from the
    // database. Emptied with the rest, the next read made a new instance
    // and put it in fyo.singles, so a settings document held elsewhere (a
    // caller's, the UI's) was changed and synced while postings read the
    // other one, which still held the old value.
    const singles = Object.entries(fyo.doc.singles).filter(
      (entry): entry is [string, Doc] => !!entry[1]
    );
    fyo.doc.docs = new Observable();
    for (const [single, doc] of singles) {
      try {
        await doc.load();
      } catch {
        continue;
      }
      fyo.doc.docs.set(single, { [single]: doc });
    }
    throw error;
  } finally {
    depth.set(fyo, (depth.get(fyo) ?? 1) - 1);
  }
}
