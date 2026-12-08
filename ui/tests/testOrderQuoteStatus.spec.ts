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
 * - v2 (lead, team/task/75/LEAD-v1-review.md): "Ordered" only for a
 *   confirmed order; a quote whose live orders are all drafts reads "Order
 *   drafted: SO-…" (the view's `orderedAsStatus`). The quote page lists the
 *   orders made from it (name, date, state). A quote with nothing made from
 *   it reads "None yet", and the "Open" tab asks the view for those
 *   (invoiced=false, ordered=false). A state badge wraps only between words.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;

function mocks(
  lang: Lang,
  view: (route: string, query?: Record<string, unknown>) => unknown
) {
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
      api: {
        view: async (
          _tk: string,
          route: string,
          query?: Record<string, unknown>
        ) => view(route, query),
      },
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

const order = (name: string, status = 'confirmed', state = 'open') => ({
  name,
  date: '2026-05-02',
  grandTotal: '600.00',
  status,
  state,
});
const invoice = (name: string, status = 'Submitted') => ({
  name,
  date: '2026-05-03',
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
  orderedAsStatus: null,
  orderedMore: 0,
  ...extra,
});
const quotes = [
  quote('SQUOT-1001', {
    orders: [order('SO-1001')],
    orderedAs: 'SO-1001',
    orderedAsStatus: 'confirmed',
  }),
  quote('SQUOT-1002', {
    orders: [
      order('SO-1002', 'cancelled', 'cancelled'),
      order('SO-1003'),
      order('SO-1004', 'draft'),
      order('SO-1005', 'confirmed', 'to bill'),
    ],
    orderedAs: 'SO-1005',
    orderedAsStatus: 'confirmed',
    orderedMore: 2,
  }),
  quote('SQUOT-1003'),
  // Its only order cancelled: not ordered.
  quote('SQUOT-1004', { orders: [order('SO-1006', 'cancelled', 'cancelled')] }),
  // v2: its only live order a draft: "Order drafted".
  quote('SQUOT-1005', {
    orders: [order('SO-1007', 'draft')],
    orderedAs: 'SO-1007',
    orderedAsStatus: 'draft',
  }),
  // v3 (verdict-v2 note 1): its only invoice cancelled: under Open, and
  // the row says so: none yet, no cancelled invoice listed.
  quote('SQUOT-1006', { invoices: [invoice('SINV-1001', 'Cancelled')] }),
  // A cancelled and a live invoice: only the live one listed.
  quote('SQUOT-1007', {
    invoices: [invoice('SINV-1002', 'Cancelled'), invoice('SINV-1003')],
  }),
];
/** The quote view for one of the quotes above. */
const quoteView = (q: Record<string, unknown>) => ({
  quote: {
    ...q,
    currency: 'USD',
    items: [],
    netTotal: '600.00',
    taxes: [],
    terms: null,
    priceList: null,
    postsToLedger: false,
  },
});
/** A view query without its unset keys. */
const given = (q?: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(q ?? {}).filter(([, v]) => v !== undefined)
  );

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
    drafted: 'Order drafted: SO-1007',
    none: 'None yet',
    tabs: ['All', 'Open', 'Not invoiced', 'Invoiced'],
    ordersTitle: 'Orders made from this quote',
    orderStates: ['Cancelled', 'Not delivered', 'Draft', 'To bill'],
    open: 'Not delivered',
    openPurchase: 'Not received',
    toBill: 'To bill',
  },
  vi: {
    one: 'Đã đặt hàng: SO-1001',
    more: 'Đã đặt hàng: SO-1005 và 2 đơn khác',
    drafted: 'Đã lập nháp đơn hàng: SO-1007',
    none: 'Chưa có',
    tabs: ['Tất cả', 'Đang mở', 'Chưa lập hóa đơn', 'Đã lập hóa đơn'],
    ordersTitle: 'Đơn hàng lập từ báo giá này',
    orderStates: ['Đã hủy', 'Chưa giao', 'Nháp', 'Chờ lập hóa đơn'],
    open: 'Chưa giao',
    openPurchase: 'Chưa nhận hàng',
    toBill: 'Chờ lập hóa đơn',
  },
  pl: {
    one: 'Zamówiono: SO-1001',
    more: 'Zamówiono: SO-1005 i jeszcze 2',
    drafted: 'Szkic zamówienia: SO-1007',
    none: 'Jeszcze nic',
    tabs: ['Wszystkie', 'Otwarte', 'Bez faktury', 'Zafakturowane'],
    ordersTitle: 'Zamówienia utworzone z tej oferty',
    orderStates: ['Anulowane', 'Nie wydano', 'Szkic', 'Do zafakturowania'],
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
      [
        'SQUOT-1001',
        'SQUOT-1002',
        'SQUOT-1003',
        'SQUOT-1004',
        'SQUOT-1005',
        'SQUOT-1006',
        'SQUOT-1007',
      ].map((n) =>
        squash(textOf(cell(n) ?? ({ kind: 'text', text: '' } as TestNode)))
      ),
      [w.one, w.more, w.none, w.none, w.drafted, w.none, 'SINV-1003'],
      'ordered: the order named; several: and N more; nothing made, or only cancelled orders or invoices: none yet; only a draft order: order drafted; a cancelled invoice is not listed'
    );
    t.deepEqual(
      links(cell('SQUOT-1007')),
      [['SINV-1003', '/doc/SalesInvoice/SINV-1003']],
      'the live invoice, linked'
    );
    t.deepEqual(
      [
        links(cell('SQUOT-1001')),
        links(cell('SQUOT-1002')),
        links(cell('SQUOT-1005')),
      ],
      [
        [['SO-1001', '/orders/SO-1001']],
        [['SO-1005', '/orders/SO-1005']],
        [['SO-1007', '/orders/SO-1007']],
      ],
      'the order is a link to its page, drafted or confirmed'
    );
    page.unmount();
    t.end();
  });

  test(`#75 ${lang}: a quote's page says which order it became, linked`, async (t) => {
    const page = await mountPage(path.join(pages, 'QuoteDetail.vue'), {
      route: '/quotes/SQUOT-1002',
      props: { name: 'SQUOT-1002' },
      mocks: mocks(lang, () => quoteView(quotes[1])),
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
    // v2 (S4 1): "and 2 more" leads somewhere: the orders made from it,
    // each with its date and state, linked.
    const card = page.one('quote-orders');
    t.equal(
      squash(
        textOf(
          allNodes(card ?? page.root).find((n) => n.tag === 'h2') ?? page.root
        )
      ),
      words[lang].ordersTitle,
      'a card: the orders made from this quote'
    );
    t.deepEqual(
      page
        .byTest('quote-order')
        .map((r) => [
          links(r),
          squash(
            textOf(
              allNodes(r).find(
                (n) => n.props['data-test'] === 'quote-order-state'
              ) ?? ({ kind: 'text', text: '' } as TestNode)
            )
          ),
        ]),
      [
        [[['SO-1002', '/orders/SO-1002']], words[lang].orderStates[0]],
        [[['SO-1003', '/orders/SO-1003']], words[lang].orderStates[1]],
        [[['SO-1004', '/orders/SO-1004']], words[lang].orderStates[2]],
        [[['SO-1005', '/orders/SO-1005']], words[lang].orderStates[3]],
      ],
      'each order linked, oldest first, with its state as the orders list words it'
    );
    t.ok(
      page.byTest('quote-order').every((r) => /2026/.test(textOf(r))),
      'each with its date'
    );
    page.unmount();
    t.end();
  });

  test(`#75 v2 ${lang}: a quote whose only live order is a draft reads "Order drafted"`, async (t) => {
    const page = await mountPage(path.join(pages, 'QuoteDetail.vue'), {
      route: '/quotes/SQUOT-1005',
      props: { name: 'SQUOT-1005' },
      mocks: mocks(lang, () => quoteView(quotes[4])),
    });
    t.deepEqual(
      [page.text('quote-outcome'), links(page.one('quote-outcome'))],
      [words[lang].drafted, [['SO-1007', '/orders/SO-1007']]],
      'order drafted, linked'
    );
    page.unmount();
    t.end();
  });

  test(`#75 v2 ${lang}: the quotes tabs: all, open (nothing made from it), not invoiced, invoiced`, async (t) => {
    const asked: Record<string, unknown>[] = [];
    const page = await mountPage(path.join(pages, 'Quotes.vue'), {
      route: '/quotes',
      mocks: mocks(lang, (_route, query) => {
        asked.push(given(query));
        return { quotes: { count: 0, truncated: false, quotes: [] } };
      }),
    });
    const tabs = allNodes(page.root).filter(
      (n) => typeof n.props['data-filter'] === 'string'
    );
    t.deepEqual(
      tabs.map((n) => [n.props['data-filter'], squash(textOf(n))]),
      [
        ['all', words[lang].tabs[0]],
        ['open', words[lang].tabs[1]],
        ['notInvoiced', words[lang].tabs[2]],
        ['invoiced', words[lang].tabs[3]],
      ],
      'four tabs, in this order'
    );
    for (const show of ['open', 'notInvoiced', 'invoiced']) {
      await page.push(`/quotes?show=${show}`);
    }
    t.deepEqual(
      asked,
      [
        { limit: '500' },
        { invoiced: 'false', ordered: 'false', limit: '500' },
        { invoiced: 'false', limit: '500' },
        { invoiced: 'true', limit: '500' },
      ],
      'open asks for quotes with no invoice and no order; not invoiced, for no invoice'
    );
    page.unmount();
    t.end();
  });

  test(`#75 ${lang}: an order with goods and nothing shipped reads "not delivered"; services only, "to bill"`, async (t) => {
    const row = (
      name: string,
      schemaName: string,
      state: string,
      status = 'confirmed'
    ) => ({
      schemaName,
      name,
      party: 'Sample Party',
      date: '2026-05-01',
      expectedDate: null,
      status,
      state,
      currency: 'USD',
      grandTotal: '600.00',
      lines: [
        { orderItem: 'x', item: 'Sample', ordered: 1, toDeliver: 1, toBill: 1 },
      ],
    });
    const stateOf = async (side: 'sales' | 'purchase', rows: unknown[]) => {
      const page = await mountPage(path.join(pages, 'Orders.vue'), {
        route: side === 'purchase' ? '/orders?side=purchase' : '/orders',
        mocks: mocks(lang, () => ({
          orders: { filter: 'open', count: rows.length, orders: rows },
        })),
      });
      const out = page.byTest('order-row').map((r) => [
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
        row('SO-2003', 'SalesOrder', 'open', 'draft'),
      ]),
      [
        ['SO-2001', w.open],
        ['SO-2002', w.toBill],
        ['SO-2003', w.orderStates[2]],
      ],
      "sales: goods, nothing shipped: not delivered; services only: to bill; a draft: the app's word for a draft"
    );
    t.deepEqual(
      await stateOf('purchase', [row('PO-2001', 'PurchaseOrder', 'open')]),
      [['PO-2001', w.openPurchase]],
      'purchase: goods, nothing received: not received'
    );
    t.end();
  });
}

test('#75 v2 (S3 1): a badge wraps between words, never inside one', (t) => {
  // overflow-wrap anywhere lets a table squeeze a badge's column below its
  // longest word ("Do zafakturo / wania" at 1024); break-word breaks a word
  // only when it can't fit on a line of its own, so the State column takes
  // the badge's longest word (as Card and Dialog already do for tables).
  const css = fs.readFileSync(
    path.resolve(__dirname, '../src/components/ui/Badge.vue'),
    'utf8'
  );
  const rule = /\.ui-badge \{([^}]*)\}/.exec(css)?.[1] ?? '';
  t.deepEqual(
    [...rule.matchAll(/overflow-wrap:\s*([\w-]+)/g)].map((m) => m[1]),
    ['break-word'],
    'the badge: overflow-wrap break-word'
  );
  t.end();
});

test('#75 v3 (S3): the orders list is cards up to 767 px, so Polish states never scroll it sideways', async (t) => {
  // tbl-cards-wide (cards up to 639) left 641-~710 px scrolling sideways in
  // Polish: the State column can't shrink below "zafakturowania".
  const page = await mountPage(path.join(pages, 'Orders.vue'), {
    route: '/orders',
    mocks: mocks('pl', () => ({
      orders: {
        filter: 'open',
        count: 1,
        orders: [
          {
            schemaName: 'SalesOrder',
            name: 'SO-3001',
            party: 'Sample Party',
            date: '2026-05-01',
            expectedDate: null,
            status: 'confirmed',
            state: 'to bill',
            currency: 'USD',
            grandTotal: '600.00',
            lines: [],
          },
        ],
      },
    })),
  });
  const cls = String(page.one('orders-table')?.props.class ?? '').split(/\s+/);
  t.deepEqual(
    ['tbl', 'tbl-cards', 'tbl-cards-md', 'tbl-cards-wide'].map((c) =>
      cls.includes(c)
    ),
    [true, true, true, false],
    'tbl-cards-md, not tbl-cards-wide'
  );
  page.unmount();
  t.end();
});

test("#75 v3 (S4 1): an order's draft and a draft made from an order use the app's word for a draft", (t) => {
  for (const l of LANGUAGES) {
    const m = l.messages;
    t.deepEqual(
      [m['orders.status.draft'], m['orders.made.draft']],
      [m['docStatus.Draft'], m['docStatus.Draft']],
      `${l.code}: ${m['docStatus.Draft']}`
    );
  }
  t.end();
});

test('#75: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});
