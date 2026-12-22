/**
 * Task vn12 (issue 116, piece 4): Tax on revenue, a micro-enterprise's VAT
 * and CIT as a % of revenue, on the server's own answer for a synthetic
 * company (ui/gallery/sample/revenueTax.ts), the server mocked:
 * - each tax's result first with what it leaves out; what only the owner can
 *   know right under it, outside any fold; nothing that recommends a method;
 * - a row for each kind with its lines and rate; revenue to sort with its
 *   amount and no tax; no column for a tax that isn't on revenue;
 * - the owner's form: last year's kinds said as such, a reason needed, what
 *   is sent, and the figures read again; nobody else gets its button;
 * - in the menu for a micro-enterprise only, and reached from the VAT return.
 */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import { bookAmount } from '../src/lib/accountingBooks';
import { amt } from '../src/lib/format';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { VIEWER_PAGES } from '../src/lib/credentials';
import type { RevenueTaxView } from '../src/lib/revenueTax';
import {
  KINDS_OF_YEARS,
  REVENUE_TAX_GROUPS,
  REVENUE_TAX_Q4,
} from '../gallery/sample/revenueTax';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAGE = path.resolve(__dirname, '../src/pages/RevenueTax.vue');
const NAV = path.resolve(__dirname, '../src/components/NavBar.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

function signedIn(
  lang: Lang = 'en',
  organizationType = 'micro',
  who: 'owner' | 'named' = 'owner'
) {
  const g = globalThis as Any;
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en', clipboard: { writeText: async () => {} } },
    });
  if (!('window' in g))
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const s =
    require('../src/lib/session') as typeof import('../src/lib/session');
  if (who === 'named')
    s.signIn('synthetic-named', 'Người Duyệt Mẫu', 'approver', null, 'APR-1');
  else s.signIn(OWNER_TOKEN, 'Chủ DN Mẫu', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'DN Siêu Nhỏ Mẫu', currency: 'VND' },
    companyView: {
      companyName: 'DN Siêu Nhỏ Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const money = (v: string) => amt(v, 'VND').replace(/\s+/g, ' ');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let reads: { name: string; query: Any }[] = [];
let posts: Any[] = [];
async function page(answer: RevenueTaxView, route = '/revenue-tax') {
  reads = [];
  posts = [];
  const p = await mountPage(PAGE, {
    route,
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          view: async (_t: string, name: string, query: Any = {}) => {
            reads.push({ name, query });
            return { microRevenueTax: answer };
          },
          setApprovalSettings: async (_t: string, body: Any) => {
            posts.push(body);
            return {
              settings: {},
              microBusinessKindsRequest: {
                year: body.microBusinessKinds.year,
                changed: true,
                actionId: 'APA-0116',
              },
            };
          },
        },
        token: () => OWNER_TOKEN,
        handleError: (e: unknown) => String((e as Error).message ?? e),
      },
    },
  });
  for (let i = 0; i < 6; i++) await settle(2);
  return p;
}

const within = (n: TestNode | null, test: string): boolean => {
  for (let x = n; x; x = x.parent)
    if (x.tag === test || x.props['data-test'] === test) return true;
  return false;
};
const set = (n: TestNode | undefined, value: string) => {
  for (const key of ['onInput', 'onChange', 'onUpdate:modelValue']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onUpdate:modelValue' ? value : { target: { value } }
        );
  }
};

test('Tax on revenue: the results first, what they leave out, the owner’s conditions in the open', async (t) => {
  signedIn();
  const p = await page(REVENUE_TAX_Q4);
  const results = p.text('revenue-tax-results');
  t.ok(
    results.includes(money('4480000.00')) &&
      results.includes(money('2210000.00')),
    'VAT 4,480,000 and CIT 2,210,000, as worked out by hand'
  );
  t.equal(
    flat(p.byTest('page-back')[0]),
    '← Tax',
    'issue 169: its header goes back to Tax, the menu section it is in'
  );
  const [vat, cit] = p.byTest('revenue-tax-without').map(flat);
  t.equal(
    vat,
    'Without revenue still to sort, Insurance, lottery agent',
    'VAT leaves out the unsorted revenue and the agents'
  );
  t.equal(cit, 'Without revenue still to sort', 'CIT only the unsorted');
  const conditions = p.one('revenue-tax-conditions');
  t.ok(
    flat(conditions).includes('3 billion') &&
      flat(conditions).includes('can’t determine its costs'),
    'both conditions are there'
  );
  t.notOk(within(conditions, 'details'), 'not in a fold');
  t.ok(
    p.before('revenue-tax-results', 'revenue-tax-conditions') &&
      p.before('revenue-tax-conditions', 'revenue-tax-table'),
    'between the result and the table'
  );
  t.deepEqual(
    p.byTest('revenue-tax-row').map((r) => r.props['data-kind']),
    [
      'goods',
      'services',
      'leasing',
      'agents',
      'production',
      'digital',
      'other',
    ],
    'a row for each kind'
  );
  const agents = flat(
    p.byTest('revenue-tax-row').find((r) => r.props['data-kind'] === 'agents')
  );
  t.ok(
    agents.includes('no figure yet') && agents.includes(money('320000.00')),
    'agents: a few words for the VAT, and their CIT'
  );
  t.ok(
    flat(
      p.one('revenue-tax-notes')!.children.filter((n) => n.tag === 'li')[0]
    ).includes('until an accountant confirms'),
    'why there is no VAT: the first note under the table'
  );
  const law = flat(p.one('revenue-tax-law'));
  t.ok(
    law.includes('Insurance, lottery agent: Corporate income tax 4%'),
    'the laws: agents have no VAT rate there either'
  );
  const sort = p.byTest('revenue-tax-to-sort').map(flat);
  t.ok(
    sort[0].includes('Ngành mới') &&
      sort[0].includes(money('3700000.00')) &&
      sort[0].includes('not worked out') &&
      sort[1].startsWith('Items with no business line'),
    'revenue to sort, with its amount and no tax'
  );
  const all = flat(p.root).toLowerCase();
  for (const w of ['household', 'recommend', 'cheaper', 'you should'])
    t.notOk(all.includes(w), `never says "${w}"`);
  p.unmount();
  t.end();
});

test('Tax on revenue: a card per tax group; only the taxes on revenue; a return goes by its sale’s year', async (t) => {
  signedIn('vi');
  const p = await page(REVENUE_TAX_GROUPS);
  const cards = p.byTest('revenue-tax-card');
  t.deepEqual(
    cards.map((c) => c.props['data-group']),
    [1, 3, 4],
    'the three groups in order'
  );
  const heads = p
    .byTest('revenue-tax-table')
    .map((x) => flat(x.children.find((c) => c.tag === 'thead')));
  t.ok(heads[0].includes('Thuế GTGT') && heads[0].includes('Thuế TNDN'));
  t.notOk(heads[1].includes('GTGT'), 'group 3: no VAT column');
  t.ok(flat(cards[1]).includes('trả lại của lần bán năm 2027'));
  t.ok(
    flat(cards[1]).includes(money('90000.00')),
    'financial income beside the figure'
  );
  t.equal(
    flat(
      allNodes(cards[1]).find(
        (n) => n.props['data-test'] === 'revenue-tax-without'
      )
    ),
    'Chưa gồm doanh thu chưa phân loại, doanh thu tài chính',
    'and the result says it is left out'
  );
  const results = flat(
    allNodes(cards[1]).find(
      (n) => n.props['data-test'] === 'revenue-tax-results'
    )
  );
  t.ok(
    /^Thuế TNDN\s*chưa tính\s*Chưa gồm/.test(results),
    'no kind gives a figure: in words, not 0'
  );
  const foot = allNodes(cards[1]).find(
    (n) => n.props['data-test'] === 'revenue-tax-total'
  );
  t.ok(flat(foot).endsWith('chưa tính'), 'nor in the total row');
  t.ok(p.text('revenue-tax-none').includes('nhóm 4'), 'group 4: in words');
  t.ok(p.one('revenue-tax-so-far'), 'the quarter isn’t over');
  t.deepEqual(
    p.byTest('revenue-tax-open').map(flat),
    ['Đổi loại hoạt động năm 2028', 'Đổi loại hoạt động năm 2027'],
    'this year’s kinds, and those of the returned sale’s year'
  );
  t.notOk(/hộ kinh doanh|chủ hộ/i.test(flat(p.root)), 'no word of a household');
  p.unmount();
  t.end();
});

test('Tax on revenue: the owner’s form', async (t) => {
  signedIn();
  const fresh: RevenueTaxView = {
    ...REVENUE_TAX_Q4,
    quarter: '2028-Q1',
    kinds: [
      {
        ...KINDS_OF_YEARS[0],
        setBy: null,
        lastYear: 2027,
        lines: [
          {
            businessLine: 'Rau củ',
            revenueYearToDate: '5000000.00',
            kind: null,
            lastYearKind: 'goods',
          },
          {
            businessLine: 'Ngành mới',
            revenueYearToDate: '0.00',
            kind: null,
            lastYearKind: null,
          },
        ],
      },
      KINDS_OF_YEARS[1],
    ],
  };
  const p = await page(fresh, '/revenue-tax?quarter=2028-Q1');
  t.deepEqual(reads, [
    { name: 'micro-revenue-tax', query: { quarter: '2028-Q1' } },
  ]);
  t.equal(
    p.one('revenue-tax-open')!.props['data-variant'],
    'primary',
    'nothing saved for the year: choosing is the main button'
  );
  t.equal(
    p.text('revenue-tax-first-choice'),
    words('en')['revenueTax.mustChoose'],
    'and a sentence says it comes first'
  );
  await p.click('revenue-tax-open');
  t.ok(
    p.text('revenue-tax-last-year').includes('2027'),
    'last year’s kinds, said as last year’s'
  );
  const covers = flat(p.one('revenue-tax-covers'));
  t.ok(
    covers.includes('VAT: no figure yet · CIT 4%') &&
      covers.includes('VAT 1% · CIT 0.3%'),
    'the form’s rates: none for agents’ VAT, as there is no figure'
  );
  const submit = async () => {
    await (
      p.one('revenue-tax-form')!.props.onSubmit as (e: unknown) => unknown
    )({ preventDefault() {} });
    for (let i = 0; i < 6; i++) await settle(2);
  };
  set(p.where('id', 'revenue-tax-kind-0')[0], '');
  set(p.where('id', 'revenue-tax-reason')[0], 'thử');
  await settle();
  await submit();
  t.deepEqual(posts, [], 'no line has a kind: nothing sent');
  t.ok(
    flat(p.root).includes(words('en')['revenueTax.allEmpty']),
    'and it asks for one'
  );
  set(p.where('id', 'revenue-tax-kind-0')[0], 'goods');
  set(p.where('id', 'revenue-tax-reason')[0], '');
  await settle();
  await submit();
  t.deepEqual(posts, [], 'no reason: nothing sent');
  t.ok(
    flat(p.root).includes(words('en')['credentials.reasonRequired']),
    'and it says so'
  );
  set(p.where('id', 'revenue-tax-kind-1')[0], 'services');
  set(p.where('id', 'revenue-tax-reason')[0], 'theo kế toán');
  await settle();
  await submit();
  t.deepEqual(
    posts[0]?.microBusinessKinds,
    {
      year: 2028,
      lines: [
        { businessLine: 'Rau củ', kind: 'goods' },
        { businessLine: 'Ngành mới', kind: 'services' },
      ],
    },
    'the year and each line’s kind'
  );
  t.equal(posts[0]?.reason, 'theo kế toán', 'with the reason');
  await waitFor(() => !!p.one('revenue-tax-saved'));
  t.equal(reads.length, 2, 'the figures are read again');
  t.notOk(p.one('revenue-tax-form'), 'the form closes');
  t.equal(
    p.text('revenue-tax-saved'),
    words('en')['revenueTax.saved'],
    'every line has a kind'
  );
  await p.click('revenue-tax-open');
  set(p.where('id', 'revenue-tax-kind-1')[0], '');
  set(p.where('id', 'revenue-tax-reason')[0], 'một phần');
  await settle();
  await submit();
  await waitFor(() => !!p.one('revenue-tax-saved'));
  t.ok(
    p.text('revenue-tax-saved').includes('1 line still has no kind'),
    'some lines only: saved, and how many are left'
  );
  await p.click('revenue-tax-open');
  set(p.where('id', 'revenue-tax-kind-1')[0], 'other');
  await settle();
  await p.push('/revenue-tax?quarter=2027-Q4');
  for (let i = 0; i < 6; i++) await settle(2);
  t.equal(
    p.where('id', 'revenue-tax-kind-1')[0]?.props.value,
    'other',
    'another quarter: the form stays, with what was chosen'
  );
  p.unmount();

  signedIn('en', 'micro', 'named');
  const named = await page(fresh);
  t.ok(named.one('revenue-tax-table'), 'a named approver reads it');
  t.notOk(named.one('revenue-tax-open'), 'but can’t sort the lines');
  t.equal(
    named.text('revenue-tax-first-choice'),
    words('en')['revenueTax.ownerChooses'],
    'and reads who does'
  );
  named.unmount();
  t.notOk(VIEWER_PAGES.has('revenue-tax'), 'not a viewer’s page');

  signedIn('en', 'tt133');
  const other = await page(fresh);
  t.ok(other.one('revenue-tax-not-micro'), 'any other company: one sentence');
  t.deepEqual(reads, [], 'and nothing is read');
  other.unmount();
  t.end();
});

test('the revenue book: each tax is named in the reader’s words', async (t) => {
  signedIn('en');
  const row = (kind: string, tax?: string) => ({
    kind,
    ...(tax ? { tax } : {}),
    cells: { description: 'x', amount: '1.00' },
  });
  const sample = (await import('../gallery/sample/accountingBooks'))
    .S2B_DNSN_TT132;
  const p = await mountPage(
    path.resolve(__dirname, '../src/components/AccountingBookSheet.vue'),
    {
      props: {
        book: {
          ...sample,
          sections: [
            {
              ...sample.sections[0],
              rows: [
                row('taxWorkedOut', 'vat'),
                row('payable', 'cit'),
                row('payable'),
                row('paid', 'vat'),
              ],
            },
          ],
        },
      },
      mocks: {},
    }
  );
  await settle(4);
  const m = words('en');
  t.deepEqual(
    p.byTest('book-row-words').map(flat),
    [
      m['books.row.taxWorkedOut.vat'],
      m['books.row.payable.cit'],
      m['books.row.payable'],
      m['books.row.paid'],
    ],
    'the tax’s own words where there are some, else the row’s'
  );
  p.unmount();
  t.end();
});

test('the books’ amounts: a total with words after it is formatted, words stay words', (t) => {
  t.equal(
    bookAmount('4480000.00 (chưa đủ: còn doanh thu)', 'VND'),
    `${amt('4480000.00', 'VND')} (chưa đủ: còn doanh thu)`
  );
  t.equal(bookAmount('-5000.00', 'VND'), amt('-5000.00', 'VND'));
  for (const words of ['Chưa xác định tỷ lệ %', '12 (a) 3', ''])
    t.equal(bookAmount(words, 'VND'), words);
  t.equal(words('en')['books.row.groupCit'], 'Corporate income tax');
  t.end();
});

test('Tax on revenue: in a micro-enterprise’s menu only; the three languages have every word', async (t) => {
  const offered = async () => {
    const bar = await mountPage(NAV, { route: '/' });
    const here = () => bar.where('href', '/revenue-tax').length > 0;
    let found = here();
    // A section's pages are drawn once it is open.
    for (const n of allNodes(bar.root).filter((x) => x.props['data-nav'])) {
      await bar.push(String(n.props.href));
      found = found || here();
    }
    bar.unmount();
    return found;
  };
  signedIn('en', 'micro');
  t.ok(await offered(), 'a micro-enterprise');
  for (const type of ['household', 'tt133', 'cooperative']) {
    signedIn('en', type);
    t.notOk(await offered(), type);
  }
  const keys = Object.keys(words('en')).filter((k) =>
    k.startsWith('revenueTax.')
  );
  t.ok(keys.length > 30);
  // A counted sentence has the forms of its own language: vi has one, pl four.
  const counted = /\.(one|other)$/;
  for (const lang of ['vi', 'pl'] as const) {
    const forms = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
    const wanted = new Set(
      keys.flatMap((k) =>
        counted.test(k)
          ? forms.map((form) => k.replace(counted, `.${form}`))
          : [k]
      )
    );
    t.deepEqual(
      [...wanted].filter((k) => !words(lang)[k]),
      [],
      `${lang} has them all`
    );
  }
  t.end();
});
