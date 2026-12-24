/**
 * Issue 359: after another approver key, the owner's confirmation of the
 * approval rules revokes the sign-ins that nothing vouches for
 * (server/credentials.ts, confirmRules).
 *
 * 1. All of it or nothing, in the file and in memory, also when a write fails
 *    half way.
 * 2. The old token then reads, asks, posts and approves nothing, also after a
 *    restart. What it had approved and nobody posted has lapsed.
 * 3. A sign-in that today's key made stays, named or not.
 *
 * A synthetic company in the run's temp folder only (shared rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import type { RulesPageView } from '../../agent-tools/ruleViewTypes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const KEY_A = 'first-approver-token-for-ended-sign-ins-0123456789';
const KEY_B = 'later-approver-token-for-ended-sign-ins-0123456789';
const AGENT = 'agent-token-for-ended-sign-ins-0123456789abcdef';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ended-sign-ins-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const RULES = '/api/approvals/rules';
const CREDENTIALS = '/api/approvals/credentials';
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};

let owner = KEY_A;
let running: RunningServer | null = null;
async function start(key: string) {
  owner = key;
  process.env.PACIOLI_APPROVER_TOKEN = key;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Ended Co', country: 'Vietnam' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
async function call(method: string, p: string, body?: unknown, token = owner) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const codeOf = (r: { json: Any }): string =>
  r.json?.error?.code ?? r.json?.code;
let seq = 0;
async function tool(name: string, body: Any) {
  const r = await call(
    'POST',
    `/api/agent-tools/${name}`,
    {
      idempotencyKey: `ended-sign-ins-${++seq}`,
      agentId: 'agent',
      reason: 'Synthetic',
      ...body,
    },
    AGENT
  );
  if (r.status !== 200) throw new Error(`${name}: ${JSON.stringify(r.json)}`);
  return r.json;
}
function sql<T>(run: (db: BetterSqlite3.Database) => T): T {
  const db = new BetterSqlite3(dbPath, { fileMustExist: true });
  try {
    return run(db);
  } finally {
    db.close();
  }
}
const rowsOf = (table: string, where = '1 = 1') =>
  sql((db) =>
    db.prepare(`select * from "${table}" where ${where} order by name`).all()
  ) as Any[];

const people: Record<string, { id: string; token: string }> = {};
async function make(name: string) {
  const made = await call('POST', CREDENTIALS, {
    kind: 'approver',
    fullName: name,
    ...act,
  });
  if (made.status !== 201) throw new Error(JSON.stringify(made.json));
  people[name] = { id: made.json.credential.id, token: made.json.token };
  return people[name];
}
const journal = async (amount: string) => {
  const r = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: 'Synthetic',
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  return (r.result ?? r).name as string;
};
const ask = async (body: Any) => {
  const r = await tool('request_approval', body);
  return (r.result ?? r).approval.id as string;
};
const askOnPage = async (name: string, more: Any = {}) =>
  (
    await call('POST', '/api/approvals/request', {
      schemaName: 'JournalEntry',
      name,
      reason: 'Synthetic',
      draftedBy: act.approverId,
      ...more,
    })
  ).json.approval.id as string;
const askFor = (name: string) => ask({ schemaName: 'JournalEntry', name });
const decide = (id: string, token = owner, approverId = act.approverId) =>
  call(
    'POST',
    `/api/approvals/${id}/decide`,
    {
      decision: 'approve',
      approverId,
      approverKind: 'human',
      reason: 'fine',
    },
    token
  );
const page = async () => (await call('GET', RULES)).json.rules as RulesPageView;
const confirm = async (p: RulesPageView) => {
  const { version, hash } = p.toConfirm!.offered[0];
  return call('POST', `${RULES}/confirm`, {
    choice: { version, hash },
    seen: p.toConfirm!.seen,
    ...act,
  });
};
const statusOf = async (id: string) =>
  (await call('GET', `/api/approvals/${id}`)).json.approval as Any;

const MAI = 'Mai Synthetic';
const NAM = 'Nam Synthetic';
const LATER = 'Later Synthetic';
let approved = '';
let small = '';
/** Drafted on the page, not by the agent. */
let own = '';
/** Every request of hers, and whether the server lets it in. */
const triesOf = async (token: string) => [
  (await call('GET', '/api/approvals', undefined, token)).status,
  (
    await call(
      'POST',
      '/api/approvals/request',
      {
        schemaName: 'JournalEntry',
        name: small,
        reason: 'mine',
        draftedBy: MAI,
      },
      token
    )
  ).status,
  (
    await call(
      'POST',
      `/api/approvals/${approved}/post`,
      { postedBy: MAI },
      token
    )
  ).status,
  (await decide(approved, token, MAI)).status,
];

test('359 ended sign-ins: a company, its people and a rule', async (t) => {
  await start(KEY_A);
  await make(MAI);
  await make(NAM);
  const rules = [
    {
      kinds: [{ schemaName: 'JournalEntry', action: 'submit' }],
      above: '1000',
      approvers: [people[MAI].id, people[NAM].id],
      together: 0,
    },
  ];
  const done = await call('POST', RULES, { rules, from: null, ...act });
  t.equal(done.status, 200, JSON.stringify(done.json));

  approved = await askFor(await journal('5000'));
  t.equal((await decide(approved, people[MAI].token, MAI)).status, 200);
  own = await askOnPage(await journal('6000'));
  t.equal((await decide(own, people[MAI].token, MAI)).status, 200);
  small = await journal('10');
});

test('359 ended sign-ins: said before the owner confirms', async (t) => {
  await stop();
  await start(KEY_B);
  // Today's key makes a sign-in, and a version names it: it is vouched for.
  await make(LATER);
  sql((db) => {
    const row = db.prepare('select * from ApprovalRuleSet').get() as Any;
    const digest = (
      db
        .prepare('select tokenDigest from ApproverCredential where name = ?')
        .get(people[LATER].id) as Any
    ).tokenDigest;
    const named = [
      ...JSON.parse(row.people),
      { digest, id: people[LATER].id, name: LATER },
    ];
    db.prepare('update ApprovalRuleSet set people = ?').run(
      JSON.stringify(named)
    );
  });
  const p = await page();
  t.equal(p.toConfirm?.why, 'cannot_check');
  t.deepEqual(
    p.toConfirm?.endsSignIns.map((x) => x.name),
    [MAI, NAM],
    'not the one that today’s key made'
  );
  t.equal(p.toConfirm?.lapses, 2, 'with how many approvals');
  t.equal(
    (await call('GET', '/api/approvals', undefined, people[MAI].token)).status,
    200,
    'until then she reads'
  );
});

test('359 ended sign-ins: a write that fails half way changes nothing', async (t) => {
  const p = await page();
  const everything = () =>
    JSON.stringify(
      [
        'ApproverCredential',
        'ApprovalRuleSet',
        'ApproverAction',
        'AgentApprovalEvent',
      ].map((table) => rowsOf(table))
    );
  const before = everything();
  // The second person's row, and then the new version itself.
  for (const trigger of [
    `before update on ApproverCredential when old.name = '${people[NAM].id}'`,
    'before insert on ApprovalRuleSet',
  ]) {
    sql((db) =>
      db.exec(
        `create trigger zz_stop ${trigger}
         begin select raise(abort, 'stopped by a test'); end`
      )
    );
    const r = await confirm(p);
    sql((db) => db.exec('drop trigger zz_stop'));
    t.ok(r.status >= 400, `${trigger}: refused`);
    t.equal(everything(), before, 'nothing in the file');
    for (const name of [MAI, NAM])
      t.equal(
        (await call('GET', '/api/approvals', undefined, people[name].token))
          .status,
        200,
        `${name} still reads: nothing in memory either`
      );
    t.equal((await page()).state, 'unverified');
  }
});

test('359 ended sign-ins: confirmed, they are revoked', async (t) => {
  const actions = rowsOf('ApproverAction').length;
  const done = await confirm(await page());
  t.equal(done.status, 200, JSON.stringify(done.json));
  const p = await page();
  t.deepEqual(
    [p.state, p.inForce?.version, rowsOf('ApprovalRuleSet').length],
    ['inForce', 1, 2],
    'one new version, not one more for each person'
  );
  t.deepEqual(
    p.inForce?.people.map((x) => [x.name, x.signIn]),
    [
      [MAI, 'revoked'],
      [NAM, 'revoked'],
      [LATER, 'same'],
    ]
  );
  t.deepEqual(
    rowsOf('ApproverAction')
      .slice(actions)
      .map((a) => a.action),
    ['credential_revoke', 'credential_revoke', 'accept_restored_rules']
  );
  const listed = (await call('GET', CREDENTIALS)).json.credentials as Any[];
  t.deepEqual(
    listed.map((c) => [c.fullName, !!c.revokedAt, c.revokedBy]),
    [
      [MAI, true, act.approverId],
      [NAM, true, act.approverId],
      [LATER, false, null],
    ],
    'Sign-ins shows it'
  );
  for (const id of [approved, own]) {
    const a = await statusOf(id);
    t.deepEqual(
      [a.effectiveStatus, a.lapsed?.code, a.documentStatus],
      ['lapsed', 'APPROVER_REVOKED', 'Draft'],
      'what she had approved'
    );
  }
  t.deepEqual(await triesOf(people[MAI].token), [401, 401, 401, 401]);
  t.equal(
    (await call('GET', '/api/approvals', undefined, people[LATER].token))
      .status,
    200,
    'the other one goes on'
  );
  t.equal(
    codeOf(await call('POST', `${CREDENTIALS}/${people[MAI].id}/revoke`, act)),
    'CONFLICT',
    'revoked already'
  );
});

test('359 ended sign-ins: after a restart, and a new sign-in at once', async (t) => {
  await stop();
  await start(KEY_B);
  t.equal((await page()).state, 'inForce');
  t.deepEqual(await triesOf(people[MAI].token), [401, 401, 401, 401]);

  const old = people[MAI].id;
  const again = await make(MAI);
  t.notEqual(again.id, old);
  const { inForce } = await page();
  const { version, hash } = inForce!;
  const named = await call('POST', RULES, {
    rules: inForce!.rules.map(({ id: _, ...r }) => ({
      ...r,
      approvers: [again.id],
    })),
    from: { version, hash },
    ...act,
  });
  t.equal(named.status, 200, JSON.stringify(named.json));
  const { name } = await statusOf(approved);
  const id = await askFor(name);
  t.notEqual(id, approved, 'a new request');
  t.equal(codeOf(await decide(id)), 'RULE_NOT_MET', 'the rules decide who');
  t.equal((await decide(id, again.token, MAI)).status, 200);
  await tool('submit_document', { schemaName: 'JournalEntry', name });
  t.equal((await statusOf(id)).effectiveStatus, 'posted');

  // As the page asks again for its own draft (requestAgainBody).
  const mine = await statusOf(own);
  const next = await askOnPage(mine.name, { askedBy: act.approverId });
  t.notEqual(next, own);
  t.equal((await statusOf(own)).askedAgainAs, next, 'the old page links to it');
  const early = await call('POST', `/api/approvals/${next}/post`, {
    postedBy: act.approverId,
  });
  t.ok(early.status >= 400, 'the old approval isn’t carried over');
  t.equal((await decide(next, again.token, MAI)).status, 200);
  const posted = await call('POST', `/api/approvals/${next}/post`, {
    postedBy: act.approverId,
  });
  t.equal(posted.status, 200, JSON.stringify(posted.json));
});

test('359 ended sign-ins: close', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
