/**
 * Pacioli #114 round 1 (lead tools-task r131), through the server: a
 * Vietnamese company with e-invoicing on, the fake provider installed.
 *
 * 1. A draft isn't queued; once approved and posted, the server's sweep
 *    sends it. The provider issues it and the reply is lost (timeout-after):
 *    the record is unknown.
 * 2. The retry route, per caller: no key 401, the agent key 403, a viewer
 *    403 VIEWER_NOT_ALLOWED, a named approver 403 OWNER_ONLY, the owner 200
 *    (queued again, recorded as ApproverAction einvoice_retry). The worker
 *    looks it up: issued, with no second send and one invoice (#114 Done
 *    when). Missing approverId/reason: 400; an issued one: 409.
 * 2b. Round 3: GET /api/view/einvoices per caller: no key 401, the agent
 *    key 403; a viewer (lead's answer to r132), a named approver and the
 *    owner 200. No reader's answer holds the provider's account or its
 *    environment keys, and the settings shown are exactly the company's
 *    (provider, environment, template, series, start day). The agent tools
 *    over /api/agent-tools.
 * 2c. tools r133: a refusal whose words name the provider account is
 *    stored masked, so a viewer's `?invoice=` answer never holds it
 *    (verifier-2 r96b S3). Its invoice, cancelled in the books (allowed:
 *    nothing was issued), is then never retried: the owner's retry 409,
 *    nothing queued (core-dev's reading S3-3).
 * 3. The provider account (PACIOLI_EINVOICE_MAIN_USER/_PASSWORD) reached
 *    the provider, and is in no file of the data folder and no console line.
 *
 * Synthetic names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { FakeEInvoiceProvider } from 'agent-tools/einvoice/fakeProvider';
import { issueOf } from 'agent-tools/einvoice/issues';
import {
  installProvider,
  uninstallProvider,
} from 'agent-tools/einvoice/registry';
import { RunningServer, startServer } from 'server/app';
import { companies, companyFyo } from 'server/companies';
import { wakeAll } from 'server/einvoice';
import { runInCompany } from 'agent-tools/companyContext';
import { invokeWhatIfForTest, serialized } from 'agent-tools/invoke';
import { waitForItsActs } from 'server/tests/waitForActs';
import { openWhatIfFyo } from 'server/whatif/open';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-einvoice-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'einv-owner-approver-QRSTUVWXYZqrstuvwxyz0123';
const AGENT = 'einv-agent-token-QRSTUVWXYZqrstuvwxyz012345';
const CREDS = {
  username: '0109999999-srv',
  password: 'srv-fake-provider-pass-QRSTUVWXYZ-98765',
};
const ENV = {
  PACIOLI_APPROVER_TOKEN: OWNER_KEY,
  PACIOLI_AGENT_TOOL_TOKEN: AGENT,
  PACIOLI_EINVOICE_SWEEP_MS: '3600000',
  PACIOLI_EINVOICE_TIMEOUT_MS: '300',
  PACIOLI_EINVOICE_MAIN_USER: CREDS.username,
  PACIOLI_EINVOICE_MAIN_PASSWORD: CREDS.password,
};
const saved = Object.fromEntries(
  [...Object.keys(ENV), 'PACIOLI_SETUP_CLAIM_FILE'].map((k) => [
    k,
    process.env[k],
  ])
);
const fake = new FakeEInvoiceProvider(CREDS);
const printed: string[] = [];
const original = {
  log: console.log,
  error: console.error,
  warn: console.warn,
};
let running: RunningServer | undefined;
const people = { approver: '', viewer: '' };

type Answer = { status: number; json: Any };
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
  return { status: res.status, json };
}
const codeOf = (r: Answer): string | undefined =>
  (r.json?.error && typeof r.json.error === 'object'
    ? r.json.error.code
    : undefined) ?? r.json?.code;

let seq = 0;
async function tool(name: string, input: Record<string, unknown>) {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `einv-srv-${++seq}`,
    agentId: 'einv-agent',
    reason: 'synthetic',
    ...input,
  });
  if (r.status !== 200) throw new Error(`${name}: ${JSON.stringify(r.json)}`);
  return r.json.result ?? r.json;
}
async function readTool(name: string, input: Record<string, unknown>) {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, input);
  if (r.status !== 200) throw new Error(`${name}: ${JSON.stringify(r.json)}`);
  return r.json.result ?? r.json;
}
const ownerAct = (extra: Record<string, unknown> = {}) => ({
  approverId: 'Example Owner',
  approverKind: 'human',
  reason: 'r131 test',
  ...extra,
});

/** Read in the company's queue, as people's reads are: the worker may be busy. */
const recordOf = (name: string) =>
  runInCompany(companies()[0], () =>
    serialized(() => issueOf(companyFyo()!, name))
  );

async function until(cond: () => Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

const PARTY = 'Công ty Khách Máy Chủ';
const ITEM = 'Dịch vụ máy chủ mẫu';
let invoice = '';

test('setup: a Vietnamese company, e-invoicing on, the fake installed', async (t) => {
  Object.assign(process.env, ENV);
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  const keep =
    (to: (...a: unknown[]) => void) =>
    (...a: unknown[]) => {
      printed.push(a.map(String).join(' '));
      to(...a);
    };
  console.log = keep(console.log.bind(console));
  console.error = keep(console.error.bind(console));
  console.warn = keep(console.warn.bind(console));
  installProvider(fake);
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Công ty TNHH Máy Chủ Mẫu',
      country: 'Vietnam',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
  });
  waitForItsActs();
  const fyo = companyFyo()!;
  await tool('create_party', { name: PARTY, role: 'Customer' });
  const party = await fyo.doc.getDoc('Party', PARTY);
  await party.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345678',
  });
  const income = (await getAccountByCode(fyo, '5113'))!.name;
  const expense = (await getAccountByCode(fyo, '6422'))!.name;
  await tool('create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: income,
    expenseAccount: expense,
    tax: null,
    rate: '2000000',
  });
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({
    taxId: '0109999999',
    einvoiceProvider: 'fake',
    einvoiceSeries: '1C26TAA',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-01-01',
  } as never);
  for (const [kind, fullName] of [
    ['approver', 'Example Treasurer'],
    ['viewer', 'Board Member A'],
  ] as const) {
    const r = await call(
      'POST',
      '/api/approvals/credentials',
      OWNER_KEY,
      ownerAct({ kind, fullName })
    );
    t.equal(r.status, 201, `${kind} sign-in made`);
    people[kind] = r.json.token;
  }
});

test('issue 234 I5: a copy posting is outside the e-invoice sweep', async (t) => {
  const fyo = companyFyo()!;
  const before = companies().length;
  await tool('create_whatif', { id: 'einv-plan', name: 'Try a synthetic expense' });
  const expense = (await getAccountByCode(fyo, '6422'))!.name;
  const cash = (await getAccountByCode(fyo, '1121'))!.name;
  await invokeWhatIfForTest(fyo, 'post_whatif_entry', {
    copyId: 'einv-plan', idempotencyKey: 'einv-plan-post-1',
    agentId: 'einv-agent', reason: 'Try a synthetic expense',
    date: '2026-05-03',
    lines: [{ account: expense, debit: '200000' }, { account: cash, credit: '200000' }],
  });
  t.equal(companies().length, before, 'the copy is not a registered company');
  await wakeAll();
  t.equal(fake.sends.length, 0, 'the provider was never called for the copy');
  const copy = await openWhatIfFyo(path.join(dir, 'whatif', 'einv-plan', 'whatif.db'));
  try {
    t.equal(await copy.db.count('EInvoiceIssue'), 0, 'the copy has no e-invoice issue');
  } finally {
    await copy.close();
  }
  t.equal(await fyo.db.count('EInvoiceIssue'), 0, 'the books have no e-invoice issue from the copy');
  t.end();
});

test('issue 234 round 3: comparing and promoting a copy reach no e-invoice sender', async (t) => {
  const fyo = companyFyo()!;
  await invokeWhatIfForTest(fyo, 'compare_whatif', {
    copyId: 'einv-plan', against: 'actuals',
    fromPeriod: '2026-01', toPeriod: '2026-12',
  });
  const promoted = (await invokeWhatIfForTest(fyo, 'promote_whatif', {
    copyId: 'einv-plan', idempotencyKey: 'einv-plan-promote-1',
    agentId: 'einv-agent', reason: 'Promote a synthetic plan',
    name: 'Synthetic plan 2026', fromDate: '2026-01-01', toDate: '2026-12-31',
  })).result as { status: string };
  t.equal(promoted.status, 'draft', 'a draft budget');
  await wakeAll();
  t.equal(fake.sends.length, 0, 'the provider was never called');
  t.equal(await fyo.db.count('EInvoiceIssue'), 0, 'the books have no e-invoice issue');
  await tool('discard_budget_draft', { budget: 'Synthetic plan 2026' });
  t.end();
});

test('1. a draft is not sent; posted on approval, it is: the reply lost, unknown', async (t) => {
  const fyo = companyFyo()!;
  const d = await tool('create_draft_sales_invoice', {
    party: PARTY,
    date: '2026-05-04',
    items: [{ item: ITEM, quantity: 1, rate: '2000000', tax: 'VAT-10-OUT' }],
  });
  invoice = d.name;
  await wakeAll();
  t.equal(await issueOf(fyo, invoice), null, 'a draft: nothing queued');
  const req = await tool('request_approval', {
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  const decided = await call(
    'POST',
    `/api/approvals/${req.approval.id}/decide`,
    OWNER_KEY,
    { decision: 'approve', ...ownerAct() }
  );
  t.equal(decided.status, 200, 'approved');
  await wakeAll();
  t.equal(
    await issueOf(fyo, invoice),
    null,
    'approved, not posted: nothing queued'
  );
  await tool('submit_document', { schemaName: 'SalesInvoice', name: invoice });
  fake.script('timeout-after');
  await wakeAll();
  const rec = (await issueOf(fyo, invoice))!;
  t.deepEqual(
    [rec.status, fake.sends.length, fake.issued.length],
    ['unknown', 1, 1],
    'posted: sent once; the provider issued it; the reply was lost'
  );
  t.deepEqual(
    fake.presented[0],
    CREDS,
    'the account from PACIOLI_EINVOICE_MAIN_USER/_PASSWORD reached the provider'
  );
});

test('2. the retry route: the owner only; it finds the invoice, never sends twice', async (t) => {
  const fyo = companyFyo()!;
  const p = `/api/einvoices/${encodeURIComponent(invoice)}/retry`;
  const none = await call('POST', p, null, ownerAct());
  const agent = await call('POST', p, AGENT, ownerAct());
  const viewer = await call('POST', p, people.viewer, ownerAct());
  const named = await call('POST', p, people.approver, ownerAct());
  const noReason = await call('POST', p, OWNER_KEY, { approverId: 'x' });
  t.deepEqual(
    [
      [none.status],
      [agent.status],
      [viewer.status, codeOf(viewer)],
      [named.status, codeOf(named)],
      [noReason.status],
      (await issueOf(fyo, invoice))!.status,
    ],
    [
      [401],
      [403],
      [403, 'VIEWER_NOT_ALLOWED'],
      [403, 'OWNER_ONLY'],
      [400],
      'unknown',
    ],
    'no key 401, agent 403, viewer 403, named approver OWNER_ONLY, no reason 400: nothing changed'
  );
  const owner = await call('POST', p, OWNER_KEY, ownerAct());
  t.deepEqual(
    [owner.status, owner.json.issue?.status],
    [200, 'queued'],
    'the owner: queued again'
  );
  t.ok(
    await until(async () => (await recordOf(invoice))!.status === 'issued'),
    'the worker ran on the retry'
  );
  const rec = (await recordOf(invoice))!;
  t.deepEqual(
    [
      rec.status,
      rec.number,
      fake.sends.length,
      fake.issued.length,
      rec.events.at(-1)?.detail?.sent,
    ],
    ['issued', fake.issued[0].number, 1, 1, false],
    'looked up: issued with the provider’s number, no second send, one invoice'
  );
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'approverId', 'reason', 'detail'],
    filters: { action: 'einvoice_retry' },
  })) as Any[];
  t.deepEqual(
    actions.map((a) => [a.approverId, JSON.parse(a.detail).invoice]),
    [['Example Owner', invoice]],
    'the retry recorded once (the refused calls recorded nothing)'
  );
  const again = await call('POST', p, OWNER_KEY, ownerAct());
  t.deepEqual(
    [again.status, codeOf(again)],
    [409, 'CONFLICT'],
    'an issued one: 409'
  );
});

test('2b. round 3: the view per caller; the agent tools over HTTP', async (t) => {
  const p = '/api/view/einvoices';
  const none = await call('GET', p, null);
  const agent = await call('GET', p, AGENT);
  const viewer = await call('GET', p, people.viewer);
  const named = await call('GET', p, people.approver);
  const owner = await call(
    'GET',
    `${p}?invoice=${encodeURIComponent(invoice)}`,
    OWNER_KEY
  );
  t.deepEqual(
    [
      none.status,
      agent.status,
      [viewer.status, viewer.json.einvoices?.total],
      [named.status, named.json.einvoices?.total],
      [
        owner.status,
        owner.json.einvoices?.state,
        owner.json.einvoices?.issue?.number,
      ],
    ],
    [401, 403, [200, 1], [200, 1], [200, 'issued', fake.issued[0].number]],
    'no key 401, agent 403; a viewer, a named approver and the owner 200'
  );
  const viewerOne = await call(
    'GET',
    `${p}?invoice=${encodeURIComponent(invoice)}`,
    people.viewer
  );
  t.deepEqual(
    [viewerOne.status, viewerOne.json.einvoices],
    [200, owner.json.einvoices],
    'a viewer reads one invoice’s state as the owner does'
  );
  // tools r138 (task 114p, round 6a): the row's new fields reach a viewer.
  t.deepEqual(
    [
      viewerOne.json.einvoices.kind,
      viewerOne.json.einvoices.adjusts,
      viewerOne.json.einvoices.invoiceCancelled,
      viewerOne.json.einvoices.waitingFor,
      viewerOne.json.einvoices.adjustments,
    ],
    ['original', null, false, null, []],
    'a viewer reads kind, adjusts, invoiceCancelled, waitingFor and adjustments'
  );
  const read = [viewer, named, owner, viewerOne].map((r) =>
    JSON.stringify(r.json)
  );
  t.deepEqual(
    read.map((text) => [
      text.includes(CREDS.username),
      text.includes(CREDS.password),
      text.includes('PACIOLI_EINVOICE'),
    ]),
    read.map(() => [false, false, false]),
    'no reader’s answer holds the provider’s account or its keys'
  );
  t.deepEqual(
    [viewer, viewerOne].map((r) => Object.keys(r.json.einvoices.einvoicing)),
    [viewer, viewerOne].map(() => [
      'on',
      'provider',
      // tools r149: the provider's name; the symbol's issue (none here).
      'providerName',
      'providerInstalled',
      'environment',
      'template',
      'series',
      // tools r148: the symbol as printed (Circular 91/2026).
      'symbol',
      // core r113b: the year the symbol is for (the company's today).
      'symbolYear',
      'symbolIssue',
      // tools r150: every fault (none here).
      'symbolIssues',
      'from',
    ]),
    'the settings a viewer sees: the company’s, nothing of the provider’s account'
  );
  const status = await readTool('get_einvoice_status', { invoice });
  const preview = await readTool('preview_einvoice', { invoice });
  t.deepEqual(
    [status.state, preview.source, preview.requestSha256.length],
    ['issued', 'stored', 64],
    'get_einvoice_status and preview_einvoice through /api/agent-tools'
  );
});

test('2c. r133: a refusal’s words masked for a viewer; its invoice cancelled, never retried', async (t) => {
  const fyo = companyFyo()!;
  const d = await tool('create_draft_sales_invoice', {
    party: PARTY,
    date: '2026-05-06',
    items: [{ item: ITEM, quantity: 1, rate: '2000000', tax: 'VAT-10-OUT' }],
  });
  const decide = async (action?: 'cancel') => {
    const req = await tool('request_approval', {
      schemaName: 'SalesInvoice',
      name: d.name,
      ...(action ? { action } : {}),
    });
    const r = await call(
      'POST',
      `/api/approvals/${req.approval.id}/decide`,
      OWNER_KEY,
      { decision: 'approve', ...ownerAct() }
    );
    if (r.status !== 200) throw new Error(JSON.stringify(r.json));
  };
  await decide();
  await tool('submit_document', { schemaName: 'SalesInvoice', name: d.name });
  fake.script(
    `refused:ACCOUNT_TEMPLATE:account ${CREDS.username} may not use template 1`
  );
  await wakeAll();
  const p = `/api/view/einvoices?invoice=${encodeURIComponent(d.name)}`;
  const seen = await call('GET', p, people.viewer);
  t.deepEqual(
    [
      seen.status,
      seen.json.einvoices?.state,
      seen.json.einvoices?.issue?.errorMessage,
      JSON.stringify(seen.json).includes(CREDS.username),
    ],
    [200, 'refused', 'account *** may not use template 1', false],
    'refused: the provider’s words, the account masked, in the viewer’s answer'
  );
  await decide('cancel');
  await tool('cancel_document', { schemaName: 'SalesInvoice', name: d.name });
  const sendsBefore = fake.sends.length;
  const retried = await call(
    'POST',
    `/api/einvoices/${encodeURIComponent(d.name)}/retry`,
    OWNER_KEY,
    ownerAct()
  );
  await wakeAll();
  const rec = (await recordOf(d.name))!;
  t.deepEqual(
    [
      retried.status,
      codeOf(retried),
      /cancelled in the books/.test(JSON.stringify(retried.json)),
      rec.status,
      rec.events.map((e) => e.event),
      fake.sends.length - sendsBefore,
    ],
    [
      409,
      'CONFLICT',
      true,
      'refused',
      ['queued', 'looking-up', 'sending', 'refused'],
      0,
    ],
    'cancelled in the books: the owner’s retry 409 in words; nothing queued or sent'
  );
});

test('3. the provider account: in no file of the data folder, no console line', async (t) => {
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
  const hits = files.filter((f) => {
    const b = fs.readFileSync(f);
    return (
      b.includes(Buffer.from(CREDS.password)) ||
      b.includes(Buffer.from(CREDS.username))
    );
  });
  t.ok(files.length > 0, `${files.length} files read`);
  t.deepEqual(hits, [], 'no file holds the password or the username');
  t.notOk(
    printed.some(
      (l) => l.includes(CREDS.password) || l.includes(CREDS.username)
    ),
    'nor any console line'
  );
});

test('teardown', async (t) => {
  if (running) await running.close();
  uninstallProvider('fake');
  Object.assign(console, original);
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  t.pass('environment restored');
});
