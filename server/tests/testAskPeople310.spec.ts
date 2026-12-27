/**
 * Issue 310: whom the agent may ask about a transaction. The owner approves
 * each person, sets the limits and turns questions on; nobody else does. A
 * row changed outside Pacioli, another owner's key, an older file and a copy
 * all end with nobody asked.
 *
 * Synthetic companies and made-up people only. Nothing is ever sent.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import {
  approvePerson,
  enterPerson,
  goOnAsking,
  setLimits,
} from '../../agent-tools/asking/acts';
import { rowSignature } from '../../agent-tools/signInRow';
import { writtenAnew } from '../../agent-tools/tests/writtenAnew310';
import { PEOPLE } from '../../agent-tools/asking/signedRow';
import { buildCopyFile } from '../../agent-tools/whatif/builder';
import { ASKING_FILE } from '../askingNote';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-of-asking-0123456789';
const OTHER = 'sample-second-approver-token-of-asking-0123456789';
const AGENT = 'sample-agent-token-of-asking-0123456789abcd';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const DB = 'pacioli.books.db';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ask-'));
const inDir = (name: string) => path.join(dir, name);
const PHONE = '0900 111 4567';
/** As it is kept, however it was typed. */
const KEPT = '+849001114567';

let running: RunningServer | null = null;
let key = OWNER;

async function start(token = OWNER) {
  await running?.close();
  key = token;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: inDir(DB),
    newCompany: { companyName: 'Cửa Hàng Mẫu', country: 'Vietnam' },
  });
}
async function send(method: string, p: string, token: string, body?: unknown) {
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
const ask = (what: string, body: Any = {}, token = key) =>
  send('POST', `/api/asking/${what}`, token, { ...act, ...body });
const view = async () => (await send('GET', '/api/asking', key)).json as Any;
const lan = {
  person: 'Lan Mẫu',
  party: 'Cty Minh An Mẫu',
  channel: 'zalo',
  address: PHONE,
  language: 'vi',
};
async function approve(t: Test, who: Any): Promise<string> {
  const { status, json } = await ask('enter', who);
  t.equal(status, 200, JSON.stringify(json).slice(0, 200));
  const contact = json.entered.id as string;
  const done = await ask('approve', { contact, mark: json.mark });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  return contact;
}
const db = () => companyFyo()!.db;
const states = async () =>
  Object.fromEntries(
    (await view()).people.map((p: Any) => [p.person, p.state])
  ) as Any;
const limits = async (more: Any = {}) => ({
  limits: { ...(await view()).limits, ...more },
});
const note = () =>
  JSON.parse(fs.readFileSync(inDir(ASKING_FILE), 'utf8')) as Any;
const actions = async (action: string) =>
  (await db().getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action },
  })) as Any[];
const codes = ({ status, json }: { status: number; json: Any }) => [
  status,
  json.code,
  json.details?.reason ?? json.details?.field,
];

/** What a text editor finds in the company file, freed places too. */
const inBytes = (text: string) =>
  ['', '-wal', '-journal'].some(
    (end) =>
      fs.existsSync(inDir(DB + end)) &&
      fs.readFileSync(inDir(DB + end)).includes(text)
  );

/** Every value of every table, as another program reads the file. */
function everything(): string {
  const file = new Database(inDir(DB), { readonly: true });
  try {
    const tables = file
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    return tables
      .map(({ name }) =>
        JSON.stringify([name, file.prepare(`SELECT * FROM "${name}"`).all()])
      )
      .join('\n');
  } finally {
    file.close();
  }
}
const tablesWith = (text: string) =>
  everything()
    .split('\n')
    .filter((row) => row.includes(text))
    .map((row) => (JSON.parse(row) as [string])[0]);

test('310 people: setup, and nobody is asked until the owner says so', async (t) => {
  await start();
  const doc = companyFyo()!.doc;
  for (const [name, role] of [
    [lan.party, 'Customer'],
    ['Nhà Cung Cấp Mẫu', 'Supplier'],
    ['Khách của quầy', 'Customer'],
    ['Khách cũ của quầy', 'Customer'],
  ])
    await doc.getNewDoc('Party', { name, role }).sync();
  const v = await view();
  t.deepEqual(
    [v.stopped, v.people, v.timeZone],
    ['switchedOff', [], 'Asia/Ho_Chi_Minh']
  );
  t.deepEqual(v.limits, {
    perDay: 5,
    perPerson: 1,
    from: '09:00',
    to: '17:00',
    weekdays: [1, 2, 3, 4, 5],
    daysOff: [],
  });
  t.ok(v.bankAccounts.length, 'the bank accounts to choose from');
  t.notOk(fs.existsSync(inDir(ASKING_FILE)), 'no note yet');
  t.deepEqual(codes(await ask('start', await limits())), [
    409,
    'CONFLICT',
    'NOBODY',
  ]);
});

test("310 people: the owner's alone", async (t) => {
  const routes: [string, Any][] = [
    ['enter', lan],
    ['approve', { contact: 'ASK-00000000', mark: 'x' }],
    ['remove', { contact: 'ASK-00000000' }],
    ['limits', await limits({ perDay: 6 })],
    ['start', await limits()],
    ['stop', {}],
    ['go-on', { people: [] }],
    ['settle', { number: 1, outcome: 'failed' }],
  ];
  const made = await send('POST', '/api/approvals/credentials', key, {
    ...act,
    kind: 'approver',
    fullName: 'Mai Mẫu',
  });
  const mai = made.json.token as string;
  t.ok(mai, JSON.stringify(made.json).slice(0, 160));
  for (const [what, body] of routes) {
    const agent = await ask(what, body, AGENT);
    const named = await ask(what, body, mai);
    const delegate = await ask(what, { ...body, approverKind: 'delegate' });
    const none = await ask(what, body, 'nobody');
    t.deepEqual(
      [agent, named, delegate, none].map(({ status }) => status),
      [403, 403, 403, 401],
      `${what}: not the agent, a named approver, a Delegate or a stranger`
    );
    t.equal(delegate.json.code, 'OWNER_ONLY', what);
  }
  for (const p of ['', '/switch', '/entered/ASK-00000000'])
    t.deepEqual(
      (
        await Promise.all(
          [AGENT, mai].map((k) => send('GET', `/api/asking${p}`, k))
        )
      ).map((r) => r.status),
      [403, 403],
      `reading ${p || 'the list'} has addresses in it, or is the owner's`
    );
  for (const tool of [
    'approve_ask_person',
    'set_ask_limits',
    'start_asking',
    'stop_asking',
    'remove_ask_person',
    'settle_ask_message',
  ]) {
    const no = await send('POST', `/api/agent-tools/${tool}`, AGENT, {});
    t.equal(no.json.code, 'FORBIDDEN', `${tool} is no tool`);
    if (tool === 'approve_ask_person')
      t.match(
        JSON.stringify(no.json),
        /only the exact text that take_question_message gives you, once, and nothing else/,
        'what an approval allows'
      );
  }
  t.deepEqual((await view()).people, [], 'nothing came of it');
});

test('310 people: entered, read, approved', async (t) => {
  const { json } = await ask('enter', lan);
  t.deepEqual(
    [json.entered.state, json.entered.address, json.entered.addressEnd],
    ['entered', KEPT, '4567']
  );
  t.match(json.example, /Kính gửi anh\/chị Lan Mẫu,/);
  t.match(json.example, /Cửa Hàng Mẫu/);
  t.match(json.example, /1\.250\.000 VND/);
  t.match(json.example, /không phải là yêu cầu thanh toán/);
  t.notOk(fs.existsSync(inDir(ASKING_FILE)), 'nothing is approved yet');
  t.deepEqual(await actions('approve_ask_person'), []);

  const { id } = json.entered;
  const wrong = await ask('approve', { contact: id, mark: 'f'.repeat(64) });
  t.deepEqual(codes(wrong), [409, 'CONFLICT', 'NOT_AS_SHOWN']);
  // The row is changed between reading it and saying yes.
  await db().update('AskContact', { name: id, address: '0900 999 9999' });
  const moved = await ask('approve', { contact: id, mark: json.mark });
  t.deepEqual(codes(moved), [409, 'CONFLICT', 'NOT_AS_SHOWN']);
  await db().update('AskContact', { name: id, address: KEPT });

  const done = await ask('approve', { contact: id, mark: json.mark });
  t.equal(done.status, 200, JSON.stringify(done.json));
  const v = await view();
  t.deepEqual(
    [v.people.length, v.people[0].state, v.people[0].approvedBy],
    [1, 'approved', act.approverId]
  );
  t.equal(v.stopped, 'switchedOff', 'approving turns nothing on');
  t.deepEqual(
    [note().acts, note().stopped, note().lastMessage],
    [1, true, 0],
    'the note counts it'
  );
  t.equal(fs.statSync(inDir(ASKING_FILE)).mode & 0o777, 0o600);
  const [said] = await actions('approve_ask_person');
  const detail = JSON.parse(said.detail) as Any;
  t.deepEqual(
    [detail.contact, detail.person, detail.party, detail.addressEnd],
    [id, lan.person, lan.party, '4567']
  );
  t.deepEqual(tablesWith(KEPT), ['AskContact'], 'only the row has the address');

  const twice = await ask('approve', { contact: id, mark: json.mark });
  t.deepEqual(codes(twice), [409, 'CONFLICT', 'NOT_ENTERED']);
  const again = await ask('enter', { ...lan, address: '+84900 111 4567' });
  t.deepEqual(
    codes(again),
    [409, 'CONFLICT', 'ALREADY_APPROVED'],
    'the same telephone, written another way'
  );
});

test('310 people: what is no address of one person, and no bank account', async (t) => {
  const [bank] = (await view()).bankAccounts as string[];
  const refusals: [string, Any][] = [
    ['address', { channel: 'email', address: 'a@mau.vn, b@mau.vn' }],
    ['address', { channel: 'email', address: 'a@mau' }],
    ['address', { channel: 'whatsapp', address: '1203630251@g.us' }],
    ['address', { channel: 'telegram', address: '-1001234567890' }],
    ['address', { channel: 'zalo', address: '12345' }],
    ['address', { channel: 'zalo', address: '+84 912 345' }],
    ['channel', { channel: 'fax' }],
    ['language', { language: 'de' }],
    ['person', { person: ' ' }],
    ['party', { party: undefined }],
    ['party', { accounts: [{ account: bank }] }],
    ['accounts', { party: undefined, accounts: [] }],
    ['accounts', { party: undefined, accounts: [{ account: '111 - x' }] }],
    [
      'accounts',
      { party: undefined, accounts: [{ account: bank, end: '12345' }] },
    ],
    [
      'accounts',
      {
        party: undefined,
        accounts: [{ account: bank }, { account: bank }],
      },
    ],
  ];
  for (const [field, body] of refusals) {
    const { status, json } = await ask('enter', { ...lan, ...body });
    t.deepEqual(
      [status, json.details?.field],
      [400, field],
      JSON.stringify(body)
    );
  }
  const gone = await ask('enter', { ...lan, party: 'Không có' });
  t.equal(gone.status, 404);
});

test('310 people: nobody for a customer who stands for many', async (t) => {
  const enter = (party: string) =>
    ask('enter', { ...lan, party, address: '0911 222 333' });
  const doc = companyFyo()!.doc;
  const till = await enter('Khách của quầy');
  t.equal(till.status, 200, 'before a till has them');
  await doc
    .getNewDoc('AuditRecord', {
      name: 'synthetic-till#1',
      run: 'synthetic',
      source: 'set_till_settings',
      kind: 'SettingChanged',
      referenceType: 'AgentToolCall',
      referenceName: 'synthetic',
      targetType: 'POSProfile',
      targetName: 'Quầy 1',
      before: JSON.stringify({ customer: 'Khách cũ của quầy' }),
      after: JSON.stringify({ customer: null }),
      note: 'synthetic',
    })
    .sync();
  const defaults = await doc.getDoc('Defaults');
  await defaults.setAndSync('posCustomer', 'Khách của quầy');
  for (const party of ['Khách của quầy', 'Khách cũ của quầy'])
    t.deepEqual(codes(await enter(party)), [409, 'STANDS_FOR_MANY', 'party']);
  const { id } = till.json.entered;
  const late = await ask('approve', { contact: id, mark: till.json.mark });
  t.equal(late.json.code, 'STANDS_FOR_MANY', 'entered before, approved after');
  t.equal((await ask('remove', { contact: id })).status, 200, 'discarded');

  // A till gets a customer whose person is approved already.
  await defaults.setAndSync('posCustomer', lan.party);
  t.equal((await states())[lan.person], 'standsForMany');
  await defaults.setAndSync('posCustomer', 'Khách của quầy');
  t.equal((await states())[lan.person], 'approved');
});

test('310 people: a person of the company, for the accounts named', async (t) => {
  const [bank] = (await view()).bankAccounts as string[];
  const { json } = await ask('enter', {
    person: 'Hùng Mẫu',
    channel: 'email',
    address: 'hung@mau.example',
    language: 'en',
    accounts: [{ account: bank, end: '9876' }],
  });
  t.match(json.example, /our account ending in 9876/, 'shown before the yes');
  t.ok(json.fields.includes('accountEnd'));
  t.notOk(json.fields.includes('documentKind'), 'no documents');
  const { id } = json.entered;
  const done = await ask('approve', { contact: id, mark: json.mark });
  t.equal(done.status, 200, JSON.stringify(done.json));
  const p = (await view()).people.find((x: Any) => x.id === id);
  t.deepEqual(
    [p.party, p.accounts, p.state],
    [null, [{ account: bank, end: '9876' }], 'approved']
  );
  const [row] = (await db().getAllRaw('Account', {
    fields: ['created'],
    filters: { name: bank },
  })) as Any[];
  const set = (created: string) =>
    db().update('Account', { name: bank, created });
  await set('2020-01-01T00:00:00.000Z');
  t.equal((await states())['Hùng Mẫu'], 'accountChanged', 'another account');
  await set(row.created);
  t.equal((await states())['Hùng Mẫu'], 'approved');
});

test('310 people: a changed address is a new approval', async (t) => {
  const [{ id }] = (await view()).people.filter(
    (p: Any) => p.person === lan.person
  );
  const next = await ask('enter', {
    ...lan,
    address: '0900 222 8888',
    replaces: id,
  });
  t.deepEqual(
    (await view()).people
      .filter((p: Any) => p.person === lan.person)
      .map((p: Any) => [p.state, p.addressEnd])
      .sort(),
    [
      ['approved', '4567'],
      ['entered', '8888'],
    ],
    'the approved one stays until then'
  );
  const contact = next.json.entered.id as string;
  const { status } = await ask('approve', { contact, mark: next.json.mark });
  t.equal(status, 200);
  t.deepEqual(
    (await view()).people
      .filter((p: Any) => p.person === lan.person)
      .map((p: Any) => [p.id, p.addressEnd]),
    [[contact, '8888']]
  );
  t.deepEqual(tablesWith(KEPT), [], 'the old address is nowhere any more');
  t.notOk(inBytes(KEPT), 'not in the bytes of the file either');
  t.ok(inBytes('+849002228888'), 'where the new one is');
});

test('310 people: entered and forgotten', async (t) => {
  const { json } = await ask('enter', { ...lan, address: '0977 000 777' });
  const { id } = json.entered;
  const ago = (ms: number) =>
    db().update('AskContact', {
      name: id,
      enteredAt: new Date(Date.now() - ms).toISOString(),
    });
  const HOUR = 3_600_000;
  await ago(23.9 * HOUR);
  t.equal((await send('GET', `/api/asking/entered/${id}`, key)).status, 200);
  await ago(24.1 * HOUR);
  // Nothing has happened since, so the row is still there.
  t.deepEqual(tablesWith('+84977000777'), ['AskContact']);
  t.notOk(
    (await view()).people.some((p: Any) => p.id === id),
    'not shown'
  );
  t.deepEqual(codes(await send('GET', `/api/asking/entered/${id}`, key)), [
    409,
    'CONFLICT',
    'NOT_ENTERED',
  ]);
  t.deepEqual(
    codes(await ask('approve', { contact: id, mark: json.mark })),
    [409, 'CONFLICT', 'NOT_ENTERED'],
    'nor approved, though it is as it was shown'
  );
  const other = await ask('enter', { ...lan, address: '0977 000 778' });
  t.equal(other.status, 200);
  t.notOk(inBytes('+84977000777'), 'gone at the owner’s next act');
  const { id: contact } = other.json.entered;
  t.equal((await ask('remove', { contact })).status, 200);
});

test('310 people: who is removed leaves nothing in the file', async (t) => {
  // Several, removed from the middle: SQLite uses a single freed place again
  // soon, and would hide what is left in the others.
  const phones = [1, 2, 3, 4, 5, 6].map((n) => `09${n}7 000 11${n}`);
  const bytes = (n: number) => `+849${n}700011${n}`;
  const ids: string[] = [];
  for (const [i, address] of phones.entries()) {
    const { json } = await ask('enter', { ...lan, address });
    ids.push(json.entered.id as string);
    if (i % 2 === 0) continue;
    const { id } = json.entered;
    const done = await ask('approve', { contact: id, mark: json.mark });
    t.equal(done.status, 200);
  }
  t.deepEqual(
    [1, 2, 3, 4, 5, 6].filter((n) => !inBytes(bytes(n))),
    [],
    'all are there'
  );
  const all = ['AskContact', 'AskMessage', 'AskReply'];
  for (const n of [2, 3, 5, 4, 1, 6]) {
    const anew = await writtenAnew(companyFyo()!, async () =>
      t.equal((await ask('remove', { contact: ids[n - 1] })).status, 200)
    );
    t.deepEqual(anew, n % 2 ? ['AskContact'] : all);
    t.notOk(inBytes(bytes(n)), `${n % 2 ? 'discarded' : 'removed'}: ${n}`);
  }
});

test('310 people: changed outside Pacioli is not approved', async (t) => {
  const [{ id }] = (await view()).people.filter(
    (p: Any) => p.person === lan.person
  );
  const [row] = (await db().getAllRaw('AskContact', {
    fields: ['*'],
    filters: { name: id },
  })) as Any[];
  const changes: Any = {
    address: '0999 999 999',
    party: 'Nhà Cung Cấp Mẫu',
    partyCreated: '2020-01-01',
    channel: 'sms',
    personName: 'Ai Đó',
    language: 'en',
    approvedBy: 'Somebody',
    signature: '',
  };
  for (const [field, value] of Object.entries(changes)) {
    await db().update('AskContact', { name: id, [field]: value } as Any);
    const [p] = (await view()).people.filter((x: Any) => x.id === id);
    t.equal(p.state, 'changed', field);
    await db().update('AskContact', { name: id, [field]: row[field] });
  }
  t.equal((await states())[lan.person], 'approved', 'as it was');

  // Another one gets the name of the customer who was asked about.
  const party = { name: lan.party };
  const [{ created }] = (await db().getAllRaw('Party', {
    fields: ['created'],
    filters: party,
  })) as Any[];
  await db().update('Party', { ...party, created: '2020-01-01T00:00:00.000Z' });
  t.equal((await states())[lan.person], 'partyChanged');
  await db().update('Party', { ...party, created });

  // An entered one, made approved by hand.
  const { json } = await ask('enter', { ...lan, address: '0933 333 333' });
  const made = json.entered.id as string;
  // This write is the spec's own, so it clears up after itself.
  await db().overwriteFreed(true);
  await db().update('AskContact', { name: made, state: 'approved' });
  await db().overwriteFreed(false);
  const [forged] = (await view()).people.filter((x: Any) => x.id === made);
  t.equal(forged.state, 'changed', 'nobody signed it');
  t.ok(inBytes('+84933333333'));
  t.equal((await ask('remove', { contact: made })).status, 200);
  t.notOk(inBytes('+84933333333'), 'nothing of it is left in the file');

  // Somebody removed, whose row alone is put back as it was signed.
  const gone = await approve(t, { ...lan, address: '0966 666 666' });
  const rowNow = async () => {
    const [r] = await db().getAllRaw('AskContact', {
      fields: [...PEOPLE.fields, 'signature'],
      filters: { name: gone },
    });
    return r as Any;
  };
  const signed = await rowNow();
  t.equal((await ask('remove', { contact: gone })).status, 200);
  t.notOk(inBytes('+84966666666'), 'an approved one leaves no bytes either');
  const emptied = await rowNow();
  await db().update('AskContact', { ...signed, name: gone });
  t.equal((await rowNow()).state, 'approved', 'the row is back');
  t.notOk(
    (await view()).people.some((x: Any) => x.id === gone),
    'the record of the removal counts'
  );
  await db().update('AskContact', { ...emptied, name: gone });
});

test('310 people: limits and the switch', async (t) => {
  const bad = [
    { perDay: 0 },
    { perDay: 51 },
    { perPerson: 6 },
    { perDay: 1, perPerson: 2 },
    { from: '9:00' },
    { from: '17:00', to: '09:00' },
    { weekdays: [] },
    { weekdays: [8] },
    { daysOff: ['2027-02-30'] },
  ];
  for (const b of bad)
    t.equal(
      (await ask('limits', await limits(b))).status,
      400,
      JSON.stringify(b)
    );
  const daysOff = ['2027-02-05', '2027-01-01', '2027-01-01'];
  t.equal((await ask('limits', await limits({ daysOff }))).json.changed, true);
  t.deepEqual((await view()).limits.daysOff, ['2027-01-01', '2027-02-05']);
  t.equal((await ask('limits', await limits())).json.changed, false);
  t.equal((await view()).stopped, 'switchedOff', 'limits turn nothing on');

  t.equal((await ask('start', await limits())).status, 200);
  t.equal((await view()).stopped, null, 'on');
  t.equal(note().stopped, false);
  const acts = note().acts as number;
  t.equal((await ask('stop')).json.changed, true);
  t.equal((await view()).stopped, 'switchedOff');
  t.deepEqual([note().stopped, note().acts], [true, acts + 1]);
  t.equal((await ask('stop')).json.changed, false);
  t.equal((await ask('start', await limits())).status, 200);
  const menu = await send('GET', '/api/asking/switch', key);
  t.deepEqual(menu.json, {
    success: true,
    stopped: null,
    unsettled: 0,
    answers: 0,
  });

  // The switch and the limits in the file, changed by another program.
  for (const change of [{ perDay: 50 }, { asking: 1, acts: 999 }]) {
    const [row] = (await db().getAllRaw('AskLimits', {
      fields: ['*'],
    })) as Any[];
    await db().update('AskLimits', { name: 'limits', ...change } as Any);
    const v = await view();
    t.deepEqual([v.stopped, v.limits.perDay], ['restored', 5], 'off');
    const back = Object.fromEntries(
      Object.keys(change).map((k) => [k, row[k]])
    );
    await db().update('AskLimits', { name: 'limits', ...back } as Any);
  }
  t.equal((await view()).stopped, null, 'as it was');

  // Only the note says stopped: an act on something else doesn't undo that.
  const was = note();
  fs.writeFileSync(
    inDir(ASKING_FILE),
    JSON.stringify({ ...was, stopped: true })
  );
  t.equal((await view()).stopped, 'switchedOff', 'the note is enough');
  t.equal((await ask('limits', await limits({ perDay: 4 }))).status, 200);
  t.equal((await view()).stopped, 'switchedOff', 'still so after new limits');
  t.equal((await ask('start', await limits({ perDay: 5 }))).status, 200);
  t.equal((await view()).stopped, null, 'only the owner’s start ends it');
});

test('310 people: a file put back from before', async (t) => {
  const older = inDir('older.db');
  const put = async (from: string) => {
    await running!.close();
    running = null;
    for (const end of ['', '-wal', '-shm'])
      if (fs.existsSync(inDir(DB + end)))
        fs.renameSync(inDir(DB + end), inDir(`was-${Date.now()}${end}`));
    fs.copyFileSync(from, inDir(DB));
    await start();
  };
  const keep = async () => {
    await running!.close();
    running = null;
    fs.copyFileSync(inDir(DB), older);
    await start();
  };
  const blocked = async (why: string) => {
    t.equal((await view()).stopped, 'restored', why);
    for (const [what, body] of [
      ['start', await limits()],
      ['limits', await limits({ perDay: 9 })],
    ] as [string, Any][])
      t.equal((await ask(what, body)).json.code, 'RESTORED_ASKS_NOBODY', what);
    const { json } = await ask('enter', { ...lan, address: '0944 444 444' });
    const no = await ask('approve', {
      contact: json.entered.id,
      mark: json.mark,
    });
    t.equal(no.json.code, 'RESTORED_ASKS_NOBODY', 'nobody new either');
    await ask('remove', { contact: json.entered.id });
  };
  const goOn = async () => {
    const people = (await view()).people
      .filter((p: Any) => p.state === 'approved')
      .map((p: Any) => p.id);
    return await ask('go-on', { people });
  };

  await keep();
  t.equal((await view()).stopped, null, 'the same file, the same note: on');

  t.equal((await ask('limits', await limits({ perDay: 2 }))).status, 200);
  await put(older);
  t.equal((await view()).limits.perDay, 5, 'the old, higher limit is back');
  await blocked('a lower limit since, and no message');
  t.deepEqual(codes(await ask('go-on', { people: [] })), [
    409,
    'CONFLICT',
    'NOT_AS_SHOWN',
  ]);
  const hung = (await view()).people.find((p: Any) => p.person === 'Hùng Mẫu');
  t.equal((await ask('remove', { contact: hung.id })).status, 200);
  await blocked('a removal works, and ends nothing');
  t.equal((await goOn()).status, 200);
  t.equal((await view()).stopped, null, 'on in the file and in the note');
  t.notOk((await states())['Hùng Mẫu'], 'and that person stays removed');

  await keep();
  await ask('stop');
  await put(older);
  await blocked('stopped since');
  await goOn();
  t.equal((await view()).stopped, 'switchedOff', 'the stop is not lost');
  await ask('start', await limits());

  await keep();
  const [p] = (await view()).people;
  await ask('remove', { contact: p.id });
  await put(older);
  t.equal((await states())[p.person], 'approved', 'the signature fits again');
  await blocked('a person removed since');

  fs.writeFileSync(inDir(ASKING_FILE), 'not a note');
  t.equal((await view()).stopped, 'noteUnreadable');
  t.equal((await goOn()).status, 200);
  t.equal((await view()).stopped, 'switchedOff', 'nobody knows if it was on');
  await ask('start', await limits());
  fs.renameSync(inDir(ASKING_FILE), inDir('gone.json'));
  t.equal((await view()).stopped, 'restored', 'no note, as on a new computer');
  await goOn();
  await ask('start', await limits());
  t.equal((await view()).stopped, null);
});

test('310 people: another owner’s key', async (t) => {
  await start(OTHER);
  const v = await view();
  t.deepEqual(
    [v.stopped, [...new Set(v.people.map((p: Any) => p.state))]],
    ['earlierKey', ['earlierKey']],
    'nobody is approved, and nothing is on'
  );
  // A row that somebody signs with a key of their own.
  const [row] = (await db().getAllRaw('AskContact', {
    fields: [...PEOPLE.fields],
    filters: { state: 'approved' },
  })) as Any[];
  const signature = rowSignature('any-key', PEOPLE.v, PEOPLE.fields, row);
  await db().update('AskContact', { name: row.name, signature });
  t.equal((await view()).people[0].state, 'earlierKey');
  const contact = await approve(t, { ...lan, replaces: row.name });
  const people = (await view()).people as Any[];
  t.deepEqual(
    people.map((p) => [p.id, p.state]),
    [[contact, 'approved']]
  );
  t.equal((await ask('start', await limits())).status, 200);
  t.equal((await view()).stopped, null);
});

test('310 people: a what-if copy has no address in its bytes', async (t) => {
  t.ok(inBytes(KEPT));
  const folder = inDir('copy');
  fs.mkdirSync(folder);
  const { file } = await buildCopyFile({
    booksPath: inDir(DB),
    folder,
    marker: {
      ...{ copyId: 'c', companyId: 'main', name: 'Thử', path: folder },
      ...{ asOf: '', createdAt: '', lastUsedAt: '', createdBy: 'x' },
      ...{ reason: 'synthetic', callKey: 'k' },
    },
    now: new Date(),
  });
  t.notOk(fs.readFileSync(file).includes(KEPT));
});

test('310 people: a copy asks nobody', async (t) => {
  const copy = (what: string, body: Any = {}) =>
    send('POST', `/api/company-copy/${what}`, key, { ...act, ...body });
  const marked = await copy('mark', { name: 'Thử', documents: 'try' });
  t.equal(marked.status, 200, JSON.stringify(marked.json).slice(0, 200));
  t.equal((await view()).stopped, 'copy');
  const limit = await limits({ perDay: 1 });
  const [{ id }] = (await view()).people;
  for (const [what, body] of [
    ['enter', { ...lan, address: '0955 555 555' }],
    ['limits', limit],
    ['start', await limits()],
    ['go-on', { people: [id] }],
  ] as [string, Any][]) {
    const { status, json } = await ask(what, body);
    t.equal(status, 409, what);
    t.ok(
      ['COPY_ASKS_NOBODY', 'COMPANY_COPY_READ_ONLY'].includes(json.code),
      `${what}: ${String(json.code)}`
    );
  }
  // The route's guard refuses first; the acts refuse by themselves too.
  const owner = { ...act, approverKind: 'human' as const };
  const fyo = companyFyo()!;
  const alone: [string, () => Promise<unknown>][] = [
    [
      'enter',
      () => enterPerson(fyo, { ...lan, address: '0955 555 555' }, owner),
    ],
    ['approve', () => approvePerson(fyo, { contact: id }, owner)],
    ['limits', () => setLimits(fyo, limit, owner)],
    ['go-on', () => goOnAsking(fyo, { people: [id] }, owner)],
  ];
  for (const [what, run] of alone)
    t.equal(
      await run().then(
        () => 'done',
        (e: Any) => e.code
      ),
      'COPY_ASKS_NOBODY',
      `${what}, without the guard`
    );
  t.equal((await ask('stop')).status, 200, 'a stop works in it');

  // A file that another program put into WAL mode stays in it.
  const other = new Database(inDir(DB));
  t.equal(other.pragma('journal_mode = WAL', { simple: true }), 'wal');
  other.close();
  t.ok(inBytes(KEPT));
  t.equal((await ask('remove', { contact: id })).status, 200, 'a removal too');
  t.notOk(inBytes(KEPT), 'neither in the file nor in its log');
  t.deepEqual(
    tablesWith('+849002228888').concat(tablesWith(KEPT)),
    [],
    'no table has an address of whoever was removed'
  );
});

test('310 people: end', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
