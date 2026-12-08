/**
 * #87 3c (lead r170): a replaced approver key, recorded in the company's
 * log at the start that first runs with it.
 *
 * - Each open company (main and a further one) keeps the id of the key it
 *   last ran with (`ApproverKey.keyId`, a hash); the same key again
 *   records nothing.
 * - A new key: one ApproverAction `approver_key_replaced`, by `system`
 *   (`pacioli`), detail { from, to } = the two ids, nothing else.
 * - A file with no stored id (from before this) takes the newest decision's
 *   key id as the last one: a key replaced since that decision is recorded.
 *   A stored id wins over the newest decision (verifier r125 note 1).
 * - No key material anywhere: not in the record, the actions answer, the
 *   console, or any file of the data folder but the token files themselves
 *   (whole tokens and 12-character pieces of them are searched for).
 *
 * Synthetic companies; tokens made up for the test.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { keyIdFor } from 'agent-tools/approvals';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-keylog-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const KEY_A = 'keylog-main-approver-first-QRSTUVWXYZqrstuvwxyz';
const KEY_B = 'keylog-main-approver-second-QRSTUVWXYZqrstuvwx';
const AGENT = 'keylog-main-agent-token-QRSTUVWXYZqrstuvwxyz01';
const KEY_C = 'keylog-further-approver-new-QRSTUVWXYZqrstuvwx';
const KEY_D = 'keylog-main-approver-third-QRSTUVWXYZqrstuvwxy';
const KEY_E = 'keylog-main-approver-fourth-QRSTUVWXYZqrstuvwx';
const FURTHER = 'kl-b';
const furtherDir = path.join(dir, 'companies', FURTHER);
const furtherDb = path.join(furtherDir, 'pacioli.books.db');
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
let running: RunningServer | undefined;
let furtherFirst = '';
let furtherAgent = '';
const printed: string[] = [];

/** Starts again, the console kept (for the key search). */
async function restart(approver: string): Promise<void> {
  if (running) {
    await running.close();
    running = undefined;
  }
  process.env.PACIOLI_APPROVER_TOKEN = approver;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  const log = console.log;
  const error = console.error;
  const keep =
    (to: (...a: unknown[]) => void) =>
    (...a: unknown[]) => {
      printed.push(a.map(String).join(' '));
      to(...a);
    };
  console.log = keep(log);
  console.error = keep(error);
  try {
    running = await startServer({
      port: 0,
      dbPath,
      newCompany: { companyName: 'Key Log Sample Co', country: 'Vietnam' },
    });
  } finally {
    console.log = log;
    console.error = error;
  }
}

async function call(
  method: string,
  p: string,
  token: string,
  body?: unknown
): Promise<{ status: number; json: Any; text: string }> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, text };
}

const answers: string[] = [];
/** The key-replaced actions a company's owner reads (the answer kept). */
async function keyActions(token: string) {
  const r = await call('GET', '/api/approvals/actions', token);
  answers.push(r.text);
  return (r.json.actions as Any[]).filter(
    (a) => a.action === 'approver_key_replaced'
  );
}

/** The stored id, read from the file (the server closed or not). */
function storedId(file: string): string | null {
  const db = new BetterSQLite3(file, { readonly: true });
  try {
    const row = db
      .prepare(
        "SELECT value FROM SingleValue WHERE parent = 'ApproverKey' AND fieldname = 'keyId'"
      )
      .get() as { value: string } | undefined;
    return row?.value ?? null;
  } finally {
    db.close();
  }
}

let seq = 0;
async function tool(name: string, input: Record<string, unknown>) {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `keylog-${++seq}`,
    agentId: 'keylog-agent',
    reason: '#87 3c key log test',
    ...input,
  });
  if (!r.json.success) throw new Error(`${name}: ${r.text.slice(0, 300)}`);
  return r.json.result as Any;
}

test('a new company: the key id stored, nothing recorded; a decision under it', async (t) => {
  await restart(KEY_A);
  t.equal(storedId(dbPath), keyIdFor(KEY_A), "main: KEY_A's id stored");
  t.deepEqual(await keyActions(KEY_A), [], 'nothing recorded');
  const jv = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: 'key log sample',
    lines: [
      { account: '6422', debit: '100' },
      { account: '4111', credit: '100' },
    ],
  });
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: jv.name,
  });
  const d = await call(
    'POST',
    `/api/approvals/${req.approval.id}/decide`,
    KEY_A,
    {
      decision: 'approve',
      approverId: 'owner-1',
      approverKind: 'human',
      reason: 'Checked.',
    }
  );
  t.equal(d.status, 200, 'decided with KEY_A');
  const made = await call('POST', '/api/companies', KEY_A, {
    id: FURTHER,
    companyName: 'Key Log Further Co',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'a further company made');
  furtherFirst = made.json.approverToken;
  furtherAgent = made.json.agentToken;
  t.equal(
    storedId(furtherDb),
    keyIdFor(furtherFirst),
    "milestone v0.4.4 note 2: the further company's id stored when it is made, not at the next start"
  );
});

test('the same keys again: both keep their ids; nothing recorded anywhere', async (t) => {
  await restart(KEY_A);
  t.deepEqual(
    [storedId(dbPath), storedId(furtherDb)],
    [keyIdFor(KEY_A), keyIdFor(furtherFirst)],
    "main keeps KEY_A's id; the further company its own"
  );
  t.deepEqual(
    [(await keyActions(KEY_A)).length, (await keyActions(furtherFirst)).length],
    [0, 0],
    'nothing recorded'
  );
});

test('replaced keys: one action each, by Pacioli, with the two ids only; main from its newest decision when nothing was stored', async (t) => {
  await running!.close();
  running = undefined;
  // main as a file from before this: no stored id, a decision under KEY_A.
  const db = new BetterSQLite3(dbPath);
  db.prepare("DELETE FROM SingleValue WHERE parent = 'ApproverKey'").run();
  db.close();
  t.equal(storedId(dbPath), null, 'main: no stored id');
  fs.writeFileSync(path.join(furtherDir, 'approver.token'), `${KEY_C}\n`, {
    mode: 0o600,
  });
  await restart(KEY_B);
  const main = await keyActions(KEY_B);
  t.deepEqual(
    main.map((a) => [a.approverKind, a.approverId, a.detail]),
    [['system', 'pacioli', { from: keyIdFor(KEY_A), to: keyIdFor(KEY_B) }]],
    "main: one, from KEY_A's id (the decision's) to KEY_B's"
  );
  t.ok(
    /different approver key/.test(main[0]?.reason ?? ''),
    'its reason says what happened'
  );
  const further = await keyActions(KEY_C);
  t.deepEqual(
    further.map((a) => [a.approverKind, a.approverId, a.detail]),
    [
      [
        'system',
        'pacioli',
        { from: keyIdFor(furtherFirst), to: keyIdFor(KEY_C) },
      ],
    ],
    'the further company: one, in its own log'
  );
  t.deepEqual(
    [storedId(dbPath), storedId(furtherDb)],
    [keyIdFor(KEY_B), keyIdFor(KEY_C)],
    'the stored ids moved on'
  );
  t.ok(
    printed.some((l) =>
      /main: the approver key was replaced since the last start; recorded as APA-\d+/.test(
        l
      )
    ),
    'the console says so, by the action id'
  );
});

test('started again with the same keys: still one each', async (t) => {
  await restart(KEY_B);
  t.deepEqual(
    [(await keyActions(KEY_B)).length, (await keyActions(KEY_C)).length],
    [1, 1],
    'no second record'
  );
});

test('verifier r125 note 1: from the newest of several decisions when nothing was stored (W1); from the stored id, not the newest decision, when replaced twice with no decision between (W5)', async (t) => {
  // main: a second decision, now under KEY_B (the first was under KEY_A).
  const jv = await tool('create_draft_journal_entry', {
    date: '2026-06-16',
    userRemark: 'key log sample, second',
    lines: [
      { account: '6422', debit: '200' },
      { account: '4111', credit: '200' },
    ],
  });
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: jv.name,
  });
  const d = await call(
    'POST',
    `/api/approvals/${req.approval.id}/decide`,
    KEY_B,
    {
      decision: 'approve',
      approverId: 'owner-1',
      approverKind: 'human',
      reason: 'Checked again.',
    }
  );
  t.equal(d.status, 200, 'decided with KEY_B');
  await running!.close();
  running = undefined;
  const db = new BetterSQLite3(dbPath);
  db.prepare("DELETE FROM SingleValue WHERE parent = 'ApproverKey'").run();
  db.close();
  t.equal(storedId(dbPath), null, 'main: no stored id again');
  await restart(KEY_D);
  const detail = async (token: string) =>
    (await keyActions(token)).map((a) => a.detail);
  t.deepEqual(
    (await detail(KEY_D))[0],
    { from: keyIdFor(KEY_B), to: keyIdFor(KEY_D) },
    "W1: from KEY_B's id, the newest decision's, not KEY_A's (the oldest)"
  );
  // No decision under KEY_D; the newest decision is still KEY_B's.
  await restart(KEY_E);
  const all = await detail(KEY_E);
  t.deepEqual(
    [all.length, all[0]],
    [3, { from: keyIdFor(KEY_D), to: keyIdFor(KEY_E) }],
    "W5: a third record, from the stored KEY_D id, not the newest decision's (KEY_B)"
  );
  t.equal(storedId(dbPath), keyIdFor(KEY_E), "KEY_E's id stored");
});

test("milestone v0.4.4 note 2: with no stored id, a decision copied from another open company's file is passed over (the newest trusted one counts)", async (t) => {
  // main: a decision under KEY_E, today's key.
  const jv = await tool('create_draft_journal_entry', {
    date: '2026-06-17',
    userRemark: 'key log sample, third',
    lines: [
      { account: '6422', debit: '300' },
      { account: '4111', credit: '300' },
    ],
  });
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: jv.name,
  });
  const d = await call(
    'POST',
    `/api/approvals/${req.approval.id}/decide`,
    KEY_E,
    {
      decision: 'approve',
      approverId: 'owner-1',
      approverKind: 'human',
      reason: 'Checked, third.',
    }
  );
  t.equal(d.status, 200, 'decided with KEY_E');
  // The further company: a decision under its own key (KEY_C).
  const further = async (name: string, input: Record<string, unknown>) => {
    const r = await call('POST', `/api/agent-tools/${name}`, furtherAgent, {
      idempotencyKey: `kl2-note2-${++seq}`,
      agentId: 'keylog-agent',
      reason: 'milestone note 2 test',
      ...input,
    });
    if (!r.json.success) throw new Error(`${name}: ${r.text.slice(0, 300)}`);
    return r.json.result as Any;
  };
  const fjv = await further('create_draft_journal_entry', {
    date: '2026-06-17',
    userRemark: 'further sample',
    lines: [
      { account: '6422', debit: '50' },
      { account: '4111', credit: '50' },
    ],
  });
  const freq = await further('request_approval', {
    schemaName: 'JournalEntry',
    name: fjv.name,
  });
  const fd = await call(
    'POST',
    `/api/approvals/${freq.approval.id}/decide`,
    KEY_C,
    {
      decision: 'approve',
      approverId: 'owner-2',
      approverKind: 'human',
      reason: 'Checked there.',
    }
  );
  t.equal(fd.status, 200, 'decided in the further company with its key');
  await running!.close();
  running = undefined;
  // Its row copied into main's file, decided after main's newest; main's
  // stored id removed (a file from before the key log).
  const src = new BetterSQLite3(furtherDb, { readonly: true });
  const row = src
    .prepare('SELECT * FROM AgentApproval WHERE name = ?')
    .get(freq.approval.id) as Record<string, unknown>;
  src.close();
  t.equal(
    row.keyId,
    keyIdFor(KEY_C),
    "the copied row names the further company's key"
  );
  const db = new BetterSQLite3(dbPath);
  const copy = {
    ...row,
    name: 'APR-9001',
    requestKey: `copied-${String(row.requestKey)}`,
    decidedAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const cols = Object.keys(copy);
  db.prepare(
    `INSERT INTO AgentApproval (${cols
      .map((c) => `"${c}"`)
      .join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
  ).run(...cols.map((c) => copy[c as keyof typeof copy] as never));
  db.prepare("DELETE FROM SingleValue WHERE parent = 'ApproverKey'").run();
  db.close();
  t.equal(storedId(dbPath), null, 'main: no stored id');
  await restart(KEY_E);
  const all = (await keyActions(KEY_E)).map((a) => a.detail);
  t.deepEqual(
    all.length,
    3,
    "nothing recorded: the copied row (the further company's id) is passed over; main's newest own decision is KEY_E's"
  );
  t.notOk(
    all.some((x) => x.from === keyIdFor(KEY_C)),
    "no record names the further company's id as main's last"
  );
  t.equal(storedId(dbPath), keyIdFor(KEY_E), "KEY_E's id stored");
});

test("verifier r127 R1: with no stored id, a batch decision copied from another open company's file is passed over too", async (t) => {
  await restart(KEY_E);
  const further = async (name: string, input: Record<string, unknown>) => {
    const r = await call('POST', `/api/agent-tools/${name}`, furtherAgent, {
      idempotencyKey: `kl2-r1-${++seq}`,
      agentId: 'keylog-agent',
      reason: 'verifier r127 R1 test',
      ...input,
    });
    if (!r.json.success) throw new Error(`${name}: ${r.text.slice(0, 300)}`);
    return r.json.result as Any;
  };
  const fjv = await further('create_draft_journal_entry', {
    date: '2026-06-18',
    userRemark: 'further batch sample',
    lines: [
      { account: '6422', debit: '60' },
      { account: '4111', credit: '60' },
    ],
  });
  const fb = await further('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: fjv.name }],
  });
  const batchId = fb.batch.id as string;
  const fd = await call('POST', `/api/approvals/${batchId}/decide`, KEY_C, {
    decision: 'approve',
    approverId: 'owner-2',
    approverKind: 'human',
    reason: 'Checked there, as a batch.',
  });
  t.equal(
    fd.status,
    200,
    'a batch decided in the further company with its key'
  );
  await running!.close();
  running = undefined;
  const src = new BetterSQLite3(furtherDb, { readonly: true });
  const row = src
    .prepare('SELECT * FROM AgentApprovalBatch WHERE name = ?')
    .get(batchId) as Record<string, unknown>;
  src.close();
  t.equal(
    row.keyId,
    keyIdFor(KEY_C),
    "the copied batch names the further company's key"
  );
  const db = new BetterSQLite3(dbPath);
  const copy = {
    ...row,
    name: 'APB-9001',
    requestKey: `copied-${String(row.requestKey)}`,
    decidedAt: new Date(Date.now() + 120_000).toISOString(),
  };
  const cols = Object.keys(copy);
  db.prepare(
    `INSERT INTO AgentApprovalBatch (${cols
      .map((c) => `"${c}"`)
      .join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
  ).run(...cols.map((c) => copy[c as keyof typeof copy] as never));
  db.prepare("DELETE FROM SingleValue WHERE parent = 'ApproverKey'").run();
  db.close();
  t.equal(storedId(dbPath), null, 'main: no stored id');
  await restart(KEY_E);
  const all = (await keyActions(KEY_E)).map((a) => a.detail);
  t.equal(
    all.length,
    3,
    "nothing recorded: the copied batch (the further company's id) is passed over; main's newest own decision is KEY_E's"
  );
  t.notOk(
    all.some((x) => x.from === keyIdFor(KEY_C)),
    "no record names the further company's id as main's last"
  );
  t.equal(storedId(dbPath), keyIdFor(KEY_E), "KEY_E's id stored");
});

test('no key material: not in the answers, the console, or any file but the token files', async (t) => {
  await running!.close();
  running = undefined;
  const keys = [
    KEY_A,
    KEY_B,
    KEY_C,
    KEY_D,
    KEY_E,
    furtherFirst,
    AGENT,
    furtherAgent,
  ];
  const pieces = keys.flatMap((k) => {
    const out = [k];
    for (let i = 0; i + 12 <= k.length; i += 6) out.push(k.slice(i, i + 12));
    return out;
  });
  const hit = (text: string) => pieces.filter((p) => text.includes(p));
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (!/\.token$/.test(e.name)) files.push(p);
    }
  };
  walk(dir);
  t.ok(
    files.some((f) => f.endsWith('pacioli.books.db')),
    'the files read include the company files'
  );
  t.ok(
    hit(fs.readFileSync(path.join(furtherDir, 'approver.token'), 'latin1'))
      .length,
    "the search finds a key where one is (the further company's approver.token)"
  );
  t.deepEqual(
    files.filter((f) => hit(fs.readFileSync(f, 'latin1')).length),
    [],
    'no file holds a token or a piece of one'
  );
  t.deepEqual(answers.flatMap(hit), [], 'no actions answer does');
  t.deepEqual(printed.flatMap(hit), [], 'nothing printed does');
  t.end();
});

test('close', (t) => {
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  t.end();
});
