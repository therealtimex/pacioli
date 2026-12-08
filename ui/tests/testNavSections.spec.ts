/**
 * #71 (task 71, the sections round): Sales and Purchases in the sidebar's
 * Trading group, with quotes and orders under them; the waiting count on
 * Approvals and on Menu; every old address still opens its page; a cashier
 * sees the till only. Rendered (#58 style), synthetic data only.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const root = path.resolve(__dirname, '..', '..');
/**
 * The count's store, by a path the typecheck doesn't follow: this file
 * loads (and fails by its assertions) on a base without it.
 */
const WAITING: string = '../src/lib/waiting';
/** The page's side for the navigation (lib/nav), typed loosely likewise. */
type SideRef = { value: 'sales' | 'purchase' | null };
const pageSideOf = (nav: unknown): SideRef =>
  (nav as { pageSide?: SideRef }).pageSide ?? { value: null };
const navBar = path.join(root, 'ui/src/components/NavBar.vue');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const navKeys = (n: TestNode) =>
  allNodes(n)
    .filter((x) => x.props['data-nav'])
    .map((x) => String(x.props['data-nav']));
const links = (n: TestNode | null | undefined) =>
  (n ? allNodes(n) : []).filter((x) => x.tag === 'a');
const hrefs = (n: TestNode | null | undefined) =>
  links(n).map((x) => String(x.props.href));
const current = (n: TestNode) =>
  allNodes(n)
    .filter((x) => x.tag === 'a' && x.props['aria-current'] === 'page')
    .map((x) => String(x.props.href));
/** The open section (bold, its pages under it), by key. */
const open = (n: TestNode) =>
  allNodes(n)
    .filter(
      (x) =>
        x.tag === 'a' && String(x.props.class ?? '').includes('nav-link-open')
    )
    .map((x) => String(x.props['data-nav']));

test('#71 sections: Home and Approvals, then Trading (Sales, Purchases, Till, Bank, Stock), Books, Manage; quotes and orders under Sales and Purchases, not Lists', async (t) => {
  const ses = await import('../src/lib/session');
  const nav = await import('../src/lib/nav');
  const roleBefore = ses.session.role;
  const list = await mountPage(navBar, { route: '/' });
  const seen: unknown[] = [];
  try {
    seen.push(navKeys(list.root));
    // Sales: its pages under it on a quote list, the quotes current.
    for (const at of [
      '/quotes',
      '/quotes/SQ-0001',
      '/orders',
      '/orders?side=purchase',
      '/new/sales-invoice',
      '/new/purchase-invoice',
    ]) {
      await list.push(at);
      const sub = list.one('subnav');
      seen.push([at, open(list.root), hrefs(sub), current(list.root)]);
    }
  } finally {
    ses.session.role = roleBefore;
    list.unmount();
  }
  const lists = nav.GROUPS.find((g) => g.key === 'nav.lists')!;
  t.deepEqual(
    seen,
    [
      [
        'nav.home',
        'nav.approvals',
        'nav.sales',
        'nav.purchases',
        'nav.till',
        'nav.bank',
        'nav.stock',
        'nav.reports',
        'nav.monthEnd',
        'nav.lists',
        'nav.activity',
        'nav.settings',
        'nav.companies',
      ],
      [
        '/quotes',
        ['nav.sales'],
        ['/quotes', '/orders', '/new/sales-invoice'],
        ['/quotes'],
      ],
      // A quote's own page is under Sales (its list link is current).
      [
        '/quotes/SQ-0001',
        ['nav.sales'],
        ['/quotes', '/orders', '/new/sales-invoice'],
        ['/quotes'],
      ],
      [
        '/orders',
        ['nav.sales'],
        ['/quotes', '/orders', '/new/sales-invoice'],
        ['/orders'],
      ],
      // The purchase side of the same page is Purchases'.
      [
        '/orders?side=purchase',
        ['nav.purchases'],
        ['/orders?side=purchase', '/new/purchase-invoice'],
        ['/orders?side=purchase'],
      ],
      [
        '/new/sales-invoice',
        ['nav.sales'],
        ['/quotes', '/orders', '/new/sales-invoice'],
        ['/new/sales-invoice'],
      ],
      [
        '/new/purchase-invoice',
        ['nav.purchases'],
        ['/orders?side=purchase', '/new/purchase-invoice'],
        ['/new/purchase-invoice'],
      ],
    ],
    'Sales (quotes, orders, a new sales invoice) and Purchases (purchase orders, a new purchase invoice) lead Trading; each page opens its own section and is current there'
  );
  t.deepEqual(
    lists.children!.map((l) => l.to).filter((to) => /quotes|orders/.test(to)),
    [],
    'Lists no longer holds quotes and orders'
  );
  t.deepEqual(
    nav.NAV_GROUPS.map((g) => [g.key, g.sections]),
    [
      [
        'nav.group.trading',
        ['nav.sales', 'nav.purchases', 'nav.till', 'nav.bank', 'nav.stock'],
      ],
      ['nav.group.books', ['nav.reports', 'nav.monthEnd']],
      [
        'nav.group.manage',
        ['nav.lists', 'nav.activity', 'nav.settings', 'nav.companies'],
      ],
    ],
    'the groups, as the issue gives them'
  );
  // Each section's label in every language (no raw key shown).
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const k of ['nav.sales', 'nav.purchases'])
      t.notEqual(translate(lang, k), k, `${lang} ${k} has words`);
});

test('#71 sections: an order opened from anywhere is under its own side (the page says which)', async (t) => {
  const nav = await import('../src/lib/nav');
  const pageSide = pageSideOf(nav);
  const list = await mountPage(navBar, { route: '/orders/PO-0001' });
  const seen: unknown[] = [];
  try {
    // Before the order is read: Sales, as /orders is.
    seen.push(open(list.root));
    pageSide.value = 'purchase';
    await settle();
    seen.push([open(list.root), current(list.root)]);
    pageSide.value = 'sales';
    await settle();
    seen.push([open(list.root), current(list.root)]);
  } finally {
    pageSide.value = null;
    list.unmount();
  }
  t.deepEqual(
    seen,
    [
      ['nav.sales'],
      [['nav.purchases'], ['/orders?side=purchase']],
      [['nav.sales'], ['/orders']],
    ],
    'a purchase order’s page opens Purchases; a sales order’s Sales'
  );
});

test('#71 sections: every address the navigation used before still opens its own page; every link here does too', async (t) => {
  const nav = await import('../src/lib/nav');
  const list = await mountPage(navBar, { route: '/' });
  try {
    const old = [
      '/quotes',
      '/quotes/SQ-0001',
      '/orders',
      '/orders?side=purchase',
      '/orders/SO-0001',
      '/prices',
      '/contacts',
      '/dimensions',
      '/overdue',
      '/till/cashiers',
      '/pl',
      '/new/sales-invoice',
      '/new/purchase-invoice',
    ];
    const linked = nav.GROUPS.flatMap((g) => [
      g.to,
      ...(g.children ?? []).map((c) => c.to),
    ]);
    const lost = [...old, ...linked].filter((to) => {
      const r = list.router.resolve(to);
      return !r.name || r.matched[0]?.path === '/:rest(.*)*';
    });
    t.deepEqual(lost, [], 'no address falls through to Home');
    t.deepEqual(
      old.map((to) => String(list.router.resolve(to).name)),
      [
        'quotes',
        'quote',
        'orders',
        'orders',
        'order',
        'prices',
        'contacts',
        'dimensions',
        'overdue',
        'till-cashiers',
        'profit-and-loss',
        'new-sales-invoice',
        'new-purchase-invoice',
      ],
      'each old address is its old route'
    );
  } finally {
    list.unmount();
  }
});

test('#71 sections: a cashier sees the till only (no Sales, no Purchases, no count)', async (t) => {
  const ses = await import('../src/lib/session');
  const { waiting } = await import(WAITING);
  const roleBefore = ses.session.role;
  const list = await mountPage(navBar, { route: '/till' });
  try {
    waiting.count = 4;
    ses.session.role = 'cashier';
    await settle();
    t.deepEqual(
      [
        navKeys(list.root),
        hrefs(list.one('subnav')),
        list.byTest('nav-waiting').length,
      ],
      [['nav.till'], ['/till', '/till/close', '/till/sessions'], 0],
      'the till and its pages; cashiers and the count are the approver’s'
    );
  } finally {
    ses.session.role = roleBefore;
    waiting.count = null;
    list.unmount();
  }
});

test('#71 the waiting count: beside Approvals in the list, its words for a screen reader; none at zero or unknown', async (t) => {
  const ses = await import('../src/lib/session');
  const { waiting } = await import(WAITING);
  const langBefore = ses.session.lang;
  const list = await mountPage(navBar, { route: '/' });
  const seen: unknown[] = [];
  try {
    const approvals = () =>
      allNodes(list.root).find((x) => x.props['data-nav'] === 'nav.approvals');
    for (const [count, lang] of [
      [null, 'en'],
      [0, 'en'],
      [3, 'en'],
      [12, 'vi'],
      [1, 'pl'],
    ] as const) {
      waiting.count = count;
      ses.session.lang = lang;
      await settle();
      const badge = list.one('nav-waiting');
      seen.push([
        count,
        badge ? flat(badge) : null,
        badge?.props['aria-hidden'] ?? null,
        flat(list.one('nav-waiting-words')) || null,
        flat(approvals()).includes(translate(lang, 'nav.approvals')),
      ]);
    }
  } finally {
    waiting.count = null;
    ses.session.lang = langBefore;
    list.unmount();
  }
  t.deepEqual(
    seen,
    [
      [null, null, null, null, true],
      [0, null, null, null, true],
      [3, '3', 'true', translate('en', 'nav.waiting', { count: '3' }), true],
      [12, '12', 'true', translate('vi', 'nav.waiting', { count: '12' }), true],
      [1, '1', 'true', translate('pl', 'nav.waiting', { count: '1' }), true],
    ],
    'the number shown, its words read out; nothing at 0 or before the count is known'
  );
});

test('#71 the waiting count: the shell reads it (the server’s count, limit 0), on Menu too, again after each page change; never for a cashier, and a failed read shows nothing', async (t) => {
  const ses = await import('../src/lib/session');
  const { waiting } = await import(WAITING);
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const windowBefore = g.window;
  const tokenBefore = ses.session.token;
  const nameBefore = ses.session.name;
  const roleBefore = ses.session.role;
  g.window = {
    addEventListener() {},
    removeEventListener() {},
    // Below 1024 px: the bar with Menu.
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    localStorage: {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    },
  };
  const calls: string[] = [];
  let answer: number | Error = 7;
  const api = {
    session: async () => ({
      company: { id: 'main', name: 'Sample Co', currency: 'USD' },
    }),
    companies: async () => ({ owner: true, companies: [] }),
    view: async () => ({ company: {} }),
    waitingCount: async (tk: string) => {
      calls.push(tk);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  const mocks = {
    'lib/useApi': {
      api,
      token: () => ses.session.token ?? '',
      handleError: String,
    },
    'lib/build': { checkBuild: async () => undefined, build: { newer: false } },
  };
  const seen: unknown[] = [];
  try {
    ses.signIn('approver-sample', 'Sample Owner');
    const app = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/',
      mocks,
    });
    try {
      seen.push([
        calls.slice(),
        waiting.count,
        flat(app.one('menu-waiting')),
        app.one('menu-waiting')?.props['aria-hidden'] ?? null,
        flat(app.one('menu-waiting-words')),
      ]);
      answer = 2;
      await app.push('/pl');
      seen.push([calls.length, waiting.count, flat(app.one('menu-waiting'))]);
      // A failed read: no number at all (not the last one).
      answer = new Error('offline');
      await app.push('/bs');
      seen.push([
        calls.length,
        waiting.count,
        app.byTest('menu-waiting').length,
      ]);
      // Nothing waiting: no badge.
      answer = 0;
      await app.push('/tb');
      seen.push([
        calls.length,
        waiting.count,
        app.byTest('menu-waiting').length,
      ]);
    } finally {
      app.unmount();
    }
    // A cashier: never asked (the route refuses a cashier anyway).
    calls.length = 0;
    waiting.count = null;
    ses.signIn('cashier-sample', 'Sample Cashier', 'cashier');
    const till = await mountPage(path.join(root, 'ui/src/App.vue'), {
      route: '/till',
      mocks,
    });
    try {
      await till.push('/till/close');
      seen.push([
        calls.length,
        waiting.count,
        till.byTest('menu-waiting').length,
      ]);
    } finally {
      till.unmount();
    }
  } finally {
    waiting.count = null;
    if (tokenBefore)
      ses.signIn(tokenBefore, nameBefore, roleBefore ?? 'approver');
    else ses.signOut();
    if (hadWindow) g.window = windowBefore;
    else delete g.window;
  }
  t.deepEqual(
    seen,
    [
      [
        ['approver-sample'],
        7,
        '7',
        'true',
        translate('en', 'app.menuWaiting', { count: '7' }),
      ],
      [2, 2, '2'],
      [3, null, 0],
      [4, 0, 0],
      [0, null, 0],
    ],
    'Menu carries the count; read at start and after each page change; a failed read or 0 shows none; a cashier’s shell never asks'
  );
});

test('#71 the waiting count: the API asks the inbox route for its count only', async (t) => {
  const { createApi } = await import('../src/lib/api');
  const asked: string[] = [];
  const api = createApi('http://pacioli.test/', (async (url: string) => {
    asked.push(String(url));
    return new Response(
      JSON.stringify({
        count: 0,
        total: 0,
        waitingCount: 5,
        offset: 0,
        limit: 0,
        requests: [],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as unknown as typeof fetch);
  const n = await (
    api as unknown as { waitingCount(tk: string): Promise<number> }
  ).waitingCount('approver-sample');
  t.deepEqual(
    [n, asked.map((u) => new URL(u).pathname + new URL(u).search)],
    // Task 70: `waiting=1` takes the server's cheap count (two reads of
    // names); without it the route reads every request.
    [5, ['/api/approvals?kind=all&waiting=1&limit=0']],
    'GET /api/approvals?kind=all&waiting=1&limit=0, its waitingCount'
  );
});

test('#71 statements: each scrolls in its own frame, focusable and named (a region with its label, or the tab panel its tab names)', async (t) => {
  const fs = await import('fs');
  const pages = [
    'ProfitAndLoss.vue',
    'BalanceSheet.vue',
    'CashFlow.vue',
    'ChangesInEquity.vue',
    'TrialBalance.vue',
    'Budgets.vue',
  ];
  const frames: Record<string, string[]> = {};
  for (const f of pages) {
    const src = fs.readFileSync(path.join(root, 'ui/src/pages', f), 'utf8');
    // Each <Card …> that scrolls sideways: its attributes, as written.
    frames[f] = [
      ...src.matchAll(/<Card\b([^>]*?class="overflow-x-auto[^"]*"[^>]*)>/g),
    ]
      .map((m) => m[1])
      .map((a) =>
        [
          /tabindex="0"/.test(a) ? 'focusable' : 'not focusable',
          /role="region"/.test(a) &&
          /:aria-label="\s*t\('statement\.frame'/.test(a)
            ? 'named region'
            : /role="tabpanel"/.test(a) && /:aria-labelledby=/.test(a)
            ? 'named tab panel'
            : 'unnamed',
        ].join(', ')
      );
  }
  t.deepEqual(
    frames,
    {
      'ProfitAndLoss.vue': ['focusable, named region'],
      'BalanceSheet.vue': ['focusable, named region'],
      'CashFlow.vue': ['focusable, named region'],
      'ChangesInEquity.vue': ['focusable, named region'],
      'TrialBalance.vue': ['focusable, named tab panel'],
      'Budgets.vue': ['focusable, named tab panel'],
    },
    'a keyboard reaches each statement’s frame and hears what it is'
  );
});

test('#71 cards: the owner’s document lines and a document’s ledger are cards below 640 px (the 560 px panel), not only below 480 px', async (t) => {
  const fs = await import('fs');
  const classOf = (file: string, test: string) => {
    const src = fs.readFileSync(path.join(root, 'ui/src', file), 'utf8');
    const at = src.indexOf(`data-test="${test}"`);
    const open = src.lastIndexOf('<table', at);
    return /class="([^"]*)"/.exec(src.slice(open, at))?.[1] ?? '';
  };
  t.deepEqual(
    [
      classOf('components/DocumentContent.vue', 'lines'),
      classOf('pages/DocumentPage.vue', 'doc-ledger'),
    ],
    ['tbl tbl-cards tbl-cards-wide', 'tbl tbl-cards tbl-cards-wide'],
    'both take the 639 px cards'
  );
});
