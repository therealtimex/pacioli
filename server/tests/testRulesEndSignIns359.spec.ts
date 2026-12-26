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
 * 4. Somebody revoked before, whose row doesn't say so any more (an older file
 *    put back, or changed by hand), is revoked there again.
 * 5. A revoke is in the copy beside the file at once, and stands when that
 *    can't be written.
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
import { mainCompany } from '../companies';
import { RULES_FILE } from '../rulesMemory';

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
    codeOf(await call('GET', '/api/approvals', undefined, people[MAI].token)),
    'sign_in_unverified',
    'issue 365: until then they are out, but not revoked'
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
        codeOf(
          await call('GET', '/api/approvals', undefined, people[name].token)
        ),
        'sign_in_unverified',
        `${name} isn't revoked: nothing in memory either`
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

test('359 ended sign-ins: revoked before, and the rows are an older file’s', async (t) => {
  // LATER's revoke stays recorded; EXTRA's is only in the rules' versions.
  const EXTRA = 'Extra Synthetic';
  await make(EXTRA);
  const { inForce } = await page();
  const { version, hash } = inForce!;
  const both = [people[LATER], people[EXTRA]];
  const saved = await call('POST', RULES, {
    rules: inForce!.rules.map(({ id: _, ...r }) => ({
      ...r,
      approvers: [...r.approvers, ...both.map((p) => p.id)],
    })),
    from: { version, hash },
    ...act,
  });
  t.equal(saved.status, 200, JSON.stringify(saved.json));
  const id = await askFor(await journal('7000'));
  t.equal((await decide(id, people[EXTRA].token, EXTRA)).status, 200);
  const ids = both.map((p) => `'${p.id}'`).join(', ');
  const older = rowsOf('ApproverCredential', `name in (${ids})`);
  for (const p of both)
    await call('POST', `${CREDENTIALS}/${p.id}/revoke`, act);
  const revokedAt = () =>
    rowsOf('ApproverCredential', `name in (${ids})`).map((r) => r.revokedAt);
  const first = revokedAt();
  t.ok(first.every(Boolean), 'both are revoked');
  sql((db) => {
    for (const r of older)
      db.prepare(
        `update ApproverCredential
         set revokedAt = null, revokedBy = null, signature = ?, keyId = ?
         where name = ?`
      ).run(r.signature, r.keyId, r.name);
    db.prepare(
      `delete from ApproverAction
       where action = 'credential_revoke' and detail like ?`
    ).run(`%${people[EXTRA].id}%`);
    db.prepare('delete from AgentApprovalEvent where approval = ?').run(id);
    db.prepare(
      `update ApprovalRuleSet set reason = 'x', signature = ''
                where version = 1`
    ).run();
  });
  const reads = async () => {
    const all: number[] = [];
    for (const p of both)
      all.push(
        (await call('GET', '/api/approvals', undefined, p.token)).status
      );
    return all;
  };
  t.deepEqual(await reads(), [401, 401], 'memory still has them as revoked');
  const p = await page();
  t.deepEqual(
    [p.state, p.toConfirm?.endsSignIns, p.toConfirm?.lapses],
    ['unverified', [], 1]
  );
  t.deepEqual(
    p.toConfirm?.offered[0].people
      .filter((x) => both.some((b) => b.id === x.id))
      .map((x) => x.signIn),
    ['revoked', 'revoked'],
    'as the page says'
  );

  sql((db) =>
    db.exec(
      `create trigger zz_stop before insert on ApprovalRuleSet
       begin select raise(abort, 'stopped by a test'); end`
    )
  );
  const failed = await confirm(p);
  sql((db) => db.exec('drop trigger zz_stop'));
  t.ok(failed.status >= 400);
  t.deepEqual(revokedAt(), [null, null], 'nothing written');
  t.deepEqual(await reads(), [401, 401], 'nor let in by putting back');

  const count = () =>
    rowsOf('ApproverAction', "action = 'credential_revoke'").length;
  const before = count();
  t.equal((await confirm(await page())).status, 200);
  t.equal(count(), before + 1, 'recorded once: only the one that wasn’t');
  t.deepEqual(
    revokedAt().map((x) => new Date(x).getTime()),
    first.map((x) => new Date(x).getTime()),
    'at the time they were'
  );
  t.equal((await statusOf(id)).lapsed?.code, 'APPROVER_REVOKED');
  await stop();
  await start(KEY_B);
  t.equal((await page()).state, 'inForce');
  t.deepEqual(await reads(), [401, 401], 'nor after a restart');
});

test('359 ended sign-ins: a revoke is in the copy beside the file too', async (t) => {
  const copy = path.join(dir, RULES_FILE);
  const kept = () => JSON.parse(fs.readFileSync(copy, 'utf8')) as Any;
  const head = () =>
    rowsOf('ApprovalRuleSet').reduce((a, r) => Math.max(a, r.version), 0);
  const named = async (name: string) => {
    const made = await make(name);
    const { inForce } = await page();
    const { version, hash } = inForce!;
    const r = await call('POST', RULES, {
      rules: inForce!.rules.map(({ id: _, ...x }) => ({
        ...x,
        approvers: [made.id],
      })),
      from: { version, hash },
      ...act,
    });
    t.equal(r.status, 200, JSON.stringify(r.json));
    return made;
  };
  const revoke = async (p: { id: string; token: string }, label: string) => {
    const before = head();
    const r = await call('POST', `${CREDENTIALS}/${p.id}/revoke`, act);
    t.equal(r.status, 200, `${label}: revoked`);
    t.equal(head(), before + 1, `${label}: a version says so`);
  };
  const isIn = async (p: { token: string }) =>
    (await call('GET', '/api/approvals', undefined, p.token)).status;

  // Nothing reads the rules between the revoke and the look at the copy.
  const one = await named('Copy Synthetic');
  await revoke(one, 'as always');
  t.equal(kept().version, head(), 'the copy has it at once');

  const two = await named('Disk Full Synthetic');
  const last = kept().version;
  fs.mkdirSync(`${copy}.tmp`);
  await revoke(two, 'the copy can’t be written');
  t.equal(kept().version, last, 'the copy is the one before');
  t.equal(await isIn(two), 401, 'and the sign-in is refused');
  fs.rmdirSync(`${copy}.tmp`);
  await page();
  t.equal(kept().version, head(), 'the next reading writes it');

  const three = await named('Unread Synthetic');
  const { db } = mainCompany().fyo()!;
  const real = db.getAllRaw.bind(db);
  let isRevoked = false;
  db.getAllRaw = async (table: string, options: Any) => {
    // Only the reading after the revoke's transaction.
    isRevoked ||= table === 'ApprovalRuleSet' && head() > last + 2;
    if (table === 'ApprovalRuleSet' && isRevoked)
      throw new Error('stopped by a test');
    return real(table, options);
  };
  try {
    await revoke(three, 'the rules can’t be read');
  } finally {
    db.getAllRaw = real;
  }
  t.ok(isRevoked, 'the reading did fail');
  t.equal(await isIn(three), 401);
  await page();
  t.equal(kept().version, head());
});

test('359 ended sign-ins: close', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
