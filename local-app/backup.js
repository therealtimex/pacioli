/**
 * Back up the company file before a new build opens it (Spike 07 WP3 item 5).
 *
 * Opening a company file with a newer Pacioli runs its patches and schema
 * migrations, which cannot be undone. So before a build opens a file that a
 * different build (or no recorded build) opened last, the launcher copies
 * it with SQLite's online backup (what `sqlite3 .backup` does), makes the
 * copy mode 0600, checks it with `PRAGMA integrity_check`, and only then
 * lets the server open the file. A failed backup or check stops the start;
 * the company file is left as it was, and the failed copy is renamed
 * <name>.db.failed.
 *
 *   <data dir>/last-opened.json   { version, sha, at } of the build that last
 *                                 started on this data dir
 *   <data dir>/backups/<file>-before-<version>-<sha>-<UTC time>.db
 *                                 (of a copy: copy-<id>-<file>-before-…,
 *                                 copyPrefix.js)
 *   <data dir>/backups/sources/<sha256>   the attached source files, kept
 *                                 with it (issue 231, backupSources.js)
 *
 * The build is the one recorded in the app folder (.pacioli-build.json from
 * local-app/build.mjs, or .pacioli-plugin.json in a plugin artifact). A
 * development checkout has neither and is not backed up.
 */
/* eslint-disable */
const fs = require('fs');
const path = require('path');
const { keepSources } = require('./backupSources');
const { copyPrefix } = require('./copyPrefix');
const { whatIfReason } = require('./whatifCheck');

class BackupError extends Error {}

/** The build this app folder was made from, or null (a development checkout). */
function readBuild(appRoot) {
  for (const name of ['.pacioli-plugin.json', '.pacioli-build.json']) {
    const file = path.join(appRoot, name);
    if (fs.existsSync(file)) {
      const b = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (b.sha) return { version: b.version ?? null, sha: String(b.sha) };
    }
  }
  return null;
}

function readLastOpened(dataDir) {
  const file = path.join(dataDir, 'last-opened.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeLastOpened(dataDir, build, now) {
  const file = path.join(dataDir, 'last-opened.json');
  const tmp = `${file}.${process.pid}`;
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      { version: build.version, sha: build.sha, at: now.toISOString() },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  );
  fs.renameSync(tmp, file);
}

/**
 * Back the company file up if this build did not open it last.
 * Returns { backup: <path> | null, reason }.
 */
async function backupBeforeOpen({
  dataDir,
  dbPath,
  appRoot,
  Database,
  now = new Date(),
}) {
  const build = readBuild(appRoot);
  if (!build)
    return { backup: null, reason: 'development checkout (no build record)' };
  const last = readLastOpened(dataDir);
  if (!fs.existsSync(dbPath)) {
    writeLastOpened(dataDir, build, now);
    return { backup: null, reason: 'no company file yet' };
  }
  // Issue 234: a what-if copy put where a company file goes is never
  // backed up (a backup never holds a copy); the server refuses to open it.
  const whatIf = whatIfReason(Database, dbPath);
  if (whatIf)
    return {
      backup: null,
      reason: `a what-if copy (${whatIf}), never opened as books`,
    };
  if (last && last.sha === build.sha) {
    return { backup: null, reason: `opened last by this build (${build.sha})` };
  }

  const backups = path.join(dataDir, 'backups');
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  // The core's own open-time backups create it 0755 when they come first.
  fs.chmodSync(backups, 0o700);
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const base = path.basename(dbPath).replace(/\.db$/, '');
  const source = new Database(dbPath, { readonly: true, fileMustExist: true });
  let prefix;
  try {
    prefix = copyPrefix(source);
  } catch (err) {
    source.close();
    throw new BackupError(`backing up ${dbPath} failed: ${err.message}`);
  }
  const dest = path.join(
    backups,
    `${prefix}${base}-before-${build.version ?? 'unknown'}-${build.sha}-${stamp}.db`
  );
  if (fs.existsSync(dest)) {
    source.close();
    throw new BackupError(`${dest} exists already`);
  }

  // A copy that failed is renamed, so nobody restores it by mistake.
  const setAside = () => {
    if (fs.existsSync(dest)) fs.renameSync(dest, `${dest}.failed`);
  };
  try {
    await source.backup(dest);
  } catch (err) {
    setAside();
    throw new BackupError(`backing up ${dbPath} failed: ${err.message}`);
  } finally {
    source.close();
  }
  fs.chmodSync(dest, 0o600);

  const copy = new Database(dest, { readonly: true, fileMustExist: true });
  let check;
  try {
    check = copy.pragma('integrity_check', { simple: true });
  } finally {
    copy.close();
  }
  if (check !== 'ok') {
    setAside();
    throw new BackupError(
      `the backup ${dest} failed its integrity check: ${check}`
    );
  }

  writeLastOpened(dataDir, build, now);
  // Issue 231 part 2: the attached source files, kept with this backup.
  // Never stops the start (local-app/backupSources.js).
  const sources = keepSources(
    path.join(path.dirname(dbPath), 'sources'),
    backups
  );
  return {
    backup: dest,
    sources,
    reason: last
      ? `build ${build.sha} replaces ${last.sha} (${last.version ?? '?'})`
      : `no build recorded as having opened ${dbPath}`,
  };
}

/** A company folder's name (server/companyFolders.ts COMPANY_ID). */
const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * #46: each further company's file, as main's: <dataDir>/companies/<id>/
 * has its own last-opened.json and backups/. A folder whose name isn't a
 * company id, or without a company file, is left alone (the server lists
 * it as broken). Returns [{ id, backup, reason }] in id order; a failed
 * backup throws a BackupError naming the company, and stops the start.
 */
async function backupCompanyFolders({
  dataDir,
  appRoot,
  Database,
  now = new Date(),
}) {
  const root = path.join(dataDir, 'companies');
  if (!fs.existsSync(root)) return [];
  const done = [];
  for (const id of fs.readdirSync(root).sort()) {
    const dir = path.join(root, id);
    const dbPath = path.join(dir, 'pacioli.books.db');
    if (!COMPANY_ID.test(id) || id === 'main' || !fs.existsSync(dbPath))
      continue;
    // #64: an archived company (its folder's archived.json) is never
    // opened, so no build needs its backup; unarchive backs it up first.
    if (fs.existsSync(path.join(dir, 'archived.json'))) continue;
    try {
      const r = await backupBeforeOpen({
        dataDir: dir,
        dbPath,
        appRoot,
        Database,
        now,
      });
      done.push({ id, ...r });
    } catch (err) {
      throw new BackupError(`company ${id}: ${err.message}`);
    }
  }
  return done;
}

module.exports = {
  BackupError,
  backupBeforeOpen,
  backupCompanyFolders,
  readBuild,
  readLastOpened,
};
