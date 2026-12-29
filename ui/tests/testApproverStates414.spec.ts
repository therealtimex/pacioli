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
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyFyo } from '../../server/companies';
import {
  allNodes,
  forgetCompiled,
  forgetPageMocks,
  mountPage,
  settle,
  textOf,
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
globalThis.fetch = ((u: Any, init?: Any) =>
  realFetch(
    typeof u === 'string' && !/^https?:/.test(u)
      ? `${running!.url}/${u.replace(/^\//, '')}`
      : u,
    init
  )) as typeof fetch;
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

/** Real HTTP takes more than a few turns: until it shows, at most 3 s. */
async function until(cond: () => boolean, ms = 3000) {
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
  await settle(10);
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
  await settle(10);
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
        await settle(10);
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
      await settle(10);
    }
    // End with something approved there asks first (the Lead's V4 rule).
    const endAsk = pg.one('users-end-asked');
    if (endAsk) {
      what = `asks: ${flat(endAsk).slice(0, 300)}`;
      await (pg.one('users-end-yes')?.props.onClick as Any)?.();
      await settle(10);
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
      await settle(10);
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
test('414 states: setup', (t) => {
  cachedBefore = new Set(Object.keys(require.cache));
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

test('414 states: done', (t) => {
  for (const k of Object.keys(require.cache))
    if (!cachedBefore.has(k) && k.startsWith(src)) delete require.cache[k];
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
