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
let keysC = { approver: '', agent: '' };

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
  workspaceRefusal?: {
    reason: string;
    count: number;
    firstAt?: string;
    lastAt: string;
    reasons?: {
      reason: string;
      count: number;
      firstAt: string;
      lastAt: string;
    }[];
  } | null;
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
  keysC = c;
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

/** The company's alert as its approver reads it: [open, dismissedBy]. */
async function alertOf(approver: string) {
  const r = await call('GET', '/api/agent-access', approver);
  const c = r.json.company as { open: boolean; dismissedBy?: string | null };
  return [c.open, c.dismissedBy ?? null];
}
const owner = (p: string, extra: Record<string, unknown> = {}) =>
  call('POST', `/api/companies/${p}`, MAIN_TOKEN, act(extra));

test("#83 P4 (Product/UX on 727d3146): the flag's count spans its reasons, so it says since when", async (t) => {
  const t0 = Date.now();
  t.deepEqual(
    await agent(keys.b.agent, WS_A),
    [403, 'workspace_mismatch'],
    "B's key from A's workspace"
  );
  await new Promise((r) => setTimeout(r, 20));
  const t1 = Date.now();
  t.deepEqual(
    await agent(keys.b.agent),
    [403, 'workspace_required'],
    'then naming none'
  );
  const r = await call('GET', '/api/companies', MAIN_TOKEN);
  const b = (r.json.companies as Listed[]).find((x) => x.id === 'synth-b')!;
  const first = Date.parse(b.workspaceRefusal?.firstAt ?? '');
  t.deepEqual(
    [
      b.workspaceRefusal?.reason,
      b.workspaceRefusal?.count,
      first >= t0 - 1000 && first < t1,
      first <= Date.parse(b.workspaceRefusal?.lastAt ?? ''),
    ],
    ['workspace_mismatch', 2, true, true],
    "B's row: the worse reason, both counted, since the first of them (the mismatch's time)"
  );
  // lead r113 (Product/UX's release check): the episode keeps its told
  // reason, so each reason also comes with its own count and times.
  t.deepEqual(
    await agent(keys.b.agent),
    [403, 'workspace_required'],
    'naming none again'
  );
  const again = await call('GET', '/api/companies', MAIN_TOKEN);
  const b2 = (again.json.companies as Listed[]).find(
    (x) => x.id === 'synth-b'
  )!;
  const rs = b2.workspaceRefusal?.reasons ?? [];
  t.deepEqual(
    [
      b2.workspaceRefusal?.reason,
      b2.workspaceRefusal?.count,
      rs.map((x) => [x.reason, x.count]),
      Date.parse(rs[0]?.firstAt) === first,
      Date.parse(rs[1]?.firstAt) >= t1 &&
        Date.parse(rs[1]?.lastAt) >= Date.parse(rs[1]?.firstAt),
      rs[0]?.lastAt === b2.workspaceRefusal?.lastAt,
    ],
    [
      'workspace_mismatch',
      3,
      [
        ['workspace_mismatch', 1],
        ['workspace_required', 2],
      ],
      true,
      true,
      true,
    ],
    "B's reasons: the told one first with its own count and time, then naming none with its two"
  );
});

test("#83 P4 (S3-4): an owner's Replace, Link or Unlink closes that company's workspace alert; a later refusal opens it again", async (t) => {
  // A's alert is up (workspace_required, the last test but one).
  const replaced = await owner('synth-a/agent-token/replace', {
    confirm: 'replace',
  });
  t.equal(replaced.status, 200, "the owner replaces A's agent key");
  keys.a.agent = replaced.json.agentToken as string;
  allKeys.push(keys.a.agent);
  t.deepEqual(
    [await alertOf(keys.a.approver), (await flags()).rows['synth-a']],
    [
      [false, 'agent_key_replaced'],
      [WS_A, null, null],
    ],
    "A's alert closes, by the owner's Replace; its flag goes"
  );
  t.deepEqual(
    await agent(keys.a.agent, WS_B),
    [403, 'workspace_mismatch'],
    "A's new key from B's workspace"
  );
  t.deepEqual(
    [await alertOf(keys.a.approver), (await flags()).rows['synth-a']],
    [
      [true, 'agent_key_replaced'],
      [WS_A, 'workspace_mismatch', 1],
    ],
    'a later refusal opens it again, counted from then'
  );
  // C (unlinked) was refused from A's workspace: the owner links it.
  const linked = await owner('synth-c/workspace', {
    workspaceSlug: 'synth-ws-flag-c',
  });
  t.deepEqual(
    [
      linked.status,
      await alertOf(keysC.approver),
      (await flags()).rows['synth-c'],
    ],
    [200, [false, 'workspace_linked'], ['synth-ws-flag-c', null, null]],
    "the owner's Link closes C's alert"
  );
  // B's alert is up (the last test): the owner unlinks B.
  const unlinked = await owner('synth-b/workspace/unbind', {
    confirm: 'unbind',
  });
  allKeys.push(unlinked.json.agentToken as string);
  t.deepEqual(
    [
      unlinked.status,
      await alertOf(keys.b.approver),
      (await flags()).rows['synth-b'],
    ],
    [200, [false, 'workspace_unlinked'], [null, null, null]],
    "the owner's Unlink closes B's alert"
  );
  const listed = (await flags()).text;
  t.deepEqual(
    allKeys.filter((k) => k && listed.includes(k)),
    [],
    'no key in the list'
  );
});

test('#83 P4 (S3-4): an alert that also has the approver key sent stays up after the owner replaces the agent key', async (t) => {
  // A's alert is up (a mismatch); now its approver key goes to the tools.
  t.deepEqual(
    (await agent(keys.a.approver, WS_A))[0],
    403,
    "A's approver key sent to the agent tools"
  );
  const replaced = await owner('synth-a/agent-token/replace', {
    confirm: 'replace',
  });
  keys.a.agent = replaced.json.agentToken as string;
  allKeys.push(keys.a.agent);
  t.deepEqual(
    [replaced.status, await alertOf(keys.a.approver)],
    [200, [true, 'agent_key_replaced']],
    "the alert stays up: a new agent key doesn't answer a sent approver key"
  );
});

test('lead r113: three reasons in one run: the told one first, then the others latest first, each with its own count', async (t) => {
  const listed = async () =>
    (await call('GET', '/api/companies', MAIN_TOKEN)).json
      .companies as (Listed & {
      workspace: { workspaceSlug: string } | null;
    })[];
  const held = (await listed()).find((c) => c.workspace)?.workspace
    ?.workspaceSlug as string;
  const e = await make('synth-e', 'Synth E (sample)');
  const pause = () => new Promise((r) => setTimeout(r, 20));
  const calls = [
    await agent(e.agent, held),
    (await pause(), await agent(e.agent, 'synth-ws-flag-e')),
    (await pause(), await agent(e.agent, 'synth-ws-flag-x')),
    (await pause(), await agent(e.agent)),
  ];
  const r = (await listed()).find((c) => c.id === 'synth-e')!;
  t.deepEqual(
    [
      typeof held,
      calls,
      r.workspaceRefusal?.reason,
      r.workspaceRefusal?.count,
      (r.workspaceRefusal?.reasons ?? []).map((x) => [
        x.reason,
        x.count,
        (x as { tied?: boolean }).tied,
      ]),
      (r.workspaceRefusal as { tied?: boolean } | undefined)?.tied,
    ],
    [
      'string',
      [
        [403, 'workspace_has_company'],
        [200, null],
        [403, 'workspace_mismatch'],
        [403, 'workspace_required'],
      ],
      'workspace_mismatch',
      3,
      [
        ['workspace_mismatch', 1, false],
        ['workspace_required', 1, false],
        ['workspace_has_company', 1, false],
      ],
      false,
    ],
    'E: from a held workspace (before its first call), linked by its first call, then from another, then naming none: told the mismatch (the worse and later), then naming none (latest), then the held one'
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
