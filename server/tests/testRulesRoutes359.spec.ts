/**
 * Issue 359, part 5: the owner's approval rules over HTTP
 * (server/routes/approvalRules.ts).
 *
 * 1. Only the owner, as a Human: a named approver, a viewer, the agent's key,
 *    a Delegate and nobody at all are refused on each route.
 * 2. A preview does what saving does and keeps nothing: neither the file's
 *    rows, nor the version of Pacioli it needs, nor the copy beside it.
 * 3. What was shown is what is saved: `from`, `seen` and `shown`.
 *
 * A synthetic company in the run's temp folder only (shared rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import type {
  RulesPageView,
  RulesPreview,
} from '../../agent-tools/ruleViewTypes';
import { RULES_FILE } from '../rulesMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-rules-routes-0123456789';
const AGENT = 'main-agent-token-for-rules-routes-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-rules-routes-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const copyFile = path.join(dir, RULES_FILE);
const RULES = '/api/approvals/rules';
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};

let running: RunningServer | null = null;
async function start() {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Rules Co', country: 'Vietnam' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
async function call(
  method: string,
  p: string,
  body?: unknown,
  token: string | null = OWNER
) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const codeOf = (r: { json: Any }): string =>
  r.json?.error?.code ?? r.json?.code;
const reasonOf = (r: { json: Any }): string =>
  (r.json?.error?.details ?? r.json?.details)?.reason;
const page = async () => (await call('GET', RULES)).json.rules as RulesPageView;
const refOf = ({ version, hash }: { version: number; hash: string }) => ({
  version,
  hash,
});

/** Every row of the company file, and the copy beside it. */
function everything() {
  const db = new BetterSqlite3(dbPath, { readonly: true });
  try {
    const tables = db
      .prepare("select name from sqlite_master where type = 'table'")
      .all() as { name: string }[];
    return JSON.stringify([
      ...tables.map(({ name }) => [
        name,
        db.prepare(`select * from "${name}" order by 1`).all(),
      ]),
      fs.existsSync(copyFile) ? fs.readFileSync(copyFile, 'utf8') : null,
    ]);
  } finally {
    db.close();
  }
}

const people: Record<string, { id: string; token: string }> = {};
const bill = (approvers: string[], above: string | null, more: Any = {}) => ({
  approvers,
  above,
  kinds: [{ schemaName: 'PurchaseInvoice', action: 'submit' }],
  together: 0,
  ...more,
});

test('rules routes: a company and its people', async (t) => {
  await start();
  for (const [name, kind] of [
    ['Example Treasurer', 'approver'],
    ['Example Bookkeeper', 'approver'],
    ['Example Viewer', 'viewer'],
  ]) {
    const made = await call('POST', '/api/approvals/credentials', {
      kind,
      fullName: name,
      ...act,
    });
    t.equal(made.status, 201, name);
    people[name] = { id: made.json.credential.id, token: made.json.token };
  }
  const p = await page();
  t.deepEqual(
    [p.state, p.inForce, p.toConfirm, p.history, p.withoutRules.decisions],
    ['none', null, null, [], []],
    'no rules yet'
  );
  t.deepEqual(
    p.mayBeNamed.map((x) => [x.name, x.not]).sort(),
    [
      ['Example Bookkeeper', null],
      ['Example Treasurer', null],
    ],
    'the viewer isn’t among them'
  );
  t.equal(p.currency, 'VND');
});

test('rules routes: the owner’s alone', async (t) => {
  const rules = [bill(['owner'], '1000')];
  const before = everything();
  const routes: [string, string, unknown?][] = [
    ['GET', RULES],
    ['POST', `${RULES}/preview`, { rules, from: null }],
    ['POST', RULES, { rules, from: null, ...act }],
    ['POST', `${RULES}/confirm`, { choice: { rules }, seen: '', ...act }],
    [
      'POST',
      `${RULES}/confirm-here`,
      { shown: { version: 1, hash: 'x' }, ...act },
    ],
  ];
  for (const [method, p, body] of routes) {
    for (const [who, token, status, code] of [
      [
        'a named approver',
        people['Example Treasurer'].token,
        403,
        'OWNER_ONLY',
      ],
      ['a viewer', people['Example Viewer'].token, 403, 'VIEWER_NOT_ALLOWED'],
      ['the agent', AGENT, 403, undefined],
      ['nobody', null, 401, undefined],
    ] as const) {
      const r = await call(method, p, body, token);
      t.equal(r.status, status, `${method} ${p}: ${who}`);
      if (code) t.equal(codeOf(r), code);
      t.notOk(r.json.rules ?? r.json.preview, 'and is shown nothing');
    }
    if (body && 'reason' in (body as object)) {
      const delegate = { ...(body as object), approverKind: 'delegate' };
      const r = await call(method, p, delegate);
      t.deepEqual(
        [r.status, codeOf(r)],
        [403, 'FORBIDDEN'],
        `${p}: a Delegate`
      );
    }
  }
  t.equal(everything(), before, 'nothing was written');
});

test('rules routes: what can’t be read is refused by its field', async (t) => {
  const rules = [bill(['owner'], '1000')];
  const before = everything();
  for (const [p, body, field] of [
    [RULES, { rules, ...act }, 'from'],
    [RULES, { rules, from: { version: '1', hash: 'x' }, ...act }, 'from'],
    [RULES, { rules, from: null, extra: 1, ...act }, 'extra'],
    [`${RULES}/preview`, { rules }, 'from'],
    [`${RULES}/confirm`, { seen: 'x', ...act }, 'choice'],
    [`${RULES}/confirm-here`, { ...act }, 'shown'],
  ] as const) {
    const r = await call('POST', p, body);
    t.deepEqual([r.status, codeOf(r)], [400, 'VALIDATION_ERROR'], p);
    t.ok(JSON.stringify(r.json).includes(field), `names ${field}`);
  }
  for (const bad of [[bill([], '1000')], [bill(['nobody-1'], '1000')], 'x']) {
    const [a, b] = [
      await call('POST', `${RULES}/preview`, { rules: bad, from: null }),
      await call('POST', RULES, { rules: bad, from: null, ...act }),
    ];
    t.ok(a.status >= 400, JSON.stringify(a.json).slice(0, 160));
    t.deepEqual(a, b, 'a preview is refused as saving is');
  }
  t.equal(everything(), before);
});

test('rules routes: a preview keeps nothing, saving does', async (t) => {
  const { id } = people['Example Treasurer'];
  const rules = [bill([id], '1000')];
  const before = everything();
  const shown = await call('POST', `${RULES}/preview`, { rules, from: null });
  const preview = shown.json.preview as RulesPreview;
  t.deepEqual(
    [shown.status, preview.changed, preview.rules.map((r) => r.id)],
    [200, true, ['R1']]
  );
  t.equal(everything(), before, 'no row, no needed version, no copy');
  t.equal((await page()).state, 'none');

  const done = await call('POST', RULES, { rules, from: null, ...act });
  t.deepEqual([done.status, done.json.changed], [200, true]);
  const p = await page();
  t.deepEqual(
    [p.state, p.inForce?.version, p.inForce?.confirmedHere],
    ['inForce', 1, true]
  );
  t.deepEqual(p.inForce?.rules, preview.rules, 'as the preview had them');
  t.deepEqual(
    p.inForce?.people.map((x) => [x.name, x.signIn]),
    [['Example Treasurer', 'same']]
  );
  t.ok(fs.existsSync(copyFile), 'the copy is there now');

  // With rules in force: neither row nor copy.
  const kept = everything();
  const from = refOf(p.inForce!);
  const looser = await call('POST', `${RULES}/preview`, { rules: [], from });
  t.deepEqual([looser.status, looser.json.preview.changed], [200, true]);
  t.equal(everything(), kept);
  t.deepEqual((await page()).inForce, p.inForce, 'still version 1');
  const same = await call('POST', `${RULES}/preview`, { rules, from });
  t.equal(same.json.preview.changed, false, 'the rules in force already');

  // Another window saved meanwhile.
  const next = [bill([id, 'owner'], '2000')];
  const second = await call('POST', RULES, { rules: next, from, ...act });
  t.equal(second.status, 200);
  for (const [p2, body] of [
    [RULES, { rules, from, ...act }],
    [`${RULES}/preview`, { rules, from }],
    [RULES, { rules, from: null, ...act }],
  ] as const) {
    const r = await call('POST', p2, body);
    t.deepEqual(
      [r.status, codeOf(r), reasonOf(r)],
      [409, 'CONFLICT', 'RULES_CHANGED']
    );
  }
  const now = await page();
  t.deepEqual([now.inForce?.version, now.history.length], [2, 2]);
});

test('rules routes: the sign-ins say which rules name them', async (t) => {
  const listed = async () =>
    Object.fromEntries(
      (
        (await call('GET', '/api/approvals/credentials')).json
          .credentials as Any[]
      ).map((c) => [c.fullName, [c.rules, c.rulesLeftEmpty]])
    );
  const none = [undefined, undefined];
  t.deepEqual(await listed(), {
    'Example Treasurer': [['R1'], []],
    'Example Bookkeeper': none,
    'Example Viewer': none,
  });
  const { id } = people['Example Treasurer'];
  const other = people['Example Bookkeeper'].id;
  const from = refOf((await page()).inForce!);
  const rules = [bill([id], '1000'), bill([id, other], '2000')];
  await call('POST', RULES, { rules, from, ...act });
  const named = await listed();
  t.deepEqual(named['Example Treasurer'], [['R1', 'R2'], ['R1']]);
  t.deepEqual(named['Example Bookkeeper'], [['R2'], []]);
  await call('POST', `/api/approvals/credentials/${id}/revoke`, act);
  t.deepEqual(
    await listed(),
    {
      'Example Treasurer': none,
      'Example Bookkeeper': [['R2'], ['R2']],
      'Example Viewer': none,
    },
    'the last one of R2 now'
  );
  const p = await page();
  t.deepEqual(p.inForce?.rules.length, 2, 'the rules are as they were');
});

test('rules routes: once on another computer', async (t) => {
  await stop();
  fs.renameSync(copyFile, `${copyFile}.away`);
  await start();
  const p = await page();
  t.deepEqual([p.state, p.inForce?.confirmedHere], ['inForce', false]);
  const wrong = await call('POST', `${RULES}/confirm-here`, {
    shown: { ...refOf(p.inForce!), version: 1 },
    ...act,
  });
  t.deepEqual([wrong.status, reasonOf(wrong)], [409, 'RULES_CHANGED']);
  const right = { shown: refOf(p.inForce!), ...act };
  t.equal((await call('POST', `${RULES}/confirm-here`, right)).status, 200);
  t.equal((await page()).inForce?.confirmedHere, true);
  t.equal(
    codeOf(await call('POST', `${RULES}/confirm-here`, right)),
    'CONFLICT',
    'not twice'
  );
});

test('rules routes: which rules apply, when the file was changed', async (t) => {
  await stop();
  const db = new BetterSqlite3(dbPath);
  db.prepare(
    `update ApprovalRuleSet set rules = '[]'
     where version = (select max(version) from ApprovalRuleSet)`
  ).run();
  db.close();
  await start();
  const p = await page();
  t.deepEqual(
    [p.state, p.inForce, p.toConfirm?.why],
    ['unverified', null, 'changed']
  );
  const before = everything();
  const preview = await call('POST', `${RULES}/preview`, {
    rules: [],
    from: null,
  });
  t.equal(codeOf(preview), 'APPROVAL_RULES_UNVERIFIED');
  const offered = p.toConfirm!.offered[0];
  const choice = refOf(offered);
  const old = await call('POST', `${RULES}/confirm`, {
    choice,
    seen: 'something else',
    ...act,
  });
  t.equal(codeOf(old), 'CONFLICT', 'the file as it was shown, or nothing');
  t.equal(everything(), before);
  const done = await call('POST', `${RULES}/confirm`, {
    choice,
    seen: p.toConfirm!.seen,
    ...act,
  });
  t.equal(done.status, 200, JSON.stringify(done.json));
  const now = await page();
  t.deepEqual(
    [now.state, now.toConfirm, now.inForce?.rules],
    ['inForce', null, offered.rules]
  );
});

test('rules routes: close', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
