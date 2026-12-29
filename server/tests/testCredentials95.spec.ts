/**
 * Pacioli #95 (plan-95, lead core-task r93): named approvers and viewers,
 * through the server.
 *
 * 1. The owner (the company's approver key) makes approver and viewer
 *    sign-ins; each token is answered once and only its digest is kept;
 *    a named approver gets OWNER_ONLY there, a viewer VIEWER_NOT_ALLOWED.
 * 2. Deny by default: a viewer gets 403 VIEWER_NOT_ALLOWED on every route
 *    but its allow-list (written out here, not read from the code), and
 *    on the agent tools; a named approver gets OWNER_ONLY on the owner's.
 * 3. A viewer's and a named approver's reads are recorded before they are
 *    answered; a failing record refuses the read (503 READ_NOT_RECORDED).
 *    The allow-listed answers carry no token or digest.
 * 4. A named approver decides as the person on their sign-in, and the
 *    credential is signed: editing it in the file fails the signature.
 * 5. The owner's name (ownerApproverName): the owner key refuses other
 *    Human names (APPROVER_NAME_MISMATCH); a Delegate is unchanged.
 * 6. Two people (requireSecondApprover): a UI draft by the bookkeeper is
 *    hers to self-approve only without the setting; P2: the agent drafts
 *    for her (agentDraftsFor), and her approval of the agent's request is
 *    a self-approval. Empty, as before.
 * 7. Revocation (lead r93 answer 1): the next request is 401; an approval
 *    a revoked approver approved that hasn't posted lapses (APPROVER_REVOKED),
 *    posts nothing, and another approver decides it; past decisions still
 *    verify and name the credential and its revocation; a viewer's reads
 *    are kept.
 * 8. #87: the owner key replaced, a named approver's decision reads
 *    earlierKey like the owner's, and the sign-ins still work.
 * 9. No token in any file of the data folder or any console line.
 *
 * Synthetic names only (rule 9): "Example Owner", "Example Treasurer",
 * "Example Bookkeeper", "Board Member A/B".
 */
import BetterSQLite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { serialized } from 'agent-tools/invoke';
import { runInCompany } from 'agent-tools/companyContext';
import { companyFyo, mainCompany } from 'server/companies';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cred95-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const KEY_A = 'cred95-owner-approver-first-QRSTUVWXYZqrstuvwxyz';
const KEY_B = 'cred95-owner-approver-second-QRSTUVWXYZqrstuvwx';
const AGENT = 'cred95-agent-token-QRSTUVWXYZqrstuvwxyz0123456';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
let running: RunningServer | undefined;
let ownerKey = KEY_A;
const printed: string[] = [];
const madeTokens: string[] = [];

const OWNER = 'Example Owner';
const treasurer = { id: '', token: '' };
const bookkeeper = { id: '', token: '' };
const viewerA = { id: '', token: '' };
const viewerB = { id: '', token: '' };
const approverD = { id: '', token: '' };

async function restart(key: string): Promise<void> {
  if (running) {
    await running.close();
    running = undefined;
  }
  ownerKey = key;
  process.env.PACIOLI_APPROVER_TOKEN = key;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  const keep =
    (to: (...a: unknown[]) => void) =>
    (...a: unknown[]) => {
      printed.push(a.map(String).join(' '));
      to(...a);
    };
  const log = console.log;
  const error = console.error;
  const warn = console.warn;
  console.log = keep(log);
  console.error = keep(error);
  console.warn = keep(warn);
  const start = () =>
    startServer({
      port: 0,
      dbPath,
      newCompany: { companyName: 'Example Nonprofit Co', country: 'Vietnam' },
    });
  try {
    if (!fs.existsSync(dbPath)) {
      // Made without an agent key, so that "agents always need their key"
      // isn't set, as in a company from before it (issues 363 and 372).
      delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
      await (await start()).close();
      process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
    }
    running = await start();
  } finally {
    console.log = log;
    console.error = error;
    console.warn = warn;
  }
}

type Answer = { status: number; json: Any; text: string };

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
    // a page or an asset
  }
  return { status: res.status, json, text };
}

const codeOf = (r: Answer): string | undefined =>
  (r.json?.error && typeof r.json.error === 'object'
    ? r.json.error.code
    : undefined) ?? r.json?.code;

let seq = 0;
async function tool(name: string, input: Record<string, unknown>) {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    ...input,
  });
  if (!r.json.success) throw new Error(`${name}: ${r.text.slice(0, 400)}`);
  return r.json.result as Any;
}

let jeSeq = 0;
async function agentDraft(): Promise<string> {
  const amount = String(100 + ++jeSeq);
  const je = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `#95 sample ${jeSeq}`,
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  return je.name as string;
}

async function agentRequest(name: string): Promise<string> {
  const r = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  return r.approval.id as string;
}

const ownerAct = (extra: Record<string, unknown> = {}) => ({
  approverId: OWNER,
  approverKind: 'human',
  reason: '#95 test',
  ...extra,
});

const decideAs = (
  token: string,
  id: string,
  body: Record<string, unknown> = {}
) =>
  call('POST', `/api/approvals/${id}/decide`, token, {
    decision: 'approve',
    reason: 'Checked.',
    ...body,
  });

const settings = (body: Record<string, unknown>) =>
  call('POST', '/api/approvals/settings', ownerKey, ownerAct(body));

function sqlite(): BetterSQLite3.Database {
  return new BetterSQLite3(dbPath);
}

test('setup: a company, the owner key', async (t) => {
  await restart(KEY_A);
  const who = await call('GET', '/api/approvals/whoami', KEY_A);
  t.deepEqual(
    [who.status, who.json.kind, who.json.name, who.json.credential],
    [200, 'owner', null, 'owner'],
    'whoami: the owner, no name set yet'
  );
});

test('1. the owner makes approver and viewer sign-ins; tokens answered once', async (t) => {
  const make = async (kind: string, fullName: string) => {
    const r = await call(
      'POST',
      '/api/approvals/credentials',
      KEY_A,
      ownerAct({ kind, fullName })
    );
    t.equal(r.status, 201, `${kind} ${fullName}: 201`);
    madeTokens.push(r.json.token);
    return {
      id: r.json.credential.id as string,
      token: r.json.token as string,
      r,
    };
  };
  const tr = await make('approver', 'Example Treasurer');
  Object.assign(treasurer, { id: tr.id, token: tr.token });
  const bk = await make('approver', 'Example Bookkeeper');
  Object.assign(bookkeeper, { id: bk.id, token: bk.token });
  const va = await make('viewer', 'Board Member A');
  Object.assign(viewerA, { id: va.id, token: va.token });
  const vb = await make('viewer', 'Board Member B');
  Object.assign(viewerB, { id: vb.id, token: vb.token });

  t.ok(
    /^pacioli-approver-[0-9a-f]{64}$/.test(treasurer.token) &&
      /^pacioli-viewer-[0-9a-f]{64}$/.test(viewerA.token),
    "the tokens' shapes"
  );
  t.deepEqual(
    [tr.r.json.agentTokenNowRequired, bk.r.json.agentTokenNowRequired],
    [true, undefined],
    'the first person on this machine: the agent tools now need the agent token (as #65)'
  );
  t.deepEqual(
    Object.keys(tr.r.json.credential).sort(),
    [
      'fullName',
      'id',
      'kind',
      'madeAt',
      'madeBy',
      'revokeReason',
      'revokedAt',
      'revokedBy',
    ],
    'the credential answered: no digest, no token'
  );

  const list = await call('GET', '/api/approvals/credentials', KEY_A);
  t.deepEqual(
    list.json.credentials.map((c: Any) => [c.id, c.kind, c.fullName]),
    [
      [treasurer.id, 'approver', 'Example Treasurer'],
      [bookkeeper.id, 'approver', 'Example Bookkeeper'],
      [viewerA.id, 'viewer', 'Board Member A'],
      [viewerB.id, 'viewer', 'Board Member B'],
    ],
    'the list, oldest first'
  );
  t.ok(
    !madeTokens.some((tok) => list.text.includes(tok)) &&
      !madeTokens.some((tok) => list.text.includes(sha(tok))),
    'the list holds no token and no digest'
  );

  const byApprover = await call(
    'POST',
    '/api/approvals/credentials',
    treasurer.token,
    ownerAct({ kind: 'viewer', fullName: 'Never Made' })
  );
  const byViewer = await call(
    'POST',
    '/api/approvals/credentials',
    viewerA.token,
    ownerAct({ kind: 'viewer', fullName: 'Never Made' })
  );
  t.deepEqual(
    [
      [byApprover.status, codeOf(byApprover)],
      [byViewer.status, codeOf(byViewer)],
    ],
    [
      [403, 'OWNER_ONLY'],
      [403, 'VIEWER_NOT_ALLOWED'],
    ],
    'a named approver: OWNER_ONLY; a viewer: VIEWER_NOT_ALLOWED'
  );
  const same = await call(
    'POST',
    '/api/approvals/credentials',
    KEY_A,
    ownerAct({ kind: 'approver', fullName: 'example  treasurer' })
  );
  t.equal(
    codeOf(same),
    'VALIDATION_ERROR',
    "a second live approver under one person's name is refused"
  );

  const who = async (tok: string) =>
    (await call('GET', '/api/approvals/whoami', tok)).json;
  t.deepEqual(
    [await who(treasurer.token), await who(viewerA.token)].map((w) => [
      w.kind,
      w.name,
      w.credential,
    ]),
    [
      ['approver', 'Example Treasurer', treasurer.id],
      ['viewer', 'Board Member A', viewerA.id],
    ],
    'whoami: kind, name, credential'
  );
  const session = await call('GET', '/api/session', viewerA.token);
  t.deepEqual(
    [session.status, session.json.role, session.json.person],
    [
      200,
      'viewer',
      { kind: 'viewer', name: 'Board Member A', credential: viewerA.id },
    ],
    'the page signs a viewer in: role viewer, the person'
  );
});

/**
 * The viewer's allow-list, written out from plan-95 §2 (lead r93 answer 2),
 * not read from VIEWER_VIEWS, so a widened list fails here.
 */
const VIEWER_ALLOWED = new Set([
  'GET /api/session',
  'GET /api/approvals',
  'GET /api/approvals/:id',
  'GET /api/approvals/whoami',
  // Issue 284: says only that the books changed.
  'GET /api/books-mark',
  ...[
    'company',
    'trial-balance',
    'ledger',
    'general-ledger',
    'profit-and-loss',
    'balance-sheet',
    'cash-flow',
    // Issue 239 round 4 (Product/UX S3-4): read like the statements.
    'cash-bridge',
    'why',
    'changes-in-equity',
    'statutory-forms',
    'statutory-form',
    'vnd-statement-rates', // #111 C2: what the statements in VND need
    'period-close',
    'control-findings', // issue 237 r3: the findings page, read only
    'books-check', // issue 361: the notice above the returns and statements
    'old-books', // issue 309: under the trial balance, whose figures it has
    'accounts',
    'dimensions',
    'budgets',
    'budget-variance',
    'project-comparison',
    'fixed-assets',
    // #246 round 2 (task fa2): the entries a person may match, read only.
    'fixed-asset-matches',
    'allocations',
    'document/:schemaName/:name',
    'vat-invoices',
    // #109 (lead r182 addendum).
    'vat-return',
    // Issue 287: the accountant's list of purchase VAT, read only.
    'purchase-vat',
    // Issue 403: customs declarations, read only.
    'customs',
    'pit-return',
    'cit-quarters',
    'cit-return',
    'cooperative-revenue-tax', // issue 216: the read-only preview
    // #130 (task set2): its saved choices, for the form.
    'cit-return-choices',
    // #109 part 4 (task 109q).
    'pit-finalisation',
    'fct-return',
    // #111 (task vn11): the marked contractors only.
    'foreign-contractors',
    'gst-register',
    'gstr-1',
    // #120 SG7.
    'gst-f5',
    // #235 round 4: how often VAT or GST is filed.
    'tax-filing',
    'bank',
    'bank/lines',
    // #74 (agent r203c, the lead's decision): read as bank-lines is.
    'card-clearing',
    'stock-ledger',
    'stock-balance',
    'stock-value-tie',
    'overdue',
    // Issue 236 round 3 (Product/UX S4): read as Overdue.
    'collections',
    'collections-party',
    'received-not-billed',
    // lead note 3 (after r54): a nonprofit's board reads Donors.
    'donors',
    'donor-check',
    // #90 (lead core2-task r117 item 4): and its donor restrictions.
    'donor-restrictions',
    // core2 r182 (#104 P6): an association's reserve, per component.
    'reserve-components',
    // core r138 (#104 P6): its funds, units and a unit's ledger.
    'funds',
    'property-units',
    'unit-ledger',
    // task k113 (issue 113 C7): a cooperative's business with members.
    'member-business',
    'coop-members',
    // task d113 (issue 113 C7 part 2): its year's income distribution.
    'income-distribution',
    // task u104 (#104 P6): its assessment schedules and delinquent units.
    'assessment-schedules',
    'delinquent-units',
    // #114 round 3 (lead answer to tools r132): e-invoice states.
    'einvoices',
    // task 99 v2 (lead's decision, 2026-12-09): the Form 990 and
    // Schedule C previews read like the other tax pages.
    'form-990-summary',
    // #105-4 (tools): a private foundation's excise tax, as the 990's.
    'form-990pf-excise-tax',
    // #105-3a (tools): a private foundation's investment values, as the 990's.
    'investment-values',
    // #105-5 (tools): a private foundation's minimum distribution, as the 990's.
    'form-990pf-distribution',
    // #105-6 (tools): a private foundation's Form 990-PF summary, as the 990's.
    'form-990pf-summary',
    // #105-2c (tools r196, g105): a private foundation's grants, as the
    // 990-PF summary whose Part XIV they list.
    'grants',
    // #104 P5 (tools): a homeowners' association's Form 1120-H preview.
    'form-1120h-preview',
    'schedule-c-summary',
    // #177 (task us3, lead): Schedule SE's preview, as Schedule C's.
    'schedule-se-preview',
    // #102 part 2 (core2 r139e, lead): the Form 1120 summary, as Schedule C's.
    'form-1120-summary',
    // #101 part 2 (tools r154, lead): the Form 1120-S summary, as the 1120's.
    'form-1120s-summary',
    // #100 P5 (tools r170, lead): the Form 1065 summary, as the 1120-S's.
    'form-1065-summary',
    // #108 part 3 (lead core2-task r123): the accounting books, as the
    // ledgers and F01 they repeat; the book's PDF stays the approver's.
    'accounting-books',
    'accounting-book',
    // agent r191: the types in force since the books began, for the
    // Reports link a viewer sees.
    'organization-types',
    // #103 round 4 (task 103p, lead's acceptance of PLAN): US payroll tax
    // previews, nothing per person in any of them.
    'payroll-liabilities',
    'deposit-schedule',
    'form-941',
    // #103 (core r104): the year's Form 940 and the W-3's totals; the
    // view drops each W-2 by code.
    'form-940',
    'w2-totals',
    // task 112b (the lead's decision, 2026-12-09): a household's page,
    // read-only like the other books; its PDF and tax status stay refused.
    'household',
    // #139 (task hh5): a landlord's page, read-only; the owner's form isn't.
    'landlord',
  ].map((v) => `GET /api/view/${v}`),
  // r183: pit-return reads with a JSON body (its GET answers USE_POST).
  'POST /api/view/pit-return',
  // #109 part 4 (task 109q): and so do these two.
  'POST /api/view/pit-finalisation',
  'POST /api/view/fct-return',
]);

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

const fill = (pattern: string) =>
  pattern
    .replace(':schemaName', 'JournalEntry')
    .replace(/:[a-zA-Z]+/g, 'APR-0001');

test('2. deny by default: a viewer gets 403 on every route but its allow-list', async (t) => {
  const all = running!.router.routes.filter(
    (r) =>
      ['GET', 'POST', 'PATCH'].includes(r.method) &&
      !PUBLIC.has(`${r.method} ${r.pattern}`)
  );
  const allowed = all.filter((r) =>
    VIEWER_ALLOWED.has(`${r.method} ${r.pattern}`)
  );
  t.equal(
    allowed.length,
    VIEWER_ALLOWED.size,
    `the ${VIEWER_ALLOWED.size} allow-listed routes are all registered`
  );
  const denied = all.filter(
    (r) => !VIEWER_ALLOWED.has(`${r.method} ${r.pattern}`)
  );
  const wrong: string[] = [];
  for (const r of denied) {
    const a = await call(
      r.method,
      fill(r.pattern),
      viewerA.token,
      r.method === 'GET' ? undefined : {}
    );
    // The agent tools refuse it before the company's surface does.
    if (a.status !== 403 || codeOf(a) !== 'VIEWER_NOT_ALLOWED')
      wrong.push(`${r.method} ${r.pattern}: ${a.status} ${String(codeOf(a))}`);
  }
  t.ok(denied.length >= 70, `${denied.length} routes swept`);
  t.deepEqual(wrong, [], 'each one: 403 VIEWER_NOT_ALLOWED');
  const waiting = await call('GET', '/api/my-sign-in/waiting', viewerA.token);
  t.deepEqual(
    [waiting.status, codeOf(waiting)],
    [401, 'SIGN_IN_REFUSED'],
    'the one route of a waiting approver: refused, nothing told'
  );
  const out = await call(
    'POST',
    '/api/my-sign-in/waiting/sign-out',
    viewerA.token,
    {}
  );
  t.deepEqual(
    [out.status, codeOf(out)],
    [401, 'SIGN_IN_REFUSED'],
    'and its own sign-out: refused, nothing ended'
  );
  const decide = await call(
    'POST',
    '/api/approvals/APR-0001/decide',
    viewerA.token,
    { decision: 'approve', approverId: 'Board Member A', reason: 'x' }
  );
  t.deepEqual(
    [decide.status, codeOf(decide)],
    [403, 'VIEWER_NOT_ALLOWED'],
    'POST /api/approvals/APR-0001/decide: refused'
  );
  t.ok(
    denied.some((r) => r.pattern === '/api/agent-tools/:tool') &&
      denied.some(
        (r) =>
          r.pattern === '/api/view/print' ||
          r.pattern.startsWith('/api/view/print')
      ) &&
      denied.some((r) => r.pattern === '/api/view/contacts') &&
      denied.some((r) => r.pattern === '/api/approvals/settings'),
    'among them: the agent tools, print, contacts and the settings'
  );
});

test('2a. issue 111 C2: a viewer reads the VND statement rates as the owner does', async (t) => {
  // The forms page's In VND, for anyone signed in: the year's rates and
  // what is missing, read-only (verifier v37 S4: the allow-list served).
  const q = '/api/view/vnd-statement-rates?fiscalYear=2026-06-30';
  const owner = await call('GET', q, KEY_A);
  const viewer = await call('GET', q, viewerA.token);
  t.notEqual(viewer.json.code, 'VIEWER_NOT_ALLOWED', 'not refused');
  t.deepEqual(
    [viewer.status, viewer.json],
    [owner.status, owner.json],
    `the owner's answer (${owner.status})`
  );
});

/** The owner's routes alone (plan-95 §4). */
const OWNER_ONLY_PREFIXES = [
  '/api/approvals/credentials',
  '/api/companies',
  '/api/agent-access',
  '/api/agent-token',
  '/api/till/cashiers',
];

test("2b. a named approver: OWNER_ONLY on the owner's routes", async (t) => {
  const owners = running!.router.routes.filter(
    (r) =>
      OWNER_ONLY_PREFIXES.some((p) => r.pattern.startsWith(p)) ||
      (r.method === 'POST' &&
        ['/api/approvals/settings', '/api/approvals/period-lock'].includes(
          r.pattern
        ))
  );
  const wrong: string[] = [];
  for (const r of owners) {
    const a = await call(
      r.method,
      fill(r.pattern).replace('APR-0001', 'main'),
      treasurer.token,
      r.method === 'GET' ? undefined : {}
    );
    if (
      a.status !== 403 ||
      !['OWNER_ONLY', 'owner_only'].includes(String(codeOf(a)))
    )
      wrong.push(`${r.method} ${r.pattern}: ${a.status} ${String(codeOf(a))}`);
  }
  t.ok(owners.length >= 18, `${owners.length} owner routes swept`);
  t.deepEqual(wrong, [], 'each one: 403 OWNER_ONLY');
  // core2 r169 (#90): the restriction form's writes are the owner's, as
  // Settings' are (POST /api/approvals/:id, so not in the sweep above).
  const restriction = await call(
    'POST',
    '/api/approvals/donor-restrictions',
    treasurer.token,
    { action: 'create', name: 'x', purpose: 'x' }
  );
  t.deepEqual(
    [restriction.status, codeOf(restriction)],
    [403, 'OWNER_ONLY'],
    'the restriction form: a named approver gets OWNER_ONLY'
  );
  // core r138 (#104 P6): an association's units and unit owners, likewise.
  const unit = await call(
    'POST',
    '/api/approvals/property-units',
    treasurer.token,
    { action: 'create', name: 'x' }
  );
  t.deepEqual(
    [unit.status, codeOf(unit)],
    [403, 'OWNER_ONLY'],
    'the units form: a named approver gets OWNER_ONLY'
  );
  const agentTools = await call(
    'POST',
    '/api/agent-tools/get_setup_status',
    treasurer.token,
    {}
  );
  t.equal(
    agentTools.status,
    403,
    "the agent tools refuse a named approver's sign-in"
  );
});

test('3. reads recorded before they are answered; a failing record refuses the read', async (t) => {
  const reads = async (id: string) =>
    (
      await call(
        'GET',
        `/api/approvals/credentials/${id}/reads?limit=1000`,
        ownerKey
      )
    ).json;
  const before = (await reads(viewerB.id)).total as number;
  const gets = [
    '/api/view/company',
    '/api/view/accounts',
    '/api/view/trial-balance?from=2026-01-01&to=2026-12-31',
    '/api/approvals',
    '/api/approvals/whoami',
    '/api/session',
  ];
  const answers: Answer[] = [];
  for (const p of gets) answers.push(await call('GET', p, viewerB.token));
  t.deepEqual(
    answers.map((a) => a.status),
    gets.map(() => 200),
    'each allow-listed read answers 200'
  );
  const after = await reads(viewerB.id);
  t.equal(after.total - before, gets.length, 'one CredentialRead row per read');
  t.deepEqual(
    after.reads.slice(0, 3).map((r: Any) => [r.route, r.credentialKind]),
    [
      ['session', 'viewer'],
      ['whoami', 'viewer'],
      ['approvals', 'viewer'],
    ],
    'newest first, each with its route'
  );
  t.deepEqual(
    after.reads.find((r: Any) => r.route === 'trial-balance')?.query,
    { from: '2026-01-01', to: '2026-12-31' },
    'the query kept'
  );
  const secrets = [...madeTokens, ...madeTokens.map(sha), KEY_A, AGENT];
  t.ok(
    !answers.some((a) => secrets.some((s) => a.text.includes(s))),
    'the allow-listed answers hold no token or digest'
  );

  // lead note 3: Donors and its check answer a viewer (never
  // VIEWER_NOT_ALLOWED; this company isn't a US nonprofit, so the view may
  // say so in its own words) and are recorded; #91's POSTs stay refused.
  const donorsBefore = (await reads(viewerB.id)).total as number;
  const donors = await call('GET', '/api/view/donors?year=2026', viewerB.token);
  const check = await call('GET', '/api/view/donor-check', viewerB.token);
  // #90 (lead core2-task r117 item 4): the donor restrictions too.
  const restrictions = await call(
    'GET',
    '/api/view/donor-restrictions',
    viewerB.token
  );
  t.ok(
    ![donors, check, restrictions].some(
      (a) =>
        a.status === 403 ||
        a.status === 401 ||
        codeOf(a) === 'VIEWER_NOT_ALLOWED'
    ),
    `a viewer reads donors (${donors.status} ${String(
      codeOf(donors) ?? ''
    )}), donor-check (${check.status} ${String(
      codeOf(check) ?? ''
    )}) and donor-restrictions (${restrictions.status} ${String(
      codeOf(restrictions) ?? ''
    )})`
  );
  t.deepEqual(
    [
      restrictions.status,
      codeOf(restrictions),
      restrictions.text.includes('PACK_REQUIRED'),
    ],
    [400, 'VALIDATION_ERROR', true],
    "donor-restrictions reaches the tool: this company isn't on the US nonprofit chart (PACK_REQUIRED)"
  );
  t.equal(
    (await reads(viewerB.id)).total - donorsBefore,
    3,
    'the three reads recorded'
  );
  const letter = await call(
    'POST',
    '/api/approvals/donor-letter',
    viewerB.token,
    {}
  );
  const value = await call(
    'POST',
    '/api/approvals/contribution-value',
    viewerB.token,
    {}
  );
  const release = await call(
    'POST',
    '/api/ui/drafts/restriction-release',
    viewerB.token,
    {}
  );
  t.deepEqual(
    [
      [letter.status, codeOf(letter)],
      [value.status, codeOf(value)],
      [release.status, codeOf(release)],
    ],
    [
      [403, 'VIEWER_NOT_ALLOWED'],
      [403, 'VIEWER_NOT_ALLOWED'],
      [403, 'VIEWER_NOT_ALLOWED'],
    ],
    "#91's approver POSTs and #90's release draft stay refused to a viewer"
  );

  const approverBefore = (await reads(treasurer.id)).total as number;
  await call('GET', '/api/view/accounts', treasurer.token);
  t.equal(
    (await reads(treasurer.id)).total - approverBefore,
    1,
    "a named approver's read is recorded too"
  );
  // #108 (r121, verifier-2 r120 S3): the statutory form PDF is recorded
  // under its own route, before it is read.
  const pdf = await call(
    'GET',
    '/api/view/statutory-form.pdf?form=VN-B02-DNN&from=2026-01-01&to=2026-12-31',
    treasurer.token
  );
  const pdfRead = (await reads(treasurer.id)).reads[0];
  t.deepEqual(
    [pdf.status, pdfRead?.route, pdfRead?.query?.form],
    [200, 'statutory-form.pdf', 'VN-B02-DNN'],
    "a named approver's form PDF: 200, recorded as statutory-form.pdf"
  );
  // #108 part 3 (lead core2-task r122, r123): the accounting books are read
  // and recorded as the forms are; a viewer reads them too (lead r123), but
  // not the PDF.
  const bookJson = await call(
    'GET',
    '/api/view/accounting-book?book=VN-S03a-DNN&from=2026-01-01&to=2026-12-31',
    treasurer.token
  );
  const bookRead = (await reads(treasurer.id)).reads[0];
  const bookPdf = await call(
    'GET',
    '/api/view/accounting-book.pdf?book=VN-S12-DNN&from=2026-01-01&to=2026-12-31',
    treasurer.token
  );
  const bookPdfRead = (await reads(treasurer.id)).reads[0];
  const viewerBefore = (await reads(viewerB.id)).total as number;
  const viewerBook = await call(
    'GET',
    '/api/view/accounting-book?book=VN-S03a-DNN&from=2026-01-01&to=2026-12-31',
    viewerB.token
  );
  const viewerBooks = await call(
    'GET',
    '/api/view/accounting-books',
    viewerB.token
  );
  const viewerRead = (await reads(viewerB.id)).reads[1];
  const viewerPdf = await call(
    'GET',
    '/api/view/accounting-book.pdf?book=VN-S12-DNN&from=2026-01-01&to=2026-12-31',
    viewerB.token
  );
  t.deepEqual(
    [
      [bookJson.status, bookRead?.route, bookRead?.query?.book],
      [bookPdf.status, bookPdfRead?.route, bookPdfRead?.query?.book],
      [viewerBook.status, viewerBooks.status],
      [viewerRead?.route, viewerRead?.query?.book],
      (await reads(viewerB.id)).total - viewerBefore,
      [viewerPdf.status, codeOf(viewerPdf)],
    ],
    [
      [200, 'accounting-book', 'VN-S03a-DNN'],
      [200, 'accounting-book.pdf', 'VN-S12-DNN'],
      [200, 200],
      ['accounting-book', 'VN-S03a-DNN'],
      2,
      [403, 'VIEWER_NOT_ALLOWED'],
    ],
    "a named approver's book and its PDF: 200, recorded; a viewer reads the books, recorded, but not the PDF"
  );
  const ownerRows = sqlite()
    .prepare(
      "SELECT COUNT(*) AS n FROM CredentialRead WHERE credential = 'owner'"
    )
    .get() as { n: number };
  t.equal(ownerRows.n, 0, "the owner key's reads are not recorded (as today)");

  const db = sqlite();
  db.exec(
    "CREATE TRIGGER cred95_fail BEFORE INSERT ON CredentialRead BEGIN SELECT RAISE(ABORT, 'injected'); END;"
  );
  db.close();
  try {
    const refused = await call('GET', '/api/view/company', viewerB.token);
    const refusedApprovals = await call('GET', '/api/approvals', viewerB.token);
    t.deepEqual(
      [
        [refused.status, codeOf(refused)],
        [refusedApprovals.status, codeOf(refusedApprovals)],
      ],
      [
        [503, 'READ_NOT_RECORDED'],
        [503, 'READ_NOT_RECORDED'],
      ],
      'the record fails: the read is refused (503 READ_NOT_RECORDED)'
    );
    t.notOk(
      'company' in (refused.json ?? {}),
      'and nothing of the company is answered'
    );
  } finally {
    const db2 = sqlite();
    db2.exec('DROP TRIGGER cred95_fail');
    db2.close();
  }
});

let treasurerApproval = '';
let treasurerJe = '';

test('4. a named approver decides as the person on their sign-in; the credential is signed', async (t) => {
  treasurerJe = await agentDraft();
  const id = await agentRequest(treasurerJe);
  const asOther = await decideAs(treasurer.token, id, {
    approverId: 'Example Bookkeeper',
  });
  t.deepEqual(
    [asOther.status, codeOf(asOther), asOther.json.details?.field],
    [400, 'VALIDATION_ERROR', 'approverId'],
    "another person's name: refused"
  );
  const asDelegate = await decideAs(treasurer.token, id, {
    approverKind: 'delegate',
  });
  t.equal(
    codeOf(asDelegate),
    'VALIDATION_ERROR',
    'a named approver decides as a Human only'
  );
  const d = await decideAs(treasurer.token, id);
  t.equal(d.status, 200, 'approved with no name given');
  const view = await call('GET', `/api/approvals/${id}`, ownerKey);
  const dec = view.json.approval?.decision ?? view.json.decision;
  t.deepEqual(
    [
      dec.approverId,
      dec.approverKind,
      dec.approverCredential,
      dec.credentialRevokedAt,
      dec.signatureCheck,
    ],
    ['Example Treasurer', 'human', treasurer.id, null, 'valid'],
    "the decision: the sign-in's name, human, the credential, a valid signature"
  );
  treasurerApproval = id;

  // Editing the credential in the file breaks the signature.
  const other = await agentDraft();
  const otherId = await agentRequest(other);
  await decideAs(treasurer.token, otherId);
  const db = sqlite();
  db.prepare(
    'UPDATE AgentApproval SET approverCredential = ? WHERE name = ?'
  ).run(bookkeeper.id, otherId);
  db.close();
  const edited = await call('GET', `/api/approvals/${otherId}`, ownerKey);
  const editedDec = edited.json.approval?.decision ?? edited.json.decision;
  t.equal(
    editedDec.signatureCheck,
    'invalid',
    'approverCredential edited: the signature fails'
  );
  const posted = await call('POST', '/api/agent-tools/submit_document', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    schemaName: 'JournalEntry',
    name: other,
  });
  t.equal(posted.json.success, false, 'and it posts nothing');
  t.ok(
    ['APPROVAL_INVALID', 'APPROVAL_REQUIRED'].includes(
      posted.json.error?.code ?? posted.json.code
    ),
    `refused (${posted.json.error?.code ?? posted.json.code})`
  );
});

test("5. the owner's name: the owner key refuses other Human names; a Delegate is unchanged", async (t) => {
  const set = await settings({ ownerApproverName: OWNER });
  t.equal(set.status, 200, 'ownerApproverName set');
  t.equal(set.json.settings.ownerApproverName, OWNER, 'answered');
  const byApprover = await call(
    'POST',
    '/api/approvals/settings',
    treasurer.token,
    ownerAct({ ownerApproverName: 'Example Treasurer' })
  );
  t.equal(codeOf(byApprover), 'OWNER_ONLY', "a named approver can't set it");
  const who = await call('GET', '/api/approvals/whoami', ownerKey);
  t.equal(who.json.name, OWNER, "whoami: the owner's name");

  const je = await agentDraft();
  const id = await agentRequest(je);
  const asTreasurer = await decideAs(ownerKey, id, {
    approverId: 'Example Treasurer',
    approverKind: 'human',
  });
  t.deepEqual(
    [asTreasurer.status, codeOf(asTreasurer)],
    [403, 'APPROVER_NAME_MISMATCH'],
    "the owner key deciding as a named approver's name: refused"
  );
  const asDelegate = await decideAs(ownerKey, id, {
    approverId: 'delegate:example',
    approverKind: 'delegate',
  });
  t.equal(
    asDelegate.status,
    200,
    'a Delegate decides with the owner key as before'
  );
  const view = await call('GET', `/api/approvals/${id}`, ownerKey);
  const dec = view.json.approval?.decision ?? view.json.decision;
  t.deepEqual(
    [dec.approverKind, dec.approverCredential],
    ['delegate', 'owner'],
    'recorded as a Delegate, with the owner key'
  );
});

test("6. two people: the bookkeeper's UI draft; P2, the agent drafts for her", async (t) => {
  // Empty agentDraftsFor (as before #95): her approval of an agent's
  // request is not a self-approval.
  const plain = await agentRequest(await agentDraft());
  const plainD = await decideAs(bookkeeper.token, plain);
  t.deepEqual(
    [
      plainD.status,
      plainD.json.approval?.selfApproved ?? plainD.json.selfApproved,
    ],
    [200, false],
    'agentDraftsFor empty: approved, not self-approved (as today)'
  );

  const on = await settings({ requireSecondApprover: true });
  t.equal(on.status, 200, 'requireSecondApprover on');

  // Her UI draft, asked for by her.
  const ui = await call(
    'POST',
    '/api/ui/drafts/journal-entry',
    bookkeeper.token,
    {
      idempotencyKey: 'cred95-ui-1',
      date: '2026-06-16',
      userRemark: '#95 UI draft',
      lines: [
        { account: '6422', debit: '310' },
        { account: '4111', credit: '310' },
      ],
    }
  );
  t.deepEqual(
    [ui.status, ui.json.draftedBy],
    [200, 'Example Bookkeeper'],
    'a UI draft by her sign-in: draftedBy is her name'
  );
  const asked = await call('POST', '/api/approvals/request', bookkeeper.token, {
    reason: 'please approve',
    schemaName: 'JournalEntry',
    name: ui.json.draft.name,
  });
  const uiId = asked.json.approval?.id ?? asked.json.id;
  t.ok(uiId, `requested (${uiId})`);
  const self = await decideAs(bookkeeper.token, uiId);
  t.deepEqual(
    [self.status, codeOf(self)],
    [403, 'SECOND_APPROVER_REQUIRED'],
    'she approves her own UI draft: SECOND_APPROVER_REQUIRED'
  );
  const second = await decideAs(treasurer.token, uiId);
  t.equal(second.status, 200, 'the treasurer approves it');

  // P2: the owner says the agent drafts for her.
  const bad = await settings({ agentDraftsFor: viewerA.id });
  t.equal(
    codeOf(bad),
    'VALIDATION_ERROR',
    "a viewer's sign-in can't be the one the agent drafts for"
  );
  const set = await settings({ agentDraftsFor: bookkeeper.id });
  t.deepEqual(
    [set.status, set.json.settings.agentDraftsFor],
    [200, bookkeeper.id],
    'agentDraftsFor: the bookkeeper'
  );
  const forHer = await agentRequest(await agentDraft());
  const record = await call('GET', `/api/approvals/${forHer}`, ownerKey);
  t.equal(
    (record.json.approval ?? record.json).draftedFor,
    bookkeeper.id,
    "the agent's request records whom it was drafted for"
  );
  const herOwn = await decideAs(bookkeeper.token, forHer);
  t.deepEqual(
    [herOwn.status, codeOf(herOwn)],
    [403, 'SECOND_APPROVER_REQUIRED'],
    "she approves the agent's request drafted for her: SECOND_APPROVER_REQUIRED"
  );
  const rejectOwn = await decideAs(bookkeeper.token, forHer, {
    decision: 'reject',
    reason: 'not this one',
  });
  t.equal(rejectOwn.status, 200, 'she can still reject it');

  const forHer2 = await agentRequest(await agentDraft());
  const byTreasurer = await decideAs(treasurer.token, forHer2);
  t.deepEqual(
    [
      byTreasurer.status,
      byTreasurer.json.approval?.selfApproved ?? byTreasurer.json.selfApproved,
    ],
    [200, false],
    'the treasurer approves it: not a self-approval'
  );

  const off = await settings({ requireSecondApprover: false });
  t.equal(off.status, 200, 'requireSecondApprover off');
  const forHer3 = await agentRequest(await agentDraft());
  const selfOk = await decideAs(bookkeeper.token, forHer3);
  const view = await call('GET', `/api/approvals/${forHer3}`, ownerKey);
  const dec = (view.json.approval ?? view.json).decision;
  t.deepEqual(
    [selfOk.status, dec.selfApproved, dec.signatureCheck],
    [200, true, 'valid'],
    'without the setting: approved, recorded as a self-approval, signed'
  );
  const db = sqlite();
  db.prepare('UPDATE AgentApproval SET draftedFor = ? WHERE name = ?').run(
    treasurer.id,
    forHer3
  );
  db.close();
  const edited = await call('GET', `/api/approvals/${forHer3}`, ownerKey);
  t.equal(
    (edited.json.approval ?? edited.json).decision.signatureCheck,
    'invalid',
    'draftedFor edited in the file: the signature fails'
  );

  const cleared = await settings({ agentDraftsFor: null });
  t.deepEqual(
    [cleared.status, cleared.json.settings.agentDraftsFor],
    [200, null],
    'agentDraftsFor cleared'
  );
  const forNobody = await agentRequest(await agentDraft());
  const rec2 = await call('GET', `/api/approvals/${forNobody}`, ownerKey);
  t.equal(
    (rec2.json.approval ?? rec2.json).draftedFor,
    null,
    'cleared: the next request records nobody'
  );
});

// The surface envelope: { error: <words>, code, details }.
const msgOf = (r: Answer): string | undefined =>
  typeof r.json?.error === 'string'
    ? r.json.error
    : r.json?.error?.message ?? r.json?.message;
const detailsOf = (r: Answer): Any =>
  (r.json?.error && typeof r.json.error === 'object'
    ? r.json.error.details
    : undefined) ?? r.json?.details;

const SECOND_WORDS =
  "This company requires a second approver: you can't approve what you drafted, or what the agent drafted for you. Nothing was approved or posted.";

test('6b. r94 (Product/UX S4 3, lead item 4): names beside the APC ids; item 5: the second-approver words', async (t) => {
  await settings({ agentDraftsFor: bookkeeper.id });
  const forHer = await agentRequest(await agentDraft());
  const view = (await call('GET', `/api/approvals/${forHer}`, ownerKey)).json
    .approval;
  t.deepEqual(
    [view.draftedFor, view.draftedForName],
    [bookkeeper.id, 'Example Bookkeeper'],
    'draftedForName: the person the agent drafted for, by name'
  );
  const listed = (
    await call('GET', '/api/approvals?limit=500', ownerKey)
  ).json.approvals.find((a: Any) => a.id === forHer);
  t.equal(listed?.draftedForName, 'Example Bookkeeper', 'in the list too');

  await settings({ requireSecondApprover: true });
  const own = await decideAs(bookkeeper.token, forHer);
  t.deepEqual(
    [own.status, codeOf(own), msgOf(own), detailsOf(own)?.draftedForName],
    [403, 'SECOND_APPROVER_REQUIRED', SECOND_WORDS, 'Example Bookkeeper'],
    "the agent's draft for her: Product/UX's words, the name in the details"
  );
  const ui = await call(
    'POST',
    '/api/ui/drafts/journal-entry',
    bookkeeper.token,
    {
      idempotencyKey: 'cred95-ui-r94',
      date: '2026-06-16',
      userRemark: '#95 r94 UI draft',
      lines: [
        { account: '6422', debit: '320' },
        { account: '4111', credit: '320' },
      ],
    }
  );
  const asked = await call('POST', '/api/approvals/request', bookkeeper.token, {
    reason: 'please approve',
    schemaName: 'JournalEntry',
    name: ui.json.draft.name,
  });
  const selfUi = await decideAs(bookkeeper.token, asked.json.approval.id);
  t.deepEqual(
    [codeOf(selfUi), msgOf(selfUi)],
    ['SECOND_APPROVER_REQUIRED', SECOND_WORDS],
    'her own UI draft: the same words'
  );
  await settings({ requireSecondApprover: false });

  const d = await decideAs(treasurer.token, forHer);
  t.equal(d.status, 200, 'the treasurer approves it');
  const decided = (await call('GET', `/api/approvals/${forHer}`, ownerKey)).json
    .approval.decision;
  t.deepEqual(
    [decided.approverCredential, decided.approverCredentialName],
    [treasurer.id, 'Example Treasurer'],
    'approverCredentialName: who decided, by the name on the sign-in'
  );
  const byOwner = await agentRequest(await agentDraft());
  await decideAs(ownerKey, byOwner, ownerAct());
  const ownerDec = (await call('GET', `/api/approvals/${byOwner}`, ownerKey))
    .json.approval.decision;
  t.deepEqual(
    [ownerDec.approverCredential, ownerDec.approverCredentialName],
    ['owner', null],
    "the owner key's decision: no credential name"
  );

  // Batches the same.
  const b = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: await agentDraft() }],
  });
  const batchId = b.batch.id as string;
  await decideAs(treasurer.token, batchId);
  const bv = (await call('GET', `/api/approvals/${batchId}`, ownerKey)).json
    .batch;
  t.deepEqual(
    [bv.draftedForName, bv.decision.approverCredentialName],
    ['Example Bookkeeper', 'Example Treasurer'],
    'a batch: both names'
  );
  await settings({ agentDraftsFor: 'owner' });
  const forOwner = await agentRequest(await agentDraft());
  const ov = (await call('GET', `/api/approvals/${forOwner}`, ownerKey)).json
    .approval;
  t.deepEqual(
    [ov.draftedFor, ov.draftedForName],
    ['owner', null],
    "drafted for the owner: no name (the page says 'the owner')"
  );
  await settings({ agentDraftsFor: null });
});

test('6c. r94 S4-1: agentDraftsFor changed while a request is pending: the newer stands, the older is superseded', async (t) => {
  await settings({ agentDraftsFor: bookkeeper.id });
  const je = await agentDraft();
  const first = await agentRequest(je);
  const b1 = await agentDraft();
  const firstBatch = (
    await tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: b1 }],
    })
  ).batch.id as string;

  await settings({ agentDraftsFor: treasurer.id });
  const second = await agentRequest(je);
  const secondBatch = (
    await tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: b1 }],
    })
  ).batch.id as string;
  t.ok(
    second !== first && secondBatch !== firstBatch,
    'asked again: new requests'
  );

  const a1 = (await call('GET', `/api/approvals/${first}`, ownerKey)).json
    .approval;
  t.equal(a1.status, 'superseded', 'the older single approval is superseded');
  const old = await decideAs(bookkeeper.token, first);
  t.equal(old.status >= 400, true, `deciding it is refused (${codeOf(old)})`);

  const bOld = (await call('GET', `/api/approvals/${firstBatch}`, ownerKey))
    .json.batch;
  t.deepEqual(
    [bOld.effectiveStatus, bOld.supersededBy],
    ['superseded', secondBatch],
    'the older batch is superseded by the newer'
  );
  const oldB = await decideAs(bookkeeper.token, firstBatch);
  t.deepEqual(
    [oldB.status, codeOf(oldB), detailsOf(oldB)?.reason],
    [409, 'CONFLICT', 'SUPERSEDED'],
    'deciding the older batch: refused, SUPERSEDED'
  );
  t.ok(
    new RegExp(`decide ${secondBatch} instead`).test(msgOf(oldB) ?? ''),
    'in words naming the newer'
  );
  const waiting = (
    await call('GET', '/api/approvals?kind=all&waiting=1&limit=500', ownerKey)
  ).json.requests
    .map((x: Any) => x.id)
    .filter((id: string) =>
      [first, second, firstBatch, secondBatch].includes(id)
    )
    .sort();
  t.deepEqual(
    waiting,
    [second, secondBatch].sort(),
    'the inbox waits on the newer approval and batch only, not two of each'
  );
  const newer = await decideAs(treasurer.token, secondBatch, {
    decision: 'reject',
    reason: 'tidy',
  });
  t.equal(newer.status, 200, 'the newer is decided as usual');
  await settings({ agentDraftsFor: null });
});

test('6d. r94 (Product/UX S3 1, S4-2): read-log rows say what was read; background reads hidden on ask; paged in SQL', async (t) => {
  const v = viewerA;
  const base = `/api/approvals/credentials/${v.id}/reads`;
  const before = (await call('GET', `${base}?limit=0`, ownerKey)).json.total;
  const anApproval = (await call('GET', '/api/approvals?limit=1', ownerKey))
    .json.approvals[0].id as string;
  for (const p of [
    '/api/view/trial-balance?from=2026-01-01&to=2026-12-31',
    '/api/approvals?kind=all&waiting=1&limit=0',
    `/api/approvals/${anApproval}`,
    '/api/session',
    '/api/approvals/whoami',
    '/api/approvals?limit=20&offset=0',
    '/api/view/company',
    '/api/view/books-check',
  ])
    t.equal((await call('GET', p, v.token)).status, 200, `read ${p}`);

  const all = (await call('GET', `${base}?limit=8`, ownerKey)).json;
  t.equal(all.total - before, 8, 'all eight recorded; total counts them');
  t.equal(all.hidden, 0, 'hidden: 0 when shown');
  t.deepEqual(
    all.reads.map((r: Any) => r.kind),
    [
      { view: 'books-check', params: {}, background: true },
      { view: 'company', params: {}, background: true },
      { view: 'approvals', params: {}, background: false },
      { view: 'whoami', params: {}, background: true },
      { view: 'session', params: {}, background: true },
      { view: 'approvals/:id', params: { id: anApproval }, background: false },
      {
        view: 'approvals',
        params: { kind: 'all', waiting: '1' },
        background: true,
      },
      {
        view: 'trial-balance',
        params: { from: '2026-01-01', to: '2026-12-31' },
        background: false,
      },
    ],
    'each row: the view, its key parameters (paging left out), background or not'
  );
  const shown = (
    await call('GET', `${base}?limit=1000&background=hide`, ownerKey)
  ).json;
  t.ok(
    !shown.reads.some((r: Any) => r.kind.background),
    'background=hide: no background rows'
  );
  const full = (await call('GET', `${base}?limit=1000`, ownerKey)).json;
  t.equal(
    shown.total + shown.hidden,
    full.total,
    'total + hidden = every read: the record stays complete'
  );
  t.ok(shown.hidden >= 3, `hidden counts them (${shown.hidden})`);
  const page = (await call('GET', `${base}?limit=2&offset=1`, ownerKey)).json;
  t.deepEqual(
    page.reads.map((r: Any) => r.id),
    full.reads.slice(1, 3).map((r: Any) => r.id),
    'limit and offset page the same newest-first order'
  );
  const bad = await call('GET', `${base}?background=maybe`, ownerKey);
  t.equal(codeOf(bad), 'VALIDATION_ERROR', 'background: show or hide only');
});

test('6e. r183: pit-return by POST: a viewer and a named approver read it; the record keeps its kind and quarter (r186), never the runs', async (t) => {
  const runs = [
    {
      period: '2026-07',
      region: 'I',
      payrollDate: '2026-07-31',
      employees: [{ code: 'NV777', grossPay: '43219876', dependants: 1 }],
    },
  ];
  const body = { period: '2026-Q3', runs };
  const reads = async (id: string) =>
    (
      await call(
        'GET',
        `/api/approvals/credentials/${id}/reads?limit=1`,
        ownerKey
      )
    ).json.reads[0];
  for (const [who, cred] of [
    ['viewer', viewerA],
    ['named approver', treasurer],
  ] as const) {
    const r = await call('POST', '/api/view/pit-return', cred.token, body);
    t.equal(r.status, 200, `${who}: 200`);
    t.equal(r.json.pitReturn.form, '05/KK-TNCN', `${who}: the return`);
    const row = await reads(cred.id);
    t.deepEqual(
      row.kind,
      { view: 'pit-return', params: { period: '2026-Q3' }, background: false },
      `${who}: the record says pit-return and its quarter (agent r186)`
    );
    const raw = JSON.stringify(row);
    t.ok(
      !raw.includes('NV777') && !raw.includes('43219876'),
      `${who}: no code or pay in the record (${row.path})`
    );
  }
  // agent r186: only a "YYYY-Qn" period is kept; anything else isn't.
  const odd = await call('POST', '/api/view/pit-return', viewerA.token, {
    period: 'NV777',
    runs,
  });
  t.equal(odd.status, 400, 'a period that isn’t a quarter: refused');
  const oddRow = await reads(viewerA.id);
  t.deepEqual(
    [oddRow.kind.params, JSON.stringify(oddRow).includes('NV777')],
    [{}, false],
    'its record keeps no period'
  );
  const get = await call('GET', '/api/view/pit-return', viewerA.token);
  t.deepEqual(
    [get.status, codeOf(get), get.json.details?.reason],
    [405, 'METHOD_NOT_ALLOWED', 'USE_POST'],
    'a viewer’s GET: 405 USE_POST'
  );
  const agent = await call('POST', '/api/view/pit-return', AGENT, body);
  t.equal(agent.status, 403, 'the agent key: 403');
});

test('7. revocation: 401 next; the unposted approval lapses; past decisions still verify', async (t) => {
  // verifier r54 note 2: one the treasurer approved that has posted
  // doesn't lapse at the revoke.
  const postedJe = await agentDraft();
  const postedApproval = await agentRequest(postedJe);
  const postedD = await decideAs(treasurer.token, postedApproval);
  t.equal(postedD.status, 200, `the treasurer approves ${postedApproval}`);
  await tool('submit_document', { schemaName: 'JournalEntry', name: postedJe });
  // A batch the treasurer approves, not posted: it lapses too.
  const b1 = await agentDraft();
  const b2 = await agentDraft();
  const batchReq = await tool('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: b1 },
      { schemaName: 'JournalEntry', name: b2 },
    ],
  });
  const batchId = batchReq.batch.id as string;
  const batchD = await decideAs(treasurer.token, batchId);
  t.equal(batchD.status, 200, `the treasurer approves batch ${batchId}`);
  // r94 (ui-dev's contract E): the list says before the revoke what it
  // would lapse, the same ids in the same order; a viewer's is empty.
  const listedBefore = (
    await call('GET', '/api/approvals/credentials', ownerKey)
  ).json.credentials as Any[];
  const wouldLapse = listedBefore.find((c) => c.id === treasurer.id)
    ?.openApprovals as string[] | undefined;
  t.deepEqual(
    listedBefore.find((c) => c.id === viewerA.id)?.openApprovals,
    [],
    "openApprovals: a viewer's is empty"
  );
  const r = await call(
    'POST',
    `/api/approvals/credentials/${treasurer.id}/revoke`,
    ownerKey,
    ownerAct({ reason: 'left the board' })
  );
  t.equal(r.status, 200, 'revoked');
  const lapsedIds = (r.json.lapsed as Any[]).map((l) => l.id);
  t.deepEqual(
    wouldLapse,
    lapsedIds,
    `openApprovals before the revoke = what it lapsed (${lapsedIds.join(', ')})`
  );
  t.ok(lapsedIds.includes(batchId), 'a batch among them');
  t.deepEqual(
    (
      (await call('GET', '/api/approvals/credentials', ownerKey)).json
        .credentials as Any[]
    ).find((c) => c.id === treasurer.id)?.openApprovals,
    [],
    'revoked: empty'
  );
  const postedView = await call(
    'GET',
    `/api/approvals/${postedApproval}`,
    ownerKey
  );
  const postedRecord = postedView.json.approval ?? postedView.json;
  t.ok(
    !lapsedIds.includes(postedApproval) &&
      postedRecord.effectiveStatus !== 'lapsed' &&
      !(postedRecord.events?.lapsed ?? postedRecord.lapsed),
    `verifier r54 note 2: ${postedApproval}, already posted, doesn't lapse (${postedRecord.effectiveStatus})`
  );
  t.ok(
    lapsedIds.includes(treasurerApproval),
    `the answer lists what lapsed (${lapsedIds.join(', ')})`
  );
  t.ok(r.json.credential.revokedAt, 'the row keeps the revocation');
  t.deepEqual(
    (r.json.lapsed as Any[]).find((l) => l.id === batchId),
    { id: batchId, kind: 'batch', schemaName: 'JournalEntry', name: b1 },
    'and the batch, by its first unposted draft'
  );
  const batchPost = await call('POST', '/api/agent-tools/submit_batch', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    batchId,
  });
  const batchWords = JSON.stringify(batchPost.json);
  t.ok(
    /revoked before it posted \(APPROVER_REVOKED\)/.test(batchWords) &&
      !/"posted":\s*\[\s*\{/.test(batchWords),
    `the lapsed batch posts nothing, in words (${batchWords.slice(0, 600)})`
  );
  const next = await call('GET', '/api/approvals/whoami', treasurer.token);
  t.deepEqual(
    [next.status, codeOf(next)],
    [401, 'approver_token_invalid'],
    'the next request: 401'
  );

  const view = await call(
    'GET',
    `/api/approvals/${treasurerApproval}`,
    ownerKey
  );
  const a = view.json.approval ?? view.json;
  t.deepEqual(
    [
      a.decision.approverId,
      a.decision.approverCredential,
      Boolean(a.decision.credentialRevokedAt),
      a.decision.signatureCheck,
    ],
    ['Example Treasurer', treasurer.id, true, 'valid'],
    'the past decision: still named, still valid, with the revocation'
  );
  const lapse = (a.events?.lapsed ?? a.lapsed) as Any;
  t.equal(
    lapse?.code,
    'APPROVER_REVOKED',
    'an approval event lapsed, APPROVER_REVOKED'
  );

  const posted = await call('POST', '/api/agent-tools/submit_document', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    schemaName: 'JournalEntry',
    name: treasurerJe,
  });
  t.equal(
    posted.json.success,
    false,
    "the revoked approver's approval posts nothing"
  );
  t.ok(
    /revoked before it posted \(APPROVER_REVOKED\)/.test(
      posted.json.error ?? ''
    ),
    'in words: its approver was revoked'
  );

  const again = await agentRequest(treasurerJe);
  t.notEqual(again, treasurerApproval, 'asking again makes a new approval');
  const byOwner = await decideAs(ownerKey, again, {
    approverId: OWNER,
    approverKind: 'human',
  });
  t.equal(byOwner.status, 200, 'another approver decides it');
  const ok = await tool('submit_document', {
    schemaName: 'JournalEntry',
    name: treasurerJe,
  });
  t.ok(ok, 'and it posts');

  const readsBefore = (
    await call(
      'GET',
      `/api/approvals/credentials/${viewerB.id}/reads`,
      ownerKey
    )
  ).json.total;
  const rv = await call(
    'POST',
    `/api/approvals/credentials/${viewerB.id}/revoke`,
    ownerKey,
    ownerAct({ reason: 'term ended' })
  );
  t.deepEqual(
    [rv.status, rv.json.lapsed],
    [200, []],
    'a viewer revoked: nothing lapses'
  );
  const gone = await call('GET', '/api/view/company', viewerB.token);
  t.deepEqual(
    [gone.status, codeOf(gone)],
    [401, 'viewer_token_invalid'],
    'its next read: 401'
  );
  const readsAfter = (
    await call(
      'GET',
      `/api/approvals/credentials/${viewerB.id}/reads`,
      ownerKey
    )
  ).json.total;
  t.equal(readsAfter, readsBefore, 'its reads are kept');
  const twice = await call(
    'POST',
    `/api/approvals/credentials/${viewerB.id}/revoke`,
    ownerKey,
    ownerAct({ reason: 'again' })
  );
  t.equal(
    codeOf(twice),
    'CONFLICT',
    'a revocation is never undone or repeated'
  );

  const actions = await call('GET', '/api/approvals/actions', ownerKey);
  const kinds = (actions.json.actions as Any[]).map((x) => x.action);
  t.ok(
    kinds.includes('credential_create') &&
      kinds.includes('credential_revoke') &&
      kinds.includes('set_owner_approver_name') &&
      kinds.includes('set_agent_drafts_for'),
    'each is an approver action'
  );
});

test("8. #87: the owner key replaced; a named approver's decision reads earlierKey; everybody needs a new sign-in (issue 365)", async (t) => {
  const bkDecision = await agentRequest(await agentDraft());
  await decideAs(bookkeeper.token, bkDecision);
  await restart(KEY_B);
  const view = await call('GET', `/api/approvals/${bkDecision}`, KEY_B);
  const dec = (view.json.approval ?? view.json).decision;
  t.deepEqual(
    [dec.approverCredential, dec.signatureCheck],
    [bookkeeper.id, 'earlierKey'],
    "the bookkeeper's decision: earlierKey, like the owner's"
  );
  const who = await call('GET', '/api/approvals/whoami', bookkeeper.token);
  t.deepEqual(
    [who.status, codeOf(who)],
    [401, 'sign_in_unverified'],
    "issue 365: today's key didn't sign it, so it lets nobody in"
  );
  const revoked = await call('GET', '/api/approvals/whoami', treasurer.token);
  t.equal(revoked.status, 401, 'a revoked one stays revoked after a restart');
});

test('8b. verifier r54 note 1: the agent tools on loopback need the agent key while a person signs in', async (t) => {
  const noKey = () =>
    call('POST', '/api/agent-tools/get_setup_status', null, {});
  const live = await noKey();
  t.deepEqual(
    [live.status, live.json.details?.reason],
    [401, 'person_sign_ins'],
    'a live named approver or viewer: no key on loopback is 401, person_sign_ins'
  );
  for (const p of [bookkeeper, viewerA]) {
    const r = await call(
      'POST',
      `/api/approvals/credentials/${p.id}/revoke`,
      ownerKey,
      ownerAct({ reason: 'note 1' })
    );
    t.equal(r.status, 200, `${p.id} revoked`);
  }
  const none = await noKey();
  t.equal(
    none.status,
    200,
    'none live: the agent tools answer on loopback without a key, as before'
  );
  const made = await call(
    'POST',
    '/api/approvals/credentials',
    ownerKey,
    ownerAct({ kind: 'viewer', fullName: 'Board Member C' })
  );
  madeTokens.push(made.json.token);
  t.deepEqual(
    [
      made.status,
      made.json.agentTokenNowRequired,
      typeof made.json.agentTokenNote,
    ],
    [201, true, 'string'],
    'the first viewer again: agentTokenNowRequired, with its note'
  );
  const again = await noKey();
  t.deepEqual(
    [again.status, again.json.details?.reason],
    [401, 'person_sign_ins'],
    'and the agent tools need the key on loopback again'
  );
});

test("8c. agent-dev S3-2: a named approver's source-file and statement-PDF reads are recorded, or refused (503)", async (t) => {
  const made = await call(
    'POST',
    '/api/approvals/credentials',
    ownerKey,
    ownerAct({ kind: 'approver', fullName: 'Example Approver D' })
  );
  madeTokens.push(made.json.token);
  Object.assign(approverD, {
    id: made.json.credential.id,
    token: made.json.token,
  });
  const readsOf = async () =>
    (
      await call(
        'GET',
        `/api/approvals/credentials/${approverD.id}/reads?limit=1000`,
        ownerKey
      )
    ).json;
  const before = (await readsOf()).total as number;
  const file = `/api/view/source-file/${sha('no such file')}`;
  const pdf =
    '/api/view/party-statement.pdf?party=Example%20Party&from=2026-01-01&to=2026-12-31';
  const answers = [
    await call('GET', file, approverD.token),
    await call('HEAD', file, approverD.token),
    await call('GET', pdf, approverD.token),
  ];
  const after = await readsOf();
  // The router serves these two on GET only: HEAD is 405 before the
  // handler, so it reads nothing (the handler records HEAD too, if a
  // router ever sends it).
  t.equal(answers[1].status, 405, 'HEAD: 405, nothing read');
  t.equal(
    after.total - before,
    2,
    `the source file and the statement PDF: each GET recorded (${answers
      .map((a) => a.status)
      .join(', ')})`
  );
  t.deepEqual(
    (after.reads as Any[])
      .slice(0, 2)
      .map((r) => r.route)
      .sort(),
    ['party-statement.pdf', 'source-file'],
    'under their routes'
  );

  const db = sqlite();
  db.exec(
    "CREATE TRIGGER cred95_fail2 BEFORE INSERT ON CredentialRead BEGIN SELECT RAISE(ABORT, 'injected'); END;"
  );
  db.close();
  try {
    const refused = [
      await call('GET', file, approverD.token),
      await call('GET', pdf, approverD.token),
    ];
    t.deepEqual(
      refused.map((r) => [r.status, codeOf(r)]),
      [
        [503, 'READ_NOT_RECORDED'],
        [503, 'READ_NOT_RECORDED'],
      ],
      'the record fails: both refused, 503 READ_NOT_RECORDED, no bytes'
    );
  } finally {
    const db2 = sqlite();
    db2.exec('DROP TRIGGER cred95_fail2');
    db2.close();
  }
});

test('8d. agent-dev S3-1: a decide or post queued behind the revoke is refused, and nothing posts', async (t) => {
  // Over HTTP the router queues each company's requests whole, so a decide
  // sent after the revoke meets the door only once the revoke is done.
  // In-process callers (and any route marked concurrent) skip that queue;
  // they meet the queued check inside decideApproval / decideBatch / post.
  const je = await agentDraft();
  const approval = await agentRequest(je);
  const b1 = await agentDraft();
  const batchId = (
    await tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: b1 }],
    })
  ).batch.id as string;
  const ownerJe = await agentDraft();
  const ownerApproval = await agentRequest(ownerJe);
  t.equal(
    (
      await decideAs(ownerKey, ownerApproval, {
        approverId: OWNER,
        approverKind: 'human',
      })
    ).status,
    200,
    `the owner approves ${ownerApproval}, for the named approver to post`
  );
  const ownerB = await agentDraft();
  const ownerBatch = (
    await tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: ownerB }],
    })
  ).batch.id as string;
  t.equal(
    (
      await decideAs(ownerKey, ownerBatch, {
        approverId: OWNER,
        approverKind: 'human',
      })
    ).status,
    200,
    `the owner approves batch ${ownerBatch}, for the named approver to post`
  );
  const inProcess = (
    id: string,
    action: 'decide' | 'post',
    body: Record<string, unknown>
  ) =>
    runInCompany(mainCompany(), () =>
      handleApprovalsRequest(
        {
          method: 'POST',
          id,
          action,
          body,
          headers: { authorization: `Bearer ${approverD.token}` },
        },
        { getFyo: () => companyFyo() }
      )
    ).then(
      (out) => ({
        status: out.status,
        code: (out.payload as Any)?.code as string | undefined,
        error: String((out.payload as Any)?.error ?? ''),
      }),
      (err: Any) => ({
        status: 0,
        code: err?.code as string | undefined,
        error: String(err),
      })
    );

  // Hold the company's queue, as a long submit_batch would.
  let release!: () => void;
  const hold = serialized(
    () => new Promise<void>((resolve) => (release = resolve))
  );
  const pause = () => new Promise((r) => setTimeout(r, 300));
  const revokeAnswer = call(
    'POST',
    `/api/approvals/credentials/${approverD.id}/revoke`,
    ownerKey,
    ownerAct({ reason: 'S3-1 race' })
  );
  await pause();
  // The sign-in is still live in memory: each passes the door and queues
  // behind the revoke.
  const queued = [
    inProcess(approval, 'decide', { decision: 'approve', reason: 'Checked.' }),
    inProcess(batchId, 'decide', { decision: 'approve', reason: 'Checked.' }),
    inProcess(ownerApproval, 'post', { postedBy: 'Example Approver D' }),
    inProcess(ownerBatch, 'post', { postedBy: 'Example Approver D' }),
  ];
  const overHttp = decideAs(approverD.token, approval);
  await pause();
  release();
  await hold;
  const [revoked, ...answers] = await Promise.all([revokeAnswer, ...queued]);
  const http = await overHttp;
  t.equal(revoked.status, 200, 'the revoke runs first');
  t.deepEqual(
    answers.map((a) => [
      a.status,
      a.code,
      /while the request waited/.test(a.error),
    ]),
    [
      [401, 'APPROVER_TOKEN_INVALID', true],
      [401, 'APPROVER_TOKEN_INVALID', true],
      [401, 'APPROVER_TOKEN_INVALID', true],
      [401, 'APPROVER_TOKEN_INVALID', true],
    ],
    'queued behind the revoke: the decide, the batch decide, the post and the batch post are refused in the queue'
  );
  t.deepEqual(
    [http.status, codeOf(http)],
    [401, 'APPROVER_TOKEN_INVALID'],
    'over HTTP: refused too'
  );
  const view = await call('GET', `/api/approvals/${approval}`, ownerKey);
  const record = view.json.approval ?? view.json;
  t.notEqual(
    record.status,
    'approved',
    `${approval} isn't approved (${record.status})`
  );
  const posted = await call('POST', '/api/agent-tools/submit_document', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    schemaName: 'JournalEntry',
    name: je,
  });
  t.equal(posted.json.success, false, 'and nothing posts');
  const db = sqlite();
  const rows = db
    .prepare(
      'SELECT name, submitted FROM JournalEntry WHERE name IN (?, ?, ?, ?) ORDER BY name'
    )
    .all(je, b1, ownerJe, ownerB) as { submitted: number }[];
  db.close();
  t.deepEqual(
    rows.map((r) => r.submitted),
    [0, 0, 0, 0],
    "none of the four drafts is posted (the owner's approvals stay unposted)"
  );
});

test('8e. agent-dev S3-1, post time: an approval or batch decided under a sign-in revoked since posts nothing, lapse recorded or not', async (t) => {
  const made = await call(
    'POST',
    '/api/approvals/credentials',
    ownerKey,
    ownerAct({ kind: 'approver', fullName: 'Example Approver E' })
  );
  madeTokens.push(made.json.token);
  const e = {
    id: made.json.credential.id as string,
    token: made.json.token as string,
  };
  const je = await agentDraft();
  const approval = await agentRequest(je);
  t.equal(
    (await decideAs(e.token, approval)).status,
    200,
    `E approves ${approval}`
  );
  const b1 = await agentDraft();
  const batchReq = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: b1 }],
  });
  const batchId = batchReq.batch.id as string;
  t.equal(
    (await decideAs(e.token, batchId)).status,
    200,
    `E approves batch ${batchId}`
  );
  // Revoked in the file with no lapse recorded: any path the queue check
  // didn't cover.
  const db = sqlite();
  db.prepare('UPDATE ApproverCredential SET revokedAt = ? WHERE name = ?').run(
    '2026-12-09T00:00:00.000Z',
    e.id
  );
  db.close();
  const posted = await call('POST', '/api/agent-tools/submit_document', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    schemaName: 'JournalEntry',
    name: je,
  });
  t.ok(
    posted.json.success === false &&
      /APPROVER_REVOKED/.test(posted.json.error ?? ''),
    `the approval posts nothing, in words (${String(posted.json.error).slice(
      0,
      200
    )})`
  );
  const alone = await call('POST', '/api/agent-tools/submit_document', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    schemaName: 'JournalEntry',
    name: b1,
  });
  t.ok(
    alone.json.success === false &&
      /APPROVER_REVOKED/.test(alone.json.error ?? ''),
    `the batch's draft, posted on its own, posts nothing (the gate: ${String(
      alone.json.error
    ).slice(0, 160)})`
  );
  const batchPost = await call('POST', '/api/agent-tools/submit_batch', AGENT, {
    idempotencyKey: `cred95-${++seq}`,
    agentId: 'cred95-agent',
    reason: '#95 test',
    batchId,
  });
  const words = JSON.stringify(batchPost.json);
  t.deepEqual(
    [
      batchPost.json.success,
      batchPost.json.details?.lapsed,
      batchPost.json.details?.lapseCode,
    ],
    [false, true, 'APPROVER_REVOKED'],
    `submit_batch: the batch posts nothing, a revoke lapse up front (${words.slice(
      0,
      300
    )})`
  );
  const submitted = sqlite();
  const rows = submitted
    .prepare('SELECT name, submitted FROM JournalEntry WHERE name IN (?, ?)')
    .all(je, b1) as { submitted: number }[];
  submitted.close();
  t.deepEqual(
    rows.map((r) => r.submitted),
    [0, 0],
    'neither draft is posted'
  );
});

test('9. no token in any file of the data folder or the console', async (t) => {
  await running!.close();
  running = undefined;
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(dir);
  const hits: string[] = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'latin1');
    for (const tok of madeTokens)
      if (text.includes(tok) || text.includes(tok.slice(-24)))
        hits.push(`${path.basename(f)}: ${tok.slice(0, 20)}…`);
  }
  t.ok(files.length > 0, `${files.length} files searched`);
  t.deepEqual(
    hits,
    [],
    'no made token (or its last 24 characters) in any file'
  );
  const db = new BetterSQLite3(dbPath, { readonly: true });
  const digests = (
    db.prepare('SELECT tokenDigest FROM ApproverCredential').all() as {
      tokenDigest: string;
    }[]
  ).map((r) => r.tokenDigest);
  db.close();
  t.deepEqual(
    digests.sort(),
    madeTokens.map(sha).sort(),
    'the file holds each SHA-256 digest only'
  );
  t.ok(
    !printed.some((l) => madeTokens.some((tok) => l.includes(tok.slice(-24)))),
    'nor any console line'
  );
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

function sha(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}
