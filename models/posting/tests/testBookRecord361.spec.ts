/**
 * Issue 361, head 3b: accounts, tax rates, parties, items, the owner's dated
 * decisions, bank lines and the settings in the record of the books. What of
 * them is in it is the matter of testRecordTables361. Made-up data (rule 9).
 */
import {
  checkLedgerNow,
  namesOf,
  LedgerFinding,
  RowFinding,
  valuesOf,
} from 'backend/database/ledgerCheck';
import {
  LedgerRecord,
  LEDGER_LINK,
  LedgerTable,
} from 'backend/database/ledgerRecord';
import { DatabaseManager } from 'backend/database/manager';
import {
  BookTable,
  BOOK_SETTINGS,
  BOOK_TABLES,
  isWithValue,
  WORKED_OUT,
} from 'backend/database/recordTables';
import { ROW_KEY } from 'backend/database/rowKeys';
import patches from 'backend/patches';
import BetterSQLite3 from 'better-sqlite3';
import type { Database } from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test, { Test } from 'tape';
import { leaveOut } from 'tests/harness/ledgerRecords';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-books361-'));
const meta = {
  created: '2026-03-02T08:00:00.000Z',
  modified: '2026-03-02T08:00:00.000Z',
  createdBy: 'x',
  modifiedBy: 'x',
};
type Column = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: unknown;
  pk: number;
};
const columnsOf = (db: Database, table: string) =>
  db.pragma(`table_info("${table}")`) as Column[];
/** A whole row straight into a table: what it needs gets something that fits. */
function put(db: Database, table: string, row: Record<string, unknown>) {
  const all: Record<string, unknown> = {};
  for (const c of columnsOf(db, table))
    if (c.name in row) all[c.name] = row[c.name];
    // Of a kind that there is: of another one no name is kept.
    else if (c.name === 'parentSchemaName') all[c.name] = 'Account';
    else if (c.name in meta)
      all[c.name] = (meta as Record<string, string>)[c.name];
    else if (c.notnull && c.dflt_value === null)
      all[c.name] = /char|text/i.test(c.type) ? `a ${c.name}` : 1;
  const names = Object.keys(all);
  db.prepare(
    `insert into "${table}" (${names
      .map((n) => `"${n}"`)
      .join()}) values (${names.map(() => '?').join()})`
  ).run(Object.values(all));
}
/** Another program, on a connection of its own. */
function outside(file: string, run: (db: Database) => void) {
  const db = new BetterSQLite3(file);
  db.pragma('foreign_keys = OFF');
  try {
    run(db);
  } finally {
    db.close();
  }
}
let made = 0;
async function company(country: string, before?: (db: Database) => void) {
  const file = path.join(dir, `b${++made}.books.db`);
  const dm = new DatabaseManager();
  const own = () => {
    leaveOut(dm.db!);
    if (dm.db!.ledgerRecord?.where !== 'temp') return;
    dm.db!.ledgerRecord = null;
    const db = dm.db!.connection!;
    // Its triggers too: with them no column can be taken out below.
    for (const name of db
      .prepare("select name from temp.sqlite_master where type = 'trigger'")
      .pluck()
      .all() as string[])
      db.exec(`drop trigger temp.${name}`);
    db.exec(`drop table temp.${LEDGER_LINK}`);
    db.exec(`drop table if exists temp.${ROW_KEY}`);
  };
  await dm.connectToDatabase(file, country);
  own();
  if (before) {
    dm.db!.connection!.pragma('foreign_keys = OFF');
    before(dm.db!.connection!);
    dm.db!.connection!.pragma('foreign_keys = ON');
  }
  dm.db!.ledgerRecord = LedgerRecord.start(dm.db!.connection!, 'main');
  return {
    dm,
    file,
    db: () => dm.db!.connection!,
    /** With names, also of customers, which a finding has only by an id. */
    found: () => {
      const db = dm.db!.connection!;
      dm.db!.ledgerRecord?.keysForAll();
      return checkLedgerNow(db).findings.map((f) => {
        if (!('row' in f) || !f.name?.startsWith('#')) return f;
        const name = db
          .prepare(`select "row" from main.${ROW_KEY} where id = ?`)
          .pluck()
          .get(f.name) as string | undefined;
        return { ...f, name: name ?? f.name };
      });
    },
    outside: (run: string | ((db: Database) => void)) =>
      outside(file, typeof run === 'string' ? (db) => db.exec(run) : run),
    /** Pacioli closed, and started again on the file. */
    again: async (between?: (db: Database) => void) => {
      await dm.call('close');
      if (between) outside(file, between);
      await dm.connectToDatabase(file, country);
      own();
    },
    links: () =>
      dm
        .db!.connection!.prepare(
          `select kind || ' ' || "count" from ${LEDGER_LINK} where kind not in ('start', 'documents') order by name`
        )
        .pluck()
        .all(),
  };
}
const inWords = (f: LedgerFinding) =>
  'row' in f
    ? `${f.what} ${f.table} ${f.schemaName ?? '-'} ${f.name ?? '-'}${
        f.columns ? ` (${f.columns.join()})` : ''
      }`
    : f.what;
const of = (name: string, run: (t: Test) => Promise<void>) =>
  test(`361: ${name}`, async (t) => {
    try {
      await run(t);
    } catch (error) {
      t.fail(String((error as Error).stack ?? error));
    }
    t.end();
  });

/** The settings aside, which are rows of names. */
const TABLES = BOOK_TABLES.filter((n) => n !== 'SingleValue');
const seen = new Set<string>();
for (const country of ['us', 'vn', 'sg', 'in', 'pl', 'ch', 'de'])
  of(`${country}: a row changed, gone and added in each table`, async (t) => {
    let there: BookTable[] = [];
    const c = await company(country, (db) => {
      there = TABLES.filter((n) => columnsOf(db, n).length);
      for (const table of there) put(db, table, { name: `one ${table}` });
    });
    t.deepEqual(c.found(), [], 'nothing yet');
    // Each once: the next countries only have some of their own.
    for (const table of there.filter((n) => !seen.has(n))) {
      const isLine = columnsOf(c.db(), table).some((x) => x.name === 'parent');
      // Of a line, what it is a line of is named.
      const named = (n: string) =>
        isLine ? 'Account a parent' : `${table} ${n}`;
      const column = columnsOf(c.db(), table)
        .map((x) => x.name)
        .filter(
          (n) =>
            !(n in meta) &&
            !['name', 'image', 'idx', 'attachment'].includes(n) &&
            !/^parent/.test(n) &&
            !WORKED_OUT[table]?.includes(n)
        )
        .pop();
      if (!column) t.equal(table, 'Tax', 'only it is nothing but its name');
      const says = () => c.found().map(inWords);
      const get = `select * from "${table}" where name = 'one ${table}'`;
      const row = c.db().prepare(get).get() as Record<string, unknown>;
      const back = (db: Database) => {
        db.prepare(
          `delete from "${table}"  where name like '% ${table}'`
        ).run();
        put(db, table, row);
      };
      const clean = () => c.found().length === 0;

      if (table === 'BankStatementLine') {
        // Of these the record keeps five things, and says the others apart.
        c.outside(`update BankStatementLine set amount = '123'`);
        t.deepEqual(says(), [
          `changed ${table} ${named(`one ${table}`)} (amount)`,
        ]);
        c.outside(back);
        c.outside(`update BankStatementLine set description = 'x'`);
        t.deepEqual(says(), [`changed ${table} ${named(`one ${table}`)} ()`]);
      } else if (column) {
        c.outside(`update "${table}" set "${column}" = 'another'`);
        const found = c.found();
        t.deepEqual(
          found.map(inWords),
          [`changed ${table} ${named(`one ${table}`)} (${column})`],
          `${table}.${column}: changed`
        );
        const { was, is, notKept } = valuesOf(
          c.db(),
          'main',
          found[0] as RowFinding
        );
        const before = row[column];
        const kept = isWithValue(table, column);
        t.deepEqual(
          [was, is, notKept],
          [
            before === null || !kept ? {} : { [column]: before },
            { [column]: 'another' },
            before === null || kept ? [] : [column],
          ],
          'what it was and is, for the owner'
        );
      }
      c.outside(back);
      if (!clean()) t.fail(`${table}: not put back`);
      c.outside(`delete from "${table}" where name = 'one ${table}'`);
      t.deepEqual(says(), [`missing ${table} ${named(`one ${table}`)}`]);
      c.outside(back);
      c.outside((db) => put(db, table, { name: `two ${table}` }));
      t.deepEqual(says(), [`added ${table} ${named(`two ${table}`)}`]);
      c.outside(back);
      if (!clean()) t.fail(`${table}: not put back`);
      seen.add(table);
    }
    await c.dm.call('close');
  });
of('none of the tables was left out above', async (t) => {
  t.deepEqual(
    TABLES.filter((n) => !seen.has(n)),
    []
  );
});

of('the settings: those named, and no other', async (t) => {
  const c = await company('vn', (db) => {
    db.exec('delete from SingleValue');
    let n = 0;
    for (const [parent, names] of Object.entries(BOOK_SETTINGS))
      for (const fieldname of names)
        put(db, 'SingleValue', {
          name: `s${++n}`,
          parent,
          fieldname,
          value: 'a',
        });
    for (const [parent, fieldname] of [
      ['Misc', 'openCount'],
      ['SystemSettings', 'dateFormat'],
      ['AccountingSettings', 'passkeyChainId'],
      ['constructor', 'name'],
    ])
      put(db, 'SingleValue', {
        name: `s${++n}`,
        parent,
        fieldname,
        value: 'a',
      });
  });
  for (const [parent, names] of Object.entries(BOOK_SETTINGS))
    for (const n of names) {
      const at = `where parent = '${parent}' and fieldname = '${n}'`;
      c.outside(`update SingleValue set value = 'b' ${at}`);
      const [f, ...more] = c.found();
      t.deepEqual(
        [inWords(f), more, valuesOf(c.db(), 'main', f as RowFinding)],
        [
          `changed SingleValue ${parent} ${n} (value)`,
          [],
          isWithValue('SingleValue', 'value', n)
            ? { was: { value: 'a' }, is: { value: 'b' }, notKept: [] }
            : { was: {}, is: { value: 'b' }, notKept: ['value'] },
        ]
      );
      c.outside(`update SingleValue set value = 'a' ${at}`);
    }
  c.outside(
    `update SingleValue set value = 'b' where fieldname in ('openCount', 'dateFormat', 'passkeyChainId', 'name')`
  );
  t.deepEqual(c.found(), [], 'the others are no finding');
  // One that isn't in it becomes one that is, and the other way round.
  c.outside(
    `update SingleValue set parent = 'PrintSettings', fieldname = 'address' where fieldname = 'openCount'`
  );
  t.deepEqual(c.found().map(inWords), [
    'added SingleValue PrintSettings address',
  ]);
  c.outside(
    `update SingleValue set parent = 'Misc', fieldname = 'openCount' where value = 'b' and fieldname = 'address'`
  );
  c.outside(
    `update SingleValue set fieldname = 'zz' where fieldname = 'lockDate'`
  );
  t.deepEqual(c.found().map(inWords), [
    'missing SingleValue AccountingSettings lockDate',
  ]);
  await c.dm.call('close');
});

of('what the documents add up to writes nothing', async (t) => {
  const c = await company('us', (db) =>
    put(db, 'Party', { name: 'Example Customer', role: 'Customer' })
  );
  await c.dm.call('update', 'Party', {
    name: 'Example Customer',
    outstandingAmount: '110.00000000000',
    loyaltyPoints: 3,
  });
  t.deepEqual(c.links(), []);
  c.outside(`update Party set outstandingAmount = '5'`);
  t.deepEqual(c.found(), []);
  await c.dm.call('update', 'Party', { name: 'Example Customer', phone: '1' });
  t.deepEqual(c.links(), ['written 1']);
  t.deepEqual(c.found(), []);
  await c.dm.call('close');
});

/**
 * Runs it and says which rows were ever there without their link while no
 * transaction was open: cut off right then, they would look like another
 * program's.
 */
async function loose(
  c: Awaited<ReturnType<typeof company>>,
  run: () => Promise<unknown>
) {
  const out = new Set<string>();
  const statement = Object.getPrototypeOf(c.db().prepare('select 1')) as {
    run: (...a: unknown[]) => unknown;
    all: (...a: unknown[]) => unknown;
  };
  const were = { run: statement.run, all: statement.all };
  let busy = false;
  const look = (db: Database) => {
    if (busy || db.inTransaction) return;
    busy = true;
    try {
      const has = were.all.call(
        db.prepare(
          `select 1 from temp.sqlite_master where name = 'pacioli_reports'`
        )
      ) as unknown[];
      if (has.length)
        for (const r of were.all.call(
          db.prepare('select * from temp.pacioli_reports')
        ) as Record<string, unknown>[])
          out.add(Object.values(r).slice(1).filter(Boolean).join(' '));
    } finally {
      busy = false;
    }
  };
  for (const m of ['run', 'all'] as const)
    statement[m] = function (this: { database: Database }, ...a: unknown[]) {
      const done = were[m].apply(this, a);
      look(this.database);
      return done;
    };
  try {
    await run();
  } finally {
    Object.assign(statement, were);
  }
  return [...out];
}

of('saved in Pacioli: a row never stands there without its link', async (t) => {
  const c = await company('vn', (db) => {
    put(db, 'Account', { name: 'Bank X', rootType: 'Asset' });
    put(db, 'Tax', { name: 'VAT X' });
    put(db, 'Party', { name: 'Example Customer', role: 'Customer' });
  });
  const save = async (what: 'insert' | 'update', name: string, row: object) => {
    t.deepEqual(
      await loose(c, () => c.dm.call(what, name, { ...meta, ...row })),
      [],
      `${what} ${name}`
    );
    t.deepEqual(c.found(), []);
  };
  await save('update', 'AccountingSettings', {
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
    roundOffAccount: 'Bank X',
  });
  await save('update', 'Tax', {
    name: 'VAT X',
    details: [
      { name: 'T1', account: 'Bank X', rate: 8 },
      { name: 'T2', account: 'Bank X', rate: 2 },
    ],
  });
  await save('update', 'Tax', {
    name: 'VAT X',
    details: [{ name: 'T1', account: 'Bank X', rate: 10 }],
  });
  await save('update', 'Party', { name: 'Example Customer', taxId: '01' });
  await save('insert', 'Party', { name: 'Example Supplier', role: 'Supplier' });
  t.deepEqual(
    await loose(c, () => c.dm.call('rename', 'Account', 'Bank X', 'Bank Y')),
    []
  );
  t.deepEqual(await loose(c, () => c.dm.call('delete', 'Tax', 'VAT X')), []);
  t.deepEqual(c.found(), []);
  t.deepEqual(c.links().length, 7, 'one for each save');
  // A quote isn't in the record, but its tax rows are in the same table as an
  // invoice's.
  const quote: Record<string, unknown> = {};
  for (const x of columnsOf(c.db(), 'SalesQuote'))
    if (x.notnull) quote[x.name] = /char|text/i.test(x.type) ? 'a' : 0;
  c.db().pragma('foreign_keys = OFF');
  await save('insert', 'SalesQuote', {
    ...quote,
    ...{ name: 'SQ-1', party: 'Example Customer', account: null },
    taxes: [{ name: 'Q1', account: 'Bank Y', rate: 10, amount: '1' }],
  });
  t.equal(c.links().length, 8);
  await c.dm.call('close');
});

of('an update fills settings, makes tables and writes in them', async (t) => {
  const c = await company('vn', (db) => {
    db.exec('drop table VatMethod');
    db.exec('drop table TaxDetail');
    put(db, 'Tax', { name: 'VAT X' });
    // The update builds this one again.
    db.exec('alter table Party drop column phone');
    put(db, 'Party', { name: 'Example Customer', role: 'Customer' });
  });
  t.deepEqual(c.found(), [], 'some aren’t there, and that is no finding');
  const trial = {
    name: 'books361',
    version: '0.37.0',
    patch: {
      execute: async (dm: DatabaseManager) => {
        await dm.db!.knex!('VatMethod').insert({
          name: 'V1',
          effectiveFrom: '2026-01-01',
          method: 'deduction',
          approverId: 'o',
          reason: 'r',
          actionId: 'a',
          ...meta,
        });
      },
    },
  };
  await c.dm.call('close');
  (patches as unknown[]).push(trial);
  const before = LedgerRecord.prototype.tablesMade;
  let told: string[] = [];
  LedgerRecord.prototype.tablesMade = function (names) {
    told = names;
    return before.call(this, names);
  };
  try {
    outside(c.file, (db) => {
      // The settings that an older version didn't have, by the record's rule.
      const own = LedgerRecord.of(db)!;
      db.transaction(() => {
        db.exec(
          `delete from SingleValue where parent in ('AccountingSettings', 'InventorySettings') and fieldname not in ('country', 'setupComplete')`
        );
        own.settle();
      })();
    });
    await c.again();
  } finally {
    LedgerRecord.prototype.tablesMade = before;
    patches.pop();
  }
  t.deepEqual([...told].sort(), ['TaxDetail', 'VatMethod']);
  t.deepEqual(c.found(), []);
  t.equal(
    c.db().prepare('select count(*) from VatMethod').pluck().get(),
    1,
    'the update wrote in the table that it made'
  );
  await c.dm.call('update', 'Party', { name: 'Example Customer', phone: '1' });
  t.deepEqual(c.found(), [], 'and the table that it built again is watched');
  c.outside(`update VatMethod set method = 'direct'`);
  t.deepEqual(c.found().map(inWords), [
    'changed VatMethod VatMethod V1 (method)',
  ]);
  c.outside('drop table VatMethod');
  t.deepEqual(
    c.found().map(inWords).sort(),
    ['missing VatMethod VatMethod V1', 'tables'],
    'a table that another program took out'
  );
  await c.dm.call('close');
});

of('settings that an update fills are one transaction', async (t) => {
  const c = await company('us');
  await c.dm.call('close');
  outside(c.file, (db) => {
    const own = LedgerRecord.of(db)!;
    db.transaction(() => {
      db.exec(
        `delete from SingleValue where parent = 'InventorySettings' or fieldname like 'enable%'`
      );
      own.settle();
    })();
  });
  await c.dm.connectToDatabase(c.file, 'us');
  // Opened again below, with somebody looking at each step.
  await c.dm.call('close');
  outside(c.file, (db) => {
    const own = LedgerRecord.of(db)!;
    db.transaction(() => {
      db.exec(`delete from SingleValue where fieldname like 'enable%'`);
      own.settle();
    })();
  });
  const probe = { ...c, db: () => new BetterSQLite3(':memory:') };
  t.deepEqual(
    await loose(probe, () => c.dm.connectToDatabase(c.file, 'us')),
    []
  );
  leaveOut(c.dm.db!);
  t.ok(
    (c.links() as string[]).some((l) => /^updating [1-9]/.test(l)),
    'they were filled'
  );
  t.deepEqual(c.found(), []);
  await c.dm.call('close');
});

of('a finding never has what a row holds', async (t) => {
  const mark = 'MARK-0100000001';
  const c = await company('us', (db) => {
    put(db, 'Party', { name: 'A', role: 'Both', taxId: mark, phone: mark });
    put(db, 'Address', { name: 'B', addressLine1: 'x'.repeat(300) });
  });
  c.outside(`update Party set taxId = '${mark}2', phone = null`);
  c.outside(`update Address set addressLine1 = addressLine1 || 'y'`);
  const found = c.found() as RowFinding[];
  t.notOk(JSON.stringify(found).includes('MARK-'));
  t.deepEqual(found.map(inWords).sort(), [
    'changed Address Address B (addressLine1)',
    'changed Party Party A (phone,taxId)',
  ]);
  const party = found.find((f) => f.table === ('Party' as LedgerTable))!;
  t.deepEqual(valuesOf(c.db(), 'main', party), {
    was: {},
    is: { taxId: `${mark}2` },
    notKept: ['phone', 'taxId'],
  });
  // Changed outside, then saved in Pacioli: seen there, with what was before.
  await c.dm.call('update', 'Party', { name: 'A', phone: '2' });
  const then = (c.found() as RowFinding[]).find((f) => f.table === 'Party')!;
  t.equal(typeof then.before, 'number');
  t.ok(valuesOf(c.db(), 'main', then).notKept.includes('taxId'));
  // The link itself was changed: what it says isn't told as what was there.
  c.outside(
    `update ${LEDGER_LINK} set "rows" = replace("rows", 'Both', 'other') where name = ${party.by!}`
  );
  t.equal(valuesOf(c.db(), 'main', party).was, null);
  await c.dm.call('close');
});

of('who is deleted in Pacioli is gone from the record too', async (t) => {
  const who = (n: string) => ({
    ...{ name: `Jane ${n}`, role: 'Customer', phone: `phone ${n}` },
    ...{ taxId: `tax ${n}`, email: `mail ${n}` },
  });
  const c = await company('us', (db) => {
    put(db, 'Account', { name: 'Cash X' });
    put(db, 'Party', who('One'));
    put(db, 'Party', who('Two'));
    put(db, 'Address', { name: 'Jane One-Home', addressLine1: '1 Jane St' });
    put(db, 'PropertyUnit', { name: 'Jane flat', share: 1 });
    // As the owner's acts on a party name theirs.
    put(db, 'AuditRecord', {
      ...{ name: 'approver-action:7#Jane One', run: 'approver-action:7' },
      ...{
        targetType: 'Party',
        targetName: 'Jane One',
        kind: 'PartyGstChanged',
      },
      ...{ before: '{"taxId":"tax One"}', after: '{"taxId":"tax 1"}' },
    });
    put(db, 'PropertyUnitOwner', {
      ...{ name: 'o1', party: 'Jane One', parentFieldname: 'owners' },
      ...{ parent: 'Jane flat', parentSchemaName: 'PropertyUnit' },
    });
  });
  const dump = (table: string) =>
    JSON.stringify(c.db().prepare(`select * from ${table}`).all());
  // Each with a space: the hashes in it are base64, where four letters come up
  // by chance, once in some 13,000 runs.
  const says = () => /Jane |phone |tax |mail /.exec(dump(LEDGER_LINK))?.[0];
  t.equal(says(), undefined, 'not even while they are there');
  // The same number in two rows doesn't look the same: nobody can try it out.
  await c.dm.call('update', 'Party', { name: 'Jane One', email: 'the same' });
  await c.dm.call('update', 'Party', { name: 'Jane Two', email: 'the same' });
  const emails = (
    c
      .db()
      .prepare(`select "rows" from ${LEDGER_LINK} order by name desc limit 2`)
      .pluck()
      .all() as string[]
  ).map((rows) => /"email":"(#[^"]{12})"/.exec(rows)![1]);
  t.notEqual(emails[0], emails[1]);
  await c.dm.call('update', 'Party', { ...who('One'), phone: 'phone 11' });
  await c.dm.call('insert', 'Party', { ...meta, ...who('Three') });
  await c.dm.call('rename', 'Party', 'Jane Three', 'Jane Four');
  t.notOk(dump(ROW_KEY).includes('Jane Three'), 'nor under an old name');
  t.deepEqual(c.found(), []);
  const keyOf = c
    .db()
    .prepare(`select "key" from ${ROW_KEY} where "row" = 'Jane Four'`)
    .pluck()
    .get() as string;
  c.db().pragma('wal_checkpoint(TRUNCATE)');
  const backup = `${c.file}.backup`;
  fs.copyFileSync(c.file, backup);
  await c.dm.call('delete', 'Party', 'Jane Four');
  t.notOk(dump(ROW_KEY).includes(keyOf), 'nor what a guess could be tried on');
  t.notOk(dump(ROW_KEY).includes('Jane Four'));
  t.deepEqual(c.found(), []);

  // A backup has the customer, and the key with them.
  const old = new BetterSQLite3(backup);
  t.deepEqual(checkLedgerNow(old).findings, []);
  old.exec(`update Party set phone = '9' where name = 'Jane Four'`);
  const [there] = checkLedgerNow(old).findings as RowFinding[];
  t.deepEqual(
    [
      there.columns,
      namesOf(old, 'main', [{ table: 'Party', id: there.name! }]),
      namesOf(c.db(), 'main', [{ table: 'Party', id: there.name! }]),
    ],
    [['phone'], ['Jane Four'], [null]]
  );
  old.close();

  // Another program did it: known until the owner accepts that.
  c.outside(`delete from Party where name = 'Jane Two'`);
  t.deepEqual(c.found().map(inWords), ['missing Party Party Jane Two']);
  const act = (what: 'again' | 'off' | 'start') =>
    (c.dm.db!.ledgerRecord = LedgerRecord.act(
      c.db(),
      c.dm.db!.ledgerRecord,
      what,
      'as it is'
    ));
  act('again');
  t.notOk(dump(ROW_KEY).includes('Jane Two'));
  t.deepEqual(c.found(), []);
  t.equal(says(), undefined);
  act('off');
  t.notOk(
    c
      .db()
      .prepare(`select 1 from sqlite_master where name = '${ROW_KEY}'`)
      .get(),
    'off: nobody would take them out'
  );
  await c.dm.call('update', 'Party', { name: 'Jane One', phone: '3' });
  act('start');
  t.deepEqual(c.found(), []);

  // Without the keys nothing passes for unchanged, and saving goes on.
  c.outside(`delete from ${ROW_KEY} where tbl in ('Party', 'Account')`);
  const all = c.found().map(inWords);
  t.ok(all.includes('added Party Party Jane One'), 'by another key');
  t.ok(
    all.some((w) => /^missing Party Party #/.test(w)),
    all.join('; ')
  );
  t.ok(all.some((w) => /^changed Account Account Cash X/.test(w)));
  // An error for another reason is said, and throws none of them away.
  const keysNow = dump(ROW_KEY);
  c.outside(
    `create trigger odd before insert on ${ROW_KEY} begin insert into nowhere values (1); end`
  );
  const [refused] = await Promise.allSettled([
    c.dm.call('insert', 'Party', { ...meta, ...who('Five') }),
  ]);
  t.match(
    String((refused as PromiseRejectedResult).reason),
    /no such table: main\.nowhere/
  );
  t.equal(dump(ROW_KEY), keysNow);
  c.outside('drop trigger odd');
  // One that another program made in its way is made anew.
  c.outside(
    `drop table ${ROW_KEY}; create table ${ROW_KEY} (tbl text, "row" text)`
  );
  await c.dm.call('update', 'Party', { name: 'Jane One', phone: '6' });
  t.ok(dump(ROW_KEY).includes('"key"'));
  c.outside(`drop table ${ROW_KEY}`);
  await c.dm.call('update', 'Party', { name: 'Jane One', phone: '4' });
  t.ok(c.found().length);
  t.equal(says(), undefined);
  await c.dm.call('close');
});

of('changed outside, then renamed or deleted in Pacioli', async (t) => {
  const c = await company('us', (db) => {
    for (const name of ['One', 'Two', 'Three'])
      put(db, 'Account', { name, rootType: 'Expense' });
    put(db, 'Item', { name: 'F', description: 'for Jane', rate: '1' });
    put(db, 'Party', { name: 'Jane', role: 'Customer', phone: '1' });
  });
  c.outside(`update Account set rootType = 'Asset'`);
  c.outside(`update Party set phone = '2'`);
  await c.dm.call('rename', 'Account', 'One', 'Other');
  await c.dm.call('delete', 'Account', 'Two');
  await c.dm.call('update', 'Account', { name: 'Three', isGroup: 1 });
  await c.dm.call('delete', 'Party', 'Jane');
  const of = () =>
    checkLedgerNow(c.db()).findings.map((f) => {
      const { was, is, gone } = valuesOf(c.db(), 'main', f as RowFinding);
      const { what, table, row } = f as RowFinding;
      const name = table === 'Party' ? table : row;
      return [what, name, was?.rootType, is && is.rootType, gone];
    });
  t.deepEqual(
    of(),
    [
      ['changed', 'One', 'Expense', null, true],
      ['changed', 'Two', 'Expense', null, true],
      ['changed', 'Three', 'Expense', 'Asset', undefined],
      ['changed', 'Party', undefined, null, true],
    ],
    'Pacioli did it, and nothing of them is empty'
  );
  // Another program takes one out after the check: that isn't Pacioli's act.
  const three = checkLedgerNow(c.db()).findings[2] as RowFinding;
  c.outside(`delete from Account where name = 'Three'`);
  const { is, gone } = valuesOf(c.db(), 'main', three);
  t.deepEqual([is, gone], [null, undefined]);

  // Off: without the keys nobody knows which private column differs.
  c.outside(`update Item set rate = '2' where name = 'F'`);
  const item = checkLedgerNow(c.db()).findings.find(
    (f) => 'row' in f && f.table === 'Item'
  ) as RowFinding;
  t.deepEqual(valuesOf(c.db(), 'main', item).notKept, []);
  c.dm.db!.ledgerRecord = LedgerRecord.act(
    c.db(),
    c.dm.db!.ledgerRecord,
    'off',
    'x'
  );
  const off = valuesOf(c.db(), 'main', item);
  t.deepEqual([off.is?.rate, off.notKept, off.gone], ['2', [], undefined]);
  t.equal(valuesOf(c.db(), 'main', three).gone, undefined, 'nor who did it');
  await c.dm.call('close');
});

of('lines of settings are named by them', async (t) => {
  const c = await company('in', (db) => {
    for (const name of ['l1', 'l2'])
      put(db, 'ExportLut', {
        ...{
          name,
          parent: 'AccountingSettings',
          parentFieldname: 'exportLuts',
        },
        parentSchemaName: 'AccountingSettings',
      });
  });
  c.outside(`update ExportLut set toDate = '2027-03-30'`);
  const says =
    'changed ExportLut AccountingSettings AccountingSettings (toDate)';
  t.deepEqual(c.found().map(inWords), [says, says]);
  c.outside(`update ExportLut set parent = 'Jane Doe'`);
  c.dm.db!.ledgerRecord = LedgerRecord.act(
    c.db(),
    c.dm.db!.ledgerRecord,
    'again',
    'as it is'
  );
  const links = c.db().prepare(`select "rows" from ${LEDGER_LINK}`).pluck();
  t.notOk(links.all().join().includes('Jane Doe'), 'and by no other name');
  await c.dm.call('close');
});

of('a line whose parent is gone, or of a kind that nobody knows', async (t) => {
  const c = await company('us', (db) => {
    for (const [line, name] of [
      ['o1', 'Jane flat'],
      ['o2', 'Jane house'],
    ]) {
      put(db, 'PropertyUnit', { name, share: 1 });
      put(db, 'PropertyUnitOwner', {
        ...{ name: line, party: 'P', parentFieldname: 'owners' },
        ...{ parent: name, parentSchemaName: 'PropertyUnit' },
      });
    }
  });
  const dump = (table: string) =>
    JSON.stringify(c.db().prepare(`select * from ${table}`).all());
  const again = () =>
    (c.dm.db!.ledgerRecord = LedgerRecord.act(
      c.db(),
      c.dm.db!.ledgerRecord,
      'again',
      'as it is'
    ));
  c.outside(`delete from PropertyUnit where name = 'Jane flat'`);
  again();
  t.deepEqual(c.found(), []);
  const parents = () =>
    c
      .db()
      .prepare(`select "row" from ${ROW_KEY} where tbl = 'PropertyUnit'`)
      .pluck()
      .all();
  t.deepEqual(parents(), ['Jane house'], 'accepted: its key is gone');
  await c.dm.call('delete', 'PropertyUnitOwner', 'o1');
  t.deepEqual(parents(), ['Jane house'], 'and gets no other by its line');
  t.deepEqual(c.found(), []);

  c.outside(
    `update PropertyUnitOwner set parentSchemaName = 'Jane', party = 'Q'`
  );
  t.deepEqual(
    c.found().map((f) => 'row' in f && [f.what, f.table]),
    [['changed', 'PropertyUnitOwner']]
  );
  again();
  t.deepEqual(c.found(), []);
  t.notOk(dump(LEDGER_LINK).includes('Jane house'), 'no name of such a one');
  await c.dm.call('close');
});

/** The file's own bytes, and those of what SQLite has beside it. */
const bytesOf = (file: string) =>
  ['', '-wal', '-journal']
    .map((x) => file + x)
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, 'latin1'))
    .join('');
for (const mode of ['delete', 'wal'])
  of(
    `${mode}: a key that goes can’t be read in the file’s bytes`,
    async (t) => {
      const c = await company('us');
      await c.dm.call('close');
      outside(c.file, (db) => db.pragma(`journal_mode = ${mode}`));
      await c.again();
      // Names of all lengths, not by the alphabet: the table's pages split.
      const names = Array.from({ length: 700 }, (_, i) => {
        const at = (i * 7919) % 700;
        return `Jane ${at} ${'x'.repeat((at * 37) % 400)}`;
      });
      await c.dm.db!.transaction!.savepoint('many');
      for (const name of names)
        await c.dm.call('insert', 'Party', { ...meta, name, role: 'Customer' });
      await c.dm.db!.transaction!.release('many');
      const keys = new Map(
        c
          .db()
          .prepare(`select "row", "key" from ${ROW_KEY} where tbl = 'Party'`)
          .raw()
          .all() as [string, string][]
      );
      t.equal(keys.size, 700);
      const left = (of: string[], file = c.file) => {
        const bytes = bytesOf(file);
        return of.filter((n) => bytes.includes(keys.get(n)!)).length;
      };
      t.equal(left(names), 700, 'they are there while they are needed');

      const [pacioli, other, rest] = [
        names.slice(0, 40),
        names.slice(40, 80),
        names.slice(80),
      ];
      for (const name of pacioli) await c.dm.call('delete', 'Party', name);
      t.equal(left(pacioli), 0, 'deleted in Pacioli');
      c.outside((db) => {
        const gone = db.prepare('delete from Party where name = ?');
        for (const name of other) gone.run(name);
      });
      t.equal(c.found().length, other.length);
      t.equal(left(other), other.length, 'not accepted yet');
      const act = async (what: 'again' | 'off') => {
        await c.dm.db!.transaction!.savepoint('act');
        c.dm.db!.ledgerAct(what, 'as it is');
        await c.dm.db!.transaction!.release('act');
      };
      // Undone: all of it is there still, and is as it was.
      await c.dm.db!.transaction!.savepoint('act');
      c.dm.db!.ledgerAct('again', 'as it is');
      await c.dm.db!.transaction!.rollbackTo('act');
      c.dm.db!.ledgerUndone();
      t.equal(c.found().length, other.length, 'undone');
      t.equal(left(other), other.length);
      await act('again');
      t.equal(left(other), 0, 'accepted');
      t.equal(left(rest), rest.length, 'the others have theirs');
      t.deepEqual(c.found(), [], 'and are the same ones');

      // Another program reads: what is in the log can't be taken out of it yet.
      const reader = new BetterSQLite3(c.file);
      if (mode === 'wal') {
        reader.exec('begin');
        reader.prepare('select count(*) from Party').get();
      }
      await act('off');
      if (mode === 'wal') {
        // Pacioli cut off right here: a copy as the files are now.
        const cut = `${c.file}.cut.books.db`;
        for (const x of ['', '-wal']) fs.copyFileSync(c.file + x, cut + x);
        t.ok(left(rest, cut), 'cut off before the log was emptied');
        // Another program has it open: else SQLite does it at any closing.
        const beside = new BetterSQLite3(cut);
        beside.prepare('select count(*) from Party').get();
        const dm = new DatabaseManager();
        await dm.connectToDatabase(cut, 'us');
        leaveOut(dm.db!);
        t.equal(left(rest, cut), 0, 'the next start empties it');
        beside.close();
        await dm.call('close');
        reader.exec('commit');
        await c.dm.db!.transaction!.savepoint('next');
        await c.dm.db!.transaction!.release('next');
      }
      reader.close();
      t.equal(left(names), 0, 'off: not one of them');
      t.equal(
        c.db().pragma('secure_delete', { simple: true }),
        0,
        'and SQLite does as before'
      );
      await c.dm.call('close');
    }
  );

test.onFinish(() => fs.rmSync(dir, { recursive: true, force: true }));
