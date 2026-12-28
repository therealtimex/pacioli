/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 414 U3.1: an approver who signs in with a name and a password, through
 * the server. Their first sign-in shows four digits; until the owner says, by
 * comparing them, that it is them, their browser opens one answer only:
 * whether it still waits. Yes is bound to the number the owner was shown; No
 * ends the password and the browser; nobody answering in 24 hours ends it too.
 * The number is on their screen and on the owner's page, nowhere else.
 * Made-up names only (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { decisionSignatureOf, rowToApproval } from 'agent-tools/approvals';
import { toAgentToolError, httpStatusFor } from 'agent-tools/errors';
import { PostingRefusedError } from 'models/posting/gate';
import { RunningServer, startServer } from 'server/app';
import { companyFyo } from '../companies';
import test from 'tape';
import { Router } from '../http';
import { registerRoutes } from '../routes';

type Any = any;
const KEY = 'tap-414-approver-key-0123456789abcdefghijklmn';
const AGENT = 'tap-414-agent-key-0123456789abcdefghijklmnopq';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-tap414-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
const PASSWORD = 'lanterns over the quiet harbour';
const HOUR = 3_600_000;

let running: RunningServer | null = null;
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
  let json: Any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // The page itself.
  }
  const code = String(json?.error?.code ?? json?.code ?? '');
  const reason = json?.error?.details?.reason ?? json?.details?.reason;
  return { status: res.status, json, text, code, reason };
}
const make = (fullName: string) =>
  call('POST', '/api/users', KEY, { ...act, kind: 'approver', fullName });
const signIn = (name: string, password: string, newPassword?: string) =>
  call('POST', '/api/sign-in', '', { name, password, newPassword });
const waits = (token: string) => call('GET', '/api/my-sign-in/waiting', token);
const tap = (id: string, what: 'tap-yes' | 'tap-no', number: unknown) =>
  call('POST', `/api/users/${id}/${what}`, KEY, { ...act, number });
const user = async (id: string): Promise<Any> =>
  (await call('GET', '/api/users', KEY)).json.users.find(
    (u: Any) => u.signIn === id
  );
/** The numbers that the file still holds, as another program reads it. */
const numbersInFile = (): string[] => {
  const file = new BetterSQLite3(dbPath, { readonly: true });
  try {
    return (
      file
        .prepare(
          'select checkNumber from SignInUser where checkNumber is not null'
        )
        .all() as { checkNumber: string }[]
    ).map((r) => String(r.checkNumber));
  } finally {
    file.close();
  }
};
/** The owner's log of acts, each with its detail as an object. */
async function actsLike(action: string, name: string): Promise<Any[]> {
  const { json } = await call('GET', '/api/approvals/actions', KEY);
  return ((json?.actions ?? []) as Any[])
    .map((a) => ({
      ...a,
      detail:
        typeof a.detail === 'string' ? JSON.parse(a.detail) : a.detail ?? {},
    }))
    .filter((a) => a.action === action && a.detail.fullName === name);
}
async function later<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const now = Date.now;
  Date.now = () => now() + ms;
  try {
    return await work();
  } finally {
    Date.now = now;
  }
}
/** An approver made, and signed in for the first time with their password. */
async function firstSignIn(name: string) {
  const made = await make(name);
  const { signIn: id, passphrase } = made.json;
  const inside = await signIn(name, passphrase, PASSWORD);
  return { made, id, inside, token: inside.json?.token as string };
}

test('414 tap: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Tap Co', country: 'Vietnam' },
  });
  t.ok(running);
});

test('414 tap: an approver signs in, and waits with four digits', async (t) => {
  const { made, id, inside, token } = await firstSignIn('Lan Sample');
  t.equal(made.status, 201, made.text.slice(0, 160));
  t.ok(/^APC-/.test(id), 'an approver’s own sign-in');
  t.equal(inside.status, 200, inside.text.slice(0, 160));
  t.ok(token.startsWith('pacioli-approver-'), 'an approver’s browser key');
  const w = await waits(token);
  t.equal(w.status, 200);
  t.deepEqual(
    [w.json.waits, w.json.why, w.json.name, w.json.company],
    [true, 'tap', 'Lan Sample', 'Synthetic Tap Co']
  );
  t.ok('owner' in w.json, 'and who confirms, null when not recorded');
  t.ok(/^\d{4}$/.test(w.json.number), 'four digits');
  const page = await call('GET', `/api/users/${id}/tap`, KEY);
  t.deepEqual(
    [page.status, page.json.number, page.json.name],
    [200, w.json.number, 'Lan Sample'],
    'the owner’s page shows the same number'
  );
  const list = await call('GET', '/api/users', KEY);
  t.notOk(
    list.text.includes(`"${String(w.json.number)}"`),
    'the list of users doesn’t show it'
  );
  // Field by field: four digits can stand in a date by chance.
  const { json: log } = await call('GET', '/api/approvals/actions', KEY);
  const valuesOf = (v: unknown): unknown[] =>
    v && typeof v === 'object'
      ? Object.values(v).flatMap(valuesOf)
      : typeof v === 'string' && v.startsWith('{')
      ? valuesOf(JSON.parse(v))
      : [v];
  t.notOk(
    valuesOf(log?.actions ?? []).includes(w.json.number),
    'no act holds it before the answer'
  );
  t.equal(
    (await waits(KEY)).status,
    401,
    'the owner’s key waits for nothing here'
  );
});

test('414 tap: the waiting browser opens nothing else, at any route', async (t) => {
  const { token } = await firstSignIn('Binh Sample');
  const router = new Router();
  registerRoutes(router);
  const wrong: string[] = [];
  let asked = 0;
  for (const { method, pattern } of router.routes) {
    if (!pattern.startsWith('/api/') || pattern.startsWith('/api/agent-tools'))
      continue;
    // Routes of no company: the sign-in itself, and the one question.
    if (/^\/api\/(health|setup|sign-in|my-sign-in\/waiting)/.test(pattern))
      continue;
    asked++;
    const at = pattern.replace(/:\w+/g, 'none');
    const { status, code } = await call(
      method,
      at,
      token,
      method === 'GET' || method === 'HEAD' ? undefined : {}
    );
    if (method === 'HEAD') continue;
    if (status !== 403 || !/^approver_not_confirmed$/i.test(code))
      wrong.push(`${method} ${pattern}: ${status} ${code}`);
  }
  t.deepEqual(wrong, [], `${asked} routes refuse it`);
});

test('414 tap: Yes is bound to the number shown', async (t) => {
  const { id, token } = await firstSignIn('Chi Sample');
  const { number } = (await waits(token)).json;
  const other = String((Number(number) + 1) % 10_000).padStart(4, '0');
  const wrongNumber = await tap(id, 'tap-yes', other);
  t.deepEqual(
    [wrongNumber.status, wrongNumber.reason],
    [409, 'changed'],
    'another number: refused'
  );
  t.equal((await tap(id, 'tap-yes', undefined)).status, 409, 'no number');
  t.equal((await waits(token)).json.waits, true, 'and it still waits');
  const seen = await call('POST', `/api/users/${id}/confirm`, KEY, act);
  t.deepEqual(
    [seen.status, seen.reason],
    [409, 'tap'],
    '"Seen" doesn’t answer an approver'
  );

  const yes = await tap(id, 'tap-yes', number);
  t.equal(yes.status, 200, yes.text.slice(0, 160));
  const w = await waits(token);
  t.deepEqual([w.status, w.json.waits], [200, false], 'it waits no longer');
  t.notOk(numbersInFile().includes(number), 'the number is gone from the file');
  t.equal(
    (await call('GET', '/api/session', token)).status,
    200,
    'and the browser opens'
  );
  t.equal(
    (await call('GET', `/api/users/${id}/tap`, KEY)).status,
    409,
    'nothing left to answer'
  );
  const again = await tap(id, 'tap-yes', number);
  t.equal(again.status, 409, 'a second Yes changes nothing');
  const yesAct = await actsLike('user_confirm', 'Chi Sample');
  t.equal(yesAct.length, 1, 'one act');
  const detail = yesAct[0]?.detail ?? {};
  t.deepEqual(
    [detail.role, detail.signIn, typeof detail.keyId, detail.seen],
    ['approver', id, 'string', undefined],
    'it names the role, the sign-in and the key'
  );
  t.notOk('secretHash' in detail, 'and only a digest of the password’s hash');
});

test('414 tap: No ends the password and the browser', async (t) => {
  const { id, token } = await firstSignIn('Dung Sample');
  const { number } = (await waits(token)).json;
  const no = await tap(id, 'tap-no', number);
  t.equal(no.status, 200, no.text.slice(0, 160));
  t.equal((await waits(token)).status, 401, 'the browser is out');
  t.equal(
    (await signIn('Dung Sample', PASSWORD)).status,
    401,
    'the password ends'
  );
  t.equal((await user(id)).password, 'none', 'Users offers a new passphrase');
  const [ended] = await actsLike('user_end', 'Dung Sample');
  t.equal(ended?.detail.isNotThem, true, 'not them');
});

test('414 tap: without an answer in 24 hours it ends by itself', async (t) => {
  const { id, token } = await firstSignIn('Em Sample');
  const { number } = (await waits(token)).json;
  await later(23 * HOUR, async () => {
    t.equal((await waits(token)).json.waits, true, 'within the day it waits');
    t.deepEqual(
      [(await user(id)).waits?.why, (await user(id)).waits?.isLate],
      ['tap', false],
      'Users: it waits for the tap'
    );
    t.equal(
      (await call('GET', `/api/users/${id}/tap`, KEY)).json.number,
      number,
      'and the owner can answer'
    );
  });
  await later(25 * HOUR, async () => {
    t.equal((await waits(token)).status, 401, 'after it the browser is out');
    const late = await tap(id, 'tap-yes', number);
    t.deepEqual(
      [late.status, late.reason],
      [409, 'late'],
      'a late Yes changes nothing, and says why'
    );
    // 339177b3's S3-2: Home and Users say that it ended, from this.
    t.deepEqual(
      [(await user(id)).waits?.why, (await user(id)).waits?.isLate],
      ['tap', true],
      'Users: it ended, nobody answered'
    );
  });
  t.equal(
    (await waits(token)).status,
    200,
    'the clock, not the test, ended it'
  );
});

let seq = 0;
const tool = (name: string, input: object) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `tap414-${++seq}`,
    agentId: 'tap414-agent',
    reason: 'synthetic',
    ...input,
  });
/** An agent's read: its input alone. */
const read = (name: string, input: object) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, input);
/** A draft entry and its approval asked for. */
async function asked(): Promise<{ name: string; id: string }> {
  const amount = String(100 + ++seq);
  const made = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `synthetic ${seq}`,
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  const name = made.json?.result?.name as string;
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  return { name, id: req.json?.result?.approval?.id as string };
}
const approve = (token: string, id: string) =>
  call('POST', `/api/approvals/${id}/decide`, token, {
    ...(token === KEY ? act : { reason: 'synthetic' }),
    decision: 'approve',
  });
const submit = (name: string) =>
  tool('submit_document', { schemaName: 'JournalEntry', name });
const statusOf = async (id: string) =>
  (await call('GET', `/api/approvals/${id}`, KEY)).json?.approval as Any;
/** Confirmed: their browser's own number, tapped Yes. */
async function confirmed(id: string, token: string) {
  const number = (await waits(token)).json?.number as string;
  return tap(id, 'tap-yes', number);
}

test('414 tap: a role changed by hand in the file lets nobody in, either way (Lead 15:24Z)', async (t) => {
  // The browser's tag goes by the role in the file. That role is itself
  // signed in the person's sign-in row (credentialKind, signInRow.ts, issue
  // 365): changed by hand, that row's signature fails and the browser is
  // refused before its tag is read (with one tag for all, still refused).
  // Reaching the tag would need the row signed again, with the owner's key.
  const viewer = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'viewer',
    fullName: 'Vy Sample',
  });
  const v = await signIn('Vy Sample', viewer.json.passphrase, PASSWORD);
  const vToken = v.json?.token as string;
  t.equal((await call('GET', '/api/session', vToken)).status, 200, 'Vy is in');
  const other = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'viewer',
    fullName: 'Yen Sample',
  });
  const o = await signIn('Yen Sample', other.json.passphrase, PASSWORD);
  const oToken = o.json?.token as string;
  const a = await firstSignIn('Ba Sample');
  t.equal((await confirmed(a.id, a.token)).status, 200, 'Ba: Yes');
  t.equal((await call('GET', '/api/session', a.token)).status, 200, 'Ba is in');
  await inTheFile((file) => {
    const kind = file.prepare(
      'update ApproverCredential set credentialKind = ? where name = ?'
    );
    t.equal(kind.run('approver', viewer.json.signIn).changes, 1);
    t.equal(kind.run('viewer', a.id).changes, 1);
  });
  for (const [who, token] of [
    ['a viewer made an approver', vToken],
    ['an approver made a viewer', a.token],
  ] as const) {
    const r = await call('GET', '/api/session', token);
    t.deepEqual(
      [r.status, r.code],
      [401, 'sign_in_ended'],
      `${who}: refused (${r.text.slice(0, 120)})`
    );
  }
  t.equal(
    (await call('GET', '/api/session', oToken)).status,
    200,
    'the control: a viewer left as it was is still in after the same restart'
  );
});

test('414 tap: what a stranger approved lapses; a forgotten password keeps it', async (t) => {
  const p = await firstSignIn('Hoa Sample');
  t.equal((await confirmed(p.id, p.token)).status, 200, 'Yes');
  const [one, two] = [await asked(), await asked()];
  const delegate = await call(
    'POST',
    `/api/approvals/${one.id}/decide`,
    p.token,
    {
      reason: 'synthetic',
      approverKind: 'delegate',
      decision: 'approve',
    }
  );
  t.deepEqual(
    [delegate.status, delegate.code, (await statusOf(one.id))?.status],
    [403, 'FORBIDDEN', 'pending'],
    'never a Delegate in an approver’s browser: nothing decided (plan 9)'
  );
  t.ok(one.id && two.id, 'two approvals asked');
  const first = await approve(p.token, one.id);
  t.equal(
    first.status,
    200,
    `approved in her browser: ${first.text.slice(0, 300)}`
  );

  const notThem = await call('POST', `/api/users/${p.id}/passphrase`, KEY, {
    ...act,
    isNotThem: true,
  });
  t.equal(notThem.status, 200, notThem.text.slice(0, 160));
  const refused = await submit(one.name);
  t.deepEqual(
    [refused.status, refused.json?.code ?? refused.code],
    [428, 'APPROVAL_REQUIRED'],
    'what was approved there does not post: it lapsed'
  );
  const lapsed = await statusOf(one.id);
  t.deepEqual(
    [lapsed?.effectiveStatus, lapsed?.lapsed?.code],
    ['lapsed', 'APPROVER_BROWSER_ENDED'],
    'the approval says so, and what ended it'
  );

  const back = await signIn(
    'Hoa Sample',
    notThem.json.passphrase,
    PASSWORD + ' 2'
  );
  const token = back.json?.token as string;
  t.equal(
    (await waits(token)).json?.waits,
    true,
    'a new passphrase: the tap again'
  );
  t.equal((await confirmed(p.id, token)).status, 200, 'Yes again');
  t.equal((await approve(token, two.id)).status, 200, 'approved again');
  const forgot = await call('POST', `/api/users/${p.id}/passphrase`, KEY, act);
  t.equal(forgot.status, 200, 'forgot the password');
  const waiting = await submit(two.name);
  t.deepEqual(
    [waiting.status, waiting.json?.code],
    [409, 'APPROVAL_WAITS_FOR_OWNER'],
    'a forgotten password: it waits for the tap, it does not lapse'
  );
  t.equal((await statusOf(two.id))?.effectiveStatus, 'approved', 'not lapsed');
  // Gap 8 (plan 11): the agent is told who it waits for, and how to say it.
  const seen = await read('get_approval', { id: two.id });
  t.deepEqual(
    [
      seen.json?.result?.waitsForOwner?.approver,
      seen.json?.result?.waitsForOwner?.why,
      typeof seen.json?.result?.waitsForOwner?.since,
    ],
    ['Hoa Sample', 'tap', 'string'],
    'get_approval: waits for the owner, for Hoa'
  );
  t.equal(
    (await statusOf(two.id))?.waitsForOwner?.approver,
    'Hoa Sample',
    'the page’s view too'
  );
  const said = JSON.stringify(waiting.json);
  t.ok(
    said.includes("don't ask for approval again"),
    'the refusal tells the agent what to do'
  );
  const again = await signIn(
    'Hoa Sample',
    forgot.json.passphrase,
    PASSWORD + ' 3'
  );
  const number = String(
    (await waits(again.json?.token as string)).json?.number
  );
  t.match(number, /^\d{4}$/, 'the new browser’s number');
  const late = await read('get_approval', { id: two.id });
  t.deepEqual(
    [seen.status, late.status, waiting.status],
    [200, 200, 409],
    'read, and refused: each an answer to search'
  );
  t.notOk(
    [said, JSON.stringify(seen.json), JSON.stringify(late.json)].some(
      (x) => x.includes(`"${number}"`) || x.includes(` ${number}`)
    ),
    'never the number, to the agent'
  );
  t.equal(
    (await confirmed(p.id, again.json?.token as string)).status,
    200,
    'signed in anew, Yes'
  );
  const after = await read('get_approval', { id: two.id });
  t.equal(
    after.json?.result?.waitsForOwner,
    undefined,
    'confirmed: waits no more'
  );
  const posted = await submit(two.name);
  t.equal(posted.status, 200, `then it posts: ${posted.text.slice(0, 200)}`);
});

test('414 tap: an approver’s old key ended: refused, its approval lapses, the rules still trust them', async (t) => {
  const made = await call('POST', '/api/approvals/credentials', KEY, {
    ...act,
    kind: 'approver',
    fullName: 'Minh Sample',
  });
  t.equal(made.status, 201, made.text.slice(0, 160));
  const id = made.json.credential.id as string;
  const oldKey = made.json.token as string;
  const digestOf = () => {
    const file = new BetterSQLite3(dbPath, { readonly: true });
    try {
      return (
        file
          .prepare('select tokenDigest from ApproverCredential where name = ?')
          .get(id) as { tokenDigest: string }
      ).tokenDigest;
    } finally {
      file.close();
    }
  };
  const before = digestOf();
  const [byKey, byPassword] = [await asked(), await asked()];
  t.equal(
    (await approve(oldKey, byKey.id)).status,
    200,
    'approved with the old key'
  );

  const given = await call('POST', `/api/users/${id}/passphrase`, KEY, act);
  t.equal(given.status, 200, given.text.slice(0, 160));
  const inside = await signIn('Minh Sample', given.json.passphrase, PASSWORD);
  const browser = inside.json?.token as string;
  t.equal((await waits(browser)).json?.waits, true, 'waits for the tap');
  t.equal((await confirmed(id, browser)).status, 200, 'Yes');
  t.equal(
    (await approve(browser, byPassword.id)).status,
    200,
    'approved with the password'
  );
  t.equal(
    (await call('GET', '/api/approvals/whoami', oldKey)).status,
    200,
    'the old key goes on until it is ended'
  );

  const ended = await call('POST', `/api/users/${id}/end-old-key`, KEY, act);
  t.equal(ended.status, 200, ended.text.slice(0, 200));
  t.equal(digestOf(), before, 'the row keeps its digest: the rules know it');
  t.equal(
    (await call('GET', '/api/approvals/whoami', oldKey)).status,
    401,
    'the old key: refused'
  );
  t.equal(
    (await approve(oldKey, (await asked()).id)).status,
    401,
    'nor does it decide'
  );
  const refused = await submit(byKey.name);
  t.deepEqual(
    [refused.status, refused.json?.code],
    [428, 'APPROVAL_REQUIRED'],
    'what the old key approved does not post: it lapsed'
  );
  t.equal(
    (await statusOf(byKey.id))?.lapsed?.code,
    'APPROVER_KEY_ENDED',
    'ended by the end of the old key'
  );
  const posted = await submit(byPassword.name);
  t.equal(
    posted.status,
    200,
    `what the password approved posts: ${posted.text.slice(0, 200)}`
  );
  t.equal(
    (await call('GET', '/api/approvals/whoami', browser)).status,
    200,
    'the password’s browser goes on'
  );

  // Plan attack: the act taken out of the file; the list beside it still ends the key.
  await inTheFile((file) => {
    const gone = file
      .prepare(
        "delete from ApproverAction where action = 'own_key_end' and detail like ?"
      )
      .run(`%${id}%`);
    t.ok(gone.changes >= 1, 'the act is out of the file');
  });
  t.equal(
    (await call('GET', '/api/approvals/whoami', oldKey)).status,
    401,
    'without the act: the old key is still refused'
  );
  t.equal(
    (await call('GET', '/api/approvals/whoami', browser)).status,
    200,
    'and the password’s browser goes on'
  );
});

/** The server stopped, the file changed as somebody without the key would, started again. */
async function inTheFile(change: (file: BetterSQLite3.Database) => void) {
  await running?.close();
  running = null;
  const file = new BetterSQLite3(dbPath);
  try {
    change(file);
  } finally {
    file.close();
  }
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Tap Co', country: 'Vietnam' },
  });
}
const accountRow = (file: BetterSQLite3.Database, signIn: string): Any =>
  file
    .prepare(
      'select * from SignInUser where signIn = ? and endedAt is null order by setAt desc'
    )
    .get(signIn);

test('414 tap: forged in the file without the key, an approver is not let in (plan attacks)', async (t) => {
  const an = await firstSignIn('An Sample');
  t.equal((await confirmed(an.id, an.token)).status, 200, 'An: Yes');
  const bao = await firstSignIn('Bao Sample');
  const number = (await waits(bao.token)).json?.number as string;
  t.match(number, /^\d{4}$/, 'Bao waits');
  const [one] = [await asked()];

  // Control: a restart alone changes nothing.
  await inTheFile(() => undefined);
  const still = await waits(bao.token);
  t.deepEqual(
    [still.json?.waits, still.json?.number],
    [true, number],
    `a restart alone: Bao still waits (${still.status} ${still.text.slice(
      0,
      160
    )})`
  );
  // An's act, copied for Bao: it names Bao's account, and isn't the owner's.
  await inTheFile((file) => {
    const anAct = file
      .prepare(
        "select * from ApproverAction where action = 'user_confirm' and detail like ?"
      )
      .get(`%${an.id}%`) as Any;
    const baoRow = accountRow(file, bao.id);
    const detail = {
      ...JSON.parse(String(anAct.detail)),
      user: baoRow.name,
      signIn: bao.id,
      fullName: 'Bao Sample',
      keyId: baoRow.keyId,
    };
    const cols = Object.keys(anAct);
    file
      .prepare(
        `insert into ApproverAction (${cols.join(',')}) values (${cols
          .map(() => '?')
          .join(',')})`
      )
      .run(
        ...cols.map((c) =>
          c === 'name'
            ? `${String(anAct.name)}-copy`
            : c === 'detail'
            ? JSON.stringify(detail)
            : anAct[c]
        )
      );
  });
  const after = await waits(bao.token);
  t.deepEqual(
    [after.json?.waits, after.json?.number],
    [true, number],
    `an act alone: Bao still waits, with the same number (${
      after.status
    } ${after.text.slice(0, 200)})`
  );
  const baoTries = await approve(bao.token, one.id);
  t.deepEqual(
    [baoTries.status, baoTries.code],
    [403, 'approver_not_confirmed'],
    'decides nothing: not confirmed'
  );

  // And Bao's row says confirmed: it is no longer the row the owner's key signed.
  await inTheFile((file) => {
    file
      .prepare(
        'update SignInUser set confirmedAt = ?, checkNumber = null where name = ?'
      )
      .run(new Date().toISOString(), accountRow(file, bao.id).name);
  });
  t.notEqual(
    (await waits(bao.token)).json?.waits,
    false,
    'the row changed: not let in'
  );
  const decided = await approve(bao.token, one.id);
  t.deepEqual(
    [decided.status, decided.code],
    [401, 'sign_in_ended'],
    'decides nothing: that row counts no more'
  );
  t.equal((await statusOf(one.id))?.status, 'pending', 'still pending');
  t.equal(
    (await waits(an.token)).json?.waits,
    false,
    'An, confirmed by the owner, goes on'
  );

  // A viewer the owner has seen, turned into an approver in the file.
  const made = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'viewer',
    fullName: 'Cam Sample',
  });
  const cam = await signIn('Cam Sample', made.json.passphrase, PASSWORD);
  const camToken = cam.json?.token as string;
  t.equal(
    (await call('POST', `/api/users/${made.json.signIn}/confirm`, KEY, act))
      .status,
    200,
    'Cam: Seen'
  );
  await inTheFile((file) => {
    file
      .prepare(
        "update ApproverCredential set credentialKind = 'approver' where name = ?"
      )
      .run(made.json.signIn);
  });
  const camDecides = await approve(camToken, one.id);
  t.deepEqual(
    [camDecides.status, camDecides.code],
    [401, 'sign_in_ended'],
    'Cam decides nothing: that sign-in counts no more'
  );
  t.equal((await statusOf(one.id))?.status, 'pending', 'still pending');
  t.equal((await submit(one.name)).status === 200, false, 'and nothing posts');
});

test('414 tap: one passphrase, two browsers; a decision racing a new passphrase (plan attacks)', async (t) => {
  const made = await make('Dao Sample');
  const { signIn: id, passphrase } = made.json;
  const [first, second] = await Promise.all([
    signIn('Dao Sample', passphrase, PASSWORD),
    signIn('Dao Sample', passphrase, PASSWORD + ' other'),
  ]);
  t.deepEqual(
    [first.status, second.status].sort(),
    [200, 401],
    'one passphrase lets one browser in, once'
  );
  let token = (first.status === 200 ? first : second).json?.token as string;
  t.equal((await waits(token)).json?.waits, true, 'that one waits');
  t.equal((await confirmed(id, token)).status, 200, 'Yes');

  // Decide while the owner makes a new passphrase ("Forgot the password").
  for (let i = 0; i < 4; i++) {
    const one = await asked();
    const [decided, forgot] = await Promise.all([
      approve(token, one.id),
      call('POST', `/api/users/${id}/passphrase`, KEY, act),
    ]);
    t.equal(forgot.status, 200, 'the new passphrase is made');
    const seen = (await statusOf(one.id)) as Any;
    // Which way the race went, for whoever reads the run.
    console.error(`RACE ${i} ${decided.status} ${decided.code}`);
    if (decided.status === 200)
      t.deepEqual(
        [seen.status, seen.effectiveStatus, seen.waitsForOwner?.approver],
        ['approved', 'approved', 'Dao Sample'],
        `${i}: decided first: approved, and it waits for the owner`
      );
    else
      t.deepEqual(
        [decided.status, seen.status],
        [401, 'pending'],
        `${i}: the browser ended first: nothing decided, still pending (${
          decided.code
        } ${decided.text.slice(0, 200)})`
      );
    const posting = await submit(one.name);
    t.notEqual(posting.status, 200, `${i}: nothing posts before the tap`);
    // In again for the next round.
    const back = await signIn(
      'Dao Sample',
      forgot.json.passphrase,
      PASSWORD + i
    );
    const again = back.json?.token as string;
    t.equal((await confirmed(id, again)).status, 200, `${i}: Yes again`);
    if (decided.status === 200)
      t.equal(
        (await submit(one.name)).status,
        200,
        `${i}: then what was decided posts`
      );
    token = again;
  }
  // The other way round, in order: the browser ended first.
  const late = await asked();
  const forgot = await call('POST', `/api/users/${id}/passphrase`, KEY, act);
  t.equal(forgot.status, 200);
  const tried = await approve(token, late.id);
  t.deepEqual(
    [tried.status, (await statusOf(late.id))?.status],
    [401, 'pending'],
    'after a new passphrase, the old browser decides nothing; still pending'
  );
});

test('414 tap: a yes to a cancel that waits for the owner ends no rejection of it (Lead point 1)', async (t) => {
  const pause = () => new Promise((r) => setTimeout(r, 20));
  const p = await firstSignIn('Ha Sample');
  t.equal((await confirmed(p.id, p.token)).status, 200, 'Ha: Yes');
  const je = await asked();
  t.equal((await approve(KEY, je.id)).status, 200);
  t.equal((await submit(je.name)).status, 200, 'the entry is posted');
  const cancel = (more: object = {}) =>
    tool('request_approval', {
      schemaName: 'JournalEntry',
      name: je.name,
      action: 'cancel',
      ...more,
    });
  const no = (await cancel()).json?.result?.approval?.id as string;
  const rejected = await call('POST', `/api/approvals/${no}/decide`, KEY, {
    ...act,
    decision: 'reject',
  });
  t.equal(rejected.status, 200, 'a person says no to its cancel');
  await pause();
  const again = await cancel({
    rejected: no,
    reason: 'The supplier asked for it in writing.',
  });
  const yes = again.json?.result?.approval?.id as string;
  t.ok(yes, again.text.slice(0, 200));
  await pause();
  t.equal((await approve(p.token, yes)).status, 200, 'Ha says yes to it');
  /** A draft that undoes the entry, asked for; a Delegate's yes to it. */
  const undoing = async () => {
    const made = await tool('create_draft_journal_entry', {
      date: '2026-06-16',
      userRemark: `undoes ${je.name} ${++seq}`,
      links: [{ schemaName: 'JournalEntry', name: je.name }],
      lines: [
        { account: '4111', debit: '50' },
        { account: '6422', credit: '50' },
      ],
    });
    const name = made.json?.result?.name as string;
    const id = (
      await tool('request_approval', { schemaName: 'JournalEntry', name })
    ).json?.result?.approval?.id as string;
    return call('POST', `/api/approvals/${id}/decide`, KEY, {
      ...act,
      approverKind: 'delegate',
      decision: 'approve',
    });
  };
  const before = await undoing();
  t.equal(
    before.status,
    200,
    `control: Ha's confirmed yes ends the no (${before.text.slice(0, 160)})`
  );

  const forgot = await call('POST', `/api/users/${p.id}/passphrase`, KEY, act);
  t.equal(forgot.status, 200, 'forgot the password: her yes waits');
  t.equal(
    (await read('get_approval', { id: yes })).json?.result?.waitsForOwner
      ?.approver,
    'Ha Sample'
  );
  const waiting = await undoing();
  t.deepEqual(
    [
      waiting.status,
      waiting.json?.details?.reason ?? waiting.json?.error?.details?.reason,
    ],
    [422, 'DRAFT_NEEDS_PERSON'],
    `while it waits, the no stands: a person decides (${waiting.text.slice(
      0,
      160
    )})`
  );

  const back = await signIn(
    'Ha Sample',
    forgot.json.passphrase,
    PASSWORD + ' 9'
  );
  t.equal(
    (await confirmed(p.id, back.json?.token as string)).status,
    200,
    'signed in anew, Yes'
  );
  t.equal(
    (await undoing()).status,
    200,
    'confirmed: her yes ends the no again'
  );
});

test('414 tap: a yes that waits is told so, in each way of posting (Lead point 3)', async (t) => {
  const p = await firstSignIn('Thu Sample');
  t.equal((await confirmed(p.id, p.token)).status, 200, 'Thu: Yes');
  // submit_document and the page's Post: one entry each.
  const bySubmit = await asked();
  // The page posts only what a person drafted there: the owner's own draft.
  const ui = await call('POST', '/api/ui/drafts/journal-entry', KEY, {
    idempotencyKey: `tap414-ui-${++seq}`,
    date: '2026-06-16',
    userRemark: 'synthetic UI draft',
    draftedBy: 'Sample Owner',
    lines: [
      { account: '6422', debit: '310' },
      { account: '4111', credit: '310' },
    ],
  });
  const uiAsked = await call('POST', '/api/approvals/request', KEY, {
    reason: 'please approve',
    schemaName: 'JournalEntry',
    name: ui.json?.draft?.name,
    draftedBy: 'Sample Owner',
  });
  const byPage = {
    id: (uiAsked.json?.approval?.id ?? uiAsked.json?.id) as string,
  };
  t.ok(
    byPage.id,
    `the owner's UI draft asked for: ${ui.text.slice(
      0,
      200
    )} ${uiAsked.text.slice(0, 160)}`
  );
  // submit_batch: a batch of one.
  const inBatch = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `synthetic batch ${++seq}`,
    lines: [
      { account: '6422', debit: '77' },
      { account: '4111', credit: '77' },
    ],
  });
  const batchId = (
    await tool('request_batch_approval', {
      documents: [
        { schemaName: 'JournalEntry', name: inBatch.json?.result?.name },
      ],
    })
  ).json?.result?.batch?.id as string;
  t.match(batchId, /^APB-/, 'a batch asked for');
  // cancel_document: a posted entry, its cancel asked for.
  const posted = await asked();
  t.equal((await approve(KEY, posted.id)).status, 200);
  t.equal((await submit(posted.name)).status, 200);
  const cancelId = (
    await tool('request_approval', {
      schemaName: 'JournalEntry',
      name: posted.name,
      action: 'cancel',
    })
  ).json?.result?.approval?.id as string;
  for (const id of [bySubmit.id, byPage.id, batchId, cancelId])
    t.equal((await approve(p.token, id)).status, 200, `Thu approves ${id}`);

  const forgot = await call('POST', `/api/users/${p.id}/passphrase`, KEY, act);
  t.equal(forgot.status, 200, 'forgot the password: each yes waits');
  const told = (r: Any) => [
    r.status,
    r.json?.code ?? r.json?.error?.code,
    JSON.stringify(r.json ?? {}).includes('Settings, Users shows how'),
  ];
  const WAITS = [409, 'APPROVAL_WAITS_FOR_OWNER', true];
  t.deepEqual(told(await submit(bySubmit.name)), WAITS, 'submit_document');
  const page = await call('POST', `/api/approvals/${byPage.id}/post`, KEY, {
    postedBy: 'Sample Owner',
  });
  t.deepEqual(
    told(page),
    WAITS,
    `the page’s Post (${page.text.slice(0, 300)})`
  );
  t.deepEqual(
    told(await tool('submit_batch', { batchId })),
    WAITS,
    'submit_batch'
  );
  t.deepEqual(
    told(
      await tool('cancel_document', {
        schemaName: 'JournalEntry',
        name: posted.name,
      })
    ),
    WAITS,
    'cancel_document'
  );
});

test('414 tap: refused inside the core, the wait keeps its code (Lead point 3)', (t) => {
  const e = toAgentToolError(
    new PostingRefusedError({
      code: 'APPROVAL_WAITS_FOR_OWNER',
      message: 'JournalEntry JV-1: it waits on Home. Nothing was posted.',
      schemaName: 'JournalEntry',
      name: 'JV-1',
      action: 'submit',
      contentHash: null,
      gateId: 'agent-approvals',
    })
  );
  t.deepEqual(
    [e.code, httpStatusFor(e.code), e.message.includes('waits on Home')],
    ['APPROVAL_WAITS_FOR_OWNER', 409, true],
    'not POSTING_REFUSED: the agent is told to wait'
  );
  t.end();
});

test('414 tap: a decision as 0.4.76 and 0.4.77 wrote it, without a browser, posts nothing (339177b3 S2-1)', async (t) => {
  const vu = await firstSignIn('Vu Sample');
  t.equal((await waits(vu.token)).json?.waits, true, 'Vu waits');
  const xuan = await firstSignIn('Xuan Sample');
  t.equal((await confirmed(xuan.id, xuan.token)).status, 200, 'Xuan: Yes');
  const [one, two, three] = [await asked(), await asked(), await asked()];
  for (const a of [one, two, three])
    t.equal((await approve(xuan.token, a.id)).status, 200, `${a.id} approved`);
  // Those versions knew no browser of an approver's: the decision names the
  // sign-in alone, and its signature holds, as for a long key's.
  const asOlder = (file: BetterSQLite3.Database, id: string, by: string) => {
    const row = file
      .prepare('select * from AgentApproval where name = ?')
      .get(id) as Record<string, unknown>;
    const a = {
      ...rowToApproval(row),
      approverDevice: null,
      approverCredential: by,
    };
    file
      .prepare(
        'update AgentApproval set approverDevice = null, approverCredential = ?, signature = ? where name = ?'
      )
      .run(by, decisionSignatureOf(KEY, a), id);
  };
  await inTheFile((file) => {
    asOlder(file, one.id, vu.id);
    asOlder(file, two.id, xuan.id);
  });
  t.equal((await waits(vu.token)).json?.waits, true, 'Vu still waits');
  for (const [a, whose] of [
    [one, 'a waiting approver'],
    [two, 'a confirmed one'],
  ] as const) {
    const was = await statusOf(a.id);
    t.deepEqual(
      [
        was?.status,
        was?.decision?.browser ?? null,
        was?.decision?.signatureValid,
      ],
      ['approved', null, true],
      `${whose}: approved, no browser, a good signature`
    );
    const refused = await submit(a.name);
    t.deepEqual(
      [refused.status, refused.json?.code],
      [428, 'APPROVAL_REQUIRED'],
      `${whose}: it does not post (${refused.text.slice(0, 200)})`
    );
    const lapsed = await statusOf(a.id);
    t.deepEqual(
      [lapsed?.effectiveStatus, lapsed?.lapsed?.code, lapsed?.waitsForOwner],
      ['lapsed', 'APPROVED_WITHOUT_BROWSER', undefined],
      `${whose}: lapsed, for a reason of its own, not "waits"`
    );
  }
  const posted = await submit(three.name);
  t.equal(posted.status, 200, `control: approved here, it posts`);
});

test('414 tap: a confirm that waits for the owner confirms nothing, then does (Lead, point 3: confirm_order)', async (t) => {
  const fyo = companyFyo()!;
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false } as Any,
        orderBy: 'name',
      })) as Any[]
    )[0].name as string;
  const party = await tool('create_party', {
    name: 'Sample Supplies',
    role: 'Supplier',
  });
  t.equal(party.status, 200, party.text.slice(0, 160));
  const item = await tool('create_item', {
    name: 'Sample Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: await leaf('Expense'),
    tax: null,
  });
  t.equal(item.status, 200, item.text.slice(0, 160));
  const limit = await call('POST', '/api/approvals/settings', KEY, {
    ...act,
    purchaseOrderApprovalAbove: '50',
  });
  t.equal(
    limit.status,
    200,
    `a sign-off above 50: ${limit.text.slice(0, 160)}`
  );
  const po = await tool('create_draft_purchase_order', {
    party: 'Sample Supplies',
    date: '2026-06-15',
    items: [{ item: 'Sample Service', quantity: 2, rate: '100.00', tax: null }],
  });
  const order = po.json?.result?.name as string;
  t.ok(order, po.text.slice(0, 200));
  const req = await tool('request_approval', {
    schemaName: 'PurchaseOrder',
    name: order,
    action: 'confirm',
  });
  const id = req.json?.result?.approval?.id as string;
  const p = await firstSignIn('Phuong Sample');
  t.equal((await confirmed(p.id, p.token)).status, 200, 'Phuong: Yes');
  t.equal((await approve(p.token, id)).status, 200, 'Phuong approves it');
  const given = await call('POST', `/api/users/${p.id}/passphrase`, KEY, act);
  t.equal(given.status, 200, 'Phuong forgot: a new passphrase');
  const refused = await tool('confirm_order', { order });
  t.deepEqual(
    [refused.status, refused.code],
    [409, 'APPROVAL_WAITS_FOR_OWNER'],
    `it waits: ${refused.text.slice(0, 200)}`
  );
  const back = await signIn('Phuong Sample', given.json.passphrase, PASSWORD);
  const token = back.json?.token as string;
  t.equal((await confirmed(p.id, token)).status, 200, 'Phuong again: Yes');
  const done = await tool('confirm_order', { order });
  t.equal(done.status, 200, `then it confirms: ${done.text.slice(0, 200)}`);
});

test('414 U3.1b: a list of approvals reads the approvers’ acts once (the Lead’s S4)', async (t) => {
  const made = await call('POST', '/api/approvals/credentials', KEY, {
    ...act,
    kind: 'approver',
    fullName: 'Tuan Sample',
  });
  t.equal(made.status, 201, made.text.slice(0, 160));
  const key = made.json.token as string;
  for (let i = 0; i < 4; i++) {
    const a = await asked();
    t.equal((await approve(key, a.id)).status, 200, `approved ${a.id} by key`);
  }
  // An act after the approvals: what was read before them is old now.
  t.equal((await make('Uyen Sample')).status, 201, 'one more person, an act');
  const fyo = companyFyo()!;
  const getAllRaw = fyo.db.getAllRaw.bind(fyo.db);
  let reads = 0;
  fyo.db.getAllRaw = (async (schema: string, options: Any = {}) => {
    const action = options?.filters?.action;
    const named = [action, ...(Array.isArray(action?.[1]) ? action[1] : [])]
      .flat()
      .map(String);
    if (
      schema === 'ApproverAction' &&
      named.some((x) => x === 'own_key_end' || x === 'user_create')
    )
      reads++;
    return getAllRaw(schema, options);
  }) as typeof fyo.db.getAllRaw;
  try {
    const list = await call('GET', '/api/approvals?limit=50', KEY);
    t.equal(list.status, 200, list.text.slice(0, 160));
    t.ok(
      reads >= 1 && reads <= 2,
      `the acts read ${reads} times for the whole list of four`
    );
  } finally {
    fyo.db.getAllRaw = getAllRaw;
  }
});

// Last: its rules stay.
test('414 tap: named by the rules before the tap, not counted when asking', async (t) => {
  const p = await firstSignIn('Quan Sample');
  const w = await firstSignIn('Vinh Sample');
  const rules = await call('POST', '/api/approvals/rules', KEY, {
    ...act,
    from: null,
    rules: [
      {
        ...{ approvers: [p.id, w.id], above: null, together: 0 },
        kinds: [{ schemaName: 'JournalEntry', action: 'submit' }],
      },
    ],
  });
  t.equal(
    rules.status,
    200,
    `the rules may name them: ${rules.text.slice(0, 200)}`
  );
  const amount = String(100 + ++seq);
  const made = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `synthetic ${seq}`,
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  const name = made.json?.result?.name as string;
  const ask = () =>
    tool('request_approval', { schemaName: 'JournalEntry', name });
  const refused = await ask();
  const details = refused.json?.error?.details ?? refused.json?.details;
  t.equal(details?.reason, 'NOBODY_CAN_APPROVE', refused.text.slice(0, 300));
  t.deepEqual(
    details?.whoCanApprove,
    [
      { id: p.id, name: 'Quan Sample', waitsForTap: true },
      { id: w.id, name: 'Vinh Sample', waitsForTap: true },
    ],
    'named, and marked as waiting for the tap'
  );
  t.match(
    String(refused.json?.error?.message ?? refused.json?.error ?? ''),
    /Quan Sample, Vinh Sample can't sign in to approve yet: Settings, Users says why\./,
    'the words say who, and where to look (339177b3\'s V3: not "on Home")'
  );
  t.equal((await confirmed(p.id, p.token)).status, 200, 'Yes');
  const asked = await ask();
  t.equal(asked.status, 200, asked.text.slice(0, 300));
  const id = asked.json?.result?.approval?.id as string;
  t.deepEqual(
    (await statusOf(id))?.whoCanApprove,
    [
      { id: p.id, name: 'Quan Sample' },
      { id: w.id, name: 'Vinh Sample', waitsForTap: true },
    ],
    'one confirmed counts; the other still waits, and says so'
  );
});

test('414 tap: teardown', async (t) => {
  await running?.close();
  running = null;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass();
});
