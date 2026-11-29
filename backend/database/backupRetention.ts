/**
 * Pacioli (Spike 07 WP3 r2): how long the app keeps its own backups.
 *
 * Two kinds of backup land in `<data dir>/backups/`, both made by Pacioli:
 *   open      the core's copy on every open (backend/database/backup.ts):
 *             <file>_<version>_<YYYY-MM-DDTHH-mm-ss-SSSZ>_<sha12>.books.db
 *   update    the launcher's copy before a new build opens the file
 *             (local-app/backup.js):
 *             <file>-before-<version>-<build sha>-<YYYYMMDDTHHMMSSZ>.db
 *
 * The rule (lead's decision, 2026-11-28):
 * - Only those two names are ever pruned. Anything else in the folder, and
 *   anything whose name starts with `manual-` (in any letter case), is never touched.
 * - For each kind and company file: keep the 10 newest, and every backup
 *   younger than 30 days (by the time in its name). The rest goes.
 * - It runs only right after a new backup has been written: the core calls
 *   it once its open-time copy is in place, never before.
 * - PACIOLI_BACKUP_KEEP raises the count (a value below 10 keeps 10); 0 or
 *   less turns pruning off.
 * - Each pruned file's name is logged.
 */
import fs from 'fs';
import path from 'path';

export const DEFAULT_KEEP = 10;
export const KEEP_DAYS = 30;

const OPEN =
  /^(.+)_(\d+\.\d+\.\d+[^_]*)_(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_[0-9a-f]{12}\.books\.db$/;
const UPDATE =
  /^(.+)-before-(.+)-([0-9a-f]{7,40}|unknown)-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/;

export interface BackupFile {
  name: string;
  kind: 'open' | 'update';
  base: string;
  at: Date;
}

/** The backup this file name says Pacioli made, or null (never prune it). */
export function parseBackupName(name: string): BackupFile | null {
  // Any letter case: `Manual-…` and `MANUAL-…` are the person's too (r19 note 2).
  if (name.toLowerCase().startsWith('manual-')) return null;
  let m = OPEN.exec(name);
  if (m) {
    const [, base, , y, mo, d, h, mi, s, ms] = m;
    return {
      name,
      kind: 'open',
      base,
      at: new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}.${ms}Z`),
    };
  }
  m = UPDATE.exec(name);
  if (m) {
    const [, base, , , y, mo, d, h, mi, s] = m;
    return {
      name,
      kind: 'update',
      base,
      at: new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`),
    };
  }
  return null;
}

/** The count to keep: PACIOLI_BACKUP_KEEP raises it; 0 or less means never prune (null). */
export function keepCount(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = env.PACIOLI_BACKUP_KEEP?.trim();
  if (!raw) return DEFAULT_KEEP;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_KEEP;
  if (n <= 0) return null;
  return Math.max(DEFAULT_KEEP, Math.floor(n));
}

/** Which backups in `folder` the rule removes (nothing is deleted here). */
export function backupsToPrune(
  names: string[],
  options: { keep?: number | null; now?: Date } = {}
): string[] {
  const keep = options.keep === undefined ? DEFAULT_KEEP : options.keep;
  if (keep === null) return [];
  const cutoff =
    (options.now ?? new Date()).getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000;

  const groups = new Map<string, BackupFile[]>();
  for (const name of names) {
    const b = parseBackupName(name);
    if (!b || Number.isNaN(+b.at)) continue;
    const key = `${b.kind}\0${b.base}`;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }

  const prune: string[] = [];
  for (const files of groups.values()) {
    files.sort(
      (a, b) => b.at.getTime() - a.at.getTime() || b.name.localeCompare(a.name)
    );
    files.forEach((f, i) => {
      if (i >= keep && f.at.getTime() < cutoff) prune.push(f.name);
    });
  }
  return prune.sort();
}

/**
 * Prune `folder` by the rule; call only after a new backup was written
 * there. Returns the names removed. A file that cannot be removed is left
 * and logged; pruning never fails the open.
 */
export function pruneBackups(
  folder: string,
  options: {
    env?: NodeJS.ProcessEnv;
    now?: Date;
    log?: (m: string) => void;
  } = {}
): string[] {
  // eslint-disable-next-line no-console
  const log = options.log ?? ((m: string) => console.log(m));
  if (!fs.existsSync(folder)) return [];
  const names = fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name);
  const removed: string[] = [];
  for (const name of backupsToPrune(names, {
    keep: keepCount(options.env),
    now: options.now,
  })) {
    try {
      fs.unlinkSync(path.join(folder, name));
      removed.push(name);
      log(`[pacioli] pruned backup ${name}`);
    } catch (error) {
      log(
        `[pacioli] could not prune backup ${name}: ${(error as Error).message}`
      );
    }
  }
  return removed;
}
