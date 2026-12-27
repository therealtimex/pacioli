/**
 * Issue 310: an address that goes from a table can't be read in the bytes of
 * the company file, wherever the row stood before the table grew. Made-up
 * addresses only.
 */
import BetterSQLite3, { Database } from 'better-sqlite3';
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { emptyLog, emptyLogAtTheEnd } from '../rowKeys';
import { writeAnew } from '../tableAnew';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-anew-'));
/**
 * What goes: an address, an answer's address and words, a mark. And seeds with
 * which overwriting alone leaves some: about one table in fifteen.
 */
const TABLES = {
  AskContact: { goes: ['address'], seeds: [32, 61, 87, 103, 107] },
  AskReply: { goes: ['fromAddress', 'replyText'], seeds: [2, 7, 25, 27, 35] },
  AskMessage: { goes: ['addressMark'], seeds: [6, 45, 49, 56, 66] },
} as const;
type Table = keyof typeof TABLES;

/** The same numbers each time (mulberry32). */
function numbers(seed: number) {
  let a = seed;
  return (below: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}
const bytesOf = (file: string) =>
  ['', '-wal', '-journal']
    .map((x) => file + x)
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, 'latin1'))
    .join('');

let sql: Record<Table, string[]>;
let columns: Record<Table, { name: string; type: string }[]>;
test('anew: the tables as Pacioli makes them', async (t) => {
  const dm = new DatabaseManager();
  const file = path.join(dir, 'first.books.db');
  await dm.connectToDatabase(file, 'us');
  const db = dm.db!.connection!;
  const of = <T>(read: (table: string) => T) =>
    Object.fromEntries(Object.keys(TABLES).map((x) => [x, read(x)])) as Record<
      Table,
      T
    >;
  sql = of(
    (x) =>
      db
        .prepare(
          'select sql from sqlite_master where tbl_name = ? and sql is not null order by type desc'
        )
        .pluck()
        .all(x) as string[]
  );
  columns = of(
    (x) => db.pragma(`table_info(${x})`) as { name: string; type: string }[]
  );
  await dm.call('close');
});

/** Rows come, change and go; which of what went can still be read. */
function live(table: Table, seed: number, anew: boolean, wal = false) {
  const file = path.join(
    dir,
    `${table}-${seed}-${String(anew)}-${String(wal)}.db`
  );
  const db: Database = new BetterSQLite3(file);
  db.pragma('synchronous = OFF');
  db.pragma(`journal_mode = ${wal ? 'WAL' : 'DELETE'}`);
  db.pragma('secure_delete = ON');
  for (const s of sql[table]) db.exec(s);
  const next = numbers(seed);
  const [first, ...others] = TABLES[table].goes as readonly string[];
  const text = (length: number) =>
    Array.from({ length }, () => next(36).toString(36)).join('');
  const secret = () => `${text(16)}@${'e'.repeat(next(30))}.example`;
  const all = columns[table];
  const insert = db.prepare(
    `insert into ${table} (${all
      .map((c) => `"${c.name}"`)
      .join()}) values (${all.map(() => '?').join()})`
  );
  const there = new Map<string, string>();
  const gone: string[] = [];
  const act = (work: () => void, goes: boolean) => {
    emptyLogAtTheEnd(db);
    db.transaction(() => {
      work();
      if (anew && goes) writeAnew(db, table);
    })();
    emptyLog(db);
  };
  const setAll = (name: string, value: string) =>
    [first, ...others].map((c) =>
      db
        .prepare(`update ${table} set "${c}" = ? where name = ?`)
        .run(value, name)
    );
  for (let i = 0; i < 300; i++) {
    const what = next(10);
    const names = [...there.keys()];
    if (what < 6 || !names.length) {
      const [name, value] = [text(8), secret()];
      act(() => {
        insert.run(
          all.map((c) =>
            c.name === 'name'
              ? name
              : c.name === first || others.includes(c.name)
              ? value
              : /int|bool|real|float/i.test(c.type)
              ? 1
              : 'x'.repeat(next(20))
          )
        );
      }, false);
      there.set(name, value);
      continue;
    }
    const name = names[next(names.length)];
    gone.push(there.get(name)!);
    there.delete(name);
    act(
      () =>
        what < 8
          ? void setAll(name, '')
          : void db.prepare(`delete from ${table} where name = ?`).run(name),
      true
    );
  }
  const before = bytesOf(file);
  const rows = db.prepare(`select * from ${table} order by name`).all();
  const sound = db.pragma('integrity_check', { simple: true });
  db.close();
  const left = gone.filter((x) => before.includes(x)).length;
  const kept = [...there.values()].every((x) => before.includes(x));
  return { gone: gone.length, left, kept, rows, sound };
}

for (const table of Object.keys(TABLES) as Table[])
  test(`anew: ${table}, what goes can't be read any more`, (t) => {
    let left = 0;
    for (const seed of TABLES[table].seeds) {
      const only = live(table, seed, false);
      left += only.left;
      for (const wal of [false, true]) {
        const anew = live(table, seed, true, wal);
        t.ok(anew.gone > 90 && anew.kept, `${seed}: the others are there`);
        t.equal(anew.left, 0, `none of ${anew.gone}`);
        t.equal(anew.sound, 'ok');
        t.deepEqual(anew.rows, only.rows, 'the same rows');
      }
    }
    t.ok(left > 0, `overwriting alone left ${left}`);
    t.end();
  });

for (const mode of ['delete', 'wal'])
  test(`anew, ${mode}: undone, and cut off right after`, async (t) => {
    const file = path.join(dir, `${mode}.books.db`);
    const ADDRESS = 'lan.mau@client.example';
    const has = (of: string) => bytesOf(of).includes(ADDRESS);
    const dm = new DatabaseManager();
    await dm.connectToDatabase(file, 'us');
    const db = dm.db!.connection!;
    db.pragma(`journal_mode = ${mode}`);
    const meta = { created: 'x', modified: 'x', createdBy: 'x' };
    await dm.call('insert', 'AskContact', {
      ...{ ...meta, modifiedBy: 'x', name: 'ASK-1', personName: 'Lan Mẫu' },
      ...{ channel: 'email', address: ADDRESS, language: 'en' },
      ...{ state: 'entered', enteredAt: 'x' },
    });
    const rows = () => dm.db!.getAll('AskContact', { fields: ['name'] });
    const go = async (end: 'releaseSavepoint' | 'rollbackToSavepoint') => {
      await dm.callBespoke('overwriteFreed', true);
      await dm.callBespoke('savepoint', 'go');
      await dm.call('delete', 'AskContact', 'ASK-1');
      await dm.callBespoke('writeAnew', ['AskContact']);
      await dm.callBespoke(end, 'go');
      await dm.callBespoke('overwriteFreed', false);
    };
    await go('rollbackToSavepoint');
    t.deepEqual(await rows(), [{ name: 'ASK-1' }], 'undone: all is there');
    const reader = new BetterSQLite3(file);
    if (mode === 'wal') {
      reader.exec('begin');
      reader.prepare('select count(*) from AskContact').get();
    }
    await go('releaseSavepoint');
    t.deepEqual(await rows(), []);
    t.equal(has(file), mode === 'wal', 'only a log keeps it, while it is read');
    const cut = `${file}.cut.books.db`;
    for (const x of ['', '-wal'])
      if (fs.existsSync(file + x)) fs.copyFileSync(file + x, cut + x);
    // Another program has it open: else SQLite does it at any closing.
    const beside = new BetterSQLite3(cut);
    beside.prepare('select count(*) from AskContact').get();
    const again = new DatabaseManager();
    await again.connectToDatabase(cut, 'us');
    t.notOk(has(cut), 'nor after the next start');
    await again.call('close');
    beside.close();
    reader.close();
    await dm.call('close');
    t.notOk(has(file));
  });

test('anew: every value stays what it is', (t) => {
  const db = new BetterSQLite3(':memory:');
  db.exec(
    'create table T (name varchar primary key, "a ""b" , n integer, r real, b blob)'
  );
  const put = db.prepare(
    'insert into T (rowid, name, "a ""b", n, r, b) values (?,?,?,?,?,?)'
  );
  put.run(7, 'z', 1.5, BigInt('9007199254740993'), 2, Buffer.from([0, 255]));
  put.run(3, 'y', BigInt(4), null, 0.1, null);
  put.run(9, 'é\0x', '4', -1, null, 'text');
  const read = () =>
    db
      .prepare(
        'select rowid, *, typeof("a ""b"), typeof(n), typeof(r), typeof(b) from T'
      )
      .safeIntegers()
      .raw()
      .all();
  const before = read();
  t.throws(() => writeAnew(db, 'T'), /overwritten/, 'not without overwriting');
  db.pragma('secure_delete = ON');
  t.throws(() => writeAnew(db, 'T'), /overwritten/, 'nor by itself');
  db.transaction(() => writeAnew(db, 'T'))();
  t.deepEqual(read(), before);
  db.exec('delete from T');
  db.transaction(() => writeAnew(db, 'T'))();
  t.deepEqual(read(), [], 'an empty one');
  db.close();
  t.end();
});

test.onFinish(() => fs.rmSync(dir, { recursive: true, force: true }));
