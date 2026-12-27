/**
 * Spike 07 WP3: `node local-app/start.js --plugin`, as the host starts the
 * plugin's Local App, end to end.
 *
 * A fake host answers /sdk/local-apps/data-dir. HOME is a scratch folder
 * with its own ~/.pacioli/rta, so the refusals are tested against a real
 * folder and the real ~/.pacioli is never named. The child gets a clean
 * environment: none of the caller's PACIOLI_* variables.
 *
 * The fake host keeps to the real host's contract
 * (fixtures/realtimexHost.json, #56): the same endpoint, header, answer and
 * environment names, and the data folder under the fake HOME's
 * .realtimex.ai/Resources/local-apps/<app id>, where the real host puts it.
 */
import { ChildProcess, spawn, spawnSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import test from 'tape';
import { clockEnv } from 'tests/helpers';

const root = path.resolve(__dirname, '..', '..');

/** The real host's contract, values only (#56). */
const host = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'realtimexHost.json'),
    'utf8'
  )
) as {
  env: { appId: string; port: string; serverUrl: string };
  dataDir: {
    method: string;
    path: string;
    appIdHeader: string;
    underHome: string[];
  };
};

/**
 * The scratch folder (the fake host's folders and HOME) must be outside the
 * repo: the launcher rightly refuses a data directory inside the app
 * folder, which an update replaces. On the test farm TMPDIR is inside the
 * run's checkout (lead tools-task r25), so then the system temp is used
 * instead (/tmp; /private/tmp on macOS, its real path).
 */
function scratchBase(tmp: string = os.tmpdir(), repo: string = root): string {
  const real = (p: string) => fs.realpathSync(p);
  const inside = (p: string, dir: string) =>
    p === dir || p.startsWith(dir + path.sep);
  if (!inside(real(tmp), real(repo))) return tmp;
  return real(process.platform === 'darwin' ? '/private/tmp' : '/tmp');
}

const scratch = fs.realpathSync(
  fs.mkdtempSync(path.join(scratchBase(), 'pacioli-pstart-'))
);
const home = path.join(scratch, 'home');
const rta = path.join(home, '.pacioli', 'rta');
fs.mkdirSync(rta, { recursive: true, mode: 0o700 });
/** Where the real host puts an app's data folder, under the fake HOME. */
const hostFolder = (appId: string) =>
  path.join(home, ...host.dataDir.underHome, appId);
const hostDir = hostFolder('app-e2e');

let sdk: http.Server;
let sdkUrl = '';
let answer: string = hostDir;
const asked: string[] = [];

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: home,
    TMPDIR: os.tmpdir(),
    [host.env.appId]: 'app-e2e',
    RTX_APP_NAME: 'pacioli',
    [host.env.serverUrl]: sdkUrl,
    PACIOLI_COMPANY_NAME: 'Plugin Test Co',
    PACIOLI_COUNTRY: 'United States',
    // #57: the pinned clock and TZ, so the launched server agrees on today.
    ...clockEnv(),
    ...extra,
  };
}

/**
 * Start the launcher. `exit` is its exit code, or 'timeout' after
 * `timeoutMs`, when the child is killed: a launcher that should refuse but
 * starts a server instead fails the test rather than hanging it (r17 note 2).
 */
function launch(
  e: NodeJS.ProcessEnv,
  timeoutMs = 60_000
): {
  child: ChildProcess;
  output: () => string;
  exit: Promise<number | null | 'timeout'>;
} {
  const child = spawn(process.execPath, ['local-app/start.js', '--plugin'], {
    cwd: root,
    env: e,
  });
  let out = '';
  child.stdout?.on('data', (d: Buffer) => (out += d.toString()));
  child.stderr?.on('data', (d: Buffer) => (out += d.toString()));
  const exit = new Promise<number | null | 'timeout'>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve('timeout');
    }, timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  return { child, output: () => out, exit };
}

function get(
  url: string,
  headers: Record<string, string> = {},
  method = 'GET',
  body?: unknown
) {
  return new Promise<{
    status: number;
    json: () => Record<string, unknown>;
    headers: http.IncomingHttpHeaders;
  }>((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(data ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c: Buffer) => (text += c.toString()));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            json: () => JSON.parse(text) as Record<string, unknown>,
          })
        );
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}

test('plugin start: the scratch folder is outside the repo', (t) => {
  // lead tools-task r25: on the test farm TMPDIR is inside the checkout.
  const real = (p: string) => fs.realpathSync(p);
  const outside = (p: string) =>
    p !== real(root) && !p.startsWith(real(root) + path.sep);
  t.ok(outside(scratch), `scratch ${scratch} is outside the repo`);
  t.ok(
    outside(real(scratchBase(root))),
    'a temp folder inside the repo gives way to the system temp'
  );
  const system = real(process.platform === 'darwin' ? '/private/tmp' : '/tmp');
  t.equal(scratchBase(system), system, 'a temp folder outside it is kept');
  t.end();
});

test('plugin start: a fake host', async (t) => {
  sdk = http.createServer((req, res) => {
    const appId = req.headers[host.dataDir.appIdHeader];
    asked.push(`${req.method ?? ''} ${req.url ?? ''} ${String(appId)}`);
    // Only what the real host answers: anything else is a 404, so a
    // launcher that asks another way fails here too.
    if (
      req.method !== host.dataDir.method ||
      req.url !== host.dataDir.path ||
      typeof appId !== 'string'
    ) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: false }));
      return;
    }
    const body = JSON.stringify({ success: true, dataDir: answer });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(body);
  });
  await new Promise<void>((resolve) => sdk.listen(0, '127.0.0.1', resolve));
  sdkUrl = `http://127.0.0.1:${(sdk.address() as AddressInfo).port}`;
  t.pass(sdkUrl);
});

test('plugin start: refuses PACIOLI_DATA_DIR, PACIOLI_DB and PACIOLI_NODE', async (t) => {
  for (const [name, value] of [
    ['PACIOLI_DATA_DIR', rta],
    ['PACIOLI_DB', path.join(rta, 'pacioli.books.db')],
    ['PACIOLI_APPROVER_TOKEN_FILE', path.join(rta, 'approver.token')],
    ['PACIOLI_NODE', process.execPath],
  ]) {
    const run = launch(env({ [name]: value }));
    t.equal(await run.exit, 1, `${name}: exit 1`);
    t.match(run.output(), new RegExp(`unset ${name}`), 'says why');
  }
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta untouched');
});

test('plugin start: refuses a host folder inside ~/.pacioli', async (t) => {
  answer = rta;
  const run = launch(env({ RTX_PORT: String(await freePort()) }));
  t.equal(await run.exit, 1, 'exit 1');
  t.match(
    run.output(),
    /refusing the data directory .* developer install/,
    'says why'
  );
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta untouched');

  // r16 R1: the same folder in other letter case (case-insensitive volumes).
  answer = path.join(home, '.PACIOLI', 'rta', 'company');
  const cased = launch(env({ RTX_PORT: String(await freePort()) }));
  t.equal(await cased.exit, 1, '~/.PACIOLI/rta/company: exit 1');
  t.match(cased.output(), /developer install/, 'says why');
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta still untouched');
  answer = hostDir;
});

test('plugin start: refuses to start outside RealTimeX', async (t) => {
  const e = env();
  delete e[host.env.appId];
  const run = launch(e);
  t.equal(await run.exit, 1, 'no RTX_APP_ID: exit 1');
  t.match(run.output(), /RTX_APP_ID is not set/);
});

test('plugin start: starts in the host folder; the first run shows the token once', async (t) => {
  // #25 follow-up: plugin mode defaults to the setup page; this install pins
  // "env" (the environment wins), so the company is created at start from
  // PACIOLI_COMPANY_NAME and PACIOLI_COUNTRY, as before #25. The default
  // page flow is the next test.
  const { run, port, base, health } = await launchUp(
    (p) => env({ RTX_PORT: String(p), PACIOLI_COMPANY_SETUP: 'env' }),
    300_000
  );
  t.ok(health, 'healthy');
  if (!health) {
    t.comment(run.output());
    run.child.kill('SIGTERM');
    return;
  }
  t.ok(
    asked.includes(`${host.dataDir.method} ${host.dataDir.path} app-e2e`),
    'asked the host for the folder, as this app'
  );
  t.deepEqual(
    health.setup,
    { firstRun: 'pending', shownAt: null },
    'health: token not shown yet'
  );
  t.equal(
    (health.company as { name: string }).name,
    'Plugin Test Co',
    'the new company'
  );

  t.equal(fs.statSync(hostDir).mode & 0o777, 0o700, 'host folder mode 0700');
  t.ok(
    fs.existsSync(path.join(hostDir, 'pacioli.books.db')),
    'company file in the host folder'
  );
  // r3: the company file is the owner's only, whatever the umask.
  t.equal(
    fs.statSync(path.join(hostDir, 'pacioli.books.db')).mode & 0o777,
    0o600,
    'pacioli.books.db mode 0600'
  );
  const tokenFile = path.join(hostDir, 'approver.token');
  t.equal(
    fs.statSync(tokenFile).mode & 0o777,
    0o600,
    'approver.token mode 0600'
  );
  const token = fs.readFileSync(tokenFile, 'utf8').trim();
  // #46 (lead r59): main's own agent token, made beside the approver token.
  const agentFile = path.join(hostDir, 'agent.token');
  const agentToken = fs.readFileSync(agentFile, 'utf8').trim();
  t.deepEqual(
    [
      fs.statSync(agentFile).mode & 0o777,
      /^[0-9a-f]{64}$/.test(agentToken),
      agentToken === token,
    ],
    [0o600, true, false],
    'agent.token: mode 0600, 32 random bytes in hex, not the approver token'
  );
  t.ok(
    run.output().includes(`agent token from ${agentFile}`) &&
      !run.output().includes(agentToken),
    'the start names the file, never the token'
  );
  // Issue 372: a new company asks for the key, however it was made.
  t.ok(
    run.output().includes(`from the first call. The key is in ${agentFile};`),
    'the start says that agents need it, and where it is'
  );
  const call = (headers: Record<string, string>) =>
    get(`${base}/api/agent-tools/get_setup_status`, headers, 'POST', {});
  t.equal((await call({})).status, 401, 'a call without the key: refused');
  t.equal(
    (await call({ authorization: `Bearer ${agentToken}` })).status,
    200,
    'with it: answered'
  );
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta untouched');
  t.notOk(
    fs.existsSync(path.join(home, '.pacioli', 'pacioli.books.db')),
    'nothing in ~/.pacioli'
  );

  const homePage = await get(`${base}/`);
  t.equal(homePage.status, 302, '/ → /setup');
  const browser = {
    origin: `http://127.0.0.1:${port}`,
    'sec-fetch-site': 'same-origin',
  };
  const claim = await get(`${base}/api/setup/claim`, browser, 'POST', {
    confirm: 'show-once',
  });
  t.equal(claim.status, 200, 'claimed');
  t.equal(claim.json().token, token, 'the token in the data folder');
  const again = await get(`${base}/api/setup/claim`, browser, 'POST', {
    confirm: 'show-once',
  });
  t.equal(again.status, 410, 'not twice');

  const after = (await get(`${base}/api/health`)).json();
  t.equal(
    (after.setup as { firstRun: string }).firstRun,
    'shown',
    'health: shown'
  );

  const approvals = await get(`${base}/api/approvals?status=pending&limit=1`, {
    authorization: `Bearer ${token}`,
  });
  t.equal(approvals.status, 200, 'the token signs in to the approver surface');
  const ctx = await get(
    `${base}/api/agent-tools/get_company_context`,
    { authorization: `Bearer ${agentToken}` },
    'POST',
    {}
  );
  t.equal(ctx.status, 200, 'an agent tool answers');

  // The sign-in page's help in plugin mode: no file path, the setup page
  // instead (ui-dev's route); /setup itself still serves.
  const help = (await get(`${base}/api/sign-in-help`)).json();
  t.deepEqual(
    [help.mode, help.tokenFile, help.fromEnv, help.setup],
    ['plugin', null, false, 'setup'],
    'sign-in help: plugin mode, no token file named, the setup page'
  );
  t.equal((await get(`${base}/setup`)).status, 200, '/setup still serves');
  t.equal(
    (await get(`${base}/api/setup`)).json().firstRun,
    'shown',
    '/api/setup: shown'
  );

  run.child.kill('SIGTERM');
  await run.exit;
  t.match(
    run.output(),
    /\[pacioli\] plugin: node .* port \d+, company .*pacioli\.books\.db/,
    'logged as a plugin start'
  );
  t.match(
    run.output(),
    /no backup: development checkout/,
    'a checkout has no build record: no backup'
  );
});

/**
 * tools r180 (core-dev-2's core2 r169 flake, dtf HCM): freePort's port is
 * free when asked, but the full suite runs its shards on one machine, and
 * another spec's server can bind it before this child does. This child then
 * stops on EADDRINUSE, and /api/health answers from that other server (no
 * company and no `setup`, as the flake read). So health is read only after
 * this child's own "listening on <base>" line, and a child that stopped on
 * EADDRINUSE is launched again on another port.
 */
async function launchUp(
  e: (port: number) => NodeJS.ProcessEnv,
  timeoutMs: number,
  port?: number
): Promise<{
  run: ReturnType<typeof launch>;
  port: number;
  base: string;
  health: Record<string, unknown> | null;
}> {
  for (let attempt = 0; ; attempt++) {
    const p = attempt === 0 && port !== undefined ? port : await freePort();
    const base = `http://127.0.0.1:${p}`;
    const run = launch(e(p), timeoutMs);
    let exited = false;
    void run.exit.then(() => (exited = true));
    const mine = `[pacioli] listening on ${base}`;
    // A slow machine needed more than 120 s: `launch` stops it at `timeoutMs`.
    while (!exited && !run.output().includes(mine))
      await new Promise((r) => setTimeout(r, 100));
    if (!run.output().includes(mine)) {
      if (exited && /EADDRINUSE/.test(run.output()) && attempt < 3) continue;
      return { run, port: p, base, health: null };
    }
    for (let i = 0; i < 100; i++) {
      try {
        const r = await get(`${base}/api/health`);
        if (r.status === 200) return { run, port: p, base, health: r.json() };
      } catch {
        // not answering yet
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return { run, port: p, base, health: null };
  }
}

// #25 follow-up: by default a plugin install's first run waits for the
// Human to create the company on the setup page (PACIOLI_COMPANY_SETUP=page,
// set by the launcher). No PACIOLI_COMPANY_* variables are used.
test('plugin start: the first run creates the company on the setup page; a restart opens it', async (t) => {
  const pageDir = hostFolder('app-page');
  answer = pageDir;
  const fresh = env();
  delete fresh.PACIOLI_COMPANY_NAME;
  delete fresh.PACIOLI_COUNTRY;
  const up = await launchUp(
    (p) => ({ ...fresh, RTX_PORT: String(p) }),
    300_000
  );
  let { run, base } = up;
  const { port, health } = up;
  t.ok(health, 'healthy');
  if (!health) {
    t.comment(run.output());
    run.child.kill('SIGTERM');
    return;
  }
  t.deepEqual(
    [health.company, health.setup],
    [null, { firstRun: 'pending', shownAt: null }],
    'no company yet; token not shown'
  );
  t.notOk(
    fs.existsSync(path.join(pageDir, 'pacioli.books.db')),
    'no company file yet'
  );
  const shown = await get(`${base}/api/setup`);
  t.equal(
    shown.json().dataDir,
    '~/.realtimex.ai/Resources/local-apps/app-page',
    'the setup page names the host folder as ~/…, as on a real host (#56)'
  );
  const homePage = await get(`${base}/`);
  t.notEqual(homePage.status, 302, '/ serves the UI, not a redirect to /setup');
  const setup = (await get(`${base}/api/setup/company`)).json();
  t.deepEqual(
    [setup.setupNeeded, setup.mode, setup.claim],
    [true, 'page', { required: true, done: false }],
    'GET /api/setup/company: page mode, the claim first'
  );
  const askStatus = (headers: Record<string, string>) =>
    get(`${base}/api/agent-tools/get_setup_status`, headers, 'POST', {});
  // Issue 363: a new company asks for the agent key the launcher made.
  const status = async () =>
    (
      (
        await askStatus({
          authorization: `Bearer ${fs
            .readFileSync(path.join(pageDir, 'agent.token'), 'utf8')
            .trim()}`,
        })
      ).json() as { result: Record<string, unknown> }
    ).result;
  t.deepEqual(
    [(await status()).setupNeeded, (await status()).claimDone],
    [true, false],
    'get_setup_status: setup needed'
  );

  const browser = {
    origin: `http://127.0.0.1:${port}`,
    'sec-fetch-site': 'same-origin',
  };
  const claim = await get(`${base}/api/setup/claim`, browser, 'POST', {
    confirm: 'show-once',
  });
  const token = fs
    .readFileSync(path.join(pageDir, 'approver.token'), 'utf8')
    .trim();
  t.deepEqual([claim.status, claim.json().token], [200, token], 'claimed once');
  t.equal(
    fs.statSync(path.join(pageDir, 'approver.claimed')).mode & 0o777,
    0o600,
    'approver.claimed mode 0600'
  );
  t.equal(
    (
      await get(`${base}/api/setup/claim`, browser, 'POST', {
        confirm: 'show-once',
      })
    ).status,
    410,
    'not twice'
  );

  const created = await get(
    `${base}/api/setup/company`,
    { ...browser, authorization: `Bearer ${token}` },
    'POST',
    { companyName: 'Page Test Co', country: 'United States' }
  );
  t.equal(created.status, 200, 'the company is created with the token');
  t.deepEqual(
    [
      (await status()).setupNeeded,
      ((await status()).company as { name: string }).name,
    ],
    [false, 'Page Test Co'],
    'get_setup_status: ready'
  );
  const bare = await askStatus({});
  t.deepEqual(
    [
      bare.status,
      (bare.json().details as { reason?: string } | undefined)?.reason,
    ],
    [401, 'agent_key_always'],
    'without the key: refused from the first call'
  );
  t.equal(
    fs.statSync(path.join(pageDir, 'pacioli.books.db')).mode & 0o777,
    0o600,
    'company file in the host folder, mode 0600'
  );
  const agentBefore = fs.readFileSync(
    path.join(pageDir, 'agent.token'),
    'utf8'
  );

  // Issue 414: the setup page's way back for whoever lost the key. Only
  // approver.claimed goes, while Pacioli runs; the same key is shown once.
  const signedIn = async () =>
    (
      await get(`${base}/api/approvals/whoami`, {
        authorization: `Bearer ${token}`,
      })
    ).json();
  const before = await signedIn();
  t.equal(before.kind, 'owner', 'the key signs in');
  const acts = async () =>
    (
      await get(`${base}/api/approvals/actions`, {
        authorization: `Bearer ${token}`,
      })
    ).json();
  const actsBefore = await acts();
  t.ok(Array.isArray(actsBefore.actions), 'the recorded actions are read');
  fs.renameSync(
    path.join(pageDir, 'approver.claimed'),
    path.join(pageDir, 'approver.claimed.old')
  );
  const once = () =>
    get(`${base}/api/setup/claim`, browser, 'POST', { confirm: 'show-once' });
  const shownAgain = await once();
  t.deepEqual(
    [shownAgain.status, shownAgain.json().token === token],
    [200, true],
    'only approver.claimed moved, no restart: the same key again'
  );
  t.equal((await once()).status, 410, 'and once');
  t.deepEqual(
    [
      fs.readFileSync(path.join(pageDir, 'approver.token'), 'utf8').trim(),
      fs.readFileSync(path.join(pageDir, 'agent.token'), 'utf8'),
      await signedIn(),
      await acts(),
    ],
    [token, agentBefore, before, actsBefore],
    'nothing else changed: both keys, the sign-in, the recorded actions'
  );
  run.child.kill('SIGTERM');
  await run.exit;

  // #54 (lead r40): the Local App never runs the test runner's books-sound
  // check, even with IS_TEST and BOOKS_SOUND=on in its environment. A spy
  // (tests/serverCompanySpy.cjs) watches the restart, which opens the
  // company through createServerFyo.
  const spyOut = path.join(scratch, 'server-company-spy.jsonl');
  // The same port again; another, if a shard's server took it meanwhile.
  const restarted = await launchUp(
    (p) => ({
      ...fresh,
      RTX_PORT: String(p),
      NODE_OPTIONS: `--require ${JSON.stringify(
        path.join(root, 'tests', 'serverCompanySpy.cjs')
      )}`,
      PACIOLI_SPY_OUT: spyOut,
      IS_TEST: 'true',
      BOOKS_SOUND: 'on',
    }),
    300_000,
    port
  );
  ({ run, base } = restarted);
  const again = restarted.health;
  t.equal(
    (again?.company as { name: string } | undefined)?.name,
    'Page Test Co',
    'restart: the books open'
  );
  t.deepEqual(
    (await get(`${base}/api/setup/company`)).json(),
    { setupNeeded: false },
    'restart: no setup again'
  );
  t.notEqual(
    (await get(`${base}/`)).status,
    302,
    'restart: / is not sent to /setup'
  );
  t.equal(
    fs.readFileSync(path.join(pageDir, 'agent.token'), 'utf8'),
    agentBefore,
    'restart: agent.token is not made again (#46)'
  );
  run.child.kill('SIGTERM');
  await run.exit;
  const events = fs.existsSync(spyOut)
    ? fs
        .readFileSync(spyOut, 'utf8')
        .trim()
        .split('\n')
        .map(
          (l) =>
            JSON.parse(l) as { event: string; hook?: string; file?: string }
        )
    : [];
  t.ok(
    events.some((e) => e.event === 'read'),
    'restart: the spy saw the company made (createServerFyo)'
  );
  t.deepEqual(
    // Loaded is not run (rta:check imports tests/vietnam.ts, which imports
    // tests/helpers.ts, which imports the check): the spy wraps the check's
    // functions as it loads and records any call.
    events.filter(
      (e) =>
        !(e.event === 'loaded' && /booksSound/.test(e.file ?? '')) &&
        (e.event !== 'read' || e.hook !== 'undefined')
    ),
    [],
    'restart: no hook registered or found; the check never called, the harness never loaded'
  );
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta untouched');
});

test("plugin start (#46, lead r59): main's agent token: the env wins; a file others can read, a short one, or one equal to the approver token stops the start", async (t) => {
  const folder = (id: string, files: Record<string, [string, number]>) => {
    const dir = hostFolder(id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const [name, [text, mode]] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), text, { mode });
      fs.chmodSync(path.join(dir, name), mode);
    }
    return dir;
  };
  const approver = 'a'.repeat(64);
  const refused = async (
    id: string,
    files: Record<string, [string, number]>,
    words: RegExp,
    what: string
  ) => {
    answer = folder(id, {
      'approver.token': [`${approver}\n`, 0o600],
      ...files,
    });
    const run = launch(env({ RTX_PORT: String(await freePort()) }));
    const code = await run.exit;
    t.deepEqual(
      [code, words.test(run.output())],
      [1, true],
      `${what}: exit 1, saying why`
    );
    t.notOk(run.output().includes(approver), `${what}: no token in the output`);
  };
  await refused(
    'app-agent-mode',
    { 'agent.token': [`${'b'.repeat(64)}\n`, 0o644] },
    /can be read by other users \(mode 644\)/,
    'agent.token mode 0644'
  );
  // verifier-2 r50 note 1: group-readable is refused too (mode & 0o077).
  await refused(
    'app-agent-mode-640',
    { 'agent.token': [`${'b'.repeat(64)}\n`, 0o640] },
    /can be read by other users \(mode 640\)/,
    'agent.token mode 0640'
  );
  await refused(
    'app-agent-short',
    { 'agent.token': ['short\n', 0o600] },
    /empty or shorter than 24 characters/,
    'a short agent.token'
  );
  await refused(
    'app-agent-same',
    { 'agent.token': [`${approver}\n`, 0o600] },
    /approver token and the agent token are the same/,
    'agent.token equal to approver.token'
  );
  // #65 (agent-dev r117 note 2): never of a cashier's sign-in shape.
  await refused(
    'app-agent-cashier',
    { 'agent.token': [`pacioli-cashier-${'e'.repeat(64)}\n`, 0o600] },
    /the agent token starts with pacioli-cashier-/,
    'agent.token of the cashier shape'
  );
  await refused(
    'app-approver-cashier',
    {
      'approver.token': [`pacioli-cashier-${'f'.repeat(64)}\n`, 0o600],
      'agent.token': [`${'b'.repeat(64)}\n`, 0o600],
    },
    /the approver token starts with pacioli-cashier-/,
    'approver.token of the cashier shape'
  );

  // The env wins: no file is made, and the start says where it came from.
  const envDir = folder('app-agent-env', {});
  answer = envDir;
  const port = await freePort();
  const run = launch(
    env({ RTX_PORT: String(port), PACIOLI_AGENT_TOOL_TOKEN: 'c'.repeat(64) }),
    300_000
  );
  for (let i = 0; i < 240 && !/agent token from/.test(run.output()); i++)
    await new Promise((r) => setTimeout(r, 250));
  t.deepEqual(
    [
      /agent token from env PACIOLI_AGENT_TOOL_TOKEN/.test(run.output()),
      fs.existsSync(path.join(envDir, 'agent.token')),
    ],
    [true, false],
    'PACIOLI_AGENT_TOOL_TOKEN set: used, and no agent.token made'
  );
  run.child.kill('SIGTERM');
  await run.exit;
  answer = hostDir;
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta untouched');
});

test('plugin start (#46, lead r60): an approver.token other users can read stops the start; 0600 and the env start', async (t) => {
  const approver = 'd'.repeat(64);
  const withApprover = (id: string, mode: number) => {
    const dir = hostFolder(id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'approver.token'), `${approver}\n`, {
      mode,
    });
    fs.chmodSync(path.join(dir, 'approver.token'), mode);
    return dir;
  };
  for (const mode of [0o644, 0o640]) {
    const dir = withApprover(`app-approver-${mode.toString(8)}`, mode);
    answer = dir;
    const run = launch(env({ RTX_PORT: String(await freePort()) }));
    const code = await run.exit;
    const file = path.join(dir, 'approver.token');
    t.deepEqual(
      [
        code,
        run
          .output()
          .includes(
            `the approver token ${file} can be read by other users (mode ${mode.toString(
              8
            )}): chmod 600 ${file}`
          ),
        run.output().includes(approver),
        fs.existsSync(path.join(dir, 'pacioli.books.db')),
      ],
      [1, true, false, false],
      `approver.token mode 0${mode.toString(
        8
      )}: exit 1, naming the file and chmod 600, no token printed, nothing opened`
    );
  }

  // A hand-made 0600 file starts.
  const okDir = withApprover('app-approver-600', 0o600);
  answer = okDir;
  const run = launch(env({ RTX_PORT: String(await freePort()) }), 300_000);
  const said = (re: RegExp) => re.test(run.output());
  for (let i = 0; i < 240 && !said(/approver token from/); i++)
    await new Promise((r) => setTimeout(r, 250));
  t.ok(
    said(
      new RegExp(
        `approver token from ${path
          .join(okDir, 'approver.token')
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`
      )
    ),
    'approver.token mode 0600: starts'
  );
  run.child.kill('SIGTERM');
  await run.exit;
  answer = hostDir;

  // The env token (a developer install; a plugin install refuses it) has
  // no file, so nothing is checked: it starts.
  const devDir = path.join(scratch, 'dev-env-approver');
  fs.mkdirSync(devDir, { recursive: true, mode: 0o700 });
  const dev = spawn(process.execPath, ['local-app/start.js'], {
    cwd: root,
    env: {
      ...env({ RTX_PORT: String(await freePort()) }),
      PACIOLI_DATA_DIR: devDir,
      PACIOLI_APPROVER_TOKEN: 'e'.repeat(64),
    },
  });
  let devOut = '';
  dev.stdout?.on('data', (d: Buffer) => (devOut += d.toString()));
  dev.stderr?.on('data', (d: Buffer) => (devOut += d.toString()));
  for (let i = 0; i < 240 && !/approver token from/.test(devOut); i++)
    await new Promise((r) => setTimeout(r, 250));
  t.deepEqual(
    [
      /approver token from env PACIOLI_APPROVER_TOKEN/.test(devOut),
      fs.existsSync(path.join(devDir, 'approver.token')),
    ],
    [true, false],
    'PACIOLI_APPROVER_TOKEN set, no file: starts, nothing to check'
  );
  await new Promise<void>((r) => {
    dev.on('exit', () => r());
    dev.kill('SIGTERM');
  });
  t.deepEqual(fs.readdirSync(rta), [], '~/.pacioli/rta untouched');
});

// #68 (lead r99): the approver key's alert closes by itself only when the
// launcher made main a new key at this start. A restart, a touched key file
// or a data folder copied without its times (cp -R) leaves it up.
test('#68 (lead r99): the approver-key alert closes on a key the launcher made, not on a restart, a touch or a copy', async (t) => {
  const data = path.join(scratch, 'dev-r99');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  const keyFile = (dir: string) => path.join(dir, 'approver.token');
  const startDev = async (
    dir: string,
    extra: Record<string, string> = {},
    port?: number
  ) => {
    port ??= await freePort();
    const child = spawn(process.execPath, ['local-app/start.js'], {
      cwd: root,
      env: {
        ...env({ RTX_PORT: String(port) }),
        PACIOLI_DATA_DIR: dir,
        ...extra,
      },
    });
    let out = '';
    let exited = false;
    // brief 10 H3b: waits are told by the child (its output, its exit),
    // not polled every 50–500 ms.
    const waiters = new Set<() => void>();
    const wake = () => [...waiters].forEach((w) => w());
    const onData = (d: Buffer) => {
      out += d.toString();
      wake();
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', () => {
      exited = true;
      wake();
    });
    /** True once `re` is in the output; false on exit or after `ms`. */
    const until = (re: RegExp, ms: number) =>
      new Promise<boolean>((resolve) => {
        const check = () => {
          if (re.test(out)) done(true);
          else if (exited) done(false);
        };
        const timer = setTimeout(() => done(re.test(out)), ms);
        const done = (v: boolean) => {
          clearTimeout(timer);
          waiters.delete(check);
          resolve(v);
        };
        waiters.add(check);
        check();
      });
    const base = `http://127.0.0.1:${port}`;
    // The server says when it listens (server/index.ts); then one health
    // read, not a 500 ms poll.
    const up =
      (await until(/\[pacioli\] listening on /, 300_000)) &&
      (await get(`${base}/api/health`).catch(() => ({ status: 0 }))).status ===
        200;
    const key = fs.readFileSync(keyFile(dir), 'utf8').trim();
    const auth = { authorization: `Bearer ${key}` };
    return {
      up,
      output: () => out,
      // lead, from agent-dev r169: the state can be read before the line
      // arrives (dgx), so wait for it, up to 10 s.
      saw: (re: RegExp) => until(re, 10_000),
      leak: async () =>
        (
          await get(
            `${base}/api/agent-tools/get_setup_status`,
            auth,
            'POST',
            {}
          )
        ).status,
      state: async () => {
        const r = await get(`${base}/api/agent-access`, auth);
        const c = (r.json().company ?? {}) as Record<string, unknown>;
        return [r.status, c.open, c.dismissedBy ?? null];
      },
      stop: () =>
        new Promise<void>((resolve) => {
          if (exited) return resolve();
          child.on('exit', () => resolve());
          child.kill('SIGTERM');
        }),
    };
  };
  const steps: unknown[] = [];
  const closedSays = /approver key was replaced/;
  try {
    // The first start makes the key; the agent sends it: the alert is up.
    let run = await startDev(data);
    steps.push([
      'first',
      run.up,
      /created approver token/.test(run.output()),
      await run.leak(),
      await run.state(),
    ]);
    await run.stop();
    // brief 10 H3b: one start for every change that must leave it up, so
    // four starts, not six (two of them at once: three boots' time). The data folder copied without its times (cp
    // -R), its key file then touched (newer than the refusal, same key),
    // started again with a new-key time handed in from outside (the
    // launcher's to set, so ignored). The server closes the alert only on
    // the launcher's own new-key time and never reads a key file's times
    // (server/agentRefusals.ts, approverKeyCreatedAt), so none of these can
    // hide another: any one closing it shows here as closed.
    const copy = path.join(scratch, 'dev-r99-copy');
    const cp = spawnSync('cp', ['-R', data, copy]);
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(keyFile(copy), later, later);
    const sameKey =
      fs.readFileSync(keyFile(copy), 'utf8') ===
      fs.readFileSync(keyFile(data), 'utf8');
    // A real replacement: the key moved aside, the launcher makes a new one.
    // brief 10 H3b: started beside the copy's (another folder, another
    // port), so the two boots overlap.
    const oldKey = fs.readFileSync(keyFile(data), 'utf8');
    fs.renameSync(keyFile(data), `${keyFile(data)}.old`);
    const ports = [await freePort()];
    while (ports.length < 2) {
      const p = await freePort();
      if (!ports.includes(p)) ports.push(p);
    }
    const [kept, replaced] = await Promise.all([
      startDev(
        copy,
        {
          PACIOLI_APPROVER_TOKEN_CREATED_AT: new Date(
            Date.now() + 3600_000
          ).toISOString(),
        },
        ports[0]
      ),
      startDev(data, {}, ports[1]),
    ]);
    try {
      steps.push([
        'cp -R, touched, outside time',
        cp.status,
        sameKey,
        kept.up,
        await kept.state(),
        closedSays.test(kept.output()),
      ]);
      steps.push([
        'replaced',
        /created approver token/.test(replaced.output()),
        fs.readFileSync(keyFile(data), 'utf8') !== oldKey,
        await replaced.state(),
        await replaced.saw(closedSays),
        replaced.output().includes(oldKey.trim()),
      ]);
    } finally {
      await Promise.all([kept.stop(), replaced.stop()]);
    }
    // And it stays closed on the next start (no new key made then).
    run = await startDev(data);
    steps.push(['after', await run.state(), closedSays.test(run.output())]);
    await run.stop();
  } finally {
    t.deepEqual(
      steps,
      [
        ['first', true, true, 403, [200, true, null]],
        [
          'cp -R, touched, outside time',
          0,
          true,
          true,
          [200, true, null],
          false,
        ],
        ['replaced', true, true, [200, false, 'key_replaced'], true, false],
        ['after', [200, false, 'key_replaced'], false],
      ],
      'the agent sends the approver key: up; a start again from a copy without times (cp -R), its key file touched and a new-key time from outside (ignored), leaves it up; the key moved aside and made again by the launcher closes it (key_replaced), and it stays closed; the old key is never printed'
    );
  }
});

test('plugin start: close', async (t) => {
  await new Promise<void>((resolve) => sdk.close(() => resolve()));
  fs.rmSync(scratch, { recursive: true, force: true });
  t.notOk(fs.existsSync(scratch), 'closed; the scratch folder removed');
});
