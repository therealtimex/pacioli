/**
 * Issue 414 U3.2a: an approver's name and password at the phone address
 * (server/phoneDoor.ts; team plan U3.2-PLAN.md, A and B).
 *
 * 1. Only the company's own page, through its own web server, over https as
 *    the web server says it; refused before the body is read, nothing counted.
 * 2. Approvers only: another's name is answered as one nobody has.
 * 3. Three counts: the computer, a known browser (its mark), strangers. A
 *    stranger's wrong tries keep neither the computer nor a known browser out.
 * 4. The mark: copied, forged or of another person, it is a stranger's.
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { nameCode } from '../../agent-tools/signInUsers';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { newTlsPair, readTlsPair, TLS_NAME } from '../approvalTls';
import { setBackupAppRoot } from '../companyArchive';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-the-phone-door-0123456789';
const AGENT = 'main-agent-token-for-the-phone-door-0123456789abc';
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_UI_DIR',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-phone-door-'));
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic, for a test',
};
const BOOKS = 'https://books.example';
const PASSWORD = 'lanterns over the quiet harbour';
const OTHER_PASSWORD = 'a kettle sings beside the window';

const webServer = () => readTlsPair(newTlsPair())!;
const front = webServer();
const list = new Set([front.fingerprint]);

let running: RunningServer | null = null;

/** On the main port: the computer's door. */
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
/** Every name this spec has tried so far, at either door (`apart`). */
const tried = new Set<string>();
const computer = (name: string, password: string) => {
  tried.add(name);
  return call('POST', '/api/sign-in', { name, password }, '');
};

interface Answer {
  status: number;
  json: Any;
  headers: Any;
}
/**
 * The phone's own page, through its web server, as the browser sends it.
 * A header given as null is left out; an array is sent once for each value.
 */
function phone(
  p: string,
  body: unknown,
  headers: Record<string, string | string[] | null> = {},
  { cert = true, method = 'POST', raw }: Any = {}
): Promise<Answer> {
  const { port, certificate } = running!.approvals!;
  const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const all: Record<string, string | string[] | number | null> = {
    host: 'books.example',
    origin: BOOKS,
    'x-forwarded-proto': 'https',
    ...(sent !== undefined
      ? {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(sent),
        }
      : {}),
    ...headers,
  };
  for (const k of Object.keys(all)) if (all[k] === null) delete all[k];
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        ...{ host: '127.0.0.1', port, method, path: p, agent: false },
        ...{ ca: certificate!, servername: TLS_NAME },
        ...(cert ? { key: front.key, cert: front.cert } : {}),
        headers: all as Record<string, string | string[] | number>,
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (d) => (text += String(d)));
        res.on('end', () => {
          let json: Any = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = { text };
          }
          resolve({ status: res.statusCode!, json, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    req.end(sent);
  });
}
const codeOf = ({ status, json }: { status: number; json: Any }) => [
  status,
  json?.error?.code ?? json?.code ?? null,
];
const atPhone = (
  name: string,
  password: string,
  headers: Record<string, string | string[] | null> = {}
) => {
  tried.add(name);
  return phone('/api/sign-in', { name, password }, headers);
};

/** The mark this answer gives, as `name=value`. */
const markOf = (a: Answer): string => {
  const cookie = [a.headers['set-cookie']].flat()[0] as string | undefined;
  return cookie ? cookie.split(';')[0] : '';
};

/** An approver with their own password (passkeys off). */
async function approver(t: Test, fullName: string, kind = 'approver') {
  const made = await call('POST', '/api/users', { ...act, kind, fullName });
  t.equal(made.status, 201, `${fullName} made`);
  const first = await computer(fullName, made.json.passphrase as string);
  t.equal(first.json.choosePassword, true, `${fullName}: the passphrase fits`);
  const own = await call(
    'POST',
    '/api/sign-in',
    { name: fullName, password: made.json.passphrase, newPassword: PASSWORD },
    ''
  );
  t.equal(own.status, 200, `${fullName} chose a password`);
  return made.json.signIn as string;
}

/**
 * The spec's own clock (339177b3's trial, 30 Dec): the server reads the time
 * only from Date.now, and here it moves only when the spec moves it. So a
 * wait can't end between a wrong try and the check of it, however slow the
 * machine (the red line of v0.4.90's Mac run, 406); where the spec waited for
 * a wait to end, it moves the clock instead. Never back.
 */
const realNow = Date.now;
let clock = realNow();
const later = async (ms: number) => {
  clock += ms;
  await new Promise((done) => setImmediate(done));
};

/**
 * One more wrong try without a mark, just before a check that a stranger
 * waits: a wait runs then even on a slow machine (a try within a wait isn't
 * counted; one after it is, and starts a longer one).
 */
const waitRuns = async (name: string) => {
  const r = await atPhone(name, 'wrong, so that a wait runs');
  if (codeOf(r)[1] !== 'SIGN_IN_WAIT')
    await atPhone(name, 'wrong, so that a wait runs');
};

/** In at the phone without a mark, once the strangers' wait is over. */
const inAtPhone = async (name: string, password: string) => {
  for (let i = 0; i < 70; i++) {
    const r = await atPhone(name, password);
    if (r.status === 200 || codeOf(r)[1] !== 'SIGN_IN_WAIT') return r;
    await later(1000);
  }
  throw new Error(`${name}: still waiting after 70 s`);
};

/** Waits until nobody's wait is left (the longest is a minute). */
const clearAll = async (name: string) => {
  // A right sign-in at each door clears that door's count.
  for (let i = 0; i < 70; i++) {
    const r = await computer(name, PASSWORD);
    if (r.status === 200) return;
    await later(1000);
  }
};

test('414 U3.2a phone door: setup', async (t) => {
  Date.now = () => clock;
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  // A page and an asset: the asset is sent to be kept a year, elsewhere.
  const ui = path.join(dir, 'ui');
  fs.mkdirSync(path.join(ui, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(ui, 'index.html'), '<!doctype html><p>own</p>');
  fs.writeFileSync(path.join(ui, 'assets', 'page-1a2b3c.js'), 'export {};');
  process.env.PACIOLI_UI_DIR = ui;
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'a', 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Phone Door Co', country: 'Vietnam' },
    approvalListener: { host: '127.0.0.1', port: 0, webServers: () => list },
  });
  t.ok(running.approvals?.port, 'the listener is up');
  const set = await call('POST', '/api/approvals/settings', {
    ...act,
    approvalAddress: { origin: BOOKS, certificate: front.fingerprint },
  });
  t.equal(set.status, 200, JSON.stringify(set.json).slice(0, 200));
  await approver(t, 'Lan Sample');
  await approver(t, 'Minh Sample');
  await approver(t, 'Vy Sample', 'viewer');
});

test('414 U3.2a phone door: a right password, its mark, and https only', async (t) => {
  const right = await atPhone('Lan Sample', PASSWORD);
  t.equal(right.status, 200, JSON.stringify(right.json).slice(0, 200));
  t.equal(right.json.kind, 'approver', 'an approver is in');
  const cookie = [right.headers['set-cookie']].flat()[0] as string;
  t.match(cookie, /^__Host-pm-[0-9a-f]{16}=[0-9a-f]{32}\.[0-9a-f]{64}; /);
  for (const part of [
    'HttpOnly',
    'Secure',
    'SameSite=Strict',
    'Path=/',
    'Max-Age=15552000',
  ])
    t.ok(cookie.split('; ').includes(part), `the mark: ${part}`);
  t.notOk(/Lan|APC-/.test(cookie), 'its name doesn’t say whose it is');
  for (const a of [
    right,
    await phone('/', undefined, { origin: null }, { method: 'GET' }),
    await phone(
      '/assets/page-1a2b3c.js',
      undefined,
      { origin: null },
      { method: 'GET' }
    ),
    await atPhone('Lan Sample', PASSWORD, { origin: null }),
  ]) {
    t.equal(a.headers['strict-transport-security'], 'max-age=31536000');
    t.equal(a.headers['cache-control'], 'no-store', `no-store (${a.status})`);
  }
  const again = await atPhone('Lan Sample', PASSWORD, {
    cookie: markOf(right),
  });
  t.equal(markOf(again), markOf(right), 'the same browser keeps the same mark');
});

test('414 U3.2a phone door: refused before the body, nothing counted', async (t) => {
  const cases: [
    string,
    Record<string, string | string[] | null>,
    Any,
    string
  ][] = [
    ['no Origin', { origin: null }, {}, 'other_address'],
    [
      'another Origin',
      { origin: 'https://another.example' },
      {},
      'other_address',
    ],
    [
      'a neighbour name',
      { origin: 'https://other.books.example' },
      {},
      'other_address',
    ],
    [
      'another port',
      { origin: 'https://books.example:8443' },
      {},
      'other_address',
    ],
    ['Origin null', { origin: 'null' }, {}, 'other_address'],
    ['same-site', { 'sec-fetch-site': 'same-site' }, {}, 'from_another_site'],
    ['cross-site', { 'sec-fetch-site': 'cross-site' }, {}, 'from_another_site'],
    [
      'no X-Forwarded-Proto',
      { 'x-forwarded-proto': null },
      {},
      'PASSWORD_NEEDS_LINE',
    ],
    [
      'X-Forwarded-Proto http',
      { 'x-forwarded-proto': 'http' },
      {},
      'PASSWORD_NOT_HTTPS',
    ],
    [
      'two X-Forwarded-Proto',
      { 'x-forwarded-proto': ['https', 'https'] },
      {},
      'PASSWORD_NOT_HTTPS',
    ],
    [
      'https, http',
      { 'x-forwarded-proto': 'https, http' },
      {},
      'PASSWORD_NOT_HTTPS',
    ],
    [
      'Forwarded proto=http beside',
      { forwarded: 'for=192.0.2.1;proto=http' },
      {},
      'PASSWORD_NOT_HTTPS',
    ],
    ['no certificate', {}, { cert: false }, 'other_address'],
  ];
  for (let round = 0; round < 2; round++)
    for (const [what, headers, way, code] of cases) {
      // Not JSON: had the body been read, it would be a 400.
      const r = await phone('/api/sign-in', undefined, headers, {
        ...way,
        raw: '{"name": "Lan Sample", "password": "wrong',
      });
      t.deepEqual(codeOf(r), [403, code], `${what}: refused, ${code}`);
    }
  const right = await atPhone('Lan Sample', PASSWORD);
  t.deepEqual(
    [right.status, right.json.wrongTries],
    [200, 0],
    'nothing of 26 refusals was counted'
  );
  const page = await phone(
    '/api/sign-in',
    undefined,
    {},
    {
      raw: '{"name": "Lan Sample", "password": "wrong',
    }
  );
  t.equal(page.status, 400, 'the right page: its body is read, and refused');
});

test('414 U3.2a phone door: approvers only, the same words for anybody else', async (t) => {
  const viewer = await atPhone('Vy Sample', PASSWORD);
  const nobody = await atPhone('Nobody Sample', PASSWORD);
  const wrong = await atPhone('Lan Sample', 'not the password at all');
  t.deepEqual(
    codeOf(viewer),
    codeOf(wrong),
    'a viewer’s right password: as a wrong one'
  );
  t.deepEqual(codeOf(nobody), codeOf(wrong), 'a name nobody has: the same');
  t.equal(
    viewer.json.error?.message,
    wrong.json.error?.message,
    'in the same words'
  );
  t.equal(nobody.json.error?.message, wrong.json.error?.message, 'all three');
  t.equal(
    (await computer('Vy Sample', PASSWORD)).status,
    200,
    'the viewer, at the computer'
  );
  await clearAll('Lan Sample');
  t.equal((await atPhone('Lan Sample', PASSWORD)).status, 200, 'Lan again');
});

test('414 U3.2a phone door: strangers keep neither the computer nor a known browser out', async (t) => {
  const marked = markOf(await atPhone('Lan Sample', PASSWORD));
  t.ok(marked, 'a known browser');
  const seen: string[] = [];
  for (let i = 0; i < 20; i++)
    seen.push(String(codeOf(await atPhone('Lan Sample', `wrong ${i}`))[1]));
  t.ok(
    seen.slice(0, 5).every((c) => c === 'SIGN_IN_REFUSED'),
    'five free'
  );
  // Then it waits; a slow machine may see a wait end between two tries,
  // and that try is checked again, and refused.
  t.deepEqual(seen.slice(5, 7), ['SIGN_IN_WAIT', 'SIGN_IN_WAIT'], 'then waits');
  t.ok(
    seen.every((c) => c === 'SIGN_IN_WAIT' || c === 'SIGN_IN_REFUSED'),
    `never in: ${seen.join(' ')}`
  );
  await waitRuns('Lan Sample');
  t.equal(
    codeOf(await atPhone('Lan Sample', PASSWORD))[1],
    'SIGN_IN_WAIT',
    'a browser without a mark: waits, also with the right password'
  );
  const known = await atPhone('Lan Sample', PASSWORD, { cookie: marked });
  t.deepEqual(
    [known.status, known.json.wrongTries],
    [200, 0],
    'the known browser: in at once'
  );
  const atComputer = await computer('Lan Sample', PASSWORD);
  t.deepEqual(
    [atComputer.status, atComputer.json.wrongTries],
    [200, 0],
    'the computer: in at once, nothing of the phone counted'
  );

  // A mark copied to another person, forged, or of the other approver.
  const minh = markOf(await atPhone('Minh Sample', PASSWORD));
  const [lanName, lanValue] = marked.split('=');
  const [minhName] = minh.split('=');
  for (const [what, cookie] of [
    ['Lan’s mark under Minh’s name', `${minhName}=${lanValue}`],
    ['a forged one', `${lanName}=${'0'.repeat(32)}.${'0'.repeat(64)}`],
    ['Minh’s mark, for Lan', minh],
  ]) {
    await waitRuns('Lan Sample');
    t.equal(
      codeOf(await atPhone('Lan Sample', PASSWORD, { cookie }))[1],
      'SIGN_IN_WAIT',
      `${what}: a stranger`
    );
  }
  // Two approvers on one phone: both known.
  const both = `${marked}; ${minh}`;
  t.equal(
    (await atPhone('Lan Sample', PASSWORD, { cookie: both })).status,
    200,
    'Lan, beside Minh'
  );
  t.equal(
    (await atPhone('Minh Sample', PASSWORD, { cookie: both })).status,
    200,
    'Minh, beside Lan'
  );
  // Two of Lan's: the one that verifies counts.
  const two = `${lanName}=${'1'.repeat(32)}.${'1'.repeat(64)}; ${marked}`;
  t.equal(
    (await atPhone('Lan Sample', PASSWORD, { cookie: two })).status,
    200,
    'a bad one beside'
  );
});

test('414 U3.2a phone door: five wrong at the computer slow strangers, not a known browser', async (t) => {
  const marked = markOf(await atPhone('Minh Sample', PASSWORD));
  for (let i = 0; i < 5; i++) await computer('Minh Sample', `wrong ${i}`);
  t.equal(
    codeOf(await atPhone('Minh Sample', PASSWORD))[1],
    'SIGN_IN_WAIT',
    'strangers at the phone wait'
  );
  t.equal(
    (await atPhone('Minh Sample', PASSWORD, { cookie: marked })).status,
    200,
    'a known browser doesn’t'
  );
  await clearAll('Minh Sample');
});

test('414 U3.2a phone door: a foreign type is refused, nothing counted', async (t) => {
  // Plan 13: a type a page of another site may send without asking first.
  await approver(t, 'Lien Sample');
  for (const type of ['text/plain; x="application/json"', 'text/plain'])
    t.deepEqual(
      codeOf(
        await atPhone('Lien Sample', 'not the password', {
          'content-type': type,
        })
      ),
      [415, 'unsupported_media_type'],
      `${type}: refused`
    );
  const right = await atPhone('Lien Sample', PASSWORD);
  t.deepEqual([right.status, right.json.wrongTries], [200, 0], 'not counted');
});

test('414 U3.2a phone door: a mark from before a new password, or of a person removed, is a stranger’s', async (t) => {
  const signIn = await approver(t, 'Hoa Sample');
  const before = markOf(await atPhone('Hoa Sample', PASSWORD));
  t.ok(before, 'a mark');
  // Hoa's own new password, on the same account (a forgotten one makes
  // another account, and its mark another name): confirmed by the owner's
  // tap first, as an approver's browser must be.
  const own = await computer('Hoa Sample', PASSWORD);
  const number = (
    await call('GET', '/api/my-sign-in/waiting', undefined, own.json.token)
  ).json?.number as string;
  const tapped = await call('POST', `/api/users/${signIn}/tap-yes`, {
    ...act,
    number,
  });
  t.equal(tapped.status, 200, JSON.stringify(tapped.json).slice(0, 160));
  const changed = await call(
    'POST',
    '/api/my-sign-in/change-password',
    { present: PASSWORD, password: OTHER_PASSWORD },
    own.json.token as string
  );
  t.equal(changed.status, 200, JSON.stringify(changed.json).slice(0, 160));
  const after = markOf(await atPhone('Hoa Sample', OTHER_PASSWORD));
  t.ok(after && after !== before, 'a new mark with the new password');
  t.equal(
    after.split('=')[0],
    before.split('=')[0],
    'of the same name: only the password tells them apart'
  );
  for (let i = 0; i < 7; i++) await atPhone('Hoa Sample', `wrong ${i}`);
  await waitRuns('Hoa Sample');
  t.equal(
    codeOf(await atPhone('Hoa Sample', OTHER_PASSWORD, { cookie: before }))[1],
    'SIGN_IN_WAIT',
    'the mark from before the new password: a stranger'
  );
  t.equal(
    (await atPhone('Hoa Sample', OTHER_PASSWORD, { cookie: after })).status,
    200,
    'the mark since: known'
  );
  // Removed, and a new person of the same name made: the old mark is
  // nothing to them.
  const gone = await call('POST', `/api/users/${signIn}/remove`, act);
  t.equal(gone.status, 200, JSON.stringify(gone.json).slice(0, 160));
  t.not(
    (await atPhone('Hoa Sample', OTHER_PASSWORD, { cookie: after })).status,
    200,
    'removed: no way in, also with the mark'
  );
  await approver(t, 'Hoa Sample');
  const in2 = await inAtPhone('Hoa Sample', PASSWORD);
  const theirs = markOf(in2);
  t.ok(
    theirs,
    `the new Hoa’s mark (${in2.status} ${JSON.stringify(in2.json).slice(
      0,
      120
    )})`
  );
  for (let i = 0; i < 7; i++) await atPhone('Hoa Sample', `wrong ${i}`);
  await waitRuns('Hoa Sample');
  t.equal(
    codeOf(await atPhone('Hoa Sample', PASSWORD, { cookie: after }))[1],
    'SIGN_IN_WAIT',
    'the removed person’s mark, for the new Hoa: a stranger'
  );
  t.equal(
    (await atPhone('Hoa Sample', PASSWORD, { cookie: theirs })).status,
    200,
    'the new Hoa’s own mark: known'
  );
});

test('414 U3.2a phone door: a name nobody has answers as one that exists', async (t) => {
  // Plan 11 and 13: 50 wrong tries each, side by side: the same words,
  // status and waits; times by their median and spread.
  await approver(t, 'Kim Sample');
  const runs: Record<string, { said: string[]; ms: number[] }> = {
    'Kim Sample': { said: [], ms: [] },
    'Kiem Sample': { said: [], ms: [] },
  };
  for (let i = 0; i < 50; i++)
    for (const [name, run] of Object.entries(runs)) {
      const at = performance.now();
      const r = await atPhone(name, `wrong ${i}`);
      run.ms.push(performance.now() - at);
      run.said.push(
        `${r.status} ${String(codeOf(r)[1])} ${String(
          r.json?.error?.message ?? ''
        ).replace(/\d+/g, 'N')}`
      );
    }
  const [kim, nobody] = Object.values(runs);
  t.deepEqual(nobody.said, kim.said, 'the same status and words, try by try');
  const median = (xs: number[]) =>
    [...xs].sort((a, b) => a - b)[xs.length >> 1];
  const spread = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.9)] - s[Math.floor(s.length * 0.1)];
  };
  // The first five are checked against a password; the rest wait.
  for (const [what, from, to] of [
    ['checked', 0, 5],
    ['waiting', 5, 50],
  ] as const) {
    const a = kim.ms.slice(from, to);
    const b = nobody.ms.slice(from, to);
    const [ma, mb] = [median(a), median(b)];
    t.ok(
      Math.min(ma, mb) >= Math.max(ma, mb) * 0.5 || Math.abs(ma - mb) < 15,
      `${what}: medians ${ma.toFixed(1)} and ${mb.toFixed(
        1
      )} ms, spreads ${spread(a).toFixed(1)} and ${spread(b).toFixed(1)} ms`
    );
  }
});

test('414 U3.2a phone door: two tries at once count two; a right one clears only its own door', async (t) => {
  await approver(t, 'Tam Sample');
  await Promise.all([
    atPhone('Tam Sample', 'wrong one'),
    atPhone('Tam Sample', 'wrong two'),
  ]);
  await computer('Tam Sample', 'wrong three');
  await computer('Tam Sample', 'wrong four');
  const atPhoneRight = await atPhone('Tam Sample', PASSWORD);
  t.deepEqual(
    [atPhoneRight.status, atPhoneRight.json.wrongTries],
    [200, 2],
    'two at once at the phone: two'
  );
  const atComputer = await computer('Tam Sample', PASSWORD);
  t.deepEqual(
    [atComputer.status, atComputer.json.wrongTries],
    [200, 2],
    'the phone’s right one left the computer’s two'
  );
  const again = await atPhone('Tam Sample', PASSWORD);
  t.deepEqual(
    [again.status, again.json.wrongTries],
    [200, 0],
    'and the computer’s right one, the phone’s nothing'
  );
});

test('414 U3.2a phone door: a browser signs out there, waiting or in', async (t) => {
  // core-dev's S3: a password lets in also a borrowed phone; it signs out
  // where it signed in.
  const signIn = await approver(t, 'Quang Sample');
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const waits = (token: string) =>
    phone('/api/my-sign-in/waiting', undefined, bearer(token), {
      method: 'GET',
    });
  // Waiting for the owner: it ends itself.
  const first = await atPhone('Quang Sample', PASSWORD);
  t.equal(first.status, 200, 'in at the phone, waiting');
  const token = first.json.token as string;
  const asked = await waits(token);
  t.equal(asked.json?.waits, true, 'it waits for the owner');
  const out = await phone(
    '/api/my-sign-in/waiting/sign-out',
    {},
    bearer(token)
  );
  t.equal(
    out.status,
    200,
    `signed out: ${JSON.stringify(out.json).slice(0, 120)}`
  );
  t.equal((await waits(token)).status, 401, 'that browser counts for nothing');
  // The owner's Yes afterwards (core-dev, 339177b3's S3-1) opens nothing.
  await call('POST', `/api/users/${signIn}/tap-yes`, {
    ...act,
    number: asked.json?.number,
  });
  t.equal(
    (
      await phone('/api/approvals', undefined, bearer(token), {
        method: 'GET',
      })
    ).status,
    401,
    'after the owner’s Yes, that signed-out browser still reads nothing'
  );
  // Confirmed by the owner (that Yes confirmed Quang, not the browser that
  // had ended), in: it signs out too.
  const again = await atPhone('Quang Sample', PASSWORD);
  const mine = again.json.token as string;
  t.equal(
    (await waits(mine)).json?.waits,
    false,
    'Quang is confirmed: this browser doesn’t wait'
  );
  const read = () =>
    phone('/api/approvals', undefined, bearer(mine), { method: 'GET' });
  t.equal((await read()).status, 200, 'in: it reads the approvals there');
  const gone = await phone('/api/my-sign-in/sign-out', {}, bearer(mine));
  t.equal(
    gone.status,
    200,
    `signed out: ${JSON.stringify(gone.json).slice(0, 120)}`
  );
  t.equal((await read()).status, 401, 'and reads nothing after');
  // Not from another site's page: the address's rule holds for both.
  const other = await atPhone('Quang Sample', PASSWORD);
  for (const p of [
    '/api/my-sign-in/waiting/sign-out',
    '/api/my-sign-in/sign-out',
  ])
    t.equal(
      (
        await phone(
          p,
          {},
          {
            ...bearer(other.json.token as string),
            origin: 'https://other.example',
          }
        )
      ).status,
      403,
      `${p}: another Origin refused`
    );
});

// 339177b3's S2, core-dev's T1 to T3: two companies at one address, each by
// its own count (plan U32a-S2, cases 2 to 11; case 1 is the strangers test).
let second = '';
const inSecond = async (t: Test, fullName: string) => {
  const made = await call(
    'POST',
    '/api/users',
    { ...act, kind: 'approver', fullName },
    second
  );
  t.equal(made.status, 201, `${fullName} made in the second company`);
  const own = await call(
    'POST',
    '/api/sign-in',
    {
      name: fullName,
      password: made.json.passphrase,
      newPassword: OTHER_PASSWORD,
    },
    ''
  );
  t.equal(own.status, 200, `${fullName} chose another password there`);
};
/** Strangers' tries at the phone, as the owner of each company sees them. */
const phoneTries = async (fullName: string, token: string) =>
  Number(
    (
      (await call('GET', '/api/users', undefined, token)).json.users as Any[]
    ).find((u) => u.name === fullName)?.phoneTries ?? -1
  );
const timed = async (name: string, password: string, headers = {}) => {
  const at = performance.now();
  const r = await atPhone(name, password, headers);
  return { r, ms: performance.now() - at };
};
/**
 * Wrong tries until every company waits for a stranger: that answer comes
 * at once, with no password checked (step 2); one where some company is
 * still checked comes after a check.
 */
const everyWaits = async (name: string) => {
  for (let i = 0; i < 40; i++) {
    const { r, ms } = await timed(name, `wrong, every ${i}`);
    if (codeOf(r)[1] === 'SIGN_IN_WAIT' && ms < 60) return ms;
    if (codeOf(r)[1] === 'SIGN_IN_WAIT') await later(100);
  }
  return -1;
};
/**
 * Wrong tries from a browser known in the second company only, until the
 * first has counted seven as a stranger's (a wait of 8 s there); its count,
 * as the owner reads it.
 */
const firstWaits = async (name: string, mark: string) => {
  for (let i = 0; i < 120; i++) {
    const count = await phoneTries(name, OWNER);
    if (count >= 7) return count;
    await atPhone(name, `wrong, from the second's ${i}`, { cookie: mark });
    await later(250);
  }
  return phoneTries(name, OWNER);
};

test('414 U3.2a phone door: two companies at one address, each by its own count', async (t) => {
  await approver(t, 'Rut Sample');
  await approver(t, 'Ten Sample');
  const rutMark = markOf(await atPhone('Rut Sample', PASSWORD));
  const tenFirst = markOf(await atPhone('Ten Sample', PASSWORD));
  const made = await call('POST', '/api/companies', {
    id: 'phone-door-b',
    companyName: 'Synthetic Phone Door B Co',
    country: 'Vietnam',
  });
  second = String(made.json?.approverToken ?? '');
  t.ok(second, `a second company: ${made.status}`);
  await inSecond(t, 'Ten Sample');

  // Case 2: the second company has no address yet.
  t.ok((await everyWaits('Rut Sample')) >= 0, 'case 2: strangers wait');
  t.equal(
    codeOf(await atPhone('Rut Sample', PASSWORD))[1],
    'SIGN_IN_WAIT',
    'case 2: a new browser waits'
  );
  await waitRuns('Rut Sample');
  t.equal(
    (await atPhone('Rut Sample', PASSWORD, { cookie: rutMark })).status,
    200,
    'case 2: the known browser is in'
  );

  // Now both at one address.
  const set = await call(
    'POST',
    '/api/approvals/settings',
    {
      ...act,
      approvalAddress: { origin: BOOKS, certificate: front.fingerprint },
    },
    second
  );
  t.equal(set.status, 200, 'the second company at the same address');
  const tenSecond = markOf(await atPhone('Ten Sample', OTHER_PASSWORD));
  t.ok(tenSecond && tenSecond !== tenFirst, 'Ten has a mark in each company');

  // Case 3: the name only in the first; strangers until both wait.
  const fast3 = await everyWaits('Rut Sample');
  t.ok(
    fast3 >= 0,
    `case 3 / 8: every company waits: at once (${fast3.toFixed(1)} ms)`
  );
  t.equal(
    (await atPhone('Rut Sample', PASSWORD, { cookie: rutMark })).status,
    200,
    'case 3: the known browser of the first is in'
  );

  // Case 4 and 9: the name in both, another password in each.
  const fast4 = await everyWaits('Ten Sample');
  t.ok(
    fast4 >= 0,
    `case 4: every company waits: at once (${fast4.toFixed(1)} ms)`
  );
  t.equal(
    (await atPhone('Ten Sample', PASSWORD, { cookie: tenFirst })).status,
    200,
    'case 4: the known browser of the first is in'
  );
  await everyWaits('Ten Sample');
  t.equal(
    (await atPhone('Ten Sample', OTHER_PASSWORD, { cookie: tenSecond })).status,
    200,
    'case 4: the known browser of the second is in'
  );
  t.equal(
    (await computer('Ten Sample', PASSWORD)).status,
    200,
    'case 9: the computer, as before'
  );
});

test('414 U3.2a phone door: one company waits, the other is checked (cases 4b, 5, 6, 10)', async (t) => {
  // T3: strangers count in both alike. A browser known in the second is a
  // stranger in the first: its wrong tries make the first wait alone.
  await approver(t, 'Uoc Sample');
  await inSecond(t, 'Uoc Sample');
  const z = markOf(await atPhone('Uoc Sample', OTHER_PASSWORD));
  const y = markOf(await atPhone('Uoc Sample', OTHER_PASSWORD));
  t.ok(z && y && z !== y, 'two browsers known in the second company');
  const first = await firstWaits('Uoc Sample', z);
  t.ok(first >= 7, `the first counts its tries as a stranger’s: ${first}`);
  t.equal(
    await phoneTries('Uoc Sample', second),
    0,
    'the second not: there it is known'
  );
  // Case 6 and 10: a stranger's wrong try waits after a full check.
  const { r, ms } = await timed('Uoc Sample', 'a stranger’s wrong one');
  t.equal(codeOf(r)[1], 'SIGN_IN_WAIT', 'case 6: a stranger: wait');
  t.ok(ms >= 60, `case 10: after a check of the second (${ms.toFixed(1)} ms)`);
  t.deepEqual(
    [
      await phoneTries('Uoc Sample', OWNER),
      await phoneTries('Uoc Sample', second),
    ],
    [first, 1],
    'case 6: counted in the second only'
  );
  // Case 4b: the other browser known in the second: in.
  t.equal(
    (await atPhone('Uoc Sample', OTHER_PASSWORD, { cookie: y })).status,
    200,
    'case 4b: a known browser of the second, while the first waits'
  );
  // Case 5: the first's password, while it waits: never "wrong password".
  t.equal(
    codeOf(await atPhone('Uoc Sample', PASSWORD))[1],
    'SIGN_IN_WAIT',
    'case 5: the password of the company that waits: wait'
  );
  t.equal(
    await phoneTries('Uoc Sample', OWNER),
    first,
    'and nothing more counted in the first'
  );
});

test('414 U3.2a phone door: twelve at once while one company waits (case 11)', async (t) => {
  await approver(t, 'Vuong Sample');
  await inSecond(t, 'Vuong Sample');
  const z = markOf(await atPhone('Vuong Sample', OTHER_PASSWORD));
  const first = await firstWaits('Vuong Sample', z);
  t.ok(first >= 7, `the first waits: ${first}`);
  for (let i = 0; i < 4; i++) await atPhone('Vuong Sample', `wrong ${i}`);
  t.deepEqual(
    [
      await phoneTries('Vuong Sample', OWNER),
      await phoneTries('Vuong Sample', second),
    ],
    [first, 4],
    'four wrong in the second, none in the first'
  );
  const twelve = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      atPhone('Vuong Sample', `at once ${i}`)
    )
  );
  t.ok(
    twelve.every((r) => codeOf(r)[1] === 'SIGN_IN_WAIT'),
    'all twelve: wait'
  );
  t.deepEqual(
    [
      await phoneTries('Vuong Sample', OWNER),
      await phoneTries('Vuong Sample', second),
    ],
    [first, 5],
    'one checked in the second; the first’s count unmoved'
  );
});

test('414 U3.2a phone door: a right password clears only where it fitted (case 12)', async (t) => {
  await approver(t, 'Zan Sample');
  await inSecond(t, 'Zan Sample');
  // A stranger's right one for the second: a wrong one for the first.
  const known = markOf(await atPhone('Zan Sample', OTHER_PASSWORD));
  for (let i = 0; i < 2; i++) await atPhone('Zan Sample', `wrong ${i}`);
  const before = [
    await phoneTries('Zan Sample', OWNER),
    await phoneTries('Zan Sample', second),
  ];
  // The stranger's right one for the second was taken back in the first.
  t.deepEqual(before, [2, 2], 'strangers’ tries: two in each');
  t.equal(
    (await atPhone('Zan Sample', OTHER_PASSWORD, { cookie: known })).status,
    200,
    'the browser known in the second is in'
  );
  t.deepEqual(
    [
      await phoneTries('Zan Sample', OWNER),
      await phoneTries('Zan Sample', second),
    ],
    before,
    'neither count is cleared by it, nor counted in the first (339177b3’s S3)'
  );
});

test('414 U3.2a phone door: right passwords only count nothing anywhere (339177b3)', async (t) => {
  await approver(t, 'Ai Sample');
  await inSecond(t, 'Ai Sample');
  const first = markOf(await atPhone('Ai Sample', PASSWORD));
  for (let i = 0; i < 6; i++)
    t.equal(
      (await atPhone('Ai Sample', PASSWORD, { cookie: first })).status,
      200,
      `right in the first, ${i + 1}`
    );
  t.deepEqual(
    [
      await phoneTries('Ai Sample', OWNER),
      await phoneTries('Ai Sample', second),
    ],
    [0, 0],
    'no owner reads a wrong try'
  );
  t.equal(
    (await atPhone('Ai Sample', OTHER_PASSWORD)).status,
    200,
    'and a new browser with the second’s right password is in at once'
  );
  // A viewer's own right password there is refused as a wrong one, and the
  // owner isn't told that a new phone may wait: viewers never get in there.
  for (let i = 0; i < 5; i++) await atPhone('Vy Sample', PASSWORD);
  t.equal(await phoneTries('Vy Sample', OWNER), 0, 'a viewer: none shown');
});

test('414 U3.2a phone door: right in the first, guesses at the second, at once (core-dev)', async (t) => {
  // Each round, the first's right password and a guess at the second go
  // together: the guess may be counted while the right one is checked. The
  // second's count and wait are those of the guesses alone, never less.
  await approver(t, 'Bao Sample');
  await inSecond(t, 'Bao Sample');
  await approver(t, 'Cuc Sample');
  await inSecond(t, 'Cuc Sample');
  for (let round = 0; round < 4; round++) {
    const [right, guess] = await Promise.all([
      atPhone('Bao Sample', PASSWORD),
      atPhone('Bao Sample', `guess ${round}`),
    ]);
    t.equal(right.status, 200, `round ${round + 1}: in to the first`);
    t.equal(
      codeOf(guess)[1],
      'SIGN_IN_REFUSED',
      `round ${round + 1}: the guess is checked`
    );
    await atPhone('Cuc Sample', `guess ${round}`);
  }
  t.deepEqual(
    [
      await phoneTries('Bao Sample', second),
      await phoneTries('Cuc Sample', second),
    ],
    [4, 4],
    'four guesses: four, as the guesses alone'
  );
  await atPhone('Bao Sample', 'guess 4');
  await atPhone('Cuc Sample', 'guess 4');
  t.deepEqual(
    [
      await phoneTries('Bao Sample', second),
      await phoneTries('Cuc Sample', second),
    ],
    [5, 5],
    'the fifth: five, and the wait starts as for the guesses alone'
  );
});

test('414 U3.2a phone door: a name in one, both or neither company answers alike (case 7)', async (t) => {
  await approver(t, 'Wen Sample');
  await approver(t, 'Xa Sample');
  await inSecond(t, 'Xa Sample');
  const names = ['Wen Sample', 'Xa Sample', 'Yen Nobody Sample'];
  const runs = names.map(() => ({ said: [] as string[], ms: [] as number[] }));
  for (let i = 0; i < 20; i++)
    for (const [n, name] of names.entries()) {
      const { r, ms } = await timed(name, `wrong ${i}`);
      runs[n].ms.push(ms);
      runs[n].said.push(
        `${r.status} ${String(codeOf(r)[1])} ${String(
          r.json?.error?.message ?? ''
        ).replace(/\d+/g, 'N')}`
      );
    }
  // Word for word, three other names tried at once: each name's tries are
  // then counted at the same moments, so the answers can't differ by how long
  // another name's check took (one after another, on a busy machine, one
  // name's wait ended before its next try and the others' didn't). The clock
  // stands still within a round and moves on a quarter of a second between
  // rounds: the three tries of a round are then counted at the same moment
  // too, so a wait can't end between two answers of one round (on a loaded
  // Mac it did, and the name sent first was let try one round earlier).
  // A wait starts and ends within the twenty rounds, the same for all three.
  // The first time, the rounds come just as a wait ends: a name whose wait
  // ends even a millisecond later would wait one round more. The second
  // time, once a wait runs, they come a millisecond before: one whose wait
  // ends a millisecond earlier would be let try one round sooner.
  for (const [early, atOnce] of [
    [0, ['Dao Sample', 'Em Sample', 'Gia Nobody Sample']],
    [1, ['Lam Sample', 'Mai Sample', 'Nga Nobody Sample']],
  ] as const) {
    await approver(t, atOnce[0]);
    await approver(t, atOnce[1]);
    await inSecond(t, atOnce[1]);
    const said = atOnce.map(() => [] as string[]);
    const spec = Date.now;
    let held = spec();
    Date.now = () => held;
    try {
      for (let i = 0, moved = false; i < 20; i++) {
        held += 250;
        if (!moved && said[0].some((x) => x.includes('SIGN_IN_WAIT')))
          [held, moved] = [held - early, true];
        const answers = await Promise.all(
          atOnce.map((name) => atPhone(name, `wrong ${i}`))
        );
        answers.forEach((r, n) =>
          said[n].push(
            `${r.status} ${String(codeOf(r)[1])} ${String(
              r.json?.error?.message ?? ''
            ).replace(/\d+/g, 'N')}`
          )
        );
      }
    } finally {
      Date.now = spec;
      clock = Math.max(clock, held);
    }
    const when = early ? ', a millisecond before' : '';
    t.deepEqual(said[1], said[0], `in both as in one: try by try${when}`);
    t.deepEqual(said[2], said[0], `in neither as in one: try by try${when}`);
    const waits = said[0].map((x) => x.includes('SIGN_IN_WAIT'));
    t.equal(waits.includes(true), true, `and the waits are among them${when}`);
    t.equal(
      waits.some((w, i) => i > 0 && waits[i - 1] && !w),
      true,
      `and a wait ended among them, at the same try for all three${when}`
    );
  }
  const median = (xs: number[]) =>
    [...xs].sort((a, b) => a - b)[xs.length >> 1];
  for (const [what, from, to] of [
    ['checked', 0, 5],
    ['waiting', 5, 20],
  ] as const) {
    const ms = runs.map((run) => median(run.ms.slice(from, to)));
    t.ok(
      Math.min(...ms) >= Math.max(...ms) * 0.5 ||
        Math.max(...ms) - Math.min(...ms) < 15,
      `${what}: medians ${ms.map((m) => m.toFixed(1)).join(', ')} ms`
    );
  }
});

/**
 * This name, or one like it, that shares a slot with no name tried so far.
 * Names of one slot share its wait by design, and the second company's key is
 * a new one in every run: about once in 1,600 runs a name of case 13 waited
 * for the tries of an earlier one (dm1's red run of 30 Dec). A slot is the
 * first four signs of the name's code (agent-tools/signInsBeside.ts).
 */
const apart = (name: string): string => {
  const slots = (n: string) =>
    [OWNER, second].map((key, i) => `${i}:${nameCode(key, n).slice(0, 4)}`);
  const taken = new Set(Array.from(tried).flatMap(slots));
  for (const more of ['', ' An', ' Binh', ' Chi', ' Dung', ' Em']) {
    const like = name.replace(' ', `${more} `);
    if (slots(like).some((slot) => taken.has(slot))) continue;
    tried.add(like);
    return like;
  }
  throw new Error(`${name}: every name like it shares a slot`);
};

test('414 U3.2a phone door: case 13', async (t) => {
  // A name somebody has and one nobody has: five wrong tries each, then 205
  // other names once each, then each of the two four times more. The same
  // answers, try by try, at the phone and at the computer.
  const [quy, sang] = [apart('Quy Sample'), apart('Sang Sample')];
  await approver(t, quy);
  await approver(t, sang);
  const doors = [
    ['phone', atPhone, [quy, apart('Rin Nobody Sample')]],
    ['computer', computer, [sang, apart('Tue Nobody Sample')]],
  ] as const;
  for (const [where, tryIt, names] of doors) {
    const said = names.map(() => [] as string[]);
    const both = async (i: number) => {
      for (const [n, name] of names.entries())
        said[n].push(codeOf(await tryIt(name, `wrong ${i}`)).join(' '));
    };
    for (let i = 0; i < 5; i++) await both(i);
    for (let i = 0; i < 205; i++)
      await tryIt(`Other ${where} ${i} Nobody`, 'wrong, once');
    // The wait after five (2 s) is over: real time did this before the
    // spec had its own clock.
    await later(2000);
    for (let i = 5; i < 9; i++) await both(i);
    t.deepEqual(said[1], said[0], `${where}: the same answers, try by try`);
    t.deepEqual(
      said[0].slice(5).map((x) => x.split(' ')[1]),
      ['SIGN_IN_REFUSED', 'SIGN_IN_WAIT', 'SIGN_IN_WAIT', 'SIGN_IN_WAIT'],
      `${where}: checked once more, then a wait`
    );
  }
});

test('414 U3.2a phone door: the trial address takes no password', async (t) => {
  const set = await call('POST', '/api/approvals/settings', {
    ...act,
    approvalAddress: {
      origin: 'http://localhost',
      certificate: front.fingerprint,
    },
  });
  t.equal(set.status, 200, JSON.stringify(set.json).slice(0, 200));
  const r = await atPhone('Lan Sample', PASSWORD, {
    host: 'localhost',
    origin: 'http://localhost',
  });
  t.deepEqual(
    codeOf(r),
    [403, 'PASSWORD_NEEDS_HTTPS'],
    'refused, with its words'
  );
  t.match(String(r.json.error?.message), /trial address/);
});

test('414 U3.2a phone door: passkeys on, a password at the phone, then an approval (the Lead)', async (t) => {
  // Back at the https address (the trial address test moved it).
  const set = await call('POST', '/api/approvals/settings', {
    ...act,
    approvalAddress: { origin: BOOKS, certificate: front.fingerprint },
  });
  t.equal(set.status, 200, 'the https address again');
  // Confirmed with a password before passkeys were on.
  const signIn = await approver(t, 'Phuc Sample');
  const first = await atPhone('Phuc Sample', PASSWORD);
  const mark = markOf(first);
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const number = (
    await phone(
      '/api/my-sign-in/waiting',
      undefined,
      bearer(first.json.token),
      {
        method: 'GET',
      }
    )
  ).json?.number;
  const yes = await call('POST', `/api/users/${signIn}/tap-yes`, {
    ...act,
    number,
  });
  t.equal(yes.status, 200, 'the owner said Yes, before passkeys');
  const tool = (name: string, input: object) =>
    call(
      'POST',
      `/api/agent-tools/${name}`,
      {
        idempotencyKey: `phone-pk-${name}`,
        agentId: 'phone-door-agent',
        reason: 'synthetic',
        ...input,
      },
      AGENT
    );
  const draft = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: 'synthetic, approved at the phone?',
    lines: [
      { account: '6422', debit: '150' },
      { account: '4111', credit: '150' },
    ],
  });
  const asked = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: draft.json?.result?.name,
  });
  const id = String(asked.json?.result?.approval?.id ?? '');
  t.ok(id, `an approval asked: ${id}`);
  // Passkeys on: the owner's first passkey.
  const fyo = companyFyo()!;
  await new Person(fyo).first();
  // A password at the phone, then the approval.
  const again = await atPhone('Phuc Sample', PASSWORD, { cookie: mark });
  t.equal(
    again.status,
    200,
    `in at the phone: ${JSON.stringify(codeOf(again))}`
  );
  const decided = await phone(
    `/api/approvals/${id}/decide`,
    { decision: 'approve', reason: 'synthetic' },
    bearer(again.json.token)
  );
  const said = JSON.stringify(decided.json).slice(0, 400);
  t.notEqual(
    decided.status,
    200,
    `approving with the password alone: refused (${decided.status} ${said})`
  );
  t.match(said, /passkey/i, 'the answer asks for the passkey');
  const now = await call('GET', `/api/approvals/${id}`);
  t.equal(now.json?.approval?.status, 'pending', 'the approval is still open');
});

test('414 U3.2a phone door: teardown', async (t) => {
  await running?.close();
  Date.now = realNow;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
