/**
 * Company files from Frappe Books v0.4 to v0.21.0 open, at the first start and
 * with every step of their update done. Three steps asked for a table or a
 * column that such a file never had, and one of them waited for nothing: its
 * error ended Pacioli in the middle of the update, at every start for a file
 * from v0.16 or older.
 *
 * The files are in tests/fixtures/old-files (generate.ts). The ones named
 * "cut-off" went through one such start: opened now, each must be the same as
 * the file that never did.
 */
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import test from 'tape';
import { CUSTOM_EVENTS } from 'utils/messages';
import { gunzipSync } from 'zlib';
import { temporaryPathFor } from '../updateSchemas';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

const FOLDER = path.join(__dirname, '../../../tests/fixtures/old-files');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-files-'));

/** Its tables after so many openings, and the steps that failed meanwhile. */
async function open(
  name: string,
  times = 1,
  before?: (db: BetterSQLite3.Database, file: string) => void
) {
  const file = path.join(tmp, `${name}-${times}.books.db`);
  const packed = fs.readFileSync(path.join(FOLDER, `${name}.books.db.gz`));
  fs.writeFileSync(file, gunzipSync(packed));
  if (before) {
    const db = new BetterSQLite3(file);
    before(db, file);
    db.close();
  }
  const errors: string[] = [];
  const heard = (error: Error) => errors.push(error.message);
  const event = CUSTOM_EVENTS.MAIN_PROCESS_ERROR as unknown as 'exit';
  process.on(event, heard as never);
  try {
    for (let time = 0; time < times; time++) {
      const dm = new DatabaseManager();
      await dm.connectToDatabase(file);
      await dm.db!.close();
    }
  } finally {
    process.off(event, heard as never);
  }
  const db = new BetterSQLite3(file, { readonly: true });
  const names = db
    .prepare(
      `select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`
    )
    .all() as { name: string }[];
  const tables: Tables = {};
  for (const { name } of names)
    tables[name] = db.prepare(`select * from "${name}"`).all() as Row[];
  db.close();
  return { tables, errors };
}

/** Without what is made at random, or says when or by which version. */
const plain = (table: string, rows: Row[]) =>
  rows
    .map((row) => {
      const kept = { ...row };
      for (const field of ['created', 'modified', 'documentUuid'])
        delete kept[field];
      if (table === 'SingleValue') delete kept.name;
      if (table === 'PatchRun') delete kept.version;
      // A reversal was dated some milliseconds before its row was made, and
      // after an update that was cut off only the latter is known.
      if (kept.reverts) kept.date = String(kept.date).slice(0, 10);
      const text = JSON.stringify(kept, Object.keys(kept).sort());
      // Its name and run have the time of the opening in them.
      return table === 'AuditRecord'
        ? text.replace(/@20[\d-]+T[\d:.]+Z/g, '@')
        : text;
    })
    .sort();

const DOCUMENTS = ['SalesInvoice', 'PurchaseInvoice', 'Payment'];

for (const name of ['v042', 'v70', 'v160', 'v190', 'v201-east'])
  test(`${name}: opens at the first start, with nothing lost`, async (t) => {
    const { tables, errors } = await open(name);
    t.deepEqual(errors, [], 'no step failed');
    t.deepEqual(
      tables.PatchRun.filter(({ failed }) => failed),
      [],
      'and none is written down as failed'
    );
    t.deepEqual(
      [...DOCUMENTS, 'JournalEntry', 'PaymentFor', 'AccountingLedgerEntry'].map(
        (table) => tables[table].length
      ),
      [40, 40, 54, 1, 54, 286],
      'every document and ledger row is there'
    );
    const parties = new Set(tables.Party.map((party) => party.name));
    t.ok(
      DOCUMENTS.every((table) =>
        tables[table].every(({ party }) => parties.has(party))
      ),
      'each with its customer or supplier'
    );
    const total = (field: string) =>
      tables.AccountingLedgerEntry.reduce(
        (sum, row) => sum + Math.round(Number(row[field]) * 100),
        0
      );
    t.equal(total('debit'), total('credit'), 'the ledger balances');
    t.ok(total('debit') > 0, 'and is not empty');
    const ledger = tables.AccountingLedgerEntry;
    const day = (row: Row) => String(row.date).slice(0, 10);
    const days = new Map(
      [...DOCUMENTS, 'JournalEntry'].flatMap((table) =>
        tables[table].map((doc) => [doc.name, day(doc)])
      ) as [unknown, string][]
    );
    t.deepEqual(
      ledger.filter(
        (row) =>
          !row.reverts &&
          row.date !== `${days.get(row.referenceName) ?? ''}T00:00:00.000Z`
      ),
      [],
      "each ledger row has its document's day"
    );
    // v0.4 didn't say which row reverses which.
    const reversals = ledger.filter(({ reverts }) => reverts);
    t.equal(reversals.length, name === 'v042' ? 0 : 16, 'the reversals');
    t.deepEqual(
      reversals.filter((row) => day(row) !== String(row.created).slice(0, 10)),
      [],
      'each has the day of the cancellation'
    );
    t.deepEqual(
      tables.Payment.filter(
        ({ paymentType, referenceType }) =>
          referenceType !==
          (paymentType === 'Pay' ? 'PurchaseInvoice' : 'SalesInvoice')
      ),
      [],
      'each payment says whether it is for sales or purchases'
    );
  });

for (const name of ['v042', 'v160', 'v190'])
  test(`${name}: a file whose update was cut off is the same`, async (t) => {
    const whole = await open(name);
    const after = await open(`${name}-cut-off`);
    t.deepEqual(after.errors, [], 'no step failed');
    t.deepEqual(Object.keys(after.tables), Object.keys(whole.tables), 'tables');
    const differ = Object.keys(whole.tables).flatMap((table) => {
      const [left, right] = [whole, after].map(
        ({ tables }) => new Set(plain(table, tables[table]))
      );
      return [
        ...[...left].filter((row) => !right.has(row)),
        ...[...right].filter((row) => !left.has(row)),
      ].map((row) => `${table} ${row}`);
    });
    t.deepEqual(differ, [], 'and all that is in them');
  });

// v201-east was made at +07:00: there the day of a document began at 17:00Z of
// the day before, and its ledger rows said so.
for (const [name, written] of [
  ['v160', '2022-12-14T17:30:00.000Z'],
  ['v201-east', '2022-12-14T17:30:00.000Z'],
  // The same moment, written otherwise: it is stored as all others are.
  ['v190', '2022-12-15T00:30:00.000+07:00'],
])
  test(`${name}: a cancellation keeps its own moment`, async (t) => {
    // Half past midnight on 15 December, at +07:00.
    const cancelled = '2022-12-14T17:30:00.000Z';
    const { tables } = await open(name, 1, (db) => {
      db.prepare(
        `update AccountingLedgerEntry set date = ? where reverts is not null`
      ).run(written);
    });
    const documents = new Map(
      [...DOCUMENTS, 'JournalEntry'].flatMap((table) =>
        tables[table].map((doc) => [doc.name, String(doc.date).slice(0, 10)])
      ) as [unknown, string][]
    );
    const rows = tables.AccountingLedgerEntry.filter(
      ({ reverted }) => reverted
    );
    const [reversals, reversed] = [true, false].map((reversal) =>
      rows.filter(({ reverts }) => !!reverts === reversal)
    );
    t.deepEqual(
      [...new Set(reversals.map(({ date }) => date))],
      [cancelled],
      'the reversals'
    );
    t.equal(reversed.length, reversals.length);
    t.ok(
      reversed.every(
        ({ date, referenceName }) =>
          date === `${documents.get(referenceName) ?? ''}T00:00:00.000Z`
      ),
      'what they reverse is on the day of its document'
    );
  });

test('a file that is in use keeps the days that it shows', async (t) => {
  const moved = (tables: Tables) =>
    tables.AccountingLedgerEntry.filter(
      ({ reverts, date }) => reverts && String(date).startsWith('2022-')
    ).length;
  // As v0.4.75 left it: the reversals on their document's day. Pacioli writes
  // the version of Frappe Books that it comes from into the file.
  const { tables } = await open('v190-cut-off', 1, (db) => {
    db.prepare(
      `update SingleValue set value = '0.37.0'
        where parent = 'SystemSettings' and fieldname = 'version'`
    ).run();
    db.prepare(
      `update PatchRun set failed = 0 where name = 'fixLedgerDateTime'`
    ).run();
  });
  t.equal(moved(tables), 16, 'its reversals stay where they were');
});

test("India's fields of a file from v0.4", async (t) => {
  const { tables } = await open('v042');
  t.deepEqual(
    [...new Set(tables.Item.map(({ hsnCode }) => hsnCode))],
    ['998311'],
    'the HSN code of an item is the same, as text'
  );
  for (const table of ['SalesInvoiceItem', 'PurchaseInvoiceItem'])
    t.deepEqual(
      [...new Set(tables[table].map(({ hsnCode }) => Number(hsnCode)))],
      [998311],
      `and on each ${table}`
    );
  t.equal(
    tables.Party.find(({ name }) => name === 'C1')?.gstin,
    '27AAPFU0939F1ZV',
    "a customer's GSTIN"
  );
  t.deepEqual(
    tables.TaxSummary.map(({ account, rate, amount }) => [
      account,
      rate,
      Number(amount),
    ]),
    [['CGST', 9, 3]],
    "an invoice's tax"
  );
  t.equal(tables.Address.length, 1, 'an address');
});

test('what a power cut left of the copy is not used', async (t) => {
  const whole = await open('v042');
  const copy = path.join(tmp, 'copy.db');
  fs.copySync(path.join(tmp, 'v042-1.books.db'), copy);
  const { tables, errors } = await open('v042', 1, (_, file) => {
    const left = temporaryPathFor(file);
    fs.copySync(copy, left);
    const db = new BetterSQLite3(left);
    db.pragma('foreign_keys = off');
    db.exec(`delete from SalesInvoiceItem; delete from Item`);
    db.close();
    fs.writeFileSync(`${left}-journal`, 'cut off');
  });
  t.deepEqual(errors, [], 'no step failed');
  t.deepEqual(
    Object.entries(tables).map(([table, rows]) => [table, rows.length]),
    Object.entries(whole.tables).map(([table, rows]) => [table, rows.length]),
    'as without it'
  );
  t.deepEqual(
    fs.readdirSync(tmp).filter((name) => name.includes('temp')),
    [],
    'and it is gone'
  );
});

test('a payment without an invoice stays as it is', async (t) => {
  const { tables } = await open('v190-cut-off', 1, (db) => {
    const row = db
      .prepare(`select * from Payment where paymentType = 'Receive' limit 1`)
      .get() as Row;
    const fields = Object.keys(row);
    db.prepare(
      `insert into Payment (${fields.join()}) values (${fields
        .map(() => '?')
        .join()})`
    ).run(
      fields.map((field) => (field === 'name' ? 'on account' : row[field]))
    );
  });
  const type = (name: string) =>
    tables.Payment.find((payment) => payment.name === name)?.referenceType;
  t.equal(type('on account'), null, 'its tax would change sides');
  t.equal(
    tables.Payment.filter(({ referenceType }) => !referenceType).length,
    1,
    'the others say what they are for'
  );
});

test('a sale and a purchase with one name keep their own days', async (t) => {
  const { tables } = await open('v160', 1, (db) => {
    db.pragma('foreign_keys = off');
    for (const [table, field] of [
      ['SalesInvoice', 'name'],
      ['PurchaseInvoice', 'name'],
      ['AccountingLedgerEntry', 'referenceName'],
    ])
      db.prepare(
        `update ${table} set ${field} = 'INV-1' where ${field} in ('SINV-1001', 'PINV-1002')`
      ).run();
  });
  const days = (type: string, table = 'AccountingLedgerEntry') => [
    ...new Set(
      tables[table]
        .filter((row) =>
          table === type
            ? row.name === 'INV-1'
            : row.referenceName === 'INV-1' && row.referenceType === type
        )
        .map(({ date }) => String(date).slice(0, 10))
    ),
  ];
  const [sale, purchase] = ['SalesInvoice', 'PurchaseInvoice'].map((type) => {
    t.deepEqual(days(type), days(type, type), type);
    return days(type)[0];
  });
  t.ok(sale && purchase && sale !== purchase, 'two different days');
});

test('a step that failed once is not run at every opening', async (t) => {
  const once = await open('v190-cut-off');
  const thrice = await open('v190-cut-off', 3);
  const step = ({ tables }: { tables: Tables }) =>
    tables.PatchRun.find(({ name }) => name === 'setPaymentReferenceType');
  t.equal(step(once)?.failed, 0, 'its record is put right');
  t.deepEqual(step(thrice)?.version, step(once)?.version, 'and it stays');
  t.deepEqual(thrice.errors, []);
});

test.onFinish(() => fs.removeSync(tmp));
