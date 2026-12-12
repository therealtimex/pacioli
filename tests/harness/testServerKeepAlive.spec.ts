/**
 * imac-fetch-reset: tests/harness/isolate.ts has a server made in a test run
 * keep an idle connection for 10 minutes. The suite's clients and servers
 * share one process, so after a blocked event loop a request could otherwise
 * go out on a connection the server is closing ("fetch failed", ECONNRESET).
 * close() still ends what the server holds at once, and an answer the server
 * gives before it has read a large upload still reaches the client.
 */
import http from 'http';
import type net from 'net';
import test from 'tape';
import { TEST_KEEP_ALIVE_MS } from './isolate';

/** A server on this computer that counts its connections. */
async function server(handler?: http.RequestListener) {
  let connections = 0;
  const s = http.createServer(
    handler ??
      ((req, res) => {
        req.resume();
        req.on('end', () => res.end('{"ok":true}'));
      })
  );
  s.on('connection', () => connections++);
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  const { port } = s.address() as net.AddressInfo;
  return {
    s,
    url: `http://127.0.0.1:${port}`,
    connections: () => connections,
    close: () => new Promise<void>((resolve) => s.close(() => resolve())),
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

const why = (r: PromiseSettledResult<unknown>) =>
  r.status === 'rejected'
    ? `: ${String((r.reason as Error)?.cause ?? r.reason)}`
    : '';

test('a server made in a test run keeps an idle connection for 10 minutes', (t) => {
  t.equal(TEST_KEEP_ALIVE_MS, 600_000, '10 minutes');
  t.equal(
    http.createServer().keepAliveTimeout,
    TEST_KEEP_ALIVE_MS,
    'http.createServer'
  );
  t.end();
});

test("a request after the event loop was blocked past Node's own keep-alive (5 s + 1 s) goes through", async (t) => {
  const srv = await server();
  await (await fetch(`${srv.url}/a`)).text();
  await viaHttp(`${srv.url}/b`, 'GET');
  // Blocked for 6.5 s, no timer runs, the server's or the client's: each
  // client reuses its idle connection. With Node's 5 s + 1 s the server
  // closes it under the request; here it is still open.
  busy(6500);
  const [viaFetch, viaRequest] = await Promise.allSettled([
    fetch(`${srv.url}/c`, { method: 'POST', body: '{}' }).then((r) => r.text()),
    viaHttp(`${srv.url}/d`, 'POST'),
  ]);
  t.equal(viaFetch.status, 'fulfilled', `fetch${why(viaFetch)}`);
  t.equal(viaRequest.status, 'fulfilled', `http.request${why(viaRequest)}`);
  t.equal(srv.connections(), 2, 'each client reused its connection');
  await srv.close();
  t.end();
});

test('close() ends a connection that goes idle after it, at once', async (t) => {
  t.timeoutAfter(5000);
  const srv = await server((req, res) => {
    req.resume();
    req.on('end', () => setTimeout(() => res.end('slow'), 300));
  });
  const slow = fetch(`${srv.url}/slow`).then((r) => r.text());
  await new Promise((r) => setTimeout(r, 50));
  const start = Date.now();
  const closed = srv.close();
  t.equal(await slow, 'slow', 'the answer in flight arrives');
  await closed;
  const ms = Date.now() - start;
  t.ok(ms < 3000, `closed after ${ms} ms (under 3000), not after 10 minutes`);
  t.end();
});

test('an answer the server gives before it has read a large upload still arrives', async (t) => {
  // As a route's 413: the server answers without reading the 2 MB body.
  const srv = await server((_req, res) => {
    res.statusCode = 413;
    res.end('{"error":"body_too_large"}');
  });
  const [res] = await Promise.allSettled([
    fetch(`${srv.url}/big`, {
      method: 'POST',
      body: Buffer.alloc(2 * 1024 * 1024, 0x20),
    }).then((r) => r.status),
  ]);
  t.equal(res.status, 'fulfilled', `fetch${why(res)}`);
  t.equal(res.status === 'fulfilled' ? res.value : null, 413, 'the 413');
  await srv.close();
  t.end();
});

test('close() ends a connection whose upload finishes after it, at once', async (t) => {
  t.timeoutAfter(5000);
  // The answer goes out before close() (so the connection was given the
  // 10-minute timer), the rest of the upload after it.
  const srv = await server((_req, res) => {
    res.statusCode = 413;
    res.end('{"error":"body_too_large"}');
  });
  const req = http.request(`${srv.url}/big`, { method: 'POST' });
  const answered = new Promise<number>((resolve, reject) => {
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
  });
  req.write(Buffer.alloc(256 * 1024, 0x20));
  t.equal(await answered, 413, 'answered before the upload ends');
  const start = Date.now();
  const closed = srv.close();
  await new Promise((r) => setTimeout(r, 200));
  req.end(Buffer.alloc(256 * 1024, 0x20));
  await closed;
  const ms = Date.now() - start;
  t.ok(ms < 3000, `closed after ${ms} ms (under 3000), not after 10 minutes`);
  t.end();
});
