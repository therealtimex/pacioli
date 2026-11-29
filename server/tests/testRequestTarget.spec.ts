/**
 * Hardening (verifier-2 r38 note): the router reads a request's path as a
 * path on this server (utils/requestTarget.ts). `//`, `//host/x`, `/\host`
 * and an over-long or malformed path get a 4xx, never a 500, the route never
 * depends on a host written into the path, and a 500 never echoes an
 * exception's text. Requests go over a raw socket, so no client normalises
 * the path first. Synthetic company, scratch folders.
 */
import fs from 'fs';
import http from 'http';
import net, { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { startServer, RunningServer } from 'server/app';
import { Router } from 'server/http';
import test from 'tape';
import { MAX_REQUEST_TARGET, parseRequestTarget } from 'utils/requestTarget';

const TOKEN = 'test-approver-token-request-target-0001';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-target-'));
const uiDir = path.join(tmp, 'ui');
for (const [rel, body] of [
  ['index.html', '<!doctype html><title>ui</title>'],
  ['assets/app-1234.js', 'console.log(1)'],
  ['pdf-frame/pdf-frame.html', '<!doctype html><title>frame</title>'],
  ['pdf-frame/pdfjs/pdf.min.mjs', 'export {}'],
]) {
  fs.mkdirSync(path.dirname(path.join(uiDir, rel)), { recursive: true });
  fs.writeFileSync(path.join(uiDir, rel), body);
}

let running: RunningServer | undefined;
let port = 0;

/** A raw request: the target exactly as written. */
function raw(
  target: string,
  headers: Record<string, string> = {},
  method = 'GET'
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let data = '';
    socket.on('data', (c) => (data += c.toString('utf8')));
    socket.on('error', reject);
    socket.on('end', () => {
      const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(data)?.[1] ?? 0);
      resolve({
        status,
        body: data.split('\r\n\r\n').slice(1).join('\r\n\r\n'),
      });
    });
    const extra = Object.entries(headers)
      .map(([k, v]) => `${k}: ${v}\r\n`)
      .join('');
    socket.write(
      `${method} ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${extra}${
        method === 'POST' ? 'Content-Length: 0\r\n' : ''
      }Connection: close\r\n\r\n`
    );
  });
}

test('parseRequestTarget: a path on this server, or a refusal', (t) => {
  const ok = parseRequestTarget('/api/view/company?x=1&q=a\\b');
  t.deepEqual(
    ok.ok && [ok.pathname, ok.query.get('x'), ok.query.get('q')],
    ['/api/view/company', '1', 'a\\b'],
    'an ordinary path; a backslash in the query is only data'
  );
  const cases: [string, number][] = [
    ['//', 404],
    ['//evil.example/x', 404],
    ['//evil.example/api/view/company', 404],
    ['/\\evil', 404],
    ['/\\evil.example/api/health', 404],
    ['///api/view/company', 404],
    ['http://evil.example/api/health', 404],
    ['*', 404],
    ['/' + 'a'.repeat(MAX_REQUEST_TARGET), 414],
  ];
  for (const [target, status] of cases) {
    const r = parseRequestTarget(target);
    t.equal(
      r.ok ? 200 : r.status,
      status,
      `${target.slice(0, 40)} → ${status}`
    );
  }
  const at = parseRequestTarget('/@evil.example/api/health');
  t.equal(
    at.ok && at.pathname,
    '/@evil.example/api/health',
    '"@" in the path stays in the path'
  );
  t.end();
});

test('a 500 does not echo the exception', async (t) => {
  const router = new Router();
  router.get('/boom', () => {
    throw new Error('secret detail /Users/someone/file.db');
  });
  const server = http.createServer((req, res) => void router.handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const res = await fetch(
    `http://127.0.0.1:${(server.address() as AddressInfo).port}/boom`
  );
  const body = await res.text();
  t.equal(res.status, 500, '500');
  t.notOk(
    /secret|someone|\bat \S+:\d+/.test(body),
    `no exception text or stack (${body})`
  );
  t.ok(/internal_error/.test(body), 'internal_error');
  await new Promise<void>((r) => server.close(() => r()));
  t.end();
});

test('server: start on a new temp DB', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  process.env.PACIOLI_UI_DIR = uiDir;
  running = await startServer({
    port: 0,
    dbPath: path.join(tmp, 'target.books.db'),
    newCompany: { companyName: 'Target Test Co', country: 'United States' },
  });
  port = Number(new URL(running.url).port);
  t.ok(port > 0, 'listening');
});

test('server: paths that name a host, or cannot be read, get a 4xx without a stack', async (t) => {
  const auth = { authorization: `Bearer ${TOKEN}` };
  const cases: [string, Record<string, string>, number, string?][] = [
    ['//', {}, 404],
    ['//evil.example/x', {}, 404],
    ['//evil.example/api/view/company', auth, 404],
    ['/\\evil', {}, 404],
    ['/\\evil.example/api/health', {}, 404],
    ['///api/view/company', {}, 404],
    ['///api/view/company', auth, 404],
    ['http://evil.example/api/health', {}, 404],
    ['/' + 'a'.repeat(MAX_REQUEST_TARGET + 10), {}, 414],
    ['/api/view/document/SalesInvoice/%E0%A4%A', auth, 400],
    ['/api/agent-tools/%E0%A4%A', {}, 400, 'POST'],
    ['//evil.example/api/agent-tools/get_setup_status', {}, 404, 'POST'],
  ];
  for (const [target, headers, status, method] of cases) {
    const r = await raw(target, headers, method);
    t.equal(
      r.status,
      status,
      `${method ?? 'GET'} ${target.slice(0, 45)}${
        headers.authorization ? ' (token)' : ''
      } → ${status}`
    );
    t.notOk(
      /TypeError|URIError|Invalid URL|URI malformed|\bat \S+:\d+/.test(r.body),
      '  no exception text or stack'
    );
    t.notOk(/Target Test Co/.test(r.body), '  no company data');
  }
});

test('server: ordinary routes are unchanged', async (t) => {
  t.equal((await raw('/api/health')).status, 200, '/api/health 200');
  t.equal(
    (await raw('/api/view/company')).status,
    401,
    '/api/view/company without the token: 401'
  );
  const company = await raw('/api/view/company', {
    authorization: `Bearer ${TOKEN}`,
  });
  t.deepEqual(
    [company.status, /Target Test Co/.test(company.body)],
    [200, true],
    'with the token: 200, the company'
  );
  t.equal(
    (await raw('/api/view/company/')).status,
    401,
    'a trailing slash still matches (401 without the token)'
  );
  t.equal((await raw('/')).status, 200, '/ 200');
  t.equal((await raw('/assets/app-1234.js')).status, 200, '/assets/<file> 200');
  t.equal(
    (await raw('/pdf-frame/pdf-frame.html')).status,
    200,
    '/pdf-frame/pdf-frame.html 200'
  );
  t.equal(
    (await raw('/pdf-frame/pdfjs/pdf.min.mjs')).status,
    200,
    '/pdf-frame/pdfjs/pdf.min.mjs 200'
  );
  t.equal((await raw('/api/health?x=1')).status, 200, 'a query string is fine');
  t.equal((await raw('/no/such/route')).status, 404, 'an unknown path: 404');
});

test('server: cleanup', async (t) => {
  await running?.close();
  delete process.env.PACIOLI_UI_DIR;
  t.pass('closed');
});
