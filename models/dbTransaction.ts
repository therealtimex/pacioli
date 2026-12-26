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
 * served again. On success the writes are committed. If they can't be, as
 * another program reads the file, that is a throw like any other.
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
import { asNotSaved, NotSavedError } from 'utils/sqlError';

const depth = new WeakMap<Fyo, number>();
let counter = 0;
/** Per open transaction, innermost last: what its end still has to do. */
const lastSteps = new WeakMap<Fyo, (() => void)[][]>();

/**
 * Issue 310: runs `step` as the last thing before the outermost transaction
 * commits, for what is kept beside the company file and has to be there
 * before the change is. If it throws, nothing is committed. A transaction
 * that is undone, a nested one too, never runs it. If the commit itself then
 * fails, `step` has run: what it wrote is ahead of the file.
 */
export function beforeCommit(fyo: Fyo, step: () => void): void {
  const open = lastSteps.get(fyo);
  if (!open?.length) throw new Error('beforeCommit: no transaction is open');
  open[open.length - 1].push(step);
}

/** True while `withDbTransaction` runs on this fyo. */
export function inDbTransaction(fyo: Fyo): boolean {
  return (depth.get(fyo) ?? 0) > 0;
}

type AtTheEnd = (saved: boolean) => void | Promise<void>;
/** What waits for the end of the transactions that are open. */
const waiting = new WeakMap<Fyo, AtTheEnd[]>();

/**
 * For what lies outside the database, such as a file beside it: runs `fn` once
 * the outermost transaction is saved, or with `false` once the one it was
 * asked in is undone (a trial, a refusal). Without a transaction at once.
 */
export async function atTheEnd(fyo: Fyo, fn: AtTheEnd): Promise<void> {
  if (!inDbTransaction(fyo)) return await fn(true);
  waiting.set(fyo, [...(waiting.get(fyo) ?? []), fn]);
}

async function tellAll(told: AtTheEnd[], saved: boolean): Promise<void> {
  for (const fn of told)
    try {
      await fn(saved);
    } catch (error) {
      // What was saved stays saved, and what was undone stays undone.
      // eslint-disable-next-line no-console
      console.error('[pacioli] database: after a transaction', error);
    }
}

/** After an undo: the caches hold nothing of it. */
async function forgetUndone(fyo: Fyo): Promise<void> {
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
    await doc._forgetUnsaved();
    fyo.doc.docs.set(single, { [single]: doc });
  }
}

export async function withDbTransaction<T>(
  fyo: Fyo,
  fn: () => Promise<T>
): Promise<T> {
  const name = `pacioli_tx_${++counter}`;
  try {
    await fyo.db.savepoint(name);
  } catch (error) {
    if (error instanceof NotSavedError) await forgetUndone(fyo);
    throw error;
  }
  const outermost = !inDbTransaction(fyo);
  const before = waiting.get(fyo) ?? [];
  let told: AtTheEnd[] = [];
  let saved = false;
  depth.set(fyo, (depth.get(fyo) ?? 0) + 1);
  const open = lastSteps.get(fyo) ?? [];
  lastSteps.set(fyo, open);
  const mine: (() => void)[] = [];
  open.push(mine);
  try {
    const result = await fn();
    if (outermost) for (const step of mine) step();
    await fyo.db.releaseSavepoint(name);
    saved = true;
    if (outermost) {
      told = waiting.get(fyo) ?? [];
      waiting.delete(fyo);
    } else open[open.length - 2].push(...mine);
    return result;
  } catch (error) {
    try {
      await fyo.db.rollbackToSavepoint(name);
    } catch (undo) {
      // The act's own error is the one to tell.
      // eslint-disable-next-line no-console
      console.error('[pacioli] database: the undo failed', undo);
    }
    told = (waiting.get(fyo) ?? []).slice(before.length);
    waiting.set(fyo, before);
    await forgetUndone(fyo);
    throw outermost ? asNotSaved(error) : error;
  } finally {
    open.pop();
    depth.set(fyo, (depth.get(fyo) ?? 1) - 1);
    await tellAll(told, saved);
  }
}
