/**
 * Issue 234, round 2 (plan team/task/tz1/234/PLAN-234-r2.md A4, A5): a call
 * made in a what-if copy opens the copy, runs, and closes it.
 *
 * The server sets the opener at boot (server/whatif/install.ts); without
 * one (the plain agent-tools tests, rta:check) a copy call is refused
 * (WHATIF_UNAVAILABLE) and nothing opens. agent-tools never imports
 * `server/`.
 *
 * A copy is found only through the company's own `whatif/` folder, by an id
 * that is a plain name (COPY_ID: no '/', no '..'), and only when its marker
 * names this company, that id and that file. Nothing the caller gives is a
 * path.
 */
import type { Fyo } from 'fyo';
import { AgentToolError } from '../errors';
import type { CopyMarker } from './builder';
import { sqlite, WHATIF_MARKER_TABLE } from './check';
import { copyHolds, heldError } from './holds';
import { copyEntry, now } from './registry';
import { isSnapshotFile, withCopySnapshot } from './snapshot';

export type WhatIfOpener = (file: string) => Promise<Fyo>;

let opener: WhatIfOpener | undefined;

export function setWhatIfOpener(fn: WhatIfOpener): void {
  opener = fn;
}

/** The opener, or WHATIF_UNAVAILABLE. */
export function whatIfOpener(): WhatIfOpener {
  if (!opener)
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      'What-if copies are not open to calls in this process (WHATIF_UNAVAILABLE): only the Pacioli server opens them.',
      { reason: 'WHATIF_UNAVAILABLE' }
    );
  return opener;
}

export interface OpenCopy {
  fyo: Fyo;
  marker: CopyMarker;
  /** The copy's own file (whatif/<id>/whatif.db), not a snapshot's. */
  file: string;
  /**
   * Issue 234 round 3: the draft budgets holding the copy (holds.ts). When
   * any, `fyo` is a snapshot's, the copy's file is never opened, and the
   * caller must not touch it.
   */
  heldBy: string[];
}

/**
 * Opens the company's copy `copyId`, runs `fn`, and closes the copy. The
 * caller holds the company's write queue.
 *
 * Issue 234 round 3 (lead's L-3 and A4 option A): a copy a draft budget
 * holds is never opened in place. A write (`write: true`) is refused
 * (WHATIF_HELD); a read runs on a snapshot (snapshot.ts), and the copy's
 * file stays byte-identical. A copy not held opens as in round 2.
 */
export async function withWhatIfFyo<T>(
  books: Fyo,
  companyId: string,
  copyId: string,
  fn: (copy: OpenCopy) => Promise<T>,
  opts: { write?: boolean } = {}
): Promise<T> {
  const { marker, file } = copyEntry(books, companyId, copyId);
  const open = whatIfOpener();
  const heldBy = await copyHolds(books, copyId);
  if (heldBy.length) {
    if (opts.write) throw heldError(copyId, heldBy, 'changed');
    const read = await withCopySnapshot(books, companyId, copyId, open, (s) =>
      fn({ fyo: s.fyo, marker: s.marker, file: s.file, heldBy })
    );
    return read.value;
  }
  const fyo = await open(file);
  try {
    return await fn({ fyo, marker, file, heldBy });
  } finally {
    await fyo.close();
  }
}

/**
 * A post, cancel or read keeps a copy from expiring (raw, as the builder).
 * Issue 234 round 3: never a snapshot (a held copy's read): null then.
 */
export function touchCopy(file: string): string | null {
  if (isSnapshotFile(file)) return null;
  const at = now().toISOString();
  const db = new (sqlite())(file, { fileMustExist: true });
  try {
    db.prepare(`UPDATE "${WHATIF_MARKER_TABLE}" SET "lastUsedAt" = ?`).run(at);
  } finally {
    db.close();
  }
  return at;
}

/** Sets a copy file's marker path (refresh builds in `<id>.new` first). */
export function setMarkerPath(file: string, to: string): void {
  const db = new (sqlite())(file, { fileMustExist: true });
  try {
    db.prepare(`UPDATE "${WHATIF_MARKER_TABLE}" SET "path" = ?`).run(to);
  } finally {
    db.close();
  }
}
