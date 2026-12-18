/**
 * Issue 231, the screens' server side, over HTTP:
 * - POST /api/ui/drafts/journal-entry takes `links` (the form's picker);
 * - POST /api/ui/drafts/journal-entry-links changes the links of a journal
 *   entry the same person drafted in the UI (Product/UX S2-3), and nobody
 *   else's: another person's or an agent's draft is FORBIDDEN
 *   (NOT_YOUR_DRAFT); the agent token can't call it;
 * - GET /api/view/link-candidates/:schemaName finds posted records by
 *   number, party or amount (Product/UX S3-1), never a draft.
 * Synthetic company and figures (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';

const APPROVER_TOKEN = 'links-231-approver-token-0123456789';
const AGENT_TOKEN = 'links-231-agent-token-0123456789abcdef';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-231-'));
const dbPath = path.join(tmpDir, 'vn.books.db');
let server: RunningServer | undefined;
let seq = 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function http(
  method: string,
  route: string,
  token: string,
  body?: Record<string, unknown>
) {
  const res = await fetch(`${server!.url}${route}`, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: (await res.json()) as Any };
}

async function ok(tool: string, input: Record<string, unknown>) {
  const res = await http('POST', `/api/agent-tools/${tool}`, AGENT_TOKEN, {
    idempotencyKey: `links-231-${++seq}`,
    agentId: 'books-agent',
    reason: 'issue 231 screens test',
    ...input,
  });
  if (!res.body.success)
    throw new Error(
      `${tool}: ${res.status} ${String(res.body.code)} ${String(
        res.body.error
      )}`
    );
  return res.body.result as Any;
}

const LINES = (amount: string) => [
  { account: '6422', debit: amount },
  { account: '4111', credit: amount },
];

async function posted(remark: string, amount: string) {
  const je = await ok('create_draft_journal_entry', {
    date: '2026-06-10',
    userRemark: remark,
    lines: LINES(amount),
  });
  const req = await ok('request_approval', {
    schemaName: 'JournalEntry',
    name: je.name,
  });
  const decided = await http(
    'POST',
    `/api/approvals/${String(req.approval.id)}/decide`,
    APPROVER_TOKEN,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'Checked; OK to post.',
    }
  );
  if (!decided.body.success) throw new Error(JSON.stringify(decided.body));
  await ok('submit_document', { schemaName: 'JournalEntry', name: je.name });
  return String(je.name);
}

const uiLinks = (name: string, draftedBy: string, links: Any[]) =>
  http('POST', '/api/ui/drafts/journal-entry-links', APPROVER_TOKEN, {
    idempotencyKey: `ui-links-231-${++seq}`,
    draftedBy,
    name,
    links,
  });

async function linksOf(name: string) {
  const res = await http(
    'GET',
    `/api/view/document/JournalEntry/${encodeURIComponent(name)}`,
    APPROVER_TOKEN
  );
  return ((res.body.document?.links ?? []) as Any[]).map((l) => l.name);
}

let accrual = '';
let rent = '';
let mine = '';

test('setup: a Vietnam company; two posted entries', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Công ty Mẫu 231', country: 'Vietnam' },
  });
  accrual = await posted('Trích trước chi phí tháng 6', '1250000');
  rent = await posted('Tiền thuê văn phòng', '8000000');
  t.ok(accrual && rent, `${accrual}, ${rent}`);
});

test('the form saves its links with the draft', async (t) => {
  const res = await http(
    'POST',
    '/api/ui/drafts/journal-entry',
    APPROVER_TOKEN,
    {
      idempotencyKey: `ui-je-231-${++seq}`,
      draftedBy: 'Lan Nguyen',
      date: '2026-06-30',
      userRemark: 'Hoàn nhập trích trước',
      lines: LINES('1250000').reverse(),
      links: [{ schemaName: 'JournalEntry', name: accrual }],
    }
  );
  t.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
  mine = String(res.body.draft?.name ?? '');
  t.deepEqual(await linksOf(mine), [accrual], 'linked as saved');
});

test('its drafter changes the links of a saved draft; nobody else does', async (t) => {
  const changed = await uiLinks(mine, 'lan  nguyen', [
    { schemaName: 'JournalEntry', name: rent },
    { schemaName: 'JournalEntry', name: accrual },
  ]);
  t.deepEqual(
    [changed.status, changed.body.result?.changed],
    [200, true],
    'the same person (any case, spaces collapsed)'
  );
  t.deepEqual(
    (await linksOf(mine)).sort(),
    [accrual, rent].sort(),
    'both linked'
  );

  const other = await uiLinks(mine, 'Minh Tran', []);
  t.deepEqual(
    [other.status, other.body.code, other.body.details?.reason],
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT'],
    "another person's draft"
  );

  const agents = await ok('create_draft_journal_entry', {
    date: '2026-06-30',
    userRemark: 'Bút toán của agent',
    lines: LINES('500000'),
  });
  const agent = await uiLinks(String(agents.name), 'Lan Nguyen', [
    { schemaName: 'JournalEntry', name: accrual },
  ]);
  t.deepEqual(
    [agent.status, agent.body.code, agent.body.details?.draftedBy],
    [403, 'FORBIDDEN', 'books-agent'],
    "an agent's draft is the agent's to link"
  );
  t.deepEqual(await linksOf(String(agents.name)), [], 'and nothing changed');

  const refused = await uiLinks(mine, 'Lan Nguyen', [
    { schemaName: 'JournalEntry', name: mine },
  ]);
  t.deepEqual(
    [
      refused.status,
      refused.body.details?.linkCode,
      refused.body.details?.field,
    ],
    [400, 'JOURNAL_LINK_SELF', 'links[0]'],
    "the core's refusal, at its row"
  );

  const byAgent = await http(
    'POST',
    '/api/ui/drafts/journal-entry-links',
    AGENT_TOKEN,
    {
      idempotencyKey: `ui-links-231-${++seq}`,
      draftedBy: 'Lan Nguyen',
      name: mine,
      links: [],
    }
  );
  t.equal(byAgent.status, 403, 'the agent token cannot call it');
});

test('the picker finds posted entries by number or remark, never a draft (amounts: testJournalLinks231)', async (t) => {
  const find = async (q: string, type = 'JournalEntry') =>
    (
      (
        await http(
          'GET',
          `/api/view/link-candidates/${type}?q=${encodeURIComponent(q)}`,
          APPROVER_TOKEN
        )
      ).body.records as Any[]
    ).map((r) => r.name);
  t.deepEqual(await find(rent), [rent], 'by number');
  t.deepEqual(await find('thuê văn'), [rent], 'by remark');
  t.deepEqual(
    (await find('')).sort(),
    [accrual, rent].sort(),
    'posted only: no draft'
  );
  const all = await http(
    'GET',
    '/api/view/link-candidates/JournalEntry',
    APPROVER_TOKEN
  );
  t.deepEqual(
    Object.keys(all.body.records[0])
      .filter((k) => ['date', 'remark', 'total', 'status'].includes(k))
      .sort(),
    ['date', 'remark', 'status', 'total'],
    'each with its date, remark, total and status'
  );
  const bad = await http(
    'GET',
    '/api/view/link-candidates/Item',
    APPROVER_TOKEN
  );
  t.equal(bad.status, 400, 'a type that is never linked');
});

test('verdict v34 S4-1: a draft nobody is known to have drafted is not linked here', async (t) => {
  const fyo = getFyo();
  const leaf = async (code: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { name: ['like', `${code}%`], isGroup: false },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-06-30',
    userRemark: 'Không rõ người lập',
  }) as Any;
  await doc.append('accounts', {
    account: await leaf('6422'),
    debit: fyo.pesa(1000),
    credit: fyo.pesa(0),
  });
  await doc.append('accounts', {
    account: await leaf('4111'),
    debit: fyo.pesa(0),
    credit: fyo.pesa(1000),
  });
  await doc.sync();
  const res = await uiLinks(String(doc.name), 'Lan Nguyen', [
    { schemaName: 'JournalEntry', name: accrual },
  ]);
  t.deepEqual(
    [
      res.status,
      res.body.code,
      res.body.details?.reason,
      res.body.details?.draftedBy,
    ],
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT', null],
    'refused'
  );
  t.deepEqual(await linksOf(String(doc.name)), [], 'nothing linked');
});

test('teardown', async (t) => {
  await server?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.pass('closed');
});
