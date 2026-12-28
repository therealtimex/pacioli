/**
 * Issue 376: a company file marked as a copy. A real server on files in the
 * run's temp folder: what a copy refuses, what it says, what happens when a
 * file is put where another one was, and that an approval given in a copy is
 * worth nothing in the books.
 *
 * Synthetic companies only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { AGENT_TOOLS } from '../../agent-tools/registry';
import { invokeAgentTool } from '../../agent-tools/invoke';
import { runInCompany } from '../../agent-tools/companyContext';
import { COPY_NEED } from '../../agent-tools/needVersion';
import { Person, told } from '../../agent-tools/tests/passkeyPerson360';
import { RUNNING } from 'backend/database/neededVersion';
import { Version } from 'utils/version';
import { companyById, companyFyo } from '../companies';
import { PLACE_FILE } from '../companyCopyPlace';
import { IN_READ_ONLY_COPY } from '../copyGuard';
import { DEVICE_ROUTES } from '../routes/device';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const DB = 'pacioli.books.db';
const newDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-copy-'));

interface Keys {
  approverToken: string;
  agentToken: string;
}
let seq = 0;
const newKeys = (): Keys => {
  const n = String(++seq).padStart(10, '0');
  return {
    approverToken: `sample-approver-token-company-copy-${n}`,
    agentToken: `sample-agent-token-of-company-copy-${n}`,
  };
};
const keysIn = (dir: string): Keys => ({
  approverToken: fs
    .readFileSync(path.join(dir, 'approver.token'), 'utf8')
    .trim(),
  agentToken: fs.readFileSync(path.join(dir, 'agent.token'), 'utf8').trim(),
});

let running: RunningServer | null = null;
let keys: Keys;
let dir: string;

/** As the launcher does: the keys are in files, and named to the server. */
async function start(at: string) {
  // One left open by a test that failed.
  await stop();
  dir = at;
  if (!fs.existsSync(path.join(at, 'approver.token'))) {
    const fresh = newKeys();
    fs.writeFileSync(
      path.join(at, 'approver.token'),
      `${fresh.approverToken}\n`
    );
    fs.writeFileSync(path.join(at, 'agent.token'), `${fresh.agentToken}\n`);
  }
  keys = keysIn(at);
  process.env.PACIOLI_APPROVER_TOKEN = keys.approverToken;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = keys.agentToken;
  process.env.PACIOLI_APPROVER_TOKEN_FILE = path.join(at, 'approver.token');
  running = await startServer({
    port: 0,
    dbPath: path.join(at, DB),
    newCompany: { companyName: 'Synthetic Copy Co', country: 'United States' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
async function send(
  method: string,
  p: string,
  token: string,
  body?: unknown
): Promise<{ status: number; json: Any }> {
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
const tool = (name: string, input: Any = {}) =>
  send('POST', `/api/agent-tools/${name}`, keys.agentToken, input);
let call = 0;
const write = (name: string, input: Any = {}) =>
  tool(name, {
    idempotencyKey: `copy376-${++call}-abcdefgh`,
    agentId: 'sample-agent',
    reason: 'synthetic',
    ...input,
  });
const copyAct = (name: string, body: Any = {}) =>
  send('POST', `/api/company-copy/${name}`, keys.approverToken, {
    ...act,
    ...body,
  });
const page = async () =>
  (await send('GET', '/api/company-copy', keys.approverToken)).json;
const decide = (id: string, who: Any = {}, token = keys.approverToken) =>
  send('POST', `/api/approvals/${id}/decide`, token, {
    ...act,
    approverKind: 'human',
    decision: 'approve',
    ...who,
  });
const leaf = async (rootType: string) =>
  (
    (await companyFyo()!.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType, isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  )[0].name;
const entry = async () => ({
  date: '2026-03-02',
  entryType: 'Journal Entry',
  lines: [
    { account: await leaf('Expense'), debit: '10' },
    { account: await leaf('Equity'), credit: '10' },
  ],
});
/** One file of a company that is closed, put somewhere else. */
const put = (from: string, to: string) => {
  for (const end of ['-wal', '-shm'])
    if (fs.existsSync(path.join(to, DB + end)))
      fs.renameSync(
        path.join(to, DB + end),
        path.join(to, `old${++seq}${end}`)
      );
  fs.copyFileSync(path.join(from, DB), path.join(to, DB));
};
const copyOf = (from: string) => {
  const to = newDir();
  put(from, to);
  return to;
};

let books: string;
/** Marked, read only. */
let marked376: string;

test('376: the books: nothing is said, and nothing refused', async (t) => {
  books = newDir();
  await start(books);
  const status = await tool('get_setup_status');
  t.equal(status.status, 200);
  t.notOk('companyCopy' in status.json, 'not there means the books');
  t.deepEqual(
    [(await page()).companyCopy, (await page()).mark],
    [null, null],
    'nor on the page'
  );
  await write('create_party', { name: 'Sample Customer', role: 'Customer' });
  const drafted = await write('create_draft_journal_entry', await entry());
  t.equal(drafted.status, 200, JSON.stringify(drafted.json).slice(0, 200));
  t.equal(
    (JSON.parse(fs.readFileSync(path.join(books, PLACE_FILE), 'utf8')) as Any)
      .was,
    'books',
    'the place knows that the books were here'
  );
  t.equal(
    fs.statSync(path.join(books, PLACE_FILE)).mode & 0o777,
    0o600,
    'read by nobody else'
  );
  await stop();
});

test('376: marked, read only: what it refuses, and in which words', async (t) => {
  marked376 = copyOf(books);
  await start(marked376);
  for (const [body, field] of [
    [{ documents: 'read' }, 'name'],
    [{ name: 'two\nlines', documents: 'read' }, 'name'],
    [{ name: 'x'.repeat(61), documents: 'read' }, 'name'],
    [{ name: 'Test copy' }, 'documents'],
    [{ name: 'Test copy', documents: 'write' }, 'documents'],
  ] as const) {
    const wrong = await copyAct('mark', body);
    t.equal(wrong.status, 400, `${field} is refused`);
    t.ok(JSON.stringify(wrong.json).includes(field), 'by name');
  }
  t.equal(
    (await send('POST', '/api/company-copy/mark', keys.agentToken, act)).status,
    403,
    'not with the agent’s key'
  );
  for (const none of ['change', 'keep', 'books', 'new-keys'])
    t.equal(
      (await copyAct(none, { name: 'Test copy' })).status,
      409,
      `${none}: it isn’t marked`
    );

  const marked = await copyAct('mark', {
    name: 'Test copy',
    documents: 'read',
  });
  t.equal(marked.status, 200, JSON.stringify(marked.json).slice(0, 300));
  t.equal(marked.json.companyCopy.documents, 'read');
  t.equal(marked.json.mark.reason, act.reason);
  t.notOk(
    /cameWith|ownKeys/.test(JSON.stringify(marked.json)),
    'the ids of the keys stay in the file'
  );
  t.equal(
    (await copyAct('mark', { name: 'Again', documents: 'read' })).json.details
      ?.reason,
    'MARKED'
  );

  const read = await tool('get_setup_status');
  t.equal(read.status, 200, 'an agent still reads');
  t.equal(read.json.companyCopy.name, 'Test copy', 'and hears it each time');
  t.equal(read.json.result.markedAsCopy.reason, act.reason, 'and why');
  const refused = await write('create_draft_journal_entry', await entry());
  t.deepEqual(
    [refused.status, refused.json.code],
    [409, 'COMPANY_COPY_READ_ONLY']
  );
  t.equal(refused.json.companyCopy.name, 'Test copy', 'also when refused');
  t.match(refused.json.error, /Don't do it in another company instead/);

  for (const [p, body] of [
    ['/api/approvals/settings', { requireSecondApprover: true }],
    ['/api/approvals/period-lock', { lockDate: '2026-01-31' }],
    ['/api/approvals/rules', { rules: [], from: null }],
    ['/api/approvals/credentials', { kind: 'viewer', fullName: 'Mai Sample' }],
  ] as const) {
    const no = await send('POST', p, keys.approverToken, { ...act, ...body });
    t.deepEqual([no.status, no.json.code], [409, 'COMPANY_COPY_READ_ONLY'], p);
    t.notOk(
      /Test copy|the Human/.test(no.json.error),
      'in a person’s words, and without its name before the sign-in is known'
    );
  }
  // Issue 419: that read tries the act, and undoes it.
  const settings = (choice: string) =>
    send(
      'GET',
      `/api/approvals/settings?vatNumbers=${encodeURIComponent(choice)}`,
      keys.approverToken
    );
  const trial = await settings(
    '{"numbers":[{"number":"1331","account":"Sample"}]}'
  );
  t.deepEqual(
    [trial.status, trial.json.code],
    [409, 'COMPANY_COPY_READ_ONLY'],
    'nor is the numbers’ act tried'
  );
  t.equal((await settings('')).status, 200, 'its page is still read');
  t.equal(
    (
      await send('POST', '/api/agent-token', keys.approverToken, {
        ...act,
        confirm: 'show',
      })
    ).status,
    200,
    'its keys still work'
  );
  await stop();
});

test('376: every tool that writes is refused before it runs', async (t) => {
  await start(marked376);
  const fyo = companyFyo()!;
  const wrong: string[] = [];
  let tried = 0;
  for (const [name, one] of Object.entries(AGENT_TOOLS)) {
    if (one.kind !== 'write') continue;
    tried++;
    const { input, run } = one as Any;
    let ran = false;
    Object.assign(one, {
      input: { ...input, parse: (v: unknown) => v },
      run: () => ((ran = true), Promise.reject(new Error('it ran'))),
    });
    try {
      const code = await runInCompany(companyById('main')!, () =>
        invokeAgentTool(fyo, name, { idempotencyKey: `x-${tried}-abcdefgh` })
      ).then(
        () => 'accepted',
        (e: Any) => String(e.code)
      );
      if (ran || code !== 'COMPANY_COPY_READ_ONLY')
        wrong.push(`${name} ${code}`);
    } finally {
      Object.assign(one, { input, run });
    }
  }
  t.deepEqual(wrong, [], 'none ran');
  t.ok(tried > 100, `${tried} tools`);
  await stop();
});

test('376: every write route says what it does in a copy', async (t) => {
  await start(newDir());
  const has = new Set([
    ...running!.router.routes
      .filter((r) => !['GET', 'HEAD'].includes(r.method))
      .map((r) => `${r.method} ${r.pattern}`),
    ...DEVICE_ROUTES,
  ]);
  t.deepEqual(
    [...has].filter((r) => !(r in IN_READ_ONLY_COPY)),
    [],
    'none is missing'
  );
  t.deepEqual(
    Object.keys(IN_READ_ONLY_COPY).filter((r) => !has.has(r)),
    [],
    'and each one exists'
  );
  await stop();
});

const undecided = async () => {
  const s = (await tool('get_setup_status')).json.companyCopy;
  return [s?.undecided ?? null, s?.documents ?? null];
};
const drafts = async () =>
  (await write('create_draft_journal_entry', await entry())).json.code ??
  'drafted';

/** What a page is told: signed out, signed in, and in the owner's list. */
async function toldToPages() {
  const health = await send('GET', '/api/health', '');
  const session = await send('GET', '/api/session', keys.approverToken);
  const list = await send('GET', '/api/companies', keys.approverToken);
  return [health.json, session.json.company, list.json.companies[0]].map(
    (x) => x.companyCopy
  );
}

test('376: the pages know it before and after the sign-in; a paper is named', async (t) => {
  await start(books);
  t.deepEqual(
    await toldToPages(),
    [undefined, undefined, undefined],
    'the books: not there'
  );
  await stop();
  await start(marked376);
  const copy = (await page()).companyCopy;
  t.equal(copy.name, 'Test copy');
  t.deepEqual(await toldToPages(), [copy, copy, copy], 'the copy: all three');
  t.equal(
    Object.keys(copy).sort().join(),
    'documents,id,name',
    'health, which asks for no key, says no reason and no person'
  );
  const res = await fetch(
    `${
      running!.url
    }/api/view/party-statement.pdf?party=Sample%20Customer&from=2026-01-01&to=2026-12-31`,
    { headers: { authorization: `Bearer ${keys.approverToken}` } }
  );
  t.equal(res.status, 200);
  t.ok(
    res.headers.get('content-disposition')?.includes(`"COPY-${copy.id}-`),
    res.headers.get('content-disposition') ?? 'no name'
  );
  await stop();
});

test('376: a file where another one was', async (t) => {
  const copy = marked376;
  await start(copy);
  const { id } = (await page()).mark;
  t.deepEqual(await undecided(), [null, 'read'], 'the same copy again');
  await stop();

  const elsewhere = copyOf(copy);
  await start(elsewhere);
  t.deepEqual(await undecided(), [null, 'read'], 'a place without a note');
  t.equal((await page()).mark.id, id, 'as that copy');
  await stop();

  // The copy, where the books were.
  const place = newDir();
  for (const f of [DB, PLACE_FILE, 'approver.token', 'agent.token'])
    fs.copyFileSync(path.join(books, f), path.join(place, f));
  put(copy, place);
  await start(place);
  t.deepEqual(await undecided(), ['copyInBooksPlace', 'read']);
  const no = await write('create_draft_journal_entry', await entry());
  t.equal(no.json.details.reason, 'UNDECIDED');
  t.match(no.json.error, /Tell them both choices/);
  t.equal(
    (await copyAct('change', { documents: 'try' })).status,
    409,
    'decided first'
  );
  t.equal((await copyAct('keep')).status, 200);
  t.deepEqual(await undecided(), [null, 'read'], 'kept: a copy, no question');
  await stop();
  await start(place);
  t.deepEqual(await undecided(), [null, 'read'], 'nor at the next start');
  await stop();

  // The real books again: decided once, and nothing else is lost.
  put(books, place);
  await start(place);
  t.deepEqual(await undecided(), ['booksInCopyPlace', 'read']);
  t.equal(
    (await page()).companyCopy.before.name,
    'Test copy',
    'the page names what was here'
  );
  t.equal(await drafts(), 'COMPANY_COPY_READ_ONLY');
  t.deepEqual(
    [(await page()).mark, (await page()).leaves],
    [null, { posted: 0, lastDate: null, onTheirWay: 0, einvoicing: false }],
    'what the owner reads before'
  );
  t.equal((await copyAct('books')).status, 200);
  t.equal((await page()).leaves, null);
  t.deepEqual(await undecided(), [null, null], 'the books, without a word');
  t.equal(await drafts(), 'drafted');
  await stop();
  await start(place);
  t.deepEqual(await undecided(), [null, null], 'and at the next start');
  await stop();

  // The other answer: an unmarked file is a copy too.
  put(copy, place);
  await start(place);
  await copyAct('keep');
  await stop();
  put(books, place);
  await start(place);
  t.equal((await copyAct('keep')).status, 200);
  const kept = (await page()).mark;
  t.equal(kept.name, 'Test copy', 'it is called as the one that was here');
  t.notEqual(kept.id, id, 'and is another copy');
  t.equal(kept.documents, 'read');
  await stop();
});

test('376: a note that can’t be read, and a folder copied whole', async (t) => {
  const whole = newDir();
  for (const f of [DB, PLACE_FILE, 'approver.token', 'agent.token'])
    fs.copyFileSync(path.join(books, f), path.join(whole, f));
  await start(whole);
  t.deepEqual(await undecided(), [null, null], 'copied with its note');
  t.equal(
    (await copyAct('mark', { name: 'Laptop', documents: 'read' })).status,
    200
  );
  await stop();
  await start(whole);
  t.deepEqual(await undecided(), [null, 'read'], 'marked there: no question');
  await stop();

  for (const text of [
    '',
    'not json',
    '{}',
    '{"was":"copy"}',
    '{"was":"copy","id":"x","name":"y"}',
    'null',
  ]) {
    fs.writeFileSync(path.join(whole, PLACE_FILE), text);
    await start(whole);
    t.deepEqual(await undecided(), ['placeUnreadable', 'read'], `“${text}”`);
    for (const a of ['keep', 'books'])
      t.equal((await copyAct(a)).status, 409, `${a}: no choice is offered`);
    await stop();
  }
  fs.renameSync(path.join(whole, PLACE_FILE), path.join(whole, 'aside.json'));
  await start(whole);
  t.deepEqual(await undecided(), [null, 'read'], 'moved aside: as marked');
  await stop();
});

/** Approves a new draft; the approval and the draft, by their names. */
async function approved(t: Test, who: Any = {}, token = keys.approverToken) {
  const drafted = await write('create_draft_journal_entry', await entry());
  t.equal(drafted.status, 200, JSON.stringify(drafted.json).slice(0, 300));
  const { name } = drafted.json.result;
  const asked = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  t.equal(asked.status, 200, JSON.stringify(asked.json).slice(0, 300));
  const { id } = asked.json.result.approval;
  const yes = await decide(id, who, token);
  t.equal(yes.status, 200, JSON.stringify(yes.json).slice(0, 300));
  return { id, name } as { id: string; name: string };
}

test('376: what is approved in a copy is worth nothing in the books', async (t) => {
  const place = newDir();
  for (const f of [DB, PLACE_FILE, 'approver.token', 'agent.token'])
    fs.copyFileSync(path.join(books, f), path.join(place, f));
  await start(place);
  const old = { ...keys };
  // A person with a sign-in of their own, which comes with every copy.
  const person = await send(
    'POST',
    '/api/approvals/credentials',
    keys.approverToken,
    { ...act, kind: 'approver', fullName: 'Rae Reviewer' }
  );
  t.equal(person.status, 201, JSON.stringify(person.json).slice(0, 200));
  const tried = await copyAct('mark', { name: 'Trial', documents: 'try' });
  t.equal(tried.status, 200);
  t.deepEqual(
    [tried.json.companyCopy.documents, tried.json.companyCopy.waitsFor],
    ['read', 'keys'],
    'read only until it has keys of its own'
  );
  t.equal(await drafts(), 'COMPANY_COPY_READ_ONLY');
  const fresh = await copyAct('new-keys');
  t.equal(fresh.status, 200, JSON.stringify(fresh.json).slice(0, 200));
  t.equal(fresh.json.companyCopy.documents, 'try');
  keys = {
    approverToken: fresh.json.approverToken,
    agentToken: fresh.json.agentToken,
  };
  t.deepEqual(keysIn(place), keys, 'kept where the old ones were');
  t.equal(
    (await send('GET', '/api/company-copy', old.approverToken)).status,
    401,
    'the books’ key opens it no more'
  );
  const { id, name } = await approved(t);
  const posted = await write('submit_document', {
    schemaName: 'JournalEntry',
    name,
  });
  t.equal(posted.status, 200, JSON.stringify(posted.json).slice(0, 300));
  const { leaves } = await page();
  t.deepEqual([leaves.posted, leaves.lastDate], [1, '2026-03-02']);
  // Issue 365: another owner's key, so the old sign-ins count no more here.
  const before = await send('GET', '/api/session', person.json.token);
  t.equal(before.status, 401, 'the books’ sign-in of a person: not here');
  const renewed = await send(
    'POST',
    '/api/approvals/credentials',
    keys.approverToken,
    {
      ...act,
      kind: 'approver',
      fullName: 'Rae Reviewer',
      replaces: person.json.credential.id,
    }
  );
  t.equal(renewed.status, 201, JSON.stringify(renewed.json).slice(0, 200));
  const unused = {
    owner: await approved(t),
    delegate: await approved(t, {
      approverId: 'Sample Delegate',
      approverKind: 'delegate',
    }),
    person: await approved(
      t,
      { approverId: 'Rae Reviewer' },
      renewed.json.token
    ),
  };
  await stop();
  await start(place);
  t.equal((await page()).companyCopy.documents, 'try', 'after a restart too');
  t.equal((await approved(t)).id.length > 0, true);
  const log = (await companyFyo()!.db.getAllRaw('ApproverAction', {
    fields: ['action', 'detail'],
  })) as { action: string; detail: string }[];
  for (const a of ['mark_company_copy', 'new_keys_company_copy'])
    t.ok(
      log.some((r) => r.action === a),
      `${a} is recorded`
    );
  for (const k of [...Object.values(keys), ...Object.values(old)])
    t.notOk(JSON.stringify(log).includes(k), 'never with a key');
  await stop();

  // The whole file with its approvals, the mark taken out, under the keys of
  // the books: the approval that was not used yet posts nothing.
  put(place, books);
  const db = new (require('better-sqlite3') as Any)(path.join(books, DB));
  db.prepare("DELETE FROM SingleValue WHERE fieldname = 'companyCopy'").run();
  db.close();
  await start(books);
  t.deepEqual(
    await undecided(),
    [null, null],
    'nothing says that it is a copy'
  );
  for (const [who, { name: draft }] of Object.entries(unused)) {
    const no = await write('submit_document', {
      schemaName: 'JournalEntry',
      name: draft,
    });
    t.notEqual(no.status, 200, `${who}: refused ${String(no.json.code)}`);
    t.match(String(no.json.code), /^APPROVAL_/, who);
  }
  await stop();

  // A copy to be tried, put where the books' keys are: read only by itself.
  put(place, books);
  await start(books);
  await copyAct('keep');
  t.deepEqual(
    [
      (await page()).companyCopy.documents,
      (await page()).companyCopy.waitsFor,
      await drafts(),
    ],
    ['read', undefined, 'COMPANY_COPY_READ_ONLY'],
    'kept: to be read, as the page says'
  );
  await stop();
  void id;
});

const rulesState = async () =>
  (await tool('get_company_context')).json.result.approvalRules?.state ?? null;
const RULES = '/api/approvals/rules';

test('376: rules of a copy to be tried, and its passkeys', async (t) => {
  const at = newDir();
  await start(at);
  const rules = [
    {
      approvers: ['owner'],
      above: null,
      kinds: [{ schemaName: 'JournalEntry', action: 'submit' }],
      together: 0,
    },
  ];
  const owner = (p: string, body: Any) =>
    send('POST', p, keys.approverToken, { ...act, ...body });
  const made = await owner(RULES, { rules, from: null });
  t.equal(made.status, 200, JSON.stringify(made.json).slice(0, 300));
  t.equal(await rulesState(), 'inForce');
  const old = { ...keys };
  await copyAct('mark', { name: 'Trial', documents: 'try' });
  const fresh = (await copyAct('new-keys')).json;
  keys = { approverToken: fresh.approverToken, agentToken: fresh.agentToken };
  t.equal(await rulesState(), 'unverified', 'signed with the old key');
  t.equal(
    (await tool('get_setup_status')).json.companyCopy.documents,
    'try',
    'the owner has to confirm them'
  );
  const { toConfirm } = (await send('GET', RULES, keys.approverToken)).json
    .rules;
  const { version, hash } = toConfirm.offered[0];
  const confirmed = await owner(`${RULES}/confirm`, {
    choice: { version, hash },
    seen: toConfirm.seen,
  });
  t.equal(confirmed.status, 200, JSON.stringify(confirmed.json).slice(0, 300));
  t.equal(await rulesState(), 'inForce', 'confirmed in the copy');

  const refused = await runInCompany(companyById('main')!, async () => {
    const person = new Person(companyFyo()!);
    return told(() => person.start({ kind: 'first', deviceName: 'Phone' }));
  });
  t.equal(refused, 'COPY', 'no passkey, also where there is none yet');
  await stop();

  // Without its mark, under the keys of the books.
  const db = new (require('better-sqlite3') as Any)(path.join(at, DB));
  db.prepare("DELETE FROM SingleValue WHERE fieldname = 'companyCopy'").run();
  db.close();
  fs.writeFileSync(path.join(at, 'approver.token'), `${old.approverToken}\n`);
  fs.writeFileSync(path.join(at, 'agent.token'), `${old.agentToken}\n`);
  for (const f of fs.readdirSync(at).filter((n) => n.endsWith('.json')))
    fs.renameSync(path.join(at, f), path.join(at, `${f}.aside`));
  await start(at);
  t.equal(await rulesState(), 'unverified', 'worth nothing in the books');
  await stop();
});

test('376: the version that a mark needs is the one that brings it', (t) => {
  const releases = fs
    .readFileSync(path.join(__dirname, '../../CHANGELOG.md'), 'utf8')
    .split(/^## v/m)
    .slice(1)
    .map((text) => ({ version: text.split(' ')[0], text }));
  const brings = releases.filter((r) =>
    /mark a company file as a copy/i.test(r.text)
  );
  const first = brings[brings.length - 1]?.version;
  if (first) t.equal(first, COPY_NEED, 'the first release with it');
  else
    t.notOk(
      releases.find((r) => !Version.gt(COPY_NEED, r.version)),
      `${COPY_NEED} isn't out without it`
    );
  t.end();
});

test('376: a marked file is closed to an older Pacioli', async (t) => {
  const at = newDir();
  await start(at);
  const needed = async () =>
    (
      await companyFyo()!.db.getSingleValues({
        fieldname: 'minAppVersion',
        parent: 'SystemSettings',
      })
    )[0]?.value ?? null;
  const before = await needed();
  await copyAct('mark', { name: 'Old', documents: 'read' });
  const marked = await needed();
  t.equal(
    marked,
    Version.gt(COPY_NEED, RUNNING) ? RUNNING : COPY_NEED,
    `${String(before)}, then ${String(marked)}`
  );
  const old = { ...keys };
  const made = await withKeys('books');
  t.equal(made.status, 200);
  t.notOk('approverToken' in made.json, 'it never had keys of its own');
  t.deepEqual([keys, keysIn(at)], [old, old], 'so the books keep theirs');
  t.equal(await needed(), marked, 'and stays so');
  await stop();
});

/** A company's folder copied whole, with its keys and its note. */
const whole = (from: string, to: string) => {
  for (const f of [PLACE_FILE, 'approver.token', 'agent.token'])
    if (fs.existsSync(path.join(from, f)))
      fs.copyFileSync(path.join(from, f), path.join(to, f));
  put(from, to);
  return to;
};
/** The act's answer; the page goes on with the keys that it shows. */
async function withKeys(name: 'new-keys' | 'books') {
  const said = await copyAct(name);
  const { approverToken, agentToken } = said.json;
  if (approverToken) keys = { approverToken, agentToken };
  return said;
}
const submit = async (name: string) =>
  write('submit_document', { schemaName: 'JournalEntry', name });

test('376: made the books, a copy gets keys that no copy knows', async (t) => {
  const at = newDir();
  await start(at);
  const booksKeys = { ...keys };
  await stop();
  const trial = whole(at, newDir());
  await start(trial);
  await copyAct('mark', { name: 'Trial', documents: 'try' });
  t.equal((await page()).booksNeedNewKeys, false, 'the books’ keys, so far');
  await withKeys('new-keys');
  t.equal((await page()).booksNeedNewKeys, true, 'now it has its own');
  const inCopy = await approved(t);
  const known = { ...keys };
  await stop();
  // An earlier file of it, as its backups are; and the whole folder.
  const early = copyOf(trial);
  const twin = whole(trial, newDir());

  await start(trial);
  const made = await withKeys('books');
  t.equal(made.status, 200, JSON.stringify(made.json).slice(0, 300));
  t.equal(made.json.companyCopy, null, 'the books');
  t.deepEqual(keysIn(trial), keys, 'the keys it shows are the ones it keeps');
  const all = [...Object.values(known), ...Object.values(booksKeys)];
  for (const k of Object.values(keys)) t.notOk(all.includes(k), 'a new one');
  t.notOk((await page()).approverToken, 'shown once');
  t.equal(
    (await send('GET', '/api/company-copy', known.approverToken)).status,
    401,
    'the copy’s key opens them no more'
  );
  t.equal(
    (await send('POST', '/api/agent-tools/get_setup_status', known.agentToken))
      .status,
    401,
    'nor does its agent’s'
  );
  t.match((await submit(inCopy.name)).json.code, /^APPROVAL_/, 'nor approves');
  const mine = await approved(t);
  t.equal((await submit(mine.name)).status, 200, 'the new ones do');
  const log = (await companyFyo()!.db.getAllRaw('ApproverAction', {
    fields: ['action', 'detail'],
  })) as { action: string; detail: string }[];
  const row = log.find((r) => r.action === 'unmark_company_copy')!;
  t.equal(JSON.parse(row.detail).newKeys, true, 'recorded');
  for (const k of [...Object.values(keys), ...all])
    t.notOk(JSON.stringify(log).includes(k), 'without a key');
  await stop();

  // Copied whole while it was a copy: its approvals hold there only.
  await start(twin);
  const elsewhere = await approved(t);
  await stop();
  const carried = whole(trial, newDir());
  put(twin, carried);
  const db = new (require('better-sqlite3') as Any)(path.join(carried, DB));
  db.prepare("DELETE FROM SingleValue WHERE fieldname = 'companyCopy'").run();
  db.close();
  await start(carried);
  t.equal((await page()).companyCopy, null, 'no mark, so nothing is said');
  t.match(
    (await submit(elsewhere.name)).json.code,
    /^APPROVAL_/,
    'but it posts nothing in the books'
  );
  await stop();

  // The earlier file, put back where the books are now.
  put(early, trial);
  await start(trial);
  t.deepEqual(await undecided(), ['copyInBooksPlace', 'read']);
  t.equal((await page()).booksNeedNewKeys, false, 'no copy knows these');
  await copyAct('keep');
  const tried = await copyAct('change', { documents: 'try' });
  t.equal(tried.json.companyCopy.waitsFor, 'keys', 'not with the books’ keys');
  await stop();
});

test('376: the books, back where a copy got its keys', async (t) => {
  const at = newDir();
  await start(at);
  await stop();
  const real = copyOf(at);
  await start(at);
  await copyAct('mark', { name: 'Tried in place', documents: 'try' });
  await withKeys('new-keys');
  const known = { ...keys };
  await stop();
  const noted = () =>
    JSON.parse(fs.readFileSync(path.join(at, PLACE_FILE), 'utf8'));
  t.equal(noted().ownKeys.length, 2, 'the note has their ids');
  for (const k of Object.values(known))
    t.notOk(JSON.stringify(noted()).includes(k), 'never the key');

  // A stop between the file and the note: the next look writes it.
  fs.writeFileSync(
    path.join(at, PLACE_FILE),
    JSON.stringify({ ...noted(), ownKeys: [] })
  );
  await start(at);
  await page();
  t.equal(noted().ownKeys.length, 2, 'written again');
  await stop();
  // Another copy in between doesn't make it forget.
  put(marked376, at);
  await start(at);
  await copyAct('keep');
  t.equal(noted().ownKeys.length, 2, 'still in use here');
  await stop();

  put(real, at);
  await start(at);
  const view = await page();
  t.deepEqual(
    [view.companyCopy.undecided, view.booksNeedNewKeys],
    ['booksInCopyPlace', true],
    'the page says it before'
  );
  const made = await withKeys('books');
  t.equal(made.status, 200, JSON.stringify(made.json).slice(0, 300));
  t.deepEqual(keysIn(at), keys);
  t.notEqual(keys.approverToken, known.approverToken, 'other keys');
  t.notEqual(keys.agentToken, known.agentToken);
  t.deepEqual(noted().was, 'books');
  await stop();
});

test('376: keys that the books got after it was marked are not its own', async (t) => {
  const at = newDir();
  await start(at);
  const { json } = await write('create_draft_journal_entry', await entry());
  const { name } = json.result;
  await stop();
  const trial = whole(at, newDir());
  await start(trial);
  await copyAct('mark', { name: 'Trial', documents: 'try' });
  await copyAct('new-keys');
  await stop();
  // One that was only to be read, marked before the books' keys changed.
  const toRead = whole(at, newDir());
  await start(toRead);
  await copyAct('mark', { name: 'To read', documents: 'read' });
  await stop();
  // The books' keys are replaced by hand.
  const fresh = newKeys();
  fs.writeFileSync(path.join(at, 'approver.token'), `${fresh.approverToken}\n`);
  fs.writeFileSync(path.join(at, 'agent.token'), `${fresh.agentToken}\n`);

  const isRead = async (why: string) => {
    const asked = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
    });
    t.equal(String(asked.json.code), 'COMPANY_COPY_READ_ONLY', why);
  };
  for (const copy of [trial, toRead])
    for (const note of [true, false]) {
      const place = whole(at, newDir());
      if (!note)
        fs.renameSync(path.join(place, PLACE_FILE), path.join(place, 'aside'));
      put(copy, place);
      await start(place);
      const what = `${copy === trial ? 'to be tried' : 'to be read'}, ${
        note ? 'the books’ note' : 'no note'
      }`;
      const now = await page();
      t.equal(!!now.companyCopy.undecided, note, `${what}: asked`);
      t.equal(now.companyCopy.documents, 'read', what);
      await isRead(what);
      if (note) {
        t.equal((await copyAct('keep')).status, 200);
        t.equal((await page()).mark.documents, 'read', 'kept: to be read');
        await isRead(`${what}: kept`);
      }
      const tried = await copyAct('change', { documents: 'try' });
      t.equal(tried.status, 200);
      t.equal(tried.json.companyCopy.waitsFor, 'keys', `${what}: then to try`);
      await isRead(`${what}: not with the books’ keys`);
      const own = await copyAct('new-keys');
      t.equal(own.json.companyCopy.documents, 'try', 'with new keys it is');
      await stop();
    }

  // Its own approver key alone, or its own agent key alone, isn't enough.
  const mine = keysIn(trial);
  for (const k of ['approver.token', 'agent.token'] as const) {
    const place = whole(trial, newDir());
    fs.copyFileSync(path.join(at, k), path.join(place, k));
    await start(place);
    t.equal((await page()).companyCopy.waitsFor, 'keys', `the books’ ${k}`);
    await stop();
  }
  await start(trial);
  t.deepEqual(keysIn(trial), mine);
  t.equal((await page()).companyCopy.documents, 'try', 'both its own: yes');
  await stop();
});

test('376: keys that were set by hand', async (t) => {
  await start(newDir());
  await copyAct('mark', { name: 'By hand', documents: 'try' });
  const before = keysIn(dir);
  process.env.PACIOLI_AGENT_TOOL_TOKEN =
    'sample-agent-token-that-is-set-by-hand-01';
  const no = await copyAct('new-keys');
  t.deepEqual([no.status, no.json.details?.reason], [409, 'keys_in_env']);
  t.deepEqual(keysIn(dir), before, 'neither is replaced');
  t.equal(process.env.PACIOLI_APPROVER_TOKEN, keys.approverToken);
  t.equal((await withKeys('books')).status, 200, 'the books: as before');
  t.deepEqual(keysIn(dir), before, 'with the keys they had');
  await stop();

  // A copy's own keys, by now set by hand: it can't be made the books.
  await start(newDir());
  await copyAct('mark', { name: 'By hand', documents: 'try' });
  await withKeys('new-keys');
  const own = { ...keys };
  const file = path.join(dir, 'agent.token');
  fs.renameSync(file, `${file}.aside`);
  const not = await withKeys('books');
  t.deepEqual([not.status, not.json.details?.reason], [409, 'keys_in_env']);
  t.equal((await page()).companyCopy.name, 'By hand', 'it stays a copy');
  t.equal(process.env.PACIOLI_APPROVER_TOKEN, own.approverToken);
  fs.renameSync(`${file}.aside`, file);
  t.deepEqual(keysIn(dir), own, 'neither is replaced');
  await stop();
});

test('376: a refusal reaches the owner in words, whatever the route', async (t) => {
  const at = newDir();
  await start(at);
  const retry = () =>
    send('POST', '/api/einvoices/SINV-1001/retry', keys.approverToken, act);
  t.equal((await retry()).status, 404, 'the books: there is no such record');
  await copyAct('mark', { name: 'Test copy', documents: 'read' });
  const no = await retry();
  t.deepEqual(
    [no.status, no.json.error],
    [
      409,
      {
        code: 'COMPANY_COPY_SENDS_NOTHING',
        message:
          'This company file is the copy "Test copy": no e-invoice is ever sent from it. Nothing was sent.',
        details: { reason: 'COPY' },
      },
    ]
  );
  const compared = await tool('get_company_context');
  t.equal(compared.status, 200);
  t.match(
    String(
      (await write('create_party', { name: 'X', role: 'Customer' })).json.error
    ),
    /nothing is drafted, approved or posted in it, and no comparison is kept/
  );

  // Every write route, asked with nothing in it.
  const failed: string[] = [];
  for (const r of running!.router.routes) {
    if (['GET', 'HEAD'].includes(r.method)) continue;
    const p = r.pattern.replace(/:\w+/g, 'x');
    const out = await send(r.method, p, keys.approverToken, {});
    if (out.status >= 500) failed.push(`${r.method} ${r.pattern}`);
  }
  t.deepEqual(failed, [], 'none answers "Internal error"');
  t.equal((await page()).mark?.name, 'Test copy', 'still that copy');
  await stop();
});

test('376: made the books: the owner’s pages say what was posted in the copy', async (t) => {
  await start(newDir());
  t.equal((await page()).wasCopy, null, 'never a copy');
  const { name: before } = await approved(t);
  t.equal((await submit(before)).status, 200);
  await copyAct('mark', { name: 'Trial', documents: 'try' });
  const old = keys.agentToken;
  await withKeys('new-keys');
  const { name } = await approved(t);
  t.equal((await submit(name)).status, 200);
  t.equal((await page()).wasCopy, null, 'a copy: the band says it');
  await withKeys('books');
  const { wasCopy } = await page();
  t.deepEqual(
    [wasCopy.count, wasCopy.documents.map((d: Any) => d.name), wasCopy.onHome],
    [1, [name], true]
  );
  const shown = async (n: string) =>
    (
      await send(
        'GET',
        `/api/view/document/JournalEntry/${n}`,
        keys.approverToken
      )
    ).json.document.inCopy;
  t.deepEqual(await shown(name), {
    until: wasCopy.until,
    posted: true,
    cancelled: false,
  });
  t.equal(await shown(before), undefined, 'posted before: not a word');

  // The agent's old key, where every call needs one.
  await send('POST', '/api/agent-access/always', keys.approverToken, {
    always: true,
    ...act,
  });
  const words = async (token: string | null) => {
    const res = await fetch(
      `${running!.url}/api/agent-tools/get_setup_status`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: '{}',
      }
    );
    t.equal(res.status, 401);
    return String(((await res.json()) as Any).error);
  };
  const replaced = /The token this call sent isn't it, or isn't any more/;
  t.match(await words(old), replaced, 'an old key: it was replaced');
  t.doesNotMatch(await words(null), replaced, 'no key: it needs one');
  await copyAct('mark', { name: 'Once more', documents: 'read' });
  t.equal((await page()).wasCopy, null, 'a copy again: the band says it');
  await stop();
});

test('cleanup', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
