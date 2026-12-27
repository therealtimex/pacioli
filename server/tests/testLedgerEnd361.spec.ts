/**
 * Issue 361, second part: the end of the ledger record is noted beside the
 * company file. An older file in its place, last entries taken out and a record
 * written anew are said on every page until the owner accepts the file. A real
 * server on files in the run's temp folder; the other program is a second
 * connection, or a file that is put back.
 *
 * Synthetic companies only (shared rule 9).
 */
import Sqlite from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { runBooksCheck } from '../../agent-tools/booksCheck';
import { runInCompany } from '../../agent-tools/companyContext';
import { serialized } from '../../agent-tools/invoke';
import { acceptEnd } from '../../agent-tools/ledgerEnd';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import {
  LEDGER_LINK,
  LedgerRecord,
  linkHash,
} from 'backend/database/ledgerRecord';
import { atTheEnd, withDbTransaction } from 'models/dbTransaction';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import { companyById, companyFyo } from '../companies';
import { performer } from '../passkeyGuard';
import { END_FILES } from '../rulesMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER_KEY = 'sample-approver-token-ledger-end-361';
const AGENT_KEY = 'sample-agent-token-of-ledger-end-361';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };

let running: RunningServer | null = null;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-end-'));
const file = path.join(dir, 'pacioli.books.db');
const notes = END_FILES.map((name) => path.join(dir, name));
async function start(dbPath = file) {
  await stop();
  const keyFile = path.join(dir, 'approver.token');
  fs.writeFileSync(keyFile, `${OWNER_KEY}\n`);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_KEY;
  process.env.PACIOLI_APPROVER_TOKEN_FILE = keyFile;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Synthetic End Co',
      country: 'United States',
    },
  });
}
async function stop() {
  const fyo = running && companyFyo();
  if (fyo)
    for (const { rule } of await runInCompany(companyById('main')!, () =>
      serialized(() => booksProblems(fyo))
    ))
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
    idempotencyKey: `end361-${++call}-abcdefgh`,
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
async function check() {
  await runInCompany(companyById('main')!, () => runBooksCheck(companyFyo()!));
  return page();
}
const agent = async () =>
  (await send('POST', '/api/agent-tools/get_books_check', AGENT_KEY, {})).json;
const leaf = (rootType: string) =>
  runInCompany(companyById('main')!, () =>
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
async function decide(approval: { id: string }) {
  const said = await send(
    'POST',
    `/api/approvals/${approval.id}/decide`,
    OWNER_KEY,
    { ...act, approverKind: 'human', decision: 'approve' }
  );
  if (said.status !== 200) throw new Error(JSON.stringify(said.json));
}
async function post(date = '2026-01-15', debit = '10') {
  const { name } = (await write('create_draft_journal_entry', {
    date,
    entryType: 'Journal Entry',
    lines: [
      { account: await leaf('Expense'), debit },
      { account: await leaf('Equity'), credit: debit },
    ],
  })) as { name: string };
  const of = { schemaName: 'JournalEntry', name };
  await decide((await write('request_approval', of)).approval);
  await write('submit_document', of);
  return name;
}
function outside<T>(run: (db: Sqlite.Database) => T): T {
  const db = new Sqlite(file);
  db.pragma('foreign_keys = off');
  try {
    return run(db);
  } finally {
    db.close();
  }
}
/** The last posting and its links, as somebody who knows the record would. */
const takeOut = (name: string) =>
  outside((db) => {
    for (const [table, by] of [
      ['AccountingLedgerEntry', 'referenceName'],
      ['JournalEntryAccount', 'parent'],
      ['JournalEntry', 'name'],
    ])
      db.prepare(`delete from ${table} where ${by} = ?`).run(name);
    db.prepare(
      `delete from ${LEDGER_LINK} where name >= (select min(name) from ${LEDGER_LINK} where "rows" like ?)`
    ).run(`%"${name}"%`);
  });
const lastLink = () =>
  outside((db) =>
    db.prepare(`select max(name) from ${LEDGER_LINK}`).pluck().get()
  ) as number;
/** The company file and what is noted beside it, to be put back. */
function copy(withNotes = false) {
  const kept = [file, ...(withNotes ? notes : [])]
    .filter((f) => fs.existsSync(f))
    .map((f) => [f, fs.readFileSync(f)] as const);
  return () => kept.forEach(([f, bytes]) => fs.writeFileSync(f, bytes));
}
const kinds = (p: Any) => p.end.findings.map((f: Any) => f.kind);
const note = (i = 0) => JSON.parse(fs.readFileSync(notes[i], 'utf8')) as Any;
const refusal = ({ status, json }: { status: number; json: Any }) => [
  status,
  json.details?.reason ?? json.code,
];
/** Accepted in whichever way the state of the record has; nothing is left. */
async function accepted(t: test.Test, say: string) {
  const p = await page();
  const what = p.state === 'on' ? 'again' : 'accept';
  const out = await doIt(what, { seen: p.seen });
  t.equal(out.status, 200, `${say}: ${what} (${JSON.stringify(refusal(out))})`);
  await start();
  const after = await check();
  t.deepEqual(
    [after.end.findings, after.other, after.count],
    [[], [], 0],
    `${say}: nothing is left, also after a restart and a check`
  );
  t.notOk('booksChanged' in (await agent()), `${say}: nor for the agent`);
}

let beforeRecord: () => void;

test('361 end: no note without a record, and one from its first link', async (t) => {
  await start();
  await post();
  t.deepEqual(
    notes.map((f) => fs.existsSync(f)),
    [false, false]
  );
  t.deepEqual((await page()).end, { since: null, findings: [] });
  await stop();
  t.deepEqual(
    notes.map((f) => fs.existsSync(f)),
    [false, false]
  );
  beforeRecord = copy();
  await start();
  t.equal((await doIt('on')).status, 200);
  t.equal(note().last.link, lastLink(), 'noted with the owner’s act');
  t.equal(note(1).last.link, lastLink(), 'and safely');
  const name = await post();
  t.equal(note().last.link, lastLink(), 'after each act');
  t.ok(note(1).last.link < lastLink(), 'the other one once a minute');
  t.deepEqual(note().found, []);
  t.notOk(fs.readFileSync(notes[0], 'utf8').includes(name), 'no name');
  if (process.platform !== 'win32')
    t.deepEqual(
      notes.map((f) => fs.statSync(f).mode & 0o777),
      [0o600, 0o600]
    );
  t.deepEqual(
    fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
    [],
    'nothing half written is left'
  );
  await stop();
  t.equal(note(1).last.link, lastLink(), 'at a stop safely too');
  await start();
  const p = await check();
  t.deepEqual([p.end.findings, p.other], [[], []]);
  t.ok(p.end.since, 'since when it is known');
  t.end();
});

test('361 end: a stop between an act and its note is no finding', async (t) => {
  const acts: [string, () => Promise<unknown>][] = [
    ['a posting', () => post()],
    ['two', async () => [await post(), await post()]],
    ['a check', check],
    ['turned off', () => doIt('off')],
    ['on again', () => doIt('on')],
  ];
  for (const [what, run] of acts) {
    const kept = notes.map((f) => [f, fs.readFileSync(f)] as const);
    const out = (await run()) as { status?: number };
    t.ok(!out?.status || out.status === 200, what);
    await stop();
    for (const [f, bytes] of kept) fs.writeFileSync(f, bytes);
    await start();
    t.deepEqual((await page()).end.findings, [], `${what}: none`);
  }
  // The note never knew this one: v0.4.67 made it.
  await stop();
  for (const f of notes) fs.rmSync(f);
  await start();
  const p = await check();
  t.deepEqual(p.end.findings, [], 'a record from before there were notes');
  t.ok(p.end.since, 'the note begins');
  t.equal(note().last.link, lastLink());
  t.end();
});

test('361 end: the last posting taken out while Pacioli runs', async (t) => {
  const { checkedAt: clean } = await check();
  const gone = await post();
  const until = note().last.at;
  takeOut(gone);
  const from = outside((db) =>
    db
      .prepare(`select at from ${LEDGER_LINK} order by name desc limit 1`)
      .pluck()
      .get()
  );
  await post('2026-02-10', '20');
  const first = (await page()).end.findings;
  t.deepEqual(
    first.map(({ seen: _, ...f }: Any) => f),
    [{ kind: 'lastMissing', from, until }],
    'named with the next act, though its number is taken again'
  );
  await start();
  t.deepEqual((await page()).end.findings, first, 'the same after a restart');
  const p = await check();
  t.deepEqual(p.end.findings, first, 'and after a check');
  t.deepEqual([p.count, p.other], [0, ['lastMissing']]);
  t.ok(p.checkedAt > first[0].seen, 'its rows are in order');
  t.equal(p.lastClean, clean, 'yet that is no check without a finding');
  t.equal((await agent()).result.lastClean, clean, 'for the agent neither');

  // Every way to hear of it.
  const said = await agent();
  t.match(said.booksChanged.say, /lacks what Pacioli wrote from 20\d\d-/);
  t.match(said.result.say, /any month can be concerned.*Tell the owner/);
  const view = await send('GET', '/api/view/books-check');
  t.deepEqual(view.json.booksCheck.other, ['lastMissing']);

  // Then those posted since are taken out: another finding.
  const later = await post('2026-03-10', '30');
  takeOut(later);
  const q = await check();
  t.deepEqual(kinds(q), ['lastMissing', 'lastMissing']);
  t.deepEqual(q.end.findings[0], first[0], 'the first stays as it was');
  t.deepEqual(refusal(await doIt('again', { seen: p.seen })), [
    409,
    'FOUND_MORE',
  ]);
  await accepted(t, 'taken out');
  t.end();
});

test('361 end: taken out right before the owner’s answer', async (t) => {
  await check();
  takeOut(await post());
  // As the act does it, though nobody has looked since.
  await runInCompany(companyById('main')!, () =>
    serialized(() => acceptEnd(companyFyo()!))
  );
  t.deepEqual(kinds(await page()), ['lastMissing'], 'nobody was shown it');
  await accepted(t, 'once shown');
  t.end();
});

test('361 end: two servers with one data folder', async (t) => {
  await post();
  // The other one posted and noted it. Its note counts further than ours.
  const other = note();
  const later = { ...other, n: other.n + 5, since: '2026-01-01T00:00:00.000Z' };
  fs.writeFileSync(notes[0], JSON.stringify(later));
  await post();
  t.deepEqual(
    [note().since, note().n > later.n, note().last.link],
    [later.since, true, lastLink()],
    'the later note is the one that goes on'
  );
  // And one that is behind does no harm.
  fs.writeFileSync(notes[0], JSON.stringify(other));
  await post();
  t.equal(note().last.link, lastLink());
  await start();
  t.deepEqual(kinds(await check()), []);
  t.end();
});

test('361 end: closing a period', async (t) => {
  takeOut(await post());
  const close = (more: Any = {}) =>
    send('POST', '/api/approvals/period-lock', OWNER_KEY, {
      ...act,
      approverKind: 'human',
      lockDate: '2025-06-30',
      ...more,
    });
  const refused = await close();
  t.deepEqual(refusal(refused), [409, 'BOOKS_CHANGED'], 'any period');
  t.match(refused.json.error, /lacks what Pacioli wrote/);
  const out = await close({ booksSeen: refused.json.details.seen });
  t.equal(out.status, 200, JSON.stringify(out.json).slice(0, 300));
  await accepted(t, 'after a closing');
  t.end();
});

test('361 end: an older company file in this one’s place', async (t) => {
  const older: [string, () => Promise<unknown>][] = [
    ['one link', () => post()],
    ['two links', async () => [await post(), await post()]],
    [
      'many',
      async () => {
        for (let i = 0; i < 5; i++) await post();
        await check();
      },
    ],
  ];
  for (const [what, since] of older) {
    await stop();
    const back = copy();
    await start();
    await since();
    await stop();
    back();
    await start();
    const p = await page();
    t.deepEqual(kinds(p), ['lastMissing'], `lacks ${what}`);
    t.ok(p.end.findings[0].from < p.end.findings[0].until, 'both ends');
    t.deepEqual(kinds(await check()), ['lastMissing'], 'also after a check');
    await post('2026-04-01', '7');
    t.deepEqual(kinds(await check()), ['lastMissing'], 'and a posting');
    await accepted(t, `lacks ${what}`);
  }
  t.end();
});

test('361 end: one from before the record, or from when it was off', async (t) => {
  await stop();
  const now = copy(true);
  beforeRecord();
  await start();
  let p = await page();
  t.deepEqual(
    [p.state, kinds(p), p.other],
    ['never', ['beforeRecord'], ['beforeRecord']]
  );
  t.match((await agent()).booksChanged.say, /nothing of the record/);
  t.match((await agent()).result.say, /The record is off in this file/);
  t.deepEqual(refusal(await doIt('accept', { seen: 'x' })), [
    409,
    'FOUND_MORE',
  ]);
  t.deepEqual(refusal(await doIt('accept')), [409, 'FOUND_MORE']);
  t.equal(
    (await send('POST', '/api/books-check/accept', AGENT_KEY, act)).status,
    403,
    'not with the agent’s key'
  );
  t.equal(
    (await doIt('accept', { seen: p.seen, approverKind: 'delegate' })).status,
    400,
    'nor by a delegate'
  );
  await accepted(t, 'before the record');
  t.equal(note().last, null, 'nothing is known of this file');
  t.deepEqual(refusal(await doIt('accept', { seen: p.seen })), [409, 'CLEAN']);
  t.equal((await doIt('on')).status, 200, 'turned on again');
  t.deepEqual(kinds(await check()), []);

  // Or turned on while that is open: then it accepts it.
  await stop();
  now();
  beforeRecord();
  await start();
  t.deepEqual(refusal(await doIt('on')), [409, 'FOUND_MORE'], 'not unseen');
  t.equal((await doIt('on', { seen: (await page()).seen })).status, 200);
  await start();
  t.deepEqual(kinds(await check()), []);

  t.equal((await doIt('off')).status, 200);
  await stop();
  const off = copy();
  await start();
  t.equal((await doIt('on')).status, 200);
  await post();
  await stop();
  off();
  await start();
  p = await page();
  t.deepEqual([p.state, kinds(p)], ['off', ['lastMissing']]);
  await accepted(t, 'from when it was off');
  t.equal((await page()).state, 'off', 'accepting doesn’t turn it on');
  t.equal((await doIt('on')).status, 200);
  t.end();
});

test('361 end: adding the documents accepts no older file', async (t) => {
  t.equal((await doIt('off')).status, 200);
  // As v0.4.67 to v0.4.69 turned it on.
  const { start: startRecord } = LedgerRecord;
  LedgerRecord.start = (db, where, reason) =>
    startRecord.call(LedgerRecord, db, where, reason, false);
  try {
    t.equal((await doIt('on')).status, 200);
  } finally {
    LedgerRecord.start = startRecord;
  }
  await stop();
  const back = copy();
  await start();
  await post();
  await stop();
  back();
  await start();
  t.deepEqual(kinds(await page()), ['lastMissing']);
  const added = await doIt('documents');
  t.equal(added.status, 200, JSON.stringify(refusal(added)));
  t.ok(added.json.booksCheck.documentsSince, 'they are in it');
  t.deepEqual(kinds(added.json.booksCheck), ['lastMissing'], 'still open');
  await start();
  t.deepEqual(kinds(await check()), ['lastMissing'], 'also after a restart');
  await accepted(t, 'after the documents');
  t.end();
});

test('361 end: the newer file put back', async (t) => {
  await stop();
  const older = copy();
  await start();
  await post();
  await stop();
  const newer = copy();
  older();
  await start();
  await post('2026-05-05', '3');
  await stop();
  newer();
  await start();
  let p = await check();
  t.deepEqual(kinds(p), ['lastMissing'], 'no other finding');
  t.ok(p.end.findings[0].back, 'it says that the file is back');
  const { say } = (await agent()).booksChanged;
  t.match(say, /^On 20\d\d-.* Since 20\d\d-.* the newer one is there again/);
  t.notOk(say.includes('The company file lacks'), 'and nothing else');
  await post();
  p = await check();
  t.deepEqual(kinds(p), ['lastMissing'], 'open until the owner accepts');
  await accepted(t, 'put back');
  t.end();
});

test('361 end: a note that can’t be read, then the newer file back', async (t) => {
  await stop();
  for (const f of notes) fs.writeFileSync(f, '');
  await start();
  const seen = (await page()).end.findings[0].seen;
  t.match(
    (await agent()).booksChanged.say,
    /Pacioli can't read.*Whether something is missing isn't known/,
    'alone'
  );
  await stop();
  const older = copy();
  await start();
  await post();
  await stop();
  const newer = copy();
  older();
  await start();
  let p = await check();
  t.deepEqual(kinds(p), ['noteUnreadable', 'lastMissing'], 'as found');
  await stop();
  newer();
  await start();
  p = await check();
  t.deepEqual(kinds(p), ['lastMissing', 'noteUnreadable'], 'what it adds last');
  t.ok(p.end.findings[0].back);
  t.equal(p.foundAt, seen, 'since the first of them all the same');
  const { say } = (await agent()).booksChanged;
  t.match(
    say,
    /^On 20.*only in the older one.*again before.* Pacioli also can't read.*other entries may/
  );
  await accepted(t, 'both');
  t.end();
});

test('361 end: a record written anew, and one with a link more', async (t) => {
  const name = await post('2026-01-15', '10');
  const forge = (from: string) =>
    outside((db) => {
      let prevHash = '';
      for (const l of db
        .prepare(`select * from ${LEDGER_LINK} order by name`)
        .all() as Any[]) {
        const next = {
          ...l,
          rows: l.rows.replace(from, from.toLowerCase()),
          prevHash,
        };
        prevHash = linkHash(next);
        db.prepare(
          `update ${LEDGER_LINK} set "rows" = ?, prevHash = ?, hash = ? where name = ?`
        ).run(next.rows, next.prevHash, prevHash, l.name);
      }
    });
  forge(`"${name}"`.slice(0, 3));
  t.deepEqual(kinds(await check()), ['otherWay'], 'all of it');
  await accepted(t, 'written anew');
  // With as many entries as before, and off: no entry follows, so only the
  // check itself can see it.
  t.equal((await doIt('off')).status, 200);
  outside((db) => {
    const l = db
      .prepare(`select * from ${LEDGER_LINK} order by name desc limit 1`)
      .get() as Any;
    const next = { ...l, at: '2026-01-01T00:00:00.000Z' };
    db.prepare(`update ${LEDGER_LINK} set at = ?, hash = ? where name = ?`).run(
      next.at,
      linkHash(next),
      l.name
    );
  });
  t.ok(kinds(await check()).includes('otherWay'), 'while it is off');
  const off = await page();
  t.equal((await doIt('on', { seen: off.seen })).status, 200);
  t.deepEqual(kinds(await check()), []);

  // On purpose: whoever knows how it is made and adds to it isn't noticed.
  await post();
  outside((db) => {
    const last = db
      .prepare(`select * from ${LEDGER_LINK} order by name desc limit 1`)
      .get() as Any;
    const l = {
      ...last,
      ...{ name: last.name + 1, kind: 'written', rows: '[]', count: 0 },
      ...{ reason: null, prevHash: last.hash },
    };
    db.prepare(
      `insert into ${LEDGER_LINK} (name, kind, "rows", "count", at, appVersion, shape, reason, prevHash, hash) values (@name, @kind, @rows, @count, @at, @appVersion, @shape, @reason, @prevHash, @hash)`
    ).run({ ...l, hash: linkHash(l) });
  });
  const p = await check();
  t.deepEqual([kinds(p), p.other], [[], []], 'a right link behind the last');
  t.match(
    (await agent()).result.notProven.join(' '),
    /adds an entry to both/,
    'said with every result'
  );
  t.end();
});

test('361 end: notes that are empty, cut off or odd', async (t) => {
  const whole = () => fs.readFileSync(notes[0], 'utf8');
  const odd: [string, (text: string) => string][] = [
    ['empty', () => ''],
    ['cut off', (text) => text.slice(0, 40)],
    ['no note', () => '[]'],
    ['null', () => 'null'],
    [
      'another shape',
      () =>
        '{"n":1,"since":"x","file":"x","company":null,"last":{"link":"1"},"found":[]}',
    ],
    [
      'odd findings',
      () =>
        '{"n":1,"since":"x","file":"x","company":null,"last":null,"found":[{"kind":"no"}]}',
    ],
    [
      'of nobody',
      () => '{"n":1,"since":"x","company":null,"last":null,"found":[]}',
    ],
  ];
  for (const [what, make] of odd) {
    await stop();
    fs.writeFileSync(notes[0], make(whole()));
    await start();
    t.deepEqual(kinds(await check()), [], `${what}: the other one holds`);
    await stop();
    for (const f of notes) fs.writeFileSync(f, make(whole()));
    await start();
    t.deepEqual(kinds(await page()), ['noteUnreadable'], `${what}: both`);
    await start();
    t.deepEqual(kinds(await page()), ['noteUnreadable'], 'and stays');
    await accepted(t, what);
  }
  await stop();
  fs.rmSync(notes[0]);
  await start();
  t.deepEqual(kinds(await check()), [], 'one taken away: the other one holds');
  t.end();
});

test('361 end: the record’s table dropped, and started again', async (t) => {
  await post();
  outside((db) => db.exec(`drop table ${LEDGER_LINK}`));
  await start();
  const p = await check();
  t.deepEqual(p.other, ['recordGone'], 'said once, by the record');
  t.equal((await doIt('again', { seen: p.seen })).status, 200);
  t.deepEqual(kinds(await check()), [], 'it begins at 1, and so does the note');
  t.equal(note().last.link, lastLink());

  // The same, and stopped before the note was written.
  await post();
  await stop();
  const kept = notes.map((f) => [f, fs.readFileSync(f)] as const);
  outside((db) => db.exec(`drop table ${LEDGER_LINK}`));
  await start();
  t.equal((await doIt('again', { seen: (await check()).seen })).status, 200);
  await stop();
  for (const [f, bytes] of kept) fs.writeFileSync(f, bytes);
  await start();
  t.deepEqual(kinds(await check()), [], 'the act says what it accepted');
  t.end();
});

test('361 end: notes that can’t be written', async (t) => {
  await stop();
  const kept = copy(true);
  for (const f of notes) fs.rmSync(f);
  // Nothing can be put in place of a folder, whoever this user is.
  await start();
  for (const f of notes) {
    fs.rmSync(f, { force: true });
    fs.mkdirSync(path.join(f, 'x'), { recursive: true });
  }
  const said: string[] = [];
  const log = console.error;
  console.error = (...x: unknown[]) => void said.push(x.map(String).join(' '));
  let gone = '';
  try {
    await post();
    gone = await post();
  } finally {
    console.error = log;
  }
  t.equal(
    said.filter((x) => /could not be noted beside/.test(x)).length,
    1,
    'the posting holds, and the log says it once'
  );
  t.deepEqual(kinds(await check()), []);
  takeOut(gone);
  t.deepEqual(kinds(await check()), ['lastMissing'], 'Pacioli still knows');
  await stop();
  for (const f of notes) fs.rmSync(f, { recursive: true });
  kept();
  await start();
  t.deepEqual(
    fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
    [],
    'nothing half written is left'
  );
  t.end();
});

test('361 end: copies', async (t) => {
  await post();
  await stop();
  const older = copy();
  await start();
  const books = await post();
  const mark = await send('POST', '/api/company-copy/mark', OWNER_KEY, {
    ...act,
    approverKind: 'human',
    name: 'Synthetic copy',
    documents: 'read',
  });
  t.equal(mark.status, 200, JSON.stringify(mark.json).slice(0, 200));
  t.deepEqual(kinds(await check()), [], 'marked: its own note goes on');
  await stop();
  older();
  await start();
  t.deepEqual(kinds(await page()), ['lastMissing'], 'another file here');
  const made = await send('POST', '/api/company-copy/books', OWNER_KEY, {
    ...act,
    approverKind: 'human',
  });
  t.equal(made.status, 200, JSON.stringify(made.json).slice(0, 200));
  t.deepEqual(
    kinds(await check()),
    ['lastMissing'],
    'made the books, it lacks what it lacked before'
  );
  t.equal(
    outside((db) =>
      db
        .prepare(
          `select count(*) from ${LEDGER_LINK} where reason = 'made the books'`
        )
        .pluck()
        .get()
    ),
    1,
    'and a link says so'
  );
  await accepted(t, 'the copy that is the books now');
  t.ok(books);

  // The same where the owner says that it is still a copy.
  await stop();
  const before = copy();
  await start();
  await post();
  const marked = await send('POST', '/api/company-copy/mark', OWNER_KEY, {
    ...act,
    approverKind: 'human',
    name: 'Synthetic copy',
    documents: 'read',
  });
  t.equal(marked.status, 200);
  await stop();
  before();
  await start();
  t.deepEqual(kinds(await page()), ['lastMissing']);
  const kept = await send('POST', '/api/company-copy/keep', OWNER_KEY, {
    ...act,
    approverKind: 'human',
  });
  t.equal(kept.status, 200, JSON.stringify(kept.json).slice(0, 200));
  let p = await check();
  t.deepEqual(kinds(p), ['lastMissing'], 'open until accepted');
  t.deepEqual([p.state, p.readOnlyCopy], ['on', true]);
  t.equal((await doIt('again', { seen: p.seen })).status, 409, 'read only');
  t.equal((await doIt('accept', { seen: p.seen })).status, 200, 'but accepted');
  await start();
  p = await check();
  t.deepEqual([kinds(p), p.other, p.count], [[], [], 0]);
  const books2 = await send('POST', '/api/company-copy/books', OWNER_KEY, {
    ...act,
    approverKind: 'human',
  });
  t.equal(books2.status, 200);
  p = await check();
  t.deepEqual([kinds(p), 'readOnlyCopy' in p], [[], false]);
  t.end();
});

test('361 end: a file in between, then the newest', async (t) => {
  await stop();
  const oldest = copy();
  await start();
  await post();
  await stop();
  const between = copy();
  await start();
  await post();
  await stop();
  const newest = copy();
  oldest();
  await start();
  await post('2026-05-06', '4');
  await stop();
  between();
  await start();
  let p = await check();
  t.equal(p.end.findings.length, 2, 'each file that was put here is named');
  t.ok(
    p.end.findings.every((f: Any) => !f.back),
    'the newest isn’t back'
  );
  await stop();
  newest();
  await start();
  p = await check();
  t.deepEqual(kinds(p), ['lastMissing'], 'one says all of it');
  t.ok(p.end.findings[0].back);
  t.notOk(/may be missing|lacks/.test((await agent()).booksChanged.say));
  await accepted(t, 'the newest is back');
  t.end();
});

test('361 end: an older file worked in elsewhere', async (t) => {
  await stop();
  const older = copy();
  await start();
  for (let i = 0; i < 4; i++) await post();
  await stop();
  const kept = notes.map((f) => [f, fs.readFileSync(f)] as const);
  // Elsewhere there is no note of it.
  older();
  for (const f of notes) fs.rmSync(f);
  await start();
  await post();
  await stop();
  for (const [f, bytes] of kept) fs.writeFileSync(f, bytes);
  await start();
  const [finding, ...rest] = (await check()).end.findings;
  t.deepEqual(
    [finding.kind, finding.from, rest],
    ['otherWay', null, []],
    'no time that goes backwards'
  );
  await accepted(t, 'worked in elsewhere');
  t.end();
});

/** Nothing can be read in place of a folder, whoever this user is. */
function unreadable(f: string) {
  fs.rmSync(f, { recursive: true, force: true });
  fs.mkdirSync(path.join(f, 'x'), { recursive: true });
}
test('361 end: notes that can’t be read at all', async (t) => {
  const log = console.error;
  for (const which of [[0], [1], [0, 1]]) {
    await stop();
    const older = copy();
    await start();
    await post();
    await stop();
    older();
    for (const i of which) unreadable(notes[i]);
    const said: string[] = [];
    console.error = (...x: unknown[]) =>
      void said.push(x.map(String).join(' '));
    try {
      await start();
      const p = await check();
      t.deepEqual(
        kinds(p),
        [which.length === 1 ? 'lastMissing' : 'noteUnreadable'],
        `${which.join(' and ')}: said on the page`
      );
      t.ok(p.end.since);
      await post();
      t.equal((await check()).end.findings.length, 1, 'once');
    } finally {
      console.error = log;
    }
    t.equal(
      said.filter((x) => /can't be read/.test(x)).length,
      which.length,
      'and in the log, once for each'
    );
    await stop();
    for (const i of which) fs.rmSync(notes[i], { recursive: true });
    // Where neither could be written, it is known no more after a stop.
    await start();
    if (which.length === 1) await accepted(t, `${which[0]} read again`);
    else t.deepEqual(kinds(await check()), []);
  }
  t.end();
});

test('361 end: two company files in one folder', async (t) => {
  await check();
  const other = path.join(dir, 'other.books.db');
  const mine = note();
  await start(other);
  t.deepEqual((await page()).end, { since: null, findings: [] });
  t.equal((await doIt('on')).status, 200);
  await post();
  t.deepEqual(kinds(await check()), [], 'the other one');
  t.notEqual(note().company, mine.company);
  t.deepEqual(
    note().others.map((n: Any) => [n.file, n.company]),
    [['pacioli.books.db', mine.company]],
    'the first one’s note goes along'
  );
  for (const at of [file, other, file]) {
    await start(at);
    await post();
    t.deepEqual(kinds(await check()), [], `${path.basename(at)}: none`);
  }
  // Each one's own is still found.
  await stop();
  const back = copy();
  await start();
  await post();
  await start(other);
  await post();
  await stop();
  back();
  await start(other);
  t.deepEqual(kinds(await check()), [], 'not with the other one');
  await start();
  t.deepEqual(kinds(await check()), ['lastMissing'], 'an older first one');
  await accepted(t, 'an older first one');

  // The same company under another name is still the same.
  await stop();
  const older = path.join(dir, 'older.books.db');
  fs.copyFileSync(file, older);
  await start();
  await post();
  await start(older);
  t.deepEqual(kinds(await check()), ['lastMissing'], 'an older one beside it');
  const { seen } = await page();
  t.equal((await doIt('again', { seen })).status, 200);
  await start();
  const p = await check();
  t.equal(kinds(p).length, 1, 'and the first one isn’t the last any more');
  await accepted(t, 'the first one again');

  // Another company's file in this one's place.
  await stop();
  const own = fs.readFileSync(file);
  fs.copyFileSync(other, file);
  notes.forEach((f) => {
    const { others: _, ...n } = JSON.parse(fs.readFileSync(f, 'utf8')) as Any;
    fs.writeFileSync(f, JSON.stringify(n));
  });
  await start();
  t.equal(kinds(await check()).length, 1, 'another company’s is named');
  await stop();
  fs.writeFileSync(file, own);
  await start();
  t.ok((await check()).end.findings[0].back, 'and that this one is back');
  await accepted(t, 'this one is back');
  t.end();
});

test('361 end: what waits for a transaction', async (t) => {
  const fyo = companyFyo()!;
  const said: string[] = [];
  const tell = (name: string) =>
    atTheEnd(fyo, (saved) => void said.push(`${name} ${String(saved)}`));
  const refused = () => Promise.reject(new Error('refused'));
  await runInCompany(companyById('main')!, () =>
    serialized(async () => {
      await tell('none open');
      t.deepEqual(said.splice(0), ['none open true']);
      await withDbTransaction(fyo, async () => {
        await tell('outer');
        await withDbTransaction(fyo, () => tell('inner'));
        await withDbTransaction(fyo, async () => {
          await tell('undone');
          await refused();
        }).catch(() => undefined);
        t.deepEqual(said.splice(0), ['undone false']);
        await tell('last');
      });
      t.deepEqual(said.splice(0), ['outer true', 'inner true', 'last true']);
      await withDbTransaction(fyo, async () => {
        await withDbTransaction(fyo, () => tell('saved within'));
        await refused();
      }).catch(() => undefined);
      t.deepEqual(said.splice(0), ['saved within false']);
      await withDbTransaction(fyo, () => Promise.resolve());
      t.deepEqual(said, [], 'nothing is left for the next one');
    })
  );
  t.end();
});

test('361 end: accepted with the owner’s passkey', async (t) => {
  const inMain = <T>(run: () => Promise<T>) =>
    runInCompany(companyById('main')!, run);
  const device = new Device();
  let has = false;
  /** Signs what waits, as the owner's phone does. */
  const sign = async (change: string, by = device) => {
    const owner = new Person(companyFyo()!);
    const { here } = owner;
    const who = { kind: 'owner' } as Any;
    const perform = performer(running!.router);
    const id = {
      id: change,
      by: await inMain(() => serialized(() => owner.name(device))),
    };
    const asked = (await inMain(() =>
      startChange(here, id, who, perform)
    )) as Any;
    const challenge = Buffer.from(asked.options.challenge, 'base64url');
    const answer = by.sign({ challenge });
    return inMain(() =>
      finishChange(here, asked.ceremony, answer, who, perform)
    ) as Any;
  };
  const passkey = async () => {
    if (has) return;
    has = true;
    const fyo = companyFyo()!;
    await inMain(() => serialized(() => new Person(fyo).first(device)));
    await inMain(() =>
      serialized(() =>
        fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN })
      )
    );
  };
  /** An older file in place, with the record as `state` says. */
  const older = async (state: 'on' | 'off') => {
    if ((await page()).state !== state) {
      const out = await doIt(state === 'on' ? 'on' : 'off');
      if (out.status === 202) await sign(out.json.change);
    }
    t.equal((await page()).state, state);
    await stop();
    const back = copy();
    await start();
    if (state === 'off') {
      const on = await doIt('on');
      if (on.status === 202) await sign(on.json.change);
    }
    await post();
    await stop();
    back();
    await start();
    t.deepEqual(kinds(await check()), ['lastMissing']);
  };
  await start();
  await passkey();
  for (const [state, what] of [
    ['on', 'again'],
    ['off', 'accept'],
    ['off', 'on'],
  ] as const) {
    await older(state);
    const say = `${state}, ${what}`;
    const { seen } = await page();
    const asked = await doIt(what, { seen });
    t.equal(asked.status, 202, `${say}: waits for the passkey`);
    t.deepEqual(kinds(await check()), ['lastMissing'], 'only tried');
    t.equal(note().found.length, 1);
    try {
      await sign(asked.json.change, new Device());
      t.fail('signed by another device');
    } catch (error) {
      t.ok(error, 'another device is refused');
    }
    t.deepEqual(kinds(await check()), ['lastMissing'], 'and changes nothing');
    const out = await sign(asked.json.change);
    t.equal(out.status, 200, JSON.stringify(out).slice(0, 300));
    t.deepEqual(
      out.payload.booksCheck.end.findings,
      [],
      `${say}: the answer shows it as accepted`
    );
    t.deepEqual([note().found, note(1).found], [[], []], 'noted, safely too');
    t.deepEqual(kinds(await check()), [], 'accepted');
    await start();
    t.deepEqual(kinds(await check()), [], 'also after a restart');
  }

  // Found while the phone was asked: what was shown isn't all any more.
  await older('on');
  const asked = await doIt('again', { seen: (await page()).seen });
  takeOut(await post());
  t.equal((await check()).end.findings.length, 2);
  const late = (await sign(asked.json.change).catch((e: Any) => ({
    status: e.code,
  }))) as Any;
  t.notEqual(late.status, 200, String(late.status));
  t.equal((await check()).end.findings.length, 2, 'both stay open');
  t.end();
});

test('361 end: another company made where one was', async (t) => {
  const aside = () =>
    fs.readdirSync(dir).filter((f) => /^ledger-record.*\.before-/.test(f))
      .length;
  const before = aside();
  await stop();
  fs.rmSync(file);
  await start();
  const p = await page();
  t.deepEqual([p.state, kinds(p), p.end.since], ['never', [], null]);
  t.deepEqual(
    notes.map((f) => fs.existsSync(f)),
    [false, false]
  );
  t.equal(aside() - before, 2, 'the notes of the other one are moved aside');
  // Without a record there is nothing to know.
  notes.forEach(unreadable);
  const log = console.error;
  console.error = () => undefined;
  try {
    await post();
    t.deepEqual(kinds(await check()), [], 'not even that they can’t be read');
  } finally {
    console.error = log;
  }
  // Nor does one that can’t be read stop another company from being made.
  for (const which of [[0], [1], [0, 1]]) {
    await stop();
    fs.rmSync(file);
    const had = aside();
    for (const f of notes) fs.rmSync(f, { recursive: true, force: true });
    for (const i of which) unreadable(notes[i]);
    const said: string[] = [];
    console.error = (...words: unknown[]) => said.push(words.join(' '));
    try {
      await start();
    } finally {
      console.error = log;
    }
    const seen = await page();
    t.deepEqual([seen.state, kinds(seen)], ['never', []], `made: ${which}`);
    t.equal(aside() - had, which.length, 'each is moved aside');
    t.equal(
      said.filter((x) => /before-.*can't be read/.test(x)).length,
      which.length,
      'and named in the log'
    );
    await start();
    t.deepEqual(kinds(await check()), [], 'nor is it a finding afterwards');
  }
  t.end();
});

test('361 end: cleanup', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
