/**
 * Task a5l (G3 area 5 leftovers, issue 165): Settings, Companies, Sign-ins
 * and Connect your agent on the Settings template; Sign in and Set up the
 * company as centred forms (docs/design.md, Page templates). With them,
 * Settings' `?focus=org-type` (hh5 FU 2, issue 139) and the Landlord
 * page's way out that uses it.
 *
 * - Each page's title is PageHeader's one h1; its read is StateBlock's
 *   (loading, then a failure in words without the code, and Try again
 *   reads again). Sign in has no read: its h1 stands above the form.
 * - Sign-ins: the owner's name is a Settings change row (a name it can't
 *   take is said at its field, nothing sent); whom the agent drafts for an
 *   open row to Settings; no sign-ins: StateBlock's empty.
 * - Connect your agent: the agent's refused call is the page's one stop,
 *   directly under the header (Product/UX a5l Q3).
 * - Companies: not the owner is a note; "Every agent needs its key now" an
 *   attention with its two buttons.
 * - Set up and New company: the fiscal year's days are DateFields, as
 *   YYYY-MM-DD in every language (Product/UX a5l S3-1).
 *
 * Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { translate } from '../src/lib/i18n';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

let session: typeof import('../src/lib/session') | null = null;
/** The owner signs in as `approver` (lib/session isOwnerSignIn); a viewer reads. */
function signIn(role: 'approver' | 'viewer' = 'approver', notice = '') {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  Object.assign(session.session, {
    role,
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    notice,
    companyView: null,
    company: { id: 'main', name: 'Sample Roasters', currency: 'USD' },
  });
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const focusAsked: string[] = [];

/**
 * An API whose every call waits forever (`hold`), fails (`fail`), or (an
 * object) answers by the method's name (a function, or a value); every
 * call is recorded.
 */
function stubApi(mode: 'hold' | 'fail' | Record<string, unknown>) {
  const calls: [string, ...unknown[]][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          calls.push([String(name), ...args]);
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          const a = mode[String(name)];
          if (a instanceof Error) return Promise.reject(a);
          return Promise.resolve(
            typeof a === 'function'
              ? (a as (...x: unknown[]) => unknown)(...args)
              : a ?? {}
          );
        };
      },
    }
  );
  return { api, calls };
}
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async (sel: string) => {
      focusAsked.push(sel);
      return true;
    },
    focusAfterIfStill: async () => true,
  },
});

const h1s = (root: TestNode) => allNodes(root).filter((n) => n.tag === 'h1');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
/** The rendered element with this data-test (not its component's node). */
const el = (m: { root: TestNode }, id: string, tag = 'input') =>
  allNodes(m.root).find((n) => n.tag === tag && n.props['data-test'] === id);
/** Whether `inner` is `outer` or under it. */
const within = (outer: TestNode | undefined, inner: TestNode | undefined) =>
  !!outer && !!inner && allNodes(outer).includes(inner);

test('setup: the pages and their parts compile afresh, bound to the focus stand-in', (t) => {
  forgetCompiled();
  t.end();
});

/** The pages with a read, their address and title. */
const PAGES: { file: string; route: string; title: () => string }[] = [
  {
    file: 'Settings.vue',
    route: '/settings',
    title: () => en('settings.title'),
  },
  {
    file: 'Companies.vue',
    route: '/companies',
    title: () => en('companies.title'),
  },
  {
    file: 'Credentials.vue',
    route: '/settings/sign-ins',
    title: () => en('credentials.title'),
  },
  {
    file: 'AgentKey.vue',
    route: '/agent-key',
    title: () => en('agentKey.title'),
  },
  {
    file: 'SetupCompany.vue',
    route: '/setup-company',
    title: () => en('setup.title'),
  },
];

test('task a5l: each page’s title is PageHeader’s one h1, StateBlock loading while it reads', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await settle(2);
      t.deepEqual(
        [
          flat(h1s(m.root)[0]),
          h1s(m.root).length,
          stateOf(m.root).includes('loading'),
        ],
        [p.title(), 1, true],
        `${p.file}: "${p.title()}" while loading`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task a5l: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const before = calls.length;
      const words = flat(
        allNodes(m.root).find((n) => n.props['data-state'] === 'error')
      );
      await m.click('state-retry');
      await waitFor(() => calls.length > before);
      t.deepEqual(
        [
          flat(h1s(m.root)[0]),
          words.includes('The server is busy.'),
          words.includes('UNAVAILABLE'),
          calls.length > before,
        ],
        [p.title(), true, false, true],
        `${p.file}: the title stays, the failure in words, Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task a5l: Sign in’s h1 stands above the form, why you were signed out is an attention in it', async (t) => {
  signIn('approver', 'Your sign-in key no longer works (synthetic).');
  const { api } = stubApi({});
  const m = await mountPage(path.join(pages, 'SignIn.vue'), {
    route: '/signin',
    mocks: mocks(api),
  });
  try {
    await settle(2);
    const form = m.one('signin');
    const notice = m.one('signin-notice');
    t.deepEqual(
      [
        flat(h1s(m.root)[0]),
        h1s(m.root).length,
        within(form, h1s(m.root)[0]),
        notice?.props['data-level'],
        within(form, notice ?? undefined),
        flat(notice),
      ],
      [
        en('signin.title'),
        1,
        false,
        'attention',
        true,
        'Your sign-in key no longer works (synthetic).',
      ]
    );
  } finally {
    m.unmount();
    signIn();
  }
  t.end();
});

/** A synthetic country, as the server lists it. */
const VIETNAM = {
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZones: ['Asia/Ho_Chi_Minh'],
  charts: ['Standard'],
  defaultChart: 'Standard',
  organizationTypes: [],
  defaultOrganizationType: null,
};

/** The settings routes' answers (synthetic). */
const SETTINGS = () => ({
  requireSecondApprover: true,
  purchaseOrderApprovalAbove: null,
  timeZone: 'UTC',
  timeZoneSource: 'fallback',
  thisFiscalYearStart: '2026-01-01',
  einvoice: null,
  ownerApproverName: 'Sample Owner',
  agentDraftsFor: null,
  organizationType: 'tt133',
  organizationTypes: [
    {
      value: 'tt133',
      label: 'Small or medium enterprise',
      available: true,
      chartOfAccounts: 'TT133',
    },
    {
      value: 'tt99',
      label: 'Enterprise',
      available: true,
      chartOfAccounts: 'TT99',
    },
  ],
});
const settingsApi = (sent: Any[] = []) => ({
  approvalSettings: () => ({ settings: SETTINGS() }),
  approverActions: () => ({ actions: [] }),
  credentials: () => ({ credentials: [] }),
  users: () => ({ users: [], isCopy: false }),
  ownerAccount: () => ({
    exists: false,
    isCopy: false,
    name: 'Sample Owner',
    openApprovals: [],
    browsers: [],
    signedOut: [],
  }),
  cashiers: () => ({ cashiers: [], oldUntil: '2027-01-15' }),
  view: (_tk: unknown, route: unknown) =>
    route === 'card-clearing'
      ? { methods: [], method: null, clearing: null }
      : new ApiError(404, 'NOT_FOUND', 'old server'),
  setApprovalSettings: (_tk: unknown, body: Any) => {
    sent.push(body);
    return { settings: SETTINGS(), changed: true, actionId: 'APA-0165' };
  },
});

test('task a5l (issue 139): ?focus=org-type opens the organization type row for the owner; a reader’s focus goes to its heading', async (t) => {
  for (const role of ['approver', 'viewer'] as const) {
    signIn(role);
    focusAsked.length = 0;
    const api = settingsApi();
    // A view that fails comes back as a rejection.
    const { api: stub } = stubApi({
      ...api,
      view: (...a: unknown[]) => {
        const r = api.view(a[0], a[1]);
        if (r instanceof Error) throw r;
        return r;
      },
    });
    // Issue 247: a reader's Settings is This device only; the company
    // rows' reader view is CompanySettings' own, mounted directly.
    const file =
      role === 'approver'
        ? path.join(pages, 'Settings.vue')
        : path.join(pages, '..', 'components', 'CompanySettings.vue');
    const m = await mountPage(file, {
      route: '/settings?focus=org-type',
      mocks: mocks(stub),
    });
    try {
      await waitFor(() => m.where('data-row', 'org-type').length > 0);
      await settle(4);
      const row = m.where('data-row', 'org-type')[0];
      const opened = allNodes(row).some((n) => n.props['data-open'] === true);
      if (role === 'approver')
        t.ok(opened, 'the owner: the row opens (it focuses its first field)');
      else
        t.deepEqual(
          [opened, focusAsked.includes('[data-row=org-type] h3')],
          [false, true],
          'a reader: closed, focus on its heading'
        );
    } finally {
      m.unmount();
    }
  }
  signIn();
  t.end();
});

test('task a5l (issue 139): Landlord’s “not a landlord” way out opens Settings at the organization type row', async (t) => {
  signIn();
  const refused = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'NOT_LANDLORD',
    organizationType: 'household',
  });
  const { api } = stubApi({
    view: refused,
    approvalSettings: { settings: {} },
  });
  const m = await mountPage(path.join(pages, 'Landlord.vue'), {
    route: '/landlord',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('landlord-to-settings').length > 0);
    t.equal(
      el(m, 'landlord-to-settings', 'a')?.props.href,
      '/settings?focus=org-type',
      'the link carries focus=org-type'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('task a5l (Product/UX Q2): Sign-ins’ owner name is a change row; a name it can’t take is said at its field, nothing sent', async (t) => {
  signIn();
  focusAsked.length = 0;
  const sent: Any[] = [];
  const { api } = stubApi(settingsApi(sent));
  const m = await mountPage(path.join(pages, 'Credentials.vue'), {
    route: '/settings/sign-ins',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('credentials-owner-name').length > 0);
    const row = m.where('data-row', 'owner-name')[0];
    t.deepEqual(
      [row?.props['data-kind'], flat(m.one('credentials-owner-name'))],
      ['change', en('credentials.owner.is', { name: 'Sample Owner' })],
      'a change row, its value the name in force'
    );
    await m.clickWhere('id', 'credentials-owner-change');
    await settle(2);
    const byId = (id: string) => m.where('id', id)[0];
    const type = (id: string, v: string) =>
      (byId(id)?.props.onInput as (e: unknown) => void)?.({
        target: { value: v },
      });
    type('credentials-owner-name', '   ');
    type('credentials-owner-reason', 'Name corrected (synthetic)');
    await settle(2);
    (byId('credentials-owner-edit')?.props.onSubmit as (e: unknown) => void)({
      preventDefault() {},
    });
    await settle(3);
    t.deepEqual(
      [
        sent.length,
        !!byId('credentials-owner-edit'),
        allNodes(row).some(
          (n) => n.tag === 'input' && n.props['aria-invalid'] === true
        ),
        focusAsked.includes('#credentials-owner-name'),
      ],
      [0, true, true, true],
      'nothing sent; the row stays open, the name marked and focused'
    );
    // Whom the agent drafts for: an open row to Settings, its warning in it.
    const drafts = m.where('data-row', 'drafts-for')[0];
    const open = allNodes(drafts).find(
      (n) => n.props['data-test'] === 'setting-open'
    );
    const warn = m.one('credentials-drafts-for-warn');
    t.deepEqual(
      [
        drafts?.props['data-kind'],
        open?.props.href,
        warn?.props['data-level'],
        within(drafts, warn ?? undefined),
      ],
      ['open', '/settings?focus=drafts-for', 'attention', true],
      'drafts-for: an open row to Settings; the warning an attention in it'
    );
    // No sign-ins: StateBlock's empty, with the list's words.
    const empty = allNodes(m.root)
      .filter((n) => n.props['data-state'] === 'empty')
      .map((n) => flat(n));
    for (const key of ['users.none', 'credentials.none'])
      t.ok(
        empty.some((said) => said.includes(en(key))),
        `none yet: ${key}`
      );
  } finally {
    m.unmount();
  }
  t.end();
});

test('task w1215b (a5l S4-1): with the name and the reason both empty, Save says the name first and focuses it', async (t) => {
  signIn();
  focusAsked.length = 0;
  const sent: Any[] = [];
  const { api } = stubApi(settingsApi(sent));
  const m = await mountPage(path.join(pages, 'Credentials.vue'), {
    route: '/settings/sign-ins',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('credentials-owner-name').length > 0);
    const row = m.where('data-row', 'owner-name')[0];
    await m.clickWhere('id', 'credentials-owner-change');
    await settle(2);
    const byId = (id: string) => m.where('id', id)[0];
    const type = (id: string, v: string) =>
      (byId(id)?.props.onInput as (e: unknown) => void)?.({
        target: { value: v },
      });
    const submit = async () => {
      (byId('credentials-owner-edit')?.props.onSubmit as (e: unknown) => void)({
        preventDefault() {},
      });
      await settle(3);
    };
    type('credentials-owner-name', '');
    await settle(2);
    focusAsked.length = 0;
    await submit();
    t.deepEqual(
      [
        sent.length,
        !!byId('credentials-owner-edit'),
        focusAsked.at(-1),
        focusAsked.includes('#credentials-owner-reason'),
        allNodes(row).some(
          (n) =>
            n.props.id === 'credentials-owner-name' &&
            n.props['aria-invalid'] === true
        ),
      ],
      [0, true, '#credentials-owner-name', false, true],
      'nothing sent; the row stays open; the name is marked and takes focus, not the reason'
    );
    // A name it takes, the reason still empty: now the reason's turn.
    type('credentials-owner-name', 'Sample Owner Two');
    await settle(2);
    focusAsked.length = 0;
    await submit();
    t.deepEqual(
      [sent.length, focusAsked.at(-1)],
      [0, '#credentials-owner-reason'],
      'then the reason is refused and focused; still nothing sent'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('task a5l (Product/UX Q3): Connect your agent’s refused call is the page’s one stop, under the header', async (t) => {
  signIn();
  const at = '2026-12-05T03:20:00.000Z';
  // The agent sent the approver key (lib/agentAccess RefusalScope).
  const scope = {
    id: 'main',
    open: true,
    count: 1,
    firstAt: at,
    last: {
      at,
      code: 'APPROVER_TOKEN_REFUSED',
      reason: 'approver_key',
      tool: 'list_accounts',
      companyId: null,
    },
    byReason: [],
    keyInUseAt: null,
    dismissedAt: null,
  };
  const { api } = stubApi({
    agentAccess: { owner: true, company: scope },
  });
  const m = await mountPage(path.join(pages, 'AgentKey.vue'), {
    route: '/agent-key',
    mocks: mocks(api),
  });
  try {
    await settle(4);
    const stop = m.one('agent-key-alert');
    const levels = allNodes(m.root)
      .map((n) => n.props['data-level'])
      .filter((x) => typeof x === 'string');
    const order = allNodes(m.root);
    t.deepEqual(
      [
        stop?.props['data-level'],
        levels.filter((l) => l === 'stop').length,
        order.indexOf(h1s(m.root)[0]) < order.indexOf(stop!),
        order.indexOf(stop!) <
          order.indexOf(
            m.where('id', 'agent-key-group-title')[0] ?? (null as Any)
          ),
      ],
      ['stop', 1, true, true],
      'one stop, after the title, before the groups'
    );
    // Task w1215b (a5l S4-2): its date and time kept whole, in one span.
    const whenSpans = allNodes(stop!).filter(
      (n) => n.props['data-test'] === 'agent-key-alert-when'
    );
    const { when } = await import('../src/lib/format');
    t.deepEqual(
      whenSpans.map((n) => [
        String(n.props.class).split(/\s+/).includes('whitespace-nowrap'),
        flat(n),
      ]),
      [[true, when(at)]],
      'one nowrap span, holding the date and time (the company’s zone)'
    );
    t.ok(
      flat(stop!).includes(flat(whenSpans[0])) &&
        !flat(whenSpans[0]).includes(' sent '),
      'only the date and time are in it; the words around it are outside'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('task a5l: Companies: not the owner is a note; “Every agent needs its key now” an attention with its two buttons', async (t) => {
  signIn('viewer');
  const reader = stubApi({
    companies: { owner: false, companies: [], archived: [], broken: [] },
  });
  const r = await mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies',
    mocks: mocks(reader.api),
  });
  try {
    await waitFor(() => r.byTest('companies-not-owner').length > 0);
    t.equal(r.one('companies-not-owner')?.props['data-level'], 'note');
  } finally {
    r.unmount();
  }
  signIn();
  const company = (id: string, name: string) => ({
    id,
    name,
    country: 'vn',
    currency: 'VND',
    workspace: null,
  });
  const owner = stubApi({
    companies: {
      owner: true,
      companies: [
        company('main', 'Sample Roasters'),
        company('cafe', 'Sample Cafe'),
      ],
      archived: [],
      broken: [],
      countries: [VIETNAM],
    },
  });
  const o = await mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies?agents=1',
    mocks: mocks(owner.api),
  });
  try {
    await waitFor(() => o.byTest('companies-agents-now').length > 0);
    const now = o.one('companies-agents-now');
    t.deepEqual(
      [
        now?.props['data-level'],
        within(now ?? undefined, o.one('companies-agents-main') ?? undefined),
        within(now ?? undefined, o.one('companies-agents-done') ?? undefined),
      ],
      ['attention', true, true],
      'an attention, with Show main’s key and Done'
    );
    const fy = el(o, 'companies-new-fy-start');
    t.deepEqual(
      [fy?.props.type, fy?.props.placeholder],
      ['text', en('date.placeholder')],
      'New company’s fiscal year: a DateField (S3-1)'
    );
  } finally {
    o.unmount();
  }
  t.end();
});

test('task a5l (Product/UX S3-1): Set up’s fiscal year days are DateFields, ISO in every language', async (t) => {
  signIn();
  const { api } = stubApi({
    setupStatus: {
      setupNeeded: true,
      claim: null,
      countries: [VIETNAM],
    },
  });
  const m = await mountPage(path.join(pages, 'SetupCompany.vue'), {
    route: '/setup-company',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('setup-fy-start').length > 0);
    const start = el(m, 'setup-fy-start');
    const end = el(m, 'setup-fy-end');
    t.deepEqual(
      [start?.props.type, end?.props.type, start?.props.placeholder],
      ['text', 'text', en('date.placeholder')],
      'typed as YYYY-MM-DD, not the browser’s date input'
    );
    t.ok(
      /^\d{4}-\d{2}-\d{2}$/.test(String(start?.props.value)),
      'the country’s start, as YYYY-MM-DD'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('task a5l: the new words in en, vi and pl, with their placeholders', (t) => {
  for (const k of [
    'companies.group.current',
    'credentials.group.you',
    'settings.sgCit.disabledMark',
  ])
    for (const lang of ['en', 'vi', 'pl'] as const) {
      const w = translate(lang, k, { name: 'X' });
      t.ok(w && w !== k, `${lang} ${k}`);
      if (k === 'settings.sgCit.disabledMark')
        t.ok(w.startsWith('X ('), `${lang}: the name first, then the mark`);
    }
  t.end();
});
