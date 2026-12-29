/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-var-requires */
/**
 * Issue 414 U3.1 (Lead, after 339177b3's verdict 2): every state an approver
 * with a password can be in, passkeys off and on, through the real server to
 * the real pages: what Home, Users, the keys' list, the approval, the agent
 * and the person's own screen say, and what the owner can press. The table
 * is team/task/rf1/u3/STATES.md; each of its rows is a state here. Made-up
 * names, keys and passwords only (rule 9).
 */
import fs from 'fs';
import http from 'http';
import https from 'https';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { newTlsPair, readTlsPair, TLS_NAME } from '../../server/approvalTls';
import { companyFyo } from '../../server/companies';
import {
  allNodes,
  forgetCompiled,
  forgetPageMocks,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

type Any = any;
const src = path.resolve(__dirname, '../src');
const KEY = 'st414-approver-key-0123456789abcdefghijklmnop';
const AGENT = 'st414-agent-key-0123456789abcdefghijklmnopqrs';
const PASSWORD = 'lanterns over the quiet harbour';
const HOUR = 3_600_000;
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);

const g = globalThis as Any;
const windowBefore = Object.getOwnPropertyDescriptor(g, 'window');
const kept = new Map<string, string>();
const storage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
};
Object.defineProperty(g, 'window', {
  configurable: true,
  writable: true,
  value: {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    matchMedia: () => ({ matches: false }),
    sessionStorage: storage,
    localStorage: storage,
    location: { hostname: '127.0.0.1', hash: '' },
    isSecureContext: true,
  },
});
if (typeof navigator === 'undefined')
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
const ses = () =>
  require('../src/lib/session') as typeof import('../src/lib/session');
/**
 * The pages' own client (lib/useApi, with its handleError) asks for relative
 * paths, as in a browser: they go to this company's server.
 */
const realFetch = globalThis.fetch;
/** U3.2a: the phone's web server, when the page is at the phone address. */
let viaFront: string | null = null;
/** The pages' own requests that aren't answered yet, body and all. */
let pageAsks = 0;
globalThis.fetch = (async (u: Any, init?: Any) => {
  if (typeof u !== 'string' || /^https?:/.test(u)) return realFetch(u, init);
  pageAsks++;
  try {
    const res = await realFetch(
      `${viaFront ?? running!.url}/${u.replace(/^\//, '')}`,
      init
    );
    // Its body is here too before it counts as answered.
    await res
      .clone()
      .arrayBuffer()
      .catch(() => undefined);
    return res;
  } finally {
    pageAsks--;
  }
}) as typeof fetch;

/**
 * Until the page's own requests are answered and it has drawn them: by the
 * clock, not by a number of turns. On the macOS runner ten turns ran out
 * before the Users page drew a person (v0.4.83, "K3 ... user-browser-end
 * gets somewhere ((not there))"), as sfc.ts says of other pages. A page may
 * ask again once an answer is in, so until it stays quiet.
 */
async function quiet() {
  for (let i = 0; i < 5; i++) {
    await settle(2);
    await waitFor(() => pageAsks === 0);
    await settle(10);
    if (pageAsks === 0) return;
  }
}
const fakeRouter = {
  push: async () => undefined,
  replace: async () => undefined,
};

let running: RunningServer | null = null;
let dir = '';
async function call(method: string, p: string, token = '', body?: unknown) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // A page.
  }
  return { status: res.status, json, text };
}
let seq = 0;
const tool = (name: string, input: object) =>
  call('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: `st414-key-${++seq}`,
    agentId: 'st414-agent',
    reason: 'synthetic',
    ...input,
  });
async function asked(): Promise<{ name: string; id: string }> {
  const amount = String(100 + ++seq);
  const made = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `synthetic ${seq}`,
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  const name = made.json?.result?.name as string;
  const req = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  const id = req.json?.result?.approval?.id as string;
  if (!id)
    throw new Error(`${made.text.slice(0, 200)} | ${req.text.slice(0, 200)}`);
  return { name, id };
}

/** One approver, brought to a state. */
interface Who {
  name: string;
  id: string;
  passphrase: string;
  password: string | null;
  token: string;
  doc: { name: string; id: string } | null;
}
const make = async (
  name: string,
  kind: 'approver' | 'viewer' | 'cashier' = 'approver'
): Promise<Who> => {
  const m = await call('POST', '/api/users', KEY, {
    ...act,
    kind,
    fullName: name,
  });
  if (m.status >= 300) throw new Error(`make ${name}: ${m.text.slice(0, 200)}`);
  return {
    name,
    id: m.json.signIn,
    passphrase: m.json.passphrase,
    password: null,
    token: '',
    doc: null,
  };
};
const signIn = async (w: Who, password: string, newPassword?: string) => {
  const r = await call('POST', '/api/sign-in', '', {
    name: w.name,
    password,
    newPassword,
  });
  if (r.json?.token) w.token = r.json.token;
  if (newPassword && r.json?.token) w.password = newPassword;
  return r;
};
const tap = async (w: Who, what: 'tap-yes' | 'tap-no') => {
  const number = (await call('GET', '/api/my-sign-in/waiting', w.token)).json
    ?.number;
  return call('POST', `/api/users/${w.id}/${what}`, KEY, { ...act, number });
};
const approves = async (w: Who) => {
  w.doc = await asked();
  const d = await call('POST', `/api/approvals/${w.doc.id}/decide`, w.token, {
    reason: 'synthetic',
    decision: 'approve',
  });
  if (d.status !== 200)
    throw new Error(`approve ${w.name}: ${d.text.slice(0, 200)}`);
};
const forgot = async (w: Who) => {
  const r = await call('POST', `/api/users/${w.id}/passphrase`, KEY, {
    ...act,
  });
  if (r.json?.passphrase) w.passphrase = r.json.passphrase;
  return r;
};

const confirmedWithA = async (n: string) => {
  const w = await make(n);
  await signIn(w, w.passphrase, PASSWORD);
  await tap(w, 'tap-yes');
  await approves(w);
  return w;
};
/** An approver with a long key only (made on Settings, keys). */
const withKey = async (name: string): Promise<Who> => {
  const m = await call('POST', '/api/approvals/credentials', KEY, {
    ...act,
    kind: 'approver',
    fullName: name,
  });
  if (m.status !== 201) throw new Error(`key ${name}: ${m.text.slice(0, 200)}`);
  return {
    name,
    id: m.json.credential.id,
    passphrase: '',
    password: null,
    token: m.json.token,
    doc: null,
  };
};
/** Each state, as the owner or the person would bring it about. */
const STATES: [string, (n: string) => Promise<Who>][] = [
  ['1 made', async (n) => make(n)],
  ['2 passphrase unused, late', async (n) => make(n)],
  [
    '3 waits for the tap',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      return w;
    },
  ],
  [
    '4 tap late',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      return w;
    },
  ],
  [
    '5 confirmed, approved A',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      return w;
    },
  ],
  [
    '6a said No at the first sign-in',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-no');
      return w;
    },
  ],
  [
    '6b said No after a forgotten password, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await forgot(w);
      await signIn(w, w.passphrase, `${PASSWORD} again`);
      await tap(w, 'tap-no');
      return w;
    },
  ],
  [
    '7 forgot, new passphrase unused, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await forgot(w);
      return w;
    },
  ],
  [
    '8 forgot, signed in again, waits, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await forgot(w);
      await signIn(w, w.passphrase, `${PASSWORD} again`);
      return w;
    },
  ],
  [
    '7L forgot, new passphrase unused, late, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await forgot(w);
      return w;
    },
  ],
  [
    '8b forgot again before the Yes, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await forgot(w);
      await signIn(w, w.passphrase, `${PASSWORD} again`);
      await forgot(w);
      w.password = null;
      return w;
    },
  ],
  [
    '8L forgot, signed in again, nobody answered, A open',
    async (n) => {
      const w = await confirmedWithA(n);
      await forgot(w);
      await signIn(w, w.passphrase, `${PASSWORD} again`);
      return w;
    },
  ],
  [
    '8n it wasn\u2019t them (Home): new passphrase, A open',
    async (n) => {
      const w = await confirmedWithA(n);
      await forgot(w);
      await signIn(w, w.passphrase, `${PASSWORD} again`);
      const r = await call('POST', `/api/users/${w.id}/passphrase`, KEY, {
        ...act,
        isNotThem: true,
      });
      if (r.json?.passphrase) w.passphrase = r.json.passphrase;
      w.password = null;
      return w;
    },
  ],
  ['9L confirmed, browser unused 25 h, A open', async (n) => confirmedWithA(n)],
  [
    '9t two browsers, A in the one signed out',
    async (n) => {
      const w = await confirmedWithA(n);
      const first = w.token;
      await signIn(w, w.password!);
      await call('POST', '/api/my-sign-in/sign-out', first, {});
      return w;
    },
  ],
  [
    'K1 long key only, approved A',
    async (n) => {
      const w = await withKey(n);
      await approves(w);
      return w;
    },
  ],
  [
    'K2 long key, then a password, waits; A by the key open',
    async (n) => {
      const w = await withKey(n);
      await approves(w);
      const g = await call('POST', `/api/users/${w.id}/passphrase`, KEY, act);
      w.passphrase = g.json?.passphrase;
      await signIn(w, w.passphrase, PASSWORD);
      return w;
    },
  ],
  [
    'K3 long key and a password, confirmed, old key ended; A by the key open',
    async (n) => {
      const w = await withKey(n);
      await approves(w);
      const g = await call('POST', `/api/users/${w.id}/passphrase`, KEY, act);
      w.passphrase = g.json?.passphrase;
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await call('POST', `/api/users/${w.id}/end-old-key`, KEY, act);
      return w;
    },
  ],
  [
    // 339177b3's V5 (A16): a No to one who has a long key ends the password.
    'K4 long key, then a password, said No; A by the key open',
    async (n) => {
      const w = await withKey(n);
      await approves(w);
      const g = await call('POST', `/api/users/${w.id}/passphrase`, KEY, act);
      w.passphrase = g.json?.passphrase;
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-no');
      return w;
    },
  ],
  [
    '9 signed out, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await call('POST', '/api/my-sign-in/sign-out', w.token, {});
      return w;
    },
  ],
  [
    '10 removed, A open',
    async (n) => {
      const w = await make(n);
      await signIn(w, w.passphrase, PASSWORD);
      await tap(w, 'tap-yes');
      await approves(w);
      await call('POST', `/api/users/${w.id}/remove`, KEY, { ...act });
      return w;
    },
  ],
  // 339177b3's controls: a viewer and a cashier, listed on Home by the same
  // code (N2: "signed in again" after a forgotten password, for them too).
  ...(['viewer', 'cashier'] as const).flatMap(
    (kind): [string, (n: string) => Promise<Who>][] => [
      [
        `C ${kind} 3 signed in`,
        async (n) => {
          const w = await make(n, kind);
          await signIn(w, w.passphrase, PASSWORD);
          return w;
        },
      ],
      [
        `C ${kind} 8 forgot, signed in again`,
        async (n) => {
          const w = await make(n, kind);
          await signIn(w, w.passphrase, PASSWORD);
          await forgot(w);
          await signIn(w, w.passphrase, `${PASSWORD} again`);
          return w;
        },
      ],
    ]
  ),
];
/** States read later than they were brought about, by that much. */
const LATE = new Map<string, number>([
  ['2 passphrase unused, late', 25 * HOUR],
  ['4 tap late', 25 * HOUR],
  ['7L forgot, new passphrase unused, late, A open', 25 * HOUR],
  ['8L forgot, signed in again, nobody answered, A open', 25 * HOUR],
  ['9L confirmed, browser unused 25 h, A open', 25 * HOUR],
]);
const FIRST = [
  'Ann',
  'Binh',
  'Chi',
  'Dao',
  'Em',
  'Giang',
  'Ha',
  'Khoa',
  'Lien',
  'Lan',
  'Long',
  'Minh',
  'Nam',
  'Oanh',
  'Phuc',
  'Quy',
  'Son',
  'Thu',
  'Uyen',
  'Vinh',
];
const MID = [
  'Anh',
  'Bao',
  'Cam',
  'Duc',
  'Hoa',
  'Kim',
  'Mai',
  'Ngoc',
  'Phu',
  'Tam',
  'Thanh',
  'Xuan',
  'Yen',
  'Hai',
  'Hung',
];
/** The i-th made-up name in a company. */
const nameOf = (i: number) =>
  `${FIRST[i % FIRST.length]} ${MID[Math.floor(i / FIRST.length)]} Sample`;

async function later<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const now = Date.now;
  Date.now = () => now() + ms;
  try {
    return await work();
  } finally {
    Date.now = now;
  }
}

/** Real HTTP takes more than a few turns: until it shows, by the clock. */
async function until(cond: () => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 20));
    await settle(2);
  }
}
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const testsIn = (n: TestNode) => [
  ...new Set(
    allNodes(n)
      .map((x) => String(x.props['data-test'] ?? ''))
      .filter(Boolean)
  ),
];
/** The pages' own client, against the real server. */
async function mount(
  file: string,
  route: string,
  props: Any = {},
  who: 'owner' | 'nobody' = 'owner'
) {
  forgetCompiled();
  ses().signOut();
  if (who === 'owner')
    ses().signIn(KEY, 'Sample Owner', 'approver', null, 'owner');
  const page = await mountPage(path.join(src, file), {
    route,
    props,
    mocks: {
      'lib/setupGate': { mainRefusal: () => Promise.resolve(null) },
      router: { router: fakeRouter },
      'lib/build': { checkBuild: async () => false },
    } as Any,
  });
  await quiet();
  return page;
}
const said: string[] = [];
/** What each place said, by mode, state and place. */
const heard = new Map<string, string>();
const say = (mode: string, state: string, surface: string, text: string) => {
  const line = `@S|${mode}|${state}|${surface}|${text.slice(0, 700)}`;
  said.push(line);
  heard.set(`${mode}|${state}|${surface}`, text);
  console.log(line);
};

/** What every surface says of `w`, the person's own screen last. */
/** A button or link on a person's row. */
interface Offer {
  place: 'Home' | 'Users';
  id: string;
}
const offersIn = (place: Offer['place'], row: TestNode | undefined): Offer[] =>
  row
    ? [
        ...new Set(
          allNodes(row)
            .filter(
              (n) => n.props['data-test'] && (n.props.onClick || n.props.to)
            )
            .map((n) => String(n.props['data-test']))
        ),
      ].map((id) => ({ place, id }))
    : [];

async function look(mode: string, state: string, w: Who): Promise<Offer[]> {
  const u = (await call('GET', '/api/users', KEY)).json?.users?.find(
    (x: Any) => x.signIn === w.id
  );
  say(
    mode,
    state,
    'server',
    JSON.stringify(
      u
        ? {
            password: u.password,
            isSeen: u.isSeen,
            waits: u.waits,
            browsers: u.browsers?.map((b: Any) => b.openApprovals),
            signedOut: u.signedOut?.map((b: Any) => b.openApprovals),
          }
        : null
    )
  );

  const home = await mount('components/FirstSignIns.vue', '/');
  const row = home
    .byTest('first-sign-in')
    .find((r) => r.props['data-id'] === w.id);
  say(
    mode,
    state,
    'Home',
    row ? `${flat(row)} [${testsIn(row).join(' ')}]` : '(not listed)'
  );
  const offers = offersIn('Home', row);
  home.unmount();

  const page = await mount(
    'pages/Credentials.vue',
    `/settings/sign-ins?person=${w.id}`
  );
  const urow = page.byTest('user-row').find((r) => r.props['data-id'] === w.id);
  say(
    mode,
    state,
    'Users',
    urow
      ? `${flat(urow)} [${testsIn(urow)
          .filter((x) => x.startsWith('user-'))
          .join(' ')}]`
      : '(not listed)'
  );
  const krow = page
    .byTest('credentials-row')
    .find((r) => flat(r).includes(w.name));
  say(
    mode,
    state,
    'keys',
    krow ? `${flat(krow)} [${testsIn(krow).join(' ')}]` : '(not listed)'
  );
  offers.push(...offersIn('Users', urow));
  page.unmount();

  // The number page, wherever a button leads there.
  if (offers.some((o) => o.id.endsWith('-tap'))) {
    const n = await mount(
      'pages/ConfirmApprover.vue',
      `/settings/users/${w.id}/confirm`,
      { id: w.id }
    );
    say(
      mode,
      state,
      'number page',
      `${flat(n.root).slice(0, 600)} [${testsIn(n.root).join(' ')}]`
    );
    n.unmount();
  }

  if (w.doc) {
    const a = await mount('pages/ApprovalDetail.vue', `/a/${w.doc.id}`, {
      id: w.doc.id,
    });
    const stops = allNodes(a.root).filter(
      (n) => n.props['data-level'] === 'stop'
    );
    const approve = a.byTest('approve')[0];
    say(
      mode,
      state,
      'approval',
      `${
        stops
          .map((s) => `{${s.props['data-reasons']}} ${flat(s)}`)
          .join(' | ') || '(no stop)'
      } [approve: ${
        approve ? (approve.props.disabled ? 'disabled' : 'offered') : 'none'
      }]`
    );
    a.unmount();
    const read = await call('POST', '/api/agent-tools/get_approval', AGENT, {
      id: w.doc.id,
    });
    const got = read.json?.result ?? {};
    say(
      mode,
      state,
      'agent read',
      `${read.status} ` +
        JSON.stringify({
          effectiveStatus: got.effectiveStatus,
          waitsForOwner: got.waitsForOwner,
          lapsed: got.lapsed?.code,
        })
    );
    const sub = await tool('submit_document', {
      schemaName: 'JournalEntry',
      name: w.doc.name,
    });
    say(
      mode,
      state,
      'agent post',
      `${sub.status} ${sub.json?.code ?? ''} ${String(
        sub.json?.error ?? ''
      ).slice(0, 500)}`
    );
  }

  // The person signs in as they would: their password, else the passphrase.
  const own = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
  const typeIn = (n: TestNode | null, value: string) => {
    for (const f of [n?.props.onInput].flat())
      if (typeof f === 'function') f({ target: { value } });
  };
  typeIn(own.one('signin-user'), w.name);
  typeIn(own.one('signin-password'), w.password ?? w.passphrase);
  await settle();
  await (own.one('signin-with-password')?.props.onSubmit as Any)?.({
    preventDefault: () => undefined,
  });
  await quiet();
  const screen =
    own.one('wait-for-owner') ??
    own.one('wait-ended') ??
    own.one('signin-error');
  say(
    mode,
    state,
    'own screen',
    // U3.1b: the first sign-in's form says more before its fields.
    `${ses().session.token ? '(in) ' : ''}${flat(screen ?? own.root).slice(
      0,
      1500
    )}`
  );
  own.unmount();
  return offers;
}

/**
 * Press one button on a person in that state, as the owner would (a dialog
 * answered Yes, with a reason if one is asked), and say what came of it: the
 * page's words, the person on the page a link opens, the server after, and
 * whether A posts then (339177b3's three rules).
 */
async function press(mode: string, state: string, w: Who, o: Offer) {
  const tag = `press ${o.place} ${o.id}`;
  const file =
    o.place === 'Home'
      ? 'components/FirstSignIns.vue'
      : 'pages/Credentials.vue';
  const pg = await mount(
    file,
    o.place === 'Home' ? '/' : `/settings/sign-ins?person=${w.id}`
  );
  const rowId = o.place === 'Home' ? 'first-sign-in' : 'user-row';
  const row = pg.byTest(rowId).find((r) => r.props['data-id'] === w.id);
  const b = row && allNodes(row).find((n) => n.props['data-test'] === o.id);
  if (!b) {
    say(mode, state, tag, '(not there)');
    pg.unmount();
    return;
  }
  // A link renders as <a href>: where it goes, as the router would.
  const href = String(b.props.href ?? '');
  const tapAt = /^\/settings\/users\/([^/]+)\/confirm/.exec(href);
  const to: Any = !href
    ? null
    : tapAt
    ? { name: 'confirm-approver', params: { id: decodeURIComponent(tapAt[1]) } }
    : {
        name: href.split('?')[0],
        query: Object.fromEntries(
          new URLSearchParams(href.split('?')[1] ?? '')
        ),
      };
  let what = '';
  if (to) {
    pg.unmount();
    if (to.name === 'confirm-approver') {
      const n = await mount(
        'pages/ConfirmApprover.vue',
        `/settings/users/${to.params.id}/confirm`,
        { id: to.params.id }
      );
      what = `number page: ${flat(n.root).slice(0, 400)}`;
      n.unmount();
    } else {
      const q = new URLSearchParams(to.query ?? {}).toString();
      const n = await mount('pages/Credentials.vue', `${to.name}?${q}`);
      const there = n
        .byTest('user-row')
        .some((r) => r.props['data-id'] === w.id);
      const asked = n.one('users-asked');
      what = `${to.name}?${q}: ${
        there ? 'person listed' : 'PERSON NOT LISTED'
      }${asked ? `; asks: ${flat(asked).slice(0, 300)}` : ''}`;
      if (asked) {
        const r = n.one('users-reason');
        for (const f of [r?.props.onInput].flat())
          if (typeof f === 'function') f({ target: { value: 'synthetic' } });
        await (n.one('users-asked-yes')?.props.onClick as Any)?.();
        await quiet();
        what += ` -> ${flat(
          n.one('users-notice') ??
            n.one('users-asked-error') ??
            n.one('users-error')
        ).slice(0, 300)}`;
      }
      n.unmount();
    }
  } else {
    await (b.props.onClick as Any)();
    const answered = () =>
      [
        'users-asked',
        'users-end-asked',
        'users-notice',
        'users-error',
        'first-said',
        'first-error',
      ].some((id) => !!flat(pg.one(id))) ||
      !!flat(pg.one('credentials-revoke-confirm')) ||
      !!flat(pg.one('credentials-reads-dialog')) ||
      allNodes(pg.root).some((n) => (n.props.made as Any)?.passphrase) ||
      !!flat(pg.one('passphrase-once'));
    await until(answered);
    const asked = pg.one('users-asked');
    if (asked) {
      what = `asks: ${flat(asked).slice(0, 300)}`;
      const r = pg.one('users-reason');
      for (const f of [r?.props.onInput].flat())
        if (typeof f === 'function') f({ target: { value: 'synthetic' } });
      await (pg.one('users-asked-yes')?.props.onClick as Any)?.();
      await quiet();
    }
    // End with something approved there asks first (the Lead's V4 rule).
    const endAsk = pg.one('users-end-asked');
    if (endAsk) {
      what = `asks: ${flat(endAsk).slice(0, 300)}`;
      await (pg.one('users-end-yes')?.props.onClick as Any)?.();
      await quiet();
    }
    // The long key (the Lead's V1): the keys' list's own question, answered.
    const keyAsk = pg.one('credentials-revoke-confirm');
    if (keyAsk && flat(keyAsk)) {
      what = `asks: ${flat(keyAsk).slice(0, 400)}`;
      for (const f of [
        pg.one('credentials-revoke-reason')?.props.onInput,
      ].flat())
        if (typeof f === 'function') f({ target: { value: 'synthetic' } });
      for (const f of [
        pg.one('credentials-revoke-reason')?.props['onUpdate:modelValue'],
      ].flat())
        if (typeof f === 'function') f('synthetic');
      await settle();
      await (pg.one('credentials-revoke-send')?.props.onClick as Any)?.();
      await quiet();
      what += ` -> ${flat(pg.one('credentials-revoke-error')).slice(0, 200)}${
        pg.one('credentials-made-once') ? '[a key shown once]' : ''
      }`;
    }
    // The passphrase is in a dialog: what it was given says it was made.
    if (
      allNodes(pg.root).some((n) => (n.props.made as Any)?.passphrase) ||
      pg.byTest('passphrase').length
    )
      what += ' [a passphrase shown once]';
    const made = testsIn(pg.root).filter((x) => /made/.test(x));
    what += ` -> ${flat(
      pg.one('users-notice') ??
        pg.one('credentials-reads-dialog') ??
        pg.one('first-said') ??
        pg.one('users-asked-error') ??
        pg.one('users-error') ??
        pg.one('first-error')
    ).slice(0, 300)}${made.length ? ` [${made.join(' ')}]` : ''}`;
    pg.unmount();
  }
  const u = (await call('GET', '/api/users', KEY)).json?.users?.find(
    (x: Any) => x.signIn === w.id
  );
  const after = u
    ? `password ${u.password}, waits ${JSON.stringify(
        u.waits
      )}, signedOut ${JSON.stringify(
        u.signedOut?.map((x: Any) => x.openApprovals)
      )}`
    : 'not in the users list';
  let posts = '';
  if (w.doc) {
    const sub = await tool('submit_document', {
      schemaName: 'JournalEntry',
      name: w.doc.name,
    });
    posts = `; A: ${sub.status} ${sub.json?.code ?? ''}`;
  }
  say(mode, state, tag, `${what} || ${after}${posts}`);
}

async function company(mode: 'off' | 'on') {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), `pacioli-st414-${mode}-`));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: `Synthetic States ${mode}`, country: 'Vietnam' },
  });
}
async function closeCompany() {
  await running?.close();
  running = null;
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * The pages here use the real lib/useApi: whatever ui/src module this spec
 * loaded is bound to it (lib/leave: testUsersPage414's till sign-out found
 * it), so it is forgotten at the end. Only what this file's tests loaded:
 * every spec file is loaded before the first test, and holds what it took.
 */
let cachedBefore = new Set<string>();
/**
 * Another spec's lib/leave can be bound to that spec's own useApi
 * (testApprovalUi, in the same process): then a sign-out here never reaches
 * the server. So this file loads its own, and gives the other one back.
 */
const leavePath = require.resolve('../src/lib/leave');
let leaveBefore: NodeModule | undefined;
test('414 states: setup', (t) => {
  cachedBefore = new Set(Object.keys(require.cache));
  leaveBefore = require.cache[leavePath];
  delete require.cache[leavePath];
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  t.end();
});

/* ------------------------------------------------------------------ */
/* The table, asserted (STATES.md; 339177b3's three rules)             */
/* ------------------------------------------------------------------ */

type Tape = test.Test;
/** Home lists only who signed in with a password of their own and waits. */
const ON_HOME: Record<string, string[]> = {
  off: [
    'C viewer 3 signed in',
    'C viewer 8 forgot, signed in again',
    'C cashier 3 signed in',
    'C cashier 8 forgot, signed in again',
    '3 waits for the tap',
    '4 tap late',
    '8 forgot, signed in again, waits, A open',
    '8L forgot, signed in again, nobody answered, A open',
    'K2 long key, then a password, waits; A by the key open',
  ],
  on: [
    'C viewer 3 signed in',
    'C viewer 8 forgot, signed in again',
    'C cashier 3 signed in',
    'C cashier 8 forgot, signed in again',
  ],
};
/** Not on Users: removed, and a long key alone (the keys' list has them). */
const NOT_ON_USERS = ['10 removed, A open', 'K1 long key only, approved A'];
/** By state, words a place must say (English), and must not. */
const MUST: [string, 'off' | 'on' | 'both', string, RegExp, boolean][] = [
  // U3.1b (339177b3's S4): said before the person chooses a password.
  ['1 made', 'on', 'own screen', /after you choose one you will wait/, true],
  ['1 made', 'off', 'own screen', /after you choose one you will wait/, false],
  // The first sign-in's form itself, in both modes: no fault of the server
  // (U3.1b read the passkey mode outside the write queue there).
  ['1 made', 'on', 'own screen', /EXECUTION_ERROR|write queue/, false],
  ['1 made', 'off', 'own screen', /EXECUTION_ERROR|write queue/, false],
  ['1 made', 'off', 'own screen', /The passphrase fits/, true],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'approval',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'approval',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'agent post',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'agent post',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '7L forgot, new passphrase unused, late, A open',
    'off',
    'approval',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '7L forgot, new passphrase unused, late, A open',
    'off',
    'approval',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '7L forgot, new passphrase unused, late, A open',
    'off',
    'agent post',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '7L forgot, new passphrase unused, late, A open',
    'off',
    'agent post',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '8b forgot again before the Yes, A open',
    'off',
    'approval',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '8b forgot again before the Yes, A open',
    'off',
    'approval',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '8b forgot again before the Yes, A open',
    'off',
    'agent post',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '8b forgot again before the Yes, A open',
    'off',
    'agent post',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '8n it wasn\u2019t them (Home): new passphrase, A open',
    'off',
    'approval',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '8n it wasn\u2019t them (Home): new passphrase, A open',
    'off',
    'approval',
    /who signed in with a new password/,
    false,
  ],
  // U3.1b (339177b3's S4): nobody has signed in with the new passphrase.
  [
    '8n it wasn\u2019t them (Home): new passphrase, A open',
    'off',
    'agent post',
    /new passphrase from the owner that nobody has signed in with yet/,
    true,
  ],
  [
    '8n it wasn\u2019t them (Home): new passphrase, A open',
    'off',
    'agent post',
    /who signed in with a new password/,
    false,
  ],
  [
    '8 forgot, signed in again, waits, A open',
    'off',
    'approval',
    /who signed in with a new password that the owner hasn.t confirmed yet/,
    true,
  ],
  [
    '8 forgot, signed in again, waits, A open',
    'off',
    'agent post',
    /who signed in with a new password that the owner hasn.t confirmed yet/,
    true,
  ],

  [
    'K4 long key, then a password, said No; A by the key open',
    'both',
    'Users',
    /has no password now\..*Their long key goes on\./,
    true,
  ],
  [
    'K4 long key, then a password, said No; A by the key open',
    'both',
    'agent post',
    /^200/,
    true,
  ],
  [
    'C viewer 3 signed in',
    'both',
    'Home',
    /a viewer, signed in for the first time 20\d\d/,
    true,
  ],
  [
    'C viewer 8 forgot, signed in again',
    'both',
    'Home',
    /a viewer, signed in again with a new password 20\d\d/,
    true,
  ],
  [
    'C cashier 3 signed in',
    'both',
    'Home',
    /a cashier, signed in for the first time 20\d\d/,
    true,
  ],
  [
    'C cashier 8 forgot, signed in again',
    'both',
    'Home',
    /a cashier, signed in again with a new password 20\d\d/,
    true,
  ],

  // V3: the rule's words claim no more than is so, in every row.
  [
    '1 made',
    'off',
    'rule',
    /^4\d\d NOBODY_CAN_APPROVE .*can't sign in to approve yet: Settings, Users says why\./,
    true,
  ],
  [
    '1 made',
    'off',
    'rule',
    /on Home|signed in with a password and waits/,
    false,
  ],
  // V3: the rule's words claim no more than is so, in every row.
  [
    '3 waits for the tap',
    'off',
    'rule',
    /^4\d\d NOBODY_CAN_APPROVE .*can't sign in to approve yet: Settings, Users says why\./,
    true,
  ],
  [
    '3 waits for the tap',
    'off',
    'rule',
    /on Home|signed in with a password and waits/,
    false,
  ],
  // V3: the rule's words claim no more than is so, in every row.
  [
    '4 tap late',
    'off',
    'rule',
    /^4\d\d NOBODY_CAN_APPROVE .*can't sign in to approve yet: Settings, Users says why\./,
    true,
  ],
  [
    '4 tap late',
    'off',
    'rule',
    /on Home|signed in with a password and waits/,
    false,
  ],
  // V3: the rule's words claim no more than is so, in every row.
  [
    '6a said No at the first sign-in',
    'off',
    'rule',
    /^4\d\d NOBODY_CAN_APPROVE .*can't sign in to approve yet: Settings, Users says why\./,
    true,
  ],
  [
    '6a said No at the first sign-in',
    'off',
    'rule',
    /on Home|signed in with a password and waits/,
    false,
  ],
  // V3: the rule's words claim no more than is so, in every row.
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'rule',
    /^4\d\d NOBODY_CAN_APPROVE .*can't sign in to approve yet: Settings, Users says why\./,
    true,
  ],
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'rule',
    /on Home|signed in with a password and waits/,
    false,
  ],

  // N1: after a forgotten password, not "the first sign-in".
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'Users',
    /A new passphrase, not used yet/,
    true,
  ],
  [
    '7 forgot, new passphrase unused, A open',
    'off',
    'Users',
    /Waits for the first sign-in/,
    false,
  ],
  // N1: after a forgotten password, not "the first sign-in".
  [
    '8b forgot again before the Yes, A open',
    'off',
    'Users',
    /A new passphrase, not used yet/,
    true,
  ],
  [
    '8b forgot again before the Yes, A open',
    'off',
    'Users',
    /Waits for the first sign-in/,
    false,
  ],
  // N1: after a forgotten password, not "the first sign-in".
  [
    '8n it wasn’t them (Home): new passphrase, A open',
    'off',
    'Users',
    /A new passphrase, not used yet/,
    true,
  ],
  [
    '8n it wasn’t them (Home): new passphrase, A open',
    'off',
    'Users',
    /Waits for the first sign-in/,
    false,
  ],

  ['1 made', 'off', 'Users', /Waits for the first sign-in, until/, true],
  ['1 made', 'both', 'Users', /check their number|signed in/i, false],
  [
    '2 passphrase unused, late',
    'off',
    'Users',
    /passphrase wasn’t used in its 24 hours/,
    true,
  ],
  [
    '7L forgot, new passphrase unused, late, A open',
    'off',
    'Users',
    /passphrase wasn’t used in its 24 hours/,
    true,
  ],
  [
    '6a said No at the first sign-in',
    'off',
    'Users',
    /You said the last sign-in wasn’t/,
    true,
  ],
  [
    '6b said No after a forgotten password, A open',
    'both',
    'Users',
    /You said the last sign-in wasn’t/,
    true,
  ],
  [
    '6b said No after a forgotten password, A open',
    'off',
    'approval',
    /has no password now/,
    true,
  ],
  [
    '6b said No after a forgotten password, A open',
    'on',
    'approval',
    /passkeys are on/,
    true,
  ],
  [
    '8 forgot, signed in again, waits, A open',
    'off',
    'Home',
    /signed in again with a new password 20\d\d/,
    true,
  ],
  [
    '8L forgot, signed in again, nobody answered, A open',
    'off',
    'Users',
    /new sign-in within 24 hours/,
    true,
  ],
  ['4 tap late', 'on', 'Users', /new passphrase/i, false],
  ['4 tap late', 'on', 'Users', /Give a long key instead/, true],
  ['4 tap late', 'off', 'own screen', /or for a long key of your own/, true],
  [
    'K2 long key, then a password, waits; A by the key open',
    'on',
    'Users',
    /Their long key goes on/,
    true,
  ],
];

function checkRows(t: Tape, mode: 'off' | 'on') {
  for (const [state] of STATES) {
    const at = (place: string) => heard.get(`${mode}|${state}|${place}`) ?? '';
    // Rule 1, it happened: no empty name or time, no placeholder.
    for (const place of [
      'Home',
      'Users',
      'approval',
      'number page',
      'own screen',
    ])
      t.notOk(
        /\s,|\{\w+\}|undefined|NaN|Invalid Date/.test(
          // The stop's own name, which this spec prints in braces, aside.
          at(place)
            .replace(/^\{[\w,]+\} /, '')
            .replace(/ \| \{[\w,]+\} /g, ' ')
        ),
        `${mode} ${state}: ${place} has no empty time or name`
      );
    t.equal(
      at('Home') !== '(not listed)',
      ON_HOME[mode].includes(state),
      `${mode} ${state}: Home lists them only when they signed in and wait`
    );
    t.equal(
      at('Users') !== '(not listed)',
      !NOT_ON_USERS.includes(state),
      `${mode} ${state}: on Users`
    );
    // N3: with passkeys on, no approver is offered a password.
    if (mode === 'on' && !state.startsWith('C '))
      t.notOk(
        /user-passphrase/.test(at('Users')),
        `${mode} ${state}: no New passphrase or Forgot (refused with passkeys on)`
      );
    // Rule 3, nothing open is stuck: a way on that isn't Revoke, named the
    // same on the approval and to the agent.
    const post = at('agent post');
    if (/^409 APPROVAL_WAITS_FOR_OWNER/.test(post)) {
      t.ok(
        /user-take-back|user-browser-end/.test(at('Users')),
        `${mode} ${state}: Users offers a way on (take back or end)`
      );
      t.ok(
        /Settings, Users/.test(post),
        `${mode} ${state}: the agent names Users`
      );
      t.ok(
        /Users/.test(at('approval')),
        `${mode} ${state}: the approval names Users`
      );
      t.notOk(
        /on Home/.test(post + at('approval')),
        `${mode} ${state}: never "on Home"`
      );
    }
  }
  for (const [state, m, place, re, yes] of MUST)
    if (m === 'both' || m === mode)
      t.equal(
        re.test(heard.get(`${mode}|${state}|${place}`) ?? ''),
        yes,
        `${mode} ${state}: ${place} ${yes ? 'says' : 'never says'} ${re.source}`
      );
}

/** Rows where a rule names only this approver (339177b3's V3). */
const V3_ROWS = new Set([
  '1 made',
  '3 waits for the tap',
  '4 tap late',
  '6a said No at the first sign-in',
  '7 forgot, new passphrase unused, A open',
]);
/** A new version of the rules, from the one in force (null the first time). */
async function rulesOf(rules: object[]) {
  const page = (await call('GET', '/api/approvals/rules', KEY)).json?.rules;
  const f = page?.inForce as { version: number; hash: string } | null;
  return call('POST', '/api/approvals/rules', KEY, {
    ...act,
    from: f ? { version: f.version, hash: f.hash } : null,
    rules,
  });
}
async function askUnder(w: Who) {
  const set = await rulesOf([
    {
      ...{ approvers: [w.id], above: null, together: 0 },
      kinds: [{ schemaName: 'JournalEntry', action: 'submit' }],
    },
  ]);
  if (set.status !== 200)
    return `rules ${set.status} ${set.text.slice(0, 200)}`;
  const amount = String(100 + ++seq);
  const made = await tool('create_draft_journal_entry', {
    date: '2026-06-15',
    userRemark: `synthetic ${seq}`,
    lines: [
      { account: '6422', debit: amount },
      { account: '4111', credit: amount },
    ],
  });
  const r = await tool('request_approval', {
    schemaName: 'JournalEntry',
    name: made.json?.result?.name as string,
  });
  const e = r.json?.error as Any;
  const reason = r.json?.details?.reason ?? e?.details?.reason ?? '';
  const words = typeof e === 'string' ? e : String(e?.message ?? r.text);
  return `${r.status} ${reason} ${words.slice(0, 400)}`;
}

/** The Lead's V4 rule and V1, on the presses: asked first, with the documents. */
const PRESSED: [string, 'off' | 'on' | 'both', string, RegExp][] = [
  [
    '5 confirmed, approved A',
    'both',
    'press Users user-browser-end',
    /^asks: End this browser.*lapses before it posts: APR-\d+/,
  ],
  [
    '5 confirmed, approved A',
    'both',
    'press Users user-remove',
    /lapses before it posts: APR-\d+/,
  ],
  [
    '5 confirmed, approved A',
    'both',
    'press Users user-long-key',
    /^asks: Give .* a long key instead.*lapses before it posts: APR-\d+/,
  ],
  [
    '5 confirmed, approved A',
    'off',
    'press Users user-long-key',
    /\[a key shown once\]/,
  ],
  [
    '5 confirmed, approved A',
    'on',
    'press Users user-long-key',
    /waits for your passkey/,
  ],
  [
    'K2 long key, then a password, waits; A by the key open',
    'both',
    'press Users user-end-old-key',
    /with the old key lapses before it posts: APR-\d+/,
  ],
  [
    '6b said No after a forgotten password, A open',
    'off',
    'press Users user-passphrase',
    /\[a passphrase shown once\]/,
  ],
  [
    '3 waits for the tap',
    'off',
    'press Users user-browser-end',
    /^ -> .* is signed out there/,
  ],
];

/** Rule 2: every button gets somewhere, and the server doesn't refuse it. */
function checkPresses(t: Tape, mode: 'off' | 'on') {
  for (const [key, text] of heard) {
    const [m, state, place] = key.split('|');
    if (m !== mode || !place.startsWith('press ')) continue;
    t.notOk(
      /\(not there\)|PERSON NOT LISTED|CONFLICT|hasn’t signed in|hasn't signed in/.test(
        text
      ) || /^ -> \s*\|\|/.test(text),
      `${mode} ${state}: ${place} gets somewhere (${text.slice(0, 120)})`
    );
  }
  for (const [state, m, place, re] of PRESSED)
    if (m === 'both' || m === mode)
      t.ok(
        re.test(heard.get(`${mode}|${state}|${place}`) ?? ''),
        `${mode} ${state}: ${place}: ${re.source}`
      );
}

const offered = new Map<string, Offer[]>();
const turnOn = async () => {
  const fyo = companyFyo()!;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  await new Person(fyo).first();
};
const at = <T>(state: string, work: () => Promise<T>) => {
  const ms = LATE.get(state);
  return ms ? later(ms, work) : work();
};

for (const mode of ['off', 'on'] as const) {
  test(`414 states: every state, passkeys ${mode}`, async (t) => {
    await company(mode);
    try {
      const people: [string, Who][] = [];
      for (const [i, [state, bring]] of STATES.entries())
        people.push([state, await bring(nameOf(i))]);
      if (mode === 'on') {
        await turnOn();
        const refused = await call('POST', '/api/users', KEY, {
          ...act,
          kind: 'approver',
          fullName: 'Oanh Sample',
        });
        say(
          mode,
          '0 made with passkeys on',
          'server',
          `${refused.status} ${refused.json?.details?.reason ?? ''}`
        );
      }
      for (const [state, w] of people)
        offered.set(
          `${mode}|${state}`,
          await at(state, () => look(mode, state, w))
        );
      // For Product/UX's pictures: the server's own answer, every state.
      // Late ones as the server says them 25 hours on; a legend by name.
      const all = (await call('GET', '/api/users', KEY)).json as Any;
      const ms = [...LATE.values()][0];
      const late = (await later(ms, () => call('GET', '/api/users', KEY)))
        .json as Any;
      const lateIds = new Set(
        people.filter(([s]) => LATE.has(s)).map(([, w]) => w.id)
      );
      all.users = all.users.map((u: Any) =>
        lateIds.has(u.signIn)
          ? late.users.find((x: Any) => x.signIn === u.signIn) ?? u
          : u
      );
      console.log(`@USERS|${mode}|${JSON.stringify(all)}`);
      for (const [state, w] of people)
        console.log(`@LEGEND|${mode}|${w.name}|${state}`);
      // 339177b3's V3, after the looks so no other row's approval changes:
      // a rule that names only this approver, then the agent asks.
      if (mode === 'off') {
        for (const [state, w] of people.filter(([s]) => V3_ROWS.has(s)))
          say(mode, state, 'rule', await at(state, () => askUnder(w)));
        const back = await rulesOf([]);
        t.equal(
          back.status,
          200,
          `rules back to none: ${back.text.slice(0, 120)}`
        );
      }
      checkRows(t, mode);
    } finally {
      await closeCompany();
    }
  });

  test(`414 states: every button pressed, passkeys ${mode}`, async (t) => {
    await company(mode);
    try {
      const work: [string, Offer, Who][] = [];
      let i = 0;
      for (const [state, bring] of STATES)
        for (const o of offered.get(`${mode}|${state}`) ?? [])
          work.push([state, o, await bring(nameOf(i++))]);
      if (mode === 'on') await turnOn();
      for (const [state, o, w] of work)
        await at(state, () => press(mode, state, w, o));
      t.ok(work.length > 20, `${mode}: pressed ${work.length}`);
      checkPresses(t, mode);
    } finally {
      await closeCompany();
    }
  });
}

/* ------------------------------------------------------------------ */
/* U3.2a: the person's own screen at the phone address (passkeys off)  */
/* ------------------------------------------------------------------ */

/**
 * The phone's web server in front of the listener, as the README's nginx:
 * its client certificate, the address's Host and Origin, and
 * X-Forwarded-Proto as `says()` gives it (null: the line is missing).
 */
async function phoneFront(
  listener: { port: number; certificate: string },
  pair: { key: string; cert: string },
  at: { origin: string; host: string },
  says: () => string | null
) {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const proto = says();
      const out = https.request(
        {
          ...{ host: '127.0.0.1', port: listener.port, agent: false },
          ...{ method: req.method, path: req.url },
          ...{ ca: listener.certificate, servername: TLS_NAME },
          ...{ key: pair.key, cert: pair.cert },
          headers: {
            // As a web server does: the browser's own headers go on (its
            // Authorization and Cookie too), but these, which it sets.
            ...Object.fromEntries(
              Object.entries(req.headers).filter(
                ([k]) =>
                  ![
                    'host',
                    'origin',
                    'x-forwarded-proto',
                    'connection',
                    'content-length',
                  ].includes(k)
              )
            ),
            'content-length': String(Buffer.concat(chunks).length),
            host: at.host,
            origin: at.origin,
            ...(proto ? { 'x-forwarded-proto': proto } : {}),
          },
        },
        (r) => {
          res.writeHead(r.statusCode!, r.headers);
          r.pipe(res);
        }
      );
      out.on('error', (e) => {
        res.writeHead(502);
        res.end(String(e));
      });
      out.end(Buffer.concat(chunks));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((ok) => {
        // Node 18.2 and later; typed so for the main type check too.
        (
          server as unknown as { closeAllConnections?: () => void }
        ).closeAllConnections?.();
        server.close(() => ok());
      }),
  };
}

test('414 states: the own screen at the phone address (U3.2a), passkeys off', async (t) => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-st414-phone-'));
  const pair = readTlsPair(newTlsPair())!;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic States phone', country: 'Vietnam' },
    approvalListener: {
      host: '127.0.0.1',
      port: 0,
      webServers: () => new Set([pair.fingerprint]),
    },
  });
  const listener = running.approvals as Any;
  let proto: string | null = 'https';
  const fronts: { close: () => Promise<void> }[] = [];
  const locationBefore = g.window.location;
  // The phone's page is served over https, as the real one is.
  g.window.location = { ...locationBefore, protocol: 'https:' };
  try {
    const address = async (origin: string) => {
      const set = await call('POST', '/api/approvals/settings', KEY, {
        ...act,
        approvalAddress: { origin, certificate: pair.fingerprint },
      });
      t.equal(set.status, 200, `the address ${origin}`);
    };
    await address('https://books.example');
    const front = await phoneFront(
      listener,
      pair,
      { origin: 'https://books.example', host: 'books.example' },
      () => proto
    );
    fronts.push(front);
    // Lan, an approver the owner confirmed; Vy, a viewer.
    const made = async (fullName: string, kind: string) => {
      const m = await call('POST', '/api/users', KEY, {
        ...act,
        kind,
        fullName,
      });
      const own = await call('POST', '/api/sign-in', '', {
        name: fullName,
        password: m.json.passphrase,
        newPassword: PASSWORD,
      });
      t.equal(own.status, 200, `${fullName} chose a password`);
      return { signIn: m.json.signIn as string, token: own.json.token };
    };
    const confirmed = async (fullName: string) => {
      const one = await made(fullName, 'approver');
      const number = (await call('GET', '/api/my-sign-in/waiting', one.token))
        .json?.number;
      const yes = await call('POST', `/api/users/${one.signIn}/tap-yes`, KEY, {
        ...act,
        number,
      });
      t.equal(yes.status, 200, `${fullName} confirmed`);
    };
    await confirmed('Lan Phone Sample');
    // For P8: nobody tries this name, so nothing keeps it waiting (P3 makes
    // Lan's wait, and a new browser is in only once that is over).
    await confirmed('Oanh Phone Sample');
    await made('Vy Phone Sample', 'viewer');

    const typeIn = (n: TestNode | null, value: string) => {
      for (const f of [n?.props.onInput].flat())
        if (typeof f === 'function') f({ target: { value } });
    };
    const ownScreen = async (state: string, name: string, password: string) => {
      viaFront = front.url;
      const own = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
      typeIn(own.one('signin-user'), name);
      typeIn(own.one('signin-password'), password);
      await settle();
      await (own.one('signin-with-password')?.props.onSubmit as Any)?.({
        preventDefault: () => undefined,
      });
      // The answer, and for one who is in, the page's way in after it: a
      // slower machine takes longer than a few turns (the farm: 214 ms to
      // check the password). Until one of the rows' outcomes shows.
      await until(
        () =>
          Boolean(ses().session.token) ||
          /don’t fit|Too many wrong tries|needs one more line|didn’t come in over https/.test(
            flat(own.root)
          ),
        10_000
      );
      await quiet();
      const text = `${ses().session.token ? '(in) ' : ''}${flat(own.root)}`;
      say('phone', state, 'own screen', text.slice(0, 1500));
      own.unmount();
      ses().signOut();
      viaFront = null;
      return text;
    };
    const { translate } =
      require('../src/lib/i18n') as typeof import('../src/lib/i18n');
    const words = (k: string) => translate('en', k);
    const fits = (text: string, k: string) =>
      text.includes(words(k).slice(0, 60));

    // P1: in with their password, as at the computer.
    const p1 = await ownScreen(
      'P1 approver, right password',
      'Lan Phone Sample',
      PASSWORD
    );
    t.ok(p1.startsWith('(in) '), `P1: in (${p1.slice(0, 160)})`);
    t.notOk(
      /\{\w+\}|undefined|EXECUTION_ERROR/.test(p1),
      'P1: no gap, no fault'
    );
    // P2: a viewer's right password: as a wrong one.
    const p2 = await ownScreen(
      'P2 viewer, right password',
      'Vy Phone Sample',
      PASSWORD
    );
    t.notOk(p2.startsWith('(in) '), 'P2: not in');
    t.ok(
      fits(p2, 'signin.password.refused'),
      `P2: "don't fit" (${p2.slice(0, 200)})`
    );
    // P3: strangers tried Lan's name; this browser has no mark: it waits.
    // They try until the server says 8 s or more, waiting out each shorter
    // wait, so that the page asks within the wait on any machine (339177b3).
    let strangersWait = 0;
    for (let i = 0; i < 20 && strangersWait < 8; i++) {
      const r = await realFetch(`${front.url}/api/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Lan Phone Sample',
          password: `wrong ${i}`,
        }),
      });
      const seconds = Number(((await r.json()) as Any)?.details?.waitSeconds);
      if (seconds > 0) {
        strangersWait = seconds;
        if (seconds < 8)
          await new Promise((done) => setTimeout(done, seconds * 1000 + 100));
      }
    }
    t.ok(strangersWait >= 8, `P3: strangers made it wait ${strangersWait} s`);
    const p3 = await ownScreen(
      'P3 approver, strangers tried first',
      'Lan Phone Sample',
      PASSWORD
    );
    t.notOk(p3.startsWith('(in) '), 'P3: not in');
    t.ok(/Too many wrong tries/.test(p3), `P3: waits (${p3.slice(0, 200)})`);
    t.ok(
      fits(p3, 'signin.password.waitPhone'),
      'P3: and says to open it in the browser they usually use'
    );
    // P4 and P5: the web server's line missing, or saying http.
    proto = null;
    const p4 = await ownScreen(
      'P4 web server without X-Forwarded-Proto',
      'Minh Phone Sample',
      PASSWORD
    );
    t.ok(
      fits(p4, 'signin.password.needsLine'),
      `P4: says the line is missing (${p4.slice(0, 200)})`
    );
    proto = 'http';
    const p5 = await ownScreen(
      'P5 web server says http',
      'Minh Phone Sample',
      PASSWORD
    );
    t.ok(
      fits(p5, 'signin.password.notHttps'),
      `P5: says it wasn't https (${p5.slice(0, 200)})`
    );
    proto = 'https';
    for (const p of [p2, p3, p4, p5])
      t.notOk(/\{\w+\}|undefined|EXECUTION_ERROR/.test(p), 'no gap, no fault');

    // P7 and P8 (core-dev's S3): signing out at the phone address, waiting
    // and in; what the page shows after, and the server.
    const viaPhone = (p: string, token: string, method = 'GET') =>
      realFetch(`${front.url}${p}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
        },
        body: method === 'POST' ? '{}' : undefined,
      });
    const refusedSoon = async (p: string, token: string) => {
      for (let i = 0; i < 30; i++) {
        if ((await viaPhone(p, token)).status === 401) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    };
    await made('Nam Phone Sample', 'approver');
    viaFront = front.url;
    const p7 = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
    typeIn(p7.one('signin-user'), 'Nam Phone Sample');
    typeIn(p7.one('signin-password'), PASSWORD);
    await settle();
    await (p7.one('signin-with-password')?.props.onSubmit as Any)?.({
      preventDefault: () => undefined,
    });
    await until(() => Boolean(p7.one('wait-for-owner')), 10_000);
    const waitingSaid = flat(p7.one('wait-for-owner'));
    t.ok(
      waitingSaid,
      `P7: it waits for the owner (${waitingSaid.slice(0, 160)})`
    );
    const p7Token = String(
      (
        await (
          await realFetch(`${front.url}/api/sign-in`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name: 'Nam Phone Sample',
              password: PASSWORD,
            }),
          })
        ).json()
      ).token
    );
    t.equal(
      (await viaPhone('/api/my-sign-in/waiting', p7Token)).status,
      200,
      'P7: a second browser of Nam waits too'
    );
    (p7.one('wait-sign-out')?.props.onClick as (() => void) | undefined)?.();
    await until(() => Boolean(p7.one('signin-with-password')), 10_000);
    const after7 = flat(p7.root);
    say(
      'phone',
      'P7 waiting, signs out there',
      'own screen',
      after7.slice(0, 1500)
    );
    t.ok(p7.one('signin-with-password'), 'P7: back to the form');
    t.notOk(
      /\{\w+\}|undefined|EXECUTION_ERROR|doesn.t exist|not_found/i.test(after7),
      'P7: no gap, no fault'
    );
    p7.unmount();
    viaFront = null;
    // That browser's own key, as the server holds it, counts for nothing.
    t.equal(
      (await viaPhone('/api/my-sign-in/waiting/sign-out', p7Token, 'POST'))
        .status,
      200,
      'P7: the second browser signs itself out there too'
    );
    t.ok(
      await refusedSoon('/api/my-sign-in/waiting', p7Token),
      'P7: and counts for nothing after'
    );
    // P8: Oanh, confirmed, in at the phone; the page's own sign-out.
    viaFront = front.url;
    const p8 = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
    // Product/UX's S2: the way to the key stands right under Sign in,
    // before the help; the password form stays first.
    const form8 = flat(p8.one('signin-with-password'));
    const at8 = (k: string) => form8.indexOf(words(k));
    t.ok(
      at8('signin.submit') >= 0 &&
        at8('signin.submit') < at8('signin.password.useKey') &&
        at8('signin.password.useKey') < at8('signin.password.session'),
      `P8: Sign in, then Use a key, then the help (${form8.slice(0, 400)})`
    );
    t.equal(
      p8.one('signin-use-key')?.props['data-variant'],
      'secondary',
      'P8: Use a key is a button, not a link'
    );
    typeIn(p8.one('signin-user'), 'Oanh Phone Sample');
    typeIn(p8.one('signin-password'), PASSWORD);
    await settle();
    await (p8.one('signin-with-password')?.props.onSubmit as Any)?.({
      preventDefault: () => undefined,
    });
    await until(() => Boolean(ses().session.token), 10_000);
    const oanhToken = ses().session.token ?? '';
    t.ok(
      oanhToken,
      `P8: in${oanhToken ? '' : ` (${flat(p8.root).slice(0, 300)})`}`
    );
    t.equal(
      (await viaPhone('/api/approvals', oanhToken)).status,
      200,
      'P8: reads the approvals'
    );
    p8.unmount();
    const { leave } =
      require('../src/lib/leave') as typeof import('../src/lib/leave');
    leave();
    t.notOk(ses().session.token, 'P8: the page dropped its key');
    t.ok(
      await refusedSoon('/api/approvals', oanhToken),
      'P8: the server ended that browser'
    );
    const again8 = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
    await quiet();
    const after8 = flat(again8.root);
    say('phone', 'P8 in, signs out there', 'own screen', after8.slice(0, 1500));
    t.ok(again8.one('signin-with-password'), 'P8: the sign-in form again');
    again8.unmount();
    viaFront = null;

    // P9 and P10 (339177b3's S4): the first sign-in at the phone: the
    // passphrase, their own password, the wait; the owner's Yes, or No.
    const firstAtPhone = async (fullName: string) => {
      const m = await call('POST', '/api/users', KEY, {
        ...act,
        kind: 'approver',
        fullName,
      });
      viaFront = front.url;
      const pg = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
      typeIn(pg.one('signin-user'), fullName);
      typeIn(pg.one('signin-password'), String(m.json.passphrase));
      await settle();
      await (pg.one('signin-with-password')?.props.onSubmit as Any)?.({
        preventDefault: () => undefined,
      });
      await until(() => Boolean(pg.one('signin-first')), 10_000);
      const chose = flat(pg.one('signin-first'));
      typeIn(pg.one('signin-own'), PASSWORD);
      await settle();
      await (pg.one('signin-first')?.props.onSubmit as Any)?.({
        preventDefault: () => undefined,
      });
      await until(() => Boolean(pg.one('wait-for-owner')), 10_000);
      const tap = await call('GET', `/api/users/${m.json.signIn}/tap`, KEY);
      return {
        pg,
        signIn: String(m.json.signIn),
        chose,
        waiting: flat(pg.one('wait-for-owner')),
        number: tap.json?.number,
      };
    };
    const p9 = await firstAtPhone('Ha Phone Sample');
    say(
      'phone',
      'P9 first sign-in: own password',
      'own screen',
      p9.chose.slice(0, 1500)
    );
    say(
      'phone',
      'P9 first sign-in: waits',
      'own screen',
      p9.waiting.slice(0, 1500)
    );
    t.ok(
      p9.chose.includes('Ha Phone Sample'),
      'P9: the passphrase fits; their own password next'
    );
    t.ok(
      p9.number && p9.waiting.includes(String(p9.number)),
      `P9: it waits, with the number (${p9.number})`
    );
    const yes9 = await call('POST', `/api/users/${p9.signIn}/tap-yes`, KEY, {
      ...act,
      number: p9.number,
    });
    t.equal(yes9.status, 200, 'P9: the owner said Yes');
    await until(() => Boolean(ses().session.token), 15_000);
    t.ok(ses().session.token, 'P9: and the page goes in by itself');
    p9.pg.unmount();
    ses().signOut();
    const p10 = await firstAtPhone('Ba Phone Sample');
    t.ok(p10.number, 'P10: it waits, with the number');
    const no10 = await call('POST', `/api/users/${p10.signIn}/tap-no`, KEY, {
      ...act,
      number: p10.number,
    });
    t.equal(no10.status, 200, 'P10: the owner said No');
    await until(() => Boolean(p10.pg.one('wait-ended')), 15_000);
    const ended10 = flat(p10.pg.one('wait-for-owner'));
    say(
      'phone',
      'P10 first sign-in: the owner said No',
      'own screen',
      ended10.slice(0, 1500)
    );
    t.ok(
      p10.pg.one('wait-ended'),
      `P10: the page says it ended (${ended10.slice(0, 160)})`
    );
    t.notOk(ses().session.token, 'P10: not in');
    (p10.pg.one('wait-back')?.props.onClick as (() => void) | undefined)?.();
    await until(() => Boolean(p10.pg.one('signin-with-password')), 10_000);
    t.ok(p10.pg.one('signin-with-password'), 'P10: back to the form');
    p10.pg.unmount();
    viaFront = null;

    // P6: the trial address: said before anything is typed; its button.
    await address('http://localhost');
    const trial = await phoneFront(
      listener,
      pair,
      { origin: 'http://localhost', host: 'localhost' },
      () => 'https'
    );
    fronts.push(trial);
    g.window.location = { protocol: 'http:', hostname: 'localhost', hash: '' };
    viaFront = trial.url;
    const own = await mount('pages/SignIn.vue', '/signin', {}, 'nobody');
    await until(() => Boolean(own.one('signin-trial-address')), 10_000);
    await quiet();
    const said6 = flat(own.one('signin-trial-address'));
    say('phone', 'P6 the trial address', 'own screen', said6 || flat(own.root));
    t.ok(
      fits(said6, 'signin.password.needsHttps'),
      `P6: said before typing (${said6.slice(0, 200)})`
    );
    t.equal(own.one('signin-user'), null, 'P6: no password field');
    (own.one('signin-use-key')?.props.onClick as (() => void) | undefined)?.();
    await quiet();
    t.ok(own.one('signin'), 'P6: its button opens the key’s sign-in');
    own.unmount();
  } finally {
    viaFront = null;
    g.window.location = locationBefore;
    ses().signOut();
    for (const f of fronts) await f.close();
    await closeCompany();
  }
});

test('414 states: done', (t) => {
  for (const k of Object.keys(require.cache))
    if (!cachedBefore.has(k) && k.startsWith(src)) delete require.cache[k];
  if (leaveBefore) require.cache[leavePath] = leaveBefore;
  else delete require.cache[leavePath];
  ses().signOut();
  forgetCompiled();
  forgetPageMocks();
  if (windowBefore) Object.defineProperty(g, 'window', windowBefore);
  else delete g.window;
  globalThis.fetch = realFetch;
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
