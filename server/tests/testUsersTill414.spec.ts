/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 414 at the till: two cashiers who sign in with a name and a password
 * at one computer. Whoever signs out in the middle of the day leaves the next
 * one nothing: no session, no sale. Their own session waits for them, also in
 * another browser, and its batch names them. What the approver reads of the
 * sign-in it was opened with is what they read of a signed long key: nothing.
 * Made-up names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies } from '../companies';

type Any = any;
const KEY = 'users-till-414-approver-key-0123456789abcdef';
const AGENT = 'users-till-414-agent-key-0123456789abcdefghi';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-userstill414-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
let running: RunningServer;
let seq = 0;
async function call(method: string, p: string, token = '', body?: Any) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const wrote = (p: string, token: string, body: Any) =>
  call('POST', p, token, {
    idempotencyKey: `users-till-414-${++seq}-abcdefgh`,
    ...body,
  });
const till = (token: string, p: string, body: Any) =>
  wrote(`/api/till/sessions${p}`, token, body);
const sale = {
  customer: 'Walk-in',
  lines: [{ item: 'Service', quantity: 1, rate: '100' }],
  payments: [{ method: 'Cash', amount: '100' }],
};
const signIn = async (name: string, password: string, newPassword?: string) =>
  (await call('POST', '/api/sign-in', '', { name, password, newPassword })).json
    .token as string;
const signOut = (token: string) =>
  call('POST', '/api/my-sign-in/sign-out', token, {});
const sessionsOf = async (token: string) =>
  (await call('GET', '/api/view/till-sessions', token)).json.sessions as Any[];

test('414 till: setup', async (t) => {
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    KEY,
    AGENT,
  ];
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Sample Cafe', country: 'United States' },
  });
  const fyo = companies()
    .find((c) => c.id === 'main')!
    .fyo()!;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup'],
  })) as Any[];
  const tool = (name: string, input: Any) =>
    wrote(`/api/agent-tools/${name}`, AGENT, {
      agentId: 'users-till-agent',
      reason: 'setup',
      ...input,
    });
  await tool('create_party', {
    name: 'Walk-in',
    role: 'Customer',
    defaultAccount: 'Debtors',
  });
  const item = await tool('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: accounts.find((a) => !a.isGroup && a.rootType === 'Expense')
      ?.name,
    tax: null,
  });
  t.equal(item.status, 200, JSON.stringify(item.json).slice(0, 160));
});

let lanBatch = '';
test('414 till: signed out in the middle of the day', async (t) => {
  const people: Record<string, { id: string; password: string }> = {};
  const first: Record<string, string> = {};
  for (const name of ['Lan Sample', 'Vy Sample']) {
    const { json } = await call('POST', '/api/users', KEY, {
      ...act,
      kind: 'cashier',
      fullName: name,
    });
    people[name] = { id: json.signIn, password: `a till of ${name} at noon` };
    first[name] = await signIn(name, json.passphrase, people[name].password);
    t.ok(first[name], `${name} is in`);
  }
  const lan = first['Lan Sample'];
  const vy = first['Vy Sample'];
  const opened = await till(lan, '', {
    openingCount: [{ denomination: '100', count: 1 }],
  });
  const session = opened.json.session?.name as string;
  t.ok(session, JSON.stringify(opened.json).slice(0, 160));
  t.equal((await till(lan, `/${session}/sales`, sale)).status, 200);
  t.equal((await signOut(lan)).status, 200);
  t.equal(
    (await till(lan, `/${session}/sales`, sale)).status,
    401,
    'signed out: the key it had sells no more'
  );

  t.deepEqual(await sessionsOf(vy), [], 'the next one finds no session');
  for (const [p, body] of [
    ['/sales', sale],
    ['/close-preview', { closingCount: [] }],
    ['/close', { closingCount: [] }],
  ] as const) {
    const { status, json } = await till(vy, `/${session}${p}`, body);
    t.deepEqual(
      [status, json.error?.code ?? json.code],
      [403, 'SESSION_NOT_YOURS'],
      `not theirs: ${p}`
    );
  }
  t.equal(
    (await call('GET', `/api/view/till-sessions/${session}`, vy)).status,
    403,
    'nor what was sold'
  );

  const back = await signIn('Lan Sample', people['Lan Sample'].password);
  t.deepEqual(
    (await sessionsOf(back)).map((s) => s.name),
    [session],
    'back, in another browser: it waited'
  );
  t.equal((await till(back, `/${session}/sales`, sale)).status, 200);
  const closed = await till(back, `/${session}/close`, {
    closingCount: [{ denomination: '100', count: 3 }],
    cashOut: null,
  });
  const batch = closed.json.batch?.id as string;
  t.ok(batch, JSON.stringify(closed.json).slice(0, 200));
  lanBatch = batch;

  const { id } = people['Lan Sample'];
  const seen = (await call('GET', `/api/approvals/${batch}`, KEY)).json
    .batch as Any;
  t.equal(seen.draftedBy, `cashier:${id}`, 'the batch names who sold');
  t.equal(seen.openedWith, undefined, 'and nothing about the sign-in');
  for (const [tool, input, found] of [
    ['list_till_sessions', {}, (j: Any) => j.sessions?.[0]],
    ['get_batch_approval', { id: batch }, (j: Any) => j.batch ?? j],
  ] as const) {
    const { status, json } = await call(
      'POST',
      `/api/agent-tools/${tool}`,
      AGENT,
      input
    );
    const said = JSON.stringify(json);
    t.equal(status, 200, said.slice(0, 160));
    t.equal(found(json.result ?? json)?.openedWith, undefined, tool);
    t.ok(said.includes(id), 'an agent reads whose it is');
    t.notOk(
      said.includes(people['Vy Sample'].id) || /SIB-|SignInBrowser/.test(said),
      'not the next one’s, and nothing of a browser'
    );
  }
});

test('414 till: a session’s batch, approved before a forgotten password, waits for the owner and then posts (Lead, U3.1 point 3)', async (t) => {
  const made = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'approver',
    fullName: 'Hanh Sample',
  });
  const id = made.json.signIn as string;
  const waiting = (token: string) =>
    call('GET', '/api/my-sign-in/waiting', token);
  const yes = async (token: string) =>
    call('POST', `/api/users/${id}/tap-yes`, KEY, {
      ...act,
      number: (await waiting(token)).json.number,
    });
  const hanh = await signIn(
    'Hanh Sample',
    made.json.passphrase,
    'hanh at the till by noon'
  );
  t.equal((await yes(hanh)).status, 200, 'Hanh: Yes');
  // Lan's session, closed above: its batch waits for a decision.
  const batch = lanBatch;
  t.ok(batch, 'a till session’s batch');
  const approved = await call('POST', `/api/approvals/${batch}/decide`, hanh, {
    reason: 'synthetic',
    decision: 'approve',
  });
  t.equal(approved.status, 200, JSON.stringify(approved.json).slice(0, 200));
  const given = await call('POST', `/api/users/${id}/passphrase`, KEY, act);
  t.equal(given.status, 200, 'Hanh forgot: a new passphrase');
  // A till's batch is posted from the page, as a person made its drafts.
  const submit = () =>
    call('POST', `/api/approvals/${batch}/post`, KEY, {
      postedBy: 'Sample Owner',
    });
  const refused = await submit();
  t.deepEqual(
    [refused.status, refused.json.error?.code ?? refused.json.code],
    [409, 'APPROVAL_WAITS_FOR_OWNER'],
    `the session’s batch waits: ${JSON.stringify(refused.json).slice(0, 200)}`
  );
  const back = await signIn(
    'Hanh Sample',
    given.json.passphrase,
    'hanh again at the till'
  );
  t.equal((await yes(back)).status, 200, 'Hanh again: Yes');
  const posted = await submit();
  t.equal(
    posted.status,
    200,
    `then it posts: ${JSON.stringify(posted.json).slice(0, 200)}`
  );
});

test('414 till: end', async (t) => {
  await running.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
