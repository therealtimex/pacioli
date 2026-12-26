/**
 * Issue 398, the first of two releases: the owner's key signs a cashier's
 * sign-in when it is made and when it is revoked, and the owner reads whose
 * are old. An old one still opens the till; a recorded revoke counts, whatever
 * the row says. Rows are changed in the file while Pacioli is stopped.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { recordedRevokes } from 'agent-tools/signInRow';
import { companies } from 'server/companies';
import test from 'tape';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cashiers398-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const KEY = 'approver-token-for-cashiers-398-0123456789';
const NEW_KEY = 'another-approver-token-cashiers-398-012345';
const AGENT = 'agent-token-for-cashiers-398-0123456789abc';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;

type Json = Record<string, any>;
async function call(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Json };
}
const codeOf = ({ json }: { json: Json }) => json.error?.code ?? json.code;
const act = { approverId: 'owner-1', reason: 'issue 398 test' };
const make = (fullName: string, more: Json = {}, key = KEY) =>
  call('POST', '/api/till/cashiers', key, { ...act, fullName, ...more });
const revoke = (id: string, key = KEY) =>
  call('POST', `/api/till/cashiers/${id}/revoke`, key, act);
const listed = async (key = KEY) =>
  (await call('GET', '/api/till/cashiers', key)).json.cashiers as Json[];
const opens = async (token: string) =>
  (await call('GET', '/api/session', token)).status;
const contextOf = async () => {
  const { json } = await call(
    'POST',
    '/api/agent-tools/get_company_context',
    AGENT,
    {}
  );
  return (json.result ?? json).oldCashierSignIns as Json | undefined;
};

const start = async () => {
  running = await startServer({ port: 0, dbPath, newCompany: {} });
};
/** Changes the file as somebody who can write to it, while it is closed. */
async function inFile(change: (db: Database.Database) => void) {
  await running.close();
  const db = new Database(dbPath);
  change(db);
  db.close();
  await start();
}
const stored = (id: string): Json => {
  const db = new Database(dbPath, { readonly: true });
  const row = db.prepare('select * from TillCashier where name = ?').get(id);
  db.close();
  return row as Json;
};

const people: Record<string, { id: string; token: string }> = {};
async function made(name: string, more: Json = {}) {
  const { status, json } = await make(name, more);
  if (status !== 200) throw new Error(`${name}: ${JSON.stringify(json)}`);
  people[name] = { id: json.cashier.id, token: json.token };
  return people[name];
}
const makeNew = async (key = KEY) =>
  Object.fromEntries(
    (await listed(key)).map((c) => [c.fullName, c.makeNew ?? null])
  );

test('398: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Cửa Hàng Mẫu', country: 'Vietnam' },
  });
  for (const name of ['Lan', 'Minh', 'Hoa', 'Tú']) await made(name);
  t.equal((await listed()).length, 4);
});

test('398: a new sign-in is signed, and signed again when it is revoked', async (t) => {
  const row = stored(people.Lan.id);
  t.ok(/^[0-9a-f]{64}$/.test(row.signature) && row.keyId, 'signed when made');
  const before = (await listed())[0];
  t.notOk(
    'signature' in before || 'keyId' in before || 'tokenDigest' in before,
    'the list has no digest and no signature'
  );
  t.deepEqual(await makeNew(), { Lan: null, Minh: null, Hoa: null, Tú: null });
  t.equal(await contextOf(), undefined, 'the agent reads of nothing to do');

  const bye = await made('Tạm');
  const was = stored(bye.id).signature;
  t.equal((await revoke(bye.id)).status, 200);
  t.notEqual(stored(bye.id).signature, was, 'signed as it is after the revoke');
});

test('398: old and changed rows are named, and still open the till', async (t) => {
  await inFile((db) => {
    const set = (sql: string, id: string) =>
      db.prepare(`update TillCashier set ${sql} where name = ?`).run(id);
    set('signature = null, keyId = null', people.Lan.id);
    set("fullName = 'Minh Khác'", people.Minh.id);
    set("keyId = '0123456789abcdef'", people.Hoa.id);
  });
  t.deepEqual(
    await makeNew(),
    {
      Lan: 'none',
      'Minh Khác': 'changed',
      Hoa: 'earlierKey',
      Tú: null,
      Tạm: null,
    },
    'without a signature, changed after it, with another key, as it was made'
  );
  t.deepEqual(
    await Promise.all(
      ['Lan', 'Minh', 'Hoa', 'Tú'].map((n) => opens(people[n].token))
    ),
    [200, 200, 200, 200],
    'nobody is locked out by this version'
  );
  const told = await contextOf();
  t.deepEqual(
    [
      told?.cashiers.map((c: Json) => c.fullName),
      told?.stillOpenTheTill,
      /^20\d\d-\d\d-\d\d$/.test(told?.until),
    ],
    [['Lan', 'Minh Khác', 'Hoa'], true, true],
    'the agent reads whose, that they still open the till, and until when'
  );
});

test('398: a revoke emptied in the file stays a revoke', async (t) => {
  const { id, token } = people['Tạm'];
  t.equal(await opens(token), 401, 'control: refused while the row says so');
  await inFile((db) =>
    db
      .prepare(
        'update TillCashier set revokedAt = null, revokedBy = null, revokeReason = null where name = ?'
      )
      .run(id)
  );
  t.equal(await opens(token), 401, 'refused by the recorded revoke');
  const row = (await listed()).find((c) => c.id === id)!;
  t.deepEqual(
    [!!row.revokedAt, row.revokedBy, row.revokeReason, row.makeNew],
    [true, 'owner-1', act.reason, undefined],
    'listed as revoked, by whom and why'
  );
  const again = await revoke(id);
  t.deepEqual([again.status, codeOf(again)], [409, 'cashier_revoked']);
});

test('398: a new sign-in in the place of the old one, in one go', async (t) => {
  const old = people.Lan;
  const other = await make('Lan', { replaces: people.Hoa.id });
  const none = await make('Lan', { replaces: 'CSH-00000000' });
  const gone = await make('Tạm', { replaces: people['Tạm'].id });
  t.deepEqual(
    [other, none, gone].map((r) => [r.status, codeOf(r)]),
    Array(3).fill([400, 'cashier_replaces']),
    "somebody else's, an unknown one, a revoked one: refused"
  );
  t.deepEqual(
    [await opens(old.token), (await listed()).length],
    [200, 5],
    'and nothing was changed'
  );

  const fresh = await made('Lan', { replaces: old.id });
  t.deepEqual(
    [await opens(old.token), await opens(fresh.token)],
    [401, 200],
    'the old one ends as the new one begins'
  );
  const rows = await listed();
  t.deepEqual(
    [old.id, fresh.id].map((id) => {
      const c = rows.find((r) => r.id === id)!;
      return [!!c.revokedAt, c.makeNew ?? null];
    }),
    [
      [true, null],
      [false, null],
    ],
    'the old one is revoked, the new one signed'
  );
});

const agentTool = (name: string, input: Json) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, input);
let calls = 0;
const once = () => `cashiers-398-call-${String(++calls).padStart(8, '0')}`;
const till = (token: string, p: string, body: Json) =>
  call('POST', `/api/till/sessions${p}`, token, {
    idempotencyKey: once(),
    ...body,
  });

test('398: what an approver reads about the sign-in of a session that waits', async (t) => {
  const companyFyo = companies()
    .find((c) => c.id === 'main')!
    .fyo()!;
  const { db } = companyFyo;
  const account = async (accountNumber: string) =>
    (
      (await db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      })) as Json[]
    )[0].name as string;
  const by = { agentId: 'agent-398', reason: 'issue 398 test' };
  await agentTool('create_party', {
    ...by,
    idempotencyKey: once(),
    name: 'Khách Mẫu',
    role: 'Customer',
    defaultAccount: await account('131'),
  });
  await agentTool('create_item', {
    ...by,
    idempotencyKey: once(),
    name: 'Dịch Vụ Mẫu',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await account('5111'),
    expenseAccount: await account('632'),
    tax: null,
  });
  const { id, token } = people.Lan;
  const opened = await till(token, '', {
    openingCount: [{ denomination: '100000', count: 1 }],
  });
  const session = opened.json.session?.name as string;
  t.ok(session, `opened ${JSON.stringify(opened.json).slice(0, 160)}`);

  const listedAs = async (key: string) =>
    (
      (await call('GET', '/api/view/till-sessions', key)).json
        .sessions as Json[]
    ).find((s) => s.name === session)?.openedWith as Json | undefined;
  t.equal(await listedAs(KEY), undefined, 'nothing about a signed one');
  t.equal(
    (await listed()).find((c) => c.id === id)?.openSession,
    session,
    'the Cashiers page knows of the open session'
  );

  const row = stored(id);
  const back = {
    name: id,
    signature: row.signature,
    keyId: row.keyId,
    fullName: row.fullName,
    revokedAt: null,
  };
  const at = (await db.getAllRaw('TillSession', {
    fields: ['openedAt'],
    filters: { name: session },
  })) as { openedAt: string }[];
  const opening = new Date(at[0].openedAt).getTime();
  const iso = (ms: number) => new Date(ms).toISOString();
  const why = async (change: Json) => {
    await db.update('TillCashier', { ...back, ...change });
    const said = await listedAs(KEY);
    await db.update('TillCashier', back);
    return said?.why ?? null;
  };
  t.equal(await why({ signature: null, keyId: null }), 'none');
  t.equal(await why({ keyId: '0123456789abcdef' }), 'earlierKey');
  t.equal(await why({ fullName: 'Lan Khác' }), 'changed');
  const early = { signature: null, revokedAt: iso(opening - 60_000) };
  t.equal(await why(early), 'revokedBefore');
  t.equal(
    await why({ signature: null, revokedAt: iso(opening + 60_000) }),
    'none',
    'revoked after it was opened: no strong words'
  );
  t.equal(
    await why({ signature: null, revokedAt: 'no time' }),
    'revokedBefore',
    'at a time that nobody can read: as before'
  );
  await db.update('TillSession', { name: session, cashierLogin: null });
  t.equal(await listedAs(KEY), undefined, 'the owner’s own session');
  await db.update('TillSession', { name: session, cashierLogin: id });

  // A session made up in the file, opened long after the recorded revoke.
  const bye = people['Tạm'].id;
  await db.update('TillSession', { name: session, cashierLogin: bye });
  await db.update('TillCashier', {
    name: bye,
    revokedAt: iso(opening + 3_600_000),
  });
  t.equal(
    (await listedAs(KEY))?.why,
    'changed',
    'a revoke moved later in the row no longer fits its signature'
  );
  await db.update('TillCashier', { name: bye, signature: null, keyId: null });
  t.equal(
    (await listedAs(KEY))?.why,
    'revokedBefore',
    'and without one, the recorded revoke counts'
  );
  const acts = async () =>
    (await db.getAllRaw('ApproverAction', {
      filters: { action: 'cashier_revoke' },
      fields: ['*'],
    })) as Json[];
  const act0 = (await acts()).find((a) => String(a.detail).includes(bye))!;
  const later = (n: number, more: Json = {}) =>
    db.insert('ApproverAction', {
      ...act0,
      name: `made-up-398-${n}`,
      created: iso(opening + n * 3_600_000),
      ...more,
    });
  await later(2);
  t.equal(
    (await listedAs(KEY))?.why,
    'revokedBefore',
    'a later one made up in the file moves nothing'
  );
  const sign = {
    action: 'credential_revoke',
    detail: '{"credential":"APC-9"}',
  };
  await later(3, sign);
  await later(4, sign);
  t.equal(
    (await recordedRevokes(companyFyo)).get('APC-9'),
    iso(opening + 3 * 3_600_000),
    "so with an approver's (issue 365)"
  );
  await db.update('TillSession', { name: session, cashierLogin: id });

  const sold = await till(token, `/${session}/sales`, {
    customer: 'Khách Mẫu',
    lines: [{ item: 'Dịch Vụ Mẫu', quantity: 1, rate: '50000' }],
    payments: [{ method: 'Cash', amount: '50000' }],
    expectedGrandTotal: '50000',
  });
  t.equal(sold.status, 200, JSON.stringify(sold.json).slice(0, 160));
  const closed = await till(token, `/${session}/close`, {
    closingCount: [
      { denomination: '100000', count: 1 },
      { denomination: '50000', count: 1 },
    ],
  });
  const batch = closed.json.batch?.id as string;
  t.ok(batch, `closed ${JSON.stringify(closed.json).slice(0, 160)}`);
  const seen = async () => {
    const { json } = await call('GET', `/api/approvals/${batch}`, KEY);
    return json.batch as Json;
  };
  const signed = await seen();
  t.equal(signed.openedWith, undefined, 'nothing about a signed one');
  await db.update('TillCashier', { name: id, signature: null, keyId: null });
  const old = await seen();
  t.deepEqual(
    [old.openedWith, old.batchHash === signed.batchHash, old.integrity.ok],
    [{ cashier: id, fullName: 'Lan', why: 'none' }, true, true],
    'a note, outside what is signed'
  );
  t.notOk(await listedAs(token), 'a cashier’s own list says nothing');

  // Pacioli advises to revoke a changed one: its session must still say so.
  const everywhere = async () => {
    const { json } = await agentTool('get_batch_approval', { id: batch });
    const said = ((json.result ?? json).batch ?? json.result ?? json) as Json;
    return [await seen(), await listedAs(KEY), said].map((x) => {
      const note = (x?.openedWith ?? x) as Json | undefined;
      return note?.why ?? null;
    });
  };
  for (const [state, change] of Object.entries({
    signed: {},
    none: { signature: null, keyId: null },
    earlierKey: { keyId: '0123456789abcdef' },
    changed: { madeBy: 'somebody else' },
  }))
    for (const way of ['revoked', 'made new']) {
      const name = `Ca ${state} ${way}`;
      const theirs = (await made(name)).id;
      await db.update('TillCashier', { name: theirs, ...change });
      await db.update('TillSession', { name: session, cashierLogin: theirs });
      const said = Array(3).fill(state === 'signed' ? null : state);
      t.deepEqual(await everywhere(), said, `${state}: before`);
      const done =
        way === 'revoked'
          ? await revoke(theirs)
          : await make(name, { replaces: theirs });
      t.equal(done.status, 200, `${state}: ${way}`);
      t.ok(stored(theirs).revokedAt, 'its row says so');
      t.deepEqual(await everywhere(), said, `${state}: ${way}, and still said`);
      t.equal(
        codeOf(await revoke(theirs)),
        'cashier_revoked',
        'it stays revoked'
      );
      if (way === 'made new') await revoke(done.json.cashier.id);
    }
  await db.update('TillSession', { name: session, cashierLogin: id });

  const decided = await call('POST', `/api/approvals/${batch}/decide`, KEY, {
    ...act,
    decision: 'approve',
    approverKind: 'human',
  });
  t.equal(decided.status, 200, JSON.stringify(decided.json).slice(0, 200));
  t.equal((await seen()).openedWith, undefined, 'only while it waits');
  await db.update('TillCashier', back);
});

test('398: a session that names no sign-in; and one that is posted', async (t) => {
  const why = async (change: string) => {
    await inFile((db) => {
      db.pragma('foreign_keys = OFF');
      db.prepare(`update TillSession set ${change}`).run();
    });
    const { json } = await call('GET', '/api/view/till-sessions', KEY);
    return (json.sessions as Json[]).map((s) => s.openedWith ?? null);
  };
  t.deepEqual(await why("cashierLogin = 'CSH-0000dead'"), [
    { cashier: 'CSH-0000dead', fullName: 'Lan', why: 'unknown' },
  ]);
  t.deepEqual(await why("status = 'posted'"), [null], 'only while it waits');
});

test('398: the key replaced: all are to be made new, and still open the till', async (t) => {
  await running.close();
  process.env.PACIOLI_APPROVER_TOKEN = NEW_KEY;
  await start();
  const live = (await listed(NEW_KEY)).filter((c) => !c.revokedAt);
  t.equal(live.length, 4);
  t.ok(
    live.every((c) => c.makeNew),
    'each live one'
  );
  t.equal(await opens(people.Tú.token), 200);
});

test('398: cleanup', async (t) => {
  await running.close();
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
  ] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
