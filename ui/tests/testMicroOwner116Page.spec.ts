/**
 * issue 116 pieces 3 and 6 (task vn12): what a micro-enterprise's owner is
 * told on Accounting books, and 01/GTGT refused for tax groups 1 and 2, on
 * the synthetic samples (ui/gallery/sample/microOwner.ts), server mocked:
 * - the entries no required book takes: that it's usual, the optional books
 *   with their links, the ones in no book, more on request, the period's;
 * - the size warning: figures, what isn't known, dates; Settings only for
 *   the owner; a read that failed is said;
 * - neither is read for a viewer, another type, or with a book open;
 * - the VAT page says why there is no return, once.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { formatDay } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  SIZE_ANY,
  SIZE_CAPITAL,
  SIZE_INDUSTRY,
  UNTAKEN,
  UNTAKEN_NONE,
  UNTAKEN_OPTIONAL,
} from '../gallery/sample/microOwner';
import { overByCapitalAlone } from '../src/lib/microOwner';
import { pageTimers } from './pageTimers';
import { allNodes, mountPage, settle, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

function signedIn(
  o: { lang?: Lang; who?: 'owner' | 'named' | 'viewer'; type?: string } = {}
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
  const who = o.who ?? 'owner';
  if (who === 'viewer')
    s.signIn('synthetic-viewer', 'Người Xem Mẫu', 'viewer', null);
  else
    s.signIn(
      TOKEN,
      'Chủ DN Mẫu',
      'approver',
      null,
      who === 'owner' ? 'owner' : 'APR-1'
    );
  Object.assign(s.session, {
    lang: o.lang ?? 'en',
    company: { id: 'sample', name: 'DN Mẫu', currency: 'VND' },
    companyView: {
      companyName: 'DN Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: o.type ?? 'micro',
      fiscalYearStart: '2027-01-01',
      fiscalYearEnd: '2027-12-31',
    },
  });
}

const BOOK = {
  id: 'VN-S1-DNSN',
  name: { local: 'Sổ doanh thu', en: 'Revenue book' },
  applies: true,
  reads: { kind: 'revenue' },
};
const PERIOD = 'from=2027-01-01&to=2027-12-31';

/** What the page asked to focus, since the last open(). */
let focused: string[] = [];
async function open(
  file: string,
  route: string,
  answers: Record<string, unknown>
) {
  const reads: { name: string; query: Any }[] = [];
  focused = [];
  const page = await mountPage(path.join(pages, file), {
    route,
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focused.push(sel);
          return true;
        },
      },
      'lib/useApi': {
        api: {
          view: async (_t: string, name: string, query: Any = {}) => {
            reads.push({ name, query });
            const a = answers[name];
            const out = typeof a === 'function' ? a(query) : a;
            if (out instanceof Error) throw out;
            return out;
          },
        },
        token: () => TOKEN,
        handleError: (e: unknown) => String((e as Error).message ?? e),
      },
    },
  });
  for (let i = 0; i < 8; i++) await settle(2);
  return { page, reads, names: () => reads.map((r) => r.name) };
}
const booksPage = (
  untaken: unknown,
  size: unknown,
  type = 'micro',
  query = PERIOD
) =>
  open('AccountingBooks.vue', `/accounting-books?${query}`, {
    'accounting-books': {
      accountingBooks: {
        count: 1,
        books: [BOOK],
        organizationType: type,
        micro: null,
      },
    },
    'micro-untaken':
      untaken instanceof Error || typeof untaken === 'function'
        ? untaken
        : { microUntaken: untaken },
    'micro-size':
      size instanceof Error || size instanceof Promise
        ? size
        : { microSize: size },
    'accounting-book': new ApiError(500, 'INTERNAL', 'not here (sample)'),
  });
/** Each limit's line of business, and whether it says within or over. */
const sectors = (p: Any) =>
  allNodes(p.one('micro-size-limits')!)
    .filter((n) => n.props['data-sector'])
    .map((n) => [
      n.props['data-sector'],
      textOf(n).includes('Within the limits.'),
      textOf(n).includes('Over the limits.'),
    ]);
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const wordsOf = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

test('issue 116: the entries in none of the required books, with the optional ones that fit', async (t) => {
  signedIn();
  const { page, reads } = await booksPage(UNTAKEN, null);
  t.deepEqual(
    reads.find((r) => r.name === 'micro-untaken')?.query,
    { from: '2027-01-01', to: '2027-12-31' },
    "the page's period"
  );
  const intro = squash(page.text('micro-untaken-intro'));
  t.ok(
    intro.includes('162 entries are in none') &&
      intro.includes('This is usual'),
    `how many, and that it's usual: ${intro}`
  );
  t.deepEqual(
    page.byTest('micro-untaken-book').map((b) => b.props['data-book']),
    ['VN-S4a-DNSN', 'VN-S4c-DNSN', 'VN-S4d-DNSN'],
    'the optional books'
  );
  t.ok(
    String(page.one('micro-untaken-book')?.props.href).includes(
      'book=VN-S4a-DNSN'
    ),
    'each with its link'
  );
  t.ok(squash(page.text('micro-untaken-nobook')).startsWith('73 are in no'));
  t.equal(page.byTest('micro-untaken-entry').length, 3, 'the entries');
  t.notOk(page.one('micro-size'), 'within the limits: no warning');
  page.unmount();
  t.end();
});

test('issue 116: more entries are added to the ones shown', async (t) => {
  signedIn();
  const { page, reads } = await booksPage(
    (q: Any) => ({
      microUntaken: q.offset
        ? {
            ...UNTAKEN,
            entries: [{ ...UNTAKEN.entries[0], referenceName: 'JV-MORE' }],
            nextOffset: null,
          }
        : UNTAKEN,
    }),
    null
  );
  await page.click('micro-untaken-more');
  for (let i = 0; i < 4; i++) await settle(2);
  t.equal(reads[reads.length - 1].query.offset, '50', 'from where it stopped');
  t.equal(page.byTest('micro-untaken-entry').length, 4, 'three and one more');
  t.notOk(page.one('micro-untaken-more'), 'nothing more to show');
  t.deepEqual(
    focused,
    ['[data-test=micro-untaken-entry]:nth-child(4) a'],
    'the button gone: focus on the first new entry'
  );
  page.unmount();
  t.end();
});

test('issue 116: none left out; one that an optional book fits; no tax group; a failed read', async (t) => {
  signedIn();
  const none = await booksPage(UNTAKEN_NONE, null);
  t.ok(
    none.page.text('micro-untaken-none').includes('every entry is in'),
    'said, not blank'
  );
  none.page.unmount();
  const one = await booksPage(UNTAKEN_OPTIONAL, null);
  t.ok(
    one.page.text('micro-untaken-intro').includes('1 entry is in none'),
    'one entry'
  );
  t.ok(one.page.text('micro-untaken-nobook').includes('fits an optional'));
  one.page.unmount();
  const noGroup = await booksPage(
    { ...UNTAKEN_NONE, spans: [{ ...UNTAKEN.spans[0], group: null }] },
    null
  );
  t.notOk(noGroup.page.one('micro-untaken'), 'no group: nothing claimed');
  noGroup.page.unmount();
  const failed = await booksPage(
    new ApiError(500, 'INTERNAL', 'failed (sample)'),
    new ApiError(500, 'INTERNAL', 'failed (sample)')
  );
  t.notOk(failed.page.one('micro-untaken'), 'no card from a failed read');
  t.ok(
    failed.page.one('micro-size-failed'),
    'the size: said it wasn’t checked'
  );
  t.ok(failed.page.one('book-list'), 'the books still show');
  failed.page.unmount();
  t.end();
});

test('issue 116: the size warning: figures, what Pacioli doesn’t know, and the dates', async (t) => {
  signedIn();
  const { page } = await booksPage(UNTAKEN, SIZE_INDUSTRY);
  t.ok(
    page.text('micro-size-figures').includes('4,000,000,000'),
    "last year's revenue"
  );
  t.deepEqual(
    sectors(page),
    [
      ['tradeServices', true, false],
      ['agricultureIndustryConstruction', false, true],
    ],
    'trade and services first, within; the others over'
  );
  t.ok(
    page.text('micro-size').includes('there is nothing to do here'),
    'a company within its own limits: said'
  );
  t.equal(page.one('micro-size')?.props['data-level'], 'note', 'a plain note');
  t.ok(page.text('micro-size-unknown').includes('doesn’t know'));
  const next = page.text('micro-size-next');
  t.ok(next.includes('2029-01-01'), next);
  t.ok(page.text('micro-size-more').includes('2028-12-31'), 'folded: until');
  t.ok(
    String(page.one('micro-size-settings')?.props.href).includes('org-type'),
    'the owner goes to Settings'
  );
  page.unmount();
  const any = await booksPage(UNTAKEN, SIZE_ANY);
  t.deepEqual(
    sectors(any.page).map((x) => x[2]),
    [true, true],
    'over for both'
  );
  t.equal(any.page.one('micro-size')?.props['data-level'], 'attention');
  t.equal(any.page.byTest('micro-size-figures').length, 2, 'both years');
  any.page.unmount();
  const capital = await booksPage(UNTAKEN, SIZE_CAPITAL);
  t.ok(capital.page.text('micro-size-figures').includes('capital alone'));
  capital.page.unmount();
  signedIn({ who: 'named' });
  const named = await booksPage(UNTAKEN, SIZE_INDUSTRY);
  t.ok(named.page.one('micro-size'), 'another approver sees it');
  t.notOk(named.page.one('micro-size-settings'), 'without the link');
  named.page.unmount();
  t.end();
});

test('issue 116: the books wait for the size, not for long; a late one goes under them', async (t) => {
  signedIn();
  let answer: (v: unknown) => void = () => {};
  const timers = pageTimers();
  timers.start();
  const slow = await booksPage(
    UNTAKEN,
    new Promise((r) => (answer = r)) as unknown
  );
  t.notOk(slow.page.one('book-list'), 'the books wait');
  await timers.past(4);
  timers.stop();
  t.ok(slow.page.one('book-list'), 'then show without it');
  answer({ microSize: SIZE_ANY });
  for (let i = 0; i < 4; i++) await settle(2);
  const order = allNodes(slow.page.one('books-all')!)
    .map((n) => String(n.props['data-test'] ?? ''))
    .filter((x) => x === 'book-list' || x === 'micro-size');
  t.deepEqual(order, ['book-list', 'micro-size'], 'late: under the books');
  slow.page.unmount();
  const soon = await booksPage(UNTAKEN, SIZE_ANY);
  const first = allNodes(soon.page.one('books-all')!)
    .map((n) => String(n.props['data-test'] ?? ''))
    .filter((x) => x === 'book-list' || x === 'micro-size');
  t.deepEqual(first, ['micro-size', 'book-list'], 'in time: above them');
  soon.page.unmount();
  t.end();
});

test('issue 116: not read for a viewer, another type, or with a book open', async (t) => {
  const asked = (names: string[]) => names.filter((n) => n.startsWith('micro'));
  signedIn({ who: 'viewer' });
  const viewer = await booksPage(UNTAKEN, SIZE_ANY);
  t.deepEqual(asked(viewer.names()), [], 'a viewer');
  viewer.page.unmount();
  signedIn({ type: 'tt133' });
  const other = await booksPage(UNTAKEN, SIZE_ANY, 'tt133');
  t.deepEqual(asked(other.names()), [], 'Circular 133');
  other.page.unmount();
  signedIn();
  const book = await booksPage(
    UNTAKEN,
    SIZE_ANY,
    'micro',
    `book=VN-S1-DNSN&${PERIOD}`
  );
  t.deepEqual(asked(book.names()), [], 'a book open');
  book.page.unmount();
  t.end();
});

test('issue 116: the VAT return page says once why groups 1 and 2 have no 01/GTGT', async (t) => {
  for (const lang of LANGS) {
    signedIn({ lang });
    const { page } = await open('VatReturn.vue', '/vat-return?period=2027-02', {
      'vat-return': new ApiError(409, 'BUSINESS_RULE_VIOLATION', 'no', {
        reason: 'VAT_RETURN_NOT_BY_DEDUCTION',
        group: 2,
      }),
      'accounting-books': {
        accountingBooks: { micro: { group: 2, next: null } },
      },
    });
    t.equal(
      squash(page.text('vat-return-refused')),
      wordsOf(lang)['vatReturn.refused.notByDeduction'].replace('{group}', '2'),
      `${lang}: why, with the group`
    );
    t.notOk(page.one('vat-return-not-theirs'), `${lang}: not said twice`);
    t.notOk(page.one('vat-return-sheet'), `${lang}: no figures`);
    t.notOk(page.one('vat-return-preview'), `${lang}: nothing to review`);
    page.unmount();
  }
  t.end();
});

test('issue 116: a size over by capital alone, or by this year’s revenue too', (t) => {
  t.ok(overByCapitalAlone(SIZE_CAPITAL), 'capital alone');
  t.notOk(overByCapitalAlone(SIZE_ANY), 'last year’s revenue counted');
  t.notOk(
    overByCapitalAlone({
      ...SIZE_CAPITAL,
      thisYear: SIZE_ANY.thisYear,
    }),
    'this year both are over'
  );
  t.end();
});

test('issue 116: a VAT return with days in group 1 or 2 names them, whichever group is last', async (t) => {
  const sample = (await import('../gallery/sample/vatReturn')) as Any;
  const ret = Object.values(sample).find(
    (v: Any) => v && typeof v === 'object' && v.form === '01/GTGT'
  ) as Any;
  for (const last of [3, 2]) {
    signedIn();
    const { page } = await open('VatReturn.vue', '/vat-return?period=2027-02', {
      'vat-return': {
        vatReturn: {
          ...ret,
          percentOfRevenueDays: [
            { fromDate: '2027-02-01', toDate: '2027-02-15', group: 2 },
          ],
        },
      },
      'accounting-books': {
        accountingBooks: { micro: { group: last, next: null } },
      },
    });
    const said = squash(page.text('vat-return-percent-days'));
    t.ok(
      said.includes('From 2027-02-01 to 2027-02-15') &&
        said.includes('tax group 2') &&
        said.includes('include those days'),
      `last in group ${last}: ${said}`
    );
    t.notOk(page.one('vat-return-not-theirs'), 'not that it isn’t theirs');
    t.ok(page.one('vat-return-sheet'), 'the return is there');
    page.unmount();
  }
  t.end();
});

test('issue 287: the VAT return page and the direct method: all of the period, or some days', async (t) => {
  const refusal = {
    'vat-return': new ApiError(409, 'BUSINESS_RULE_VIOLATION', 'no', {
      reason: 'VAT_RETURN_NOT_BY_DEDUCTION',
      vatMethod: 'direct',
    }),
  };
  for (const lang of LANGS) {
    signedIn({ lang, type: 'tt133' });
    const { page } = await open(
      'VatReturn.vue',
      '/vat-return?period=2027-02',
      refusal
    );
    t.equal(
      squash(page.text('vat-return-refused')),
      wordsOf(lang)['vatReturn.refused.direct'],
      `${lang}: no tax group without a number`
    );
    t.notOk(page.one('vat-return-preview'), `${lang}: nothing to review`);
    page.unmount();
  }
  const sample = (await import('../gallery/sample/vatReturn')) as Any;
  const ret = Object.values(sample).find(
    (v: Any) => v && typeof v === 'object' && v.form === '01/GTGT'
  ) as Any;
  signedIn({ type: 'tt133' });
  const { page } = await open('VatReturn.vue', '/vat-return?period=2027-02', {
    'vat-return': {
      vatReturn: {
        ...ret,
        directMethodDays: [{ fromDate: '2027-02-15', toDate: '2027-02-28' }],
      },
    },
  });
  const said = squash(page.text('vat-return-percent-days'));
  t.ok(said.includes('From 2027-02-15 to 2027-02-28 the company was on'), said);
  t.ok(said.includes(wordsOf('en')['vatReturn.percentDaysAsk']));
  page.unmount();
  t.end();
});

test('issue 287: the VAT return page says a household’s and a landlord’s own form', async (t) => {
  for (const lang of LANGS)
    for (const type of ['household', 'landlord'] as const) {
      signedIn({ lang, type });
      const { page } = await open(
        'VatReturn.vue',
        '/vat-return?period=2027-02',
        {
          'vat-return': new ApiError(409, 'BUSINESS_RULE_VIOLATION', 'no', {
            reason: 'VAT_RETURN_NOT_BY_DEDUCTION',
            organizationType: type,
          }),
        }
      );
      t.equal(
        squash(page.text('vat-return-refused')),
        wordsOf(lang)[`vatReturn.refused.${type}`],
        `${lang} ${type}`
      );
      t.notOk(page.one('vat-return-not-theirs'), 'not said twice');
      t.notOk(page.one('vat-return-preview'), 'nothing to review');
      page.unmount();
    }
  t.end();
});

test('the VAT return page: two taxpayers in a period, and a company’s last days', async (t) => {
  for (const lang of LANGS)
    for (const type of ['household', 'landlord'] as const)
      for (const period of ['2026-08', '2026-Q3']) {
        signedIn({ lang, type: 'tt133' });
        const { page } = await open(
          'VatReturn.vue',
          `/vat-return?period=${period}`,
          {
            'vat-return': new ApiError(409, 'BUSINESS_RULE_VIOLATION', 'no', {
              reason: 'VAT_RETURN_TWO_TAXPAYERS',
              organizationType: type,
              day: '2026-08-16',
            }),
          }
        );
        const said = squash(page.text('vat-return-refused'));
        const parts =
          wordsOf(lang)[`vatReturn.refused.becameCompany.${type}`].split(
            /\{day\}|\{period\}/
          );
        t.ok(
          parts.every((part: string) => said.includes(part.trim())),
          `${lang} ${type}: ${said}`
        );
        t.notOk(/[{}]|undefined/.test(said), 'every value is filled in');
        t.ok(said.includes(formatDay(lang, '2026-08-16')), 'the day');
        t.notOk(said.includes('2026-Q3'), 'the period in words');
        t.notOk(page.one('vat-return-not-theirs'), 'not said twice');
        t.notOk(page.one('vat-return-preview'), 'nothing to review');
        page.unmount();
      }
  const sample = (await import('../gallery/sample/vatReturn')) as Any;
  const ret = Object.values(sample).find(
    (v: Any) => v && typeof v === 'object' && v.form === '01/GTGT'
  ) as Any;
  const forty = Array.from({ length: 40 }, (_, i) => `SINV-${1001 + i}`);
  for (const lang of LANGS) {
    signedIn({ lang, type: 'household' });
    const { page } = await open('VatReturn.vue', '/vat-return?period=2026-08', {
      'vat-return': {
        vatReturn: {
          ...ret,
          ownDeclaration: {
            days: [
              {
                fromDate: '2026-08-16',
                toDate: '2026-08-31',
                organizationType: 'household',
              },
            ],
            purchases: {
              invoices: ['PINV-1004'],
              count: 1,
              net: '1000000',
              vat: '100000',
            },
            sales: {
              invoices: forty,
              count: 40,
              net: '7000000',
              vat: '0',
            },
            salesWithVat: {
              invoices: ['SINV-2001'],
              count: 1,
              net: '2900000',
              vat: '300000',
            },
            message: 'for the agent',
          },
        },
      },
    });
    const said = squash(page.text('vat-return-percent-days'));
    for (const part of [
      formatDay(lang, '2026-08-16'),
      formatDay(lang, '2026-08-31'),
      'PINV-1004',
      '[23]',
      'SINV-1005',
      wordsOf(lang)
        ['booksCheck.does.more'].replace('{names}', '')
        .replace('{count}', '35'),
      'SINV-2001',
    ])
      t.ok(said.includes(part), `${lang}: ${part}`);
    t.ok(said.includes(wordsOf(lang)['vatReturn.percentDaysAsk']), said);
    t.ok(
      said.replace(/[\s.,]/g, '').includes('300000'),
      'its VAT, not its value'
    );
    t.notOk(said.includes('SINV-1006'), 'five are named, and how many more');
    const show = (key: string) => wordsOf(lang)[key].replace('{count}', '40');
    const linksIn = (n: Any) =>
      allNodes(n).flatMap((x) => (x.props.href ? [String(x.props.href)] : []));
    const list = () => page.one('vat-return-ownSales-list');
    const toggle = () => page.one('vat-return-ownSales-toggle')!;
    t.notOk(list(), 'the list is folded');
    t.equal(squash(textOf(toggle())), show('vatReturn.acrossShow'));
    t.equal(String(toggle().props['aria-expanded']), 'false');
    await page.click('vat-return-ownSales-toggle');
    t.equal(String(toggle().props['aria-expanded']), 'true');
    t.equal(squash(textOf(toggle())), show('vatReturn.acrossHide'));
    t.deepEqual(
      linksIn(list()!),
      forty.map((name) => `/doc/SalesInvoice/${name}`),
      'every one of them is a link'
    );
    t.ok(
      linksIn(page.one('vat-return-percent-days')!).includes(
        '/doc/PurchaseInvoice/PINV-1004'
      ),
      'a bill named in the sentence too'
    );
    t.notOk(page.one('vat-return-ownPurchases-toggle'), 'one bill: no list');
    t.notOk(/[{}]/.test(said), 'every value is filled in');
    page.unmount();
  }
  t.end();
});

test('a household’s bills with their VAT on 1331 are named on the company’s return', async (t) => {
  const sample = (await import('../gallery/sample/vatReturn')) as Any;
  const ret = Object.values(sample).find(
    (v: Any) => v && typeof v === 'object' && v.form === '01/GTGT'
  ) as Any;
  const of = (name: string, vat: string) => ({
    invoices: [name],
    count: 1,
    net: '1000000',
    vat,
  });
  for (const lang of LANGS) {
    signedIn({ lang });
    const words = wordsOf(lang);
    const { page } = await open('VatReturn.vue', '/vat-return?period=2026-09', {
      'vat-return': {
        vatReturn: {
          ...ret,
          ownDeclaration: {
            purchasesIn22: of('PINV-1007', '700000'),
            purchasesBack: of('PINV-1008', '-200000'),
            purchasesWithVat: of('PINV-1009', '300000'),
            message: 'for the agent',
          },
        },
      },
    });
    const said = squash(page.text('vat-return-percent-days'));
    for (const [key, name, vat] of [
      ['ownPurchasesIn22', 'PINV-1007', '700000'],
      ['ownPurchasesBack', 'PINV-1008', '200000'],
      ['ownPurchasesWithVat', 'PINV-1009', '300000'],
    ]) {
      for (const part of words[`vatReturn.${key}`].split(/\{\w+\}/))
        t.ok(said.includes(squash(part)), `${lang} ${key}: ${part}`);
      t.ok(said.includes(name), name);
      t.ok(said.replace(/[\s.,]/g, '').includes(vat), 'its VAT');
    }
    t.notOk(/[-−]200/.test(said), 'what went back is said without a sign');
    t.notOk(/[{}]/.test(said), 'every value is filled in');
    page.unmount();
  }
  t.end();
});

test('issue 287: the purchase list says which VAT is in the cost', async (t) => {
  const row = (invoice: string, vatInCost?: boolean) => ({
    invoice,
    date: '2027-02-03',
    invoiceSeries: null,
    invoiceNumber: null,
    invoiceDate: null,
    party: 'NCC',
    taxId: null,
    isReturn: false,
    rate: '10',
    net: '1000000',
    vat: '100000',
    ...(vatInCost ? { vatInCost } : {}),
  });
  const of = (rows: Any[], inCost: number) => ({
    kind: 'purchase',
    fromDate: '2027-02-01',
    toDate: '2027-02-28',
    currency: 'VND',
    vatAccounts: ['1331'],
    rows,
    byRate: [],
    total: { invoices: rows.length, net: '0', vat: '0' },
    ...(inCost
      ? { vatInCost: { invoices: inCost, net: '0', vat: '100000' } }
      : {}),
  });
  for (const lang of LANGS) {
    signedIn({ lang });
    const words = wordsOf(lang);
    for (const [list, said, accounts, marked] of [
      [of([row('A', true)], 1), 'vat.inCostAll', false, 0],
      [of([row('A', true), row('B')], 1), 'vat.inCostSome', true, 1],
      [of([row('B')], 0), null, true, 0],
    ] as [Any, string | null, boolean, number][]) {
      const { page } = await open('Vat.vue', '/vat?kind=purchase', {
        'vat-invoices': { vatInvoices: list },
      });
      const text = page.one('vat-in-cost') ? page.text('vat-in-cost') : null;
      t.equal(
        text === null
          ? null
          : squash(text).replace(/\d[\d.,\s]*\d/, '{amount}'),
        said && squash(words[said]),
        `${lang}: ${said}`
      );
      t.equal(!!page.one('vat-accounts'), accounts, `${lang}: the account`);
      t.equal(
        allNodes(page.root).filter(
          (n: Any) => n.props?.['data-test'] === 'vat-row-in-cost'
        ).length,
        marked,
        `${lang}: the rows marked`
      );
      page.unmount();
    }
  }
  t.end();
});
