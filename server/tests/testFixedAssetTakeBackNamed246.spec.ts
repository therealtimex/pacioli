/**
 * Task fa6 (#246): a Take back names the match it means, over HTTP on a
 * running server.
 *
 * Match A, taken back by somebody else and matched again as B while the
 * owner's page still shows A: the owner's Take back of A changes nothing and
 * says what stands now; B is taken back only when it is named. Two requests
 * at once: one goes through.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { pinClock } from 'tests/pinClock';

pinClock('2026-12-16T10:00:00-08:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-fa-named-'));
const OWNER_KEY = 'fa-named-approver-key-QRSTUVWXYZqrstuvwxyz0123';
const AGENT = 'fa-named-agent-token-QRSTUVWXYZqrstuvwxyz012345';
const MATCH = '/api/approvals/fixed-asset-match';
const VIEW = '/api/view/fixed-asset-matches?asOf=2026-04-30';
const ACC = 'Accumulated Depreciation';
const saved = {
  PACIOLI_APPROVER_TOKEN: process.env.PACIOLI_APPROVER_TOKEN,
  PACIOLI_AGENT_TOOL_TOKEN: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  PACIOLI_SETUP_CLAIM_FILE: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
const owner = {
  approverId: 'Olu Owner',
  approverKind: 'human',
  reason: 'test',
};
let running: RunningServer | undefined;
let seq = 0;
let april = '';
let named = '';
let named2 = '';

type Reply = { status: number; json: Any };
async function call(
  method: string,
  p: string,
  token: string,
  body?: unknown
): Promise<Reply> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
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
      idempotencyKey: `fa-named-${++seq}`,
      agentId: 'agent',
      reason: 'named take back route test',
      ...input,
    })
  ).result as Any;
/** What a page opened now shows for the account. */
const page = async () =>
  (await ok('GET', VIEW, OWNER_KEY)).fixedAssetMatches.accounts[0] as Any;
const actions = async () => (await page()).history.map((h: Any) => h.action);
const matchTo = async (asset: string, token: string) => {
  const e = (await page()).entries.find((x: Any) => x.entry === april);
  return ok('POST', MATCH, token, {
    answer: 'matched',
    entry: april,
    account: ACC,
    fingerprint: e.content.fingerprint,
    entryAmount: e.remaining,
    allocations: [{ asset, amount: '1000.00' }],
    note: 'depreciation schedule 2026, row 4',
    approverId: token === OWNER_KEY ? 'Olu Owner' : undefined,
    approverKind: 'human',
  });
};
/** A Take back, naming `match` (left out: a page from before the update). */
const back = (match: string | undefined, token = OWNER_KEY) =>
  call('POST', MATCH, token, {
    answer: 'unmatched',
    entry: april,
    account: ACC,
    ...(match === undefined ? {} : { match }),
    note: 'matched the wrong machine, taking back',
    approverId: token === OWNER_KEY ? 'Olu Owner' : undefined,
    approverKind: 'human',
  });

test('setup: two equal machines, April booked by hand, a named approver', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: {
      companyName: 'Named Matches Co',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    },
  });
  for (const code of ['EQ-1', 'EQ-2'])
    await tool('create_fixed_asset', {
      code,
      name: `Survey drone ${code}`,
      inServiceDate: '2026-03-01',
      cost: '12000.00',
      usefulLifeMonths: 12,
      assetAccount: 'Office Equipments',
      accumulatedDepreciationAccount: ACC,
      depreciationExpenseAccount: 'Depreciation',
    });
  const d = await tool('create_draft_journal_entry', {
    date: '2026-04-30',
    userRemark: 'April depreciation (spreadsheet)',
    lines: [
      { account: 'Depreciation', debit: '1000.00' },
      { account: ACC, credit: '1000.00' },
    ],
  });
  const { batch } = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: d.name }],
  });
  await ok('POST', `/api/approvals/${batch.id}/decide`, OWNER_KEY, {
    ...owner,
    decision: 'approve',
  });
  await tool('submit_batch', { batchId: batch.id });
  april = d.name;
  named = (
    await ok('POST', '/api/approvals/credentials', OWNER_KEY, {
      ...owner,
      kind: 'approver',
      fullName: 'Rae Reviewer',
    })
  ).token;
  named2 = (
    await ok('POST', '/api/approvals/credentials', OWNER_KEY, {
      ...owner,
      kind: 'approver',
      fullName: 'Kim Keeper',
    })
  ).token;
  t.equal((await page()).entries.length, 1, 'April is listed');
});

test('A, then B while the page was open: Take back of A is refused, B stands, nothing is written; B named goes through', async (t) => {
  await matchTo('EQ-1', named);
  const seen = (await page()).matched[0];
  t.equal((await back(seen.id, named)).status, 200, 'Rae takes A back');
  const b = (await matchTo('EQ-2', named)).match;
  const before = await actions();
  const r = await back(seen.id);
  t.deepEqual(
    [r.status, r.json.code, r.json.details?.reason],
    [409, 'CONFLICT', 'MATCH_CHANGED'],
    'refused with its own code'
  );
  const { decidedAt, ...standing } = r.json.details.standing;
  t.deepEqual(
    [r.json.details.field, standing, typeof decidedAt],
    [
      'match',
      {
        id: b.id,
        allocations: [{ asset: 'EQ-2', amount: '1000.00' }],
        decidedBy: 'Rae Reviewer',
        lapsed: false,
      },
      'string',
    ],
    'with what stands now: the match, its asset, who and when'
  );
  t.deepEqual(await actions(), before, 'nothing written');
  t.deepEqual(
    (await page()).matched.map((m: Any) => m.id),
    [b.id],
    'B still stands'
  );
  t.equal((await back(b.id)).status, 200, 'B, named, is taken back');
  t.deepEqual((await page()).matched, [], 'nothing stands');
});

test('Rae takes A back and matches B, Kim takes B back: the answer about A names Rae', async (t) => {
  await matchTo('EQ-1', named);
  const a = (await page()).matched[0].id;
  t.equal((await back(a, named)).status, 200, 'Rae takes A back');
  const b = (await matchTo('EQ-2', named)).match.id;
  t.equal((await back(b, named2)).status, 200, 'Kim takes B back');
  const n = (await actions()).length;
  const about = async (id: string) => {
    const r = await back(id);
    return [r.status, r.json.details?.reason, r.json.details?.takenBackBy];
  };
  t.deepEqual(
    await about(a),
    [422, 'NOTHING_TO_UNDO', 'Rae Reviewer'],
    'A: taken back by Rae'
  );
  t.deepEqual(
    await about(b),
    [422, 'NOTHING_TO_UNDO', 'Kim Keeper'],
    'B: taken back by Kim'
  );
  t.deepEqual(
    await about('no-such-match'),
    [422, 'NOTHING_TO_UNDO', undefined],
    'an unknown id: nobody is named'
  );
  t.equal((await actions()).length, n, 'nothing written');
});

test('two Take backs of the same match at once: one goes through', async (t) => {
  await matchTo('EQ-1', named);
  const { id } = (await page()).matched[0];
  const n = (await actions()).length;
  const two = await Promise.all([back(id), back(id, named)]);
  t.deepEqual(
    two.map((r) => [r.status, r.json.details?.reason ?? null]).sort(),
    [
      [200, null],
      [422, 'NOTHING_TO_UNDO'],
    ],
    'one 200, one refused'
  );
  t.equal((await actions()).length, n + 1, 'one row more');
});

test('no match named (a page from before the update): refused, nothing written', async (t) => {
  await matchTo('EQ-1', named);
  const before = await actions();
  const r = await back(undefined);
  t.deepEqual(
    [r.status, r.json.details?.reason],
    [400, 'MATCH_REQUIRED'],
    'refused'
  );
  t.deepEqual(await actions(), before, 'nothing written');
});

test('teardown', async (t) => {
  if (running) await running.close();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass('environment restored');
});
