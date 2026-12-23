/**
 * #83 P1 (lead r101, team/tools-dev/tools-task-r100-83-plan.md §2, §3, §6):
 * one RealTimeX workspace per company, on a real server over a scratch
 * data folder.
 *
 * - The agent key's first call naming a workspace binds the company to it;
 *   then that key answers only from that workspace (workspace_mismatch,
 *   workspace_required), and a workspace keeps one company
 *   (workspace_has_company). Each refusal is in the company's record and
 *   stays up until dismissed.
 * - Only the agent key is held to its workspace: the approver's pages and
 *   calls without the key are as before.
 * - The owner binds ahead, unbinds (the key replaced) and replaces a key:
 *   main's approver token only, with who and why, recorded; an agent key or
 *   a company's approver gets 403, and nothing changes.
 * - A restart reads the bindings back; an archived company holds no
 *   workspace (tools r122, lead r121 S3); no key is ever in a log, a record, a binding or an answer
 *   other than the one that shows it.
 *
 * Synthetic companies and workspace slugs only (shared rule 9); the data
 * folder is under the run's temp folder, never ~/.pacioli.
 */
import Database from 'better-sqlite3';
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { setBackupAppRoot } from '../companyArchive';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-workspace-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-workspaces-0123456789';
const MAIN_AGENT = 'main-agent-token-for-workspaces-0123456789ab';
const WRONG_KEY = 'not-any-company-key-for-workspaces-01234567';
const WS_A = 'synth-ws-a';
const WS_B = 'synth-ws-b';
const WS_C = 'synth-ws-c';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
const keys = {
  a: { approver: '', agent: '' },
  b: { approver: '', agent: '' },
  c: { approver: '', agent: '' },
  d: { approver: '', agent: '' },
  g: { approver: '', agent: '' },
  main: MAIN_AGENT,
};
/** Every key this spec ever held, old ones too. */
const allKeys: string[] = [MAIN_TOKEN, MAIN_AGENT, WRONG_KEY];

// Seen and passed on (tape reports through console.log too). Installed
// in the setup test, not at load: tape loads every spec first, and one
// may restore the console it saved then before this spec's tests run.
const logged: string[] = [];
const out = { log: console.log, error: console.error };
function captureLog(): void {
  out.log = console.log;
  out.error = console.error;
  console.log = (...a: unknown[]) => {
    logged.push(a.map(String).join(' '));
    out.log(...a);
  };
  console.error = (...a: unknown[]) => {
    logged.push(a.map(String).join(' '));
    out.error(...a);
  };
}

interface Answer {
  status: number;
  text: string;
  json: Record<string, unknown>;
}

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<Answer> {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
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
  return { status: res.status, text, json };
}
const code = (r: Answer) =>
  ((r.json.error as { code?: string }) ?? {}).code ?? r.json.code;
/** The agent's read of its company, from a workspace (or none). */
const agent = (key: string | null, ws?: string) =>
  call(
    'POST',
    '/api/agent-tools/get_company_context',
    key,
    {},
    ws === undefined ? {} : { 'x-pacioli-workspace': ws }
  );
/** [status, code, the company named] of an agent call. */
async function seen(key: string | null, ws?: string) {
  const r = await agent(key, ws);
  const name = /Synth (Main|[A-I]) \(sample\)/.exec(r.text)?.[0] ?? null;
  return [r.status, code(r) ?? null, name];
}
const act = (extra: Record<string, unknown> = {}) => ({
  approverId: 'Synthetic Owner',
  reason: 'Synthetic test of #83',
  ...extra,
});
const folder = (id: string) =>
  id === 'main' ? dir : path.join(dir, 'companies', id);
const bindingFile = (id: string) => path.join(folder(id), 'workspace.json');
const binding = (id: string): Record<string, unknown> | null =>
  fs.existsSync(bindingFile(id))
    ? (JSON.parse(fs.readFileSync(bindingFile(id), 'utf8')) as Record<
        string,
        unknown
      >)
    : null;
const mode = (p: string) => (fs.statSync(p).mode & 0o777).toString(8);
async function record(approver: string) {
  const r = await call('GET', '/api/agent-access', approver);
  const c = r.json.company as {
    open: boolean;
    byReason: { reason: string; count: number }[];
  };
  return {
    text: r.text,
    open: c.open,
    byReason: Object.fromEntries(c.byReason.map((b) => [b.reason, b.count])),
  };
}
/** byReason → [lastWorkspaceSlug, lastHeldBy], as `approver` reads it. */
const where = async (approver: string) =>
  Object.fromEntries(
    (
      (await call('GET', '/api/agent-access', approver)).json.company as {
        byReason: {
          reason: string;
          lastWorkspaceSlug: string | null;
          lastHeldBy: string | null;
        }[];
      }
    ).byReason.map((x) => [x.reason, [x.lastWorkspaceSlug, x.lastHeldBy]])
  );
const actions = async () =>
  (
    (await call('GET', '/api/approvals/actions', MAIN_TOKEN)).json.actions as {
      action: string;
      detail: Record<string, unknown>;
    }[]
  ).map((a) => [a.action, a.detail]);

async function make(id: string, name: string) {
  const r = await call(
    'POST',
    '/api/companies',
    MAIN_TOKEN,
    act({ id, companyName: name, country: 'Vietnam' })
  );
  allKeys.push(r.json.approverToken as string, r.json.agentToken as string);
  return {
    approver: r.json.approverToken as string,
    agent: r.json.agentToken as string,
  };
}

test('setup: main and two further companies, none bound', async (t) => {
  captureLog();
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  setBackupAppRoot(dir);
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synth Main (sample)', country: 'Vietnam' },
  });
  keys.a = await make('synth-a', 'Synth A (sample)');
  keys.b = await make('synth-b', 'Synth B (sample)');
  t.ok(keys.a.agent && keys.b.agent, 'two companies made');
  t.deepEqual(
    [await seen(keys.a.agent), await seen(keys.b.agent)],
    [
      [200, null, 'Synth A (sample)'],
      [200, null, 'Synth B (sample)'],
    ],
    'unbound, no workspace named: each key answers its own company, as before'
  );
  t.deepEqual(
    [binding('main'), binding('synth-a'), binding('synth-b')],
    [null, null, null],
    'nothing written'
  );
});

test('the first keyed call naming a workspace binds; again, nothing is written', async (t) => {
  t.deepEqual(
    await seen(keys.a.agent, ` ${WS_A.toUpperCase()} `),
    [200, null, 'Synth A (sample)'],
    "A's key from workspace A (its slug in capitals, spaced): answered"
  );
  const b = binding('synth-a') as Record<string, unknown>;
  t.deepEqual(
    [
      b.workspaceSlug,
      b.boundBy,
      typeof b.boundAt,
      mode(bindingFile('synth-a')),
    ],
    [WS_A, 'first_call', 'string', '600'],
    'A bound to workspace A (lowercased), by the first call, 0600'
  );
  t.ok(
    logged.some((l) =>
      l.includes(
        `company synth-a bound to workspace ${WS_A} by its agent's first call`
      )
    ),
    'the binding is logged'
  );
  const before = fs.readFileSync(bindingFile('synth-a'), 'utf8');
  const mtime = fs.statSync(bindingFile('synth-a')).mtimeMs;
  await new Promise((r) => setTimeout(r, 20));
  t.deepEqual(
    await seen(keys.a.agent, WS_A),
    [200, null, 'Synth A (sample)'],
    'again from workspace A: answered'
  );
  t.deepEqual(
    [
      fs.readFileSync(bindingFile('synth-a'), 'utf8'),
      fs.statSync(bindingFile('synth-a')).mtimeMs,
    ],
    [before, mtime],
    'nothing written the second time'
  );
  t.deepEqual(
    fs.readdirSync(folder('synth-a')).filter((f) => f.endsWith('.tmp')),
    [],
    'no temporary file left'
  );
});

test("a bound key answers only from its workspace; a workspace keeps one company; each refusal is the company's, and stays up", async (t) => {
  t.deepEqual(
    [
      await seen(keys.a.agent, WS_B),
      await seen(keys.a.agent),
      await seen(keys.a.agent, ''),
      await seen(keys.a.agent, 'not a slug!'),
      await seen(keys.b.agent, WS_A),
    ],
    [
      [403, 'workspace_mismatch', null],
      [403, 'workspace_required', null],
      [403, 'workspace_required', null],
      [400, 'workspace_header', null],
      [403, 'workspace_has_company', null],
    ],
    "A's key from B's workspace: 403 workspace_mismatch; with none (or an empty header): workspace_required; a header that isn't a slug: 400; B's key from A's workspace: workspace_has_company"
  );
  t.equal(binding('synth-b'), null, 'B stays unbound');
  const hasCompany = await agent(keys.b.agent, WS_A);
  t.deepEqual(
    [hasCompany.status, code(hasCompany), hasCompany.text.includes('synth-a')],
    [403, 'workspace_has_company', false],
    "the agent's own answer doesn't name the company that workspace keeps (#83 3d)"
  );
  t.deepEqual(
    [
      await seen(keys.b.agent, WS_B),
      await seen(keys.a.agent, WS_B),
      await seen(keys.b.agent, WS_A),
    ],
    [
      [200, null, 'Synth B (sample)'],
      [403, 'workspace_mismatch', null],
      [403, 'workspace_mismatch', null],
    ],
    "B binds to its own workspace; then each key is refused from the other's"
  );
  const a = await record(keys.a.approver);
  const b = await record(keys.b.approver);
  t.deepEqual(
    [a.byReason, b.byReason],
    [
      { workspace_mismatch: 2, workspace_required: 2 },
      { workspace_has_company: 2, workspace_mismatch: 1 },
    ],
    "each refusal is in its own company's record (the bad header is no refusal: nothing reached the books)"
  );
  t.deepEqual(
    [a.open, b.open],
    [true, true],
    'both alerts up after a good call from the right workspace (they stay until dismissed)'
  );
  // #83 3d (ui-dev r121, core-dev r87 note 6): where the refused call came
  // from, and which company that workspace keeps, are the owner's; not the
  // agent's (B's answer names no other company), and not a further
  // company's approver's (verifier r78 R1: like the Companies list, its
  // record names no workspace and no other company). Main's, the owner's,
  // keeps them: see 'two first calls at once' and the read-back test.
  t.deepEqual(
    [await where(keys.a.approver), await where(keys.b.approver)],
    [
      { workspace_mismatch: [null, null], workspace_required: [null, null] },
      {
        workspace_has_company: [null, null],
        workspace_mismatch: [null, null],
      },
    ],
    "a further company's approver reads the reasons and counts, with no workspace and no holder"
  );
  const further = [
    (await call('GET', '/api/agent-access', keys.a.approver)).text,
    (await call('GET', '/api/agent-access', keys.b.approver)).text,
  ];
  t.deepEqual(
    [
      [WS_A, WS_B].filter((w) => further.some((x) => x.includes(w))),
      further[1].includes('synth-a'),
    ],
    [[], false],
    "nowhere in a further company's record (last, byReason, recent): no workspace slug, and B's names not A"
  );
  t.notOk(
    [a.text, b.text].some((x) => x.includes('not a slug')),
    'a header that is not a slug is kept nowhere'
  );

  const dismissed = await call(
    'POST',
    '/api/agent-access/dismiss',
    keys.a.approver,
    act({ scope: 'company' })
  );
  t.deepEqual(
    [dismissed.status, (await record(keys.a.approver)).open],
    [200, false],
    "A's approver dismisses it"
  );
});

test('only the agent key is held to its workspace', async (t) => {
  const session = (token: string, ws?: string) =>
    call(
      'GET',
      '/api/session',
      token,
      undefined,
      ws ? { 'x-pacioli-workspace': ws } : {}
    );
  const s1 = await session(keys.a.approver);
  const s2 = await session(keys.a.approver, WS_B);
  t.deepEqual(
    [s1.status, s2.status],
    [200, 200],
    "A's approver, with no workspace or another's: as before"
  );
  t.deepEqual(
    [
      await seen(null, WS_A),
      await seen(WRONG_KEY, WS_A),
      await seen(keys.a.approver, WS_A),
    ],
    [
      [401, 'company_token_required', null],
      [401, 'company_token_required', null],
      [403, 'FORBIDDEN', null],
    ],
    'no key or a wrong key (several companies): 401 as before; the approver key: 403 as before'
  );
});

test('off the agent tools, an agent key neither binds nor is refused for its workspace (core-dev r87 note 1)', async (t) => {
  const mainBefore = (await record(MAIN_TOKEN)).byReason;
  const aBefore = (await record(keys.a.approver)).byReason;
  const bind = await call(
    'POST',
    '/api/companies/main/workspace',
    MAIN_AGENT,
    act({ workspaceSlug: 'synth-ws-m9' }),
    { 'x-pacioli-workspace': 'synth-ws-m9' }
  );
  t.deepEqual(
    [bind.status, code(bind), binding('main')],
    [403, 'FORBIDDEN', null],
    "main's agent key naming a new workspace on an owner route: 403, and main stays unbound"
  );
  const view = await call('GET', '/api/view/company', keys.a.agent, undefined, {
    'x-pacioli-workspace': WS_B,
  });
  t.deepEqual(
    [view.status, code(view)],
    [403, 'FORBIDDEN'],
    "A's key from B's workspace on a view route: refused as an agent key there, not for its workspace"
  );
  t.deepEqual(
    [
      (await record(MAIN_TOKEN)).byReason,
      (await record(keys.a.approver)).byReason,
    ],
    [mainBefore, aBefore],
    'nothing recorded for either'
  );
  t.deepEqual(
    await seen(MAIN_AGENT),
    [200, null, 'Synth Main (sample)'],
    'main still answers its agent with no workspace (unbound)'
  );
});

test('two first calls at once: one binds, the other is refused', async (t) => {
  const [x, y] = await Promise.all([
    agent(MAIN_AGENT, 'synth-ws-m1'),
    agent(MAIN_AGENT, 'synth-ws-m2'),
  ]);
  const won = (binding('main') ?? {}).workspaceSlug;
  t.deepEqual(
    [[x.status, y.status].sort(), [code(x), code(y)].filter(Boolean)],
    [[200, 403], ['workspace_mismatch']],
    'one 200, one 403 workspace_mismatch'
  );
  t.equal(
    won,
    x.status === 200 ? 'synth-ws-m1' : 'synth-ws-m2',
    'main is bound to the one answered'
  );
  t.deepEqual(
    (await where(MAIN_TOKEN)).workspace_mismatch,
    [won === 'synth-ws-m1' ? 'synth-ws-m2' : 'synth-ws-m1', null],
    "main's record, the owner's, names the workspace the refused call came from (verifier r78 R1)"
  );
});

const ROUTES = [
  ['/api/companies/synth-a/agent-token/replace', { confirm: 'replace' }],
  ['/api/companies/synth-a/workspace', { workspaceSlug: 'synth-ws-z' }],
  ['/api/companies/synth-a/workspace/unbind', { confirm: 'unbind' }],
  ['/api/companies/main/agent-token/replace', { confirm: 'replace' }],
  ['/api/companies/main/workspace/unbind', { confirm: 'unbind' }],
] as const;

test("the owner's routes: main's approver token only; an agent key never reaches them, from its own workspace either", async (t) => {
  const files = () =>
    ['main', 'synth-a', 'synth-b'].map((id) => [
      fs.existsSync(path.join(folder(id), 'agent.token'))
        ? fs.readFileSync(path.join(folder(id), 'agent.token'), 'utf8')
        : null,
      binding(id),
    ]);
  const before = [
    files(),
    await actions(),
    process.env.PACIOLI_AGENT_TOOL_TOKEN,
  ];
  const got: unknown[] = [];
  for (const [route, body] of ROUTES) {
    const tries: [string, string | null, Record<string, string>][] = [
      ['none', null, {}],
      ['wrong', WRONG_KEY, {}],
      [
        "main's agent",
        MAIN_AGENT,
        { 'x-pacioli-workspace': binding('main')?.workspaceSlug as string },
      ],
      ["A's agent", keys.a.agent, { 'x-pacioli-workspace': WS_A }],
      ["A's approver", keys.a.approver, {}],
    ];
    for (const [who, token, headers] of tries) {
      const r = await call('POST', route, token, act(body), headers);
      got.push([route, who, r.status, code(r)]);
    }
  }
  const want = ROUTES.flatMap(([route]) => [
    [route, 'none', 401, 'company_token_required'],
    [route, 'wrong', 401, 'company_token_required'],
    [route, "main's agent", 403, 'FORBIDDEN'],
    [route, "A's agent", 403, 'FORBIDDEN'],
    [route, "A's approver", 403, 'owner_only'],
  ]);
  t.deepEqual(
    got,
    want,
    'none, wrong: 401; an agent key (with its own workspace): 403; a company’s approver: 403 owner_only'
  );
  t.deepEqual(
    [files(), await actions(), process.env.PACIOLI_AGENT_TOOL_TOKEN],
    before,
    'no key, binding or record changed'
  );
});

test('Replace agent key: the old key is refused, the new one answers from the same workspace; recorded without it', async (t) => {
  const old = keys.a.agent;
  const noConfirm = await call(
    'POST',
    '/api/companies/synth-a/agent-token/replace',
    MAIN_TOKEN,
    act()
  );
  const noWhy = await call(
    'POST',
    '/api/companies/synth-a/agent-token/replace',
    MAIN_TOKEN,
    { confirm: 'replace' }
  );
  const unknown = await call(
    'POST',
    '/api/companies/no-such-co/agent-token/replace',
    MAIN_TOKEN,
    act({ confirm: 'replace' })
  );
  t.deepEqual(
    [
      [noConfirm.status, code(noConfirm)],
      [noWhy.status, code(noWhy)],
      [unknown.status, code(unknown)],
    ],
    [
      [400, 'confirm_required'],
      [400, 'owner_fields'],
      [404, 'company_not_found'],
    ],
    'confirm, who and why are required; an unknown company: 404'
  );
  t.equal(
    fs.readFileSync(path.join(folder('synth-a'), 'agent.token'), 'utf8').trim(),
    old,
    'nothing changed by those'
  );
  const r = await call(
    'POST',
    '/api/companies/synth-a/agent-token/replace',
    MAIN_TOKEN,
    act({ confirm: 'replace' })
  );
  keys.a.agent = r.json.agentToken as string;
  allKeys.push(keys.a.agent);
  const file = path.join(folder('synth-a'), 'agent.token');
  t.deepEqual(
    [r.status, r.json.id, keys.a.agent.length, keys.a.agent !== old],
    [200, 'synth-a', 64, true],
    'a new key, shown once'
  );
  t.deepEqual(
    [
      fs.readFileSync(file, 'utf8').trim() === keys.a.agent,
      mode(file),
      fs
        .readdirSync(folder('synth-a'))
        .filter((f) => f.includes('.new') || f.endsWith('.tmp')),
    ],
    [true, '600', []],
    'written to agent.token (0600), no copy of either left beside it'
  );
  t.deepEqual(
    [
      await seen(old, WS_A),
      await seen(keys.a.agent, WS_A),
      await seen(keys.a.agent, WS_B),
    ],
    [
      [401, 'company_token_required', null],
      [200, null, 'Synth A (sample)'],
      [403, 'workspace_mismatch', null],
    ],
    'the old key: 401; the new one answers from workspace A (the binding stays), not from B'
  );
  const log = await actions();
  t.deepEqual(
    log[0],
    ['agent_token_replaced', { id: 'synth-a' }],
    "recorded in main's log, without the key"
  );
});

test("main's key: replaced only when it's the data folder's agent.token; unbind with a key set in the environment keeps it and says so", async (t) => {
  const inEnv = await call(
    'POST',
    '/api/companies/main/agent-token/replace',
    MAIN_TOKEN,
    act({ confirm: 'replace' })
  );
  t.deepEqual(
    [inEnv.status, code(inEnv), process.env.PACIOLI_AGENT_TOOL_TOKEN],
    [409, 'agent_key_in_env', MAIN_AGENT],
    'a key set in PACIOLI_AGENT_TOOL_TOKEN: 409, kept'
  );
  const wasBound = binding('main')?.workspaceSlug;
  const unbind = await call(
    'POST',
    '/api/companies/main/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  t.deepEqual(
    [
      unbind.status,
      unbind.json.agentKeyReplaced,
      unbind.json.agentToken,
      /Bind the new workspace ahead until you replace the key/.test(
        String(unbind.json.why)
      ),
      binding('main'),
    ],
    [200, false, null, true, null],
    'unbound; its key kept, with why: bind the new workspace ahead (core-dev r87 note 5)'
  );
  t.deepEqual(
    (await actions())[0],
    [
      'workspace_unbound',
      { id: 'main', workspaceSlug: wasBound, agentKeyReplaced: false },
    ],
    'recorded'
  );
  // As the launcher keeps it: the data folder's agent.token is the key in use.
  fs.writeFileSync(path.join(dir, 'agent.token'), `${MAIN_AGENT}\n`, {
    mode: 0o600,
  });
  const r = await call(
    'POST',
    '/api/companies/main/agent-token/replace',
    MAIN_TOKEN,
    act({ confirm: 'replace' })
  );
  keys.main = r.json.agentToken as string;
  allKeys.push(keys.main);
  t.deepEqual(
    [
      r.status,
      fs.readFileSync(path.join(dir, 'agent.token'), 'utf8').trim() ===
        keys.main,
      process.env.PACIOLI_AGENT_TOOL_TOKEN === keys.main,
      mode(path.join(dir, 'agent.token')),
    ],
    [200, true, true, '600'],
    "the launcher's file: replaced, in use from now on, 0600"
  );
  t.deepEqual(
    [await seen(MAIN_AGENT), await seen(keys.main)],
    [
      [401, 'company_token_required', null],
      [200, null, 'Synth Main (sample)'],
    ],
    "main's old key: 401; the new one answers (unbound)"
  );
});

test('the owner binds ahead; a workspace keeping another company, or a bound company, is refused', async (t) => {
  keys.c = await make('synth-c', 'Synth C (sample)');
  const tries = [
    ['synth-c', WS_A],
    ['synth-b', WS_C],
    ['synth-c', 'Not a slug!'],
    ['no-such-co', WS_C],
  ];
  const got = [];
  for (const [id, ws] of tries) {
    const r = await call(
      'POST',
      `/api/companies/${id}/workspace`,
      MAIN_TOKEN,
      act({ workspaceSlug: ws })
    );
    got.push([r.status, code(r)]);
  }
  t.deepEqual(
    got,
    [
      [409, 'workspace_has_company'],
      [409, 'company_bound'],
      [400, 'workspace_slug'],
      [404, 'company_not_found'],
    ],
    "A's workspace: 409; B is bound already: 409; not a slug: 400; unknown: 404"
  );
  const noWhy = await call(
    'POST',
    '/api/companies/synth-c/workspace',
    MAIN_TOKEN,
    { workspaceSlug: WS_C }
  );
  t.deepEqual(
    [noWhy.status, code(noWhy), binding('synth-c')],
    [400, 'owner_fields', null],
    'who and why required'
  );
  const r = await call(
    'POST',
    '/api/companies/synth-c/workspace',
    MAIN_TOKEN,
    act({ workspaceSlug: WS_C })
  );
  t.deepEqual(
    [
      r.status,
      (r.json.workspace as Record<string, unknown>).boundBy,
      binding('synth-c')?.boundBy,
      mode(bindingFile('synth-c')),
    ],
    [200, 'owner', 'owner', '600'],
    'C bound to workspace C by the owner'
  );
  t.deepEqual(
    [
      await seen(keys.c.agent, 'synth-ws-elsewhere'),
      await seen(keys.c.agent, WS_C),
    ],
    [
      [403, 'workspace_mismatch', null],
      [200, null, 'Synth C (sample)'],
    ],
    "so C's first call from another workspace can't bind it"
  );
  t.deepEqual(
    (await actions())[0],
    ['workspace_bound', { id: 'synth-c', workspaceSlug: WS_C }],
    'recorded'
  );
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    (
      list.json.companies as {
        id: string;
        workspace: { workspaceSlug: string; boundBy: string } | null;
      }[]
    ).map((c) => [
      c.id,
      c.workspace?.workspaceSlug ?? null,
      c.workspace?.boundBy ?? null,
    ]),
    [
      ['main', null, null],
      ['synth-a', WS_A, 'first_call'],
      ['synth-b', WS_B, 'first_call'],
      ['synth-c', WS_C, 'owner'],
    ],
    "the owner's list says which workspace keeps each company"
  );
});

test('Unbind: the file goes and the key is replaced, so the old workspace stops working; a new one can bind', async (t) => {
  const old = keys.a.agent;
  const noConfirm = await call(
    'POST',
    '/api/companies/synth-a/workspace/unbind',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [noConfirm.status, code(noConfirm), binding('synth-a')?.workspaceSlug],
    [400, 'confirm_required', WS_A],
    'confirm required'
  );
  const r = await call(
    'POST',
    '/api/companies/synth-a/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  keys.a.agent = r.json.agentToken as string;
  allKeys.push(keys.a.agent);
  t.deepEqual(
    [
      r.status,
      (r.json.unbound as Record<string, unknown>).workspaceSlug,
      r.json.agentKeyReplaced,
      keys.a.agent !== old,
      fs.existsSync(bindingFile('synth-a')),
    ],
    [200, WS_A, true, true, false],
    'unbound, a new key shown once, workspace.json gone'
  );
  t.deepEqual(
    [
      await seen(old, WS_A),
      await seen(keys.a.agent),
      await seen(keys.a.agent, 'synth-ws-a2'),
    ],
    [
      [401, 'company_token_required', null],
      [200, null, 'Synth A (sample)'],
      [200, null, 'Synth A (sample)'],
    ],
    "the old workspace's key: 401; the new key answers unbound, then binds a new workspace"
  );
  t.equal(
    binding('synth-a')?.workspaceSlug,
    'synth-ws-a2',
    'bound to the new one'
  );
  t.deepEqual(
    (await actions())[0],
    [
      'workspace_unbound',
      { id: 'synth-a', workspaceSlug: WS_A, agentKeyReplaced: true },
    ],
    'recorded, without the key'
  );
  const again = await call(
    'POST',
    '/api/companies/synth-b/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  keys.b.agent = again.json.agentToken as string;
  allKeys.push(keys.b.agent);
  const notBound = await call(
    'POST',
    '/api/companies/synth-b/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  t.deepEqual(
    [notBound.status, code(notBound)],
    [409, 'company_not_bound'],
    'not bound: 409'
  );
  t.deepEqual(
    await seen(keys.b.agent, WS_B),
    [200, null, 'Synth B (sample)'],
    'B binds workspace B again'
  );
});

test("Unbind when workspace.json can't be deleted: the new key is still given, the company stays linked, and the replacement is recorded (verifier r75 note 1)", async (t) => {
  const file = bindingFile('synth-b');
  const kept = fs.readFileSync(file, 'utf8');
  // A folder in the file's place: the delete fails, the key file is fine.
  fs.rmSync(file);
  fs.mkdirSync(file);
  const old = keys.b.agent;
  const r = await call(
    'POST',
    '/api/companies/synth-b/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  const fresh = r.json.agentToken as string;
  allKeys.push(fresh);
  t.deepEqual(
    [
      r.status,
      r.json.unbound,
      (r.json.stillBound as Record<string, unknown> | undefined)?.workspaceSlug,
      r.json.agentKeyReplaced,
      typeof fresh === 'string' && fresh !== old,
      /still linked to workspace synth-ws-b/.test(String(r.json.why)),
    ],
    [200, null, WS_B, true, true, true],
    'answered with the new key, unbound: null, stillBound and why'
  );
  keys.b.agent = fresh;
  t.deepEqual(
    [await seen(old, WS_B), await seen(fresh, WS_B), await seen(fresh)],
    [
      [401, 'company_token_required', null],
      [200, null, 'Synth B (sample)'],
      [403, 'workspace_required', null],
    ],
    'the old key: 401; the new one answers from the workspace it is still linked to'
  );
  t.deepEqual(
    (await actions())[0],
    ['agent_token_replaced', { id: 'synth-b', unbindFailed: true }],
    'the replacement is recorded, without the key'
  );
  t.ok(
    logged.some((l) =>
      l.includes("company synth-b's workspace.json can't be deleted")
    ),
    'and the failed delete logged'
  );
  fs.rmdirSync(file);
  fs.writeFileSync(file, kept, { mode: 0o600 });
});

test('an owner act done but not recorded: 500 owner_act_not_recorded says what was done, never with the key, and the act stands (core-dev r87 note 4, verifier r78 R2)', async (t) => {
  const d = await make('synth-d', 'Synth D (sample)');
  const WS_D = 'synth-ws-d';
  const logBefore = JSON.stringify(await actions());
  // main's log refuses every write while the trigger is there; the binding
  // and the key are files, so the acts themselves go through.
  const db = new Database(dbPath);
  db.exec(
    "CREATE TRIGGER synth_log_refused BEFORE INSERT ON ApproverAction BEGIN SELECT RAISE(ABORT, 'synthetic: the log refuses writes'); END"
  );
  let bound: Answer;
  let replaced: Answer;
  try {
    bound = await call(
      'POST',
      '/api/companies/synth-d/workspace',
      MAIN_TOKEN,
      act({ workspaceSlug: WS_D })
    );
    replaced = await call(
      'POST',
      '/api/companies/synth-d/agent-token/replace',
      MAIN_TOKEN,
      act({ confirm: 'replace' })
    );
  } finally {
    db.exec('DROP TRIGGER synth_log_refused');
    db.close();
  }
  const fresh = fs
    .readFileSync(path.join(folder('synth-d'), 'agent.token'), 'utf8')
    .trim();
  allKeys.push(fresh);
  keys.d = { approver: d.approver, agent: fresh };
  const said = (r: Answer) =>
    String(((r.json.error as { message?: string }) ?? {}).message ?? r.text);
  t.deepEqual(
    [bound.status, code(bound), said(bound)],
    [
      500,
      'owner_act_not_recorded',
      "Company synth-d was linked to workspace synth-ws-d, but Pacioli couldn't record it in main's log (the server log says why)",
    ],
    'Bind: 500 owner_act_not_recorded, in the words of what was done'
  );
  t.deepEqual(
    [replaced.status, code(replaced), said(replaced), replaced.json.agentToken],
    [
      500,
      'owner_act_not_recorded',
      "Company synth-d's agent key was replaced (Show agent key gives the new one), but Pacioli couldn't record it in main's log (the server log says why)",
      undefined,
    ],
    'Replace: 500 owner_act_not_recorded, in the words of what was done, without the new key'
  );
  t.deepEqual(
    [
      binding('synth-d')?.workspaceSlug,
      fresh !== d.agent,
      await seen(d.agent, WS_D),
      await seen(fresh, WS_D),
    ],
    [
      WS_D,
      true,
      [401, 'company_token_required', null],
      [200, null, 'Synth D (sample)'],
    ],
    'both acts stand: D is linked to its workspace, the old key is refused and the new one answers from it'
  );
  t.notOk(
    [bound.text, replaced.text].some((x) =>
      allKeys.some((k) => k && x.includes(k))
    ),
    'no key in either answer'
  );
  t.deepEqual(
    [
      JSON.stringify(await actions()) === logBefore,
      ['workspace_bound', 'agent_token_replaced'].every((a) =>
        logged.some((l) =>
          l.includes(`${a} for company synth-d done but not recorded`)
        )
      ),
    ],
    [true, true],
    "nothing in main's log; the server log says which act wasn't recorded"
  );
});

test('a restart reads the bindings back at the boot; a copied workspace.json goes to the company bound first; a tie links neither; a broken one binds nothing', async (t) => {
  await running.close();
  // main's folder gets a copy of B's binding, made later than B's; main's
  // id sorts first, so id order would have given main B's workspace (core-dev
  // r87 note 2). C's gets a broken one.
  const bs = JSON.parse(fs.readFileSync(bindingFile('synth-b'), 'utf8')) as {
    boundAt: string;
  };
  fs.writeFileSync(
    bindingFile('main'),
    JSON.stringify({
      ...bs,
      boundAt: new Date(Date.parse(bs.boundAt) + 60_000).toISOString(),
    }),
    { mode: 0o600 }
  );
  fs.writeFileSync(bindingFile('synth-c'), '{ not json', { mode: 0o600 });
  // tools r115 (verifier-2 r80 note 1, W4): B's, hand-edited, says
  // `settled` with something other than true: read as not settled.
  fs.writeFileSync(
    bindingFile('synth-b'),
    JSON.stringify({ ...bs, settled: 'yes' }),
    { mode: 0o600 }
  );
  // D's gets a byte copy of A's: the same time, so neither is linked (#83
  // P4, verifier r79 note 1: id order would pick one by chance), and the
  // log says so (verifier r78 note 1).
  fs.copyFileSync(bindingFile('synth-a'), bindingFile('synth-d'));
  logged.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  // Before any call (verifier r75 note 2): the boot read them.
  const atBoot = [...logged];
  t.ok(
    atBoot.some((l) =>
      l.includes(
        `company main's workspace.json names workspace ${WS_B}, which synth-b was linked to first: main is taken as linked to none`
      )
    ),
    'the copy is logged at the boot'
  );
  t.ok(
    atBoot.some((l) =>
      l.includes(`${path.join('synth-c', 'workspace.json')} can't be read`)
    ),
    'and the broken file'
  );
  t.ok(
    atBoot.some((l) =>
      l.includes(
        'companies synth-a and synth-d name workspace synth-ws-a2 in their workspace.json from the same time, so neither is linked to it: the owner links one on Companies'
      )
    ),
    'a byte copy (the same time) is logged as a tie that links neither'
  );
  t.deepEqual(
    [
      await seen(keys.a.agent, 'synth-ws-a2'),
      await seen(keys.b.agent, WS_B),
      await seen(keys.main, WS_B),
      await seen(keys.c.agent, WS_B),
      await seen(keys.c.agent, WS_C),
      await seen(keys.d.agent, 'synth-ws-a2'),
    ],
    [
      [403, 'workspace_has_company', null],
      [200, null, 'Synth B (sample)'],
      [403, 'workspace_has_company', null],
      [403, 'workspace_has_company', null],
      [200, null, 'Synth C (sample)'],
      [403, 'workspace_has_company', null],
    ],
    "read back: B keeps its workspace; main's later copy of B's binds nothing (B was first); C's broken file binds nothing, so C binds its own on its first call; A and D, tied, are both refused from A's workspace, and neither call links it"
  );
  t.deepEqual(
    [binding('synth-a')?.workspaceSlug, binding('synth-d')?.workspaceSlug],
    ['synth-ws-a2', 'synth-ws-a2'],
    'both files stay as they were'
  );
  {
    const r = await call('GET', '/api/companies', MAIN_TOKEN);
    const b = (
      r.json.companies as { id: string; workspace: Record<string, unknown> }[]
    ).find((c) => c.id === 'synth-b')!;
    t.deepEqual(
      [b.workspace.workspaceSlug, 'settled' in b.workspace],
      [WS_B, false],
      'W4: B\'s hand-edited `settled: "yes"` is read as not settled (only true is), so its row doesn\'t say it was linked as the one left'
    );
  }
  const contest = async () => {
    const r = await call('GET', '/api/companies', MAIN_TOKEN);
    const rows = r.json.companies as {
      id: string;
      workspace: unknown;
      workspaceContest: unknown;
    }[];
    return ['synth-a', 'synth-d', 'synth-b'].map((id) => {
      const x = rows.find((c) => c.id === id)!;
      return [id, x.workspace === null, x.workspaceContest];
    });
  };
  t.deepEqual(
    await contest(),
    [
      ['synth-a', true, { workspaceSlug: 'synth-ws-a2', with: ['synth-d'] }],
      ['synth-d', true, { workspaceSlug: 'synth-ws-a2', with: ['synth-a'] }],
      ['synth-b', false, null],
    ],
    "the owner's list names the tie on both rows, neither linked"
  );
  // A third company can't take the tied workspace; the owner links one of
  // the two, and the other's file goes, so a restart keeps that choice.
  const third = await call(
    'POST',
    '/api/companies/main/workspace',
    MAIN_TOKEN,
    act({ workspaceSlug: 'synth-ws-a2' })
  );
  logged.length = 0;
  const linked = await call(
    'POST',
    '/api/companies/synth-a/workspace',
    MAIN_TOKEN,
    act({ workspaceSlug: 'synth-ws-a2' })
  );
  t.deepEqual(
    [
      [third.status, code(third)],
      linked.status,
      binding('synth-a')?.boundBy,
      fs.existsSync(bindingFile('synth-d')),
      logged.some((l) =>
        l.includes(
          "company synth-d's workspace.json named workspace synth-ws-a2, which it wasn't linked to: removed as that workspace's link changed"
        )
      ),
      await seen(keys.a.agent, 'synth-ws-a2'),
      await seen(keys.d.agent, 'synth-ws-a2'),
      (await contest()).map(([, , c]) => c),
    ],
    [
      [409, 'workspace_contested'],
      200,
      'owner',
      false,
      true,
      [200, null, 'Synth A (sample)'],
      [403, 'workspace_has_company', null],
      [null, null, null],
    ],
    "a third company's Link is refused; the owner's Link of A settles it: D's file goes (logged), A answers from it, D is refused, no tie is left"
  );
  t.equal(
    JSON.parse((await record(keys.a.approver)).text).company.settledAt,
    null,
    "tools r116: A linked by the owner's own Link (not as the one left) has no settledAt"
  );
  t.deepEqual(
    [await seen(keys.main, 'synth-ws-m3'), binding('main')?.workspaceSlug],
    [[200, null, 'Synth Main (sample)'], 'synth-ws-m3'],
    'main, taken as unbound, binds its own on its next first call'
  );
  t.deepEqual(
    (await where(MAIN_TOKEN)).workspace_has_company,
    [WS_B, 'synth-b'],
    "main's record, the owner's, names the workspace and the company it keeps (verifier r78 R1)"
  );
});

test('verifier-2 r78: a tie of three stays a tie while two are left; when the owner links the others elsewhere, the one left is linked from its file, at once and over a restart, and its alert closes', async (t) => {
  // A's earlier run has an approver_key refusal (it stays until dismissed):
  // start from a dismissed alert, so this one has only the tie's refusal.
  const cleared = await call(
    'POST',
    '/api/agent-access/dismiss',
    keys.a.approver,
    act({ scope: 'company', approverKind: 'human' })
  );
  t.equal(cleared.status, 200, "A's approver dismisses its earlier alert");
  const f = await make('synth-f', 'Synth F (sample)');
  await running.close();
  // A is linked to synth-ws-a2 by the owner (the last test); D and F get a
  // byte copy of A's file: a tie of three.
  const aBoundAt = binding('synth-a')?.boundAt;
  fs.copyFileSync(bindingFile('synth-a'), bindingFile('synth-d'));
  fs.copyFileSync(bindingFile('synth-a'), bindingFile('synth-f'));
  logged.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    await seen(keys.a.agent, 'synth-ws-a2'),
    [403, 'workspace_has_company', null],
    "tied: A's call from its workspace is refused, and A's alert is up"
  );
  t.equal((await record(keys.a.approver)).open, true, "A's alert is open");
  const linkTo = (id: string, ws: string) =>
    call(
      'POST',
      `/api/companies/${id}/workspace`,
      MAIN_TOKEN,
      act({ workspaceSlug: ws })
    );
  const listed = async () => {
    const r = await call('GET', '/api/companies', MAIN_TOKEN);
    return ['synth-a', 'synth-d', 'synth-f'].map((id) => {
      const x = (
        r.json.companies as {
          id: string;
          workspace: { workspaceSlug: string; boundBy: string } | null;
          workspaceContest: unknown;
        }[]
      ).find((c) => c.id === id)!;
      return [
        id,
        x.workspace?.workspaceSlug ?? null,
        x.workspace?.boundBy ?? null,
        x.workspaceContest,
      ];
    });
  };
  const movedD = await linkTo('synth-d', 'synth-ws-d2');
  t.deepEqual(
    [
      movedD.status,
      await listed(),
      (await record(keys.a.approver)).open,
      await seen(keys.a.agent, 'synth-ws-a2'),
      logged.some((l) => l.includes('is linked to it from its')),
    ],
    [
      200,
      [
        [
          'synth-a',
          null,
          null,
          { workspaceSlug: 'synth-ws-a2', with: ['synth-f'] },
        ],
        ['synth-d', 'synth-ws-d2', 'owner', null],
        [
          'synth-f',
          null,
          null,
          { workspaceSlug: 'synth-ws-a2', with: ['synth-a'] },
        ],
      ],
      true,
      [403, 'workspace_has_company', null],
      false,
    ],
    'the owner links D elsewhere: A and F are still tied, neither linked, each naming the other'
  );
  const beforeF = Date.now();
  const moved = await linkTo('synth-f', 'synth-ws-f2');
  t.deepEqual(
    [
      moved.status,
      logged.some((l) =>
        l.includes(
          'company synth-f was linked to another workspace, so company synth-a, set to workspace synth-ws-a2 from the same time, is linked to it now, as the only company left (written to its workspace.json)'
        )
      ),
      await listed(),
      (await record(keys.a.approver)).open,
      await seen(keys.a.agent, 'synth-ws-a2'),
      await seen(f.agent, 'synth-ws-f2'),
      await seen(f.agent, 'synth-ws-a2'),
    ],
    [
      200,
      true,
      [
        ['synth-a', 'synth-ws-a2', 'owner', null],
        ['synth-d', 'synth-ws-d2', 'owner', null],
        ['synth-f', 'synth-ws-f2', 'owner', null],
      ],
      false,
      [200, null, 'Synth A (sample)'],
      [200, null, 'Synth F (sample)'],
      [403, 'workspace_mismatch', null],
    ],
    "then F: A, the one left, is linked to the tied workspace from its own file (logged), no tie is left on either row, A's alert closes, A answers from it, D from its own"
  );
  // lead r113 (Product/UX's P4 look, S4-3): A's link is the owner's act
  // that ended the tie, now, as the one left: not the copied file's time.
  const settledAt = binding('synth-a')?.boundAt as string;
  t.deepEqual(
    [
      typeof aBoundAt,
      settledAt !== aBoundAt && Date.parse(settledAt) >= beforeF - 1000,
      binding('synth-a'),
      await listedLink('synth-a'),
      moved.json.settled,
    ],
    [
      'string',
      true,
      {
        workspaceSlug: 'synth-ws-a2',
        boundAt: settledAt,
        boundBy: 'owner',
        settled: true,
      },
      [settledAt, true],
      {
        id: 'synth-a',
        workspace: {
          workspaceSlug: 'synth-ws-a2',
          boundAt: settledAt,
          boundBy: 'owner',
          settled: true,
        },
      },
    ],
    "S4-3 (it was verifier-2 r79's Y2, the file's time): A's link is now the owner's, settled, at the time of F's Link, in its file and on its row; F's Link answer says A is linked too"
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [
      await listed(),
      await seen(keys.a.agent, 'synth-ws-a2'),
      await seen(keys.d.agent, 'synth-ws-d2'),
      await seen(f.agent, 'synth-ws-f2'),
      await listedLink('synth-a'),
    ],
    [
      [
        ['synth-a', 'synth-ws-a2', 'owner', null],
        ['synth-d', 'synth-ws-d2', 'owner', null],
        ['synth-f', 'synth-ws-f2', 'owner', null],
      ],
      [200, null, 'Synth A (sample)'],
      [200, null, 'Synth D (sample)'],
      [200, null, 'Synth F (sample)'],
      [settledAt, true],
    ],
    "the same after a restart, A's settled link time too, and settled (the row's “as the only company left set to it”)"
  );
});

/** The owner's list: a company's link time (verifier-2 r79 Y2). */
/** The list's [boundAt, settled] for a company's link, as Companies reads it. */
async function listedLink(id: string) {
  const r = await call('GET', '/api/companies', MAIN_TOKEN);
  const w = (
    r.json.companies as {
      id: string;
      workspace: { boundAt: string; settled?: boolean } | null;
    }[]
  ).find((c) => c.id === id)?.workspace;
  return w ? [w.boundAt, w.settled ?? null] : null;
}

test("verifier-2 r79, lead r113 S4-3: a tie settled by the other company's first call from a free workspace links the one left, settled by that call, now; its alert stays (not an owner's act), and it holds over a restart", async (t) => {
  // A is at synth-ws-a2 (owner), D at synth-ws-d2 (the last test). D gets a
  // byte copy of A's file: a tie of two.
  const aBoundAt = binding('synth-a')?.boundAt;
  await running.close();
  fs.copyFileSync(bindingFile('synth-a'), bindingFile('synth-d'));
  logged.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const rowOf = async (id: string) => {
    const r = await call('GET', '/api/companies', MAIN_TOKEN);
    const x = (
      r.json.companies as {
        id: string;
        workspace: {
          workspaceSlug: string;
          boundBy: string;
          boundAt: string;
        } | null;
        workspaceContest: unknown;
        workspaceRefusal: {
          reason: string;
          lastAt: string;
          tied: boolean;
        } | null;
      }[]
    ).find((c) => c.id === id)!;
    return x;
  };
  // tools r115 (verifier-2 r80 note 2): first a call from a workspace that
  // keeps another company (B's): not the tie's, so a bucket of its own.
  t.deepEqual(
    await seen(keys.a.agent, WS_B),
    [403, 'workspace_has_company', null],
    "A's call from B's workspace is refused: it keeps another company"
  );
  t.deepEqual(
    [
      await seen(keys.a.agent, 'synth-ws-a2'),
      (await agent(keys.a.agent, 'synth-ws-a2')).text.includes(
        'Two companies in Pacioli are set to this RealTimeX workspace'
      ),
      (await rowOf('synth-a')).workspaceContest,
      (await record(keys.a.approver)).open,
    ],
    [
      [403, 'workspace_has_company', null],
      true,
      { workspaceSlug: 'synth-ws-a2', with: ['synth-d'] },
      true,
    ],
    "tied: A's call from its workspace is refused, in words that say two companies are set to it (lead r113 S3), its row names D, and A's alert is up"
  );
  t.deepEqual(
    (
      (await rowOf('synth-a')).workspaceRefusal as unknown as {
        count: number;
        reasons: { reason: string; tied: boolean; count: number }[];
      }
    ).reasons.map((x) => [x.reason, x.tied, x.count]),
    [
      ['workspace_has_company', true, 2],
      ['workspace_has_company', false, 1],
    ],
    'verifier-2 r80 note 2: the two tied calls and the earlier untied one are counted apart, so the tie line counts 2 and the untied one keeps its own line'
  );
  t.equal(
    JSON.parse((await record(keys.a.approver)).text).company.settledAt,
    null,
    "tools r116 (Product/UX's new S3): while the tie stands, A's own record has no settledAt"
  );
  t.deepEqual(
    await seen(keys.d.agent, 'synth-ws-d3'),
    [200, null, 'Synth D (sample)'],
    "D's agent calls from a workspace no company keeps: D is linked there by that first call"
  );
  const a = await rowOf('synth-a');
  const d = await rowOf('synth-d');
  const settled = binding('synth-a');
  t.deepEqual(
    [
      logged.some((l) =>
        l.includes(
          'company synth-d was linked to another workspace, so company synth-a, set to workspace synth-ws-a2 from the same time, is linked to it now, as the only company left (written to its workspace.json)'
        )
      ),
      [
        a.workspace?.workspaceSlug,
        a.workspace?.boundBy,
        a.workspace?.boundAt,
        (a.workspace as { settled?: boolean } | null)?.settled,
      ],
      settled?.boundAt !== aBoundAt,
      [d.workspace?.workspaceSlug, d.workspace?.boundBy],
      [a.workspaceContest, d.workspaceContest],
      await seen(keys.a.agent, 'synth-ws-a2'),
      await seen(keys.d.agent, 'synth-ws-a2'),
    ],
    [
      true,
      ['synth-ws-a2', 'first_call', settled?.boundAt, true],
      true,
      ['synth-ws-d3', 'first_call'],
      [null, null],
      [200, null, 'Synth A (sample)'],
      [403, 'workspace_mismatch', null],
    ],
    "A, the one left, is linked to synth-ws-a2 (logged), settled by D's first call, now (S4-3: not the copied file's time), no tie on either row; A answers from it, D's key there is another workspace's"
  );
  const record1 = await record(keys.a.approver);
  const own = (
    JSON.parse(record1.text) as {
      owner: boolean;
      company: {
        byReason: {
          reason: string;
          lastTied: boolean;
          lastHeldBy: string | null;
          lastWorkspaceSlug: string | null;
        }[];
      };
    }
  ).company.byReason.find((b) => b.reason === 'workspace_has_company');
  t.deepEqual(
    [
      JSON.parse(record1.text).owner,
      own?.lastTied,
      own?.lastHeldBy,
      own?.lastWorkspaceSlug,
      record1.text.includes('synth-ws-a2') || record1.text.includes('synth-d'),
      JSON.parse(record1.text).company.settledAt,
    ],
    [false, true, null, null, false, settled?.boundAt],
    "S3: A's own approver (not the owner) reads that the refusal came from a tie, without the workspace or the other company; tools r116: and since when it is linked as the one left (settledAt)"
  );
  t.deepEqual(
    [
      record1.open,
      a.workspaceRefusal?.reason,
      a.workspaceRefusal?.tied,
      Date.parse(a.workspaceRefusal?.lastAt ?? '') <
        Date.parse(String(settled?.boundAt)),
    ],
    [true, 'workspace_has_company', true, true],
    "A's alert stays (a first call isn't the owner's act); its refusal came from the tie and before the link, so the row says “Before it was linked:” (S4-2)"
  );
  // The record's recent calls (Activity reads them): which of A's
  // has_company refusals came from a tie, before and after a restart.
  const recentTied = async () =>
    (
      JSON.parse((await record(keys.a.approver)).text) as {
        company: { recent: { reason: string; tied: boolean }[] };
      }
    ).company.recent
      .filter((e) => e.reason === 'workspace_has_company')
      .map((e) => e.tied);
  const tiedBefore = await recentTied();
  t.deepEqual(
    [tiedBefore.includes(true), tiedBefore.includes(false)],
    [true, true],
    "A's recent calls include the tied refusal and the untied one"
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const a2 = await rowOf('synth-a');
  const d2 = await rowOf('synth-d');
  t.deepEqual(
    [
      [
        a2.workspace?.workspaceSlug,
        a2.workspace?.boundAt,
        (a2.workspace as { settled?: boolean } | null)?.settled,
      ],
      [d2.workspace?.workspaceSlug, d2.workspace?.boundBy],
      [a2.workspaceContest, d2.workspaceContest],
      await seen(keys.a.agent, 'synth-ws-a2'),
      await seen(keys.d.agent, 'synth-ws-d3'),
      (
        JSON.parse((await record(keys.a.approver)).text) as {
          company: { byReason: { reason: string; lastTied: boolean }[] };
        }
      ).company.byReason
        .filter((b) => b.reason === 'workspace_has_company')
        .map((b) => b.lastTied),
      await recentTied(),
    ],
    [
      ['synth-ws-a2', settled?.boundAt, true],
      ['synth-ws-d3', 'first_call'],
      [null, null],
      [200, null, 'Synth A (sample)'],
      [200, null, 'Synth D (sample)'],
      [true, false],
      tiedBefore,
    ],
    "the same after a restart, its settled time too, and A's record still says which refusal came from a tie (by reason and in its recent calls)"
  );
});

test('tools r122 (lead r121 S3): an archived company holds no workspace: its workspace is free for another company (a stray copy of its file goes); unarchived, it comes back linked to none and doesn’t take it back; the same after a restart', async (t) => {
  const g = await make('synth-g', 'Synth G (sample)');
  keys.g = g;
  // G's folder gets a later copy of B's file: B keeps WS_B, G is a stray.
  const bs = binding('synth-b') as { boundAt: string; workspaceSlug: string };
  await running.close();
  fs.writeFileSync(
    bindingFile('synth-g'),
    JSON.stringify({
      ...bs,
      boundAt: new Date(Date.parse(bs.boundAt) + 60_000).toISOString(),
    }),
    { mode: 0o600 }
  );
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [bs.workspaceSlug, await seen(g.agent, WS_B)],
    [WS_B, [403, 'workspace_has_company', null]],
    'before: B keeps WS_B, so G’s call from it is refused (G’s folder has a stray copy of B’s file)'
  );
  logged.length = 0;
  const archived = await call(
    'POST',
    '/api/companies/synth-b/archive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [
      archived.status,
      fs.existsSync(bindingFile('synth-b')),
      logged.some((l) =>
        l.includes(
          `company synth-b was archived: it holds no workspace now (it was linked to ${WS_B})`
        )
      ),
      await seen(keys.b.agent, WS_B),
      'settled' in (archived.json as Record<string, unknown>),
    ],
    [200, false, true, [401, 'company_token_required', null], false],
    'B archived: its workspace.json goes (logged), and its key is refused; linked alone, its answer settles no one (tools r124)'
  );
  t.deepEqual(
    [
      fs.existsSync(bindingFile('synth-g')),
      logged.some((l) =>
        l.includes(
          `company synth-g's workspace.json named workspace ${WS_B}, which it wasn't linked to: removed as that workspace's link changed`
        )
      ),
    ],
    [false, true],
    'G’s stray copy of B’s file goes too (logged), as at an unlink, so a restart doesn’t link G behind the owner’s back'
  );
  t.deepEqual(
    [
      await seen(g.agent, WS_B),
      binding('synth-g')?.workspaceSlug,
      binding('synth-g')?.boundBy,
    ],
    [[200, null, 'Synth G (sample)'], WS_B, 'first_call'],
    'WS_B is free: G’s first call from it links G there'
  );
  const archiveRow = (await actions()).find(
    ([a]) => a === 'company_archive'
  )?.[1] as Record<string, unknown> | undefined;
  t.deepEqual(
    [
      archiveRow?.id,
      archiveRow?.workspaceReleased,
      archiveRow?.workspaceSettled,
      archiveRow?.workspaceFileKept,
    ],
    ['synth-b', WS_B, null, false],
    'main’s log: the archive says which workspace it freed'
  );
  const replace = await call(
    'POST',
    '/api/companies/synth-b/agent-token/replace',
    MAIN_TOKEN,
    act({ confirm: 'replace' })
  );
  const bind = await call(
    'POST',
    '/api/companies/synth-b/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  t.deepEqual(
    [
      [replace.status, code(replace)],
      [bind.status, code(bind)],
    ],
    [
      [409, 'company_archived'],
      [409, 'company_archived'],
    ],
    'no replace or unbind while archived'
  );
  const back = await call(
    'POST',
    '/api/companies/synth-b/unarchive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [back.status, binding('synth-b'), await seen(keys.b.agent, WS_B)],
    [200, null, [403, 'workspace_has_company', null]],
    'unarchived, B is linked to none and doesn’t take WS_B back  from G'
  );
  t.deepEqual(
    [
      await seen(keys.b.agent, 'synth-ws-b2'),
      binding('synth-b')?.workspaceSlug,
    ],
    [[200, null, 'Synth B (sample)'], 'synth-ws-b2'],
    'B’s first call from a free workspace links it there, as for any unlinked company'
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [
      await seen(g.agent, WS_B),
      await seen(keys.b.agent, 'synth-ws-b2'),
      await seen(keys.b.agent, WS_B),
    ],
    [
      [200, null, 'Synth G (sample)'],
      [200, null, 'Synth B (sample)'],
      [403, 'workspace_mismatch', null],
    ],
    'the same after a restart'
  );
});

test('tools r122 (lead r121 S3): archiving one of two companies set to one workspace links the other to it now, by the owner’s act, as the only company left; its alert stays, in the past tense; unarchived, the archived one doesn’t take it back; the same after a restart', async (t) => {
  // A tie of two: G's folder gets a byte copy of B's file (synth-ws-b2).
  await running.close();
  fs.copyFileSync(bindingFile('synth-b'), bindingFile('synth-g'));
  logged.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const contestOf = async (id: string) =>
    (
      (await call('GET', '/api/companies', MAIN_TOKEN)).json.companies as {
        id: string;
        workspaceContest: unknown;
      }[]
    ).find((c) => c.id === id)?.workspaceContest ?? null;
  t.deepEqual(
    [
      await contestOf('synth-g'),
      await seen(keys.g.agent, 'synth-ws-b2'),
      (await record(keys.g.approver)).open,
    ],
    [
      { workspaceSlug: 'synth-ws-b2', with: ['synth-b'] },
      [403, 'workspace_has_company', null],
      true,
    ],
    'tied: G’s call from synth-ws-b2 is refused and its alert is up'
  );
  logged.length = 0;
  const archiveFrom = Date.now();
  const archived = await call(
    'POST',
    '/api/companies/synth-b/archive',
    MAIN_TOKEN,
    act()
  );
  const settled = binding('synth-g') as {
    workspaceSlug: string;
    boundBy: string;
    boundAt: string;
    settled?: boolean;
    settledByArchiveOf?: string;
  } | null;
  t.deepEqual(
    [
      archived.status,
      fs.existsSync(bindingFile('synth-b')),
      [
        settled?.workspaceSlug,
        settled?.boundBy,
        settled?.settled,
        Date.parse(String(settled?.boundAt)) >= archiveFrom,
        settled?.settledByArchiveOf,
      ],
      logged.some((l) =>
        l.includes(
          'company synth-b was archived, so company synth-g, set to workspace synth-ws-b2 from the same time, is linked to it now, as the only company left (written to its workspace.json)'
        )
      ),
      await contestOf('synth-g'),
      await seen(keys.g.agent, 'synth-ws-b2'),
    ],
    [
      200,
      false,
      ['synth-ws-b2', 'owner', true, true, 'synth-b'],
      true,
      null,
      [200, null, 'Synth G (sample)'],
    ],
    'B archived: G is linked to synth-ws-b2 now, by the owner’s act, as the only company left (logged), its file naming B as the archive that did it; no tie; G’s agent answers from it'
  );
  // tools r124 (lead r122 S3): the archive's answer carries G as Link's
  // does, and the page's row gets the archived company's id (ids only).
  const wsOf = async (id: string) =>
    (
      (await call('GET', '/api/companies', MAIN_TOKEN)).json.companies as {
        id: string;
        workspace: Record<string, unknown> | null;
      }[]
    ).find((c) => c.id === id)?.workspace ?? null;
  t.deepEqual(
    [(archived.json as { settled?: unknown }).settled, await wsOf('synth-g')],
    [{ id: 'synth-g', workspace: settled }, settled],
    'the archive’s answer: settled is G with its link; the list shows G’s link with settledByArchiveOf synth-b'
  );
  t.deepEqual(
    Object.keys(settled ?? {}).sort(),
    ['boundAt', 'boundBy', 'settled', 'settledByArchiveOf', 'workspaceSlug'],
    'the record keeps ids only (no name, no key)'
  );
  const f1 = JSON.parse((await record(keys.g.approver)).text) as {
    company: { open: boolean; settledAt: string | null };
  };
  const archiveRow = (await actions()).find(
    ([a]) => a === 'company_archive'
  )?.[1] as Record<string, unknown> | undefined;
  t.deepEqual(
    [
      f1.company.open,
      f1.company.settledAt,
      archiveRow?.workspaceReleased,
      archiveRow?.workspaceSettled,
    ],
    [true, settled?.boundAt, null, 'synth-g'],
    'G’s alert stays (as after the other company’s first call), with settledAt so the tied refusal reads in the past; main’s log names G as settled'
  );
  const back = await call(
    'POST',
    '/api/companies/synth-b/unarchive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [
      back.status,
      binding('synth-b'),
      await seen(keys.b.agent, 'synth-ws-b2'),
      await contestOf('synth-g'),
    ],
    [200, null, [403, 'workspace_has_company', null], null],
    'unarchived, B is linked to none and doesn’t take synth-ws-b2 back: G keeps it, no tie'
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [
      binding('synth-g')?.boundAt,
      await seen(keys.g.agent, 'synth-ws-b2'),
      await seen(keys.b.agent, 'synth-ws-b2'),
      await contestOf('synth-g'),
      (await wsOf('synth-g'))?.settledByArchiveOf,
    ],
    [
      settled?.boundAt,
      [200, null, 'Synth G (sample)'],
      [403, 'workspace_has_company', null],
      null,
      'synth-b',
    ],
    'the same after a restart, G’s settled time and the archive that settled it too'
  );
  // tools r125 (verifier-2 r87 note 1): readBinding keeps settledByArchiveOf
  // only with settled: true and a company id's shape (a hand-edited or older
  // file); G's file as it was afterwards.
  const kept = fs.readFileSync(bindingFile('synth-g'), 'utf8');
  const readBack = async (file: Record<string, unknown>) => {
    await running.close();
    fs.writeFileSync(bindingFile('synth-g'), JSON.stringify(file));
    running = await startServer({ port: 0, dbPath, newCompany: {} });
    const w = await wsOf('synth-g');
    return [
      w?.workspaceSlug,
      w?.settled ?? null,
      'settledByArchiveOf' in (w ?? {}),
    ];
  };
  const base = {
    workspaceSlug: 'synth-ws-b2',
    boundAt: settled?.boundAt,
    boundBy: 'owner',
  };
  t.deepEqual(
    [
      await readBack({ ...base, settledByArchiveOf: 'synth-b' }),
      await readBack({
        ...base,
        settled: true,
        settledByArchiveOf: 'Not An Id!',
      }),
      await readBack({ ...base, settled: true, settledByArchiveOf: 42 }),
      await readBack({
        ...base,
        settled: true,
        settledByArchiveOf: 'synth-zz',
      }),
    ],
    [
      ['synth-ws-b2', null, false],
      ['synth-ws-b2', true, false],
      ['synth-ws-b2', true, false],
      ['synth-ws-b2', true, true],
    ],
    'a file’s settledByArchiveOf is read only with settled: true and a company id’s shape (no settled, "Not An Id!", a number: left out; synth-zz: kept)'
  );
  await running.close();
  fs.writeFileSync(bindingFile('synth-g'), kept);
  running = await startServer({ port: 0, dbPath, newCompany: {} });
});

test('tools r122 (lead r121 S3): a workspace.json left in an archived folder holds nothing at the boot, and unarchiving removes it, so a restart doesn’t link it', async (t) => {
  const archived = await call(
    'POST',
    '/api/companies/synth-b/archive',
    MAIN_TOKEN,
    act()
  );
  t.equal(archived.status, 200, 'B archived');
  // As if the archive's delete had failed: a file naming G's workspace, from
  // before G's link.
  await running.close();
  fs.writeFileSync(
    bindingFile('synth-b'),
    JSON.stringify({
      workspaceSlug: 'synth-ws-b2',
      boundAt: '2026-01-01T00:00:00.000Z',
      boundBy: 'owner',
    }),
    { mode: 0o600 }
  );
  logged.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [
      await seen(keys.g.agent, 'synth-ws-b2'),
      logged.some((l) => l.includes('synth-b')),
    ],
    [[200, null, 'Synth G (sample)'], false],
    'the boot skips the archived folder: G keeps synth-ws-b2, and nothing is logged about B'
  );
  const back = await call(
    'POST',
    '/api/companies/synth-b/unarchive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [back.status, fs.existsSync(bindingFile('synth-b'))],
    [200, false],
    'unarchiving removes the leftover file'
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [
      binding('synth-b'),
      await seen(keys.g.agent, 'synth-ws-b2'),
      await seen(keys.b.agent, 'synth-ws-b2'),
    ],
    [
      null,
      [200, null, 'Synth G (sample)'],
      [403, 'workspace_has_company', null],
    ],
    'after a restart B is linked to none and G keeps its workspace'
  );
  // companyFolders' marker and the one the boot looks for are the same.
  const { ARCHIVED_FILE } = await import('../companyFolders');
  const { ARCHIVED_MARK } = await import('../workspaceBinding');
  t.equal(ARCHIVED_MARK, ARCHIVED_FILE, 'the archived marker’s name is one');
});

test('tools r123 (verifier-2 r85 note 1): an archive whose workspace.json can’t be removed still frees the workspace at once, without a restart; unarchiving refuses until the file goes, then comes back linked to none', async (t) => {
  const h = await make('synth-h', 'Synth H (sample)');
  const i = await make('synth-i', 'Synth I (sample)');
  const WS_H = 'synth-ws-h';
  t.deepEqual(
    [await seen(h.agent, WS_H), binding('synth-h')?.workspaceSlug],
    [[200, null, 'Synth H (sample)'], WS_H],
    'H’s first call links it to its workspace'
  );
  // A delete that fails: a folder where H's file was (rmSync without
  // recursive refuses a folder on every platform, root or not).
  fs.rmSync(bindingFile('synth-h'));
  fs.mkdirSync(bindingFile('synth-h'));
  logged.length = 0;
  const archived = await call(
    'POST',
    '/api/companies/synth-h/archive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [
      archived.status,
      fs.existsSync(bindingFile('synth-h')),
      logged.some((l) =>
        l.includes(
          "company synth-h was archived, but its workspace.json can't be removed ("
        )
      ),
      logged.some((l) =>
        l.includes(
          `company synth-h was archived: it holds no workspace now (it was linked to ${WS_H})`
        )
      ),
      await seen(h.agent, WS_H),
    ],
    [200, true, true, true, [401, 'company_token_required', null]],
    'H archived although its file stays (both logged); its key is refused'
  );
  t.deepEqual(
    [
      await seen(i.agent, WS_H),
      binding('synth-i')?.workspaceSlug,
      binding('synth-i')?.boundBy,
    ],
    [[200, null, 'Synth I (sample)'], WS_H, 'first_call'],
    'the workspace is free now, not after a restart: I’s first call from it links I there'
  );
  const archiveRow = (await actions()).find(
    ([a, d]) =>
      a === 'company_archive' && (d as Record<string, unknown>).id === 'synth-h'
  )?.[1] as Record<string, unknown> | undefined;
  t.deepEqual(
    [archiveRow?.workspaceReleased, archiveRow?.workspaceFileKept],
    [WS_H, true],
    'main’s log: the archive freed WS_H and says the file stayed'
  );
  const stuck = await call(
    'POST',
    '/api/companies/synth-h/unarchive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [
      stuck.status,
      code(stuck),
      fs.existsSync(path.join(folder('synth-h'), 'archived.json')),
      await seen(h.agent, WS_H),
    ],
    [500, 'workspace_not_saved', true, [401, 'company_token_required', null]],
    'unarchiving while the file can’t go is refused: H stays archived'
  );
  fs.rmdirSync(bindingFile('synth-h'));
  const back = await call(
    'POST',
    '/api/companies/synth-h/unarchive',
    MAIN_TOKEN,
    act()
  );
  t.deepEqual(
    [back.status, binding('synth-h'), await seen(h.agent, WS_H)],
    [200, null, [403, 'workspace_has_company', null]],
    'once it can go, H comes back linked to none, and I keeps WS_H'
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [await seen(i.agent, WS_H), await seen(h.agent, WS_H)],
    [
      [200, null, 'Synth I (sample)'],
      [403, 'workspace_has_company', null],
    ],
    'the same after a restart'
  );
});

test("#83 P4: a folder's stray copy of a workspace's file goes when that workspace's link changes, so a restart doesn't link it there", async (t) => {
  const e = await make('synth-e', 'Synth E (sample)');
  await running.close();
  // E's folder gets a later copy of C's file: C keeps WS_C, E is a stray.
  const cs = binding('synth-c') as { boundAt: string };
  t.equal(
    cs && (cs as { workspaceSlug?: string }).workspaceSlug,
    WS_C,
    'C is linked to its workspace'
  );
  fs.writeFileSync(
    bindingFile('synth-e'),
    JSON.stringify({
      ...cs,
      boundAt: new Date(Date.parse(cs.boundAt) + 60_000).toISOString(),
    }),
    { mode: 0o600 }
  );
  logged.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.ok(
    logged.some((l) =>
      l.includes(
        `company synth-e's workspace.json names workspace ${WS_C}, which synth-c was linked to first: synth-e is taken as linked to none`
      )
    ),
    "the boot logs E's copy"
  );
  const unlinked = await call(
    'POST',
    '/api/companies/synth-c/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  allKeys.push(unlinked.json.agentToken as string);
  t.deepEqual(
    [
      unlinked.status,
      fs.existsSync(bindingFile('synth-c')),
      fs.existsSync(bindingFile('synth-e')),
      logged.some((l) =>
        l.includes(
          `company synth-e's workspace.json named workspace ${WS_C}, which it wasn't linked to: removed as that workspace's link changed`
        )
      ),
    ],
    [200, false, false, true],
    "the owner unlinks C: C's file goes, and E's stray copy too (logged)"
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    [binding('synth-e'), await seen(e.agent, WS_C)],
    [null, [200, null, 'Synth E (sample)']],
    "after a restart E isn't linked to C's old workspace behind the owner's back; its own first call links it, as for any unlinked company"
  );
  const back = await call(
    'POST',
    '/api/companies/synth-e/workspace/unbind',
    MAIN_TOKEN,
    act({ confirm: 'unbind' })
  );
  allKeys.push(back.json.agentToken as string);
  const relinked = await call(
    'POST',
    '/api/companies/synth-c/workspace',
    MAIN_TOKEN,
    act({ workspaceSlug: WS_C })
  );
  keys.c.agent = unlinked.json.agentToken as string;
  t.deepEqual(
    [back.status, relinked.status, await seen(keys.c.agent, WS_C)],
    [200, 200, [200, null, 'Synth C (sample)']],
    'E unlinked; the owner links C back to its workspace (for the helper tests below)'
  );
});

const HELPER = path.resolve(
  __dirname,
  '..',
  '..',
  'plugin',
  'skills',
  'pacioli',
  'scripts',
  'pacioli-call.js'
);
/** The skill's helper, as rtxexec runs it: the key only in its env. */
function helper(
  args: string[],
  env: Record<string, string>
): Promise<{ status: number; stdout: string; stderr: string }> {
  const base = { ...process.env };
  delete base.PACIOLI_AGENT_TOOL_TOKEN;
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [HELPER, ...args],
      // The manifest is over 1 MiB, where execFile stops reading by default.
      { env: { ...base, ...env }, maxBuffer: 64 * 1024 * 1024 },
      (e, stdout, stderr) =>
        resolve({
          status: e ? (typeof e.code === 'number' ? e.code : 1) : 0,
          stdout,
          stderr,
        })
    );
  });
}

test("the skill's helper: the key from the environment only, the company and workspace sent, the key never printed", async (t) => {
  const env = {
    PACIOLI_AGENT_TOOL_TOKEN: keys.c.agent,
    PACIOLI_URL: running.url,
  };
  const ok = await helper(
    ['get_company_context', '--company', 'synth-c', '--workspace', WS_C],
    env
  );
  const wrongWs = await helper(
    ['get_company_context', '--workspace', WS_A],
    env
  );
  const wrongCo = await helper(
    ['get_company_context', '--company', 'synth-a', '--workspace', WS_C],
    env
  );
  const fromEnv = await helper(['get_company_context'], {
    ...env,
    PACIOLI_WORKSPACE: WS_C,
  });
  const tokenFlag = await helper(
    ['get_company_context', '--token', keys.c.agent],
    env
  );
  const noKey = await helper(['get_company_context'], {
    PACIOLI_URL: running.url,
  });
  const badTool = await helper(['../approvals'], env);
  // tools r115: --manifest reads the tool manifest with the key.
  const manifest = await helper(
    ['--manifest', '--company', 'synth-c', '--workspace', WS_C],
    env
  );
  const manifestTool = await helper(['--manifest', 'get_company_context'], env);
  const manifestNoKey = await helper(['--manifest'], {
    PACIOLI_URL: running.url,
  });
  t.deepEqual(
    [
      [manifest.status, /"get_company_context"/.test(manifest.stdout)],
      [
        manifestTool.status,
        /name no tool and no input/.test(manifestTool.stderr),
      ],
      [
        manifestNoKey.status,
        /PACIOLI_AGENT_TOOL_TOKEN is empty/.test(manifestNoKey.stderr),
      ],
    ],
    [
      [0, true],
      [2, true],
      [2, true],
    ],
    "--manifest: C's key reads the manifest (0); with a tool named, or no key in the env: 2, before any call"
  );
  t.deepEqual(
    [
      [ok.status, ok.stdout.includes('Synth C (sample)')],
      [
        wrongWs.status,
        /workspace_has_company|workspace_mismatch/.exec(wrongWs.stdout)?.[0],
      ],
      [wrongCo.status, /company_mismatch/.exec(wrongCo.stdout)?.[0]],
      [fromEnv.status, fromEnv.stdout.includes('Synth C (sample)')],
      [tokenFlag.status, /never an option/.test(tokenFlag.stderr)],
      [noKey.status, /PACIOLI_AGENT_TOOL_TOKEN is empty/.test(noKey.stderr)],
      [badTool.status],
    ],
    [
      [0, true],
      [1, 'workspace_mismatch'],
      [1, 'company_mismatch'],
      [0, true],
      [2, true],
      [2, true],
      [2],
    ],
    "C's key from C's workspace: answered (0); from A's: refused (1); another company named: refused; the workspace from PACIOLI_WORKSPACE; a --token option or no key in the env: refused before any call (2); not a tool name: 2"
  );
  const printed = [
    ok,
    wrongWs,
    wrongCo,
    fromEnv,
    tokenFlag,
    noKey,
    badTool,
    manifest,
    manifestTool,
    manifestNoKey,
  ]
    .map((r) => r.stdout + r.stderr)
    .join('\n');
  t.notOk(printed.includes(keys.c.agent), 'the key never printed');
});

test('the helper (agent-dev r154): a large answer arrives whole; the key is masked, sent only to this computer', async (t) => {
  // A stand-in for Pacioli on loopback: one tool answers 200 KB (more than a
  // pipe takes at once), another echoes the Authorization header it got.
  const big = JSON.stringify({ success: true, result: 'x'.repeat(200_000) });
  const stub = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(
      req.url === '/api/agent-tools/big_answer'
        ? big
        : JSON.stringify({
            success: true,
            result: { authorization: req.headers.authorization ?? null },
          })
    );
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  const port = (stub.address() as { port: number }).port;
  const key = keys.c.agent;
  const env = { PACIOLI_AGENT_TOOL_TOKEN: key };
  try {
    const whole = await helper(
      ['big_answer', '--url', `http://127.0.0.1:${port}`],
      env
    );
    t.deepEqual(
      [whole.status, whole.stdout.length, whole.stdout === `${big}\n`],
      [0, big.length + 1, true],
      '4a: 200 KB through a pipe arrives whole, exit 0'
    );
    const echoed = await helper(
      ['echo_key', '--url', `http://localhost:${port}`],
      env
    );
    t.deepEqual(
      [echoed.status, /"Bearer \[agent key\]"/.test(echoed.stdout)],
      [0, true],
      '4b: an answer that carries the key prints [agent key] (localhost is this computer)'
    );
    const inOption = await helper(['echo_key', `--key=${key}`], env);
    t.deepEqual(
      [inOption.status, inOption.stderr.includes('--key=[agent key]')],
      [2, true],
      '2c: an unknown option with the key in it is masked'
    );
    const away = await Promise.all(
      [
        'http://192.0.2.1:7430',
        'https://127.0.0.1.example.com',
        `http://127.0.0.2:${port}`,
      ].map((url) => helper(['echo_key', '--url', url], env))
    );
    t.deepEqual(
      away.map((r) => [r.status, /on this computer/.test(r.stderr)]),
      [
        [2, true],
        [2, true],
        [2, true],
      ],
      '2b: another host (even 127.0.0.2, or a name that starts 127.0.0.1): 2, before any connection'
    );
    const printed = [whole, echoed, inOption, ...away]
      .map((r) => r.stdout + r.stderr)
      .join('\n');
    t.notOk(printed.includes(key), 'the key is in nothing printed');
  } finally {
    await new Promise((r) => stub.close(r));
  }
});

test("the helper's --manifest (tools r115): a GET of the manifest with the key, the company and workspace; loopback only; the key masked; a refusal exits 1", async (t) => {
  const got: {
    method?: string;
    url?: string;
    authorization?: string;
    company?: string;
    workspace?: string;
    contentType?: string;
    body: string;
  }[] = [];
  let refuse = false;
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += String(d)));
    req.on('end', () => {
      got.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        company: req.headers['x-pacioli-company'] as string | undefined,
        workspace: req.headers['x-pacioli-workspace'] as string | undefined,
        contentType: req.headers['content-type'],
        body,
      });
      res.setHeader('content-type', 'application/json');
      if (refuse) {
        res.statusCode = 401;
        res.end(
          JSON.stringify({
            error: { code: 'company_token_required', message: 'refused' },
          })
        );
        return;
      }
      res.end(
        JSON.stringify({
          tools: [{ name: 'get_company_context' }],
          echoed: req.headers.authorization ?? null,
        })
      );
    });
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  const port = (stub.address() as { port: number }).port;
  const key = keys.c.agent;
  const env = { PACIOLI_AGENT_TOOL_TOKEN: key };
  try {
    const read = await helper(
      [
        '--manifest',
        '--url',
        `http://127.0.0.1:${port}`,
        '--company',
        'synth-c',
        '--workspace',
        WS_C,
      ],
      env
    );
    t.deepEqual(
      [
        read.status,
        got,
        /"echoed":"Bearer \[agent key\]"/.test(read.stdout),
        /get_company_context/.test(read.stdout),
      ],
      [
        0,
        [
          {
            method: 'GET',
            url: '/api/agent-tools',
            authorization: `Bearer ${key}`,
            company: 'synth-c',
            workspace: WS_C,
            contentType: undefined,
            body: '',
          },
        ],
        true,
        true,
      ],
      'a GET of /api/agent-tools, with the key, the company and the workspace, no body; the answer printed with the key masked; 0'
    );
    refuse = true;
    const refused = await helper(
      ['--manifest', '--url', `http://localhost:${port}`],
      env
    );
    t.deepEqual(
      [refused.status, /company_token_required/.test(refused.stdout)],
      [1, true],
      'a refused read prints the answer and exits 1'
    );
    const away = await helper(
      ['--manifest', '--url', 'http://192.0.2.1:7430'],
      env
    );
    t.deepEqual(
      [away.status, /on this computer/.test(away.stderr), got.length],
      [2, true, 2],
      'another host: 2, before any connection (nothing more reached the stub)'
    );
    const printed = [read, refused, away]
      .map((r) => r.stdout + r.stderr)
      .join('\n');
    t.notOk(printed.includes(key), 'the key is in nothing printed');
  } finally {
    await new Promise((r) => stub.close(r));
  }
});

test('the helper (verifier r76 notes 1, 2): a redirect is not followed; a reader that stops early gets no stack trace', async (t) => {
  const big = JSON.stringify({ success: true, result: 'x'.repeat(200_000) });
  let elsewhere = 0;
  const other = http.createServer((req, res) => {
    elsewhere++;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ success: true, result: 'from elsewhere' }));
  });
  await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
  const otherPort = (other.address() as { port: number }).port;
  const stub = http.createServer((req, res) => {
    if (req.url === '/api/agent-tools/moved') {
      res.statusCode = 307;
      res.setHeader(
        'location',
        `http://localhost:${otherPort}/api/agent-tools/moved`
      );
      res.end();
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.end(big);
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  const port = (stub.address() as { port: number }).port;
  const key = keys.c.agent;
  const env = { PACIOLI_AGENT_TOOL_TOKEN: key };
  try {
    const moved = await helper(
      ['moved', '--url', `http://127.0.0.1:${port}`],
      env
    );
    t.deepEqual(
      [
        moved.status,
        moved.stdout,
        /answered with a redirect \(307\)/.test(moved.stderr),
        elsewhere,
      ],
      [1, '', true, 0],
      'note 2: a 307 to another address: 1, nothing printed from there, the other server never called'
    );
    // A reader that takes 10 bytes and closes the pipe (like | head -c 10).
    const base = { ...process.env };
    delete base.PACIOLI_AGENT_TOOL_TOKEN;
    const early = await new Promise<{ status: number | null; stderr: string }>(
      (resolve) => {
        const child = spawn(
          process.execPath,
          [HELPER, 'big_answer', '--url', `http://127.0.0.1:${port}`],
          { env: { ...base, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }
        );
        let stderr = '';
        child.stderr.on('data', (d) => (stderr += String(d)));
        child.stdout.once('data', () => child.stdout.destroy());
        child.on('close', (status) => resolve({ status, stderr }));
      }
    );
    t.deepEqual(
      [early.status, early.stderr],
      [0, ''],
      'note 1: a reader that closes the pipe early: exit 0, nothing on stderr (no EPIPE trace)'
    );
    // tools r116: a reader on a socket (spawned by Node, as RealTimeX does)
    // that closes may give ENOTCONN or ECONNRESET on macOS, not EPIPE; the
    // run above failed once that way. The first write's error is made here
    // with each code, so the check doesn't hang on timing. Any other write
    // error is still a failure, said without a stack trace.
    const failedWrite = (code: string) =>
      new Promise<{ status: number | null; stderr: string }>((resolve) => {
        const preload =
          'data:text/javascript,' +
          encodeURIComponent(
            `const w = process.stdout.write.bind(process.stdout); let once = false;
process.stdout.write = (c, ...a) => {
  if (once) return w(c, ...a);
  once = true;
  const e = Object.assign(new Error('write ${code}'), { code: '${code}' });
  process.nextTick(() => process.stdout.emit('error', e));
  return true;
};`
          );
        const child = spawn(
          process.execPath,
          [
            '--import',
            preload,
            HELPER,
            'big_answer',
            '--url',
            `http://127.0.0.1:${port}`,
          ],
          { env: { ...base, ...env }, stdio: ['ignore', 'ignore', 'pipe'] }
        );
        let stderr = '';
        child.stderr.on('data', (d) => (stderr += String(d)));
        child.on('close', (status) => resolve({ status, stderr }));
      });
    const gone = [];
    for (const code of ['EPIPE', 'ENOTCONN', 'ECONNRESET', 'EIO']) {
      const r = await failedWrite(code);
      gone.push([code, r.status, r.stderr]);
    }
    t.deepEqual(
      gone,
      [
        ['EPIPE', 0, ''],
        ['ENOTCONN', 0, ''],
        ['ECONNRESET', 0, ''],
        ['EIO', 1, 'pacioli-call: write EIO\n'],
      ],
      'tools r116: a reader gone as EPIPE, ENOTCONN or ECONNRESET: exit 0, nothing on stderr; another write error: exit 1, one line'
    );
    t.notOk(
      (moved.stdout + moved.stderr + early.stderr).includes(key) ||
        gone.some((g) => String(g[2]).includes(key)),
      'the key is in nothing printed'
    );
  } finally {
    await new Promise((r) => stub.close(r));
    await new Promise((r) => other.close(r));
  }
});

test('no key is ever in a log, a record, a binding or the owner log', async (t) => {
  const texts = [
    logged.join('\n'),
    ...[
      'main',
      'synth-a',
      'synth-b',
      'synth-c',
      'synth-d',
      'synth-e',
      'synth-f',
    ].map((id) =>
      fs.existsSync(bindingFile(id))
        ? fs.readFileSync(bindingFile(id), 'utf8')
        : ''
    ),
    (await record(keys.a.approver)).text,
    (await record(keys.b.approver)).text,
    (await record(MAIN_TOKEN)).text,
    JSON.stringify(await actions()),
  ];
  const leaks = allKeys.filter((k) => k && texts.some((x) => x.includes(k)));
  t.deepEqual(leaks, [], `none of ${allKeys.length} keys found`);
});

test('before the setup page is done, a first call binds main in the data folder, not in memory only (core-dev r87 note 3)', async (t) => {
  await running.close();
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ws-setup-'));
  try {
    running = await startServer({
      port: 0,
      dbPath: path.join(fresh, 'pacioli.books.db'),
      newCompany: {},
      companySetup: 'page',
    });
    const key = process.env.PACIOLI_AGENT_TOOL_TOKEN as string;
    await agent(key, 'synth-ws-pre');
    const file = path.join(fresh, 'workspace.json');
    t.deepEqual(
      [
        fs.existsSync(file)
          ? (
              JSON.parse(fs.readFileSync(file, 'utf8')) as Record<
                string,
                unknown
              >
            ).workspaceSlug
          : null,
        fs.existsSync(file) ? mode(file) : null,
      ],
      ['synth-ws-pre', '600'],
      "main's binding is in <data folder>/workspace.json, 0600, so the setup's opening reads it back"
    );
    t.deepEqual(
      [
        (await agent(key, 'synth-ws-other')).status,
        code(await agent(key, 'synth-ws-other')),
      ],
      [403, 'workspace_mismatch'],
      'and holds: another workspace is refused'
    );
  } finally {
    await running.close();
    fs.rmSync(fresh, { recursive: true, force: true });
    running = await startServer({ port: 0, dbPath, newCompany: {} });
  }
});

test('close', async (t) => {
  await running.close();
  console.log = out.log;
  console.error = out.error;
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  t.pass('closed');
});
