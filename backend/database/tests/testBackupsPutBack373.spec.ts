/**
 * Issue 373: a backup moved out of the `backups` folder and put back later
 * stays for good (backend/database/backupsPutBack.ts).
 *
 * Made-up files in the run's temp folder only (shared rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import { pruneBackups } from 'backend/database/backupRetention';
import { automaticBackups, backupRoom } from 'backend/database/backupRoom';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 20, 9);
const name = (at: number) =>
  `pacioli_0.4.61_${new Date(at)
    .toISOString()
    .replace(/[:.]/g, '-')}_${'a'.repeat(12)}.books.db`;
const update = (at: number) =>
  `pacioli.books-before-0.4.62-71c447d8-${new Date(at)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')}.db`;

function company() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-put-back-'));
  const folder = path.join(dir, 'backups');
  fs.mkdirSync(folder);
  const logs: string[] = [];
  const put = (n: string) => fs.writeFileSync(path.join(folder, n), 'x');
  return {
    dbPath: path.join(dir, 'pacioli.books.db'),
    list: path.join(dir, 'backup-copies.json'),
    folder,
    logs,
    put,
    out: (n: string) => fs.unlinkSync(path.join(folder, n)),
    has: (n: string) => fs.existsSync(path.join(folder, n)),
    /** An open at `at`: its copy, then the rule. What it removed. */
    open(at: number) {
      const file = path.join(folder, name(at));
      const db = new BetterSQLite3(file);
      db.exec("create table a (b text); insert into a values ('x')");
      db.close();
      logs.length = 0;
      return pruneBackups(folder, file, {
        env: {},
        now: new Date(at + 1500),
        log: (m) => logs.push(m),
      });
    },
  };
}
/** Twelve copies from two years ago, a day apart in one month: the rule keeps none. */
const old = [...Array(12)].map((_, i) => name(Date.UTC(2024, 5, 1 + i, 9)));

test('issue 373: a copy put back stays, and is said', (t) => {
  const c = company();
  // Ten newer ones, so that the count keeps none of the old.
  for (let i = 1; i <= 10; i++) c.put(name(START - i * 60000));
  old.slice(0, 3).forEach(c.put);
  t.deepEqual(
    c.open(START),
    old.slice(0, 3),
    'the first open with no list: the rule as before'
  );
  t.ok(fs.existsSync(c.list), 'the list is kept beside the company file');
  t.equal(fs.statSync(c.list).mode & 0o777, 0o600, 'the owner’s only');

  c.put(old[0]);
  c.open(START + DAY);
  t.ok(c.has(old[0]), 'put back: it is there after the next open');
  t.ok(
    c.logs.some((m) => m.includes('1 older backup was put back in')),
    c.logs[0]
  );
  c.open(START + 2 * DAY);
  t.ok(c.has(old[0]), 'and after the one after that');
  t.notOk(
    c.logs.some((m) => m.includes('put back')),
    'said once'
  );
  const room = backupRoom(c.dbPath)!;
  t.equal(room.other.files, 1, 'Settings: with the files that stay');
  t.deepEqual(
    room.automatic,
    automaticBackups(c.dbPath),
    'and not with the automatic ones, here and in the health check'
  );

  old.slice(1, 3).forEach(c.put);
  c.open(START + 3 * DAY);
  t.ok(
    c.logs.some((m) => m.includes('2 older backups were put back in')),
    'two more, said as two'
  );
  t.ok(old.slice(0, 3).every(c.has), 'all three are there');
  // Moved out by the person again: forgotten, and put back again it stays.
  c.out(old[0]);
  c.open(START + 4 * DAY);
  c.put(old[0]);
  c.open(START + 5 * DAY);
  t.ok(c.has(old[0]), 'out and back once more: it stays');
  t.end();
});

test('issue 373: a copy put back that the rule would keep now stays later too', (t) => {
  const c = company();
  c.open(START);
  // Of ten days ago: the last of its day, so the rule keeps it for a month.
  const recent = name(START - 10 * DAY);
  c.put(recent);
  c.open(START + DAY);
  let gone = 0;
  for (let i = 2; i < 420; i += 7) gone += c.open(START + i * DAY).length;
  t.ok(gone > 20, `${gone} others went by the rule meanwhile`);
  t.ok(c.has(recent), 'over a year later it is there');
  t.end();
});

test('issue 373: what is put back pushes nothing else out', (t) => {
  const run = (back: string[]) => {
    const c = company();
    for (let i = 0; i < 14; i++) c.put(name(START - (i + 1) * 40 * DAY));
    c.open(START);
    back.forEach(c.put);
    const gone = c.open(START + DAY);
    return { gone, left: fs.readdirSync(c.folder).sort() };
  };
  const plain = run([]);
  // Newer than most there, and the last of their day and month.
  const back = [...Array(12)].map((_, i) =>
    name(START - 3 * DAY + i * 3600000)
  );
  const more = run(back);
  t.deepEqual(more.gone, plain.gone, 'the same copies go');
  t.deepEqual(more.left, [...plain.left, ...back].sort(), 'the rest stays');
  t.end();
});

test('issue 373: Pacioli’s own new copies don’t count as put back', (t) => {
  const c = company();
  c.open(START);
  const put = () => c.logs.filter((m) => m.includes('put back'));
  // The launcher's, before a new build opens the file: in the same second as
  // the last list, and later.
  c.put(update(START + 1500));
  c.put(update(START + DAY - 2000));
  // An open that stopped before the rule ran.
  c.put(name(START + DAY / 2));
  c.open(START + DAY);
  t.deepEqual(put(), [], 'none said');
  t.equal(backupRoom(c.dbPath)!.other.files, 0, 'all are automatic');
  // The clock was ahead, and was put right: the new copy's time is earlier.
  c.open(START + 5000);
  t.deepEqual(put(), [], 'nor the copy of an open with the clock set back');
  t.equal(backupRoom(c.dbPath)!.other.files, 0, 'it is automatic too');
  t.end();
});

test('issue 373: a list that can’t be read or written', (t) => {
  for (const bad of [
    '',
    'not json',
    'null',
    '{}',
    '{"at":"2026-12-20T09:00:00.000Z","names":["a"]}',
    '{"at":"x","names":[],"putBack":[]}',
    '{"at":"2026-12-20T09:00:00.000Z","names":[1],"putBack":[]}',
  ]) {
    const c = company();
    for (let i = 1; i <= 12; i++) c.put(name(START - i * 60000));
    c.put(old[0]);
    fs.writeFileSync(c.list, bad);
    const said = JSON.stringify(bad);
    t.deepEqual(c.open(START), [], `${said}: nothing goes`);
    t.ok(c.logs[0]?.includes('could not read'), `${said}: said`);
    c.open(START + 400 * DAY);
    t.ok(c.has(old[0]), `${said}: nor later`);
  }
  const c = company();
  for (let i = 1; i <= 10; i++) c.put(name(START - i * 60000));
  old.forEach(c.put);
  // A folder is in the list's place.
  fs.mkdirSync(c.list);
  t.deepEqual(c.open(START), [], 'a folder in its place: nothing goes');
  t.ok(
    c.logs.some((m) => m.includes('could not write')),
    'and the open goes on, with a word in the log'
  );
  t.end();
});
