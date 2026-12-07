/**
 * #83 P3 (lead r106, r108): a further company's workspace refusal reaches
 * only its own approver, who can't replace or unlink its agent key. The
 * owner's list (`GET /api/companies`, main's approver token) flags it on
 * the company: `workspaceRefusal: { reason, count, lastAt }` while that
 * company's alert is up, `null` otherwise. No slug, no key; a further
 * company's own list has no such field.
 *
 * Synthetic companies and workspace slugs only (shared rule 9); the data
 * folder is under the run's temp folder, never ~/.pacioli.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { setBackupAppRoot } from '../companyArchive';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-wsflag-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-wsflag-0123456789abcd';
const MAIN_AGENT = 'main-agent-token-for-wsflag-0123456789abcdef';
const WS_A = 'synth-ws-flag-a';
const WS_B = 'synth-ws-flag-b';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
const keys = {
  a: { approver: '', agent: '' },
  b: { approver: '', agent: '' },
};
const allKeys: string[] = [MAIN_TOKEN, MAIN_AGENT];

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
/** [status, code] of the agent's read of its company, from a workspace. */
async function agent(key: string, ws?: string) {
  const r = await call(
    'POST',
    '/api/agent-tools/get_company_context',
    key,
    {},
    ws === undefined ? {} : { 'x-pacioli-workspace': ws }
  );
  return [r.status, code(r) ?? null];
}
const act = (extra: Record<string, unknown> = {}) => ({
  approverId: 'Synthetic Owner',
  reason: 'Synthetic test of #83 P3',
  ...extra,
});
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
interface Listed {
  id: string;
  workspace?: { workspaceSlug: string } | null;
  workspaceRefusal?: { reason: string; count: number; lastAt: string } | null;
}
/** The owner's list: id → [linked workspace, flag reason, flag count]. */
async function flags() {
  const r = await call('GET', '/api/companies', MAIN_TOKEN);
  return {
    text: r.text,
    rows: Object.fromEntries(
      (r.json.companies as Listed[]).map((c) => [
        c.id,
        [
          c.workspace?.workspaceSlug ?? null,
          c.workspaceRefusal?.reason ?? null,
          c.workspaceRefusal?.count ?? null,
        ],
      ])
    ),
    lastAt: Object.fromEntries(
      (r.json.companies as Listed[]).map((c) => [
        c.id,
        c.workspaceRefusal?.lastAt ?? null,
      ])
    ),
  };
}

test('setup: main and two further companies, each linked by its first call', async (t) => {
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
  t.deepEqual(
    [await agent(keys.a.agent, WS_A), await agent(keys.b.agent, WS_B)],
    [
      [200, null],
      [200, null],
    ],
    'each company linked to its own workspace by its first call'
  );
  t.deepEqual(
    (await flags()).rows,
    {
      main: [null, null, null],
      'synth-a': [WS_A, null, null],
      'synth-b': [WS_B, null, null],
    },
    'no refusal: no flag on any row'
  );
});

test("a further company's workspace refusal is flagged on the owner's row, without the slug it came from; its own approver's list has no flag", async (t) => {
  const tried = [
    await agent(keys.a.agent, WS_B),
    await agent(keys.a.agent, WS_B),
    await agent(keys.a.agent),
  ];
  t.deepEqual(
    tried,
    [
      [403, 'workspace_mismatch'],
      [403, 'workspace_mismatch'],
      [403, 'workspace_required'],
    ],
    "A's key: twice from B's workspace, once with none"
  );
  const f = await flags();
  t.deepEqual(
    f.rows,
    {
      main: [null, null, null],
      'synth-a': [WS_A, 'workspace_mismatch', 3],
      'synth-b': [WS_B, null, null],
    },
    "A's row: another workspace (the worse one, over a later call that named none), all three counted; the others: none"
  );
  t.ok(
    typeof f.lastAt['synth-a'] === 'string' &&
      !Number.isNaN(Date.parse(f.lastAt['synth-a'] as string)),
    'with when it last happened'
  );
  const own = await call('GET', '/api/companies', keys.a.approver);
  t.deepEqual(
    [
      own.json.owner,
      (own.json.companies as Listed[]).map((c) => [
        c.id,
        'workspaceRefusal' in c,
        'workspace' in c,
      ]),
    ],
    [false, [['synth-a', false, false]]],
    "A's own approver's list: its company only, with no workspace and no flag (P1: those are the owner's)"
  );
  t.deepEqual(
    allKeys.filter((k) => k && (f.text.includes(k) || own.text.includes(k))),
    [],
    'no key in either list'
  );
});

test('a workspace keeping another company: flagged on that company; a dismissal clears the flag; a call naming none alone is flagged as that', async (t) => {
  const c = await make('synth-c', 'Synth C (sample)');
  t.deepEqual(
    await agent(c.agent, WS_A),
    [403, 'workspace_has_company'],
    "C (not linked yet): its key from A's workspace"
  );
  t.deepEqual(
    [(await flags()).rows['synth-c'], (await flags()).rows['synth-b']],
    [
      [null, 'workspace_has_company', 1],
      [WS_B, null, null],
    ],
    "C's row: a workspace that keeps another company (C stays unlinked); B's: none"
  );
  const dismissed = await call(
    'POST',
    '/api/agent-access/dismiss',
    keys.a.approver,
    act({ scope: 'company', approverKind: 'human' })
  );
  t.equal(dismissed.status, 200, "A's approver dismisses A's alert");
  t.deepEqual(
    (await flags()).rows['synth-a'],
    [WS_A, null, null],
    "A's flag goes with its alert"
  );
  t.deepEqual(
    await agent(keys.a.agent),
    [403, 'workspace_required'],
    "A's key again, naming no workspace"
  );
  t.deepEqual(
    (await flags()).rows['synth-a'],
    [WS_A, 'workspace_required', 1],
    'a new run: a call that named none, flagged as that'
  );
  t.deepEqual(
    await agent(keys.a.agent, WS_A),
    [200, null],
    "A's key from its own workspace still answers"
  );
  t.deepEqual(
    (await flags()).rows['synth-a'],
    [WS_A, 'workspace_required', 1],
    'and the flag stays until the alert is dismissed (a workspace refusal stays up)'
  );
});

test('close', async (t) => {
  await running.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  t.pass('closed');
});
