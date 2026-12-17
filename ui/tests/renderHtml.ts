/**
 * #77 G2 (lead, task 77): the app's rendered HTML, to prove that pulling
 * a piece of a page out into a component (App.vue → AppShell.vue,
 * Till.vue → till/PayFields.vue) leaves what the page draws byte for byte
 * the same. Not a spec: run it on the commit before and the commit after,
 * and diff the two outputs.
 *
 *   scripts/runner.sh ui/tests/renderHtml.ts > before.html   (at the base)
 *   scripts/runner.sh ui/tests/renderHtml.ts > after.html    (at the head)
 *   diff before.html after.html && echo identical
 *
 * Each case is the page mounted as the rendered tests mount it (sfc.ts
 * mountPage: the app's routes, the API answered with synthetic data), at a
 * window of 390 and of 1280 px (matchMedia answers for that width), and
 * printed as HTML: every element, attribute and text, the dialogs drawn on
 * <body> included. Handlers (functions) aren't attributes and are left out.
 */
import path from 'path';
import * as focusHeading from '../src/lib/focusHeading';
import { ApiError } from '../src/lib/api';
import { allNodes, mountPage, noop, settle, testBody } from './sfc';
import type { TestNode } from './sfc';

const src = path.resolve(__dirname, '../src');
const WIDTHS = [390, 1280];

/* ------------------------------ the page as HTML ------------------------------ */

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function attr(v: unknown): string | null {
  if (typeof v === 'function' || v === undefined || v === null) return null;
  if (Array.isArray(v) && v.some((x) => typeof x === 'function')) return null;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function html(n: TestNode, depth = 0): string {
  const pad = '  '.repeat(depth);
  if (n.kind === 'text') return n.text.trim() ? `${pad}${esc(n.text)}\n` : '';
  if (n.kind === 'comment') return `${pad}<!--${n.text}-->\n`;
  const attrs = Object.keys(n.props)
    .sort()
    .flatMap((k) => {
      const v = attr(n.props[k]);
      return v === null ? [] : [` ${k}="${esc(v).replace(/"/g, '&quot;')}"`];
    })
    .join('');
  const style = (n as unknown as { style: Record<string, string> }).style;
  const inline = Object.keys(style ?? {}).length
    ? ` [style]="${esc(JSON.stringify(style))}"`
    : '';
  return `${pad}<${n.tag}${attrs}${inline}>\n${n.children
    .map((c) => html(c, depth + 1))
    .join('')}${pad}</${n.tag}>\n`;
}

/* ------------------------------ the window ------------------------------ */

const g = globalThis as unknown as Record<string, unknown>;
if (typeof g.navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  };
}

/** A window this wide: matchMedia answers min-width/max-width queries. */
function windowOf(width: number, storage: Storage) {
  return {
    innerWidth: width,
    localStorage: storage,
    sessionStorage: memoryStorage(),
    location: { reload: noop, search: '', hash: '' },
    addEventListener: noop,
    removeEventListener: noop,
    matchMedia: (q: string) => {
      const min = /min-width:\s*(\d+)px/.exec(q);
      const max = /max-width:\s*(\d+)px/.exec(q);
      const matches = min
        ? width >= Number(min[1])
        : max
        ? width <= Number(max[1])
        : false;
      return {
        matches,
        media: q,
        addEventListener: noop,
        removeEventListener: noop,
      };
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ses =
  require('../src/lib/session') as typeof import('../src/lib/session');

/* ------------------------------ the shell (App.vue) ------------------------------ */

const company = {
  name: 'Larkspur Coffee Roasters (sample)',
  currency: 'USD',
  timeZone: 'America/Los_Angeles',
};

interface ShellCase {
  name: string;
  route: string;
  /** Sign in (or not) and set the session before mounting. */
  setup: () => void;
  waiting?: number | null;
  newer?: boolean;
  hidden?: boolean;
  /** Click Menu once mounted (the panel below 1024, or bring back the sidebar). */
  menu?: boolean;
  lang?: 'en' | 'vi' | 'pl';
}

const SHELL: ShellCase[] = [
  { name: 'signed out', route: '/signin', setup: () => ses.signOut() },
  {
    name: 'owner',
    route: '/',
    waiting: 3,
    setup: () =>
      ses.signIn('owner-sample', 'Sample Owner', 'approver', null, 'owner'),
  },
  {
    name: 'owner, nothing waiting, pl',
    route: '/pl',
    waiting: 0,
    lang: 'pl',
    setup: () =>
      ses.signIn('owner-sample', 'Sample Owner', 'approver', null, 'owner'),
  },
  {
    name: 'owner, sidebar hidden',
    route: '/tb',
    waiting: 12,
    hidden: true,
    setup: () =>
      ses.signIn('owner-sample', 'Sample Owner', 'approver', null, 'owner'),
  },
  {
    name: 'owner, Menu pressed',
    route: '/',
    waiting: 3,
    menu: true,
    setup: () =>
      ses.signIn('owner-sample', 'Sample Owner', 'approver', null, 'owner'),
  },
  {
    name: 'owner, a newer build',
    route: '/',
    waiting: 1,
    newer: true,
    setup: () =>
      ses.signIn('owner-sample', 'Sample Owner', 'approver', null, 'owner'),
  },
  {
    name: 'owner, the zone loading',
    route: '/',
    setup: () => {
      ses.signIn('owner-sample', 'Sample Owner', 'approver', null, 'owner');
      ses.session.zoneLoading = true;
    },
  },
  {
    name: 'cashier',
    route: '/till',
    setup: () =>
      ses.signIn('cashier-sample', 'Sample Cashier', 'cashier', {
        id: 'sample-login',
        fullName: 'Sample Cashier',
      } as never),
  },
  {
    name: 'viewer',
    route: '/',
    setup: () =>
      ses.signIn('viewer-sample', 'Sample Viewer', 'viewer', null, 'APC-0001'),
  },
  {
    name: 'named approver',
    route: '/',
    waiting: 2,
    setup: () =>
      ses.signIn(
        'named-sample',
        'Sample Approver',
        'approver',
        null,
        'APC-0002'
      ),
  },
];

async function shell(c: ShellCase, width: number): Promise<string> {
  const storage = memoryStorage();
  if (c.hidden) storage.setItem('pacioli.ui.sidebar', 'hidden');
  g.window = windowOf(width, storage);
  c.setup();
  ses.setLang(c.lang ?? 'en');
  if (ses.session.token) ses.session.company = { ...company } as never;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const waiting = require('../src/lib/waiting') as {
    waiting: { count: number | null };
  };
  const mocks = {
    'lib/useApi': {
      api: {
        waitingCount: () => Promise.resolve(c.waiting ?? 0),
        onApprovalsChanged: () => () => undefined,
        session: () => Promise.resolve({}),
        companies: () => Promise.resolve({ companies: [] }),
        view: () => Promise.resolve({}),
      },
      token: () => ses.session.token ?? '',
      handleError: String,
    },
    'lib/companyLoad': { loadCompany: () => Promise.resolve(undefined) },
    'lib/build': {
      checkBuild: () => Promise.resolve(undefined),
      build: { newer: Boolean(c.newer) },
    },
  };
  const page = await mountPage(path.join(src, 'App.vue'), {
    route: c.route,
    mocks,
  });
  try {
    if (c.menu) {
      await page.click('menu-button');
      await settle();
    }
    return (
      html(page.root) +
      allNodes(testBody)
        .slice(1)
        .map((n) => html(n))
        .join('')
    );
  } finally {
    page.unmount();
    waiting.waiting.count = null;
  }
}

/* ------------------------------ the till (Till.vue) ------------------------------ */

const till = {
  name: 'Sample till',
  location: null,
  customer: 'Sample walk-in',
  cashAccount: 'Cash',
  currency: 'USD',
  denominations: ['100', '20', '10', '5', '1', '0.25'],
  methods: [
    { name: 'Card', type: 'Bank', account: 'Card clearing' },
    { name: 'Cash', type: 'Cash', account: 'Cash' },
    { name: 'Transfer', type: 'Bank', account: 'Bank' },
  ],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '200.00',
  cashOutAccounts: [],
  openSession: 'TILL-0077',
  waitingSession: null,
};
const openSession = {
  name: 'TILL-0077',
  status: 'open',
  cashier: 'Sample Cashier',
  cashierLogin: 'sample-login',
  openedAt: '2026-06-10T10:00:00Z',
  currency: 'USD',
  sales: [],
};
const item = {
  item: 'Sample beans 250 g',
  itemName: 'Sample beans 250 g',
  unit: null,
  rate: '14.50',
  available: null,
};
const priced = {
  lines: [
    {
      item: item.item,
      quantity: 1,
      rate: '14.50',
      discount: '0.00',
      amount: '14.50',
      pricingRule: null,
    },
  ],
  netTotal: '14.50',
  discountTotal: '0.00',
  taxTotal: '1.16',
  coupon: null,
  loyalty: null,
  grandTotal: '15.66',
};

type Fire = (n: TestNode | undefined, ev: string, arg: object) => void;
const fire: Fire = (n, ev, arg) => {
  const h = n?.props[ev];
  for (const fn of (Array.isArray(h) ? h : [h]) as unknown[])
    if (typeof fn === 'function') (fn as (a: object) => unknown)(arg);
};

interface TillCase {
  name: string;
  /** Typed into each payment field, by method; null: not priced yet. */
  paid: Record<string, string> | null;
  /** Press "the rest" on this method's row. */
  rest?: string;
  /** #97: press another method's button (it opens with the rest) first. */
  other?: string;
  /** #97: press the first quick cash amount. */
  quick?: boolean;
  /** #97: then press Sale: recorded (the done line) or refused. */
  sell?: 'ok' | 'refused';
  /** Issue 77: the till lets rates and discounts be typed. */
  editable?: boolean;
  /** Issue 77: stop at the search results, two found. */
  search?: boolean;
  /** Issue 77: a quantity that can't be sold, then Total. */
  quantity?: string;
}
const TILL: TillCase[] = [
  // Issue 77: the scan field and the cart.
  { name: 'search results', paid: null, search: true },
  { name: 'rates and discounts typed', paid: {}, editable: true },
  { name: 'a quantity to fix', paid: {}, quantity: '0' },
  { name: 'a line in the cart, not priced', paid: null },
  { name: 'priced, nothing paid', paid: {} },
  { name: 'cash short', paid: { Cash: '10' } },
  { name: 'cash with change', paid: { Cash: '20' } },
  { name: 'card over the total', paid: { Card: '20' } },
  { name: 'not an amount', paid: { Cash: 'abc' } },
  { name: 'card, then the rest in cash', paid: { Card: '5' }, rest: 'Cash' },
  // #97 (task 77 v2): the till's selling half.
  { name: 'a quick cash amount', paid: {}, quick: true },
  { name: 'another method: card', paid: {}, other: 'Card' },
  {
    name: 'card over, from another method',
    paid: { Card: '20' },
    other: 'Card',
  },
  { name: 'sold: the done line', paid: { Cash: '20' }, sell: 'ok' },
  { name: 'refused', paid: { Cash: '20' }, sell: 'refused' },
];

/** What the server answers a sale (sample). */
const saleResult = {
  invoice: 'SINV-0077',
  payments: [{ name: 'PAY-0077', method: 'Cash', amount: '15.66' }],
  shipment: null,
  change: '4.34',
  receipt: {
    pdf: '',
    number: 'SINV-0077',
    session: 'TILL-0077',
    till: 'Sample till',
    at: '2026-06-10T10:05:00Z',
    customer: 'Sample walk-in',
    currency: 'USD',
    lines: [],
    netTotal: '14.50',
    discountTotal: '0.00',
    taxTotal: '1.16',
    grandTotal: '15.66',
    payments: [{ method: 'Cash', amount: '20.00' }],
    change: '4.34',
    loyaltyRedeemed: null,
    isReturn: false,
    vatInvoiceFollows: false,
  },
};

async function tillPage(c: TillCase, width: number): Promise<string> {
  g.window = windowOf(width, memoryStorage());
  ses.signIn('cashier-sample', 'Sample Cashier', 'cashier', {
    id: 'sample-login',
    fullName: 'Sample Cashier',
  } as never);
  ses.setLang('en');
  ses.session.companyView = null;
  const doc = g.document as Document | undefined;
  const page = await mountPage(path.join(src, 'pages/Till.vue'), {
    route: '/till',
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/useApi': {
        api: {
          view: (_tk: string, route: string) =>
            Promise.resolve(
              route === 'tills'
                ? {
                    tills: [
                      c.editable
                        ? {
                            ...till,
                            canChangeRate: true,
                            canEditDiscount: true,
                          }
                        : till,
                    ],
                  }
                : route === 'till-items'
                ? {
                    items: c.search
                      ? [
                          { ...item, available: 12, unit: 'Unit' },
                          { ...item, item: 'Two', itemName: 'Sample two' },
                        ]
                      : [item],
                  }
                : { session: openSession }
            ),
          till: {
            price: () => Promise.resolve({ priced }),
            // Still a rejection, never a throw (it was async).
            sale: () =>
              c.sell === 'refused'
                ? Promise.reject(
                    new ApiError(409, 'SAMPLE_REFUSED', 'Refused (sample)')
                  )
                : Promise.resolve({ sale: saleResult }),
          },
        },
        token: () => 'synthetic-token',
        handleError: String,
      },
    },
  });
  const d = (g.document ?? doc) as Document;
  // Restored below as it was, unbound.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalGet = d.getElementById;
  d.getElementById = (() => ({
    focus: noop,
    setAttribute: noop,
    removeAttribute: noop,
  })) as never;
  try {
    const scan = page.where('id', 'till-scan')[0];
    if (c.search) {
      fire(scan, 'onInput', { target: { value: 'sample' } });
      await new Promise((done) => setTimeout(done, 300));
      await settle();
      const found = html(page.root);
      page.unmount();
      return found;
    }
    fire(scan, 'onInput', { target: { value: '400123' } });
    await settle();
    fire(scan, 'onKeydown', { key: 'Enter', preventDefault: noop });
    await settle();
    if (c.quantity) {
      fire(page.where('data-test', 'till-qty')[0], 'onInput', {
        target: { value: c.quantity },
      });
      await settle();
    }
    if (c.paid) {
      await page.click('till-price');
      if (c.other) {
        const button = page
          .where('data-method', c.other)
          .find((n) => n.props['data-test'] === 'till-pay-other');
        fire(button, 'onClick', { preventDefault: noop });
        await settle();
      }
      if (c.quick) {
        await page.click('till-quick');
        await settle();
      }
      for (const [m, v] of Object.entries(c.paid)) {
        // The amount field (#97: the method's button has data-method too).
        const input = page
          .where('data-method', m)
          .find((n) => n.props['data-test'] === 'till-pay');
        fire(input, 'onInput', { target: { value: v } });
        await settle();
      }
      if (c.rest) {
        const input = page
          .where('data-method', c.rest)
          .find((n) => n.props['data-test'] === 'till-pay');
        // The row's second child is its "the rest" button.
        const row = input?.parent?.parent;
        const button = row?.children.find((x) => x.tag === 'button');
        fire(button, 'onClick', { preventDefault: noop });
        await settle();
      }
      if (c.sell) {
        await page.click('till-sell');
        for (let i = 0; i < 5; i++) await settle();
      }
    }
    return (
      html(page.root) +
      allNodes(testBody)
        .slice(1)
        .map((n) => html(n))
        .join('')
    );
  } finally {
    d.getElementById = originalGet;
    page.unmount();
  }
}

/* ------------------------------ run ------------------------------ */

async function main() {
  const out: string[] = [];
  for (const width of WIDTHS) {
    for (const c of SHELL)
      out.push(`===== shell: ${c.name} @ ${width}\n${await shell(c, width)}`);
    for (const c of TILL)
      out.push(`===== till: ${c.name} @ ${width}\n${await tillPage(c, width)}`);
  }
  ses.signOut();
  process.stdout.write(out.join(''));
  // Pages leave timers (polls); the output is complete.
  process.exit(0);
}

main().catch((err) => {
  // This script's own failure, on stderr.
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
