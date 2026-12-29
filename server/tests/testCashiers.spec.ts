/**
 * Pacioli (#65 P1, plan-65, lead tools-task r75/r76): cashiers' draft-only
 * sign-ins, through the server.
 *
 * - The company's approver makes, lists and revokes them; each is audited
 *   in that company's log; the token is answered once, and only the
 *   SHA-256 of the whole token is kept.
 * - Deny by default: a live cashier gets 403 CASHIER_NOT_ALLOWED on every
 *   route but /api/session (the till opens to cashiers in P2), and on the
 *   agent tools, on loopback or not.
 * - A cashier-shaped token that is no live cashier of an open company
 *   (revoked, unknown, malformed, or of an archived company) is 401
 *   `cashier_token_invalid`, never main's by default.
 * - No token in the company file, its backup, or any log, across a restart.
 */
import Database from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { setBackupAppRoot } from '../companyArchive';
import { companies } from '../companies';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cashiers-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-cashiers-0123456789';
const MAIN_AGENT = 'main-agent-token-for-cashiers-0123456789ab';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
/** Every token made here, to look for in files and logs. */
const madeTokens: string[] = [];
const logged: string[] = [];
const realConsole = {
  log: console.log,
  error: console.error,
  warn: console.warn,
  info: console.info,
};

type Answer = { status: number; json: Record<string, unknown> };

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
    // a page or an asset
  }
  return { status: res.status, json };
}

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
            json: JSON.parse(text || '{}') as Record<string, unknown>,
          })
        );
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

const code = (r: Answer) =>
  ((r.json.error as { code?: string }) ?? {}).code ?? r.json.code;
const tool = (name: string, token: string | null) =>
  call('POST', `/api/agent-tools/${name}`, token, {});
const approver = (extra: Record<string, unknown> = {}) => ({
  approverId: 'owner-1',
  reason: '#65 test',
  ...extra,
});
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const start = () =>
  startServer({ port: 0, dbPath, newCompany: {} }).then((r) => {
    running = r;
  });

let lan = { id: '', token: '' };
/** main's cashiers in the order made (its list). */
const mainIds: string[] = [];
let minh = { id: '', token: '' };

test('setup: main, the log captured', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  // Recorded and passed on (tape itself prints through console.log).
  for (const k of ['log', 'error', 'warn', 'info'] as const)
    console[k] = (...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
      realConsole[k](...args);
    };
  // Made without an agent key, so that "agents always need their key" isn't
  // set, as in a company from before it (issues 363 and 372).
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Cửa Hàng Chính', country: 'Vietnam' },
  });
  await running.close();
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  await start();
  const s = await call('GET', '/api/session', MAIN_TOKEN);
  t.equal((s.json.company as { id: string }).id, 'main', 'main is open');
  const bare = await tool('get_setup_status', null);
  const manifest = await call('GET', '/api/agent-tools', null);
  t.deepEqual(
    [bare.status, manifest.status],
    [200, 200],
    'no cashier yet: the agent tools answer on loopback without a token, as before (lead r77)'
  );
});

test('make: the approver only; the fields; the token once; the whole token digested', async (t) => {
  const noFields = await call('POST', '/api/till/cashiers', MAIN_TOKEN, {
    fullName: 'Lan',
  });
  const noName = await call(
    'POST',
    '/api/till/cashiers',
    MAIN_TOKEN,
    approver({ fullName: '  ' })
  );
  const agentMakes = await call(
    'POST',
    '/api/till/cashiers',
    MAIN_AGENT,
    approver({ fullName: 'Lan' })
  );
  t.deepEqual(
    [
      [noFields.status, code(noFields)],
      [noName.status, code(noName)],
      [agentMakes.status, code(agentMakes)],
    ],
    [
      [400, 'approver_fields'],
      [400, 'cashier_fields'],
      [403, 'FORBIDDEN'],
    ],
    'refused: no approverId/reason; an empty name; the agent token'
  );

  const made = await call(
    'POST',
    '/api/till/cashiers',
    MAIN_TOKEN,
    approver({ fullName: 'Nguyễn Thị Lan' })
  );
  const cashier = made.json.cashier as Record<string, unknown>;
  const token = made.json.token as string;
  lan = { id: cashier.id as string, token };
  madeTokens.push(token);
  mainIds.push(lan.id);
  t.deepEqual(
    [
      made.status,
      /^CSH-[0-9a-f]{8}$/.test(lan.id),
      /^pacioli-cashier-[0-9a-f]{64}$/.test(token),
      cashier.fullName,
      cashier.madeBy,
      cashier.revokedAt,
    ],
    [200, true, true, 'Nguyễn Thị Lan', 'owner-1', null],
    'made: a CSH- id, the token (pacioli-cashier- + 64 hex), shown here once'
  );

  // core-dev r64 point 2: the digest is of the whole token, not its tail.
  const db = new Database(dbPath, { readonly: true });
  const row = db
    .prepare('select tokenDigest from TillCashier where name = ?')
    .get(lan.id) as { tokenDigest: string };
  db.close();
  const tail = token.slice('pacioli-cashier-'.length);
  t.deepEqual(
    [
      row.tokenDigest === sha(token),
      row.tokenDigest === sha(tail),
      row.tokenDigest === tail,
    ],
    [true, false, false],
    'stored: sha256(the whole token), not the tail nor its digest'
  );

  const second = await call(
    'POST',
    '/api/till/cashiers',
    MAIN_TOKEN,
    approver({ fullName: 'Lê Văn Minh' })
  );
  minh = {
    id: (second.json.cashier as { id: string }).id,
    token: second.json.token as string,
  };
  // lead r78: the first live cashier's answer tells the Human the agent
  // now needs its token on this machine; the second's doesn't.
  t.deepEqual(
    [
      [made.json.agentTokenNowRequired, made.json.agentTokenNote],
      [second.json.agentTokenNowRequired, second.json.agentTokenNote],
    ],
    [
      [
        true,
        "From now on, agents need this company's agent token on this machine too. Show it (POST /api/agent-token) and give it to your agent.",
      ],
      [undefined, undefined],
    ],
    "one company open: the first cashier's answer carries the note (main's agent.token); the second's doesn't"
  );
  madeTokens.push(minh.token);
  mainIds.push(minh.id);

  const list = await call('GET', '/api/till/cashiers', MAIN_TOKEN);
  const listed = list.json.cashiers as Record<string, unknown>[];
  t.deepEqual(
    listed.map((c) => [c.id, c.fullName, c.revokedAt]),
    [
      [lan.id, 'Nguyễn Thị Lan', null],
      [minh.id, 'Lê Văn Minh', null],
    ],
    'listed, oldest first'
  );
  t.deepEqual(
    Object.keys(listed[0]).sort(),
    [
      'fullName',
      'id',
      'madeAt',
      'madeBy',
      'revokeReason',
      'revokedAt',
      'revokedBy',
    ],
    'the list holds no digest and no token'
  );
  const actions = await call('GET', '/api/approvals/actions', MAIN_TOKEN);
  const text = JSON.stringify(actions.json);
  const creates = (
    actions.json.actions as {
      action: string;
      approverId: string;
      detail: Record<string, unknown>;
    }[]
  ).filter((a) => a.action === 'cashier_create');
  t.deepEqual(
    [
      creates.map((a) => [a.approverId, a.detail.cashier, a.detail.fullName]),
      text.includes(lan.token) || text.includes(sha(lan.token)),
    ],
    [
      [
        ['owner-1', minh.id, 'Lê Văn Minh'],
        ['owner-1', lan.id, 'Nguyễn Thị Lan'],
      ],
      false,
    ],
    "audited cashier_create in the company's log, without the token or its digest"
  );
});

/** An agent tool on loopback: its status and code. */
const loopback = async (token: string | null) => {
  const a = await tool('get_setup_status', token);
  return [a.status, code(a) ?? null];
};
const NEEDS_TOKEN: [number, unknown] = [401, 'UNAUTHORIZED'];

test('lead r77: with a live cashier, the agent tools need the agent token on loopback too', async (t) => {
  const bare = await tool('get_setup_status', null);
  const manifest = await call('GET', '/api/agent-tools', null);
  t.deepEqual(
    [
      [bare.status, code(bare)],
      /has cashier sign-ins/.test(
        String((bare.json as { error?: unknown }).error)
      ),
      [manifest.status, code(manifest)],
      await loopback('not-the-agent-token-0123456789abcdef'),
      await loopback(MAIN_AGENT),
    ],
    [NEEDS_TOKEN, true, NEEDS_TOKEN, NEEDS_TOKEN, [200, null]],
    'no bearer, the manifest, a wrong bearer: 401 saying why; the agent token: 200'
  );
});

test('a cashier signs in: /api/session gives the role; the approver keeps it', async (t) => {
  const asCashier = await call('GET', '/api/session', lan.token);
  const asApprover = await call('GET', '/api/session', MAIN_TOKEN);
  t.deepEqual(
    [
      asCashier.status,
      (asCashier.json.company as { id: string }).id,
      asCashier.json.role,
      asCashier.json.cashier,
      asApprover.json.role,
      asApprover.json.cashier,
    ],
    [
      200,
      'main',
      'cashier',
      { id: lan.id, fullName: 'Nguyễn Thị Lan' },
      'approver',
      undefined,
    ],
    'cashier: role cashier with id and name; approver: role approver'
  );
});

/** Routes that answer without a company (pages, health, setup's own token). */
const PUBLIC = new Set([
  'GET /health',
  'GET /api/health',
  'GET /api',
  'GET /api/sign-in-help',
  // Issue 414: whoever signs in has no sign-in yet; the name and password say.
  'POST /api/sign-in',
  // Issue 414 U3: a route of no company; only an approver's waiting browser
  // gets an answer there (tested below: any other key is refused).
  'GET /api/my-sign-in/waiting',
  // And its own sign-out (339177b3's S3-1), refused the same way.
  'POST /api/my-sign-in/waiting/sign-out',
  'GET /',
  'GET /assets/:file',
  'GET /pdf-frame/:file',
  'GET /pdf-frame/pdfjs/:file',
  'GET /setup',
  'GET /setup/:file',
  'GET /api/setup',
  'POST /api/setup/claim',
  'GET /api/setup/company',
  'POST /api/setup/company',
]);

/**
 * #65 P2 (lead r121): the till's routes and views, opened to a cashier with
 * the session rules (agent-tools/tests/testTillCashierRules); every other
 * route stays denied.
 */
const TILL = new Set([
  'POST /api/till/sessions',
  'POST /api/till/sessions/:name/:what',
  'POST /api/till/sessions/:name/sales/:invoice/discard',
  'GET /api/view/tills',
  'GET /api/view/till-sessions',
  'GET /api/view/till-sessions/:name',
  'GET /api/view/till-items',
  'GET /api/view/till-return-source',
  'GET /api/view/till-receipt/:invoice',
]);

test('deny by default: a live cashier gets 403 CASHIER_NOT_ALLOWED on every route but /api/session and the till (P2)', async (t) => {
  const all = running.router.routes.filter(
    (r) =>
      ['GET', 'POST', 'PATCH'].includes(r.method) &&
      !PUBLIC.has(`${r.method} ${r.pattern}`) &&
      r.pattern !== '/api/session'
  );
  const till = all.filter((r) => TILL.has(`${r.method} ${r.pattern}`));
  t.equal(
    till.length,
    TILL.size,
    `the ${TILL.size} till routes and views are all registered`
  );
  const routes = all.filter((r) => !TILL.has(`${r.method} ${r.pattern}`));
  const wrong: string[] = [];
  for (const r of routes) {
    const p = r.pattern.replace(/:[a-zA-Z]+/g, 'CSH-00000000');
    const a = await call(
      r.method,
      p,
      lan.token,
      r.method === 'GET' ? undefined : {}
    );
    if (a.status !== 403 || code(a) !== 'CASHIER_NOT_ALLOWED')
      wrong.push(`${r.method} ${r.pattern}: ${a.status} ${String(code(a))}`);
  }
  t.ok(routes.length >= 40, `${routes.length} routes swept`);
  t.deepEqual(wrong, [], 'each one: 403 CASHIER_NOT_ALLOWED');
  const waiting = await call('GET', '/api/my-sign-in/waiting', lan.token);
  t.deepEqual(
    [waiting.status, code(waiting)],
    [401, 'SIGN_IN_REFUSED'],
    'the one route of a waiting approver: refused, nothing told'
  );
  const out = await call(
    'POST',
    '/api/my-sign-in/waiting/sign-out',
    lan.token,
    {}
  );
  t.deepEqual(
    [out.status, code(out)],
    [401, 'SIGN_IN_REFUSED'],
    'and its own sign-out: refused, nothing ended'
  );
  t.ok(
    !routes.some((r) => r.pattern.startsWith('/api/till/sessions')) &&
      routes.some((r) => r.pattern === '/api/till/cashiers') &&
      routes.some((r) => r.pattern.startsWith('/api/approvals')) &&
      routes.some((r) => r.pattern.startsWith('/api/view/')),
    "among them: the cashiers, approvals and the other views (the till is P2's, out of this sweep)"
  );
});

test('the agent tools refuse a cashier, on loopback and not (plan-65 A)', async (t) => {
  const loop = await tool('get_setup_status', lan.token);
  const remote = await remoteTool('get_setup_status', lan.token);
  const write = await call('POST', '/api/agent-tools/create_party', lan.token, {
    idempotencyKey: 'cashier-party-1',
    agentId: 'x',
    reason: 'x',
    name: 'Never Made',
    role: 'Customer',
  });
  t.deepEqual(
    [
      [loop.status, code(loop)],
      [remote.status, code(remote)],
      [write.status, code(write)],
    ],
    [
      [403, 'CASHIER_NOT_ALLOWED'],
      [403, 'CASHIER_NOT_ALLOWED'],
      [403, 'CASHIER_NOT_ALLOWED'],
    ],
    'loopback, remote Host, and a write: 403'
  );
  const db = new Database(dbPath, { readonly: true });
  const parties = db
    .prepare("select count(*) n from Party where name = 'Never Made'")
    .get() as { n: number };
  db.close();
  t.equal(parties.n, 0, 'nothing written');
});

test('a cashier-shaped token that is no live cashier: 401 cashier_token_invalid, never main by default (plan-65 B)', async (t) => {
  const unknown = `pacioli-cashier-${'0'.repeat(64)}`;
  const malformed = 'pacioli-cashier-short';
  const out: [number, unknown][] = [];
  for (const token of [unknown, malformed]) {
    for (const a of [
      await call('GET', '/api/session', token),
      await tool('get_setup_status', token),
      await call('GET', '/api/view/company', token),
    ])
      out.push([a.status, code(a)]);
  }
  t.deepEqual(
    out,
    Array(6).fill([401, 'cashier_token_invalid']),
    'unknown and malformed, with main alone: 401 on the session, a loopback agent tool and a view'
  );
});

test('revoke: the approver only; from the next request on; never twice', async (t) => {
  const byCashier = await call(
    'POST',
    `/api/till/cashiers/${lan.id}/revoke`,
    lan.token,
    approver()
  );
  const unknown = await call(
    'POST',
    '/api/till/cashiers/CSH-ffffffff/revoke',
    MAIN_TOKEN,
    approver()
  );
  const noReason = await call(
    'POST',
    `/api/till/cashiers/${lan.id}/revoke`,
    MAIN_TOKEN,
    { approverId: 'owner-1' }
  );
  t.deepEqual(
    [
      [byCashier.status, code(byCashier)],
      [unknown.status, code(unknown)],
      [noReason.status, code(noReason)],
    ],
    [
      [403, 'CASHIER_NOT_ALLOWED'],
      [404, 'cashier_not_found'],
      [400, 'approver_fields'],
    ],
    'refused: by the cashier; an unknown id; no reason'
  );
  // Mid-session (lead r75): the sign-in works, then is revoked.
  const before = await call('GET', '/api/session', lan.token);
  const revoked = await call(
    'POST',
    `/api/till/cashiers/${lan.id}/revoke`,
    MAIN_TOKEN,
    approver({ reason: 'left the shop' })
  );
  const after = await call('GET', '/api/session', lan.token);
  const afterTool = await tool('get_setup_status', lan.token);
  const other = await call('GET', '/api/session', minh.token);
  const again = await call(
    'POST',
    `/api/till/cashiers/${lan.id}/revoke`,
    MAIN_TOKEN,
    approver()
  );
  t.deepEqual(
    [
      before.status,
      revoked.status,
      (revoked.json.cashier as Record<string, unknown>).revokedBy,
      (revoked.json.cashier as Record<string, unknown>).revokeReason,
      [after.status, code(after)],
      [afterTool.status, code(afterTool)],
      [other.status, other.json.role],
      [again.status, code(again)],
    ],
    [
      200,
      200,
      'owner-1',
      'left the shop',
      [401, 'cashier_token_invalid'],
      [401, 'cashier_token_invalid'],
      [200, 'cashier'],
      [409, 'cashier_revoked'],
    ],
    "revoked: the next request is 401; another cashier's sign-in still works; not twice"
  );
  const actions = await call('GET', '/api/approvals/actions', MAIN_TOKEN);
  const revokes = (
    actions.json.actions as {
      action: string;
      reason: string;
      detail: Record<string, unknown>;
    }[]
  ).filter((a) => a.action === 'cashier_revoke');
  t.deepEqual(
    revokes.map((a) => [a.detail.cashier, a.reason]),
    [[lan.id, 'left the shop']],
    'audited cashier_revoke'
  );
});

test('after a restart: read again from the file; the revoked one stays refused', async (t) => {
  await running.close();
  await start();
  // First, before any cashier's sign-in is seen: the agent tools read the
  // company's cashiers themselves.
  t.deepEqual(
    await loopback(null),
    NEEDS_TOKEN,
    'right after the restart: no bearer on loopback is 401 (Minh is live)'
  );
  const a = await call('GET', '/api/session', minh.token);
  const b = await call('GET', '/api/session', lan.token);
  t.deepEqual(
    [
      [a.status, (a.json.cashier as { id?: string } | undefined)?.id],
      [b.status, code(b)],
    ],
    [
      [200, minh.id],
      [401, 'cashier_token_invalid'],
    ],
    'Minh signs in; Lan is 401'
  );
});

test('lead r77: after the last cashier is revoked, loopback is as before; a new one closes it again', async (t) => {
  const revoked = await call(
    'POST',
    `/api/till/cashiers/${minh.id}/revoke`,
    MAIN_TOKEN,
    approver({ reason: 'the last one' })
  );
  const open = await loopback(null);
  const made = await call(
    'POST',
    '/api/till/cashiers',
    MAIN_TOKEN,
    approver({ fullName: 'Lê Văn Minh' })
  );
  minh = {
    id: (made.json.cashier as { id: string }).id,
    token: made.json.token as string,
  };
  madeTokens.push(minh.token);
  mainIds.push(minh.id);
  t.deepEqual(
    [
      revoked.status,
      open,
      made.status,
      made.json.agentTokenNowRequired,
      await loopback(null),
    ],
    [200, [200, null], 200, true, NEEDS_TOKEN],
    'none live: 200 without a token; one made again carries the note, and: 401'
  );
});

test('agent-dev r117 note 1: a revoke that fails leaves the cashier as it was, in memory too', async (t) => {
  const made = await call(
    'POST',
    '/api/till/cashiers',
    MAIN_TOKEN,
    approver({ fullName: 'Đỗ Thị Hoa' })
  );
  const hoa = {
    id: (made.json.cashier as { id: string }).id,
    token: made.json.token as string,
  };
  madeTokens.push(hoa.token);
  mainIds.push(hoa.id);
  // The stored digest in capitals (by hand, outside the server): the
  // model then refuses the revoke's write, inside its transaction.
  const set = (upper: boolean) => {
    const db = new Database(dbPath);
    const digest = sha(hoa.token);
    db.prepare('update TillCashier set tokenDigest = ? where name = ?').run(
      upper ? digest.toUpperCase() : digest,
      hoa.id
    );
    db.close();
  };
  set(true);
  const failed = await call(
    'POST',
    `/api/till/cashiers/${hoa.id}/revoke`,
    MAIN_TOKEN,
    approver()
  );
  const still = await call('GET', '/api/session', hoa.token);
  const db = new Database(dbPath, { readonly: true });
  const row = db
    .prepare('select revokedAt from TillCashier where name = ?')
    .get(hoa.id) as { revokedAt: string | null };
  db.close();
  t.deepEqual(
    [failed.status >= 400, [still.status, still.json.role], row.revokedAt],
    [true, [200, 'cashier'], null],
    'the write refused: nothing stored, and Hoa still signs in (restored in memory)'
  );
  set(false);
  const done = await call(
    'POST',
    `/api/till/cashiers/${hoa.id}/revoke`,
    MAIN_TOKEN,
    approver()
  );
  const after = await call('GET', '/api/session', hoa.token);
  t.deepEqual(
    [done.status, [after.status, code(after)]],
    [200, [401, 'cashier_token_invalid']],
    'once the file is right: revoked, and refused'
  );
});

let acme = { approverToken: '', agentToken: '' };
let acmeCashier = { id: '', token: '' };

test('several companies: a cashier belongs to one; archive refuses it, unarchive brings it back', async (t) => {
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'acme-vn',
    companyName: 'Công ty Tách Biệt',
    country: 'Vietnam',
  });
  acme = {
    approverToken: made.json.approverToken as string,
    agentToken: made.json.agentToken as string,
  };
  const c = await call(
    'POST',
    '/api/till/cashiers',
    acme.approverToken,
    approver({ fullName: 'Phạm Thu Hà' })
  );
  acmeCashier = {
    id: (c.json.cashier as { id: string }).id,
    token: c.json.token as string,
  };
  // lead r80 (verifier-2 r63 note 1): with two companies open the agent
  // token was required already, so acme's first cashier carries no note.
  t.deepEqual(
    [c.status, c.json.agentTokenNowRequired, c.json.agentTokenNote],
    [200, undefined, undefined],
    "two companies open: acme's first cashier carries no note (the token was needed already)"
  );
  madeTokens.push(acmeCashier.token);
  const acmeSession = await call('GET', '/api/session', acmeCashier.token);
  const mainSession = await call('GET', '/api/session', minh.token);
  const named = await call(
    'GET',
    '/api/session',
    acmeCashier.token,
    undefined,
    {
      'x-pacioli-company': 'main',
    }
  );
  const acmeList = await call('GET', '/api/till/cashiers', acme.approverToken);
  const mainList = await call('GET', '/api/till/cashiers', MAIN_TOKEN);
  const acmeTool = await tool('get_setup_status', acmeCashier.token);
  t.deepEqual(
    [
      [acmeSession.status, (acmeSession.json.company as { id: string }).id],
      [mainSession.status, (mainSession.json.company as { id: string }).id],
      [named.status, code(named)],
      (acmeList.json.cashiers as { id: string }[]).map((x) => x.id),
      (mainList.json.cashiers as { id: string }[]).map((x) => x.id),
      [acmeTool.status, code(acmeTool)],
    ],
    [
      [200, 'acme-vn'],
      [200, 'main'],
      [403, 'company_mismatch'],
      [acmeCashier.id],
      mainIds,
      [403, 'CASHIER_NOT_ALLOWED'],
    ],
    "each cashier is its own company's; the lists are apart; acme's agent tools refuse acme's cashier"
  );

  const archived = await call(
    'POST',
    '/api/companies/acme-vn/archive',
    MAIN_TOKEN,
    approver()
  );
  t.equal(archived.status, 200, 'acme archived');
  const gone = [
    await call('GET', '/api/session', acmeCashier.token),
    await tool('get_setup_status', acmeCashier.token),
  ].map((a) => [a.status, code(a)]);
  t.deepEqual(
    gone,
    [
      [401, 'cashier_token_invalid'],
      [401, 'cashier_token_invalid'],
    ],
    "archived: acme's cashier is 401 with main alone (not main's session, not main's agent tools)"
  );

  // Unarchive under a build record, so the file is backed up first.
  const build = path.join(dir, 'build-65');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(
    path.join(build, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test65sha', version: '0.0.65' })
  );
  setBackupAppRoot(build);
  let back: Answer;
  try {
    back = await call(
      'POST',
      '/api/companies/acme-vn/unarchive',
      MAIN_TOKEN,
      approver()
    );
  } finally {
    setBackupAppRoot(path.resolve(__dirname, '..', '..'));
  }
  const backup = (back.json.backup as { backup: string | null }).backup;
  const again = await call('GET', '/api/session', acmeCashier.token);
  t.deepEqual(
    [back.status, !!backup, [again.status, again.json.role]],
    [200, true, [200, 'cashier']],
    "unarchived after a backup; acme's cashier signs in again (read from the reopened file)"
  );
  const bytes = fs.readFileSync(backup as string);
  t.deepEqual(
    [
      bytes.includes(Buffer.from(acmeCashier.token)),
      bytes.includes(Buffer.from(sha(acmeCashier.token))),
    ],
    [false, true],
    'the backup holds the digest, never the token'
  );
});

test('no token in any company file or its journal, and none in the log', async (t) => {
  await running.close();
  const files = [
    dbPath,
    `${dbPath}-wal`,
    path.join(dir, 'companies', 'acme-vn', 'pacioli.books.db'),
    path.join(dir, 'companies', 'acme-vn', 'pacioli.books.db-wal'),
  ].filter((f) => fs.existsSync(f));
  const found: string[] = [];
  for (const f of files) {
    const bytes = fs.readFileSync(f);
    for (const token of madeTokens)
      if (bytes.includes(Buffer.from(token))) found.push(`${path.basename(f)}`);
  }
  t.ok(files.length >= 2, `${files.length} company files read`);
  t.deepEqual(found, [], 'no token in any of them');
  t.ok(logged.length > 0, `${logged.length} log lines captured`);
  t.deepEqual(
    logged.filter((l) => madeTokens.some((tk) => l.includes(tk))),
    [],
    'no token in the log'
  );
  await start();
});

test('agent-dev r117 note 2: a configured approver or agent token of the cashier shape stops the start', async (t) => {
  await running.close();
  const shaped = `pacioli-cashier-${'e'.repeat(64)}`;
  const out: string[] = [];
  for (const name of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN']) {
    const before = process.env[name];
    process.env[name] = shaped;
    try {
      await start();
      out.push(`${name}: started`);
      await running.close();
    } catch (e) {
      const m = String((e as Error).message);
      out.push(
        `${name}: ${
          m.includes('starts with pacioli-cashier-') && !m.includes(shaped)
            ? 'refused, naming the prefix'
            : m
        }`
      );
    } finally {
      process.env[name] = before;
    }
  }
  t.deepEqual(
    out,
    [
      'PACIOLI_APPROVER_TOKEN: refused, naming the prefix',
      'PACIOLI_AGENT_TOOL_TOKEN: refused, naming the prefix',
    ],
    'each refused before the port is bound, naming the prefix, never the token'
  );
  await start();
});

test('cashiers: close', async (t) => {
  await running.close();
  Object.assign(console, realConsole);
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
