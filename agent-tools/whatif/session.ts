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
import { copyEntry, now } from './registry';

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
  file: string;
}

/**
 * Opens the company's copy `copyId`, runs `fn`, and closes the copy. The
 * caller holds the company's write queue.
 */
export async function withWhatIfFyo<T>(
  books: Fyo,
  companyId: string,
  copyId: string,
  fn: (copy: OpenCopy) => Promise<T>
): Promise<T> {
  const { marker, file } = copyEntry(books, companyId, copyId);
  const open = whatIfOpener();
  const fyo = await open(file);
  try {
    return await fn({ fyo, marker, file });
  } finally {
    await fyo.close();
  }
}

/** A post, cancel or read keeps a copy from expiring (raw, as the builder). */
export function touchCopy(file: string): string {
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
