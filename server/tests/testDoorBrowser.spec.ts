/**
 * The computer's own door, in a real browser (the Lead's decision, 28
 * December 2026): a page of another address, open in the owner's browser,
 * sends what it can send without asking first to Pacioli on this computer.
 * Every request is counted as it arrives, with the status Pacioli answered;
 * the file's writes are counted around it. Pacioli's own page, top level and
 * in a frame, and under each of its names, still works.
 *
 * Chromium as testApprovalUi finds one: PACIOLI_CHROMIUM, else on Linux
 * Playwright's headless shell, else Playwright's own. Without one it says so
 * and skips. Synthetic company in the run's temp folder only.
 */
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import test from 'tape';
import { RunningServer, startServer } from 'server/app';
import { agentRefusalsView } from '../agentRefusals';
import { companyFyo, mainCompany } from '../companies';

type Any = any;
const KEY = 'door-approver-key-0123456789abcdefghijklmnopq';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-door-'));
const PASSWORD = 'lanterns over the quiet harbour';
/** A name of another site that points at this computer (a rebound name). */
const REBOUND = 'pages.another-site.example';

let running: RunningServer | null = null;
let foreign: http.Server | null = null;
let browser: import('playwright').Browser | null = null;

async function call(p: string, body: unknown, headers = {}) {
  const res = await fetch(`${running!.url}${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const json: Any = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function launch(): Promise<import('playwright').Browser | null> {
  const envChromium = process.env.PACIOLI_CHROMIUM ?? '';
  const { chromium } = await import('playwright');
  const args = [`--host-resolver-rules=MAP ${REBOUND} 127.0.0.1`];
  if (envChromium && fs.existsSync(envChromium))
    return chromium.launch({ executablePath: envChromium, args });
  if (process.platform === 'linux')
    return chromium.launch({ args }).catch((err) => {
      // Only a browser that isn't installed (GitHub's Linux machines) is a
      // skip; any other fault at launch stays a failure, as testApprovalUi.
      if (/Executable doesn't exist/i.test(String(err))) return null;
      throw err;
    });
  try {
    const own = chromium.executablePath();
    return fs.existsSync(own)
      ? chromium.launch({ executablePath: own, args })
      : null;
  } catch {
    return null;
  }
}

/** What reached Pacioli while `run` ran: path, headers, and its answer. */
async function arrivals(run: () => Promise<unknown>) {
  const seen: string[] = [];
  // Not the icon: a Chromium with a window (a Mac's) asks for it by itself.
  const on = (req: http.IncomingMessage, res: http.ServerResponse) =>
    req.url !== '/favicon.ico' &&
    res.on('finish', () =>
      seen.push(
        `${req.method} ${req.url} host=${req.headers.host} origin=${req.headers.origin} site=${req.headers['sec-fetch-site']} type=${req.headers['content-type']} -> ${res.statusCode}`
      )
    );
  running!.server.on('request', on);
  const writes = companyFyo()!.db.writes;
  try {
    await run();
    await new Promise((r) => setTimeout(r, 300));
  } finally {
    running!.server.off('request', on);
  }
  return { seen, wrote: companyFyo()!.db.writes - writes };
}

test('door, browser: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  // Made without an agent key, as an older company (issue 363's spec).
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Door Co', country: 'Vietnam' },
  });
  // As in an older company: the agent's tools answer here without a key.
  const keyless = await call('/api/agent-tools/get_setup_status', {});
  console.log(`@DOOR keyless-from-a-program ${keyless.status}`);
  t.equal(
    keyless.status,
    200,
    'the case: the tools answer a program here without a key'
  );
  foreign = http.createServer((_req, res) =>
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end('<!doctype html><title>Another site</title><p>Another site</p>')
  );
  await new Promise<void>((r) => foreign!.listen(0, '127.0.0.1', r));
  browser = await launch();
  // "SKIP:" first, so a farm log can be searched for it.
  if (!browser)
    t.skip(
      `SKIP: no Chromium on this host (PACIOLI_CHROMIUM unset or missing; Playwright's not downloaded): the door's browser checks did not run`
    );
});

/** The owner's record of refused and keyless calls (Home's alert). */
const record = () => JSON.stringify(agentRefusalsView(mainCompany().id));
const PARTY = (name: string) =>
  JSON.stringify({
    name,
    role: 'Customer',
    idempotencyKey: `door-${name}`,
    agentId: 'another-site',
    reason: 'synthetic',
  });

/** The rig's three forms, and the quoted one, from a page of another site. */
async function blindCalls(tag: string) {
  const port = (foreign!.address() as Any).port;
  const page = await browser!.newPage();
  await page.goto(`http://localhost:${port}/`);
  const to = running!.url;
  const before = record();
  const sent = await arrivals(() =>
    page.evaluate(
      async ({ base, bodies }) => {
        const blind = (p: string, init: RequestInit) =>
          fetch(`${base}${p}`, {
            method: 'POST',
            mode: 'no-cors',
            ...init,
          }).catch(() => null);
        // Without quotes: a quote mark makes the browser drop the header.
        const odd = { 'content-type': 'text/plain; x=application/json' };
        // An empty body: no type at all.
        await blind('/api/agent-tools/get_setup_status', {});
        // The odd type, with a body that writes.
        await blind('/api/agent-tools/create_party', {
          headers: odd,
          body: bodies[0],
        });
        // A form, as plain text.
        await blind('/api/agent-tools/create_party', {
          headers: { 'content-type': 'text/plain' },
          body: bodies[1],
        });
        // With quotes: the browser drops this type (text/plain is sent).
        await blind('/api/agent-tools/create_party', {
          headers: { 'content-type': 'text/plain; x="application/json"' },
          body: bodies[2],
        });
      },
      {
        base: to,
        bodies: [
          PARTY('Foreign Sample'),
          PARTY('Foreign Plain'),
          PARTY('Foreign Quoted'),
        ],
      }
    )
  );
  await page.close();
  for (const line of sent.seen) console.log(`@DOOR foreign ${tag} ${line}`);
  console.log(`@DOOR foreign ${tag} wrote ${sent.wrote}`);
  const recorded = record() !== before;
  console.log(`@DOOR foreign ${tag} recorded ${recorded}`);
  const names = JSON.stringify(
    await companyFyo()!.db.getAllRaw('Party', { fields: ['name'] })
  );
  const made = (names.match(/Foreign \w+/g) ?? []).join(',');
  console.log(`@DOOR foreign ${tag} parties ${made || 'none'}`);
  return { sent, recorded, made };
}

test('door, browser: a page of another address writes, counts and records nothing', async (t) => {
  if (!browser) return t.end();
  const { sent, recorded, made } = await blindCalls('no-key-needed');
  t.equal(sent.seen.length, 4, 'the browser sent all four, without asking');
  t.ok(
    sent.seen.every((s) => / -> (403|415)$/.test(s)),
    'each refused, with 403 or 415'
  );
  t.equal(sent.wrote, 0, 'nothing was written to the company’s file');
  t.equal(made, '', 'no party was made');
  t.notOk(recorded, 'nothing was recorded for the owner');
});

test('door, browser: a page of another address counts no wrong try', async (t) => {
  if (!browser) return t.end();
  const made = await call(
    '/api/users',
    {
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'synthetic',
      kind: 'approver',
      fullName: 'Lan Sample',
    },
    { authorization: `Bearer ${KEY}` }
  );
  t.equal(made.status, 201, 'an approver');
  const first = await call('/api/sign-in', {
    name: 'Lan Sample',
    password: made.json.passphrase,
    newPassword: PASSWORD,
  });
  t.equal(first.status, 200, 'who signed in once with her own password');
  // Now a key is needed (a live named person): refused all the same, and
  // Home's alert isn't filled by it.
  const keyed = await blindCalls('key-needed');
  t.ok(
    keyed.sent.seen.length === 4 &&
      keyed.sent.seen.every((l) => / -> (403|415)$/.test(l)),
    'where a key is needed: each refused, with 403 or 415'
  );
  t.notOk(keyed.recorded, 'and nothing recorded for the owner');
  const port = (foreign!.address() as Any).port;
  const page = await browser.newPage();
  await page.goto(`http://localhost:${port}/`);
  const sent = await arrivals(() =>
    page.evaluate(async (base) => {
      for (let i = 0; i < 6; i++)
        await fetch(`${base}/api/sign-in`, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'content-type': 'text/plain; x=application/json' },
          body: JSON.stringify({ name: 'Lan Sample', password: 'wrong' }),
        }).catch(() => null);
    }, running!.url)
  );
  await page.close();
  for (const line of sent.seen) console.log(`@DOOR foreign ${line}`);
  t.equal(sent.seen.length, 6, 'the browser sent all six');
  t.ok(
    sent.seen.every((s) => / -> (403|415)$/.test(s)),
    'each refused, with 403 or 415'
  );
  const right = await call('/api/sign-in', {
    name: 'Lan Sample',
    password: PASSWORD,
  });
  console.log(
    `@DOOR right-password ${right.status} wrongTries=${right.json?.wrongTries}`
  );
  t.deepEqual(
    [right.status, right.json?.wrongTries],
    [200, 0],
    'the right password: in at once, no wrong try counted'
  );
});

test('door, browser: Pacioli’s own page, top level and in a frame, under each name', async (t) => {
  if (!browser) return t.end();
  const port = running!.port;
  const signIn = async (frame: import('playwright').Frame) =>
    frame.evaluate(async (password) => {
      const res = await fetch('/api/sign-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Lan Sample', password }),
      });
      return res.status;
    }, PASSWORD);
  for (const name of ['127.0.0.1', 'localhost']) {
    const page = await browser.newPage();
    await page.goto(`http://${name}:${port}/api/health`);
    const top = await arrivals(async () =>
      console.log(`@DOOR own ${name} top ${await signIn(page.mainFrame())}`)
    );
    for (const line of top.seen) console.log(`@DOOR own-headers ${line}`);
    t.ok(/ -> 200$/.test(top.seen[0] ?? ''), `${name}: the page signs in`);
    // In a frame of another page, as RealTimeX shows it.
    const host = (foreign!.address() as Any).port;
    await page.goto(`http://localhost:${host}/`);
    await page.setContent(
      `<iframe src="http://${name}:${port}/api/health"></iframe>`
    );
    const frame = page.frames().find((f) => f.url().includes(`:${port}/`))!;
    await frame.waitForLoadState();
    const framed = await arrivals(async () =>
      console.log(`@DOOR own ${name} frame ${await signIn(frame)}`)
    );
    for (const line of framed.seen) console.log(`@DOOR own-headers ${line}`);
    t.ok(/ -> 200$/.test(framed.seen[0] ?? ''), `${name}: in a frame, too`);
    await page.close();
  }
  // A rebound name: the browser thinks it is that page's own origin.
  const page = await browser.newPage();
  await page.goto(`http://${REBOUND}:${port}/api/health`).catch(() => null);
  const rebound = await arrivals(async () =>
    console.log(
      `@DOOR rebound ${await signIn(page.mainFrame()).catch((e) => String(e))}`
    )
  );
  for (const line of rebound.seen) console.log(`@DOOR rebound-headers ${line}`);
  // The sign-in lets it in with the right password, as today (the Lead,
  // 22:03Z); the agent's tools refuse it.
  t.ok(
    / -> 200$/.test(rebound.seen[0] ?? ''),
    'a rebound name: signs in, as today'
  );
  const tools = await arrivals(async () =>
    console.log(
      `@DOOR rebound-tool ${await page.evaluate(async () => {
        const res = await fetch('/api/agent-tools/get_setup_status', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        });
        return res.status;
      })}`
    )
  );
  for (const line of tools.seen)
    console.log(`@DOOR rebound-tool-headers ${line}`);
  t.ok(
    tools.seen.length === 1 && / -> 403$/.test(tools.seen[0]),
    'a rebound name at the agent’s tools: refused'
  );
  await page.close();
});

test('door, browser: teardown', async (t) => {
  await browser?.close();
  await new Promise<void>((r) => (foreign ? foreign.close(() => r()) : r()));
  await running?.close();
  running = null;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass();
});
