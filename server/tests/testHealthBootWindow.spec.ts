/**
 * lead tools-task r82 (#46): at boot main opens first and the further
 * companies' folders after it. In that window only main is registered:
 *
 * - /health and /api/health name no company and give no file path (#46:
 *   with several companies, none is named without a token). They stay
 *   healthy, as before the window: the host's update check waits for main
 *   only.
 * - Every company route answers 503 core_not_ready, so a further company's
 *   token is never taken as main's (on loopback the agent tools need no
 *   token while main has no cashier: its agent would write in main's books).
 *
 * The window is held open with the boot's test hook (setBeforeFolderOpens).
 * Synthetic companies only (shared rule 9); the data dir is under the run's
 * temp folder, never ~/.pacioli.
 */
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies, companiesOpening } from '../companies';
import { setBeforeFolderOpens } from '../companyFolders';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-boot-window-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-boot-window-012345';
const MAIN_AGENT = 'main-agent-token-for-boot-window-0123456789';
const MAIN_NAME = 'Synthetic Boot Main Co';
const SECOND_NAME = 'Synthetic Boot Second Co';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let base = '';
let running: RunningServer | null = null;
let second = { approverToken: '', agentToken: '' };

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown,
  timeoutMs?: number
): Promise<{ status: number; text: string; json: Record<string, unknown> }> {
  const abort = new AbortController();
  const timer = timeoutMs ? setTimeout(() => abort.abort(), timeoutMs) : null;
  const res = await fetch(`${base}${p}`, {
    method,
    signal: abort.signal,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text().finally(() => timer && clearTimeout(timer));
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // not JSON
  }
  return { status: res.status, text, json };
}
const code = (r: { json: Record<string, unknown> }) =>
  ((r.json.error as { code?: string }) ?? {}).code ?? r.json.code;
const companyName = (r: { json: Record<string, unknown> }) =>
  ((r.json.result as { company?: { name?: string } })?.company ?? {}).name;

/** A port nothing listens on: the server is reached before it resolves. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

test('boot window: main and a second company on file', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: MAIN_NAME, country: 'Vietnam' },
  });
  base = running.url;
  const health = await call('GET', '/health');
  t.equal(health.json.companyName, MAIN_NAME, 'one company: /health names it');
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'synth-second',
    companyName: SECOND_NAME,
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'the second company made');
  second = {
    approverToken: made.json.approverToken as string,
    agentToken: made.json.agentToken as string,
  };
  await running.close();
  running = null;
});

test('boot window: while the second company opens, no company is named and no route answers from main', async (t) => {
  let entered!: () => void;
  const inWindow = new Promise<void>((r) => (entered = r));
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const opened: string[] = [];
  setBeforeFolderOpens(async (id) => {
    opened.push(id);
    entered();
    await held;
  });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const starting = startServer({ port, dbPath, newCompany: {} });
  try {
    await inWindow;
    t.deepEqual(
      [opened, companies().map((c) => c.id), companiesOpening()],
      [['synth-second'], ['main'], true],
      'in the window: main open, the second company not yet'
    );

    const health = await call('GET', '/health');
    t.deepEqual(
      [health.status, health.json.ok, health.json.companiesOpening],
      [200, true, true],
      '/health: healthy, the companies opening'
    );
    t.deepEqual(
      ['companyName', 'dbPath', 'countryCode', 'currency'].filter(
        (k) => k in health.json
      ),
      [],
      '/health: no companyName, dbPath, country or currency'
    );
    t.notOk(
      health.text.includes(MAIN_NAME) || health.text.includes(dir),
      "/health: main's name and the data folder appear nowhere"
    );

    const api = await call('GET', '/api/health');
    t.deepEqual(
      [
        api.status,
        api.json.status,
        api.json.company,
        api.json.companiesOpening,
      ],
      [200, 'ok', null, true],
      '/api/health: healthy, company null, the companies opening'
    );
    t.notOk(
      api.text.includes(MAIN_NAME) || api.text.includes(dir),
      "/api/health: main's name and the data folder appear nowhere"
    );

    // The second company's agent on loopback, with its own token: before
    // r82 it was taken as main's (one company open) and answered from main.
    for (const [label, token] of [
      ["the second company's agent token", second.agentToken],
      ['no token', null],
      ["main's agent token", MAIN_AGENT],
    ] as const) {
      const r = await call(
        'POST',
        '/api/agent-tools/get_setup_status',
        token,
        {}
      );
      t.deepEqual(
        [r.status, code(r), r.text.includes(MAIN_NAME)],
        [503, 'core_not_ready', false],
        `an agent tool, ${label}: 503 core_not_ready, nothing of main's`
      );
    }
    for (const [label, token] of [
      ["the second company's approver token", second.approverToken],
      ["main's approver token", MAIN_TOKEN],
    ] as const) {
      const s = await call('GET', '/api/session', token);
      t.deepEqual(
        [s.status, code(s)],
        [503, 'core_not_ready'],
        `the session, ${label}: 503 core_not_ready`
      );
    }
  } finally {
    release();
    running = await starting;
    setBeforeFolderOpens(null);
  }
  base = running.url;

  t.equal(companiesOpening(), false, 'the boot over: no longer opening');
  const after = await call('GET', '/health');
  t.deepEqual(
    [after.status, after.json, after.text.includes(MAIN_NAME)],
    [200, { ok: true, companies: 2 }, false],
    'after the boot: /health {ok, companies: 2}, naming none'
  );
  const own = await call(
    'POST',
    '/api/agent-tools/get_setup_status',
    second.agentToken,
    {}
  );
  t.deepEqual(
    [own.status, companyName(own)],
    [200, SECOND_NAME],
    "after the boot: the second company's agent token answers from its own books"
  );
  const mainOwn = await call(
    'POST',
    '/api/agent-tools/get_setup_status',
    MAIN_AGENT,
    {}
  );
  t.deepEqual(
    [mainOwn.status, companyName(mainOwn)],
    [200, MAIN_NAME],
    "after the boot: main's from main's"
  );
});

test('boot window: a refused folder ends the window too', async (t) => {
  await running?.close();
  running = null;
  // A folder with a company file but a token too short: read, refused
  // (incomplete), and the boot goes on without it.
  const half = path.join(dir, 'companies', 'synth-half');
  fs.mkdirSync(half, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(half, 'pacioli.books.db'), '');
  fs.writeFileSync(path.join(half, 'approver.token'), 'short', { mode: 0o600 });
  fs.writeFileSync(path.join(half, 'agent.token'), 'short', { mode: 0o600 });
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  base = running.url;
  t.equal(companiesOpening(), false, 'not opening once the boot is over');
  const health = await call('GET', '/health');
  t.deepEqual(
    [health.status, health.json],
    [200, { ok: true, companies: 2 }],
    'main and the second company open; the refused folder named nowhere'
  );
});

test('boot window: one company and no folders, /health names it as before', async (t) => {
  await running?.close();
  running = null;
  const solo = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-boot-solo-'));
  try {
    running = await startServer({
      port: 0,
      dbPath: path.join(solo, 'pacioli.books.db'),
      newCompany: { companyName: 'Synthetic Solo Co', country: 'Vietnam' },
    });
    base = running.url;
    const health = await call('GET', '/health');
    t.deepEqual(
      [
        health.status,
        health.json.companyName,
        'companiesOpening' in health.json,
      ],
      [200, 'Synthetic Solo Co', false],
      '/health names the one company'
    );
    const api = await call('GET', '/api/health');
    t.equal(
      (api.json.company as { name?: string } | null)?.name,
      'Synthetic Solo Co',
      '/api/health names it too'
    );
  } finally {
    await running?.close();
    running = null;
    fs.rmSync(solo, { recursive: true, force: true });
  }
});

test('boot window (lead r83): the setup page makes main where further companies are on file: the same window, no company named, no route answered', async (t) => {
  await running?.close();
  running = null;
  // A first run that meets a data folder already holding companies/ (a
  // restore, say): main's file is moved aside, the folders stay.
  const aside = path.join(dir, 'main-moved-aside.books.db');
  fs.renameSync(dbPath, aside);
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {},
    companySetup: 'page',
  });
  base = running.url;
  t.equal(running.setupPending, true, 'waiting for the setup page');
  const pending = await call('GET', '/health');
  t.deepEqual(
    [pending.status, pending.json],
    [200, { ok: true, setupNeeded: true }],
    'before the create: healthy, setup needed (#25, unchanged)'
  );

  let entered!: () => void;
  const inWindow = new Promise<void>((r) => (entered = r));
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  setBeforeFolderOpens(async () => {
    entered();
    await held;
  });
  const SETUP_NAME = 'Synthetic Setup Main Co';
  const creating = call('POST', '/api/setup/company', MAIN_TOKEN, {
    companyName: SETUP_NAME,
    country: 'Vietnam',
  });
  try {
    await inWindow;
    t.deepEqual(
      [companies().map((c) => c.id), companiesOpening()],
      [['main'], true],
      'in the window: main made, the second company not yet open'
    );
    const health = await call('GET', '/health');
    t.deepEqual(
      [health.status, health.json],
      [200, { ok: true, companiesOpening: true }],
      '/health: healthy, the companies opening, naming none'
    );
    const api = await call('GET', '/api/health');
    t.deepEqual(
      [
        api.status,
        api.json.company,
        api.json.companiesOpening,
        api.text.includes(SETUP_NAME) || api.text.includes(dir),
      ],
      [200, null, true, false],
      "/api/health: company null; main's name and the data folder nowhere"
    );
    // Bounded: without the opening, this waits behind the create in
    // main's queue, then answers from main's books.
    let tool: { status: number | string; code: unknown; main: boolean };
    try {
      const r = await call(
        'POST',
        '/api/agent-tools/get_setup_status',
        second.agentToken,
        {},
        5000
      );
      tool = {
        status: r.status,
        code: code(r),
        main: r.text.includes(SETUP_NAME),
      };
    } catch {
      tool = { status: 'no answer in 5 s', code: undefined, main: false };
    }
    t.deepEqual(
      tool,
      { status: 503, code: 'core_not_ready', main: false },
      "an agent tool with the second company's agent token: 503 core_not_ready, nothing of main's"
    );
  } finally {
    release();
    setBeforeFolderOpens(null);
  }
  const made = await creating;
  t.equal(made.status, 200, 'main made on the setup page');
  const after = await call('GET', '/health');
  t.deepEqual(
    [after.status, after.json],
    [200, { ok: true, companies: 2 }],
    'after: /health {ok, companies: 2}'
  );
  const own = await call(
    'POST',
    '/api/agent-tools/get_setup_status',
    second.agentToken,
    {}
  );
  t.deepEqual(
    [own.status, companyName(own)],
    [200, SECOND_NAME],
    "after: the second company's agent token answers from its own books"
  );
});

test('boot window: close', async (t) => {
  await running?.close();
  running = null;
  setBeforeFolderOpens(null);
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  t.deepEqual(
    companies().map((c) => c.id),
    ['main'],
    'back to main only'
  );
});
