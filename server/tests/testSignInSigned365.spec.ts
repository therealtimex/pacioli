/**
 * Issue 365: somebody who can write to the company file, but doesn't have the
 * owner's key, can't let anybody in: not by adding a sign-in, and not by
 * changing one. Over HTTP, with the file changed while Pacioli is closed, as
 * a restart then reads it, and also while it runs.
 *
 * A synthetic company in the run's temp folder only (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { signInEndOf } from '../../agent-tools/signInEnd';
import { TOKEN, company } from '../../agent-tools/tests/rulesCompany359';
import { registerCompany, unregisterCompany } from '../companies';
import { makeCredential } from '../credentials';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const KEY_A = 'first-approver-token-for-signed-sign-ins-0123456789';
const KEY_B = 'later-approver-token-for-signed-sign-ins-0123456789';
const AGENT = 'agent-token-for-signed-sign-ins-0123456789abcdef';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-signed-sign-ins-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};

let owner = KEY_A;
let running: RunningServer | null = null;
async function start(key = owner) {
  owner = key;
  process.env.PACIOLI_APPROVER_TOKEN = key;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Signed Co', country: 'Vietnam' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
async function call(method: string, p: string, token = owner, body?: unknown) {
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
const codeOf = ({ status, json }: { status: number; json: Any }) =>
  `${status} ${String(json?.error?.code ?? json?.code ?? '')}`.trim();
function sql<T>(run: (db: BetterSqlite3.Database) => T): T {
  const db = new BetterSqlite3(dbPath, { fileMustExist: true });
  try {
    return run(db);
  } finally {
    db.close();
  }
}
const rowOf = (id: string) =>
  sql((db) =>
    db.prepare('select * from ApproverCredential where name = ?').get(id)
  ) as Any;
const put = (row: Any) =>
  sql((db) => {
    const keys = Object.keys(row);
    db.prepare(
      `insert or replace into ApproverCredential (${keys
        .map((k) => `"${k}"`)
        .join(', ')}) values (${keys.map((k) => `@${k}`).join(', ')})`
    ).run(row);
  });
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');

async function make(kind: 'approver' | 'viewer', fullName: string) {
  const made = await call('POST', '/api/approvals/credentials', owner, {
    kind,
    fullName,
    ...act,
  });
  if (made.status !== 201) throw new Error(JSON.stringify(made.json));
  return { id: made.json.credential.id, token: made.json.token } as {
    id: string;
    token: string;
  };
}
/** Signing in, as the page asks it, and reading what waits. */
const tries = async (token: string) => {
  const isViewer = token.startsWith('pacioli-viewer-');
  return [
    codeOf(await call('GET', '/api/session', token)),
    codeOf(
      await call(
        'GET',
        isViewer ? '/api/view/company' : '/api/approvals',
        token
      )
    ),
  ];
};
const IN = ['200', '200'];
const isOut = (got: string[]) =>
  got.every((x) => /^401 sign_in_unverified$/.test(x));

let ann: Awaited<ReturnType<typeof make>>;
let vera: Awaited<ReturnType<typeof make>>;

test('365 http: the owner makes them, and they get in', async (t) => {
  await start(KEY_A);
  ann = await make('approver', 'Ann Synthetic');
  vera = await make('viewer', 'Vera Synthetic');
  t.deepEqual(await tries(ann.token), IN);
  t.deepEqual(await tries(vera.token), IN);
  await stop();
  await start();
  t.deepEqual(await tries(ann.token), IN, 'also after a restart');
  t.deepEqual(await tries(vera.token), IN);
});

test('365 http: a sign-in added to the file lets nobody in', async (t) => {
  const row = rowOf(ann.id);
  const seen = rowOf(vera.id);
  await stop();
  const mine = `${ann.token.slice(0, -6)}abcdef`;
  const look = `${vera.token.slice(0, -6)}abcdef`;
  put({ ...row, name: 'APC-0800', tokenDigest: digest(mine) });
  put({ ...seen, name: 'APC-0801', tokenDigest: digest(look) });
  await start();
  for (const token of [mine, look]) {
    const got = await tries(token);
    t.ok(isOut(got), got.join(', '));
  }
  t.deepEqual(await tries(ann.token), IN, 'the others go on');
  t.equal(codeOf(await call('GET', '/api/session')), '200', 'and the owner');
  const list = await call('GET', '/api/approvals/credentials');
  t.equal(list.status, 200, 'the list of sign-ins opens');
});

test('365 http: a changed one lets nobody in', async (t) => {
  const good = { ann: rowOf(ann.id), vera: rowOf(vera.id) };
  const mine = `${ann.token.slice(0, -6)}fedcba`;
  await stop();
  put({ ...good.ann, tokenDigest: digest(mine) });
  // A viewer made an approver: their token still says viewer.
  put({ ...good.vera, credentialKind: 'approver' });
  await start();
  t.ok(isOut(await tries(mine)), 'a fingerprint swapped');
  t.notDeepEqual(await tries(ann.token), IN, 'the person is out too');
  t.notDeepEqual(await tries(vera.token), IN);
  await stop();
  put(good.ann);
  put(good.vera);
  // Read before hers, with her fingerprint, and not signed.
  put({ ...good.ann, name: 'APC-0000', signature: null });
  await start();
  t.deepEqual(await tries(ann.token), IN, "a copy can't shut a person out");
  t.deepEqual(await tries(vera.token), IN);
});

test('365 http: one from before they were signed', async (t) => {
  const good = rowOf(ann.id);
  await stop();
  sql((db) =>
    db.exec("delete from ApproverCredential where name = 'APC-0000'")
  );
  put({ ...good, keyId: null, signature: null });
  await start();
  const got = await call('GET', '/api/approvals', ann.token);
  t.equal(got.status, 401);
  t.match(JSON.stringify(got.json), /Ask the owner for a new sign-in/);

  // Unrelated acts sign nothing of it.
  const tom = await make('approver', 'Tom Synthetic');
  await call('POST', `/api/approvals/credentials/${tom.id}/revoke`, owner, act);
  t.equal(rowOf(ann.id).signature, null, 'another one made and revoked');
  t.ok(isOut(await tries(ann.token)));

  // The way out: revoked, and a new one made under the same name.
  const revoked = await call(
    'POST',
    `/api/approvals/credentials/${ann.id}/revoke`,
    owner,
    act
  );
  t.equal(revoked.status, 200, JSON.stringify(revoked.json));
  // The made-up one has that name too: it goes with it.
  await call('POST', '/api/approvals/credentials/APC-0800/revoke', owner, act);
  const old = ann.token;
  ann = await make('approver', 'Ann Synthetic');
  t.deepEqual(await tries(ann.token), IN, 'the new one counts');
  t.notDeepEqual(await tries(old), IN, "the old one doesn't");
});

test('365 http: a revoked one put back stays out', async (t) => {
  const bob = await make('approver', 'Bob Synthetic');
  const live = rowOf(bob.id);
  await call('POST', `/api/approvals/credentials/${bob.id}/revoke`, owner, act);
  await stop();
  put(live);
  await start();
  const got = await tries(bob.token);
  t.ok(
    got.every((x) => /^401 approver_token_invalid$/.test(x)),
    got.join(', ')
  );
});

test("365 http: after the owner's key is replaced", async (t) => {
  await stop();
  await start(KEY_B);
  t.ok(isOut(await tries(ann.token)), 'an approver needs a new one');
  t.ok(isOut(await tries(vera.token)), 'so does a viewer');
  t.equal(codeOf(await call('GET', '/api/session')), '200', 'the owner is in');
  await stop();
  await start(KEY_A);
  t.deepEqual(await tries(ann.token), IN, 'with the first key it counts');
});

test('365 http: two companies, each with its own key', async (t) => {
  // A company in memory beside the one the server opened.
  const beside = await company();
  const mine = await makeCredential(
    beside.fyo,
    { kind: 'approver', fullName: 'Lou Synthetic' },
    beside.who
  );
  process.env.PACIOLI_APPROVER_TOKEN = owner;
  registerCompany({
    id: 'acme',
    fyo: () => beside.fyo,
    approverToken: () => TOKEN,
    agentToken: () => 'agent-token-of-acme-365-0123456789abcdef',
  });
  try {
    const got = await call('GET', '/api/session', mine.token);
    t.equal(got.status, 200, JSON.stringify(got.json));
    t.equal(got.json.company?.id, 'acme', "by that company's key");
    t.deepEqual(await tries(ann.token), IN, "and by main's");
    // One that main's key signed, carried into the other file.
    await beside.knex('ApproverCredential').insert(rowOf(ann.id));
    t.equal(
      (await signInEndOf(beside.fyo, ann.id))?.code,
      'APPROVER_SIGN_IN_UNVERIFIED',
      'a row of another company'
    );
  } finally {
    unregisterCompany('acme');
    await beside.fyo.close();
  }
});

test.onFinish(() => {
  void stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
});
