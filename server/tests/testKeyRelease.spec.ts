/**
 * One release for one showing through a web server (server/keyRelease.ts;
 * the Lead's decision of 29 December 2026 and core-dev's D1-D4). Made-up
 * company and keys only.
 *
 * Part 1, the records alone: one value opens once, for 10 minutes from when
 * it was first seen, over a restart, an update or a crash; A, B, A never
 * reopens A; a clock set back closes it; two at once, one passes.
 * Part 2, the four acts on a real server: refused without a release; with
 * one, one showing passes and is recorded; a request that fails anyway never
 * uses it up.
 */
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { keyIdFor } from '../../agent-tools/approvals';
import { mainCompany } from '../companies';
import { PLACE_FILE } from '../companyCopyPlace';
import { folderOf } from '../companyFolders';
import { createApi } from '../../ui/src/lib/api';
import type { ApiError } from '../../ui/src/lib/apiError';
import { refusalWords } from '../../ui/src/lib/setup';
import {
  forgetReleaseRun,
  releaseForOwner,
  releaseNotShown,
  openRelease,
  RELEASE_DIR,
  RELEASE_SETTING,
  setReleaseClocks,
  useRelease,
  tooShortWords,
} from '../keyRelease';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const made: string[] = [];
const tempDir = (prefix: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(d);
  return d;
};
const saved: Record<string, string | undefined> = {};
for (const name of [
  RELEASE_DIR,
  RELEASE_SETTING,
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
  'PACIOLI_AGENT_TOOL_TOKEN_FILE',
  'PACIOLI_SETUP_CLAIM_FILE',
])
  saved[name] = process.env[name];
const restore = () => {
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
};

const MIN = 60_000;
/** A wall clock and a monotonic one that a case moves by hand. */
const clock = { wall: Date.parse('2027-01-04T02:00:00Z'), mono: 1000 };
const tick = (ms: number) => {
  clock.wall += ms;
  clock.mono += ms;
};
const useClock = () =>
  setReleaseClocks(
    () => clock.wall,
    () => clock.mono
  );
/** As after a restart or an update: this run's memory is gone. */
const restart = () => forgetReleaseRun();

function envFor(folder: string, value: string): NodeJS.ProcessEnv {
  return { [RELEASE_DIR]: folder, [RELEASE_SETTING]: value };
}
const files = (folder: string) =>
  fs
    .readdirSync(folder)
    .filter((f) => f.startsWith('key-release.'))
    .map((f) => f.replace(/-[0-9a-f]{64}$/, ''))
    .sort();

test('part 1: no folder, no value, or a short one: no release', (t) => {
  useClock();
  const folder = tempDir('pacioli-release-');
  t.equal(openRelease({ [RELEASE_SETTING]: 'a long enough value' }), null);
  t.equal(openRelease({ [RELEASE_DIR]: folder }), null, 'no value');
  t.equal(openRelease(envFor(folder, 'elevenchars')), null, '11: too short');
  t.deepEqual(files(folder), [], 'and nothing recorded');
  const words = tooShortWords(envFor(folder, 'elevenchars'))!;
  t.ok(/PACIOLI_KEY_RELEASE.*fewer than 12 characters/.test(words), words);
  t.notOk(words.includes('elevenchars'), 'and never the value');
  t.equal(tooShortWords({ [RELEASE_DIR]: folder }), null, 'none: no words');
  t.equal(tooShortWords(envFor(folder, 'twelve-chars')), null, 'nor for 12');
  t.equal(
    tooShortWords({ [RELEASE_SETTING]: 'short' }),
    null,
    'nor without a folder, where none is ever read'
  );
  fs.writeFileSync(path.join(folder, 'key-release'), 'from the file 2027\n');
  const fromFile = openRelease({ [RELEASE_DIR]: folder });
  t.ok(fromFile, 'the file in the data folder gives one too');
  t.ok(openRelease(envFor(folder, 'twelve-chars')), '12 is enough');
  t.end();
});

test('part 1: one value, 10 minutes from when it was first seen', (t) => {
  useClock();
  restart();
  const folder = tempDir('pacioli-release-');
  const env = envFor(folder, 'owner value one 2027');
  const first = openRelease(env)!;
  t.equal(first.seenAt, new Date(clock.wall).toISOString(), 'seen now');
  t.equal(first.until, new Date(clock.wall + 10 * MIN).toISOString());
  t.deepEqual(files(folder), ['key-release.seen'], 'seen recorded first');
  tick(9 * MIN);
  t.equal(openRelease(env)?.seenAt, first.seenAt, 'the same window later');
  restart();
  t.equal(
    openRelease(env)?.until,
    first.until,
    'a restart within it: the same 10 minutes, not new ones'
  );
  tick(1 * MIN);
  t.equal(openRelease(env), null, 'after 10 minutes: closed');
  restart();
  t.equal(openRelease(env), null, 'a restart after it ran out: closed');
  t.end();
});

test('part 1: used once, used for good; two at once, one passes', (t) => {
  useClock();
  restart();
  const folder = tempDir('pacioli-release-');
  const env = envFor(folder, 'owner value two 2027');
  const open = openRelease(env)!;
  const tries = [0, 1].map(() => {
    try {
      useRelease(open, 'main', env);
      return 'shown';
    } catch (e) {
      return (e as Any).code as string;
    }
  });
  t.deepEqual(tries, ['shown', 'key_release_used'], 'one shows');
  t.equal(openRelease(env), null, 'used: closed');
  restart();
  t.equal(openRelease(env), null, 'a restart after it was used: closed');
  t.deepEqual(files(folder), ['key-release.seen', 'key-release.used']);
  const next = openRelease(envFor(folder, 'owner value three 2027'));
  t.ok(next, 'a new value: one new showing');
  t.end();
});

test('part 1 (D1): A, B, A never reopens A, in three orders', (t) => {
  useClock();
  for (const order of ['A used', 'A run out', 'A seen only']) {
    restart();
    const folder = tempDir('pacioli-release-');
    const A = envFor(folder, 'value A for the owner');
    const B = envFor(folder, 'value B for the owner');
    const a = openRelease(A)!;
    if (order === 'A used') useRelease(a, 'main', A);
    if (order === 'A run out') tick(11 * MIN);
    tick(1 * MIN);
    t.ok(openRelease(B), `${order}: B opens`);
    restart();
    tick(1 * MIN);
    const again = openRelease(A);
    if (order === 'A seen only')
      t.equal(again?.seenAt, a.seenAt, `${order}: A keeps its first time`);
    else t.equal(again, null, `${order}: A stays closed`);
  }
  t.end();
});

test('part 1 (D4): a clock set back closes it; so does the run clock', (t) => {
  useClock();
  restart();
  const folder = tempDir('pacioli-release-');
  const env = envFor(folder, 'owner value four 2027');
  t.ok(openRelease(env));
  clock.wall -= 60 * MIN;
  t.equal(openRelease(env), null, 'the clock set back 1 hour: closed');
  clock.wall += 60 * MIN;
  clock.mono += 11 * MIN;
  t.equal(
    openRelease(env),
    null,
    'the wall clock held still while 11 minutes went by: closed'
  );
  t.end();
});

test('part 1: told as shown for 30 days; not where the act failed', (t) => {
  restart();
  useClock();
  const folder = tempDir('pacioli-release-');
  const env = envFor(folder, 'owner value told 2027');
  const first = openRelease(env)!;
  useRelease(first, 'sample-a', env);
  const names = () =>
    releaseForOwner(env).shownThroughWebServer.map((s) => s.company);
  t.deepEqual(names(), ['sample-a'], 'told');

  const next = envFor(folder, 'owner value failed 2027');
  const loser = openRelease(next)!;
  const winner = openRelease(next)!;
  releaseNotShown(loser, next);
  useRelease(winner, 'sample-b', next);
  releaseNotShown(loser, next);
  t.deepEqual(
    names().sort(),
    ['sample-a', 'sample-b'],
    "a request that didn't use it takes no word back"
  );
  releaseNotShown(winner, next);
  t.deepEqual(names(), ['sample-a'], 'the one that did, and failed: not told');
  t.equal(openRelease(next), null, 'and it stays used');
  releaseNotShown(null, next);

  tick(30 * 24 * 60 * MIN - 1);
  t.deepEqual(names(), ['sample-a'], 'a moment before 30 days: still told');
  tick(1);
  t.deepEqual(names(), [], 'after 30 days: no longer');
  t.end();
});

test('part 1: a crash, an update, a record it cannot read', (t) => {
  useClock();
  restart();
  const folder = tempDir('pacioli-release-');
  const env = envFor(folder, 'owner value five 2027');
  const seen = openRelease(env)!;
  // A crash between the seen record and the showing: nothing is used.
  restart();
  tick(2 * MIN);
  t.equal(openRelease(env)?.seenAt, seen.seenAt, 'counted from the first time');
  // A plugin update empties the setting: no release, the record stays.
  t.equal(openRelease(envFor(folder, '')), null, 'emptied: none');
  t.deepEqual(files(folder), ['key-release.seen'], 'the record stays');
  // A record of another format counts as closed.
  const other = tempDir('pacioli-release-');
  const value = 'owner value six 2027';
  const digest = crypto.createHash('sha256').update(value).digest('hex');
  fs.writeFileSync(
    path.join(other, `key-release.seen-${digest}`),
    JSON.stringify({ format: 2, seenAt: new Date(clock.wall).toISOString() })
  );
  t.equal(openRelease(envFor(other, value)), null, 'unreadable: closed');
  t.end();
});

/* Part 2: the four acts on a real server. */
const OWNER = 'main-approver-token-for-release-0123456789ab';
const AGENT = 'main-agent-token-for-release-0123456789abcdef';
const ACT = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic test',
};
const FRONT = { 'x-forwarded-for': '192.0.2.7' };
let running: RunningServer;
let dir = '';
let value = 0;
let refusedWords = '';
/** A new value of the owner's, as typed into the Local App's setting. */
const release = () =>
  (process.env[RELEASE_SETTING] = `release value number ${++value}`);

async function post(
  p: string,
  body: object,
  headers: Record<string, string> = {},
  key = OWNER
) {
  const res = await fetch(`${running.url}${p}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ ...ACT, ...body }),
  });
  const json = (await res.json()) as Any;
  return {
    status: res.status,
    code: (json.error?.code ?? json.code) as string | undefined,
    owner: json.approverToken as string | undefined,
    json,
  };
}
const ownerOnDisk = () =>
  fs.readFileSync(path.join(dir, 'approver.token'), 'utf8').trim();
async function records(action: string): Promise<Record<string, unknown>[]> {
  const rows = (await mainCompany()
    .fyo()!
    .db.getAllRaw('ApproverAction', {
      fields: ['action', 'detail'],
      filters: { action },
      orderBy: 'name',
      order: 'asc',
    })) as { detail: string | null }[];
  return rows.map((r) => JSON.parse(r.detail ?? '{}'));
}

/** What the owner's Companies page is told: open until, and keys shown. */
const told = async (key = OWNER) =>
  (
    (await (
      await fetch(`${running.url}/api/companies`, {
        headers: { authorization: `Bearer ${key}` },
      })
    ).json()) as Any
  ).keyRelease as {
    openUntil: string;
    shownThroughWebServer: { at: string; company: string }[];
  };

/** What somebody without the owner's key is told, at each act. */
async function strangersTold() {
  const said: unknown[] = [];
  for (const key of ['', 'not-the-owner-key-0123456789abcdef0123456789'])
    for (const [p, body] of [
      ['/api/companies/two-vn/approver-token', { confirm: 'show' }],
      [
        '/api/companies',
        { id: 'three-vn', companyName: 'Three Sample', country: 'Vietnam' },
      ],
      ['/api/company-copy/new-keys', {}],
      ['/api/company-copy/books', {}],
    ] as [string, object][]) {
      const r = await post(p, body, FRONT, key);
      said.push([p, key === '', r.status, r.json]);
    }
  return said;
}

test('part 2: the server, a made-up company', async (t) => {
  setReleaseClocks();
  restart();
  dir = tempDir('pacioli-release-srv-');
  fs.writeFileSync(path.join(dir, 'approver.token'), `${OWNER}\n`);
  fs.writeFileSync(path.join(dir, 'agent.token'), `${AGENT}\n`);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  process.env.PACIOLI_APPROVER_TOKEN_FILE = path.join(dir, 'approver.token');
  process.env.PACIOLI_AGENT_TOOL_TOKEN_FILE = path.join(dir, 'agent.token');
  process.env[RELEASE_DIR] = dir;
  process.env[RELEASE_SETTING] = 'too-short';
  const logged: string[] = [];
  const log = console.error;
  console.error = (...a: unknown[]) => void logged.push(a.join(' '));
  try {
    running = await startServer({
      port: 0,
      dbPath: path.join(dir, 'pacioli.books.db'),
      newCompany: { companyName: 'Synthetic Release Co', country: 'Vietnam' },
    });
  } finally {
    console.error = log;
  }
  delete process.env[RELEASE_SETTING];
  t.deepEqual(
    logged.filter((x) => x.includes('one-time permission')),
    [`[pacioli] ${tooShortWords({ ...process.env, [RELEASE_SETTING]: 'x' })!}`],
    'a short one: the start says so in its log, once'
  );
  // While there is one company, a request without the right key reaches the
  // act itself (with two, it is refused before): the owner's sign-in is asked
  // first there, so nobody else learns that a permission is open.
  const closed = await strangersTold();
  release();
  t.deepEqual(
    await strangersTold(),
    closed,
    'one company, without the key: the same answers, open or not'
  );
  delete process.env[RELEASE_SETTING];
  const two = await post('/api/companies', {
    id: 'two-vn',
    companyName: 'Two Sample',
    country: 'Vietnam',
  });
  t.equal(two.status, 200, 'a second company, made on this computer');
  // D3: another company's approver isn't the owner (339177b3's point 11).
  release();
  const theirs = await fetch(`${running.url}/api/companies`, {
    headers: { authorization: `Bearer ${String(two.owner)}` },
  });
  const list = (await theirs.json()) as Any;
  t.deepEqual(
    [theirs.status, list.owner, 'keyRelease' in list],
    [200, false, false],
    "another company's approver: the list, not a word that one is open"
  );
  delete process.env[RELEASE_SETTING];
  t.end();
});

test('part 2: no release, four acts refused through a web server', async (t) => {
  const again = await post(
    '/api/companies/two-vn/approver-token',
    { confirm: 'show' },
    FRONT
  );
  const company = await post(
    '/api/companies',
    { id: 'three-vn', companyName: 'Three Sample', country: 'Vietnam' },
    FRONT
  );
  t.deepEqual(
    [again.status, again.code, again.owner, company.status, company.owner],
    [403, 'keys_through_web_server', undefined, 403, undefined],
    'its key again, a new company: refused, no key'
  );
  // Word for word the same whether a release is open or not (the Lead).
  refusedWords = String(again.json.error?.message ?? again.json.error);
  t.notOk(/until|\d{4}-\d\d-\d\dT/i.test(refusedWords), 'it names no time');

  // What the app's pages get and say: the server's own answer, through the
  // pages' own call (339177b3: hand-made errors hid that the tunnel was lost).
  const api = createApi(`${running.url.replace(/\/$/, '')}/`, (url, init) =>
    fetch(url, {
      ...init,
      headers: { ...(init?.headers as Record<string, string>), ...FRONT },
    })
  );
  const port = new URL(running.url).port;
  const tr = (key: string, p: Record<string, string> = {}) =>
    `${key} ${p.tunnel} ${p.page}`;
  for (const [what, act] of [
    [
      'its key again',
      () => api.companyApproverToken(OWNER, 'two-vn', ACT as Any),
    ],
    ["a copy's new keys", () => api.newCopyKeys(OWNER, ACT as Any)],
  ] as [string, () => Promise<unknown>][]) {
    const err = await act().then(
      () => null,
      (e: ApiError) => e
    );
    t.equal(err?.code, 'keys_through_web_server', `${what}: the code`);
    t.match(
      refusalWords(tr, 'words', err?.details),
      new RegExp(
        `companies\\.refused\\.tunnelHelp ssh -L ${port}:127\\.0\\.0\\.1:${port} \\S+ http://127\\.0\\.0\\.1:${port}/$`
      ),
      `${what}: the page shows the command and the address`
    );
  }
  t.end();
});

test('part 2: one release, one showing, recorded', async (t) => {
  // D3: only the owner learns whether one is open (339177b3's S4).
  const closed = await strangersTold();
  t.equal((await told()).openUntil, null, "the owner's list: none is open");
  release();
  t.ok(
    Date.parse((await told()).openUntil) > Date.now(),
    'then: open, and until when'
  );
  const open = await strangersTold();
  t.deepEqual(open, closed, 'without the key: the same answers, open or not');
  t.ok(
    (open as [string, boolean, number][]).every(([, , s]) => s >= 400),
    'and every one a refusal'
  );
  // D2: a request that fails anyway doesn't use it up.
  const wrong = await post(
    '/api/companies/two-vn/approver-token',
    { confirm: 'show' },
    FRONT,
    'not-the-owner-key-0123456789abcdef0123456789'
  );
  t.ok(wrong.status === 401 || wrong.status === 403, 'a wrong key: refused');
  const unconfirmed = await post(
    '/api/companies/two-vn/approver-token',
    {},
    FRONT
  );
  t.equal(unconfirmed.code, 'confirm_required', 'no confirm: refused');
  const shown = await post(
    '/api/companies/two-vn/approver-token',
    { confirm: 'show' },
    FRONT
  );
  t.deepEqual(
    [shown.status, Boolean(shown.owner)],
    [200, true],
    'then the right request shows the key: the release was still there'
  );
  const second = await post(
    '/api/companies',
    { id: 'three-vn', companyName: 'Three Sample', country: 'Vietnam' },
    FRONT
  );
  t.deepEqual(
    [second.status, second.code],
    [403, 'keys_through_web_server'],
    'one showing of one act: the next act is refused'
  );
  const secondWords = String(second.json.error?.message ?? second.json.error);
  t.equal(
    secondWords.replace(/three-vn|two-vn/g, ''),
    refusedWords.replace(/three-vn|two-vn/g, ''),
    'the refusal is word for word the one without a release'
  );
  const [record] = (await records('company_token_shown')).slice(-1);
  t.ok(
    typeof record?.throughWebServerAt === 'string',
    'the record says "through a web server", with the time'
  );
  t.end();
});

test('part 2: two at once, one key shown', async (t) => {
  release();
  const both = await Promise.all(
    [0, 1].map(() =>
      post('/api/companies/two-vn/approver-token', { confirm: 'show' }, FRONT)
    )
  );
  t.deepEqual(both.map((r) => r.status).sort(), [200, 403], 'one 200, one 403');
  t.equal(both.filter((r) => r.owner).length, 1, 'one key');
  const shown = (await told()).shownThroughWebServer;
  t.deepEqual(
    shown.map((s) => s.company),
    ['two-vn', 'two-vn'],
    'told as shown: this one and the one before (the refused one takes no word back)'
  );
  t.end();
});

test("part 2: a company that can't be made uses nothing up (the Lead's L1)", async (t) => {
  const before = (await told()).shownThroughWebServer;
  const make = (id: string, more: Record<string, string> = {}) =>
    post(
      '/api/companies',
      { id, companyName: 'Three Sample', country: 'Vietnam', ...more },
      FRONT
    );
  release();
  const limit = process.env.PACIOLI_MAX_OPEN_COMPANIES;
  const refusals: unknown[] = [];
  for (const [id, max] of [
    ['Not An Id', ''],
    ['', ''],
    ['main', ''],
    ['two-vn', ''],
    ['three-vn', '2'],
  ]) {
    if (max) process.env.PACIOLI_MAX_OPEN_COMPANIES = max;
    const r = await make(id);
    if (limit === undefined) delete process.env.PACIOLI_MAX_OPEN_COMPANIES;
    else process.env.PACIOLI_MAX_OPEN_COMPANIES = limit;
    const now = await told();
    refusals.push([r.status, r.code, r.owner, Boolean(now.openUntil)]);
    t.deepEqual(now.shownThroughWebServer, before, `"${id}": none told shown`);
  }
  t.deepEqual(
    refusals,
    [
      [400, 'company_id', undefined, true],
      [400, 'company_id', undefined, true],
      [400, 'company_id', undefined, true],
      [409, 'company_exists', undefined, true],
      [503, 'company_limit', undefined, true],
    ],
    'a bad id, none, main, a taken one, one too many: refused, the permission still open'
  );
  const late: Record<string, string>[] = [
    { country: 'Atlantis' },
    { fiscalYearStart: 'January' },
    { fiscalYearStart: '2027-01-01', fiscalYearEnd: '2027-11-30' },
    { chartOfAccounts: 'No Such Chart' },
    { currency: 'XYZ' },
    { timeZone: 'Mars/Base' },
    { organizationType: 'no-such-type' },
  ];
  for (const more of late) {
    const r = await make('three-vn', more);
    const now = await told();
    t.deepEqual(
      [r.status, r.code, Boolean(now.openUntil), now.shownThroughWebServer],
      [400, 'company_fields', true, before],
      `${JSON.stringify(more)}: refused, the permission still open`
    );
    t.notOk(fs.existsSync(folderOf('three-vn')), 'and no folder left');
  }

  // It fails after the permission was used up: used, but not told as shown.
  const companies = path.dirname(folderOf('five-vn'));
  fs.mkdirSync(companies, { recursive: true });
  fs.symlinkSync(path.join(dir, 'nowhere', 'at-all'), folderOf('five-vn'));
  const failed = await make('five-vn');
  const after = await told();
  t.deepEqual(
    [failed.status >= 500, failed.owner, after.openUntil],
    [true, undefined, null],
    'the folder could not be made: no key, the permission used up'
  );
  t.deepEqual(after.shownThroughWebServer, before, 'and not told as shown');
  fs.unlinkSync(folderOf('five-vn'));
  t.end();
});

test("part 2: a web server that keeps its own name shows a company's key (README)", async (t) => {
  release();
  const { port } = new URL(running.url);
  const body = JSON.stringify({ ...ACT, confirm: 'show' });
  const status = await new Promise<number>((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/api/companies/two-vn/approver-token',
        headers: {
          ...FRONT,
          host: 'books.example',
          origin: 'https://books.example',
          'sec-fetch-site': 'same-origin',
          authorization: `Bearer ${OWNER}`,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }
    );
    req.on('error', reject);
    req.end(body);
  });
  t.equal(status, 200, 'the other keys work there, with a permission');
  t.end();
});

test('part 2: a new company through a web server, with a release', async (t) => {
  release();
  const company = await post(
    '/api/companies',
    { id: 'three-vn', companyName: 'Three Sample', country: 'Vietnam' },
    FRONT
  );
  t.deepEqual([company.status, Boolean(company.owner)], [200, true]);
  const [record] = (await records('company_create')).slice(-1);
  t.ok(typeof record?.throughWebServerAt === 'string', 'recorded');
  t.end();
});

/** The copy's note says that the keys in use are its own. */
function knowsKeysInUse() {
  const note = path.join(dir, PLACE_FILE);
  fs.writeFileSync(
    note,
    JSON.stringify({
      ...JSON.parse(fs.readFileSync(note, 'utf8')),
      ownKeys: [keyIdFor(ownerOnDisk())],
    })
  );
}

test("part 2: a copy's new keys and 'this is the books'", async (t) => {
  release();
  // D2: refused for another reason first (not marked): nothing used up.
  const notMarked = await post('/api/company-copy/new-keys', {}, FRONT);
  t.equal(notMarked.status, 409, 'not a copy: refused');
  t.equal(
    (
      await post('/api/company-copy/mark', {
        name: 'Laptop',
        documents: 'read',
      })
    ).status,
    200,
    'marked as a copy'
  );
  const keys = await post('/api/company-copy/new-keys', {}, FRONT);
  t.deepEqual(
    [keys.status, keys.owner === ownerOnDisk()],
    [200, true],
    "the copy's new keys: shown once, the release still there after the 409"
  );
  const [made1] = (await records('new_keys_company_copy')).slice(-1);
  t.ok(typeof made1?.throughWebServerAt === 'string', 'recorded');

  // The key file can't be written: no key, the old one stays, and nobody is
  // told that keys were shown (339177b3's point 12).
  for (const act of ['new-keys', 'books']) {
    release();
    const inUse = ownerOnDisk();
    const shownBefore = (await told(inUse)).shownThroughWebServer;
    const rename = fs.renameSync;
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (path.basename(String(to)) === 'approver.token')
        throw new Error('ENOSPC (made up)');
      rename(from, to);
    }) as typeof fs.renameSync;
    let failed;
    if (act === 'books') knowsKeysInUse();
    try {
      failed = await post(`/api/company-copy/${act}`, {}, FRONT, inUse);
    } finally {
      fs.renameSync = rename;
    }
    const now = await told(inUse);
    t.deepEqual(
      [failed.status >= 500, failed.owner, ownerOnDisk() === inUse],
      [true, undefined, true],
      `${act}, the key file can't be written: no key, the old one stays`
    );
    t.deepEqual(
      [now.openUntil, now.shownThroughWebServer],
      [null, shownBefore],
      `${act}: the permission used up, and not told as shown`
    );
  }

  // The books, when a copy knows the keys in use (339177b3's S2).
  const before = ownerOnDisk();
  knowsKeysInUse();
  const refused = await post('/api/company-copy/books', {}, FRONT, before);
  t.deepEqual(
    [refused.status, refused.code, refused.owner, ownerOnDisk() === before],
    [403, 'keys_through_web_server', undefined, true],
    'no release: refused, the key file as it was'
  );
  const still = await post('/api/company-copy/mark', {}, {}, before);
  t.ok(still.status >= 400, 'and it is still marked (nothing changed)');
  release();
  const books = await post('/api/company-copy/books', {}, FRONT, before);
  t.deepEqual(
    [books.status, books.owner === ownerOnDisk(), ownerOnDisk() !== before],
    [200, true, true],
    'with a release: the books, new keys shown once'
  );
  const [made2] = (await records('unmark_company_copy')).slice(-1);
  t.ok(typeof made2?.throughWebServerAt === 'string', 'recorded');
  t.end();
});

test('part 2: close', async (t) => {
  await running?.close();
  setReleaseClocks();
  restore();
  for (const d of made.reverse())
    fs.rmSync(d, { recursive: true, force: true });
  t.end();
});
