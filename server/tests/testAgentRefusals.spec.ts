/**
 * #68 (lead tools-task r84/r85; Product/UX S1-1, S3-8): the owner is told
 * when the agent is refused, and can hand it its key.
 *
 * - Refused agent calls are recorded: in the company's record when the
 *   company is known (cashier sign-ins, the approver key sent to the agent
 *   tools, a remote agent's missing or wrong key), in the installation's
 *   when not (`company_token_required`: no key, a key that is no
 *   company's, a refused folder's key). The caller's answer is unchanged.
 * - Only Pacioli's own reasons, times, counts and manifest tool names are
 *   kept: never a token, a digest, the body, the caller's agentId or reason.
 * - Bounded and throttled; kept across a restart in 0600 files; never in a
 *   books file.
 * - GET /api/agent-access: the company's approver sees its record; only
 *   the owner sees the installation's. A keyed agent call resolves the
 *   company's alert; a dismissal is recorded.
 * - POST /api/agent-token and the owner's /api/companies/<id>/agent-token
 *   show an agent token on purpose, recorded, never with the token.
 * - Making or unarchiving the second open company says every agent now
 *   needs its key (agentKeysNowRequired).
 *
 * Synthetic companies only (shared rule 9); the data dir is under the run's
 * temp folder, never ~/.pacioli.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import {
  closeWorkspaceAlert,
  agentRefusalsView,
  agentRefusalWrites,
  dismissAgentRefusals,
  flushAgentRefusals,
  INSTALLATION,
  recordAgentRefusal,
  recordAgentSuccess,
  resetAgentRefusals,
  RING,
  setRefusalClock,
  WRITE_EVERY_MS,
} from '../agentRefusals';
import { setBackupAppRoot } from '../companyArchive';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-refusals-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-refusals-0123456789';
const MAIN_AGENT = 'main-agent-token-for-refusals-0123456789ab';
const WRONG_KEY = 'not-any-company-key-for-refusals-0123456789';
const HALF_AGENT = 'half-folder-agent-token-for-refusals-012345';
const AGENT_ID = 'synthetic-agent-id-r68';
const AGENT_REASON = 'synthetic reason sent by the caller r68';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let cashierToken = '';
let cashierId = '';
let two = { approverToken: '', agentToken: '' };
let three = { approverToken: '', agentToken: '' };

interface Answer {
  status: number;
  text: string;
  json: Record<string, unknown>;
}

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown
): Promise<Answer> {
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
  return { status: res.status, text, json };
}
const code = (r: Answer) =>
  ((r.json.error as { code?: string }) ?? {}).code ?? r.json.code;
/** An agent tool on loopback, with the caller's own agentId and reason. */
const tool = (
  name: string,
  token: string | null,
  body: unknown = { agentId: AGENT_ID, reason: AGENT_REASON }
) => call('POST', `/api/agent-tools/${name}`, token, body);
/** A call meant to answer: get_setup_status takes no fields. */
const read = (token: string | null) => tool('get_setup_status', token, {});
const act = (extra: Record<string, unknown> = {}) => ({
  approverId: 'Synthetic Owner',
  reason: 'Synthetic test of #68',
  ...extra,
});

/** An agent tool call whose Host is not loopback. */
function remoteTool(name: string, token: string | null): Promise<Answer> {
  const { port } = new URL(running.url);
  const body = '{}';
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(port),
        path: `/api/agent-tools/${name}`,
        method: 'POST',
        headers: {
          host: 'example.com',
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c: Buffer) => (text += c.toString()));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            text,
            json: JSON.parse(text || '{}') as Record<string, unknown>,
          })
        );
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

type View = {
  open: boolean;
  count: number;
  last: {
    reason: string;
    code: string;
    tool: string | null;
    companyId: string | null;
  } | null;
  byReason: { reason: string; count: number; companyId: string | null }[];
  keyInUseAt: string | null;
  dismissedAt: string | null;
  recent: {
    reason: string;
    tool: string | null;
    keySent: boolean;
    count: number;
    companyId: string | null;
  }[];
};
async function access(token: string) {
  const r = await call('GET', '/api/agent-access', token);
  return {
    status: r.status,
    text: r.text,
    owner: r.json.owner,
    company: r.json.company as View & { id: string },
    installation: r.json.installation as
      | (View & {
          companies: { id: string; name: string | null; state: string }[];
        })
      | undefined,
  };
}
const byReason = (v: View) =>
  Object.fromEntries(v.byReason.map((b) => [b.reason, b.count]));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const actions = async () =>
  (
    (await call('GET', '/api/approvals/actions', MAIN_TOKEN)).json.actions as {
      action: string;
      detail: Record<string, unknown>;
    }[]
  ).map((a) => [a.action, a.detail]);

/** Every secret and caller text the record must never hold. */
const secrets = () => [
  MAIN_TOKEN,
  MAIN_AGENT,
  WRONG_KEY,
  HALF_AGENT,
  cashierToken,
  two.approverToken,
  two.agentToken,
  three.approverToken,
  three.agentToken,
  AGENT_ID,
  AGENT_REASON,
  'example.com',
];
function leaks(text: string): string[] {
  const out: string[] = [];
  for (const s of secrets().filter(Boolean)) {
    if (text.includes(s)) out.push(s.slice(0, 12));
    if (s.length >= 24 && text.includes(sha(s)))
      out.push(`sha:${s.slice(0, 8)}`);
    if (s.length >= 24 && text.includes(s.slice(0, 16)))
      out.push(`prefix:${s.slice(0, 8)}`);
  }
  return out;
}
const files = () =>
  [
    path.join(dir, 'agent-refusals.json'),
    path.join(dir, 'installation-agent-refusals.json'),
    path.join(dir, 'companies', 'synth-two', 'agent-refusals.json'),
  ].filter((f) => fs.existsSync(f));

const CASHIER_ANSWER = {
  success: false,
  error:
    "This company has cashier sign-ins, so the agent tools need the agent's own token on this machine too (Authorization: Bearer <agent token>). Ask the owner to open Connect your agent in Pacioli; Home shows why.",
  code: 'UNAUTHORIZED',
  details: { reason: 'cashier_sign_ins' },
};
const TOKEN_REQUIRED = {
  error: {
    code: 'company_token_required',
    message:
      "This installation keeps several companies: use the company's own token",
  },
};

test('one company, no cashier: nothing refused, nothing recorded', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  // Made without an agent key, so that "agents always need their key" isn't
  // set, as in a company from before it (issues 363 and 372).
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Synthetic Refusals Main Co',
      country: 'Vietnam',
    },
  });
  await running.close();
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const bare = await read(null);
  const view = await access(MAIN_TOKEN);
  t.deepEqual(
    [
      bare.status,
      view.status,
      view.owner,
      [view.company.id, view.company.open, view.company.count],
      [view.installation?.open, view.installation?.count],
      view.company.keyInUseAt,
      // Issue 372: only that it came, and when.
      files().map((f) => {
        const kept = JSON.parse(fs.readFileSync(f, 'utf8')) as {
          withoutKey: { answered: boolean };
          recent: unknown[];
        };
        return [path.basename(f), kept.withoutKey.answered, kept.recent];
      }),
    ],
    [
      200,
      200,
      true,
      ['main', false, 0],
      [false, 0],
      null,
      [['agent-refusals.json', true, []]],
    ],
    'a keyless loopback call answers as before; no refusal, and its time is kept'
  );
  const asAgent = await call('GET', '/api/agent-access', MAIN_AGENT);
  const bareView = await call('GET', '/api/agent-access', null);
  t.deepEqual(
    [
      [asAgent.status, code(asAgent)],
      [bareView.status, code(bareView)],
    ],
    [
      [403, 'FORBIDDEN'],
      [401, 'UNAUTHORIZED'],
    ],
    "the record is the approver's: the agent token and no token are refused"
  );
});

test('cashier sign-ins: each refused call is recorded for main; the answer is unchanged', async (t) => {
  const made = await call('POST', '/api/till/cashiers', MAIN_TOKEN, {
    fullName: 'Synthetic Cashier',
    ...act(),
  });
  cashierToken = made.json.token as string;
  cashierId = (made.json.cashier as { id: string }).id;
  t.deepEqual(
    [made.status, made.json.agentTokenNowRequired, made.json.agentTokenNote],
    [
      200,
      true,
      "From now on, agents need this company's agent token on this machine too. Show it (POST /api/agent-token) and give it to your agent.",
    ],
    'the first live cashier: the note names the route, no file path'
  );

  // One minute for all six, so the merge below doesn't depend on the time.
  const t0 = Date.now();
  setRefusalClock(() => t0);
  let first: Answer, second: Answer, wrong: Answer;
  let odd: Answer, invoke: Answer, manifest: Answer;
  try {
    first = await tool('get_setup_status', null);
    second = await tool('get_setup_status', null);
    wrong = await tool('get_setup_status', WRONG_KEY);
    odd = await tool('not_a_tool_of_the_manifest', null);
    invoke = await tool('invoke', null);
    // Issue 363: the list read without any key isn't recorded.
    await call('GET', '/api/agent-tools', null);
    manifest = await call('GET', '/api/agent-tools', WRONG_KEY);
  } finally {
    setRefusalClock(null);
  }
  t.deepEqual(
    [first.status, first.json, second.json],
    [401, CASHIER_ANSWER, CASHIER_ANSWER],
    'the caller gets the same 401, details.reason added (agent-dev r85 OK), each time'
  );
  // A recorder that throws (its clock) never reaches the answer.
  setRefusalClock(() => {
    throw new Error('clock broken on purpose');
  });
  let broken: Answer;
  try {
    broken = await tool('get_setup_status', null);
  } finally {
    setRefusalClock(null);
  }
  t.deepEqual(
    [broken.status, broken.json],
    [401, CASHIER_ANSWER],
    'a failing record leaves the answer exactly as it was'
  );

  const view = await access(MAIN_TOKEN);
  const c = view.company;
  t.deepEqual(
    [
      c.open,
      c.count,
      byReason(c),
      c.last && [c.last.reason, c.last.code, c.last.tool],
      [wrong.status, odd.status, invoke.status, manifest.status],
    ],
    [
      true,
      6,
      { cashier_sign_ins: 6 },
      ['cashier_sign_ins', 'UNAUTHORIZED', null],
      [401, 401, 401, 401],
    ],
    'six recorded (the broken one not), one reason, the last the manifest (no tool)'
  );
  t.deepEqual(
    c.recent.map((e) => [e.tool, e.keySent, e.count]),
    [
      [null, true, 1],
      [null, false, 2],
      ['get_setup_status', true, 1],
      ['get_setup_status', false, 2],
    ],
    'recent, newest first: the manifest with a wrong key; the unknown tool and invoke merged (no tool, same minute); the wrong key marked as sent'
  );
});

test('the approver key sent to the agent tools, and a remote bad key, are recorded too (lead r85 Q1)', async (t) => {
  const approver = await tool('get_setup_status', MAIN_TOKEN);
  const remote = await remoteTool('get_setup_status', WRONG_KEY);
  const remoteBare = await remoteTool('get_setup_status', null);
  t.deepEqual(
    [
      [
        approver.status,
        code(approver),
        (approver.json.details as { reason?: string })?.reason,
      ],
      [remote.status, code(remote), remote.json.details],
      [remoteBare.status, code(remoteBare)],
    ],
    [
      [403, 'FORBIDDEN', 'approver_key'],
      [401, 'UNAUTHORIZED', { reason: 'through_web_server' }],
      [401, 'UNAUTHORIZED'],
    ],
    'the answers: the approver key 403, the remote ones 401, each with its reason'
  );
  const c = (await access(MAIN_TOKEN)).company;
  t.deepEqual(
    [
      byReason(c),
      c.last && c.last.reason,
      c.recent[0].keySent,
      c.recent[1].keySent,
    ],
    [
      { cashier_sign_ins: 6, approver_key: 1, remote_bad_key: 2 },
      'remote_bad_key',
      false,
      true,
    ],
    'each in its own bucket; the last is the remote keyless call'
  );
});

test('a keyless success does not resolve the alert; a keyed one does (not over an approver_key refusal); a new refusal starts a new count', async (t) => {
  const revoked = await call(
    'POST',
    `/api/till/cashiers/${cashierId}/revoke`,
    MAIN_TOKEN,
    act()
  );
  const keyless = await read(null);
  const afterKeyless = (await access(MAIN_TOKEN)).company;
  t.deepEqual(
    [
      revoked.status,
      keyless.status,
      afterKeyless.open,
      afterKeyless.keyInUseAt,
    ],
    [200, 200, true, null],
    'cashier revoked: a keyless call answers, and the alert stays up'
  );
  // lead r94: this run has the approver key in it (the test before), so the
  // agent's own key doesn't close it; the owner dismisses it.
  const keyed = await read(MAIN_AGENT);
  const mixed = (await access(MAIN_TOKEN)).company;
  t.deepEqual(
    [keyed.status, mixed.open, typeof mixed.keyInUseAt, mixed.count],
    [200, true, 'string', 9],
    "the agent's key answered, but the run has an approver_key refusal: still up, keyInUseAt set"
  );
  dismissAgentRefusals('main');
  await remoteTool('get_setup_status', WRONG_KEY);
  const remote = (await access(MAIN_TOKEN)).company;
  await read(MAIN_AGENT);
  const after = (await access(MAIN_TOKEN)).company;
  t.deepEqual(
    [
      [remote.open, byReason(remote)],
      [after.open, after.count],
    ],
    [
      [true, { remote_bad_key: 1 }],
      [false, 1],
    ],
    "dismissed; then a run without the approver key: the agent's key resolves it; the episode's count is kept to read"
  );
  await tool('get_setup_status', MAIN_TOKEN);
  const fresh = (await access(MAIN_TOKEN)).company;
  t.deepEqual(
    [fresh.open, fresh.count, byReason(fresh)],
    [true, 1, { approver_key: 1 }],
    'a refusal after it opens a new episode, counted from 1'
  );
});

test('dismissing: the approver, with who and why; recorded; written at once', async (t) => {
  const missing = await call('POST', '/api/agent-access/dismiss', MAIN_TOKEN, {
    scope: 'company',
  });
  const badScope = await call(
    'POST',
    '/api/agent-access/dismiss',
    MAIN_TOKEN,
    act({ scope: 'everything' })
  );
  const asAgent = await call(
    'POST',
    '/api/agent-access/dismiss',
    MAIN_AGENT,
    act({ scope: 'company' })
  );
  const ok = await call(
    'POST',
    '/api/agent-access/dismiss',
    MAIN_TOKEN,
    act({ scope: 'company' })
  );
  const c = (await access(MAIN_TOKEN)).company;
  const onDisk = JSON.parse(
    fs.readFileSync(path.join(dir, 'agent-refusals.json'), 'utf8')
  ) as { dismissedAt?: string };
  t.deepEqual(
    [
      [missing.status, code(missing)],
      [badScope.status, code(badScope)],
      [asAgent.status, code(asAgent)],
      [ok.status, ok.json.scope],
      [c.open, c.dismissedAt === ok.json.dismissedAt],
      onDisk.dismissedAt === ok.json.dismissedAt,
    ],
    [
      [400, 'approver_fields'],
      [400, 'agent_access_fields'],
      [403, 'FORBIDDEN'],
      [200, 'company'],
      [false, true],
      true,
    ],
    'refused without who and why, a scope, or with the agent token; dismissed and on disk'
  );
  const log = await actions();
  t.deepEqual(
    log.filter(([a]) => a === 'agent_refusals_dismissed'),
    [['agent_refusals_dismissed', { scope: 'company', company: 'main' }]],
    "recorded in main's approver log"
  );
});

test("POST /api/agent-token: the company's own agent token, on purpose, recorded without it", async (t) => {
  const noConfirm = await call('POST', '/api/agent-token', MAIN_TOKEN, act());
  const noWho = await call('POST', '/api/agent-token', MAIN_TOKEN, {
    confirm: 'show',
  });
  const asAgent = await call(
    'POST',
    '/api/agent-token',
    MAIN_AGENT,
    act({ confirm: 'show' })
  );
  const bare = await call(
    'POST',
    '/api/agent-token',
    null,
    act({ confirm: 'show' })
  );
  const shown = await call(
    'POST',
    '/api/agent-token',
    MAIN_TOKEN,
    act({ confirm: 'show' })
  );
  t.deepEqual(
    [
      [noConfirm.status, code(noConfirm)],
      [noWho.status, code(noWho)],
      [asAgent.status, code(asAgent)],
      [bare.status, code(bare)],
      [shown.status, shown.json],
    ],
    [
      [400, 'confirm_required'],
      [400, 'approver_fields'],
      [403, 'FORBIDDEN'],
      [401, 'UNAUTHORIZED'],
      [200, { company: 'main', agentToken: MAIN_AGENT }],
    ],
    'confirm and who are required; the approver token only; it answers the agent token'
  );
  const log = await call('GET', '/api/approvals/actions', MAIN_TOKEN);
  t.deepEqual(
    [
      (await actions()).filter(([a]) => a === 'agent_token_shown'),
      log.text.includes(MAIN_AGENT),
    ],
    [[['agent_token_shown', { company: 'main' }]], false],
    'recorded once, never with the token'
  );
});

test("several companies: company_token_required goes in the installation record, the owner's only", async (t) => {
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'synth-two',
    companyName: 'Synthetic Refusals Two Co',
    country: 'Vietnam',
  });
  two = {
    approverToken: made.json.approverToken as string,
    agentToken: made.json.agentToken as string,
  };
  const madeThree = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'synth-three',
    companyName: 'Synthetic Refusals Three Co',
    country: 'Vietnam',
  });
  three = {
    approverToken: madeThree.json.approverToken as string,
    agentToken: madeThree.json.agentToken as string,
  };
  t.deepEqual(
    [
      [made.status, made.json.agentKeysNowRequired],
      [madeThree.status, 'agentKeysNowRequired' in madeThree.json],
    ],
    [
      [200, true],
      [200, false],
    ],
    'the second open company says every agent now needs its key; the third adds nothing'
  );

  const keyless = await tool('get_setup_status', null);
  const unknown = await tool('create_party', WRONG_KEY);
  const odd = await tool('not_a_tool_of_the_manifest', null);
  t.deepEqual(
    [
      [keyless.status, keyless.json],
      [unknown.status, unknown.json],
      [odd.status, odd.json],
    ],
    [
      [401, TOKEN_REQUIRED],
      [401, TOKEN_REQUIRED],
      [401, TOKEN_REQUIRED],
    ],
    "the caller's answer is the server's 401, unchanged: nothing says what was recorded"
  );

  const owner = await access(MAIN_TOKEN);
  const inst = owner.installation as NonNullable<typeof owner.installation>;
  t.deepEqual(
    [
      inst.open,
      byReason(inst),
      inst.recent.map((e) => [e.reason, e.tool, e.keySent]),
      owner.company.open,
    ],
    [
      true,
      { no_key: 2, unknown_key: 1 },
      [
        ['no_key', null, false],
        ['unknown_key', 'create_party', true],
        ['no_key', 'get_setup_status', false],
      ],
      false,
    ],
    "the owner sees it; main's own record is untouched (no company was resolved)"
  );

  const asTwo = await access(two.approverToken);
  t.deepEqual(
    [
      asTwo.status,
      asTwo.owner,
      asTwo.company.id,
      asTwo.company.count,
      'installation' in JSON.parse(asTwo.text),
    ],
    [200, false, 'synth-two', 0, false],
    "another company's approver sees its own record only, never the installation's"
  );
  const twoDismiss = await call(
    'POST',
    '/api/agent-access/dismiss',
    two.approverToken,
    act({ scope: 'installation' })
  );
  t.deepEqual(
    [twoDismiss.status, code(twoDismiss)],
    [403, 'owner_only'],
    "only the owner dismisses the installation's"
  );

  const twoKeyless = await read(two.agentToken);
  const twoApproverKey = await tool('get_setup_status', two.approverToken);
  const twoView = (await access(two.approverToken)).company;
  const mainView = (await access(MAIN_TOKEN)).company;
  t.deepEqual(
    [
      twoKeyless.status,
      twoApproverKey.status,
      [twoView.count, byReason(twoView), typeof twoView.keyInUseAt],
      mainView.count,
    ],
    [200, 403, [1, { approver_key: 1 }, 'string'], 1],
    "synth-two's refusal is in synth-two's record; main's is untouched"
  );
});

test("the owner's /api/companies/<id>/agent-token; an archived company's key is named for the owner", async (t) => {
  const forTwo = await call(
    'POST',
    '/api/companies/synth-two/agent-token',
    MAIN_TOKEN,
    act({ confirm: 'show' })
  );
  const forMain = await call(
    'POST',
    '/api/companies/main/agent-token',
    MAIN_TOKEN,
    act({ confirm: 'show' })
  );
  const twoOwn = await call(
    'POST',
    '/api/agent-token',
    two.approverToken,
    act({ confirm: 'show' })
  );
  const byTwo = await call(
    'POST',
    '/api/companies/main/agent-token',
    two.approverToken,
    act({ confirm: 'show' })
  );
  const noConfirm = await call(
    'POST',
    '/api/companies/synth-two/agent-token',
    MAIN_TOKEN,
    act()
  );
  const unknown = await call(
    'POST',
    '/api/companies/synth-none/agent-token',
    MAIN_TOKEN,
    act({ confirm: 'show' })
  );
  t.deepEqual(
    [
      [forTwo.status, forTwo.json],
      [forMain.status, forMain.json],
      [twoOwn.status, twoOwn.json],
      [byTwo.status, code(byTwo)],
      [noConfirm.status, code(noConfirm)],
      [unknown.status, code(unknown)],
    ],
    [
      [200, { id: 'synth-two', agentToken: two.agentToken }],
      [200, { id: 'main', agentToken: MAIN_AGENT }],
      [200, { company: 'synth-two', agentToken: two.agentToken }],
      [403, 'owner_only'],
      [400, 'confirm_required'],
      [404, 'company_not_found'],
    ],
    "the owner shows any open company's; a company's approver its own only"
  );

  const archived = await call(
    'POST',
    '/api/companies/synth-three/archive',
    MAIN_TOKEN,
    act()
  );
  const archivedShow = await call(
    'POST',
    '/api/companies/synth-three/agent-token',
    MAIN_TOKEN,
    act({ confirm: 'show' })
  );
  const threeCall = await tool('get_setup_status', three.agentToken);
  const owner = await access(MAIN_TOKEN);
  const inst = owner.installation as NonNullable<typeof owner.installation>;
  t.deepEqual(
    [
      archived.status,
      [archivedShow.status, code(archivedShow)],
      [threeCall.status, threeCall.json],
      inst.last && [inst.last.reason, inst.last.companyId],
      inst.companies,
    ],
    [
      200,
      [409, 'company_archived'],
      [401, TOKEN_REQUIRED],
      ['archived_company', 'synth-three'],
      [
        {
          id: 'synth-three',
          name: 'Synthetic Refusals Three Co',
          state: 'archived',
        },
      ],
    ],
    "the archived company's agent: the caller gets the same 401; the owner sees whose it was"
  );
  const log = await call('GET', '/api/approvals/actions', MAIN_TOKEN);
  t.deepEqual(
    [
      (await actions())
        .filter(([a]) => a === 'agent_token_shown')
        .map(([, d]) => d),
      leaks(log.text),
    ],
    [[{ id: 'main' }, { id: 'synth-two' }, { company: 'main' }], []],
    "main's log: the two owner showings and the earlier one (newest first), no token"
  );
});

test('unarchiving back to two open companies says so too', async (t) => {
  const down = await call(
    'POST',
    '/api/companies/synth-two/archive',
    MAIN_TOKEN,
    act()
  );
  const build = path.join(dir, 'build-68');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(
    path.join(build, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test68sha', version: '0.0.68' })
  );
  setBackupAppRoot(build);
  let up: Answer;
  let upThree: Answer;
  try {
    up = await call(
      'POST',
      '/api/companies/synth-two/unarchive',
      MAIN_TOKEN,
      act()
    );
    upThree = await call(
      'POST',
      '/api/companies/synth-three/unarchive',
      MAIN_TOKEN,
      act()
    );
  } finally {
    setBackupAppRoot(path.resolve(__dirname, '..', '..'));
  }
  t.deepEqual(
    [
      down.status,
      [up.status, up.json.agentKeysNowRequired],
      [upThree.status, 'agentKeysNowRequired' in upThree.json],
    ],
    [200, [200, true], [200, false]],
    'one open company became two: agentKeysNowRequired; three: nothing new'
  );
});

test('a restart: the record is read back; a refused folder that never opened is named as such', async (t) => {
  // A folder with an agent token and no company file: read at boot, not opened.
  const half = path.join(dir, 'companies', 'synth-half');
  fs.mkdirSync(half, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(half, 'agent.token'), `${HALF_AGENT}\n`, {
    mode: 0o600,
  });
  const before = await access(MAIN_TOKEN);
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const after = await access(MAIN_TOKEN);
  const strip = (v: View) => ({ ...v, open: undefined });
  t.deepEqual(
    [strip(after.company), after.installation && strip(after.installation)],
    [strip(before.company), before.installation && strip(before.installation)],
    'both records as before the restart'
  );
  const halfCall = await tool('get_setup_status', HALF_AGENT);
  const inst = (await access(MAIN_TOKEN)).installation as NonNullable<
    Awaited<ReturnType<typeof access>>['installation']
  >;
  t.deepEqual(
    [
      [halfCall.status, halfCall.json],
      inst.last && [inst.last.reason, inst.last.companyId],
      inst.companies.find((c) => c.id === 'synth-half'),
    ],
    [
      [401, TOKEN_REQUIRED],
      ['unopened_company', 'synth-half'],
      { id: 'synth-half', name: null, state: 'unopened' },
    ],
    "a folder that didn't open: the same 401; the owner sees which folder"
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const modes = files().map((f) => [
    path.basename(path.dirname(f)) + '/' + path.basename(f),
    (fs.statSync(f).mode & 0o777).toString(8),
  ]);
  t.deepEqual(
    modes,
    [
      [`${path.basename(dir)}/agent-refusals.json`, '600'],
      [`${path.basename(dir)}/installation-agent-refusals.json`, '600'],
      ['synth-two/agent-refusals.json', '600'],
    ],
    "kept 0600: main's and the installation's in the data folder, synth-two's in its folder"
  );
});

test('nothing the caller sent and no token is ever kept or shown', async (t) => {
  const texts = [
    ...files().map((f) => fs.readFileSync(f, 'utf8')),
    (await access(MAIN_TOKEN)).text,
    (await access(two.approverToken)).text,
  ];
  t.deepEqual(
    texts.map(leaks),
    texts.map(() => []),
    'no token, no digest or prefix of one, no agentId, reason or host, in the files or the views'
  );
  const books = fs.readFileSync(dbPath);
  t.deepEqual(
    ['cashier_sign_ins', 'unknown_key', 'remote_bad_key'].map((r) =>
      books.includes(Buffer.from(r))
    ),
    [false, false, false],
    'nothing of the record is in the books file'
  );
});

test('verifier-2 r67: a refusal in the same millisecond as a resolve or a dismissal is kept and shown', async (t) => {
  // Two scopes of their own (folders made for their files), the clock fixed.
  for (const id of ['synth-tie', 'synth-tie-dismiss'])
    fs.mkdirSync(path.join(dir, 'companies', id), {
      recursive: true,
      mode: 0o700,
    });
  const t0 = Date.now() + 10 * WRITE_EVERY_MS;
  let clock = t0;
  setRefusalClock(() => clock);
  const refuse = (id: string) =>
    recordAgentRefusal(id, {
      reason: 'cashier_sign_ins',
      tool: null,
      keySent: false,
    });
  const state = (id: string) => {
    const v = agentRefusalsView(id);
    return [v.open, v.count];
  };
  try {
    // A resolve: a refusal, the agent's keyed call, then a refusal, each in t0.
    refuse('synth-tie');
    recordAgentSuccess('synth-tie', true);
    const resolved = state('synth-tie');
    refuse('synth-tie');
    const tied = state('synth-tie');
    clock = t0 + 1;
    refuse('synth-tie');
    const next = state('synth-tie');
    t.deepEqual(
      [resolved, tied, next],
      [
        [false, 1],
        [true, 1],
        [true, 2],
      ],
      'resolved by the keyed call; the refusal in the same ms after it opens a new episode, and the next one counts it (2, not 1)'
    );

    // V2-6's order: a refusal at t, the keyed call at t+5, a refusal at t+5, one at t+6.
    clock = t0 + 100;
    recordAgentSuccess('synth-tie', true);
    clock = t0 + 200;
    refuse('synth-tie');
    clock = t0 + 205;
    recordAgentSuccess('synth-tie', true);
    const after = state('synth-tie');
    refuse('synth-tie');
    const same = state('synth-tie');
    clock = t0 + 206;
    refuse('synth-tie');
    t.deepEqual(
      [after, same, state('synth-tie')],
      [
        [false, 1],
        [true, 1],
        [true, 2],
      ],
      'V2-6: a keyed call and a refusal in one millisecond: the refusal stands'
    );

    // A dismissal (V2-7's order), in the same millisecond as refusals around it.
    clock = t0 + 300;
    refuse('synth-tie-dismiss');
    dismissAgentRefusals('synth-tie-dismiss');
    const dismissed = state('synth-tie-dismiss');
    refuse('synth-tie-dismiss');
    const sameMs = state('synth-tie-dismiss');
    clock = t0 + 301;
    refuse('synth-tie-dismiss');
    t.deepEqual(
      [dismissed, sameMs, state('synth-tie-dismiss')],
      [
        [false, 1],
        [true, 1],
        [true, 2],
      ],
      'V2-7: a dismissal and a refusal in one millisecond: the refusal stands'
    );
    const v = agentRefusalsView('synth-tie-dismiss');
    t.deepEqual(
      [v.dismissedAt, v.last?.at],
      [new Date(t0 + 301).toISOString(), new Date(t0 + 301).toISOString()],
      'the stamps are ordered: the dismissal 1 ms after the refusal it covered, the next refusal no earlier than it'
    );
  } finally {
    setRefusalClock(null);
  }
});

test('verifier-2 r67: a record read back keeps only what Pacioli writes', async (t) => {
  const folder = path.join(dir, 'companies', 'synth-tamper');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const at = '2026-12-03T10:00:00.000Z';
  fs.writeFileSync(
    path.join(folder, 'agent-refusals.json'),
    JSON.stringify({
      token: MAIN_TOKEN,
      keyInUseAt: 'not a time',
      dismissedAt: null,
      buckets: [
        {
          code: 'made_up_code',
          reason: 'no_key',
          companyId: '../../etc',
          firstAt: at,
          lastAt: at,
          count: 3,
          lastTool: '<img src=x onerror=alert(1)>',
          extra: MAIN_AGENT,
        },
        { reason: 'not_a_reason', firstAt: at, lastAt: at, count: 1 },
        { reason: 'unknown_key', firstAt: at, lastAt: at, count: -4 },
      ],
      recent: [
        {
          at,
          code: 'made_up_code',
          reason: 'no_key',
          tool: 'rm -rf',
          keySent: 'yes',
          companyId: 'Synth-Upper',
          count: 3,
          agentId: AGENT_ID,
        },
      ],
    })
  );
  const view = agentRefusalsView('synth-tamper');
  const text = JSON.stringify(view);
  t.deepEqual(
    [
      view.byReason.map((b) => [
        b.reason,
        b.code,
        b.count,
        b.lastTool,
        b.companyId,
      ]),
      view.recent.map((e) => [
        e.reason,
        e.code,
        e.tool,
        e.keySent,
        e.companyId,
        e.count,
      ]),
      view.keyInUseAt,
      [
        'made_up_code',
        'onerror',
        'rm -rf',
        '../',
        'Synth-Upper',
        'agentId',
      ].filter((x) => text.includes(x)),
      leaks(text),
    ],
    [
      [['no_key', 'company_token_required', 3, null, null]],
      [['no_key', 'company_token_required', null, false, null, 3]],
      null,
      [],
      [],
    ],
    'a tampered file: an unknown reason, a bad count, foreign codes, names, folders and fields are dropped; no token, markup or caller text is shown'
  );
});

test('tools r115 (verifier-2 r80 notes 1, 2): read back, `tied` is kept only on a workspace_has_company and only when true; a new call joins the bucket of its own kind', async (t) => {
  const id = 'synth-tied-edit';
  const folder = path.join(dir, 'companies', id);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const at = '2026-12-03T10:00:00.000Z';
  const later = '2026-12-03T10:05:00.000Z';
  const bucket = (reason: string, lastTied: unknown, lastAt = at) => ({
    reason,
    firstAt: at,
    lastAt,
    count: 1,
    lastTied,
  });
  const entry = (reason: string, tied: unknown) => ({
    at,
    reason,
    tool: null,
    keySent: true,
    count: 1,
    tied,
  });
  // A hand-edited file: `tied` on a mismatch (it would hide that line in a
  // tie), a truthy non-true `tied`, and a real one.
  fs.writeFileSync(
    path.join(folder, 'agent-refusals.json'),
    JSON.stringify({
      keyInUseAt: null,
      dismissedAt: null,
      buckets: [
        bucket('workspace_mismatch', true, later),
        bucket('workspace_has_company', 'yes'),
        bucket('workspace_has_company', true),
      ],
      recent: [
        entry('workspace_mismatch', true),
        entry('workspace_has_company', 1),
        entry('workspace_has_company', true),
      ],
    })
  );
  const kinds = () =>
    agentRefusalsView(id)
      .byReason.map((b) => [b.reason, b.lastTied, b.count])
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  const view = agentRefusalsView(id);
  t.deepEqual(
    [
      kinds(),
      view.recent.map((e) => [e.reason, e.tied]),
      [view.last?.reason, view.last?.tied],
    ],
    [
      [
        ['workspace_has_company', false, 1],
        ['workspace_has_company', true, 1],
        ['workspace_mismatch', false, 1],
      ],
      [
        ['workspace_mismatch', false],
        ['workspace_has_company', false],
        ['workspace_has_company', true],
      ],
      ['workspace_mismatch', false],
    ],
    'W3, W4 kin: a mismatch never reads as tied, nor a has_company whose `tied` is anything but true'
  );
  // Note 2: a new call goes to the bucket of its own kind (tied or not).
  recordAgentRefusal(id, {
    reason: 'workspace_has_company',
    tool: null,
    keySent: true,
    tied: true,
  });
  recordAgentRefusal(id, {
    reason: 'workspace_has_company',
    tool: null,
    keySent: true,
    tied: true,
  });
  recordAgentRefusal(id, {
    reason: 'workspace_has_company',
    tool: null,
    keySent: true,
  });
  t.deepEqual(
    kinds(),
    [
      ['workspace_has_company', false, 2],
      ['workspace_has_company', true, 3],
      ['workspace_mismatch', false, 1],
    ],
    'two tied calls join the tied bucket, an untied one the untied bucket: neither count takes the other’s'
  );
});

test('verifier-2 r68 (V2-13): a tied refusal resolved later stays resolved across a restart', async (t) => {
  // The write condition (lead r88): a keyed call is written when it
  // resolves an alert, including one whose last refusal tied with it.
  fs.mkdirSync(path.join(dir, 'companies', 'synth-tie-restart'), {
    recursive: true,
    mode: 0o700,
  });
  const id = 'synth-tie-restart';
  const t0 = Date.now() + 20 * WRITE_EVERY_MS;
  let clock = t0;
  setRefusalClock(() => clock);
  const refuse = () =>
    recordAgentRefusal(id, {
      reason: 'cashier_sign_ins',
      tool: null,
      keySent: false,
    });
  try {
    // A refusal, the keyed call and a refusal in one millisecond: open, 1.
    refuse();
    recordAgentSuccess(id, true);
    refuse();
    const tied = agentRefusalsView(id);
    // The minute timer writes it: the file has keyInUseAt = the last refusal.
    flushAgentRefusals();
    const onDisk = JSON.parse(
      fs.readFileSync(
        path.join(dir, 'companies', id, 'agent-refusals.json'),
        'utf8'
      )
    ) as { keyInUseAt: string; buckets: { lastAt: string }[] };
    // A later keyed call resolves it; then a restart reads the file back.
    clock = t0 + 50;
    recordAgentSuccess(id, true);
    const resolved = agentRefusalsView(id).open;
    resetAgentRefusals();
    const back = agentRefusalsView(id);
    t.deepEqual(
      [
        [tied.open, tied.count],
        onDisk.keyInUseAt === onDisk.buckets[0]?.lastAt,
        resolved,
        back.open,
        back.keyInUseAt,
      ],
      [[true, 1], true, false, false, new Date(t0 + 50).toISOString()],
      'tied (open, 1) and written so; the later keyed call resolves it, and it is still resolved when read back'
    );

    // V2-11: a keyed call with nothing to resolve is not written.
    clock = t0 + 10 * WRITE_EVERY_MS;
    flushAgentRefusals();
    const before = agentRefusalWrites();
    for (let i = 1; i <= 5; i++) {
      clock += WRITE_EVERY_MS;
      recordAgentSuccess(id, true);
    }
    flushAgentRefusals();
    t.equal(
      agentRefusalWrites() - before,
      0,
      'five keyed calls with nothing to resolve: nothing written'
    );
  } finally {
    setRefusalClock(null);
  }
});

test('lead r88: a stamp from the future is capped when read back; open stays open, closed stays closed', async (t) => {
  // The clock was a day ahead when these were written, then put right.
  const DAY = 24 * 3600_000;
  const ids = [
    'synth-future-dismissed',
    'synth-future-open',
    'synth-future-keyed',
  ];
  for (const id of ids)
    fs.mkdirSync(path.join(dir, 'companies', id), {
      recursive: true,
      mode: 0o700,
    });
  const [dismissed, open, keyed] = ids;
  const t0 = Date.now() + 40 * WRITE_EVERY_MS;
  const at = (n: number) => new Date(n).toISOString();
  let clock = t0;
  setRefusalClock(() => clock);
  const refuse = (id: string) =>
    recordAgentRefusal(id, {
      reason: 'cashier_sign_ins',
      tool: null,
      keySent: false,
    });
  try {
    recordAgentSuccess(open, true); // the key in use at t0, before the jump
    clock = t0 + DAY;
    refuse(dismissed);
    dismissAgentRefusals(dismissed);
    refuse(open);
    refuse(keyed);
    recordAgentSuccess(keyed, true);
    resetAgentRefusals(); // written; read back below

    clock = t0; // put right
    const read = ids.map((id) => {
      const v = agentRefusalsView(id);
      return [v.open, v.count, v.last?.at, v.dismissedAt, v.keyInUseAt];
    });
    t.deepEqual(
      read,
      [
        [false, 1, at(t0), at(t0 + 1), null],
        [true, 1, at(t0), null, at(t0)],
        [false, 1, at(t0), null, at(t0 + 1)],
      ],
      'read back a day early: every stamp capped at the read time; the dismissal and the keyed call stay 1 ms after the refusal they covered'
    );

    clock = t0 + 5;
    refuse(dismissed);
    refuse(keyed);
    clock = t0 + 10;
    recordAgentSuccess(open, true);
    const after = ids.map((id) => {
      const v = agentRefusalsView(id);
      return [v.open, v.count, v.last?.at, v.keyInUseAt];
    });
    t.deepEqual(
      after,
      [
        [true, 1, at(t0 + 5), null],
        [false, 1, at(t0), at(t0 + 10)],
        [true, 1, at(t0 + 5), at(t0 + 1)],
      ],
      'later refusals keep their own time (not a day ahead) and open a new episode; a keyed call resolves at its own time'
    );
  } finally {
    setRefusalClock(null);
  }
});

test("lead r94: an approver_key refusal stays up after the agent's key until it is dismissed; other reasons still clear", async (t) => {
  const ids = ['synth-r94-approver', 'synth-r94-cashier', 'synth-r94-mixed'];
  for (const id of ids)
    fs.mkdirSync(path.join(dir, 'companies', id), {
      recursive: true,
      mode: 0o700,
    });
  const [approver, cashier, mixed] = ids;
  const t0 = Date.now() + 40 * WRITE_EVERY_MS;
  let clock = t0;
  setRefusalClock(() => clock);
  const refuse = (id: string, reason: 'approver_key' | 'cashier_sign_ins') =>
    recordAgentRefusal(id, { reason, tool: null, keySent: true });
  const state = (id: string) => {
    const v = agentRefusalsView(id);
    return [v.open, v.count, v.keyInUseAt !== null];
  };
  try {
    refuse(approver, 'approver_key');
    refuse(cashier, 'cashier_sign_ins');
    refuse(mixed, 'approver_key');
    clock = t0 + 5;
    refuse(mixed, 'cashier_sign_ins');
    clock = t0 + 10;
    for (const id of ids) recordAgentSuccess(id, true);
    const keyed = ids.map(state);
    // Later keyed calls change nothing; a restart reads it back the same.
    clock = t0 + 2 * WRITE_EVERY_MS;
    for (const id of ids) recordAgentSuccess(id, true);
    resetAgentRefusals();
    const back = ids.map(state);
    t.deepEqual(
      [keyed, back],
      [
        [
          [true, 1, true],
          [false, 1, true],
          [true, 2, true],
        ],
        [
          [true, 1, true],
          [false, 1, true],
          [true, 2, true],
        ],
      ],
      "after the agent's key: approver_key still up, cashier_sign_ins resolved, the mixed run still up; the same after a restart"
    );
    // Dismissed, it closes; a later run without it clears with the key again.
    clock = t0 + 3 * WRITE_EVERY_MS;
    dismissAgentRefusals(approver);
    const dismissed = state(approver);
    clock += 10;
    refuse(approver, 'cashier_sign_ins');
    const next = state(approver);
    clock += 10;
    recordAgentSuccess(approver, true);
    const cleared = state(approver);
    // A new approver_key refusal after a resolve opens a run the key can't close.
    clock += 10;
    refuse(cashier, 'approver_key');
    clock += 10;
    recordAgentSuccess(cashier, true);
    const reopened = agentRefusalsView(cashier);
    t.deepEqual(
      [
        dismissed,
        next,
        cleared,
        [reopened.open, reopened.count, reopened.last?.reason],
      ],
      [
        [false, 1, true],
        [true, 1, true],
        [false, 1, true],
        [true, 1, 'approver_key'],
      ],
      'dismissed: closed; a cashier run after it: open, then resolved by the key; a new approver_key run: the key leaves it up'
    );
  } finally {
    setRefusalClock(null);
  }
});

test("issue 414: a person's key sent by the agent stays up after the agent's own key and a workspace act", async (t) => {
  const t0 = Date.now() + 60 * WRITE_EVERY_MS;
  let clock = t0;
  setRefusalClock(() => clock);
  try {
    for (const reason of [
      'approver_key',
      'owner_key',
      'cashier_key',
      'viewer_key',
    ] as const) {
      const id = `synth-414-${reason.replace('_', '-')}`;
      fs.mkdirSync(path.join(dir, 'companies', id), {
        recursive: true,
        mode: 0o700,
      });
      recordAgentRefusal(id, { reason, tool: null, keySent: true });
      clock += 5;
      recordAgentRefusal(id, {
        reason: 'workspace_required',
        tool: null,
        keySent: true,
      });
      clock += 5;
      recordAgentSuccess(id, true);
      const closed = closeWorkspaceAlert(id, 'agent_key_replaced');
      resetAgentRefusals();
      const v = agentRefusalsView(id);
      t.deepEqual(
        [closed, v.open, v.byReason.map((b) => b.reason).sort()],
        [false, true, [reason, 'workspace_required'].sort()],
        reason
      );
      clock += 5;
      dismissAgentRefusals(id);
      t.notOk(agentRefusalsView(id).open, 'until the owner dismisses it');
    }
  } finally {
    setRefusalClock(null);
  }
});

test('lead r97: stamps read back are ISO, a capped one is written back (the ring too); lead r99: an approver_key run closes itself only on a key the launcher made', async (t) => {
  const ids = ['synth-r97-iso', 'synth-r97-key', 'synth-r97-cashier'];
  for (const id of ids)
    fs.mkdirSync(path.join(dir, 'companies', id), {
      recursive: true,
      mode: 0o700,
    });
  const [isoId, keyId, otherId] = ids;
  const recordFile = (id: string) =>
    path.join(dir, 'companies', id, 'agent-refusals.json');
  const keyFile = (id: string) =>
    path.join(dir, 'companies', id, 'approver.token');
  const KEY_TEXT = `synth-r97-approver-${'7c'.repeat(16)}`;
  const t0 = Math.floor((Date.now() + 60 * WRITE_EVERY_MS) / 1000) * 1000;
  let clock = t0;
  setRefusalClock(() => clock);
  const at = (n: number) => new Date(n).toISOString();
  const setKeyTime = (file: string, n: number) =>
    fs.utimesSync(file, new Date(n), new Date(n));
  const savedKeyFile = process.env.PACIOLI_APPROVER_TOKEN_FILE;
  const logged: string[] = [];
  const log = console.log;
  // Seen and passed on (tape reports through console.log too).
  console.log = (...a: unknown[]) => {
    logged.push(a.map(String).join(' '));
    log(...a);
  };
  try {
    // verifier-2 r69 notes 1–3: a hand-made file, stamps in another date
    // format, a bucket and a ring entry from the future.
    const past = t0 - 3600_000;
    const future = t0 + 24 * 3600_000;
    fs.writeFileSync(
      recordFile(isoId),
      JSON.stringify({
        buckets: [
          {
            reason: 'cashier_sign_ins',
            firstAt: new Date(past).toUTCString(),
            lastAt: at(future),
            count: 3,
          },
        ],
        recent: [
          { at: at(future), reason: 'cashier_sign_ins', count: 1 },
          {
            at: new Date(past).toUTCString(),
            reason: 'cashier_sign_ins',
            count: 2,
          },
        ],
        keyInUseAt: null,
        dismissedAt: null,
      }),
      { mode: 0o600 }
    );
    resetAgentRefusals();
    const writesBefore = agentRefusalWrites();
    const v = agentRefusalsView(isoId);
    const written = agentRefusalWrites() - writesBefore;
    const onDisk = JSON.parse(fs.readFileSync(recordFile(isoId), 'utf8')) as {
      buckets: { firstAt: string; lastAt: string }[];
      recent: { at: string }[];
    };
    resetAgentRefusals();
    const again = agentRefusalsView(isoId);
    const writtenAgain = agentRefusalWrites() - writesBefore - written;
    t.deepEqual(
      [
        [v.firstAt, v.byReason[0]?.lastAt, v.recent.map((e) => e.at)],
        written,
        [
          onDisk.buckets[0]?.firstAt,
          onDisk.buckets[0]?.lastAt,
          onDisk.recent.map((e) => e.at),
        ],
        [again.byReason[0]?.lastAt, again.recent.map((e) => e.at)],
        writtenAgain,
      ],
      [
        [at(past), at(t0), [at(t0), at(past)]],
        1,
        [at(past), at(t0), [at(t0), at(past)]],
        [at(t0), [at(t0), at(past)]],
        0,
      ],
      'read back: every stamp in ISO, the future ones capped (the ring’s too), and written back so; the next restart reads that and writes nothing'
    );

    // lead r97 item 5, narrowed by lead r99: an approver_key run closes
    // itself only when the record is first read after a start at which the
    // launcher made main a new key (PACIOLI_APPROVER_TOKEN_CREATED_AT), after
    // the run's last refusal. A key file's time doesn't count any more.
    const refuse = (id: string, reason: 'approver_key' | 'cashier_sign_ins') =>
      recordAgentRefusal(id, { reason, tool: null, keySent: true });
    const state = (id: string) => {
      const s = agentRefusalsView(id);
      return [s.open, s.dismissedBy];
    };
    const created = (n: number | null) => {
      if (n === null) delete process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT;
      else process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT = at(n);
    };
    // A further company: its key file newer than the refusal (touched, or
    // written by hand) doesn't close it, nor does a new key made for main.
    fs.writeFileSync(keyFile(keyId), `${KEY_TEXT}\n`, { mode: 0o600 });
    setKeyTime(keyFile(keyId), t0);
    clock = t0 + 10_000;
    refuse(keyId, 'approver_key');
    resetAgentRefusals();
    const noReplacement = state(keyId);
    setKeyTime(keyFile(keyId), t0 + 20_000);
    created(t0 + 22_000);
    clock = t0 + 25_000;
    resetAgentRefusals();
    const furtherNewerFile = state(keyId);
    created(null);
    // main: its key file touched after the refusal: still up.
    const mainKey = path.join(dir, 'synth-r97-main-approver.token');
    fs.writeFileSync(mainKey, `${KEY_TEXT}\n`, { mode: 0o600 });
    process.env.PACIOLI_APPROVER_TOKEN_FILE = mainKey;
    clock = t0 + 30_000;
    refuse('main', 'approver_key');
    setKeyTime(mainKey, t0 + 40_000);
    clock = t0 + 45_000;
    resetAgentRefusals();
    const mainTouched = state('main');
    // A new-key stamp from before the run's last refusal (a stale one).
    created(t0 + 20_000);
    resetAgentRefusals();
    const mainStale = state('main');
    // The launcher made a new key at this start: closed, kept so.
    created(t0 + 44_000);
    resetAgentRefusals();
    const mainReplaced = state('main');
    const mainOnDisk = (
      JSON.parse(
        fs.readFileSync(path.join(dir, 'agent-refusals.json'), 'utf8')
      ) as { dismissedBy?: string }
    ).dismissedBy;
    created(null);
    resetAgentRefusals();
    const mainStillClosed = state('main');
    // The agent then sends the new key: a new run, which stays up.
    clock = t0 + 50_000;
    refuse('main', 'approver_key');
    resetAgentRefusals();
    const mainNewRun = state('main');
    // Another reason's run isn't closed by a new key.
    dismissAgentRefusals('main');
    clock = t0 + 55_000;
    refuse('main', 'cashier_sign_ins');
    created(t0 + 58_000);
    clock = t0 + 60_000;
    resetAgentRefusals();
    const mainOtherReason = state('main');
    created(null);
    resetAgentRefusals();
    const records = [isoId, keyId, otherId]
      .filter((id) => fs.existsSync(recordFile(id)))
      .map((id) => fs.readFileSync(recordFile(id), 'utf8'))
      .concat(fs.readFileSync(path.join(dir, 'agent-refusals.json'), 'utf8'));
    t.deepEqual(
      [
        noReplacement,
        furtherNewerFile,
        mainTouched,
        mainStale,
        mainReplaced,
        mainOnDisk,
        mainStillClosed,
        mainNewRun,
        mainOtherReason,
      ],
      [
        [true, null],
        [true, null],
        [true, 'approver'],
        [true, 'approver'],
        [false, 'key_replaced'],
        'key_replaced',
        [false, 'key_replaced'],
        [true, 'key_replaced'],
        [true, 'approver'],
      ],
      'a restart: still up; a further company’s newer key file (or main’s new key) doesn’t close its run; main’s touched key file doesn’t, nor a new-key stamp older than the last refusal; a key the launcher made after it closes it as key_replaced (kept so, and on the next start without a new key); the agent’s new key opens a run that stays; another reason’s run isn’t closed'
    );
    t.deepEqual(
      [
        logged.filter((l) => l.includes('approver key was replaced')).length,
        logged.some((l) => l.includes(KEY_TEXT)),
        records.some((r) => r.includes(KEY_TEXT) || r.includes('7c7c7c7c')),
      ],
      [1, false, false],
      'the close is logged once, and the key is never in the log or the record'
    );
  } finally {
    console.log = log;
    setRefusalClock(null);
    delete process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT;
    if (savedKeyFile === undefined)
      delete process.env.PACIOLI_APPROVER_TOKEN_FILE;
    else process.env.PACIOLI_APPROVER_TOKEN_FILE = savedKeyFile;
  }
});

test('verifier-2 r72: a new key stamped between two leaks keeps the alert up; a cap alone is written back', async (t) => {
  const ids = ['synth-r73-ring', 'synth-r73-loose'];
  for (const id of ids)
    fs.mkdirSync(path.join(dir, 'companies', id), {
      recursive: true,
      mode: 0o700,
    });
  const [ringId, looseId] = ids;
  const recordFile = (id: string) =>
    path.join(dir, 'companies', id, 'agent-refusals.json');
  // Ten minutes past the earlier tests' stamps, so main's run starts here.
  const t0 =
    Math.floor((Date.now() + 60 * WRITE_EVERY_MS + 600_000) / 1000) * 1000;
  let clock = t0;
  setRefusalClock(() => clock);
  const at = (n: number) => new Date(n).toISOString();
  try {
    // V1 (lead r99's rule): main's agent sent the old key, a new key was
    // stamped, and the agent sent the old key again after it. That stamp is
    // newer than the first leak but not the last, so the alert stays.
    clock = t0;
    dismissAgentRefusals('main');
    clock = t0 + 10_000;
    recordAgentRefusal('main', {
      reason: 'approver_key',
      tool: null,
      keySent: true,
    });
    process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT = at(t0 + 15_000);
    clock = t0 + 20_000;
    recordAgentRefusal('main', {
      reason: 'approver_key',
      tool: null,
      keySent: true,
    });
    clock = t0 + 25_000;
    resetAgentRefusals();
    const between = agentRefusalsView('main');
    delete process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT;
    t.deepEqual(
      [
        between.open,
        between.dismissedBy,
        between.byReason.map((b) => [b.reason, b.count]),
      ],
      [true, 'approver', [['approver_key', 2]]],
      'a new key stamped after the first approver-key refusal but before the last: the alert stays up after the restart (the close goes by the last)'
    );

    // V2: every stamp already ISO, one ring entry from the future: the cap
    // alone is written back, and the next restart reads it, writing nothing.
    const past = t0 - 3600_000;
    fs.writeFileSync(
      recordFile(ringId),
      JSON.stringify({
        buckets: [
          {
            reason: 'cashier_sign_ins',
            firstAt: at(past),
            lastAt: at(past + 1000),
            count: 2,
          },
        ],
        recent: [
          { at: at(t0 + 24 * 3600_000), reason: 'cashier_sign_ins', count: 1 },
          { at: at(past), reason: 'cashier_sign_ins', count: 1 },
        ],
        keyInUseAt: null,
        dismissedAt: null,
      }),
      { mode: 0o600 }
    );
    clock = t0 + 30_000;
    resetAgentRefusals();
    const before = agentRefusalWrites();
    const v = agentRefusalsView(ringId);
    const written = agentRefusalWrites() - before;
    const bytes = fs.readFileSync(recordFile(ringId));
    const ring = (
      JSON.parse(bytes.toString('utf8')) as { recent: { at: string }[] }
    ).recent.map((e) => e.at);
    const mtime = fs.statSync(recordFile(ringId)).mtimeMs;
    clock = t0 + 40_000;
    resetAgentRefusals();
    agentRefusalsView(ringId);
    const writtenAgain = agentRefusalWrites() - before - written;
    t.deepEqual(
      [
        v.recent.map((e) => e.at),
        written,
        ring,
        writtenAgain,
        fs.readFileSync(recordFile(ringId)).equals(bytes),
        fs.statSync(recordFile(ringId)).mtimeMs === mtime,
      ],
      [
        [at(t0 + 30_000), at(past)],
        1,
        [at(t0 + 30_000), at(past)],
        0,
        true,
        true,
      ],
      'an all-ISO record whose only change is a capped ring entry is written back; the next restart is byte-identical, the file untouched'
    );

    // verifier-2 r72 note 2: a bare number isn't a stamp (Date.parse reads
    // "1" as 2001); a full date in another format still is.
    fs.writeFileSync(
      recordFile(looseId),
      JSON.stringify({
        buckets: [
          {
            reason: 'cashier_sign_ins',
            firstAt: '1',
            lastAt: '2026',
            count: 1,
          },
          {
            reason: 'remote_bad_key',
            firstAt: at(past),
            lastAt: new Date(past + 1000).toUTCString(),
            count: 1,
          },
        ],
        recent: [
          { at: '12', reason: 'cashier_sign_ins', count: 1 },
          { at: at(past), reason: 'remote_bad_key', count: 1 },
        ],
        keyInUseAt: '2001',
        dismissedAt: null,
      }),
      { mode: 0o600 }
    );
    resetAgentRefusals();
    const loose = agentRefusalsView(looseId);
    t.deepEqual(
      [
        loose.byReason.map((b) => [b.reason, b.lastAt]),
        loose.recent.map((e) => [e.reason, e.at]),
        loose.keyInUseAt,
      ],
      [
        [['remote_bad_key', at(past + 1000)]],
        [['remote_bad_key', at(past)]],
        null,
      ],
      'read back: "1", "2026", "12" and "2001" are not stamps (their bucket, entry and keyInUseAt dropped); a full date in another format is kept, in ISO'
    );
  } finally {
    setRefusalClock(null);
    delete process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT;
  }
});

test("lead r113: the tool manifest read without a key is refused but not recorded as the agent's; with a wrong key, or a tool call without one, it is", async (t) => {
  const counts = async () => {
    const inst = (await access(MAIN_TOKEN)).installation as NonNullable<
      Awaited<ReturnType<typeof access>>['installation']
    >;
    const b = byReason(inst) as Record<string, number>;
    return [b.no_key ?? 0, b.unknown_key ?? 0];
  };
  const before = await counts();
  const bare = await call('GET', '/api/agent-tools', null);
  const blank = await call('GET', '/api/agent-tools/', null);
  const afterBare = await counts();
  const wrong = await call('GET', '/api/agent-tools', WRONG_KEY);
  const afterWrong = await counts();
  const keyless = await tool('get_setup_status', null);
  const afterTool = await counts();
  const getTool = await call('GET', '/api/agent-tools/get_setup_status', null);
  const afterGetTool = await counts();
  const postManifest = await call('POST', '/api/agent-tools', null, {});
  const afterPostManifest = await counts();
  t.deepEqual(
    [
      [getTool.status, code(getTool)],
      [postManifest.status, code(postManifest)],
      afterGetTool,
      afterPostManifest,
    ],
    [
      [405, 'method_not_allowed'],
      [405, 'method_not_allowed'],
      afterTool,
      afterTool,
    ],
    'a tool read with GET, or the manifest with POST, is answered 405 before any key is checked, and recorded nowhere (so the manifest check needs no more than GET and no tool)'
  );
  t.deepEqual(
    [
      [bare.status, code(bare)],
      [blank.status, code(blank)],
      [wrong.status, code(wrong)],
      [keyless.status, code(keyless)],
    ],
    [
      [401, 'company_token_required'],
      [401, 'company_token_required'],
      [401, 'company_token_required'],
      [401, 'company_token_required'],
    ],
    'each is refused as before, with several companies open'
  );
  t.deepEqual(
    [afterBare, afterWrong, afterTool],
    [before, [before[0], before[1] + 1], [before[0] + 1, before[1] + 1]],
    "the keyless manifest reads (with or without the slash) add nothing to the owner's record; a wrong key on it adds an unknown key; a keyless tool call adds no key"
  );
});

test('bounded and throttled, whatever the rate', async (t) => {
  let clock = Date.now() + 2 * WRITE_EVERY_MS;
  setRefusalClock(() => clock);
  try {
    const writes = agentRefusalWrites();
    const tools = ['get_setup_status', 'create_party', 'not_a_tool', 'invoke'];
    const reasons = ['no_key', 'unknown_key', 'archived_company'] as const;
    for (let i = 0; i < 10_000; i++) {
      clock += 7_000; // spread over ~19 hours
      recordAgentRefusal(INSTALLATION, {
        reason: reasons[i % 3],
        tool: tools[i % 4],
        keySent: i % 2 === 0,
        companyId: i % 3 === 2 ? `synth-${i % 50}` : null,
      });
    }
    const view = agentRefusalsView(INSTALLATION);
    const written = agentRefusalWrites() - writes;
    t.ok(
      // 3 reasons, 50 archived ids, and the two folders named earlier.
      view.byReason.length <= 3 + 50 + 2 && view.recent.length === RING,
      `10,000 refusals: ${view.byReason.length} buckets, a ring of ${view.recent.length}`
    );
    t.ok(
      written <= Math.ceil((10_000 * 7_000) / WRITE_EVERY_MS) + 1 &&
        written < 10_000 / 5,
      `written ${written} times, at most once per ${WRITE_EVERY_MS / 1000} s`
    );
    const same = agentRefusalWrites();
    for (let i = 0; i < 1_000; i++)
      recordAgentRefusal(INSTALLATION, {
        reason: 'no_key',
        tool: null,
        keySent: true,
      });
    t.deepEqual(
      [
        agentRefusalWrites() - same,
        agentRefusalsView(INSTALLATION).recent[0].count,
      ],
      [0, 1_000],
      'a burst within one minute: no write, one merged entry'
    );
  } finally {
    setRefusalClock(null);
  }
});

test('close', async (t) => {
  await running.close();
  resetAgentRefusals();
  // verifier-2 r67 note 1: its own temp data folder, not left behind.
  fs.rmSync(dir, { recursive: true, force: true });
  process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.pass('closed');
});
