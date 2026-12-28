/**
 * Issue 284: the mark of a company's books, by which a page that is open can
 * tell that its figures may be old. Two values made at random, "posted.all":
 * the first is another one after each change that a report can show, the second
 * after a draft or a list's document too. They say only that something changed.
 *
 * A change counts once it is saved: a posting that is refused, or tried, moves
 * nothing. Every opening of the file has new values, as does whatever shows
 * that another program changed it. One that does so while the file is open
 * isn't seen before that (docs/known-limits.md).
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { atTheEnd } from 'models/dbTransaction';
import { MARK_OF } from './booksMarkTables';

type Kind = 'posted' | 'all';
interface Marks {
  posted: string;
  all: string;
  /** What the transactions that are open change, once they are saved. */
  waits: Set<Kind>;
}
const fresh = () => randomBytes(9).toString('base64url');
/** By the handler's observer: each opening of a file makes a new one. */
const marks = new WeakMap<object, Marks>();
function marksOf(fyo: Fyo): Marks {
  const opening = fyo.db.observer;
  const kept = marks.get(opening) ?? {
    posted: fresh(),
    all: fresh(),
    waits: new Set<Kind>(),
  };
  marks.set(opening, kept);
  return kept;
}

export const booksMark = (fyo: Fyo): string => {
  const { posted, all } = marksOf(fyo);
  return `${posted}.${all}`;
};

function renew(marked: Marks, kind: Kind) {
  marked.all = fresh();
  if (kind === 'posted') marked.posted = fresh();
}
/** Other rows than Pacioli knows of. */
export const renewBooksMark = (fyo: Fyo) => renew(marksOf(fyo), 'posted');

/**
 * What a write to `table` changes. A document that isn't posted is in no
 * report; where the row doesn't say so, it may be one that is.
 */
function changedBy(table: string, row: unknown): Kind | null {
  const mark = MARK_OF[table] ?? 'figure';
  if (mark === 'none') return null;
  if (mark === 'figure') return 'posted';
  if (typeof row === 'string') return 'all';
  const { submitted } = (row ?? {}) as { submitted?: unknown };
  return submitted === undefined || Number(submitted) ? 'posted' : 'all';
}

/**
 * Told by the database handler of each write; `table` null: another program
 * was in the way. A step inside another that is undone takes its own changes
 * back, so whatever comes after it is noted anew.
 */
export function noteBooksWrite(
  fyo: Fyo,
  table: string | null,
  row?: unknown
): void {
  if (table === null) return renewBooksMark(fyo);
  const kind = changedBy(table, row);
  if (!kind) return;
  const marked = marksOf(fyo);
  if (marked.waits.has(kind)) return;
  marked.waits.add(kind);
  void atTheEnd(fyo, (saved) => {
    marked.waits.delete(kind);
    if (saved) renew(marked, kind);
  });
}

/** The header that an answer with figures has it in. */
export const BOOKS_MARK_HEADER = 'x-pacioli-books';
