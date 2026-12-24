/**
 * Issue 371: what a posted document posted, worked out once for one question.
 *
 * Whether a further bill of a receipt can post asks for the amounts of all its
 * other bills, from many places. `inOneRead` runs such a question, and within
 * it `readOnce` gives what was worked out before. Nothing is kept after the
 * question ends, nor after anything is written (`DatabaseHandler.writes`).
 *
 * Keep it that short. The count doesn't see a write past `fyo.db`: patches and
 * what-if copies write to the file itself, when it is opened and before anybody
 * asks, and another process can write between two questions.
 *
 * A reading that failed is kept too: the same question fails the same way.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';

interface Reading {
  /** Questions running: one can ask another. */
  running: number;
  writes: number;
  kept: Map<Doc, Map<string, Promise<unknown>>>;
}

const readings = new WeakMap<Fyo, Reading>();

export async function inOneRead<T>(
  fyo: Fyo,
  ask: () => Promise<T>
): Promise<T> {
  const own = readings.get(fyo) ?? {
    running: 0,
    writes: fyo.db.writes,
    kept: new Map(),
  };
  readings.set(fyo, own);
  own.running++;
  try {
    return await ask();
  } finally {
    own.running--;
    if (!own.running) readings.delete(fyo);
  }
}

/** `read` of a posted document, once in one question. Not to be changed. */
export function readOnce<T>(
  doc: Doc,
  what: string,
  read: () => Promise<T>
): Promise<T> {
  const { fyo } = doc;
  const own = readings.get(fyo);
  const isPosted = doc.submitted && !doc.cancelled && !doc.dirty;
  if (!own || !isPosted) return read();
  if (own.writes !== fyo.db.writes) {
    own.kept.clear();
    own.writes = fyo.db.writes;
  }
  const of = own.kept.get(doc) ?? new Map<string, Promise<unknown>>();
  own.kept.set(doc, of);
  const known = (of.get(what) as Promise<T> | undefined) ?? read();
  of.set(what, known);
  return known;
}
