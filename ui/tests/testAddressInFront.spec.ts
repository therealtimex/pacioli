/**
 * Pacioli behind a web address that has a password of its own in front (a
 * cookie): the page's calls send it, and an answer of that address is never
 * taken for Pacioli's.
 *
 * Unit rows on ui/src/lib/api.ts: every call sends cookies to its own origin
 * only; what tells the address in front from Pacioli (its mark, a redirect,
 * a 401 or 407 that isn't Pacioli's own refusal, a page where JSON was asked);
 * Pacioli's own refusals still end a sign-in.
 *
 * Then the built page in each browser that is installed, through two fronts
 * of this spec, both https outside and http inside, under other names:
 * - "cloud": as a hosted computer's: its password's cookie, a 401 with its
 *   mark for a script and a redirect to its page for a page load, 403 for a
 *   request from another site; Host, Origin and Referer then rewritten to
 *   the computer's, X-Forwarded-* but -For taken away, its own cookie too;
 * - "plain": a web server under its own name, X-Forwarded-Proto set, a cookie
 *   gate whose 401 has no mark.
 * Walked: the owner's key, the first password made there, the name and
 * password, read, approve and post, a PDF seen and printed, the address's
 * password ending in the middle (said, nobody signed out, what was typed
 * kept), the password asked again after 15 minutes, signing out while the
 * address's password has ended. And the PDF frame at the computer's address
 * inside a page of another origin (as RealTimeX shows Pacioli): shown; with
 * one byte of pdf.js changed, or a message from another window, it runs
 * nothing.
 *
 * Synthetic company in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import http from 'http';
import https from 'https';
import net from 'net';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { newTlsPair, readTlsPair } from 'server/approvalTls';
import { setBackupAppRoot } from 'server/companyArchive';
import { getFyo } from 'server/core';
import test from 'tape';
import {
  createApi,
  fromAddressInFront,
  GATE_REFUSAL_HEADER,
  PAGE_CREDENTIALS,
} from '../src/lib/api';
import { ADDRESS_GATE, ApiError, isTokenRefusal } from '../src/lib/apiError';
import { noAnswerOf } from '../src/lib/noAnswer';
import { prebuilt } from './prebuilt';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const root = path.join(__dirname, '..', '..');

// ---------------------------------------------------------------------------
// Unit rows

const answer = (
  status: number,
  body: string | null,
  headers: Record<string, string> = {},
  more: { redirected?: boolean } = {}
): Response => {
  const res = new Response(body, { status, headers });
  if (more.redirected)
    Object.defineProperty(res, 'redirected', { value: true });
  return res;
};
const GATE_BODY = '{"error":"app_sign_in_required"}';
const JSON_TYPE = { 'content-type': 'application/json' };

test('address in front: every call of the page sends cookies to its own origin only', async (t) => {
  t.equal(PAGE_CREDENTIALS, 'same-origin');
  const asked: RequestInit[] = [];
  const api = createApi('', (async (_u: Any, init: Any) => {
    asked.push(init);
    return answer(
      200,
      '{"success":true,"created":true,"company":{}}',
      JSON_TYPE
    );
  }) as Any);
  await api.session('k').catch(() => undefined);
  await api.sourceFile('k', 'a'.repeat(64)).catch(() => undefined);
  await api.statementPdf('k', { party: 'P' }).catch(() => undefined);
  await api.createCompany('k', {}).catch(() => undefined);
  await api.pdfjsFile('pdf.min.mjs').catch(() => undefined);
  t.deepEqual(
    asked.map((a) => a.credentials),
    Array(5).fill('same-origin'),
    'call, sourceFile, viewPdf, createCompany and pdf.js for the frame: same-origin'
  );
  const source = fs.readFileSync(
    path.join(root, 'ui', 'src', 'lib', 'api.ts'),
    'utf8'
  );
  t.deepEqual(
    [
      [...source.matchAll(/^\s+credentials:\s*(\S+),$/gm)].map((m) => m[1]),
      /'(?:include|omit)'/.test(source),
      (source.match(/\bfetchImpl\(/g) ?? []).length,
    ],
    [Array(5).fill('PAGE_CREDENTIALS'), false, 5],
    "api.ts: one constant at each of its five fetches, never 'include' or 'omit'"
  );
  t.end();
});

test('the PDF frame’s own SHA-256 (no crypto.subtle at plain http) is node’s', async (t) => {
  const js = fs.readFileSync(
    path.join(root, 'ui', 'pdf-frame', 'pdf-frame.js'),
    'utf8'
  );
  const from = js.indexOf('  var K = [');
  const to = js.indexOf('  function digest(');
  t.ok(from > 0 && to > from, 'its code found in pdf-frame.js');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const sha256 = new Function(`${js.slice(from, to)}; return sha256;`)() as (
    b: ArrayBuffer
  ) => ArrayBuffer;
  const hex = (b: ArrayBuffer) => Buffer.from(b).toString('hex');
  const ab = (b: Buffer) =>
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  t.equal(
    hex(sha256(ab(Buffer.from('abc')))),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'FIPS 180-4’s "abc"'
  );
  t.equal(
    hex(sha256(new ArrayBuffer(0))),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'nothing'
  );
  const { createHash, randomBytes } = await import('crypto');
  const sizes = [1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 70_001];
  const wrong = sizes.filter((n) => {
    const b = randomBytes(n);
    return hex(sha256(ab(b))) !== createHash('sha256').update(b).digest('hex');
  });
  t.deepEqual(wrong, [], `random bytes of ${sizes.join(', ')}: as node’s`);
  const dir = path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const b = fs.readFileSync(path.join(dir, f));
    t.equal(
      hex(sha256(ab(b))),
      createHash('sha256').update(b).digest('hex'),
      `${f}: as node’s`
    );
  }
  t.end();
});

test('address in front: what tells its answer from Pacioli’s', async (t) => {
  const rows: [string, Response, Record<string, unknown> | null, boolean][] = [
    [
      'a 401 with the gate’s mark',
      answer(401, GATE_BODY, { [GATE_REFUSAL_HEADER]: 'app_sign_in_required' }),
      JSON.parse(GATE_BODY),
      true,
    ],
    [
      'a 403 with the gate’s mark',
      answer(403, '{"error":"cross_site_refused"}', {
        [GATE_REFUSAL_HEADER]: 'cross_site_refused',
      }),
      { error: 'cross_site_refused' },
      true,
    ],
    [
      'a 401 without the mark, no code',
      answer(401, GATE_BODY),
      JSON.parse(GATE_BODY),
      true,
    ],
    ['a 401 without a body', answer(401, null), null, true],
    [
      'a 401 page',
      answer(401, '<p>sign in</p>', { 'content-type': 'text/html' }),
      null,
      true,
    ],
    ['a 407', answer(407, null), null, true],
    [
      'a redirect to a page',
      answer(
        200,
        '<p>sign in</p>',
        { 'content-type': 'text/html' },
        { redirected: true }
      ),
      null,
      true,
    ],
    [
      'a page where JSON was asked',
      answer(200, '<p>sign in</p>', {
        'content-type': 'text/html; charset=utf-8',
      }),
      null,
      true,
    ],
    [
      'Pacioli’s 401 { error: { code } }',
      answer(
        401,
        '{"error":{"code":"sign_in_ended","message":"x"}}',
        JSON_TYPE
      ),
      { error: { code: 'sign_in_ended', message: 'x' } },
      false,
    ],
    [
      'Pacioli’s 401 { success: false, code }',
      answer(
        401,
        '{"success":false,"error":"Invalid approver token.","code":"UNAUTHORIZED"}',
        JSON_TYPE
      ),
      {
        success: false,
        error: 'Invalid approver token.',
        code: 'UNAUTHORIZED',
      },
      false,
    ],
    [
      'Pacioli’s 403',
      answer(
        403,
        '{"success":false,"error":"no","code":"FORBIDDEN"}',
        JSON_TYPE
      ),
      { success: false, code: 'FORBIDDEN' },
      false,
    ],
    [
      'a 502 page of a web server in front (Pacioli restarting)',
      answer(502, '<html><body>Bad Gateway</body></html>', {
        'content-type': 'text/html',
      }),
      null,
      false,
    ],
    ['a 504 without a body', answer(504, null), null, false],
    [
      'a 429 page of a web server in front (asks to wait)',
      answer(429, '<html><body>Too Many Requests</body></html>', {
        'content-type': 'text/html',
      }),
      null,
      false,
    ],
    [
      'a 429 page with the gate’s mark',
      answer(429, '<p>slow down</p>', {
        'content-type': 'text/html',
        [GATE_REFUSAL_HEADER]: 'too_many',
      }),
      null,
      true,
    ],
    [
      'a 503 page with the gate’s mark',
      answer(503, '<p>later</p>', {
        'content-type': 'text/html',
        [GATE_REFUSAL_HEADER]: 'app_unavailable',
      }),
      null,
      true,
    ],
    [
      'a 200 page',
      answer(200, '<p>sign in</p>', { 'content-type': 'text/html' }),
      null,
      true,
    ],
    [
      'Pacioli’s 200',
      answer(200, '{"success":true}', JSON_TYPE),
      { success: true },
      false,
    ],
  ];
  for (const [what, res, json, inFront] of rows)
    t.equal(
      fromAddressInFront(res, json),
      inFront,
      `${what}: ${inFront ? 'the address in front' : 'Pacioli'}`
    );
  t.end();
});

test('address in front: its answer is said as its own, and ends no sign-in', async (t) => {
  const with_ = (res: () => Response) =>
    createApi('', (async () => res()) as Any);
  const gateAnswers: [string, () => Response][] = [
    [
      'marked 401',
      () =>
        answer(401, GATE_BODY, {
          [GATE_REFUSAL_HEADER]: 'app_sign_in_required',
          ...JSON_TYPE,
        }),
    ],
    ['unmarked 401', () => answer(401, GATE_BODY, JSON_TYPE)],
    [
      'a page with 200',
      () =>
        answer(200, '<!doctype html><p>sign in</p>', {
          'content-type': 'text/html',
        }),
    ],
    [
      'a redirect',
      () => answer(200, '{"success":true}', JSON_TYPE, { redirected: true }),
    ],
  ];
  for (const [what, res] of gateAnswers) {
    const err = await with_(res)
      .session('k')
      .then(
        () => null,
        (e: unknown) => e
      );
    t.ok(
      err instanceof ApiError && err.code === ADDRESS_GATE,
      `${what}: ADDRESS_GATE, never a good answer`
    );
    t.notOk(
      err instanceof ApiError && isTokenRefusal(err),
      `${what}: no refused key`
    );
  }
  // A web server's 5xx page while Pacioli restarts: no answer from Pacioli,
  // as before (noAnswerOf, and leave.ts asks again after 0.5, 1 and 2 s).
  for (const status of [502, 503, 504]) {
    const down = await with_(() =>
      answer(status, '<html><body>down</body></html>', {
        'content-type': 'text/html',
      })
    )
      .session('k')
      .then(
        () => null,
        (e: unknown) => e
      );
    t.deepEqual(
      [
        down instanceof ApiError && down.code,
        down instanceof ApiError && noAnswerOf(down),
        down instanceof ApiError && isTokenRefusal(down),
      ],
      [String(status), true, false],
      `a ${status} page without the mark: no answer from Pacioli, asked again; never the address's password`
    );
  }
  // A web server's 429 page (it asks to wait): Pacioli's own "wait" as
  // before (leave.ts asks again), never the address's password.
  const wait = await with_(() =>
    answer(429, '<html><body>Too Many Requests</body></html>', {
      'content-type': 'text/html',
    })
  )
    .session('k')
    .then(
      () => null,
      (e: unknown) => e
    );
  t.deepEqual(
    [
      wait instanceof ApiError && wait.status,
      wait instanceof ApiError && wait.code === ADDRESS_GATE,
      wait instanceof ApiError && isTokenRefusal(wait),
    ],
    [429, false, false],
    "a 429 page without the mark: asked to wait, never the address's password"
  );
  const own = await with_(() =>
    answer(
      401,
      '{"success":false,"error":"Invalid approver token.","code":"UNAUTHORIZED"}',
      JSON_TYPE
    )
  )
    .session('k')
    .then(
      () => null,
      (e: unknown) => e
    );
  t.ok(
    own instanceof ApiError &&
      own.code === 'UNAUTHORIZED' &&
      isTokenRefusal(own),
    'Pacioli’s own 401: a refused key, as before'
  );
  // A source file may be a page of the owner's: only the mark, a redirect or
  // a 401 tell the address in front there.
  const page = await with_(() =>
    answer(200, '<p>an owner’s page</p>', { 'content-type': 'text/html' })
  ).sourceFile('k', 'a'.repeat(64));
  t.equal(
    page.mediaType,
    'text/html',
    'a source file that is a page: its bytes'
  );
  const redirected = await with_(() =>
    answer(
      200,
      '<p>sign in</p>',
      { 'content-type': 'text/html' },
      { redirected: true }
    )
  )
    .sourceFile('k', 'a'.repeat(64))
    .then(
      () => null,
      (e: unknown) => e
    );
  t.ok(
    redirected instanceof ApiError && redirected.code === ADDRESS_GATE,
    'a source file by a redirect: the address in front'
  );
  t.end();
});

// ---------------------------------------------------------------------------
// The built page through the fronts

const OWNER = 'main-approver-token-for-address-in-front-0123456789';
const AGENT = 'main-agent-token-for-address-in-front-0123456789abcd';
const PASSWORD = 'lanterns over the quiet harbour';
const OWNER_NAME = 'Sample Owner';
const CLOUD = 'app--books.cloud.example';
const PLAIN = 'books.other.example';
/** A plain http address in a company's own network (no crypto.subtle there). */
const LAN = 'books.lan.example';
/** A web server whose password is the browser's own box (Basic). */
const BASIC = 'books.basic.example';
const BASIC_USER = { username: 'office', password: 'box-password-synthetic' };
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_UI_DIR',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-address-in-front-'));
const act = {
  approverId: OWNER_NAME,
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const shown = readTlsPair(newTlsPair())!;

let running: RunningServer | null = null;
const servers: net.Server[] = [];
const sockets = new Set<net.Socket>();
let proxyPort = 0;
let embedPort = 0;
/** Each front's password: open, or ended (as after "sign out all browsers"). */
const gate = { cloud: true, plain: true };
const GATE_SECRET = 'gate-cookie-synthetic-0123456789';
/** What reached Pacioli through the cloud front, for the rows on headers. */
const reached: http.IncomingHttpHeaders[] = [];

const listen = (server: net.Server): Promise<number> =>
  new Promise((done) => {
    servers.push(server);
    server.on('connection', (s: net.Socket) => {
      sockets.add(s);
      s.on('close', () => sockets.delete(s));
    });
    server.listen(0, '127.0.0.1', () =>
      done((server.address() as net.AddressInfo).port)
    );
  });

const hasCookie = (req: http.IncomingMessage, name: string) =>
  String(req.headers.cookie ?? '')
    .split(/;\s*/)
    .includes(`${name}=${GATE_SECRET}`);

function passOn(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  headers: http.OutgoingHttpHeaders,
  dropAnswer?: RegExp
) {
  const url = new URL(running!.url);
  const out = http.request(
    {
      host: '127.0.0.1',
      port: Number(url.port),
      method: req.method,
      path: req.url,
      headers,
      agent: false,
    },
    (a) => {
      const back: http.OutgoingHttpHeaders = {};
      for (const [k, v] of Object.entries(a.headers))
        if (!dropAnswer?.test(k)) back[k] = v;
      res.writeHead(a.statusCode!, back);
      a.pipe(res);
    }
  );
  out.on('error', () => res.destroy());
  req.pipe(out);
}

/** As a hosted computer's address: the gate, then the computer's web front. */
function cloudFront(): https.Server {
  return https.createServer(
    { key: shown.key, cert: shown.cert },
    (req, res) => {
      const cookie = '__Host-rtx_app';
      if (req.url?.startsWith('/__gate/in')) {
        res.writeHead(302, {
          location: '/',
          'set-cookie': `${cookie}=${GATE_SECRET}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        });
        return res.end();
      }
      const site = String(req.headers['sec-fetch-site'] ?? '');
      const mode = String(req.headers['sec-fetch-mode'] ?? '');
      const dest = String(req.headers['sec-fetch-dest'] ?? '');
      const accept = String(req.headers.accept ?? '');
      const page =
        dest === 'document' ||
        mode === 'navigate' ||
        ((dest === '' || dest === 'empty') &&
          accept.trimStart().toLowerCase().startsWith('text/html'));
      const refuse = (status: number, reason: string) => {
        req.resume();
        res.writeHead(status, {
          'content-type': 'application/json',
          [GATE_REFUSAL_HEADER]: reason,
        });
        res.end(JSON.stringify({ error: reason }));
      };
      if (!gate.cloud || !hasCookie(req, cookie)) {
        if (page && ['GET', 'HEAD'].includes(req.method ?? 'GET')) {
          req.resume();
          res.writeHead(302, { location: '/__gate/in' });
          return res.end();
        }
        return refuse(401, 'app_sign_in_required');
      }
      const own =
        !site ||
        site === 'same-origin' ||
        site === 'none' ||
        (mode === 'navigate' &&
          ['document', 'empty', ''].includes(dest) &&
          ['GET', 'HEAD'].includes(req.method ?? 'GET'));
      if (!own) return refuse(403, 'cross_site_refused');
      const local = `localhost:${new URL(running!.url).port}`;
      const outside = `https://${CLOUD}`;
      const headers: http.OutgoingHttpHeaders = {};
      for (const [k, v] of Object.entries(req.headers))
        if (
          !/^(?:x-realtimex-|x-rtx-|x-forwarded-(?!for$)|forwarded$|x-real-ip$)/.test(
            k
          )
        )
          headers[k] = v;
      headers.host = local;
      if (headers.origin === outside) headers.origin = `http://${local}`;
      if (
        typeof headers.referer === 'string' &&
        headers.referer.startsWith(`${outside}/`)
      )
        headers.referer = `http://${local}${headers.referer.slice(
          outside.length
        )}`;
      const kept = String(headers.cookie ?? '')
        .split(/;\s*/)
        .filter((c) => c && !/^__Host-rtx_/.test(c))
        .join('; ');
      if (kept) headers.cookie = kept;
      else delete headers.cookie;
      headers['x-forwarded-for'] = '203.0.113.7';
      reached.push(headers as http.IncomingHttpHeaders);
      passOn(req, res, headers, /^x-realtimex-gate-/);
    }
  );
}

/** A web server under its own name with a cookie gate of its own, unmarked. */
function plainFront(): https.Server {
  return https.createServer(
    { key: shown.key, cert: shown.cert },
    (req, res) => {
      if (req.url?.startsWith('/__in')) {
        res.writeHead(302, {
          location: '/',
          'set-cookie': `gate=${GATE_SECRET}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        });
        return res.end();
      }
      if (!gate.plain || !hasCookie(req, 'gate')) {
        req.resume();
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(GATE_BODY);
      }
      passOn(req, res, {
        ...req.headers,
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '203.0.113.8',
      });
    }
  );
}

/**
 * A web server whose password is the browser's own box: 401 with
 * WWW-Authenticate: Basic for every request whose Authorization isn't its
 * own (as nginx's auth_basic), then passed on as it came.
 */
function basicFront(): https.Server {
  const own = `Basic ${Buffer.from(
    `${BASIC_USER.username}:${BASIC_USER.password}`
  ).toString('base64')}`;
  return https.createServer(
    { key: shown.key, cert: shown.cert },
    (req, res) => {
      if (req.headers.authorization !== own) {
        req.resume();
        res.writeHead(401, {
          'www-authenticate': 'Basic realm="office"',
          'content-type': 'text/html',
        });
        return res.end('<html><body>401 Authorization Required</body></html>');
      }
      passOn(req, res, { ...req.headers, 'x-forwarded-proto': 'https' });
    }
  );
}

/** The browsers' way out: a tunnel to the server of that name. */
function proxy(to: Record<string, number>): http.Server {
  // Plain http to the network's own name, passed to Pacioli as a web server
  // there does by default (Host: Pacioli's own address).
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.hostname !== LAN) return void res.writeHead(403).end();
    const local = new URL(running!.url);
    const headers: http.OutgoingHttpHeaders = {
      ...req.headers,
      host: local.host,
    };
    delete headers['proxy-connection'];
    const out = http.request(
      {
        host: '127.0.0.1',
        port: Number(local.port),
        method: req.method,
        path: url.pathname + url.search,
        headers,
        agent: false,
      },
      (a) => {
        res.writeHead(a.statusCode!, a.headers);
        a.pipe(res);
      }
    );
    out.on('error', () => res.destroy());
    req.pipe(out);
  });
  server.on(
    'connect',
    (req: http.IncomingMessage, socket: net.Socket, head) => {
      const port = to[req.url ?? ''];
      if (!port) return void socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      const tunnel = net.connect(port, '127.0.0.1', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        tunnel.write(head);
        tunnel.pipe(socket);
        socket.pipe(tunnel);
      });
      sockets.add(tunnel);
      tunnel.on('close', () => sockets.delete(tunnel));
      tunnel.on('error', () => socket.destroy());
      socket.on('error', () => tunnel.destroy());
    }
  );
  return server;
}

async function call(method: string, p: string, body?: unknown, token = OWNER) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    json: (await res.json().catch(() => ({}))) as Any,
  };
}
let n = 0;
const tool = async (name: string, input: Record<string, unknown>) =>
  (
    await call(
      'POST',
      `/api/agent-tools/${name}`,
      {
        agentId: 'front-test-agent',
        reason: 'synthetic',
        idempotencyKey: `front-${Date.now()}-${++n}`,
        ...input,
      },
      AGENT
    )
  ).json;

const requests: Record<string, string> = {};

/** A journal entry and its request: the owner approves it, and it posts. */
async function request(t: Any, remark: string): Promise<string> {
  const fyo = getFyo();
  const leaf = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as { name: string }[];
  const cash = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, accountType: 'Cash' },
    limit: 1,
  })) as { name: string }[];
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-12-20',
    userRemark: remark,
    accounts: [
      { account: leaf[0].name, debit: fyo.pesa('12.00'), credit: fyo.pesa(0) },
      { account: cash[0].name, debit: fyo.pesa(0), credit: fyo.pesa('12.00') },
    ],
  });
  // The pages' own work may hold the company for a moment: the same draft
  // again, as an agent would.
  for (let tries = 1; ; tries++)
    try {
      await je.sync();
      break;
    } catch (error) {
      if (tries >= 20 || !/working on something else/.test(String(error)))
        throw error;
      await nap(250);
    }
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: je.name,
  });
  const id = String(req.approval?.id ?? req.result?.approval?.id ?? '');
  t.ok(
    id,
    `a request for ${remark}: ${id || JSON.stringify(req).slice(0, 200)}`
  );
  return id;
}

test('address in front: setup (the built page, the two fronts, a page of another origin)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const ui = path.join(dir, 'dist');
  prebuilt('ui', ui);
  process.env.PACIOLI_UI_DIR = ui;
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'a', 'pacioli.books.db'),
    newCompany: {
      companyName: 'Synthetic Address In Front Co',
      country: 'Vietnam',
    },
  });
  t.ok(running.url, 'Pacioli runs');
  const made = await tool('create_party', {
    name: 'Sample Buyer',
    role: 'Customer',
  });
  t.ok(!made.error, `a party: ${JSON.stringify(made).slice(0, 160)}`);
  // A request for each browser, made before any page works the company.
  for (const kind of ['chromium', 'firefox', 'webkit'])
    requests[kind] = await request(t, `front ${kind} approve`);
  const cloudPort = await listen(cloudFront());
  const plainPort = await listen(plainFront());
  const pacioliPort = Number(new URL(running.url).port);
  // As RealTimeX shows Pacioli: in a frame of a page of another origin.
  embedPort = await listen(
    http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(
        `<!doctype html><title>outer</title><iframe id="pacioli" style="width:1200px;height:900px" src="http://localhost:${pacioliPort}/${decodeURIComponent(
          (req.url ?? '/').slice(1)
        )}"></iframe>`
      );
    })
  );
  const basicPort = await listen(basicFront());
  proxyPort = await listen(
    proxy({
      [`${CLOUD}:443`]: cloudPort,
      [`${PLAIN}:443`]: plainPort,
      [`${BASIC}:443`]: basicPort,
    })
  );
});

const T = (id: string) => `[data-test=${id}]`;
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** For a row's message: printed, and false. */
function logged(line: string): false {
  console.log(line);
  return false;
}

/** Confirm in the approve dialog; if it never opens, what the page said. */
async function confirmSend(page: Any, kind: string) {
  try {
    await page.waitForSelector(T('confirm-send'), { timeout: 8000 });
  } catch (error) {
    console.log(
      `@NOCONFIRM ${kind} url=${page.url()} decide=${JSON.stringify(
        await page
          .locator(T('decide'))
          .innerText()
          .catch((e: Error) => e.message)
      )} buttons=${JSON.stringify(
        await page.$$eval('[data-test=approve]', (b: Any[]) =>
          b.map((x) => [x.disabled, x.offsetParent !== null, x.textContent])
        )
      )}`
    );
    throw error;
  }
  await page.click(T('confirm-send'));
}

/** The words the page shows, all of them. */
const said = (page: Any): Promise<string> =>
  page
    .locator('body')
    .innerText()
    .catch(() => '');
const signedIn = (page: Any): Promise<boolean> =>
  page.evaluate(() => !!sessionStorage.getItem('pacioli.approver.session'));

/**
 * After a press that opens a form, the page puts the focus in its first field
 * a moment later (lib/focusHeading.ts). Playwright types into whatever has the
 * focus: before that moment, the owner's password went into the name field in 8
 * of 2,939 tries, and the form stayed open.
 */
const focusIn = (page: Any, ids: string[]) =>
  page.waitForFunction(
    (wanted: string[]) => wanted.includes(document.activeElement?.id ?? ''),
    ids
  );

/**
 * The sign-in page. Signed out, Pacioli's page goes there by itself: with the
 * page open already, that is waited for. Opening the address it stands on
 * loads the page anew, and WebKit reports the reads that cuts off as errors
 * of the page.
 */
async function atSignIn(page: Any, base: string) {
  if (!page.url().startsWith(`${base}/`)) await page.goto(`${base}/#/signin`);
  await page.waitForFunction(() => /^#\/signin\b/.test(location.hash));
}

async function byKey(page: Any, base: string) {
  await atSignIn(page, base);
  await page.waitForSelector(
    `${T('token')}, ${T('signin-use-password')}, #signin-user`
  );
  if (
    !(await page
      .locator(T('token'))
      .isVisible()
      .catch(() => false))
  ) {
    const useKey = page.locator(T('signin-use-key'));
    if (await useKey.count()) {
      await useKey.first().click();
      await focusIn(page, ['signin-token']);
    }
  }
  await page.fill(T('token'), OWNER);
  if (await page.locator(T('name')).count())
    await page.fill(T('name'), OWNER_NAME);
  await page.locator(`${T('signin')} button[type=submit]`).click();
  await page.waitForSelector(T('nav'), { timeout: 15000 });
}

async function signOut(page: Any) {
  for (const b of await page.locator(T('account-button')).all())
    if (await b.isVisible()) {
      await b.click();
      break;
    }
  for (const b of await page.locator(T('signout')).all())
    if (await b.isVisible()) return b.click();
  throw new Error('no sign-out button');
}

async function byPassword(page: Any, base: string) {
  await atSignIn(page, base);
  await page.waitForSelector('#signin-user', { timeout: 15000 });
  await page.fill('#signin-user', OWNER_NAME);
  await page.fill('#signin-password', PASSWORD);
  await page.click(T('signin-password-submit'));
  await page.waitForSelector(T('nav'), { timeout: 15000 });
}

/** The statement's PDF in its frame: shown, and how. */
/**
 * pdf.js's lib as the page itself fetches it, and a way to serve the page
 * other bytes in its place. Fetched by the page: Playwright's route.fetch()
 * goes around the browser's proxy, so at the LAN name it failed and the row
 * read "error" whatever the check did (a planted fault stayed green).
 */
async function pdfjsLib(page: Any) {
  const PATH = '**/pdf-frame/pdfjs/pdf.min.mjs';
  const base64 = (await page.evaluate(async () => {
    const at = new URL('pdf-frame/pdfjs/pdf.min.mjs', location.href);
    const res = await fetch(at.href, { cache: 'no-store' });
    const bytes = new Uint8Array(await res.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      s += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
    return btoa(s);
  })) as string;
  const original = Buffer.from(base64, 'base64');
  const serve = async (body: Buffer) => {
    await page.unroute(PATH);
    await page.route(PATH, (route: Any) =>
      route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        headers: { 'cache-control': 'no-store' },
        body,
      })
    );
  };
  return {
    original,
    // A comment added: still valid code, so only the check can refuse it.
    changed: Buffer.concat([original, Buffer.from('\n// changed\n')]),
    serve,
    done: () => page.unroute(PATH),
  };
}

async function pdfShown(page: Any, base: string) {
  await page.goto(
    `${base}/#/statement?party=${encodeURIComponent('Sample Buyer')}`
  );
  await page.click(T('statement-pdf-view'), { timeout: 15000 });
  const frame = page.locator(T('source-pdf'));
  await page.waitForFunction(
    () => {
      const f = document.querySelector('[data-test=source-pdf]');
      return f && f.getAttribute('data-state') !== 'loading';
    },
    null,
    { timeout: 30000 }
  );
  return {
    state: await frame.getAttribute('data-state'),
    violations: await frame.getAttribute('data-violations'),
  };
}

for (const kind of ['chromium', 'firefox', 'webkit'] as const)
  test(`address in front: ${kind}`, async (t) => {
    const pw = await import('playwright');
    let browser: Any = null;
    try {
      browser = await pw[kind].launch({
        proxy: {
          server: `http://127.0.0.1:${proxyPort}`,
          bypass: '127.0.0.1,localhost',
        },
      });
    } catch (error) {
      // As testApprovalUi: only a browser that isn't installed is a skip; a
      // crash at launch stays a failure.
      if (!/Executable doesn't exist/i.test(String(error))) throw error;
      t.skip(
        `SKIP: no ${kind} on this host: the walk behind the fronts did not run`
      );
      return;
    }
    // At the computer itself: no proxy (Chromium sends even loopback
    // through a browser's proxy).
    const near = await pw[kind].launch();
    const errors: string[] = [];
    // The LAN page while the spec reloads it on purpose (pdf.js anew).
    let lanReloading = false;
    const open = async (
      way: 'cloud' | 'plain' | 'direct' | 'lan' | 'basic'
    ) => {
      const context = await (way === 'direct' ? near : browser).newContext({
        ...(way === 'basic' ? { httpCredentials: BASIC_USER } : {}),
        ignoreHTTPSErrors: true,
        viewport: { width: 1280, height: 900 },
      });
      await context.addInitScript(() => {
        (window as Any).print = () =>
          ((window as Any).__printed = ((window as Any).__printed ?? 0) + 1);
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      // The pages behind the fronts; at the computer (and at the LAN name,
      // pdf.js anew) the spec reloads on
      // purpose, and WebKit reports the reads it cut off.
      page.on('pageerror', (e: Error) =>
        way === 'direct' || (way === 'lan' && lanReloading)
          ? console.log(`@RELOAD-ERROR ${way} ${kind} ${e.message}`)
          : errors.push(`${way}: ${e.message}`)
      );
      page.on('framenavigated', (f: Any) => {
        if (f === page.mainFrame()) console.log(`@NAV ${way} ${f.url()}`);
      });
      page.on('response', (r: Any) => {
        if (r.status() >= 300)
          console.log(
            `@RES ${way} ${r.status()} ${r.request().method()} ${r.url()}`
          );
      });
      return { context, page };
    };
    const cloud = `https://${CLOUD}`;
    const plain = `https://${PLAIN}`;
    try {
      // -- The cloud address: as released, nothing; now, the owner's day.
      gate.cloud = true;
      const { context, page } = await open('cloud');
      await page.goto(`${cloud}/`);
      t.ok(
        page.url().startsWith(`${cloud}/`),
        `${kind}: the gate's page load came back to Pacioli's page`
      );
      await byKey(page, cloud);
      t.ok(
        await signedIn(page),
        `${kind}: the owner key signs in through the cloud address`
      );
      t.ok(
        reached.every(
          (h) =>
            h.host?.startsWith('localhost:') &&
            !h['x-forwarded-proto'] &&
            !/__Host-rtx_/.test(String(h.cookie ?? ''))
        ),
        `${kind}: Pacioli saw the computer's Host, no X-Forwarded-Proto and none of the gate's cookies`
      );

      // The first password, made there.
      await page.goto(`${cloud}/#/settings/sign-ins`);
      await page.click(T('owner-account-open'));
      await focusIn(page, ['owner-account-name', 'owner-password']);
      if (await page.locator('#owner-account-name').count())
        await page.fill('#owner-account-name', OWNER_NAME);
      await page.fill('#owner-password', PASSWORD);
      await page.click(T('owner-account-save'));
      await page.waitForFunction(
        () => !document.querySelector('[data-test=owner-account-form]'),
        null,
        { timeout: 15000 }
      );
      t.notOk(
        /couldn’t|error/i.test(
          await page
            .locator(T('owner-account-error'))
            .innerText()
            .catch(() => '')
        ),
        `${kind}: the owner's first password made behind the gate`
      );
      await signOut(page);
      await page.waitForSelector('#signin-user, [data-test=token]');
      await byPassword(page, cloud);
      t.ok(
        await signedIn(page),
        `${kind}: name and password sign in through the cloud address`
      );

      // Read, approve and post.
      const id = requests[kind];
      await page.goto(`${cloud}/#/a/${id}`);
      await page.waitForSelector(T('decide'));
      await page.fill(T('reason'), 'checked (synthetic)');
      // The gate's password ends now: said, nobody signed out, the reason kept.
      // Twice: at the press (the page reads the request again first), and
      // at Confirm (the decision itself).
      const gateSaid = async (when: string) => {
        await nap(1500);
        const words = await said(page);
        t.ok(
          /asks for its own password/.test(words) ||
            logged(`@WORDS ${kind} ${words.slice(0, 3000)}`),
          `${kind} ${when}: the address in front's own words, not "key refused"`
        );
        t.notOk(
          /key was refused|sign in again|couldn’t be checked|couldn't be checked/i.test(
            words
          ),
          `${kind} ${when}: nothing said of a refused key or an unchecked warning`
        );
        t.ok(await signedIn(page), `${kind} ${when}: still signed in`);
        t.equal(
          await page.inputValue(T('reason')).catch(() => ''),
          'checked (synthetic)',
          `${kind} ${when}: what was typed is still there`
        );
        t.ok(
          page.url().includes(`/a/${id}`),
          `${kind} ${when}: still on the request`
        );
      };
      gate.cloud = false;
      await page.click(T('approve'));
      await gateSaid('at the press');
      t.equal(
        await page.locator(T('confirm-send')).count(),
        0,
        `${kind} at the press: nothing to confirm, nothing sent`
      );
      gate.cloud = true;
      await page.click(T('approve'));
      await page.waitForSelector(T('confirm-send'));
      gate.cloud = false;
      await page.click(T('confirm-send'));
      await gateSaid('at Confirm');
      t.equal(
        (await call('GET', `/api/approvals/${id}`)).json.approval?.status,
        'pending',
        `${kind} at Confirm: nothing reached Pacioli`
      );
      gate.cloud = true;
      // The confirmation stays open with the words: Confirm again.
      if (!(await page.locator(T('confirm-send')).isVisible()))
        await page.click(T('approve'));
      await confirmSend(page, kind);
      await page.waitForSelector(T('decision-status'), { timeout: 20000 });
      const state = await call('GET', `/api/approvals/${id}`);
      t.equal(
        state.json.approval?.status ?? state.json.status,
        'approved',
        `${kind}: approved once the address's password is back`
      );

      // A PDF, seen and printed.
      const pdf = await pdfShown(page, cloud);
      t.deepEqual(
        pdf,
        { state: 'shown', violations: '0' },
        `${kind}: the statement's PDF shown through the cloud address, no CSP violation`
      );
      await page.click(T('statement-pdf-print'));
      await page.waitForSelector(T('print-page'), {
        state: 'attached',
        timeout: 30000,
      });
      t.ok(
        (await page.locator(T('print-page')).count()) > 0,
        `${kind}: printed (its pages drawn)`
      );

      // Fifteen minutes on: the password again, through the gate.
      const realNow = Date.now;
      Date.now = () => realNow() + 16 * 60_000;
      try {
        await page.goto(`${cloud}/#/agent-key`);
        await page.click(T('agent-key-show'));
        await page.fill(
          T('agent-key-reason'),
          'to connect an agent (synthetic)'
        );
        await page.click(T('agent-key-send'));
        await page.waitForSelector(T('password-again'), { timeout: 15000 });
        await focusIn(page, ['password-again-now']);
        await page.fill('#password-again-now', PASSWORD);
        // The question opens over the agent key's own dialog (v0.4.91 had
        // it under, so a click never reached it): clicked, as a person does.
        const onTop = await page.evaluate(() => {
          const b = document.querySelector(
            '[data-test=password-again-yes]'
          ) as HTMLElement;
          const r = b.getBoundingClientRect();
          const at = document.elementFromPoint(
            r.x + r.width / 2,
            r.y + r.height / 2
          );
          return at === b || b.contains(at);
        });
        t.ok(
          onTop,
          `${kind}: the password question is on top of the page's dialog`
        );
        await page.click(T('password-again-yes'), { timeout: 5000 });
        await page.waitForSelector(T('agent-key-token'), { timeout: 15000 });
        t.pass(`${kind}: the password asked again after 15 minutes, and taken`);
      } finally {
        Date.now = realNow;
      }

      // Signing out while the address's password has ended.
      gate.cloud = false;
      await signOut(page);
      await page.waitForSelector(T('sign-out-untold'), { timeout: 20000 });
      t.ok(
        await page.locator(T('sign-out-in-front')).isVisible(),
        `${kind}: the sign-out says the address in front kept it from Pacioli`
      );
      gate.cloud = true;
      await page.click(T('sign-out-again'));
      await page.waitForSelector(T('sign-out-told'), { timeout: 20000 });
      t.pass(
        `${kind}: with its password back, Sign out again ends it in Pacioli`
      );
      await context.close();

      // -- A plain web server with an unmarked cookie gate.
      gate.plain = true;
      const plainOne = await open('plain');
      await plainOne.page.goto(`${plain}/__in`);
      await byKey(plainOne.page, plain);
      t.ok(
        await signedIn(plainOne.page),
        `${kind}: the owner key through a plain web server`
      );
      t.deepEqual(
        await pdfShown(plainOne.page, plain),
        { state: 'shown', violations: '0' },
        `${kind}: a PDF there`
      );
      gate.plain = false;
      await plainOne.page
        .goto(`${plain}/#/settings/sign-ins`)
        .catch(() => undefined);
      await nap(2000);
      t.notOk(
        /key was refused/i.test(await said(plainOne.page)),
        `${kind}: an unmarked 401 isn't a refused key`
      );
      t.ok(await signedIn(plainOne.page), `${kind}: still signed in`);
      gate.plain = true;
      await plainOne.context.close();

      // -- A plain http address in the company's own network: no
      // crypto.subtle there, the frame's own SHA-256 checks pdf.js.
      const lan = await open('lan');
      await byKey(lan.page, `http://${LAN}`);
      t.deepEqual(
        await lan.page.evaluate(() => [
          window.isSecureContext,
          Boolean(window.crypto && window.crypto.subtle),
        ]),
        [false, false],
        `${kind}: at http://${LAN} the page has no crypto.subtle (the condition)`
      );
      t.deepEqual(
        await pdfShown(lan.page, `http://${LAN}`),
        { state: 'shown', violations: '0' },
        `${kind}: a PDF shown at a plain http address under another name`
      );
      // There too, a changed pdf.js runs nothing (339177b3's S4 1:
      // the frame's own SHA-256 is no skipped check).
      // pdf.js is kept per page load: a new load each time (the session
      // stays, it is the tab's) so the served file is the one fetched.
      const lanLib = await pdfjsLib(lan.page);
      lanReloading = true;
      await lanLib.serve(lanLib.original);
      await lan.page.reload();
      t.equal(
        (await pdfShown(lan.page, `http://${LAN}`)).state,
        'shown',
        `${kind}: at http://${LAN} pdf.js served unchanged by the test: shown (the control: the refusal below is the check's)`
      );
      await lanLib.serve(lanLib.changed);
      await lan.page.reload();
      const lanChanged = await pdfShown(lan.page, `http://${LAN}`);
      t.deepEqual(
        [
          lanChanged.state,
          await lan.page.locator(T('pdf-not-started')).isVisible(),
        ],
        ['error', true],
        `${kind}: at http://${LAN} a changed pdf.js isn't run either (Save stays)`
      );
      await lanLib.done();
      lanReloading = false;
      await lan.context.close();

      // -- The browser's own password box (Basic): tried, a known limit.
      // Playwright answers the box as the person would, rightly.
      if (kind === 'chromium') {
        const box = await open('basic');
        await box.page.goto(`https://${BASIC}/#/signin`);
        const loaded = await box.page
          .waitForSelector(`${T('token')}, #signin-user`, { timeout: 15000 })
          .then(
            () => true,
            () => false
          );
        console.log(`@BASIC page loaded: ${loaded}`);
        let byKeyIn = false;
        let pw = false;
        if (loaded) {
          byKeyIn = await byKey(box.page, `https://${BASIC}`).then(
            () => true,
            () => false
          );
          console.log(
            `@BASIC key: signed in ${byKeyIn}; words: ${(await said(box.page))
              .replace(/\s+/g, ' ')
              .slice(0, 600)}`
          );
          pw = await byPassword(box.page, `https://${BASIC}`).then(
            () => true,
            () => false
          );
          console.log(
            `@BASIC password: signed in ${pw}; words: ${(await said(box.page))
              .replace(/\s+/g, ' ')
              .slice(0, 600)}`
          );
        }
        t.deepEqual(
          [loaded, byKeyIn, pw],
          [true, false, false],
          `${kind}: the browser's own password box: the page loads, but no sign-in, by key or by password (a known limit, said in the release's texts)`
        );
        await box.context.close();
      }

      // -- At the computer, inside a page of another origin.
      const direct = await open('direct');
      await byKey(direct.page, running!.url.replace(/\/$/, ''));
      const session = await direct.page.evaluate(() =>
        sessionStorage.getItem('pacioli.approver.session')
      );
      const outer = await near.newContext({
        viewport: { width: 1280, height: 1000 },
      });
      await outer.addInitScript((s: string) => {
        if (location.hostname === 'localhost')
          sessionStorage.setItem('pacioli.approver.session', s);
      }, session);
      const op = await outer.newPage();
      await op.goto(
        `http://127.0.0.1:${embedPort}/${encodeURIComponent(
          `#/statement?party=Sample Buyer`
        )}`
      );
      const inner = op.frameLocator('#pacioli');
      await inner.locator(T('statement-pdf-view')).click({ timeout: 20000 });
      await op.waitForTimeout(500);
      const innerFrame = op
        .frames()
        .find((f: Any) => f.url().startsWith('http://localhost'));
      await innerFrame!.waitForFunction(
        () =>
          document
            .querySelector('[data-test=source-pdf]')
            ?.getAttribute('data-state') !== 'loading',
        null,
        { timeout: 30000 }
      );
      t.equal(
        await inner.locator(T('source-pdf')).getAttribute('data-state'),
        'shown',
        `${kind}: a PDF in Pacioli shown inside a page of another origin`
      );
      await outer.close();

      // pdf.js changed (a comment added): nothing runs, Save is offered.
      const directBase = running!.url.replace(/\/$/, '');
      // On the statement before the first reload, as at the LAN name: a page
      // that loads at #/ opens its own first page, and that could come after
      // the address asked for next.
      await direct.page.goto(
        `${directBase}/#/statement?party=${encodeURIComponent('Sample Buyer')}`
      );
      await direct.page.waitForSelector(T('statement-pdf-view'));
      const lib = await pdfjsLib(direct.page);
      await lib.serve(lib.original);
      await direct.page.reload();
      t.equal(
        (await pdfShown(direct.page, directBase)).state,
        'shown',
        `${kind}: pdf.js served unchanged by the test: shown (the control)`
      );
      await lib.serve(lib.changed);
      await direct.page.reload();
      const changed = await pdfShown(direct.page, directBase);
      t.equal(changed.state, 'error', `${kind}: a changed pdf.js isn't run`);
      t.ok(
        await direct.page.locator(T('pdf-not-started')).isVisible(),
        `${kind}: the page says it can't be shown here (Save stays)`
      );
      await lib.done();

      // A message from another window: not taken, the page's own then is.
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => (release = r));
      await direct.page.route(
        '**/pdf-frame/pdfjs/pdf.worker.min.mjs',
        async (route: Any) => {
          await held;
          await route.continue();
        }
      );
      await direct.page.reload();
      await direct.page.goto(
        `${running!.url}#/statement?party=${encodeURIComponent('Sample Buyer')}`
      );
      await direct.page.click(T('statement-pdf-view'));
      await direct.page.waitForSelector(T('source-pdf'), { state: 'attached' });
      await nap(1500);
      await direct.page.evaluate(() => {
        const other = document.createElement('iframe');
        other.name = 'other';
        document.body.appendChild(other);
      });
      const otherFrame = await (
        await direct.page.$('iframe[name=other]')
      ).contentFrame();
      // Sent from the other window, with a PDF and code of its own.
      const foreign = await otherFrame
        .evaluate(() => {
          const target = (
            parent.document.querySelector(
              '[data-test=source-pdf]'
            ) as HTMLIFrameElement
          ).contentWindow!;
          const bytes = new TextEncoder().encode('%PDF-1.4 not ours');
          target.postMessage(
            {
              type: 'pdf',
              data: bytes.buffer,
              code: { lib: new ArrayBuffer(8), worker: new ArrayBuffer(8) },
              labels: {},
              mode: 'view',
            },
            '*'
          );
          return true;
        })
        .catch((e: Error) => e.message);
      release();
      await direct.page.waitForFunction(
        () =>
          document
            .querySelector('[data-test=source-pdf]')
            ?.getAttribute('data-state') !== 'loading',
        null,
        { timeout: 30000 }
      );
      t.equal(foreign, true, `${kind}: another window posted to the frame`);
      t.equal(
        await direct.page.locator(T('source-pdf')).getAttribute('data-state'),
        'shown',
        `${kind}: the frame took only the page's own message`
      );
      await direct.context.close();
      t.deepEqual(errors, [], `${kind}: no page error`);
    } finally {
      await browser.close();
      await near.close();
    }
  });

test('address in front: teardown', async () => {
  for (const s of sockets) s.destroy();
  for (const s of servers) await new Promise((r) => s.close(() => r(null)));
  await running?.close();
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
