/**
 * Spike 04 / WP1.5: each backup taken when a file is opened has its own name
 * (timestamp and SHA-256), and no backup ever overwrites another.
 */
import { placeBackup, sha256File } from 'backend/database/backup';
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'src/utils/initialization';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-backups-'));
const dbPath = path.join(tmp, 'company.books.db');
const backupDir = path.join(tmp, 'backups');
const NAME =
  /^company_[^_]+_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z_([0-9a-f]{12})\.books\.db$/;

class BackupDemux extends DatabaseManager {
  constructor() {
    super();
    this.backupInTests = true;
  }
}

function newFyo() {
  const fyo = new Fyo({
    DatabaseDemux: BackupDemux,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, allowAllPostingGateForTests);
  return fyo;
}

function backups() {
  return fs.existsSync(backupDir)
    ? fs
        .readdirSync(backupDir)
        .filter((f) => !f.startsWith('.'))
        .sort()
    : [];
}

function hashes() {
  return new Map(
    backups().map((f) => [f, sha256File(path.join(backupDir, f))])
  );
}

async function openAndClose() {
  const fyo = newFyo();
  await initializeInstance(dbPath, false, '', fyo);
  await fyo.close();
}

test('two opens on the same day: two backups, neither overwritten', async (t) => {
  const setup = newFyo();
  await setupVietnam(setup, dbPath);
  await setup.close();
  fs.removeSync(backupDir);

  await openAndClose();
  const first = hashes();
  t.equal(
    first.size,
    1,
    `the first open took one backup (${[...first.keys()].join(', ')})`
  );

  // Change the file between the opens, so the second backup differs.
  const fyo = newFyo();
  await initializeInstance(dbPath, false, '', fyo);
  await fyo.doc
    .getNewDoc('Party', { name: 'Khách hàng A', role: 'Customer' })
    .sync();
  await fyo.close();
  const second = hashes();
  t.equal(
    second.size,
    2,
    `the second open took its own (${[...second.keys()].join(', ')})`
  );

  await openAndClose();
  const third = hashes();
  t.equal(third.size, 3, 'and the third');

  for (const [file, hash] of first) {
    t.equal(third.get(file), hash, `${file} is unchanged by later opens`);
  }
  for (const [file, hash] of third) {
    const match = NAME.exec(file);
    t.ok(match, `${file}: <file>_<version>_<timestamp>_<sha12>.books.db`);
    t.equal(
      match?.[1],
      hash.slice(0, 12),
      `${file}: the name carries its SHA-256`
    );
  }
  t.equal(
    fs.readdirSync(backupDir).filter((f) => f.startsWith('.')).length,
    0,
    'no temporary file is left'
  );
});

test('placing a backup never replaces an existing file', (t) => {
  const dir = path.join(tmp, 'place');
  fs.ensureDirSync(dir);
  const prefix = path.join(dir, 'company_0.37.0_2026-01-01T00-00-00-000Z');

  const temp1 = path.join(dir, '.one.tmp');
  fs.writeFileSync(temp1, 'backup one');
  const placed = placeBackup(temp1, prefix);
  t.ok(
    fs.existsSync(placed) && !fs.existsSync(temp1),
    `placed ${path.basename(placed)}`
  );

  // The same content again: the existing file is kept.
  const temp2 = path.join(dir, '.two.tmp');
  fs.writeFileSync(temp2, 'backup one');
  t.equal(placeBackup(temp2, prefix), placed, 'same content: same file, kept');
  t.notOk(fs.existsSync(temp2), 'its temporary file is removed');

  // Someone put other content under the name this content would get.
  const temp3 = path.join(dir, '.three.tmp');
  fs.writeFileSync(temp3, 'backup three');
  const target = `${prefix}_${sha256File(temp3).slice(0, 12)}.books.db`;
  fs.writeFileSync(target, 'something else');
  t.throws(
    () => placeBackup(temp3, prefix),
    /exists with other content; it was not overwritten/,
    'other content under that name: refused'
  );
  t.equal(
    fs.readFileSync(target, 'utf8'),
    'something else',
    'the existing file is untouched'
  );
  t.equal(
    fs.readFileSync(placed, 'utf8'),
    'backup one',
    'the first backup is untouched'
  );
  t.end();
});

test('cleanup', (t) => {
  fs.removeSync(tmp);
  t.end();
});
