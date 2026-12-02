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
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { serialized } from '../../agent-tools/invoke';
import { companies } from '../companies';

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

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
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
    // the page or an asset
  }
  return { status: res.status, json };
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
    newCompany: { companyName: 'Main Test Co', country: 'United States' },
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
  t.equal(
    approverOnTools.status,
    403,
    "acme's approver token is no agent credential"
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

test('companies: the posting block, lifted on the approver surface (#46 P3): acme decides and posts in its own file', async (t) => {
  const input = {
    idempotencyKey: 'companies-submit-1',
    agentId: 'company-agent',
    reason: 'test',
    schemaName: 'JournalEntry',
    name: 'JV-0001',
  };
  const acmeSubmit = await tool('submit_document', acme.agentToken, input);
  t.deepEqual(
    [
      acmeSubmit.json.code,
      (acmeSubmit.json.details as { reason?: string })?.reason,
    ],
    ['POSTING_REFUSED', 'company_signing_pending'],
    "acme's submit_document: refused, saying why"
  );
  // main's own agent token (verifier-2 r45 note 2: with no token, two
  // companies open, it would be a 401 before any posting check).
  const mainSubmit = await tool('submit_document', MAIN_AGENT, {
    ...input,
    idempotencyKey: 'companies-submit-2',
  });
  t.ok(
    ![401, 403].includes(mainSubmit.status),
    `main's agent token is let in (${mainSubmit.status})`
  );
  t.equal(
    mainSubmit.json.code,
    'NOT_FOUND',
    "main's, with main's agent token, passes the posting check and reaches the tool (no JV-0001)"
  );
  const decide = await call(
    'POST',
    '/api/approvals/APR-1/decide',
    acme.approverToken,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'x',
    }
  );
  t.equal(
    (decide.json as { code?: string }).code ?? code(decide),
    'NOT_FOUND',
    "acme's decide reaches acme's own file (no APR-1 there)"
  );
  // verifier-2 r45 note 1: the post half too (a batch post).
  const post = await call(
    'POST',
    '/api/approvals/APB-0001/post',
    acme.approverToken,
    { postedBy: 'human-1' }
  );
  t.equal(
    (post.json as { code?: string }).code ?? code(post),
    'NOT_FOUND',
    "acme's batch post reaches acme's own file (no APB-0001 there)"
  );
});

test('companies: work outside a request is refused once two are open (agent-dev r82)', async (t) => {
  t.equal(companies().length, 2);
  t.throws(
    () => serialized(async () => 1),
    /outside a request while 2 companies are open: run it in its company/,
    'serialized() outside a request'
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

/**
 * A row in a company file, as a file decided elsewhere would hold it: the
 * columns given, and any other NOT NULL column without a default filled.
 */
function writeRow(
  file: string,
  table: string,
  row: Record<string, string | null>
) {
  const db = new BetterSQLite3(file);
  try {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as {
      name: string;
      notnull: number;
      dflt_value: unknown;
      type: string;
    }[];
    const full: Record<string, unknown> = { ...row };
    for (const c of columns)
      if (!(c.name in full) && c.notnull && c.dflt_value === null)
        full[c.name] = /INT|REAL|NUM/i.test(c.type) ? 0 : 'x';
    const names = Object.keys(full);
    db.prepare(
      `INSERT INTO "${table}" (${names
        .map((n) => `"${n}"`)
        .join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
    ).run(...names.map((n) => full[n]));
  } finally {
    db.close();
  }
}

function setConsumed(file: string, table: string, name: string) {
  const db = new BetterSQLite3(file);
  try {
    db.prepare(`UPDATE "${table}" SET consumedAt = ? WHERE name = ?`).run(
      '2026-12-02T00:00:00.000Z',
      name
    );
  } finally {
    db.close();
  }
}

test('companies (lead r49 item 2b): a company file holding approved approvals not yet posted is not opened', async (t) => {
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'copied-vn',
    companyName: 'Công ty Bản Sao',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'the owner makes copied-vn');
  const copied = made.json as { approverToken: string };
  const file = path.join(dir, 'companies', 'copied-vn', 'pacioli.books.db');
  await running.close();

  // An approval decided elsewhere (main's signing), approved, not posted.
  writeRow(file, 'AgentApproval', {
    name: 'APR-COPY-0001',
    referenceType: 'SalesInvoice',
    referenceName: 'SINV-COPY-0001',
    action: 'submit',
    status: 'approved',
    consumedAt: null,
  });
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const listed = async () => {
    const all = await call('GET', '/api/companies', MAIN_TOKEN);
    return {
      text: JSON.stringify(all.json),
      open: (all.json.companies as { id: string }[]).map((c) => c.id),
      broken: all.json.broken,
    };
  };
  const refused = await listed();
  t.deepEqual(
    [refused.open, refused.broken],
    [
      ['main', 'acme-vn'],
      [
        { id: 'copied-vn', reason: 'approved_unposted_from_main_signing' },
        { id: 'half-made', reason: 'incomplete' },
      ],
    ],
    'not opened: broken, approved_unposted_from_main_signing'
  );
  t.notOk(
    /APR-COPY|SINV-COPY|Bản Sao/.test(refused.text),
    'nothing from its file is named'
  );
  const asCopied = await call('GET', '/api/session', copied.approverToken);
  t.deepEqual(
    [asCopied.status, code(asCopied)],
    [401, 'company_token_required'],
    'its token opens nothing'
  );

  // Posted (consumed): no longer held. An approved batch's unposted item is.
  await running.close();
  setConsumed(file, 'AgentApproval', 'APR-COPY-0001');
  writeRow(file, 'AgentApprovalBatch', {
    name: 'APB-COPY-0001',
    status: 'approved',
  });
  writeRow(file, 'AgentApprovalBatchItem', {
    name: 'APBI-COPY-0001',
    batch: 'APB-COPY-0001',
    referenceType: 'SalesInvoice',
    referenceName: 'SINV-COPY-0002',
    consumedAt: null,
  });
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const batch = await listed();
  t.deepEqual(
    [batch.open, batch.broken],
    [
      ['main', 'acme-vn'],
      [
        { id: 'copied-vn', reason: 'approved_unposted_from_main_signing' },
        { id: 'half-made', reason: 'incomplete' },
      ],
    ],
    "an approved batch's unposted item: not opened either"
  );

  // Everything posted: it opens.
  await running.close();
  setConsumed(file, 'AgentApprovalBatchItem', 'APBI-COPY-0001');
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  const opened = await listed();
  t.deepEqual(
    [opened.open, opened.broken],
    [
      ['main', 'acme-vn', 'copied-vn'],
      [{ id: 'half-made', reason: 'incomplete' }],
    ],
    'with nothing approved left unposted, it opens'
  );
  const session = await call('GET', '/api/session', copied.approverToken);
  t.equal(
    (session.json.company as { id: string }).id,
    'copied-vn',
    'and its token answers for it'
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
