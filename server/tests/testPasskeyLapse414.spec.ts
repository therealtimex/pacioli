/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 414 U3.2b, the Lead's decision of 29 Dec with core-dev's answer: what
 * an approver approved and isn't posted yet lapses when the owner's passkey
 * that confirmed them goes (a revoke, or the passkeys start anew with the
 * recovery code), and when the owner gives them a new passphrase with
 * passkeys on. By person, not by time: every unposted approval of every
 * account that passkey confirmed. It stays lapsed when they are confirmed
 * again. It only waits when they changed their own password. While
 * unconfirmed, they approve nothing. Made-up names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { openCompanyOf, runInCompany } from '../../agent-tools/companyContext';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { confirmations } from '../../agent-tools/peopleConfirmed';
import { readPasskeys } from '../../agent-tools/passkeys';
import { knexOf } from '../../agent-tools/tests/dbFailures';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { is, Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyFyo } from '../companies';
import { performer } from '../passkeyGuard';
import { inOneTurn } from '../../agent-tools/writeQueue';
import { waitAgainByPasskey } from '../userRows';

type Any = any;

const KEY = 'lapse414-approver-key-0123456789abcdefghijklmn';
const AGENT = 'lapse414-agent-key-0123456789abcdefghijklmnop';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-lapse414-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
const PASSWORD = 'lanterns over the quiet harbour';
const LAPSE = 'APPROVER_CONFIRMATION_ENDED';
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
  return { status: res.status, json, text, code };
}
const signIn = (name: string, password: string, newPassword?: string) =>
  call('POST', '/api/sign-in', '', { name, password, newPassword });
const waits = (token: string) => call('GET', '/api/my-sign-in/waiting', token);
let seq = 0;
const tool = (name: string, input: object) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `lapse414-key-${++seq}`,
    agentId: 'lapse414-agent',
    reason: 'synthetic',
    ...input,
  });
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
  const id = await askAgain(name);
  if (!id) throw new Error(made.text.slice(0, 300));
  return { name, id };
}
const askAgain = async (name: string) =>
  (await tool('request_approval', { schemaName: 'JournalEntry', name })).json
    ?.result?.approval?.id as string;
const approve = (token: string, id: string) =>
  call('POST', `/api/approvals/${id}/decide`, token, {
    ...(token === KEY ? act : { reason: 'synthetic' }),
    decision: 'approve',
  });
const submit = (name: string) =>
  tool('submit_document', { schemaName: 'JournalEntry', name });
const statusOf = async (id: string) =>
  (await call('GET', `/api/approvals/${id}`, KEY)).json?.approval
    ?.effectiveStatus as string;
/** The lapse events of an approval, as the file has them. */
const lapses = async (id: string) =>
  (
    (await inOneTurn(() =>
      companyFyo()!.db.getAllRaw('AgentApprovalEvent', {
        fields: ['approval', 'kind', 'code'],
        filters: { approval: id, kind: 'lapsed' },
      })
    )) as { code: string }[]
  ).map((e) => e.code);

/** An approver as before passkeys: own password, the owner's Yes. */
interface Approver {
  name: string;
  id: string;
  password: string;
  token: string;
}
async function ready(name: string): Promise<Approver> {
  const made = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'approver',
    fullName: name,
  });
  const { signIn: id, passphrase } = made.json;
  const inside = await signIn(name, passphrase, PASSWORD);
  const token = inside.json?.token as string;
  const number = (await waits(token)).json?.number as string;
  await call('POST', `/api/users/${id}/tap-yes`, KEY, { ...act, number });
  return { name, id, password: PASSWORD, token };
}
const again = async (a: Approver) => {
  a.token = (await signIn(a.name, a.password)).json?.token as string;
  return a.token;
};

let owner: Person;
let code = '';
const devices: Record<string, Device> = {};
const ME: ApproverWho = { kind: 'owner' };
const inCompany = <T>(run: () => Promise<T>) =>
  runInCompany(openCompanyOf(owner.fyo)!, () => inOneTurn(run));
/** A waiting change, confirmed on `device`. */
const signed = async (change: string, device: Device): Promise<Any> => {
  const by = await inOneTurn(() => owner.name(device));
  return runInCompany(openCompanyOf(owner.fyo)!, async () => {
    const step = (await startChange(
      owner.here,
      { id: change, by },
      ME,
      performer(running!.router)
    )) as Any;
    if (!step.ceremony) return step;
    await new Promise((done) => setTimeout(done, 5));
    return finishChange(
      owner.here,
      step.ceremony,
      device.sign({
        challenge: Buffer.from(step.options.challenge, 'base64url'),
      }),
      ME,
      performer(running!.router)
    );
  });
};
/** The owner presses Confirm on their row, and `device` confirms it. */
async function confirm(a: Approver, device: Device) {
  const pressed = await call(
    'POST',
    `/api/users/${a.id}/passkey-confirm`,
    KEY,
    act
  );
  return (await signed(pressed.json?.change, device)).status as number;
}
const revokeStart = async (revoked: Device, by: Device) =>
  inCompany(async () =>
    owner.start({
      kind: 'revoke',
      by: await owner.name(by),
      revoked: await owner.name(revoked),
    })
  );
const revokeSign = (step: Any, by: Device) =>
  inCompany(async () => owner.sign(step, by));

let lan: Approver, mai: Approver, kim: Approver, hoa: Approver, vy: Approver;
let vyX1: { name: string; id: string };

test('lapse414: setup: three approvers from before, three passkeys', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Lapse Co', country: 'Vietnam' },
  });
  lan = await ready('Lan Sample');
  mai = await ready('Mai Sample');
  kim = await ready('Kim Sample');
  // 339177b3's K: with passkeys off, Vy approves X1, then forgets the
  // password and gets a new passphrase (X1 stays, as released).
  vy = await ready('Vy Sample');
  vyX1 = await asked();
  t.equal((await approve(vy.token, vyX1.id)).status, 200, 'K: Vy approves X1');
  const fresh = await call('POST', `/api/users/${vy.id}/passphrase`, KEY, act);
  t.equal(fresh.status, 200, `K: given at once: ${fresh.text.slice(0, 160)}`);
  const inside = await signIn(
    'Vy Sample',
    String(fresh.json?.passphrase),
    PASSWORD
  );
  vy.token = inside.json?.token as string;
  const number = (await waits(vy.token)).json?.number as string;
  await call('POST', `/api/users/${vy.id}/tap-yes`, KEY, { ...act, number });
  const fyo = companyFyo()!;
  owner = new Person(fyo);
  await inCompany(async () => {
    const first = await owner.first();
    devices.phone = first.device;
    code = first.code;
    devices.laptop = await owner.another(devices.phone, 'Laptop');
    devices.tablet = await owner.another(devices.phone, 'Tablet');
  });
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  for (const a of [lan, mai, kim])
    t.equal((await waits(await again(a))).json?.waits, true, `${a.name} waits`);
});

test('lapse414: what was approved before a passphrase given with passkeys off lapses too (339177b3’s K, H, m4)', async (t) => {
  t.equal(await confirm(vy, devices.tablet), 200, 'the tablet confirms Vy');
  // Her own new password, confirmed by the phone: two passkeys confirm her.
  const changed = await call(
    'POST',
    '/api/my-sign-in/change-password',
    vy.token,
    { present: vy.password, password: `${PASSWORD} for Vy` }
  );
  t.equal(changed.status, 200, `changed: ${changed.text.slice(0, 160)}`);
  vy.password = `${PASSWORD} for Vy`;
  t.equal(await confirm(vy, devices.phone), 200, 'the phone confirms Vy');
  // 339177b3's H (m2): who waits again is by what confirms her now. The
  // phone confirms her present password, the tablet only the one before.
  const waitAgain = await runInCompany(openCompanyOf(owner.fyo)!, () =>
    inOneTurn(() => waitAgainByPasskey(owner.fyo))
  );
  const hersUnder = (d: Device) =>
    (waitAgain.get(d.key.credentialId) ?? []).find(
      (p) => p.fullName === 'Vy Sample'
    );
  t.deepEqual(
    [devices.tablet, devices.phone].map((d) => hersUnder(d)?.staysIn),
    [true, false],
    'H: the tablet revoked, the phone keeps her in; the phone revoked, she waits'
  );
  t.ok(
    [devices.tablet, devices.phone].every((d) =>
      hersUnder(d)?.approvals.includes(vyX1.id)
    ),
    'K: and X1 is named under each'
  );
  // K (m1): the revoke names X1, approved with the account before.
  const revoke = (await revokeStart(devices.tablet, devices.phone)) as Any;
  t.ok(
    (revoke.statement?.lapses ?? []).includes(vyX1.id),
    `K: the revoke names X1: ${JSON.stringify(revoke.statement?.lapses)}`
  );
  // m4: "Give this file its own passkeys" signs its list.
  const chain = await inCompany(async () => {
    const shown = await owner.start({
      kind: 'chain',
      by: await owner.name(devices.phone),
      deviceName: 'Copy',
    });
    return owner.make(await owner.type(shown as Any), new Device());
  });
  t.ok(
    ((chain as Any).statement?.lapses ?? []).includes(vyX1.id),
    `m4: a chain of its own names X1: ${JSON.stringify(
      (chain as Any).statement?.lapses
    )}`
  );
  // And the new passphrase, by the list Users gives.
  const listed = (await call('GET', '/api/users', KEY)).json
    ?.passphraseLapses?.[vy.id] as string[] | undefined;
  t.ok(listed?.includes(vyX1.id), 'K: Users names X1 for a new passphrase');
  const pressed = await call('POST', `/api/users/${vy.id}/passphrase`, KEY, {
    ...act,
    lapses: listed,
  });
  t.equal(pressed.status, 202, 'it waits for the device');
  t.ok(
    (await signed(pressed.json?.change, devices.phone)).status < 300,
    'given'
  );
  t.equal(await statusOf(vyX1.id), 'lapsed', 'K: X1 lapsed');
  // 339177b3's ZB: her new passphrase isn't used yet: nothing to confirm.
  t.equal(await waitsOnUsers(vy.id), null, 'ZB: not used yet, no "waits"');
  // 339177b3's ZA: Users reads all approvals once, not once per person.
  const db = companyFyo()!.db;
  const real = db.getAllRaw;
  let reads = 0;
  db.getAllRaw = function (this: typeof db, ...args: Any[]) {
    // The full reads only (339177b3): each approver's narrow ones were
    // always there.
    if (
      args[0] === 'AgentApprovalBatch' &&
      args[1]?.filters?.status === 'approved' &&
      !args[1].filters.approverCredential
    )
      reads++;
    return (real as Any).apply(this, args);
  } as typeof db.getAllRaw;
  let people = 0;
  try {
    people = (
      ((await call('GET', '/api/users', KEY)).json?.users ?? []) as Any[]
    ).filter((u) => u.kind !== 'cashier').length;
  } finally {
    db.getAllRaw = real;
  }
  t.ok(
    people >= 4 && reads === 2,
    `ZA: ${reads} reads of the batches for ${people} people`
  );
});

test('lapse414: two passkeys, one revoked: its people’s approvals lapse, the other’s stay', async (t) => {
  t.equal(await confirm(lan, devices.phone), 200, 'the phone confirms Lan');
  t.equal(await confirm(mai, devices.laptop), 200, 'the laptop confirms Mai');
  const a1 = await asked();
  const a2 = await asked();
  t.equal((await approve(lan.token, a1.id)).status, 200, 'Lan approves A1');
  t.equal((await approve(mai.token, a2.id)).status, 200, 'Mai approves A2');
  const step = await revokeStart(devices.phone, devices.laptop);
  t.deepEqual(
    (step as Any).statement?.lapses,
    [a1.id],
    'the device is asked to sign for what lapses'
  );
  is(await revokeSign(step, devices.laptop), 'done');
  t.equal(await statusOf(a1.id), 'lapsed', 'A1 lapsed');
  t.deepEqual(await lapses(a1.id), [LAPSE], 'with a lapse of its own');
  t.equal(await statusOf(a2.id), 'approved', 'Mai’s A2 stays');
  t.deepEqual(await lapses(a2.id), [], 'and has no lapse');
  t.equal((await waits(lan.token)).json?.waits, true, 'Lan waits again');
  const a3 = await asked();
  const early = await approve(lan.token, a3.id);
  t.deepEqual(
    [early.status, early.code],
    [403, 'approver_not_confirmed'],
    `unconfirmed, Lan approves nothing: ${early.text.slice(0, 160)}`
  );
  const posting = await submit(a1.name);
  t.notEqual(posting.json?.success, true, 'A1 posts nothing');
  t.equal(
    await confirm(lan, devices.laptop),
    200,
    'the laptop confirms Lan again'
  );
  t.equal(await statusOf(a1.id), 'lapsed', 'A1 stays lapsed');
  t.notEqual(
    (await submit(a1.name)).json?.success,
    true,
    'and still posts nothing'
  );
  const asking = await askAgain(a1.name);
  t.ok(asking && asking !== a1.id, `asked again: a new approval (${asking})`);
});

test('lapse414: an approval in between: the device signed another list', async (t) => {
  // Lan and Mai stand on the laptop now; Mai's A2 is open.
  const before = await revokeStart(devices.laptop, devices.tablet);
  const a4 = await asked();
  t.equal(
    (await approve(lan.token, a4.id)).status,
    200,
    'Lan approves A4 meanwhile'
  );
  const held = await outcome(() => revokeSign(before, devices.tablet));
  t.ok(
    held.includes('LAPSES_CHANGED'),
    `the revoke is refused: what lapses changed: ${held.slice(0, 200)}`
  );
  // The way out when it keeps happening (Product/UX's words).
  t.ok(
    held.includes(
      'If it keeps happening, remove the approver on Users first, then try the revoke again.'
    ),
    'it names the way out'
  );
  t.equal(await statusOf(a4.id), 'approved', 'nothing lapsed by it');
  const step = await revokeStart(devices.laptop, devices.tablet);
  is(await revokeSign(step, devices.tablet), 'done');
  t.equal(await statusOf(a4.id), 'lapsed', 'started again: A4 lapsed');
  const a2 = (await inOneTurn(() =>
    companyFyo()!.db.getAllRaw('AgentApproval', {
      fields: ['name'],
      filters: { status: 'approved' },
    })
  )) as { name: string }[];
  for (const { name } of a2)
    t.notEqual(
      await statusOf(name),
      'approved',
      `${name}: none is left standing on the laptop`
    );
});

test('lapse414: their own new password: it waits, and posts after the confirmation', async (t) => {
  t.equal(await confirm(kim, devices.tablet), 200, 'the tablet confirms Kim');
  const a5 = await asked();
  t.equal((await approve(kim.token, a5.id)).status, 200, 'Kim approves A5');
  const changed = await call(
    'POST',
    '/api/my-sign-in/change-password',
    kim.token,
    { present: kim.password, password: `${PASSWORD} anew` }
  );
  t.equal(changed.status, 200, `changed: ${changed.text.slice(0, 160)}`);
  kim.password = `${PASSWORD} anew`;
  t.equal((await waits(kim.token)).json?.waits, true, 'Kim waits');
  const held = await submit(a5.name);
  t.equal(held.status, 409, `A5 waits: ${held.text.slice(0, 200)}`);
  t.deepEqual(await lapses(a5.id), [], 'not lapsed');
  t.equal(await confirm(kim, devices.tablet), 200, 'confirmed again');
  const posted = await submit(a5.name);
  t.equal(posted.status, 200, `A5 posts: ${posted.text.slice(0, 200)}`);
});

test('lapse414: a new passphrase from the owner, with passkeys on: it lapses', async (t) => {
  const a6 = await asked();
  t.equal((await approve(kim.token, a6.id)).status, 200, 'Kim approves A6');
  const given = await call('POST', `/api/users/${kim.id}/passphrase`, KEY, {
    ...act,
    lapses: [a6.id],
  });
  t.equal(given.status, 202, 'it waits for the device');
  const done = await signed(given.json?.change, devices.tablet);
  t.ok(done.status < 300, 'given');
  t.equal(await statusOf(a6.id), 'lapsed', 'A6 lapsed');
  t.deepEqual(await lapses(a6.id), [LAPSE], 'with a lapse of its own');
});

test('lapse414: the recovery code, then the lost tablet revoked: then it lapses', async (t) => {
  t.equal(await confirm(lan, devices.tablet), 200, 'the tablet confirms Lan');
  const a7 = await asked();
  t.equal((await approve(lan.token, a7.id)).status, 200, 'Lan approves A7');
  // Only the code is left: the recovery adds a passkey and takes none away.
  const fresh = new Device();
  devices.fresh = fresh;
  await inCompany(async () => {
    const step = await owner.start({
      kind: 'recover',
      deviceName: 'New phone',
      typed: code,
    });
    is(await owner.make(step, fresh), 'done');
  });
  t.equal(await statusOf(a7.id), 'approved', 'recovered: A7 stands still');
  t.equal((await waits(lan.token)).json?.waits, false, 'Lan as well');
  const step = await revokeStart(devices.tablet, fresh);
  t.deepEqual((step as Any).statement?.lapses, [a7.id], 'the revoke names A7');
  is(await revokeSign(step, fresh), 'done');
  t.equal(await statusOf(a7.id), 'lapsed', 'the tablet revoked: A7 lapsed');
  t.deepEqual(await lapses(a7.id), [LAPSE], 'with a lapse of its own');
  t.equal((await waits(lan.token)).json?.waits, true, 'Lan waits again');
});

test('lapse414: an approved cancel, and a batch half posted, lapse too (core-dev K1, K2)', async (t) => {
  const fresh = devices.fresh;
  const desk = await inCompany(async () => owner.another(fresh!, 'Desk'));
  t.equal(await confirm(mai, desk), 200, 'the desk confirms Mai');
  // K1: a posted entry, its cancel approved by Mai and not done yet.
  const posted = await asked();
  t.equal((await approve(KEY, posted.id)).status, 200, 'the owner approves');
  t.equal((await submit(posted.name)).status, 200, 'the entry is posted');
  const cancelId = (
    await tool('request_approval', {
      schemaName: 'JournalEntry',
      name: posted.name,
      action: 'cancel',
    })
  ).json?.result?.approval?.id as string;
  t.equal(
    (await approve(mai.token, cancelId)).status,
    200,
    'Mai approves its cancel'
  );
  // K2: a batch of two, the first posted as if just before its use was
  // written down (consumedAt comes after the posting commits).
  const first = await asked();
  const second = await asked();
  const batchId = (
    await tool('request_batch_approval', {
      documents: [first, second].map((d) => ({
        schemaName: 'JournalEntry',
        name: d.name,
      })),
    })
  ).json?.result?.batch?.id as string;
  t.match(batchId, /^APB-/, 'a batch asked for');
  t.equal(
    (await approve(mai.token, batchId)).status,
    200,
    'Mai approves the batch'
  );
  await inOneTurn(() =>
    companyFyo()!.db.update('JournalEntry', {
      name: first.name,
      submitted: true,
    })
  );
  const step = await revokeStart(desk, fresh!);
  t.deepEqual(
    [...((step as Any).statement?.lapses ?? [])].sort(),
    [cancelId, batchId].sort(),
    'the revoke names the cancel and the batch'
  );
  is(await revokeSign(step, fresh!), 'done');
  t.deepEqual(await lapses(cancelId), [LAPSE], 'the cancel lapsed');
  t.deepEqual(await lapses(batchId), [LAPSE], 'the batch lapsed');
  t.equal(await confirm(mai, fresh!), 200, 'Mai confirmed again');
  t.notEqual(
    (
      await tool('cancel_document', {
        schemaName: 'JournalEntry',
        name: posted.name,
      })
    ).json?.success,
    true,
    'the cancel doesn’t go through with that approval'
  );
  t.notEqual(
    (await tool('submit_batch', { batchId })).json?.success,
    true,
    'nor the batch'
  );
});

/** All of what came back, or the refusal, as text to look for a code in. */
const outcome = async (run: () => Promise<unknown>) => {
  try {
    return JSON.stringify(await run());
  } catch (e) {
    return `${String(e)} ${JSON.stringify((e as Any)?.details ?? {})}`;
  }
};

/** Made with passkeys on: the device shows the passphrase; their password. */
/** What Users says the person waits for (339177b3's ZB). */
const waitsOnUsers = async (id: string) =>
  (((await call('GET', '/api/users', KEY)).json?.users ?? []) as Any[]).find(
    (u) => u.signIn === id
  )?.waits ?? null;

async function withPasskeysOn(
  name: string,
  device: Device,
  t: test.Test
): Promise<Approver> {
  const made = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'approver',
    fullName: name,
  });
  t.equal(made.status, 202, `${name}: made on the device`);
  const given = await signed(made.json?.change, device);
  const { signIn: id, passphrase } = (given.payload ?? {}) as Any;
  t.ok(id && passphrase, `${name}: the passphrase shown once`);
  // 339177b3's ZB: unused, it waits for nobody's passkey.
  t.equal(
    await waitsOnUsers(String(id)),
    null,
    `${name}: not used yet, no "waits" on Users`
  );
  const inside = await signIn(name, String(passphrase), PASSWORD);
  t.equal(inside.status, 200, `${name} chooses a password`);
  return {
    name,
    id: String(id),
    password: PASSWORD,
    token: inside.json?.token as string,
  };
}

test('lapse414: with passkeys on, no end to the wait: after a revoke, after their own new password, and new (339177b3’s B, C)', async (t) => {
  // Lan waits since the tablet's revoke; Mai stands on the fresh phone.
  const fresh = devices.fresh!;
  const changed = await call(
    'POST',
    '/api/my-sign-in/change-password',
    mai.token,
    { present: mai.password, password: `${PASSWORD} once more` }
  );
  t.equal(changed.status, 200, `Mai’s own: ${changed.text.slice(0, 160)}`);
  mai.password = `${PASSWORD} once more`;
  hoa = await withPasskeysOn('Hoa Sample', fresh, t);
  for (const a of [lan, mai, hoa]) {
    const inside = await signIn(a.name, a.password);
    a.token = inside.json?.token as string;
    const waiting = await waits(a.token);
    // Lateness reads `until` alone (isTapLate): none, so never late, a
    // day on or a year on. A day can't be lived here: a row changed by
    // hand counts for nobody, and a moved clock ends the waiting change.
    t.deepEqual(
      [waiting.json?.waits, waiting.json?.why, waiting.json?.until],
      [true, 'peopleConfirmed', null],
      `${a.name} waits, without an end: ${waiting.text.slice(0, 160)}`
    );
    t.equal(await confirm(a, fresh), 200, `${a.name} confirmed`);
    t.equal(
      (await waits(await again(a))).json?.waits,
      false,
      `${a.name} is in`
    );
  }
  const a8 = await asked();
  t.equal((await approve(hoa.token, a8.id)).status, 200, 'Hoa approves');
  const posted = await submit(a8.name);
  t.equal(posted.status, 200, `and it posts: ${posted.text.slice(0, 160)}`);
});

test('lapse414: a new passphrase holds to what it named (339177b3’s I)', async (t) => {
  const fresh = devices.fresh!;
  const a9 = await asked();
  const pressed = await call('POST', `/api/users/${mai.id}/passphrase`, KEY, {
    ...act,
    lapses: [],
  });
  t.equal(pressed.status, 202, 'it waits for the device, naming nothing');
  t.equal(
    (await approve(mai.token, a9.id)).status,
    200,
    'Mai approves A9 meanwhile'
  );
  const refused = await outcome(() => signed(pressed.json?.change, fresh));
  t.ok(refused.includes('LAPSES_CHANGED'), `refused: ${refused.slice(0, 240)}`);
  // The way out when it keeps happening (Product/UX's words).
  t.ok(
    refused.includes(
      'If it keeps happening, remove that approver on Users instead.'
    ),
    'it names the way out'
  );
  t.equal(await statusOf(a9.id), 'approved', 'nothing lapsed by it');
  t.equal(
    (await waits(mai.token)).json?.waits,
    false,
    'Mai is still in, with her password'
  );
  // 339177b3's R: its list is fixed, so the refused change is over.
  t.ok(
    (await outcome(() => signed(pressed.json?.change, fresh))).includes(
      "doesn't wait for a passkey"
    ),
    'R: the refused change is over: confirming it once more does nothing'
  );
  // The Lead's W: without a list, what would lapse is refused.
  const unnamed = await call('POST', `/api/users/${mai.id}/passphrase`, KEY, {
    ...act,
  });
  t.equal(unnamed.status, 202, 'W: pressed without a list');
  t.ok(
    (await outcome(() => signed(unnamed.json?.change, fresh))).includes(
      'LAPSES_CHANGED'
    ),
    'W: refused, as A9 would lapse unnamed'
  );
  t.equal(await statusOf(a9.id), 'approved', 'W: nothing lapsed by it');
  // 339177b3's m18: a press for somebody else takes nothing away.
  const kimsList = (await call('GET', '/api/users', KEY)).json
    ?.passphraseLapses?.[kim.id] as string[];
  const forKim = await call('POST', `/api/users/${kim.id}/passphrase`, KEY, {
    ...act,
    lapses: kimsList,
  });
  t.equal(forKim.status, 202, 'm18: a press for Kim waits too');
  // The Lead's R: one waiting passphrase per person.
  const first = await call('POST', `/api/users/${mai.id}/passphrase`, KEY, {
    ...act,
    lapses: [a9.id, 'APR-9999'],
  });
  const named = await call('POST', `/api/users/${mai.id}/passphrase`, KEY, {
    ...act,
    lapses: [a9.id],
  });
  t.equal(named.status, 202, 'pressed again, naming A9');
  t.ok(
    (await outcome(() => signed(first.json?.change, fresh))).includes(
      "doesn't wait for a passkey"
    ),
    'R: the press before it was taken away'
  );
  const done = await signed(named.json?.change, fresh);
  t.ok(done.status < 300, `given: ${JSON.stringify(done).slice(0, 200)}`);
  t.equal(await statusOf(a9.id), 'lapsed', 'A9 lapsed');
  const kims = await signed(forKim.json?.change, fresh);
  t.ok(
    kims.status < 300,
    `m18: Kim's, pressed between Mai's two, is still given: ${JSON.stringify(
      kims
    ).slice(0, 160)}`
  );
  t.deepEqual(await lapses(a9.id), [LAPSE], 'with a lapse of its own');
});

test('lapse414: a stale approval whose draft posted under another lapses nothing, and the passphrase is given (339177b3’s Q)', async (t) => {
  // Hoa stands on the fresh phone.
  const fresh = devices.fresh!;
  const doc = await asked();
  t.equal((await approve(hoa.token, doc.id)).status, 200, 'Hoa approves');
  // The draft is changed: that approval is stale, and is asked for anew.
  await inOneTurn(() =>
    companyFyo()!.db.update('JournalEntry', {
      name: doc.name,
      userRemark: 'synthetic, changed',
    })
  );
  const anew = await askAgain(doc.name);
  t.ok(anew && anew !== doc.id, `asked anew: ${anew}`);
  t.equal((await approve(KEY, anew)).status, 200, 'the owner approves it');
  const posted = await submit(doc.name);
  t.equal(posted.status, 200, `posted: ${posted.text.slice(0, 160)}`);
  // As the page does it: the list from GET /api/users.
  const listed = (await call('GET', '/api/users', KEY)).json
    ?.passphraseLapses?.[hoa.id] as string[] | undefined;
  t.ok(Array.isArray(listed), 'Users gives the list');
  t.notOk(listed?.includes(doc.id), 'it doesn’t name the stale one');
  const pressed = await call('POST', `/api/users/${hoa.id}/passphrase`, KEY, {
    ...act,
    lapses: listed,
  });
  t.equal(pressed.status, 202, 'pressed with that list');
  const done = await signed(pressed.json?.change, fresh);
  t.ok(
    done.status < 300,
    `the passphrase is given: ${JSON.stringify(done).slice(0, 200)}`
  );
  // And named although it lapses no more: it harms nobody (the Lead 1).
  const named = await call('POST', `/api/users/${kim.id}/passphrase`, KEY, {
    ...act,
    lapses: [doc.id],
  });
  t.equal(named.status, 202, 'named, though nothing of it lapses');
  t.ok(
    (await signed(named.json?.change, fresh)).status < 300,
    'given all the same'
  );
});

test('lapse414: a passkey revoked in its row alone, then by the owner: it lapses (339177b3’s F)', async (t) => {
  const fresh = devices.fresh!;
  const spare = await inCompany(async () => owner.another(fresh, 'Spare'));
  // Confirmed by the spare alone: its revoke is all that lapses A10.
  const thu = await withPasskeysOn('Thu Sample', fresh, t);
  t.equal(await confirm(thu, spare), 200, 'the spare confirms Thu');
  const a10 = await asked();
  t.equal((await approve(thu.token, a10.id)).status, 200, 'Thu approves');
  const knex: Any = await knexOf(companyFyo()!);
  await knex('ApproverPasskey')
    .where({ deviceName: 'Spare' })
    .update({ revokedAt: new Date() });
  t.equal(await statusOf(a10.id), 'approved', 'the row alone lapses nothing');
  const step = await revokeStart(spare, fresh);
  t.deepEqual(
    (step as Any).statement?.lapses,
    [a10.id],
    'the owner’s revoke names A10'
  );
  is(await revokeSign(step, fresh), 'done');
  t.equal(await statusOf(a10.id), 'lapsed', 'A10 lapsed');
  t.deepEqual(await lapses(a10.id), [LAPSE], 'with a lapse of its own');
});

test('lapse414: at a fork, whom a passkey from before it confirmed still counts for the lapse (core-dev K3)', async (t) => {
  // Hoa stands on the fresh phone, from before any fork. No fork in the
  // file: the chain as read is given one.
  const names = (found: { person: { fullName?: unknown } }[]) =>
    new Set(found.map((c) => String(c.person.fullName)));
  await inCompany(async () => {
    const fyo = companyFyo()!;
    const read = await readPasskeys(fyo);
    t.deepEqual(read.broken, [], 'the file itself has no fork');
    const forked = { ...read, broken: [...read.broken, 'FORK' as const] };
    t.notOk(
      names(await confirmations(fyo, false, forked)).has('Hoa Sample'),
      'deciding at a fork: nobody counts (the condition took effect)'
    );
    t.ok(
      names(await confirmations(fyo, true, forked)).has('Hoa Sample'),
      'for the lapse: Hoa counts'
    );
  });
});

test('lapse414: teardown', async (t) => {
  await running?.close();
  running = null;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass();
});
