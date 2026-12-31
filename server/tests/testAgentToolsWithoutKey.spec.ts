/**
 * Agent tools: who may use them without a key. A request that came through a
 * web server (utils/throughWebServer.ts) is not this computer's, whatever its
 * Host says: the agent tools need the agent's own key. At the computer,
 * nothing changes.
 *
 * Synthetic company in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { handleAgentToolsRequest } from 'agent-tools/http';
import { HOST } from 'server/config';
import {
  fromThisComputer,
  throughWebServer,
  WEB_SERVER_HEADERS,
} from 'utils/throughWebServer';

const OWNER = 'main-approver-token-for-tools-without-key-0123456789';
const AGENT = 'main-agent-token-for-tools-without-key-0123456789abcd';
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_SETUP_CLAIM_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-tools-no-key-'));
let running: RunningServer | null = null;

function ask(
  method: string,
  p: string,
  headers: Record<string, string>,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> }> {
  const url = new URL(running!.url);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: Number(url.port),
        method,
        path: p,
        headers: {
          host: url.host,
          ...(payload ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        agent: false,
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(text);
          } catch {
            /* not JSON */
          }
          resolve({ status: res.statusCode!, json });
        });
      }
    );
    req.on('error', reject);
    req.end(payload);
  });
}

let n = 0;
const write = (headers: Record<string, string>, name: string) =>
  ask('POST', '/api/agent-tools/create_party', headers, {
    agentId: 'no-key-test-agent',
    reason: 'synthetic',
    idempotencyKey: `no-key-${++n}`,
    name,
    role: 'Customer',
  });
/** The manifest: a read every agent makes first. */
const read = (headers: Record<string, string>) =>
  ask('GET', '/api/agent-tools', headers);

/** Each way a web server shows itself: every header, also empty or local. */
const THROUGH: [string, Record<string, string>][] = [
  ...WEB_SERVER_HEADERS.flatMap((h) => [
    [`${h}: (empty)`, { [h]: '' }] as [string, Record<string, string>],
    [
      `${h}: a local address`,
      {
        [h]:
          h === 'forwarded'
            ? 'for=127.0.0.1'
            : h === 'via'
            ? '1.1 localhost'
            : h === 'x-forwarded-proto'
            ? 'http'
            : h === 'x-forwarded-host'
            ? 'localhost'
            : h === 'x-forwarded-port'
            ? '80'
            : '127.0.0.1',
      },
    ] as [string, Record<string, string>],
  ]),
  [
    'x-forwarded-for: a visitor, then 127.0.0.1 last',
    { 'x-forwarded-for': '203.0.113.9, 127.0.0.1' },
  ],
  ['x-forwarded-server (any X-Forwarded-…)', { 'x-forwarded-server': '' }],
  [
    'several',
    {
      'x-forwarded-for': '203.0.113.9',
      forwarded: 'for=203.0.113.9',
      'x-real-ip': '203.0.113.9',
      via: '1.1 front',
    },
  ],
];
const UPGRADE = { connection: 'Upgrade', upgrade: 'websocket' };

test('throughWebServer: present is enough, what it says is never read', (t) => {
  t.equal(throughWebServer({ host: 'localhost:1' }), false, 'none: no');
  for (const [what, h] of THROUGH)
    t.equal(throughWebServer(h), true, `${what}: through a web server`);
  t.equal(
    throughWebServer({
      host: 'localhost:1',
      origin: 'http://localhost:1',
      'sec-fetch-site': 'same-origin',
      'user-agent': 'x',
      authorization: 'Bearer x',
      upgrade: 'websocket',
      connection: 'Upgrade',
    }),
    false,
    'what a browser, an agent or RealTimeX on the computer sends: no'
  );
  t.end();
});

test('agent tools without a key: at the computer as before; through a web server, only with the key', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'a', 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Tools Co', country: 'Vietnam' },
  });
  // A new company asks for the key from the start (issue 372): the owner
  // turns "Agents always need their key" off, as an older company has it.
  const off = await ask(
    'POST',
    '/api/agent-access/always',
    { authorization: `Bearer ${OWNER}` },
    {
      always: false,
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'synthetic, for a test',
    }
  );
  t.equal(off.status, 200, `the setting off: ${JSON.stringify(off.json)}`);
  // At the computer, "Agents always need their key" off: as today.
  const here = await read({});
  const madeHere = await write({}, 'Party At The Computer');
  const hereUp = await read(UPGRADE);
  t.deepEqual(
    [here.status, madeHere.status, hereUp.status],
    [200, 200, 200],
    'at the computer, no key: read, write and an Upgrade request answered (as before)'
  );
  for (const [what, h] of THROUGH)
    for (const [how, more] of [
      ['', {}],
      [' (Upgrade)', UPGRADE],
    ] as const) {
      const r = await read({ ...h, ...more });
      const w = await write({ ...h, ...more }, `Party ${n}`);
      const wrong = await read({
        ...h,
        ...more,
        authorization: 'Bearer not-the-agent-key',
      });
      t.deepEqual(
        [r.status, w.status, wrong.status, r.json.code],
        [401, 401, 401, 'UNAUTHORIZED'],
        `${what}${how}: no key and a wrong key refused, read and write`
      );
      const keyed = await read({
        ...h,
        ...more,
        authorization: `Bearer ${AGENT}`,
      });
      t.equal(keyed.status, 200, `${what}${how}: the agent's key answered`);
    }
  const words = (await read({ 'x-forwarded-for': '' })).json.error;
  t.ok(
    /through a web server.*agent's own token.*Connect your agent/s.test(
      String(words)
    ),
    `the words say why and what to do: ${words}`
  );
  // The same when the web server keeps its own name in Host, as Caddy does,
  // with or without a header of its own.
  const sent = "The token this call sent isn't it, or isn't any more";
  const ways: Record<string, string>[] = [
    { 'x-forwarded-for': '' },
    { 'x-forwarded-for': '203.0.113.7', host: 'books.example.com' },
    { host: 'books.example.com' },
  ];
  for (const h of ways) {
    const name = JSON.stringify(h);
    const none = await read(h);
    const wrong = await read({ ...h, authorization: 'Bearer not-the-key' });
    t.deepEqual(
      [none, wrong].map((r) => [
        ...[r.status, r.json.code, r.json.details],
        String(r.json.error).includes(sent),
      ]),
      [false, true].map((isSent) => [
        ...[401, 'UNAUTHORIZED', { reason: 'through_web_server' }],
        isSent,
      ]),
      `${name}: the reason, and a wrong key told apart from none`
    );
    const keyed = await read({ ...h, authorization: `Bearer ${AGENT}` });
    t.equal(keyed.status, 200, `${name}: the agent's key is answered`);
  }
  // Nothing was written through a web server without the key.
  const parties = (await getFyo().db.getAllRaw('Party', {
    fields: ['name'],
  })) as { name: string }[];
  t.deepEqual(
    parties.map((p) => p.name).filter((x) => x.startsWith('Party ')),
    ['Party At The Computer'],
    'only the party made at the computer exists'
  );
});

test('a socket from elsewhere: no keyless way, whatever the Host (core-dev, v0.4.94)', async (t) => {
  const table: [string | undefined, boolean][] = [
    [undefined, true],
    ['', false],
    ['127.0.0.1', true],
    ['127.3.4.5', true],
    ['::1', true],
    ['::ffff:127.0.0.1', true],
    ['192.0.2.9', false],
    ['::ffff:192.0.2.9', false],
    ['10.0.0.1', false],
    ['fe80::1', false],
    ['127.0.0.1.example', false],
  ];
  t.deepEqual(
    table.map(([a]) => fromThisComputer(a)),
    table.map(([, b]) => b),
    "this computer: 127.0.0.0/8, ::1, ::ffff:127.x; no socket (same process) counts as here, '' (a socket Node has no address for) doesn't"
  );
  t.equal(HOST, '127.0.0.1', 'the main listener binds 127.0.0.1 only');
  t.equal(
    new URL(running!.url).hostname,
    '127.0.0.1',
    "and the running server's address is loopback"
  );
  const options = { getFyo: () => getFyo(), token: AGENT };
  const at = (remoteAddress: string, authorization?: string) =>
    handleAgentToolsRequest(
      {
        method: 'GET',
        subpath: '',
        body: undefined,
        headers: {
          host: new URL(running!.url).host,
          ...(authorization ? { authorization } : {}),
        },
        remoteAddress,
      },
      options
    );
  t.deepEqual(
    [
      (await at('127.0.0.1')).status,
      (await at('::ffff:127.0.0.1')).status,
      (await at('192.0.2.9')).status,
      (await at('192.0.2.9', `Bearer ${AGENT}`)).status,
    ],
    [200, 200, 401, 200],
    'Host localhost, no headers: from this computer answered without a key; from elsewhere only with the key'
  );
  t.equal(
    (await at('')).status,
    401,
    'a closed socket names no address: only with the key'
  );
  // No request can show it (its answer goes nowhere): the source says that
  // both ways in pass '' and not undefined, which is a same-process call.
  for (const [file, socket] of [
    ['server/routes/agentTools.ts', 'ctx.req.socket.remoteAddress'],
    ['agent-tools/http.ts', 'req.socket?.remoteAddress'],
  ])
    t.ok(
      fs
        .readFileSync(path.join(__dirname, '..', '..', file), 'utf8')
        .includes(`remoteAddress: ${socket} ?? ''`),
      `${file}: a closed socket is ''`
    );
});

test('agent tools without a key: teardown', async () => {
  await running?.close();
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
