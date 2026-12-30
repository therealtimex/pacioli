/**
 * #46 P2 (lead tools-task r43, r46, r47): a second company in one
 * installation, on a real server over a scratch data dir.
 *
 * - The owner (`main`'s approver token) makes a company; its folder and
 *   tokens are private; any other token can't make one.
 * - Routes that take no token still answer with two companies (/health
 *   200, naming none).
 * - A token is one company's: the session, the list, a view and an agent
 *   tool answer from that company's own file.
 * - Until each company signs with its own token, only main decides and
 *   posts.
 * - Work outside a request is refused once two companies are open.
 * - A restart opens the company folders again; a half-made one is listed
 *   as broken.
 *
 * Synthetic companies only (shared rule 9); the data dir is under the
 * run's temp folder, never ~/.pacioli.
 */
import BetterSQLite3 from 'better-sqlite3';
import { spawn } from 'child_process';
import { Fyo } from 'fyo';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import {
  agentToken,
  approverToken,
  describeApproval,
  getApproval,
} from '../../agent-tools/approvals';
import { runInCompany } from '../../agent-tools/companyContext';
import { setArchiveWaitMs, setBackupAppRoot } from '../companyArchive';
import { handleAgentToolsRequest } from '../../agent-tools/http';
import { serialized } from '../../agent-tools/invoke';
import { companies } from '../companies';
import { openCompanyFolder } from '../companyFolders';

const repoRoot = path.resolve(__dirname, '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-companies-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-companies-0123456789';
const MAIN_AGENT = 'main-agent-token-for-companies-0123456789ab';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let acme = { approverToken: '', agentToken: '' };

/**
 * Lead (2026-12-06, suite on 1f73b024 at load ~80): the server closes an
 * idle keep-alive socket after its keepAliveTimeout (5 s), and a slow step
 * between two calls (opening a company file) can make fetch reuse it just
 * as it closes: "fetch failed", ECONNRESET or UND_ERR_SOCKET, before any
 * answer. A read (GET, or a get_/list_ agent tool) is then sent once more,
 * on a new socket; a write never is, so nothing can happen twice.
 */
const RESET_CODES = ['ECONNRESET', 'UND_ERR_SOCKET', 'EPIPE'];
function resentOnReset(method: string, p: string, err: unknown) {
  const code = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  const read =
    method === 'GET' || /^\/api\/agent-tools\/(get|list)_\w+$/.test(p);
  return read && typeof code === 'string' && RESET_CODES.includes(code);
}

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
  const send = () =>
    fetch(`${running.url}${p}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  let res: Response;
  try {
    res = await send();
  } catch (err) {
    if (!resentOnReset(method, p, err)) throw err;
    res = await send();
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // the page or an asset
  }
  return { status: res.status, json };
}
/**
 * An agent tool call whose Host is not loopback (agent-dev r90): fetch
 * always sends the loopback Host, which skips the agent-token compare.
 */
function remoteTool(
  name: string,
  token: string | null
): Promise<{ status: number; json: Record<string, unknown> }> {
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
            json: JSON.parse(text || '{}') as Record<string, unknown>,
          })
        );
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}
const code = (r: { json: Record<string, unknown> }) =>
  ((r.json.error as { code?: string }) ?? {}).code ?? r.json.code;
const tool = (name: string, token: string | null, input: unknown) =>
  call('POST', `/api/agent-tools/${name}`, token, input);

test('companies: a one-company server (main)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Main Test Co', country: 'Vietnam' },
  });
  const session = await call('GET', '/api/session', MAIN_TOKEN);
  t.deepEqual(
    [session.status, (session.json.company as { id: string; name: string }).id],
    [200, 'main'],
    'the session: main'
  );
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    [
      list.json.owner,
      (list.json.companies as { id: string }[]).map((c) => c.id),
    ],
    [true, ['main']],
    'the owner sees main only'
  );
  const health = await call('GET', '/health');
  t.equal(
    health.json.companyName,
    'Main Test Co',
    'health names the one company'
  );

  // verifier-2 r49 note 1 / agent-dev r90: a Host that isn't loopback.
  const wrong = await remoteTool(
    'get_setup_status',
    'a-wrong-bearer-0123456789abcdef'
  );
  t.deepEqual(
    [wrong.status, wrong.json.code],
    [401, 'UNAUTHORIZED'],
    'one company, env agent token set, non-loopback Host, a wrong bearer: 401 UNAUTHORIZED'
  );
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  try {
    const none = await remoteTool('get_setup_status', null);
    t.deepEqual(
      [none.status, /restricted to localhost/.test(String(none.json.error))],
      [403, true],
      'one company, no agent token, non-loopback Host, no bearer: 403 "restricted to localhost"'
    );
  } finally {
    process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  }
});

test('companies (lead, 2026-12-06): a read whose kept-alive socket was reset is sent once more; a write never is', async (t) => {
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  let resets = 0;
  globalThis.fetch = (async (
    url: string | URL | Request,
    init?: RequestInit
  ) => {
    sent.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`);
    if (resets > 0) {
      resets--;
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('read ECONNRESET'), {
          code: 'ECONNRESET',
        }),
      });
    }
    return realFetch(url as RequestInfo, init);
  }) as typeof fetch;
  try {
    resets = 1;
    const session = await call('GET', '/api/session', MAIN_TOKEN);
    resets = 1;
    const status = await tool('get_setup_status', MAIN_AGENT, {});
    t.deepEqual(
      [session.status, status.status, sent],
      [
        200,
        200,
        [
          'GET /api/session',
          'GET /api/session',
          'POST /api/agent-tools/get_setup_status',
          'POST /api/agent-tools/get_setup_status',
        ],
      ],
      'a GET and a get_ tool: reset once, sent again, answered'
    );
    sent.length = 0;
    resets = 1;
    let error: unknown = null;
    try {
      await tool('create_party', MAIN_AGENT, {
        idempotencyKey: 'flake-pin-1',
        agentId: 'flake-pin',
        reason: 'never sent',
        name: 'Never Made',
        role: 'Customer',
      });
    } catch (e) {
      error = e;
    }
    t.deepEqual(
      [String(error), sent],
      ['TypeError: fetch failed', ['POST /api/agent-tools/create_party']],
      'a write: the reset is the test\u2019s error, sent once only'
    );
    resets = 2;
    error = null;
    try {
      await call('GET', '/api/session', MAIN_TOKEN);
    } catch (e) {
      error = e;
    }
    t.equal(
      String(error),
      'TypeError: fetch failed',
      'a read reset twice: the error, not a loop'
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('companies: the owner makes a second company; its folder and tokens are private', async (t) => {
  const bad = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'main',
    companyName: 'X',
    country: 'Vietnam',
  });
  t.deepEqual(
    [bad.status, code(bad)],
    [400, 'company_id'],
    'the id "main" is refused'
  );
  // #107/#98 (core r95): a type without a pack yet, or of another country,
  // is refused before the company's folder is made.
  for (const [organizationType, words] of [
    // #116 (116-1) and #112 (task 112): micro and household have their
    // packs now; #113 C1 (core r139): the cooperative is a preview on
    // TT133's chart, so no Vietnamese type waits on a pack.
    ['c-corp', 'not an organization type for Vietnam'],
  ]) {
    const typed = await call('POST', '/api/companies', MAIN_TOKEN, {
      id: 'acme-typed',
      companyName: 'Vi Mô',
      country: 'Vietnam',
      organizationType,
    });
    const error = (typed.json.error ?? {}) as { message?: string };
    t.deepEqual(
      [typed.status, code(typed), String(error.message).includes(words)],
      [400, 'company_fields', true],
      `organizationType ${organizationType}: 400 company_fields (${String(
        error.message
      )})`
    );
    t.notOk(
      fs.existsSync(path.join(dir, 'companies', 'acme-typed')),
      `organizationType ${organizationType}: no folder left behind`
    );
  }
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'acme-vn',
    companyName: 'Công ty Tách Biệt',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'made');
  acme = {
    approverToken: made.json.approverToken as string,
    agentToken: made.json.agentToken as string,
  };
  t.ok(
    acme.approverToken.length >= 32 && acme.agentToken.length >= 32,
    'two tokens, shown once'
  );
  t.notEqual(acme.approverToken, acme.agentToken);
  const folder = path.join(dir, 'companies', 'acme-vn');
  const mode = (p: string) => (fs.statSync(p).mode & 0o777).toString(8);
  t.deepEqual(
    [
      mode(folder),
      mode(path.join(folder, 'approver.token')),
      mode(path.join(folder, 'agent.token')),
      fs.existsSync(path.join(folder, 'pacioli.books.db')),
    ],
    ['700', '600', '600', true],
    'its own folder 0700, tokens 0600, its own company file'
  );
  t.equal(
    fs.readFileSync(path.join(folder, 'approver.token'), 'utf8').trim(),
    acme.approverToken,
    'the token in its folder'
  );
  const again = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'acme-vn',
    companyName: 'Again',
    country: 'Vietnam',
  });
  t.deepEqual(
    [again.status, code(again)],
    [409, 'company_exists'],
    'not twice'
  );
  const byAcme = await call('POST', '/api/companies', acme.approverToken, {
    id: 'acme-two',
    companyName: 'Hai',
    country: 'Vietnam',
  });
  t.deepEqual(
    [byAcme.status, code(byAcme)],
    [403, 'owner_only'],
    "acme's approver token can't make a company (lead r43)"
  );
  const byAgent = await call('POST', '/api/companies', acme.agentToken, {
    id: 'acme-three',
    companyName: 'Ba',
    country: 'Vietnam',
  });
  t.equal(byAgent.status, 403, 'nor an agent token');
});

test('companies: with two, the routes that take no token still answer, naming none', async (t) => {
  const health = await call('GET', '/health');
  t.deepEqual(
    [health.status, health.json.companies, health.json.companyName],
    [200, 2, undefined],
    '/health 200, no name'
  );
  const apiHealth = await call('GET', '/api/health');
  t.deepEqual(
    [apiHealth.status, apiHealth.json.company, apiHealth.json.companies],
    [200, null, 2],
    '/api/health 200, company null'
  );
  for (const p of [
    '/api',
    '/api/sign-in-help',
    '/api/setup',
    '/api/setup/company',
  ])
    t.notEqual(
      (await call('GET', p)).status,
      401,
      `${p}: not refused for a token`
    );
});

test('companies: a token is one company: session, list, a view, an agent tool', async (t) => {
  const s = await call('GET', '/api/session', acme.approverToken);
  t.deepEqual(
    [s.status, s.json.company],
    [
      200,
      {
        id: 'acme-vn',
        name: 'Công ty Tách Biệt',
        currency: 'VND',
        country: 'vn',
        // #84 (core2 r105 item 1): its zone, its country's (r106: setup
        // stores none that wasn't given).
        timeZone: 'Asia/Ho_Chi_Minh',
        timeZoneSource: 'country',
      },
    ],
    "acme's session"
  );
  const own = await call('GET', '/api/companies', acme.approverToken);
  t.deepEqual(
    [own.json.owner, (own.json.companies as { id: string }[]).map((c) => c.id)],
    [false, ['acme-vn']],
    "acme's token lists only acme (lead r43)"
  );
  const all = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    (all.json.companies as { id: string; name: string }[]).map((c) => [
      c.id,
      c.name,
    ]),
    [
      ['main', 'Main Test Co'],
      ['acme-vn', 'Công ty Tách Biệt'],
    ],
    'the owner lists both'
  );
  // A view answers from the token's company's own file.
  const viewAcme = await call('GET', '/api/view/company', acme.approverToken);
  const viewMain = await call('GET', '/api/view/company', MAIN_TOKEN);
  t.ok(
    JSON.stringify(viewAcme.json).includes('Công ty Tách Biệt') &&
      !JSON.stringify(viewAcme.json).includes('Main Test Co') &&
      JSON.stringify(viewMain.json).includes('Main Test Co'),
    "/api/view/company: acme's under acme's token, main's under main's"
  );
  // So does an agent tool.
  const status = await tool('get_setup_status', acme.agentToken, {});
  t.equal(
    ((status.json.result as { company?: { name?: string } })?.company ?? {})
      .name,
    'Công ty Tách Biệt',
    "get_setup_status under acme's agent token: acme"
  );
  const noToken = await tool('get_setup_status', null, {});
  t.deepEqual(
    [noToken.status, code(noToken)],
    [401, 'company_token_required'],
    'no token, two companies: refused, never main'
  );
  const approverOnTools = await tool(
    'get_setup_status',
    acme.approverToken,
    {}
  );
  // agent-dev r89 note 1: http.ts reads the approver token with
  // approverToken(), the request's company's; the refusal is that one.
  const notOnTools =
    /approver token is not accepted on the agent-tools surface/;
  t.deepEqual(
    [
      approverOnTools.status,
      notOnTools.test(String(approverOnTools.json.error)),
    ],
    [403, true],
    "acme's approver token is no agent credential (refused as an approver token)"
  );
  const mainApproverOnTools = await tool('get_setup_status', MAIN_TOKEN, {});
  t.deepEqual(
    [
      mainApproverOnTools.status,
      notOnTools.test(String(mainApproverOnTools.json.error)),
    ],
    [403, true],
    "nor main's, with two companies open"
  );
  const mismatch = await call(
    'GET',
    '/api/session',
    acme.approverToken,
    undefined,
    {
      'x-pacioli-company': 'main',
    }
  );
  t.deepEqual(
    [mismatch.status, code(mismatch)],
    [403, 'company_mismatch'],
    "acme's token naming main: 403"
  );
});

const acmeFile = () =>
  path.join(dir, 'companies', 'acme-vn', 'pacioli.books.db');
let seq = 0;

/** An agent tool call that must succeed; its result. */
async function ok(token: string, name: string, input: Record<string, unknown>) {
  const r = await tool(name, token, {
    idempotencyKey: `p3-call-${++seq}`,
    agentId: 'p3-agent',
    reason: '#46 P3 test',
    ...input,
  });
  if (!r.json.success)
    throw new Error(
      `${name}: ${r.status} ${String(code(r))} ${JSON.stringify(r.json).slice(
        0,
        300
      )}`
    );
  return r.json.result as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A journal entry draft; every company here is Vietnamese (one chart). */
const draft = async (token: string, ref: string) =>
  (
    await ok(token, 'create_draft_journal_entry', {
      date: '2026-06-15',
      referenceNumber: ref,
      userRemark: ref,
      lines: [
        { account: '6422', debit: '1000' },
        { account: '4111', credit: '1000' },
      ],
    })
  ).name as string;

const requestApproval = async (
  token: string,
  name: string,
  action?: 'cancel'
) =>
  (
    await ok(token, 'request_approval', {
      schemaName: 'JournalEntry',
      name,
      ...(action ? { action } : {}),
    })
  ).approval.id as string;

async function decide(approverToken: string, id: string) {
  const r = await call('POST', `/api/approvals/${id}/decide`, approverToken, {
    decision: 'approve',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'Checked; OK to post.',
  });
  if (!r.json.success)
    throw new Error(`decide ${id}: ${r.status} ${String(code(r))}`);
  return r;
}

const restart = async () => {
  running = await startServer({ port: 0, dbPath, newCompany: {} });
};

/** Copies one row as stored, from one company file to another (server closed). */
function copyRow(from: string, to: string, table: string, name: string) {
  const src = new BetterSQLite3(from, { readonly: true });
  const dst = new BetterSQLite3(to);
  try {
    const row = src
      .prepare(`SELECT * FROM "${table}" WHERE name = ?`)
      .get(name) as Record<string, unknown>;
    const names = Object.keys(row);
    dst
      .prepare(
        `INSERT INTO "${table}" (${names
          .map((n) => `"${n}"`)
          .join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
      )
      .run(...names.map((n) => row[n]));
  } finally {
    src.close();
    dst.close();
  }
}

function deleteRow(file: string, table: string, name: string) {
  const db = new BetterSQLite3(file);
  try {
    db.prepare(`DELETE FROM "${table}" WHERE name = ?`).run(name);
  } finally {
    db.close();
  }
}

/** What a company's file holds: ledger rows, and whether a draft is posted (core-dev-2's r50 note). */
async function written(id: string, name: string) {
  const fyo = companies()
    .find((c) => c.id === id)!
    .fyo()!;
  const rows = await fyo.db.count('AccountingLedgerEntry');
  const doc = (await fyo.db.get('JournalEntry', name, 'submitted')) as {
    submitted?: number | boolean;
  };
  return { rows, submitted: !!doc.submitted };
}

/** A draft in each company with the same name and content: the later one catches up. */
async function sameDraft(tokenA: string, tokenB: string, ref: string) {
  let a = await draft(tokenA, ref);
  let b = await draft(tokenB, ref);
  const n = (x: string) => Number(/(\d+)$/.exec(x)?.[1]);
  for (let i = 0; a !== b && i < 20; i++)
    if (n(a) < n(b)) a = await draft(tokenA, ref);
    else b = await draft(tokenB, ref);
  if (a !== b) throw new Error(`no common draft name (${a}, ${b})`);
  return a;
}

test("companies (#46 P3, lead r49/r52): one company's decision copied into another's file opens there and is refused at posting, both ways", async (t) => {
  // main-signed into acme: main decides its draft; acme has the same draft
  // (same name, same content) and no approval of that id.
  const first = await sameDraft(MAIN_AGENT, acme.agentToken, 'P3-CROSS-1');
  const mainId = await requestApproval(MAIN_AGENT, first);
  await decide(MAIN_TOKEN, mainId);
  await running.close();
  copyRow(dbPath, acmeFile(), 'AgentApproval', mainId);
  await restart();
  const listed = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    (listed.json.companies as { id: string }[]).map((c) => c.id),
    ['main', 'acme-vn'],
    "acme's file holds main's approved decision, and acme opens (2b dropped)"
  );
  const acmeBefore = await written('acme-vn', first);
  const intoAcme = await tool('submit_document', acme.agentToken, {
    idempotencyKey: 'p3-cross-acme',
    agentId: 'p3-agent',
    reason: '#46 P3 test',
    schemaName: 'JournalEntry',
    name: first,
  });
  t.deepEqual(
    [
      intoAcme.json.code,
      /signature or stored snapshot does not verify/.test(
        String(intoAcme.json.error)
      ),
    ],
    ['APPROVAL_INVALID', true],
    "main's decision in acme's file: refused at acme's posting, APPROVAL_INVALID"
  );
  t.deepEqual(
    [await written('acme-vn', first), acmeBefore.submitted],
    [acmeBefore, false],
    `nothing written in acme: ${acmeBefore.rows} ledger rows still, ${first} still a draft`
  );
  const viewInAcme = await call(
    'GET',
    `/api/approvals/${mainId}`,
    acme.approverToken
  );
  t.equal(
    (viewInAcme.json.approval as { effectiveStatus?: string })?.effectiveStatus,
    'invalid',
    "acme's approver sees it as invalid"
  );
  const mainPosts = await ok(MAIN_AGENT, 'submit_document', {
    schemaName: 'JournalEntry',
    name: first,
  });
  t.ok(mainPosts, "control: in main's own file the same decision posts");

  // acme-signed into main: the copy above is removed first (its id is the
  // one acme's own approvals would take next); acme decides a draft main
  // also has, under an id main hasn't used.
  await running.close();
  deleteRow(acmeFile(), 'AgentApproval', mainId);
  await restart();
  const second = await sameDraft(MAIN_AGENT, acme.agentToken, 'P3-CROSS-2');
  let acmeId = await requestApproval(acme.agentToken, first);
  while (
    Number(/(\d+)$/.exec(acmeId)?.[1]) <= Number(/(\d+)$/.exec(mainId)?.[1])
  )
    acmeId = await requestApproval(
      acme.agentToken,
      await draft(acme.agentToken, `P3-FILL-${seq}`)
    );
  acmeId = await requestApproval(acme.agentToken, second);
  await decide(acme.approverToken, acmeId);
  await running.close();
  copyRow(acmeFile(), dbPath, 'AgentApproval', acmeId);
  await restart();
  const mainBefore = await written('main', second);
  const intoMain = await tool('submit_document', MAIN_AGENT, {
    idempotencyKey: 'p3-cross-main',
    agentId: 'p3-agent',
    reason: '#46 P3 test',
    schemaName: 'JournalEntry',
    name: second,
  });
  t.deepEqual(
    [
      intoMain.json.code,
      /signature or stored snapshot does not verify/.test(
        String(intoMain.json.error)
      ),
    ],
    ['APPROVAL_INVALID', true],
    "acme's decision in main's file: refused at main's posting, APPROVAL_INVALID"
  );
  t.deepEqual(
    [await written('main', second), mainBefore.submitted],
    [mainBefore, false],
    `nothing written in main: ${mainBefore.rows} ledger rows still, ${second} still a draft`
  );
  const acmePosts = await ok(acme.agentToken, 'submit_document', {
    schemaName: 'JournalEntry',
    name: second,
  });
  t.ok(acmePosts, "control: in acme's own file the same decision posts");
});

test('companies (#46 P3): acme posts with its own tokens: a document, a batch, a cancel; main is unchanged', async (t) => {
  for (const [who, agent, approver] of [
    ['acme', acme.agentToken, acme.approverToken],
    ['main', MAIN_AGENT, MAIN_TOKEN],
  ] as const) {
    const one = await draft(agent, `P3-${who}-ONE`);
    await decide(approver, await requestApproval(agent, one));
    const posted = await tool('submit_document', agent, {
      idempotencyKey: `p3-${who}-submit`,
      agentId: 'p3-agent',
      reason: '#46 P3 test',
      schemaName: 'JournalEntry',
      name: one,
    });
    t.deepEqual(
      [posted.status, posted.json.success],
      [200, true],
      `${who}: submit_document posts ${one}`
    );

    await decide(approver, await requestApproval(agent, one, 'cancel'));
    const cancelled = await tool('cancel_document', agent, {
      idempotencyKey: `p3-${who}-cancel`,
      agentId: 'p3-agent',
      reason: '#46 P3 test',
      schemaName: 'JournalEntry',
      name: one,
    });
    t.deepEqual(
      [cancelled.status, cancelled.json.success],
      [200, true],
      `${who}: cancel_document reverses it`
    );

    const docs = [
      await draft(agent, `P3-${who}-B1`),
      await draft(agent, `P3-${who}-B2`),
    ];
    const batch = await ok(agent, 'request_batch_approval', {
      documents: docs.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    const batchId = (batch.batch as { id: string }).id;
    await decide(approver, batchId);
    const sent = await tool('submit_batch', agent, {
      idempotencyKey: `p3-${who}-batch`,
      agentId: 'p3-agent',
      reason: '#46 P3 test',
      batchId,
    });
    t.deepEqual(
      [
        sent.status,
        sent.json.success,
        (sent.json.result as { posted?: number })?.posted,
      ],
      [200, true, 2],
      `${who}: submit_batch posts both documents of ${batchId}`
    );

    // verifier-2 r48 note 1: the approver surface's own posting
    // (postUiApproval): the UI's request, decide, then /post.
    const ui = await draft(agent, `P3-${who}-UI`);
    const asked = await call('POST', '/api/approvals/request', approver, {
      draftedBy: 'clerk-1',
      reason: '#46 P3 test: the UI posts it',
      schemaName: 'JournalEntry',
      name: ui,
    });
    const uiId = (asked.json.approval as { id: string }).id;
    await decide(approver, uiId);
    const uiPosted = await call(
      'POST',
      `/api/approvals/${uiId}/post`,
      approver,
      {
        postedBy: 'human-1',
      }
    );
    const uiView = await call('GET', `/api/approvals/${uiId}`, approver);
    t.deepEqual(
      [
        asked.status,
        uiPosted.status,
        uiPosted.json.success,
        (uiView.json.approval as { effectiveStatus?: string })?.effectiveStatus,
      ],
      [201, 200, true, 'posted'],
      `${who}: the approver surface's request, decide and /post post ${ui} (${uiId})`
    );
  }

  // The token picks the file: acme's approver can't decide main's approval.
  const mainDraft = await draft(MAIN_AGENT, 'P3-MAIN-PENDING');
  const pending = await requestApproval(MAIN_AGENT, mainDraft);
  const fromAcme = await call(
    'POST',
    `/api/approvals/${pending}/decide`,
    acme.approverToken,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'x',
    }
  );
  const stillPending = await call(
    'GET',
    `/api/approvals/${pending}`,
    MAIN_TOKEN
  );
  t.notOk(
    fromAcme.json.success,
    `acme's approver deciding ${pending}: not main's (${String(
      code(fromAcme)
    )})`
  );
  t.equal(
    (stillPending.json.approval as { status?: string })?.status,
    'pending',
    "main's approval stays pending"
  );
});

test('companies: work outside a request is refused once two are open (agent-dev r82; lead r50/r52)', async (t) => {
  t.equal(companies().length, 2);
  t.throws(
    () => serialized(async () => 1),
    /outside a request while 2 companies are open: run it in its company/,
    'serialized() outside a request'
  );

  // verifier-2 r49 note 1 / agent-dev r90: with two companies, over a Host
  // that isn't loopback, each company's agent token is compared and lets
  // its own company in.
  const acmeRemote = await remoteTool('get_setup_status', acme.agentToken);
  const mainRemote = await remoteTool('get_setup_status', MAIN_AGENT);
  const nameOf = (r: { json: Record<string, unknown> }) =>
    ((r.json.result as { company?: { name?: string } })?.company ?? {}).name;
  t.deepEqual(
    [acmeRemote.status, nameOf(acmeRemote)],
    [200, 'Công ty Tách Biệt'],
    "two companies, non-loopback Host, acme's agent token: 200, acme's answer"
  );
  t.deepEqual(
    [mainRemote.status, nameOf(mainRemote)],
    [200, 'Main Test Co'],
    "two companies, non-loopback Host, main's agent token: 200, main's"
  );

  // agent-dev r90 item 1: the stand-alone handler, called outside a request
  // with two companies open, answers 503 rather than rejecting.
  let handled: unknown = null;
  let rejected: unknown = null;
  try {
    handled = await handleAgentToolsRequest(
      {
        method: 'POST',
        subpath: 'get_setup_status',
        body: {},
        headers: { host: '127.0.0.1' },
      },
      { getFyo: () => null }
    );
  } catch (e) {
    rejected = e;
  }
  t.deepEqual(
    [
      rejected,
      (handled as { status?: number })?.status,
      ((handled as { payload?: { code?: string } })?.payload ?? {}).code,
    ],
    [null, 503, 'APPROVER_SURFACE_DISABLED'],
    "handleAgentToolsRequest outside a request, two companies open: answers 503, doesn't reject"
  );

  // lead r50 item 1 / r52 (core-dev-2's assertMainOutsideRequest, 79962d2e):
  // no quiet fallback to main's token outside a request.
  const outside = /outside a company's request while 2 companies are open/;
  t.throws(
    () => approverToken(),
    outside,
    'approverToken() outside a request: throws'
  );
  t.throws(
    () => agentToken(),
    outside,
    'agentToken() outside a request: throws'
  );
  const acmeCtx = companies().find((c) => c.id === 'acme-vn')!;
  const acmeFyo = acmeCtx.fyo()!;
  const [row] = (await acmeFyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { status: 'approved' },
    limit: 1,
  })) as { name: string }[];
  const record = (await getApproval(acmeFyo, row.name))!;
  let described: unknown = null;
  let error: unknown = null;
  try {
    described = await describeApproval(acmeFyo, record);
  } catch (e) {
    error = e;
  }
  t.deepEqual(
    [described, outside.test(String((error as Error)?.message))],
    [null, true],
    `describeApproval(${row.name}) outside a request: throws, doesn't report it invalid`
  );
  const inAcme = await runInCompany(acmeCtx, () =>
    serialized(() => describeApproval(acmeFyo, record))
  );
  t.equal(
    (inAcme as { effectiveStatus?: string }).effectiveStatus,
    'posted',
    "control: in acme's request it answers (posted)"
  );

  // The setup page is main's: its token read runs in main's context, so it
  // still works with two companies open (the claim route shows main's token).
  const claimFile = path.join(dir, 'setup-claim.json');
  process.env.PACIOLI_SETUP_CLAIM_FILE = claimFile;
  try {
    const host = new URL(running.url).host;
    const shown = await call(
      'POST',
      '/api/setup/claim',
      null,
      { confirm: 'show-once' },
      { origin: `http://${host}`, 'sec-fetch-site': 'same-origin' }
    );
    t.deepEqual(
      [shown.status, shown.json.token],
      [200, MAIN_TOKEN],
      "/api/setup/claim with two companies open: shows main's approver token"
    );
  } finally {
    delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  }
});

test('companies (#46, lead r57 item 3): yarn approvals --company <id> works on that company', async (t) => {
  // Async: the CLI calls this process's own server, so a blocking
  // spawnSync would wait on itself.
  const cli = (args: string[]) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>(
      (resolve) => {
        const child = spawn(
          process.execPath,
          [path.join(repoRoot, 'agent-tools', 'approvals-cli.mjs'), ...args],
          {
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              PACIOLI_DATA_DIR: dir,
              PACIOLI_URL: running.url,
              // main's, from the env: --company must not use it for acme.
              PACIOLI_APPROVER_TOKEN: MAIN_TOKEN,
            },
          }
        );
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
        child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        child.on('close', (status) => resolve({ status, stdout, stderr }));
      }
    );
  const ids = (out: string) =>
    ((JSON.parse(out) as { approvals: { id: string }[] }).approvals ?? [])
      .map((a) => a.id)
      .sort();
  const viaHttp = async (token: string) =>
    (
      (await call('GET', '/api/approvals', token)).json.approvals as {
        id: string;
      }[]
    )
      .map((a) => a.id)
      .sort();
  // The two companies have the same ids (APR-0001 …), so the descriptions
  // tell them apart: each list must equal that company's own.
  const describe = (out: string) =>
    (
      (JSON.parse(out) as { approvals: { id: string; name: string }[] })
        .approvals ?? []
    )
      .map((a) => `${a.id} ${a.name}`)
      .sort();
  const describeHttp = async (token: string) =>
    (
      (await call('GET', '/api/approvals', token)).json.approvals as {
        id: string;
        name: string;
      }[]
    )
      .map((a) => `${a.id} ${a.name}`)
      .sort();
  const acmeRun = await cli([
    'list',
    '--all',
    '--json',
    '--company',
    'acme-vn',
  ]);
  const mainRun = await cli(['list', '--all', '--json']);
  t.deepEqual(
    [acmeRun.status, describe(acmeRun.stdout)],
    [0, await describeHttp(acme.approverToken)],
    "--company acme-vn: acme's approvals, with acme's own token"
  );
  t.deepEqual(
    [mainRun.status, describe(mainRun.stdout)],
    [0, await describeHttp(MAIN_TOKEN)],
    'no --company: main, as before'
  );
  t.notDeepEqual(
    describe(acmeRun.stdout),
    describe(mainRun.stdout),
    'two different lists'
  );
  t.ok(
    ids(acmeRun.stdout).length && (await viaHttp(acme.approverToken)).length,
    'acme has approvals to list'
  );
  const bad = await cli(['list', '--company', 'Not An Id']);
  t.deepEqual(
    [bad.status, /--company: a company id/.test(bad.stderr)],
    [1, true],
    'a bad id: refused, saying why'
  );
  const missing = await cli(['list', '--company', 'no-such-co']);
  t.deepEqual(
    [
      missing.status,
      /No approver token for company no-such-co/.test(missing.stderr),
    ],
    [1, true],
    'an unknown company: no token, saying where it looked'
  );
  t.notOk(
    missing.stderr.includes(MAIN_TOKEN) ||
      acmeRun.stderr.includes(acme.approverToken),
    'no token printed'
  );
});

test('companies: a restart opens the folders again; a half-made one is broken', async (t) => {
  await running.close();
  const half = path.join(dir, 'companies', 'half-made');
  fs.mkdirSync(half, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(half, 'approver.token'), 'x'.repeat(40), {
    mode: 0o600,
  });
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const s = await call('GET', '/api/session', acme.approverToken);
  t.equal(
    (s.json.company as { name: string }).name,
    'Công ty Tách Biệt',
    "acme's token works after a restart"
  );
  const all = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    [
      (all.json.companies as { id: string }[]).map((c) => c.id),
      all.json.broken,
    ],
    [['main', 'acme-vn'], [{ id: 'half-made', reason: 'incomplete' }]],
    'the half-made folder is listed as broken, never opened'
  );
});

/** #64: an owner action's body (who acts is recorded). */
const owner = (extra: Record<string, unknown> = {}) => ({
  approverId: 'owner-1',
  approverKind: 'human',
  reason: '#64 test',
  ...extra,
});
/** main's owner actions (ApproverAction), newest first. */
async function ownerActions() {
  const r = await call('GET', '/api/approvals/actions', MAIN_TOKEN);
  return (
    (r.json.actions as {
      action: string;
      approverId: string;
      detail: Record<string, unknown>;
    }[]) ?? []
  );
}

test("companies (#64): the owner's list gives countries; archive refuses non-owners, main, unknown ids, missing fields and pending work", async (t) => {
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  const countries = list.json.countries as Record<string, unknown>[];
  const vn = countries.find((c) => c.name === 'Vietnam');
  t.deepEqual(
    [
      Array.isArray(countries) && countries.length > 10,
      Object.keys(vn ?? {}).sort(),
      [vn?.code, vn?.currency, Array.isArray(vn?.charts)],
      list.json.archived,
    ],
    [
      true,
      [
        'charts',
        'code',
        'currency',
        'dateFormat',
        'defaultChart',
        // #107/#98 (core r95).
        'defaultOrganizationType',
        'fiscalYearStart',
        'name',
        'organizationTypes',
        'timeZone',
        'timeZones',
      ],
      ['vn', 'VND', true],
      [],
    ],
    "the owner's list: countries as the setup page offers them (name, code, currency, fiscal year start, date format, charts, default chart, time zone and the country's zones #84, organization types #107/#98); none archived"
  );
  const asAcme = await call('GET', '/api/companies', acme.approverToken);
  t.notOk(
    'countries' in asAcme.json,
    "another company's list has no countries (the owner's form)"
  );

  const refusal = async (p: string, token: string, body: unknown) => {
    const r = await call('POST', p, token, body);
    return [r.status, code(r)];
  };
  t.deepEqual(
    await refusal(
      '/api/companies/acme-vn/archive',
      acme.approverToken,
      owner()
    ),
    [403, 'owner_only'],
    "acme's approver token: 403 owner_only"
  );
  t.deepEqual(
    await refusal('/api/companies/main/archive', MAIN_TOKEN, owner()),
    [400, 'main_not_archivable'],
    'main: never archived'
  );
  t.deepEqual(
    await refusal('/api/companies/no-such-co/archive', MAIN_TOKEN, owner()),
    [404, 'company_not_found'],
    'an unknown id: 404'
  );
  t.deepEqual(
    await refusal('/api/companies/acme-vn/archive', MAIN_TOKEN, {
      approverId: 'owner-1',
    }),
    [400, 'owner_fields'],
    'no reason: 400 owner_fields'
  );

  // Approved, not yet posted: refused, naming it.
  const held = await draft(acme.agentToken, 'P64-HELD');
  const heldId = await requestApproval(acme.agentToken, held);
  await decide(acme.approverToken, heldId);
  const busy = await call(
    'POST',
    '/api/companies/acme-vn/archive',
    MAIN_TOKEN,
    owner()
  );
  const details = (
    busy.json.error as {
      details?: { approvals?: string[]; batches?: string[] };
    }
  ).details;
  t.deepEqual(
    [
      busy.status,
      code(busy),
      details?.approvals?.includes(heldId),
      Array.isArray(details?.batches),
    ],
    [409, 'company_has_pending', true, true],
    `approved work not yet posted: 409 company_has_pending, naming ${heldId}`
  );
  const still = await call('GET', '/api/session', acme.approverToken);
  t.equal(
    (still.json.company as { id: string }).id,
    'acme-vn',
    'acme stays open'
  );
  await ok(acme.agentToken, 'submit_document', {
    schemaName: 'JournalEntry',
    name: held,
  });
});

test('companies (#64, verifier-2 r54 note 1): a decision that lands while archive waits stops it; acme goes back, nothing changed', async (t) => {
  const late = await draft(acme.agentToken, 'P64-LATE');
  const lateId = await requestApproval(acme.agentToken, late);
  // acme's approver's decide, let in before the archive (in flight): its
  // body arrives only once the archive is waiting for acme's requests.
  const body = JSON.stringify({
    decision: 'approve',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'Checked; OK to post.',
  });
  const { port } = new URL(running.url);
  const decided = new Promise<number>((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(port),
        path: `/api/approvals/${lateId}/decide`,
        method: 'POST',
        headers: {
          authorization: `Bearer ${acme.approverToken}`,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      }
    );
    req.on('error', reject);
    req.write(body.slice(0, 10));
    setTimeout(() => req.end(body.slice(10)), 600);
  });
  await new Promise((r) => setTimeout(r, 150));
  setArchiveWaitMs(5000);
  try {
    const archiving = call(
      'POST',
      '/api/companies/acme-vn/archive',
      MAIN_TOKEN,
      owner()
    );
    const [decideStatus, refused] = await Promise.all([decided, archiving]);
    const details = (
      refused.json.error as { details?: { approvals?: string[] } }
    ).details;
    t.deepEqual(
      [
        decideStatus,
        refused.status,
        code(refused),
        details?.approvals?.includes(lateId),
      ],
      [200, 409, 'company_has_pending', true],
      `the decide in flight finishes (200), then the archive is refused naming ${lateId}`
    );
  } finally {
    setArchiveWaitMs(30_000);
  }
  const session = await call('GET', '/api/session', acme.approverToken);
  t.deepEqual(
    [
      (session.json.company as { id: string }).id,
      fs.existsSync(path.join(dir, 'companies', 'acme-vn', 'archived.json')),
    ],
    ['acme-vn', false],
    'acme is back, open and not archived; its tokens work'
  );
  await ok(acme.agentToken, 'submit_document', {
    schemaName: 'JournalEntry',
    name: late,
  });
});

test('companies (#64): archive closes acme cleanly; its tokens get 401, even with only main left (plan finding B); audited', async (t) => {
  const done = await call(
    'POST',
    '/api/companies/acme-vn/archive',
    MAIN_TOKEN,
    owner({ reason: 'books closed' })
  );
  const archivedCo = done.json.company as {
    id: string;
    name: string;
    archived: boolean;
    archivedAt: string;
  };
  t.deepEqual(
    [done.status, archivedCo.id, archivedCo.name, archivedCo.archived],
    [200, 'acme-vn', 'Công ty Tách Biệt', true],
    'archived'
  );
  const marker = path.join(dir, 'companies', 'acme-vn', 'archived.json');
  const saved = JSON.parse(fs.readFileSync(marker, 'utf8')) as Record<
    string,
    unknown
  >;
  t.deepEqual(
    [
      fs.statSync(marker).mode & 0o777,
      saved.name,
      saved.by,
      saved.reason,
      fs.existsSync(acmeFile()),
    ],
    [0o600, 'Công ty Tách Biệt', 'owner-1', 'books closed', true],
    'the marker (0600) names it; the company file stays'
  );
  t.equal(companies().length, 1, 'only main is open now');
  const session = await call('GET', '/api/session', acme.approverToken);
  const agentCall = await tool('get_setup_status', acme.agentToken, {});
  const approvals = await call('GET', '/api/approvals', acme.approverToken);
  t.deepEqual(
    [
      [session.status, code(session)],
      [agentCall.status, code(agentCall)],
      [approvals.status, code(approvals)],
    ],
    [
      [401, 'company_token_required'],
      [401, 'company_token_required'],
      [401, 'company_token_required'],
    ],
    "acme's approver and agent tokens: 401, never taken as main's (only main is open)"
  );
  const mainStill = await tool('get_setup_status', MAIN_AGENT, {});
  t.equal(
    (mainStill.json.result as { company: { name: string } }).company.name,
    'Main Test Co',
    "main's own agent token still works"
  );
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    [
      (list.json.companies as { id: string }[]).map((c) => c.id),
      (list.json.archived as { id: string; name: string }[]).map((a) => [
        a.id,
        a.name,
      ]),
    ],
    [['main'], [['acme-vn', 'Công ty Tách Biệt']]],
    "the owner's list: acme under archived"
  );
  for (const [method, p, body] of [
    ['PATCH', '/api/companies/acme-vn', owner({ companyName: 'X' })],
    [
      'POST',
      '/api/companies/acme-vn/approver-token',
      owner({ confirm: 'show' }),
    ],
    ['POST', '/api/companies/acme-vn/archive', owner()],
  ] as const) {
    const r = await call(method, p, MAIN_TOKEN, body);
    t.deepEqual(
      [r.status, code(r)],
      [409, 'company_archived'],
      `${method} ${p} on an archived company: 409`
    );
  }
  const archivedRow = (await ownerActions()).find(
    (a) => a.action === 'company_archive'
  );
  t.deepEqual(
    [archivedRow?.approverId, archivedRow?.detail.id],
    ['owner-1', 'acme-vn'],
    "main's log: company_archive, by owner-1"
  );
});

test('companies (#64): an archive survives a restart; unarchive backs the file up, then opens it', async (t) => {
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const listed = await call('GET', '/api/companies', MAIN_TOKEN);
  const agentCall = await tool('get_setup_status', acme.agentToken, {});
  t.deepEqual(
    [
      (listed.json.companies as { id: string }[]).map((c) => c.id),
      (listed.json.archived as { id: string }[]).map((a) => a.id),
      [agentCall.status, code(agentCall)],
    ],
    [['main'], ['acme-vn'], [401, 'company_token_required']],
    'after a restart: still archived, not opened, its token refused'
  );
  const build = path.join(dir, 'build-64');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(
    path.join(build, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test64sha', version: '0.0.64' })
  );
  setBackupAppRoot(build);
  try {
    const mainNot = await call(
      'POST',
      '/api/companies/main/unarchive',
      MAIN_TOKEN,
      owner()
    );
    t.deepEqual(
      [mainNot.status, code(mainNot)],
      [409, 'company_not_archived'],
      'main: not archived'
    );
    const back = await call(
      'POST',
      '/api/companies/acme-vn/unarchive',
      MAIN_TOKEN,
      owner()
    );
    const b = back.json.backup as { backup: string | null; reason: string };
    t.deepEqual(
      [
        back.status,
        (back.json.company as { id: string }).id,
        !!b.backup && fs.existsSync(b.backup),
        path.dirname(b.backup ?? ''),
      ],
      [200, 'acme-vn', true, path.join(dir, 'companies', 'acme-vn', 'backups')],
      'unarchived, after a backup in its own backups/'
    );
  } finally {
    setBackupAppRoot(path.resolve(__dirname, '..', '..'));
  }
  t.notOk(
    fs.existsSync(path.join(dir, 'companies', 'acme-vn', 'archived.json')),
    'the marker is gone'
  );
  const session = await call('GET', '/api/session', acme.approverToken);
  t.equal(
    (session.json.company as { id: string }).id,
    'acme-vn',
    "acme's token works again"
  );
  const again = await draft(acme.agentToken, 'P64-AFTER');
  await decide(
    acme.approverToken,
    await requestApproval(acme.agentToken, again)
  );
  const posted = await tool('submit_document', acme.agentToken, {
    idempotencyKey: 'p64-after',
    agentId: 'p3-agent',
    reason: '#64 test',
    schemaName: 'JournalEntry',
    name: again,
  });
  t.equal(posted.json.success, true, 'acme posts again');
  t.ok(
    (await ownerActions()).some(
      (a) => a.action === 'company_unarchive' && a.detail.id === 'acme-vn'
    ),
    "main's log: company_unarchive"
  );
});

test("companies (#64): rename changes the name only; the owner sees a company's approver token in the body; creation is audited", async (t) => {
  const renamed = await call(
    'PATCH',
    '/api/companies/acme-vn',
    MAIN_TOKEN,
    owner({ companyName: 'Công ty Đổi Tên' })
  );
  t.deepEqual(
    [renamed.status, renamed.json.before, renamed.json.after, renamed.json.id],
    [200, 'Công ty Tách Biệt', 'Công ty Đổi Tên', 'acme-vn'],
    'acme renamed: the name, never the id'
  );
  const session = await call('GET', '/api/session', acme.approverToken);
  t.deepEqual(
    [
      (session.json.company as { id: string; name: string }).id,
      (session.json.company as { name: string }).name,
    ],
    ['acme-vn', 'Công ty Đổi Tên'],
    'its session: the same id, the new name'
  );
  const empty = await call(
    'PATCH',
    '/api/companies/acme-vn',
    MAIN_TOKEN,
    owner({ companyName: ' ' })
  );
  t.deepEqual(
    [empty.status, code(empty)],
    [400, 'company_fields'],
    'an empty name: 400'
  );
  const mainRenamed = await call(
    'PATCH',
    '/api/companies/main',
    MAIN_TOKEN,
    owner({ companyName: 'Main Test Co Renamed' })
  );
  const mainList = await call('GET', '/api/companies', MAIN_TOKEN);
  t.deepEqual(
    [
      mainRenamed.status,
      (mainList.json.companies as { id: string; name: string }[])[0].name,
    ],
    [200, 'Main Test Co Renamed'],
    'main can be renamed'
  );
  await call(
    'PATCH',
    '/api/companies/main',
    MAIN_TOKEN,
    owner({ companyName: 'Main Test Co' })
  );
  await call(
    'PATCH',
    '/api/companies/acme-vn',
    MAIN_TOKEN,
    owner({ companyName: 'Công ty Tách Biệt' })
  );

  const shown = await call(
    'POST',
    '/api/companies/acme-vn/approver-token',
    MAIN_TOKEN,
    owner({ confirm: 'show' })
  );
  t.deepEqual(
    [shown.status, shown.json.approverToken],
    [200, acme.approverToken],
    "the owner sees acme's approver token in the answer's body"
  );
  const reveal = async (p: string, token: string, body: unknown) => {
    const r = await call('POST', p, token, body);
    return [r.status, code(r)];
  };
  t.deepEqual(
    await reveal(
      '/api/companies/acme-vn/approver-token',
      acme.approverToken,
      owner({ confirm: 'show' })
    ),
    [403, 'owner_only'],
    'not to acme itself'
  );
  t.deepEqual(
    await reveal('/api/companies/acme-vn/approver-token', MAIN_TOKEN, owner()),
    [400, 'confirm_required'],
    'only with confirm: show'
  );
  t.deepEqual(
    await reveal(
      '/api/companies/main/approver-token',
      MAIN_TOKEN,
      owner({ confirm: 'show' })
    ),
    [400, 'main_token_not_shown'],
    "never main's"
  );
  // A company's keys go to this computer only, never through a web server:
  // with any header a web server adds, neither shown nor a company made.
  for (const header of ['x-forwarded-for', 'forwarded', 'x-real-ip']) {
    const through = {
      [header]: header === 'forwarded' ? 'for=192.0.2.7' : '192.0.2.7',
    };
    const again = await call(
      'POST',
      '/api/companies/acme-vn/approver-token',
      MAIN_TOKEN,
      owner({ confirm: 'show' }),
      through
    );
    t.deepEqual(
      [again.status, code(again), again.json.approverToken],
      [403, 'keys_through_web_server', undefined],
      `acme's key is not shown through a web server (${header})`
    );
    const made = await call(
      'POST',
      '/api/companies',
      MAIN_TOKEN,
      owner({
        id: 'through-vn',
        companyName: 'Through Co',
        country: 'Vietnam',
      }),
      through
    );
    t.deepEqual(
      [made.status, code(made), made.json.approverToken],
      [403, 'keys_through_web_server', undefined],
      `no company is made through a web server (${header})`
    );
  }
  const listed = await call('GET', '/api/companies', MAIN_TOKEN);
  t.notOk(
    (listed.json.companies as { id: string }[]).some(
      (c) => c.id === 'through-vn'
    ),
    'and none was made'
  );
  const viaOnly = await call(
    'POST',
    '/api/companies/acme-vn/approver-token',
    MAIN_TOKEN,
    owner({ confirm: 'show' }),
    { via: '1.1 proxy.example' }
  );
  // Via counts by its presence too (the Lead, 30 Dec): a browser sends
  // localhost past a proxy on the way out.
  t.deepEqual(
    [viaOnly.status, viaOnly.json.approverToken, code(viaOnly)],
    [403, undefined, 'keys_through_web_server'],
    'Via alone: through a web server, nothing shown'
  );
  const here = await call(
    'POST',
    '/api/companies/acme-vn/approver-token',
    MAIN_TOKEN,
    owner({ confirm: 'show' })
  );
  t.deepEqual(
    [here.status, here.json.approverToken],
    [200, acme.approverToken],
    'the same at the computer: shown'
  );
  const log = await ownerActions();
  const shownRow = log.find((a) => a.action === 'company_token_shown');
  t.deepEqual(
    [
      shownRow?.detail.id,
      JSON.stringify(log).includes(acme.approverToken),
      log.filter((a) => a.action === 'company_rename').length >= 4,
      log.some(
        (a) => a.action === 'company_create' && a.detail.id === 'acme-vn'
      ),
    ],
    ['acme-vn', false, true, true],
    "main's log: the reveal (never the token), the renames, and acme's creation"
  );
});

test("companies (#64): an archive waits for the company's requests; still busy after the wait, it is refused and nothing changes", async (t) => {
  setArchiveWaitMs(300);
  // A request let in for acme whose body never ends: in flight until closed.
  const { port } = new URL(running.url);
  const held = http.request({
    hostname: '127.0.0.1',
    port: Number(port),
    path: '/api/agent-tools/get_setup_status',
    method: 'POST',
    headers: {
      authorization: `Bearer ${acme.agentToken}`,
      'content-type': 'application/json',
      'content-length': '100',
    },
  });
  held.on('error', () => undefined);
  held.write('{');
  await new Promise((r) => setTimeout(r, 100));
  try {
    const busy = await call(
      'POST',
      '/api/companies/acme-vn/archive',
      MAIN_TOKEN,
      owner()
    );
    t.deepEqual(
      [busy.status, code(busy)],
      [409, 'company_busy'],
      'a request still in progress: 409 company_busy'
    );
    const session = await call('GET', '/api/session', acme.approverToken);
    t.deepEqual(
      [
        (session.json.company as { id: string }).id,
        fs.existsSync(path.join(dir, 'companies', 'acme-vn', 'archived.json')),
      ],
      ['acme-vn', false],
      'acme stays open and unarchived'
    );
  } finally {
    held.destroy();
    setArchiveWaitMs(30_000);
  }
});

test('companies (#64, lead r68 item 4): an archive that fails after acme is closed answers 500, saying to restart; acme stays refused, and a restart reopens it', async (t) => {
  const folder = path.join(dir, 'companies', 'acme-vn');
  // The marker can't be written: the folder is read-only for this step.
  fs.chmodSync(folder, 0o500);
  let failed: { status: number; json: Record<string, unknown> };
  try {
    failed = await call(
      'POST',
      '/api/companies/acme-vn/archive',
      MAIN_TOKEN,
      owner()
    );
  } finally {
    fs.chmodSync(folder, 0o700);
  }
  t.deepEqual(
    [
      failed.status,
      code(failed),
      /restart Pacioli to reopen it/.test(
        String((failed.json.error as { message?: string }).message)
      ),
      fs.existsSync(path.join(folder, 'archived.json')),
    ],
    [500, 'archive_failed', true, false],
    '500 archive_failed, saying to restart Pacioli to reopen it; no marker'
  );
  const refused = await call('GET', '/api/session', acme.approverToken);
  t.deepEqual(
    [refused.status, code(refused)],
    [401, 'company_token_required'],
    'acme stays closed and refused until then (fails closed)'
  );
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const back = await call('GET', '/api/session', acme.approverToken);
  t.equal(
    (back.json.company as { id: string }).id,
    'acme-vn',
    'after a restart acme is open again'
  );
});

test("companies (#64, agent-dev r100 gap A): a folder read but not opened has its tokens refused; with only main open, none reaches main's books", async (t) => {
  // A further company whose file doesn't open (not a company file), sorted
  // first, with its own tokens.
  const bad = path.join(dir, 'companies', 'a-bad');
  fs.mkdirSync(bad, { recursive: true, mode: 0o700 });
  const badAgent = 'b'.repeat(64);
  fs.writeFileSync(path.join(bad, 'approver.token'), `${'c'.repeat(64)}\n`, {
    mode: 0o600,
  });
  fs.writeFileSync(path.join(bad, 'agent.token'), `${badAgent}\n`, {
    mode: 0o600,
  });
  fs.writeFileSync(path.join(bad, 'pacioli.books.db'), 'not a company file', {
    mode: 0o600,
  });
  // verifier-2 r55 note 1: an incomplete folder (no company file) whose
  // agent token is under 24 characters: too short to use, still refused.
  const short = path.join(dir, 'companies', 'short-co');
  fs.mkdirSync(short, { recursive: true, mode: 0o700 });
  const shortAgent = 'short-agent-1';
  fs.writeFileSync(path.join(short, 'agent.token'), `${shortAgent}\n`, {
    mode: 0o600,
  });
  // verifier-2 r56 note 1: and a short approver token (13 characters).
  const shortApprover = 'short-appr-01';
  fs.writeFileSync(path.join(short, 'approver.token'), `${shortApprover}\n`, {
    mode: 0o600,
  });
  // agent-dev r107 (lead r73) item 2: an archived folder's short tokens are
  // refused too (read whatever their length, as the other branches).
  const shortArch = path.join(dir, 'companies', 'short-arch');
  fs.mkdirSync(shortArch, { recursive: true, mode: 0o700 });
  const archAgent = 'arch-agent-01';
  const archApprover = 'arch-appr-001';
  fs.writeFileSync(path.join(shortArch, 'agent.token'), `${archAgent}\n`, {
    mode: 0o600,
  });
  fs.writeFileSync(
    path.join(shortArch, 'approver.token'),
    `${archApprover}\n`,
    { mode: 0o600 }
  );
  fs.writeFileSync(
    path.join(shortArch, 'archived.json'),
    JSON.stringify({ archivedAt: '2026-12-02T00:00:00.000Z', name: 'Short' }),
    { mode: 0o600 }
  );
  const savedMax = process.env.PACIOLI_MAX_OPEN_COMPANIES;
  const refusedOn = async (
    token: string,
    p = '/api/agent-tools/get_setup_status'
  ) => {
    const r = p.startsWith('/api/agent-tools')
      ? await tool(p.split('/').pop()!, token, {})
      : await call('GET', p, token);
    return [r.status, code(r)];
  };

  // 1. The limit at 1: main only; acme and a-bad over it (company_limit),
  //    half-made incomplete (a 40-character approver token, no agent token).
  await running.close();
  process.env.PACIOLI_MAX_OPEN_COMPANIES = '1';
  try {
    running = await startServer({ port: 0, dbPath, newCompany: {} });
    const list = await call('GET', '/api/companies', MAIN_TOKEN);
    t.deepEqual(
      [
        (list.json.companies as { id: string }[]).map((c) => c.id),
        (list.json.broken as { id: string; reason: string }[]).map(
          (b) => `${b.id}:${b.reason}`
        ),
      ],
      [
        ['main'],
        [
          'a-bad:company_limit',
          'acme-vn:company_limit',
          'half-made:incomplete',
          'short-co:incomplete',
        ],
      ],
      'only main open; acme and a-bad over the limit, half-made and short-co incomplete'
    );
    t.deepEqual(
      await refusedOn(acme.agentToken),
      [401, 'company_token_required'],
      "company_limit: acme's agent token is 401, not main's get_setup_status"
    );
    t.deepEqual(
      await refusedOn(badAgent),
      [401, 'company_token_required'],
      "company_limit: a-bad's agent token is 401"
    );
    t.deepEqual(
      await refusedOn('x'.repeat(40), '/api/session'),
      [401, 'company_token_required'],
      "incomplete: half-made's approver token is 401"
    );
    t.deepEqual(
      await refusedOn(shortAgent),
      [401, 'company_token_required'],
      "incomplete: short-co's 13-character agent token is 401, not main's books"
    );
    t.deepEqual(
      await refusedOn(shortApprover, '/api/session'),
      [401, 'company_token_required'],
      "incomplete: short-co's 13-character approver token is 401 on an approver route, not main's session"
    );
    t.deepEqual(
      [
        await refusedOn(archAgent),
        await refusedOn(archApprover, '/api/session'),
      ],
      [
        [401, 'company_token_required'],
        [401, 'company_token_required'],
      ],
      "archived: short-arch's 13-character agent and approver tokens are 401, not main's"
    );
    const mainOk = await tool('get_setup_status', MAIN_AGENT, {});
    t.equal(mainOk.status, 200, "main's own agent token still works");
  } finally {
    if (savedMax === undefined) delete process.env.PACIOLI_MAX_OPEN_COMPANIES;
    else process.env.PACIOLI_MAX_OPEN_COMPANIES = savedMax;
  }
  fs.renameSync(shortArch, path.join(dir, 'short-arch.moved'));

  // 2. No limit: a-bad's file fails to open (open_failed); acme opens and is
  //    archived, so main is alone again.
  await running.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  t.ok(
    (list.json.broken as { id: string; reason: string }[]).some(
      (b) => b.id === 'a-bad' && b.reason === 'open_failed'
    ),
    'a-bad: open_failed'
  );
  const archived = await call(
    'POST',
    '/api/companies/acme-vn/archive',
    MAIN_TOKEN,
    owner()
  );
  t.equal(archived.status, 200, 'acme archived: main alone');
  t.deepEqual(
    await refusedOn(badAgent),
    [401, 'company_token_required'],
    "open_failed: a-bad's agent token is 401, not main's"
  );
  const back = await call(
    'POST',
    '/api/companies/acme-vn/unarchive',
    MAIN_TOKEN,
    owner()
  );
  t.equal(back.status, 200, 'acme unarchived again');
});

test("companies (#64, agent-dev r102, lead r71): a folder holding a copy of main's token files never locks main out; the boot names it; a refused register closes its file", async (t) => {
  const copy = path.join(dir, 'companies', 'copy-of-main');
  fs.mkdirSync(copy, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(copy, 'approver.token'), `${MAIN_TOKEN}\n`, {
    mode: 0o600,
  });
  fs.writeFileSync(path.join(copy, 'agent.token'), `${MAIN_AGENT}\n`, {
    mode: 0o600,
  });
  const mainReached = async (what: string) => {
    const agentCall = await tool('get_setup_status', MAIN_AGENT, {});
    const session = await call('GET', '/api/session', MAIN_TOKEN);
    t.deepEqual(
      [
        agentCall.status,
        (agentCall.json.result as { company?: { name?: string } } | undefined)
          ?.company?.name,
        session.status,
        (session.json.company as { id?: string } | undefined)?.id,
      ],
      [200, 'Main Test Co', 200, 'main'],
      `${what}: main's agent and approver tokens still reach main`
    );
  };
  const brokenOf = async (id: string) =>
    (
      (await call('GET', '/api/companies', MAIN_TOKEN)).json.broken as {
        id: string;
        reason: string;
      }[]
    ).find((b) => b.id === id)?.reason;
  // Boot with a spy on Fyo.close and on the log.
  const boot = async () => {
    const closed: string[] = [];
    const realClose = Fyo.prototype.close;
    Fyo.prototype.close = async function (this: Fyo) {
      closed.push(String(this.db?.dbPath ?? ''));
      return realClose.call(this);
    };
    const logged: string[] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    };
    try {
      running = await startServer({ port: 0, dbPath, newCompany: {} });
    } finally {
      Fyo.prototype.close = realClose;
      console.error = realError;
    }
    return { closed, logged };
  };

  // With a company file (a copy of main's): agent-dev r107 (lead r73):
  // main's tokens are in the pre-scan, so the copy is duplicate_tokens and
  // never opened (no migration can touch it): its folder is as it was.
  await running.close();
  const copyFile = path.join(copy, 'pacioli.books.db');
  fs.copyFileSync(dbPath, copyFile);
  const bytesBefore = fs.readFileSync(copyFile);
  const first = await boot();
  t.equal(
    await brokenOf('copy-of-main'),
    'duplicate_tokens',
    'with a company file: duplicate_tokens'
  );
  t.deepEqual(
    [
      fs.readFileSync(copyFile).equals(bytesBefore),
      fs.readdirSync(copy).sort(),
      first.closed.includes(copyFile),
    ],
    [true, ['agent.token', 'approver.token', 'pacioli.books.db'], false],
    "copy-of-main's file is never opened: byte-identical, no journal beside it, nothing to close"
  );
  t.ok(
    first.logged.some((l) =>
      l.includes(
        "company copy-of-main not opened: it holds company main's token"
      )
    ) &&
      !first.logged.some(
        (l) => l.includes(MAIN_TOKEN) || l.includes(MAIN_AGENT)
      ),
    'the log names it and main, never the token'
  );
  t.ok(companies().length >= 2, 'acme is open too');
  await mainReached('with acme open');

  // lead r71: a register refused after the open closes the file it opened.
  // The boot no longer gets there with a copy of main, so asked directly.
  const closed: string[] = [];
  const realClose = Fyo.prototype.close;
  Fyo.prototype.close = async function (this: Fyo) {
    closed.push(String(this.db?.dbPath ?? ''));
    return realClose.call(this);
  };
  let refusedCode: unknown;
  try {
    await openCompanyFolder('copy-of-main', MAIN_TOKEN, MAIN_AGENT);
  } catch (e) {
    refusedCode = (e as { code?: unknown }).code;
  } finally {
    Fyo.prototype.close = realClose;
  }
  t.deepEqual(
    [refusedCode, closed.includes(copyFile)],
    ['company_token_taken', true],
    "a register refused after the open (company_token_taken): copy-of-main's file is closed again"
  );
  await mainReached('after the refused register');

  // Without a company file: incomplete; and with main alone (limit 1).
  await running.close();
  fs.renameSync(
    path.join(copy, 'pacioli.books.db'),
    path.join(dir, 'copy-of-main.books.db.moved')
  );
  const savedMax = process.env.PACIOLI_MAX_OPEN_COMPANIES;
  process.env.PACIOLI_MAX_OPEN_COMPANIES = '1';
  try {
    const second = await boot();
    t.equal(
      await brokenOf('copy-of-main'),
      'incomplete',
      'without a company file: incomplete'
    );
    t.ok(
      second.logged.some((l) =>
        l.includes(
          "company copy-of-main not opened: it holds company main's token"
        )
      ),
      'named in the log again'
    );
    t.deepEqual(
      companies().map((c) => c.id),
      ['main'],
      'main alone'
    );
    await mainReached('main alone');
  } finally {
    if (savedMax === undefined) delete process.env.PACIOLI_MAX_OPEN_COMPANIES;
    else process.env.PACIOLI_MAX_OPEN_COMPANIES = savedMax;
  }
  await running.close();
  fs.renameSync(copy, path.join(dir, 'copy-of-main.moved'));
  running = await startServer({ port: 0, dbPath, newCompany: {} });
});

test('companies (#64, verifier-2 r57): a copy of a further company that sorts first never takes its tokens: with a company file both are broken (duplicate_tokens) and refused; without one the real company answers', async (t) => {
  const real = path.join(dir, 'companies', 'acme-vn');
  const copy = path.join(dir, 'companies', '0-acme'); // sorts before acme-vn
  fs.mkdirSync(copy, { recursive: true, mode: 0o700 });
  for (const f of ['approver.token', 'agent.token'])
    fs.copyFileSync(path.join(real, f), path.join(copy, f));
  for (const f of ['approver.token', 'agent.token'])
    fs.chmodSync(path.join(copy, f), 0o600);
  const state = async () => {
    const list = await call('GET', '/api/companies', MAIN_TOKEN);
    const session = await call('GET', '/api/session', acme.approverToken);
    const agentCall = await tool('get_setup_status', acme.agentToken, {});
    return {
      open: (list.json.companies as { id: string }[]).map((c) => c.id),
      broken: (list.json.broken as { id: string; reason: string }[])
        .filter((b) => b.id === '0-acme' || b.id === 'acme-vn')
        .map((b) => `${b.id}:${b.reason}`),
      session: [
        session.status,
        code(session) ?? (session.json.company as { id?: string })?.id,
      ],
      agent: [
        agentCall.status,
        code(agentCall) ??
          (agentCall.json.result as { company?: { name?: string } })?.company
            ?.name,
      ],
    };
  };

  // With a company file (a copy of acme's): neither opens.
  await running.close();
  fs.copyFileSync(acmeFile(), path.join(copy, 'pacioli.books.db'));
  const logged: string[] = [];
  const realError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(' '));
  };
  try {
    running = await startServer({ port: 0, dbPath, newCompany: {} });
  } finally {
    console.error = realError;
  }
  const dup = await state();
  t.deepEqual(
    [
      dup.open.includes('0-acme') || dup.open.includes('acme-vn'),
      dup.broken.sort(),
      dup.session,
      dup.agent,
    ],
    [
      false,
      ['0-acme:duplicate_tokens', 'acme-vn:duplicate_tokens'],
      [401, 'company_token_required'],
      [401, 'company_token_required'],
    ],
    "with a company file: neither 0-acme nor acme-vn opens (duplicate_tokens); acme's tokens reach neither copy (401)"
  );
  t.ok(
    logged.some((l) =>
      l.includes(
        'companies 0-acme, acme-vn hold the same token: none of them is opened'
      )
    ) &&
      !logged.some(
        (l) => l.includes(acme.approverToken) || l.includes(acme.agentToken)
      ),
    'the log names both, never the token'
  );
  const mainOk = await tool('get_setup_status', MAIN_AGENT, {});
  t.equal(mainOk.status, 200, "main's own token still works");

  // verifier-2 r58 case B: a third copy sorting after the pair: none of
  // the three opens, whatever the order.
  await running.close();
  const third = path.join(dir, 'companies', 'zz-acme');
  fs.mkdirSync(third, { recursive: true, mode: 0o700 });
  for (const f of ['approver.token', 'agent.token']) {
    fs.copyFileSync(path.join(real, f), path.join(third, f));
    fs.chmodSync(path.join(third, f), 0o600);
  }
  fs.copyFileSync(acmeFile(), path.join(third, 'pacioli.books.db'));
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const listB = await call('GET', '/api/companies', MAIN_TOKEN);
  const caseB = await state();
  const partyB = await tool('create_party', acme.agentToken, {
    idempotencyKey: 'r58-case-b-party',
    agentId: 'p64',
    reason: 'case B',
    name: 'R58 Case B Party',
    role: 'Customer',
  });
  t.deepEqual(
    [
      (listB.json.companies as { id: string }[]).map((c) => c.id),
      (listB.json.broken as { id: string; reason: string }[])
        .filter((b) => /acme/.test(b.id))
        .map((b) => `${b.id}:${b.reason}`)
        .sort(),
      caseB.session,
      [partyB.status, code(partyB)],
    ],
    [
      ['main'],
      [
        '0-acme:duplicate_tokens',
        'acme-vn:duplicate_tokens',
        'zz-acme:duplicate_tokens',
      ],
      [401, 'company_token_required'],
      [401, 'company_token_required'],
    ],
    "case B (a third copy sorting last): none of the three opens; acme's tokens reach none of them, and nothing is written"
  );
  await running.close();
  fs.renameSync(third, path.join(dir, 'zz-acme.moved'));

  // verifier-2 r58 case C: the limit lets only the first of the pair open.
  const savedMax = process.env.PACIOLI_MAX_OPEN_COMPANIES;
  process.env.PACIOLI_MAX_OPEN_COMPANIES = '2';
  try {
    running = await startServer({ port: 0, dbPath, newCompany: {} });
    const caseC = await state();
    t.deepEqual(
      [caseC.open, caseC.broken.sort(), caseC.session, caseC.agent],
      [
        ['main'],
        ['0-acme:duplicate_tokens', 'acme-vn:duplicate_tokens'],
        [401, 'company_token_required'],
        [401, 'company_token_required'],
      ],
      "case C (the limit at 2): neither of the pair opens; acme's tokens are 401, not the copy's books"
    );
  } finally {
    if (savedMax === undefined) delete process.env.PACIOLI_MAX_OPEN_COMPANIES;
    else process.env.PACIOLI_MAX_OPEN_COMPANIES = savedMax;
  }

  // verifier-2 r59 note 1 (lead r72): a live copy of an archived company is
  // a duplicate too: the copy is duplicate_tokens, the archived one stays
  // archived, and the company's tokens write nowhere.
  await running.close();
  const marker = path.join(real, 'archived.json');
  fs.writeFileSync(
    marker,
    JSON.stringify({
      archivedAt: '2026-12-02T00:00:00.000Z',
      by: 'owner-1',
      reason: 'r72 case E',
      name: 'Công ty Tách Biệt',
    }),
    { mode: 0o600, flag: 'wx' }
  );
  const partiesNamed = (file: string, name: string) => {
    const db = new BetterSQLite3(file, { readonly: true });
    try {
      return (
        db
          .prepare('SELECT COUNT(*) AS n FROM Party WHERE name = ?')
          .get(name) as {
          n: number;
        }
      ).n;
    } finally {
      db.close();
    }
  };
  try {
    running = await startServer({ port: 0, dbPath, newCompany: {} });
    const listE = await call('GET', '/api/companies', MAIN_TOKEN);
    const caseE = await state();
    const partyE = await tool('create_party', acme.agentToken, {
      idempotencyKey: 'r72-case-e-party',
      agentId: 'p64',
      reason: 'case E',
      name: 'R72 Case E Party',
      role: 'Customer',
    });
    t.deepEqual(
      [
        (listE.json.companies as { id: string }[]).map((c) => c.id),
        (listE.json.archived as { id: string }[]).map((a) => a.id),
        caseE.broken,
        caseE.session,
        caseE.agent,
        [partyE.status, code(partyE)],
      ],
      [
        ['main'],
        ['acme-vn'],
        ['0-acme:duplicate_tokens'],
        [401, 'company_token_required'],
        [401, 'company_token_required'],
        [401, 'company_token_required'],
      ],
      "case E (acme-vn archived, 0-acme a live copy): the copy is duplicate_tokens and never opens; acme-vn stays archived; acme's tokens are 401"
    );
    await running.close();
    t.deepEqual(
      [
        partiesNamed(path.join(copy, 'pacioli.books.db'), 'R72 Case E Party'),
        partiesNamed(acmeFile(), 'R72 Case E Party'),
      ],
      [0, 0],
      'case E: nothing is written, in the copy or in the archived file'
    );
  } finally {
    fs.renameSync(marker, path.join(dir, 'acme-vn.archived.json.moved'));
  }
  running = await startServer({ port: 0, dbPath, newCompany: {} });

  // Without a company file: 0-acme is incomplete; acme's tokens reach acme.
  await running.close();
  fs.renameSync(
    path.join(copy, 'pacioli.books.db'),
    path.join(dir, '0-acme.books.db.moved')
  );
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const noFile = await state();
  t.deepEqual(
    [
      noFile.open.includes('acme-vn'),
      noFile.broken,
      noFile.session,
      noFile.agent,
    ],
    [true, ['0-acme:incomplete'], [200, 'acme-vn'], [200, 'Công ty Tách Biệt']],
    "without a company file: 0-acme incomplete; acme's tokens reach acme's own books"
  );
  await running.close();
  fs.renameSync(copy, path.join(dir, '0-acme.moved'));
  running = await startServer({ port: 0, dbPath, newCompany: {} });
});

test("companies (#64, agent-dev r107, lead r73): unarchive never opens one of a duplicated company's folders: 409 duplicate_tokens, still archived, no backup", async (t) => {
  const real = path.join(dir, 'companies', 'acme-vn');
  const archivedNow = await call(
    'POST',
    '/api/companies/acme-vn/archive',
    MAIN_TOKEN,
    owner()
  );
  t.equal(archivedNow.status, 200, 'acme archived');
  // A live copy of it (no marker), then a restart: the copy is a duplicate.
  await running.close();
  const copy = path.join(dir, 'companies', 'acme-copy');
  fs.mkdirSync(copy, { recursive: true, mode: 0o700 });
  for (const f of ['approver.token', 'agent.token', 'pacioli.books.db'])
    fs.copyFileSync(path.join(real, f), path.join(copy, f));
  for (const f of ['approver.token', 'agent.token'])
    fs.chmodSync(path.join(copy, f), 0o600);
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const owners = async () => {
    const list = await call('GET', '/api/companies', MAIN_TOKEN);
    return [
      (list.json.companies as { id: string }[]).map((c) => c.id),
      (list.json.archived as { id: string }[]).map((a) => a.id),
      (list.json.broken as { id: string; reason: string }[])
        .filter((b) => /acme/.test(b.id))
        .map((b) => `${b.id}:${b.reason}`),
    ];
  };
  t.deepEqual(
    await owners(),
    [['main'], ['acme-vn'], ['acme-copy:duplicate_tokens']],
    'at boot: acme-vn archived, acme-copy duplicate_tokens, neither open'
  );

  // A build record that would back the file up (a sha it hasn't seen).
  const build = path.join(dir, 'build-73');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(
    path.join(build, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test73sha', version: '0.0.73' })
  );
  const backups = path.join(real, 'backups');
  const backupsNow = () =>
    fs.existsSync(backups) ? fs.readdirSync(backups).sort() : [];
  const before = backupsNow();
  setBackupAppRoot(build);
  let refused: Awaited<ReturnType<typeof call>>;
  try {
    refused = await call(
      'POST',
      '/api/companies/acme-vn/unarchive',
      MAIN_TOKEN,
      owner()
    );
  } finally {
    setBackupAppRoot(path.resolve(__dirname, '..', '..'));
  }
  const message = String(
    (refused.json.error as { message?: string } | undefined)?.message
  );
  t.deepEqual(
    [
      refused.status,
      code(refused),
      message.includes('folder acme-copy'),
      message.includes(acme.approverToken) || message.includes(acme.agentToken),
    ],
    [409, 'duplicate_tokens', true, false],
    'unarchive: 409 duplicate_tokens, naming the copy, never a token'
  );
  t.deepEqual(
    [
      ...(await owners()),
      fs.existsSync(path.join(real, 'archived.json')),
      backupsNow(),
    ],
    [['main'], ['acme-vn'], ['acme-copy:duplicate_tokens'], true, before],
    'nothing changed: still archived (marker kept), and no backup was made'
  );
  const session = await call('GET', '/api/session', acme.approverToken);
  const agentCall = await tool('get_setup_status', acme.agentToken, {});
  const mainOk = await tool('get_setup_status', MAIN_AGENT, {});
  t.deepEqual(
    [
      [session.status, code(session)],
      [agentCall.status, code(agentCall)],
      mainOk.status,
    ],
    [[401, 'company_token_required'], [401, 'company_token_required'], 200],
    "acme's tokens are still 401; main's token works"
  );

  // The copy moved aside, without a restart: unarchive goes through, and
  // (verifier-2 r61 note 1, lead r74) the owner's list no longer shows the
  // copy that has gone as broken.
  fs.renameSync(copy, path.join(dir, 'acme-copy.moved'));
  const back = await call(
    'POST',
    '/api/companies/acme-vn/unarchive',
    MAIN_TOKEN,
    owner()
  );
  t.deepEqual(
    [back.status, (back.json.company as { id?: string } | undefined)?.id],
    [200, 'acme-vn'],
    'with the copy moved aside (no restart): unarchived'
  );
  t.deepEqual(
    await owners(),
    [['main', 'acme-vn'], [], []],
    "the owner's list: acme-vn open, nothing archived, and the moved copy is no longer listed as broken"
  );
});

test('companies (verifier-2 r45 item 1): a new install made on the setup page; the owner adds a company without a restart', async (t) => {
  await running.close();
  const fresh = path.join(dir, 'fresh');
  fs.mkdirSync(fresh, { mode: 0o700 });
  running = await startServer({
    port: 0,
    dbPath: path.join(fresh, 'pacioli.books.db'),
    newCompany: {},
    companySetup: 'page',
  });
  t.equal(running.setupPending, true, 'waiting for the setup page');
  const early = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'too-early',
    companyName: 'Sớm Quá',
    country: 'Vietnam',
  });
  t.deepEqual(
    [early.status, code(early)],
    [409, 'no_data_dir'],
    'before main is made: refused'
  );
  t.match(
    String((early.json.error as { message?: string })?.message),
    /the setup page hasn't made it/,
    'saying why (not "in memory" alone)'
  );
  const setup = await call('POST', '/api/setup/company', MAIN_TOKEN, {
    companyName: 'Fresh Setup Co',
    country: 'United States',
  });
  t.equal(setup.status, 200, 'main made on the setup page');
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'fresh-vn',
    companyName: 'Công ty Mới Lập',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'the owner makes a company, no restart');
  t.ok(
    fs.existsSync(
      path.join(fresh, 'companies', 'fresh-vn', 'pacioli.books.db')
    ),
    "beside main's file"
  );
  const s = await call(
    'GET',
    '/api/session',
    made.json.approverToken as string
  );
  t.equal(
    (s.json.company as { name?: string })?.name,
    'Công ty Mới Lập',
    'its session answers for it'
  );
});

test('companies: close', async (t) => {
  await running.close();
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
