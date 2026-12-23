/**
 * Issue 332: a page that reads only the first documents says how many there
 * are in all, and that not all are shown; a tax template says why it can't be
 * changed. Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { LANGUAGES, translate, translateCount } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
const flat = (n: Parameters<typeof textOf>[0] | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const mocks = (answer: object) => ({
  'lib/useApi': {
    api: { view: async () => answer },
    token: () => 'synthetic-token',
    handleError: String,
  },
});
const codes = LANGUAGES.map((l) => l.code);
type Lang = typeof codes[number];

const order = (i: number) => ({
  schemaName: 'SalesOrder',
  name: `SO-${1001 + i}`,
  party: 'Sample Party',
  date: '2026-05-01',
  expectedDate: null,
  status: 'draft',
  state: null,
  currency: 'USD',
  grandTotal: '600.00',
  lines: [],
});
const quote = (i: number) => ({
  name: `SQ-${1001 + i}`,
  status: 'draft',
  party: 'Sample Party',
  date: '2026-05-01',
  grandTotal: '600.00',
  invoices: [],
  orderedAs: null,
  orderedAsStatus: null,
  orderedMore: 0,
});
const lead = (i: number) => ({
  name: `Sample Lead ${1001 + i}`,
  status: 'Open',
  email: null,
  mobile: null,
  customer: null,
});
const LISTS = [
  {
    file: 'Orders.vue',
    route: '/orders?show=all',
    key: 'orders.count',
    note: 'orders-cut',
    of: (n: number, count: number) => ({
      orders: { filter: 'all', count, orders: rows(n, order) },
    }),
  },
  {
    file: 'Quotes.vue',
    route: '/quotes',
    key: 'quotes.count',
    note: 'quotes-truncated',
    of: (n: number, count: number) => ({
      quotes: { count, truncated: count > n, quotes: rows(n, quote) },
    }),
  },
  {
    file: 'Contacts.vue',
    route: '/contacts?tab=leads',
    key: 'contacts.leadCount',
    note: 'leads-cut',
    of: (n: number, count: number) => ({
      leads: { count, truncated: count > n, leads: rows(n, lead) },
    }),
  },
];
const rows = <T>(n: number, f: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => f(i));

test('setup: the pages compile afresh', (t) => {
  forgetCompiled();
  t.end();
});

for (const l of LISTS)
  test(`332: ${l.file}: the count is of all, and a cut list says so`, async (t) => {
    for (const lang of codes) {
      session.lang = lang as Lang;
      for (const [n, count] of [
        [30, 620],
        [30, 30],
      ]) {
        const p = await mountPage(path.join(pages, l.file), {
          route: l.route,
          mocks: mocks(l.of(n, count)),
        });
        await waitFor(() => p.byTest('pager-count').length > 0);
        t.ok(
          flat(p.one('pager-count')).startsWith(
            translateCount(lang as Lang, l.key, count)
          ),
          `${lang}: ${flat(p.one('pager-count'))}`
        );
        const said = flat(p.one(l.note));
        const words =
          l.note === 'quotes-truncated'
            ? translate(lang as Lang, 'quotes.truncated', { count: n })
            : translate(lang as Lang, 'list.cut', { shown: n, count });
        t.equal(said, count > n ? words : '', `${lang}: ${said || 'no note'}`);
        p.unmount();
      }
    }
    session.lang = 'en';
    t.end();
  });

const used = (over: object) => ({
  taxTemplates: {
    templates: [
      {
        name: 'Tax 10',
        totalRate: 10,
        details: [{ account: 'Sales Tax', rate: 10 }],
        usedBy: rows(50, (i) => ({
          schemaName: 'SalesInvoice',
          name: `SINV-${1001 + i}`,
          status: 'draft',
        })),
        documentCount: 54,
        lineCount: 55,
        defaultFor: [],
        frozen: true,
        frozenBy: 'posted',
        reserved: false,
        ...over,
      },
    ],
  },
  history: [],
});
const taxes = async (over: object) => {
  const p = await mountPage(path.join(pages, 'TaxTemplates.vue'), {
    route: '/tax-templates',
    mocks: mocks(used(over)),
  });
  await waitFor(() => p.byTest('tax-open').length > 0);
  await p.click('tax-open');
  const out = {
    page: flat(p.root),
    badge: flat(p.one('tax-frozen')),
    cut: flat(p.one('tax-used-cut')),
    listed: allNodes(p.root).filter((n) =>
      String(n.props.href ?? '').includes('SINV-')
    ).length,
  };
  p.unmount();
  return out;
};

test('332: Tax templates: the full number, the cut list and the reason', async (t) => {
  for (const lang of codes) {
    session.lang = lang as Lang;
    const say = (key: string, args?: Record<string, string | number>) =>
      translate(lang as Lang, key, args);
    const cut = await taxes({});
    t.ok(
      cut.page.includes(say('tax.usedBy', { count: 54, lines: 55 })),
      `${lang}: 54 documents`
    );
    t.deepEqual(
      [cut.listed, cut.cut],
      [50, say('list.cut', { shown: 50, count: 54 })],
      `${lang}: ${cut.cut}`
    );
    const seen = new Set<string>();
    for (const frozenBy of ['posted', 'order', 'document']) {
      const { badge, cut: note } = await taxes({ frozenBy, documentCount: 50 });
      t.equal(badge, say(`tax.frozen.${frozenBy}`), `${lang}: ${badge}`);
      t.equal(note, '', `${lang}: all 50 are listed`);
      seen.add(badge);
    }
    t.equal(seen.size, 3, `${lang}: three reasons, three sentences`);
    const free = await taxes({
      usedBy: [],
      documentCount: 0,
      lineCount: 0,
      frozen: false,
      frozenBy: null,
    });
    t.deepEqual([free.badge, free.cut], ['', ''], `${lang}: used by none`);
  }
  session.lang = 'en';
  t.end();
});
