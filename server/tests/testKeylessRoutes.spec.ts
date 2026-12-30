/**
 * Every route of the main port that answers without a key, with what it
 * writes, counts or runs (the Lead's decision, 28 December 2026). A page of
 * another address, open in the owner's browser, can send these a simple
 * request without asking first. So a new one makes this red until it is
 * listed here, and one that writes, counts or runs asks server/ownPage.ts
 * first. The list is the running server's own table, not one made apart.
 *
 * In an older company (made without an agent key, issue 363's spec), where
 * the agent's tools answer without a key. Synthetic company in the run's temp
 * folder only.
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import test from 'tape';
import { RunningServer, startServer } from 'server/app';
import { companyFyo } from '../companies';

type Any = any;
const KEY = 'keyless-approver-key-0123456789abcdefghijklmn';
const AGENT = 'keyless-agent-key-0123456789abcdefghijklmnop';
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_SETUP_CLAIM_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-keyless-'));
const FOREIGN = {
  origin: 'https://another-site.example',
  'sec-fetch-site': 'cross-site',
  'sec-fetch-mode': 'no-cors',
};
const REBOUND = {
  host: 'pages.another-site.example',
  origin: 'http://pages.another-site.example',
  'sec-fetch-site': 'same-origin',
};

/**
 * What answers without a key, and what it does. `asks`: it asks
 * server/ownPage.ts first, so a page of another address gets 403. All the
 * agent's tools are one entry.
 */
const KEYLESS: Record<string, { does: string; asks?: true }> = {
  'GET /': { does: 'reads: the page' },
  'GET /assets/:file': { does: 'reads: the page’s files' },
  'GET /health': { does: 'reads: up or not' },
  'GET /api/health': { does: 'reads: up or not, and the setup state' },
  'GET /api': { does: 'reads: the list of routes' },
  'GET /api/sign-in-help': { does: 'reads: what the sign-in page says' },
  'GET /api/setup': { does: 'reads: whether the token was shown' },
  'GET /api/setup/company': { does: 'reads: whether a company exists' },
  'POST /api/setup/company': {
    does: 'refuses: a company exists (409); before, it needs the approver key',
  },
  'GET /setup': { does: 'reads: the first-run page' },
  'GET /setup/:file': { does: 'reads: its files' },
  'GET /pdf-frame/:file': { does: 'reads: the PDF viewer’s page' },
  'GET /pdf-frame/pdfjs/:file': { does: 'reads: the PDF viewer’s files' },
  'GET /api/agent-tools': {
    does: 'reads: the list of tools, not recorded',
    asks: true,
  },
  'POST /api/agent-tools/*': {
    does: 'runs the tool (writes what it writes), or records the refusal',
    asks: true,
  },
  'POST /api/setup/claim': {
    does: 'writes approver.claimed: shows the approver token once',
    asks: true,
  },
  'POST /api/sign-in': {
    does: 'counts a try for the name; a right password opens a browser',
    asks: true,
  },
};
const entryOf = (method: string, pattern: string) =>
  method === 'POST' && pattern.startsWith('/api/agent-tools/')
    ? 'POST /api/agent-tools/*'
    : `${method} ${pattern}`;

let running: RunningServer | null = null;
/** With headers of its own, a Host too, which fetch won't send. */
const ask = (
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: string
) =>
  new Promise<{
    status: number;
    text: string;
    headers: http.IncomingHttpHeaders;
  }>((resolve, reject) => {
    const url = new URL(p, running!.url);
    const req = http.request(
      {
        host: url.hostname,
        port: url.port,
        path: url.pathname,
        method,
        headers,
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, text, headers: res.headers })
        );
      }
    );
    req.on('error', reject);
    req.end(body);
  });
const json = { 'content-type': 'application/json' };
/** A name nobody has, a new one each time: each wrong try counts. */
let nobodies = 0;
const nobody = () =>
  JSON.stringify({ name: `Nobody Sample ${++nobodies}`, password: 'x' });

test('keyless: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  // Made without an agent key, as an older company: the tools answer.
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Keyless Co', country: 'Vietnam' },
  });
  const tool = await ask(
    'POST',
    '/api/agent-tools/get_setup_status',
    json,
    '{}'
  );
  t.equal(tool.status, 200, 'the case: a program calls a tool without a key');
});

test('keyless: every route that answers without a key is listed, and writes only as listed', async (t) => {
  const fyo = companyFyo()!;
  const answered = new Set<string>();
  const wrote: string[] = [];
  const { routes } = running!.router;
  for (const { method, pattern } of routes) {
    if (method === 'HEAD') continue;
    const at = pattern.replace(/:\w+/g, 'none');
    const before = fyo.db.writes;
    const { status, text } = await ask(
      method,
      at,
      method === 'GET' ? {} : json,
      method === 'GET' ? undefined : '{}'
    );
    const code = String(
      (() => {
        try {
          const j = JSON.parse(text);
          return j?.error?.code ?? j?.code ?? '';
        } catch {
          return '';
        }
      })()
    );
    const name = entryOf(method, pattern);
    // Refused for want of a key: every company route, and the waiting
    // browser's own two (they need that browser's key).
    const refused =
      status === 401 ||
      (status === 403 && /token|key|credential|approver/i.test(code));
    if (!refused) answered.add(name);
    if (fyo.db.writes !== before && !KEYLESS[name]?.does.startsWith('runs'))
      wrote.push(`${name}: ${status} ${code}`);
  }
  console.log(`@KEYLESS ${JSON.stringify([...answered])}`);
  t.deepEqual(
    [...answered].sort(),
    Object.keys(KEYLESS).sort(),
    `${routes.length} routes: only these answer without a key`
  );
  t.deepEqual(wrote, [], 'and none of the rest wrote to the company’s file');
});

test('keyless: a page of another address, or under a rebound name, gets 403 where a route writes, counts or runs', async (t) => {
  const fyo = companyFyo()!;
  // The first-run claim is on only with its file named (read per request).
  process.env.PACIOLI_SETUP_CLAIM_FILE = path.join(dir, 'approver.claimed');
  for (const [name, { asks }] of Object.entries(KEYLESS)) {
    if (!asks) continue;
    const [method, pattern] = name.split(' ');
    const at = pattern.replace('*', 'create_party');
    const body =
      method === 'GET'
        ? undefined
        : JSON.stringify({ name: 'Foreign Sample', password: 'a wrong one' });
    for (const [kind, headers] of [
      ['another site', FOREIGN],
      ['a rebound name', REBOUND],
      ['a sandboxed frame', { origin: 'null' }],
      [
        'another port',
        { origin: 'http://127.0.0.1:1', 'sec-fetch-site': 'same-site' },
      ],
    ] as const) {
      // The sign-in lets a rebound name in, as today (the Lead, 22:03Z:
      // the browser says same-origin); every other door refuses it.
      if (name === 'POST /api/sign-in' && kind === 'a rebound name') continue;
      const before = fyo.db.writes;
      const r = await ask(method, at, { ...json, ...headers }, body);
      t.equal(r.status, 403, `${name}: ${kind}: 403`);
      t.equal(fyo.db.writes, before, `${name}: ${kind}: nothing written`);
    }
  }
  t.notOk(
    fs.existsSync(path.join(dir, 'approver.claimed')),
    'the approver token was never shown'
  );
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
});

test('keyless: each of this computer’s names, with or without a port or capitals', async (t) => {
  const port = new URL(running!.url).port;
  for (const host of [
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    `[::1]:${port}`,
    `LOCALHOST:${port}`,
    '127.0.0.1',
    'localhost',
    '[::1]',
  ])
    for (const site of ['same-origin', undefined]) {
      const own: Record<string, string> = {
        ...json,
        host,
        origin: `http://${host}`,
        ...(site ? { 'sec-fetch-site': site } : {}),
      };
      const r = await ask('POST', '/api/sign-in', own, nobody());
      t.equal(
        r.status,
        401,
        `${host}, ${
          site ?? 'an older browser'
        }: Pacioli’s own page reaches the sign-in (401: no such name)`
      );
    }
});

test('keyless: the sign-in refuses three cases only (the Lead, 22:07Z)', async (t) => {
  const port = new URL(running!.url).port;
  const here = `127.0.0.1:${port}`;
  // [what, headers, passes]
  const cases: [string, Record<string, string>, boolean][] = [
    ['1 Origin null', { origin: 'null' }, false],
    [
      '1 Origin null, same-origin said',
      { origin: 'null', 'sec-fetch-site': 'same-origin' },
      false,
    ],
    [
      '2 same-origin',
      { origin: `http://${here}`, 'sec-fetch-site': 'same-origin' },
      true,
    ],
    ['2 none', { 'sec-fetch-site': 'none' }, true],
    [
      '2 same-site',
      { origin: 'http://127.0.0.1:1', 'sec-fetch-site': 'same-site' },
      false,
    ],
    [
      '2 cross-site, whatever the Host',
      {
        host: 'books.lan',
        origin: 'http://books.lan',
        'sec-fetch-site': 'cross-site',
      },
      false,
    ],
    ['3 this computer, another port', { origin: 'http://127.0.0.1:1' }, false],
    [
      '3 localhost against 127.0.0.1',
      { origin: `http://localhost:${port}` },
      false,
    ],
    [
      '3 no port is 80',
      { host: 'localhost', origin: 'http://localhost:80' },
      true,
    ],
    ['passes: a program', {}, true],
    [
      'passes: the same name, older browser',
      { origin: `http://${here}` },
      true,
    ],
    [
      'passes: nginx with an upstream name',
      { host: 'pacioli', origin: 'http://books.lan' },
      true,
    ],
    [
      'passes: proxy_pass, this computer’s Host',
      { origin: 'https://books.lan' },
      true,
    ],
    [
      'passes: forwarded',
      { origin: 'https://books.lan', 'x-forwarded-host': 'books.lan' },
      true,
    ],
  ];
  for (const [what, headers, passes] of cases) {
    const r = await ask(
      'POST',
      '/api/sign-in',
      { ...json, ...headers },
      nobody()
    );
    t.equal(
      r.status,
      passes ? 401 : 403,
      `${what}: ${passes ? 'passes' : 'refused'}`
    );
  }
});

/**
 * Since #36 the published pdf.js files answered any origin, as the sandboxed
 * PDF frame imported them with Origin null. Now the page hands them to the
 * frame (a web address with a password in front refuses the frame's own
 * requests), so they are no exception any more: asked here all the same.
 */
const PDFJS = [
  '/pdf-frame/pdfjs/pdf.min.mjs',
  '/pdf-frame/pdfjs/pdf.worker.min.mjs',
];

test('keyless: no answer of the main port lets another site read it, pdf.js included', async (t) => {
  // A built page has the two pdf.js files; the farm has no build, so they
  // are put in a folder of their own, else they are never asked.
  const ui = path.join(dir, 'ui');
  fs.mkdirSync(path.join(ui, 'pdf-frame', 'pdfjs'), { recursive: true });
  for (const p of PDFJS) fs.writeFileSync(path.join(ui, p), 'export {};');
  const uiBefore = process.env.PACIOLI_UI_DIR;
  process.env.PACIOLI_UI_DIR = ui;
  const seen: string[] = [];
  const paths = running!.router.routes
    .filter((r) => r.method !== 'HEAD')
    .map((r) => [r.method, r.pattern.replace(/:\w+/g, 'none')] as const);
  for (const [method, at] of [
    ...paths,
    ...PDFJS.map((p) => ['GET', p] as const),
  ])
    for (const m of [method, 'OPTIONS']) {
      const r = await ask(m, at, {
        origin: 'https://another-site.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      });
      for (const k of Object.keys(r.headers))
        if (k.startsWith('access-control-allow'))
          seen.push(`${m} ${at} ${k}=${r.headers[k]}`);
    }
  if (uiBefore === undefined) delete process.env.PACIOLI_UI_DIR;
  else process.env.PACIOLI_UI_DIR = uiBefore;
  console.log(`@CORS ${JSON.stringify(seen)}`);
  t.deepEqual(
    seen,
    [],
    'no Access-Control-Allow-* anywhere, preflight included, pdf.js’s two files too'
  );
  process.env.PACIOLI_UI_DIR = ui;
  const served = await Promise.all(
    PDFJS.map(async (p) => (await ask('GET', p, {})).status)
  );
  if (uiBefore === undefined) delete process.env.PACIOLI_UI_DIR;
  else process.env.PACIOLI_UI_DIR = uiBefore;
  t.deepEqual(served, [200, 200], 'and pdf.js’s two files were there to ask');
});

test('keyless: the type itself, also for an empty POST', async (t) => {
  const tool = '/api/agent-tools/get_setup_status';
  for (const [type, empty, full] of [
    ['text/plain; x=application/json', 415, 415],
    ['text/plain; x="application/json"', 415, 415],
    ['text/plain', 415, 415],
    ['application/x-www-form-urlencoded', 415, 415],
    // A program's empty POST with no type goes on working (the Lead).
    [undefined, 200, 415],
    ['application/json; charset=utf-8', 200, 200],
    ['Application/JSON', 200, 200],
  ] as const) {
    const headers: Record<string, string> = type
      ? { 'content-type': type }
      : {};
    const e = await ask('POST', tool, headers);
    t.equal(e.status, empty, `empty POST, ${type ?? 'no type'}: ${empty}`);
    const f = await ask('POST', tool, headers, '{}');
    t.equal(f.status, full, `POST {}, ${type ?? 'no type'}: ${full}`);
  }
  // From another site, an empty POST with no type: 403 (its Origin).
  const blind = await ask('POST', tool, FOREIGN);
  t.equal(blind.status, 403, 'from another site, empty and untyped: 403');
});

test('keyless: the agent’s key (the Lead’s decision)', async (t) => {
  // The company gets a key; it isn't needed here (nothing set, issue 363).
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const keyed = { ...json, authorization: `Bearer ${AGENT}` };
  const proxy = { host: 'books.example.internal:8080' };
  const tool = '/api/agent-tools/get_setup_status';
  t.equal(
    (await ask('POST', tool, { ...keyed, ...proxy }, '{}')).status,
    200,
    'the right key under another name (a proxy): goes through, as today'
  );
  t.equal(
    (
      await ask(
        'POST',
        tool,
        { ...keyed, origin: 'https://another-site.example' },
        '{}'
      )
    ).status,
    403,
    'the right key with another site’s Origin: refused'
  );
  const codeOf = (r: { text: string }) => {
    try {
      const j = JSON.parse(r.text);
      return String(j?.error?.code ?? j?.code ?? '');
    } catch {
      return '';
    }
  };
  const bare = await ask('POST', tool, { ...json, ...proxy }, '{}');
  t.ok(
    bare.status >= 400 && codeOf(bare) !== 'from_another_site',
    `a program, no key, under another name: refused as today (${
      bare.status
    } ${codeOf(bare)})`
  );
  const wrong = await ask(
    'POST',
    tool,
    { ...json, ...proxy, authorization: 'Bearer not-the-key' },
    '{}'
  );
  t.ok(
    wrong.status >= 400 && codeOf(wrong) !== 'from_another_site',
    `a program, a wrong key, under another name: refused as today (${
      wrong.status
    } ${codeOf(wrong)})`
  );
  const page = await ask(
    'POST',
    tool,
    { ...json, ...REBOUND, authorization: 'Bearer not-the-key' },
    '{}'
  );
  t.deepEqual(
    [page.status, codeOf(page)],
    [403, 'from_another_site'],
    'a page under a rebound name, a wrong key: refused before it is recorded'
  );
  t.equal(
    (await ask('POST', tool, json, '{}')).status,
    200,
    'a program on this computer, without a key: as today'
  );
});

test('keyless: the agent’s script and the READMEs’ curl, as they are written', async (t) => {
  const script = path.resolve('plugin/skills/pacioli/scripts/pacioli-call.js');
  const env = { ...process.env, PACIOLI_AGENT_TOOL_TOKEN: AGENT };
  // Not the sync one: the server answers in this same process.
  const exec = promisify(execFile);
  const run = async (args: string[]) =>
    (
      await exec('node', [script, ...args, '--url', running!.url], {
        env,
        // The list of tools is larger than the default megabyte.
        maxBuffer: 64 * 1024 * 1024,
      })
    ).stdout;
  t.ok(
    /"tools"|get_setup_status/.test(await run(['--manifest'])),
    'pacioli-call.js --manifest: the list'
  );
  t.ok(
    (await run(['get_setup_status'])).length > 0,
    'pacioli-call.js get_setup_status: answered (exit 0)'
  );
  let curl = '';
  try {
    curl = (await exec('curl', ['--version'])).stdout;
  } catch {
    // None here.
  }
  if (!curl) return t.skip('SKIP: no curl on this host');
  const list = (
    await exec('curl', [
      '-s',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
      `${running!.url}/api/agent-tools`,
    ])
  ).stdout;
  t.equal(
    list,
    '200',
    'curl -s …/api/agent-tools (agent-tools/README.md): 200'
  );
  const call = (
    await exec('curl', [
      '-s',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
      '-X',
      'POST',
      `${running!.url}/api/agent-tools/get_setup_status`,
      '-H',
      'content-type: application/json',
      '-H',
      `authorization: Bearer ${AGENT}`,
      '-d',
      '{}',
    ])
  ).stdout;
  t.equal(call, '200', 'curl as in SKILL.md, with the key: 200');
});

test('keyless: the type alone stops a page of another site at the sign-in, in an older browser', async (t) => {
  const made = await ask(
    'POST',
    '/api/users',
    { ...json, authorization: `Bearer ${KEY}` },
    JSON.stringify({
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'synthetic',
      kind: 'approver',
      fullName: 'Lan Sample',
    })
  );
  t.equal(made.status, 201, 'an approver');
  const { passphrase } = JSON.parse(made.text);
  const PASSWORD = 'lanterns over the quiet harbour';
  const first = await ask(
    'POST',
    '/api/sign-in',
    json,
    JSON.stringify({
      name: 'Lan Sample',
      password: passphrase,
      newPassword: PASSWORD,
    })
  );
  t.equal(first.status, 200, 'who signed in once');
  // No Sec-Fetch-Site (a browser from before 2023), another site's Origin:
  // the sign-in's rule lets it pass; the type stops it.
  for (let i = 0; i < 6; i++) {
    const r = await ask(
      'POST',
      '/api/sign-in',
      {
        origin: 'https://another-site.example',
        'content-type': 'text/plain; x=application/json',
      },
      JSON.stringify({ name: 'Lan Sample', password: 'a wrong one' })
    );
    t.equal(r.status, 415, `try ${i + 1} from another site: 415`);
  }
  // The same browser, empty and without a type, passes the rule and the
  // type; it must count nothing (core-dev's S4 2: a real browser always says
  // Sec-Fetch-Site to this computer, so only headers can play an old one).
  const fyo = companyFyo()!;
  const before = fyo.db.writes;
  for (let i = 0; i < 6; i++) {
    const r = await ask('POST', '/api/sign-in', {
      origin: 'https://another-site.example',
    });
    t.ok(
      r.status !== 200 && r.status !== 429,
      `empty try ${i + 1} from another site: refused, not counted (${r.status})`
    );
  }
  t.equal(fyo.db.writes, before, 'the empty tries wrote nothing');
  const right = await ask(
    'POST',
    '/api/sign-in',
    json,
    JSON.stringify({ name: 'Lan Sample', password: PASSWORD })
  );
  t.deepEqual(
    [right.status, JSON.parse(right.text).wrongTries],
    [200, 0],
    'the right password: in at once, nothing was counted'
  );
});

test('keyless: teardown', async (t) => {
  await running?.close();
  running = null;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass();
});
