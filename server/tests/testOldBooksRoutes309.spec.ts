/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 309: reading comparisons with the old books and making one again,
 * over HTTP, for each kind of sign-in. Made-up names and amounts (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { pinClock } from 'tests/pinClock';

pinClock('2027-01-05T10:00:00+07:00');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-books-http-'));
const OWNER_KEY = 'old-books-approver-key-QRSTUVWXYZqrstuvwxyz01';
const AGENT = 'old-books-agent-token-QRSTUVWXYZqrstuvwxyz0123';
const AGAIN = '/api/approvals/old-books-again';
const VIEW = '/api/view/old-books';
const KEYS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_SETUP_CLAIM_FILE',
] as const;
const saved = KEYS.map((k) => [k, process.env[k]] as const);
let running: RunningServer | undefined;
let seq = 0;

async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : {} };
}
async function ok(method: string, p: string, token: string, body?: unknown) {
  const r = await call(method, p, token, body);
  if (r.status >= 300)
    throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
const tool = async (name: string, input: any) =>
  (
    await ok('POST', `/api/agent-tools/${name}`, AGENT, {
      idempotencyKey: `old-books-route-${++seq}`,
      agentId: 'agent',
      reason: 'route test',
      ...input,
    })
  ).result;
const who = { approverId: 'Chủ Mẫu', approverKind: 'human' };
const FILE = '1111,Tiền,700,,,,700,\n4111,Vốn,,700,,,,700';

test('309: over HTTP', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: {
      companyName: 'Sổ Cũ Mẫu (synthetic)',
      country: 'Vietnam',
      organizationType: 'tt133',
      fiscalYearStart: '2027-01-01',
    },
  });
  const signIn = async (kind: string, fullName: string) =>
    (
      await ok('POST', '/api/approvals/credentials', OWNER_KEY, {
        ...who,
        reason: 'test',
        kind,
        fullName,
      })
    ).token as string;
  const viewer = await signIn('viewer', 'Người Xem');
  const approver = await signIn('approver', 'Người Duyệt');

  const { document } = await tool('import_opening_balances', {
    date: '2027-01-01',
    content: FILE,
  });
  const { batch } = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: document }],
  });
  await ok('POST', `/api/approvals/${batch.id}/decide`, OWNER_KEY, {
    ...who,
    reason: 'test',
    decision: 'approve',
  });
  await tool('submit_batch', { batchId: batch.id });
  const made = await tool('compare_old_trial_balance', {
    openingDay: '2027-01-01',
    trialBalance: FILE,
    fileName: 'cu.csv',
  });
  t.equal(made.outcome, 'MATCHES');

  const seen = await ok('GET', VIEW, viewer);
  t.equal(seen.oldBooks.comparison.comparison, made.comparison, 'a viewer');
  t.equal(seen.oldBooks.comparisons.length, 1);
  t.equal((await call('GET', VIEW, null)).status, 401, 'nobody');
  t.equal(
    (await call('GET', `${VIEW}?comparison=OBC-x`, OWNER_KEY)).status,
    404
  );

  const again = (token: string | null, more = {}) =>
    call('POST', AGAIN, token, {
      comparison: made.comparison,
      ...who,
      ...more,
    });
  for (const [name, token] of [
    ['nobody', null],
    ['the agent', AGENT],
    ['a viewer', viewer],
  ] as const)
    t.ok([401, 403].includes((await again(token)).status), `not ${name}`);
  const count = async () =>
    (await ok('GET', VIEW, OWNER_KEY)).oldBooks.comparisons.length;
  t.equal(await count(), 1, 'and nothing was kept');

  t.equal((await again(OWNER_KEY)).status, 200, 'the owner');
  t.equal((await again(approver)).status, 400, 'not in the owner’s name');
  const byName = await again(approver, {
    approverId: undefined,
    approverKind: undefined,
  });
  t.equal(byName.status, 200, 'a named approver');
  const { comparison } = (
    await ok('GET', `${VIEW}?comparison=${byName.json.comparison}`, OWNER_KEY)
  ).oldBooks;
  t.equal(comparison.comparedBy, 'Người Duyệt', 'in their own name');
  t.equal(comparison.outcome, 'MATCHES');
  t.equal(await count(), 3);
  t.equal((await again(OWNER_KEY, { comparison: 'OBC-x' })).status, 404);
  t.equal((await call('GET', AGAIN, OWNER_KEY)).status >= 400, true);
  t.end();
});

test('close', async () => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
});
