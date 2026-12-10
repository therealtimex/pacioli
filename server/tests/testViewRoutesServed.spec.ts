/**
 * Pacioli r129 (milestone v0.4.7 S2-3): every view in VIEW_ROUTES is served.
 *
 * GET /api/view/form-990-summary (#94), /sales-tax (#30) and /1099-totals
 * (#31) were listed in VIEW_ROUTES and implemented in viewHttp.ts, but
 * server/routes/view.ts had no route for them, so every caller got 404.
 *
 * 1. The three, through the server, per caller: the owner 200 (JSON and
 *    CSV), the agent key 403, no key 401; a named approver 200 and a viewer
 *    403 VIEWER_NOT_ALLOWED. They're not in VIEWER_VIEWS (#95: a viewer reads
 *    the statements and their supporting views; tax and filing previews
 *    aren't on that list).
 * 2. The sweep: every VIEW_ROUTES entry has a path in VIEW_PATHS and a
 *    route on the server. Each path with no key is the view's own 401, never
 *    the router's 404 (not_found).
 * 2b. Every `GET /api/view/…` path documented in agent-tools/VIEW.md is
 *    served the same way (a path spelled differently in VIEW_PATHS fails here).
 *
 * Synthetic names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { VIEW_ROUTES } from 'agent-tools/viewHttp';
import { RunningServer, startServer } from 'server/app';
import { VIEW_PATHS } from 'server/routes/view';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-viewroutes-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'viewroutes-owner-approver-QRSTUVWXYZqrstuvwxyz01';
const AGENT = 'viewroutes-agent-token-QRSTUVWXYZqrstuvwxyz0123';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
let running: RunningServer | undefined;
const approver = { token: '' };
const viewer = { token: '' };

type Answer = { status: number; json: Any; text: string; type: string };

async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
): Promise<Answer> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    // not JSON
  }
  return {
    status: res.status,
    json,
    text,
    type: res.headers.get('content-type') ?? '',
  };
}

const codeOf = (r: Answer): string | undefined =>
  (r.json?.error && typeof r.json.error === 'object'
    ? r.json.error.code
    : undefined) ?? r.json?.code;

const THREE: [string, string, string][] = [
  // [path with its query, the answer's key, what it reports]
  [
    '/api/view/form-990-summary?fiscalYear=2026&firstTaxYear=2026',
    'form990',
    'Form 990 summary',
  ],
  [
    '/api/view/sales-tax?from=2026-01-01&to=2026-12-31',
    'salesTax',
    'sales tax',
  ],
  ['/api/view/1099-totals?year=2026', 'form1099', '1099 totals'],
];

test('setup: a US nonprofit company, the owner key, a named approver and a viewer', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Example Nonprofit Co',
      country: 'United States',
      chartOfAccounts: 'us-nonprofit',
      fiscalYearStart: '2026-01-01',
    },
  });
  const make = async (kind: string, fullName: string) => {
    const r = await call('POST', '/api/approvals/credentials', OWNER_KEY, {
      approverId: 'Example Owner',
      approverKind: 'human',
      reason: 'r129 test',
      kind,
      fullName,
    });
    t.equal(r.status, 201, `${kind} sign-in made`);
    return r.json.token as string;
  };
  approver.token = await make('approver', 'Example Treasurer');
  viewer.token = await make('viewer', 'Board Member A');
});

test('1. form-990-summary, sales-tax and 1099-totals: who reads them', async (t) => {
  for (const [p, key, what] of THREE) {
    // task 99 v2 (lead's decision): a viewer reads the Form 990 summary.
    const viewerReads = key === 'form990';
    const owner = await call('GET', p, OWNER_KEY);
    const csv = await call('GET', `${p}&format=csv`, OWNER_KEY);
    const named = await call('GET', p, approver.token);
    const agent = await call('GET', p, AGENT);
    const none = await call('GET', p, null);
    const seen = await call('GET', p, viewer.token);
    t.deepEqual(
      [
        [owner.status, owner.json[key] !== undefined],
        [csv.status, typeof csv.json[key]?.csv === 'string'],
        [named.status, named.json[key] !== undefined],
        [agent.status, codeOf(agent) !== 'not_found'],
        [none.status, codeOf(none) !== 'not_found'],
        viewerReads
          ? [seen.status, seen.json[key] !== undefined]
          : [seen.status, codeOf(seen)],
      ],
      [
        [200, true],
        [200, true],
        [200, true],
        [403, true],
        [401, true],
        viewerReads ? [200, true] : [403, 'VIEWER_NOT_ALLOWED'],
      ],
      `${what}: owner 200 (JSON and CSV), named approver 200, agent key 403, no key 401, viewer ${
        viewerReads ? '200' : '403 VIEWER_NOT_ALLOWED'
      }`
    );
    // task 99 v2 (verifier note 3): the agent key's 403 on a view says it
    // reads the same figures with the agent tools, not "decide approvals".
    const words = String(agent.json?.error ?? '');
    t.ok(
      /agent tools/.test(words) && !/decide approvals/.test(words),
      `${what}: the agent key's refusal names the agent tools (${words})`
    );
  }
});

test('2. the sweep: every VIEW_ROUTES entry is served', async (t) => {
  t.deepEqual(
    Object.keys(VIEW_PATHS).sort(),
    [...VIEW_ROUTES].sort(),
    'VIEW_PATHS names every VIEW_ROUTES entry, and nothing else'
  );
  const missed: string[] = [];
  for (const route of VIEW_ROUTES) {
    const pattern = VIEW_PATHS[route] as string | undefined;
    if (!pattern) {
      missed.push(`${route}: no path`);
      continue;
    }
    const p = pattern.replace(/:[A-Za-z]+/g, 'x');
    const r = await call('GET', p, null);
    if (r.status !== 401 || codeOf(r) === 'not_found')
      missed.push(`${route} ${p}: ${r.status} ${codeOf(r) ?? ''}`);
  }
  t.deepEqual(
    missed,
    [],
    `each of the ${VIEW_ROUTES.length} views answers its own 401 with no key, never the router's 404`
  );
});

test('1c. the US payroll tax views (task 103p): owner, named approver and viewer read them; the agent key 403, no key 401', async (t) => {
  for (const [p, key] of [
    ['/api/view/form-941?year=2026&quarter=1', 'form941'],
    ['/api/view/deposit-schedule?year=2026', 'depositSchedule'],
    [
      '/api/view/payroll-liabilities?from=2026-01-01&to=2026-03-31',
      'payrollLiabilities',
    ],
  ] as const) {
    const answers = await Promise.all(
      [OWNER_KEY, approver.token, viewer.token, AGENT, null].map((k) =>
        call('GET', p, k)
      )
    );
    t.deepEqual(
      answers.map((r, i) =>
        i < 3 ? [r.status, r.json[key]?.preview] : [r.status, codeOf(r)]
      ),
      [
        [200, true],
        [200, true],
        [200, true],
        [403, 'FORBIDDEN'],
        [401, 'UNAUTHORIZED'],
      ],
      `${p}: owner, approver, viewer 200 (a preview); agent 403; none 401`
    );
  }
});

test('2b. every view VIEW.md documents is served (the S2-3 gap was documented-but-404)', async (t) => {
  const doc = fs.readFileSync(
    path.join(__dirname, '../../agent-tools/VIEW.md'),
    'utf8'
  );
  const documented = [
    ...new Set(doc.match(/GET \/api\/view\/[^\s?`|]+/g) ?? []),
  ].map((s) => s.slice(4));
  const missed: string[] = [];
  for (const pattern of documented) {
    const p = pattern.replace(/:[A-Za-z0-9]+/g, 'x');
    const r = await call('GET', p, null);
    if (r.status !== 401 || codeOf(r) === 'not_found')
      missed.push(`${pattern}: ${r.status} ${codeOf(r) ?? ''}`);
  }
  t.ok(documented.length >= 70, `${documented.length} documented paths read`);
  t.deepEqual(missed, [], 'each answers its own 401 with no key, never 404');
});

test('teardown', async (t) => {
  if (running) await running.close();
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  t.pass('environment restored');
});
