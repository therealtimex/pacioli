/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 303: an act gives others a moment now and then, so the server can now
 * be stopped in the middle of one. Its file is then as before the act or as
 * after it, and what lies beside the file fits it. Two acts have steps of
 * their own: a batch posts one document after the other, each whole, and goes
 * on when it is asked again; a passkey is made in several answers. Synthetic.
 */
import { inOneTurn } from 'agent-tools/invoke';
import { giveMoments } from 'agent-tools/moments';
import { runInCompany } from 'agent-tools/companyContext';
import { serialized } from 'agent-tools/writeQueue';
import BetterSqlite3 from 'better-sqlite3';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { mainCompany } from '../companies';

type Any = any;
const OWNER = 'owner-token-for-a-stop-0123456789012345';
const AGENT = 'agent-token-for-a-stop-0123456789012345';
const KEYS = { PACIOLI_APPROVER_TOKEN: OWNER, PACIOLI_AGENT_TOOL_TOKEN: AGENT };
const root = path.resolve(__dirname, '..', '..');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-stop-'));
const saved = { ...process.env };
const by = { approverId: 'owner', approverKind: 'human', reason: 'a test' };
const FILE = 'pacioli.books.db';

const caller = (url: string) => async (at: string, key: string, body: Any) => {
  const res = await fetch(`${url}${at}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${at} ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as Any;
};
type Call = ReturnType<typeof caller>;

const start = (dir: string) =>
  startServer({
    port: 0,
    dbPath: path.join(dir, FILE),
    newCompany: { companyName: 'Quán Dừng', country: 'Vietnam' },
  });

/** Every row of the file, by table; and whether the file is sound. */
function rowsOf(dir: string): { tables: Map<string, string[]>; sound: string } {
  const db = new BetterSqlite3(path.join(dir, FILE), { readonly: true });
  const tables = new Map<string, string[]>();
  for (const { name } of db
    .prepare(`select name from sqlite_master where type = 'table'`)
    .all() as { name: string }[])
    tables.set(
      name,
      (db.prepare(`select * from "${name}"`).raw().all() as unknown[]).map(
        (r) => JSON.stringify(r)
      )
    );
  const sound = JSON.stringify(db.pragma('integrity_check'));
  db.close();
  return { tables, sound };
}
/** What is made anew each time: times, keys, signatures, random names. */
const alike = (row: string) =>
  row
    .replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?Z?/g, 'TIME')
    .replace(/-again\b/g, '')
    .replace(/[A-Za-z0-9+/_=-]{20,}/g, 'KEY')
    .replace(/\b[a-z0-9]{6}-[a-z0-9]{8}\b/g, 'NAME')
    .replace(/\b([A-Z]{2,4})-[0-9a-f]{8,}\b/g, '$1');
const text = (tables: Map<string, string[]>, by = (row: string) => row) =>
  JSON.stringify([...tables].map(([k, rows]) => [k, rows.map(by).sort()]));
/** The first row of each table that isn't alike, for the message. */
const unlike = (a: Map<string, string[]>, b: Map<string, string[]>) =>
  [...a]
    .flatMap(([k, rows]) => {
      const its = (b.get(k) ?? []).map(alike);
      const row = rows.map(alike).find((x) => !its.includes(x));
      return row ? [`${k} ${row.slice(0, 200)}`] : [];
    })
    .join('; ');
/** What lies beside the file, but for what every start writes. */
const beside = (dir: string) =>
  fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith(FILE) && /\.(json|token)$/.test(f))
    .sort()
    .map((f) => `${f} ${alike(fs.readFileSync(path.join(dir, f), 'utf8'))}`)
    .join('\n');

/** The act, on a server that has `ready`'s answer. */
interface Act {
  name: string;
  ready: (call: Call) => Promise<Any>;
  run: (call: Call, from: Any) => Promise<unknown>;
  /** What may be there in between; null: nothing. */
  between?: (dir: string, other: string[]) => string | null;
  /** Asked again after a stop in between, it ends as if never stopped. */
  goesOn?: boolean;
}
async function batchOf(call: Call, n: number): Promise<string> {
  const main = mainCompany();
  const fyo: Any = main.fyo();
  const names = await runInCompany(main, () =>
    serialized(async () => {
      const account = async (accountNumber: string) =>
        (
          await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { accountNumber, isGroup: false },
          })
        )[0].name;
      const [cost, bank] = [await account('6422'), await account('1121')];
      const zero = fyo.pesa(0);
      const made: string[] = [];
      for (let i = 1; i <= n; i++) {
        const amount = fyo.pesa(100_000 * i);
        const doc = fyo.doc.getNewDoc('JournalEntry', {
          entryType: 'Journal Entry',
          date: new Date(Date.UTC(2026, 4, 1 + (i % 28))),
          accounts: [
            { account: cost, debit: amount, credit: zero },
            { account: bank, debit: zero, credit: amount },
          ],
        });
        await doc.sync();
        made.push(doc.name);
      }
      return made;
    })
  );
  const { result } = await call(
    '/api/agent-tools/request_batch_approval',
    AGENT,
    {
      agentId: 'agent',
      reason: 'issue 303',
      idempotencyKey: `issue-303-${n}`,
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    }
  );
  return result.batch.id as string;
}
const approve = (call: Call, id: string) =>
  call(`/api/approvals/${id}/decide`, OWNER, { decision: 'approve', ...by });
const post = (call: Call, batchId: string, more = '') =>
  call('/api/agent-tools/submit_batch', AGENT, {
    agentId: 'agent',
    reason: 'issue 303',
    idempotencyKey: `post-${batchId}${more}`,
    batchId,
  });
const cashier = async (call: Call) =>
  (await call('/api/till/cashiers', OWNER, { fullName: 'Mai', ...by })).cashier
    .id as string;
const ACTS: Act[] = [
  { name: 'approving', ready: (call) => batchOf(call, 3), run: approve },
  {
    name: 'posting',
    ready: async (call) => {
      const id = await batchOf(call, 3);
      await approve(call, id);
      return id;
    },
    run: post,
    goesOn: true,
    between: (dir) => {
      const db = new BetterSqlite3(path.join(dir, FILE), { readonly: true });
      const each = db
        .prepare(
          `select submitted, (select count(*) from AccountingLedgerEntry
             where referenceName = j.name) as n from JournalEntry j order by name`
        )
        .all() as { submitted: number; n: number }[];
      db.close();
      const said = each.map((e) => `${e.submitted}:${e.n}`).join(' ');
      return /^(1:2 ?)*(0:0 ?)*$/.test(said) ? null : said;
    },
  },
  {
    name: 'a cashier’s revoke',
    ready: cashier,
    run: (call, id) => call(`/api/till/cashiers/${id}/revoke`, OWNER, by),
  },
  {
    name: 'turning passkeys on',
    ready: () => Promise.resolve(null),
    run: () => {
      const main = mainCompany();
      return runInCompany(main, () =>
        inOneTurn(() => new Person(main.fyo()!).first())
      );
    },
    // One that was begun: nobody can go on with it after a start.
    between: (_, other) =>
      other.join() === 'PasskeyChallenge' ? null : other.join(', '),
  },
];

/** Quiet: what an act says once its file is closed under it. */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const { error, log } = console;
  /* eslint-disable no-console */
  console.error = console.log = () => undefined;
  try {
    return await run();
  } finally {
    Object.assign(console, { error, log });
  }
  /* eslint-enable no-console */
}

// The harness looks at the books when a file is closed: here in mid-act.
const CHECK = Symbol.for('pacioli.test.serverCompany');
const symbols = globalThis as Any;
const check = symbols[CHECK];

for (const act of ACTS)
  test(`303: stopped in the middle of ${act.name}`, async (t) => {
    Object.assign(process.env, KEYS);
    symbols[CHECK] = undefined;
    const dir = fs.mkdtempSync(path.join(base, 'from-'));
    let running: RunningServer = await start(dir);
    const from = await act.ready(caller(running.url));
    await running.close();
    // Once more, so what a start itself writes is in it.
    running = await start(dir);
    await running.close();
    /** After a start without the act; and whether these are to the letter so,
     * but for what each start writes anew. */
    let asIdle: Map<string, string[]> | null = null;
    const same = (table: string, rows: string[]) => {
      const its = asIdle?.get(table) ?? rows;
      return table === 'SingleValue'
        ? text(new Map([['', rows]]), alike) ===
            text(new Map([['', its]]), alike)
        : JSON.stringify(rows) === JSON.stringify(its);
    };
    /** The act on a copy, stopped in this moment (none: at its end). */
    const stoppedIn = async (at: number, isIdle = false) => {
      const copy = fs.mkdtempSync(path.join(base, 'copy-'));
      fs.cpSync(dir, copy, { recursive: true });
      const server = await start(copy);
      let n = 0;
      let isDone = isIdle;
      giveMoments(0, async () => {
        if (n++ === at) await server.close(0);
      });
      try {
        if (!isIdle) await act.run(caller(server.url), from);
        isDone = true;
      } catch {
        // Its connection is cut, or its file closed.
      }
      // An act that nobody waits for any more goes on to its end.
      if (!isDone) await new Promise((done) => setTimeout(done, 100));
      giveMoments(30, null as Any);
      await server.close();
      const left = fs
        .readdirSync(copy)
        .filter((f) => /-(journal|wal|shm)$/.test(f));
      const { tables, sound } = rowsOf(copy);
      const other = [...tables]
        .filter(([k, rows]) => !same(k, rows))
        .map(([k]) => k);
      const between = act.between?.(copy, other) ?? null;
      const after = await start(copy);
      let end: Map<string, string[]> | null = null;
      if (act.goesOn && !isIdle) {
        // With a new key: with the same one this process takes it for running.
        await post(caller(after.url), from, '-again');
        end = rowsOf(copy).tables;
      }
      await after.close();
      const again = { file: rowsOf(copy).tables, beside: beside(copy) };
      fs.rmSync(copy, { recursive: true, force: true });
      return { n, tables, sound, left, other, between, again, end };
    };
    const { whole, writes, count, ends, wrong } = await quietly(async () => {
      const idle = await stoppedIn(Infinity, true);
      asIdle = idle.tables;
      const whole = await stoppedIn(Infinity);
      const writes = whole.other.length > 0;
      const count = process.env.ALL303 ? whole.n : 8;
      const ends = { before: 0, between: 0, after: 0 };
      const wrong: string[] = [];
      // The call's own row says how often it was asked.
      const books = (tables: Map<string, string[]>) =>
        text(
          new Map([...tables].filter(([k]) => k !== 'AgentToolCall')),
          alike
        );
      for (let i = 0; i < count; i++) {
        const at =
          count === whole.n ? i : Math.round((i * (whole.n - 1)) / (count - 1));
        const got = await stoppedIn(at);
        const say = (what: string) => wrong.push(`${at}: ${what}`);
        const isAfter = text(got.tables, alike) === text(whole.tables, alike);
        if (!got.other.length) ends.before++;
        else if (isAfter) ends.after++;
        else if (!act.between || got.between)
          say(
            `in between: ${got.between ?? got.other.join(', ')}: ` +
              unlike(got.tables, whole.tables)
          );
        else ends.between++;
        if (!/"ok"/.test(got.sound)) say(got.sound);
        if (got.left.length) say(got.left.join(', '));
        if (got.end && books(got.end) !== books(whole.end!))
          say(`it doesn’t end the same: ${unlike(got.end, whole.end!)}`);
        // Started again, what lies beside it is as before or after the act.
        const besides = isAfter || act.goesOn ? whole.again : idle.again;
        if (got.again.beside !== besides.beside) say('what lies beside it');
        const started = isAfter
          ? whole.again.file
          : new Map(
              [...idle.again.file].map(([k, rows]) => [
                k,
                got.other.includes(k) ? got.tables.get(k)! : rows,
              ])
            );
        if (!act.goesOn && text(got.again.file, alike) !== text(started, alike))
          say(
            `another file after the start: ${unlike(got.again.file, started)}`
          );
      }
      return { whole, writes, count, ends, wrong };
    });
    t.ok(writes, 'it writes');
    t.deepEqual(wrong, [], `${whole.n} moments, stopped in ${count}`);
    t.ok(ends.before > 0, JSON.stringify(ends));
    symbols[CHECK] = check;
  });

/** A server in a process of its own, as it is installed. */
async function installed(dir: string) {
  const child = spawn(process.execPath, ['server/start.js'], {
    cwd: root,
    env: {
      ...process.env,
      ...KEYS,
      PACIOLI_DB: path.join(dir, FILE),
      PACIOLI_PORT: '0',
    },
  });
  let out = '';
  const url = await new Promise<string>((resolve, reject) => {
    const read = (d: Buffer) => {
      out += d.toString();
      const at = /listening on (http:\S+)/.exec(out);
      if (at) resolve(at[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => reject(new Error(out.slice(-500))));
  });
  const stop = async () => {
    const from = Date.now();
    const code = new Promise((done) => child.on('exit', done));
    child.kill('SIGTERM');
    return { code: await code, ms: Date.now() - from };
  };
  return { call: caller(url), stop };
}

/** What a stop leaves an act to end in (server/app.ts, STOP_WAIT_MS). */
const STOP_WAIT = 3000;
/** When the host kills a process that it stopped (plugin/README.md). */
const HOST_KILLS = 5000;
/**
 * What a stop may take on top, in ms: 0.2 s on GitHub's machines. Together
 * it is well under the 12 s that the cut act would still go on for.
 */
const STOP_REST = 4500;
/**
 * How long one document takes this computer, in ms: the faster of two batches
 * of 100, in a company of their own. In a server that was just started, and in
 * a larger batch, each takes longer.
 */
async function msEach(act: 'approve' | 'post'): Promise<number> {
  const dir = fs.mkdtempSync(path.join(base, 'speed-'));
  const running = await start(dir);
  const call = caller(running.url);
  let each = Infinity;
  for (const n of [100, 101]) {
    const id = await batchOf(call, n);
    if (act === 'post') await approve(call, id);
    const from = performance.now();
    await (act === 'post' ? post : approve)(call, id);
    each = Math.min(each, (performance.now() - from) / n);
  }
  await running.close();
  return each;
}
/** So many documents take about `ms`; never fewer than `least`. */
const sizeFor = (ms: number, each: number, least: number) =>
  Math.min(6000, Math.max(least, Math.ceil(ms / each)));

test('303: SIGTERM lets a small act end and undoes a large one', async (t) => {
  Object.assign(process.env, KEYS);
  const each = await msEach('approve');
  // A second's work, and four times what the stop waits.
  const sizes = {
    few: sizeFor(1000, each, 40),
    many: sizeFor(4 * STOP_WAIT, each, 700),
  };
  t.comment(`${each.toFixed(1)} ms each: ${JSON.stringify(sizes)}`);
  const dir = fs.mkdtempSync(path.join(base, 'real-'));
  const running = await start(dir);
  const call = caller(running.url);
  const few = await batchOf(call, sizes.few);
  const many = await batchOf(call, sizes.many);
  await running.close();
  const statusOf = (id: string) =>
    rowsOf(dir)
      .tables.get('AgentApprovalBatch')!
      .find((row) => row.includes(id))!;

  // About a second's work: the signal comes in the middle of it.
  const small = await installed(dir);
  const decided = approve(small.call, few).then(
    () => 'answered',
    (e: Error) => e.message
  );
  await new Promise((done) => setTimeout(done, 200));
  t.notOk(/"approved"/.test(statusOf(few)), 'not done yet');
  const first = await small.stop();
  t.equal(first.code, 0, `stopped after ${first.ms} ms`);
  t.equal(await decided, 'answered', 'it ends, and says so');
  t.ok(/"approved"/.test(statusOf(few)), 'and is in the file');

  const large = await installed(dir);
  const before = text(rowsOf(dir).tables);
  const approving = approve(large.call, many).then(
    () => 'answered',
    () => 'cut'
  );
  await new Promise((done) => setTimeout(done, 700));
  const second = await large.stop();
  t.equal(await approving, 'cut');
  t.equal(second.code, 0);
  t.ok(second.ms < STOP_WAIT + STOP_REST, `not waited for: ${second.ms} ms`);
  // Whether that is before the host kills it: by the time the server is
  // given, not by a clock, which would measure this computer.
  const app = fs.readFileSync(path.join(root, 'server/app.ts'), 'utf8');
  t.equal(/^const STOP_WAIT_MS = (\d+);$/m.exec(app)?.[1], String(STOP_WAIT));
  t.ok(STOP_WAIT <= HOST_KILLS - 2000, 'two seconds left for the rest');
  const { tables, sound } = rowsOf(dir);
  t.equal(text(tables) === before, true, 'nothing of it is kept');
  t.match(sound, /"ok"/);
  t.deepEqual(
    fs.readdirSync(dir).filter((f) => /-(journal|wal|shm)$/.test(f)),
    []
  );
});

test('303: a posting that SIGTERM cut goes on after a start', async (t) => {
  Object.assign(process.env, KEYS);
  const each = await msEach('post');
  const size = sizeFor(4 * STOP_WAIT, each, 600);
  t.comment(`${each.toFixed(1)} ms each: ${size} documents`);
  const dir = fs.mkdtempSync(path.join(base, 'posting-'));
  const running = await start(dir);
  const call = caller(running.url);
  const batch = await batchOf(call, size);
  await approve(call, batch);
  await running.close();
  /** How many documents have so many ledger rows, by their state. */
  const posted = () => {
    const db = new BetterSqlite3(path.join(dir, FILE), { readonly: true });
    const rows = db
      .prepare(
        `select submitted || ':' || n as is_, count(*) as many from (
           select submitted, (select count(*) from AccountingLedgerEntry
             where referenceName = j.name) as n from JournalEntry j)
         group by is_ order by is_`
      )
      .all() as { is_: string; many: number }[];
    db.close();
    return new Map(rows.map((x) => [x.is_, x.many]));
  };
  const first = await installed(dir);
  const cut = post(first.call, batch).then(
    () => 'answered',
    () => 'cut'
  );
  await new Promise((done) => setTimeout(done, 500));
  const { code, ms } = await first.stop();
  t.deepEqual([await cut, code], ['cut', 0], `stopped after ${ms} ms`);
  const some = posted();
  t.deepEqual([...some.keys()], ['0:0', '1:2'], 'each whole or not at all');
  t.ok(some.get('1:2')! > 0, `${some.get('1:2')} of ${size} posted`);
  const second = await installed(dir);
  await post(second.call, batch);
  await second.stop();
  t.deepEqual([...posted()], [['1:2', size]], 'the same call posts the rest');
});

test('303: teardown', (t) => {
  symbols[CHECK] = check;
  for (const k of Object.keys(KEYS))
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  fs.rmSync(base, { recursive: true, force: true });
  t.end();
});
