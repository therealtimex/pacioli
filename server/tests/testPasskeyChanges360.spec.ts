/**
 * Issue 360, part 5: with passkeys, what the owner's key opened alone waits
 * for the owner's passkey (server/passkeyGuard.ts, passkeyChanges.ts).
 *
 * 1. Without a passkey every route answers as before.
 * 2. With one, a write that loosens is stored and changes nothing; what only
 *    refuses more goes through; a refusal is the route's own.
 * 3. On the device, the same request runs by its own route, once, and only
 *    if it does exactly what was signed.
 *
 * A synthetic company in the run's temp folder only (shared rule 9).
 */
import { AsyncLocalStorage } from 'async_hooks';
import { execFile } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import { getPeriodLock } from 'models/closing/periodLock';
import { clearPostedReadingCaches } from 'models/baseModels/Invoice/Invoice';
import { storedTimeZone } from 'models/companyTimeZone';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import {
  Answer,
  changesWaiting,
  finishChange,
  Perform,
  proposeChange,
  startChange,
} from '../../agent-tools/passkeyChanges';
import {
  finishDecision,
  startDecision,
} from '../../agent-tools/passkeyDecisions';
import { passkeyState } from '../../agent-tools/passkeyState';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { knexOf } from '../../agent-tools/tests/dbFailures';
import { MAI, Person, told } from '../../agent-tools/tests/passkeyPerson360';
import { runInCompany } from '../../agent-tools/companyContext';
import { serialized } from '../../agent-tools/invoke';
import {
  purchaseOrderApprovalAbove,
  setPurchaseOrderApprovalAbove,
} from '../../agent-tools/selfApproval';
import { companyById, companyFyo } from '../companies';
import { setBackupAppRoot } from '../companyArchive';
import { OWNER_KEY_ALONE, performer } from '../passkeyGuard';
import { PASSKEYS_FILE, RULES_FILE } from '../rulesMemory';
import { withPerson } from '../routes/device';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-passkey-changes-0123456789';
const AGENT = 'main-agent-token-for-passkey-changes-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-changes-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const ME: ApproverWho = { kind: 'owner' };
const SETTINGS = '/api/approvals/settings';
const LOCK = '/api/approvals/period-lock';
const RULES = '/api/approvals/rules';

let running: RunningServer | null = null;
let fyo: Fyo;
let owner: Person;
let phone: Device;
/** Mai's sign-in: a named approver without a passkey. */
let mai = '';

async function call(method: string, p: string, body?: unknown, token = OWNER) {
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
const post = (p: string, body: object, token?: string) =>
  call('POST', p, { ...act, ...body }, token);
const zone = () => storedTimeZone(fyo);
/** As a request of this company runs. */
const inCompany = <T>(run: () => Promise<T>) =>
  runInCompany(companyById('main')!, run);
const rowsOf = async (table: string, fields = ['name']) =>
  (await fyo.db.getAllRaw(table, {
    fields,
    orderBy: 'name',
    order: 'asc',
  })) as Any[];

const start = async (id: string) =>
  (await startChange(
    owner.here,
    { id, by: await owner.name(phone) },
    ME,
    performer(running!.router)
  )) as Any;
const sign = (asked: Any, device = phone) =>
  device.sign({ challenge: Buffer.from(asked.options.challenge, 'base64url') });
const finish = (asked: Any, device = phone) =>
  finishChange(
    owner.here,
    asked.ceremony,
    sign(asked, device),
    ME,
    performer(running!.router)
  );

/** Asks for a change that has to wait. */
async function waits(t: Test, p: string, body: object): Promise<Any> {
  const { status, json } = await post(p, body);
  t.equal(status, 202, `${p} waits: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

test('360: before any passkey', async (t) => {
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    OWNER,
    AGENT,
  ];
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: {
      companyName: 'Synthetic Change Org',
      country: 'United States',
    },
  });
  fyo = companyFyo()!;
  const done = await post(SETTINGS, { timeZone: 'Asia/Bangkok' });
  t.equal(done.status, 200, 'the key alone, as before');
  const org = await post(SETTINGS, { organizationType: 'nonprofit' });
  t.equal(org.status, 200, JSON.stringify(org.json).slice(0, 200));
  t.equal(await zone(), 'Asia/Bangkok');
  t.deepEqual(await rowsOf('ApproverChange'), []);

  owner = new Person(fyo);
  phone = (await owner.first()).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
});

test('360: a change waits, and changes nothing', async (t) => {
  const actions = (await rowsOf('ApproverAction')).length;
  const asked = await waits(t, SETTINGS, { timeZone: 'Asia/Tokyo' });
  t.equal(asked.change, 'CHG-000001');
  t.equal(asked.confirmOn, ORIGIN, 'where it is confirmed');
  t.equal(asked.does.length, 1, 'what it would record');
  t.match(JSON.stringify(asked.does), /Asia\/Tokyo/);
  t.match(JSON.stringify(asked.does), /Asia\/Bangkok/, 'and from what');
  t.equal(await zone(), 'Asia/Bangkok', 'nothing is changed');
  t.equal(
    (await rowsOf('ApproverAction')).length,
    actions,
    'nothing is recorded'
  );
  const again = await waits(t, SETTINGS, { timeZone: 'Asia/Tokyo' });
  t.equal(again.change, asked.change, 'the same request waits once');
  t.equal(again.expiresAt, asked.expiresAt, 'and no longer for that');

  t.equal((await changesWaiting(fyo, 'owner')).length, 1);
  t.equal((await changesWaiting(fyo, 'APC-0001')).length, 0);
  const later = new Date(Date.now() + 25 * 3_600_000);
  t.equal((await changesWaiting(fyo, 'owner', later)).length, 0, 'a day');
});

test('360: what does not wait', async (t) => {
  const wrong = await post(SETTINGS, { timeZone: 'Nowhere/Atall' });
  t.equal(wrong.status, 400, 'a refusal is the route’s own');
  t.match(JSON.stringify(wrong.json), /timeZone/);
  t.equal((await post(SETTINGS, { colour: 'red' })).status, 400);
  t.equal((await post(SETTINGS, {}, AGENT)).status, 403, 'not the agent');
  t.equal((await post(SETTINGS, {}, 'nobody')).status, 401);
  t.equal((await changesWaiting(fyo, 'owner')).length, 1, 'none is stored');

  const on = await post(SETTINGS, { requireSecondApprover: true });
  t.equal(on.status, 200, 'it only refuses more');
  await waits(t, SETTINGS, { requireSecondApprover: false });
  await waits(t, SETTINGS, {
    requireSecondApprover: true,
    timeZone: 'Asia/Seoul',
  });

  const limit = (purchaseOrderApprovalAbove: unknown) =>
    post(SETTINGS, { purchaseOrderApprovalAbove });
  t.equal((await limit('100')).status, 200, 'a first limit');
  t.equal((await limit('50')).status, 200, 'a lower one');
  t.equal((await limit('60')).status, 202, 'a higher one');
  t.equal((await limit(null)).status, 202, 'none');

  t.equal((await post(LOCK, { lockDate: '2026-01-31' })).status, 200);
  t.equal((await post(LOCK, { lockDate: '2026-02-28' })).status, 200);
  const earlier = await waits(t, LOCK, {
    ...{ lockDate: '2026-01-31', reopen: true },
  });
  t.deepEqual(
    earlier.does,
    [
      {
        action: 'period_lock',
        detail: { from: '2026-02-28', to: '2026-01-31' },
      },
    ],
    'and says what it does'
  );
  await waits(t, LOCK, { lockDate: null, reopen: true });
  t.equal((await getPeriodLock(fyo)).lockDate, '2026-02-28', 'it stays closed');
});

test('360: confirmed on the device', async (t) => {
  const [{ change }] = await changesWaiting(fyo, 'owner');
  const asked = await start(change);
  t.equal(asked.statement.route, `POST ${SETTINGS}`);
  t.equal(asked.statement.member, 'timeZone');
  t.deepEqual(asked.statement.new, { ...act, timeZone: 'Asia/Tokyo' });
  t.equal(asked.statement.does.length, 1);

  const stranger = new Device();
  t.notEqual(await told(() => finish(asked, stranger)), 'done', 'not another');
  t.equal(await zone(), 'Asia/Bangkok');

  const twice = await start(change);
  const done = await finish(twice);
  t.equal(done.status, 200, JSON.stringify(done.payload));
  t.equal(await zone(), 'Asia/Tokyo');
  const [row] = await rowsOf('ApproverChange', [
    'name',
    'status',
    'decidedAt',
    'passkey',
    'passkeyStatement',
  ]);
  t.deepEqual(
    [row.status, row.decidedAt, row.passkey],
    ['confirmed', twice.statement.issuedAt, phone.key.credentialId]
  );
  t.deepEqual(JSON.parse(row.passkeyStatement), twice.statement);
  const actions = await rowsOf('ApproverAction', ['name', 'action', 'detail']);
  t.ok(
    actions.some(
      (a) => a.action === 'passkey_change' && a.detail.includes(change)
    ),
    'recorded'
  );

  // After a lost phone, the owner looks through what it confirmed.
  const [mine] = (await passkeyState(fyo)).passkeys;
  t.deepEqual(mine.signed, [
    {
      ...{ change, route: `POST ${SETTINGS}`, member: 'timeZone' },
      at: twice.statement.issuedAt,
    },
  ]);
  t.equal(await told(() => finish(twice)), 'CEREMONY_ENDED', 'once');
  t.equal(await told(() => finish(asked)), 'NOT_PENDING', 'nor by the other');
  t.equal(await told(() => start(change)), 'NOT_PENDING');
  t.equal(await zone(), 'Asia/Tokyo');
});

test('360: only what was signed', async (t) => {
  const one = await waits(t, SETTINGS, { timeZone: 'Asia/Seoul' });
  const other = await waits(t, SETTINGS, { timeZone: 'Asia/Dubai' });
  const first = await start(one.change);
  t.equal((await finish(await start(other.change))).status, 200);
  const counted = await rowsOf('ApproverAction');
  t.equal(
    await told(() => finish(first)),
    'CHANGED_MEANWHILE',
    'it would replace something else now'
  );
  t.equal(await zone(), 'Asia/Dubai');
  t.equal((await rowsOf('ApproverAction')).length, counted.length, 'undone');
  t.equal((await finish(await start(one.change))).status, 200, 'asked again');
  t.equal(await zone(), 'Asia/Seoul');

  const back = await waits(t, SETTINGS, { timeZone: 'Asia/Dubai' });
  const same = await start(back.change);
  await fyo.singles.SystemSettings!.setAndSync('timeZone', 'Asia/Dubai');
  t.notEqual(await told(() => finish(same)), 'done', 'nothing to change now');
});

test('360: a change that an agent tool writes for the owner', async (t) => {
  const { change, does } = await waits(t, '/api/approvals/donor-restrictions', {
    action: 'create',
    name: 'Roof (synthetic)',
    purpose: 'A new roof',
    kind: 'Purpose',
  });
  t.equal(does[0].action, 'DonorRestrictionAdded', 'its audit record');
  t.equal(does[0].detail.before, null);
  t.match(JSON.stringify(does[0].detail.after), /A new roof/);
  t.deepEqual(await rowsOf('DonorRestriction'), []);
  const asked = await start(change);
  t.deepEqual(asked.statement.does, does);
  const done = await finish(asked);
  t.equal(done.status, 200, JSON.stringify(done.payload));
  t.equal((await rowsOf('DonorRestriction')).length, 1);
});

test('360: the rules, and what is not tried first', async (t) => {
  const from = (await call('GET', RULES)).json.rules;
  t.equal(from.state, 'none');
  const rules = [
    {
      approvers: ['owner'],
      above: null,
      kinds: [{ schemaName: 'SalesInvoice', action: 'submit' }],
      together: 0,
      passkey: true,
    },
  ];
  // To end the asking, a version without any rule is one to sign as well.
  for (const stopAsking of ['yes', 1])
    t.equal(
      (await post(RULES, { rules: [], from: null, stopAsking })).status,
      400
    );
  const same = await post(RULES, { rules: [], from: null });
  t.deepEqual([same.status, same.json.changed], [200, false]);
  const none = { rules: [], from: null, stopAsking: true };
  const stop = await waits(t, RULES, none);
  const { statement } = await start(stop.change);
  t.deepEqual([statement.member, statement.new], ['rules', []]);
  t.ok(statement.payloadHash);
  await post('/api/approvals/changes/discard', { changes: [stop.change] });

  const asked = await waits(t, RULES, { rules, from: null });
  t.equal((await call('GET', RULES)).json.rules.state, 'none');
  const shown = await start(asked.change);
  t.equal(shown.statement.member, 'rules', JSON.stringify(shown).slice(0, 300));
  t.ok(shown.statement.payloadHash);
  const done = await finish(shown);
  t.equal(done.status, 200, JSON.stringify(done.payload));
  t.equal((await call('GET', RULES)).json.rules.state, 'inForce');

  const person = await waits(t, '/api/approvals/credentials', {
    kind: 'approver',
    fullName: 'Mai (synthetic)',
  });
  t.equal(person.does, null);
  t.equal((await rowsOf('ApproverCredential')).length, 0, 'nobody is let in');
  const keyAsked = await start(person.change);
  const made = await finish(keyAsked);
  t.equal(made.status, 201, 'the route’s own answer');
  t.equal((await rowsOf('ApproverCredential')).length, 1);
  mai = (made.payload as Any).token;
  // Issue 414 U3.2b, K3 (core-dev's D4): the long key only in that answer.
  const sha = (v: string) => createHash('sha256').update(v).digest('hex');
  const [row] = await rowsOf('ApproverCredential', ['tokenDigest']);
  t.equal(
    keyAsked.statement.secret,
    sha(String(row.tokenDigest)),
    'D4: the passkey signed for this very key, by its digest'
  );
  t.notEqual(keyAsked.statement.secret, sha(mai), 'never the key’s plain hash');
  const holding: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (fs.readFileSync(f).includes(mai)) holding.push(e.name);
    }
  };
  walk(dir);
  t.deepEqual(holding, [], 'K3: no file in the data folder holds the key');
});

test('365: a new sign-in in place of an old one waits too', async (t) => {
  const SIGN_INS = '/api/approvals/credentials';
  const who = { kind: 'viewer', fullName: 'Rob (synthetic)' };
  const first = await waits(t, SIGN_INS, who);
  const made = (await finish(await start(first.change))).payload as Any;
  const rob = async () =>
    (await rowsOf('ApproverCredential', ['name', 'fullName', 'revokedAt']))
      .filter((r) => r.fullName === who.fullName)
      .map((r) => !!r.revokedAt);
  const again = await waits(t, SIGN_INS, {
    ...who,
    replaces: made.credential.id,
  });
  t.deepEqual(await rob(), [false], 'nothing has ended yet');
  const shown = await start(again.change);
  t.match(shown.statement.member, /replaces/, 'the device says so');
  t.equal((await finish(shown)).status, 201);
  t.deepEqual(await rob(), [true, false], 'the old one and the new one');

  // The page says beforehand when the owner can't make one.
  const canNot = async () => (await call('GET', SIGN_INS)).json.cannotMake;
  t.equal(await canNot(), undefined);
  const knex: Any = await knexOf(fyo);
  const keys = await knex('ApproverPasskey').select();
  await knex('ApproverPasskey').del();
  t.equal(await canNot(), true, 'none of the owner’s passkeys is there');
  await knex('ApproverPasskey').insert(keys);
  t.equal(await canNot(), undefined);
});

test('414: a passphrase is made only once the passkey is given', async (t) => {
  const users = async () =>
    ((await call('GET', '/api/users')).json.users as Any[]).filter(
      (u) => u.name === 'Una (synthetic)'
    );
  const asked = await waits(t, '/api/users', {
    kind: 'viewer',
    fullName: 'Una (synthetic)',
  });
  t.equal(asked.does, null, 'not tried first: it would make one');
  t.deepEqual(await users(), [], 'nobody is let in');
  const made = await finish(await start(asked.change));
  t.equal(made.status, 201, JSON.stringify(made.payload).slice(0, 80));
  const first = (made.payload as Any).passphrase as string;
  t.match(first, /^[a-z]{4}(-[a-z]{4}){4}$/, 'shown where it was confirmed');
  const [una] = await users();
  t.equal(una.password, 'waits');

  const again = await waits(t, `/api/users/${una.signIn}/passphrase`, {});
  const signIn = (password: string) =>
    call('POST', '/api/sign-in', { name: 'Una (synthetic)', password }, '');
  t.equal((await signIn(first)).status, 200, 'the first one still works');
  // Whose it is, by name, before the passkey signs (339177b3's S3).
  const shownAgain = (await withPerson(fyo, await start(again.change))) as Any;
  t.deepEqual(shownAgain.user, {
    id: una.signIn,
    kind: 'viewer',
    name: 'Una (synthetic)',
  });
  const nobody = (await withPerson(fyo, {
    statement: { route: 'POST /api/users/APC-NOBODY/passphrase' },
  })) as Any;
  t.equal(nobody.user, null, 'a number nobody has: no name');
  const next = await finish(shownAgain);
  const second = (next.payload as Any).passphrase as string;
  t.equal((await signIn(first)).status, 401, 'now it doesn’t');
  t.equal((await signIn(second)).status, 200);
  const kept = JSON.stringify([
    await rowsOf('ApproverChange', ['*']),
    await rowsOf('ApproverAction', ['*']),
  ]);
  t.notOk(
    [first, second].some((p) => kept.includes(p)),
    'neither is kept'
  );

  // What only takes away doesn't wait.
  const seen = await post(`/api/users/${una.signIn}/confirm`, {});
  t.notEqual(seen.status, 202, 'nor does Seen');
  const gone = await post(`/api/users/${una.signIn}/remove`, {});
  t.equal(gone.status, 200, JSON.stringify(gone.json).slice(0, 120));
  t.deepEqual(await users(), []);
});

test('360: agents always need their key', async (t) => {
  const ALWAYS = '/api/agent-access/always';
  // Issue 372: a new company starts with it on.
  const again = await post(ALWAYS, { always: true });
  t.deepEqual([again.status, again.json.changed], [200, false], 'on already');
  const words = await post(ALWAYS, { always: true, reason: '' });
  t.equal(words.status, 400, 'its own refusal, in its own words');
  t.equal(words.json.success, undefined);
  const off = await waits(t, ALWAYS, { always: false });
  t.equal(off.does, null, 'not tried first');
  const still = await post(ALWAYS, { always: true });
  t.deepEqual([still.status, still.json.changed], [200, false], 'still on');
  const done = await finish(await start(off.change));
  t.deepEqual([done.status, (done.payload as Any).changed], [200, true]);
  const on = await post(ALWAYS, { always: true });
  t.deepEqual([on.status, on.json.changed], [200, true], 'on: at once');
});

let toolCalls = 0;
async function tool(name: string, input: object) {
  const { status, json } = await call(
    'POST',
    `/api/agent-tools/${name}`,
    {
      ...input,
      idempotencyKey: `changes360-${++toolCalls}-abcdefgh`,
      agentId: 'agent-1',
      reason: 'synthetic',
    },
    AGENT
  );
  if (status !== 200)
    throw new Error(`${name}: ${JSON.stringify(json).slice(0, 300)}`);
  return json.result;
}

test('360: a covered document, with the owner’s key alone', async (t) => {
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  await tool('create_party', {
    name: 'Buyer',
    role: 'Customer',
    defaultAccount: '1110 - Accounts receivable',
  });
  await tool('create_item', {
    name: 'Service',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: await leaf('Income'),
    expenseAccount: await leaf('Expense'),
    tax: null,
  });
  const { name } = await tool('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-06-01',
    items: [{ item: 'Service', quantity: 1, rate: '10.00', tax: null }],
  });
  const { approval } = await tool('request_approval', {
    schemaName: 'SalesInvoice',
    name,
    action: 'submit',
  });
  const decide = `/api/approvals/${String(approval.id)}/decide`;
  for (const approverKind of ['human', 'delegate']) {
    const no = await post(decide, { decision: 'approve', approverKind });
    t.equal(no.status, 403, `${approverKind}: ${JSON.stringify(no.json)}`);
  }
  // The command line has no browser, so no device either.
  const cli = (what: string) =>
    new Promise<{ code: number; said: string }>((done) =>
      execFile(
        process.execPath,
        [
          path.join(__dirname, '../../agent-tools/approvals-cli.mjs'),
          what,
          String(approval.id),
          '--reason',
          'synthetic',
          '--approver',
          'Sample Owner',
          '--base-url',
          running!.url,
        ],
        { env: { ...process.env, PACIOLI_APPROVER_TOKEN: OWNER } },
        (error, out, err) => done({ code: error ? 1 : 0, said: out + err })
      )
    );
  const refused = await cli('approve');
  t.equal(refused.code, 1);
  t.match(refused.said, /passkey/, refused.said.slice(-400));
  t.match(refused.said, /books\.example/, 'and says where');
  const status = async () =>
    (await call('GET', `/api/approvals/${String(approval.id)}`)).json.approval
      .status;
  t.equal(await status(), 'pending');
  t.equal((await cli('show')).code, 0, 'it still shows');
  t.equal((await cli('reject')).code, 0, 'and rejects');
  t.equal(await status(), 'rejected');
});

test('360: the lines of posted invoices, put back', async (t) => {
  // Issue 384. The buyer and the service are the test's before this one.
  const PUT = '/api/approvals/put-lines-back';
  const sell = async (rate: string) => {
    const { name } = await tool('create_draft_sales_invoice', {
      party: 'Buyer',
      date: '2026-06-01',
      items: [{ item: 'Service', quantity: 2, rate, tax: null }],
    });
    const of = { schemaName: 'SalesInvoice', name };
    const { approval } = await tool('request_approval', {
      ...of,
      action: 'submit',
    });
    const asked = await startDecision(owner.here, {
      id: approval.id,
      by: await owner.name(phone),
      reason: 'synthetic',
    });
    await finishDecision(owner.here, asked.ceremony, sign(asked));
    await tool('submit_document', of);
    return of;
  };
  const invoices = [await sell('10.00'), await sell('20.00')];
  const [one, two] = invoices;
  const rate = async (of: { name: string }) => {
    const [row] = (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['rate'],
      filters: { parent: of.name },
    })) as { rate: string }[];
    // As the books read it, whatever they remember of posted invoices.
    const doc = await fyo.doc.getDoc('SalesInvoice', of.name);
    await doc.load();
    return [Number(row.rate), ((doc.items as Any[])[0].rate as Any).float];
  };
  const knex = (await knexOf(fyo)) as Any;
  const move = (of: { name: string }, to: string) =>
    knex('SalesInvoiceItem').where({ parent: of.name }).update({ rate: to });

  /** What the core says of a return for one of the two. */
  const part = async (of: { name: string }) => {
    try {
      await tool('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: of.name,
        date: '2026-06-02',
        lines: [{ item: 'Service', quantity: 1 }],
        returnReason: 'synthetic',
      });
      return 'drafted';
    } catch (e) {
      return /Changed invoices/.test(String(e)) ? 'refused' : String(e);
    }
  };

  const none = await post(PUT, { invoices });
  t.deepEqual(
    [none.status, none.json.changed, none.json.invoices.map((i: Any) => i.why)],
    [200, false, ['nothingMoved', 'nothingMoved']],
    'nothing to put back: answered, and nothing waits'
  );
  await move(one, '5.5');
  await move(two, '7');
  const { change } = await waits(t, PUT, { invoices });
  t.deepEqual(
    [await rate(one), await rate(two)],
    [
      [5.5, 5.5],
      [7, 7],
    ]
  );
  t.equal(await part(one), 'refused', 'only tried: its lines are as they were');
  const asked = await start(change);
  t.equal(await part(one), 'refused', 'also after it was shown');
  t.deepEqual(
    asked.statement.does.map(({ action, detail }: Any) => [
      action,
      detail.name,
      detail.lines.map((l: Any) => [Number(l.approved), Number(l.now)]),
    ]),
    [
      ['put_lines_back', one.name, [[10, 5.5]]],
      ['put_lines_back', two.name, [[20, 7]]],
    ],
    'the device shows each line, before and after'
  );
  // One of them is something else by now: neither is written.
  await move(two, '8');
  t.equal(await told(() => finish(asked)), 'CHANGED_MEANWHILE');
  t.deepEqual(
    [await rate(one), await rate(two)],
    [
      [5.5, 5.5],
      [8, 8],
    ]
  );
  t.equal(await part(one), 'refused', 'nor by one that was refused');
  const again = await start(change);
  const done = await finish(again);
  t.equal(done.status, 200, JSON.stringify(done.payload));
  t.equal(await part(one), 'drafted', 'now it goes back');
  t.deepEqual(
    [await rate(one), await rate(two)],
    [
      [10, 10],
      [20, 20],
    ]
  );
  const actions = (
    await rowsOf('ApproverAction', ['name', 'action', 'detail'])
  ).filter((a) => a.action === 'put_lines_back');
  t.deepEqual(
    actions.map((a) => JSON.parse(a.detail).name),
    [one.name, two.name],
    'each is recorded, once'
  );
});

test('360: what a run read of an invoice ends with it', async (t) => {
  // Issue 384. A posted invoice's bases are kept by when it was written, and
  // a run that is undone puts the invoice back, not what was read of it.
  // Only a posted one's are: a draft's would tell nothing here.
  const posted = (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { submitted: true, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map(({ name }) => name);
  t.equal(posted.length, 2, 'the two that the test before this one posted');
  const lines = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['name'],
    filters: { parent: ['in', posted] },
  })) as { name: string }[];
  const read = async (invoice: string) => {
    const doc = (await fyo.doc.getDoc('SalesInvoice', invoice)) as Any;
    await doc.load();
    return (await doc.postedBases()) as Any[];
  };
  const bases = async () => {
    const all: number[][] = [];
    for (const name of posted)
      all.push((await read(name)).map((m: Any) => m.float));
    return all;
  };
  const was = await bases();
  for (const name of posted)
    t.equal(await read(name), await read(name), `${name}: its bases are kept`);
  const seen: number[][][] = [];
  const reads =
    (end: () => Answer): Perform =>
    async () => {
      for (const { name } of lines)
        await fyo.db.update('SalesInvoiceItem', {
          name,
          amount: fyo.pesa(777),
        });
      clearPostedReadingCaches();
      seen.push(await bases());
      return end();
    };
  const goes = reads(() => ({ status: 200, payload: { success: true } }));
  const { change } = (await proposeChange(
    fyo,
    { method: 'POST', path: SETTINGS, body: { ...act, timeZone: 'Asia/Dili' } },
    ME,
    goes
  )) as Any;
  t.deepEqual(await bases(), was, 'only tried');
  const ask = async () =>
    (await startChange(
      owner.here,
      { id: change, by: await owner.name(phone) },
      ME,
      goes
    )) as Any;
  const finishing = (asked: Any, perform: Perform) =>
    finishChange(owner.here, asked.ceremony, sign(asked), ME, perform);

  const asked = await ask();
  t.deepEqual(await bases(), was, 'and shown');
  const no = await finishing(
    asked,
    reads(() => ({ status: 409, payload: { success: false } }))
  );
  t.equal(no.status, 409);
  t.deepEqual(await bases(), was, 'and refused');

  const again = await ask();
  t.deepEqual(await bases(), was, 'shown again');
  const broke = await finishing(
    again,
    reads(() => {
      throw new Error('it broke after it had read');
    })
  ).then(
    () => 'done',
    (error: Error) => error.message
  );
  t.equal(broke, 'it broke after it had read');
  t.deepEqual(await bases(), was, 'and broken off');

  t.equal(seen.length, 5);
  t.ok(
    seen.every((now) => now.every((one, k) => String(one) !== String(was[k]))),
    `each had read another: ${JSON.stringify([was, ...seen])}`
  );
});

test('360: a named approver changes nothing without their own passkey', async (t) => {
  const letter = { schemaName: 'JournalEntry', name: 'JV-1', value: '5.00' };
  const no = await post('/api/approvals/contribution-value', letter, mai);
  t.deepEqual(
    [no.status, no.json.code, no.json.details?.reason],
    [403, 'PASSKEY_REQUIRED', 'NO_PASSKEY'],
    JSON.stringify(no.json)
  );
  const lock = await post(LOCK, { lockDate: null, reopen: true }, mai);
  t.equal(lock.status, 403, 'nor what is the owner’s');

  const { change } = await waits(t, SETTINGS, { timeZone: 'Asia/Manila' });
  const other = new Person(fyo, MAI);
  t.equal(
    await told(() =>
      startChange(
        other.here,
        { id: change, by: 'PK-0001' },
        { kind: 'approver', id: 'APC-0001', fullName: 'Mai (synthetic)' },
        performer(running!.router)
      )
    ),
    'NOT_YOURS'
  );
});

test('360: nothing comes between', async (t) => {
  const before = await zone();
  const { change } = await waits(t, SETTINGS, { timeZone: 'Asia/Kolkata' });
  // Other people's requests, while each step runs.
  const read = () => post(LOCK, { lockDate: '2026-03-31' });
  const [asked, ...locks] = await Promise.all([
    start(change),
    read(),
    read(),
    read(),
  ]);
  t.deepEqual(
    locks.map((l) => l.status),
    [200, 200, 200]
  );
  t.equal(await zone(), before, 'the try is undone, and only the try');
  t.equal((await getPeriodLock(fyo)).lockDate, '2026-03-31', 'theirs stays');
  const [done, late] = await Promise.all([
    finish(asked),
    post(LOCK, { lockDate: '2026-04-30' }),
  ]);
  t.deepEqual([done.status, late.status], [200, 200]);
  t.equal(await zone(), 'Asia/Kolkata');
  t.equal((await getPeriodLock(fyo)).lockDate, '2026-04-30');
});

test('360: another request in the middle of a step', async (t) => {
  // Sent while the route runs, and given time to come between.
  const meanwhile = (lockDate: string) => {
    const sent: { status: number }[] = [];
    const all: Promise<unknown>[] = [];
    const perform: Perform = async (asked, as) => {
      all.push(post(LOCK, { lockDate }).then((r) => sent.push(r)));
      await new Promise((done) => setTimeout(done, 300));
      return performer(running!.router)(asked, as);
    };
    return { sent, all, perform };
  };
  const stays = async (m: ReturnType<typeof meanwhile>, day: string) => {
    await Promise.all(m.all);
    t.equal(m.sent[0]?.status, 200);
    t.equal((await getPeriodLock(fyo)).lockDate, day, `${day} is kept`);
  };
  const a = meanwhile('2026-05-01');
  const asked = {
    method: 'POST',
    path: SETTINGS,
    body: { ...act, timeZone: 'Asia/Tehran' },
  };
  const proposed = await inCompany(() =>
    proposeChange(fyo, asked, ME, a.perform)
  );
  await stays(a, '2026-05-01');
  const id = (proposed as Any).change as string;
  const b = meanwhile('2026-05-02');
  const by = await inCompany(() => serialized(() => owner.name(phone)));
  await inCompany(async () =>
    startChange(owner.here, { id, by }, ME, b.perform)
  );
  await stays(b, '2026-05-02');
});

test('360: only as it was signed, whatever the run does', async (t) => {
  const real = performer(running!.router);
  /** Why it is refused, by the ceremony or in the route's answer. */
  const with_ = async (asked: Any, perform: Perform, here = owner.here) => {
    let reason = 'done';
    const thrown = await told(async () => {
      const { status, payload } = await finishChange(
        here,
        asked.ceremony,
        sign(asked),
        ME,
        perform
      );
      if (status >= 400) reason = (payload as Any).details?.reason;
    });
    return thrown === 'done' ? reason : thrown;
  };
  const actions = async () => (await rowsOf('ApproverAction')).length;

  const { change } = await waits(t, SETTINGS, { timeZone: 'Asia/Kabul' });
  const before = [await zone(), await actions()];
  const other: Perform = (asked, as) =>
    real({ ...asked, body: { ...asked.body, timeZone: 'Asia/Karachi' } }, as);
  t.equal(await with_(await start(change), other), 'CHANGED_MEANWHILE');
  t.deepEqual([await zone(), await actions()], before, 'undone');

  const { here } = owner;
  for (const elsewhere of [
    { ...here, company: { ...here.company, id: 'acme' } },
    { ...here, company: { ...here.company, name: 'Another Co' } },
    { ...here, rpId: 'other.example' },
  ])
    t.equal(
      await with_(await start(change), real, elsewhere),
      'COMPANY_CHANGED'
    );

  // The rules: another version, and none at all.
  const { version, hash } = (await call('GET', RULES)).json.rules.inForce;
  const rule = (above: string) => [
    {
      approvers: ['owner'],
      above,
      kinds: [{ schemaName: 'SalesInvoice', action: 'submit' }],
      together: 0,
      passkey: true,
    },
  ];
  const asked = await waits(t, RULES, {
    rules: rule('100'),
    from: { version, hash },
  });
  /** The copies beside the company file: nothing undoes a write to them. */
  const beside = () =>
    [RULES_FILE, PASSKEYS_FILE].map((f) =>
      fs.readFileSync(path.join(dir, f), 'utf8')
    );
  const kept = beside();
  const looser: Perform = (a, as) =>
    real({ ...a, body: { ...a.body, rules: rule('100000') } }, as);
  t.equal(await with_(await start(asked.change), looser), 'CHANGED_MEANWHILE');
  const nothing: Perform = () =>
    Promise.resolve({ status: 200, payload: { success: true } });
  t.equal(await with_(await start(asked.change), nothing), 'CHANGED_MEANWHILE');
  t.equal(
    (await call('GET', RULES)).json.rules.inForce.hash,
    hash,
    'as before'
  );
  t.deepEqual(beside(), kept, 'and so are the copies beside the file');

  // Refused after all: the route's answer, and nothing is kept.
  const bad = await waits(t, '/api/approvals/credentials', {
    kind: 'nobody',
    fullName: 'Synthetic',
  });
  const count = await actions();
  const no = await finish(await start(bad.change));
  t.equal(no.status, 400, JSON.stringify(no.payload));
  t.equal(await actions(), count, 'not recorded as confirmed');
  t.ok(
    (await changesWaiting(fyo, 'owner')).some((c) => c.change === bad.change),
    'it still waits'
  );
});

test('360: a stored request is never a header from outside', async (t) => {
  const before = await zone();
  for (const headers of <Record<string, string>[]>[
    { authorization: 'Bearer x', who: 'owner' },
    { passkey: phone.key.credentialId, 'x-pacioli-signed': 'yes' },
  ]) {
    const res = await fetch(`${running!.url}${SETTINGS}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ ...act, timeZone: 'Asia/Baku' }),
    });
    t.equal(res.status, 401);
  }
  t.equal(await zone(), before);
});

test('360: a change that waits says so, and can be taken back', async (t) => {
  const DISCARD = '/api/approvals/changes/discard';
  const before = await zone();
  const waiting = async () =>
    (await changesWaiting(fyo, 'owner')).map((c) => c.change);
  await post(DISCARD, { changes: 'all' });
  t.deepEqual(await waiting(), []);
  const one = await waits(t, SETTINGS, { timeZone: 'Asia/Tokyo' });
  t.equal(one.waitsFor, 'passkey');
  t.match(one.message, /^Nothing has changed yet\./);
  t.ok(one.message.includes(one.change));
  t.notOk('changed' in one, 'which would say that there is nothing to do');
  const two = await waits(t, SETTINGS, { timeZone: 'Asia/Seoul' });
  t.deepEqual(await waiting(), [one.change, two.change]);

  for (const changes of [undefined, [], 'CHG-000001', [5], {}])
    t.equal((await post(DISCARD, { changes })).status, 400);
  t.equal((await post(DISCARD, { changes: 'all' }, AGENT)).status, 403);
  const hers = await post(DISCARD, { changes: [one.change] }, mai);
  t.equal(hers.json.details?.reason, 'NOT_PENDING', 'nobody else’s');
  t.deepEqual(
    (await post(DISCARD, { changes: 'all' }, mai)).json.discarded,
    []
  );
  const both = await post(DISCARD, { changes: [one.change, 'CHG-999999'] });
  t.equal(both.json.details?.reason, 'NOT_PENDING', 'all of them or none');
  t.deepEqual(await waiting(), [one.change, two.change]);

  // One that Mai asked for: hers, and the owner's to end.
  const knex = (await knexOf(fyo)) as Any;
  const three = await waits(t, SETTINGS, { timeZone: 'Asia/Manila' });
  await knex('ApproverChange')
    .where({ name: three.change })
    .update({ proposedBy: 'APC-0001' });
  const list = async (token?: string) =>
    (await call('GET', '/api/approvals/passkeys', undefined, token)).json
      .changes as Any[];
  t.deepEqual(
    (await list()).map((c) => c.proposedBy),
    ['owner', 'owner', 'APC-0001']
  );
  t.deepEqual(
    (await list(mai)).map((c) => c.change),
    [three.change]
  );
  const ended = await post(DISCARD, { changes: [three.change] });
  t.deepEqual(ended.json.discarded, [three.change]);

  const asked = await start(one.change);
  const done = await post(DISCARD, { changes: [one.change] });
  t.deepEqual(done.json.discarded, [one.change]);
  t.deepEqual(await waiting(), [two.change]);
  const late = await told(() => finish(asked));
  t.match(late, /NOT_PENDING/, 'signed after it was discarded');
  t.equal(await zone(), before);
  const { actions } = (await call('GET', '/api/approvals/actions?limit=1'))
    .json;
  t.equal(actions[0].action, 'passkey_change_discarded');
  await post(DISCARD, { changes: 'all' });
  t.deepEqual(await waiting(), []);
  const page = await call('GET', '/api/approvals/passkeys');
  t.deepEqual([page.status, page.json.changes], [200, []]);
  t.equal(page.json.listener, null, 'the System admin has it off');
  t.deepEqual([page.json.asking, page.json.sameElsewhere], [true, false]);
  t.ok(page.json.passkeys.length > 0);
});

test('360: a 1099 payee needs none, and never waits', async (t) => {
  const TIN = '123456789';
  await fyo.doc
    .getNewDoc('Party', { name: 'Synthetic Payee', role: 'Supplier' })
    .sync();
  const payee1099 = {
    party: 'Synthetic Payee',
    is1099Payee: true,
    form: 'NEC',
    box: '1a',
    tin: TIN,
  };
  const beside = await post(SETTINGS, { payee1099, timeZone: 'Asia/Tokyo' });
  t.equal(beside.status, 400);
  t.match(JSON.stringify(beside.json), /on its own/);
  const done = await post(SETTINGS, { payee1099 });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 300));

  // The whole file, table by table.
  const found: string[] = [];
  const knex = (await knexOf(fyo)) as Any;
  const tables = (await knex.raw(
    "select name from sqlite_master where type = 'table'"
  )) as { name: string }[];
  for (const { name } of tables)
    for (const row of (await knex(name)) as Record<string, unknown>[])
      for (const [column, value] of Object.entries(row))
        if (String(value).includes(TIN)) found.push(`${name}.${column}`);
  t.deepEqual(found, ['Party.tin'], 'the number is with the payee alone');
});

test('360: what is looked at and what is written are one turn', async (t) => {
  const limit = async () => Number(await purchaseOrderApprovalAbove(fyo));
  await post(SETTINGS, { purchaseOrderApprovalAbove: '40' });
  t.equal(await limit(), 40);
  // Lowered further by something else, as soon as the limit was looked at.
  const db = fyo.db as Any;
  const read = db.getSingleValues;
  // Not as part of the request that is running then.
  const outside = (AsyncLocalStorage as Any).snapshot() as <T>(
    run: () => T
  ) => T;
  let other: Promise<unknown> | null = null;
  db.getSingleValues = function (...fields: Any[]) {
    if (fields.some((f) => f.fieldname === 'purchaseOrderApprovalAbove'))
      other ??= outside(() =>
        inCompany(() =>
          serialized(() =>
            setPurchaseOrderApprovalAbove(fyo, {
              value: '20',
              ...act,
              approverKind: 'human',
            })
          )
        )
      );
    return read.apply(this, fields);
  };
  try {
    const lowers = await post(SETTINGS, { purchaseOrderApprovalAbove: '30' });
    t.equal(lowers.status, 200);
    await other;
  } finally {
    delete db.getSingleValues;
  }
  t.ok(other, 'it came between');
  t.equal(await limit(), 20, 'and isn’t raised again');
});

test('360: damaged passkeys confirm nothing', async (t) => {
  const { change } = await waits(t, SETTINGS, { timeZone: 'Asia/Baku' });
  const [{ name }] = await rowsOf('ApproverPasskey');
  const { rpId } = owner.here;
  // As another program writes it.
  const knex = (await knexOf(fyo)) as Any;
  const set = (value: string) =>
    knex('ApproverPasskey').where({ name }).update({ rpId: value });
  await set('other.example');
  const no = await post(SETTINGS, { timeZone: 'Asia/Tbilisi' });
  t.deepEqual(
    [no.status, no.json.details?.reason],
    [409, 'OTHER_SETTINGS'],
    'said as it is'
  );
  t.match(no.json.error, /changed or damaged/);
  t.notEqual(await told(() => start(change)), 'done');
  t.equal((await post(LOCK, { lockDate: '2026-05-31' })).status, 200);
  await set(rpId);
  t.equal((await finish(await start(change))).status, 200, 'put right');
});

test('360: a passkey that may have been copied', async (t) => {
  const { change } = await waits(t, SETTINGS, { timeZone: 'Asia/Omsk' });
  const signs = async (signCount: number) => {
    const asked = await start(change);
    const challenge = Buffer.from(asked.options.challenge, 'base64url');
    return finishChange(
      owner.here,
      asked.ceremony,
      phone.sign({ challenge, signCount }),
      ME,
      performer(running!.router)
    );
  };
  t.equal((await signs(7)).status, 200);
  const back = await waits(t, SETTINGS, { timeZone: 'Australia/Perth' });
  t.equal(back.does.length, 1);
  const asked = await start(back.change);
  const challenge = Buffer.from(asked.options.challenge, 'base64url');
  const again = () =>
    finishChange(
      owner.here,
      asked.ceremony,
      phone.sign({ challenge, signCount: 5 }),
      ME,
      performer(running!.router)
    );
  t.equal(await told(again), 'COUNT_WENT_BACK');
  t.equal(await zone(), 'Asia/Omsk');
  t.equal(
    (await rowsOf('ApproverAction', ['name', 'action'])).filter(
      (a) => a.action === 'passkey_count_went_back'
    ).length,
    1,
    'said, though the change is undone'
  );
  const { events } = await passkeyState(fyo);
  t.deepEqual(
    events.map((e) => e.action),
    ['passkey_count_went_back'],
    'and on Home'
  );
  t.ok(events[0].deviceName?.endsWith(`(${await owner.name(phone)})`));
  const later = new Date(Date.now() + 31 * 24 * 3_600_000);
  t.deepEqual((await passkeyState(fyo, later)).events, [], 'for 30 days');
});

/** Every write that waits for a passkey. A new route turns up here. */
const WAITS = [
  'POST /api/approvals/card-clearing',
  'POST /api/approvals/contribution-value',
  'POST /api/approvals/credentials',
  'POST /api/approvals/donor-letter',
  'POST /api/approvals/donor-restrictions',
  'POST /api/approvals/donor-settlement-purpose',
  'POST /api/approvals/loyalty-points-correction',
  'POST /api/approvals/property-units',
  'POST /api/approvals/put-lines-back',
  'POST /api/approvals/rules',
  'POST /api/approvals/rules/confirm',
  'POST /api/approvals/rules/confirm-here',
  // Issue 310: what lets the agent ask; `limits` waits too, unless lower.
  'POST /api/asking/approve',
  'POST /api/asking/go-on',
  'POST /api/asking/start',
  // Issue 361: the record of ledger rows on, off or started again.
  'POST /api/books-check/accept',
  'POST /api/books-check/again',
  'POST /api/books-check/documents',
  'POST /api/books-check/off',
  'POST /api/books-check/on',
  // Issue 376; `change` waits too when documents may then be tried.
  'POST /api/company-copy/books',
  // Issue 414: the owner's account made, or made anew, with the key.
  'POST /api/owner-account',
  // Issue 414 U3.2b: the owner's passkey behind a person's password.
  'POST /api/users/:id/passkey-confirm',
];

test('360: every write either waits or says why not', (t) => {
  const writes = running!.router.routes
    .filter((r) => !['GET', 'HEAD'].includes(r.method))
    .map((r) => `${r.method} ${r.pattern}`);
  t.deepEqual(
    writes.filter((w) => !OWNER_KEY_ALONE[w]).sort(),
    WAITS,
    'these wait'
  );
  t.deepEqual(
    Object.keys(OWNER_KEY_ALONE).filter((k) => !writes.includes(k)),
    [],
    'and no exception is for a route that is not there'
  );
  t.ok(Object.values(OWNER_KEY_ALONE).every(({ why }) => why.length > 6));
  t.end();
});

test('360: before there is a company, the server’s own answer', async (t) => {
  await running!.close();
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'none', 'pacioli.books.db'),
    companySetup: 'page',
    newCompany: {},
  });
  const { status, json } = await post(SETTINGS, { timeZone: 'Asia/Tokyo' });
  t.deepEqual([status, json.error?.code], [503, 'setup_required']);
});

test('teardown', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
