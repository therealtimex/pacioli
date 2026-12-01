/**
 * Spike 07 WP3: a plugin install's first run shows the Human the approver
 * token once (server/routes/setup.ts).
 *
 * The routes are served by a Router of their own (no company is needed),
 * with the UI routes for the redirect of `/`.
 */
import fs from 'fs';
import http from 'http';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { Router } from 'server/http';
import * as setup from 'server/routes/setup';
import * as ui from 'server/routes/ui';
import test from 'tape';

/**
 * Every temp folder (or link) this spec makes, removed in close (verifier-2
 * r31 note 2): links first, then folders.
 */
const made: string[] = [];
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}

const scratch = tempDir('pacioli-setup-');
const claimFile = path.join(scratch, 'approver.claimed');
const uiDir = path.join(scratch, 'ui');
fs.mkdirSync(uiDir);
fs.writeFileSync(
  path.join(uiDir, 'index.html'),
  '<!doctype html><title>UI</title>'
);
const TOKEN = 'a'.repeat(64);

const saved = {
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
  token: process.env.PACIOLI_APPROVER_TOKEN,
  ui: process.env.PACIOLI_UI_DIR,
};

let server: http.Server;
let base = '';
let host = '';

function restore(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: () => {
    [k: string]: unknown;
    error?: { code: string; message: string };
  };
}

function request(
  method: string,
  pathname: string,
  headers: Record<string, string> = {},
  body?: unknown
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      `${base}${pathname}`,
      {
        method,
        headers: {
          ...(data
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(data),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
            json: () => JSON.parse(text) as ReturnType<Reply['json']>,
          });
        });
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}

/** What a browser sends for the page's own fetch. */
function browser(): Record<string, string> {
  return { origin: `http://${host}`, 'sec-fetch-site': 'same-origin' };
}

test('setup: start a server with the setup and UI routes', async (t) => {
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_UI_DIR = uiDir;
  const router = new Router();
  setup.register(router);
  ui.register(router);
  server = http.createServer((req, res) => void router.handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
  host = `127.0.0.1:${port}`;
  t.pass(base);
});

test('setup: a developer install has none', async (t) => {
  t.equal(setup.setupState(), null, 'no state');
  for (const p of ['/setup', '/setup/setup.js', '/api/setup']) {
    t.equal((await request('GET', p)).status, 404, `GET ${p} 404`);
  }
  const claim = await request('POST', '/api/setup/claim', browser(), {
    confirm: 'show-once',
  });
  t.equal(claim.status, 404, 'claim 404');
  t.notOk(claim.body.includes(TOKEN), 'no token');
  const home = await request('GET', '/');
  t.equal(home.status, 200, '/ is the UI, no redirect');
});

test('setup: pending — / goes to /setup, the page has no token', async (t) => {
  process.env.PACIOLI_SETUP_CLAIM_FILE = claimFile;
  t.deepEqual(setup.setupState(), { firstRun: 'pending', shownAt: null });

  const home = await request('GET', '/');
  t.equal(home.status, 302, '/ redirects');
  t.equal(home.headers.location, '/setup');

  const page = await request('GET', '/setup');
  t.equal(page.status, 200);
  t.match(String(page.headers['content-type']), /text\/html/);
  t.match(
    String(page.headers['content-security-policy']),
    /script-src 'self'/,
    'CSP'
  );
  t.equal(page.headers['cache-control'], 'no-store');
  const js = await request('GET', '/setup/setup.js');
  const css = await request('GET', '/setup/setup.css');
  t.equal(js.status, 200, 'script');
  t.equal(css.status, 200, 'stylesheet');
  for (const r of [page, js, css]) {
    t.notOk(r.body.includes(TOKEN), 'no token in a served file');
  }
  t.equal(
    (await request('GET', '/setup/setup.html')).status,
    404,
    'only the two files'
  );
  t.equal(
    (await request('GET', '/setup/..%2Froutes%2Fsetup.ts')).status,
    404,
    'no traversal'
  );

  const state = await request('GET', '/api/setup');
  t.deepEqual(state.json(), {
    firstRun: 'pending',
    shownAt: null,
    // Shown as the product shows it: under $HOME as ~ (on the test farm the
    // temp folder is under $HOME; lead tools-task r25).
    dataDir: setup.tildeHome(scratch),
  });
});

test('setup: the claim refuses anything but the page in a browser', async (t) => {
  const refuse = async (
    headers: Record<string, string>,
    body: unknown,
    status: number,
    code: string,
    msg: string
  ) => {
    const r = await request('POST', '/api/setup/claim', headers, body);
    t.equal(r.status, status, `${msg}: ${status}`);
    t.equal(r.json().error?.code, code, code);
    t.notOk(r.body.includes(TOKEN), 'no token');
  };
  const ok = { confirm: 'show-once' };
  await refuse({}, ok, 403, 'setup_browser_only', 'curl, no browser headers');
  await refuse(
    { origin: `http://${host}` },
    ok,
    403,
    'setup_browser_only',
    'no Sec-Fetch-Site'
  );
  await refuse(
    { ...browser(), 'sec-fetch-site': 'cross-site' },
    ok,
    403,
    'setup_browser_only',
    'cross-site'
  );
  await refuse(
    { ...browser(), 'sec-fetch-site': 'same-site' },
    ok,
    403,
    'setup_browser_only',
    'same-site'
  );
  await refuse(
    { ...browser(), origin: 'http://evil.example' },
    ok,
    403,
    'setup_browser_only',
    'another origin'
  );
  await refuse(
    { ...browser(), origin: 'null' },
    ok,
    403,
    'setup_browser_only',
    'origin null'
  );
  await refuse(
    { ...browser(), host: 'evil.example:80', origin: 'http://evil.example:80' },
    ok,
    403,
    'setup_browser_only',
    'a Host that is not loopback (DNS rebinding)'
  );
  await refuse(
    { ...browser(), authorization: 'Bearer agent-token-xxxxxxxxxxxxxxxxxxxx' },
    ok,
    403,
    'setup_not_for_agents',
    'any Authorization'
  );
  await refuse(browser(), {}, 400, 'confirm_required', 'no confirm');
  await refuse(browser(), undefined, 400, 'confirm_required', 'no body');
  t.equal(
    (await request('GET', '/api/setup/claim', browser())).status,
    405,
    'GET is not a claim'
  );
  t.notOk(fs.existsSync(claimFile), 'none of these claimed it');
});

test('setup: the claim answers once', async (t) => {
  const before = Date.now();
  const r = await request('POST', '/api/setup/claim', browser(), {
    confirm: 'show-once',
  });
  t.equal(r.status, 200, 'shown');
  const body = r.json();
  t.equal(body.token, TOKEN, 'the approver token');
  t.equal(r.headers['cache-control'], 'no-store', 'not cached');
  t.ok(Date.parse(String(body.shownAt)) >= before - 1000, 'shownAt');
  t.equal(fs.statSync(claimFile).mode & 0o777, 0o600, 'marker mode 0600');
  const marker = JSON.parse(fs.readFileSync(claimFile, 'utf8')) as {
    shownAt: string;
  };
  t.equal(marker.shownAt, body.shownAt, 'marker records the time');
  t.notOk(
    fs.readFileSync(claimFile, 'utf8').includes(TOKEN),
    'the marker holds no token'
  );

  const again = await request('POST', '/api/setup/claim', browser(), {
    confirm: 'show-once',
  });
  t.equal(again.status, 410, 'a second claim: 410');
  t.equal(again.json().error?.code, 'already_shown');
  t.match(
    String(again.json().error?.message),
    new RegExp(`shown at ${body.shownAt as string}`),
    'says when'
  );
  t.notOk(again.body.includes(TOKEN), 'no token');

  t.deepEqual(
    setup.setupState(),
    { firstRun: 'shown', shownAt: body.shownAt },
    'state: shown'
  );
  t.deepEqual((await request('GET', '/api/setup')).json(), {
    firstRun: 'shown',
    shownAt: body.shownAt,
    // Shown as the product shows it: under $HOME as ~ (on the test farm the
    // temp folder is under $HOME; lead tools-task r25).
    dataDir: setup.tildeHome(scratch),
  });
  const home = await request('GET', '/');
  t.equal(home.status, 200, '/ is the UI now');
});

test('setup: concurrent claims give the token once', async (t) => {
  fs.renameSync(claimFile, `${claimFile}.moved`); // the documented reset
  const replies = await Promise.all(
    Array.from({ length: 8 }, () =>
      request('POST', '/api/setup/claim', browser(), { confirm: 'show-once' })
    )
  );
  const statuses = replies.map((r) => r.status).sort();
  t.deepEqual(
    statuses,
    [200, 410, 410, 410, 410, 410, 410, 410],
    'one 200, seven 410'
  );
  t.equal(
    replies.filter((r) => r.body.includes(TOKEN)).length,
    1,
    'the token in one answer'
  );
});

test('setup: an unreadable marker still counts as shown', async (t) => {
  fs.writeFileSync(claimFile, 'not json');
  t.deepEqual(setup.setupState(), { firstRun: 'shown', shownAt: null });
  const r = await request('POST', '/api/setup/claim', browser(), {
    confirm: 'show-once',
  });
  t.equal(r.status, 410);
  t.notOk(r.body.includes(TOKEN));
});

test('setup: a dangling link as the marker counts as shown (r16 note 2)', async (t) => {
  fs.renameSync(claimFile, `${claimFile}.moved-junk`);
  fs.symlinkSync(path.join(scratch, 'nowhere'), claimFile);
  t.deepEqual(
    setup.setupState(),
    { firstRun: 'shown', shownAt: null },
    'state: shown'
  );
  t.equal(
    (await request('GET', '/')).status,
    200,
    '/ does not offer the setup page'
  );
  const r = await request('POST', '/api/setup/claim', browser(), {
    confirm: 'show-once',
  });
  t.equal(r.status, 410, 'and the claim agrees: 410');
  t.notOk(r.body.includes(TOKEN));
  t.notOk(
    fs.existsSync(path.join(scratch, 'nowhere')),
    'nothing written through the link'
  );
});

test('setup: ~/… also when HOME holds a symbolic link (r17 note 4)', (t) => {
  const realHome = fs.realpathSync(tempDir('pacioli-home-'));
  const linkHome = path.join(
    path.dirname(realHome),
    `${path.basename(realHome)}-link`
  );
  fs.symlinkSync(realHome, linkHome);
  made.unshift(linkHome);
  // The data folder is resolved (the real path); HOME is the link.
  t.equal(
    setup.tildeHome(path.join(realHome, '.realtimex.ai', 'x'), linkHome),
    '~/.realtimex.ai/x',
    'the resolved folder under a linked HOME'
  );
  t.equal(
    setup.tildeHome(path.join(linkHome, 'y'), linkHome),
    '~/y',
    'and under HOME as given'
  );
  t.end();
});

test('setup: the data folder is given as ~/… (r16 note 3)', (t) => {
  const home = path.join(path.sep, 'Users', 'someone');
  t.equal(
    setup.tildeHome(path.join(home, '.realtimex.ai', 'x'), home),
    '~/.realtimex.ai/x'
  );
  t.equal(setup.tildeHome(home, home), '~');
  t.equal(
    setup.tildeHome(`${home}-other/x`, home),
    `${home}-other/x`,
    'a sibling is left as it is'
  );
  t.equal(setup.tildeHome('/tmp/x', home), '/tmp/x');
  t.end();
});

test('setup: a data folder under HOME is shown as ~/… wherever the temp folder is (r31 note 1)', async (t) => {
  // A fake HOME holding the data folder, so the ~ display is pinned whether
  // or not the system temp folder is under the real HOME.
  const home = tempDir('pacioli-home-');
  const dataDir = path.join(home, '.realtimex.ai', 'pacioli-data');
  fs.mkdirSync(dataDir, { recursive: true });
  const savedHome = process.env.HOME;
  const savedClaim = process.env.PACIOLI_SETUP_CLAIM_FILE;
  try {
    process.env.HOME = home;
    process.env.PACIOLI_SETUP_CLAIM_FILE = path.join(
      dataDir,
      'approver.claimed'
    );
    t.equal(os.homedir(), home, 'HOME is the fake one');
    const r = await request('GET', '/api/setup');
    t.equal(r.status, 200);
    t.deepEqual(
      r.json(),
      {
        firstRun: 'pending',
        shownAt: null,
        dataDir: '~/.realtimex.ai/pacioli-data',
      },
      'the data folder as ~/…, never the full path'
    );
    t.notOk(r.body.includes(home), 'the full HOME path is not in the answer');
  } finally {
    restore('HOME', savedHome);
    restore('PACIOLI_SETUP_CLAIM_FILE', savedClaim);
  }
});

test('setup: no approver token, nothing claimed', async (t) => {
  fs.renameSync(claimFile, `${claimFile}.moved2`);
  delete process.env.PACIOLI_APPROVER_TOKEN;
  const r = await request('POST', '/api/setup/claim', browser(), {
    confirm: 'show-once',
  });
  t.equal(r.status, 503);
  t.notOk(fs.existsSync(claimFile), 'not marked as shown');
});

test('setup: close', async (t) => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  restore('PACIOLI_SETUP_CLAIM_FILE', saved.claim);
  restore('PACIOLI_APPROVER_TOKEN', saved.token);
  restore('PACIOLI_UI_DIR', saved.ui);
  for (const p of made) {
    fs.rmSync(p, { recursive: true, force: true });
  }
  t.deepEqual(
    made.filter((p) => {
      try {
        fs.lstatSync(p);
        return true;
      } catch {
        return false;
      }
    }),
    [],
    'every temp folder and link this spec made is gone'
  );
  t.pass('closed');
});
