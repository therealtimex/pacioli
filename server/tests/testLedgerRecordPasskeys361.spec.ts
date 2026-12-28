/**
 * Issue 361 with passkeys: each of the owner's acts on the record of the
 * ledger is tried and undone when it is asked for, and again on the device.
 * Meanwhile, afterwards and after a restart Pacioli posts as before. Adding
 * the documents to an older record didn't: until a restart nothing could be
 * posted, and the act could never be confirmed.
 *
 * A real server on files in the run's temp folder; synthetic companies only
 * (shared rule 9).
 */
import Sqlite from 'better-sqlite3';
import { LedgerRecord } from 'backend/database/ledgerRecord';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { runBooksCheck } from '../../agent-tools/booksCheck';
import { runInCompany } from '../../agent-tools/companyContext';
import { inOneTurn, serialized } from '../../agent-tools/invoke';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { knexOf } from '../../agent-tools/tests/dbFailures';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyById, companyFyo } from '../companies';
import { performer } from '../passkeyGuard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER_KEY = 'sample-approver-token-record-passkeys-361';
const AGENT_KEY = 'sample-agent-token-of-record-passkeys-361';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const ME: ApproverWho = { kind: 'owner' };

let running: RunningServer | null = null;
let file = '';
async function start(at?: string) {
  await stop();
  file =
    at ??
    path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-record-')),
      'pacioli.books.db'
    );
  const keyFile = path.join(path.dirname(file), 'approver.token');
  fs.writeFileSync(keyFile, `${OWNER_KEY}\n`);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_KEY;
  process.env.PACIOLI_APPROVER_TOKEN_FILE = keyFile;
  running = await startServer({
    port: 0,
    dbPath: file,
    newCompany: {
      companyName: 'Synthetic Record Co',
      country: 'United States',
    },
  });
}
const company = <T>(run: () => Promise<T>): Promise<T> =>
  runInCompany(companyById('main')!, run);
const inTurn = <T>(run: () => Promise<T>) => company(() => serialized(run));
async function stop() {
  const fyo = running && companyFyo();
  // One of them is changed by another program: the harness would say so too.
  if (fyo)
    for (const { rule } of await inTurn(() => booksProblems(fyo)))
      exemptBooksRule(fyo, rule, 'changed by another program on purpose');
  await running?.close();
  running = null;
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
const doIt = (what: string, more: Any = {}) =>
  send('POST', `/api/books-check/${what}`, OWNER_KEY, { ...act, ...more });
const page = async () =>
  (await send('GET', '/api/books-check', OWNER_KEY)).json.booksCheck;
async function check() {
  await company(() => runBooksCheck(companyFyo()!));
  return page();
}
let seq = 0;
async function write(name: string, input: Any) {
  const { status, json } = await send(
    'POST',
    `/api/agent-tools/${name}`,
    AGENT_KEY,
    {
      idempotencyKey: `record361-${++seq}-abcdefgh`,
      agentId: 'sample-agent',
      reason: 'synthetic',
      ...input,
    }
  );
  if (status !== 200) throw new Error(`${name}: ${String(json.error)}`);
  return json.result as Any;
}
const leaf = (rootType: string) =>
  inTurn(async () => {
    const [account] = (await companyFyo()!.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType, isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    return account.name;
  });
/** Drafted, approved and posted: 'posted', or why not. */
async function post(date: string): Promise<string> {
  try {
    const { name } = await write('create_draft_journal_entry', {
      date,
      entryType: 'Journal Entry',
      lines: [
        { account: await leaf('Expense'), debit: '10' },
        { account: await leaf('Equity'), credit: '10' },
      ],
    });
    const of = { schemaName: 'JournalEntry', name };
    const { approval } = await write('request_approval', of);
    const said = await send(
      'POST',
      `/api/approvals/${String(approval.id)}/decide`,
      OWNER_KEY,
      { ...act, approverKind: 'human', decision: 'approve' }
    );
    if (said.status !== 200) return String(said.json.error);
    await write('submit_document', of);
    return 'posted';
  } catch (error) {
    return String((error as Error).message);
  }
}

let owner: Person;
let phone: Device;
async function confirmed(
  id: string,
  /** Between the device's page and the yes. */
  meanwhile?: () => Promise<unknown>
): Promise<Any> {
  const asked = (await company(() =>
    inOneTurn(async () =>
      startChange(
        owner.here,
        { id, by: await owner.name(phone) },
        ME,
        performer(running!.router)
      )
    )
  )) as Any;
  if (!asked.options) return asked.answer;
  await meanwhile?.();
  return company(() =>
    finishChange(
      owner.here,
      asked.ceremony,
      phone.sign({
        challenge: Buffer.from(asked.options.challenge, 'base64url'),
      }),
      ME,
      performer(running!.router)
    )
  );
}
/** Turned on by v0.4.67 to v0.4.69, which knew only the ledger and stock. */
async function onAsBefore() {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const { start: now } = LedgerRecord;
  LedgerRecord.start = (db, where, reason) => now(db, where, reason, false);
  try {
    await doIt('on');
  } finally {
    LedgerRecord.start = now;
  }
}
const outside = (sql: string) => {
  const db = new Sqlite(file);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
};

type Kind = [
  what: string,
  how: string,
  before: () => Promise<unknown>,
  after: { state: string; documents: boolean },
  more?: () => Promise<object>
];
const KINDS: Kind[] = [
  [
    'documents',
    'the documents added to an older record',
    onAsBefore,
    { state: 'on', documents: true },
  ],
  [
    'on',
    'on for the first time',
    () => Promise.resolve(),
    { state: 'on', documents: true },
  ],
  ['off', 'off', () => doIt('on'), { state: 'off', documents: false }],
  [
    'on',
    'on again after it was off',
    async () => {
      await doIt('on');
      await doIt('off');
    },
    { state: 'on', documents: true },
  ],
  [
    'again',
    'begun again after a change by another program',
    async () => {
      await doIt('on');
      outside(
        "update AccountingLedgerEntry set debit = '88' where cast(debit as real) = 10"
      );
    },
    { state: 'on', documents: true },
    async () => ({ seen: (await check()).seen }),
  ],
];
/** With a passkey, and this act asked for. */
async function asks(t: Test, [what, , before, , more]: Kind): Promise<string> {
  await start();
  t.equal(await post('2026-01-15'), 'posted');
  await before();
  const fyo = companyFyo()!;
  owner = new Person(fyo);
  phone = (await inTurn(() => owner.first())).device;
  await inTurn(() =>
    fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN })
  );
  const was = await page();
  const { status, json } = await doIt(what, await more?.());
  t.equal(status, 202, `it waits: ${JSON.stringify(json).slice(0, 200)}`);
  const now = await page();
  t.deepEqual(
    [now.state, now.documentsSince],
    [was.state, was.documentsSince],
    'and nothing has changed'
  );
  return json.change as string;
}

for (const kind of KINDS)
  test(`361: with a passkey: ${kind[1]}`, async (t) => {
    const change = await asks(t, kind);
    t.equal(await post('2026-01-16'), 'posted', 'while it waits');
    const done = await confirmed(change);
    t.equal(done.status, 200, JSON.stringify(done.payload).slice(0, 300));
    const { state, documents } = kind[3];
    const is = await page();
    t.deepEqual([is.state, !!is.documentsSince], [state, documents], 'done');
    t.equal(await post('2026-01-17'), 'posted', 'after the yes');
    const { count, other } = await check();
    t.deepEqual([count, other], [0, []], 'the check finds nothing');
    await start(file);
    t.equal(await post('2026-01-18'), 'posted', 'after a restart');
    t.equal((await check()).count, 0);
  });

test('361: asked for and never confirmed', async (t) => {
  const change = await asks(t, KINDS[0]);
  await start(file);
  t.equal(await post('2026-01-16'), 'posted', 'after a restart');
  const gone = await send('POST', '/api/approvals/changes/discard', OWNER_KEY, {
    ...act,
    approverKind: 'human',
    changes: [change],
  });
  t.equal(gone.status, 200, JSON.stringify(gone.json).slice(0, 200));
  t.equal(await post('2026-01-17'), 'posted');
  t.equal((await page()).documentsSince ?? null, null, 'as it was');
  t.equal((await check()).count, 0);
});

test('361: two asked for, and the later one confirmed first', async (t) => {
  const first = await asks(t, KINDS[0]);
  const { status, json } = await doIt('off');
  t.equal(status, 202);
  t.equal(await post('2026-01-16'), 'posted', 'while both wait');
  t.equal((await confirmed(json.change)).status, 200);
  t.equal((await page()).state, 'off');
  const { payload } = await confirmed(first);
  t.equal(payload.details?.reason, 'ALREADY_OFF', 'the other has no record');
  t.equal(await post('2026-01-17'), 'posted');
});

test('361: it fails in the middle, tried or confirmed', async (t) => {
  const change = await asks(t, KINDS[0]);
  // As a full disk would: the old reports have ended, the new link can't be.
  const knex: Any = await inTurn(() => knexOf(companyFyo()!));
  const fails = () =>
    knex.raw(
      "create temp trigger zz_full before insert on main.LedgerLink when new.kind = 'documents' begin select raise(abort, 'synthetic: full'); end"
    );
  const works = () => knex.raw('drop trigger temp.zz_full');
  const asOld = async (when: string) => {
    await works();
    t.equal(await post('2026-01-16'), 'posted', `${when}: it goes on posting`);
    const { count, other, documentsSince } = await check();
    t.deepEqual([count, other, documentsSince], [0, [], null], when);
  };
  const said = (e: unknown) => String((e as Error).message);
  await fails();
  const tried = await confirmed(change).then((a) => a.status, said);
  t.notEqual(tried, 200, String(tried));
  await asOld('tried');
  const refused = await confirmed(change, fails).then((a) => a.status, said);
  t.notEqual(refused, 200, String(refused));
  await asOld('confirmed');
  t.equal((await confirmed(change)).status, 200, 'and then it can be');
  t.equal(await post('2026-01-17'), 'posted');
  t.ok((await page()).documentsSince);
  t.equal((await check()).count, 0);
});

test('teardown', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
