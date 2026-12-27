/**
 * An update of the tables that is cut off (a power cut, a kill) loses no row:
 * the whole of a table's change is one transaction (core.ts), and what an
 * older version left is taken back or stops the open (cutUpdate.ts).
 */
import {
  CutUpdateError,
  refuseCutUpdate,
  takeBackCutTables,
} from 'backend/database/cutUpdate';
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3, { Database } from 'better-sqlite3';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import test from 'tape';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cut-update-'));
const base = path.join(dir, 'base.db');
const ROWS = 5;
const ALE = 'AccountingLedgerEntry';
type Row = { name: string };
const parts = ['', '-wal', '-journal'];
function copy(from: string, to: string) {
  for (const p of parts)
    if (fs.existsSync(from + p)) fs.copyFileSync(from + p, to + p);
  return to;
}
let files = 0;
const another = (from = base) => copy(from, path.join(dir, `${++files}.db`));
function on<T>(file: string, fn: (db: Database) => T): T {
  const db = new BetterSQLite3(file, { fileMustExist: true });
  try {
    db.pragma('foreign_keys = off');
    return fn(db);
  } finally {
    db.close();
  }
}
const all = (file: string, table: string) =>
  on(file, (db) => db.prepare(`select * from ${table} order by name`).all());
const tables = (file: string) =>
  on(
    file,
    (db) =>
      db
        .prepare(
          "select name from sqlite_master where type = 'table' and name like '\\_\\_%' escape '\\'"
        )
        .pluck()
        .all() as string[]
  );
const sqlOf = (db: Database, table: string) =>
  db
    .prepare('select sql from sqlite_master where name = ?')
    .pluck()
    .get(table) as string;
async function opened(file: string, country = 'us') {
  const dm = new DatabaseManager();
  try {
    await dm.connectToDatabase(file, country);
    return dm.db!.connection!.pragma('foreign_keys', { simple: true });
  } finally {
    if (dm.db) await dm.call('close');
  }
}

/** A row as it is stored; what a column must have and isn't told gets a 0. */
function put(db: Database, table: string, row: Record<string, unknown>) {
  const columns = db.pragma(`table_info(${table})`) as {
    name: string;
    notnull: number;
    dflt_value: unknown;
  }[];
  for (const c of columns)
    if (c.notnull && c.dflt_value === null && !(c.name in row)) row[c.name] = 0;
  const names = Object.keys(row).filter((n) =>
    columns.some((c) => c.name === n)
  );
  db.prepare(
    `insert into ${table} (${names.join()}) values (${names
      .map(() => '?')
      .join()})`
  ).run(names.map((n) => row[n]));
}

test('cut update: setup', async (t) => {
  await opened(base);
  on(base, (db) => {
    for (let i = 1; i <= ROWS; i++) {
      const name = `SINV-${1000 + i}`;
      const created = `2026-03-02T08:00:0${i}.000Z`;
      put(db, 'SalesInvoice', { name, created, party: 'Example Customer' });
      put(db, 'SalesInvoiceItem', { name: `L${i}`, idx: 0, parent: name });
      put(db, ALE, { name: `${i}`, created, referenceName: name });
    }
  });
  t.equal(all(base, 'SalesInvoice').length, ROWS);
});

/** As a table was before a link field was added: without its foreign key. */
function withoutKey(file: string, table: string, link: string) {
  on(file, (db) => {
    const sql = sqlOf(db, table);
    const less = sql.replace(
      new RegExp(
        `,\\s*foreign key\\s*\\(\`${link}\`\\) references[^,]*?(?=,|\\)$)`,
        'i'
      ),
      ''
    );
    if (less === sql) throw new Error(`no key of ${link}: ${sql}`);
    db.exec(less.replace(table, 'made'));
    db.exec(`insert into made select * from ${table}`);
    db.exec(`drop table ${table}`);
    db.exec(`alter table made rename to ${table}`);
  });
}

/** The file as it is on the disk after each statement of `fn`. */
async function statesOf(file: string, fn: () => Promise<unknown>) {
  const states: string[] = [];
  let stamp = '';
  const look = () => {
    const now = parts
      .map((p) => fs.statSync(file + p, { throwIfNoEntry: false }))
      .map((s) => (s ? `${s.mtimeMs} ${s.size}` : '-'))
      .join();
    if (now === stamp) return;
    stamp = now;
    states.push(another(file));
  };
  const probe = new BetterSQLite3(':memory:');
  const statement = Object.getPrototypeOf(probe.prepare('select 1')) as Record<
    'run' | 'all',
    (...args: unknown[]) => unknown
  >;
  probe.close();
  const { run, all: every } = statement;
  statement.run = function (...args) {
    const out = run.apply(this, args);
    look();
    return out;
  };
  statement.all = function (...args) {
    const out = every.apply(this, args);
    look();
    return out;
  };
  try {
    await fn();
  } finally {
    Object.assign(statement, { run, all: every });
  }
  return states;
}

const CASES = [
  ['SalesInvoice', 'quote'],
  [ALE, 'party'],
] as const;
for (const mode of ['delete', 'wal'])
  for (const [table, link] of CASES)
    test(`cut update: ${table} built again, ${mode}`, async (t) => {
      const file = another();
      withoutKey(file, table, link);
      // And a column that goes, in the same table: also a change of its own.
      on(file, (db) => {
        db.pragma(`journal_mode = ${mode}`);
        db.exec(`alter table ${table} add column legacy text`);
      });
      const states = await statesOf(file, async () => {
        t.equal(await opened(file), 1, 'foreign keys are looked at again');
      });
      t.ok(states.length > 3, `${states.length} states on the disk`);
      t.match(
        on(file, (db) => sqlOf(db, table)),
        new RegExp(`\`${link}\`\\) ref`)
      );
      const whole = all(file, table);
      t.equal(whole.length, ROWS);
      let bad = 0;
      for (const state of states) {
        // Whole as it is, not only once it is taken back.
        const cut = all(state, table).length !== ROWS || tables(state).length;
        await opened(state);
        if (
          cut ||
          JSON.stringify(all(state, table)) !== JSON.stringify(whole) ||
          tables(state).length
        )
          bad++;
      }
      t.equal(bad, 0, 'cut off at any of them, the next start has every row');
    });

/** `__table` with the same columns, and the rows that `where` names. */
function leftover(db: Database, table: string, where = '1') {
  db.exec(sqlOf(db, table).replace(table, `__${table}`));
  db.exec(`insert into __${table} select * from ${table} where ${where}`);
}

const firstOf = (db: Database, table: string) =>
  db
    .prepare(`select name from ${table} order by name limit 1`)
    .pluck()
    .get() as string;

test('cut update: what an older version left, and nothing is lost', async (t) => {
  for (const [table] of CASES) {
    const gone = another();
    on(gone, (db) => {
      leftover(db, table);
      db.exec(`drop table ${table}`);
    });
    const kept = all(gone, `__${table}`);
    const again = another(gone);
    const bytes = fs.readFileSync(gone);
    refuseCutUpdate(gone);
    t.ok(bytes.equals(fs.readFileSync(gone)), 'to ask changes nothing');
    t.deepEqual(takeBackCutTables(gone), [{ table, rows: ROWS }]);
    t.deepEqual(takeBackCutTables(gone), [], 'once');
    t.deepEqual(all(gone, table), kept, `${table} is taken back`);
    const made = (file: string) =>
      on(file, (db) => sqlOf(db, table)).replace(/[`"]/g, '');
    t.equal(made(gone), made(base), 'with its links');
    await opened(again);
    t.deepEqual(all(again, table), kept, 'and so by the open itself');
    t.deepEqual(tables(again), []);

    for (const where of ['0', "name < 'SINV-1003' and name < '3'", '1']) {
      const before = another();
      on(before, (db) => {
        leftover(db, table, where);
        // Entered since, by the version that opened it again.
        put(db, table, { name: 'ZZZ' });
      });
      const said: string[] = [];
      const bytes = fs.readFileSync(before);
      refuseCutUpdate(before);
      t.ok(bytes.equals(fs.readFileSync(before)), 'to ask drops nothing');
      t.deepEqual(
        takeBackCutTables(before, (words) => said.push(words)),
        []
      );
      t.deepEqual(tables(before), [], 'the leftover goes');
      t.equal(said.length, 1);
      t.match(said[0], /is deleted: all of its \d+ rows are in/);
      await opened(before);
      t.equal(all(before, table).length, ROWS + 1, 'cut off before the drop');
    }
  }
});

test('cut update: a small company, whose rows of that day all go later', async (t) => {
  for (const [table] of CASES) {
    const file = another();
    on(file, (db) => {
      db.exec(`delete from ${table} where name <> '${firstOf(db, table)}'`);
      leftover(db, table);
    });
    await opened(file);
    t.deepEqual(tables(file), [], 'nothing is missing: the leftover goes');
    on(file, (db) => db.exec(`delete from ${table}`));
    await opened(file);
    t.equal(all(file, table).length, 0, 'and the empty table is no loss');
  }
});

test('cut update: a leftover that lacks nothing but isn’t the same stays', async (t) => {
  const table = 'SalesInvoice';
  const changes: Record<string, (db: Database) => void> = {
    'one row was changed since': (db) =>
      db.exec(
        `update ${table} set terms = '7' where name = '${firstOf(db, table)}'`
      ),
    'one row was deleted since': (db) =>
      db.exec(`delete from ${table} where name = '${firstOf(db, table)}'`),
    'it has a column that the table has not': (db) =>
      db.exec(`alter table __${table} add column onlyHere text`),
  };
  for (const [what, change] of Object.entries(changes)) {
    const file = another();
    on(file, (db) => {
      leftover(db, table);
      change(db);
    });
    const kept = all(file, `__${table}`);
    const said: string[] = [];
    takeBackCutTables(file, (words) => said.push(words));
    t.deepEqual(all(file, `__${table}`), kept, what);
    t.equal(said.length, 1);
    t.match(
      said[0],
      what.startsWith('it has a column')
        ? /__SalesInvoice stays: it has a column that SalesInvoice has not/
        : /__SalesInvoice stays: 1 of its 5 rows/
    );
  }

  // One table lost its rows: the other's leftover isn't dropped either.
  const both = another();
  on(both, (db) => {
    leftover(db, ALE);
    leftover(db, table);
    db.exec(`delete from ${table}`);
  });
  const bytes = fs.readFileSync(both);
  t.throws(() => takeBackCutTables(both), CutUpdateError);
  t.ok(bytes.equals(fs.readFileSync(both)), 'a refused file isn’t written to');
});

test('cut update: the owner went back to the older version for a week', async (t) => {
  const items = 'SalesInvoiceItem';
  for (const [table, link] of [...CASES, [items, 'item'] as const])
    for (const isBuilt of [true, false]) {
      const file = another();
      const id = on(
        file,
        (db) =>
          db
            .prepare(`select name from ${table} order by name`)
            .pluck()
            .all() as string[]
      );
      on(file, (db) => leftover(db, table));
      // This version has something to change in the table, or not.
      if (isBuilt) withoutKey(file, table, link);
      on(file, (db) => {
        db.exec(`delete from ${table} where name in ('${id[0]}', '${id[4]}')`);
        db.exec(`update ${table} set name = 'moved' where name = '${id[1]}'`);
        const column = table === ALE ? 'debit' : 'amount';
        const value = table === 'SalesInvoice' ? 'terms' : column;
        db.exec(`update ${table} set ${value} = '7'`);
        put(db, table, { name: 'ZZZ', parent: 'SINV-1003' });
      });
      const names = () => all(file, table).map((r) => (r as Row).name);
      const week = names();
      await opened(file);
      t.deepEqual(names(), week, `${table}: as it was a moment ago`);
      t.deepEqual(tables(file), isBuilt ? [] : [`__${table}`]);
      await opened(file);
      t.deepEqual(names(), week, 'and once more');
    }
});

test('cut update: a table that only one country has', async (t) => {
  const table = 'AnnualFiling';
  const vietnam = path.join(dir, 'vn.db');
  await opened(vietnam, 'vn');
  on(vietnam, (db) => {
    put(db, table, { name: 'FY2025' });
    db.exec(`alter table ${table} rename to __${table}`);
  });
  const lost = another(vietnam);
  await opened(vietnam, 'vn');
  t.equal(all(vietnam, table).length, 1, 'is taken back');
  t.deepEqual(tables(vietnam), []);
  on(lost, (db) => {
    db.exec(sqlOf(db, `__${table}`).replace(`__${table}`, table));
  });
  await opened(lost, 'vn').then(
    () => t.fail('opened'),
    (e) => t.ok(e instanceof CutUpdateError, 'or stops the open')
  );
});

test('cut update: rows that only the leftover has', async (t) => {
  const table = 'SalesInvoice';
  const lost: Record<string, [(db: Database) => void, number, number]> = {
    'the table is empty': [(db) => db.exec(`delete from ${table}`), 0, ROWS],
    'others were entered since': [
      (db) => {
        db.exec(`delete from ${table}`);
        put(db, table, { name: 'SINV-1001', party: 'Another Customer' });
      },
      1,
      ROWS,
    ],
    'all numbers were given again': [
      (db) =>
        db.exec(`update ${table} set created = '2026-04-01', party = 'X'`),
      ROWS,
      ROWS,
    ],
  };
  const backups = path.join(dir, 'backups');
  for (const [what, [change, rows, missing]] of Object.entries(lost))
    for (const backed of [false, true]) {
      fs.emptyDirSync(backups);
      if (backed) {
        const changes: [string, string][] = [
          ['oldest', `delete from ${table} where name > 'SINV-1002'`],
          ['whole', ''],
          ['emptied', `delete from ${table}`],
          ['without', `drop table ${table}`],
        ];
        for (const [i, [name, sql]] of changes.entries()) {
          const to = path.join(backups, `${name}.books.db`);
          fs.copyFileSync(base, to);
          on(to, (db) => db.exec(sql));
          fs.utimesSync(to, i + 1, i + 1);
        }
        fs.writeFileSync(path.join(backups, 'other.db'), 'no company file');
      }
      const file = another();
      on(file, (db) => {
        leftover(db, table);
        change(db);
      });
      const bytes = fs.readFileSync(file);
      let error: unknown;
      await opened(file).catch((e) => (error = e));
      t.ok(error instanceof CutUpdateError, `${what}: not opened`);
      const e = error as CutUpdateError;
      t.deepEqual(
        [e.table, e.rows, e.missing, e.backup],
        [
          table,
          rows,
          missing,
          backed
            ? { file: path.join(backups, 'whole.books.db'), rows: ROWS }
            : null,
        ]
      );
      t.ok(
        e.message.includes(
          `the table has ${rows}, and ${missing} are only in the leftover table __${table}`
        ),
        'it names the table and how many'
      );
      t.ok(bytes.equals(fs.readFileSync(file)), 'and nothing is changed');
    }
});

test('cut update: a table that isn’t Pacioli’s is left alone', async (t) => {
  const file = another();
  on(file, (db) => db.exec('create table __Notes (name text)'));
  t.deepEqual(takeBackCutTables(file), []);
  await opened(file);
  t.deepEqual(tables(file), ['__Notes']);
  const other = path.join(dir, 'text.db');
  fs.writeFileSync(
    other,
    'no company file, but longer than a header is '.repeat(9)
  );
  t.deepEqual(takeBackCutTables(other), [], 'opening it says what it is');
  t.deepEqual(takeBackCutTables(path.join(dir, 'none.db')), []);
  t.notOk(fs.existsSync(path.join(dir, 'none.db')));
});

test('cut update: teardown', (t) => {
  fs.removeSync(dir);
  t.end();
});
