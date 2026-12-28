/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 303: during a large batch the server answers others. What they get is
 * never what the act only tries or has half posted: in every moment that an
 * act gives, each route that doesn't wait for the queue is asked (taken from
 * the router), and the file is read and written from outside. Synthetic.
 */
import { AsyncResource } from 'async_hooks';
import { runInCompany } from 'agent-tools/companyContext';
import { lastRead } from 'agent-tools/lastRead';
import { giveMoments, withMoments } from 'agent-tools/moments';
import { serialized } from 'agent-tools/writeQueue';
import BetterSqlite3 from 'better-sqlite3';
import fs from 'fs';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies, mainCompany } from '../companies';
import { companyCard } from '../lastRead';
import { goOnAfterRefusals } from '../oneQueue';

type Any = any;
const OWNER = 'owner-token-for-beside-the-queue-0123456789';
const AGENT = 'agent-token-for-beside-the-queue-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-beside-'));
const saved = { ...process.env };
let running: RunningServer;
const by = { approverId: 'owner', approverKind: 'human', reason: 'a test' };

/** Code of nobody's request: it has no company and no place in a queue. */
const nobody = new AsyncResource('nobody');
const outside = <T>(fn: () => T): T => nobody.runInAsyncScope(fn);

const ask = async (method: string, at: string, key: string, body?: Any) => {
  const res = await fetch(`${running.url}${at}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
};
const call = async (method: string, at: string, key: string, body?: Any) => {
  const { status, text } = await ask(method, at, key, body);
  if (status >= 300) throw new Error(`${at} ${status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as Any;
};
const tool = async (name: string, input: Any, key = AGENT) =>
  (await call('POST', `/api/agent-tools/${name}`, key, input)).result;
const inTime = <T>(what: string, answer: Promise<T>): Promise<T | string> => {
  let timer: NodeJS.Timeout;
  const late = new Promise<string>((done) => {
    timer = setTimeout(() => done(`${what}: no answer`), 5000);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
};

async function drafts(company = mainCompany(), n = 3): Promise<string[]> {
  const fyo: Any = company.fyo();
  return await runInCompany(company, () =>
    serialized(async () => {
      const names: string[] = [];
      const account = async (accountNumber: string) =>
        (
          await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { accountNumber, isGroup: false },
          })
        )[0].name;
      const [cost, bank] = [await account('6422'), await account('1121')];
      const zero = fyo.pesa(0);
      for (let i = 1; i <= n; i++) {
        const amount = fyo.pesa(100_000 * i);
        const doc = fyo.doc.getNewDoc('JournalEntry', {
          entryType: 'Journal Entry',
          date: new Date(Date.UTC(2026, 4, i)),
          accounts: [
            { account: cost, debit: amount, credit: zero },
            { account: bank, debit: zero, credit: amount },
          ],
        });
        await doc.sync();
        names.push(doc.name);
      }
      return names;
    })
  );
}
const documentsOf = (names: string[]) =>
  names.map((name) => ({ schemaName: 'JournalEntry', name }));
let keys = 0;
const agent = () => ({
  agentId: 'agent',
  reason: 'issue 303',
  idempotencyKey: `issue-303-${++keys}`,
});
async function approved(names: string[], owner = OWNER, key = AGENT) {
  const { batch } = await tool(
    'request_batch_approval',
    { ...agent(), documents: documentsOf(names) },
    key
  );
  await call('POST', `/api/approvals/${batch.id}/decide`, owner, {
    decision: 'approve',
    ...by,
  });
  return batch.id as string;
}
const post = (batchId: string, key = AGENT) =>
  tool('submit_batch', { ...agent(), batchId }, key);

/** Quiet: each refusal is said in the log, and there are thousands here. */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const { error } = console;
  // eslint-disable-next-line no-console
  console.error = () => undefined;
  try {
    return await run();
  } finally {
    // eslint-disable-next-line no-console
    console.error = error;
  }
}

test('303: nobody sees what an act only tries or has half posted', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Quán Trà', country: 'Vietnam' },
  });
  await call('POST', '/api/companies', OWNER, {
    id: 'other',
    companyName: 'Quán Cà Phê',
    country: 'Vietnam',
    ...by,
  });
  const paths = running.router.concurrent
    .filter(({ method }) => method === 'GET')
    .map(({ pattern }) => pattern.replace(/:\w+/g, 'none'))
    // Issue 284: another one after each document that is posted, see below.
    .filter((at) => at !== '/api/books-mark');
  t.ok(paths.includes('/api/health') && paths.includes('/api/session'));
  t.deepEqual(
    running.router.concurrent
      .filter(({ method }) => method !== 'GET' && method !== 'HEAD')
      .map(({ method, pattern }) => `${method} ${pattern}`),
    // Issue 414: a sign-in checks a password there, which takes a while. It
    // reads and writes the company's file only with the queue.
    ['POST /api/sign-in', 'POST /api/setup/claim'],
    'nothing that writes to a company goes beside its queue'
  );
  // Issue 419: its answer to a choice of accounts is tried and undone, so
  // beside the queue it would undo what others write.
  t.notOk(paths.includes('/api/approvals/settings'));
  const said = async (at: string) => {
    const key = at === '/api/agent-tools' ? AGENT : OWNER;
    const got = await inTime(at, ask('GET', at, key));
    if (typeof got === 'string') return got;
    // How long it has run, whether it is busy, and this very question.
    const body = got.text
      .replace(/"keyInUseAt":"[^"]*",/, '')
      .replace(/"runtime":\{[^}]*\}/, '')
      .replace(/"busy":true,?/, '');
    return `${got.status} ${body}`;
  };
  const before = new Map<string, string>();
  for (const at of paths) before.set(at, await said(at));

  const fyo: Any = mainCompany().fyo();
  const tries: [string, () => Promise<unknown>][] = [
    ['read', () => fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })],
    ['settings', () => fyo.db.getSingleValues('companyName')],
    ['write', () => fyo.doc.getNewDoc('Party', { name: 'Beside' }).sync()],
    ['transaction', () => withDbTransaction(fyo, () => Promise.resolve())],
  ];
  const wrong = new Set<string>();
  let moments = 0;
  let writes = -1;
  // The mark of the books, by the rows that the file has at that moment.
  const file = new BetterSqlite3(path.join(dir, 'pacioli.books.db'), {
    readonly: true,
  });
  const rows = file.prepare('select count(*) as n from AccountingLedgerEntry');
  const marks = new Map<number, Set<string>>();
  const mark = async () => {
    const { n } = rows.get() as { n: number };
    const { text } = (await ask('GET', '/api/books-mark', OWNER)) as Any;
    marks.set(n, (marks.get(n) ?? new Set()).add(JSON.parse(text).mark));
  };
  const probe = () =>
    outside(async () => {
      moments++;
      await mark();
      // The file is another one only after a write.
      const isNew = fyo.db.writes !== writes;
      writes = fyo.db.writes;
      await Promise.all([
        ...(isNew ? paths : []).map(async (at) => {
          const now = await said(at);
          if (now !== before.get(at)) wrong.add(`${at}: ${now.slice(0, 300)}`);
        }),
        ...tries.flatMap(([what, run]) =>
          [run, () => runInCompany(mainCompany(), run)].map(async (attempt) => {
            const got = await inTime(
              what,
              attempt().then(
                () => 'done',
                (e: Any) => String(e.details?.reason ?? e.message)
              )
            );
            if (got !== 'company_busy') wrong.add(`${what}: ${String(got)}`);
          })
        ),
      ]);
    });
  const names = await drafts();
  await quietly(async () => {
    giveMoments(0, probe);
    const id = await approved(names);
    const asked = moments;
    const done = await post(id);
    giveMoments(30, null);
    t.equal(done.complete, true);
    t.ok(asked > 100, `${asked} moments while it was tried and approved`);
    t.ok(moments - asked > 100, `${moments - asked} while it was posted`);
  });
  await mark();
  file.close();
  t.deepEqual([...wrong], [], `${paths.length} routes, asked each time`);
  t.deepEqual(
    [...marks].map(([n, { size }]) => [n, size]),
    [0, 2, 4, 6].map((n) => [n, 1]),
    'the mark: another one with each document posted, none while it is tried'
  );
  t.equal(new Set([...marks.values()].flatMap((x) => [...x])).size, 4);
  for (const at of paths)
    if ((await said(at)) !== before.get(at)) t.fail(`${at} after it`);
  const { json } = { json: await call('GET', '/api/session', OWNER) };
  t.equal(json.company.name, 'Quán Trà');
});

test('303: what others get is from the file, after the commit', async (t) => {
  const main = mainCompany();
  const fyo: Any = main.fyo();
  const name = () => outside(async () => (await companyCard(fyo)).name);
  const act = (run: () => Promise<unknown>) =>
    runInCompany(main, () => serialized(run)).catch((e: Error) => e.message);
  const rename = (companyName: string) =>
    fyo.db.update('AccountingSettings', { companyName });
  // As the name is read, from the file.
  await act(() => rename('Quán Trà'));
  const seen: (string | null)[] = [];
  await act(async () => {
    const doc = await fyo.doc.getDoc('AccountingSettings');
    await doc.setAndSync({ companyName: 'Quán Mới' });
    seen.push(await name());
  });
  seen.push(await name());
  t.deepEqual(seen, ['Quán Trà', 'Quán Mới'], 'the old one until its end');

  const made = await call('POST', '/api/till/cashiers', OWNER, {
    fullName: 'Mai',
    ...by,
  });
  const cashier = made.token ?? made.cashier.token;
  const session = async () =>
    (await ask('GET', '/api/session', cashier)).status;
  t.equal(await session(), 200, 'signed in');
  // Refused from the first moment, and never let in again meanwhile.
  const during: number[] = [];
  giveMoments(0, () => outside(async () => void during.push(await session())));
  await call('POST', `/api/till/cashiers/${made.cashier.id}/revoke`, OWNER, by);
  giveMoments(30, null);
  const from = during.indexOf(401);
  t.ok(from >= 0 && during.length - from > 3, `${during.length} moments`);
  t.ok(
    during.slice(from).every((s) => s === 401),
    'refused at once'
  );
  // Somebody puts it back into the file, and then an act writes to it.
  const db = new BetterSqlite3(path.join(dir, 'pacioli.books.db'));
  const changed = [
    db.prepare('update TillCashier set revokedAt = null').run().changes,
    db
      .prepare(`delete from ApproverAction where action = 'cashier_revoke'`)
      .run().changes,
  ];
  db.close();
  t.deepEqual(changed, [1, 1], 'as if nobody had revoked it');
  await act(async () => {
    const doc = await fyo.doc.getDoc('AccountingSettings');
    await doc.setAndSync({ companyName: 'Quán Mới Hơn' });
  });
  t.equal(await name(), 'Quán Mới Hơn');
  await call('POST', '/api/till/cashiers', OWNER, { fullName: 'Lan', ...by });
  t.equal(await session(), 401, 'nobody is let in by the file');
});

test('303: nobody waits for one that waits for them', async (t) => {
  const main = mainCompany();
  const fyo: Any = main.fyo();
  let reads = 0;
  const read = () =>
    lastRead(fyo, 'a new one', () => Promise.resolve(++reads), ['Party']);
  let other: Promise<unknown> = Promise.resolve();
  const act = runInCompany(main, () =>
    serialized(async () => {
      other = outside(read);
      await new Promise((done) => setTimeout(done, 20));
      return await read();
    })
  );
  t.equal(await inTime('the act', act), 1, 'the act goes on');
  t.equal(await inTime('the other', other), 2, 'the other after it');
  t.equal(await outside(read), 2, 'then it is remembered');
  // One that can't be read at the end of an act: the last answer stays, also
  // for another company's act, which may not wait for this one's queue.
  const second = companies().find((c) => c.id === 'other')!;
  let isBroken = true;
  let after = 0;
  const shaky = () =>
    lastRead(fyo, 'shaky', () => {
      if (after && isBroken) return Promise.reject(new Error('made up'));
      return Promise.resolve(++after);
    });
  const writes = (by: string) =>
    runInCompany(main, () =>
      serialized(() => fyo.db.update('AccountingSettings', { companyName: by }))
    );
  const fromOther = () => runInCompany(second, () => serialized(shaky));
  t.equal(await outside(shaky), 1);
  await quietly(() => writes('Quán Một'));
  t.equal(await inTime('its last answer', fromOther()), 1, 'the last answer');
  isBroken = false;
  await writes('Quán Hai');
  t.equal(await fromOther(), 2, 'read again after the next act');

  // A statement that nobody waits for is refused too, and the server goes on.
  const had = process.listeners('unhandledRejection');
  goOnAfterRefusals();
  const ours = process
    .listeners('unhandledRejection')
    .find((l) => !had.includes(l))!;
  const passed: unknown[] = [];
  process.removeListener('unhandledRejection', ours);
  const watch = (error: unknown, promise: Promise<unknown>) => {
    ours(error, promise);
    passed.push(error);
  };
  process.on('unhandledRejection', watch);
  await quietly(() =>
    runInCompany(main, () =>
      serialized(async () => {
        void outside(() => fyo.db.exists('Party', 'nobody'));
        await new Promise((done) => setTimeout(done, 20));
      })
    )
  );
  process.removeListener('unhandledRejection', watch);
  t.deepEqual(
    passed.map((e: Any) => e.details?.reason),
    ['company_busy'],
    'one nobody caught'
  );
  const unknown = new Error('made up');
  t.throws(() => ours(unknown, Promise.resolve()), /made up/, 'others end it');

  // The owner archives a company while its own act runs.
  const its = companies().find((c) => c.id === 'other')!;
  let end = () => undefined as void;
  const busy = runInCompany(its, () =>
    serialized(() => new Promise<void>((done) => (end = done)))
  );
  const archive = () =>
    inTime(
      'archive',
      ask('POST', '/api/companies/other/archive', OWNER, {
        confirm: 'archive',
        ...by,
      })
    ) as Promise<{ status: number; text: string }>;
  const refused = await archive();
  t.equal(refused.status, 409);
  t.match(refused.text, /company_busy.*still has requests in progress/);
  const passkeys = () =>
    inTime('passkeys', ask('GET', '/api/approvals/passkeys', OWNER));
  const meanwhile = await passkeys();
  // A long act, and somebody waits for it: refused at once all the same.
  const keyOf = path.join(dir, 'companies', 'other', 'approver.token');
  const waits = ask(
    'GET',
    '/api/approvals',
    fs.readFileSync(keyOf, 'utf8').trim()
  );
  await new Promise((done) => setTimeout(done, 1100));
  t.equal((await archive()).status, 409, 'nobody is kept out meanwhile');
  end();
  await busy;
  t.equal((await waits).status, 200, 'who waited is answered');
  t.deepEqual(meanwhile, await passkeys(), 'main’s page asks about the other');
  // In use too, not only in a test: one company's act never waits for main's.
  const refuse = Symbol.for('pacioli.test.refuseUnqueuedWrites');
  const symbols = globalThis as Any;
  const was = symbols[refuse];
  symbols[refuse] = false;
  const crossed = await quietly(() =>
    runInCompany(its, () =>
      serialized(() =>
        runInCompany(main, () => serialized(() => Promise.resolve('waited')))
      )
    ).catch((e: Error) => e.message)
  );
  symbols[refuse] = was;
  t.equal(crossed, "other has its write queue and waits for main's");
  t.equal(companies().length, 2, 'it is open as before');
});

test('303: an act alone gives moments, and what outlives it is refused', async (t) => {
  const main = mainCompany();
  const fyo: Any = main.fyo();
  const read = () => fyo.db.getAllRaw('Party', { fields: ['name'] });
  let moments = 0;
  giveMoments(0, () => Promise.resolve(void moments++));
  await outside(read);
  t.equal(moments, 0, 'not without the queue');
  let late: Promise<unknown> = Promise.resolve();
  await quietly(async () => {
    await runInCompany(main, () =>
      serialized(() => {
        // Begun in the act, and still waiting for its moment at its end.
        late = read().catch((e: Error) => e.message);
        return Promise.resolve();
      })
    );
    t.equal(await late, 'Outside the write queue: getAll Party');
  });
  t.ok(moments > 0);
  function* steps() {
    for (let i = 0; i < 5; i++) yield;
    return 'done';
  }
  moments = 0;
  t.equal(await withMoments(steps()), 'done');
  t.equal(moments, 5, 'and work without the database, at each step');
  giveMoments(30, null);
});

test('303: at the end of an act, all that others get becomes new at once', async (t) => {
  const main = mainCompany();
  const fyo: Any = main.fyo();
  const name = () => fyo.db.getSingleValues('companyName');
  const both = () =>
    outside(async () =>
      [
        await lastRead(fyo, 'spec: one', name),
        await lastRead(fyo, 'spec: two', name),
      ].map((values: Any) => values[0].value as string)
    );
  const [was] = await both();
  const seen: string[][] = [];
  giveMoments(0, async () => void seen.push(await both()));
  const rename = (companyName: string) =>
    runInCompany(main, () =>
      serialized(() => fyo.db.update('AccountingSettings', { companyName }))
    );
  await rename('Quán Một Lần');
  seen.push(await both());
  giveMoments(30, null);
  await rename(was);
  t.ok(seen.length > 1, `${seen.length} looks`);
  t.deepEqual(seen.at(-1), ['Quán Một Lần', 'Quán Một Lần'], 'new after it');
  t.deepEqual(
    seen.filter(([one, two]) => one !== two),
    [],
    'never one new and the other old'
  );
});

test('303: turned off by the owner while others ask, it stays off', async (t) => {
  const key = async () =>
    (await call('GET', '/api/agent-access', OWNER)).company.key;
  t.equal((await key()).stored, 'on');
  giveMoments(0, () =>
    outside(async () => {
      for (const at of ['/api/agent-tools', '/api/agent-access'])
        await ask('GET', at, at === '/api/agent-tools' ? AGENT : OWNER);
    })
  );
  await call('POST', '/api/agent-access/always', OWNER, {
    always: false,
    ...by,
  });
  giveMoments(30, null);
  const { stored, keptOn } = await key();
  t.deepEqual([stored, keptOn], ['off', false]);
  await call('POST', '/api/agent-access/always', OWNER, {
    always: true,
    ...by,
  });
  t.equal((await key()).stored, 'on');
});

test('303: two companies at once, and one alone, come to the same', async (t) => {
  const [main, other] = companies();
  const token = other.approverToken()!;
  const key = other.agentToken()!;
  /** Each row that a batch leaves, without its times, names and keys. */
  const left = async (company = main, names: string[]) =>
    await runInCompany(company, () =>
      serialized(async () => {
        const fyo: Any = company.fyo();
        const rows = await fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['account', 'date', 'debit', 'credit', 'referenceName'],
          filters: { referenceName: ['in', names] },
        });
        return rows
          .map((r: Any) =>
            JSON.stringify({
              ...r,
              referenceName: names.indexOf(r.referenceName),
            })
          )
          .sort();
      })
    );
  giveMoments(Infinity, null);
  const alone = await drafts(main, 6);
  await post(await approved(alone));
  const expected = await left(main, alone);
  t.equal(expected.length, 12);

  giveMoments(0, null);
  const both = [await drafts(main, 6), await drafts(other, 6)];
  const ends: string[] = [];
  const run = async (
    names: string[],
    company: string,
    o: string,
    a: string
  ) => {
    ends.push(`${company} begins`);
    await post(await approved(names, o, a), a);
    ends.push(`${company} ends`);
  };
  // Beside them, main's page is read all the time, and the list of companies.
  let on = true;
  const beside = (async () => {
    let n = 0;
    for (; on; n++) await call('GET', '/api/companies', OWNER);
    return n;
  })();
  await Promise.all([
    run(both[0], 'main', OWNER, AGENT),
    run(both[1], 'other', token, key),
  ]);
  on = false;
  t.ok((await beside) > 5, 'answered all the while');
  giveMoments(30, null);
  t.deepEqual(ends.slice(0, 2), ['main begins', 'other begins'], 'at once');
  t.deepEqual(await left(main, both[0]), expected, 'main');
  t.deepEqual(await left(other, both[1]), expected, 'the other');
});

test('303: a call sent again behind the first gets its answer', async (t) => {
  giveMoments(0, null);
  const documents = documentsOf(await drafts());
  const input = { ...agent(), documents };
  const at = '/api/agent-tools/request_batch_approval';
  const busy = async () =>
    JSON.parse((await ask('GET', '/api/health', OWNER)).text).busy;
  const [first, again] = await Promise.all([
    call('POST', at, AGENT, input),
    call('POST', at, AGENT, input),
  ]);
  giveMoments(30, null);
  t.equal(again.result.batch.id, first.result.batch.id, 'one batch');
  t.deepEqual(
    [first, again].map((x) => x.idempotency.replayed),
    [false, true]
  );
  const seen = [await busy()];
  await runInCompany(mainCompany(), () =>
    serialized(async () => {
      seen.push(await outside(busy));
      await new Promise((done) => setTimeout(done, 1100));
      seen.push(await outside(busy));
    })
  );
  t.deepEqual([...seen, await busy()], [undefined, undefined, true, undefined]);
  await running.close();
  for (const k of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'])
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  fs.rmSync(dir, { recursive: true, force: true });
});
