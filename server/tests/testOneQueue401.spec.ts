/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 401: a company file has one connection, so an act that runs while
 * another one's transaction is open is part of it, and is undone with it.
 * Every act holds the company's one write queue. Synthetic.
 */
import { runInCompany } from 'agent-tools/companyContext';
import { hasWriteQueue, inOneTurn, serialized } from 'agent-tools/invoke';
import fs from 'fs';
import http from 'http';
import net from 'net';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { mainCompany } from '../companies';
import { MAX_BODY_BYTES, UPLOADS } from '../http';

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

/** Begins to send a body, and says what is answered, and whether it ends. */
function begin(body: string, length: number) {
  const { hostname, port } = new URL(running.url);
  const req = http.request({
    ...{ hostname, port, method: 'POST', path: '/api/till/cashiers' },
    headers: {
      authorization: `Bearer ${OWNER}`,
      'content-type': 'application/json',
      'content-length': String(length),
    },
  });
  const answer = new Promise<string>((done) => {
    req.on('error', (e) => done(e.message));
    req.on('response', (res) => {
      let text = '';
      res.on('data', (part) => (text += String(part)));
      res.on('end', () => {
        const code = /"code":"(\w+)"/.exec(text)?.[1] ?? 'done';
        done(`${res.statusCode!} ${code} ${res.headers.connection ?? ''}`);
      });
    });
  });
  req.write(body);
  return { req, answer };
}
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** What is answered within three seconds. */
const soon = (answer: Promise<unknown>) =>
  Promise.race([answer, later(3000).then(() => 'waits')]);
const mai = (extra = '') =>
  JSON.stringify({ fullName: 'Mai Anh', ...by, extra });

test('401: an unfinished upload holds nobody up', async (t) => {
  const limits = { ...UPLOADS };
  const text = mai();
  const stalled = begin(text.slice(0, 9), text.length);
  await later(200);
  const list = () => call('GET', '/api/till/cashiers').then((x) => x.status);
  t.equal(await soon(list()), 200, 'others are answered');
  const { status } = await call('POST', '/api/till/cashiers', {
    fullName: 'Lan',
    ...by,
  });
  t.ok(status < 300, `and others' changes are made: ${status}`);
  stalled.req.end(text.slice(9));
  t.match(await stalled.answer, /^200 done/, 'and it is done once it is there');

  UPLOADS.idleMs = 150;
  const slow = begin('{', 100);
  t.equal(await soon(slow.answer), '408 body_timeout close');
  slow.req.destroy();
  // It came in time, and Pacioli itself stood still.
  const inTime = begin(text.slice(0, 9), text.length);
  await later(50);
  // From here the timers come before the next reading.
  await new Promise(setImmediate);
  inTime.req.end(text.slice(9));
  for (const from = Date.now(); Date.now() - from < 400; );
  t.match(await inTime.answer, /^200 done/);
  // Slow, but it goes on.
  const steady = begin('', text.length);
  for (let at = 0; at < text.length; at += 40) {
    await later(60);
    steady.req.write(text.slice(at, at + 40));
  }
  steady.req.end();
  t.match(await steady.answer, /^200 done/);
  UPLOADS.idleMs = limits.idleMs;
});

test('401: uploads don’t fill the memory', async (t) => {
  const { most } = UPLOADS;
  UPLOADS.most = 100 * 1024;
  const text = mai('x'.repeat(150 * 1024));
  const first = begin(text.slice(0, -9), text.length);
  await later(300);
  t.ok(UPLOADS.held > 80 * 1024 && UPLOADS.held < 100 * 1024, 'it is held');
  const second = begin(text.slice(0, -9), text.length);
  t.equal(await soon(second.answer), '503 too_many_uploads close');
  second.req.destroy();
  const small = begin(mai(), mai().length);
  small.req.end();
  t.match(String(await soon(small.answer)), /^200 /, 'a small one is taken');
  first.req.end(text.slice(-9));
  t.match(await first.answer, /^200 /);
  // One that is broken off gives its place back too.
  const cut = begin(text.slice(0, -9), text.length);
  await later(300);
  t.ok(UPLOADS.held > 0);
  cut.req.destroy();
  await later(200);
  t.equal(UPLOADS.held, 0, 'nothing is held after them');
  UPLOADS.most = most;
});

/**
 * A client that reads nothing before all of its body is sent, as many do:
 * the answer, or how the connection ended. `sent` parts of `part` bytes,
 * `pause` ms between them; it says that it sends `length`.
 */
async function sendsFirst(part: number, sent: number, pause = 0, length = 0) {
  const { hostname, port } = new URL(running.url);
  const socket = net.connect({ host: hostname, port: Number(port) });
  socket.pause();
  let broken = '';
  socket.on('error', (e: NodeJS.ErrnoException) => (broken = e.code ?? 'gone'));
  const closed = new Promise<void>((done) => socket.on('close', () => done()));
  const write = (what: string | Buffer) =>
    new Promise<void>((done) => {
      if (socket.write(what)) return done();
      const go = () => done();
      socket.once('drain', go).once('close', go);
    });
  await write(
    `POST /api/till/cashiers HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${OWNER}\r\n` +
      `content-type: application/json\r\ncontent-length: ${
        length || part * sent
      }\r\n\r\n`
  );
  const bytes = Buffer.alloc(part, 'x');
  for (let i = 0; i < sent && !broken; i++) {
    await write(bytes);
    if (pause) await later(pause);
  }
  await later(300);
  let text = '';
  socket.on('data', (d) => (text += String(d)));
  socket.resume();
  await Promise.race([closed, later(4000)]);
  socket.destroy();
  const said = /^HTTP\/1\.1 (\d+)/.exec(text)?.[1] ?? 'nothing';
  const code = /"code":"(\w+)"/.exec(text)?.[1] ?? '';
  return [said, code, broken].filter(Boolean).join(' ');
}

const MB = 1024 * 1024;
const tooLarge = '413 body_too_large';

test('401: who is still sending gets the answer too', async (t) => {
  t.equal(await sendsFirst(MB, 3), tooLarge, '3 MB');
  let held = 0;
  const look = setInterval(() => (held = Math.max(held, UPLOADS.held)), 5);
  const many = sendsFirst(MB, 20);
  const list = await call('GET', '/api/till/cashiers');
  t.equal(list.status, 200, 'the others meanwhile');
  t.equal(await many, tooLarge, '20 MB');
  clearInterval(look);
  t.ok(held <= MAX_BODY_BYTES, `not kept: ${held}`);
  t.equal(await sendsFirst(64 * 1024, 40, 25), tooLarge, 'slowly');

  const { most, idleMs } = UPLOADS;
  UPLOADS.most = 100 * 1024;
  t.equal(await sendsFirst(64 * 1024, 14), '503 too_many_uploads', 'no room');
  UPLOADS.most = most;
  UPLOADS.idleMs = 150;
  const parts = sendsFirst(64 * 1024, 4, 400);
  t.equal(await parts, '408 body_timeout', 'one that stopped, and goes on');
  UPLOADS.idleMs = idleMs;
  t.equal(UPLOADS.held, 0);
});

test('401: the rest of a refused upload has an end', async (t) => {
  const { rest } = UPLOADS;
  const took = async (run: () => Promise<unknown>) => {
    const from = Date.now();
    await run();
    return Date.now() - from;
  };
  const open = () =>
    new Promise<number>((done) =>
      (running.server as http.Server).getConnections((_, n) => done(n))
    );
  const before = await open();
  // It says 1 GB, sends 2 MB and stops.
  UPLOADS.rest = { ...rest, idleMs: 200 };
  const stops = begin('x'.repeat(2 * MB), 1024 * MB);
  t.equal(await soon(stops.answer), '413 body_too_large close');
  await later(500);
  t.ok((await open()) <= before, 'one that sends no more is closed');

  UPLOADS.rest = { ...rest, ms: 500 };
  const trickles = await took(() => sendsFirst(64 * 1024, 200, 25, 1024 * MB));
  t.ok(trickles < 4000, `one that never ends, in time: ${trickles}`);

  UPLOADS.rest = { ...rest, bytes: 5 * MB };
  const floods = sendsFirst(MB, 100, 0, 1024 * MB);
  t.notEqual(await floods, tooLarge, 'nor in bytes');
  UPLOADS.rest = rest;

  // One that breaks off while its rest is dropped.
  const cut = begin('x'.repeat(2 * MB), 1024 * MB);
  t.equal(await soon(cut.answer), '413 body_too_large close');
  cut.req.destroy();
  await later(200);
  t.ok((await open()) <= before, 'nothing is left of it');
  t.equal((await call('GET', '/api/till/cashiers')).status, 200);
});

test('401: a key taken back during an upload', async (t) => {
  const made = await call('POST', '/api/till/cashiers', {
    fullName: 'Hoa',
    ...by,
  });
  const { id } = made.json.cashier;
  const key = String(made.json.token);
  const text = '{"lines":[]}';
  const { hostname, port } = new URL(running.url);
  const send = () => {
    const req = http.request({
      ...{ hostname, port, method: 'POST', path: '/api/till/sessions' },
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        'content-length': String(text.length),
      },
    });
    const status = new Promise((done) => {
      req.on('error', (e) => done(e.message));
      req.on('response', (res) => done(res.resume().statusCode));
    });
    req.write('{');
    return { req, status };
  };
  const before = send();
  before.req.end(text.slice(1));
  t.notEqual(await before.status, 401, 'until then it is a sign-in');
  const it = send();
  await later(200);
  const gone = await call('POST', `/api/till/cashiers/${id}/revoke`, by);
  t.equal(gone.status, 200);
  it.req.end(text.slice(1));
  t.equal(await it.status, 401);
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
  // Nobody waited for it, and it is queued only as the act ends, while the
  // server still reads the file: it comes behind it, with a place of its own.
  const lost: string[] = [];
  for (let steps = 0; steps < 40; steps++) {
    let behind = Promise.resolve();
    await runInCompany(mainCompany(), () =>
      inOneTurn(async () => {
        behind = (async () => {
          for (let i = 0; i < steps; i++) await Promise.resolve();
          await serialized(async () => {
            await later(2);
            if (!hasWriteQueue()) lost.push(`after ${steps} steps`);
          });
        })();
        return Promise.resolve();
      })
    );
    await behind;
  }
  t.deepEqual(lost, []);
  // The same left behind by a step within an act that waits for it.
  const stuck: number[] = [];
  for (let steps = 0; steps < 40; steps++)
    await runInCompany(mainCompany(), () =>
      inOneTurn(async () => {
        let left = Promise.resolve('');
        await inOneTurn(() => {
          left = (async () => {
            for (let i = 0; i < steps; i++) await Promise.resolve();
            return await serialized(() => Promise.resolve('done'));
          })();
          return Promise.resolve();
        });
        const said = await Promise.race([left, later(1000)]);
        if (said !== 'done') stuck.push(steps);
      })
    );
  t.deepEqual(stuck, [], 'it doesn’t wait behind the act that waits for it');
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
