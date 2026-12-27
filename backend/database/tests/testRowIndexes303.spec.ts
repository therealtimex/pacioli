/**
 * Issue 303: a posting read whole tables: the ledger for its last number, all
 * lines for a document's, all invoices for what a party owes. The key and
 * indexes give the same answers in the same order, and a company file opens
 * whether they can be made or not.
 */
import DatabaseCore from 'backend/database/core';
import { DatabaseManager } from 'backend/database/manager';
import { Database } from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { GetAllOptions } from 'utils/db/types';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-indexes-'));
const file = path.join(dir, 'books.db');
const LINES = [
  ...['AppliedCouponCodes', 'JournalEntryAccount', 'JournalEntryLink'],
  ...['PaymentFor', 'PricingRuleDetail', 'PurchaseInvoiceItem'],
  ...['PurchaseReceiptItem', 'SalesInvoiceItem', 'ShipmentItem'],
  ...['StockMovementItem', 'TaxSummary'],
];
const OF_PARTY = ['AccountingLedgerEntry', 'PurchaseInvoice', 'SalesInvoice'];
const ALL = [
  ...LINES.map((x) => `idx_${x}_parent`),
  ...OF_PARTY.map((x) => `idx_${x}_party`),
].sort();
const made = (db: Database) =>
  (
    db
      .prepare(
        "select name from sqlite_master where type = 'index' and (name like 'idx_%_parent' or name like 'idx_%_party') order by name"
      )
      .pluck()
      .all() as string[]
  ).sort();
const drop = (db: Database, names = ALL) =>
  names.forEach((x) => db.exec(`drop index "${x}"`));

/** Opened, and what was said meanwhile. */
async function open(backups = false) {
  const dm = new DatabaseManager();
  dm.backupInTests = backups;
  const said: string[] = [];
  const log = console.error;
  console.error = (...x: unknown[]) => void said.push(x.map(String).join(' '));
  try {
    await dm.connectToDatabase(file, 'us');
  } catch (error) {
    await dm.call('close');
    throw error;
  } finally {
    console.error = log;
  }
  return { dm, db: dm.db!.connection!, said };
}
/** The file as somebody else changes it, while no Pacioli is open. */
async function inFile(work: (db: Database) => void) {
  const Driver = (await import('better-sqlite3')).default;
  const db = new Driver(file);
  db.pragma('foreign_keys = OFF');
  work(db);
  db.close();
}
/** Whatever a column needs that isn't given. */
function put(db: Database, table: string, row: Record<string, unknown>) {
  const all = db.pragma(`table_info(${table})`) as {
    name: string;
    type: string;
    notnull: number;
  }[];
  const given = all
    .filter((c) => c.notnull || c.name in row)
    .map((c) => [c.name, row[c.name] ?? (/int|real/i.test(c.type) ? 0 : 'x')]);
  db.prepare(
    `insert into ${table} (${given
      .map(([c]) => `"${String(c)}"`)
      .join()}) values (${given.map(() => '?').join()})`
  ).run(...given.map(([, v]) => v));
}

test('303 indexes: a new company file has them', async (t) => {
  const { dm, db, said } = await open();
  t.deepEqual(made(db), ALL);
  t.deepEqual(said, []);
  await dm.call('close');
});

test('303 indexes: every read has the order it had', async (t) => {
  await inFile((db) => {
    // Written in turns, so that no document's lines stand together.
    for (let i = 0; i < 60; i++) {
      const parent = `INV-${(i * 7) % 5}`;
      put(db, 'SalesInvoiceItem', {
        ...{ name: `l${(i * 37) % 60}`, idx: i % 3, item: `i${i}` },
        ...{ parent, parentSchemaName: 'SalesInvoice' },
      });
      put(db, 'AccountingLedgerEntry', {
        ...{ name: String(i + 1).padStart(9, '0'), party: `P${(i * 3) % 4}` },
        ...{ created: `2026-01-0${(i % 4) + 1}`, account: `A${i % 2}` },
      });
    }
  });
  const { dm, db } = await open();
  const lines = 'SalesInvoiceItem';
  const ledger = 'AccountingLedgerEntry';
  const three = ['INV-3', 'INV-0', 'INV-4'];
  const list = three.map((x) => `'${x}'`).join();
  const reads: [string, GetAllOptions, string][] = [
    [lines, { filters: { parent: 'INV-1' } }, "where parent = 'INV-1'"],
    [
      lines,
      { filters: { parent: ['in', three] } },
      `where parent in (${list})`,
    ],
    [lines, { fields: ['parent'] }, ''],
    [
      lines,
      {
        ...{ filters: { parent: ['in', three] }, limit: 1 },
        ...{ orderBy: 'idx', order: 'desc' },
      },
      `where parent in (${list}) order by idx desc limit 1`,
    ],
    [
      lines,
      {
        filters: { parent: ['in', three] },
        ...{ orderBy: 'idx', order: 'asc' },
      },
      `where parent in (${list}) order by idx`,
    ],
    [ledger, { fields: ['party'] }, 'order by created desc'],
    [
      ledger,
      { filters: { party: 'P1' } },
      "where party = 'P1' order by created desc",
    ],
    [
      ledger,
      { filters: { party: ['in', ['P3', 'P0']] }, limit: 7, offset: 2 },
      "where party in ('P3','P0') order by created desc limit 7 offset 2",
    ],
    [
      ledger,
      { filters: { party: ['in', ['P3', 'P0']], account: 'A1' } },
      "where party in ('P3','P0') and account = 'A1' order by created desc",
    ],
  ];
  const now: unknown[] = [];
  for (const [table, how] of reads)
    now.push(await dm.db!.getAll(table, { fields: ['name'], ...how }));
  drop(db);
  reads.forEach(([table, how, sql], i) => {
    const field = how.fields?.[0] ?? 'name';
    t.deepEqual(
      now[i],
      db.prepare(`select ${field} from ${table} ${sql}`).all(),
      `${table} ${sql}`
    );
  });
  await dm.call('close');
});

test('303 indexes: the last number is what it was, whatever the names', async (t) => {
  const { dm, db } = await open();
  const table = 'AccountingLedgerEntry';
  db.pragma('foreign_keys = OFF');
  const is = async (names: string[], next: number, was = next) => {
    db.exec(`delete from ${table}`);
    names.forEach((name) => put(db, table, { name }));
    const old = db
      .prepare(
        `select cast(name as int) as num from ${table} order by num desc limit 1`
      )
      .pluck()
      .get() as number | undefined;
    const last = await dm.callBespoke('getLastInserted', table);
    t.deepEqual([old ?? 0, last], [was, next], names.join(', ') || 'none');
    const nextName = String(next + 1).padStart(9, '0');
    t.notOk(names.includes(nextName), `${nextName} is free`);
  };
  await is([], 0);
  await is(['000000001'], 1);
  await is(['000000009', '000000010', '000000002'], 10);
  await is(['099999999', '100000000'], 100000000);
  await is(['999999999'], 999999999);
  await is(['900000000', '1000000000'], 1000000000);
  await is(['000000007', '1000000000'], 1000000000);
  await is(['000000007', 'abc'], 7);
  await is(['000000007', '12'], 12);
  await is(['000000007', '-5', ''], 7);
  await is(['000000007', '00000012'], 12);
  // Only another program writes such a name; the next number is free as well.
  await is(['000000007', '0000000012'], 7, 12);
  await is(['000000007', '00000000x'], 7);
  await is(['imported'], 0);
  db.exec(`delete from ${table}`);
  await dm.call('close');
});

test('303 indexes: a file from before gets them, after a backup', async (t) => {
  await inFile((x) => drop(x));
  let { dm, db, said } = await open(true);
  t.deepEqual([made(db), said], [ALL, []]);
  t.ok(dm.backupPath && fs.existsSync(dm.backupPath), 'a backup first');
  await dm.call('close');
  ({ dm, db } = await open(true));
  t.notOk(dm.backupPath, 'once');
  // A table that is made anew, as an update does for a column that goes.
  await dm.call('close');
  await inFile((x) => {
    x.exec('alter table AppliedCouponCodes add column zz text');
  });
  ({ dm, db, said } = await open());
  const columns = db.pragma('table_info(AppliedCouponCodes)') as {
    name: string;
  }[];
  t.notOk(
    columns.some((c) => c.name === 'zz'),
    'the table was made anew'
  );
  t.deepEqual([made(db), said], [ALL, []], 'with its indexes');
  await dm.call('close');
});

test('303 indexes: one that can’t be made doesn’t keep the books closed', async (t) => {
  const one = 'idx_SalesInvoice_party';
  const others = ALL.filter((x) => x !== one);
  await inFile((x) => {
    drop(x, [one, 'idx_TaxSummary_parent']);
    x.exec(`create table ${one} (x)`);
  });
  let { dm, db, said } = await open();
  t.deepEqual(made(db), others, 'the other one is made');
  t.equal(said.length, 1, 'said once');
  t.match(said[0], /has no index on SalesInvoice: it could not be made/);
  t.equal((await dm.db!.getAll('SalesInvoiceItem')).length, 60, 'it reads');
  await dm.call('close');
  await inFile((x) => x.exec(`drop table ${one}`));

  // No backup can be made: then the file stays as it is.
  const backups = path.join(dir, 'backups');
  fs.renameSync(backups, `${backups}-kept`);
  fs.writeFileSync(backups, '');
  ({ dm, db, said } = await open(true));
  t.deepEqual(made(db), others, 'nothing is made');
  t.match(said.join(), /has no index on SalesInvoice: it could not be made/);
  t.equal((await dm.db!.getAll('SalesInvoiceItem')).length, 60, 'it reads');
  await dm.call('close');
  fs.renameSync(`${backups}-kept`, (fs.unlinkSync(backups), backups));

  ({ dm, db, said } = await open(true));
  t.deepEqual([made(db), said], [ALL, []], 'the next start makes it');
  await dm.call('close');
});

test('303 indexes: a full disk, and a damaged page', async (t) => {
  await inFile((x) => {
    drop(x);
    x.exec('vacuum');
  });
  // The file may grow by a few pages only.
  const connect = DatabaseCore.prototype.connect;
  DatabaseCore.prototype.connect = async function () {
    await connect.call(this);
    const now = this.connection!.pragma('page_count', { simple: true });
    this.connection!.pragma(`max_page_count = ${Number(now) + 6}`);
  };
  let { dm, db, said } = await open().finally(() => {
    DatabaseCore.prototype.connect = connect;
  });
  t.ok(made(db).length < ALL.length, `full: ${made(db).length} are made`);
  t.equal(said.length, 1, 'said once for all');
  t.match(said[0], /has no index on .*database or disk is full/);
  t.equal((await dm.db!.getAll('SalesInvoiceItem')).length, 60, 'it reads');
  t.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  await dm.call('close');
  ({ dm, db, said } = await open());
  t.deepEqual([made(db), said], [ALL, []], 'with room the rest is made');
  await dm.call('close');

  const one = 'AppliedCouponCodes';
  let at = 0;
  await inFile((x) => {
    drop(x);
    const root = x
      .prepare('select rootpage from sqlite_master where name = ?')
      .pluck()
      .get(one) as number;
    at = (root - 1) * Number(x.pragma('page_size', { simple: true }));
    x.pragma('wal_checkpoint(truncate)');
  });
  const fd = fs.openSync(file, 'r+');
  fs.writeSync(fd, Buffer.alloc(100, 0xff), 0, 100, at);
  fs.closeSync(fd);
  ({ dm, db, said } = await open());
  t.deepEqual(
    made(db),
    ALL.filter((x) => x !== `idx_${one}_parent`),
    'damaged: the others are made'
  );
  t.equal(said.length, 1);
  t.match(said[0], new RegExp(`has no index on ${one}: it could not be made`));
  t.equal((await dm.db!.getAll('SalesInvoiceItem')).length, 60, 'it reads');
  await dm.call('close');
});

test('303 indexes: one backup, not one at each start', async (t) => {
  // The file is still the damaged one: the index can't be made.
  const folder = path.join(dir, 'backups');
  const note = path.join(dir, 'index-backups.json');
  const start = async () => {
    const { dm, said } = await open(true);
    const { backupPath } = dm;
    await dm.call('close');
    t.equal(said.length, 1, 'said at each start, once');
    return { backup: !!backupPath, files: fs.readdirSync(folder).length };
  };
  fs.rmSync(folder, { recursive: true, force: true });
  t.deepEqual(await start(), { backup: true, files: 1 }, 'the first start');
  for (let i = 0; i < 3; i++)
    t.deepEqual(await start(), { backup: false, files: 1 }, 'no more');
  t.equal(fs.statSync(note).mode & 0o777, 0o600, 'for the owner only');

  const change = (work: (of: Record<string, unknown>) => void) => {
    const notes = JSON.parse(fs.readFileSync(note, 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    work(notes['books.db']);
    fs.writeFileSync(note, JSON.stringify(notes));
  };
  change((of) => (of.version = '0.4.1'));
  t.deepEqual(await start(), { backup: true, files: 2 }, 'another version');
  t.deepEqual(await start(), { backup: false, files: 2 });
  change((of) => (of.indexes = []));
  t.deepEqual(await start(), { backup: true, files: 3 }, 'another index');
  fs.rmSync(folder, { recursive: true, force: true });
  t.deepEqual(await start(), { backup: true, files: 1 }, 'the backup is gone');
  fs.writeFileSync(note, '{');
  t.deepEqual(await start(), { backup: true, files: 2 }, 'the note is damaged');

  // Without its note the next start would make one more: none is left.
  fs.rmSync(note);
  fs.mkdirSync(note);
  t.deepEqual(await start(), { backup: false, files: 2 }, 'no note, no backup');
  t.deepEqual(await start(), { backup: false, files: 2 }, 'nor at the next');
  fs.rmdirSync(note);
  // The disk is full while the copy is made: its first part goes again.
  const Driver = (await import('better-sqlite3')).default;
  const { backup } = Driver.prototype as Database;
  Driver.prototype.backup = (to: string) => {
    fs.writeFileSync(to, 'the first part');
    return Promise.reject(new Error('database or disk is full'));
  };
  t.deepEqual(await start(), { backup: false, files: 2 }, 'nothing is left');
  await inFile((x) => {
    x.exec('alter table PricingRuleDetail add column zz text');
  });
  await open(true).then(
    async ({ dm }) => {
      await dm.call('close');
      t.fail('a table changed without a backup');
    },
    (error) => t.match(String(error), /disk is full/, 'tables: not without one')
  );
  Driver.prototype.backup = backup;
  t.deepEqual(
    fs.readdirSync(folder).filter((x) => x.startsWith('.')),
    []
  );
  fs.rmSync(dir, { recursive: true, force: true });
});
