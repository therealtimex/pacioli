/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 414 U3.1, 339177b3's S2-2 and S3s, the Lead's decisions: approvers
 * with a password once passkeys are on. This version can't confirm them then
 * (U3.2 will): none is made or given a password, one from before waits with
 * no number, and what they approved posts nothing until the owner ends or
 * takes back that browser, whether it is still signed in, signed out, or
 * ended by a forgotten password. Then it is asked for again and decided by
 * whoever can now. Before that, with passkeys off: a waiting browser signs
 * out by itself, and the tap page after a forgotten password says so.
 * Made-up names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyFyo } from '../companies';

type Any = any;

const KEY = 'pk414-approver-key-0123456789abcdefghijklmnop';
const AGENT = 'pk414-agent-key-0123456789abcdefghijklmnopqrs';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-pk414-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
const PASSWORD = 'lanterns over the quiet harbour';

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
const make = (fullName: string, kind = 'approver') =>
  call('POST', '/api/users', KEY, { ...act, kind, fullName });
const signIn = (name: string, password: string, newPassword?: string) =>
  call('POST', '/api/sign-in', '', { name, password, newPassword });
const waits = (token: string) => call('GET', '/api/my-sign-in/waiting', token);
const user = async (id: string): Promise<Any> =>
  (await call('GET', '/api/users', KEY)).json.users.find(
    (u: Any) => u.signIn === id
  );
const forgot = (id: string) =>
  call('POST', `/api/users/${id}/passphrase`, KEY, { ...act });
let seq = 0;
const tool = (name: string, input: object) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `pk414-key-${++seq}`,
    agentId: 'pk414-agent',
    reason: 'synthetic',
    ...input,
  });
const read = (name: string, input: object) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, input);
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
  const id = req.json?.result?.approval?.id as string;
  if (!id)
    throw new Error(`${made.text.slice(0, 300)} | ${req.text.slice(0, 300)}`);
  return { name, id };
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
/** Made, signed in with their own password, and tapped Yes. */
async function ready(name: string) {
  const made = await make(name);
  const { signIn: id, passphrase } = made.json;
  const inside = await signIn(name, passphrase, PASSWORD);
  const token = inside.json?.token as string;
  const number = (await waits(token)).json?.number as string;
  const yes = await call('POST', `/api/users/${id}/tap-yes`, KEY, {
    ...act,
    number,
  });
  return { id: id as string, token, yes };
}

test('414 passkeys: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Passkey Co', country: 'Vietnam' },
  });
  t.ok(running);
});

test('414 passkeys: a waiting browser signs out by itself (S3-1)', async (t) => {
  const made = await make('Kim Sample');
  const inside = await signIn('Kim Sample', made.json.passphrase, PASSWORD);
  const token = inside.json?.token as string;
  t.equal((await waits(token)).json?.waits, true, 'it waits');
  t.equal((await user(made.json.signIn)).browsers.length, 1, 'one browser');
  const usual = await call('POST', '/api/my-sign-in/sign-out', token, {});
  t.equal(usual.status, 403, 'the company route still refuses it');
  const out = await call('POST', '/api/my-sign-in/waiting/sign-out', token, {});
  t.deepEqual(
    [out.status, out.json?.ended?.length],
    [200, 1],
    `its own: ${out.text.slice(0, 160)}`
  );
  t.equal((await waits(token)).status, 401, 'then it is ended');
  t.equal((await user(made.json.signIn)).browsers.length, 0, 'none listed');
  const again = await call(
    'POST',
    '/api/my-sign-in/waiting/sign-out',
    token,
    {}
  );
  t.deepEqual([again.status, again.code], [401, 'SIGN_IN_REFUSED'], 'twice');
});

// Before passkeys: three approvers who approved, and how each left.
let lan: Any, hoa: Any, moc: Any;
const docs: Record<string, { name: string; id: string }> = {};

test('414 passkeys: after a forgotten password the tap page says so (S3-3)', async (t) => {
  lan = await ready('Lan Sample');
  hoa = await ready('Hoa Sample');
  moc = await ready('Moc Sample');
  t.deepEqual(
    [lan.yes.status, hoa.yes.status, moc.yes.status],
    [200, 200, 200],
    'all three confirmed'
  );
  for (const [k, p] of [
    ['lan', lan],
    ['hoa', hoa],
    ['moc', moc],
  ] as const) {
    docs[k] = await asked();
    t.equal((await approve(p.token, docs[k].id)).status, 200, `${k} approves`);
  }
  const out = await call('POST', '/api/my-sign-in/sign-out', hoa.token, {});
  t.equal(out.status, 200, 'Hoa signs out herself');
  const given = await forgot(moc.id);
  t.equal(given.status, 200, 'Moc forgot: a new passphrase');
  const back = await signIn('Moc Sample', given.json.passphrase, PASSWORD);
  const page = await call('GET', `/api/users/${moc.id}/tap`, KEY);
  t.deepEqual(
    [page.json?.again, page.json?.waitingApprovals],
    [true, [docs.moc.id]],
    'not the first time; and what this Yes lets post'
  );
  t.ok(back.json?.token, 'Moc signed in again, and waits');
  moc.token = back.json?.token;
  const first = await make('Nga Sample');
  const n = await signIn('Nga Sample', first.json.passphrase, PASSWORD);
  t.ok(n.json?.token);
  const nPage = await call('GET', `/api/users/${first.json.signIn}/tap`, KEY);
  t.deepEqual(
    [nPage.json?.again, nPage.json?.waitingApprovals],
    [false, []],
    'a first sign-in: the first time'
  );
});

test('414 passkeys: with passkeys on, no approver gets a password (Lead 2)', async (t) => {
  const fyo = companyFyo()!;
  const owner = new Person(fyo);
  await owner.first();
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  const made = await make('Dung Sample');
  t.deepEqual(
    [made.status, made.code, made.reason],
    [409, 'CONFLICT', 'APPROVER_PASSWORD_PASSKEYS'],
    `refused at once, nothing waits for a device: ${made.text.slice(0, 200)}`
  );
  t.notOk((await call('GET', '/api/users', KEY)).text.includes('Dung'));
  const again = await forgot(lan.id);
  t.deepEqual(
    [again.status, again.reason],
    [409, 'APPROVER_PASSWORD_PASSKEYS'],
    'nor a new passphrase for one'
  );
  const viewer = await make('Vy Sample', 'viewer');
  t.equal(
    viewer.status,
    202,
    'a viewer still waits for the passkey, as before'
  );
});

test('414 passkeys: one from before waits, with words of its own (S2-2)', async (t) => {
  const own = await waits(lan.token);
  t.deepEqual(
    [own.json?.waits, own.json?.why, own.json?.number],
    [true, 'peopleConfirmed', null],
    'their screen: no number'
  );
  const u = await user(lan.id);
  t.deepEqual(
    [u.waits?.why, u.waits?.isLate],
    ['peopleConfirmed', false],
    'the owner’s list: for passkeys, not for a tap'
  );
  t.deepEqual(
    u.browsers.map((b: Any) => b.openApprovals),
    [[docs.lan.id]],
    'and what was approved in that browser'
  );
  const posting = await submit(docs.lan.name);
  t.deepEqual(
    [posting.status, posting.code],
    [409, 'APPROVAL_WAITS_FOR_OWNER'],
    'it posts nothing'
  );
  const words = String(posting.json?.error?.message ?? posting.json?.error);
  t.ok(
    words.includes('ending') && !words.includes('Home'),
    `it names the way out, not Home: ${words.slice(0, 300)}`
  );
  const seen = await read('get_approval', { id: docs.lan.id });
  t.equal(seen.json?.result?.waitsForOwner?.why, 'peopleConfirmed');
});

test('414 passkeys: the way out, whether signed in, signed out or forgotten (Lead 2, way out)', async (t) => {
  const browsersOf = async (p: Any) => {
    const u = await user(p.id);
    return {
      in: u.browsers.map((b: Any) => b.id) as string[],
      out: (u.signedOut ?? []) as Any[],
    };
  };
  const hoaHas = await browsersOf(hoa);
  t.deepEqual(
    [hoaHas.in.length, hoaHas.out.map((b: Any) => b.openApprovals)],
    [0, [[docs.hoa.id]]],
    'Hoa signed out: listed, with what still waits there'
  );
  const mocHas = await browsersOf(moc);
  t.deepEqual(
    mocHas.out.map((b: Any) => b.openApprovals),
    [[docs.moc.id]],
    'Moc forgot: the old browser listed too'
  );
  const lanHas = await browsersOf(lan);
  for (const [who, ids, doc] of [
    ['Lan, still in', lanHas.in, docs.lan],
    ['Hoa, signed out', hoaHas.out.map((b: Any) => b.id), docs.hoa],
    ['Moc, forgot', mocHas.out.map((b: Any) => b.id), docs.moc],
  ] as const) {
    const ended = await call('POST', '/api/owner-account/browsers/end', KEY, {
      ...act,
      ids,
    });
    t.equal(ended.status, 200, `${who}: ended or taken back`);
    const lapsed = await statusOf(doc.id);
    t.deepEqual(
      [lapsed?.effectiveStatus, lapsed?.lapsed?.code],
      ['lapsed', 'APPROVER_BROWSER_ENDED'],
      `${who}: it lapsed`
    );
    const anew = await tool('request_approval', {
      schemaName: 'JournalEntry',
      name: doc.name,
    });
    const id = anew.json?.result?.approval?.id as string;
    t.ok(id && id !== doc.id, `${who}: asked anew (${id})`);
    t.equal((await approve(KEY, id)).status, 200, `${who}: the owner decides`);
    t.equal((await submit(doc.name)).status, 200, `${who}: it posts`);
  }
  t.deepEqual(
    (await user(hoa.id)).signedOut ?? [],
    [],
    'nothing is left to take back'
  );
});

test('414 passkeys: teardown', async (t) => {
  await running?.close();
  running = null;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass();
});
