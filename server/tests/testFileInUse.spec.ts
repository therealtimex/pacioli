/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Another program reads the company file as a database while Pacioli saves.
 * SQLite then refuses the commit. The act says so and nothing of it is kept;
 * and what is said to be done after it is in the file, for others at once and
 * after closing. Before, the connection stayed inside the refused transaction,
 * and everything after it was lost at the end. Synthetic.
 */
import { rehearse } from 'agent-tools/postingTrial';
import { runInCompany } from 'agent-tools/companyContext';
import { AgentToolError } from 'agent-tools/errors';
import { serialized } from 'agent-tools/invoke';
import { AgentCallStore } from 'agent-tools/store';
import BetterSQLite3 from 'better-sqlite3';
import DatabaseCore from 'backend/database/core';
import invoiceNowStored from 'backend/patches/invoiceNowStored';
import { runPatches } from 'backend/database/runPatch';
import fs from 'fs';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { companies } from '../companies';

type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-in-use-'));
const file = path.join(dir, 'pacioli.books.db');
const OWNER = 'owner-token-for-a-file-in-use-0123456789';
const AGENT = 'agent-token-for-a-file-in-use-0123456789';
const saved = {
  PACIOLI_APPROVER_TOKEN: process.env.PACIOLI_APPROVER_TOKEN,
  PACIOLI_AGENT_TOOL_TOKEN: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer | null = null;

/** The server's own connection: it waits 60 ms here, not 5 s. */
let core: DatabaseCore;
const connect = DatabaseCore.prototype.connect;
DatabaseCore.prototype.connect = async function (this: DatabaseCore) {
  await connect.call(this);
  await this.knex!.raw('PRAGMA busy_timeout = 60');
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  core = this;
};
const start = async () => {
  running = await startServer({
    port: 0,
    dbPath: file,
    newCompany: { companyName: 'Quán Trà', country: 'Vietnam' },
  });
};
const stop = async () => {
  await running?.close();
  running = null;
};
const fyo = () =>
  companies()
    .find((c) => c.id === 'main')!
    .fyo()!;

/** While another program is in the middle of reading the file. */
async function whileRead<T>(fn: () => Promise<T>): Promise<T> {
  const other = new BetterSQLite3(file, { readonly: true });
  other.exec('BEGIN');
  other.prepare('SELECT count(*) FROM Party').get();
  try {
    return await fn();
  } finally {
    other.exec('COMMIT');
    other.close();
  }
}
/** While another program lets nobody read the file either. */
async function whileHeld<T>(fn: () => Promise<T>): Promise<T> {
  const other = new BetterSQLite3(file);
  other.exec('BEGIN EXCLUSIVE');
  try {
    return await fn();
  } finally {
    other.exec('COMMIT');
    other.close();
  }
}
/** The other program begins to read only once a transaction has begun. */
async function whileCommitted<T>(fn: () => Promise<T>): Promise<T> {
  const first = core.transaction!;
  const { savepoint } = first;
  let read = () => undefined as void;
  first.savepoint = async (name) => {
    first.savepoint = savepoint;
    await first.savepoint(name);
    const other = new BetterSQLite3(file, { readonly: true });
    other.exec('BEGIN');
    other.prepare('SELECT count(*) FROM Party').get();
    read = () => void other.close();
  };
  try {
    return await fn();
  } finally {
    first.savepoint = savepoint;
    read();
  }
}
/** What any other program finds in the file. */
function inFile(sql: string): unknown {
  const other = new BetterSQLite3(file, { readonly: true, timeout: 100 });
  try {
    return other.prepare(sql).pluck().all();
  } catch (error) {
    return (error as Error).message;
  } finally {
    other.close();
  }
}
const parties = () =>
  inFile("SELECT name FROM Party WHERE name LIKE 'P%' ORDER BY name");
const addParty = (name: string) =>
  fyo().doc.getNewDoc('Party', { name, role: 'Customer' }).sync();
const party = (name: string) =>
  withDbTransaction(fyo(), () => addParty(name) as Promise<unknown>);
const said = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'done',
    (e: Error) => `${e.constructor.name}: ${e.message}`
  );
const outside = (t: Test, what: string) =>
  t.equal(core.connection!.inTransaction, false, `${what}: out of it`);

let seq = 0;
async function call(p: string, token: string, body: Any) {
  const res = await fetch(`${running!.url}${p}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const tool = (name: string, input: Any) =>
  call(`/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `in-use-${++seq}-abcdefgh`,
    agentId: 'shop-agent',
    reason: 'a test',
    ...input,
  });

test('in use: an act of its own', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  await start();
  await party('P1');
  const no = await whileRead(() => said(() => party('P2')));
  t.match(no, /^NotSavedError: Another program is using .* look whether/);
  outside(t, 'refused');
  t.notOk(await fyo().db.exists('Party', 'P2'), 'nor is it in the books');
  t.equal(await said(() => party('P3')), 'done');
  await addParty('P4');
  t.deepEqual(
    parties(),
    ['P1', 'P3', 'P4'],
    'what is said to be done is there'
  );
  await stop();
  t.deepEqual(parties(), ['P1', 'P3', 'P4'], 'after closing too');
});

test('in use: an inner part fails and is caught', async (t) => {
  await start();
  const act = (names: string[]) => () =>
    withDbTransaction(fyo(), async () => {
      await addParty(names[0]);
      await said(() =>
        withDbTransaction(fyo(), async () => {
          await addParty(names[1]);
          throw new Error('not this one');
        })
      );
      outsideNot(t);
      await addParty(names[2]);
    });
  t.match(
    await whileRead(() => said(act(['PA1', 'PA2', 'PA3']))),
    /^NotSavedError/
  );
  outside(t, 'refused');
  t.equal(await said(act(['PB1', 'PB2', 'PB3'])), 'done');
  await stop();
  t.deepEqual(parties(), ['P1', 'P3', 'P4', 'PB1', 'PB3']);
});
function outsideNot(t: Test) {
  t.equal(core.connection!.inTransaction, true, 'the outer one goes on');
}

test('in use: the database ends the transaction, or an undo fails', async (t) => {
  await start();
  const { connection } = core;
  const { savepoint } = core.transaction!;
  for (const what of ['a full disk', 'an undo that fails']) {
    const opened: string[] = [];
    core.transaction!.savepoint = (name) => {
      opened.push(name);
      return savepoint.call(core.transaction, name);
    };
    const out = await said(() =>
      withDbTransaction(fyo(), async () => {
        await addParty('PC1');
        await said(() =>
          withDbTransaction(fyo(), async () => {
            await addParty('PC2');
            // SQLite undoes it all; or only the inner savepoint is gone.
            connection!.exec(
              what === 'a full disk'
                ? 'ROLLBACK'
                : `ROLLBACK TO SAVEPOINT ${opened[0]}`
            );
            await core.knex!.raw('SELECT * FROM NoSuchTable');
          })
        );
        await said(() => addParty('PC3'));
        await said(() => party('PC4'));
      })
    );
    core.transaction!.savepoint = savepoint;
    t.match(
      out,
      /^NotSavedError: .*(Nothing of this|look whether)/,
      `${what}: refused`
    );
    outside(t, what);
    t.equal(await said(() => party(`PD ${what}`)), 'done');
  }
  // Found only at the next savepoint, or at the end; and a new connection.
  for (const [what, ends] of [
    ['found late', () => connection!.exec('ROLLBACK')],
    [
      'a new connection',
      () => {
        connection!.exec('ROLLBACK');
        core.transaction!.connected();
        // Whoever goes on writing writes nothing that stays.
        core.connection!.exec("UPDATE Party SET role = 'Both'");
      },
    ],
  ] as [string, () => void][])
    for (const names of [['PC5', 'PC6'], ['PC7']]) {
      const out = await said(() =>
        withDbTransaction(fyo(), async () => {
          await addParty(names[0]);
          ends();
          if (names[1]) await said(() => party(names[1]));
        })
      );
      t.match(
        out,
        /^NotSavedError: .*(Nothing of this|look whether)/,
        `${what}: refused`
      );
      outside(t, what);
    }
  // SQLite refuses the savepoint itself, the first or an inner one.
  t.match(await said(() => fyo().db.savepoint('select')), /syntax error/);
  outside(t, 'no savepoint');
  await withDbTransaction(fyo(), async () => {
    await addParty('PD outer');
    await said(() => fyo().db.savepoint('select'));
  });
  // The act's own error is told, not its undo's.
  const { rollbackToSavepoint } = fyo().db;
  fyo().db.rollbackToSavepoint = async function (this: Any, name: string) {
    await rollbackToSavepoint.call(this, name);
    throw new Error('of the undo');
  };
  const own = () => Promise.reject(new Error('of the act'));
  t.equal(await said(() => withDbTransaction(fyo(), own)), 'Error: of the act');
  delete (fyo().db as Any).rollbackToSavepoint;
  // One that was left open by whatever way.
  connection!.exec('BEGIN');
  await addParty('PE1');
  t.match(await said(() => party('PE2')), /^NotSavedError.*had to undo/);
  t.equal(await said(() => party('PE3')), 'done');
  await stop();
  t.deepEqual(parties(), [
    'P1',
    'P3',
    'P4',
    'PB1',
    'PB3',
    'PD a full disk',
    'PD an undo that fails',
    'PD outer',
    'PE3',
  ]);
  t.deepEqual(inFile("SELECT name FROM Party WHERE role = 'Both'"), []);
});

test('in use: two acts that start at once', async (t) => {
  await start();
  const wrong: string[] = [];
  for (let i = 0; i < 60; i++) {
    const names = [`PT${i}a`, `PT${i}b`];
    const second = async () => {
      for (let n = 0; n < i % 6; n++) await Promise.resolve();
      return party(names[1]);
    };
    const out = await Promise.all([said(() => party(names[0])), said(second)]);
    outside(t, `both, ${i}`);
    for (const [n, name] of names.entries()) {
      const there = (inFile('SELECT name FROM Party') as string[]).includes(
        name
      );
      if (there !== (out[n] === 'done')) wrong.push(`${name}: ${out[n]}`);
    }
  }
  t.deepEqual(wrong, [], 'what is said is so');
  await stop();
});

test('in use: a patch at the opening', async (t) => {
  await start();
  await core.knex!.raw(
    "INSERT INTO UOM (name, created, modified, createdBy, modifiedBy) SELECT 'Unit', '2026-01-01', '2026-01-01', 'x', 'x' WHERE NOT EXISTS (SELECT 1 FROM UOM WHERE name = 'Unit')"
  );
  await core.knex!.raw("UPDATE UOM SET uneceCode = NULL WHERE name = 'Unit'");
  const no = await whileRead(() =>
    said(() => invoiceNowStored.execute({ db: core } as never))
  );
  t.match(no, /^SqliteError: COMMIT/, 'its commit is refused');
  outside(t, 'the patch');
  const run = (execute: () => Promise<void>) =>
    runPatches(
      [{ name: 'left-open', version: '9.9.9', patch: { execute } } as never],
      { db: core } as never,
      '9.9.9'
    );
  await run(async () => {
    core.connection!.exec('BEGIN');
    await core.knex!.raw("UPDATE UOM SET uneceCode = 'XX' WHERE name = 'Unit'");
  });
  outside(t, 'one that leaves it open');
  await runPatches(
    [
      {
        name: 'left-open-and-failed',
        version: '9.9.9',
        patch: {
          execute: () => {
            core.connection!.exec('BEGIN');
            return Promise.reject(new Error('sample'));
          },
        },
      } as never,
    ],
    { db: core } as never,
    '9.9.9'
  );
  outside(t, 'one that fails and leaves it open');
  await stop();
  t.deepEqual(
    inFile("SELECT failed FROM PatchRun WHERE name = 'left-open'"),
    [1],
    'it is noted as failed, in the file'
  );
  t.deepEqual(
    inFile("SELECT uneceCode FROM UOM WHERE name = 'Unit'"),
    [null],
    'and nothing of it is kept'
  );
});

const inUse = (t: Test, what: string, out: { status: number; json: Any }) => {
  const words = JSON.stringify(out.json);
  t.ok(out.status >= 500, `${what}: ${out.status}`);
  t.ok(words.includes('Another program is using the company file'), words);
  t.ok(words.includes('look whether the entry is there already'), words);
  t.ok(words.includes('"file_busy"'), 'a page knows it by its code');
  outside(t, what);
};

const LEDGER = 'SELECT count(*) FROM AccountingLedgerEntry';
test('in use: through the server, a journal entry and the till', async (t) => {
  await start();
  const acc = async (accountNumber: string) =>
    (
      (await fyo().db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      })) as Any[]
    )[0].name as string;
  const draft = async () => {
    const { json } = await tool('create_draft_journal_entry', {
      date: '2026-03-02',
      entryType: 'Journal Entry',
      lines: [
        { account: await acc('632'), debit: '10' },
        { account: await acc('1111'), credit: '10' },
      ],
    });
    const { name } = json.result;
    const asked = await tool('request_approval', {
      schemaName: 'JournalEntry',
      name,
    });
    return { name, id: asked.json.result.approval.id as string };
  };
  const one = await draft();
  const approve = (id: string) =>
    call(`/api/approvals/${id}/decide`, OWNER, {
      decision: 'approve',
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'checked',
    });
  inUse(t, 'approve', await whileRead(() => approve(one.id)));
  const post = () =>
    tool('submit_document', { schemaName: 'JournalEntry', name: one.name });
  const dismissed = await whileRead(() =>
    call('/api/agent-access/dismiss', OWNER, {
      scope: 'company',
      approverId: 'Sample Owner',
      reason: 'seen',
    })
  );
  inUse(t, 'one plain write', dismissed);
  t.deepEqual(
    [dismissed.status, dismissed.json.error.code],
    [503, 'file_busy']
  );
  t.equal((await approve(one.id)).status, 200, 'then it is approved');
  const [before] = inFile(LEDGER) as number[];
  inUse(t, 'post', await whileRead(post));
  inUse(t, 'post, at its commit', await whileCommitted(post));
  t.deepEqual(inFile(LEDGER), [before], 'nothing is posted');
  const posted = await post();
  t.equal(posted.status, 200, JSON.stringify(posted.json).slice(0, 300));
  t.deepEqual(inFile(LEDGER), [before + 2], 'then it is, for others too');

  const trial = (name: string) =>
    rehearse(fyo(), { schemaName: 'JournalEntry', name });
  t.equal(await trial((await draft()).name), null);
  outside(t, 'a rehearsal');
  const last = (await draft()).name;
  await whileRead(() => trial(last));
  outside(t, 'a rehearsal while the file is read');
  t.deepEqual(inFile(LEDGER), [before + 2], 'and it keeps nothing');

  for (const [name, input] of [
    ['create_party', { name: 'Khách', role: 'Customer' }],
    [
      'create_item',
      {
        name: 'Trà',
        for: 'Sales',
        itemType: 'Service',
        rate: '50000',
        incomeAccount: await acc('5111'),
        expenseAccount: await acc('632'),
        tax: null,
      },
    ],
  ] as [string, Any][])
    t.equal((await tool(name, input)).status, 200, name);
  await fyo().doc.getNewDoc('Location', { name: 'Kho' }).sync();
  await fyo()
    .doc.getNewDoc('POSProfile', { name: 'Quầy 1', inventory: 'Kho' })
    .sync();
  const opened = await call('/api/till/sessions', OWNER, {
    idempotencyKey: 'in-use-session-abcdefgh',
    till: 'Quầy 1',
    openedBy: 'Mai',
    openingCount: [],
  });
  const session = opened.json.session.name as string;
  const sale = (n: number) => ({
    idempotencyKey: `in-use-sale-${n}-abcdefgh`,
    customer: 'Khách',
    draftedBy: 'Mai',
    lines: [{ item: 'Trà', quantity: 1 }],
    payments: [{ method: 'Cash', amount: '50000' }],
    expectedGrandTotal: '50000',
  });
  const sell = (n: number) =>
    call(`/api/till/sessions/${session}/sales`, OWNER, sale(n));
  inUse(t, 'a sale', await whileRead(() => sell(1)));
  inUse(t, 'a sale, at its commit', await whileCommitted(() => sell(1)));
  // The same key: neither is its call still running, nor is it there twice.
  const again = await sell(1);
  t.equal(again.status, 200, JSON.stringify(again.json).slice(0, 300));
  const next = await sell(2);
  t.equal(next.status, 200);
  const sold = () => inFile('SELECT name FROM SalesInvoice ORDER BY name');
  const names = [again.json.sale.invoice, next.json.sale.invoice];
  // The sale is made, and only the record of its call is refused; the other
  // program ends before Pacioli hears of it, or goes on.
  const { complete } = AgentCallStore.prototype;
  for (const [n, goesOn] of [
    [3, false],
    [4, true],
  ] as [number, boolean][]) {
    const other = new BetterSQLite3(file, { readonly: true });
    AgentCallStore.prototype.complete = async function (...args) {
      other.exec('BEGIN');
      other.prepare('SELECT count(*) FROM Party').get();
      try {
        await complete.apply(this, args);
      } finally {
        if (!goesOn) other.close();
      }
    };
    const out = await sell(n);
    AgentCallStore.prototype.complete = complete;
    other.close();
    t.match(JSON.stringify(out.json), /look whether the entry is there/);
    const same = await sell(n);
    t.deepEqual([same.status, same.json.replayed], [200, true], 'told now');
    names.push(same.json.sale.invoice);
  }
  names.sort();
  t.deepEqual(sold(), names, 'each sale is in the file once');
  await stop();
  t.deepEqual(sold(), names, 'after closing too');
});

test('in use: the number of a draft entry, and a setting', async (t) => {
  await start();
  const [cost, cash] = ['632', '1111'].map(
    (n) =>
      (
        inFile(`SELECT name FROM Account WHERE accountNumber = '${n}'`) as Any
      )[0]
  );
  const draft = (key: string) =>
    call('/api/agent-tools/create_draft_journal_entry', AGENT, {
      idempotencyKey: key,
      agentId: 'shop-agent',
      reason: 'sample',
      entryType: 'Journal Entry',
      date: '2026-03-02',
      lines: [
        { account: cost, debit: '10' },
        { account: cash, credit: '10' },
      ],
    });
  const entries = () =>
    (inFile('SELECT name FROM JournalEntry ORDER BY name') as string[]).map(
      (name) => Number(/\d+$/.exec(name)![0])
    );
  const before = entries();
  // The other program begins once the call is recorded.
  const { update } = DatabaseCore.prototype;
  DatabaseCore.prototype.update = async function (schemaName, values) {
    if (schemaName !== 'NumberSeries')
      return await update.call(this, schemaName, values);
    DatabaseCore.prototype.update = update;
    await whileRead(() => update.call(this, schemaName, values));
  };
  const no = await draft('in-use-number-1-abcdefgh');
  t.equal(DatabaseCore.prototype.update, update, 'it was held there');
  inUse(t, 'a draft, at its number', no);
  for (const key of [1, 2, 3]) {
    const out = await draft(`in-use-number-${key}-abcdefgh`);
    t.equal(out.status, 200, JSON.stringify(out.json).slice(0, 300));
  }
  const last = before[before.length - 1];
  t.deepEqual(
    entries(),
    [...before, last + 1, last + 2, last + 3],
    'each is made once, and no number is skipped'
  );
  // The same document in hand can be saved again.
  const held = await fyo().doc.getDoc('Party', 'P1');
  const mail = (value: string) => said(() => held.setAndSync('email', value));
  t.notEqual(await whileRead(() => mail('no@sample.test')), 'done');
  t.equal(await mail('yes@sample.test'), 'done');
  // A setting: the one instance goes on with what is stored.
  const settings = fyo().singles.AccountingSettings!;
  const { fullname } = settings;
  const set = (value: string) =>
    said(() => settings.setAndSync('fullname', value));
  t.notEqual(await whileRead(() => set('Not Saved')), 'done');
  t.equal(settings.fullname, fullname);
  t.equal(await set('Saved'), 'done');
  t.equal(fyo().singles.AccountingSettings, settings);
  t.deepEqual(
    inFile("SELECT value FROM SingleValue WHERE fieldname = 'fullname'"),
    ['Saved']
  );

  // Nobody may read the file either, so what is stored can't be read again.
  t.notEqual(await whileHeld(() => set('Not Saved')), 'done');
  t.equal(
    await said(() => settings.setAndSync('email', 'owner@sample.test')),
    'done'
  );
  t.deepEqual(
    inFile(
      "SELECT value FROM SingleValue WHERE parent = 'AccountingSettings' AND fieldname IN ('fullname', 'email') ORDER BY value"
    ),
    ['Saved', 'owner@sample.test'],
    'another change is saved, and doesn’t write it'
  );
  t.notEqual(await whileHeld(() => set('Not Saved')), 'done');
  const read = await fyo().doc.getDoc('AccountingSettings');
  t.deepEqual([read, read.fullname], [settings, 'Saved'], 'nor is it read');
  const undone = await said(() =>
    withDbTransaction(fyo(), async () => {
      await set('Undone');
      throw new Error('undone');
    })
  );
  t.deepEqual([undone, settings.fullname], ['Error: undone', 'Saved']);
  // Most code reads the settings directly: each act begins with what is stored.
  const readInAnAct = () =>
    runInCompany(companies()[0], () =>
      serialized(() => Promise.resolve(fyo().singles.AccountingSettings!))
    );
  t.notEqual(await whileHeld(() => set('Not Saved')), 'done');
  t.equal(settings.fullname, 'Not Saved', 'nobody could read the file');
  t.equal((await readInAnAct()).fullname, 'Saved');
  // Refused while a field is set: what the change looks up can't be read.
  (settings as Any).change = () =>
    fyo().db.getAll('Party', { fields: ['name'] });
  t.notEqual(
    await whileHeld(() => said(() => settings.set('email', 'no@sample.test'))),
    'done'
  );
  delete (settings as Any).change; // its class has its own
  t.equal((await readInAnAct()).email, 'owner@sample.test', 'not even set');
  // An act that is undone, and then nobody can read the file.
  const { rollbackTo } = core.transaction!;
  const other = new BetterSQLite3(file);
  core.transaction!.rollbackTo = async (name) => {
    await rollbackTo.call(core.transaction, name);
    other.exec('BEGIN EXCLUSIVE');
  };
  const left = await said(() =>
    withDbTransaction(fyo(), async () => {
      await set('Undone');
      throw new Error('undone');
    })
  );
  core.transaction!.rollbackTo = rollbackTo;
  t.deepEqual([left, settings.fullname], ['Error: undone', 'Undone']);
  other.exec('COMMIT');
  other.close();
  t.equal((await readInAnAct()).fullname, 'Saved');
  // One marked as unread is read before it is saved, and writes nothing of it.
  t.notEqual(await whileHeld(() => set('Not Saved')), 'done');
  await said(() => settings.sync());
  t.deepEqual(
    inFile("SELECT value FROM SingleValue WHERE fieldname = 'fullname'"),
    ['Saved']
  );
  t.notEqual(await whileHeld(() => mail('no@sample.test')), 'done');
  const stored = async () => (await fyo().doc.getDoc('Party', 'P1')).email;
  t.equal(await stored(), 'yes@sample.test');

  // Refused for another reason: the name is there already.
  const twice = fyo().doc.getNewDoc('Party', {
    name: 'P1',
    role: 'Customer',
    email: 'second@sample.test',
  });
  t.match(await said(() => twice.sync()), /^DuplicateEntryError/);
  t.equal(await stored(), 'yes@sample.test', 'the first one is read');
  await stop();
});

test('in use: a call undone with the act it was made in', async (t) => {
  await start();
  const store = new AgentCallStore(fyo());
  const begin = () =>
    store.begin({
      key: 'in-use-undone-abcdefgh',
      tool: 'sample',
      agentId: 'shop-agent',
      reason: 'sample',
      requestHash: 'same',
      request: {},
    });
  const undone = await said(() =>
    withDbTransaction(fyo(), async () => {
      await begin();
      (store as Any).update = () => Promise.reject(new Error('not told'));
      await store.complete('in-use-undone-abcdefgh', { made: 1 });
    })
  );
  delete (store as Any).update;
  t.equal(undone, 'Error: not told');
  t.equal((await begin()).kind, 'run', 'it runs');
  await store.complete('in-use-undone-abcdefgh', { made: 2 });
  const again = (await begin()) as Any;
  t.deepEqual([again.kind, again.record?.response], ['replay', { made: 2 }]);
  await stop();
});

test('in use: a failure that couldn’t be told is told once', async (t) => {
  await start();
  const store = new AgentCallStore(fyo());
  const key = 'in-use-failed-abcdefgh';
  const begin = async () =>
    (await store.begin({
      key,
      tool: 'sample',
      agentId: 'shop-agent',
      reason: 'sample',
      requestHash: 'same',
      request: {},
    })) as Any;
  await begin();
  await whileRead(() =>
    said(() => store.fail(key, new AgentToolError('CONFLICT', 'sample')))
  );
  t.equal((await begin()).kind, 'run', 'it failed, so it runs again');
  await store.complete(key, { made: 1 });
  const third = await begin();
  t.deepEqual([third.kind, third.record?.response], ['replay', { made: 1 }]);
  await stop();
});

test('in use: cleanup', async (t) => {
  await stop();
  DatabaseCore.prototype.connect = connect;
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
