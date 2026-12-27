/**
 * Issue 376: the backups of a company file that is marked as a copy are named
 * as such by both writers, never push out the books' own, and are counted
 * apart. Files in a temp folder only (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import { initializeInstance } from 'setup/initialization';
import { allowAllPostingGateForTests } from 'tests/helpers';
import os from 'os';
import path from 'path';
import test from 'tape';
import { automaticBackups, backupRoom } from '../backupRoom';
import { backupsToPrune, parseBackupName } from '../backupRetention';
import { DatabaseManager } from '../manager';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { backupBeforeOpen } = require('../../../local-app/backup') as {
  backupBeforeOpen(options: object): Promise<{ backup: string | null }>;
};

class Backed extends DatabaseManager {
  constructor() {
    super();
    this.backupInTests = true;
  }
}
const MARK = (id: string) => JSON.stringify({ id, name: 'Trial' });

/** Opens the file as the server does; the core backs it up first. */
async function openCore(dbPath: string) {
  const fyo = new Fyo({
    DatabaseDemux: Backed,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await initializeInstance(dbPath, false, '', fyo);
  await fyo.close();
}

let first: string | null = null;
/** A company file with this mark, in a folder of its own. */
async function made(mark: string | null) {
  const newDir = () =>
    fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-copy-backups-'));
  if (!first) {
    first = path.join(newDir(), 'pacioli.books.db');
    await openCore(first);
  }
  const dir = newDir();
  const dbPath = path.join(dir, 'pacioli.books.db');
  fs.copyFileSync(first, dbPath);
  if (mark !== null) {
    const db = new BetterSQLite3(dbPath);
    db.prepare(
      "INSERT INTO SingleValue (name, parent, fieldname, value, created, modified, createdBy, modifiedBy) VALUES ('cc', 'SystemSettings', 'companyCopy', ?, '', '', '', '')"
    ).run(mark);
    db.close();
  }
  return { dir, dbPath, backups: path.join(dir, 'backups') };
}

test('376: both writers name a copy’s backup as one', async (t) => {
  for (const [mark, prefix] of [
    [null, ''],
    ['', ''],
    [MARK('7bd2aa00aa00aa00'), 'copy-7bd2-'],
    ['{"id":', 'copy-unknown-'],
    [MARK('../../up'), 'copy-unknown-'],
    ['null', 'copy-unknown-'],
  ] as const) {
    const { dir, dbPath, backups } = await made(mark);
    const appRoot = path.join(dir, 'app');
    fs.mkdirSync(appRoot);
    fs.writeFileSync(
      path.join(appRoot, '.pacioli-build.json'),
      JSON.stringify({ version: '0.4.62', sha: 'abcdef12' })
    );
    const { backup } = await backupBeforeOpen({
      dataDir: dir,
      dbPath,
      appRoot,
      Database: BetterSQLite3,
    });
    const launcher = parseBackupName(path.basename(backup!));
    t.deepEqual(
      [launcher?.kind, launcher?.base],
      ['update', `${prefix}pacioli.books`],
      `the launcher: ${String(mark)}`
    );

    await openCore(dbPath);
    const open = fs
      .readdirSync(backups)
      .map(parseBackupName)
      .filter((b) => b?.kind === 'open');
    t.deepEqual(
      open.map((b) => b!.base),
      [`${prefix}pacioli`],
      'the core'
    );

    const room = backupRoom(dbPath)!;
    t.deepEqual(
      [room.automatic.files, room.ofCopies.files, room.other.files],
      prefix ? [0, 2, 0] : [2, 0, 0],
      'counted apart'
    );
    t.equal(automaticBackups(dbPath)!.files, 2, 'all of them take room');
  }
});

test('376: a copy’s backups never push out the books’ own', (t) => {
  const now = new Date('2026-06-15T12:00:00.000Z');
  const at = (days: number) =>
    new Date(now.getTime() - days * 86_400_000)
      .toISOString()
      .replace(/[:.]/g, '-');
  const name = (base: string, days: number) =>
    `${base}_0.4.62_${at(days)}_${'a'.repeat(12)}.books.db`;
  const books = Array.from({ length: 10 }, (_, i) => name('pacioli', 60 + i));
  const copies = Array.from({ length: 25 }, (_, i) =>
    name('copy-7bd2-pacioli', 1 + i / 24)
  );
  const gone = backupsToPrune([...books, ...copies], { now });
  t.deepEqual(
    gone.filter((n) => books.includes(n)),
    [],
    'the ten of the books stay'
  );
  t.ok(
    backupsToPrune([...books, ...copies.map((n) => n.slice(10))], {
      now,
    }).some((n) => books.includes(n)),
    'under the books’ name they would have gone'
  );
  t.end();
});

/**
 * better-sqlite3 calls a copy done, with 0 pages and no file, when its first
 * step meets another program that holds the file. `run` with that in its way.
 */
async function whileHeld(run: () => Promise<unknown>) {
  const proto = BetterSQLite3.prototype as unknown as {
    backup(this: { name: string }, to: string): Promise<{ totalPages: number }>;
  };
  const { backup } = proto;
  const pages: number[] = [];
  proto.backup = async function (to) {
    const other = new BetterSQLite3(this.name);
    other.exec('begin exclusive');
    try {
      const done = await backup.call(this, to);
      pages.push(done.totalPages);
      return done;
    } finally {
      other.exec('rollback');
      other.close();
    }
  };
  try {
    await run();
    return { pages, refused: null };
  } catch (error) {
    return { pages, refused: String(error) };
  } finally {
    proto.backup = backup;
  }
}

test('a backup that made no file stops what it was made for', async (t) => {
  const launcher = await made(null);
  const appRoot = path.join(launcher.dir, 'app');
  fs.mkdirSync(appRoot);
  fs.writeFileSync(
    path.join(appRoot, '.pacioli-build.json'),
    JSON.stringify({ version: '0.4.72', sha: 'abcdef12' })
  );
  const start = () =>
    backupBeforeOpen({
      dataDir: launcher.dir,
      dbPath: launcher.dbPath,
      appRoot,
      Database: BetterSQLite3,
    });
  const first = await whileHeld(start);
  t.deepEqual(first.pages, [0], 'the launcher: done, it was told');
  t.match(first.refused ?? 'went on', /no such file/, 'and it stops');
  t.notOk(
    fs.existsSync(path.join(launcher.dir, 'last-opened.json')),
    'so the next start makes one'
  );
  t.ok((await start()).backup, 'which it does');

  // The core, before it changes a table.
  const core = await made(null);
  const db = new BetterSQLite3(core.dbPath);
  db.exec('alter table PricingRuleDetail add column zz text');
  db.close();
  const columns = () => {
    const x = new BetterSQLite3(core.dbPath, { readonly: true });
    const all = x.pragma('table_info(PricingRuleDetail)') as { name: string }[];
    x.close();
    return all.map((c) => c.name);
  };
  const dm = new Backed();
  const second = await whileHeld(() => dm.connectToDatabase(core.dbPath, 'us'));
  await dm.call('close');
  t.deepEqual(second.pages, [0], 'the core: done, it was told');
  t.match(second.refused ?? 'went on', /no such file/, 'and it stops');
  t.ok(columns().includes('zz'), 'before it changes the table');
});
