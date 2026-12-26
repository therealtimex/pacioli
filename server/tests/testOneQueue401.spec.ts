/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 401: a company file has one connection, so an act that runs while
 * another one's transaction is open is part of it, and is undone with it.
 * Every act holds the company's one write queue. Synthetic.
 */
import { runInCompany } from 'agent-tools/companyContext';
import { hasWriteQueue, inOneTurn, serialized } from 'agent-tools/invoke';
import fs from 'fs';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { mainCompany } from '../companies';

type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-one-queue-'));
const OWNER = 'owner-token-for-one-queue-0123456789';
const saved = process.env.PACIOLI_APPROVER_TOKEN;
let running: RunningServer;

const call = async (method: string, at: string, body?: Any) => {
  const res = await fetch(`${running.url}${at}`, {
    method,
    headers: {
      authorization: `Bearer ${OWNER}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Any };
};
const by = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'left',
};

test('401: a revoke that is said to be done isn’t undone with another act', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Quán Trà', country: 'Vietnam' },
  });
  const made = await call('POST', '/api/till/cashiers', {
    fullName: 'Mai',
    ...by,
  });
  t.ok(made.status < 300, JSON.stringify(made.json).slice(0, 200));
  const { id } = made.json.cashier;

  // An act in the write queue, as the first sign-in by a new certificate is.
  let end = () => undefined as void;
  let begun = () => undefined as void;
  const hasBegun = new Promise<void>((done) => (begun = done));
  const act = runInCompany(mainCompany(), () =>
    serialized(() =>
      withDbTransaction(mainCompany().fyo()!, async () => {
        begun();
        await new Promise<void>((done) => (end = done));
        throw new Error('refused at its end');
      })
    )
  ).catch((e: Error) => e.message);
  await hasBegun;
  let answered = false;
  const revoke = call('POST', `/api/till/cashiers/${id}/revoke`, by).then(
    (x) => {
      answered = true;
      return x;
    }
  );
  await new Promise((done) => setTimeout(done, 400));
  t.equal(answered, false, 'it waits for the other act');
  end();
  t.equal(await act, 'refused at its end');
  t.equal((await revoke).status, 200);
  const { json } = await call('GET', '/api/till/cashiers');
  const it = json.cashiers.find((c: Any) => c.id === id);
  t.ok(it.revokedAt ?? it.revoked, `and it is revoked: ${JSON.stringify(it)}`);
});

test('401: a write beside the queue is refused here', async (t) => {
  const fyo = mainCompany().fyo()!;
  const add = () => fyo.doc.getNewDoc('Party', { name: 'Beside' }).sync();
  const said = (run: () => Promise<unknown>) =>
    runInCompany(mainCompany(), run).then(
      () => 'done',
      (e: Error) => e.message
    );
  t.equal(await said(add), 'Outside the write queue: insert Party');
  t.equal(
    await said(() => withDbTransaction(fyo, async () => Promise.resolve())),
    'Outside the write queue: a transaction'
  );
  t.equal(await said(() => serialized(add)), 'done');
});

test('401: who has the queue', async (t) => {
  await runInCompany(mainCompany(), async () => {
    t.equal(hasWriteQueue(), false);
    let late = Promise.resolve(true);
    await serialized(async () => {
      t.equal(hasWriteQueue(), true);
      t.equal(hasWriteQueue('another'), false);
      late = new Promise((done) => setTimeout(() => done(hasWriteQueue()), 20));
      return Promise.resolve();
    });
    t.equal(await late, false, 'not what goes on after its end');
  });
  let ended = false;
  await runInCompany(mainCompany(), () =>
    inOneTurn(async () => {
      const later = (ms: number) =>
        new Promise<void>((done) => setTimeout(done, ms));
      void serialized(() => later(30));
      // Queued while the other one, the last until then, still runs.
      void later(10).then(() =>
        serialized(async () => {
          await later(20);
          ended = hasWriteQueue();
        })
      );
      return Promise.resolve();
    })
  );
  t.ok(ended, 'a turn ends after all that was queued within it');
  // Two companies whose acts ask each other's queue would wait for ever.
  const another = { ...mainCompany(), id: 'another', fyo: () => null };
  const within = (a: Any, b: Any) =>
    runInCompany(a, () =>
      serialized(() => runInCompany(b, () => serialized(async () => 'done')))
    ).catch((e: Error) => e.message);
  t.equal(await within(mainCompany(), another), 'done', 'the owner’s acts');
  t.equal(
    await within(another, mainCompany()),
    "another has its write queue and waits for main's"
  );
  t.equal(
    await within(mainCompany(), mainCompany()),
    "A place in main's write queue inside another one",
    'nor does one wait for itself'
  );
  await running.close();
  if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});
