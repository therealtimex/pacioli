/**
 * Issue 388: the notice that names invoices whose sums at each VAT rate, or
 * line of business, are wrong: on the VAT lists, a household's tax and its
 * return. Attention, before the figures, each invoice a link. Synthetic.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  RETURNS_NEXT,
  RETURNS_UNDER,
} from '../gallery/sample/householdReturns';
import {
  LEFTOVER_SALES,
  LEFTOVER_YEAR,
  TAX_CARD_LEFTOVER,
} from '../gallery/sample/householdTax';
import { allNodes, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const TOKEN = 'synthetic-owner-key';

function signIn(lang: Lang) {
  const g = globalThis as Any;
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en', clipboard: { writeText: async () => {} } },
    });
  g.window ??= {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
  };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const s =
    require('../src/lib/session') as typeof import('../src/lib/session');
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Sample', currency: 'VND' },
    companyView: {
      companyName: 'Sample',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'household',
    },
  });
}

const mocks = (view: Any = {}) => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: { view: async () => view },
    token: () => TOKEN,
    handleError: (e: unknown) => String(e),
  },
});

const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();
const order = (root: TestNode, test: string) =>
  allNodes(root).findIndex((n) => n.props?.['data-test'] === test);
/** The notice's sentence, and the documents that it links. */
function said(page: Any) {
  const notice = page.one('leftover-invoices') as TestNode | null;
  return {
    text: notice ? flat(notice) : '',
    links: notice
      ? allNodes(notice).flatMap((n) => (n.props?.href ? [n.props.href] : []))
      : [],
  };
}
const linked = (schemaName: string) =>
  LEFTOVER_SALES.invoices.map((name) => `/doc/${schemaName}/${name}`);

test('issue 388: a household\u2019s tax and return name the sales, with links', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const its = LEFTOVER_SALES.words[lang as 'en'];
    const card = await mountPage(
      path.join(src, 'components/HouseholdTaxCard.vue'),
      {
        props: {
          card: TAX_CARD_LEFTOVER,
          status: 'revenuePercent',
          canEdit: true,
        },
        mocks: mocks(),
      }
    );
    t.ok(said(card).text.startsWith(its), `${lang}: the tax card says it`);
    t.deepEqual(said(card).links, linked('SalesInvoice'), 'each a link');
    t.ok(
      order(card.root, 'leftover-invoices') <
        order(card.root, 'household-tax-summary'),
      'before the first figure'
    );
    t.ok(
      order(card.root, 'household-tax-quarter') <
        order(card.root, 'leftover-invoices'),
      'after the choice of the quarter'
    );
    t.equal(flat(card.root).split(its).length, 2, 'once on the card');
    card.unmount();

    const opened = RETURNS_NEXT.opened as Any;
    const ret = await mountPage(
      path.join(src, 'components/HouseholdReturnsCard.vue'),
      {
        route: '/household',
        props: {
          card: {
            ...RETURNS_NEXT,
            opened: { ...opened, notes: [...opened.notes, LEFTOVER_SALES] },
          },
          canEdit: true,
        },
        mocks: mocks(),
      }
    );
    t.ok(said(ret).text.startsWith(its), `${lang}: the return says it`);
    t.deepEqual(said(ret).links, linked('SalesInvoice'));
    t.ok(
      order(ret.root, 'leftover-invoices') <
        order(ret.root, 'household-returns-cnkd'),
      'before its table'
    );
    t.equal(flat(ret.root).split(its).length, 2, 'once on the return');
    ret.unmount();

    const under = RETURNS_UNDER.opened!;
    const year = await mountPage(
      path.join(src, 'components/HouseholdReturnsCard.vue'),
      {
        route: '/household',
        props: {
          card: {
            ...RETURNS_UNDER,
            opened: { ...under, notes: [LEFTOVER_YEAR, ...under.notes] },
          },
          canEdit: true,
        },
        mocks: mocks(),
      }
    );
    const own = LEFTOVER_YEAR.words[lang as 'en'];
    t.ok(said(year).text.startsWith(own), `${lang}: so does the notice`);
    t.deepEqual(said(year).links, linked('SalesInvoice'));
    t.ok(
      order(year.root, 'leftover-invoices') <
        order(year.root, 'household-returns-tkn'),
      'before its table'
    );
    t.equal(flat(year.root).split(own).length, 2, 'once on the notice');
    year.unmount();
  }
  t.end();
});

test('issue 388: the VAT lists name the invoices of their own side', async (t) => {
  for (const kind of ['sales', 'purchase']) {
    signIn('en');
    const page = await mountPage(path.join(src, 'pages/Vat.vue'), {
      route: `/vat?kind=${kind}`,
      mocks: mocks({
        vatInvoices: {
          kind,
          fromDate: '2026-08-01',
          toDate: '2026-08-31',
          currency: 'VND',
          vatAccounts: ['33311'],
          rows: [
            {
              invoice: LEFTOVER_SALES.invoices[0],
              date: '2026-08-03',
              invoiceSeries: null,
              invoiceNumber: null,
              invoiceDate: null,
              party: 'Sample',
              taxId: null,
              isReturn: false,
              rate: '10',
              net: '1000000',
              vat: '100000',
            },
          ],
          byRate: [],
          total: { invoices: 1, net: '1000000', vat: '100000' },
          leftoverDiscounts: { note: '', invoices: LEFTOVER_SALES.invoices },
        },
      }),
    });
    const words = LANGUAGES.find((l) => l.code === 'en')!.messages as Any;
    t.ok(said(page).text.startsWith(words['vat.leftover']), kind);
    t.deepEqual(
      said(page).links,
      linked(kind === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice')
    );
    t.ok(
      order(page.root, 'leftover-invoices') < order(page.root, 'vat-rates'),
      'before the table'
    );
    page.unmount();
  }
  t.end();
});

test('issue 388: the sample has the server\u2019s words', (t) => {
  const server = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/leftoverDiscounts.ts'),
    'utf8'
  );
  for (const its of Object.values(LEFTOVER_SALES.words))
    t.ok(server.includes(its), its.slice(0, 40));
  t.end();
});
