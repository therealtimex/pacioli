/**
 * Issue 360, part 6: the approval listener (server/passkeyListener.ts).
 *
 * 1. Nobody comes in but through the web server that the owner has set, by
 *    the company's own address, and nothing of the body is read before.
 * 2. Only the listed routes exist there.
 * 3. A person makes the first passkey, approves and confirms changes there.
 * 4. A new certificate and a new name lock nobody out, and let nobody in.
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import { X509Certificate } from 'crypto';
import fs from 'fs';
import https from 'https';
import net from 'net';
import os from 'os';
import path from 'path';
import tls from 'tls';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { inspect } from 'util';
import { passkeyRequired } from '../../agent-tools/approvalPages';
import { Device } from '../../agent-tools/tests/passkeyDevice360';
import { newTlsPair, readTlsPair, TLS_FILE, TLS_NAME } from '../approvalTls';
import { NoWebServersError, WEB_SERVERS_FILE } from '../approvalWebServers';
import { companyFyo } from '../companies';
import { setBackupAppRoot } from '../companyArchive';
import { Router } from '../http';
import { approvalListener, HANDED_ON } from '../passkeyListener';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-the-listener-0123456789a';
const AGENT = 'main-agent-token-for-the-listener-0123456789abcd';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-listener-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const SETTINGS = '/api/approvals/settings';
const BOOKS = 'https://books.example';

/** A web server in front of it, with its own key and certificate. */
const webServer = () => readTlsPair(newTlsPair())!;
type WebServer = ReturnType<typeof webServer>;
const front = webServer();
/** On the System admin's list, and no company has set it. */
const unset = webServer();
const second = webServer();
/** The System admin's list. A test can't make a file of root's. */
const list = new Set([front, unset, second].map((w) => w.fingerprint));
let webServers = () => list;

let running: RunningServer | null = null;

/** All that the server says in its log while these tests run. */
const LOG = ['log', 'info', 'warn', 'error'] as const;
const logged: string[] = [];
const consoleWas = LOG.map((k) => [k, console[k]] as const);
for (const [k, real] of consoleWas)
  console[k] = (...args: unknown[]) => {
    // The test's own results go this way too, with the answers it was sent.
    if (!/^(not )?ok \d/.test(String(args[0])))
      logged.push(inspect(args, { depth: 9 }));
    real(...args);
  };

const config = (name: string) => ({
  port: 0,
  dbPath: path.join(dir, name, 'pacioli.books.db'),
  newCompany: { companyName: 'Synthetic Listener Co', country: 'Vietnam' },
  approvalListener: {
    host: '127.0.0.1',
    port: 0,
    webServers: () => webServers(),
  },
});

/** On the main port, as today. */
async function call(method: string, p: string, body?: unknown, token = OWNER) {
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
const set = (body: object, token?: string) =>
  call('POST', SETTINGS, { ...act, ...body }, token);
let calls = 0;
const tool = async (name: string, body: object) => {
  const { json } = await call(
    'POST',
    `/api/agent-tools/${name}`,
    {
      idempotencyKey: `listener360-${++calls}-abcdef`,
      agentId: 'agent-1',
      reason: 'synthetic, for a test',
      ...body,
    },
    AGENT
  );
  return json.result ?? json;
};

interface Way {
  by?: WebServer | null;
  token?: string | null;
  /** The address that the browser is at. */
  at?: string;
  /** `null`: it names none. */
  origin?: string | null;
}
/** Through the web server, as a browser on a person's device. */
function device(
  method: string,
  p: string,
  body?: unknown,
  {
    by = front,
    token = OWNER,
    at = BOOKS,
    // A browser names no page when it only reads from its own.
    origin = method === 'GET' ? null : at,
  }: Way = {}
): Promise<{ status: number; json: Any; headers: Any }> {
  const { port, certificate } = running!.approvals!;
  const sent = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        ...{ host: '127.0.0.1', port, method, path: p, agent: false },
        ...{ ca: certificate!, servername: TLS_NAME },
        ...(by ? { key: by.key, cert: by.cert } : {}),
        headers: {
          host: new URL(at).host,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(origin ? { origin } : {}),
          ...(sent
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(sent),
              }
            : {}),
        },
      },
      (res) => {
        let text = '';
        // A letter can be in two pieces of the answer.
        res.setEncoding('utf8');
        res.on('data', (d) => (text += String(d)));
        res.on('end', () => {
          let json: Any = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = { text };
          }
          resolve({ status: res.statusCode!, json, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    req.end(sent);
  });
}
const codeOf = ({ status, json }: { status: number; json: Any }) => [
  status,
  json?.error?.code ?? json?.details?.reason ?? json?.code ?? null,
];
async function ok(t: Test, what: string, p: string, body: object, way?: Way) {
  const { status, json } = await device('POST', p, body, way);
  t.equal(status, 200, `${what}: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}
/** Signs what it is asked, with the browser at this address. */
const sign = (asked: Any, phone: Device, at = BOOKS) =>
  phone.sign({
    challenge: Buffer.from(asked.options.challenge, 'base64url'),
    origin: at,
    rpId: new URL(at).hostname,
  });
const make = (asked: Any, phone: Device, at = BOOKS) =>
  phone.create({
    challenge: Buffer.from(asked.options.challenge, 'base64url'),
    origin: at,
    rpId: new URL(at).hostname,
  });
const C = '/api/device/ceremonies';

/** The first passkey, from the code to the signature. */
async function first(t: Test, way: Way = {}) {
  const phone = new Device();
  const at = way.at ?? BOOKS;
  const begun = await ok(
    t,
    'code',
    C,
    { kind: 'first', deviceName: 'Phone' },
    way
  );
  const step = `${C}/${begun.ceremony}`;
  const asked = await ok(
    t,
    'typed',
    `${step}/typed`,
    { typed: begun.code },
    way
  );
  const own = await ok(
    t,
    'made',
    `${step}/created`,
    make(asked, phone, at),
    way
  );
  const done = await ok(
    t,
    'signed',
    `${step}/signed`,
    sign(own, phone, at),
    way
  );
  return { phone, code: begun.code as string, state: done.state };
}
/** Confirms what waits, on the device. */
async function confirm(
  t: Test,
  change: string,
  phone: Device,
  extra: object = {},
  way: Way = {}
) {
  const { json } = await device('GET', '/api/device', undefined, way);
  const by = json.passkeys.find(
    (p: Any) => p.credentialId === phone.key.credentialId
  ).name;
  const asked = await ok(
    t,
    `asked for ${change}`,
    `/api/device/changes/${change}/start`,
    { by, ...extra },
    way
  );
  return device(
    'POST',
    `/api/device/changes/signed/${asked.ceremony}`,
    sign(asked, phone, way.at),
    way
  );
}

test('360: its certificate holds, whatever the clock said when it was made', (t) => {
  const valid = (madeAt?: Date) => {
    const x509 = new X509Certificate(readTlsPair(newTlsPair(madeAt))!.cert);
    return [Date.parse(x509.validFrom), Date.parse(x509.validTo)];
  };
  // The clock was years fast at the first start, and has been set right.
  const [from, to] = valid(new Date('2040-01-01T00:00:00Z'));
  t.equal(new Date(from).toISOString(), '2026-01-01T00:00:00.000Z');
  t.equal(new Date(to).toISOString(), '2090-01-01T00:00:00.000Z');
  t.ok(valid()[1] > Date.now() + 49 * 365 * 24 * 3_600_000, 'for 50 years');
  t.end();
});

test('360: the listener is off unless it is configured', async (t) => {
  const asked = () => passkeyRequired('x', { reason: 'NO_PASSKEY' });
  t.equal(asked().message, 'x', 'nobody knows of the pages: nothing is said');
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    OWNER,
    AGENT,
  ];
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({ ...config('a'), approvalListener: undefined });
  t.equal(running.approvals, null);
  t.equal(approvalListener(), null);
  t.notOk(fs.existsSync(path.join(dir, 'a', TLS_FILE)), 'and has no key');
  t.equal(asked().details?.pagesOff, true, 'a refusal says so');
  t.match(asked().message, /ask the System admin to get them running/);
  const damaged = passkeyRequired('x', { reason: 'PASSKEYS_DAMAGED' });
  t.deepEqual(
    [damaged.message, damaged.details?.pagesOff],
    ['x', undefined],
    'not where another reason holds it'
  );
  for (const p of ['/api/device', `${C}/x/signed`])
    t.equal((await call('GET', p)).status, 404, `${p} isn't on the main port`);
  await running.close();
  t.equal(asked().message, 'x', 'and nothing once the server is closed');

  running = await startServer(config('a'));
  t.equal(asked().message, 'x', 'nor while they run');
  const { port, host, problem, fingerprint } = running.approvals!;
  t.deepEqual([host, problem, !!port], ['127.0.0.1', null, true]);
  t.equal(approvalListener()?.fingerprint, fingerprint);
  const file = path.join(dir, 'a', TLS_FILE);
  t.equal(fs.statSync(file).mode & 0o777, 0o600, 'its key is its own');
  t.equal((await call('GET', '/api/device')).status, 404, 'still not there');
});

test("360: the owner's key alone names no web server", async (t) => {
  // Before the first passkey it sets the address and the certificate. With
  // that, a program that has it must not come in with a certificate it made.
  const its = webServer();
  const named = await set({
    approvalAddress: { origin: BOOKS, certificate: its.fingerprint },
  });
  t.equal(named.status, 200, 'the setting takes it');
  for (const [method, p, body] of [
    ['GET', '/', undefined],
    ['GET', '/api/device', undefined],
    ['POST', C, { kind: 'first', deviceName: 'Its own' }],
  ] as const)
    t.deepEqual(
      codeOf(await device(method, p, body, { by: its })),
      [403, 'other_address'],
      `${method} ${p}`
    );
});

test('360: nobody comes in before the owner has set the way', async (t) => {
  for (const by of [front, null])
    for (const p of ['/', '/api/device', '/api/session'])
      t.deepEqual(codeOf(await device('GET', p, undefined, { by })), [
        403,
        'other_address',
      ]);

  for (const [address, why] of [
    [{ origin: 'http://books.example' }, 'without HTTPS'],
    [{ origin: 'https://192.0.2.7' }, 'a number'],
    [{ origin: 'https://books' }, 'half a name'],
    [{ origin: `${BOOKS}/approve` }, 'a path'],
    [{ certificate: 'AB:CD' }, 'no fingerprint'],
  ] as const)
    t.equal((await set({ approvalAddress: address })).status, 400, why);
  const delegate = await set({
    approvalAddress: { origin: BOOKS },
    approverKind: 'delegate',
  });
  t.equal(delegate.status, 403, 'not a Delegate');
  t.equal(
    (await set({ approvalAddress: { origin: BOOKS } }, AGENT)).status,
    403
  );

  const done = await set({
    approvalAddress: {
      origin: BOOKS,
      certificate: front.fingerprint.replace(/:/g, '').toLowerCase(),
    },
  });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  const { approvalAddress } = done.json.settings;
  t.deepEqual(
    [approvalAddress.origin, approvalAddress.rpId, approvalAddress.certificate],
    [BOOKS, 'books.example', front.fingerprint]
  );
});

test('360: only that web server, at that address, signed in', async (t) => {
  const refused: [string, Way, [number, string]][] = [
    ['no certificate', { by: null }, [403, 'other_address']],
    ['another one', { by: webServer() }, [403, 'other_address']],
    ['another listed one', { by: unset }, [403, 'other_address']],
    ['another name', { at: 'https://other.example' }, [403, 'other_address']],
    [
      'another port',
      { at: 'https://books.example:8443' },
      [403, 'other_address'],
    ],
    [
      'another page',
      { origin: 'https://evil.example' },
      [403, 'other_address'],
    ],
    ['no page', { origin: null }, [403, 'other_address']],
    ['the agent', { token: AGENT }, [403, 'FORBIDDEN']],
    ['nobody', { token: null }, [401, 'UNAUTHORIZED']],
    ['a wrong key', { token: 'x'.repeat(40) }, [401, 'UNAUTHORIZED']],
  ];
  const start = { kind: 'first', deviceName: 'Phone' };
  for (const [what, way, answer] of refused)
    t.deepEqual(codeOf(await device('POST', C, start, way)), answer, what);
  // Issue 394: nor does anybody else hear what a device compares (`sees`).
  for (const [what, way, answer] of refused) {
    if (what === 'no page') continue; // as a browser reads from its own
    const read = await device('GET', '/api/device', undefined, way);
    t.deepEqual(codeOf(read), answer, `${what}, reading`);
    t.notOk(/sees|keyId|links/.test(JSON.stringify(read.json)), 'and no word');
  }
  const viewer = await call('POST', '/api/approvals/credentials', {
    ...act,
    kind: 'viewer',
    fullName: 'Vy Viewer',
  });
  t.deepEqual(
    codeOf(
      await device('GET', '/api/device', undefined, {
        token: viewer.json.token,
      })
    ),
    [403, 'VIEWER_NOT_ALLOWED']
  );

  const page = await device('GET', '/', undefined, { token: null });
  t.equal(page.headers['x-frame-options'], 'DENY');
  const { status, json } = await device('GET', '/api/device');
  t.equal(status, 200, JSON.stringify(json).slice(0, 200));
  t.deepEqual(
    [json.registered, json.passkeys, json.damaged, json.company.name],
    [false, [], null, 'Synthetic Listener Co']
  );
  const { record, links, code, rules, keyId } = json.sees;
  t.deepEqual(
    [record, links, code, rules],
    [null, [], null, { state: 'none' }]
  );
  t.match(keyId, /^[0-9a-f]{16}$/, 'the key’s id, never the key');
});

test('360: the list is looked at for each request', async (t) => {
  // A web server keeps its connections open.
  const { port, certificate } = running!.approvals!;
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
  let connections = 0;
  const get = () =>
    new Promise<number>((resolve, reject) => {
      const req = https.request(
        {
          ...{ host: '127.0.0.1', port, path: '/api/device', agent },
          ...{ ca: certificate!, servername: TLS_NAME },
          ...{ key: front.key, cert: front.cert },
          headers: { host: 'books.example', authorization: `Bearer ${OWNER}` },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode!));
        }
      );
      req.on('socket', () => (connections += req.reusedSocket ? 0 : 1));
      req.on('error', reject);
      req.end();
    });
  t.deepEqual([await get(), await get()], [200, 200]);
  t.equal(connections, 1, 'one connection for both');
  list.delete(front.fingerprint);
  t.equal(await get(), 403, 'its line is gone');
  t.equal(connections, 1, 'on that same connection');
  list.add(front.fingerprint);

  webServers = () => {
    throw new NoWebServersError('LIST_NOT_ROOTS', '/the/list');
  };
  t.equal(await get(), 403, 'the list no longer counts');
  t.deepEqual(
    [running!.approvals!.why, !!running!.approvals!.port],
    ['LIST_NOT_ROOTS', true]
  );
  const { listener } = (await call('GET', '/api/approvals/passkeys')).json;
  t.equal(listener.why, 'LIST_NOT_ROOTS');
  t.match(listener.problem, /^\/the\/list .* root/);
  webServers = () => list;
  t.equal(await get(), 200);
  t.equal(running!.approvals!.problem, null);
  agent.destroy();
});

test('360: a refusal comes before the body is read', async (t) => {
  const { port, certificate } = running!.approvals!;
  for (const [what, by, token] of [
    ['another web server', unset, OWNER],
    ['a wrong key', front, 'y'.repeat(40)],
  ] as const) {
    const status = await new Promise((resolve, reject) => {
      const req = https.request(
        {
          ...{ host: '127.0.0.1', port, method: 'POST', path: C, agent: false },
          ...{ ca: certificate!, servername: TLS_NAME },
          ...{ key: by.key, cert: by.cert },
          headers: {
            host: 'books.example',
            origin: BOOKS,
            authorization: `Bearer ${token}`,
            'content-length': 1000,
          },
        },
        (res) => {
          resolve(res.statusCode);
          req.destroy();
        }
      );
      req.on('error', reject);
      // One letter of a thousand: whoever waits for the rest never answers.
      req.write('{');
    });
    t.ok([401, 403].includes(status as number), `${what}: ${String(status)}`);
  }
});

test('360: who reads only after sending everything is told too', async (t) => {
  const { port, certificate } = running!.approvals!;
  const part = Buffer.alloc(64 * 1024, 'x');
  const parts = 48;
  for (const [what, by, token, status] of [
    ['another web server', unset, OWNER, '403'],
    ['a wrong key', front, 'y'.repeat(40), '401'],
  ] as const) {
    const socket = tls.connect({
      ...{ host: '127.0.0.1', port: port! },
      ...{ ca: certificate!, servername: TLS_NAME },
      ...{ key: by.key, cert: by.cert },
    });
    let broken = '';
    socket.on('error', (e: Error) => (broken = e.message));
    socket.pause();
    const write = (text: string | Buffer) =>
      new Promise<void>((done) => socket.write(text, () => done()));
    await write(
      `POST ${C} HTTP/1.1\r\nhost: books.example\r\norigin: ${BOOKS}\r\n` +
        `authorization: Bearer ${token}\r\ncontent-length: ${
          part.length * parts
        }\r\n\r\n`
    );
    for (let i = 0; i < parts && !broken; i++) await write(part);
    const said = await new Promise<string>((done) => {
      socket.on('data', (d) => done(String(d).slice(9, 12)));
      socket.on('close', () => done(`closed ${broken}`));
      socket.resume();
    });
    t.equal(said, status, what);
    socket.destroy();
  }
});

test('360: only the listed routes exist there', async (t) => {
  const listed = new Set(HANDED_ON.map(([m, p]) => `${m} ${p}`));
  const others = running!.router.routes.filter(
    ({ method, pattern }) => !listed.has(`${method} ${pattern}`)
  );
  t.ok(others.length > 100, `${others.length} others`);
  const there: string[] = [];
  for (const { method, pattern } of others) {
    const p = pattern.replace(/:[a-zA-Z0-9]+/g, 'x');
    const { status } = await device(
      method,
      p,
      method === 'GET' ? undefined : {}
    );
    if (![404, 405].includes(status)) there.push(`${method} ${pattern}`);
  }
  // Issue 414 U3.2a: the sign-in page's first question has an answer of its
  // own there (passkeyListener.ts, phoneSignInHelp), never the computer's.
  t.deepEqual(there, ['GET /api/sign-in-help'], 'none of them, but that one');
  const help = await device('GET', '/api/sign-in-help');
  t.deepEqual(
    help.json,
    {
      mode: 'source',
      tokenFile: null,
      fromEnv: false,
      setup: null,
      platform: '',
      password: true,
    },
    'there: no file, no platform; a password first'
  );
  const here = await call('GET', '/api/sign-in-help');
  t.equal(here.json.platform, process.platform, 'the computer says its own');
  // By hand, so that whoever hands on one more says so here too.
  t.deepEqual([...listed].sort(), [
    'GET /',
    'GET /api/approvals',
    'GET /api/approvals/:id',
    'GET /api/approvals/credentials',
    'GET /api/approvals/settings',
    'GET /api/approvals/whoami',
    'GET /api/my-sign-in/waiting',
    'GET /api/session',
    'GET /api/view/company',
    'GET /api/view/document/:schemaName/:name',
    'GET /api/view/source-file/:sha256',
    'GET /api/view/sources/:schemaName/:name',
    'GET /assets/:file',
    'POST /api/approvals/:id/decide',
    'POST /api/approvals/:id/money',
    'POST /api/approvals/:id/withdraw',
    'POST /api/approvals/changes/discard',
    'POST /api/my-sign-in/sign-out',
    'POST /api/my-sign-in/waiting/sign-out',
    'POST /api/sign-in',
  ]);
});

test('360: what the pages there read answers as on the main port', async (t) => {
  for (const p of [
    '/api/approvals/settings',
    '/api/approvals/credentials',
    '/api/approvals/whoami',
    '/api/view/company',
  ]) {
    const there = await device('GET', p);
    t.equal(there.status, 200, p);
    t.deepEqual(there.json, (await call('GET', p)).json, 'the same');
  }
  const { device: says, ...rest } = (await device('GET', '/api/session')).json;
  t.equal(says, true, 'the page is told where it is');
  t.deepEqual(rest, (await call('GET', '/api/session')).json);
});

test('360: both ways in take their turn in one queue', async (t) => {
  const main = new Router();
  const beside = new Router(main);
  const order: string[] = [];
  const slow = main.enqueue('main', async () => {
    await new Promise((done) => setTimeout(done, 30));
    order.push('main');
  });
  const quick = beside.enqueue('main', async () => void order.push('device'));
  await Promise.all([slow, quick]);
  t.deepEqual(order, ['main', 'device']);
});

let phone: Device;
let code = '';
// Issue 414 U3.1 (Lead, 339177b3's S2-2): with passkeys on, no approver is
// made with a password; one made before waits. Made here, before the first.
const lan = { name: 'Lan Sample (synthetic)', signIn: '', browser: '' };
test('414 U3: an approver with a password, made before passkeys', async (t) => {
  const made = await call('POST', '/api/users', {
    ...act,
    kind: 'approver',
    fullName: lan.name,
  });
  t.equal(made.status, 201, `made: ${JSON.stringify(made.json).slice(0, 160)}`);
  lan.signIn = made.json.signIn;
  const inside = await call(
    'POST',
    '/api/sign-in',
    {
      name: lan.name,
      password: made.json.passphrase,
      newPassword: 'lanterns over the quiet harbour',
    },
    ''
  );
  lan.browser = inside.json?.token as string;
  t.ok(lan.browser, `signed in: ${JSON.stringify(inside.json).slice(0, 160)}`);
  const waits = await call(
    'GET',
    '/api/my-sign-in/waiting',
    undefined,
    lan.browser
  );
  t.deepEqual([waits.json?.waits, waits.json?.why], [true, 'tap'], 'it waits');
});

test('360: the first passkey, an approval and a change', async (t) => {
  const made = await first(t);
  [phone, code] = [made.phone, made.code];
  t.deepEqual(
    made.state.passkeys.map((p: Any) => [p.deviceName, p.counts, p.rpId]),
    [['Phone', true, 'books.example']]
  );
  const { name } = made.state.passkeys[0];
  t.notOk(JSON.stringify(made.state).includes(code), 'the code is shown once');

  const today = new Date().toISOString().slice(0, 10);
  const leaf = async (rootType: string) =>
    (
      (await companyFyo()!.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false } as Any,
        orderBy: 'name',
      })) as Any[]
    )[0].name as string;
  const draft = await tool('create_draft_journal_entry', {
    date: today,
    lines: [
      { account: await leaf('Expense'), debit: '5000' },
      { account: await leaf('Income'), credit: '5000' },
    ],
  });
  const asked = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  const id = asked.approval?.id ?? asked.id;
  t.ok(id, JSON.stringify(asked).slice(0, 200));
  const read = await device('GET', `/api/approvals/${id}`);
  t.equal(read.status, 200);
  t.deepEqual(
    ['content-security-policy', 'x-frame-options'].map((h) => read.headers[h]),
    ["frame-ancestors 'none'", 'DENY'],
    'never inside another page'
  );
  // Task small75: a page says which notes it showed, or the device isn't asked.
  const { notesShown } = read.json.approval;
  const old = await device('POST', `/api/device/approvals/${id}/start`, {
    by: name,
    reason: 'checked on my phone',
  });
  t.deepEqual(
    [old.status, (old.json.error?.details ?? old.json.details)?.reason],
    [409, 'NOTES_NOT_SHOWN']
  );
  const start = await ok(t, 'start', `/api/device/approvals/${id}/start`, {
    by: name,
    reason: 'checked on my phone',
    notesShown,
  });
  t.equal(start.statement.approval, id);
  const wrong = await device(
    'POST',
    `/api/device/approvals/signed/${start.ceremony}`,
    { ...sign(start, new Device()), notesShown }
  );
  t.ok(wrong.status >= 400, "another device's signature");
  const done = await ok(
    t,
    'approve',
    `/api/device/approvals/signed/${start.ceremony}`,
    { ...sign(start, phone), notesShown }
  );
  t.deepEqual([done.id, done.status], [id, 'approved']);

  const waits = await set({ timeZone: 'Asia/Tokyo' });
  t.deepEqual([waits.status, waits.json.confirmOn], [202, BOOKS]);
  const { json } = await device('GET', '/api/device');
  t.deepEqual(
    json.changes.map((c: Any) => c.change),
    [waits.json.change]
  );
  const confirmed = await confirm(t, waits.json.change, phone);
  t.equal(confirmed.status, 200, JSON.stringify(confirmed.json).slice(0, 200));
  t.equal((await call('GET', SETTINGS)).json.settings.timeZone, 'Asia/Tokyo');
});

test('360: a named approver on their own device', async (t) => {
  const asked = await set({}, OWNER);
  t.notEqual(asked.status, 202, 'nothing asked for, nothing waits');
  const { json: waits } = await call('POST', '/api/approvals/credentials', {
    ...act,
    kind: 'approver',
    fullName: 'Mai (synthetic)',
  });
  t.equal(waits.waitsFor, 'passkey');
  const made = await confirm(t, waits.change, phone);
  const { token } = made.json;
  t.ok(token, 'the sign-in is shown on the device that confirmed it');
  const kept = await companyFyo()!.db.getAllRaw('ApproverChange', {
    fields: ['name', 'new', 'status'],
  });
  t.equal(kept.length, 2);
  t.notOk(JSON.stringify(kept).includes(token), 'and isn’t kept with it');

  const way = { token };
  const tablet = new Device();
  const add = await ok(t, 'add', C, { kind: 'add', deviceName: 'Tablet' }, way);
  const own = make(add, tablet);
  const there = await ok(t, 'made', `${C}/${add.ceremony}/created`, own, way);
  t.equal(there.next, 'wait');
  const seen = async (w?: Way) =>
    (await device('GET', '/api/device', undefined, w)).json.waiting.length;
  t.deepEqual([await seen(), await seen(way)], [1, 0], 'the owner lets it in');
  const back = await device(
    'POST',
    '/api/device/put-back',
    { reason: 'mine' },
    way
  );
  t.deepEqual(codeOf(back), [403, 'OWNER_ONLY']);
});

test('414 U3: an approver with a password decides nothing at the listener while passkeys are on', async (t) => {
  const leafOf = async (rootType: string) =>
    (
      (await companyFyo()!.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false } as Any,
        orderBy: 'name',
      })) as Any[]
    )[0].name as string;
  const { name, browser } = lan;
  const another = await call('POST', '/api/users', {
    ...act,
    kind: 'approver',
    fullName: 'Kim Sample (synthetic)',
  });
  // Issue 414 U3.2b: an approver with a password again, made on the owner's
  // device like any person; nothing is made before it.
  t.equal(
    another.status,
    202,
    `passkeys on: a new approver waits for the owner’s device (${JSON.stringify(
      another.json
    ).slice(0, 120)})`
  );
  const still = await call(
    'GET',
    '/api/my-sign-in/waiting',
    undefined,
    browser
  );
  t.deepEqual(
    [still.json?.waits, still.json?.why, still.json?.number],
    [true, 'peopleConfirmed', null],
    'passkeys on: the one from before waits, with no number'
  );

  const draft = await tool('create_draft_journal_entry', {
    date: new Date().toISOString().slice(0, 10),
    lines: [
      { account: await leafOf('Expense'), debit: '120' },
      { account: await leafOf('Income'), credit: '120' },
    ],
  });
  const asked = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  const id = (asked.approval?.id ?? asked.id) as string;
  const read = await device('GET', `/api/approvals/${id}`);
  const start = await device(
    'POST',
    `/api/device/approvals/${id}/start`,
    {
      by: name,
      reason: 'checked on my phone',
      notesShown: read.json?.approval?.notesShown,
    },
    { token: browser }
  );
  t.deepEqual(
    codeOf(start),
    [403, 'approver_not_confirmed'],
    `refused there: ${JSON.stringify(start.json).slice(0, 200)}`
  );
  const after = await call('GET', `/api/approvals/${id}`);
  t.equal(after.json?.approval?.status, 'pending', 'nothing decided');
});

test('360: a text where a list is expected, and other kinds', async (t) => {
  for (const body of [
    {},
    { kind: 'first' },
    { kind: 'nothing', deviceName: 'x' },
    { kind: 'constructor', deviceName: 'x' },
    { kind: ['add'], deviceName: 'x' },
    { kind: 'add', deviceName: { a: 1 } },
  ])
    t.equal((await device('POST', C, body)).status, 400, JSON.stringify(body));
  for (const step of ['typed', 'created', 'let-in', 'signed'])
    t.ok(
      (await device('POST', `${C}/nothing/${step}`, {})).status >= 400,
      step
    );
});

test('360: a new certificate locks nobody out', async (t) => {
  const mistyped = webServer().fingerprint;
  const wrong = await set({ approvalAddress: { certificate: mistyped } });
  t.equal(wrong.status, 202, 'it waits for the passkey');
  t.deepEqual(
    codeOf(await device('GET', '/api/device', undefined, { by: second })),
    [403, 'other_address'],
    'a proposal lets nobody in'
  );
  t.equal((await confirm(t, wrong.json.change, phone)).status, 200);
  t.equal(
    (await device('GET', '/api/device')).status,
    200,
    'the old one works'
  );

  const right = await set({
    approvalAddress: { certificate: second.fingerprint },
  });
  t.equal((await confirm(t, right.json.change, phone)).status, 200);
  const address = async (by: WebServer) =>
    (await device('GET', '/api/device', undefined, { by })).json.address;
  t.equal((await address(front)).oldCertificate, front.fingerprint);
  await device('GET', '/', undefined, { by: second, token: null });
  t.equal((await device('GET', '/api/device')).status, 200, 'until a sign-in');
  t.equal((await address(second)).oldCertificate, null, 'now it has ended');
  t.deepEqual(codeOf(await device('GET', '/api/device')), [
    403,
    'other_address',
  ]);
  const { actions } = (await call('GET', '/api/approvals/actions?limit=5'))
    .json;
  t.equal(actions[0].action, 'approval_certificate_used', 'and is recorded');

  const next = await set({
    approvalAddress: { certificate: front.fingerprint },
  });
  const by = { by: second };
  t.equal((await confirm(t, next.json.change, phone, {}, by)).status, 200);
  const end = await set({ approvalAddress: { endOldCertificate: true } });
  t.equal(end.status, 202);
  t.equal((await confirm(t, end.json.change, phone, {}, by)).status, 200);
  t.equal((await device('GET', '/api/device', undefined, by)).status, 403);
  t.equal((await device('GET', '/api/device')).status, 200, 'the new one only');
});

test('360: a new name needs the recovery code as well', async (t) => {
  const at = 'https://approve.example';
  const moved = await set({ approvalAddress: { origin: at } });
  t.equal(moved.status, 202);
  t.equal((await device('GET', '/', undefined, { at })).status, 403);
  const { json } = await device('GET', '/api/device');
  const by = json.passkeys[0].name;
  const start = `/api/device/changes/${moved.json.change}/start`;
  for (const typed of [undefined, 'no code', 5])
    t.deepEqual(codeOf(await device('POST', start, { by, typed })), [
      409,
      'NOT_A_CODE',
    ]);
  const done = await confirm(t, moved.json.change, phone, { typed: code });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  t.equal((await device('GET', '/api/device')).status, 403, 'the old name');

  const way = { at };
  const there = await device('GET', '/api/device', undefined, way);
  t.deepEqual(there.json.code, { endsAt: null }, "the code isn't used up");
  // The code registers a passkey, and lets nothing else through.
  const other = new Device();
  const add = { kind: 'add', deviceName: 'Other', typed: code };
  const asks = await ok(t, 'add', C, add, way);
  const made = `${C}/${asks.ceremony}/created`;
  const waits = await ok(t, 'add, made', made, make(asks, other, at), way);
  t.equal(waits.next, 'wait', 'with the code too, it waits for a passkey');

  const tablet = new Device();
  const begun = await ok(
    t,
    'the code there',
    C,
    { kind: 'recover', deviceName: 'Tablet', typed: code },
    way
  );
  const added = await ok(
    t,
    'made there',
    `${C}/${begun.ceremony}/created`,
    make(begun, tablet, at),
    way
  );
  t.equal(added.next, 'done');
  const back = await set({ timeZone: 'Asia/Seoul' });
  t.equal((await confirm(t, back.json.change, tablet, {}, way)).status, 200);
});

test('360: two companies through one listener', async (t) => {
  const made = await call('POST', '/api/companies', {
    id: 'acme',
    companyName: 'Synthetic Acme Co',
    country: 'Vietnam',
  });
  t.equal(made.status, 200);
  const folder = path.join(dir, 'a', 'companies', 'acme');
  const token = fs
    .readFileSync(path.join(folder, 'approver.token'), 'utf8')
    .trim();
  const acmes = webServer();
  list.add(acmes.fingerprint);
  const ACME = 'https://acme.example';
  const done = await set(
    { approvalAddress: { origin: ACME, certificate: acmes.fingerprint } },
    token
  );
  t.equal(done.status, 200);
  const main = 'https://approve.example';
  for (const [what, way, status] of [
    ['its own', { by: acmes, at: ACME, token }, 200],
    ["main's", { by: front, at: main, token: OWNER }, 200],
    ["main's owner by its way", { by: acmes, at: ACME, token: OWNER }, 403],
    ["its owner by main's way", { by: front, at: main, token }, 403],
    ["its address, main's web server", { by: front, at: ACME, token }, 403],
    ["main's address, its web server", { by: acmes, at: main, token }, 403],
  ] as [string, Way, number][])
    t.equal(
      (await device('GET', '/api/device', undefined, way)).status,
      status,
      what
    );
  const { state } = await first(t, { by: acmes, at: ACME, token });
  t.equal(state.company.id, 'acme');
  await running!.close();
});

test('360: a listener that cannot start stops nothing else', async (t) => {
  const taken = net.createServer();
  await new Promise<void>((d) => taken.listen(0, '127.0.0.1', () => d()));
  const { port } = taken.address() as net.AddressInfo;
  running = await startServer({
    ...config('b'),
    approvalListener: {
      host: '127.0.0.1',
      port,
      webServers: () => {
        throw new NoWebServersError('LIST_EMPTY', '/the/list');
      },
    },
  });
  t.equal(running.approvals!.why, 'LIST_EMPTY', 'a list comes first');
  await running.close();
  running = await startServer({
    ...config('b'),
    approvalListener: { host: '127.0.0.1', port, webServers: () => list },
  });
  t.equal(running.approvals!.why, 'PORT_TAKEN');
  const asked = passkeyRequired('x', { reason: 'NO_PASSKEY' });
  t.equal(asked.details?.pagesOff, true, 'turned on, and not running');
  t.match(
    String(running.approvals!.problem),
    /Another program holds the approval port\. Don't type your recovery code/
  );
  t.equal((await call('GET', SETTINGS)).status, 200, 'the books are open');
  await running.close();
  taken.close();

  const file = path.join(dir, 'b', TLS_FILE);
  fs.writeFileSync(file, 'not a key');
  running = await startServer(config('b'));
  t.match(String(running.approvals!.problem), /can't be read/);
  t.equal(fs.readFileSync(file, 'utf8'), 'not a key', 'never written over');
  t.equal((await call('GET', SETTINGS)).status, 200);
  await running.close();

  // As it is delivered: the one fixed file, which this machine hasn't got.
  if (!fs.existsSync(WEB_SERVERS_FILE)) {
    fs.unlinkSync(file);
    running = await startServer({
      ...config('b'),
      approvalListener: { host: '127.0.0.1', port: 0 },
    });
    const { why, port: up, problem } = running.approvals!;
    t.deepEqual(
      [why, up],
      [process.geteuid!() === 0 ? 'PACIOLI_IS_ROOT' : 'NO_LIST', null]
    );
    t.ok(String(problem).includes(WEB_SERVERS_FILE), String(problem));
  }
});

test('360: the recovery code is in no log', (t) => {
  for (const [k, real] of consoleWas) console[k] = real;
  t.ok(code && logged.length, 'the server did say something');
  const bare = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();
  t.notOk(logged.some((line) => bare(line).includes(bare(code))));
  t.end();
});

test('teardown', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
