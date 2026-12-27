/**
 * Issue 361: the owner turns the record of ledger and stock rows on, another
 * program changes the file, and Pacioli says so until the owner starts the
 * record again. A real server on files in the run's temp folder, and a second
 * connection as the other program.
 *
 * Synthetic companies only (shared rule 9).
 */
import Sqlite from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { runBooksCheck } from '../../agent-tools/booksCheck';
import { runInCompany } from '../../agent-tools/companyContext';
import { hasWriteQueue, serialized } from '../../agent-tools/invoke';
import { DOCUMENTS_NEED, LEDGER_NEED } from '../../agent-tools/needVersion';
import { buildCopyFile } from '../../agent-tools/whatif/builder';
import { registryHooks } from '../../agent-tools/whatif/registry';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import DatabaseCore from 'backend/database/core';
import { LedgerRecord, LEDGER_LINK } from 'backend/database/ledgerRecord';
import { BOOK_TABLES } from 'backend/database/recordTables';
import { ROW_KEY } from 'backend/database/rowKeys';
import { RUNNING } from 'backend/database/neededVersion';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import { Version } from 'utils/version';
import { lookForDueChecks } from '../booksChecks';
import { companyById, companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER_KEY = 'sample-approver-token-books-check-361';
const AGENT_KEY = 'sample-agent-token-of-books-check-361';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };

let running: RunningServer | null = null;
let file = '';
async function start(at = path.join(newDir(), 'pacioli.books.db')) {
  await stop();
  file = at;
  const keyFile = path.join(path.dirname(at), 'approver.token');
  fs.writeFileSync(keyFile, `${OWNER_KEY}\n`);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_KEY;
  process.env.PACIOLI_APPROVER_TOKEN_FILE = keyFile;
  running = await startServer({
    port: 0,
    dbPath: at,
    newCompany: {
      companyName: 'Synthetic Ledger Co',
      country: 'United States',
    },
  });
}
const newDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-check-'));
/** As an act: while another one runs nothing may read the books beside it. */
const inTurn = <T>(work: () => Promise<T>): Promise<T> =>
  runInCompany(companyById('main')!, () => serialized(work));
/** An act that has begun, and goes on until `ends`. */
async function longAct() {
  let ends: () => void = () => undefined;
  let over = Promise.resolve();
  await new Promise<void>((begun) => {
    over = inTurn(
      () =>
        new Promise<void>((done) => {
          ends = done;
          begun();
        })
    );
  });
  return { ends, over };
}
async function stop() {
  const fyo = running && companyFyo();
  // Another program changed this file: the harness would say so too.
  if (fyo)
    for (const { rule } of await inTurn(() => booksProblems(fyo)))
      exemptBooksRule(fyo, rule, 'changed by another program on purpose');
  await running?.close();
  running = null;
}
async function send(
  method: string,
  p: string,
  token = OWNER_KEY,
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
let call = 0;
async function write(name: string, input: Any) {
  const out = await send('POST', `/api/agent-tools/${name}`, AGENT_KEY, {
    idempotencyKey: `check361-${++call}-abcdefgh`,
    agentId: 'sample-agent',
    reason: 'synthetic',
    ...input,
  });
  if (out.status !== 200)
    throw new Error(`${name}: ${JSON.stringify(out.json).slice(0, 400)}`);
  return out.json.result as Any;
}
const page = async () =>
  (await send('GET', '/api/books-check')).json.booksCheck;
const doIt = (what: string, more: Any = {}) =>
  send('POST', `/api/books-check/${what}`, OWNER_KEY, { ...act, ...more });
/** The check, to its end; what the page says then. */
async function check() {
  const company = companyById('main')!;
  await runInCompany(company, () => runBooksCheck(companyFyo()!));
  return page();
}
const leaf = async (rootType: string) =>
  await runInCompany(companyById('main')!, () =>
    serialized(async () => {
      const [account] = (await companyFyo()!.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[];
      return account.name;
    })
  );
/** Drafted by the agent, approved by the owner, posted. */
async function post(date: string, debit = '10') {
  const { name } = (await write('create_draft_journal_entry', {
    date,
    entryType: 'Journal Entry',
    lines: [
      { account: await leaf('Expense'), debit },
      { account: await leaf('Equity'), credit: debit },
    ],
  })) as { name: string };
  const of = { schemaName: 'JournalEntry', name };
  const { approval } = await write('request_approval', of);
  const approvalId = (approval as { id: string }).id;
  const said = await send(
    'POST',
    `/api/approvals/${approvalId}/decide`,
    OWNER_KEY,
    { ...act, approverKind: 'human', decision: 'approve' }
  );
  if (said.status !== 200) throw new Error(JSON.stringify(said.json));
  await write('submit_document', of);
  return { name, approvalId };
}
/** Another program, with its own connection. */
function outside<T>(run: (db: Sqlite.Database) => T): T {
  const db = new Sqlite(file);
  db.pragma('foreign_keys = off');
  try {
    return run(db);
  } finally {
    db.close();
  }
}
const ROW = 'AccountingLedgerEntry';
const raise = (name: string, debit: string) =>
  outside((db) =>
    db
      .prepare(
        `update ${ROW} set debit = ? where referenceName = ? and cast(debit as real) > 0`
      )
      .run(debit, name)
  );
const debitOf = (name: string) =>
  outside((db) =>
    db
      .prepare(
        `select debit from ${ROW} where referenceName = ? and cast(debit as real) > 0`
      )
      .pluck()
      .get(name)
  ) as string;
/** Without what the note beside the file says: testLedgerEnd361 has that. */
const inFile = (p: Any) =>
  p.other.filter((o: string) => !p.end.findings.some((e: Any) => e.kind === o));
const told = (p: Any) =>
  p.documents.map((d: Any) => [d.name, d.what.join(), d.rows.join()]);
const refusal = ({ status, json }: { status: number; json: Any }) => [
  status,
  json.details?.reason ?? json.code,
];

let one: Any;
let two: Any;
let three: Any;

test('361: never on: nothing is kept, compared or said', async (t) => {
  await start();
  one = await post('2026-01-15');
  two = await post('2026-02-15');
  const p = await page();
  t.deepEqual(
    [p.state, p.checkedAt, p.count, p.other, p.acts],
    ['never', null, 0, [], []]
  );
  t.equal((await check()).checkedAt, null, 'a check has nothing to compare');
  t.notOk('booksChanged' in (await status()), 'no mark');
  // Nobody waits for the daily look: it doesn't touch such a company's file.
  await start(file);
  const busy = await longAct();
  const looked = await Promise.race([
    lookForDueChecks().then(() => 'looked'),
    new Promise((done) => setTimeout(done, 1000, 'it waits for the act')),
  ]);
  busy.ends();
  await busy.over;
  t.equal(looked, 'looked');
  t.match((await asAgent()).say, /doesn't record changes .* isn't known/);
  t.deepEqual(refusal(await doIt('off')), [409, 'ALREADY_OFF']);
  t.deepEqual(refusal(await doIt('again', { seen: 'x' })), [
    409,
    'ALREADY_OFF',
  ]);
  t.deepEqual(refusal(await doIt('documents')), [409, 'ALREADY_OFF']);
  for (const what of ['on', 'documents', 'off', 'again', 'run'])
    t.equal(
      (await send('POST', `/api/books-check/${what}`, AGENT_KEY, act)).status,
      403,
      `${what}: not with the agent’s key`
    );
  t.equal(
    (await send('GET', '/api/books-check', AGENT_KEY)).status,
    403,
    'nor the page'
  );
  t.equal(
    (await send('POST', '/api/books-check/on', OWNER_KEY, {})).status,
    400,
    'who and why are asked'
  );
  t.equal(
    (await doIt('on', { approverKind: 'delegate' })).status,
    400,
    'nobody in the owner’s place'
  );
  t.equal((await page()).state, 'never', 'nothing was changed');
});

test('361: on, and a check that finds nothing', async (t) => {
  const on = await doIt('on');
  t.equal(on.status, 200, JSON.stringify(on.json).slice(0, 300));
  const p = on.json.booksCheck;
  t.equal(p.state, 'on');
  t.equal(p.acts[0].at, p.since, 'since that act');
  t.deepEqual(
    [p.acts.length, p.acts[0].what, p.acts[0].by, p.acts[0].reason],
    [1, 'on', act.approverId, act.reason]
  );
  t.equal(p.checkedAt, null, 'not compared yet');
  t.match((await asAgent()).say, /^No check has ended since/);
  t.deepEqual(refusal(await doIt('on')), [409, 'ALREADY_ON']);
  t.equal(p.documentsSince, p.since, 'the documents too');
  t.deepEqual(refusal(await doIt('documents')), [409, 'ALREADY_ON']);
  await lookForDueChecks();
  t.ok((await page()).checkedAt, 'compared soon, not a day after the start');
  three = await post('2026-02-20');
  const clean = await check();
  t.ok(clean.checkedAt, 'compared');
  t.match(
    (await asAgent()).say,
    /^No ledger or stock row was changed .*, and no document, account, .* or setting\. .*notProven/
  );
  t.notOk('booksChanged' in (await status()));
  t.deepEqual(
    [clean.checkedAt, clean.count, clean.other, clean.failedAt],
    [clean.lastClean, 0, [], null]
  );
  t.deepEqual(refusal(await doIt('again', { seen: clean.seen })), [
    409,
    'CLEAN',
  ]);
  const log = (await inTurn(() =>
    companyFyo()!.db.getAllRaw('ApproverAction', {
      fields: ['action'],
    })
  )) as { action: string }[];
  t.equal(
    log.filter((l) => l.action.startsWith('ledger_record')).length,
    1,
    'in the approver log, once'
  );
});

const status = async () =>
  (await send('POST', '/api/agent-tools/get_setup_status', AGENT_KEY, {})).json;
const asAgent = async () =>
  (await send('POST', '/api/agent-tools/get_books_check', AGENT_KEY, {})).json
    .result;
const close = (lockDate: string, more: Any = {}) =>
  send('POST', '/api/approvals/period-lock', OWNER_KEY, {
    ...act,
    approverKind: 'human',
    lockDate,
    ...more,
  });

test('361: a row changed by another program', async (t) => {
  const was = debitOf(one.name);
  raise(one.name, '99');
  t.equal((await page()).count, 0, 'not known before a check');
  const p = await check();
  t.deepEqual(told(p), [[one.name, 'changed', 'ledger']]);
  t.deepEqual([p.count, p.months], [1, ['2026-01']]);
  t.notOk('account' in p, 'one document: its account isn’t the reason');
  const [d] = p.documents;
  t.deepEqual(
    [d.closed, d.outOfBalance, d.approval, d.batch, d.date],
    [false, '89.00', one.approvalId, null, '2026-01-15']
  );
  t.ok(p.lastClean < p.checkedAt, 'the last one without a finding is kept');
  t.equal(p.foundAt, d.since);

  // The agent hears it with every answer, and what it is.
  const { booksChanged } = await status();
  t.deepEqual(
    [booksChanged.documents, booksChanged.months],
    [1, ['2026-01']],
    'also of a tool that reads no figure'
  );
  t.match(booksChanged.say, /^1 document was changed .*\(2026-01\)/);
  const refused = await send(
    'POST',
    '/api/agent-tools/get_balance_of_nothing',
    AGENT_KEY,
    {}
  );
  t.ok(refused.status >= 400 && refused.json.booksChanged, 'and a refusal');
  const said = await asAgent();
  t.match(said.say, /^1 document was changed outside Pacioli\. Tell the owner/);
  t.deepEqual(told(said), told(p));
  t.equal(said.notProven.length, 3);
  t.notOk('seen' in said, 'what accepting needs is not given to it');
  t.equal(
    (await send('GET', '/api/view/books-check')).json.booksCheck.count,
    1,
    'and whoever may look at the books'
  );
  const viewer = await send('POST', '/api/approvals/credentials', OWNER_KEY, {
    ...{ ...act, approverKind: 'human' },
    ...{ kind: 'viewer', fullName: 'Vy Viewer' },
  });
  const looks = (method: string, p: string) =>
    send(method, p, viewer.json.token, method === 'GET' ? undefined : act);
  const list = await looks('GET', '/api/view/books-check');
  t.deepEqual([list.status, told(list.json.booksCheck)], [200, told(p)]);
  for (const what of ['run', 'on', 'off', 'again'])
    t.equal((await looks('POST', `/api/books-check/${what}`)).status, 403);
  t.equal((await looks('GET', '/api/books-check')).status, 403);

  // Put back: open all the same.
  raise(one.name, was);
  const back = await check();
  t.deepEqual(told(back), [[one.name, 'backAgain', 'ledger']]);
  t.equal(back.foundAt, p.foundAt, 'found when it was found first');
  t.equal(back.documents[0].outOfBalance, null);
  t.notEqual(back.seen, p.seen);

  // Only what was seen is accepted.
  t.deepEqual(refusal(await doIt('again', { seen: p.seen })), [
    409,
    'FOUND_MORE',
  ]);
  raise(two.name, '77');
  t.deepEqual(refusal(await doIt('again', { seen: back.seen })), [
    409,
    'FOUND_MORE',
  ]);
  const more = await page();
  t.deepEqual(
    told(more),
    [
      [two.name, 'changed', 'ledger'],
      [one.name, 'backAgain', 'ledger'],
    ],
    'it is on the page now, without another check'
  );
  t.deepEqual(more.months, ['2026-01', '2026-02']);
  t.equal((await doIt('again', {})).status, 400, 'seen is asked');
});

test('361: closing a period while something is open', async (t) => {
  const early = await close('2025-12-31');
  t.equal(early.status, 200, 'not of a period before it');
  const no = await close('2026-01-31');
  t.deepEqual(refusal(no), [409, 'BOOKS_CHANGED']);
  t.deepEqual(no.json.details.months, ['2026-01'], 'by then');
  t.deepEqual(refusal(await close('2026-01-31', { booksSeen: 'x' })), [
    409,
    'BOOKS_CHANGED',
  ]);
  const { seen, documents } = await page();
  const { closed: _, outOfBalance, approval, batch, ...kept } = documents[1];
  t.deepEqual(
    [kept.name, kept.date, kept.first, kept.what],
    [one.name, '2026-01-15', '2026-01-15', ['backAgain']]
  );
  t.deepEqual([outOfBalance, approval, batch], [null, one.approvalId, null]);
  const delegate = { approverId: 'Sample Delegate', approverKind: 'delegate' };
  for (const more of [{}, { booksSeen: seen }]) {
    const said = await close('2026-01-31', { ...delegate, ...more });
    t.deepEqual(refusal(said), [409, 'OWNER_CLOSES'], 'not a Delegate');
  }
  t.equal(
    (await close('2025-12-31', delegate)).status,
    200,
    'a period without it: as before'
  );
  const closed = await close('2026-01-31', { booksSeen: seen });
  t.equal(closed.status, 200, 'the owner decides');
  t.deepEqual(
    closed.json.periodLock.lastChange.changedOutside,
    {
      count: 1,
      unnamed: false,
      documents: [{ ...kept }],
      months: ['2026-01'],
      other: [],
    },
    'and it is kept with the closing: only what concerns these days'
  );
  t.deepEqual(
    (await page()).documents.map((d: Any) => d.closed),
    [false, true]
  );
  const open = await close('', {
    lockDate: null,
    reopen: true,
    reason: 'open it again for the test',
  });
  t.equal(open.status, 200, 'reopening asks nothing');
});

test('361: open over a restart, and compared soon after it', async (t) => {
  const before = await page();
  await start(file);
  const p = await page();
  t.deepEqual(told(p), told(before), 'said before any check');
  let now = p;
  for (let i = 0; i < 100 && !(now.checkedAt > before.checkedAt); i++) {
    await new Promise((done) => setTimeout(done, 50));
    now = await page();
  }
  t.ok(now.checkedAt > before.checkedAt, 'compared at the start, by itself');
  t.equal(now.seen, before.seen, 'and the same');
  t.equal(
    outside((db) =>
      db
        .prepare(
          `select count(*) from ${LEDGER_LINK} where kind = 'checked' and reason like '%documents%'`
        )
        .pluck()
        .get()
    ),
    3,
    'a list is written when it is another, not at each check'
  );
  await lookForDueChecks();
  t.equal((await page()).checkedAt, now.checkedAt, 'then a day later');
});

test('361: started again, turned off, and on', async (t) => {
  const { seen } = await page();
  const again = (await doIt('again', { seen })).json.booksCheck;
  t.deepEqual(
    [again.state, again.count, again.checkedAt, again.months],
    ['on', 0, null, []]
  );
  t.deepEqual(
    again.acts.map((a: Any) => [a.what, a.documents]),
    [
      ['again', 2],
      ['on', 0],
    ],
    'what was accepted stays in its history'
  );
  t.deepEqual(
    again.acts[0].named.map((d: Any) => [d.name, d.date, d.what.join()]),
    [
      [two.name, '2026-02-15', 'changed'],
      [one.name, '2026-01-15', 'backAgain'],
    ],
    'by name'
  );
  t.equal((await check()).count, 0, 'the rows count as they are');

  raise(three.name, '55');
  const { seen: before } = await page();
  t.deepEqual(
    refusal(await close('2026-02-28', { booksSeen: before })),
    [409, 'BOOKS_CHANGED'],
    'closing compares once more'
  );
  raise(two.name, '66');
  const off = (await doIt('off')).json.booksCheck;
  t.deepEqual(
    [off.state, off.since, off.count, off.acts[0].what],
    ['off', null, 2, 'off'],
    'compared once more: what was changed until then stays open'
  );
  raise(two.name, '78');
  const p = await check();
  t.match(
    (await asAgent()).say,
    /^The owner turned the record off on .* 2 doc/
  );
  t.deepEqual([p.count, p.checkedAt, p.lastClean], [2, null, null]);
  await post('2026-03-01');
  for (const more of [{}, { seen: 'x' }, { seen: before }]) {
    const said = await doIt('on', more);
    t.deepEqual(refusal(said), [409, 'FOUND_MORE'], 'not accepted unseen');
  }
  t.equal((await page()).state, 'off');
  const on = (await doIt('on', { seen: p.seen })).json.booksCheck;
  t.deepEqual(
    [on.state, on.count, on.acts[0].what, on.acts[0].documents],
    ['on', 0, 'again', 2]
  );
  t.equal((await check()).count, 0);
});

test('361: a kept result that another program wrote over', async (t) => {
  const { name } = await post('2026-06-20');
  const was = debitOf(name);
  raise(name, '77.00000000000');
  await check();
  await stop();
  const copy = path.join(newDir(), 'pacioli.books.db');
  fs.copyFileSync(file, copy);
  const whole = JSON.parse(
    outside(
      (db) =>
        db
          .prepare(
            `select reason from ${LEDGER_LINK} where kind = 'checked' and reason like '%documents%' order by rowid desc`
          )
          .pluck()
          .get() as string
    )
  ) as Any;
  const [one] = whole.documents as Any[];
  const texts = [
    ...[null, '', '{}', 'null', '5', '[]', '"x"', 'no json', 'same'],
    ...[
      { documents: 5 },
      { ...whole, documents: [], count: 0 },
      { ...whole, documents: [null] },
      { ...whole, documents: [{ ...one, what: 'changed' }] },
      { ...whole, documents: [{ ...one, name: {} }] },
      { ...whole, documents: [{ ...one, first: null }] },
      { ...whole, months: 'x' },
      { ...whole, other: {} },
      { ...whole, count: '1' },
    ].map((v) => JSON.stringify(v)),
  ];
  const writeOver = async (kind: string, text: string | null) => {
    await stop();
    outside((db) =>
      db
        .prepare(`update ${LEDGER_LINK} set reason = ? where kind = ?`)
        .run(text, kind)
    );
    await start(file);
  };
  for (const text of texts) {
    await stop();
    fs.copyFileSync(copy, file);
    await writeOver('checked', text);
    t.deepEqual(inFile(await page()), ['recordChanged'], `at once: ${text}`);
    const off = await doIt('off');
    t.deepEqual([off.status, off.json.booksCheck?.state], [200, 'off'], 'off');
    const on = await doIt('on', { seen: (await page()).seen });
    t.deepEqual([on.status, on.json.booksCheck?.state], [200, 'on'], 'on');

    await stop();
    fs.copyFileSync(copy, file);
    await writeOver('checked', text);
    const p = await check();
    t.deepEqual([p.failedAt, inFile(p)], [null, ['recordChanged']], 'checked');
    t.ok(p.documents.some((d: Any) => d.name === name));
    t.deepEqual(refusal(await close('2026-06-30')), [409, 'BOOKS_CHANGED']);
    const again = await doIt('again', { seen: p.seen });
    t.deepEqual([again.status, again.json.booksCheck?.other], [200, []]);
  }

  // Only the last one: what the one before found is still said.
  await stop();
  fs.copyFileSync(copy, file);
  await start(file);
  await check();
  await stop();
  outside((db) =>
    db.exec(
      `update ${LEDGER_LINK} set reason = null where name = (select max(name) from ${LEDGER_LINK} where kind = 'checked')`
    )
  );
  await start(file);
  const p = await page();
  t.deepEqual(inFile(p), ['recordChanged']);
  t.deepEqual(told(p), [[name, 'changed', 'ledger']]);
  t.notEqual(p.lastClean, p.checkedAt, 'an emptied one is not a clean one');

  // And what an act keeps as open.
  for (const text of [null, '{"open":{}}', '{"open":5,"by":{}}', '7', 'x']) {
    await stop();
    fs.copyFileSync(copy, file);
    await start(file);
    await doIt('off');
    await writeOver('off', text);
    const p = await page();
    const { state, seen } = p;
    t.deepEqual([state, inFile(p)], ['off', ['recordChanged']], `off: ${text}`);
    t.equal((await doIt('on', { seen })).status, 200);
  }
  await stop();
  fs.copyFileSync(copy, file);
  await start(file);
  raise(name, was);
  await doIt('again', { seen: (await check()).seen });
  t.deepEqual((await check()).other, []);
});

test('361: found while another program reads the file, and kept later', async (t) => {
  for (const cleanBefore of [true, false]) {
    await start();
    const { name } = await post('2026-06-20');
    await doIt('on');
    if (cleanBefore) t.deepEqual((await check()).count, 0);
    const was = debitOf(name);
    raise(name, '78.00000000000');
    const reader = new Sqlite(file, { readonly: true });
    reader.exec('begin');
    reader.prepare(`select count(*) from ${ROW}`).get();
    const all: Any[] = [await check()];
    reader.exec('commit');
    reader.close();
    all.push(await check(), await check());
    await stop();
    await start(file);
    all.push(await page());
    for (const p of all)
      t.deepEqual(
        [told(p), p.other],
        [[[name, 'changed', 'ledger']], []],
        `clean before: ${String(cleanBefore)}`
      );
    raise(name, was);
  }
});

test('361: the record itself taken out, or turned off by another program', async (t) => {
  const { seen: clean } = await page();
  await stop();
  const copy = path.join(newDir(), 'pacioli.books.db');
  fs.copyFileSync(file, copy);
  await start(file);
  await page();
  outside((db) => db.exec(`drop table ${LEDGER_LINK}`));
  t.deepEqual((await page()).other, ['recordGone'], 'also while it runs');
  t.match((await status()).booksChanged.say, /^Something was changed/);
  t.notEqual((await page()).seen, clean);
  await stop();
  fs.copyFileSync(copy, file);
  outside((db) => db.exec(`delete from ${LEDGER_LINK}`));
  await start(file);
  let p = await page();
  t.deepEqual([p.state, p.other], ['on', ['recordGone']], 'known at once');
  p = await check();
  t.deepEqual(p.other, ['recordGone']);
  const again = (await doIt('again', { seen: p.seen })).json.booksCheck;
  t.deepEqual([again.state, again.other], ['on', []]);
  t.deepEqual((await check()).other, []);

  await start(copy);
  await lookForDueChecks();
  t.deepEqual((await page()).other, []);
  const mark = (value: string) =>
    outside((db) => {
      const at = "from SingleValue where fieldname = 'ledgerRecord'";
      const had = db.prepare(`select value ${at}`).pluck().get() as string;
      db.prepare(
        "update SingleValue set value = ? where fieldname = 'ledgerRecord'"
      ).run(value);
      return had;
    });
  const had = mark('1:x');
  t.deepEqual((await check()).other, ['notByOwner']);
  mark(had);
  t.deepEqual(
    (await check()).other,
    ['notByOwner'],
    'put back, and open until the owner explains it'
  );
  outside((db) =>
    db.exec(
      `create trigger zz after insert on ${ROW} begin update ${ROW} set debit = 1 where 0; end`
    )
  );
  t.deepEqual((await check()).other.sort(), ['notByOwner', 'triggers']);
});

test('361: a row that another program moved to another day', async (t) => {
  await start();
  const january = await post('2026-01-10');
  const march = await post('2026-03-15', '500');
  const april = await post('2026-04-15');
  const may = await post('2026-05-15');
  await doIt('on');
  const clean = await check();
  const move = (name: string, to: string | null, more = '') =>
    outside((db) =>
      db
        .prepare(`update ${ROW} set date = ? where referenceName = ? ${more}`)
        .run(to, name)
    );
  const days = (p: Any) =>
    p.documents.map((d: Any) => [d.name, d.date, d.now, d.first]);

  const was = outside((db) =>
    db
      .prepare(`select date from ${ROW} where referenceName = ? limit 1`)
      .pluck()
      .get(march.name)
  ) as string;
  move(march.name, '2026-01-20');
  let p = await check();
  t.deepEqual(days(p), [
    [march.name, '2026-03-15', '2026-01-20', '2026-01-20'],
  ]);
  t.deepEqual([p.months, p.undated], [['2026-01', '2026-03'], false]);
  t.equal(p.documents[0].without, clean.checkedAt, 'the check before it');
  t.deepEqual(
    refusal(await close('2026-01-31')),
    [409, 'BOOKS_CHANGED'],
    'January is the month whose figures changed'
  );
  t.equal((await close('2026-01-19')).status, 200, 'not the days before it');
  const closed = await close('2026-01-31', { booksSeen: p.seen });
  const { changedOutside } = closed.json.periodLock.lastChange;
  t.deepEqual(
    [changedOutside.count, days(changedOutside)],
    [1, days(p)],
    'kept with both dates'
  );
  t.equal((await page()).documents[0].closed, true);

  // To a later month; the month that it left lost it.
  move(april.name, '2026-06-02', 'and cast(debit as real) > 0');
  p = await check();
  t.deepEqual(days(p)[0], [
    april.name,
    '2026-04-15',
    '2026-06-02',
    '2026-04-15',
  ]);
  t.deepEqual(p.months, ['2026-01', '2026-03', '2026-04', '2026-06']);
  // Moved once more: the first day it was found on isn't explained yet.
  move(march.name, '2026-02-20');
  p = await check();
  t.deepEqual(days(p)[1], [
    march.name,
    '2026-03-15',
    '2026-02-20',
    '2026-01-20',
  ]);
  t.ok(p.months.includes('2026-01') && p.months.includes('2026-02'));
  move(march.name, was);
  p = await check();
  t.deepEqual(p.documents[1].what, ['backAgain']);
  t.notOk('now' in p.documents[1], 'and has no other day now');
  t.equal(p.documents[1].first, '2026-01-20');

  // Without a usable day it counts in every sum up to a day.
  const reopened = await close('', {
    lockDate: null,
    reopen: true,
    reason: 'open it again for the test',
  });
  t.equal(reopened.status, 200);
  t.equal((await close('2025-11-30')).status, 200, 'before all of them');
  for (const no of ['', null, '2026-02-31', 'soon']) {
    move(may.name, no, 'and cast(debit as real) > 0');
    p = await check();
    t.deepEqual(days(p)[0], [may.name, '2026-05-15', '', ''], String(no));
    t.equal(p.undated, true);
    t.equal((await status()).booksChanged.undated, true, 'and the agent');
    t.equal(p.documents[0].closed, true, 'every closed day too');
    const said = await close('2025-12-31');
    t.deepEqual(refusal(said), [409, 'BOOKS_CHANGED'], String(no));
    t.match(said.json.error, /^1 document was changed .*Pacioli\. The/);
  }
  t.equal(january.name === p.documents[0].name, false);
});

test('361: rows that name no document are no document', async (t) => {
  await start();
  await post('2026-01-15');
  await doIt('on');
  const add = (name: string, date: string) =>
    outside((db) =>
      db
        .prepare(
          `insert into ${ROW} (name, date, account, debit, credit, createdBy, modifiedBy, created, modified) select ?, ?, account, '1', '0', createdBy, modifiedBy, created, modified from ${ROW} limit 1`
        )
        .run(name, date)
    );
  add('u-1', '2026-05-02');
  add('u-2', '2026-02-02');
  add('u-3', '2026-03-02');
  let p = await check();
  t.deepEqual([p.count, p.unnamed], [1, true]);
  t.deepEqual(
    [p.documents[0].name, p.documents[0].date, p.documents[0].now],
    [null, '2026-02-02', undefined],
    'the earliest of them'
  );
  t.deepEqual(p.months, ['2026-02', '2026-03', '2026-05'], 'of every row');
  t.match((await asAgent()).say, /^1 finding: a row was changed outside/);
  const two = await post('2026-03-10');
  raise(two.name, '12');
  p = await check();
  t.deepEqual([p.count, p.unnamed], [2, true]);
  const said = await close('2026-02-28');
  t.match(
    said.json.error,
    /^1 finding: a row was changed in the company file outside Pacioli \(2026-02\)\./
  );
  t.match(
    (await status()).booksChanged.say,
    /^2 findings: rows were changed in the company file/
  );

  // A row more for a document of another day: Pacioli's day is its date.
  outside((db) =>
    db
      .prepare(
        `insert into ${ROW} (name, date, account, debit, credit, referenceType, referenceName, createdBy, modifiedBy, created, modified) select 'u-4', '2026-01-05', account, '1', '0', referenceType, referenceName, createdBy, modifiedBy, created, modified from ${ROW} where referenceName = ? limit 1`
      )
      .run(two.name)
  );
  const its = (await check()).documents.find((d: Any) => d.name === two.name);
  t.deepEqual(
    [its.date, its.now, its.first],
    ['2026-03-10', '2026-01-05', '2026-01-05']
  );
});

test('361: nothing is accepted or closed over that changed since it was seen', async (t) => {
  await start();
  const doc = await post('2026-01-10');
  await doIt('on');
  const trigger = (name: string, body: string) => {
    outside((db) =>
      db.exec(
        `drop trigger if exists ${name}; create trigger ${name} after insert on ${ROW} begin ${body}; end`
      )
    );
  };
  const add = (name: string) =>
    outside((db) =>
      db
        .prepare(
          `insert into ${ROW} (name, date, account, debit, credit, referenceType, referenceName, createdBy, modifiedBy, created, modified) select ?, date, account, '900', '0', 'JournalEntry', 'OUT-1', createdBy, modifiedBy, created, modified from ${ROW} limit 1`
        )
        .run(name)
    );
  const none = `update ${ROW} set debit = 1 where 0`;
  const cases: [string, () => void, () => void][] = [
    [
      'another amount',
      () => raise(doc.name, '99'),
      () => raise(doc.name, '5000'),
    ],
    [
      'another row of it',
      () => raise(doc.name, '98'),
      () =>
        outside((db) =>
          db
            .prepare(
              `update ${ROW} set account = 'Other' where referenceName = ? and cast(credit as real) > 0`
            )
            .run(doc.name)
        ),
    ],
    ['one more row', () => add('o-1'), () => add('o-2')],
    ['one more trigger', () => trigger('t1', none), () => trigger('t2', none)],
    [
      'the same trigger does more',
      () => trigger('t3', none),
      () => trigger('t3', `${none}; ${none}`),
    ],
  ];
  for (const [what, first, second] of cases) {
    first();
    const { seen } = await check();
    second();
    t.deepEqual(
      refusal(await close('2026-01-31', { booksSeen: seen })),
      [409, 'BOOKS_CHANGED'],
      `${what}: closing`
    );
    t.deepEqual(
      refusal(await doIt('again', { seen })),
      [409, 'FOUND_MORE'],
      `${what}: accepting`
    );
    const now = (await page()).seen;
    t.notEqual(now, seen);
    t.equal((await check()).seen, now, 'and the same while nothing changes');
    t.equal((await doIt('again', { seen: now })).status, 200);
  }
});

test('361: many documents, and one account renamed', async (t) => {
  await start();
  for (let i = 1; i <= 6; i++) await post(`2026-01-${10 + i}`);
  await doIt('on');
  outside((db) =>
    db
      .prepare(
        `update ${ROW} set account = 'Renamed' where cast(debit as real) > 0`
      )
      .run()
  );
  let p = await check();
  t.deepEqual([p.count, p.account], [6, 'Renamed']);
  outside((db) =>
    db.prepare(`delete from ${ROW} where date like '2026-01-11%'`).run()
  );
  p = await check();
  t.deepEqual([p.count, p.account], [6, undefined], 'not only an account');
  t.deepEqual(p.documents[5].what, ['missing']);
  t.equal(p.documents[5].outOfBalance, null, 'it has no rows');
});

test('361: more documents than the page or the record keeps', async (t) => {
  await start();
  await post('2026-01-15');
  await doIt('on');
  const columns = `date, account, party, debit, credit, referenceType, referenceName, reverted, createdBy, modifiedBy, created, modified`;
  const added = (from: number, to: number) =>
    outside((db) => {
      const add = db.prepare(
        `insert into ${ROW} (name, ${columns}) select ?, ${columns.replace(
          'referenceName',
          '?'
        )} from ${ROW} limit 1`
      );
      db.transaction(() => {
        for (let i = from; i <= to; i++) add.run(`x-${i}`, `ADDED-${i}`);
      })();
    });
  const gone = () =>
    outside((db) => db.exec(`delete from ${ROW} where name like 'x-%'`));
  const count = async () => {
    const p = await check();
    return [p.count, p.documents.length];
  };
  added(1, 60);
  t.deepEqual(await count(), [60, 50], 'the first 50 are listed');
  gone();
  t.deepEqual(await count(), [60, 50], 'put back: all of them stay open');
  added(61, 65);
  t.deepEqual(await count(), [65, 50], 'beside new ones');
  added(100, 1139);
  t.deepEqual(await count(), [1105, 50]);
  gone();
  t.deepEqual(await count(), [1105, 50], 'never fewer than were found');
  // One without a day, beyond those that are kept: it concerns every period.
  t.equal((await close('2025-11-30')).status, 200, 'before all of them');
  added(2000, 2000);
  outside((db) => db.exec(`update ${ROW} set date = '' where name = 'x-2000'`));
  t.deepEqual(await count(), [1105, 50]);
  t.deepEqual(
    refusal(await close('2025-12-31')),
    [409, 'BOOKS_CHANGED'],
    'before all that are kept'
  );
  const { seen } = await page();
  const closed = await close('2026-01-31', { booksSeen: seen });
  const { changedOutside } = closed.json.periodLock.lastChange;
  t.deepEqual(
    [changedOutside.count, changedOutside.atLeast],
    [1000, true],
    'those that are kept by name, and that there are more'
  );
  t.equal(changedOutside.documents.length, 50);
});

test('361: the check reads only in the company’s queue', async (t) => {
  const company = companyById('main')!;
  const fyo = companyFyo()!;
  const db = fyo.db as Any;
  const outsideIt: string[] = [];
  const names = [
    ...['ledgerSteps', 'ledgerHistory', 'quickCheck', 'tablesOfFile'],
    ...['ledgerChecked', 'getAllRaw', 'getSingleValues'],
  ];
  const mine = (what: string) => {
    if (!hasWriteQueue('main')) outsideIt.push(what);
  };
  for (const name of names) {
    const real = db[name].bind(db);
    db[name] = async (...args: Any[]) => {
      mine(name);
      const out = await real(...args);
      if (name !== 'ledgerSteps') return out;
      return (function* () {
        for (;;) {
          mine('a step');
          const step = out.next();
          if (step.done) return step.value;
          yield step.value;
        }
      })();
    };
  }
  const before = await page();
  // An act that goes on: nothing is read while it does.
  const act = await longAct();
  const run = runInCompany(company, () => runBooksCheck(fyo));
  let ended = false;
  void run.then(() => (ended = true));
  await new Promise((done) => setTimeout(done, 150));
  t.notOk(ended, 'it waits for the act');
  act.ends();
  await Promise.all([act.over, run]);
  // Begun by an act that isn't over yet: its places come after that act.
  let begun: Promise<void> | null = null;
  await runInCompany(company, () =>
    serialized(async () => {
      begun = runBooksCheck(fyo);
      await new Promise((done) => setTimeout(done, 60));
    })
  );
  await begun;
  t.equal((await page()).failedAt, null, 'it isn’t within the act');
  for (const name of names) delete db[name];
  t.deepEqual(outsideIt, []);
  const after = await page();
  t.ok(after.checkedAt > before.checkedAt && !after.failedAt, 'and ends');
});

test('361: a stop ends the check, and doesn’t wait for its last row', async (t) => {
  const company = companyById('main')!;
  const fyo = companyFyo()!;
  const db = fyo.db as Any;
  const { checkedAt } = await page();
  let steps = 0;
  db.ledgerSteps = () =>
    Promise.resolve(
      (function* () {
        for (;;) {
          steps++;
          yield false;
        }
      })()
    );
  const run = runInCompany(company, () => runBooksCheck(fyo));
  for (; steps < 5; ) await new Promise((done) => setTimeout(done, 5));
  const from = Date.now();
  await stop();
  t.ok(Date.now() - from < 3000, `stopped in ${Date.now() - from} ms`);
  await run;
  const ended = steps;
  await new Promise((done) => setTimeout(done, 60));
  t.equal(steps, ended, 'nothing goes on');
  await start(file);
  const p = await page();
  t.deepEqual([p.checkedAt, p.failedAt], [checkedAt, null], 'nor is it said');
});

test('361: a check that ends after the owner decided', async (t) => {
  await start();
  const { name } = await post('2026-01-15');
  await doIt('on');
  raise(name, '99');
  const { seen } = await check();
  const company = companyById('main')!;
  const { db } = companyFyo()! as Any;
  const steps = db.ledgerSteps.bind(db);
  let decided = false;
  let reached: () => void = () => undefined;
  const compared = new Promise<void>((done) => (reached = done));
  db.ledgerSteps = async (wait: boolean) => {
    const all = await steps(wait);
    if (!wait) return all;
    return (function* () {
      const found: unknown = yield* all;
      reached();
      while (!decided) yield true;
      return found;
    })();
  };
  t.equal((await doIt('run')).status, 200, 'it isn’t part of its request');
  const [first, second] = await runInCompany(company, () => {
    const fyo = companyFyo()!;
    return Promise.resolve(
      [runBooksCheck(fyo), runBooksCheck(fyo)].map((p) => ({ p }))
    );
  });
  t.equal(first.p, second.p, 'one at a time');
  await compared;
  t.equal((await page()).running, true);
  t.equal((await doIt('again', { seen })).status, 200);
  decided = true;
  await first.p;
  delete db.ledgerSteps;
  const p = await page();
  t.deepEqual([p.count, p.running], [0, false], 'what it found is accepted');
  t.equal((await check()).count, 0);
});

test('361: a check that doesn’t end is said', async (t) => {
  const before = await check();
  const { db } = companyFyo()! as Any;
  const steps = db.ledgerSteps;
  db.ledgerSteps = () => Promise.reject(new Error('synthetic: disk I/O error'));
  const p = await check();
  t.ok(p.failedAt > before.checkedAt, 'not as if nothing was found');
  t.equal(p.checkedAt, before.checkedAt);
  t.ok((await asAgent()).say.length, 'said to the agent too');
  db.ledgerSteps = steps;
  t.equal((await check()).failedAt, null, 'the next one ended');
});

test('361: beside postings', async (t) => {
  await start();
  await doIt('on');
  const checks: Promise<void>[] = [];
  const company = companyById('main')!;
  for (let i = 0; i < 6; i++) {
    checks.push(
      runInCompany(company, () => runBooksCheck(companyFyo()!)) as Promise<void>
    );
    await post('2026-04-01');
  }
  await Promise.all(checks);
  const p = await check();
  t.deepEqual([p.count, p.other, p.failedAt], [0, [], null]);
});

test('361: a copy that is only read, and an older Pacioli', async (t) => {
  const { minAppVersion } = companyFyo()!.singles.SystemSettings as Any;
  t.equal(
    minAppVersion,
    Version.gt(DOCUMENTS_NEED, RUNNING) ? RUNNING : DOCUMENTS_NEED,
    'no older one opens it'
  );
  await send('POST', '/api/company-copy/mark', OWNER_KEY, {
    ...act,
    name: 'Sample copy',
    documents: 'read',
  });
  for (const what of ['on', 'documents', 'off', 'again'])
    t.equal(refusal(await doIt(what, { seen: 'x' }))[1], 'READ_ONLY', what);
  const links = () =>
    outside((db) =>
      db.prepare(`select count(*) from ${LEDGER_LINK}`).pluck().get()
    );
  const had = links();
  const run = await doIt('run');
  t.deepEqual(
    [run.status, run.json.booksCheck.running],
    [200, true],
    'it can be compared, and nobody waits for it'
  );
  const p = await check();
  t.ok(p.checkedAt);
  t.equal(links(), had, 'and nothing is written into it');

  // One that another program added can get no id there, and has its name.
  const before = p.count;
  outside((db) =>
    db.exec(
      `insert into Party (name, role, created, modified, createdBy, modifiedBy) values ('Example Stranger', 'Supplier', '', '', '', '')`
    )
  );
  const then = await check();
  t.equal(then.count, before + 1);
  const [{ name, what, values }] = then.documents.filter(
    (d: Any) => d.basic === 'party'
  );
  t.deepEqual(
    [name, what, values[0].is.role],
    ['Example Stranger', ['added'], 'Supplier']
  );
  t.equal(links(), had);
});

test('361: with the owner’s passkey', async (t) => {
  await start();
  const owner = new Person(companyFyo()!);
  await runInCompany(companyById('main')!, () =>
    serialized(() => owner.first())
  );
  const asked = await doIt('on');
  t.equal(asked.status, 202, JSON.stringify(asked.json).slice(0, 300));
  t.equal((await page()).state, 'never', 'it waits for the device');
});

test('361: turned on in a company that was just made', async (t) => {
  // Without the tests' own record: it would have begun the reports already,
  // and hid that the owner's act couldn't.
  const hooks = globalThis as Record<symbol, unknown>;
  const hook = Symbol.for('pacioli.test.ledgerRecord');
  const own = hooks[hook];
  hooks[hook] = undefined;
  let core: DatabaseCore;
  const { connect } = DatabaseCore.prototype;
  DatabaseCore.prototype.connect = async function (this: DatabaseCore) {
    await connect.call(this);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    core = this;
  };
  try {
    await start();
    const { name } = await post('2026-01-15');
    t.equal(core!.ledgerRecord, null);
    // SQLite's temporary storage was used, as by any large list.
    core!.connection!.exec('create temp table used (a)');
    const on = await doIt('on');
    t.equal(on.status, 200, JSON.stringify(on.json).slice(0, 200));
    const stored = core!.connection!.pragma('temp_store', { simple: true });
    t.equal(stored, 2, 'its reports are kept in memory');
    await post('2026-01-16');
    t.equal((await check()).count, 0);
    raise(name, '88');
    t.equal((await check()).count, 1);
    // And again once it was off, on the same connection.
    t.equal((await doIt('off')).status, 200);
    const { seen } = await page();
    t.equal((await doIt('on', { seen })).status, 200);
    t.equal((await check()).count, 0);
  } finally {
    await stop();
    DatabaseCore.prototype.connect = connect;
    hooks[hook] = own;
  }
});

/** Turned on as v0.4.67 to v0.4.69 did: without the documents. */
async function onAsBefore() {
  const { start: startRecord } = LedgerRecord;
  LedgerRecord.start = (db, where, reason) =>
    startRecord.call(LedgerRecord, db, where, reason, false);
  try {
    await doIt('on');
  } finally {
    LedgerRecord.start = startRecord;
  }
}

test('361: documents aren’t added to a record that is gone or cut short', async (t) => {
  const { name } = (await start(), await post('2026-01-15'));
  await onAsBefore();
  t.equal((await page()).documentsSince, null);
  outside((db) => db.exec(`delete from ${LEDGER_LINK}`));
  t.deepEqual(refusal(await doIt('documents')), [409, 'FOUND_MORE']);
  const p = await page();
  t.deepEqual([p.documentsSince, p.other], [null, ['recordGone']], name);
  await stop();
});

test('361: a record from before v0.4.70, and the documents added', async (t) => {
  await start();
  const { name } = await post('2026-01-15');
  await onAsBefore();
  const own = companyFyo()!.singles.SystemSettings as Any;
  const needs = (v: string) => (Version.gt(v, RUNNING) ? RUNNING : v);
  t.equal(own.minAppVersion, needs(LEDGER_NEED), 'v0.4.67 opens it');
  const change = (sql: string, of: string) =>
    outside((db) => db.prepare(sql).run(of));
  const entry = `update JournalEntry set userRemark = 'x' where name = ?`;
  change(entry, name);
  const cash = await leaf('Asset');
  const account = `update Account set accountNumber = '7' where name = ?`;
  change(account, cash);
  let p = await check();
  t.deepEqual([p.state, p.documentsSince, p.count], ['on', null, 0]);
  const said = await asAgent();
  t.match(said.say, /Whether an invoice, .* was changed isn't known/);
  t.match(said.notProven[0], /ledger and stock rows only/);
  t.notOk('space' in said || 'needs' in said);

  const half = Math.ceil(fs.statSync(file).size / 2);
  for (const [free, space] of [
    [half * 3, undefined],
    [half * 3 - 1, { more: half, free: half * 3 - 1 }],
  ] as const) {
    registryHooks.freeBytes = () => free;
    t.deepEqual((await page()).space, space, 'says when there is little room');
  }
  registryHooks.freeBytes = undefined;

  // What is open stays open, and no row of it is accepted.
  change(
    `update ${ROW} set debit = '7' where referenceName = ? and cast(debit as real) > 0`,
    name
  );
  p = await check();
  t.deepEqual([p.count, p.documents[0].rows], [1, ['ledger']]);
  const added = await doIt('documents');
  t.equal(added.status, 200, JSON.stringify(added.json).slice(0, 300));
  p = added.json.booksCheck;
  t.deepEqual(
    [p.count, p.acts.map((a: Any) => [a.what, a.documents])],
    [
      1,
      [
        ['documents', 0],
        ['on', 0],
      ],
    ]
  );
  t.ok(p.documentsSince > p.since);
  t.equal(own.minAppVersion, needs(DOCUMENTS_NEED), 'nor does an older one');
  p = await check();
  t.deepEqual([p.count, p.documents[0].rows], [1, ['ledger']]);
  t.equal((await doIt('again', { seen: p.seen })).status, 200);
  p = await check();
  t.deepEqual([p.count, p.documentsSince], [0, p.since], 'and all of it anew');
  t.match(
    (await asAgent()).say,
    /, and no document, account, .* or setting\. This is/
  );

  change(entry.replace("'x'", "'y'"), name);
  change(
    `update JournalEntryAccount set debit = '8' where parent = ? and cast(debit as real) > 0`,
    name
  );
  p = await check();
  t.deepEqual(
    [p.count, p.documents[0].name, p.documents[0].date],
    [1, name, '2026-01-15']
  );
  t.deepEqual([...p.documents[0].rows].sort(), ['document', 'lines']);
  t.equal(p.undated, false, 'a line has the day of its document');
  change(account.replace("'7'", "'8'"), cash);
  p = await check();
  t.deepEqual(
    [p.count, p.basics, p.documents[0].name, p.documents[0].values],
    [
      2,
      1,
      cash,
      [
        {
          ...{ table: 'Account', what: 'changed' },
          ...{ was: { accountNumber: '7' }, is: { accountNumber: '8' } },
        },
      ],
    ],
    'and an account, as it was when it came in'
  );
  change(account, cash);
  p = await check();
  t.deepEqual(p.documents[0].what, ['backAgain'], 'open until accepted');
  await start(file);
  t.equal((await check()).count, 2, 'also after a restart');
  await stop();
});

test('361: accounts, tax rates, parties and settings', async (t) => {
  await start();
  const entry = await post('2026-01-15');
  const cash = await leaf('Asset');
  const MARK = 'MARK-0100000001';
  await inTurn(async () => {
    const fyo = companyFyo()!;
    await fyo.doc
      .getNewDoc('Party', { name: 'Example Supplier', role: 'Supplier' })
      .sync();
    await fyo.db.update('Party', { name: 'Example Supplier', taxId: MARK });
  });
  await doIt('on');
  t.equal((await check()).count, 0);

  const said: string[] = [];
  const log = console.error;
  console.error = (...a: unknown[]) => said.push(a.map(String).join(' '));
  outside((db) => {
    db.prepare(
      `update Account set accountType = 'Bank', accountNumber = '9' where name = ?`
    ).run(cash);
    db.exec(`update Party set taxId = '${MARK}2', phone = '123'`);
    db.exec(
      `update SingleValue set value = '2026-02-01' where fieldname = 'fiscalYearStart'`
    );
    db.exec(
      `update SingleValue set value = '99' where fieldname = 'openCount'`
    );
  });
  raise(entry.name, '11');
  const p = await check();
  t.deepEqual(
    p.documents.map((d: Any) => [d.basic, d.schemaName, d.name, d.columns]),
    [
      [
        'account',
        'Account',
        cash,
        ['Account.accountNumber', 'Account.accountType'],
      ],
      ['party', 'Party', 'Example Supplier', ['Party.phone', 'Party.taxId']],
      [
        'setting',
        'AccountingSettings',
        'fiscalYearStart',
        ['SingleValue.value'],
      ],
      [undefined, 'JournalEntry', entry.name, undefined],
    ],
    'before the documents, by name'
  );
  t.deepEqual([p.count, p.basics, p.undated], [4, 3, true]);
  const party = p.documents[1];
  t.deepEqual(party.values, [
    {
      table: 'Party',
      what: 'changed',
      was: {},
      is: { taxId: `${MARK}2`, phone: '123' },
      notKept: ['taxId'],
    },
  ]);
  t.notOk('customerOnly' in party, 'a supplier: ask before you pay');
  t.deepEqual(
    [party.first, party.approval, party.outOfBalance, party.closed],
    ['', null, null, false],
    'of no day, so every period is concerned'
  );
  t.notOk(JSON.stringify(p).includes('"at":['), 'how it is kept isn’t told');

  // What they hold is on the owner's page and nowhere else.
  const agent = await asAgent();
  t.match(
    agent.say,
    /^1 document was changed, and 3 of the entries that figures are read by \(accounts, tax rates, .*\) were changed outside Pacioli\./
  );
  t.deepEqual(
    agent.documents.map((d: Any) => [d.basic, 'values' in d]).slice(0, 2),
    [
      ['account', false],
      ['party', false],
    ]
  );
  const { booksChanged } = await status();
  t.deepEqual([booksChanged.documents, booksChanged.basics], [1, 3]);
  t.equal(booksChanged.undated, true);
  const closed = await close('2026-01-31', { booksSeen: p.seen });
  t.equal(closed.status, 200, JSON.stringify(closed.json).slice(0, 300));
  const { changedOutside } = closed.json.periodLock.lastChange;
  t.deepEqual(
    [changedOutside.count, changedOutside.basics],
    [4, 3],
    'a closing says them too'
  );
  t.deepEqual(
    changedOutside.documents.map((d: Any) => d.name).sort(),
    [cash, entry.name, 'fiscalYearStart', null],
    'with neither the name nor an id of who a customer is'
  );
  const refused = await close('2026-01-31', { booksSeen: 'x' });
  const everywhere = JSON.stringify([
    ...[agent, booksChanged, closed.json, refused.json, said],
    await inTurn(() => companyFyo()!.db.getAllRaw('ApproverAction', {})),
    outside((db) =>
      db
        .prepare(
          `select "rows", reason from ${LEDGER_LINK} where kind = 'checked'`
        )
        .all()
    ),
  ]);
  console.error = log;
  t.ok(
    JSON.stringify(agent).includes('Example Supplier'),
    'named to the agent'
  );
  for (const [what, kept] of [
    [
      'the record',
      outside((db) => db.prepare(`select * from ${LEDGER_LINK}`).all()),
    ],
    ['a closing', closed.json.periodLock.lastChange],
    [
      'the approver log',
      await inTurn(() => companyFyo()!.db.getAllRaw('ApproverAction', {})),
    ],
  ] as const)
    t.notOk(
      /Example Supplier|MARK-/.test(JSON.stringify(kept)),
      `${what} stays for good, and names nobody`
    );
  t.notOk(everywhere.includes('MARK-'), 'and its tax number isn’t');

  // Set back in the file: open until the owner explains it.
  outside((db) => db.exec(`update Party set taxId = '${MARK}', phone = null`));
  const back = (await check()).documents.find((d: Any) => d.basic === 'party');
  t.deepEqual(
    [back.what, back.columns, back.values],
    [['backAgain'], undefined, undefined]
  );
  // Gone, and one more.
  outside((db) => {
    db.exec(`delete from Party`);
    db.exec(
      `insert into Tax (name, created, modified, createdBy, modifiedBy) values ('VAT X', '', '', '', '')`
    );
  });
  const then = await check();
  const of = (basic: string) =>
    then.documents.find((d: Any) => d.basic === basic);
  t.deepEqual(
    [
      of('party').what,
      of('party').name,
      of('party').values[0].was.role,
      of('party').values[0].is,
      of('party').values[0].notKept,
    ],
    [['missing'], 'Example Supplier', 'Supplier', null, ['taxId']],
    'named until the owner accepts it'
  );
  t.deepEqual([of('tax').what, of('tax').values[0].was], [['added'], null]);

  const accepted = await doIt('again', { seen: then.seen });
  t.equal(accepted.status, 200, JSON.stringify(accepted.json).slice(0, 300));
  t.equal(accepted.json.booksCheck.count, 0);
  t.equal((await check()).count, 0, 'they count as they are now');
  const [act1] = accepted.json.booksCheck.acts;
  t.equal(act1.documents, then.count);
  t.deepEqual(
    act1.named.filter((d: Any) => d.basic === 'party').map((d: Any) => d.name),
    [null],
    'and not after it'
  );

  // One that another program added has its name too, and stays the same one.
  outside((db) =>
    db.exec(
      `insert into Party (name, role, created, modified, createdBy, modifiedBy) values ('Example Stranger', 'Supplier', '', '', '', '')`
    )
  );
  const added = await check();
  t.deepEqual(
    added.documents.map((d: Any) => [d.what, d.name]),
    [[['added'], 'Example Stranger']]
  );
  t.equal(
    outside((db) =>
      db
        .prepare(`select 1 from ${ROW_KEY} where "row" = 'Example Stranger'`)
        .pluck()
        .get()
    ),
    1,
    'by an id that is kept, also after a restart'
  );
  t.equal((await check()).seen, added.seen);
  await doIt('again', { seen: added.seen });

  // Nobody pays somebody who is only a customer.
  await inTurn(() =>
    companyFyo()!
      .doc.getNewDoc('Party', { name: 'Example Buyer', role: 'Customer' })
      .sync()
  );
  outside((db) =>
    db.exec(`update Party set phone = '5' where name = 'Example Buyer'`)
  );
  const [buyer] = (await check()).documents;
  t.deepEqual([buyer.name, buyer.customerOnly], ['Example Buyer', true]);
  outside((db) =>
    db.exec(`update Party set role = 'Supplier' where name = 'Example Buyer'`)
  );
  t.notOk('customerOnly' in (await check()).documents[0]);

  // Pacioli itself renames one while that is open: nothing of it is empty.
  await doIt('again', { seen: (await check()).seen });
  const made = await inTurn(async () => {
    const fyo = companyFyo()!;
    const beside = await fyo.doc.getDoc('Account', cash);
    const parentAccount = beside.parentAccount as string;
    const doc = fyo.doc.getNewDoc('Account', {
      ...{ name: 'Example Unused', parentAccount, rootType: 'Asset' },
    });
    await doc.sync();
    return doc.name!;
  });
  outside((db) =>
    db
      .prepare(`update Account set accountType = 'Bank' where name = ?`)
      .run(made)
  );
  await check();
  const renamed = await write('rename_account', {
    ...{ account: made, newName: 'Example Renamed' },
  });
  t.ok(renamed, 'renamed');
  const since = (await check()).documents.filter(
    (d: Any) => d.basic === 'account'
  );
  t.deepEqual(
    since.map((d: Any) => [d.name, d.what, d.values[0].is, d.values[0].gone]),
    [[made, ['changed'], null, true]]
  );
  // A table that is gone by the time it is its turn is no damage.
  t.equal(
    await inTurn(() => companyFyo()!.db.quickCheck('LedgerNoSuchTable')),
    null
  );

  // In a what-if copy there is no record, and so nothing to find.
  const folder = newDir();
  const copy = await buildCopyFile({
    ...{ booksPath: file, folder, now: new Date() },
    marker: Object.fromEntries(
      `copyId companyId name path asOf createdAt lastUsedAt createdBy reason
      callKey`
        .split(/\s+/)
        .map((k) => [k, k])
    ) as Any,
  });
  const inCopy = new Sqlite(copy.file, { readonly: true });
  t.deepEqual(
    inCopy
      .prepare(
        `select name from sqlite_master where name like 'Ledger%Key' or name = '${LEDGER_LINK}' union all select fieldname from SingleValue where fieldname = 'ledgerRecord'`
      )
      .all(),
    []
  );
  inCopy.close();
});

test('361: no value of any column leaves the owner’s page', async (t) => {
  await start();
  await post('2026-01-15');
  const viewer = await send('POST', '/api/approvals/credentials', OWNER_KEY, {
    ...{ ...act, approverKind: 'human' },
    ...{ kind: 'viewer', fullName: 'Vy Viewer' },
  });
  // A row of each table, and then another program writes in every text of it.
  const tables = BOOK_TABLES.filter((n) => n !== 'SingleValue');
  const texts = (db: Sqlite.Database, table: string) =>
    (db.pragma(`table_info("${table}")`) as { name: string; type: string }[])
      .filter(
        (c) =>
          /char|text/i.test(c.type) &&
          !/^(name|parent.*|created.*|modified.*)$/.test(c.name)
      )
      .map((c) => c.name);
  const there = outside((db) => {
    const made: string[] = [];
    for (const table of tables) {
      const all = db.pragma(`table_info("${table}")`) as Any[];
      if (!all.length) continue;
      const own = texts(db, table);
      if (!own.length) continue;
      const put = all.filter(
        (c) =>
          c.notnull ||
          /^(name|parent|parentSchemaName)$/.test(c.name) ||
          own.includes(c.name)
      );
      db.prepare(
        `insert into "${table}" (${put.map((c) => `"${c.name}"`)})
           values (${put.map(() => '?')})`
      ).run(
        put.map((c) =>
          c.name === 'name'
            ? `row of ${table}`
            : /^parent(SchemaName)?$/.test(c.name)
            ? `what ${table} is in`
            : /int|float|bool/i.test(c.type)
            ? 0
            : own.includes(c.name)
            ? 'as it was'
            : ''
        )
      );
      made.push(table);
    }
    return made;
  });
  t.ok(there.length > 50, `${there.length} tables`);
  await doIt('on');
  t.equal((await check()).count, 0);

  const said: string[] = [];
  const kept = { error: console.error, warn: console.warn, log: console.log };
  for (const k of ['error', 'warn', 'log'] as const)
    console[k] = (...a: unknown[]) => {
      said.push(a.map(String).join(' '));
      // The test's own lines too.
      if (k === 'log') kept.log(...a);
    };
  let seenByOwner = '';
  let others = '';
  try {
    outside((db) => {
      for (const table of there)
        db.prepare(
          `update "${table}" set ${texts(db, table)
            .map((c) => `"${c}" = 'MARK-${c}'`)
            .join()} where name = ?`
        ).run(`row of ${table}`);
      db.exec(
        `update SingleValue set value = 'MARK-setting' where fieldname = 'companyName'`
      );
    });
    const p = await check();
    t.equal(p.basics, there.length + 1, 'each table, and the company’s name');
    seenByOwner = JSON.stringify(p);
    others = JSON.stringify([
      (await asAgent()) ?? null,
      (await status()).booksChanged,
      (await send('GET', '/api/view/books-check', viewer.json.token)).json,
      (await close('2026-01-31', { booksSeen: 'x' })).json,
      (await doIt('again', { seen: 'x' })).json,
      (await doIt('off')).json.booksCheck?.acts,
      await inTurn(() => companyFyo()!.db.getAllRaw('ApproverAction', {})),
      outside((db) =>
        db.prepare(`select reason from ${LEDGER_LINK}`).pluck().all()
      ),
      said,
    ]);
  } finally {
    Object.assign(console, kept);
  }
  t.ok(seenByOwner.includes('MARK-'), 'the owner is told');
  t.ok(others.includes('row of Account'), 'the others by name');
  t.deepEqual(
    [...new Set(others.match(/.{0,60}MARK-\w*/g) ?? [])],
    [],
    'and no value'
  );
});

test('361: changelog, and the end', async (t: Test) => {
  const told = {
    // And the first one that refuses a file which needs a later one.
    'docs/changes-outside.md': [LEDGER_NEED, DOCUMENTS_NEED, '0.4.55'],
    'ui/gallery/entries/BooksCheckPanel.ts': [DOCUMENTS_NEED],
  };
  for (const [f, versions] of Object.entries(told))
    t.deepEqual(
      [...new Set(fs.readFileSync(f, 'utf8').match(/\b0\.\d+\.\d+\b/g))],
      versions,
      `${f}: the version that the owner is told`
    );
  const log = fs.readFileSync('CHANGELOG.md', 'utf8');
  for (const [v, brings] of [
    [LEDGER_NEED, /record of (the )?ledger/i],
    [
      DOCUMENTS_NEED,
      /Pacioli changed a document, an account, .* setting in the/,
    ],
  ] as const)
    if (log.includes(`\n## v${v} `))
      t.match(
        log.split(`\n## v${v} `)[1].split('\n## ')[0],
        brings,
        'the release that brings it is the one asked for'
      );
    else t.ok(Version.gt(v, '0.4.68'), 'not released yet');
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
