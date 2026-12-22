/**
 * Task fa2 (#246 round 2): a person's match of a posted entry to fixed
 * assets, over HTTP on a running server, for each kind of sign-in; and a
 * company file from before the match table opens.
 *
 * - The owner's key and a named approver (in their sign-in's name, its
 *   credential recorded) match and take back; a viewer reads the entries
 *   and matches but can't write; the agent's key and no key can't write; a
 *   Delegate is refused (NEEDS_PERSON); a cashier gets nothing new: the
 *   matches view answers as the fixed assets view does (refused).
 * - A file whose FixedAssetMatch table is gone (as one from before task
 *   fa2) opens: the table is made again, the register reads as before, and
 *   a match can be recorded.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { pinClock } from 'tests/pinClock';

pinClock('2026-12-16T10:00:00-08:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-fa-match-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'fa-match-approver-key-QRSTUVWXYZqrstuvwxyz0123';
const AGENT = 'fa-match-agent-token-QRSTUVWXYZqrstuvwxyz012345';
const MATCH = '/api/approvals/fixed-asset-match';
const VIEW = '/api/view/fixed-asset-matches?asOf=2026-04-30';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
const signIn = { approver: '', viewer: '', cashier: '' };
const APPROVER = 'Rae Reviewer';
const COMPANY = {
  companyName: 'Route Matches Co',
  country: 'United States',
  fiscalYearStart: '2026-01-01',
};
let running: RunningServer | undefined;
let seq = 0;
let april = '';

type Reply = { status: number; json: Any };
async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
): Promise<Reply> {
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
      idempotencyKey: `fa-match-route-${++seq}`,
      agentId: 'agent',
      reason: 'fixed asset match route test',
      ...input,
    })
  ).result as Any;
const reader = async (name: string, input: Any) =>
  (await ok('POST', `/api/agent-tools/${name}`, AGENT, input)).result as Any;
const owner = {
  approverId: 'Olu Owner',
  approverKind: 'human',
  reason: 'test',
};
async function post(draft: string) {
  const { batch } = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: draft }],
  });
  await ok('POST', `/api/approvals/${batch.id}/decide`, OWNER_KEY, {
    ...owner,
    decision: 'approve',
  });
  await tool('submit_batch', { batchId: batch.id });
}
const entry = async () =>
  (await ok('GET', VIEW, OWNER_KEY)).fixedAssetMatches.accounts[0].entries.find(
    (e: Any) => e.entry === april
  );
const matchBody = async (more: Any = {}) => {
  const e = await entry();
  return {
    answer: 'matched',
    entry: april,
    account: 'Accumulated Depreciation',
    fingerprint: e.content.fingerprint,
    entryAmount: e.remaining,
    allocations: [{ asset: 'EQ-1', amount: '1000.00' }],
    note: 'depreciation schedule 2026, row 4',
    approverId: 'Olu Owner',
    approverKind: 'human',
    ...more,
  };
};
const rows = async () =>
  (await ok('GET', VIEW, OWNER_KEY)).fixedAssetMatches.accounts[0].history;

test('setup: a US company, one asset, April booked by hand naming no asset, the sign-ins', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: COMPANY,
  });
  await tool('create_fixed_asset', {
    code: 'EQ-1',
    name: 'Survey drone',
    inServiceDate: '2026-03-01',
    cost: '12000.00',
    usefulLifeMonths: 12,
    assetAccount: 'Office Equipments',
    accumulatedDepreciationAccount: 'Accumulated Depreciation',
    depreciationExpenseAccount: 'Depreciation',
  });
  const d = await tool('create_draft_journal_entry', {
    date: '2026-04-30',
    userRemark: 'April depreciation (spreadsheet)',
    lines: [
      { account: 'Depreciation', debit: '1000.00' },
      { account: 'Accumulated Depreciation', credit: '1000.00' },
    ],
  });
  await post(d.name);
  april = d.name;
  for (const [kind, fullName] of [
    ['approver', APPROVER],
    ['viewer', 'Vic Viewer'],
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
      fullName: 'Cas Cashier',
    })
  ).token;
  const e = await entry();
  t.deepEqual(
    [e.fit, e.proposal],
    ['exact', [{ asset: 'EQ-1', amount: '1000.00' }]],
    'listed, proposed'
  );
});

test('reads: owner, named approver and viewer read the matches view; a cashier gets what it gets for fixed assets', async (t) => {
  for (const [who, token] of [
    ['owner', OWNER_KEY],
    ['named approver', signIn.approver],
    ['viewer', signIn.viewer],
  ] as const) {
    const r = await call('GET', VIEW, token);
    t.equal(r.status, 200, `${who} reads it`);
  }
  const assets = await call(
    'GET',
    '/api/view/fixed-assets?asOf=2026-04-30',
    signIn.cashier
  );
  const matches = await call('GET', VIEW, signIn.cashier);
  t.deepEqual(
    [matches.status, matches.json.code],
    [assets.status, assets.json.code],
    `a cashier: the same as the fixed assets view (${assets.status} ${assets.json.code})`
  );
  t.notEqual(matches.status, 200, 'not readable by a cashier');
});

test('writes: a viewer, a cashier, the agent key and no key can’t; a Delegate is refused; nothing saved', async (t) => {
  for (const [who, token, status] of [
    ['viewer', signIn.viewer, 403],
    ['cashier', signIn.cashier, 403],
    ['agent key', AGENT, 403],
    ['no key', null, 401],
  ] as const) {
    const r = await call('POST', MATCH, token, await matchBody());
    t.equal(r.status, status, `${who}: ${status} (${r.json.code})`);
  }
  const d = await call(
    'POST',
    MATCH,
    OWNER_KEY,
    await matchBody({ approverId: 'Helper Delegate', approverKind: 'delegate' })
  );
  t.deepEqual(
    [d.status, d.json.details?.reason],
    [422, 'NEEDS_PERSON'],
    `a Delegate on the owner key: NEEDS_PERSON (${d.status})`
  );
  const named = await call(
    'POST',
    MATCH,
    signIn.approver,
    await matchBody({ approverId: undefined, approverKind: 'delegate' })
  );
  t.deepEqual(
    [named.status, named.json.details?.field],
    [400, 'approverKind'],
    'a named approver’s sign-in is never a Delegate'
  );
  const decide = await call(
    'POST',
    `${MATCH}/decide`,
    OWNER_KEY,
    await matchBody()
  );
  t.deepEqual(
    [decide.status, decide.json.code],
    [404, 'NOT_FOUND'],
    'no route below it'
  );
  const num = await call(
    'POST',
    MATCH,
    OWNER_KEY,
    await matchBody({ allocations: [{ asset: 'EQ-1', amount: 1000 }] })
  );
  t.deepEqual(
    [num.status, num.json.code],
    [400, 'VALIDATION_ERROR'],
    'a JSON number amount is refused'
  );
  const ack = await call(
    'POST',
    MATCH,
    OWNER_KEY,
    await matchBody({ acknowledge: ['ANYTHING'] })
  );
  t.deepEqual(
    [ack.status, ack.json.code],
    [400, 'VALIDATION_ERROR'],
    'an unknown acknowledgement is refused'
  );
  t.deepEqual(await rows(), [], 'nothing saved');
});

test('the named approver matches in their own name; the owner takes it back', async (t) => {
  const other = await call('POST', MATCH, signIn.approver, await matchBody());
  t.deepEqual(
    [other.status, other.json.code],
    [400, 'VALIDATION_ERROR'],
    'not in somebody else’s name'
  );
  const named = await call(
    'POST',
    MATCH,
    signIn.approver,
    await matchBody({ approverId: undefined })
  );
  t.equal(
    named.status,
    200,
    `matched (${JSON.stringify(named.json.code ?? '')})`
  );
  t.deepEqual(
    [
      named.json.match.decidedBy,
      named.json.match.approverKind,
      named.json.match.credential.startsWith('APC'),
    ],
    [APPROVER, 'human', true],
    'in their name, their credential recorded'
  );
  const reg = await reader('get_fixed_asset_register', { asOf: '2026-04-30' });
  t.deepEqual(
    [
      reg.ledger.accumulatedDepreciationAccounts[0].state,
      reg.assets[0].accumulatedBy.matched,
    ],
    ['reconciled', '1000.00'],
    'the accumulated depreciation account is reconciled: 1,000 owner-matched'
  );
  const back = await call('POST', MATCH, OWNER_KEY, {
    answer: 'unmatched',
    entry: april,
    account: 'Accumulated Depreciation',
    match: named.json.match.id,
    note: 'matched the wrong drone, taking back',
    approverId: 'Olu Owner',
    approverKind: 'human',
  });
  t.equal(back.status, 200, 'the owner took it back');
  t.deepEqual(
    (await rows()).map((r: Any) => [r.action, r.decidedBy]),
    [
      ['matched', APPROVER],
      ['unmatched', 'Olu Owner'],
    ],
    'both decisions kept'
  );
  const reg2 = await reader('get_fixed_asset_register', { asOf: '2026-04-30' });
  t.equal(
    reg2.ledger.accumulatedDepreciationAccounts[0].state,
    'unreconciled',
    'unreconciled again'
  );
});

test('a file from before the match table opens; the register reads as before; a match can be recorded', async (t) => {
  const before = await reader('get_fixed_asset_register', {
    asOf: '2026-04-30',
  });
  await running!.close();
  running = undefined;
  const db = new Database(dbPath);
  db.prepare('DROP TABLE "FixedAssetMatch"').run();
  const gone = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='FixedAssetMatch'"
    )
    .all();
  db.close();
  t.deepEqual(gone, [], 'the table is gone, as in an older file');
  // The file is there: it opens; newCompany is only for a missing one.
  running = await startServer({ port: 0, dbPath, newCompany: COMPANY });
  const after = await reader('get_fixed_asset_register', {
    asOf: '2026-04-30',
  });
  const pick = (r: Any) => ({
    ties: r.ledger.ties,
    accounts: r.ledger.accumulatedDepreciationAccounts.map((a: Any) => [
      a.account,
      a.ledger,
      a.register,
      a.state,
      a.difference,
      a.unlinked,
      a.words,
    ]),
    assets: r.assets.map((a: Any) => [
      a.asset,
      a.accumulatedDepreciation,
      a.netBookValue,
      a.state,
    ]),
  });
  t.deepEqual(
    pick(after),
    pick(before),
    'the register’s existing fields read the same'
  );
  t.deepEqual(
    after.ledger.accumulatedDepreciationAccounts[0].lapsed,
    [],
    'no matches: none lapsed'
  );
  const r = await call('POST', MATCH, OWNER_KEY, await matchBody());
  t.equal(
    r.status,
    200,
    `the table is there again: matched (${r.json.code ?? ''})`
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
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass('environment restored');
});
