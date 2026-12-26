/**
 * A company file in which an update was cut off (backend/database/
 * cutUpdate.ts), on the server: taken back and noted for the owner, or not
 * opened, with a sentence that says why. Synthetic companies only (rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { setBackupAppRoot } from '../companyArchive';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-cut-update-0123456789';
const AGENT = 'main-agent-token-for-cut-update-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cut-server-'));
const main = path.join(dir, 'pacioli.books.db');
const acme = path.join(dir, 'companies', 'acme', 'pacioli.books.db');
const who = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};

let running: RunningServer | null = null;
async function start() {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: main,
    newCompany: { companyName: 'Synthetic Cut Co', country: 'Vietnam' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
async function call(method: string, p: string, body?: unknown, token = OWNER) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
function sql<T>(file: string, fn: (db: BetterSqlite3.Database) => T): T {
  const db = new BetterSqlite3(file, { fileMustExist: true });
  try {
    db.pragma('foreign_keys = off');
    return fn(db);
  } finally {
    db.close();
  }
}
const accounts = (file: string) =>
  sql(
    file,
    (db) => db.prepare('select count(*) from Account').pluck().get() as number
  );
/** The table as the update left it before it gave the new one its name. */
const cut = (file: string) =>
  sql(file, (db) => db.exec('alter table Account rename to __Account'));
/** And an older version opened the file again. */
const lose = (file: string) =>
  sql(file, (db) => {
    const made = db
      .prepare("select sql from sqlite_master where name = 'Account'")
      .pluck()
      .get() as string;
    db.exec('alter table Account rename to __Account');
    db.exec(made);
  });
const back = (file: string) =>
  sql(file, (db) =>
    db.exec('drop table Account; alter table __Account rename to Account')
  );
const actions = async () => (await call('GET', '/api/approvals/actions')).json;

test('cut update: a table is taken back, and the owner reads it', async (t) => {
  await start();
  const made = await call('POST', '/api/companies', {
    id: 'acme',
    companyName: 'Synthetic Acme Co',
    country: 'Vietnam',
  });
  t.equal(made.status, 200);
  await stop();
  const rows = accounts(main);
  cut(main);
  await start();
  const log = JSON.stringify(await actions());
  t.match(log, /"action":"tables_taken_back"/);
  t.match(log, /"approverKind":"system"/);
  t.match(log, new RegExp(`Account[^}]*${rows}`), 'which, and how many rows');
  await stop();
  t.equal(accounts(main), rows, 'every row is there');
  await start();
  t.equal(
    JSON.stringify(await actions()).split('"tables_taken_back"').length,
    2,
    'noted once'
  );
  await stop();
});

test('cut update: a company with lost rows isn’t opened', async (t) => {
  const rows = accounts(main);
  lose(main);
  const before = fs.readFileSync(main);
  await start();
  const refused = { code: 'update_cut_off', reason: 'update_cut_off' };
  for (const p of ['/health', '/api/health'])
    t.deepEqual((await call('GET', p)).json.mainRefused, refused, p);
  const list = (await call('GET', '/api/companies')).json;
  t.equal(list.broken[0].reason, 'update_cut_off');
  t.ok(
    list.broken[0].message.includes(
      `rows of Account are missing: the table has 0, and ${rows} are only in the leftover table __Account`
    ),
    list.broken[0].message
  );
  t.deepEqual(
    list.broken[0].cut,
    { table: 'Account', rows: 0, missing: rows, backup: null },
    'for the owner’s list'
  );
  t.deepEqual(
    list.companies.map((c: Any) => c.id),
    ['acme'],
    'the other company is open'
  );
  const agent = await call(
    'POST',
    '/api/agent-tools/get_company_context',
    {},
    AGENT
  );
  t.equal(agent.status, 409);
  t.equal(agent.json.details.code, 'UPDATE_CUT_OFF');
  await stop();
  t.ok(before.equals(fs.readFileSync(main)), 'nothing is changed in it');
  back(main);
});

test('cut update: the same in a further company, open or archived', async (t) => {
  setBackupAppRoot(path.resolve(__dirname, '../..'));
  const backups = path.join(path.dirname(acme), 'backups');
  fs.mkdirSync(backups, { recursive: true });
  fs.copyFileSync(acme, path.join(backups, 'kept.db'));
  const rows = accounts(acme);
  lose(acme);
  await start();
  const { broken } = (await call('GET', '/api/companies')).json;
  t.deepEqual(
    broken.map((b: Any) => [b.id, b.reason, b.cut.table, b.cut.backup]),
    [['acme', 'update_cut_off', 'Account', { file: 'kept.db', rows }]]
  );
  await stop();
  back(acme);
  await start();
  const archived = await call('POST', '/api/companies/acme/archive', {
    ...who,
    confirm: 'Synthetic Acme Co',
  });
  t.equal(archived.status, 200, JSON.stringify(archived.json).slice(0, 200));
  lose(acme);
  const before = fs.readFileSync(acme);
  const refused = await call('POST', '/api/companies/acme/unarchive', who);
  t.equal(refused.status, 409);
  t.match(JSON.stringify(refused.json), /update_cut_off.*__Account/);
  t.ok(before.equals(fs.readFileSync(acme)));
  back(acme);
  const again = await call('POST', '/api/companies/acme/unarchive', who);
  t.equal(again.status, 200);
  await stop();
});

test('cut update: server teardown', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
