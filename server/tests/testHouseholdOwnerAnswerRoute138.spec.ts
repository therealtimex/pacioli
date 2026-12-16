/**
 * Issue 138 (task vn9 piece 2): the Household page's answer, over HTTP on a
 * running server, for each kind of sign-in.
 *
 * The owner and a named approver can answer whether an entry is the owner's
 * own money; a viewer, a cashier, the agent key and no key can't, and leave
 * nothing behind. (testHouseholdOwnerAnswers138 pins the rules themselves,
 * but calls the handler directly: it couldn't see a missing route.)
 *
 * Synthetic names and amounts only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { pinClock } from 'tests/pinClock';

pinClock('2026-12-16T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-owner-answer-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'owner-answer-approver-key-QRSTUVWXYZqrstuvwxyz01';
const AGENT = 'owner-answer-agent-token-QRSTUVWXYZqrstuvwxyz0123';
const ROUTE = '/api/approvals/household-owner-answer';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
const signIn = { approver: '', viewer: '', cashier: '' };
const APPROVER = 'Người Duyệt Thử';
let running: RunningServer | undefined;
let entry = '';
let seq = 0;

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
async function ok(method: string, p: string, token: string, body?: unknown) {
  const r = await call(method, p, token, body);
  if (r.status >= 300)
    throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
const tool = async (name: string, input: Any) =>
  (
    await ok('POST', `/api/agent-tools/${name}`, AGENT, {
      idempotencyKey: `owner-answer-route-${++seq}`,
      agentId: 'agent',
      reason: 'owner answer route test',
      ...input,
    })
  ).result as Any;
const owner = { approverId: 'Chủ Hộ', approverKind: 'human', reason: 'thử' };
const answer = (token: string | null, value: string, more: Any = {}) =>
  call('POST', ROUTE, token, {
    schemaName: 'JournalEntry',
    name: entry,
    answer: value,
    approverId: 'Chủ Hộ',
    approverKind: 'human',
    reason: 'trả lời trên trang',
    ...more,
  });
/** The entry's answer, as the page reads it. */
const onPage = async () => {
  const { household } = await ok(
    'GET',
    '/api/view/household?from=2026-01-01&to=2026-12-31',
    OWNER_KEY
  );
  const { costs, answered } = household.ownerMoney.toCheck;
  const row = [...costs.documents, ...answered].find(
    (d: Any) => d.referenceName === entry
  );
  return row.answer?.answer ?? null;
};

test('setup: a household, a posted cost that names its owner, the sign-ins', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Hộ Thử Đường Dẫn',
      country: 'Vietnam',
      organizationType: 'household',
      fiscalYearStart: '2026-01-01',
    },
  });
  await ok('POST', '/api/approvals/settings', OWNER_KEY, {
    ...owner,
    householdTaxStatus: {
      status: 'taxableIncome',
      effectiveFrom: '2026-01-01',
    },
  });
  const draft = await tool('create_draft_journal_entry', {
    date: '2026-04-01',
    userRemark: 'Chủ hộ rút tiền',
    lines: [
      { account: '6422', debit: '30000000' },
      { account: '1111', credit: '30000000' },
    ],
  });
  entry = draft.name;
  const { batch } = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: entry }],
  });
  await ok('POST', `/api/approvals/${batch.id}/decide`, OWNER_KEY, {
    ...owner,
    decision: 'approve',
  });
  await tool('submit_batch', { batchId: batch.id });

  for (const [kind, fullName] of [
    ['approver', APPROVER],
    ['viewer', 'Người Xem Thử'],
  ] as const)
    signIn[kind] = (
      await ok('POST', '/api/approvals/credentials', OWNER_KEY, {
        ...owner,
        kind,
        fullName,
      })
    ).token;
  signIn.cashier = (
    await ok('POST', '/api/till/cashiers', OWNER_KEY, {
      ...owner,
      fullName: 'Thu Ngân Thử',
    })
  ).token;
  t.ok(
    signIn.approver && signIn.viewer && signIn.cashier,
    'a named approver, a viewer and a cashier'
  );
  t.equal(await onPage(), null, 'the page asks; nobody has answered');
});

test('a viewer, a cashier, the agent key and no key can’t answer', async (t) => {
  for (const [who, token, status] of [
    ['viewer', signIn.viewer, 403],
    ['cashier', signIn.cashier, 403],
    ['agent key', AGENT, 403],
    ['no key', null, 401],
  ] as const) {
    const r = await answer(token, 'business');
    t.equal(r.status, status, `${who}: ${status} (${JSON.stringify(r.json)})`);
    t.equal(await onPage(), null, `${who}: nothing was saved`);
  }
});

test('the owner and a named approver can, and the page shows it', async (t) => {
  const own = await answer(OWNER_KEY, 'business');
  t.deepEqual(
    [own.status, own.json.ownerAnswer?.changed, await onPage()],
    [200, true, 'business'],
    'the owner'
  );
  const named = await answer(signIn.approver, 'owner', {
    approverId: undefined,
    approverKind: undefined,
  });
  t.deepEqual(
    [named.status, named.json.ownerAnswer?.changed, await onPage()],
    [200, true, 'owner'],
    'a named approver, whose name is their sign-in’s'
  );
  const as = await answer(signIn.approver, 'undone');
  t.deepEqual(
    [as.status, as.json.code ?? as.json.error?.code, await onPage()],
    [400, 'VALIDATION_ERROR', 'owner'],
    'not in somebody else’s name'
  );
  const back = await answer(signIn.approver, 'undone', {
    approverId: APPROVER,
  });
  t.deepEqual([back.status, await onPage()], [200, null], 'and taken back');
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
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass('environment restored');
});
