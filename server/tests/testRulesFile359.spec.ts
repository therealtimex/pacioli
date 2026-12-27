/**
 * Issue 359, part 4, on real files: the copy of the approval rules beside
 * each company file (server/rulesMemory.ts), and a company file that needs a
 * later Pacioli (backend/database/neededVersion.ts).
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import { spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import {
  approvalRules,
  rulesToConfirm,
  saveApprovalRules,
} from '../../agent-tools/approvalRules';
import { runInCompany } from '../../agent-tools/companyContext';
import { inOneTurn } from '../../agent-tools/invoke';
import { companies } from '../companies';
import { setBackupAppRoot } from '../companyArchive';
import { confirmRules } from '../credentials';
import { RULES_FILE } from '../rulesMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-rules-file-0123456789';
const AGENT = 'main-agent-token-for-rules-file-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-rules-file-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const copyFile = path.join(dir, RULES_FILE);
const acmeDir = path.join(dir, 'companies', 'acme');
const acmeDb = path.join(acmeDir, 'pacioli.books.db');
const root = path.resolve(__dirname, '../..');

let running: RunningServer | null = null;
async function start(options: Any = {}) {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Rules Co', country: 'Vietnam' },
    ...options,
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
const act = { approverId: 'Sample Owner', approverKind: 'human' as const };
const reason = 'synthetic';

/** In a company's own context, as a request runs. */
const within = <T>(id: string, fn: (fyo: Any) => Promise<T>) => {
  const c = companies().find((x) => x.id === id)!;
  return runInCompany(c, () => inOneTurn(() => fn(c.fyo())));
};
const save = (id: string, above: string) =>
  within(id, (fyo) =>
    saveApprovalRules(fyo, {
      rules: [
        {
          kinds: [{ schemaName: 'SalesInvoice', action: 'submit' }],
          above,
          approvers: ['owner'],
        },
      ],
      ...{ ...act, reason, credential: 'owner' },
    })
  );
const state = (id = 'main') =>
  within(id, async (fyo) => {
    const s = await approvalRules(fyo);
    return s.state === 'inForce'
      ? `in force ${s.version}: ${s.rules[0].above}${
          s.confirmedHere ? '' : ', not confirmed here'
        }`
      : s.state === 'none'
      ? 'none'
      : `${s.why} ${String(s.lastRan?.version ?? null)}`;
  });
const keptAt = (file: string) =>
  JSON.parse(fs.readFileSync(file, 'utf8')).version as number;

const sha = (file: string) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
/** Everything in a company's folder, with its bytes; `but`: left out. */
const folder = (at: string, but: string[] = []) =>
  fs
    .readdirSync(at, { withFileTypes: true })
    .filter((e) => !but.includes(e.name))
    .map((e) =>
      e.isFile()
        ? `${e.name} ${sha(path.join(at, e.name))}`
        : `${e.name}/ ${fs.readdirSync(path.join(at, e.name)).join(' ')}`
    )
    .sort();
function sql(file: string, ...statements: string[]) {
  const db = new BetterSqlite3(file, { fileMustExist: true });
  try {
    for (const s of statements) db.exec(s);
  } finally {
    db.close();
  }
}
const NEEDS = "parent = 'SystemSettings' AND fieldname = 'minAppVersion'";
const needs = (file: string, version: string) =>
  sql(file, `UPDATE SingleValue SET value = '${version}' WHERE ${NEEDS}`);

test('359: each company keeps the rules it last ran with', async (t) => {
  await start();
  const made = await call('POST', '/api/companies', {
    id: 'acme',
    companyName: 'Synthetic Acme Co',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'a further company');
  t.equal(await state(), 'none');
  t.notOk(fs.existsSync(copyFile), 'no rules, nothing kept');
  await save('main', '100');
  await save('acme', '7');
  t.equal(fs.statSync(copyFile).mode & 0o777, 0o600, 'the owner’s only');
  t.notOk(fs.readFileSync(copyFile, 'utf8').includes(OWNER), 'no key in it');
  t.equal(await state('acme'), 'in force 1: 7');
  await stop();
  fs.copyFileSync(dbPath, path.join(dir, 'older.db'));
  await start();
  t.equal(await state(), 'in force 1: 100', 'after a restart');
  await save('main', '200');
  t.equal(keptAt(copyFile), 2);
  t.equal(keptAt(path.join(acmeDir, RULES_FILE)), 1, 'each its own');
  await stop();

  fs.copyFileSync(path.join(dir, 'older.db'), dbPath);
  await start();
  t.equal(await state(), 'older 2', 'an older file was put back');
  t.equal(await state('acme'), 'in force 1: 7', 'the other goes on');
  await within('main', async (fyo) => {
    const s = (await rulesToConfirm(fyo))!;
    const { version, hash } = s.offered.find((o) => o.from === 'copy')!;
    await confirmRules(fyo, {
      choice: { version, hash },
      seen: s.seen,
      ...{ ...act, reason, credential: 'owner' },
    });
  });
  await stop();
  await start();
  t.equal(await state(), 'in force 2: 200', 'the owner chose the later ones');
  await stop();

  fs.renameSync(copyFile, `${copyFile}.away`);
  await start();
  t.equal(await state(), 'in force 2: 200, not confirmed here');
  await stop();
  fs.renameSync(`${copyFile}.away`, copyFile);
});

test('359: another company is made where one was', async (t) => {
  const own = path.join(dir, 'own.db');
  for (const how of ['env', 'page']) {
    fs.renameSync(dbPath, own);
    await start({ companySetup: how });
    if (how === 'page') {
      const made = await call('POST', '/api/setup/company', {
        companyName: 'Synthetic New Co',
        country: 'Vietnam',
      });
      t.equal(made.status, 200);
    }
    t.equal(await state(), 'none', `${how}: not held to the other’s rules`);
    await stop();
    const aside = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('approval-rules.before-'));
    t.equal(aside.length, 1, 'which are moved aside, not deleted');
    fs.unlinkSync(dbPath);
    fs.renameSync(own, dbPath);
    fs.renameSync(path.join(dir, aside[0]), copyFile);
  }
  await start();
  t.equal(await state(), 'in force 2: 200');
  await stop();
});

test('359: a file that needs a later Pacioli', async (t) => {
  // With a patch that hasn't run, which an open would run, after a backup.
  const file = path.join(dir, 'with-a-patch.db');
  fs.copyFileSync(dbPath, file);
  const PATCH = 'vatReturnRules299';
  sql(dbPath, `DELETE FROM PatchRun WHERE name = '${PATCH}'`);
  const patched = () => {
    const db = new BetterSqlite3(dbPath, { readonly: true });
    try {
      return db.prepare('SELECT 1 FROM PatchRun WHERE name = ?').all(PATCH)
        .length;
    } finally {
      db.close();
    }
  };
  const beside = ['agent-refusals.json', 'companies', 'installation.json'];
  for (const version of ['99.0.0', '0.99.0', 'later']) {
    needs(dbPath, version);
    const before = folder(dir, beside);
    await start();
    t.deepEqual(folder(dir, beside), before, `${version}: nothing written`);
    // Issue 387 (v0.4.59): with the version the file asks for.
    const refused = {
      code: 'newer_file',
      reason: 'newer_file',
      needs: version,
    };
    for (const p of ['/health', '/api/health'])
      t.deepEqual((await call('GET', p)).json.mainRefused, refused, p);
    const list = await call('GET', '/api/companies');
    const { message, reason: why, needs: listed } = list.json.broken[0];
    t.equal(why, 'newer_file');
    t.equal(listed, version, 'the list names the version it asks for');
    t.ok(
      message.startsWith(
        `This company file needs Pacioli ${version} or later, and this is `
      ),
      'the owner reads which'
    );
    t.deepEqual(
      list.json.companies.map((c: Any) => c.id),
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
    t.equal(agent.json.details.code, 'FILE_NEEDS_NEWER_PACIOLI');
    await stop();
    t.deepEqual(folder(dir, beside), before, 'nor at the end');
  }
  t.equal(patched(), 0);
  needs(dbPath, '0.0.1');
  await start();
  t.equal(await state(), 'in force 2: 200', 'one that this can open');
  await stop();
  t.equal(patched(), 1, 'and then the patch runs');
  fs.renameSync(file, dbPath);
});

test('359: the same in a further company, open or archived', async (t) => {
  setBackupAppRoot(root);
  needs(acmeDb, '99.0.0');
  const before = sha(acmeDb);
  await start();
  const { broken } = (await call('GET', '/api/companies')).json;
  t.deepEqual(
    broken.map((b: Any) => [b.id, b.reason, b.needs]),
    [['acme', 'newer_file', '99.0.0']],
    'issue 387 (v0.4.59): with the version it asks for'
  );
  t.equal(await state(), 'in force 2: 200', 'main goes on');
  await stop();
  t.equal(sha(acmeDb), before);

  needs(acmeDb, '0.0.1');
  await start();
  const who = { ...act, reason };
  const archived = await call('POST', '/api/companies/acme/archive', {
    ...who,
    confirm: 'Synthetic Acme Co',
  });
  t.equal(archived.status, 200, JSON.stringify(archived.json).slice(0, 200));
  needs(acmeDb, '99.0.0');
  const files = folder(acmeDir);
  const back = await call('POST', '/api/companies/acme/unarchive', who);
  t.equal(back.status, 409);
  t.match(JSON.stringify(back.json), /newer_file.*needs Pacioli 99\.0\.0/);
  t.deepEqual(folder(acmeDir), files, 'no backup, nothing changed');
  needs(acmeDb, '0.0.1');
  const again = await call('POST', '/api/companies/acme/unarchive', who);
  t.equal(again.status, 200);
  t.equal(await state('acme'), 'in force 1: 7', 'with the rules it had');
  await stop();
});

/**
 * How long the start may take, in ms: it prints nothing until it has
 * translated the sources, and on a busy Mac that took more than 90 s.
 */
const LONGEST_START = 300_000;

test('359: the server started as it is installed stays', async (t) => {
  const own = path.join(dir, 'own.db');
  fs.copyFileSync(dbPath, own);
  needs(dbPath, '99.0.0');
  const child = spawn(process.execPath, ['server/start.js'], {
    cwd: root,
    env: {
      ...process.env,
      PACIOLI_DB: dbPath,
      PACIOLI_PORT: '0',
      PACIOLI_APPROVER_TOKEN: OWNER,
      PACIOLI_AGENT_TOOL_TOKEN: AGENT,
    },
  });
  let out = '';
  const from = Date.now();
  const url = await new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), LONGEST_START);
    const done = (v: string | null) => {
      clearTimeout(timer);
      resolve(v);
    };
    const read = (d: Buffer) => {
      out += d.toString();
      const at = /listening on (http:\S+)/.exec(out);
      if (at) done(at[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => done(null));
  });
  const isOver = () => child.exitCode !== null || child.signalCode !== null;
  // Little time on the processor: it hangs. Much: it is slow.
  const worked = isOver()
    ? `ended: ${String(child.exitCode ?? child.signalCode)}`
    : `processor time ${spawnSync('ps', [
        '-o',
        'time=',
        '-p',
        String(child.pid),
      ])
        .stdout?.toString()
        .trim()}`;
  const took = `after ${Date.now() - from} ms, ${worked}`;
  t.ok(url, `it listens (${took}; printed: ${out.slice(-300)})`);
  t.match(out, /main company not opened: This company file needs Pacioli/);
  if (url) {
    const res = await fetch(`${url}/api/health`);
    t.equal(((await res.json()) as Any).mainRefused.code, 'newer_file');
  }
  if (!isOver()) {
    const ended = new Promise((resolve) => child.on('exit', resolve));
    child.kill(url ? 'SIGTERM' : 'SIGKILL');
    await ended;
  }
  fs.renameSync(own, dbPath);
});

test('359: teardown', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
