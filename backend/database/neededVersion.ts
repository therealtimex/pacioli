/**
 * Issue 359: the oldest Pacioli that may open a company file, kept in the
 * file (SystemSettings.minAppVersion) by whatever an older one would ignore,
 * such as the approval rules.
 *
 * Read before the file is connected: connecting migrates it and may back it
 * up. A file that needs a later version is not migrated, patched or backed up
 * (SQLite itself may finish what a crash left half done). A Pacioli from
 * before issue 359 doesn't ask, and nothing here can make it.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import { Version } from 'utils/version';
import packageJson from '../../package.json';

export const MIN_APP_VERSION = 'minAppVersion';
/** The release users see; `version` stays Frappe Books' (docs/versioning.md). */
export const RUNNING: string = packageJson.pacioliVersion;

export class NewerFileError extends Error {
  readonly code = 'FILE_NEEDS_NEWER_PACIOLI';
  readonly reason = 'newer_file' as const;
  readonly shownAs = 'newer_file' as const;
  constructor(readonly file: string, readonly needs: string) {
    super(
      `This company file needs Pacioli ${needs} or later, and this is ${RUNNING}. Nothing in it was changed. Install that version, or ask whoever set up Pacioli. (${file})`
    );
    this.name = 'NewerFileError';
  }

  /** For an answer. */
  get details() {
    return { file: this.file, needs: this.needs, running: RUNNING };
  }
}

/** What the file asks for, or null; it isn't written to. */
function neededBy(file: string): string | null {
  if (!file || file === ':memory:' || !fs.existsSync(file)) return null;
  const db = new BetterSQLite3(file, { fileMustExist: true, timeout: 5000 });
  try {
    db.pragma('query_only = ON');
    if (
      !db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'SingleValue'"
        )
        .get()
    )
      return null;
    const row = db
      .prepare(
        "SELECT value FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = ?"
      )
      .get(MIN_APP_VERSION) as { value: unknown } | undefined;
    return row?.value ? String(row.value) : null;
  } catch (error) {
    // Not a company file: opening it says so.
    if ((error as { code?: string }).code === 'SQLITE_NOTADB') return null;
    throw error;
  } finally {
    db.close();
  }
}

/** Throws NewerFileError when this Pacioli may not open `file`; reads only. */
export function refuseNewerFile(file: string): void {
  const needs = neededBy(file);
  if (!needs) return;
  // What isn't a version was written by one that this Pacioli doesn't know.
  if (!/^\d+\.\d+\.\d+$/.test(needs) || Version.gt(needs, RUNNING))
    throw new NewerFileError(file, needs);
}
