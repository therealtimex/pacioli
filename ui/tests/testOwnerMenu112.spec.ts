/**
 * Task vn12 piece 7 (issues 112, 116): the menu of a household business's,
 * a landlord's and a micro-enterprise's owner has no chart of accounts, and
 * nothing is lost: every page of today's menu is in the new one or on the
 * page for the accountant. Rendered (#58 style), synthetic data only.
 */
import path from 'path';
import test from 'tape';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const root = path.resolve(__dirname, '..', '..');
const src = path.join(root, 'ui/src');
const navBar = path.join(src, 'components/NavBar.vue');
const reports = path.join(src, 'pages/Reports.vue');
const lists = path.join(src, 'pages/Lists.vue');
/**
 * Issue 284: a page's title brings the line that its figures may be old, and
 * that one the API, whose module imports the router and so every page.
 */
const mocks = {
  'lib/useApi': { api: {}, token: () => 'k', handleError: String },
};

const nodes = (n: TestNode | null | undefined) => (n ? allNodes(n) : []);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const hrefs = (n: TestNode | null | undefined) =>
  nodes(n)
    .filter((x) => x.tag === 'a')
    .map((x) => String(x.props.href));
const navOf = (n: TestNode) =>
  nodes(n)
    .filter((x) => x.props['data-nav'])
    .map((x) => [String(x.props['data-nav']), String(x.props.href)]);

type Who = { role?: string; credential?: string };
async function as(type: string | null, who: Who = {}, country = 'Vietnam') {
  const ses = await import('../src/lib/session');
  ses.signIn('approver-sample', 'Sample Owner');
  ses.session.lang = 'en';
  ses.session.role = (who.role ?? 'approver') as never;
  ses.session.credential = (who.credential ?? null) as never;
  ses.session.companyView = {
    companyName: 'Sample (sample)',
    currency: country === 'Vietnam' ? 'VND' : 'USD',
    country,
    organizationType: type,
  } as never;
  return ses;
}
/** Every address the menu reaches: its sections, their pages, the two
 * section pages (Lists, and Reports or the accountant's). */
async function reached() {
  const bar = await mountPage(navBar, { route: '/' });
  const out = new Set<string>();
  const sections = navOf(bar.root);
  for (const [, to] of sections) {
    out.add(to);
    await bar.push(to);
    for (const h of hrefs(bar.one('subnav'))) out.add(h);
  }
  bar.unmount();
  for (const [file, route] of [
    [reports, '/reports'],
    [lists, '/lists'],
  ] as const) {
    const p = await mountPage(file, { route, mocks });
    for (const h of hrefs(p.byTest('section-page')[0])) out.add(h);
    p.unmount();
  }
  return out;
}
const KINDS = ['household', 'landlord', 'micro'] as const;

test('vn12 piece 7: every page of the full menu is in the owner’s menu or on the accountant’s page, for a household, a landlord and a micro-enterprise', async (t) => {
  const nav = await import('../src/lib/nav');
  for (const kind of KINDS) {
    for (const credential of ['owner', 'APC-0001']) {
      const ses = await as(kind, { credential });
      const own = await reached();
      // The same company and sign-in with the menu every other type has: the
      // links' own conditions (a household's, no CIT, the owner's pages).
      const full = await fullMenu(kind, credential);
      t.ok(full.size > 25, `${kind} ${credential}: the full menu was read`);
      t.deepEqual(
        [...full].filter((to) => !own.has(to)),
        [],
        `${kind} ${credential}: nothing is lost`
      );
      // Issue 247: a named approver's menu has Settings too (This device,
      // every sign-in's page: lib/credentials pageMayOpen); a link into its
      // rows stays the owner's (the links' rule, `shown`).
      t.deepEqual(
        [...own].filter((to) => !full.has(to)),
        credential === 'owner'
          ? ['/overdue?side=payable']
          : ['/overdue?side=payable', '/settings'],
        `${kind} ${credential}: only Overdue's suppliers are new${
          credential === 'owner' ? '' : ', and Settings (issue 247)'
        }`
      );
      ses.session.credential = null as never;
    }
  }
  t.equal(nav.hasOwnerMenu(), true, 'the last company has the owner’s menu');
  t.end();

  async function fullMenu(kind: string, credential: string) {
    await as(kind, { credential });
    const { useNav, GROUPS } = nav;
    const { createMemoryHistory, createRouter } = await import('vue-router');
    const { createSSRApp, h } = await import('vue');
    const { renderToString } = await import('vue/server-renderer');
    const { APP_ROUTES } = await import('../gallery/routes');
    const routes = APP_ROUTES.map(([p, name]) => ({
      path: p,
      name,
      component: { template: '<i />' },
    }));
    const out = new Set<string>();
    const router = createRouter({ history: createMemoryHistory(), routes });
    const app = createSSRApp({
      setup() {
        const { shown } = useNav();
        for (const l of shown(GROUPS.flatMap((g) => g.children ?? [g])))
          out.add(l.to);
        for (const l of shown(GROUPS)) out.add(l.to);
        return () => h('i');
      },
    });
    app.use(router);
    await renderToString(app);
    return out;
  }
});

test('vn12 piece 7: the sections of each owner’s menu, their own page in it, and no page with account numbers', async (t) => {
  const seen: Record<string, unknown> = {};
  const under: Record<string, unknown> = {};
  for (const kind of KINDS) {
    await as(kind);
    const bar = await mountPage(navBar, { route: '/' });
    seen[kind] = navOf(bar.root)
      .map(([k]) => k)
      .slice(7, -4);
    const sub: string[][] = [];
    for (const at of ['/vat-return', '/books', '/pit-return', '/month-end']) {
      await bar.push(at);
      sub.push(hrefs(bar.one('subnav')));
    }
    under[kind] = sub;
    bar.unmount();
  }
  t.deepEqual(seen, {
    household: ['nav.household', 'nav.monthEnd', 'nav.accountant'],
    landlord: ['nav.landlord', 'nav.monthEnd', 'nav.accountant'],
    micro: ['nav.books', 'nav.tax', 'nav.monthEnd', 'nav.accountant'],
  });
  // Issue 237 round 3: the control findings page beside Closing.
  const month = ['/month-end', '/control-findings', '/assets'];
  // Product/UX: no Tax section for a household; its taxes are on its page.
  const house = ['/household', '/books', '/pit-return'];
  const tax = [
    '/vat-return',
    '/revenue-tax',
    '/cit-quarters',
    '/cit-return',
    '/pit-return',
  ];
  t.deepEqual(under, {
    household: [[], house, house, month],
    landlord: [[], [], [], month],
    micro: [tax, ['/books', '/forms'], tax, month],
  });
  t.end();
});

test('vn12 piece 7, issue 236 round 3: Collections is under Sales (its customer pages too), Overdue’s suppliers under Purchases, its customers on the accountant’s page', async (t) => {
  await as('micro');
  const bar = await mountPage(navBar, { route: '/collections' });
  const open = () =>
    nodes(bar.root)
      .filter((x) => String(x.props.class ?? '').includes('nav-link-open'))
      .map((x) => String(x.props['data-nav']));
  const current = () =>
    nodes(bar.root)
      .filter((x) => x.tag === 'a' && x.props['aria-current'] === 'page')
      .map((x) => String(x.props.href));
  const seen = [[open(), current()]];
  for (const to of [
    '/collections/Kh%C3%A1ch%20A',
    '/overdue?side=payable',
    '/overdue',
    '/dimensions',
  ]) {
    await bar.push(to);
    seen.push([open(), current()]);
  }
  bar.unmount();
  t.deepEqual(seen, [
    [['nav.sales'], ['/collections']],
    // A customer's page: Collections stays the current link.
    [['nav.sales'], ['/collections']],
    [['nav.purchases'], ['/overdue?side=payable']],
    // The customers' Overdue as any page on the accountant's page.
    [[], []],
    [[], []],
  ]);
  t.end();
});

test('vn12 piece 7: Reports’ address is the accountant’s page for these owners, and Reports for a viewer and every other type', async (t) => {
  const seen: Record<string, unknown> = {};
  for (const [name, type, who, country] of [
    ['household', 'household', {}, 'Vietnam'],
    ['micro', 'micro', {}, 'Vietnam'],
    ['micro approver', 'micro', { credential: 'APC-0001' }, 'Vietnam'],
    ['micro viewer', 'micro', { role: 'viewer' }, 'Vietnam'],
    ['tt133', 'tt133', {}, 'Vietnam'],
    ['cooperative', 'cooperative', {}, 'Vietnam'],
    ['c-corp', 'c-corp', {}, 'United States'],
  ] as const) {
    await as(type, who as Who, country);
    const page = await mountPage(reports, { route: '/reports', mocks });
    const bar = await mountPage(navBar, { route: '/' });
    seen[name] = [
      flat(nodes(page.root).find((n) => n.tag === 'h1')),
      navOf(bar.root).some(([k]) => k === 'nav.reports'),
      /person who checks your books/.test(flat(page.root)),
    ];
    page.unmount();
    bar.unmount();
  }
  const acc = ['For your accountant', false, true];
  const rep = ['Reports', true, false];
  t.deepEqual(seen, {
    household: acc,
    micro: acc,
    'micro approver': acc,
    'micro viewer': rep,
    tt133: rep,
    cooperative: rep,
    'c-corp': rep,
  });
  t.end();
});

test('vn12 piece 7: the link back goes where the page sits in the owner’s menu', async (t) => {
  const nav = await import('../src/lib/nav');
  const at = async (type: string, ...paths: string[]) => {
    await as(type);
    return paths.map((p) => {
      const b = nav.backFrom(p);
      return b && [b.to, b.label];
    });
  };
  const acc = ['/reports', 'For your accountant'];
  const own = ['/household', 'Household books and tax'];
  t.deepEqual(
    await at(
      'micro',
      '/tb',
      '/pl',
      '/books',
      '/forms',
      '/vat-return',
      '/cit-return'
    ),
    [
      acc,
      acc,
      null,
      ['/books', 'Books and forms'],
      null,
      ['/vat-return', 'Tax'],
    ]
  );
  t.deepEqual(
    await at('household', '/household', '/books', '/vat-return', '/pit-return'),
    [null, own, acc, own]
  );
  t.deepEqual(await at('tt133', '/tb', '/books'), [
    ['/reports', 'Reports'],
    ['/reports', 'Reports'],
  ]);
  t.end();
});

test('vn12 piece 7: every page on the accountant’s page is under a heading, with one line, in every language', async (t) => {
  const problems: string[] = [];
  for (const kind of KINDS) {
    const ses = await as(kind);
    for (const { code, messages } of LANGUAGES) {
      ses.session.lang = code as never;
      const page = await mountPage(reports, { route: '/reports', mocks });
      await settle();
      // The section's links (the header's "New journal entry" button, Product/UX
      // follow-up, has no line of its own).
      for (const a of nodes(page.root).filter(
        (n) => n.tag === 'a' && n.props['data-test'] === 'section-link'
      )) {
        const about = nodes(a).find((n) =>
          String(n.props.class ?? '').includes('section-link-about')
        );
        if (!flat(about) || /^nav\./.test(flat(about)))
          problems.push(`${kind} ${code} ${String(a.props.href)}: no line`);
      }
      for (const k of [
        'nav.accountant',
        'accountant.intro',
        'nav.books',
        'nav.tax',
        'nav.group.booksTax',
      ])
        if (!(messages as Record<string, string>)[k])
          problems.push(`${code} ${k}: no word`);
      page.unmount();
    }
    ses.session.lang = 'en';
  }
  t.deepEqual(problems, []);
  t.end();
});
