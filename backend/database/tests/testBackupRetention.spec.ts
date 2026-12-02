/**
 * Spike 07 WP3 r2: the app prunes only its own backups, keeping the 10
 * newest of each kind plus everything younger than 30 days, and only right
 * after a new backup was written (backend/database/backupRetention.ts).
 */
import {
  backupsToPrune,
  keepCount,
  parseBackupName,
  pruneBackups,
} from 'backend/database/backupRetention';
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

// #57 (lead r37): now, as the core reads it (a pinned clock included).
// "The core prunes right after its open-time backup" lets the core judge
// the planted copies' age by its own clock; a fixed NOW made them younger
// than that under a clock pinned before it.
const NOW = new Date();
const DAY = 24 * 60 * 60 * 1000;

/** The core's open-time name, `days` before NOW. */
function openName(days: number, base = 'pacioli') {
  const at = new Date(NOW.getTime() - days * DAY)
    .toISOString()
    .replace(/[:.]/g, '-');
  return `${base}_0.37.0_${at}_${'a'.repeat(12)}.books.db`;
}

/** The launcher's update name, `days` before NOW. */
function updateName(days: number, base = 'pacioli.books') {
  const at = new Date(NOW.getTime() - days * DAY)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  return `${base}-before-0.1.1-plugintest.1-dc882cc8-${at}.db`;
}

test('names: only the two the app makes', (t) => {
  t.deepEqual(
    [parseBackupName(openName(1))?.kind, parseBackupName(openName(1))?.base],
    ['open', 'pacioli']
  );
  t.deepEqual(
    [
      parseBackupName(updateName(1))?.kind,
      parseBackupName(updateName(1))?.base,
    ],
    ['update', 'pacioli.books']
  );
  t.equal(
    parseBackupName(updateName(1))!.at.toISOString(),
    new Date(NOW.getTime() - DAY).toISOString().replace(/\.\d+Z$/, '.000Z')
  );
  for (const name of [
    `manual-${openName(400)}`,
    `manual-${updateName(400)}`,
    `Manual-${openName(400)}`,
    `MANUAL-${updateName(400)}`,
    'manual-before-the-big-import.db',
    'rta-2025-12-31.db',
    `${updateName(400)}.failed`,
    `.${openName(400)}.tmp`,
    'pacioli.books.db',
    'notes.txt',
  ]) {
    t.equal(parseBackupName(name), null, `never: ${name}`);
  }
  t.end();
});

test('PACIOLI_BACKUP_KEEP raises the count; 0 or less never prunes', (t) => {
  t.equal(keepCount({}), 10, 'unset: 10');
  t.equal(keepCount({ PACIOLI_BACKUP_KEEP: '25' }), 25, '25');
  t.equal(keepCount({ PACIOLI_BACKUP_KEEP: '5' }), 10, 'below 10 keeps 10');
  t.equal(keepCount({ PACIOLI_BACKUP_KEEP: '0' }), null, '0: never prune');
  t.equal(
    keepCount({ PACIOLI_BACKUP_KEEP: '-3' }),
    null,
    'negative: never prune'
  );
  t.equal(keepCount({ PACIOLI_BACKUP_KEEP: 'many' }), 10, 'not a number: 10');
  t.end();
});

test('the rule: 10 newest per kind and file, plus everything under 30 days', (t) => {
  const old = Array.from({ length: 15 }, (_, i) => openName(40 + i)); // 40..54 days
  const young = Array.from({ length: 12 }, (_, i) => openName(i)); // 0..11 days
  const updates = Array.from({ length: 12 }, (_, i) => updateName(31 + i)); // all old
  const other = Array.from({ length: 11 }, (_, i) => openName(60 + i, 'other')); // another file
  const never = [`manual-${openName(400)}`, 'rta-2025-12-31.db'];
  const names = [...old, ...young, ...updates, ...other, ...never];

  const pruned = backupsToPrune(names, { now: NOW });
  // open/pacioli: 27 files; the 10 newest are all young; every young one stays
  // (under 30 days); every old one is past the 10 and old: all 15 go.
  t.deepEqual(
    pruned.filter((n) => n.startsWith('pacioli_')),
    [...old].sort(),
    'the open-time copies older than 30 days beyond the newest 10'
  );
  t.deepEqual(
    pruned.filter((n) => n.includes('-before-')),
    updates.slice(10).sort(),
    'update backups: the 10 newest kept, the 2 oldest go'
  );
  t.deepEqual(
    pruned.filter((n) => n.startsWith('other_')),
    [other[10]],
    'another company file counts on its own: its oldest of 11'
  );
  t.notOk(
    pruned.some((n) => never.includes(n)),
    'manual-* and foreign files never'
  );

  t.deepEqual(
    backupsToPrune(names, { now: NOW, keep: null }),
    [],
    'keep null: nothing'
  );
  t.deepEqual(
    backupsToPrune(updates, { now: NOW, keep: 25 }),
    [],
    'a higher count keeps them all'
  );
  t.deepEqual(
    backupsToPrune(
      Array.from({ length: 30 }, (_, i) => openName(i / 2)),
      { now: NOW }
    ),
    [],
    'thirty young backups: all kept'
  );
  t.end();
});

test('pruneBackups deletes only what the rule names, and logs each', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-retention-'));
  const names = [
    ...Array.from({ length: 12 }, (_, i) => updateName(31 + i)),
    `manual-${updateName(400)}`,
    'keep-me.db',
  ];
  for (const n of names) fs.writeFileSync(path.join(dir, n), 'x');
  fs.mkdirSync(path.join(dir, updateName(500))); // a folder with a backup's name: not a file
  const logs: string[] = [];
  const removed = pruneBackups(dir, {
    now: NOW,
    env: {},
    log: (m) => logs.push(m),
  });
  t.equal(removed.length, 2, 'two removed');
  t.deepEqual(
    logs,
    removed.map((n) => `[pacioli] pruned backup ${n}`),
    'each logged by name'
  );
  const left = fs.readdirSync(dir);
  t.ok(
    left.includes(`manual-${updateName(400)}`) && left.includes('keep-me.db'),
    'manual and foreign files stay'
  );
  t.ok(left.includes(updateName(500)), 'the folder stays');
  t.equal(
    left.filter((n) => n.includes('-before-') && !n.startsWith('manual-'))
      .length,
    11,
    '10 update backups + the folder'
  );

  const off = pruneBackups(dir, {
    now: NOW,
    env: { PACIOLI_BACKUP_KEEP: '0' },
    log: () => undefined,
  });
  t.deepEqual(off, [], 'PACIOLI_BACKUP_KEEP=0: nothing');
  t.end();
});

class BackupDemux extends DatabaseManager {
  constructor() {
    super();
    this.backupInTests = true;
  }
}

test('the core prunes right after its open-time backup, not before', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-retention-open-'));
  const dbPath = path.join(dir, 'company.books.db');
  const backups = path.join(dir, 'backups');

  const open = async () => {
    const fyo = new Fyo({
      DatabaseDemux: BackupDemux,
      AuthDemux: DummyAuthDemux,
      isTest: true,
      isElectron: false,
    });
    fyo.store.appVersion = '0.37.0';
    registerPostingGate(fyo, allowAllPostingGateForTests);
    await initializeInstance(dbPath, false, '', fyo);
    await fyo.close();
  };

  // Create the company; then plant 12 old open-time copies of it.
  await open();
  fs.ensureDirSync(backups);
  const planted = Array.from({ length: 12 }, (_, i) =>
    openName(100 + i, 'company')
  );
  for (const n of planted) fs.writeFileSync(path.join(backups, n), 'old');
  fs.writeFileSync(
    path.join(backups, `manual-${openName(400, 'company')}`),
    'mine'
  );

  const before = fs.readdirSync(backups);
  await open();
  const after = fs.readdirSync(backups);
  const added = after.filter((n) => !before.includes(n));
  t.equal(added.length, 1, 'the open made one new backup');
  t.ok(parseBackupName(added[0])?.kind === 'open', 'an open-time copy');
  const openCopies = after.filter((n) => parseBackupName(n)?.kind === 'open');
  // The new one and the ones from creating the company are young; the 12
  // planted are 100+ days old: the newest 10 overall are kept.
  t.equal(
    openCopies.length >= 10,
    true,
    `${openCopies.length} open-time copies kept (at least 10)`
  );
  const prunedNames = planted.filter((n) => !after.includes(n));
  t.ok(prunedNames.length > 0, `${prunedNames.length} old copies pruned`);
  t.ok(
    prunedNames.every(
      (n) => planted.indexOf(n) >= planted.length - prunedNames.length
    ),
    'the oldest ones'
  );
  t.ok(after.includes(`manual-${openName(400, 'company')}`), 'manual-* kept');
});
