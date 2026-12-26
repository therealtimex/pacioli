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
 * The rule (lead's decisions, 2026-11-28; issue 362, 2026-12-24):
 * - Only those two names are ever pruned. Anything else in the folder, and
 *   anything whose name starts with `manual-` (in any letter case), is never touched.
 * - For each kind and company file on its own, a backup stays if it is
 *     one of the 10 newest,
 *     the first or the last one of its hour, for 48 hours,
 *     the last one of its day, for 30 days, or
 *     the last one of its month, for a year.
 *   The rest goes. Hours, days and months are UTC, by the time in the name:
 *   what may go follows from the names and the clock alone. The hour's rule
 *   limits what a program that keeps restarting leaves behind, and keeps
 *   the last good backup from before it.
 * - The clock may be wrong. A backup dated later than now stays, and no part
 *   of the rule counts it: it can't push a real one out. And a backup's age
 *   counts from the second newest one, not from now: one start with the
 *   clock a year ahead then removes nothing for it.
 * - It runs only right after a new backup has been written: the core calls
 *   it once its open-time copy is in place, never before. The new backup
 *   itself always stays, and must pass `PRAGMA integrity_check` before
 *   anything goes.
 * - PACIOLI_BACKUP_KEEP raises the count (a value below 10 keeps 10); 0 or
 *   less turns pruning off.
 * - Each pruned file's name is logged.
 * - A copy somebody moved out and put back stays for good (issue 373):
 *   backupsPutBack.ts says how it is known.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { findPutBack, rememberCopies } from './backupsPutBack';

export const DEFAULT_KEEP = 10;
export const KEEP_HOURS = 48;
export const KEEP_DAYS = 30;
/** A year, a leap year's day included. */
export const KEEP_MONTHS_DAYS = 366;
const HOUR = 60 * 60 * 1000;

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

/**
 * The time a name says, or null if there is no such time: JavaScript reads
 * 31 February as 3 March, and a name like that isn't one Pacioli wrote.
 */
function timeOf(iso: string): Date | null {
  const at = new Date(iso);
  return Number.isNaN(+at) || at.toISOString() !== iso ? null : at;
}

/** The backup this file name says Pacioli made, or null (never prune it). */
export function parseBackupName(name: string): BackupFile | null {
  // Any letter case: `Manual-…` and `MANUAL-…` are the person's too (r19 note 2).
  if (name.toLowerCase().startsWith('manual-')) return null;
  let m = OPEN.exec(name);
  if (m) {
    const [, base, , y, mo, d, h, mi, s, ms] = m;
    const at = timeOf(`${y}-${mo}-${d}T${h}:${mi}:${s}.${ms}Z`);
    return at && { name, kind: 'open', base, at };
  }
  m = UPDATE.exec(name);
  if (m) {
    const [, base, , , y, mo, d, h, mi, s] = m;
    const at = timeOf(`${y}-${mo}-${d}T${h}:${mi}:${s}.000Z`);
    return at && { name, kind: 'update', base, at };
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

/**
 * Which backups the rule removes (nothing is deleted here). `written`: the
 * name of the backup just made, which stays whatever its time says.
 * `putBack`: copies somebody put back: they stay, and no part of the rule
 * counts them, so they can't push another one out.
 */
export function backupsToPrune(
  names: string[],
  options: {
    keep?: number | null;
    now?: Date;
    written?: string;
    putBack?: Set<string>;
  } = {}
): string[] {
  const keep = options.keep === undefined ? DEFAULT_KEEP : options.keep;
  if (keep === null) return [];
  const now = (options.now ?? new Date()).getTime();

  const groups = new Map<string, BackupFile[]>();
  for (const name of names) {
    const b = parseBackupName(name);
    // Later than now: it stays, and it doesn't count.
    if (!b || b.at.getTime() > now || options.putBack?.has(name)) continue;
    const key = `${b.kind}\0${b.base}`;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }

  const prune: string[] = [];
  for (const files of groups.values()) {
    // Newest first.
    files.sort(
      (a, b) => b.at.getTime() - a.at.getTime() || b.name.localeCompare(a.name)
    );
    const from = (files[1]?.at ?? new Date(now)).getTime();
    const young = (f: BackupFile, limit: number) =>
      from - f.at.getTime() < limit;
    const stays = new Set(files.slice(0, keep).map((f) => f.name));
    if (options.written) stays.add(options.written);
    const seen = new Set<string>();
    const firstOfHour = new Map<string, BackupFile>();
    for (const f of files) {
      const iso = f.at.toISOString();
      const hour = iso.slice(0, 13);
      // The first one met of an hour, a day or a month is its last one.
      for (const [part, limit] of [
        [hour, KEEP_HOURS * HOUR],
        [iso.slice(0, 10), KEEP_DAYS * 24 * HOUR],
        [iso.slice(0, 7), KEEP_MONTHS_DAYS * 24 * HOUR],
      ] as const) {
        if (young(f, limit) && !seen.has(part)) stays.add(f.name);
        seen.add(part);
      }
      firstOfHour.set(hour, f);
    }
    for (const f of firstOfHour.values())
      if (young(f, KEEP_HOURS * HOUR)) stays.add(f.name);
    for (const f of files) if (!stays.has(f.name)) prune.push(f.name);
  }
  return prune.sort();
}

/** Why this backup can't be relied on, or null: it opens and is whole. */
export function backupFault(file: string): string | null {
  try {
    const db = new BetterSQLite3(file, { readonly: true, fileMustExist: true });
    try {
      // SQLite calls an empty file whole.
      if (!db.pragma('page_count', { simple: true })) return 'it is empty';
      const said = db.pragma('integrity_check', { simple: true });
      return said === 'ok' ? null : String(said);
    } finally {
      db.close();
    }
  } catch (error) {
    return (error as Error).message;
  }
}

/**
 * Prune `folder` by the rule; call only after a new backup was written
 * there, and name it (`written`, a full path in `folder`): it is checked
 * before anything goes, and with a fault nothing does. The check runs only
 * when something would go. Returns the names removed. A file that cannot be
 * removed is left and logged; pruning never fails the open.
 */
export function pruneBackups(
  folder: string,
  written: string,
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
  const now = options.now ?? new Date();
  const copies = names
    .map(parseBackupName)
    .filter((b): b is BackupFile => b !== null);
  const putBack = findPutBack(
    folder,
    copies.filter((b) => b.name !== path.basename(written)),
    now,
    log
  );
  const prune = backupsToPrune(names, {
    putBack,
    keep: keepCount(options.env),
    now,
    written: path.basename(written),
  });
  const fault = prune.length ? backupFault(written) : null;
  if (fault) {
    log(
      `[pacioli] no backup pruned: the new one, ${path.basename(
        written
      )}, failed its check: ${fault}`
    );
    prune.length = 0;
  }
  const removed: string[] = [];
  for (const name of prune) {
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
  rememberCopies(
    folder,
    copies.map((b) => b.name).filter((n) => !removed.includes(n)),
    putBack,
    now,
    log
  );
  return removed;
}
