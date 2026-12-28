/**
 * G3 S6 (#77, D1 and D3): Reports and Lists open a page of their own that
 * lists their pages under short headings, in place of a long list under
 * them in the menu; every item in the menu has its icon. Rendered (#58
 * style), synthetic companies only.
 */
import path from 'path';
import test from 'tape';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

const root = path.resolve(__dirname, '..', '..');
const src = path.join(root, 'ui/src');
const navBar = path.join(src, 'components/NavBar.vue');
const sectionPage = path.join(src, 'components/SectionPage.vue');
/**
 * Issue 284: a page's title brings the line that its figures may be old, and
 * that one the API, whose module imports the router and so every page.
 */
const mocks = {
  'lib/useApi': { api: {}, token: () => 'k', handleError: String },
};

const words = (code: string) =>
  LANGUAGES.find((l) => l.code === code)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const hrefs = (n: TestNode | null | undefined) =>
  (n ? allNodes(n) : [])
    .filter((x) => x.tag === 'a')
    .map((x) => String(x.props.href));
const byClass = (n: TestNode, cls: string) =>
  allNodes(n).filter((x) => String(x.props.class ?? '').includes(cls));

/** A synthetic company of each kind the check covers. */
const COMPANIES = {
  vn: {
    companyName: 'Công ty TNHH Mẫu (sample)',
    currency: 'VND',
    country: 'Vietnam',
    organizationType: 'tt133',
  },
  us: {
    companyName: 'Sample Goods Inc. (sample)',
    currency: 'USD',
    country: 'United States',
    organizationType: 'c-corp',
  },
  // task w1215b (g3 v8 S4): a US nonprofit, on the nonprofit pack.
  usNonprofit: {
    companyName: 'Sample Players (sample)',
    currency: 'USD',
    country: 'United States',
    organizationType: 'nonprofit',
    reportingPack: 'us-nonprofit',
  },
};

async function asOwnerOf(company: keyof typeof COMPANIES) {
  const ses = await import('../src/lib/session');
  ses.signIn('approver-sample', 'Sample Owner');
  ses.session.lang = 'en';
  ses.session.companyView = { ...COMPANIES[company] } as never;
  return ses;
}

test('G3 S6: every page Reports and Lists list is under a heading on their page, with one line on what it shows, in every language', async (t) => {
  const nav = await import('../src/lib/nav');
  const pages = nav.GROUPS.filter((g) => g.page);
  t.deepEqual(
    pages.map((g) => [g.key, g.to]),
    [
      ['nav.reports', '/reports'],
      ['nav.lists', '/lists'],
    ],
    'Reports and Lists, and only they, open a page of their own'
  );
  const problems: string[] = [];
  for (const g of pages) {
    const parts = nav.SECTION_PARTS[g.key].map((p) => p.key);
    for (const l of g.children ?? []) {
      if (!l.part || !parts.includes(l.part))
        problems.push(`${l.to}: no heading on its page`);
      for (const code of ['en', 'vi', 'pl'])
        if (!l.about || !words(code)[l.about])
          problems.push(`${l.to}: no line in ${code}`);
    }
    for (const p of nav.SECTION_PARTS[g.key]) {
      if (!(g.children ?? []).some((l) => l.part === p.key))
        problems.push(`${g.key} ${p.key}: a heading with no page`);
      for (const code of ['en', 'vi', 'pl'])
        if (!words(code)[p.title])
          problems.push(`${p.title}: no word in ${code}`);
    }
  }
  t.deepEqual(problems, [], 'no page is left off its section’s page');
  t.end();
});

test('G3 S6: the section pages list what the menu listed, under their headings, for a Vietnamese and a US company', async (t) => {
  const seen: Record<string, unknown> = {};
  for (const company of ['vn', 'us', 'usNonprofit'] as const) {
    await asOwnerOf(company);
    for (const [route, section] of [
      ['/reports', 'nav.reports'],
      ['/lists', 'nav.lists'],
    ]) {
      const page = await mountPage(sectionPage, {
        route,
        mocks,
        props: { section },
      });
      seen[`${company} ${route}`] = page.byTest('section-page')[0]
        ? allNodes(page.root)
            .filter((n) => n.props['data-part'])
            .map((n) => [String(n.props['data-part']), hrefs(n)])
        : null;
      page.unmount();
    }
  }
  const lists = [
    // Issue 236 round 3: Collections beside Overdue.
    ['people', ['/contacts', '/collections', '/overdue']],
    ['selling', ['/prices', '/pricing', '/loyalty']],
    ['accounts', ['/tax-templates', '/group-accounts', '/dimensions']],
    ['imports', ['/csv-imports']],
  ];
  t.deepEqual(
    seen,
    {
      'vn /reports': [
        ['statements', ['/pl', '/bs', '/cf', '/equity']],
        ['ledgers', ['/tb', '/gl', '/books']],
        [
          'tax',
          [
            '/forms',
            '/vat',
            '/vat-return',
            '/purchase-vat',
            '/contractor-return',
            '/contractor-tax',
            '/pit-return',
            '/cit-quarters',
            '/cit-return',
            '/related-parties',
          ],
        ],
        ['planning', ['/budgets', '/budgets/projects']],
      ],
      'vn /lists': lists,
      'us /reports': [
        ['statements', ['/pl', '/bs', '/cf', '/equity']],
        ['ledgers', ['/tb', '/gl']],
        ['tax', ['/vat', '/form-1120', '/payroll-taxes', '/form-1099']],
        ['planning', ['/budgets', '/budgets/projects']],
      ],
      'us /lists': lists,
      'usNonprofit /reports': [
        ['statements', ['/pl', '/bs', '/cf', '/equity']],
        ['ledgers', ['/tb', '/gl']],
        ['tax', ['/forms', '/vat', '/payroll-taxes', '/form-1099']],
        ['planning', ['/budgets', '/budgets/projects']],
        ['giving', ['/donors', '/restrictions']],
      ],
      'usNonprofit /lists': lists,
    },
    'Vietnam: its books and returns; a US C corporation: Form 1120 and payroll taxes, no donors (task w1215b); a US nonprofit: donors and donor restrictions; a heading with nothing under it is left out'
  );
  // A link reads as its menu name, then its line.
  await asOwnerOf('vn');
  const page = await mountPage(sectionPage, {
    route: '/reports',
    mocks,
    props: { section: 'nav.reports' },
  });
  const pl = allNodes(page.root).find(
    (n) => n.tag === 'a' && n.props.href === '/pl'
  )!;
  const en = words('en');
  t.deepEqual(
    [
      flat(byClass(pl, 'section-link-name')[0]),
      flat(byClass(pl, 'section-link-about')[0]),
      flat(pl),
      flat(byClass(page.root, 'section-part-title')[0]),
    ],
    [
      en['nav.profitAndLoss'],
      en['nav.about.profitAndLoss'],
      `${en['nav.profitAndLoss']} ${en['nav.about.profitAndLoss']}`,
      en['nav.part.statements'],
    ],
    'the menu’s name, then one line, read with a space between; the heading names its group'
  );
  t.ok(
    allNodes(page.root)
      .filter((n) => n.props['data-part'])
      .every((n) =>
        allNodes(n).some(
          (h) =>
            h.tag === 'h2' &&
            h.props.id &&
            h.props.id === n.props['aria-labelledby']
        )
      ),
    'each group is a region named by its heading (h2, under the page’s h1)'
  );
  page.unmount();
  t.end();
});

test('G3 S6: in the menu, Reports and Lists are one link each, current on their page and on every page they list; Sales keeps its pages under it', async (t) => {
  const ses = await asOwnerOf('vn');
  const list = await mountPage(navBar, { route: '/' });
  const currentOf = (href: string) =>
    allNodes(list.root).find((n) => n.tag === 'a' && n.props.href === href)
      ?.props['aria-current'] ?? null;
  const seen: unknown[] = [];
  try {
    for (const at of [
      '/approvals',
      '/reports',
      '/pl',
      '/budgets/projects',
      '/lists',
      '/overdue',
      '/statement?party=Sample%20Customer',
      '/leads/LEAD-0001',
      '/quotes',
    ]) {
      await list.push(at);
      const sub = list.byTest('subnav')[0];
      seen.push([
        at,
        currentOf('/reports'),
        currentOf('/lists'),
        sub ? [String(sub.props['aria-label']), hrefs(sub)] : null,
      ]);
    }
  } finally {
    list.unmount();
  }
  const en = words('en');
  t.deepEqual(
    seen,
    [
      ['/approvals', null, null, null],
      ['/reports', 'page', null, null],
      ['/pl', 'true', null, null],
      ['/budgets/projects', 'true', null, null],
      ['/lists', null, 'page', null],
      ['/overdue', null, 'true', null],
      ['/statement?party=Sample%20Customer', null, 'true', null],
      ['/leads/LEAD-0001', null, 'true', null],
      [
        '/quotes',
        null,
        null,
        [
          en['nav.sales'],
          ['/quotes', '/orders', '/new/sales-invoice', '/einvoices'],
        ],
      ],
    ],
    'nothing under Reports or Lists; "page" on their own page, "true" on a page they list (a statement and a lead too); Sales lists its pages (a Vietnamese company’s e-invoices too)'
  );
  ses.signOut();
  t.end();
});

test('G3 S6 (D1): every item in the menu has its icon, before its name', async (t) => {
  await asOwnerOf('vn');
  const list = await mountPage(navBar, { route: '/approvals' });
  const items = allNodes(list.root).filter(
    (n) => n.tag === 'a' && n.props['data-nav']
  );
  t.deepEqual(
    items.map((n) => {
      const icon = allNodes(n).find((x) => x.tag === 'svg');
      return [
        String(n.props['data-nav']),
        icon ? String(icon.props['data-icon']) : null,
        // The icon first, then the name.
        n.children.filter((c) => c.kind === 'element')[0]?.tag ?? null,
      ];
    }),
    [
      ['nav.home', 'house', 'svg'],
      ['nav.approvals', 'seal-check', 'svg'],
      ['nav.sales', 'receipt', 'svg'],
      ['nav.purchases', 'shopping-cart', 'svg'],
      ['nav.till', 'cash-register', 'svg'],
      ['nav.bank', 'bank', 'svg'],
      ['nav.stock', 'package', 'svg'],
      ['nav.reports', 'chart-bar', 'svg'],
      ['nav.monthEnd', 'calendar-check', 'svg'],
      ['nav.lists', 'address-book', 'svg'],
      ['nav.activity', 'robot', 'svg'],
      ['nav.settings', 'gear', 'svg'],
      ['nav.companies', 'buildings', 'svg'],
    ],
    'Home house, Approvals seal-check, Sales receipt, Purchases shopping-cart, Till cash-register, Bank bank, Stock package, Reports chart-bar, Month end calendar-check, Lists address-book, Agent activity robot, Settings gear, Companies buildings'
  );
  t.ok(
    items.every((n) =>
      allNodes(n).some(
        (x) => x.tag === 'svg' && x.props['aria-hidden'] === 'true'
      )
    ),
    'each icon is hidden from screen readers: the name says it'
  );
  list.unmount();
  t.end();
});

test('G3 S6: Reports’ and Lists’ pages: a heading and a line, then their links, in each language', async (t) => {
  const ses = await asOwnerOf('vn');
  const seen: unknown[] = [];
  for (const lang of ['en', 'vi', 'pl'] as const) {
    ses.session.lang = lang;
    for (const [file, route, intro, key] of [
      ['Reports.vue', '/reports', 'reports.intro', 'nav.reports'],
      ['Lists.vue', '/lists', 'lists.intro', 'nav.lists'],
    ]) {
      const page = await mountPage(path.join(src, 'pages', file), {
        route,
        mocks,
      });
      const h1 = allNodes(page.root).filter((n) => n.tag === 'h1');
      seen.push([
        lang,
        file,
        h1.length,
        flat(h1[0]) === words(lang)[key],
        flat(page.root).includes(words(lang)[intro]),
        page.byTest('section-link').length > 0,
      ]);
      page.unmount();
    }
  }
  ses.session.lang = 'en';
  t.deepEqual(
    seen,
    (['en', 'vi', 'pl'] as const).flatMap((lang) => [
      [lang, 'Reports.vue', 1, true, true, true],
      [lang, 'Lists.vue', 1, true, true, true],
    ]),
    'one h1, the section’s name; its line; its links'
  );
  ses.signOut();
  t.end();
});
