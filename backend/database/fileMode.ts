/**
 * Pacioli (Spike 07 WP3 r3): a company file is readable by its owner only.
 *
 * SQLite creates a new database with the process umask (usually 0644), so
 * any account on the computer could read the books. The file is now created
 * 0600 before SQLite opens it, and set to 0600 each time it is opened, with
 * the `-wal`, `-shm` and `-journal` files beside it. SQLite gives the files
 * it creates later the database file's own mode, so they follow.
 *
 * The folder holding the file may be private too (the plugin's data folder
 * is 0700), but the file does not rely on it. On Windows, chmod only sets
 * the read-only flag, and 0600 leaves the file writable.
 */
import fs from 'fs';

export const DB_FILE_MODE = 0o600;
export const DB_FOLDER_MODE = 0o700;
export const SIDE_FILES = ['-wal', '-shm', '-journal'];

/** Whether `dbPath` is a file on disk (not `:memory:` or a `file:` URI). */
export function isDiskPath(dbPath: string | undefined): dbPath is string {
  return !!dbPath && dbPath !== ':memory:' && !dbPath.startsWith('file:');
}

/**
 * Creates `dbPath` empty with mode 0600 if it does not exist. An empty file
 * is a valid empty SQLite database, so SQLite opens it as a new one.
 */
export function createPrivateDbFile(dbPath: string): void {
  if (!isDiskPath(dbPath) || fs.existsSync(dbPath)) {
    return;
  }

  try {
    fs.closeSync(fs.openSync(dbPath, 'wx', DB_FILE_MODE));
  } catch (error) {
    // EEXIST: created meanwhile, and restrictDbFiles sets its mode.
    // ENOENT: no such folder; SQLite reports that itself, as before.
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EEXIST' && code !== 'ENOENT') {
      throw error;
    }
  }
}

/**
 * Sets `dbPath` and the side files that exist to 0600. Returns the files
 * whose mode it could not set; it never stops the books from opening.
 */
export function restrictDbFiles(
  dbPath: string,
  // eslint-disable-next-line no-console
  log: (message: string) => void = (m) => console.warn(m)
): string[] {
  if (!isDiskPath(dbPath)) {
    return [];
  }

  const failed: string[] = [];
  for (const file of [dbPath, ...SIDE_FILES.map((s) => dbPath + s)]) {
    try {
      // stat follows a link, as chmod and SQLite do.
      const stat = fs.statSync(file);
      if (!stat.isFile() || (stat.mode & 0o777) === DB_FILE_MODE) {
        continue;
      }

      fs.chmodSync(file, DB_FILE_MODE);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }

      failed.push(file);
      log(
        `[pacioli] could not make ${file} private (mode 0600): ${
          (error as Error).message
        }`
      );
    }
  }

  return failed;
}
