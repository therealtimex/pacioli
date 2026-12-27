/**
 * Issue 310, in a company with passkeys: approving a person, turning questions
 * on, a higher limit and going on after an older file wait for the owner's
 * passkey. What waits, what is signed and the approver log never hold the
 * address, and nothing is noted beside the file before it is confirmed.
 *
 * A synthetic company and made-up people. Nothing is ever sent.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { runInCompany } from '../../agent-tools/companyContext';
import { messageName, writeMessage } from '../../agent-tools/asking/messages';
import { ensureRedactionKey } from '../../agent-tools/secretInputs';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person, told } from '../../agent-tools/tests/passkeyPerson360';
import { ASKING_FILE } from '../askingNote';
import { companyById, companyFyo } from '../companies';
import { performer } from '../passkeyGuard';
import { inOneTurn } from '../../agent-tools/invoke';
import { withPerson } from '../routes/device';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-asking-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ask-key-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const ME: ApproverWho = { kind: 'owner' };
const ADDRESS = 'lan.mau@client.example';
const lan = {
  person: 'Lan Mẫu',
  party: 'Cty Minh An Mẫu',
  channel: 'email',
  address: ADDRESS,
  language: 'vi',
};

let running: RunningServer;
let fyo: Fyo;
let owner: Person;
let phone: Device;

async function call(method: string, p: string, body?: unknown) {
  const res = await fetch(`${running.url}/api/asking${p}`, {
    method,
    headers: {
      authorization: `Bearer ${OWNER}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const ask = (what: string, body: Any = {}) =>
  call('POST', `/${what}`, { ...act, ...body });
const view = async () => (await call('GET', '')).json as Any;
/** As the device's routes (server/routes/device.ts): in one turn. */
const inCompany = <T>(run: () => Promise<T>) =>
  runInCompany(companyById('main')!, () => inOneTurn(run));
const start = async (id: string) =>
  await inCompany(
    async () =>
      (await startChange(
        owner.here,
        { id, by: await owner.name(phone) },
        ME,
        performer(running.router)
      )) as Any
  );
const finish = (asked: Any) =>
  inCompany(() =>
    finishChange(
      owner.here,
      asked.ceremony,
      phone.sign({
        challenge: Buffer.from(asked.options.challenge, 'base64url'),
      }),
      ME,
      performer(running.router)
    )
  );
const noteText = () => {
  const file = path.join(dir, ASKING_FILE);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};
const allOf = async (table: string) =>
  JSON.stringify(await fyo.db.getAllRaw(table, { fields: ['*'] }));

async function waits(t: Test, what: string, body: Any = {}): Promise<Any> {
  const before = noteText();
  const { status, json } = await ask(what, body);
  t.equal(status, 202, `${what} waits: ${JSON.stringify(json).slice(0, 200)}`);
  t.equal(noteText(), before, `${what}: only tried, so nothing is noted`);
  return json;
}
async function confirmed(t: Test, what: string, body: Any = {}) {
  const { change } = await waits(t, what, body);
  const done = await finish(await start(change));
  t.equal(done.status, 200, JSON.stringify(done.payload));
}

test('310 passkey: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN =
    'main-agent-token-for-asking-0123456789abcd';
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Cửa Hàng Mẫu', country: 'Vietnam' },
  });
  fyo = companyFyo()!;
  await fyo.doc
    .getNewDoc('Party', { name: lan.party, role: 'Customer' })
    .sync();
  owner = new Person(fyo);
  phone = (await owner.first()).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  t.equal((await view()).stopped, 'switchedOff');
});

test('310 passkey: approving a person', async (t) => {
  const { status, json } = await ask('enter', lan);
  t.equal(status, 200, 'entering allows nothing, so it waits for nothing');
  const contact = json.entered.id as string;
  const asked = await waits(t, 'approve', { contact, mark: json.mark });
  t.equal((await view()).people[0].state, 'entered', 'not approved yet');
  t.equal(noteText(), null);
  t.deepEqual(
    asked.does.map((d: Any) => d.action),
    ['approve_ask_person']
  );

  const shown = await start(asked.change);
  const beside = (await inCompany(() => withPerson(fyo, shown))) as Any;
  t.equal(beside.person.entered.address, ADDRESS, 'read on the device, whole');
  t.match(beside.person.example, /Lan Mẫu/);
  t.match(beside.person.example, /SINV-0000/, 'a customer knows our invoices');
  t.notOk(
    JSON.stringify(shown.statement).includes(ADDRESS),
    'what is signed has no address'
  );
  t.ok(
    JSON.stringify(shown.statement).includes(json.mark),
    'it has the mark of what was shown'
  );
  const done = await finish(shown);
  t.equal(done.status, 200, JSON.stringify(done.payload));
  t.equal((await view()).people[0].state, 'approved');
  t.equal(JSON.parse(noteText()!).acts, 1, 'noted once, when confirmed');
  for (const table of ['ApproverChange', 'ApproverAction', 'PasskeyChallenge'])
    t.notOk((await allOf(table)).includes(ADDRESS), `${table}: no address`);
});

test('310 passkey: the row is changed while it waits', async (t) => {
  const { json } = await ask('enter', { ...lan, address: 'b@client.example' });
  const contact = json.entered.id as string;
  const { change } = await waits(t, 'approve', { contact, mark: json.mark });
  const shown = await start(change);
  await fyo.db.update('AskContact', {
    name: contact,
    address: 'x@other.example',
  });
  const before = noteText();
  const said = await inCompany(() =>
    told(async () => {
      const { status } = await finish(shown);
      if (status !== 200) throw Object.assign(new Error('refused'), { status });
    })
  );
  t.notEqual(said, 'done', 'not what was shown any more');
  t.equal(noteText(), before, 'and nothing is noted');
  const [p] = (await view()).people.filter((x: Any) => x.id === contact);
  t.equal(p.state, 'entered');
  t.equal((await ask('remove', { contact })).status, 200, 'discarded at once');
});

test('310 passkey: what loosens waits, what refuses more does not', async (t) => {
  const { limits } = await view();
  await confirmed(t, 'start', { limits });
  t.equal((await view()).stopped, null, 'on');
  const lower = await ask('limits', { limits: { ...limits, perDay: 3 } });
  t.equal(lower.status, 200, 'a lower limit');
  const dayOff = { ...limits, perDay: 3, daysOff: ['2027-01-01'] };
  t.equal((await ask('limits', { limits: dayOff })).status, 200, 'a day off');
  await waits(t, 'limits', { limits: { ...dayOff, perDay: 4 } });
  await waits(t, 'limits', { limits: { ...dayOff, daysOff: [] } });
  await waits(t, 'limits', { limits: { ...dayOff, to: '18:00' } });
  await waits(t, 'limits', { limits: { ...dayOff, weekdays: [1, 6] } });
  t.equal((await view()).limits.perDay, 3);
  t.equal((await ask('stop')).status, 200, 'a stop never waits');
  t.equal((await view()).stopped, 'switchedOff');
  await confirmed(t, 'start', { limits: dayOff });
});

test('310 passkey: only “it wasn’t sent” waits', async (t) => {
  const [{ id }] = (await view()).people;
  // As the agent leaves it when it doesn't know.
  const givenOut = async (number: number) => {
    const key = await ensureRedactionKey(fyo);
    await writeMessage(fyo, key, {
      ...{ name: messageName(number), messageNumber: number, person: id },
      ...{ kind: 'first', messageText: 'sample', channel: 'email' },
      ...{ addressEnd: '@x', addressMark: 'x', questions: [] },
      givenOutAt: '2026-06-16T02:00:00.000Z',
      goodUntil: '2026-06-16T02:10:00.000Z',
      ...{
        outcome: 'unknown',
        outcomeAt: null,
        outcomeBy: null,
        noReminder: false,
        withoutNumber: [],
        remindsOf: null,
      },
    });
  };
  const outcomes = async () =>
    (await view()).messages.map((m: Any) => m.outcome);
  await givenOut(1);
  await givenOut(2);
  const sent = await ask('settle', { number: 1, outcome: 'sent' });
  t.equal(sent.status, 200, 'it was sent: nothing more goes out for it');
  const failed = { number: 2, outcome: 'failed' };
  await waits(t, 'settle', failed);
  t.deepEqual(await outcomes(), ['unknown', 'sent'], 'only asked so far');
  await confirmed(t, 'settle', failed);
  t.deepEqual(await outcomes(), ['failed', 'sent']);
});

test('310 passkey: discarded while it waits', async (t) => {
  const { json } = await ask('enter', { ...lan, address: 'c@client.example' });
  const contact = json.entered.id as string;
  const { change } = await waits(t, 'approve', { contact, mark: json.mark });
  t.equal((await ask('remove', { contact })).status, 200);
  const { answer } = (await inCompany(async () =>
    withPerson(fyo, await start(change))
  )) as Any;
  t.deepEqual(
    [answer.status, answer.payload.code, answer.payload.details.reason],
    [409, 'CONFLICT', 'NOT_ENTERED'],
    'the page has words for it: enter them again'
  );
});

test('310 passkey: a new address, in a file in WAL mode', async (t) => {
  const file = path.join(dir, 'pacioli.books.db');
  const inBytes = (text: string) =>
    ['', '-wal', '-journal'].some(
      (end) =>
        fs.existsSync(file + end) && fs.readFileSync(file + end).includes(text)
    );
  const other = new Database(file);
  t.equal(other.pragma('journal_mode = WAL', { simple: true }), 'wal');
  const change = async (address: string) => {
    const [{ id: replaces }] = (await view()).people;
    const { json } = await ask('enter', { ...lan, address, replaces });
    const contact = json.entered.id as string;
    await confirmed(t, 'approve', { contact, mark: json.mark });
  };
  const next = 'lan.moi@client.example';
  await change(next);
  t.ok(inBytes(next));
  t.notOk(
    inBytes(ADDRESS),
    'the passkey’s transaction is over: not in the log'
  );
  // Another program reads it meanwhile: it goes at Pacioli's next write.
  other.exec('begin');
  other.prepare('select count(*) from AskContact').get();
  await change(ADDRESS);
  t.ok(inBytes(next), 'as long as it reads');
  other.exec('commit');
  t.equal((await ask('stop')).status, 200);
  t.notOk(inBytes(next), 'then no more');
  other.close();
  await confirmed(t, 'start', { limits: (await view()).limits });
});

test('310 passkey: going on after an older file', async (t) => {
  const file = path.join(dir, ASKING_FILE);
  const note = JSON.parse(noteText()!) as Any;
  fs.writeFileSync(file, JSON.stringify({ ...note, acts: note.acts + 3 }));
  t.equal((await view()).stopped, 'restored');
  const [{ id }] = (await view()).people;
  await confirmed(t, 'go-on', { people: [id] });
  t.equal((await view()).stopped, null);
  t.equal((await ask('remove', { contact: id })).status, 200, 'at once');
  t.deepEqual((await view()).people, []);
  t.notOk((await allOf('AskContact')).includes(ADDRESS));
});

test('310 passkey: end', async (t) => {
  await running.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
