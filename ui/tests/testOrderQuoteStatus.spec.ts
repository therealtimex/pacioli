/**
 * #75 (task 75, S1; lead's decisions in team/task/75/brief.md): order and
 * quote status words, rendered from the pages with the views mocked, on
 * synthetic data only.
 * - A quote that became an order reads "Ordered: SO-…", linked to the
 *   order; several live orders: the one the view names (`orderedAs`) and
 *   "and N more" (`orderedMore`). A quote with neither reads "Not invoiced".
 * - An order with goods and nothing shipped (state `open`) reads "Not
 *   delivered" ("Not received" on the purchase side); a services-only order
 *   reads "To bill" (agent-dev's state, master a02b3c7f).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;

function mocks(lang: Lang, view: (route: string) => unknown) {
  // The real session singleton, restored at the end (as testTillWait does):
  // a partial session mock could stay bound in cached SFC modules.
  if (!sharedSession) {
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
      addedNavigator = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    savedSession = { ...sharedSession.session };
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Sample owner',
    lang,
    companyView: null,
  });
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { checkBuild: async () => undefined },
    'lib/useApi': {
      api: { view: async (_tk: string, route: string) => view(route) },
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

const order = (name: string, status = 'confirmed') => ({
  name,
  date: '2026-05-02',
  grandTotal: '600.00',
  status,
});
const quote = (
  name: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> => ({
  name,
  status: 'Draft',
  party: 'Sample Customer',
  date: '2026-05-01',
  grandTotal: '600.00',
  invoices: [],
  orders: [],
  orderedAs: null,
  orderedMore: 0,
  ...extra,
});
const quotes = [
  quote('SQUOT-1001', {
    orders: [order('SO-1001')],
    orderedAs: 'SO-1001',
  }),
  quote('SQUOT-1002', {
    orders: [
      order('SO-1002', 'cancelled'),
      order('SO-1003'),
      order('SO-1004', 'draft'),
      order('SO-1005'),
    ],
    orderedAs: 'SO-1005',
    orderedMore: 2,
  }),
  quote('SQUOT-1003'),
  // Its only order cancelled: not ordered.
  quote('SQUOT-1004', { orders: [order('SO-1006', 'cancelled')] }),
];

/** The links in a node, as [text, href]. */
const links = (n: TestNode | null) =>
  n
    ? allNodes(n)
        .filter((x) => x.tag === 'a')
        .map((x) => [textOf(x).trim(), String(x.props.href ?? '')])
    : [];
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

const words = {
  en: {
    one: 'Ordered: SO-1001',
    more: 'Ordered: SO-1005 and 2 more',
    none: 'Not invoiced',
    open: 'Not delivered',
    openPurchase: 'Not received',
    toBill: 'To bill',
  },
  vi: {
    one: 'Đã đặt hàng: SO-1001',
    more: 'Đã đặt hàng: SO-1005 và 2 đơn khác',
    none: 'Chưa lập hóa đơn',
    open: 'Chưa giao',
    openPurchase: 'Chưa nhận hàng',
    toBill: 'Chờ lập hóa đơn',
  },
  pl: {
    one: 'Zamówiono: SO-1001',
    more: 'Zamówiono: SO-1005 i jeszcze 2',
    none: 'Bez faktury',
    open: 'Nie wydano',
    openPurchase: 'Nie przyjęto',
    toBill: 'Do zafakturowania',
  },
} as const;

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#75 ${lang}: the quotes list says which order a quote became, linked`, async (t) => {
    const page = await mountPage(path.join(pages, 'Quotes.vue'), {
      route: '/quotes',
      mocks: mocks(lang, () => ({
        quotes: { count: quotes.length, truncated: false, quotes },
      })),
    });
    const row = (name: string) =>
      allNodes(page.root).find((n) => n.props['data-quote'] === name) ?? null;
    const cell = (name: string) => {
      const r = row(name);
      const c = r
        ? allNodes(r).find((n) => n.props['data-test'] === 'quote-outcome')
        : undefined;
      return c ?? null;
    };
    const w = words[lang];
    t.deepEqual(
      ['SQUOT-1001', 'SQUOT-1002', 'SQUOT-1003', 'SQUOT-1004'].map((n) =>
        squash(textOf(cell(n) ?? ({ kind: 'text', text: '' } as TestNode)))
      ),
      [w.one, w.more, w.none, w.none],
      'ordered: the order named; several: and N more; none or only cancelled: not invoiced'
    );
    t.deepEqual(
      [links(cell('SQUOT-1001')), links(cell('SQUOT-1002'))],
      [[['SO-1001', '/orders/SO-1001']], [['SO-1005', '/orders/SO-1005']]],
      'the order is a link to its page'
    );
    page.unmount();
    t.end();
  });

  test(`#75 ${lang}: a quote's page says which order it became, linked`, async (t) => {
    const page = await mountPage(path.join(pages, 'QuoteDetail.vue'), {
      route: '/quotes/SQUOT-1002',
      props: { name: 'SQUOT-1002' },
      mocks: mocks(lang, () => ({
        quote: {
          ...quotes[1],
          currency: 'USD',
          items: [],
          netTotal: '600.00',
          taxes: [],
          terms: null,
          priceList: null,
          postsToLedger: false,
        },
      })),
    });
    t.equal(
      page.text('quote-outcome'),
      words[lang].more,
      'the order named, and N more'
    );
    t.deepEqual(
      links(page.one('quote-outcome')),
      [['SO-1005', '/orders/SO-1005']],
      'linked to the order'
    );
    page.unmount();
    t.end();
  });

  test(`#75 ${lang}: an order with goods and nothing shipped reads "not delivered"; services only, "to bill"`, async (t) => {
    const row = (name: string, schemaName: string, state: string) => ({
      schemaName,
      name,
      party: 'Sample Party',
      date: '2026-05-01',
      expectedDate: null,
      status: 'confirmed',
      state,
      currency: 'USD',
      grandTotal: '600.00',
      lines: [{ orderItem: 'x', item: 'Sample', ordered: 1, toDeliver: 1, toBill: 1 }],
    });
    const stateOf = async (side: 'sales' | 'purchase', rows: unknown[]) => {
      const page = await mountPage(path.join(pages, 'Orders.vue'), {
        route: side === 'purchase' ? '/orders?side=purchase' : '/orders',
        mocks: mocks(lang, () => ({
          orders: { filter: 'open', count: rows.length, orders: rows },
        })),
      });
      const out = page
        .byTest('order-row')
        .map((r) => [
          r.props['data-order'],
          squash(
            allNodes(r)
              .filter((n) => n.props['data-test'] === 'order-state')
              .map(textOf)
              .join(' ')
          ),
        ]);
      page.unmount();
      return out;
    };
    const w = words[lang];
    t.deepEqual(
      await stateOf('sales', [
        row('SO-2001', 'SalesOrder', 'open'),
        row('SO-2002', 'SalesOrder', 'to bill'),
      ]),
      [
        ['SO-2001', w.open],
        ['SO-2002', w.toBill],
      ],
      'sales: goods, nothing shipped: not delivered; services only: to bill'
    );
    t.deepEqual(
      await stateOf('purchase', [row('PO-2001', 'PurchaseOrder', 'open')]),
      [['PO-2001', w.openPurchase]],
      'purchase: goods, nothing received: not received'
    );
    t.end();
  });
}

test('#75: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});
