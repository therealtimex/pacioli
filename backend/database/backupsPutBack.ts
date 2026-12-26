/**
 * Issue 373: a backup that a person moved out of the `backups` folder and
 * later put back stays there for good. The rule for old copies
 * (backupRetention.ts) goes by the time in a copy's name, so it removed such
 * a copy at the next start.
 *
 * - After each open Pacioli keeps the names of its own copies in that folder
 *   in `backup-copies.json`, beside the company file: outside the folder, so
 *   that putting a whole folder back doesn't bring an old list with it.
 * - Put back is: a copy that isn't on that list, though the time in its name
 *   is before the list was written. A copy made since then is later.
 * - No list yet (the first open with this): nothing counts as put back. A
 *   list that can't be read: every copy older than now stays.
 * - Moved out and put back between two opens: Pacioli can't tell.
 *
 * It never stops the open: a list that can't be written is logged.
 */
import fs from 'fs';
import path from 'path';
import type { BackupFile } from './backupRetention';

const FILE = 'backup-copies.json';

interface Copies {
  at: number;
  names: Set<string>;
  putBack: Set<string>;
}

const fileFor = (folder: string) => path.join(path.dirname(folder), FILE);
const isNames = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Null: none yet. Throws when it can't be read. */
function read(folder: string): Copies | null {
  let text: string;
  try {
    text = fs.readFileSync(fileFor(folder), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const raw = JSON.parse(text) as Record<string, unknown> | null;
  const at = Date.parse(String(raw?.at));
  if (!raw || Number.isNaN(at) || !isNames(raw.names) || !isNames(raw.putBack))
    throw new Error('not a list of copies');
  return { at, names: new Set(raw.names), putBack: new Set(raw.putBack) };
}

/** The copies known to have been put back; none when that can't be read. */
export function copiesPutBack(folder: string): Set<string> {
  try {
    return read(folder)?.putBack ?? new Set();
  } catch {
    return new Set();
  }
}

/** Which of `copies` (all of Pacioli's in `folder`) were put back. */
export function findPutBack(
  folder: string,
  copies: BackupFile[],
  now: Date,
  log: (m: string) => void
): Set<string> {
  let last: Copies | null;
  try {
    last = read(folder);
  } catch (error) {
    log(
      `[pacioli] could not read ${fileFor(folder)} (${
        (error as Error).message
      }): the older backups all stay`
    );
    last = { at: +now, names: new Set(), putBack: new Set() };
  }
  const found = new Set<string>();
  if (!last) return found;
  // The launcher's names have no milliseconds.
  const at = Math.floor(last.at / 1000) * 1000;
  let fresh = 0;
  for (const c of copies) {
    if (last.putBack.has(c.name)) found.add(c.name);
    else if (!last.names.has(c.name) && +c.at < at) {
      found.add(c.name);
      fresh += 1;
    }
  }
  if (fresh)
    log(
      `[pacioli] ${fresh} older ${
        fresh === 1 ? 'backup was' : 'backups were'
      } put back in ${folder}: Pacioli never removes ${
        fresh === 1 ? 'it' : 'them'
      }`
    );
  return found;
}

/** Keeps the names of Pacioli's copies that are in `folder` now. */
export function rememberCopies(
  folder: string,
  names: string[],
  putBack: Set<string>,
  now: Date,
  log: (m: string) => void
): void {
  const file = fileFor(folder);
  const tmp = `${file}.tmp`;
  const text = JSON.stringify({
    at: now.toISOString(),
    names,
    putBack: names.filter((n) => putBack.has(n)),
  });
  try {
    fs.writeFileSync(tmp, `${text}\n`, { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, file);
  } catch (error) {
    log(`[pacioli] could not write ${file}: ${(error as Error).message}`);
  }
}
