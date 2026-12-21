/**
 * Issue 234 round 3 (team/task/fp3/A4-hash.md, lead's option A): read a
 * what-if copy without opening its file.
 *
 * Opening a copy changes its bytes, even for a read: initializeInstance
 * counts the open (Misc.openCount) and, on a first open, writes single
 * defaults. A copy held as a draft budget's evidence must stay
 * byte-identical to the budget's `copySha256`, so promotion and every read
 * of a held copy go through a snapshot instead:
 *
 * 1. in the company's queue (the caller holds it), hash `whatif.db`;
 * 2. SQLite's online backup from a read-only connection to
 *    `<companyDir>/whatif/.read/<copyId>-<16 hex>.db` (folder 0700, file
 *    0600): a consistent database image, never a byte copy;
 * 3. hash `whatif.db` again: if it differs, refuse before reading
 *    (WHATIF_COPY_CHANGED);
 * 4. open the snapshot with the server's opener, read, close;
 * 5. delete the snapshot (in `finally`), then hash `whatif.db` a third time:
 *    if it differs, refuse (WHATIF_COPY_CHANGED), so a promotion writes
 *    nothing.
 *
 * `copySha256` is the hash of `whatif.db` taken in step 1, equal to steps 3
 * and 5. The snapshot carries the copy's marker, whose path is not the
 * snapshot's: the what-if gate refuses any posting there (WHATIF_PATH_MOVED),
 * and the books' open path refuses the file as it refuses any copy. `.read`
 * is never a copy id (COPY_ID starts with a letter or digit), so it is never
 * listed or counted. A crash leftover is removed only by the expiry sweep
 * (boot and create_whatif, in the queue), and only when its name has the
 * snapshot's shape and its marker is this company's copy (registry.ts
 * sweepSnapshots).
 */
import { randomBytes } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import { AgentToolError } from '../errors';
import type { CopyMarker } from './builder';
import { sha256OfFile } from './builder';
import { sqlite } from './check';
import {
  copyEntry,
  DISK_MARGIN_BYTES,
  freeBytesOf,
  mb,
  READ_FOLDER,
  removeSnapshotFiles,
  whatIfRootOf,
} from './registry';

/** For tests: a step between the backup and the hash that checks it. */
export const snapshotHooks: { afterBackup?: (copyFile: string) => void } = {};

/** The snapshots open right now: touchCopy never writes one. */
const live = new Set<string>();
export const isSnapshotFile = (file: string) => live.has(file);

/** The file's sha256, streamed: a large copy is never read into memory whole. */
export const sha256Of = (file: string): Promise<string> => sha256OfFile(file);

function changedError(copyId: string, when: string): AgentToolError {
  return new AgentToolError(
    'CONFLICT',
    `What-if copy "${copyId}" changed ${when}; nothing was read from it or written (WHATIF_COPY_CHANGED). Try again.`,
    { reason: 'WHATIF_COPY_CHANGED', copyId }
  );
}

export interface SnapshotRead<T> {
  value: T;
  /** sha256 of the copy's own file, unchanged across the read. */
  copySha256: string;
}

/**
 * Reads the company's copy `copyId` from a snapshot: `fn` gets the
 * snapshot's Fyo, the copy's marker and its file. The caller holds the
 * company's queue; `open` is the server's opener.
 */
export async function withCopySnapshot<T>(
  books: Fyo,
  companyId: string,
  copyId: string,
  open: (file: string) => Promise<Fyo>,
  fn: (copy: { fyo: Fyo; marker: CopyMarker; file: string }) => Promise<T>
): Promise<SnapshotRead<T>> {
  const { marker, file } = copyEntry(books, companyId, copyId);
  const dir = path.join(whatIfRootOf(books), READ_FOLDER);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const size = fs.statSync(file).size;
  const free = freeBytesOf(dir);
  if (free < size + DISK_MARGIN_BYTES)
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      `Not enough free disk space to read what-if copy "${copyId}" (WHATIF_DISK): ${mb(
        free
      )} free, ${mb(
        size + DISK_MARGIN_BYTES
      )} needed (the copy, plus 100 MB). Free some space.`,
      {
        reason: 'WHATIF_DISK',
        freeBytes: free,
        neededBytes: size + DISK_MARGIN_BYTES,
      }
    );
  const snap = path.join(
    fs.realpathSync(dir),
    `${copyId}-${randomBytes(8).toString('hex')}.db`
  );
  const copySha256 = await sha256Of(file);
  live.add(snap);
  try {
    const source = new (sqlite())(file, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      await (
        source as unknown as { backup(to: string): Promise<unknown> }
      ).backup(snap);
    } finally {
      source.close();
    }
    fs.chmodSync(snap, 0o600);
    snapshotHooks.afterBackup?.(file);
    if ((await sha256Of(file)) !== copySha256)
      throw changedError(copyId, 'while its snapshot was being made');
    const fyo = await open(snap);
    let value: T;
    try {
      value = await fn({ fyo, marker, file });
    } finally {
      await fyo.close();
    }
    removeSnapshotFiles(snap);
    if ((await sha256Of(file)) !== copySha256)
      throw changedError(copyId, 'after it was read');
    return { value, copySha256 };
  } finally {
    removeSnapshotFiles(snap);
    live.delete(snap);
  }
}
