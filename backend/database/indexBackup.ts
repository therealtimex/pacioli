/**
 * Issue 303: the backup before indexes are made. An index that can't be made
 * (a damaged page, a full disk) is tried again at each start, but one backup
 * is enough: a copy of a damaged file fails its check, so the rule for old
 * copies removes nothing, and one more at each start would fill the disk.
 *
 * `index-backups.json` beside the company file has, for each file in that
 * folder, which version made the backup, for which indexes, and its name. A
 * later version, another index or a backup that is gone: a new one.
 */
import fs from 'fs';
import path from 'path';
import { RUNNING } from 'utils/appVersion';

type Notes = Record<
  string,
  { version?: unknown; indexes?: unknown; backup?: unknown } | undefined
>;
const fileFor = (dbPath: string) =>
  path.join(path.dirname(dbPath), 'index-backups.json');

function read(dbPath: string): Notes {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(fileFor(dbPath), 'utf8'));
    return raw && typeof raw === 'object' ? { ...raw } : {};
  } catch {
    // None yet, or it can't be read: one backup more.
    return {};
  }
}

export function isBackedUpFor(dbPath: string, indexes: string[]): boolean {
  const note = read(dbPath)[path.basename(dbPath)];
  const { version, indexes: of, backup } = note ?? {};
  return (
    version === RUNNING &&
    Array.isArray(of) &&
    indexes.every((x) => of.includes(x)) &&
    typeof backup === 'string' &&
    fs.existsSync(
      path.join(path.dirname(dbPath), 'backups', path.basename(backup))
    )
  );
}

/** Throws where it can't be written: the next start couldn't tell. */
export function noteBackupFor(
  dbPath: string,
  indexes: string[],
  backup: string
): void {
  const notes: Notes = {
    ...read(dbPath),
    [path.basename(dbPath)]: {
      version: RUNNING,
      indexes,
      backup: path.basename(backup),
    },
  };
  const tmp = `${fileFor(dbPath)}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(notes)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, fileFor(dbPath));
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}
