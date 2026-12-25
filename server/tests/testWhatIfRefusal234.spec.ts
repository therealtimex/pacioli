/**
 * Issue 234, round 1 (RFC research/advisory/10 I3, I5, §5; lead's OK
 * team/task/tz1/234/LEAD-OK-234-r1.md): on a real server over a scratch
 * data dir, a what-if copy never opens as books, and copies are never
 * companies.
 *
 * - create_whatif for main and for a further company: each copy in its own
 *   company's folder; the company list unchanged; one company never sees
 *   another's copies.
 * - A copy where a company file goes (the folder scan): listed broken
 *   (whatif_copy), never opened, its bytes as they were, no backup.
 * - Unarchive of a folder whose file is a copy: 409 whatif_copy, still
 *   archived, no backup.
 * - main "restored" from a copy (PACIOLI_DB at it): the server runs at the
 *   company list (RFC 10 §8 C7): main listed broken with its file, reason,
 *   evidence and way out, its routes 409, the other companies open; the
 *   file is never touched.
 * - Boot: copies unused for the TTL go, with an AuditRecord in their own
 *   company's books.
 *
 * Synthetic companies only (rule 9); the data dir is under the run's temp
 * folder, never ~/.pacioli.
 */
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { registryHooks } from '../../agent-tools/whatif/registry';
import { companies } from '../companies';
import { setBackupAppRoot } from '../companyArchive';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-whatif234-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-whatif-0123456789';
const MAIN_AGENT = 'main-agent-token-for-whatif-0123456789abcd';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let acme = { approverToken: '', agentToken: '' };
/** Issue 387 (v0.4.59): one of main's own people, a viewer. */
let mainViewer = '';
const copies: Record<string, string> = {};
let seq = 0;

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // not JSON
  }
  return { status: res.status, json };
}
const code = (r: { json: Record<string, unknown> }) =>
  ((r.json.error as { code?: string }) ?? {}).code ?? r.json.code;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const tool = async (name: string, token: string, input: unknown = {}) =>
  (await call('POST', `/api/agent-tools/${name}`, token, input)).json
    .result as Any;
const write = (name: string, token: string, input: Record<string, unknown>) =>
  tool(name, token, {
    idempotencyKey: `whatif-234-server-${++seq}`,
    agentId: 'whatif-234-agent',
    reason: 'what-if server test',
    ...input,
  });
const owner = () => ({
  approverId: 'owner-1',
  approverKind: 'human',
  reason: 'issue 234 test',
});
const sha = (file: string) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const ids = async () =>
  (
    ((await call('GET', '/api/companies', MAIN_TOKEN)).json.companies ??
      []) as { id: string }[]
  ).map((c) => c.id);
const start = () => startServer({ port: 0, dbPath, newCompany: {} });
function query(file: string, sql: string): Any[] {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

test('what-if (server): copies of main and of a further company, each in its own folder; never companies; never another company’s', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Main What-if Co', country: 'Vietnam' },
  });
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'acme',
    companyName: 'Công ty Giả Định',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'a further company made');
  acme = {
    approverToken: made.json.approverToken as string,
    agentToken: made.json.agentToken as string,
  };
  const viewer = await call('POST', '/api/approvals/credentials', MAIN_TOKEN, {
    kind: 'viewer',
    fullName: 'Board Member',
    approverId: 'owner',
    approverKind: 'human',
    reason: 'issue 387: one of main’s own people',
  });
  t.equal(viewer.status, 201, 'a viewer of main');
  mainViewer = viewer.json.token as string;
  const before = await ids();
  const m = await write('create_whatif', MAIN_AGENT, {
    name: 'Main plan',
    id: 'main-plan',
  });
  const a = await write('create_whatif', acme.agentToken, {
    name: 'Acme plan',
    id: 'acme-plan',
  });
  copies.main = path.join(dir, 'whatif', 'main-plan', 'whatif.db');
  copies.acme = path.join(
    dir,
    'companies',
    'acme',
    'whatif',
    'acme-plan',
    'whatif.db'
  );
  t.deepEqual(
    [
      m?.copy?.basedOn?.company,
      a?.copy?.basedOn?.company,
      fs.existsSync(copies.main),
      fs.existsSync(copies.acme),
    ],
    ['main', 'acme', true, true],
    '<dataDir>/whatif/ for main, companies/acme/whatif/ for acme'
  );
  t.deepEqual(
    [before, await ids()],
    [
      ['main', 'acme'],
      ['main', 'acme'],
    ],
    'the company list unchanged: a copy is never a company'
  );
  t.deepEqual(
    companies().map((c) => c.id),
    ['main', 'acme'],
    'the registry (what the e-invoice sweep and tokens read) holds no copy'
  );
  const mainList = await tool('list_whatif', MAIN_AGENT);
  const acmeList = await tool('list_whatif', acme.agentToken);
  t.deepEqual(
    [
      mainList.copies.map((c: Any) => c.id),
      acmeList.copies.map((c: Any) => c.id),
    ],
    [['main-plan'], ['acme-plan']],
    'each company lists its own copies only'
  );
  const cross = await call(
    'POST',
    '/api/agent-tools/delete_whatif',
    acme.agentToken,
    {
      idempotencyKey: 'whatif-234-server-cross',
      agentId: 'x',
      reason: 'x',
      copyId: 'main-plan',
    }
  );
  t.deepEqual(
    [cross.status, code(cross), fs.existsSync(copies.main)],
    [404, 'NOT_FOUND', true],
    "acme can't delete main's copy: NOT_FOUND, still there"
  );
  t.equal(
    query(
      path.join(dir, 'companies', 'acme', 'whatif', 'acme-plan', 'whatif.db'),
      "SELECT value FROM SingleValue WHERE parent = 'AccountingSettings' AND fieldname = 'companyName'"
    )[0].value,
    'What-if: Công ty Giả Định',
    "acme's copy is of acme's books"
  );
  t.end();
});

test('what-if (server): a copy where a company file goes is listed broken (whatif_copy), never opened, untouched, not backed up', async (t) => {
  await running.close();
  const x = path.join(dir, 'companies', 'x');
  fs.mkdirSync(x, { mode: 0o700 });
  fs.copyFileSync(copies.main, path.join(x, 'pacioli.books.db'));
  fs.writeFileSync(
    path.join(x, 'approver.token'),
    'x-approver-'.padEnd(48, 'a'),
    { mode: 0o600 }
  );
  fs.writeFileSync(path.join(x, 'agent.token'), 'x-agent-'.padEnd(48, 'b'), {
    mode: 0o600,
  });
  const bytes = sha(path.join(x, 'pacioli.books.db'));
  running = await start();
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    [
      (list.json.companies as { id: string }[]).map((c) => c.id),
      (list.json.broken as Any[]).map((b) => [b.id, b.reason]),
      /companies\/x\/pacioli\.books\.db is not a company's books .*copy "main-plan" of company "main".*restore one from backups\//.test(
        (list.json.broken as Any[])[0]?.message
      ),
    ],
    [['main', 'acme'], [['x', 'whatif_copy']], true],
    'x: broken, whatif_copy, with its file, the marker found and the way out; not open'
  );
  t.deepEqual(
    [sha(path.join(x, 'pacioli.books.db')) === bytes, fs.readdirSync(x).sort()],
    [true, ['agent.token', 'approver.token', 'pacioli.books.db']],
    'its bytes as they were (no migration ran); no backups/ made beside it'
  );
  const xToken = await call(
    'GET',
    '/api/session',
    'x-approver-'.padEnd(48, 'a')
  );
  t.equal(xToken.status, 401, 'its token opens nothing');
  t.end();
});

test('what-if (server): unarchive of a folder whose file is a copy: 409 whatif_copy, still archived, no backup; with its own file back, it opens', async (t) => {
  const archived = await call(
    'POST',
    '/api/companies/acme/archive',
    MAIN_TOKEN,
    owner()
  );
  t.equal(archived.status, 200, 'acme archived');
  const acmeDir = path.join(dir, 'companies', 'acme');
  const own = path.join(dir, 'acme-own.books.db');
  fs.renameSync(path.join(acmeDir, 'pacioli.books.db'), own);
  fs.copyFileSync(copies.acme, path.join(acmeDir, 'pacioli.books.db'));
  const build = path.join(dir, 'build-234');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(
    path.join(build, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test234sha', version: '0.0.234' })
  );
  setBackupAppRoot(build);
  const backupsBefore = fs.existsSync(path.join(acmeDir, 'backups'))
    ? fs.readdirSync(path.join(acmeDir, 'backups')).sort()
    : [];
  const refused = await call(
    'POST',
    '/api/companies/acme/unarchive',
    MAIN_TOKEN,
    owner()
  );
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    [
      refused.status,
      code(refused),
      (list.json.archived as { id: string }[]).map((c) => c.id),
      fs.existsSync(path.join(acmeDir, 'backups'))
        ? fs.readdirSync(path.join(acmeDir, 'backups')).sort()
        : [],
    ],
    [409, 'whatif_copy', ['acme'], backupsBefore],
    '409 whatif_copy; still archived; no backup taken'
  );
  fs.renameSync(own, path.join(acmeDir, 'pacioli.books.db'));
  const back = await call(
    'POST',
    '/api/companies/acme/unarchive',
    MAIN_TOKEN,
    owner()
  );
  t.equal(back.status, 200, 'its own file back: unarchived');
  t.end();
});

test('what-if (server): main restored from a copy (PACIOLI_DB at it): the server runs at the company list, main refused with its reason, evidence and way out; the other companies open; the file untouched', async (t) => {
  await running.close();
  const own = path.join(dir, 'main-own.books.db');
  fs.renameSync(dbPath, own);
  fs.copyFileSync(copies.main, dbPath);
  const bytes = sha(dbPath);
  const backups = () =>
    fs.existsSync(path.join(dir, 'backups'))
      ? fs.readdirSync(path.join(dir, 'backups')).sort()
      : [];
  const backupsBefore = backups();
  // Lead (RFC 10 §8 C7): a refused main never stops the app.
  running = await start();
  const health = await call('GET', '/health');
  const apiHealth = await call('GET', '/api/health');
  t.deepEqual(
    [
      health.status,
      health.json.mainRefused,
      apiHealth.status,
      apiHealth.json.mainRefused,
      JSON.stringify([health.json, apiHealth.json]).includes(dbPath),
    ],
    [
      200,
      { code: 'whatif_copy', reason: 'whatif_copy' },
      200,
      { code: 'whatif_copy', reason: 'whatif_copy' },
      false,
    ],
    'running: both health routes say main is refused (the reason only, no path without a token)'
  );
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  const mainBroken = (
    list.json.broken as { id: string; reason: string; message?: string }[]
  ).find((b) => b.id === 'main');
  t.deepEqual(
    [
      list.status,
      (list.json.companies as { id: string }[]).map((c) => c.id),
      mainBroken?.reason,
      mainBroken?.message?.includes(dbPath),
      /copy "main-plan" of company "main"/.test(mainBroken?.message ?? ''),
      /restore one from backups\//.test(mainBroken?.message ?? ''),
    ],
    [200, ['acme'], 'whatif_copy', true, true, true],
    'the owner’s company list: acme open; main listed broken with its file, the marker found and the way out'
  );
  const agent = await call(
    'POST',
    '/api/agent-tools/list_whatif',
    MAIN_AGENT,
    {}
  );
  const err = { code: agent.json.code, details: agent.json.details as Any };
  t.deepEqual(
    [
      agent.status,
      err.code,
      err.details?.code,
      err.details?.reason,
      err.details?.file,
      err.details?.evidence?.copyId,
      typeof err.details?.wayOut,
    ],
    [
      409,
      'CONFLICT',
      'WHATIF_FILE_NOT_BOOKS',
      'whatif_copy',
      dbPath,
      'main-plan',
      'string',
    ],
    'main’s agent: 409, the refusal with its file, reason, evidence and way out (never "not open yet")'
  );
  const view = await call('GET', '/api/view/company', MAIN_TOKEN);
  t.deepEqual(
    [
      view.status,
      view.json.code,
      (view.json.details as Any)?.code,
      /WHATIF_FILE_NOT_BOOKS/.test(String(view.json.error)),
    ],
    [409, 'CONFLICT', 'WHATIF_FILE_NOT_BOOKS', true],
    'main’s pages: 409, with the words'
  );
  const cashiers = await call('GET', '/api/till/cashiers', MAIN_TOKEN);
  t.deepEqual(
    [
      cashiers.status,
      code(cashiers),
      /WHATIF_FILE_NOT_BOOKS/.test(JSON.stringify(cashiers.json)),
    ],
    [409, 'whatif_copy', true],
    'main’s other routes (ctx.fyo): 409 whatif_copy, with the words'
  );
  // Issue 387: what the sign-in page asks, with main refused. The owner's
  // key and a further company's key sign in (the session); the owner's
  // check of the approvals then meets main's refusal, which the page takes
  // as a right key (the guard sends the owner to the company list).
  const ownerSession = await call('GET', '/api/session', MAIN_TOKEN);
  const ownerCheck = await call(
    'GET',
    '/api/approvals?status=pending&limit=1',
    MAIN_TOKEN
  );
  const acmeSession = await call('GET', '/api/session', acme.approverToken);
  // Issue 387 (v0.4.59): main's own people are in main's file, which isn't
  // open: their keys are "not known" until it opens (sign-in says why).
  const viewerSession = await call('GET', '/api/session', mainViewer);
  t.deepEqual(
    [viewerSession.status, (viewerSession.json.error as Any)?.code],
    [401, 'viewer_token_invalid'],
    'issue 387: a viewer of main: not known while main is refused'
  );
  t.deepEqual(
    [
      ownerSession.status,
      (ownerSession.json.person as Any)?.kind,
      ownerCheck.status,
      ownerCheck.json.code,
      acmeSession.status,
      acmeSession.json.role,
    ],
    [200, 'owner', 409, 'CONFLICT', 200, 'approver'],
    'issue 387: the owner’s key and acme’s sign in; the owner’s check of the approvals meets main’s refusal (409)'
  );
  t.deepEqual(
    (await tool('list_whatif', acme.agentToken)).copies.map((c: Any) => c.id),
    ['acme-plan'],
    'acme answers as before'
  );
  t.deepEqual(
    [sha(dbPath) === bytes, backups()],
    [true, backupsBefore],
    'the copy untouched (no migration), nothing backed up'
  );
  await running.close();
  fs.rmSync(dbPath);
  fs.renameSync(own, dbPath);
  running = await start();
  t.equal(
    (await call('GET', '/health')).json.mainRefused,
    undefined,
    'its own file back: main opens, nothing refused'
  );
  await running.close();
  t.end();
});

test('what-if (server): at boot, a copy unused for the TTL goes, recorded in its own company’s books', async (t) => {
  const [m] = query(copies.main, 'SELECT lastUsedAt FROM __pacioli_whatif');
  try {
    registryHooks.now = () =>
      new Date(Date.parse(m.lastUsedAt) + 31 * 24 * 60 * 60 * 1000);
    running = await start();
  } finally {
    delete registryHooks.now;
  }
  t.deepEqual(
    [
      fs.existsSync(path.dirname(copies.main)),
      fs.existsSync(path.dirname(copies.acme)),
    ],
    [false, false],
    "main's and acme's copies removed"
  );
  await running.close();
  const removed = (file: string) =>
    query(
      file,
      "SELECT targetName, source FROM AuditRecord WHERE kind = 'WhatIfRemoved'"
    );
  t.deepEqual(
    [
      removed(dbPath),
      removed(path.join(dir, 'companies', 'acme', 'pacioli.books.db')),
    ],
    [
      [{ targetName: 'main-plan', source: 'whatif-expiry' }],
      [{ targetName: 'acme-plan', source: 'whatif-expiry' }],
    ],
    'each an AuditRecord WhatIfRemoved in its own books'
  );
  t.end();
});

test('what-if (server): close', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  t.end();
});
