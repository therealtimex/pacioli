/**
 * Issue 284: the mark of a company's books (agent-tools/booksMark.ts), by which
 * a page can tell that its figures may be old. It moves with each change that
 * is saved and that a page can show, and with nothing else: no refused or
 * undone act, no reading, sign-in, approval or log. Asking for it leaves no
 * trace, and keeps no sign-in from lapsing. Made-up names only (rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DatabaseHandler } from 'fyo/core/dbHandler';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import { getSchemas } from 'schemas';
import { RunningServer, startServer } from 'server/app';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import {
  booksMark,
  noteBooksWrite,
  renewBooksMark,
} from '../../agent-tools/booksMark';
import { runBooksCheck } from '../../agent-tools/booksCheck';
import { MARK_OF } from '../../agent-tools/booksMarkTables';
import { TILL_VIEWS } from '../../agent-tools/viewHttp';
import { runInCompany } from '../../agent-tools/companyContext';
import { serialized } from '../../agent-tools/writeQueue';
import { lookForDueChecks } from '../booksChecks';
import { mainCompany } from '../companies';
import { wakeAll } from '../einvoice';
import { ownerPasswordMay } from '../ownerPasswordMay';
import { VIEW_PATHS } from '../routes/view';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

test('284: every table is sorted: in a figure, a document, or in none', (t) => {
  const tables = new Set(
    ['-', 'vn', 'in', 'us', 'sg', 'pl', 'gb', 'de'].flatMap((code) =>
      Object.values(getSchemas(code, []))
        .filter((s) => !s!.isAbstract)
        .map((s) => s!.name)
    )
  );
  t.ok(tables.size > 150, `${tables.size} tables`);
  t.deepEqual(
    [...tables].filter((name) => !MARK_OF[name]),
    [],
    'say in agent-tools/booksMarkTables.ts what a write to it changes'
  );
  t.deepEqual(
    Object.keys(MARK_OF).filter((name) => !tables.has(name)),
    [],
    'and no other name'
  );
  t.end();
});

/** What moved since the last time: "", "drafts" or "posted". */
function watch(fyo: Fyo) {
  let last = booksMark(fyo);
  return () => {
    const [was, now] = [last.split('.'), booksMark(fyo).split('.')];
    last = now.join('.');
    return was[0] !== now[0] ? 'posted' : was[1] !== now[1] ? 'drafts' : '';
  };
}

test('284: what is saved moves it, and only that', async (t) => {
  const before = DatabaseHandler.written;
  DatabaseHandler.written = noteBooksWrite;
  const fyo = getTestFyo();
  try {
    await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
    const moved = watch(fyo);
    t.equal(moved(), '', 'asked twice');
    const party = (name: string) =>
      fyo.doc.getNewDoc('Party', { name, role: 'Customer' }).sync();
    await party('Sample A');
    t.equal(moved(), 'posted', 'a name that reports show');

    const refuse = () =>
      withDbTransaction(fyo, async () => {
        await party('Sample B');
        throw new Error('no');
      }).catch(() => undefined);
    await refuse();
    t.equal(moved(), '', 'undone');
    await withDbTransaction(fyo, async () => {
      await refuse();
      t.equal(moved(), '', 'undone inside another');
      await party('Sample C');
      t.equal(moved(), '', 'not saved yet');
    });
    t.equal(moved(), 'posted', 'saved after a part of it was undone');
    await withDbTransaction(fyo, () =>
      withDbTransaction(fyo, () => party('Sample D'))
    );
    t.equal(moved(), 'posted', 'a step inside another');

    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, accountType: ['in', ['Cash', 'Bank']] },
    })) as { name: string }[];
    const sales = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
    })) as { name: string }[];
    const entry = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date(),
      accounts: [
        { account: accounts[0].name, debit: 10, credit: 0 },
        { account: sales[0].name, debit: 0, credit: 10 },
      ],
    });
    await entry.sync();
    t.equal(moved(), 'drafts', 'a draft is in no report');
    await entry.submit();
    t.equal(moved(), 'posted');
    await fyo.db.update('JournalEntry', {
      name: entry.name!,
      userRemark: 'Sample',
    });
    t.equal(moved(), 'posted', 'one that may be posted');
    await entry.cancel();
    t.equal(moved(), 'posted', 'taken back');

    const draft = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date(),
      accounts: [
        { account: accounts[0].name, debit: 10, credit: 0 },
        { account: sales[0].name, debit: 0, credit: 10 },
      ],
    });
    await draft.sync();
    moved();
    await fyo.db.rename('JournalEntry', draft.name!, 'SAMPLE-1');
    t.equal(moved(), 'posted', 'renamed: it may be one that is posted');
    await fyo.db.delete('JournalEntry', 'SAMPLE-1');
    t.equal(moved(), 'drafts', 'deleted: only a draft can be');

    const settings = fyo.singles.AccountingSettings!;
    await settings.setAndSync('fullname', 'Sample Owner');
    t.equal(moved(), 'posted', 'a setting of the books');
    await fyo.singles.Misc!.setAndSync('useFullWidth', true);
    t.equal(moved(), '', 'how the screen looks');

    renewBooksMark(fyo);
    t.equal(moved(), 'posted', 'another program changed rows');
    const other = getTestFyo();
    await setupInstance(':memory:', getTestSetupWizardOptions(), other);
    t.equal(moved(), '', 'another company');
    t.notEqual(booksMark(other), booksMark(fyo));
    await other.db.close();
    const mark = booksMark(fyo);
    await fyo.db.init();
    t.notEqual(booksMark(fyo), mark, 'opened once more');
  } finally {
    DatabaseHandler.written = before;
    await fyo.db.close();
  }
});

test('284: another program has the file: its rows may have changed', async (t) => {
  const before = DatabaseHandler.written;
  const told: unknown[] = [];
  DatabaseHandler.written = (_, table) => void told.push(table);
  const Busy = class {
    call() {
      return Promise.reject(
        Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' })
      );
    }
  };
  try {
    const db = new DatabaseHandler(getTestFyo(), Busy as Any);
    await db.exists('Party', 'Sample').catch(() => undefined);
    t.deepEqual(told, [null], 'said with a reading, too');
  } finally {
    DatabaseHandler.written = before;
  }
});

const KEY = 'books-mark-284-approver-key-0123456789abcdef';
const AGENT = 'books-mark-284-agent-key-0123456789abcdefgh';
const NAME = 'Sample Owner';
const PASSWORD = 'river under seven bridges';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-mark284-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = { approverId: NAME, approverKind: 'human', reason: 'synthetic' };
let running: RunningServer | null = null;
async function start() {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Mark Co', country: 'Vietnam' },
  });
}
async function call(method: string, p: string, token = KEY, body?: unknown) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as Any;
  return {
    status: res.status,
    json,
    code: String(json?.error?.code ?? json?.code ?? '').toLowerCase(),
    mark: res.headers.get('x-pacioli-books'),
  };
}
const asked = async (token = KEY) =>
  (await call('GET', '/api/books-mark', token)).json?.mark as string;
let seq = 0;
const tool = async (name: string, input: Any) => {
  const r = await call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `mark-284-${++seq}`,
    agentId: 'sample-agent',
    reason: 'synthetic',
    ...input,
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.json));
  return r.json.result ?? r.json;
};

test('284: through the server', async (t) => {
  await start();
  const first = await asked();
  t.match(first, /^[\w-]{12}\.[\w-]{12}$/);
  const view = await call('GET', '/api/view/profit-and-loss');
  t.deepEqual([view.status, view.mark], [200, first], 'figures bring theirs');
  t.notOk('mark' in view.json, 'beside the answer, not in it');
  t.equal((await call('GET', '/api/note-totals')).mark, first);
  t.equal((await call('GET', '/api/open-amounts')).mark, first);
  const no = await call('GET', '/api/view/ledger?account=None');
  t.ok(no.status >= 400 && no.mark === null, 'a refusal brings none');

  const statuses = new Set<number>();
  const tills = new Set<string | null>();
  for (const [route, p] of Object.entries(VIEW_PATHS)) {
    if (p.includes(':')) continue;
    const { status, mark } = await call('GET', p);
    statuses.add(status);
    if (TILL_VIEWS.includes(route as Any) && status === 200) tills.add(mark);
  }
  t.ok(statuses.has(200));
  t.deepEqual([...tills], [null], 'the till has none');
  t.equal(await asked(), first, 'every view was read: nothing changed');

  await tool('create_party', { name: 'Sample Customer', role: 'Customer' });
  const second = await asked();
  t.notEqual(second.split('.')[0], first.split('.')[0]);
  const { name } = await tool('create_draft_journal_entry', {
    date: '2026-03-05',
    lines: [
      { account: '6422', debit: '100' },
      { account: '4111', credit: '100' },
    ],
  });
  const third = await asked();
  t.equal(third.split('.')[0], second.split('.')[0], 'a draft: no figure');
  t.notEqual(third, second, 'but a list of drafts');
  await call('POST', '/api/agent-tools/submit_document', AGENT, {
    idempotencyKey: 'mark-284-post',
    agentId: 'sample-agent',
    reason: 'synthetic',
    schemaName: 'JournalEntry',
    name,
  });
  t.equal(await asked(), third, 'a posting that is refused');
  const { approval } = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  t.equal(await asked(), third, 'a request');
  const decided = await call(
    'POST',
    `/api/approvals/${approval.id}/decide`,
    KEY,
    {
      ...act,
      decision: 'approve',
    }
  );
  t.equal(decided.status, 200, JSON.stringify(decided.json).slice(0, 200));
  await tool('submit_document', { schemaName: 'JournalEntry', name });
  t.notEqual((await asked()).split('.')[0], third.split('.')[0], 'posted');

  const last = await asked();
  await running!.close();
  await start();
  t.notEqual(await asked(), last, 'a restart has a new one');
});

test('284: who asks, and that it leaves no trace', async (t) => {
  const sign = async (kind: string) =>
    (
      await call('POST', '/api/approvals/credentials', KEY, {
        ...act,
        kind,
        fullName: `Sample ${kind}`,
      })
    ).json;
  const viewer = await sign('viewer');
  const approver = await sign('approver');
  const till = await call('POST', '/api/till/cashiers', KEY, {
    ...act,
    fullName: 'Sample Cashier',
  });
  t.ok(till.json.token, JSON.stringify(till.json).slice(0, 200));
  const prepared = await call('POST', '/api/owner-account/prepare', KEY, {
    password: PASSWORD,
    fullName: NAME,
  });
  await call('POST', '/api/owner-account', KEY, {
    ...act,
    ticket: prepared.json.ticket,
    fullName: NAME,
  });
  const browser = (
    await call('POST', '/api/sign-in', '', { name: NAME, password: PASSWORD })
  ).json.token as string;

  const mark = await asked();
  const answers = await Promise.all(
    [KEY, approver.token, viewer.token, browser].map((k) =>
      call('GET', '/api/books-mark', k)
    )
  );
  t.deepEqual(
    answers.map((a) => a.json),
    answers.map(() => ({ success: true, mark })),
    'the same for each who reads views, and nothing else'
  );
  const refused = async (key: string) =>
    (await call('GET', '/api/books-mark', key)).status;
  t.deepEqual(
    [await refused(''), await refused(AGENT), await refused(till.json.token)],
    [401, 403, 403],
    'nobody, the agent, a cashier'
  );

  const besideFile = () =>
    fs
      .readdirSync(dir, { recursive: true } as Any)
      .map(String)
      .filter((f) => f.endsWith('sign-ins.json'))
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join();
  const reads = async () =>
    (
      await call(
        'GET',
        `/api/approvals/credentials/${viewer.credential.id}/reads`
      )
    ).json;
  const was = [besideFile(), JSON.stringify(await reads())];
  t.ok(was[0].length > 2, 'the file of the sign-ins');
  for (let i = 0; i < 50; i++) {
    await asked(viewer.token);
    await asked(browser);
  }
  t.deepEqual([besideFile(), JSON.stringify(await reads())], was);
  t.ok(ownerPasswordMay('GET', '/api/books-mark')?.quiet);
  t.notOk(ownerPasswordMay('GET', '/api/view/ledger')?.quiet);

  const realNow = Date.now;
  try {
    const hours = (n: number) => () => realNow.call(Date) + n * 3_600_000;
    Date.now = hours(23);
    t.equal((await call('GET', '/api/books-mark', browser)).status, 200);
    Date.now = hours(25);
    t.deepEqual(
      (await call('GET', '/api/books-mark', browser)).code,
      'owner_sign_in_ended',
      'a browser that only asks lapses on time'
    );
  } finally {
    Date.now = realNow;
  }
  await call(
    'POST',
    `/api/approvals/credentials/${viewer.credential.id}/revoke`,
    KEY,
    act
  );
  t.equal(await refused(viewer.token), 401, 'one that was revoked');
});

test('284: nobody does anything: the mark stays for as long as it takes', async (t) => {
  const fyo = mainCompany().fyo()!;
  const ok = async (method: string, p: string, body?: unknown, key = KEY) => {
    const r = await call(method, p, key, body);
    t.ok(
      r.status < 300,
      `${method} ${p} ${JSON.stringify(r.json.error ?? '')}`
    );
    return r.json;
  };
  // A till that is open, an approval that waits, and the record of the ledger.
  await runInCompany(mainCompany(), () =>
    serialized(async () => {
      await fyo.doc.getNewDoc('Location', { name: 'Sample Room' }).sync();
      await fyo.doc
        .getNewDoc('POSProfile', { name: 'Sample', inventory: 'Sample Room' })
        .sync();
    })
  );
  await ok('POST', '/api/till/sessions', {
    idempotencyKey: 'mark-284-session',
    till: 'Sample',
    openedBy: 'Sample Cashier',
    openingCount: [],
  });
  const { name } = await tool('create_draft_journal_entry', {
    date: '2026-03-06',
    lines: [
      { account: '6422', debit: '200' },
      { account: '4111', credit: '200' },
    ],
  });
  const { approval } = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await ok('POST', '/api/books-check/on', act);
  // The first check may have rows of its own to tell of.
  await runInCompany(mainCompany(), () => runBooksCheck(fyo));

  const mark = await asked();
  const realNow = Date.now;
  let hours = 0;
  try {
    Date.now = () => realNow.call(Date) + hours * 3_600_000;
    // Every clock of the server, over two days.
    for (; hours <= 50; hours += 10) {
      await lookForDueChecks();
      await runInCompany(mainCompany(), () => runBooksCheck(fyo));
      await wakeAll();
      await ok('GET', `/api/approvals/${approval.id}`);
      for (const view of ['/api/view/tills', '/api/view/till-sessions'])
        await ok('GET', view);
      const { token } = await ok(
        'POST',
        '/api/sign-in',
        { name: NAME, password: PASSWORD },
        ''
      );
      await ok('GET', '/api/view/profit-and-loss', undefined, token);
      t.equal(await asked(), mark, `after ${hours} hours`);
    }
  } finally {
    Date.now = realNow;
  }

  // Another program changes a row: the check finds it, and tells it once.
  const change = (debit: unknown) => {
    const file = new BetterSqlite3(dbPath);
    const row = file
      .prepare('select name, debit from AccountingLedgerEntry limit 1')
      .get() as { name: string; debit: unknown };
    file
      .prepare('update AccountingLedgerEntry set debit = ? where name = ?')
      .run(debit, row.name);
    file.close();
    return row.debit;
  };
  const debit = change('12345');
  await runInCompany(mainCompany(), () => runBooksCheck(fyo));
  const found = await asked();
  t.notEqual(found.split('.')[0], mark.split('.')[0], 'found by the check');
  await runInCompany(mainCompany(), () => runBooksCheck(fyo));
  t.equal(await asked(), found, 'the same finding again');
  change(debit);
});

test('284: a draft with lines, saved again and again: in no figure', async (t) => {
  const fyo = mainCompany().fyo()!;
  const posted = async () => (await asked()).split('.')[0];
  const { name } = await tool('create_draft_journal_entry', {
    date: '2026-03-07',
    lines: [
      { account: '6422', debit: '300' },
      { account: '4111', credit: '300' },
    ],
  });
  const [before, all] = [await posted(), await asked()];
  for (const remark of ['one', 'two'])
    await runInCompany(mainCompany(), () =>
      serialized(async () => {
        const doc = await fyo.doc.getDoc('JournalEntry', name as string);
        await doc.setAndSync('userRemark', remark);
      })
    );
  t.equal(await posted(), before);
  t.notEqual(await asked(), all, 'the list of drafts');
});

test('284: before there is a company it is refused as elsewhere', async (t) => {
  await running!.close();
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'none', 'pacioli.books.db'),
    companySetup: 'page',
    newCompany: {},
  });
  const [answer, view] = await Promise.all(
    ['/api/books-mark', '/api/view/profit-and-loss'].map((p) => call('GET', p))
  );
  t.equal(answer.status, 503);
  t.deepEqual([answer.status, answer.code], [view.status, view.code]);
});

test('284: cleanup', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
