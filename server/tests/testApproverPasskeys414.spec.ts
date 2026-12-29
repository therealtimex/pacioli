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
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { openCompanyOf, runInCompany } from '../../agent-tools/companyContext';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyFyo } from '../companies';
import { performer } from '../passkeyGuard';
import { waitAgainByPasskey } from '../userRows';
import { withConfirms } from '../routes/device';
import { passkeyState } from '../../agent-tools/passkeyState';
import { inOneTurn } from '../../agent-tools/writeQueue';
import { passphraseOf } from '../../agent-tools/passwords';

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

/** K3: what is written into the data folder, as bytes, by name. */
const filesIn = (d: string): string[] =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((f) =>
      f.isDirectory()
        ? filesIn(path.join(d, f.name))
        : f.isFile()
        ? [path.join(d, f.name)]
        : []
    );
const holding = (secret: string) =>
  filesIn(dir).filter((f) => fs.readFileSync(f).includes(Buffer.from(secret)));
/** K3: everything said on the console while `run` runs. */
async function heard<T>(said: string[], run: () => Promise<T>): Promise<T> {
  const kept = (['log', 'info', 'warn', 'error'] as const).map(
    (k) => [k, console[k]] as const
  );
  for (const [k] of kept)
    console[k] = (...a: unknown[]) => void said.push(a.map(String).join(' '));
  try {
    return await run();
  } finally {
    for (const [k, f] of kept) console[k] = f;
  }
}
const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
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

/** The owner's passkey, kept for the changes that wait for it (U3.2b). */
let owner: Person;
let phone: Device;
const ME: ApproverWho = { kind: 'owner' };
/**
 * The owner's device confirms a waiting change, as on the phone: within the
 * company, as the device's routes run, so that the act ends as theirs do.
 */
const signed = async (change: string): Promise<Any> => {
  // The page says which passkey; read before, as the page has it.
  const by = await owner.name(phone);
  return runInCompany(openCompanyOf(owner.fyo)!, () => signedHere(change, by));
};
const perform = () => performer(running!.router);
const signedHere = async (change: string, by: string): Promise<Any> => {
  const asked = (await startChange(
    owner.here,
    { id: change, by },
    ME,
    perform()
  )) as Any;
  if (!asked.ceremony) return asked;
  await new Promise((done) => setTimeout(done, 5));
  return finishChange(
    owner.here,
    asked.ceremony,
    phone.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
    }),
    ME,
    performer(running!.router)
  );
};

test('414 passkeys: with passkeys on, no approver gets a password (Lead 2)', async (t) => {
  // Since U3.2b they do: made on the owner's device, then they wait for the
  // owner's passkey behind them; the test of that is at the end.
  const fyo = companyFyo()!;
  owner = new Person(fyo);
  phone = (await owner.first()).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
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
    /\bends Lan Sample's browser\b/.test(words) && !words.includes('Home'),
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

test('414 U3.2b: the owner’s passkey behind Lan, from before', async (t) => {
  const back = await signIn('Lan Sample', PASSWORD);
  const token = back.json?.token as string;
  t.ok(token, `Lan signs in again: ${back.text.slice(0, 200)}`);
  const before = await waits(token);
  t.deepEqual(
    [before.json?.waits, before.json?.why],
    [true, 'peopleConfirmed'],
    'and waits for the owner’s passkey'
  );
  const press = () =>
    call('POST', `/api/users/${lan.id}/passkey-confirm`, KEY, act);
  const pressed = await press();
  t.equal(
    pressed.status,
    202,
    `it waits for the owner’s device: ${pressed.text}`
  );
  const done = await signed(pressed.json?.change);
  t.equal(done.status, 200, `the device confirmed it: ${JSON.stringify(done)}`);
  const own = await waits(token);
  t.equal(own.json?.waits, false, `Lan waits no more: ${own.text}`);
  t.equal((await user(lan.id)).waits, null, 'nor on the owner’s list');
  const doc = await asked();
  t.equal((await approve(token, doc.id)).status, 200, 'Lan approves');
  const posting = await submit(doc.name);
  t.equal(posting.status, 200, `and it posts: ${posting.text.slice(0, 300)}`);
  const again = await press();
  t.deepEqual(
    [again.status, again.reason],
    [409, 'not_waiting'],
    'a second press: nothing waits'
  );
});

test('414 U3.2b: a passphrase the device signed for, and no other (D4)', async (t) => {
  const made = await make('Lien Sample');
  t.equal(made.status, 202, 'waits for the owner’s device');
  const by = await owner.name(phone);
  const ask = () =>
    runInCompany(openCompanyOf(owner.fyo)!, () =>
      startChange(owner.here, { id: made.json?.change, by }, ME, perform())
    ) as Promise<Any>;
  const first = await ask();
  for (let i = 0; i < 3; i++) await ask();
  await new Promise((done) => setTimeout(done, 5));
  const late = (await runInCompany(openCompanyOf(owner.fyo)!, () =>
    finishChange(
      owner.here,
      first.ceremony,
      phone.sign({
        challenge: Buffer.from(first.options.challenge, 'base64url'),
      }),
      ME,
      perform()
    )
  ).catch((e: Any) => ({
    status: 409,
    reason: e.details?.reason,
    message: e.message,
  }))) as Any;
  t.deepEqual(
    [late.status >= 400, late.reason],
    [true, 'NOT_PENDING'],
    `D4: a ceremony whose passphrase is no longer kept can't be finished (${String(
      late.message ?? JSON.stringify(late.payload)
    ).slice(0, 160)})`
  );
  t.notOk(
    (await call('GET', '/api/users', KEY)).text.includes('Lien'),
    'and nothing is made'
  );
  const done = await signed(made.json?.change);
  t.ok(done.payload?.passphrase, 'a new ceremony makes it, with its own');
});

test('414 U3.2b: an approver made with passkeys on, and after a forgotten password', async (t) => {
  const made = await make('Dung Sample');
  t.equal(
    made.status,
    202,
    `waits for the owner’s device: ${made.text.slice(0, 200)}`
  );
  t.notOk(
    (await call('GET', '/api/users', KEY)).text.includes('Dung'),
    'nothing is made before it'
  );
  const said: string[] = [];
  const done = await heard(said, () => signed(made.json?.change));
  const { signIn: id, passphrase } = (done.payload ?? {}) as Any;
  t.ok(
    done.status < 300 && id && passphrase,
    `made on the device, the passphrase given: ${JSON.stringify(done).slice(
      0,
      200
    )}`
  );
  // K3 (core-dev's D4): only in that answer. Not in the file, its change's
  // row, any file beside it, or anything said meanwhile.
  t.deepEqual(
    holding(passphraseOf(passphrase)),
    [],
    'K3: no file in the data folder holds the passphrase'
  );
  t.notOk(
    said.some((l) => passphraseOf(l).includes(passphraseOf(passphrase))),
    'K3: nothing said while it was made holds it'
  );
  const statement = JSON.parse(
    (await owner.fyo.db.get('ApproverChange', made.json?.change))
      .passkeyStatement as string
  );
  t.ok(
    /^[0-9a-f]{64}$/.test(statement.secret) &&
      ![passphrase, passphraseOf(passphrase)].some(
        (p) => statement.secret === sha256hex(p)
      ),
    'K3: the passkey signed for it by a digest, never the passphrase or its plain hash'
  );
  const [row] = (await owner.fyo.db.getAll('SignInUser', {
    fields: ['secretHash'],
    filters: { signIn: id },
  })) as Any[];
  t.equal(
    statement.secret,
    sha256hex(String(row?.secretHash)),
    'D4: for the very passphrase that was written'
  );
  t.deepEqual(
    holding(passphrase),
    [],
    'K3: nor as it was shown, with its dashes'
  );
  const confirm = async (why: string) => {
    const first = await signIn(
      'Dung Sample',
      why === 'made' ? passphrase : again,
      PASSWORD
    );
    const token = first.json?.token as string;
    const before = await waits(token);
    t.deepEqual(
      [before.json?.waits, before.json?.why, before.json?.number],
      [true, 'peopleConfirmed', null],
      `${why}: own password chosen, waits for the owner’s passkey`
    );
    const doc = await asked();
    const early = await approve(token, doc.id);
    t.deepEqual(
      [early.status, early.code],
      [403, 'approver_not_confirmed'],
      `${why}: approves nothing before (${early.text.slice(0, 160)})`
    );
    const pressed = await call(
      'POST',
      `/api/users/${id}/passkey-confirm`,
      KEY,
      act
    );
    t.equal(pressed.status, 202, `${why}: the press waits for the device`);
    t.equal(
      (await signed(pressed.json?.change)).status,
      200,
      `${why}: confirmed`
    );
    t.equal((await waits(token)).json?.waits, false, `${why}: waits no more`);
    t.equal((await approve(token, doc.id)).status, 200, `${why}: approves`);
    t.equal((await submit(doc.name)).status, 200, `${why}: and it posts`);
    return token;
  };
  let again = '';
  await confirm('made');
  const asked2 = await forgot(id);
  t.equal(asked2.status, 202, 'Forgot the password: waits for the device too');
  const anew = await signed(asked2.json?.change);
  again = String((anew.payload as Any)?.passphrase ?? '');
  t.ok(anew.status < 300 && again, 'a new passphrase, given on the device');
  const token = await confirm('forgot');

  // A4: they change their own password: the passkey stood behind the old one.
  const before = await waits(token);
  t.deepEqual(
    [before.json?.waits, before.json?.byPasskey],
    [false, true],
    'A4: the form can say first that a new one waits again'
  );
  const changed = await call('POST', '/api/my-sign-in/change-password', token, {
    present: PASSWORD,
    password: `${PASSWORD} anew`,
  });
  t.equal(changed.status, 200, `A4: changed (${changed.text.slice(0, 160)})`);
  const after = await waits(token);
  t.deepEqual(
    [after.json?.waits, after.json?.why],
    [true, 'peopleConfirmed'],
    'A4: they wait for the owner’s passkey again'
  );
  const doc = await asked();
  t.equal(
    (await approve(token, doc.id)).code,
    'approver_not_confirmed',
    'A4: and approve nothing until then'
  );
  const pressed = await call(
    'POST',
    `/api/users/${id}/passkey-confirm`,
    KEY,
    act
  );
  t.equal(
    (await signed(pressed.json?.change)).status,
    200,
    'A4: confirmed anew'
  );
  t.equal((await approve(token, doc.id)).status, 200, 'A4: approves again');

  // The Lead's D2: the device page names whom a revoke makes wait again.
  const waitAgain = await runInCompany(openCompanyOf(owner.fyo)!, () =>
    inOneTurn(() => waitAgainByPasskey(owner.fyo))
  );
  t.deepEqual(
    [...waitAgain.values()][0]
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [
      {
        fullName: 'Dung Sample',
        approvals: [doc.id],
        documents: [{ schemaName: 'JournalEntry', name: doc.name }],
        // 339177b3's H: one passkey only, so a revoke makes them wait.
        staysIn: false,
      },
      // Confirmed further up, and has approved nothing open.
      { fullName: 'Lan Sample', approvals: [], documents: [], staysIn: false },
    ],
    'D2: the owner’s passkey names whom it confirmed, with what they approved that isn’t posted'
  );
  t.deepEqual(
    [...waitAgain.keys()],
    [phone.key.credentialId],
    'by that passkey alone (its credential id, as the device page has it)'
  );
  const shown = withConfirms(
    (
      await runInCompany(openCompanyOf(owner.fyo)!, () =>
        inOneTurn(() => passkeyState(owner.fyo))
      )
    ).passkeys,
    waitAgain
  ).filter((p) => p.confirms?.length);
  t.deepEqual(
    shown.map((p) => [p.credentialId, p.confirms!.length]),
    [[phone.key.credentialId, 2]],
    'D2: the device page puts them under the owner’s passkey'
  );
});

test('414 U3.2b: the owner’s password presses Confirm, the passkey decides (the Lead, 29 Dec)', async (t) => {
  // Somebody who waits: Dung chooses another password.
  const dung = (await call('GET', '/api/users', KEY)).json.users.find(
    (u: Any) => u.name === 'Dung Sample'
  );
  t.ok(dung?.signIn, 'Dung is on the owner’s list');
  const inside = await signIn('Dung Sample', `${PASSWORD} anew`);
  const token = inside.json?.token as string;
  t.equal(
    (
      await call('POST', '/api/my-sign-in/change-password', token, {
        present: `${PASSWORD} anew`,
        password: `${PASSWORD} third`,
      })
    ).status,
    200,
    'Dung chooses another password'
  );
  t.equal((await waits(token)).json?.waits, true, 'and waits');
  // D2 since the lapse rule (the Lead, 29 Dec): Dung waits already, but what
  // they approved before is still confirmed by that passkey, and a revoke
  // makes it lapse: the device still names them, each approval once.
  const named = async () =>
    [
      ...(
        await runInCompany(openCompanyOf(owner.fyo)!, () =>
          inOneTurn(() => waitAgainByPasskey(owner.fyo))
        )
      ).values(),
    ].flat();
  const dungNamed = (await named()).filter((p) => p.fullName === 'Dung Sample');
  t.equal(
    dungNamed.length,
    1,
    'D2: the device names Dung once while they wait'
  );
  t.equal(
    new Set(dungNamed[0]?.approvals).size,
    dungNamed[0]?.approvals.length,
    'with each approval once'
  );

  // The owner's own password, made with passkeys on: that waits too.
  const OWNER = 'a quiet road between the rice fields';
  const ticket = (
    await call('POST', '/api/owner-account/prepare', KEY, {
      password: OWNER,
      fullName: 'Sample Owner',
    })
  ).json?.ticket;
  const account = await call('POST', '/api/owner-account', KEY, {
    ...act,
    ticket,
    fullName: 'Sample Owner',
  });
  if (account.status === 202)
    t.ok(
      (await signed(account.json?.change)).status < 300,
      'the owner’s account'
    );
  else t.equal(account.status, 201, `the owner’s account: ${account.text}`);
  const ownerToken = (await signIn('Sample Owner', OWNER)).json
    ?.token as string;
  t.ok(ownerToken, 'the owner signs in with their password');

  // Never an approver's or a viewer's password.
  const viewer = await make('Mai Sample', 'viewer');
  const given = await signed(viewer.json?.change);
  const viewerToken = (
    await signIn(
      'Mai Sample',
      String((given.payload as Any)?.passphrase),
      PASSWORD
    )
  ).json?.token as string;
  const lanToken = (await signIn('Lan Sample', PASSWORD)).json?.token as string;
  const press = (by: string) =>
    call('POST', `/api/users/${dung.signIn}/passkey-confirm`, by, act);
  for (const [who, by] of [
    ['an approver', lanToken],
    ['a viewer', viewerToken],
  ] as const) {
    t.ok(by, `${who} is signed in`);
    const no = await press(by);
    t.ok(
      no.status === 401 || no.status === 403,
      `${who}’s password presses nothing (${no.status} ${no.code})`
    );
  }
  t.equal((await waits(token)).json?.waits, true, 'Dung still waits');

  // The owner's: it asks, and changes nothing until the passkey signs.
  const pressed = await press(ownerToken);
  t.equal(pressed.status, 202, `the owner’s password asks: ${pressed.text}`);
  t.equal(
    (await waits(token)).json?.waits,
    true,
    'pressed and not signed: Dung still waits'
  );
  const done = await signed(pressed.json?.change);
  t.equal(done.status, 200, 'the owner’s passkey signs');
  const statement = JSON.parse(
    (await owner.fyo.db.get('ApproverChange', pressed.json?.change))
      .passkeyStatement as string
  );
  const people = (statement.does as Any[])
    .filter((d) => d.action === 'people_confirmed')
    .flatMap((d) => d.detail.people as Any[])
    .map((p) => [p.fullName, p.kind]);
  t.deepEqual(
    people,
    [['Dung Sample', 'approver']],
    'what the passkey signed names the person and the role'
  );
  t.equal((await waits(token)).json?.waits, false, 'Dung waits no more');
  t.ok(
    (await named()).some((p) => p.fullName === 'Dung Sample'),
    'D2: and again once confirmed'
  );

  // An older sign-in is asked for the password again.
  const now = Date.now;
  Date.now = () => now() + 16 * 60_000;
  try {
    const old = await press(ownerToken);
    t.deepEqual(
      [old.status, old.code],
      [403, 'PASSWORD_AGAIN'],
      'after a quarter of an hour the password is asked again'
    );
  } finally {
    Date.now = now;
  }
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
