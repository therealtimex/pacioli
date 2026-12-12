/**
 * imac-fetch-reset: tests/harness/isolate.ts gives each request to this
 * computer a connection of its own (the global fetch, and http.request
 * through the global agent). The suite's clients and servers share one
 * process, so a request after a blocked event loop could otherwise go out on
 * a socket the server is closing ("fetch failed", ECONNRESET). Requests
 * elsewhere, and a caller's own connection header, are left as they are.
 */
import http from 'http';
import type net from 'net';
import test from 'tape';
import { isLoopback, noLoopbackKeepAlive, ownConnections } from './isolate';

type KeepingAgent = http.Agent & {
  keepSocketAlive(socket: net.Socket): boolean;
};

/** ownConnections over a fetch that only records what it was given. */
function recording() {
  const seen: { headers?: Headers; init?: RequestInit }[] = [];
  const base = (async (_input: unknown, init?: RequestInit) => {
    seen.push({
      headers:
        init?.headers === undefined ? undefined : new Headers(init.headers),
      init,
    });
    return new Response('{}');
  }) as typeof fetch;
  return { seen, fetch: ownConnections(base) };
}

test('isLoopback: this computer by name, IPv4 and IPv6, and nothing else', (t) => {
  for (const host of [
    '127.0.0.1',
    '127.0.0.2',
    'localhost',
    '::1',
    '[::1]',
    '::ffff:127.0.0.1',
  ])
    t.ok(isLoopback(host), host);
  for (const host of [
    'example.com',
    'localhost.example.com',
    '10.0.0.1',
    '192.168.1.2',
    '::ffff:10.0.0.1',
    '',
    undefined,
  ])
    t.notOk(isLoopback(host), `not ${String(host)}`);
  t.end();
});

test('ownConnections: a request to this computer asks for a connection of its own', async (t) => {
  const { seen, fetch } = recording();
  for (const url of [
    'http://127.0.0.1:9/a',
    'http://localhost:9/a',
    'http://[::1]:9/a',
  ])
    await fetch(url);
  // fetch takes a URL too; the repo's DOM types (RequestInfo) predate that.
  await fetch(new URL('http://127.0.0.1:9/u') as unknown as string);
  await fetch(
    new Request('http://127.0.0.1:9/r', {
      method: 'POST',
      body: '{}',
      headers: { 'x-pacioli': 'kept' },
    })
  );
  await fetch('http://127.0.0.1:9/i', { headers: { accept: 'text/plain' } });
  t.deepEqual(
    seen.map((s) => s.headers?.get('connection')),
    ['close', 'close', 'close', 'close', 'close', 'close'],
    'a string, a URL and a Request, by name, IPv4 and IPv6'
  );
  t.equal(
    seen[4].headers?.get('x-pacioli'),
    'kept',
    "a Request's own headers stay"
  );
  t.equal(
    seen[5].headers?.get('accept'),
    'text/plain',
    "the caller's headers stay"
  );
  t.end();
});

test("ownConnections: a request elsewhere, and a caller's own connection header, are left as they are", async (t) => {
  const { seen, fetch } = recording();
  const init = { headers: { accept: 'application/json' } };
  await fetch('https://example.com/a', init);
  await fetch('http://127.0.0.1:9/b', {
    headers: { connection: 'keep-alive' },
  });
  t.equal(seen[0].init, init, 'elsewhere: the same init, untouched');
  t.equal(
    seen[1].headers?.get('connection'),
    'keep-alive',
    "the caller's own header wins"
  );
  t.end();
});

test('noLoopbackKeepAlive: an agent keeps no socket to this computer, others as before', (t) => {
  const socket = (remoteAddress: string) =>
    ({
      remoteAddress,
      timeout: 0,
      setKeepAlive() {
        return this;
      },
      unref() {
        return this;
      },
      setTimeout() {
        return this;
      },
    } as unknown as net.Socket);
  const agent = noLoopbackKeepAlive(
    new http.Agent({ keepAlive: true })
  ) as KeepingAgent;
  t.equal(
    agent.keepSocketAlive(socket('127.0.0.1')),
    false,
    'not kept: 127.0.0.1'
  );
  t.equal(agent.keepSocketAlive(socket('::1')), false, 'not kept: ::1');
  t.equal(agent.keepSocketAlive(socket('10.0.0.1')), true, 'kept: elsewhere');
  agent.destroy();
  t.equal(
    (http.globalAgent as KeepingAgent).keepSocketAlive(socket('127.0.0.1')),
    false,
    'the global agent is set so by the harness'
  );
  t.end();
});

/** A server on this computer that counts its connections. */
async function server(keepAliveMs?: number) {
  let connections = 0;
  const s = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => res.end('{"ok":true}'));
  });
  if (keepAliveMs !== undefined)
    Object.assign(s, {
      keepAliveTimeout: keepAliveMs,
      keepAliveTimeoutBuffer: 0,
    });
  s.on('connection', () => connections++);
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  const { port } = s.address() as net.AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/x`,
    connections: () => connections,
    close: () =>
      new Promise<void>((resolve) => {
        // Node 18.2+; the repo's @types/node (17) predates it.
        (s as { closeAllConnections?: () => void }).closeAllConnections?.();
        s.close(() => resolve());
      }),
  };
}

/** http.request through the global agent, as the specs that use it do. */
const viaHttp = (url: string, method: string) =>
  new Promise<void>((resolve, reject) => {
    const req = http.request(url, { method }, (res) => {
      res.resume();
      res.on('end', resolve);
    });
    req.on('error', reject);
    req.end(method === 'POST' ? '{}' : undefined);
  });

const busy = (ms: number) => {
  const end = Date.now() + ms;
  while (Date.now() < end);
};

test("the suite's fetch and http.request: a connection per request to this computer", async (t) => {
  const srv = await server();
  for (let i = 0; i < 3; i++) await (await fetch(srv.url)).text();
  t.equal(srv.connections(), 3, 'fetch: 3 requests, 3 connections');
  for (let i = 0; i < 3; i++) await viaHttp(srv.url, 'GET');
  t.equal(srv.connections(), 6, 'http.request: 3 more requests, 3 more');
  await srv.close();
  t.end();
});

test("a request after the event loop was blocked past the server's keep-alive goes through", async (t) => {
  // The server closes an idle socket after 2 s, with no grace. Blocked for
  // 2.5 s, no timer runs, the server's or the client's: without a connection
  // of its own, http.request's POST goes out on the closing socket.
  const srv = await server(2000);
  await (await fetch(srv.url)).text();
  await viaHttp(srv.url, 'GET');
  busy(2500);
  const [viaFetch, viaRequest] = await Promise.allSettled([
    fetch(srv.url, { method: 'POST', body: '{}' }).then((r) => r.text()),
    viaHttp(srv.url, 'POST'),
  ]);
  const why = (r: PromiseSettledResult<unknown>) =>
    r.status === 'rejected'
      ? `: ${String((r.reason as Error)?.cause ?? r.reason)}`
      : '';
  t.equal(viaFetch.status, 'fulfilled', `fetch${why(viaFetch)}`);
  t.equal(viaRequest.status, 'fulfilled', `http.request${why(viaRequest)}`);
  t.equal(srv.connections(), 4, 'each request had its own connection');
  await srv.close();
  t.end();
});
