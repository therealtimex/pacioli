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
import { forgetReleaseRun } from 'server/keyRelease';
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

// The spec runs under a fake HOME holding the data folder where the real
// host puts it (fixtures/realtimexHost.json), so every answer is checked
// against a literal ~/… whatever the temp folder is (#56; verifier-2 r31
// note 1). HOME is set in the first test and restored in close.
const fakeHome = tempDir('pacioli-home-');
const scratch = path.join(
  fakeHome,
  '.realtimex.ai',
  'Resources',
  'local-apps',
  'app-setup'
);
fs.mkdirSync(scratch, { recursive: true });
const SHOWN_DATA_DIR = '~/.realtimex.ai/Resources/local-apps/app-setup';
const claimFile = path.join(scratch, 'approver.claimed');
const uiDir = path.join(scratch, 'ui');
fs.mkdirSync(uiDir);
fs.writeFileSync(
  path.join(uiDir, 'index.html'),
  '<!doctype html><title>UI</title>'
);
const TOKEN = 'a'.repeat(64);

const saved = {
  home: process.env.HOME,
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
    error?: { code: string; message: string; details?: { page?: string } };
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
  process.env.HOME = fakeHome;
  t.equal(os.homedir(), fakeHome, 'HOME is the fake one');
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
  t.notOk(
    state.body.includes(fakeHome),
    'the full HOME path is not in the answer'
  );
  t.deepEqual(state.json(), {
    firstRun: 'pending',
    shownAt: null,
    // A literal, not the code under test's own tildeHome (#56).
    dataDir: SHOWN_DATA_DIR,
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
  // Through a web server, also one that makes the names look like this
  // computer's: each header a web server adds, alone, on the page's own
  // request otherwise.
  for (const header of [
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-proto',
    'x-forwarded-port',
    'forwarded',
    'x-real-ip',
  ]) {
    await refuse(
      {
        ...browser(),
        [header]: header === 'forwarded' ? 'for=192.0.2.7' : '192.0.2.7',
      },
      ok,
      403,
      'setup_through_web_server',
      `through a web server (${header})`
    );
  }
  const through = await request(
    'POST',
    '/api/setup/claim',
    { ...browser(), 'x-forwarded-for': '192.0.2.7' },
    ok
  );
  t.match(
    String(through.json().error?.message),
    /ssh -L (\d+):127\.0\.0\.1:\1 /,
    'it names the tunnel, with this port'
  );
  t.equal(
    through.json().error?.details?.page,
    `http://${host}/setup`,
    'and the page on this side, for the screen'
  );
  // A proxy on the way out may add Via: the page on this computer still works
  // (the claim itself is in the next test).
  t.equal(
    (
      await request(
        'POST',
        '/api/setup/claim',
        { ...browser(), via: '1.1 proxy.example' },
        {}
      )
    ).json().error?.code,
    'confirm_required',
    'Via alone is not a web server in front'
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
    // A literal, not the code under test's own tildeHome (#56).
    dataDir: SHOWN_DATA_DIR,
  });
  const home = await request('GET', '/');
  t.equal(home.status, 200, '/ is the UI now');
});

test('issue 414: the page says how to see the same token again, and what a new one ends', async (t) => {
  const page = (await request('GET', '/setup')).body.replace(/\s+/g, ' ');
  const lost = page.indexOf('You lost it: show the same token once more');
  const seen = page.indexOf('Somebody else saw it: make a new one');
  t.ok(lost > 0 && seen > lost, 'the same one first');
  t.match(
    page.slice(lost, seen),
    /move <code>approver\.claimed<\/code> somewhere else\. Leave <code>approver\.token<\/code> where it is/,
    'only the marker is moved'
  );
  t.match(
    page.slice(seen),
    /Every named approver and viewer needs a new sign-in/,
    'what a new one ends'
  );
  const js = (await request('GET', '/setup/setup.js')).body;
  t.match(js, /querySelectorAll\('\.dataDir'\)/, 'the folder at both places');
  t.equal(page.split('class="dataDir"').length - 1, 2, 'there are two');
});

test("setup: the first key through a web server, with the owner's release", async (t) => {
  const folder = tempDir('pacioli-release-');
  process.env.PACIOLI_KEY_RELEASE_DIR = folder;
  process.env.PACIOLI_KEY_RELEASE = 'first key release value';
  forgetReleaseRun();
  const ok = { confirm: 'show-once' };
  const front = { ...browser(), 'x-forwarded-for': '192.0.2.7' };
  const used = () =>
    fs.readdirSync(folder).filter((f) => f.startsWith('key-release.used-'));
  // Shown already: 410 before the release is used up (D2).
  const shown = await request('POST', '/api/setup/claim', front, ok);
  t.deepEqual(
    [shown.status, shown.json().error?.code, used()],
    [410, 'already_shown', []],
    'shown already: 410, the release not used up'
  );
  fs.renameSync(claimFile, `${claimFile}.before-release`); // the reset
  const r = await request('POST', '/api/setup/claim', front, ok);
  t.deepEqual([r.status, r.json().token], [200, TOKEN], 'shown once');
  const marker = JSON.parse(fs.readFileSync(claimFile, 'utf8')) as {
    shownAt?: string;
    throughWebServerAt?: string;
  };
  t.ok(
    typeof marker.throughWebServerAt === 'string',
    'approver.claimed says "through a web server", with the time'
  );
  t.equal(used().length, 1, 'the release is used up');
  fs.renameSync(claimFile, `${claimFile}.after-release`); // reset again
  const again = await request('POST', '/api/setup/claim', front, ok);
  t.deepEqual(
    [again.status, again.json().error?.code, fs.existsSync(claimFile)],
    [403, 'setup_through_web_server', false],
    'used up: refused, nothing claimed'
  );
  fs.renameSync(`${claimFile}.after-release`, claimFile);
  delete process.env.PACIOLI_KEY_RELEASE;
  delete process.env.PACIOLI_KEY_RELEASE_DIR;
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
  restore('HOME', saved.home);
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
