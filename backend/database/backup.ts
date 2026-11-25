/**
 * Pacioli (Spike 04 / WP1.5): backups never overwrite each other.
 *
 * Upstream named the backup taken when a file is opened by file, version and
 * day, so a second open on the same day wrote over the first. A backup is now
 * written to a temporary file, hashed, and placed under a name that carries
 * the open's timestamp and the content's SHA-256:
 *
 *   backups/<file>_<version>_<YYYY-MM-DDTHH-mm-ss-SSSZ>_<sha12>.books.db
 *
 * Placing never replaces an existing file: a hard link (or, where the file
 * system has none, a copy with COPYFILE_EXCL) fails if the name exists.
 */
import crypto from 'crypto';
import fs from 'fs-extra';
import { DatabaseError } from 'fyo/utils/errors';
import path from 'path';

export function sha256File(filePath: string): string {
  return crypto
    .createHash('sha256')
    .update(fs.readFileSync(filePath))
    .digest('hex');
}

export function backupStamp(isoTime: string): string {
  return isoTime.replace(/[:.]/g, '-');
}

export function backupBaseName(dbPath: string): string {
  let fileName = path.parse(dbPath).name;
  if (fileName.endsWith('.books')) {
    fileName = fileName.slice(0, -6);
  }

  return fileName;
}

export function tempBackupPath(folder: string, base: string): string {
  const nonce = crypto.randomBytes(6).toString('hex');
  return path.join(folder, `.${base}.${process.pid}.${nonce}.tmp`);
}

/**
 * Moves the finished backup `tempPath` to `<prefix>_<sha12>.books.db`
 * (`prefix` is a full path in the same folder) and returns the final path. Never overwrites: if that name exists
 * with the same content, the existing file is kept; with other content the
 * backup is refused (the name says which content it must hold).
 */
export function placeBackup(tempPath: string, prefix: string): string {
  const sha = sha256File(tempPath);
  const finalPath = `${prefix}_${sha.slice(0, 12)}.books.db`;

  try {
    try {
      fs.linkSync(tempPath, finalPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw error;
      }

      fs.copyFileSync(tempPath, finalPath, fs.constants.COPYFILE_EXCL);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      fs.unlinkSync(tempPath);
      throw error;
    }

    const same = sha256File(finalPath) === sha;
    fs.unlinkSync(tempPath);
    if (!same) {
      throw new DatabaseError(
        `Backup ${finalPath} exists with other content; it was not ` +
          `overwritten and no backup was taken.`
      );
    }

    return finalPath;
  }

  fs.unlinkSync(tempPath);
  return finalPath;
}
