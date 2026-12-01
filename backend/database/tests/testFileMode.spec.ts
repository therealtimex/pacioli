/**
 * Spike 07 WP3 r3: the company file, its side files and its backups are
 * readable by their owner only (backend/database/fileMode.ts), when created
 * and when opened, in plugin and source installs alike (both open through
 * DatabaseCore).
 */
import BetterSQLite3 from 'better-sqlite3';
import {
  createPrivateDbFile,
  restrictDbFiles,
} from 'backend/database/fileMode';
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';

const windows = process.platform === 'win32';
const mode = (p: string) => fs.statSync(p).mode & 0o777;
const octal = (p: string) => mode(p).toString(8);
const made: string[] = [];
const tmp = (name: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pacioli-mode-${name}-`));
  made.push(dir);
  return dir;
};

// #55: each test sets the umask it runs under and puts it back, instead of
// one umask for the whole tape run. A company file must be 0600 whatever
// the user's umask, so the cases that create files run under several:
// 022 (the usual: SQLite alone would make 0644), 002, 000 and 077.
const UMASKS = [0o022, 0o002, 0o000, 0o077];
const show = (u: number) => u.toString(8).padStart(3, '0');
async function underUmask<T>(u: number, fn: () => T | Promise<T>) {
  const was = process.umask(u);
  try {
    return await fn();
  } finally {
    process.umask(was);
  }
}

/** File modes are POSIX: elsewhere an explicit skip, not a silent pass. */
function posix(t: test.Test, why?: { root: string }): boolean {
  if (windows) {
    t.skip('file modes are POSIX: not on Windows');
    return false;
  }
  if (why && process.getuid?.() === 0) {
    t.skip(why.root);
    return false;
  }
  return true;
}

test('createPrivateDbFile: a new file is 0600; an existing one is left alone', async (t) => {
  if (!posix(t)) return;
  const dir = tmp('create');
  for (const u of UMASKS)
    await underUmask(u, () => {
      const db = path.join(dir, `new-${show(u)}.books.db`);
      createPrivateDbFile(db);
      t.equal(octal(db), '600', `umask ${show(u)}: created 0600`);
      t.equal(fs.statSync(db).size, 0, 'empty: SQLite opens it as a new file');
    });

  await underUmask(0o022, () => {
    const other = path.join(dir, 'other.books.db');
    fs.writeFileSync(other, 'x', { mode: 0o644 });
    createPrivateDbFile(other);
    t.equal(
      fs.readFileSync(other, 'utf8'),
      'x',
      'an existing file is not touched'
    );

    t.doesNotThrow(
      () => createPrivateDbFile(path.join(dir, 'no', 'such', 'a.db')),
      'no such folder: left for SQLite to report'
    );
    t.doesNotThrow(() => createPrivateDbFile(':memory:'), ':memory:');
    t.notOk(fs.existsSync(':memory:'), 'no file named :memory:');
  });
});

test('restrictDbFiles: the file and its -wal, -shm and -journal', async (t) => {
  if (!posix(t)) return;
  await underUmask(0o022, () => {
    const dir = tmp('restrict');
    const db = path.join(dir, 'c.books.db');
    const files = [db, `${db}-wal`, `${db}-shm`, `${db}-journal`];
    for (const f of files) fs.writeFileSync(f, '', { mode: 0o644 });
    const unrelated = path.join(dir, 'c.books.db.txt');
    fs.writeFileSync(unrelated, '', { mode: 0o644 });

    t.deepEqual(
      restrictDbFiles(db, () => undefined),
      [],
      'no failures'
    );
    t.deepEqual(
      files.map(octal),
      ['600', '600', '600', '600'],
      'all four are 0600'
    );
    t.equal(
      octal(unrelated),
      '644',
      'other files in the folder are not touched'
    );

    // Only the file: missing side files are fine.
    const lone = path.join(dir, 'lone.books.db');
    fs.writeFileSync(lone, '', { mode: 0o664 });
    t.deepEqual(
      restrictDbFiles(lone, () => undefined),
      [],
      'no side files'
    );
    t.equal(octal(lone), '600', 'lone file 0600');

    // A link to the company file: its target is made private.
    const target = path.join(dir, 'target.books.db');
    const link = path.join(dir, 'link.books.db');
    fs.writeFileSync(target, '', { mode: 0o644 });
    fs.symlinkSync(target, link);
    restrictDbFiles(link, () => undefined);
    t.equal(octal(target), '600', 'the target of a link');

    t.deepEqual(restrictDbFiles(':memory:'), [], ':memory: is skipped');
  });
});

test('restrictDbFiles: a failure is logged and the file still opens', async (t) => {
  const root = 'as root every file is readable: the failure cannot be made';
  if (!posix(t, { root })) return;
  await underUmask(0o022, () => {
    const dir = tmp('fail');
    const sub = path.join(dir, 'locked');
    fs.mkdirSync(sub);
    const db = path.join(sub, 'c.books.db');
    fs.writeFileSync(db, '', { mode: 0o644 });
    fs.chmodSync(sub, 0o600); // no search permission: stat fails with EACCES
    const logs: string[] = [];
    let failed: string[] = [];
    t.doesNotThrow(() => {
      failed = restrictDbFiles(db, (m) => logs.push(m));
    }, 'never throws');
    fs.chmodSync(sub, 0o700);
    t.equal(failed[0], db, 'the file is reported (its side files fail alike)');
    t.ok(
      logs.length === failed.length &&
        logs.every((m) => m.includes('could not make') && m.includes('0600')),
      'each logged'
    );
  });
});

test('SQLite gives the side files it creates the database file mode', async (t) => {
  if (!posix(t)) return;
  const dir = tmp('sqlite');
  for (const u of UMASKS)
    await underUmask(u, () => {
      const db = path.join(dir, `w-${show(u)}.books.db`);
      createPrivateDbFile(db);
      const conn = new BetterSQLite3(db);
      conn.pragma('journal_mode = WAL');
      conn.exec('create table t (x)');
      conn.exec('insert into t values (1)');
      t.equal(octal(db), '600', `umask ${show(u)}: the file`);
      t.equal(octal(`${db}-wal`), '600', `umask ${show(u)}: -wal`);
      t.equal(octal(`${db}-shm`), '600', `umask ${show(u)}: -shm`);
      conn.close();
    });
});

class BackupDemux extends DatabaseManager {
  constructor() {
    super();
    this.backupInTests = true;
  }
}

async function openCompany(dbPath: string) {
  const fyo = new Fyo({
    DatabaseDemux: BackupDemux,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await initializeInstance(dbPath, false, '', fyo);
  return fyo;
}

test('a company created and opened through the core: 0600, backups too', async (t) => {
  if (!posix(t)) return;
  for (const u of [0o022, 0o000]) await underUmask(u, () => companyModes(t, u));
});

async function companyModes(t: test.Test, u: number) {
  const dir = tmp(`company-${show(u)}`);
  const dbPath = path.join(dir, 'company.books.db');

  // Created.
  let fyo = await openCompany(dbPath);
  t.equal(octal(dbPath), '600', `umask ${show(u)}: a new company file is 0600`);
  await fyo.close();

  // Opened again after something made it world-readable.
  fs.chmodSync(dbPath, 0o644);
  fs.writeFileSync(`${dbPath}-shm`, '', { mode: 0o644 }); // a stray side file
  fyo = await openCompany(dbPath);
  t.equal(octal(dbPath), '600', 'set back to 0600 when opened');
  t.equal(octal(`${dbPath}-shm`), '600', 'its side file too');
  await fyo.close();

  const backups = path.join(dir, 'backups');
  t.equal(
    octal(backups),
    '700',
    `umask ${show(u)}: the backups folder is created 0700`
  );
  const copies = fs.readdirSync(backups).filter((n) => n.endsWith('.books.db'));
  t.ok(copies.length >= 1, `${copies.length} open-time backups`);
  t.deepEqual(
    copies.map((n) => octal(path.join(backups, n))),
    copies.map(() => '600'),
    'every open-time backup is 0600'
  );
  t.notOk(
    fs.readdirSync(backups).some((n) => n.endsWith('.tmp')),
    `umask ${show(u)}: no temporary files left`
  );
}

test('file modes: close', (t) => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
  t.notOk(
    made.some((d) => fs.existsSync(d)),
    'every temp folder this spec made is gone'
  );
  t.end();
});
