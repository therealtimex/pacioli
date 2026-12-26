/**
 * Issue 362: how many backups a company file has and how much room they
 * take, for Settings and the health check. It only reads names and sizes.
 *
 * - `automatic`: the copies Pacioli made of this company file and may prune
 *   (backupRetention.ts reads the same names).
 * - `other`: what else is in the folder, which Pacioli never removes: the
 *   owner's `manual-…` files, copies put back (issue 373), failed and unfinished copies, the kept source
 *   files. Not all of it is a copy of the books. A link counts as itself,
 *   never what it points to.
 *
 * The copies Pacioli made of another company file in the same folder are in
 * neither: they are that file's.
 *
 * A folder that isn't there yet holds nothing. One that can't be read
 * throws: the caller says so, never "0".
 */
import fs from 'fs';
import path from 'path';
import { backupBaseName } from './backup';
import { parseBackupName } from './backupRetention';
import { isCopyOf } from './copyPrefix';
import { copiesPutBack } from './backupsPutBack';

export interface FilesAndBytes {
  files: number;
  bytes: number;
}
export interface BackupRoom {
  automatic: FilesAndBytes;
  ofCopies: FilesAndBytes;
  other: FilesAndBytes;
}

const gone = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

function entries(folder: string): fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    if (gone(error)) return [];
    throw error;
  }
}

function add(to: FilesAndBytes, file: string) {
  try {
    to.bytes += fs.lstatSync(file).size;
    to.files += 1;
  } catch (error) {
    // Pruned or renamed since the folder was read.
    if (!gone(error)) throw error;
  }
}

function addAll(to: FilesAndBytes, folder: string) {
  for (const e of entries(folder)) {
    const full = path.join(folder, e.name);
    if (e.isDirectory()) addAll(to, full);
    else add(to, full);
  }
}

/** The company file's backups folder, or null for a company in memory. */
export function folderOf(dbPath: string | undefined): string | null {
  if (!dbPath || dbPath === ':memory:') return null;
  return path.join(path.dirname(dbPath), 'backups');
}

/**
 * Whose copy it is: this file's, made while it was marked as a copy (issue
 * 376), another file's, or none of Pacioli's.
 */
function whose(
  e: fs.Dirent,
  dbPath: string,
  putBack: Set<string>
): 'this' | 'copy' | 'another' | null {
  const b = e.isFile() ? parseBackupName(e.name) : null;
  if (!b || putBack.has(e.name)) return null;
  // The launcher names its copies by the file's whole name (local-app/
  // backup.js), the core without `.books` (backup.ts).
  const own =
    b.kind === 'open'
      ? backupBaseName(dbPath)
      : path.basename(dbPath).replace(/\.db$/, '');
  if (b.base === own) return 'this';
  return isCopyOf(b.base, own) ? 'copy' : 'another';
}

/** The copies Pacioli made of this company file, marked or not; null in memory. */
export function automaticBackups(
  dbPath: string | undefined
): FilesAndBytes | null {
  const folder = folderOf(dbPath);
  if (!folder || !dbPath) return null;
  const out = { files: 0, bytes: 0 };
  const putBack = copiesPutBack(folder);
  for (const e of entries(folder))
    if (['this', 'copy'].includes(whose(e, dbPath, putBack) ?? ''))
      add(out, path.join(folder, e.name));
  return out;
}

/** Everything in the company file's backups folder; null in memory. */
export function backupRoom(dbPath: string | undefined): BackupRoom | null {
  const folder = folderOf(dbPath);
  if (!folder || !dbPath) return null;
  const out: BackupRoom = {
    automatic: { files: 0, bytes: 0 },
    ofCopies: { files: 0, bytes: 0 },
    other: { files: 0, bytes: 0 },
  };
  const putBack = copiesPutBack(folder);
  for (const e of entries(folder)) {
    const full = path.join(folder, e.name);
    const owner = whose(e, dbPath, putBack);
    if (owner === 'this') add(out.automatic, full);
    else if (owner === 'copy') add(out.ofCopies, full);
    else if (owner === 'another') continue;
    else if (e.isDirectory()) addAll(out.other, full);
    else add(out.other, full);
  }
  return out;
}
