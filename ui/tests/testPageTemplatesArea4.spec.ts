/**
 * Task ga5 (G3 area 4, issue 160): the bank, card clearing, cashier and till
 * pages on the List template (docs/design.md, Page templates).
 *
 * - Each page's title is PageHeader's one h1; it reads in a StateBlock, and
 *   a failed read is said without the server's code, with Try again.
 * - The bank's statement lines and the till sessions show 25 a page with
 *   their count; a new status starts at page 1.
 * - A till session: its status a badge, back to the sessions; one that isn't
 *   there is "not found", not a failure; a till session is a place to go
 *   back to, named as its page is.
 * - "Add a cashier" in the header goes to the form's name field.
 * - Closing the till with no session open: StateBlock's empty state.
 *
 * Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import { tillBadgeVariant } from '../src/lib/tillBadge';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

let session: typeof import('../src/lib/session') | null = null;
function signIn(role: 'owner' | 'cashier' = 'owner') {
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
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

/**
 * An API whose every call waits forever (`hold`), fails (`fail`), or (a
 * function) answers a call by its name and view; every call is recorded.
 */
function stubApi(
  mode:
    | 'hold'
    | 'fail'
    | ((call: string, view: string, q: Record<string, unknown>) => unknown)
) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = typeof args[1] === 'string' ? args[1] : '';
          const q = (
            args[2] && typeof args[2] === 'object' ? args[2] : {}
          ) as Record<string, unknown>;
          calls.push([String(name), view, q]);
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          try {
            return Promise.resolve(mode(String(name), view, q));
          } catch (e) {
            return Promise.reject(e);
          }
        };
      },
    }
  );
  return { api, calls };
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const focusMock = () => ({
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
});

test('setup: the pages and their parts compile afresh, bound to the focus stand-in', (t) => {
  forgetCompiled();
  // The till listens for its keys on the window: a quiet one in Node.
  const g = globalThis as Any;
  if (!g.window)
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      setTimeout,
      clearTimeout,
    };
  t.end();
});

const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  ...focusMock(),
});

const h1Of = (root: TestNode) =>
  textOf(allNodes(root).find((n) => n.tag === 'h1') ?? root)
    .replace(/\s+/g, ' ')
    .trim();
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const hrefOf = (n: TestNode | null | undefined) =>
  String(
    (n && allNodes(n).find((x) => x.props.href)?.props.href) ??
      n?.props.href ??
      ''
  );

const ACCOUNT = '1121 - Sample Bank';
const SESSION = 'TILL-0001';

/** Each page, its address and props, and its title from the address. */
const PAGES: {
  file: string;
  route: string;
  props?: Record<string, unknown>;
  title: () => string;
}[] = [
  {
    file: 'Bank.vue',
    route: `/bank?account=${encodeURIComponent(ACCOUNT)}`,
    title: () => en('bank.title'),
  },
  {
    file: 'CardClearing.vue',
    route: '/card-clearing',
    title: () => en('cardClearing.title'),
  },
  {
    file: 'Credentials.vue',
    route: '/till/cashiers',
    title: () => en('credentials.title'),
  },
  { file: 'Till.vue', route: '/till', title: () => en('till.title') },
  {
    file: 'TillClose.vue',
    route: '/till/close',
    title: () => en('till.close.title'),
  },
  {
    file: 'TillSessions.vue',
    route: '/till/sessions',
    title: () => en('till.sessions.title'),
  },
  {
    file: 'TillSession.vue',
    route: `/till/sessions/${SESSION}`,
    props: { name: SESSION },
    title: () => en('till.session.title', { session: SESSION }),
  },
];

test('task ga5: each page’s title is PageHeader’s one h1, StateBlock loading while it reads', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      t.deepEqual(
        [
          h1Of(m.root),
          allNodes(m.root).filter((n) => n.tag === 'h1').length,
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

test('task ga5: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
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
          h1Of(m.root),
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

/** n synthetic statement lines on the account. */
const bankLines = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    name: `BSL-${1001 + i}`,
    statement: 'STMT-2026-11',
    account: ACCOUNT,
    date: '2026-11-03',
    currency: 'USD',
    amount: '10.00',
    foreignAmount: null,
    direction: 'in',
    description: `Payment from Sample Customer ${i}`,
    reference: null,
    status: 'Unreconciled',
    payment: null,
    journalEntry: null,
  }));

test('task ga5: the bank’s lines show 25 a page with their count, "the first N of M" right under it; a new tab starts at page 1', async (t) => {
  signIn();
  const { api } = stubApi((_c, view) =>
    view === 'bank/lines'
      ? { count: 30, total: 45, truncated: true, lines: bankLines(30) }
      : {
          count: 1,
          accounts: [
            {
              account: ACCOUNT,
              currency: 'USD',
              foreign: false,
              ledgerBalance: '300.00',
              baseLedgerBalance: '300.00',
              latestStatement: null,
              unreconciledLines: 30,
            },
          ],
        }
  );
  const m = await mountPage(path.join(pages, 'Bank.vue'), {
    route: `/bank?account=${encodeURIComponent(ACCOUNT)}&page=2`,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('pager-count').length > 0);
    const rows = allNodes(m.one('bank-lines')!).filter(
      (n) => n.tag === 'tr' && n.props.role === 'row'
    );
    t.deepEqual(
      [
        rows.length - 1,
        m.text('pager-count'),
        m.before('pager-count', 'bank-truncated'),
        m.one('bank-truncated')?.props['data-level'],
      ],
      [
        5,
        `${en('bank.lineCount.other', { count: 30 })} · Showing 26–30`,
        true,
        'note',
      ],
      'page 2: lines 26–30 of 30, the count, then the note (Product/UX ga5 S4-2)'
    );
    await m.clickWhere('data-status-filter', 'unreconciled');
    t.deepEqual(
      [m.route().query.status, m.route().query.page],
      ['unreconciled', undefined],
      'another tab: its status in the address, back to page 1'
    );
  } finally {
    m.unmount();
  }
});

/** n synthetic till sessions, newest first. */
const sessionsOf = (n: number, status = 'posted') =>
  Array.from({ length: n }, (_, i) => ({
    name: `TILL-${String(n - i).padStart(4, '0')}`,
    till: 'Main till',
    cashier: 'Lan Sample',
    cashierLogin: null,
    status,
    openedAt: '2026-11-20T02:00:00.000Z',
    closedAt: '2026-11-20T10:00:00.000Z',
    currency: 'USD',
    sales: 3,
    total: '30.00',
    batch: null,
    ties: true,
  }));

test('task ga5: till sessions, 25 a page with their count; Status in a FilterBar, Clear back to every status and page 1; none with a status says so, with Clear', async (t) => {
  signIn();
  const { api, calls } = stubApi((_c, view, q) =>
    view === 'till-sessions'
      ? { sessions: q.status === 'rejected' ? [] : sessionsOf(30) }
      : {}
  );
  const m = await mountPage(path.join(pages, 'TillSessions.vue'), {
    route: '/till/sessions?status=posted&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('pager-count').length > 0);
    t.deepEqual(
      [
        m.byTest('till-session-row').length,
        m.text('pager-count'),
        calls
          .filter(([, v]) => v === 'till-sessions')
          .map(([, , q]) => q.status),
        m.byTest('filter-bar').length,
        String(m.one('till-sessions-table')?.props.class ?? '').includes(
          'tbl-cards-content'
        ),
      ],
      [
        5,
        `${en('till.sessions.count.other', { count: 30 })} · Showing 26–30`,
        ['posted'],
        1,
        true,
      ],
      'page 2 of 30; the status asked of the view; in a FilterBar; cards while the content is narrow'
    );
    await m.click('filters-clear');
    t.deepEqual(
      [m.route().query.status, m.route().query.page],
      [undefined, undefined],
      'Clear: every status, page 1'
    );
  } finally {
    m.unmount();
  }
  const none = await mountPage(path.join(pages, 'TillSessions.vue'), {
    route: '/till/sessions?status=rejected',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => stateOf(none.root).includes('empty'));
    const clear = allNodes(none.root).find(
      (n) =>
        n.tag === 'button' &&
        flat(n) === en('gl.clear') &&
        typeof n.props.onClick === 'function' &&
        n.props['data-test'] !== 'filters-clear'
    );
    t.deepEqual(
      [none.text('till-sessions-none'), !!clear],
      [en('till.sessions.noneFiltered'), true],
      'none with this status: said so, with Clear'
    );
    await (clear!.props.onClick as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await waitFor(() => none.route().query.status === undefined);
    t.equal(none.route().query.status, undefined, 'Clear: every status');
  } finally {
    none.unmount();
  }
});

/** A synthetic posted session that ties. */
const sessionView = () => ({
  session: {
    name: SESSION,
    till: 'Main till',
    cashier: 'Lan Sample',
    cashierLogin: null,
    status: 'posted',
    openedAt: '2026-11-20T02:00:00.000Z',
    closedAt: '2026-11-20T10:00:00.000Z',
    currency: 'USD',
    openingTotal: '100.00',
    closingTotal: '130.00',
    expectedCash: '130.00',
    difference: '0.00',
    batch: null,
    batchStatus: null,
    ties: true,
    tie: [],
    sales: [],
    payments: [],
    section: null,
    counts: { opening: {}, closing: {} },
    closedBy: 'Lan Sample',
    cashAccount: '1111 - Cash',
  },
});

test('task ga5: a till session: the status a badge in the list’s tone, back to the sessions; one that isn’t there is not found, not a failure', async (t) => {
  signIn();
  const { api } = stubApi((_c, view) => {
    if (view === `till-sessions/${SESSION}`) return sessionView();
    throw new ApiError(404, 'NOT_FOUND', 'Till session does not exist');
  });
  const ok = await mountPage(path.join(pages, 'TillSession.vue'), {
    route: `/till/sessions/${SESSION}`,
    props: { name: SESSION },
    mocks: mocks(api),
  });
  try {
    await waitFor(() => ok.byTest('till-session-status').length > 0);
    const badge = ok.one('till-session-status');
    t.deepEqual(
      [
        h1Of(ok.root),
        flat(badge),
        badge?.props.variant ?? badge?.props['data-variant'] ?? null,
        hrefOf(ok.one('page-back')),
        flat(ok.one('page-back')).includes(en('till.sessions.title')),
      ],
      [
        en('till.session.title', { session: SESSION }),
        en('till.status.posted'),
        tillBadgeVariant('posted'),
        '/till/sessions',
        true,
      ],
      'the title, its status as a badge, back to the sessions'
    );
  } finally {
    ok.unmount();
  }
  const gone = await mountPage(path.join(pages, 'TillSession.vue'), {
    route: '/till/sessions/TILL-9999',
    props: { name: 'TILL-9999' },
    mocks: mocks(api),
  });
  try {
    await waitFor(() => stateOf(gone.root).includes('empty'));
    t.deepEqual(
      [
        h1Of(gone.root),
        flat(gone.one('state-block')).includes(en('page.notFound')),
        gone.byTest('state-retry').length,
      ],
      [en('till.session.title', { session: 'TILL-9999' }), true, 0],
      'not found: said so, no Try again'
    );
  } finally {
    gone.unmount();
  }
});

test('task ga5: the till sessions’ and a session’s badges share one tone per status', (t) => {
  t.deepEqual(
    [
      'open',
      'closingRequested',
      'approved',
      'posted',
      'rejected',
      'closed',
      'unknown',
    ].map(tillBadgeVariant),
    ['info', 'warning', 'outline', 'success', 'danger', 'success', 'outline']
  );
  t.end();
});

test('task ga5: an invoice opened from a till session goes back to it, named as its page is', async (t) => {
  signIn();
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const { openedFrom } = await import('../src/lib/backLink');
  const page = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/till/sessions/:name', name: 'till-session', component: page },
      { path: '/doc/:schema/:name', name: 'doc', component: page },
    ],
  });
  await router.push('/doc/SalesInvoice/SINV-1001');
  // The app's hash history keeps the previous address as `back`; the
  // tests' memory history keeps no state, so it is set as the hash history
  // would (as task ga2's spec does).
  (router.options.history as Any).state = {
    back: `/till/sessions/${SESSION}`,
  };
  const back = openedFrom(router, router.currentRoute.value.fullPath);
  t.deepEqual(
    back && [router.resolve(back.to).name, back.label],
    ['till-session', en('till.session.title', { session: SESSION })],
    'back to the session, by its title'
  );
});

test('task ga5 (Product/UX ga5 Q3): "Add a person" over the list goes to the form’s name field; the list 25 a page with its count; from Home, the person’s page', async (t) => {
  signIn();
  const cashiers = Array.from({ length: 27 }, (_, i) => ({
    id: `CSH-${1000 + i}`,
    fullName: `Sample Cashier ${i}`,
  }));
  const users = cashiers.map((c) => ({
    signIn: c.id,
    kind: 'cashier',
    name: c.fullName,
    madeAt: '2026-11-20T02:00:00.000Z',
    madeBy: 'Lan Sample',
    password: 'own',
    expiresAt: null,
    hasOldKey: false,
    makeNew: false,
    firstSignInAt: '2026-11-20T03:00:00.000Z',
    isSeen: true,
    wrongTries: 0,
    browsers: [],
    openSession: null,
  }));
  const focused: string[] = [];
  const { api } = stubApi((call) =>
    call === 'cashiers'
      ? { cashiers, oldUntil: '2027-01-15' }
      : call === 'users'
      ? { users, isCopy: false }
      : call === 'ownerAccount'
      ? {
          exists: false,
          isCopy: false,
          name: 'Lan Sample',
          openApprovals: [],
          browsers: [],
          signedOut: [],
        }
      : call === 'credentials'
      ? { credentials: [] }
      : call === 'agentAccess'
      ? { keyInUseAt: null, tokens: [] }
      : {}
  );
  const open = (route: string) =>
    mountPage(path.join(pages, 'Credentials.vue'), {
      route,
      mocks: {
        ...mocks(api),
        'lib/focusHeading': {
          ...realFocus,
          focusAfter: async (sel: string) => focused.push(sel) > 0,
        },
      },
    });
  const m = await open('/till/cashiers');
  try {
    await waitFor(() => m.byTest('pager-count').length > 0);
    t.deepEqual(
      [
        m.byTest('user-row').length,
        m.text('pager-count'),
        m.one('users-to-form')?.props['data-variant'],
      ],
      [
        25,
        `${en('users.count.other', { count: 27 })} · Showing 1–25`,
        'outline',
      ],
      'page 1 of 27; Add is not filled (Product/UX ga5 S4-3)'
    );
    focused.length = 0;
    await m.click('users-to-form');
    t.deepEqual(focused, ['#users-name'], 'focus to the name field');
  } finally {
    m.unmount();
  }
  const last = await open('/settings/sign-ins?person=CSH-1026');
  try {
    await waitFor(() => last.byTest('user-row').length === 2);
    t.deepEqual(
      last.byTest('user-row').map((r) => r.props['data-id']),
      ['CSH-1025', 'CSH-1026'],
      'the page the person is on'
    );
    t.ok(
      focused.includes('[data-id="CSH-1026"] [data-test="user-passphrase"]'),
      'at their row'
    );
  } finally {
    last.unmount();
  }
});

test('task ga5: closing the till with no session open is StateBlock’s empty state, with the way to the till', async (t) => {
  signIn();
  const { api } = stubApi((_c, view) =>
    view === 'till-sessions' ? { sessions: [] } : {}
  );
  const m = await mountPage(path.join(pages, 'TillClose.vue'), {
    route: '/till/close',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('empty'));
    const toTill = allNodes(m.one('state-block')!).find(
      (n) => n.props.href === '/till'
    );
    t.deepEqual(
      [
        m.text('till-close-none'),
        !!toTill,
        hrefOf(m.one('page-back')),
        hrefOf(m.one('till-close-to-sessions')),
      ],
      [en('till.close.none'), true, '/till', '/till/sessions'],
      'said so, the way to the till; back to the till; Till sessions an action'
    );
  } finally {
    m.unmount();
  }
});

/** The elements StateBlock's ready slot holds, as the page draws them. */
const slotBlocks = (m: { one: (id: string) => TestNode | null }) =>
  (m.one('state-block')?.children ?? []).filter((n) => n.kind === 'element');

test('task ga5 (verifier ga5 v1 S2-1): the till, closing it and card clearing keep 16 px between their blocks inside StateBlock', async (t) => {
  signIn();
  const till = (name: string) => ({
    name,
    location: null,
    customer: null,
    cashAccount: '1111 - Cash',
    currency: 'USD',
    denominations: ['10.00', '1.00'],
    methods: [],
    canChangeRate: false,
    canEditDiscount: false,
    weightBarcode: null,
    cashBalance: '0.00',
    cashOutAccounts: [],
    openSession: null,
    waitingSession: null,
    lastClose: null,
  });
  const { api } = stubApi((call, view) => {
    if (view === 'tills')
      return { tills: [till('Main till'), till('Side till')] };
    if (view === 'till-sessions') return { sessions: sessionsOf(2, 'open') };
    if (view === 'card-clearing')
      return {
        methods: [
          {
            name: 'Card',
            account: 'Card Clearing',
            onClearing: true,
            clearingAccount: 'Card Clearing',
            note: null,
          },
        ],
        method: 'Card',
        clearing: {
          clearingAccount: 'Card Clearing',
          asOf: '2026-12-10',
          balance: '30.00',
          days: [{ date: '2026-12-01', taken: '30.00', waiting: '30.00' }],
          oldestWaiting: '2026-12-01',
          oldestWaitingDays: 9,
          draftPayouts: [],
          availableForPayout: '30.00',
        },
        note: null,
      };
    if (view === 'bank') return { count: 0, accounts: [] };
    return call === 'approvalSettings' ? {} : {};
  });
  for (const [file, route, ready] of [
    ['Till.vue', '/till', 'till-open'],
    ['TillClose.vue', '/till/close', ''],
    ['CardClearing.vue', '/card-clearing', 'card-clearing-summary'],
  ] as const) {
    const m = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('ready'));
      if (ready) await waitFor(() => m.byTest(ready).length > 0);
      const blocks = slotBlocks(m);
      t.deepEqual(
        [
          blocks.length,
          String(blocks[0]?.props.class ?? '')
            .split(/\s+/)
            .includes('space-y-4'),
          blocks[0]
            ? blocks[0].children.filter((n) => n.kind === 'element').length >=
              (file === 'TillClose.vue' ? 1 : 2)
            : false,
        ],
        [1, true, true],
        `${file}: what StateBlock shows sits in one space-y-4 block, so its cards don’t touch`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga5 (verifier ga5 v1 S4-1): a failed read once the till is shown is a stop with Try again, which reads again', async (t) => {
  signIn();
  let failSession = true;
  const base = {
    name: 'Main till',
    location: null,
    customer: null,
    cashAccount: '1111 - Cash',
    currency: 'USD',
    denominations: [],
    methods: [],
    canChangeRate: false,
    canEditDiscount: false,
    weightBarcode: null,
    cashBalance: '0.00',
    cashOutAccounts: [],
    openSession: SESSION,
    waitingSession: null,
    lastClose: null,
  };
  const { api, calls } = stubApi((_c, view) => {
    if (view === 'tills') return { tills: [base] };
    if (view === `till-sessions/${SESSION}` && failSession)
      throw new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
    return { session: { ...sessionView().session, status: 'open', sales: [] } };
  });
  const m = await mountPage(path.join(pages, 'Till.vue'), {
    route: '/till',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('till-load-error').length > 0);
    const stop = m.one('till-load-error');
    t.deepEqual(
      [
        stop?.props['data-level'],
        flat(stop).includes('The server is busy.'),
        flat(stop).includes('UNAVAILABLE'),
        m.byTest('till-load-retry').length,
      ],
      ['stop', true, false, 1],
      'the stop in words without the code, with Try again'
    );
    failSession = false;
    const before = calls.length;
    await m.click('till-load-retry');
    await waitFor(() => m.byTest('till-load-error').length === 0);
    t.deepEqual(
      [calls.length > before, m.byTest('till-load-error').length],
      [true, 0],
      'Try again reads the till again; the stop goes'
    );
  } finally {
    m.unmount();
  }
});

test('task ga5 (Product/UX ga5 ask 2 S3-1): Clear leaves focus on the first filter: Till sessions (both Clears) and Card clearing', async (t) => {
  signIn();
  const doc = (globalThis as Any).document;
  const originalGet = doc.getElementById;
  const focused: string[] = [];
  doc.getElementById = (id: string) => ({
    offsetParent: {},
    focus: () => focused.push(id),
  });
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const { api } = stubApi((_c, view, q) => {
    if (view === 'till-sessions')
      return { sessions: q.status === 'rejected' ? [] : sessionsOf(3) };
    if (view === 'card-clearing')
      return {
        methods: [
          {
            name: 'Card',
            account: 'Card Clearing',
            onClearing: true,
            clearingAccount: 'Card Clearing',
            note: null,
          },
        ],
        method: 'Card',
        clearing: {
          clearingAccount: 'Card Clearing',
          asOf: '2026-12-01',
          balance: '30.00',
          days: [],
          oldestWaiting: null,
          oldestWaitingDays: null,
          draftPayouts: [],
          availableForPayout: '30.00',
        },
        note: null,
      };
    if (view === 'bank') return { count: 0, accounts: [] };
    return {};
  });
  try {
    const bar = await mountPage(path.join(pages, 'TillSessions.vue'), {
      route: '/till/sessions?status=posted',
      mocks: mocks(api),
    });
    try {
      await waitFor(() => bar.byTest('filters-clear').length > 0);
      await bar.click('filters-clear');
      await tick();
      t.deepEqual(
        [bar.route().query.status, focused.slice(-1)],
        [undefined, ['till-status']],
        'Till sessions, the FilterBar’s Clear: every status, focus on Status'
      );
    } finally {
      bar.unmount();
    }
    const none = await mountPage(path.join(pages, 'TillSessions.vue'), {
      route: '/till/sessions?status=rejected',
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(none.root).includes('empty'));
      const clear = allNodes(none.one('state-block')!).find(
        (n) => n.tag === 'button' && typeof n.props.onClick === 'function'
      );
      focused.length = 0;
      await (clear!.props.onClick as (e: unknown) => unknown)({
        preventDefault() {},
      });
      await tick();
      t.deepEqual(
        focused,
        ['till-status'],
        'Till sessions, the empty state’s Clear: focus on Status'
      );
    } finally {
      none.unmount();
    }
    const cc = await mountPage(path.join(pages, 'CardClearing.vue'), {
      route: '/card-clearing?asOf=2026-12-01',
      mocks: mocks(api),
    });
    try {
      await waitFor(() => cc.byTest('filters-clear').length > 0);
      focused.length = 0;
      await cc.click('filters-clear');
      await tick();
      t.deepEqual(
        [cc.route().query.asOf, focused],
        [undefined, ['card-clearing-asof']],
        'Card clearing’s Clear: today, focus on As of'
      );
    } finally {
      cc.unmount();
    }
  } finally {
    doc.getElementById = originalGet;
  }
});

// ------------------------------------------------------------ (new tests above)
test('teardown: the pages compiled here, bound to the focus stand-in, are forgotten', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
