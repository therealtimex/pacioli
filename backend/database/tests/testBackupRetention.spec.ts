/**
 * Spike 07 WP3 r2, issue 362: the app prunes only its own backups. Of each
 * kind it keeps the 10 newest, the first and last of each hour for 48 hours,
 * the last of each day for 30 days and of each month for a year, and it
 * prunes only right after a new backup was written and found whole
 * (backend/database/backupRetention.ts).
 */
import BetterSQLite3 from 'better-sqlite3';
import {
  backupFault,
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
const HOURS = (n: number) => n * 60 * 60 * 1000;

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

/** The rule once more, file by file and slowly: what stays. */
function staysBySimpleRule(
  names: string[],
  now: Date,
  keep: number,
  written?: string
) {
  const H = 60 * 60 * 1000;
  const all = names.map((n) => ({ n, b: parseBackupName(n) }));
  return names.filter((name) => {
    const b = parseBackupName(name);
    if (!b || name === written || +b.at > +now) return true;
    const others = all.filter(
      (o) =>
        o.n !== name &&
        o.b &&
        o.b.kind === b.kind &&
        o.b.base === b.base &&
        +o.b.at <= +now
    );
    const newer = others.filter(
      (o) =>
        +o.b!.at > +b.at || (+o.b!.at === +b.at && o.n.localeCompare(name) > 0)
    );
    // Its age counts from the second newest of its kind and file.
    const times = [...others.map((o) => +o.b!.at), +b.at].sort((x, y) => y - x);
    const age = (times[1] ?? +now) - +b.at;
    const same = (o: { b: typeof b | null }, chars: number) =>
      o.b!.at.toISOString().slice(0, chars) ===
      b.at.toISOString().slice(0, chars);
    if (newer.length < keep) return true;
    if (age < 30 * 24 * H && !newer.some((o) => same(o, 10))) return true;
    if (age < 366 * 24 * H && !newer.some((o) => same(o, 7))) return true;
    if (age >= 48 * H) return false;
    const older = others.filter((o) => !newer.includes(o));
    return !newer.some((o) => same(o, 13)) || !older.some((o) => same(o, 13));
  });
}

const at = (iso: string, base = 'pacioli') =>
  `${base}_0.4.53_${iso.replace(/[:.]/g, '-')}_${'b'.repeat(12)}.books.db`;
const updateAt = (iso: string, base = 'pacioli.books') =>
  `${base}-before-0.4.53-dc882cc8-${iso
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')}.db`;
const THEN = new Date('2026-12-24T12:00:00.000Z');

test('issue 362: the last of each day for 30 days, of each month for a year', (t) => {
  // Three a day, at 03, 09 and 15 UTC, for 500 days; the last at 09:00 today.
  const names: string[] = [];
  for (let d = 0; d < 500; d++)
    for (const h of ['03', '09', '15']) {
      const day = new Date(+THEN - d * DAY).toISOString().slice(0, 10);
      if (d || h !== '15') names.push(at(`${day}T${h}:00:00.000Z`));
    }
  const pruned = new Set(backupsToPrune(names, { now: THEN }));
  const stay = names.filter((n) => !pruned.has(n)).sort();
  const said = stay.map((n) =>
    parseBackupName(n)!.at.toISOString().slice(0, 13)
  );

  t.equal(names.length, 1499, 'made: 1,499 copies');
  t.deepEqual(
    said.filter((x) => x >= '2026-12-22'),
    [
      '2026-12-22T03',
      '2026-12-22T09',
      '2026-12-22T15',
      '2026-12-23T03',
      '2026-12-23T09',
      '2026-12-23T15',
      '2026-12-24T03',
      '2026-12-24T09',
    ],
    'the last days: all of them (the 10 newest, and one an hour)'
  );
  t.deepEqual(
    said.filter((x) => x < '2026-12-22' && x >= '2026-11-25'),
    [...Array(27)]
      .map(
        (_, i) =>
          `${new Date(Date.UTC(2026, 10, 25 + i))
            .toISOString()
            .slice(0, 10)}T15`
      )
      .flatMap((x) => (x === '2026-12-21T15' ? ['2026-12-21T09', x] : [x])),
    'then the last of each day (with the 9th and 10th newest)'
  );
  t.deepEqual(
    said.filter((x) => x < '2026-11-25'),
    [
      '2025-12-31T15',
      '2026-01-31T15',
      '2026-02-28T15',
      '2026-03-31T15',
      '2026-04-30T15',
      '2026-05-31T15',
      '2026-06-30T15',
      '2026-07-31T15',
      '2026-08-31T15',
      '2026-09-30T15',
      '2026-10-31T15',
      '2026-11-24T15',
    ],
    'then the last of each month for a year, and the 30th day'
  );
  t.end();
});

test('issue 362: a start every 15 seconds for two days', (t) => {
  // Good copies in the morning; from 10:20 on the program starts again and
  // again. Pruned after each start, as the core does it.
  const good = ['2026-12-22T08:05:00.000Z', '2026-12-22T10:02:00.000Z'].map(
    (x) => at(x)
  );
  let names = [...good];
  let most = 0;
  let goodUntil = 0;
  const from = Date.parse('2026-12-22T10:20:00.000Z');
  const starts = (2 * DAY) / 15000;
  for (let i = 0; i < starts; i++) {
    const now = new Date(from + i * 15000);
    const written = at(now.toISOString());
    names.push(written);
    const gone = new Set(backupsToPrune(names, { now, written }));
    names = names.filter((n) => !gone.has(n));
    most = Math.max(most, names.length);
    if (names.includes(good[1])) goodUntil = +now;
  }
  t.equal(starts, 11520, '11,520 starts');
  // At most 98 of the hours, the 10 newest, and a day's or a month's last.
  t.ok(most <= 98 + 10 + 3, `never more than ${most} copies`);
  const hours = (goodUntil - parseBackupName(good[1])!.at.getTime()) / HOURS(1);
  t.ok(
    hours >= 48 && hours < 48.02,
    `the hour's first copy, from before it began to fail, was there for ${hours.toFixed(
      2
    )} hours`
  );
  // Pruned once, at the end: the same copies.
  const every = [
    ...good,
    ...[...Array(starts)].map((_, i) =>
      at(new Date(from + i * 15000).toISOString())
    ),
  ];
  const end = new Date(from + (starts - 1) * 15000);
  const goneAtOnce = new Set(
    backupsToPrune(every, { now: end, written: every[every.length - 1] })
  );
  t.deepEqual(
    names,
    every.filter((n) => !goneAtOnce.has(n)),
    `at each start or once at the end: the same ${names.length}`
  );
  t.end();
});

test('issue 362: a clock that was set back, and names with odd times', (t) => {
  const future = [...Array(12)].map((_, i) =>
    at(new Date(+THEN + (i + 1) * 60000).toISOString())
  );
  // A minute apart, half a year ago: the 10 newest and the hour's first stay.
  const real = [...Array(14)].map((_, i) =>
    at(new Date(Date.UTC(2026, 5, 28, 9, 13 - i)).toISOString())
  );
  const goes = [real[10], real[11], real[12]].sort();
  t.deepEqual(
    backupsToPrune([...future, ...real], { now: THEN }),
    goes,
    'twelve copies from later than now stay, and push none of the 10 newest out'
  );
  // The clock is back by a year: the copy just made is the oldest by name.
  const back = new Date('2025-12-24T12:00:00.000Z');
  const written = at(back.toISOString());
  t.deepEqual(
    backupsToPrune([...real, written], { now: back, written }),
    [],
    'set back by a year: nothing goes'
  );
  // The clock was a year ahead when a copy was made, and is right again.
  const old = at('2025-01-05T09:00:00.000Z');
  t.deepEqual(
    backupsToPrune([...real, old], { now: THEN, written: old }),
    goes,
    'the copy just made stays, whatever its name says'
  );
  t.deepEqual(
    backupsToPrune([...real, old], { now: THEN }),
    [old, ...goes].sort(),
    'the same one, not just made, would go'
  );
  // The clock is a year ahead for one start (the verifier's case).
  const twice = [...Array(29)].flatMap((_, d) =>
    ['08', '17'].map((h) =>
      at(
        `${new Date(+THEN - (d + 1) * DAY)
          .toISOString()
          .slice(0, 10)}T${h}:00:00.000Z`
      )
    )
  );
  const today = at('2026-12-24T11:00:00.000Z');
  const right = backupsToPrune([...twice, today], {
    now: new Date('2026-12-24T11:00:01.000Z'),
    written: today,
  });
  const left = [...twice, today].filter((n) => !right.includes(n));
  const ahead = at('2027-12-24T11:30:00.000Z');
  const goneAhead = backupsToPrune([...left, ahead], {
    now: new Date('2027-12-24T11:30:01.000Z'),
    written: ahead,
  });
  t.ok(
    goneAhead.length <= 1,
    `a year ahead: ${goneAhead.length} of ${left.length} go`
  );
  for (const bad of [
    at('2025-02-31T09:00:00.000Z'),
    at('2025-13-01T09:00:00.000Z'),
    at('2025-01-01T24:00:00.000Z'),
    updateAt('2025-02-30T09:00:00.000Z'),
    updateAt('2025-01-01T09:61:00.000Z'),
  ])
    t.equal(parseBackupName(bad), null, `no such time, never pruned: ${bad}`);
  t.end();
});

test('issue 362: the two last updates, kinds and files on their own', (t) => {
  const updates = [...Array(14)].map((_, i) =>
    updateAt(new Date(Date.UTC(2024, 0, 28 - i * 100, 9)).toISOString())
  );
  const opens = [...Array(200)].map((_, i) =>
    at(new Date(+THEN - i * 60000).toISOString())
  );
  const other = [...Array(3)].map((_, i) =>
    at(new Date(Date.UTC(2023, 0, 1 + i)).toISOString(), 'other')
  );
  const pruned = backupsToPrune([...updates, ...opens, ...other], {
    now: THEN,
  });
  t.deepEqual(
    pruned.filter((n) => n.includes('-before-')),
    updates.slice(10).sort(),
    'update copies of years ago: the 10 newest stay, the last two among them'
  );
  t.notOk(
    pruned.some((n) => n.startsWith('other_')),
    'another company file counts on its own'
  );
  t.deepEqual(
    backupsToPrune([...updates, ...opens, ...other], { now: THEN, keep: null }),
    [],
    'pruning off: nothing'
  );
  t.deepEqual(
    backupsToPrune(updates, { now: THEN, keep: 25 }),
    [],
    'a higher count keeps them all'
  );
  t.end();
});

test('issue 362: 3,000 random folders, against the rule written out simply', (t) => {
  let seed = 362;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 2147483648) * n);
  };
  const spans = [
    HOURS(3),
    HOURS(50),
    HOURS(24 * 33),
    HOURS(24 * 400),
    HOURS(24 * 900),
  ];
  const wrong: string[] = [];
  let gone = 0;
  for (let k = 0; k < 3000; k++) {
    const now = new Date(+THEN + rnd(3 * 365) * DAY + rnd(DAY));
    const names = [...Array(1 + rnd(120))].map(() => {
      const iso = new Date(
        +now - rnd(spans[rnd(5)]) + rnd(20) * (rnd(8) ? 0 : 1) * 3600000
      )
        .toISOString()
        .replace(/\.\d+Z$/, rnd(2) ? '.000Z' : '.500Z');
      return [at, updateAt][rnd(2)](
        iso,
        ['pacioli', 'other', 'a_b-before-c'][rnd(3)]
      );
    });
    const folder = [...new Set([...names, `manual-${names[0]}`, 'notes.txt'])];
    const written = rnd(3) ? folder[0] : undefined;
    const keep = [10, 10, 12][rnd(3)];
    const pruned = backupsToPrune(folder, { now, keep, written });
    gone += pruned.length;
    const stay = staysBySimpleRule(folder, now, keep, written);
    const mine = folder.filter((n) => !pruned.includes(n));
    if (JSON.stringify(mine) !== JSON.stringify(stay))
      wrong.push(`folder ${k}`);
    // Again at once: nothing more goes.
    if (backupsToPrune(mine, { now, keep, written }).length)
      wrong.push(`again ${k}`);
  }
  t.deepEqual(wrong.slice(0, 5), [], `3,000 folders, ${gone} copies gone`);
  t.ok(gone > 3000, 'enough copies went for the comparison to say something');
  t.end();
});

/** A backup that is a database, as the core writes it. */
function wholeBackup(file: string) {
  const db = new BetterSQLite3(file);
  db.exec("create table a (b text); insert into a values ('x')");
  db.close();
}

test('pruneBackups deletes only what the rule names, and logs each', (t) => {
  const dir = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-retention-')),
    'backups'
  );
  fs.mkdirSync(dir);
  const old = [...Array(12)].map((_, i) =>
    updateAt(new Date(Date.UTC(2024, 0, 28 - i * 100, 9)).toISOString())
  );
  const never = [
    `manual-${old[0]}`,
    `MANUAL-${old[1]}`,
    `${old[2]}.failed`,
    `.${old[3]}.tmp`,
    'keep-me.db',
  ];
  for (const n of [...old, ...never]) fs.writeFileSync(path.join(dir, n), 'x');
  const folder = updateAt('2023-01-01T09:00:00.000Z');
  fs.mkdirSync(path.join(dir, folder)); // a folder with a backup's name
  fs.mkdirSync(path.join(dir, 'sources'));
  fs.writeFileSync(path.join(dir, 'sources', 'a'.repeat(64)), 'receipt');
  const link = updateAt('2023-01-02T09:00:00.000Z');
  fs.symlinkSync(path.join(dir, 'keep-me.db'), path.join(dir, link));
  const written = path.join(dir, at(THEN.toISOString()));
  const all = () => fs.readdirSync(dir).sort();

  // The new copy isn't whole, in three ways: nothing goes, and the log says so.
  const logs: string[] = [];
  const log = (m: string) => logs.push(m);
  const run = (env: NodeJS.ProcessEnv = {}) =>
    pruneBackups(dir, written, { now: THEN, env, log });
  const before = all();
  t.deepEqual(run(), [], 'the new copy is missing: nothing goes');
  fs.writeFileSync(written, '');
  t.deepEqual(run(), [], 'the new copy is empty: nothing goes');
  wholeBackup(written);
  const bytes = fs.readFileSync(written);
  fs.writeFileSync(written, bytes.subarray(0, bytes.length - 4096));
  t.deepEqual(run(), [], 'the new copy is cut short: nothing goes');
  t.equal(logs.length, 3, 'said each time');
  t.ok(
    logs.every((m) =>
      m.startsWith('[pacioli] no backup pruned: the new one, ')
    ),
    logs[2]
  );
  fs.writeFileSync(written, bytes);
  t.equal(backupFault(written), null, 'the whole one has no fault');
  t.deepEqual(
    run({ PACIOLI_BACKUP_KEEP: '0' }),
    [],
    'PACIOLI_BACKUP_KEEP=0: nothing'
  );
  t.deepEqual(
    all(),
    [...before, path.basename(written)].sort(),
    'nothing has gone so far'
  );

  logs.length = 0;
  const removed = run();
  t.deepEqual(removed, [old[10], old[11]].sort(), 'the two oldest removed');
  t.deepEqual(
    logs,
    removed.map((n) => `[pacioli] pruned backup ${n}`),
    'each logged by name'
  );
  t.deepEqual(
    all(),
    [...before, path.basename(written)]
      .filter((n) => !removed.includes(n))
      .sort(),
    'all else stays: manual, failed, unfinished, a folder, a link, the sources, other files'
  );
  t.deepEqual(run(), [], 'again: nothing more');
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

  // They were there all the time, not put back (issue 373).
  fs.unlinkSync(path.join(dir, 'backup-copies.json'));

  const before = fs.readdirSync(backups);
  await open();
  const after = fs.readdirSync(backups);
  const added = after.filter((n) => !before.includes(n));
  t.equal(added.length, 1, 'the open made one new backup');
  t.ok(parseBackupName(added[0])?.kind === 'open', 'an open-time copy');
  const openCopies = after.filter((n) => parseBackupName(n)?.kind === 'open');
  // The new one and the ones from creating the company are young; the 12
  // planted are 100+ days old: the newest 10 overall are kept, and a month's last.
  t.equal(
    openCopies.length >= 10,
    true,
    `${openCopies.length} open-time copies kept (at least 10)`
  );
  const prunedNames = planted.filter((n) => !after.includes(n));
  t.ok(prunedNames.length > 0, `${prunedNames.length} old copies pruned`);
  // Months end on other days as time goes by: the rule written out says which.
  const stay = staysBySimpleRule(
    [...before, ...added],
    new Date(),
    10,
    added[0]
  );
  t.deepEqual(
    after.sort(),
    stay.sort(),
    'the ones that no part of the rule keeps'
  );
  t.ok(after.includes(`manual-${openName(400, 'company')}`), 'manual-* kept');
});
