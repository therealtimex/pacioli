/**
 * Issue 414: the owner signed in with a password, through the server. What the
 * password opens is listed; every other route of the server refuses it, read
 * from the router itself, so a new one is closed until somebody decides. It is
 * a person's sign-in: no Delegate, nobody else's name, never the agent tools.
 * And neither a password nor a key is in any file, answer or printed line.
 * Made-up names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import BetterSQLite3 from 'better-sqlite3';
import test from 'tape';
import { Router } from '../http';
import {
  OWNER_PASSWORD_MAY,
  OWNER_PASSWORD_READS,
  ownerPasswordMay,
  WHO,
} from '../ownerPasswordMay';
import { registerRoutes } from '../routes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const KEY = 'owner-password-414-approver-key-0123456789abcdef';
const AGENT = 'owner-password-414-agent-key-0123456789abcdefgh';
const NAME = 'Sample Owner';
const PASSWORD = 'river under seven bridges';
const NEXT = 'a lamp beside the harbour';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-owner414-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: NAME,
  approverKind: 'human',
  reason: 'synthetic',
};

/** What the server prints while it runs, and every answer to a password. */
const said: string[] = [];
let running: RunningServer | null = null;
const stop = async () => {
  await running?.close();
  running = null;
};
async function start() {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Password Co', country: 'Vietnam' },
  });
}
async function call(method: string, p: string, token = '', body?: unknown) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  said.push(text);
  let json: Any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // The page itself.
  }
  const code = String(json?.error?.code ?? json?.code ?? '');
  return {
    status: res.status,
    json,
    code,
    told: `${res.status} ${code}`.trim(),
  };
}
const makeAccount = async (password = PASSWORD) => {
  const { json } = await call('POST', '/api/owner-account/prepare', KEY, {
    password,
    fullName: NAME,
  });
  return await call('POST', '/api/owner-account', KEY, {
    ...act,
    ticket: json.ticket,
    fullName: NAME,
  });
};
const signIn = (password = PASSWORD) =>
  call('POST', '/api/sign-in', '', { name: NAME, password });

const print = { log: console.log, error: console.error, warn: console.warn };
test('414: setup', async (t) => {
  for (const k of ['error', 'warn'] as const)
    console[k] = (...a: unknown[]) => {
      said.push(a.map(String).join(' '));
      print[k](...a);
    };
  await start();
  t.ok(running);
});

test('414: every route is decided on', (t) => {
  const router = new Router();
  registerRoutes(router);
  // Issue 414 U3: a waiting approver's one question is no company's route.
  const noCompany =
    /^\/health$|^\/api\/(health|setup|sign-in|sign-in-help|my-sign-in\/waiting)|^\/(assets|setup|pdf-frame)|^\/(api)?$/;
  const agents = /^\/api\/agent-tools/;
  const all = router.routes.map(({ method, pattern }) => [method, pattern]);
  const closed = all
    .filter(
      ([m, p]) =>
        !noCompany.test(p) && !agents.test(p) && !ownerPasswordMay(m, p)
    )
    .map((r) => r.join(' '));
  t.deepEqual(
    [...new Set(closed)].sort(),
    [
      'POST /api/approvals/credentials',
      'POST /api/approvals/rules/confirm-here',
      'POST /api/approvals/rules/older-file',
      'POST /api/companies',
      'POST /api/companies/:id/approver-token',
      'POST /api/company-copy/books',
      'POST /api/company-copy/change',
      'POST /api/company-copy/keep',
      'POST /api/company-copy/new-keys',
      // A viewer's or a cashier's own: the owner has theirs above.
      'POST /api/my-sign-in/change-password',
      'POST /api/my-sign-in/sign-out',
      'POST /api/owner-account',
      'POST /api/owner-account/prepare',
      'POST /api/till/cashiers',
    ],
    'the password opens none of these'
  );
  const known = new Set(all.map((r) => r.join(' ')));
  t.deepEqual(
    Object.keys(OWNER_PASSWORD_MAY).filter(
      (r) => !known.has(r) && !r.includes('/api/device/')
    ),
    [],
    'and nothing is listed that is no route'
  );
  t.deepEqual(
    [...OWNER_PASSWORD_READS].filter((p) => !known.has(`GET ${p}`)),
    [],
    'nor a read'
  );
  t.end();
});

test('414: made with the key, then the password is enough', async (t) => {
  t.deepEqual((await signIn()).told, '401 SIGN_IN_REFUSED', 'no account yet');
  t.equal((await call('GET', '/api/owner-account', KEY)).json.exists, false);
  t.equal((await makeAccount()).status, 201);
  const a = (await signIn()).json;
  t.deepEqual([a.kind, a.name, a.company], ['owner', NAME, 'main']);
  const who = await call('GET', '/api/approvals/whoami', a.token);
  t.deepEqual([who.status, who.json.kind, who.json.name], [200, 'owner', NAME]);
  t.equal((await call('GET', '/api/session', a.token)).status, 200);
  await stop();
  await start();
  t.equal(
    (await call('GET', '/api/approvals/whoami', a.token)).status,
    200,
    'a restart signs nobody out'
  );
  const list = (await call('GET', '/api/owner-account', a.token)).json;
  t.deepEqual(
    [list.exists, list.browsers.length, list.browsers[0].isThis],
    [true, 1, true]
  );
  t.equal(
    (await call('POST', '/api/owner-account/sign-out', a.token, {})).status,
    200
  );
  t.equal(
    (await call('GET', '/api/approvals/whoami', a.token)).told,
    '401 owner_sign_in_ended',
    'signed out at the server'
  );
});

test('414: the password is sent to every route', async (t) => {
  const { token } = (await signIn()).json;
  const router = new Router();
  registerRoutes(router);
  const wrong: string[] = [];
  let [open, closed] = [0, 0];
  for (const { method, pattern } of router.routes) {
    if (!pattern.startsWith('/api/') || pattern.startsWith('/api/agent-tools'))
      continue;
    if (
      // U3: a waiting approver's one question; the owner never waits.
      /^\/api\/(health|setup|sign-in|my-sign-in\/waiting)/.test(pattern) ||
      pattern.endsWith('/sign-out')
    )
      continue;
    const at = pattern.replace(/:\w+/g, 'none');
    const { told, code } = await call(
      method,
      at,
      token,
      method === 'GET' || method === 'HEAD' ? undefined : {}
    );
    const may = ownerPasswordMay(method, pattern) !== null;
    may ? open++ : closed++;
    // A longer way may be taken for another route's id: then that one answers.
    const refused = code === 'KEY_ITSELF';
    if (method !== 'HEAD' && (may === refused || told.startsWith('401')))
      wrong.push(`${method} ${pattern}: ${told}`);
  }
  t.deepEqual(wrong, [], `${open} open, ${closed} closed`);
  const key = await call('POST', '/api/companies/main/approver-token', token, {
    ...act,
    confirm: 'show',
  });
  t.equal(key.told, '403 KEY_ITSELF', 'above all, no key is shown');
});

test("414: it is a person's sign-in", async (t) => {
  const { token } = (await signIn()).json;
  const lock = (more: object) =>
    call('POST', '/api/approvals/period-lock', token, {
      ...act,
      lockDate: '2020-12-31',
      ...more,
    });
  t.equal(
    (await lock({ approverKind: 'delegate' })).told,
    '403 FORBIDDEN',
    'never a Delegate'
  );
  t.equal(
    (await lock({ approverId: 'Somebody Else' })).told,
    '403 APPROVER_NAME_MISMATCH',
    "nor another's name"
  );
  t.equal(
    (await lock({ approverId: ' sample  owner' })).status,
    200,
    'the owner themselves'
  );
  const posting = (body: object) =>
    call('POST', '/api/approvals/APR-000000000000/post', token, body);
  for (const field of WHO)
    for (const given of ['Somebody Else', 7])
      t.equal(
        (await posting({ postedBy: NAME, [field]: given })).told,
        '403 APPROVER_NAME_MISMATCH',
        `nor as ${field}: ${given}`
      );
  t.equal((await posting({ postedBy: NAME })).status, 404, 'as themselves');
  for (const p of ['/api/agent-tools', '/api/agent-tools/get_trial_balance']) {
    const r = await call(
      p.endsWith('s') ? 'GET' : 'POST',
      p,
      token,
      p.endsWith('s') ? undefined : {}
    );
    t.equal(r.told, '403 FORBIDDEN', `${p}: not the agent's`);
    t.equal(r.json.details?.reason, 'owner_key');
  }
  const seen = JSON.stringify(
    (await call('GET', '/api/agent-access', KEY)).json
  );
  t.ok(seen.includes('owner_key'), 'and the owner is told');

  for (const name of VARS) {
    process.env[name] = token;
    const e = await startServer({
      port: 0,
      dbPath: path.join(dir, 'other.db'),
      newCompany: { companyName: 'Synthetic Other Co', country: 'Vietnam' },
    }).then(
      async (s) => (await s.close(), 'started'),
      (error) => (error as Error).message
    );
    t.match(e, /pacioli-owner-/, `${name} can't be one`);
  }
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
});

let seq = 0;
async function tool(name: string, input: object) {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `owner414-${++seq}`,
    agentId: 'owner414-agent',
    reason: 'synthetic',
    ...input,
  });
  return r;
}
const entry = async (): Promise<string> => {
  const amount = String(100 + ++seq);
  const made = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `synthetic ${seq}`,
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  return made.json.result.name as string;
};
const asked = async (name: string): Promise<string> =>
  (await tool('request_approval', { schemaName: 'JournalEntry', name })).json
    .result.approval.id as string;
const approve = (token: string, id: string) =>
  call('POST', `/api/approvals/${id}/decide`, token, {
    ...act,
    decision: 'approve',
  });
const submit = (name: string) =>
  tool('submit_document', { schemaName: 'JournalEntry', name });
const db = () => new BetterSQLite3(dbPath);
const deviceOf = (id: string, table = 'AgentApproval') => {
  const file = db();
  try {
    const row = file
      .prepare(`SELECT "approverDevice" AS d FROM "${table}" WHERE "name" = ?`)
      .get(id) as { d: string | null };
    return row.d;
  } finally {
    file.close();
  }
};

test('414: a decision names the browser, and lapses with it', async (t) => {
  const [a, b] = [(await signIn()).json, (await signIn()).json];
  const names = [await entry(), await entry(), await entry(), await entry()];
  const ids = [];
  for (const name of names) ids.push(await asked(name));
  const two = [await entry(), await entry()];
  const batch = (
    await tool('request_batch_approval', {
      documents: two.map((name) => ({ schemaName: 'JournalEntry', name })),
    })
  ).json.result.batch.id as string;
  for (const [token, id] of [
    [a.token, ids[0]],
    [b.token, ids[1]],
    [KEY, ids[2]],
    [a.token, ids[3]],
    [a.token, batch],
  ])
    t.equal((await approve(token, id)).status, 200, `${id} approved`);
  t.deepEqual(
    [...ids.map((id) => deviceOf(id)), deviceOf(batch, 'AgentApprovalBatch')],
    [a.browser, b.browser, null, a.browser, a.browser],
    "the browser; none for the approver key's"
  );
  const shown = await call('GET', `/api/approvals/${ids[0]}`, KEY);
  const by = shown.json.approval.decision;
  t.deepEqual(
    [by.approverId, by.approverKind, by.signatureCheck],
    [NAME, 'human', 'valid'],
    'recorded as a Human, by name'
  );
  t.equal((await submit(names[3])).status, 200, 'one posts');

  const view = (await call('GET', '/api/owner-account', KEY)).json;
  t.deepEqual(
    view.browsers.find((x: Any) => x.id === a.browser).openApprovals,
    [ids[0], batch].sort(),
    'said beforehand: what is approved there and not posted'
  );
  const end = await call('POST', '/api/owner-account/browsers/end', KEY, {
    ...act,
    ids: [a.browser],
  });
  t.deepEqual(end.json.lapsed.sort(), [ids[0], batch].sort(), 'they lapse');
  const no = await submit(names[0]);
  t.equal(no.told, '428 APPROVAL_REQUIRED');
  t.match(JSON.stringify(no.json), /APPROVER_BROWSER_ENDED/, 'and it says why');
  const none = await tool('submit_batch', { batchId: batch });
  t.equal(none.json.success, false);
  t.match(JSON.stringify(none.json), /APPROVER_BROWSER_ENDED/, 'the batch too');
  const alone = await submit(two[0]);
  t.match(JSON.stringify(alone.json), /APPROVER_BROWSER_ENDED/, 'and by one');
  for (const [i, whose] of [
    [1, 'the other browser'],
    [2, 'the key'],
  ] as const)
    t.equal((await submit(names[i])).status, 200, `${whose}'s posts`);

  const last = await entry();
  const kept = await asked(last);
  await approve(b.token, kept);
  await call('POST', '/api/owner-account/sign-out', b.token, {});
  t.equal(
    (await submit(last)).status,
    200,
    'their own sign-out lapses nothing'
  );
});

test('414: the browser on a decision is signed', async (t) => {
  const { token, browser } = (await signIn()).json;
  for (const change of [null, 'SIB-0000000000000000']) {
    const name = await entry();
    const id = await asked(name);
    await approve(token, id);
    const file = db();
    file
      .prepare(
        'UPDATE "AgentApproval" SET "approverDevice" = ? WHERE "name" = ?'
      )
      .run(change, id);
    file.close();
    const no = await submit(name);
    t.equal(
      no.json.success,
      false,
      `${browser} made ${String(change)}: refused`
    );
  }
});

/** As a Pacioli from before the passwords leaves the company file. */
const dropBrowsers = (...ids: string[]) => {
  const file = db();
  for (const table of ['AgentApproval', 'AgentApprovalBatch'])
    for (const id of ids)
      file
        .prepare(
          `UPDATE "${table}" SET "approverDevice" = NULL WHERE "name" = ?`
        )
        .run(id);
  file.close();
};

test('414: an older Pacioli dropped the browser', async (t) => {
  const [a, b] = [(await signIn()).json, (await signIn()).json];
  const names = [await entry(), await entry(), await entry()];
  const [used, open, others] = [
    await asked(names[0]),
    await asked(names[1]),
    await asked(names[2]),
  ];
  const inBatch = await entry();
  const batch = (
    await tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: inBatch }],
    })
  ).json.result.batch.id as string;
  for (const id of [used, open, batch]) await approve(a.token, id);
  await approve(b.token, others);
  t.equal((await submit(names[0])).status, 200, 'one posted before');
  await stop();
  dropBrowsers(used, open, others, batch);
  await start();
  const shown = async (id: string) => {
    const { json } = await call('GET', `/api/approvals/${id}`, KEY);
    const { effectiveStatus, decision } = json.approval ?? json.batch;
    return [
      effectiveStatus,
      decision.signatureCheck,
      decision.signatureValid,
      decision.browser,
    ];
  };
  const found = ['browserDropped', true];
  t.deepEqual(await shown(used), ['posted', ...found, a.browser]);
  t.deepEqual(await shown(open), ['unverifiable', ...found, a.browser]);
  t.deepEqual(await shown(batch), ['unverifiable', ...found, a.browser]);
  t.deepEqual(await shown(others), ['unverifiable', ...found, b.browser]);
  const no = await submit(names[1]);
  t.equal(no.code, 'APPROVAL_INVALID', 'it posts nothing');
  t.match(JSON.stringify(no.json), /isn't forged.*look at it first/);
  t.match(
    JSON.stringify((await tool('submit_batch', { batchId: batch })).json),
    /isn't forged/
  );

  const file = db();
  const told = file
    .prepare('SELECT "decisionReason" AS r FROM "AgentApproval" WHERE name = ?')
    .get(others) as { r: string };
  const say = (reason: string) =>
    file
      .prepare('UPDATE "AgentApproval" SET "decisionReason" = ? WHERE name = ?')
      .run(reason, others);
  say('changed');
  t.deepEqual(
    (await shown(others)).slice(0, 3),
    ['invalid', 'invalid', false],
    'one that was changed is still invalid'
  );
  say(told.r);
  const row = file
    .prepare('SELECT * FROM "SignInBrowser" WHERE name = ?')
    .get(b.browser) as Any;
  t.ok(row.signature);
  file.close();

  const view = (await call('GET', '/api/owner-account', KEY)).json;
  t.deepEqual(
    view.browsers.find((x: Any) => x.id === a.browser).openApprovals,
    [open, batch].sort(),
    'named before the browser ends'
  );
  const end = await call('POST', '/api/owner-account/browsers/end', KEY, {
    ...act,
    ids: [a.browser],
  });
  t.deepEqual(end.json.lapsed.sort(), [open, batch].sort(), 'and they lapse');
  t.match(
    JSON.stringify((await submit(names[1])).json),
    /APPROVER_BROWSER_ENDED/
  );
});

test('414: an older company file put back', async (t) => {
  const [a, b, c] = [
    (await signIn()).json,
    (await signIn()).json,
    (await signIn()).json,
  ];
  const [name, own] = [await entry(), await entry()];
  const [id, ownId] = [await asked(name), await asked(own)];
  const inBatch = await entry();
  const batch = (
    await tool('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: inBatch }],
    })
  ).json.result.batch.id as string;
  for (const one of [id, batch]) await approve(a.token, one);
  await approve(b.token, ownId);
  await stop();
  const older = `${dbPath}.older`;
  fs.copyFileSync(dbPath, older);
  await start();
  await call('POST', '/api/owner-account/browsers/end', KEY, {
    ...act,
    ids: [a.browser],
  });
  await call('POST', '/api/owner-account/sign-out', b.token, {});
  await stop();
  for (const more of ['-wal', '-shm'])
    fs.rmSync(`${dbPath}${more}`, { force: true });
  fs.renameSync(older, dbPath);
  await start();
  for (const [what, no] of [
    ['one', await submit(name)],
    ['by its batch', await tool('submit_batch', { batchId: batch })],
    ['by one of the batch', await submit(inBatch)],
  ] as const) {
    t.equal(no.json.success, false, `${what}: it posts nothing`);
    t.match(JSON.stringify(no.json), /APPROVER_BROWSER_ENDED/);
  }
  const file = db();
  const written = file
    .prepare(
      `SELECT "approval" AS id FROM "AgentApprovalEvent"
       WHERE "code" = 'APPROVER_BROWSER_ENDED' AND "approval" IN (?, ?)`
    )
    .all(id, batch) as { id: string }[];
  file.close();
  t.deepEqual(
    [...new Set(written.map((w) => w.id))].sort(),
    [id, batch].sort(),
    'and that is written down in it'
  );
  t.equal((await submit(own)).status, 200, 'their own sign-out lapsed nothing');
  t.equal((await call('GET', '/api/session', a.token)).status, 401);
  t.equal((await call('GET', '/api/session', c.token)).status, 200);
});

test('414: the owner takes back what a signed-out browser approved', async (t) => {
  const [gone, other, here] = [
    (await signIn()).json,
    (await signIn()).json,
    (await signIn()).json,
  ];
  const names = [await entry(), await entry(), await entry()];
  const ids: string[] = [];
  for (const name of names) ids.push(await asked(name));
  await approve(gone.token, ids[0]);
  await approve(gone.token, ids[2]);
  await approve(other.token, ids[1]);
  for (const { token } of [gone, other])
    await call('POST', '/api/owner-account/sign-out', token, {});
  t.equal((await submit(names[2])).status, 200, 'one posted before');
  const listed = async () => {
    const { json } = await call('GET', '/api/owner-account', here.token);
    const its = json.signedOut.filter((b: Any) =>
      [gone.browser, other.browser, here.browser].includes(b.id)
    );
    return its
      .map((b: Any) => [b.id, !!b.endedAt, b.openApprovals])
      .sort((a: Any, b: Any) => (a[0] < b[0] ? -1 : 1));
  };
  const both = [
    [gone.browser, true, [ids[0]]],
    [other.browser, true, [ids[1]]],
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  t.deepEqual(await listed(), both, 'listed, with what still posts');
  const end = async (id: string) => {
    const { json } = await call(
      'POST',
      '/api/owner-account/browsers/end',
      here.token,
      { ...act, ids: [id] }
    );
    return { ended: json.ended, lapsed: json.lapsed };
  };
  t.deepEqual(
    await end(gone.browser),
    { ended: [], lapsed: [ids[0]] },
    'taken back'
  );
  t.deepEqual(
    await end(gone.browser),
    { ended: [], lapsed: [] },
    'once: nothing is left'
  );
  t.deepEqual(
    (await listed()).map((b: Any) => b[0]),
    [other.browser],
    'and it is no longer listed'
  );
  const file = db();
  const acts = file
    .prepare(
      `SELECT "detail" FROM "ApproverAction" WHERE "action" = 'browser_end'`
    )
    .all() as { detail: string }[];
  file.close();
  const its = acts
    .map((a) => JSON.parse(a.detail))
    .filter((d) => d.signedOut?.includes(gone.browser));
  t.deepEqual(
    its,
    [{ ended: [], lapsed: [ids[0]], signedOut: [gone.browser] }],
    'recorded once, by its browser'
  );
  await stop();
  await start();
  t.match(
    JSON.stringify((await submit(names[0])).json),
    /APPROVER_BROWSER_ENDED/,
    'it posts nothing, after a new start too'
  );
  t.equal((await submit(names[1])).status, 200, "the other one's posts");
});

test('414: made anew takes back what a signed-out browser approved', async (t) => {
  const [gone, here] = [(await signIn()).json, (await signIn()).json];
  const names = [await entry(), await entry(), await entry()];
  const ids: string[] = [];
  for (const name of names) ids.push(await asked(name));
  for (const [i, token] of [gone.token, here.token, KEY].entries())
    await approve(token, ids[i]);
  await call('POST', '/api/owner-account/sign-out', gone.token, {});
  const view = (await call('GET', '/api/owner-account', here.token)).json;
  t.notOk(
    view.browsers.some((b: Any) => b.id === gone.browser),
    'no End is left for it'
  );
  t.deepEqual(
    [ids[0], ids[1], ids[2]].map((id) => view.openApprovals.includes(id)),
    [true, true, false],
    'named beforehand, the signed-out one too'
  );
  await stop();
  const older = `${dbPath}.older`;
  fs.copyFileSync(dbPath, older);
  await start();
  const made = await makeAccount();
  t.equal(made.status, 201);
  t.deepEqual(
    [ids[0], ids[1], ids[2]].map((id) => made.json.lapsed.includes(id)),
    [true, true, false],
    'both lapse, not what the key approved'
  );
  const file = db();
  const { detail } = file
    .prepare(
      `SELECT "detail" FROM "ApproverAction"
       WHERE "action" = 'owner_account_set' ORDER BY rowid DESC LIMIT 1`
    )
    .get() as { detail: string };
  const events = file
    .prepare('SELECT "message" FROM "AgentApprovalEvent" WHERE "approval" = ?')
    .all(ids[0]) as { message: string }[];
  file.close();
  const { ended, signedOut } = JSON.parse(detail);
  t.ok(signedOut.includes(gone.browser), 'the act names the signed-out one');
  t.notOk(signedOut.includes(here.browser) || ended.includes(gone.browser));
  t.ok(events.some((e) => /had signed out/.test(e.message)));
  const refused = async (when: string) => {
    for (const i of [0, 1])
      t.match(
        JSON.stringify((await submit(names[i])).json),
        /APPROVER_BROWSER_ENDED/,
        `${when}: ${i ? 'the one signed in' : 'the signed-out one'}'s`
      );
  };
  await refused('now');
  await stop();
  for (const more of ['-wal', '-shm'])
    fs.rmSync(`${dbPath}${more}`, { force: true });
  fs.renameSync(older, dbPath);
  await start();
  await refused('in an older company file put back');
  t.equal((await submit(names[2])).status, 200, "the key's posts");
  t.equal((await signIn()).told, '401 SIGN_IN_REFUSED', 'the old password');
  t.equal((await makeAccount()).status, 201, 'made again for the rest');
});

test("414: the agent's key asks for the password again", async (t) => {
  const { token, browser } = (await signIn()).json;
  const show = () => call('POST', '/api/agent-token', token, {});
  t.notEqual(
    (await show()).code,
    'PASSWORD_AGAIN',
    'just signed in: it goes on'
  );
  const now = Date.now;
  Date.now = () => now() + 16 * 60_000;
  try {
    t.equal(
      (await show()).told,
      '403 PASSWORD_AGAIN',
      'after a quarter of an hour'
    );
    const confirm = (password: string) =>
      call('POST', '/api/owner-account/confirm', token, { password });
    t.equal((await confirm('not my password')).told, '400 VALIDATION_ERROR');
    t.equal((await show()).code, 'PASSWORD_AGAIN', 'a wrong one opens nothing');
    t.equal((await confirm(PASSWORD)).status, 200);
    t.notEqual((await show()).code, 'PASSWORD_AGAIN', 'typed again');
  } finally {
    Date.now = now;
  }
  const end = await call('POST', '/api/owner-account/browsers/end', KEY, {
    ...act,
    ids: [browser],
  });
  t.deepEqual(end.json.ended, [browser], 'the key ends it');
  t.equal(
    (await show()).told,
    '401 owner_sign_in_ended',
    'from the next request on'
  );
});

test('414: a new password', async (t) => {
  const [a, b] = [(await signIn()).json, (await signIn()).json];
  const change = await call(
    'POST',
    '/api/owner-account/change-password',
    a.token,
    { present: PASSWORD, password: NEXT }
  );
  t.equal(change.status, 200);
  t.ok(change.json.endedBrowsers >= 1, 'the others end');
  t.equal(
    (await call('GET', '/api/session', a.token)).status,
    200,
    'this one goes on'
  );
  t.equal((await call('GET', '/api/session', b.token)).status, 401);
  t.equal((await signIn()).told, '401 SIGN_IN_REFUSED', 'the old one');
  t.equal((await signIn(NEXT)).status, 200, 'the new one');
  said.push(
    JSON.stringify((await call('GET', '/api/approvals/actions', KEY)).json)
  );
  // Only the answer to a sign-in has a browser's key: taken out for the last test.
  for (let i = 0; i < said.length; i++)
    said[i] = said[i].replace(/("token":\s*")pacioli-owner-[0-9a-f]{64}/, '$1');
});

test('414: no password and no key is left anywhere', async (t) => {
  await stop();
  Object.assign(console, print);
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true }))
      f.isDirectory()
        ? walk(path.join(d, f.name))
        : files.push(path.join(d, f.name));
  };
  walk(dir);
  t.ok(
    files.some((f) => f.endsWith('sign-ins.json')),
    'the list beside the file is among them'
  );
  for (const secret of [PASSWORD, NEXT, 'not my password', KEY]) {
    const found = files.filter((f) => fs.readFileSync(f).includes(secret));
    t.deepEqual(
      found.map((f) => path.relative(dir, f)),
      [],
      `in no file: ${secret.slice(0, 9)}…`
    );
    t.notOk(
      said.some((s) => s.includes(secret)),
      'in no answer and no printed line'
    );
  }
  const keys = files.filter((f) =>
    /pacioli-owner-[0-9a-f]{64}/.test(fs.readFileSync(f, 'latin1'))
  );
  t.deepEqual(keys, [], "nor a browser's key");
  t.notOk(
    said.some((s) => /pacioli-owner-[0-9a-f]{64}/.test(s)),
    'nor in another answer'
  );
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
});
