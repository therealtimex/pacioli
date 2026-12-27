/**
 * Issue 361, part 1a: the record of the ledger and stock rows that Pacioli
 * wrote, in the company file, and the check that names what another program
 * changed. Nothing turns it on yet but these specs. Made-up data (rule 9).
 */
import DatabaseCore from 'backend/database/core';
import {
  checkLedger,
  checkLedgerNow,
  LedgerFinding,
} from 'backend/database/ledgerCheck';
import {
  dayIn,
  labelOf,
  LEDGER_LINK,
  LedgerLink,
  LedgerRecord,
  linkHash,
  nameOf,
  OwnerAct,
} from 'backend/database/ledgerRecord';
import { ROW_KEY } from 'backend/database/rowKeys';
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test, { Test } from 'tape';
import { ledgerExceptions } from 'tests/harness/ledgerExceptions';
import { compare, ledgerFindings, leaveOut } from 'tests/harness/ledgerRecords';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { storedCalendarDate } from 'utils/dates';

const ALE = 'AccountingLedgerEntry';
const SLE = 'StockLedgerEntry';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ledger361-'));
const meta = {
  created: '2026-03-02T08:00:00.000Z',
  modified: '2026-03-02T08:00:00.000Z',
  createdBy: 'x',
  modifiedBy: 'x',
};
/** Made once, and copied: a new company takes seconds. */
const empty = path.join(dir, 'empty.books.db');
let made = 0;

async function company(where: 'main' | 'temp' | null = 'main') {
  const file = path.join(dir, `c${++made}.books.db`);
  if (!fs.existsSync(empty)) {
    const first = new DatabaseManager();
    await first.connectToDatabase(empty, 'us');
    await first.call('close');
  }
  fs.copyFileSync(empty, file);
  const dm = new DatabaseManager();
  await dm.connectToDatabase(file, 'us');
  // The harness keeps one of its own, beside the file. Not here.
  const own = (db: DatabaseCore) => {
    leaveOut(db);
    if (db.ledgerRecord?.where !== 'temp') return;
    db.ledgerRecord = null;
    for (const table of [LEDGER_LINK, ROW_KEY])
      db.connection!.exec(`drop table if exists temp.${table}`);
  };
  own(dm.db!);
  for (const name of ['Cash', 'Sales'])
    await dm.call('insert', 'Account', {
      name,
      rootType: 'Asset',
      isGroup: false,
      lft: 0,
      rgt: 0,
      ...meta,
    });
  let row = 0;
  /** One document: two ledger rows and one of stock. */
  const post = async (name: string, more: object = {}) => {
    for (const [account, debit, credit] of [
      ['Cash', '10.00000000000', '0.00000000000'],
      ['Sales', '0.00000000000', '10.00000000000'],
    ])
      await dm.call('insert', ALE, {
        name: String(++row),
        date: '2026-03-02T00:00:00.000Z',
        account,
        debit,
        credit,
        referenceType: 'SalesInvoice',
        referenceName: name,
        reverted: false,
        ...meta,
        ...more,
      });
    await dm.call('insert', SLE, {
      name: String(row),
      date: '2026-03-02T00:00:00.000Z',
      rate: '5.00000000000',
      quantity: -2,
      value: '-10.00000000000',
      referenceType: 'Shipment',
      referenceName: `SHP-${name}`,
      ...meta,
    });
  };
  let tx = 0;
  const inOne = async (run: () => Promise<unknown>) => {
    const name = `spec_${++tx}`;
    await dm.callBespoke('savepoint', name);
    try {
      await run();
      await dm.callBespoke('releaseSavepoint', name);
    } catch (error) {
      await dm.callBespoke('rollbackToSavepoint', name);
      throw error;
    }
  };
  /** Another program, on a connection of its own. */
  const outside = (sql: string) => {
    const other = new BetterSQLite3(file);
    other.pragma('foreign_keys = ON');
    try {
      other.exec(sql);
    } finally {
      other.close();
    }
  };
  const links = () =>
    dm
      .db!.connection!.prepare(
        `select kind, "count", reason from main.${LEDGER_LINK} order by name`
      )
      .raw()
      .all();
  await inOne(() => post('SINV-1'));
  await inOne(() => post('SINV-2'));
  if (where)
    // As one from before v0.4.70: the documents have a spec of their own
    // (testDocumentRecord361).
    dm.db!.ledgerRecord = LedgerRecord.start(
      dm.db!.connection!,
      where,
      null,
      false
    );
  return {
    dm,
    file,
    post,
    inOne,
    outside,
    links,
    check: () => checkLedgerNow(dm.db!.connection!),
    says: () => checkLedgerNow(dm.db!.connection!).findings.map(inWords),
    again: async () => {
      await dm.call('close');
      await dm.connectToDatabase(file, 'us');
      own(dm.db!);
    },
    last: () => row,
  };
}
type Company = Awaited<ReturnType<typeof company>>;

const ledgerName = (name: string | Buffer | null) => {
  const label = labelOf(name);
  return { label, back: nameOf(label) };
};
const inWords = (f: LedgerFinding) =>
  'row' in f
    ? `${f.what} ${f.table === ALE ? 'A' : 'S'}${f.row} ${f.name!}${
        f.before ? ` before ${f.before}` : ''
      }`
    : [
        f.what,
        'link' in f ? f.link : '',
        'triggers' in f ? f.triggers.join() : '',
      ]
        .filter(Boolean)
        .join(' ');

const on = (
  name: string,
  run: (t: Test, c: Company) => Promise<void>,
  where: 'main' | null = 'main'
) =>
  test(`361: ${name}`, async (t) => {
    const c = await company(where);
    try {
      await run(t, c);
    } finally {
      await c.dm.call('close');
    }
  });

on(
  'off unless the file has it',
  async (t, c) => {
    const { db } = c.dm;
    await c.again();
    t.equal(c.dm.db!.ledgerRecord, null);
    await c.post('SINV-3');
    const has = c.dm
      .db!.connection!.prepare(
        'select count(*) from sqlite_master where name = ? or sql like ?'
      )
      .pluck()
      .get(LEDGER_LINK, '%pacioli_%');
    t.equal(has, 0, 'no table, no trigger');
    t.ok(db);
  },
  null
);

on('what Pacioli writes is in a link, in its transaction', async (t, c) => {
  t.deepEqual(c.links(), [
    ['start', 4, null],
    ['start', 2, null],
  ]);
  await c.inOne(async () => {
    await c.post('SINV-3');
    await c
      .inOne(async () => {
        await c.post('SINV-4');
        throw new Error('undone inside');
      })
      .catch(() => null);
  });
  t.deepEqual(c.links()[2], ['written', 3, null], 'one for all of it');
  await c
    .inOne(async () => {
      await c.post('SINV-5');
      throw new Error('undone');
    })
    .catch(() => null);
  t.equal(c.links().length, 3, 'none of what was undone');
  await c.dm.call('update', ALE, { name: '1', reverted: true });
  t.deepEqual(c.links()[3], ['written', 1, null], 'outside a transaction too');
  await c.dm.call('update', ALE, { name: '1', modified: 'later' });
  t.equal(c.links().length, 4, 'who and when says nothing of the figures');
  await c.dm.call('rename', 'Account', 'Cash', 'Till');
  t.deepEqual(c.links()[4], ['written', 3, null], 'an account renamed');
  await c.dm.call('rename', 'Account', 'Till', 'Cash');
  await c.dm.call('delete', SLE, '2');
  await c.dm.call('deleteAll', ALE, { referenceName: 'SINV-3' });
  t.deepEqual(c.says(), [], 'and no finding');
  await c.again();
  await c.inOne(() => c.post('SINV-6'));
  t.deepEqual(c.says(), [], 'nor after it was opened again');
});

on('changed by another program', async (t, c) => {
  c.outside(`update ${ALE} set debit = '7' where name = '1';
    delete from ${ALE} where referenceName = 'SINV-2';
    insert into ${ALE} (name, account, referenceName, created, modified, createdBy, modifiedBy) values ('x', 'Cash', 'JE-X', '', '', '', '');
    update ${SLE} set quantity = 'none' where name = '2'`);
  const names = [
    'added Ax JE-X',
    'changed A1 SINV-1',
    'changed S2 SHP-SINV-1',
    'missing A3 SINV-2',
    'missing A4 SINV-2',
  ];
  t.deepEqual(c.says().sort(), names);
  const [found] = c.check().findings.filter((f) => f.what === 'missing');
  t.deepEqual(found, {
    what: 'missing',
    table: ALE,
    row: '3',
    schemaName: 'SalesInvoice',
    name: 'SINV-2',
    date: '2026-03-02',
  });
  await c.dm.call('update', ALE, { name: '1', reverted: true });
  t.ok(c.says().includes('changed A1 SINV-1 before 3'), 'cancelled since');
  await c.dm.call('delete', ALE, '1');
  await c.dm.call('delete', ALE, 'x');
  t.deepEqual(
    c.says().slice(0, 2),
    ['changed A1 SINV-1 before 3', 'added Ax JE-X before 5'],
    'and deleted: still named'
  );
});

on('rows that Pacioli would never write', async (t, c) => {
  const rest = "'Cash', 'JE-X', '', '', '', ''";
  const into = `insert into ${ALE} (rowid, name, account, referenceName, created, modified, createdBy, modifiedBy) values`;
  c.outside(`${into} (-5, 'below', ${rest});
    ${into} (0, x'31', ${rest});
    ${into} (9223372036854775806, 'above', ${rest})`);
  t.deepEqual(c.says(), [
    'added Abelow JE-X',
    "added Ax'31' JE-X",
    'added Aabove JE-X',
  ]);
});

on('a value moved to another column', async (t, c) => {
  await c.inOne(() => c.post('SINV-3', { foreignDebit: '5.0' }));
  c.outside(
    `update ${ALE} set foreignCredit = foreignDebit, foreignDebit = null where name = '5'`
  );
  t.deepEqual(c.says(), ['changed A5 SINV-3']);
});

on('all rows taken out by Pacioli', async (t, c) => {
  await c.dm.db!.truncate([ALE]);
  t.deepEqual(c.links()[2], ['written', 4, null]);
  await c.dm.db!.truncate();
  t.deepEqual(c.links()[3], ['written', 2, null], 'the links stay');
  t.deepEqual(c.says(), []);
});

on('what has no link yet when Pacioli closes', async (t, c) => {
  c.dm.db!.connection!.exec(
    `update main.${ALE} set reverted = 1 where name = '1'`
  );
  await c.again();
  t.deepEqual(c.links()[2], ['written', 1, null]);
  t.deepEqual(c.says(), []);
});

on('while Pacioli is closed', async (t, c) => {
  await c.dm.call('close');
  c.outside(`update ${ALE} set account = 'Sales' where name = '1'`);
  await c.dm.connectToDatabase(c.file, 'us');
  leaveOut(c.dm.db!);
  t.deepEqual(c.says(), ['changed A1 SINV-1']);
});

on('a number that is used again', async (t, c) => {
  c.outside(`delete from ${ALE} where name = '4'`);
  await c.inOne(async () => {
    await c.dm.call('insert', ALE, {
      name: '4',
      account: 'Cash',
      referenceType: 'JournalEntry',
      referenceName: 'JE-1',
      ...meta,
    });
  });
  await c.inOne(() => c.post('SINV-3'));
  t.deepEqual(c.says(), ['missing A4 SINV-2 before 3']);
});

on('two rows that swap their documents', async (t, c) => {
  c.outside(`update ${ALE} set referenceName = 'SINV-9' where name = '1'`);
  await c.dm.call('update', ALE, { name: '1', reverted: true });
  t.deepEqual(c.says(), ['changed A1 SINV-1 before 3'], 'by its own document');
});

on('a trigger that a program left in the file', async (t, c) => {
  c.outside(
    `create trigger tidy after insert on ${ALE} begin update ${ALE} set debit = '1' where name = '1'; end`
  );
  await c.inOne(() => c.post('SINV-3'));
  t.deepEqual(c.says(), ['triggers 3 tidy', 'triggers tidy']);
  await c.inOne(() => c.post('SINV-4'));
  t.equal(c.says().length, 2, 'once, not at every posting');
  c.outside('drop trigger tidy');
  await c.inOne(() => c.post('SINV-5'));
  t.deepEqual(c.says(), ['triggers 3 tidy'], 'named after it is gone');
});

on('the tables made in another way', async (t, c) => {
  c.outside(`alter table ${SLE} add column extra text`);
  t.deepEqual(c.says(), ['tables'], 'before anything is written');
  c.outside(`alter table ${SLE} rename to Kept`);
  for (const sql of [
    `create table ${SLE} (name text primary key, date text, referenceType text, referenceName text) without rowid`,
    `drop table ${SLE}; create table ${SLE} (name text primary key)`,
    `drop table ${SLE}; create view ${SLE} as select * from Kept`,
  ]) {
    c.outside(sql);
    t.deepEqual(c.says(), ['tables'], sql);
  }
});

on('the tables changed by a program right before an update', async (t, c) => {
  c.outside(`alter table ${SLE} add column extra text`);
  await withField(c, {});
  await c.inOne(() => c.post('SINV-3'));
  t.deepEqual(c.says(), ['tables 3'], 'the update doesn’t cover it up');
});

on('its own links', async (t, c) => {
  await c.inOne(() => c.post('SINV-3'));
  c.outside(`update ${LEDGER_LINK} set reason = 'x' where name = 3`);
  t.deepEqual(c.says(), ['link 3'], 'its reason');
  c.outside(`update ${LEDGER_LINK} set reason = null where name = 3`);
  c.outside(`update ${LEDGER_LINK} set name = 7 where name = 3`);
  t.deepEqual(c.says(), ['link 7'], 'its number');
  c.outside(`update ${LEDGER_LINK} set name = 3 where name = 7`);
  t.deepEqual(c.says(), []);
  const second = c.dm
    .db!.connection!.prepare(`select * from main.${LEDGER_LINK} where name = 2`)
    .get() as LedgerLink;
  const forged = linkHash({ ...second, at: 'x' });
  c.outside(
    `update ${LEDGER_LINK} set at = 'x', hash = '${forged}' where name = 2`
  );
  t.deepEqual(c.says(), ['link 3'], 'one replaced, with a hash that fits it');
  c.outside(`update ${LEDGER_LINK} set at = 'y' where name = 2`);
  t.ok(c.says().includes('link 2'), 'one changed');
  c.outside(`delete from ${LEDGER_LINK} where name = 2`);
  t.ok(c.says().includes('link 3'), 'one deleted');
  c.outside(`delete from ${LEDGER_LINK}`);
  t.deepEqual(c.says(), ['emptied']);
});

on('its own links, damaged so that they can’t be read', async (t, c) => {
  await c.inOne(() => c.post('SINV-3'));
  for (const [rows, reason] of [
    ['x', '{"triggers":x'],
    ['7', null],
    ['[["Account","a","b","c",[]]]', null],
    ['[["AccountingLedgerEntry","a","b","c",7]]', null],
  ]) {
    const other = new BetterSQLite3(c.file);
    other
      .prepare(
        `update ${LEDGER_LINK} set "rows" = ?, reason = ? where name = 3`
      )
      .run(rows, reason);
    other.close();
    t.deepEqual(
      c.says().sort(),
      ['added A5 SINV-3', 'added A6 SINV-3', 'added S6 SHP-SINV-3', 'link 3'],
      String(rows)
    );
  }
  for (const sql of [
    `alter table ${LEDGER_LINK} rename column shape to form`,
    `drop table ${LEDGER_LINK}`,
  ]) {
    await c.dm.call('close');
    c.outside(sql);
    await c.dm.connectToDatabase(c.file, 'us');
    leaveOut(c.dm.db!);
    t.deepEqual(c.says(), ['emptied']);
    t.ok(await c.dm.call('exists', ALE, '1'), 'the books open');
  }
});

on('a connection that knex makes again', async (t, c) => {
  const { knex, ledgerRecord } = c.dm.db!;
  await knex!.destroy();
  knex!.initialize();
  await c.inOne(() => c.post('SINV-3'));
  t.notEqual(c.dm.db!.ledgerRecord, ledgerRecord, 'reports from its birth');
  t.deepEqual(c.links()[2], ['written', 3, null]);
  t.deepEqual(c.says(), []);
});

on('a connection lost in the middle of an update', async (t, c) => {
  const { db } = c.dm;
  db!.ledgerRecord!.updateBegins('spec');
  await c.dm.callBespoke('savepoint', 'lost');
  await c.post('SINV-3');
  await db!.knex!.destroy();
  db!.knex!.initialize();
  // Its first statement is refused, and what the new one wrote stays.
  await c.post('SINV-3').catch(() => undefined);
  await c.dm.callBespoke('rollbackToSavepoint', 'lost').catch(() => undefined);
  t.deepEqual(c.links().slice(-2), [
    ['updating', 0, 'spec'],
    ['update', 0, 'interrupted'],
  ]);
  t.deepEqual(c.says(), []);
});

on('a write of its own that is refused', async (t, c) => {
  const row = { ...meta, account: 'Cash', debit: '1', credit: '0' };
  let said = '';
  await c.dm
    .call('insert', ALE, { ...row, name: '1' })
    .catch((e: Error) => (said = e.message));
  t.match(said, /UNIQUE/);
  t.equal(c.dm.db!.connection!.inTransaction, false, 'undone, and ended');
  await c.dm.call('update', ALE, { name: '1', reverted: true });
  t.deepEqual(c.links().slice(2), [['written', 1, null]]);
  t.deepEqual(c.says(), []);
});

on('two Paciolis with one file', async (t, c) => {
  const other = new DatabaseManager();
  await other.connectToDatabase(c.file, 'us');
  leaveOut(other.db!);
  for (const [dm, name] of [
    [c.dm, '1'],
    [other, '1'],
    [c.dm, '3'],
    [other, '4'],
  ] as const) {
    const { reverted } = (await dm.call('get', ALE, name, ['reverted'])) as {
      reverted: number;
    };
    await dm.call('update', ALE, { name, reverted: !reverted });
  }
  t.equal(c.links().length, 6, 'one row of links for both');
  t.deepEqual(c.says(), []);
  await other.call('close');
});

on('nothing is written that can’t be seen', async (t, c) => {
  c.dm.db!.connection!.exec('drop trigger temp.pacioli_l0u');
  let code = '';
  await c
    .inOne(() => c.post('SINV-3'))
    .catch((e: { code: string }) => (code = e.code));
  t.equal(code, 'LEDGER_REPORTS_GONE');
  t.equal(await c.dm.call('exists', ALE, '5'), false, 'and undone');
});

on('turned off', async (t, c) => {
  const { connection } = c.dm.db!;
  connection!.exec(
    `update main.${LEDGER_LINK} set kind = 'off' where name = 2`
  );
  await c.again();
  t.equal(c.dm.db!.ledgerRecord, null);
  await c.inOne(() => c.post('SINV-3'));
  t.equal(c.links().length, 2);
});

/** The owner's act, in one transaction with the mark in the settings. */
const act = async (c: Company, what: OwnerAct, reason: string) => {
  const { dm } = c;
  await c.inOne(async () => {
    const ledgerRecord = await dm.callBespoke('ledgerAct', what, reason);
    await dm.call('update', 'SystemSettings', { ledgerRecord });
  });
};
/** The check as it is made in use: with the mark that the settings keep. */
const whole = (c: Company) => {
  const steps = c.dm.db!.ledgerSteps(true, true);
  for (;;) {
    const { done, value } = steps.next();
    if (done)
      return {
        state: value!.state,
        findings: value!.findings.map(inWords),
      };
  }
};
const history = (c: Company) => LedgerRecord.history(c.dm.db!.connection!);
const actsOf = (c: Company) =>
  history(c).acts.map((a) => `${a.kind} ${a.link} ${a.reason ?? ''}`);
const stateOf = (c: Company) => {
  const { state, findings } = whole(c);
  return [state, ...findings];
};

on(
  'on, off, and on again',
  async (t, c) => {
    t.deepEqual(stateOf(c), ['none']);
    await act(c, 'start', 'From now on');
    t.deepEqual(stateOf(c), ['on']);
    t.equal(
      await act(c, 'start', 'Twice').catch((e: Error) => e.message),
      'The ledger record is on already.'
    );
    t.deepEqual(stateOf(c), ['on']);
    c.outside(`update ${ALE} set debit = '7' where name = '1'`);
    await act(c, 'off', 'An audit');
    t.equal(c.dm.db!.ledgerRecord, null);
    t.deepEqual(
      c.dm.db!.connection!.prepare('select name from temp.sqlite_master').all(),
      [],
      'nothing is reported any more'
    );
    await c.again();
    await c.inOne(() => c.post('SINV-3'));
    t.equal(c.links().length, 5, 'nothing is written while it is off');
    t.deepEqual(stateOf(c), ['off'], 'nor compared');
    await act(c, 'start', 'The audit is over');
    c.outside(`delete from ${SLE} where name = '6'`);
    t.deepEqual(stateOf(c), ['on', 'missing S6 SHP-SINV-3']);
    t.deepEqual(actsOf(c), [
      'start 1 From now on',
      'off 5 An audit',
      'start 6 The audit is over',
    ]);
  },
  null
);

on('the owner’s act undone', async (t, c) => {
  await act(c, 'again', 'So that the settings know it');
  const { db } = c.dm;
  for (const what of ['off', 'again'] as const) {
    await c
      .inOne(async () => {
        await c.post('SINV-O');
        const inner = act(c, what, 'x').then(() => {
          throw new Error('no');
        });
        await inner.catch(() => undefined);
        await c.dm.callBespoke('savepoint', 'undone');
        await c.dm.callBespoke('ledgerAct', what, 'x');
        await c.dm.callBespoke('rollbackToSavepoint', 'undone');
        // A later one that is undone leaves the act.
        await c.dm.callBespoke('savepoint', 'undone');
        await c.dm.callBespoke('rollbackToSavepoint', 'undone');
        throw new Error('all of it');
      })
      .catch(() => undefined);
    t.deepEqual(stateOf(c), ['on'], what);
    await c.inOne(async () => {
      await c.post(`SINV-${what}`);
      await c.dm.callBespoke('savepoint', 'undone');
      await c.dm.callBespoke('ledgerAct', what, 'x');
      await c.dm.callBespoke('rollbackToSavepoint', 'undone');
      await c.post(`SINV-2-${what}`);
    });
    t.ok(db!.ledgerRecord, 'it goes on');
    t.deepEqual(stateOf(c), ['on'], `${what}, and nothing written is lost`);
  }
});

on('the mark in the settings', async (t, c) => {
  t.deepEqual(stateOf(c), ['on', 'act'], 'links that no act of the owner made');
  await act(c, 'again', 'It was a test');
  t.deepEqual(stateOf(c), ['on']);
  // Another program writes the end of the record, as the owner’s act would.
  const { db } = c.dm;
  const [last] = db!
    .connection!.prepare(`select * from ${LEDGER_LINK} order by name desc`)
    .all() as LedgerLink[];
  const off = {
    ...last,
    name: last.name + 1,
    kind: 'off' as const,
    rows: '[]',
    count: 0,
    reason: 'Not the owner',
    prevHash: last.hash,
  };
  const put = new BetterSQLite3(c.file);
  put
    .prepare(
      `insert into ${LEDGER_LINK} (name, kind, "rows", "count", at, appVersion, shape, reason, prevHash, hash) values (@name, @kind, @rows, @count, @at, @appVersion, @shape, @reason, @prevHash, @hash)`
    )
    .run({ ...off, hash: linkHash(off) });
  put.close();
  await c.again();
  t.deepEqual(stateOf(c), ['off', 'act']);
  for (const sql of [
    `delete from ${LEDGER_LINK}`,
    `alter table ${LEDGER_LINK} rename column shape to form`,
    `drop table ${LEDGER_LINK}`,
  ]) {
    c.outside(sql);
    await c.again();
    t.deepEqual(stateOf(c), ['on', 'emptied'], sql);
    await act(c, 'again', 'Our accountant knows');
    t.deepEqual(stateOf(c), ['on']);
  }
  c.outside(`drop table ${LEDGER_LINK}`);
  await c.again();
  await act(c, 'off', 'It was taken out');
  t.deepEqual(stateOf(c), ['off'], 'the owner can turn that off');
  c.outside(`drop table ${LEDGER_LINK}`);
  await c.again();
  await act(c, 'again', 'From here');
  t.deepEqual(stateOf(c), ['on'], 'or start again');
});

on('started again', async (t, c) => {
  c.outside(`delete from ${ALE} where name = '1';
    create trigger tidy after insert on Account begin select 1; end;
    update ${LEDGER_LINK} set at = 'x' where name = 2`);
  t.deepEqual(c.says(), ['link 2', 'missing A1 SINV-1', 'triggers tidy']);
  await act(c, 'again', 'Our accountant did it');
  t.deepEqual(c.links()[2], [
    'accepted',
    0,
    '{"triggers":["tidy"],"reason":"Our accountant did it"}',
  ]);
  t.deepEqual(c.says(), ['triggers 4 tidy', 'triggers tidy'], 'it still acts');
  c.outside('drop trigger tidy');
  await act(c, 'again', 'It is gone');
  t.deepEqual(stateOf(c), ['on']);
  t.deepEqual(actsOf(c), [
    'start 1 ',
    'accepted 3 Our accountant did it',
    'start 4 ',
    'accepted 6 It is gone',
    'start 7 ',
  ]);
  await c.inOne(() => c.post('SINV-3'));
  await c.dm.call('update', ALE, { name: '3', reverted: true });
  t.deepEqual(c.says(), []);
  c.outside(`update ${ALE} set debit = '7' where name = '4'`);
  t.deepEqual(c.says(), ['changed A4 SINV-2'], 'and it goes on');
});

on('what a check found is kept', async (t, c) => {
  const said = () => history(c).checks.map((x) => [x.link, x.reason]);
  t.deepEqual(said(), []);
  await c.dm.callBespoke('ledgerChecked', '');
  await c.dm.callBespoke('ledgerChecked', '{"found":1}');
  t.deepEqual(said(), [
    [3, ''],
    [4, '{"found":1}'],
  ]);
  t.deepEqual(c.says(), []);
  await act(c, 'again', 'x');
  t.deepEqual(said(), [], 'since the start');
});

on('names that look like the words for others', async (t, c) => {
  for (const name of ["x'31'", '(none)', '\\x', '']) {
    const own = ledgerName(name);
    t.equal(own.back, name, own.label);
    t.notEqual(own.label, ledgerName(Buffer.from('1')).label);
    t.notEqual(own.label, ledgerName(null).label);
  }
  t.deepEqual(ledgerName(Buffer.from('1')).back, Buffer.from('1'));
  t.equal(ledgerName(null).back, null);
  c.outside(
    `update ${ALE} set name = x'31' where name = '1'; update ${ALE} set name = 'x''31''' where name = '2'`
  );
  t.deepEqual(
    c.says().sort(),
    [
      "added A\\x'31' SINV-1",
      "added Ax'31' SINV-1",
      'missing A1 SINV-1',
      'missing A2 SINV-1',
    ].sort()
  );
});

on('a check at once doesn’t wait', async (t, c) => {
  await c.dm.callBespoke('savepoint', 'half');
  await c.dm.call('update', ALE, { name: '1', reverted: true });
  t.deepEqual(c.says(), ['changed A1 SINV-1']);
  await c.dm.callBespoke('rollbackToSavepoint', 'half');
  t.deepEqual(c.says(), []);
});

/* An update of Pacioli. */
const field = (more: object) => ({
  fieldname: 'fresh',
  label: 'Fresh',
  fieldtype: 'Data',
  ...more,
});
async function withField(c: Company, more: object | null) {
  const db = c.dm.db!;
  const { [ALE]: schema, ...rest } = db.schemaMap;
  const fields = schema!.fields.filter((f) => f.fieldname !== 'fresh');
  db.setSchemaMap({
    ...rest,
    [ALE]: {
      ...schema!,
      fields: more ? [...fields, field(more) as never] : fields,
    },
  });
  db.ledgerRecord!.updateBegins('spec');
  await db.migrate();
  db.ledgerRecord!.updateEnds('spec');
}

on('a column added, filled, and dropped', async (t, c) => {
  c.outside(`update ${ALE} set debit = '7' where name = '1'`);
  const was = ['changed A1 SINV-1'];
  await withField(c, {});
  t.deepEqual(c.links().slice(2), [
    ['updating', 0, 'spec'],
    ['update', 0, 'spec'],
  ]);
  await c.dm.call('update', ALE, { name: '3', fresh: 'x' });
  await c.inOne(() => c.post('SINV-3', { fresh: 'y' }));
  t.deepEqual(c.says(), was, 'what was found before, and nothing else');
  c.outside(`update ${ALE} set fresh = 'z' where name = '3'`);
  t.deepEqual(c.says().sort(), [...was, 'changed A3 SINV-2']);
  c.outside(`update ${ALE} set fresh = 'x' where name = '3'`);
  await withField(c, null);
  t.deepEqual(c.links().slice(-3), [
    ['updating', 0, 'spec'],
    ['updating', 3, 'columns'],
    ['update', 0, 'spec'],
  ]);
  await c.inOne(() => c.post('SINV-4'));
  t.deepEqual(c.says(), was);
});

on('a table built again', async (t, c) => {
  await withField(c, { fieldtype: 'Link', target: 'Account' });
  await c.inOne(() => c.post('SINV-3', { fresh: 'Cash' }));
  await c.dm.call('update', ALE, { name: '3', reverted: true });
  t.deepEqual(c.links().slice(-2), [
    ['written', 3, null],
    ['written', 1, null],
  ]);
  t.deepEqual(c.says(), [], 'the reports are there again');
});

on('rows lost while a table is built again', async (t, c) => {
  await c.dm.db!.ledgerRecord!.whileAltered(ALE, 'columns', () => {
    c.dm.db!.connection!.exec(`delete from main.${ALE} where name > '2'`);
    return Promise.resolve();
  });
  t.deepEqual(c.links()[2], ['update', 2, 'columns'], 'its link has them');
});

on('an update of the tables, without patches', async (t, c) => {
  await c.dm.call('close');
  c.outside('alter table Account drop column label');
  await c.dm.connectToDatabase(c.file, 'us');
  leaveOut(c.dm.db!);
  t.deepEqual(c.links().slice(2), [
    ['updating', 0, 'tables'],
    ['update', 0, 'tables'],
  ]);
  t.deepEqual(c.says(), []);
});

on('a file that can’t be opened with its record', async (t, c) => {
  const { of } = LedgerRecord;
  LedgerRecord.of = () => {
    throw new Error('no record');
  };
  const db = new DatabaseCore(c.file);
  try {
    await db.connect();
    t.fail('it opened, and nothing would be recorded');
  } catch (error) {
    t.match((error as Error).message, /no record/);
  } finally {
    LedgerRecord.of = of;
  }
  t.equal(db.connection?.open, false, 'and nothing is left open');
  await db.close();
});

on('a file that may only be read', async (t, c) => {
  c.dm.db!.ledgerRecord!.updateBegins('spec');
  const read = new BetterSQLite3(c.file, { readonly: true });
  t.ok(LedgerRecord.of(read), 'opens, though its update was cut off');
  read.close();
});

on('an update that was cut off', async (t, c) => {
  c.dm.db!.ledgerRecord!.updateBegins('spec');
  // A patch writes in transactions of its own.
  await c.inOne(() => c.dm.call('update', ALE, { name: '1', reverted: true }));
  t.equal(c.check().interrupted, false);
  await c.again();
  t.deepEqual(c.links().slice(-2), [
    ['updating', 1, null],
    ['update', 0, 'interrupted'],
  ]);
  await c.inOne(() => c.post('SINV-3'));
  const { findings, interrupted, links } = c.check();
  t.deepEqual([findings, interrupted, links], [[], true, 6]);
});

on('another Pacioli opens it during an update', async (t, c) => {
  const record = c.dm.db!.ledgerRecord!;
  record.updateBegins('spec');
  const other = new DatabaseManager();
  await other.connectToDatabase(c.file, 'us');
  leaveOut(other.db!);
  await other.call('close');
  await record.whileAltered(ALE, 'columns', () => {
    c.dm.db!.connection!.exec(
      `alter table main.${ALE} add column fresh text default 'x'`
    );
    return Promise.resolve();
  });
  record.updateEnds('spec');
  await c.inOne(() => c.post('SINV-3'));
  t.deepEqual(c.says(), []);
});

on('two savepoints asked for before the first has begun', async (t, c) => {
  const { dm } = c;
  // Neither is kept (transactionEnd.ts), and no link is left behind.
  const both = await Promise.allSettled([
    dm.callBespoke('savepoint', 'one'),
    dm.callBespoke('savepoint', 'other'),
  ]);
  t.deepEqual(
    both.map((x) => x.status),
    ['fulfilled', 'rejected']
  );
  await c.post('SINV-2');
  const end = dm.callBespoke('releaseSavepoint', 'one');
  t.equal(
    await end.then(
      () => 'kept',
      () => 'refused'
    ),
    'refused'
  );
  await dm.callBespoke('rollbackToSavepoint', 'one');
  t.deepEqual([c.links().length, c.says()], [2, []], 'nothing of it');
  // One inside the other.
  await dm.callBespoke('savepoint', 'outer');
  await dm.callBespoke('savepoint', 'inner');
  await c.post('SINV-3');
  await dm.callBespoke('releaseSavepoint', 'inner');
  t.equal(c.links().length, 2, 'not at the end of the inner one');
  await dm.callBespoke('releaseSavepoint', 'outer');
  t.deepEqual(c.links()[2], ['written', 3, null], 'before the outer one ends');
  t.equal(dm.db!.connection!.inTransaction, false);
  // One that is undone leaves nothing behind for the next.
  await dm.callBespoke('savepoint', 'outer');
  await dm.callBespoke('savepoint', 'inner');
  await dm.callBespoke('rollbackToSavepoint', 'outer');
  await c.inOne(() => c.post('SINV-4'));
  t.deepEqual(c.links()[3], ['written', 3, null]);
});

on('a write that fails undoes no other', async (t, c) => {
  const till = { rootType: 'Asset', isGroup: false, lft: 0, rgt: 0, ...meta };
  const [bad, good] = await Promise.allSettled([
    c.dm.call('insert', 'Account', { ...till, name: 'Cash' }),
    c.dm.call('insert', 'Account', { ...till, name: 'Till' }),
  ]);
  t.deepEqual([bad.status, good.status], ['rejected', 'fulfilled']);
  t.ok(await c.dm.call('exists', 'Account', 'Till'));
});

test('361: the day of a stored date, east and west of London', (t) => {
  const zone = process.env.TZ;
  const days = {
    // How Pacioli stores a day: the same one everywhere.
    '2026-03-01T00:00:00.000Z': ['2026-03-01', '2026-03-01', '2026-03-01'],
    '2026-03-01T00:00:00Z': ['2026-03-01', '2026-03-01', '2026-03-01'],
    '2026-03-01': ['2026-03-01', '2026-03-01', '2026-03-01'],
    // A moment, as a sale at the till has.
    '2026-02-28T17:00:00.000Z': ['2026-02-28', '2026-02-28', '2026-03-01'],
    '2026-03-01T03:30:00.000Z': ['2026-02-28', '2026-03-01', '2026-03-01'],
    // What another program can write.
    '2026-02-31T10:00:00.000Z': ['2026-02-31', '2026-02-31', '2026-02-31'],
    soon: ['soon', 'soon', 'soon'],
    '': ['', '', ''],
  };
  try {
    ['America/Los_Angeles', 'UTC', 'Asia/Ho_Chi_Minh'].forEach((tz, i) => {
      process.env.TZ = tz;
      for (const [stored, day] of Object.entries(days))
        t.equal(dayIn(stored), day[i], `${stored} in ${tz}`);
    });
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  // Pacioli's own rule, in the time zone of this run.
  for (const stored of Object.keys(days))
    t.equal(dayIn(stored), storedCalendarDate(stored) ?? stored.slice(0, 10));
  t.end();
});

/**
 * A file that version 0.37.0 made, with returns posted in the wrong way: all
 * patches and changes of tables since then run, and one writes ledger rows.
 */
test('361: an old file, updated with the record on', async (t) => {
  const file = path.join(dir, 'old.books.db');
  fs.copyFileSync(
    path.join(
      __dirname,
      '../../../tests/fixtures/legacy-returns/legacy-returns.books.db'
    ),
    file
  );
  const raw = new BetterSQLite3(file);
  // The one table of the record that 0.37.0 hasn't. Pacioli's own act comes
  // after an update, so it is always there.
  raw.exec(
    'create table JournalEntryLink (name varchar(255) not null primary key, linkedType text not null, linkedName text not null, idx integer not null, parent varchar(255) not null, parentSchemaName varchar(255) not null, parentFieldname varchar(255) not null)'
  );
  LedgerRecord.start(raw, 'main');
  const [odd] = raw
    .prepare(`select name from ${ALE} order by name limit 1`)
    .pluck()
    .all() as string[];
  raw.exec('drop trigger temp.pacioli_l0u');
  raw.exec(
    `update ${ALE} set created = '2020-01-01T00:00:00.000Z' where name = '${odd}'`
  );
  raw.close();
  const fyo = new Fyo({
    // The patch doesn't run without the backup before it.
    DatabaseDemux: class extends DatabaseManager {
      backupInTests = true;
    },
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  try {
    fyo.store.appVersion = '0.37.0';
    await initializeInstance(file, false, '', fyo);
    const db = new BetterSQLite3(file);
    const { findings, interrupted } = checkLedgerNow(db);
    const kinds = db
      .prepare(`select kind, "count", reason from ${LEDGER_LINK} order by name`)
      .raw()
      .all() as [string, number, string][];
    db.close();
    t.equal(interrupted, false);
    t.deepEqual(kinds[kinds.length - 1].slice(0, 2), ['update', 0]);
    t.ok(
      kinds.some(([, n, why]) => n && why === 'repairReturnPostings'),
      `the patch that writes rows has its link: ${JSON.stringify(kinds)}`
    );
    t.deepEqual(
      findings.map((f) => 'row' in f && f.row),
      [odd]
    );
  } finally {
    await fyo.close();
  }
});

on('a check in steps, while Pacioli goes on', async (t, c) => {
  for (let i = 0; i < 20; i++) await c.inOne(() => c.post(`SINV-1${i}`));
  let n = 0;
  const acts: (() => Promise<unknown>)[] = [
    () => c.post(`SINV-${100 + n}`),
    () => c.dm.call('update', ALE, { name: String(n), reverted: true }),
    () => c.dm.call('delete', SLE, String(2 * n)),
    () =>
      c.dm
        .call(
          'rename',
          'Account',
          n % 8 < 4 ? 'Cash' : 'Till',
          n % 8 < 4 ? 'Till' : 'Cash'
        )
        .catch(() => null),
  ];
  const run = async (each: () => Promise<unknown>) => {
    const steps = checkLedger(c.dm.db!.connection!);
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value.findings.map(inWords);
      await each();
    }
  };
  const clean = await run(async () => {
    if (++n > 60) return;
    const act = acts[n % 3];
    await c.inOne(act);
  });
  t.ok(n > 20, `${n} steps`);
  t.deepEqual(clean, []);
  n = 0;
  const found = await run(async () => {
    if (++n === 5) c.outside(`update ${ALE} set debit = '3' where name = '2'`);
  });
  t.deepEqual(found, ['changed A2 SINV-1']);
});

on(
  'turned on after the temporary storage was used',
  async (t, c) => {
    const { connection } = c.dm.db!;
    connection!.pragma('temp_store = DEFAULT'); // as before any record
    connection!.exec('create temp table used (a)');
    await act(c, 'start', 'From now on');
    await c.inOne(() => c.post('SINV-3'));
    t.deepEqual(c.says(), []);
  },
  null
);

test('361: rows that another program changed, and Pacioli meanwhile', async (t) => {
  // At whichever step: what is found is what a check after it finds.
  const acts: Record<string, (c: Company) => Promise<unknown>> = {
    deletes: (c) => c.inOne(() => c.dm.call('delete', ALE, '1')),
    changes: (c) =>
      c.inOne(() => c.dm.call('update', ALE, { name: '2', reverted: true })),
    posts: (c) => c.inOne(() => c.post('SINV-3')),
    accepts: (c) => act(c, 'again', 'It was a test'),
  };
  for (const [what, run] of Object.entries(acts))
    for (let at = 0, all = 1; at < all; at++) {
      const c = await company();
      await act(c, 'again', 'So that the settings know it');
      c.outside(`update ${ALE} set debit = '3' where name in ('1', '2');
        delete from ${ALE} where name = '4'`);
      const { connection } = c.dm.db!;
      if (!at) for (const _ of checkLedger(connection!)) all++;
      const steps = checkLedger(connection!);
      let step = steps.next();
      for (let i = 0; i < at && !step.done; i++) step = steps.next();
      if (!step.done) await run(c);
      while (!step.done) step = steps.next();
      const { findings, now } = step.value;
      const after = c.check();
      const said = `it ${what} at step ${at}`;
      if (at < all - 1) {
        t.deepEqual(
          [findings.map(inWords).sort(), now],
          [after.findings.map(inWords).sort(), after.now],
          said
        );
        t.equal(findings.length, what === 'accepts' ? 0 : 3, said);
      }
      await c.dm.call('close');
    }
});

on('a check waits at any of its steps', async (t, c) => {
  let all = 0;
  for (const _ of checkLedger(c.dm.db!.connection!)) all++;
  for (let at = 0; at < all; at++) {
    const steps = checkLedger(c.dm.db!.connection!);
    for (let i = 0; i < at; i++) steps.next();
    await c.dm.callBespoke('savepoint', 'half');
    await c.dm.call('update', ALE, { name: '1', reverted: true });
    for (let i = 0; i < 20; i++)
      if (steps.next().done)
        t.fail(`it ended while half done, from step ${at}`);
    await c.dm.callBespoke('rollbackToSavepoint', 'half');
    let last = steps.next();
    while (!last.done) last = steps.next();
    t.deepEqual(last.value.findings, [], `step ${at}`);
  }
});

on('a check whose last step meets a posting', async (t, c) => {
  const { dm } = c;
  /** Goes on to the last step, and does `act` there. */
  const atTheEnd = async (act: () => Promise<unknown>) => {
    let all = 0;
    for (const _ of checkLedger(dm.db!.connection!)) all++;
    const steps = checkLedger(dm.db!.connection!);
    for (let i = 0; i < all; i++) steps.next();
    await act();
    return steps;
  };
  const end = (steps: ReturnType<typeof checkLedger>) => {
    const { done, value } = steps.next();
    return done ? value!.findings.map(inWords) : 'waits';
  };
  /** The new rows are one more piece to read. */
  const toTheEnd = (steps: ReturnType<typeof checkLedger>) => {
    for (;;) {
      const said = end(steps);
      if (said !== 'waits') return said;
    }
  };
  const before = await atTheEnd(() => c.inOne(() => c.post('SINV-3')));
  t.deepEqual(toTheEnd(before), [], 'a posting right before it');

  const half = await atTheEnd(async () => {
    await dm.callBespoke('savepoint', 'half');
    await c.post('SINV-4');
  });
  t.deepEqual([end(half), end(half)], ['waits', 'waits']);
  await dm.callBespoke('releaseSavepoint', 'half');
  t.deepEqual(toTheEnd(half), [], 'a posting half done');

  const undone = await atTheEnd(async () => {
    await dm.callBespoke('savepoint', 'half');
    await dm.call('update', ALE, { name: '1', reverted: true });
  });
  t.equal(end(undone), 'waits');
  await dm.callBespoke('rollbackToSavepoint', 'half');
  t.deepEqual(toTheEnd(undone), [], 'a cancel undone');
});

test('361: the harness sees what isn’t reported', async (t) => {
  const c = await company(null);
  const db = c.dm.db!;
  db.ledgerRecord = LedgerRecord.start(db.connection!, 'temp');
  await c.inOne(() => c.post('SINV-3'));
  t.deepEqual(compare(db), []);
  // One report of the six says nothing any more: a way that is forgotten.
  db.connection!.exec(
    `drop trigger temp.pacioli_l0u; create temp trigger pacioli_l0u after update on main.${ALE} begin select 1; end`
  );
  await c.dm.call('update', ALE, { name: '3', reverted: true });
  t.deepEqual(compare(db).map(inWords), ['changed A3 SINV-2']);
  await c.dm.call('close');
  t.equal(Object.keys(ledgerExceptions).length, 2, 'specs that may do it');
  for (const [file, { why, what }] of Object.entries(ledgerExceptions)) {
    t.ok(fs.existsSync(file) && fs.statSync(file).isFile(), file);
    t.ok(why.length > 10 && what.length, 'says why, and what');
  }
});

test('361: the harness looks after every company, without being asked', async (t) => {
  const file = path.join(dir, 'harness.books.db');
  const said: string[][] = [];
  for (const closed of [true, false]) {
    const c = await company(null);
    await c.dm.call('close');
    fs.copyFileSync(c.file, file);
    const dm = new DatabaseManager();
    await dm.connectToDatabase(file, 'us');
    t.equal(dm.db!.ledgerRecord?.where, 'temp', 'beside the file');
    const other = new BetterSQLite3(file);
    other.exec(`delete from ${ALE} where name = '1'`);
    other.close();
    if (closed) await dm.call('close');
    said.push(ledgerFindings('no such spec'));
    if (!closed) await dm.call('close');
  }
  for (const words of said) {
    t.equal(words.length, 1);
    t.ok(words[0]?.includes(`missing: ${ALE} 1 of SalesInvoice SINV-1`));
  }
});

/** Where a company file could be written to beside DatabaseCore. */
test('361: nobody else opens a company file to write to it', (t) => {
  const seen: string[] = [];
  const odd: string[] = [];
  const look = (folder: string) => {
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      const at = path.join(folder, e.name);
      if (e.isDirectory()) {
        if (!/node_modules|tests|dist|gallery/.test(e.name)) look(at);
      } else if (/\.(ts|js)$/.test(e.name)) {
        const code = fs.readFileSync(at, 'utf8');
        if (
          /new BetterSQLite3\(|BetterSQLite3\(|new Database\(|\bknex\(\{/.test(
            code
          )
        )
          seen.push(at);
        if (
          new RegExp(
            `(replace into|on conflict|insert or|attach database)[^;]*(${ALE}|${SLE})`,
            'i'
          ).test(code)
        )
          odd.push(at);
      }
    }
  };
  for (const folder of [
    'agent-tools',
    'backend',
    'fyo',
    'local-app',
    'models',
    'server',
    'setup',
    'utils',
  ])
    look(folder);
  t.deepEqual(odd, [], 'no statement that deletes a row without a report');
  t.deepEqual(
    seen.sort(),
    [
      'agent-tools/whatif/builder.ts', // reads the books; writes its copy
      'backend/database/backupRetention.ts', // reads
      'backend/database/cutUpdate.ts', // gives a table its name back
      'backend/database/ledgerEnd.ts', // reads
      'backend/database/manager.ts', // reads
      'backend/database/neededVersion.ts', // reads
      'local-app/backup.js', // reads
      'local-app/start.js', // in memory
      'local-app/whatifCheck.js', // a what-if copy
    ],
    'who else opens one: does it write ledger rows?'
  );
  t.end();
});

test('361: cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
