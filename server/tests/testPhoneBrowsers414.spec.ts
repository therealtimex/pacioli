/**
 * Issue 414 U3.2a: the phone address's sign-in in real browsers (team plan
 * U3.2-PLAN.md 8-0 to 8-6, core-dev's d; 339177b3's rows).
 *
 * The browser goes to https://books.example through a proxy of this test,
 * which tunnels it to a web server of this test; that one forwards to
 * Pacioli's listener with its client certificate and sets
 * X-Forwarded-Proto, as the README's nginx does. A neighbour's pages
 * (another name of the domain, another port) come from a second server.
 *
 * In each browser that is installed (one that isn't is a SKIP, as in
 * testApprovalUi; a crash at launch is a failure):
 * 1. The page's own call, as ui/src/lib/api.ts makes it, signs in and keeps
 *    the mark; with the mark it is in while strangers wait, without it waits.
 * 2. A form the browser sends itself has Origin null there: refused.
 * 3. A neighbour's page posts with the mark: refused before it is read or
 *    counted.
 * Requests are found by their path, never by their place (a browser can ask
 * for /favicon.ico first).
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import http from 'http';
import https from 'https';
import net from 'net';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { newTlsPair, readTlsPair, TLS_NAME } from '../approvalTls';
import { setBackupAppRoot } from '../companyArchive';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-phone-browsers-0123456789';
const AGENT = 'main-agent-token-for-phone-browsers-0123456789abcd';
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_UI_DIR',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-phone-browsers-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const BOOKS = 'https://books.example';
const PASSWORD = 'lanterns over the quiet harbour';

const webServer = () => readTlsPair(newTlsPair())!;
/** The web server's client certificate, which the owner set. */
const front = webServer();
/** What the browsers are shown: any will do, they are told to take it. */
const shown = webServer();

let running: RunningServer | null = null;
const servers: net.Server[] = [];
/** Every connection to them, tunnels too: ended at the teardown. */
const sockets = new Set<net.Socket>();

/** What the web server passed on, and what Pacioli answered. */
let seen: string[] = [];

async function call(method: string, p: string, body?: unknown, token = OWNER) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}

const listen = (server: net.Server): Promise<number> =>
  new Promise((done) => {
    servers.push(server);
    server.on('connection', (socket: net.Socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    server.listen(0, '127.0.0.1', () =>
      done((server.address() as net.AddressInfo).port)
    );
  });

/** The owner's web server: to the listener, as nginx does. */
function webServerInFront(): https.Server {
  return https.createServer(
    { key: shown.key, cert: shown.cert },
    (req, res) => {
      const { port, certificate } = running!.approvals!;
      const out = https.request(
        {
          ...{ host: '127.0.0.1', port, method: req.method, path: req.url },
          ...{ ca: certificate!, servername: TLS_NAME, agent: false },
          ...{ key: front.key, cert: front.cert },
          headers: { ...req.headers, 'x-forwarded-proto': 'https' },
        },
        (answer) => {
          seen.push(
            `${req.method} ${req.url} origin=${req.headers.origin} site=${
              req.headers['sec-fetch-site']
            } mark=${/__Host-pm-/.test(req.headers.cookie ?? '')} -> ${
              answer.statusCode
            }`
          );
          res.writeHead(answer.statusCode!, answer.headers);
          answer.pipe(res);
        }
      );
      out.on('error', () => res.destroy());
      req.pipe(out);
    }
  );
}

/** A neighbour's page: it posts to the phone address, with the mark. */
const NEIGHBOUR_PAGE = `<!doctype html><p>a neighbour</p><script>
window.postIt = (name) => fetch('${BOOKS}/api/sign-in', {
  method: 'POST', mode: 'no-cors', credentials: 'include',
  body: new Blob([JSON.stringify({ name, password: 'a guess' })], { type: 'text/plain' }),
}).then(() => 'sent', (e) => String(e));
</script>`;

/** The browsers' only way out: a tunnel to the server of that name. */
function proxy(to: Record<string, number>): http.Server {
  const server = http.createServer((_q, s) => s.writeHead(403).end());
  server.on(
    'connect',
    (req: http.IncomingMessage, socket: net.Socket, head) => {
      const port = to[req.url ?? ''];
      if (!port) {
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        return;
      }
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

let proxyPort = 0;

test('414 U3.2a phone browsers: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  // The farm has no built page: one of a line, so that / is a page.
  const ui = path.join(dir, 'ui');
  fs.mkdirSync(ui, { recursive: true });
  fs.writeFileSync(
    path.join(ui, 'index.html'),
    '<!doctype html><title>Pacioli</title><p>own page</p>'
  );
  process.env.PACIOLI_UI_DIR = ui;
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'a', 'pacioli.books.db'),
    newCompany: {
      companyName: 'Synthetic Phone Browsers Co',
      country: 'Vietnam',
    },
    approvalListener: {
      host: '127.0.0.1',
      port: 0,
      webServers: () => new Set([front.fingerprint]),
    },
  });
  const set = await call('POST', '/api/approvals/settings', {
    ...act,
    approvalAddress: { origin: BOOKS, certificate: front.fingerprint },
  });
  t.equal(set.status, 200, JSON.stringify(set.json).slice(0, 200));
  const frontPort = await listen(webServerInFront());
  const neighbourPort = await listen(
    https.createServer({ key: shown.key, cert: shown.cert }, (_q, s) => {
      s.writeHead(200, { 'content-type': 'text/html' });
      s.end(NEIGHBOUR_PAGE);
    })
  );
  proxyPort = await listen(
    proxy({
      'books.example:443': frontPort,
      'other.books.example:443': neighbourPort,
      'books.example:8443': neighbourPort,
    })
  );
});

/** An approver with their own password (passkeys off). */
async function approver(t: Any, fullName: string) {
  const made = await call('POST', '/api/users', {
    ...act,
    kind: 'approver',
    fullName,
  });
  t.equal(made.status, 201, `${fullName} made`);
  const own = await call(
    'POST',
    '/api/sign-in',
    { name: fullName, password: made.json.passphrase, newPassword: PASSWORD },
    ''
  );
  t.equal(own.status, 200, `${fullName} chose a password`);
}

/** The page's own sign-in, as ui/src/lib/api.ts calls it. */
const signIn = (page: Any, name: string, password = PASSWORD) =>
  page.evaluate(
    async ([name, password]: string[]) => {
      const res = await fetch('/api/sign-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, password }),
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const json = await res.json().catch(() => null);
      return {
        status: res.status,
        code: json?.error?.code ?? json?.code ?? null,
        wrongTries: json?.wrongTries,
      };
    },
    [name, password]
  ) as Promise<{ status: number; code: string | null; wrongTries?: number }>;

/** Wrong tries by others, straight to the phone address (strangers). */
async function strangers(name: string, tries: number) {
  const { port, certificate } = running!.approvals!;
  for (let i = 0; i < tries; i++) {
    const sent = JSON.stringify({ name, password: `wrong ${i}` });
    await new Promise<void>((done, fail) => {
      const req = https.request(
        {
          ...{ host: '127.0.0.1', port, method: 'POST', path: '/api/sign-in' },
          ...{ ca: certificate!, servername: TLS_NAME, agent: false },
          ...{ key: front.key, cert: front.cert },
          headers: {
            host: 'books.example',
            origin: BOOKS,
            'x-forwarded-proto': 'https',
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(sent),
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => done());
        }
      );
      req.on('error', fail);
      req.end(sent);
    });
  }
}

/** The sign-ins that reached the web server, once one has (3 s at most). */
async function arrived(): Promise<string[]> {
  const posts = () => seen.filter((s) => s.startsWith('POST /api/sign-in '));
  for (let i = 0; i < 30 && !posts().length; i++)
    await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 300));
  return posts();
}

for (const kind of ['chromium', 'firefox', 'webkit'] as const)
  test(`414 U3.2a phone browsers: ${kind}`, async (t) => {
    const pw = await import('playwright');
    let browser: Any = null;
    try {
      browser = await pw[kind].launch({
        proxy: { server: `http://127.0.0.1:${proxyPort}` },
      });
    } catch (error) {
      // As testApprovalUi: only a browser that isn't installed is a skip
      // (GitHub's Linux machines have none); a crash at launch stays a
      // failure, never a pass.
      if (!/Executable doesn't exist/i.test(String(error))) throw error;
      t.skip(
        `SKIP: no ${kind} on this host: the phone browser leg did not run`
      );
      return;
    }
    const name = `Lan ${kind} Sample`;
    await approver(t, name);
    try {
      const own = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await own.newPage();
      await page.goto(`${BOOKS}/`);
      seen = [];
      const first = await signIn(page, name);
      t.equal(
        first.status,
        200,
        `${kind}: the page’s own call signs in (${first.code})`
      );
      const marks = (await own.cookies(BOOKS)).filter((c: Any) =>
        c.name.startsWith('__Host-pm-')
      );
      t.equal(marks.length, 1, `${kind}: the browser keeps the mark`);
      const call1 = seen.find((s) => s.startsWith('POST /api/sign-in '));
      t.match(
        String(call1),
        /origin=https:\/\/books\.example site=(same-origin|undefined) /,
        `${kind}: its Origin, under no-referrer`
      );

      // Tries in a wait aren't counted: strangers make it 4 s at most here,
      // so the other browser is ready first.
      const other = await browser.newContext({ ignoreHTTPSErrors: true });
      const fresh = await other.newPage();
      await fresh.goto(`${BOOKS}/`);
      await strangers(name, 8);
      const waits = await signIn(fresh, name);
      t.equal(
        waits.code,
        'SIGN_IN_WAIT',
        `${kind}: a browser without the mark waits (${waits.status})`
      );
      const known = await signIn(page, name);
      t.deepEqual(
        [known.status, known.wrongTries],
        [200, 0],
        `${kind}: in at once while strangers wait`
      );
      await other.close();

      // 8-4: a form that the browser sends itself would name Origin null
      // here (refused: testPhoneSignIn414). Pacioli's page doesn't let one
      // go at all (form-action 'none'): nothing reaches the web server.
      seen = [];
      await page
        .evaluate(
          ([name, password]: string[]) => {
            const f = document.createElement('form');
            f.method = 'POST';
            f.action = '/api/sign-in';
            for (const [k, v] of [
              ['name', name],
              ['password', password],
            ]) {
              const i = document.createElement('input');
              i.name = k;
              i.value = v;
              f.append(i);
            }
            document.body.append(f);
            f.submit();
          },
          [name, 'a guess']
        )
        .catch((e: unknown) =>
          console.log(`@FORM ${kind} ${String(e).slice(0, 120)}`)
        );
      const form = await arrived();
      t.deepEqual(form, [], `${kind}: a form of the page’s own: never sent`);

      // 8-2: a neighbour's page sends the mark along; refused before it counts.
      for (const at of [
        'https://other.books.example',
        'https://books.example:8443',
      ]) {
        await page.goto(`${at}/`);
        seen = [];
        await page.evaluate((n: string) => (window as Any).postIt(n), name);
        const posts = await arrived();
        t.ok(
          posts.length >= 1,
          `${kind}: ${at}: it reached the web server (${posts.length})`
        );
        t.ok(
          posts.every((s) => / -> 403$/.test(s)),
          `${kind}: ${at}: refused: ${posts.join(' | ')}`
        );
      }
      await page.goto(`${BOOKS}/`);
      const after = await signIn(page, name);
      t.deepEqual(
        [after.status, after.wrongTries],
        [200, 0],
        `${kind}: nothing of the form or the neighbours counted`
      );
      await own.close();
    } finally {
      await browser.close();
    }
  });

test('414 U3.2a phone browsers: teardown', async (t) => {
  await running?.close();
  for (const socket of sockets) socket.destroy();
  for (const s of servers)
    await new Promise<void>((done) => s.close(() => done()));
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
