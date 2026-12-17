/**
 * issue 112 (task 112b): the household page's follow-ups, and the
 * enterprise forms and books for a type that keeps TT133's chart hidden,
 * the server mocked, on synthetic pages only (shared rule 9):
 * 1. a period spanning a change of tax status: each status's own book for
 *    its own days, each with its PDF and its ties;
 * 2. the year's revenue "to" a day no later than today; the 80 % line only
 *    under or near the threshold, with some revenue; the book's owner
 *    sentence in the page's language;
 * 3. a viewer reads the page: no PDF, no tax status form;
 * 4. Statutory forms and Accounting books for a household and a
 *    micro-enterprise (the lead's widening): no DNN form or book offered,
 *    said in words by address; a TT133 company as before; the Reports
 *    link to Statutory forms hidden for both;
 * 5. the hidden-chart types are the server's; the words in en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  HOUSEHOLD_CROSSED,
  HOUSEHOLD_NEAR,
  HOUSEHOLD_SPLIT,
} from '../gallery/sample/household';
import type { HouseholdView } from '../src/lib/household';
import { ORGANIZATION_TYPES } from '../../models/organizationType';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Household.vue');
const SHEET = path.join(src, 'components/HouseholdSheet.vue');
const FORMS = path.join(src, 'pages/StatutoryForms.vue');
const BOOKS = path.join(src, 'pages/AccountingBooks.vue');
const TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses() (ui r151, verifier-2 r108 S4-1). */
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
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
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
type Who = 'owner' | 'viewer';
function signedIn(
  lang: Lang = 'en',
  organizationType = 'household',
  who: Who = 'owner'
) {
  const s = ses();
  if (who === 'owner')
    s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else s.signIn('pacioli-viewer-sample', 'Sample Viewer', 'viewer', null, 'v1');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-vn', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
/** task hh6: text without a book code's word joiners (U+2060). */
const plain = (s: string | null | undefined) =>
  (s ?? '').replace(/\u2060/g, '');
// task hh6: a book's code carries word joiners (U+2060); read without them.
const flat = (n: TestNode | null | undefined) =>
  n
    ? textOf(n)
        .replace(/\u2060/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
let pdfs: Record<string, unknown>[] = [];
let saved: string[] = [];
function mocks(answer: (name: string, q: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      const out = answer(name, query);
      if (out instanceof Error) throw out;
      return out;
    },
    setApprovalSettings: async () => ({ settings: {}, changed: true }),
    bookPdf: async (_token: string, params: Record<string, unknown>) => {
      pdfs.push(params);
      return {
        bytes: new Uint8Array([37, 80, 68, 70]),
        mediaType: 'application/pdf',
        fileName: `${String(params.book)}-${String(params.from)}-${String(
          params.to
        )}.pdf`,
      };
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes: (_b: Uint8Array, name: string) => void saved.push(name),
    },
  };
}

async function sheet(h: HouseholdView, lang: Lang = 'en') {
  signedIn(lang);
  return mountPage(SHEET, { props: { h }, mocks: mocks(() => ({})) });
}

/* ------------------------------------------------------------------ */

test('task 112b 1: a split period: each status its own book, its days, its PDF', async (t) => {
  signedIn();
  reads = [];
  pdfs = [];
  saved = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-01-01&to=2026-12-31',
    mocks: mocks(() => ({ household: HOUSEHOLD_SPLIT })),
  });
  const cards = page.byTest('household-book');
  t.deepEqual(
    cards.map((c) => [c.props['data-from'], c.props['data-to']]),
    [
      ['2026-01-01', '2026-11-14'],
      ['2026-11-15', '2026-12-31'],
    ],
    'two books, each for its own days'
  );
  const heading = (c: TestNode) =>
    flat(
      allNodes(c).find((n) => n.props['data-test'] === 'household-book-heading')
    );
  t.deepEqual(
    cards.map((c) => heading(c).replace(/^.*\((S\d\w-HKD)\)$/, '$1')),
    ['S1a-HKD', 'S2a-HKD'],
    'S1a-HKD, then S2a-HKD'
  );
  t.equal(page.byTest('household-part-span').length, 2, 'each says its days');
  t.ok(
    page
      .text('household-status-changed')
      .includes(en()['household.taxStatusName.revenuePercent']) &&
      !/period’s end/.test(page.text('household-status-changed')),
    `the change said, not "the status at the end": ${page.text(
      'household-status-changed'
    )}`
  );
  const buttons = page.byTest('household-pdf');
  t.equal(buttons.length, 2, 'a PDF for each');
  for (const b of buttons) {
    await (b.props.onClick as (e: unknown) => unknown)({ preventDefault() {} });
    await settle();
  }
  t.deepEqual(
    pdfs,
    [
      { book: 'VN-S1a-HKD', from: '2026-01-01', to: '2026-11-14' },
      { book: 'VN-S2a-HKD', from: '2026-11-15', to: '2026-12-31' },
    ],
    "each PDF is its part's book, for its days"
  );
  page.unmount();

  // A part that doesn't tie says so in its own card.
  const untied: HouseholdView = {
    ...HOUSEHOLD_SPLIT,
    parts: [
      HOUSEHOLD_SPLIT.parts![0],
      {
        ...HOUSEHOLD_SPLIT.parts![1],
        read: {
          ...HOUSEHOLD_SPLIT.parts![1].read,
          checks: [
            {
              id: 'revenue-equals-ledger',
              label: {
                local: 'Tổng doanh thu = sổ cái',
                en: 'Revenue = ledger',
              },
              ties: false,
              differences: ['book 1.00, ledger 2.00'],
            },
          ],
        },
      },
    ],
  };
  const s = await sheet(untied);
  const second = s.byTest('household-book')[1];
  t.ok(
    allNodes(second).some((n) => n.props['data-test'] === 'household-untied') &&
      !allNodes(s.byTest('household-book')[0]).some(
        (n) => n.props['data-test'] === 'household-untied'
      ),
    'the untied check is in its own part'
  );
  s.unmount();
});

test('task 112b 2: revenue to today at most; the 80% line; the owner sentence in the page’s language', async (t) => {
  const future = await sheet({
    ...HOUSEHOLD_NEAR,
    threshold: { ...HOUSEHOLD_NEAR.threshold!, asOf: '2099-12-31' },
  });
  t.ok(
    /up to today/.test(future.text('household-revenue')) &&
      !/2099/.test(future.text('household-revenue')),
    `a later period end: "to today": ${future.text('household-revenue')}`
  );
  future.unmount();
  const past = await sheet(HOUSEHOLD_NEAR);
  t.ok(
    /up to 31/.test(past.text('household-revenue')) ||
      /2026/.test(past.text('household-revenue')),
    `a past end: that day: ${past.text('household-revenue')}`
  );
  t.ok(past.one('household-rule'), 'near: the 80% line');
  past.unmount();
  const over = await sheet(HOUSEHOLD_CROSSED);
  t.notOk(over.one('household-rule'), 'over: no 80% line');
  over.unmount();
  const zero = await sheet({
    ...HOUSEHOLD_NEAR,
    threshold: {
      ...HOUSEHOLD_NEAR.threshold!,
      status: 'under',
      percentOfThreshold: 0,
      revenueToDate: '0.00',
    },
  });
  t.notOk(zero.one('household-rule'), 'at 0: no 80% line');
  zero.unmount();
  const under = await sheet({
    ...HOUSEHOLD_NEAR,
    threshold: {
      ...HOUSEHOLD_NEAR.threshold!,
      status: 'under',
      percentOfThreshold: 30,
    },
  });
  t.ok(under.one('household-rule'), 'under, with revenue: the line');
  under.unmount();

  const vi = await sheet(HOUSEHOLD_NEAR, 'vi');
  t.equal(
    vi.text('household-book-note'),
    words('vi')['household.bookNote.VN-S1a-HKD'],
    'vi: the owner sentence in Vietnamese'
  );
  t.ok(
    vi.one('household-book-status-note'),
    "the layout's note kept, under it"
  );
  vi.unmount();
});

test('task 112b 3: a viewer reads the page: no PDF, no tax status form', async (t) => {
  const c = await import('../src/lib/credentials');
  t.ok(c.VIEWER_PAGES.has('household'), 'a viewer opens /household');
  signedIn('en', 'household', 'viewer');
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-01-01&to=2026-12-31',
    mocks: mocks(() => ({ household: HOUSEHOLD_SPLIT })),
  });
  t.deepEqual(
    reads.map((r) => r.name),
    ['household'],
    'one read of the view'
  );
  t.equal(
    page.byTest('household-book').length,
    2,
    'the books, as the owner sees them'
  );
  t.notOk(page.one('household-pdf'), 'no PDF');
  t.notOk(page.one('household-tax-status-form'), 'no tax status form');
  page.unmount();
});

const FORM_LIST = {
  statutoryForms: {
    count: 2,
    forms: [
      {
        id: 'VN-B01a-DNN',
        country: 'Vietnam',
        name: {
          local: 'Báo cáo tình hình tài chính',
          en: 'Statement of financial position',
        },
        basis: 'Thông tư 133/2016/TT-BTC',
        kind: 'position',
        columns: [],
        status: 'preview',
        statusNote: null,
        applies: false,
      },
      {
        id: 'VN-B02-DNN',
        country: 'Vietnam',
        name: {
          local: 'Báo cáo kết quả hoạt động kinh doanh',
          en: 'Income statement',
        },
        basis: 'Thông tư 133/2016/TT-BTC',
        kind: 'period',
        columns: [],
        status: 'preview',
        statusNote: null,
        applies: false,
      },
    ],
  },
};

test('task 112b 4a: Statutory forms for a household and a micro-enterprise: none offered, said in words', async (t) => {
  for (const type of ['household', 'micro']) {
    signedIn('en', type);
    const page = await mountPage(FORMS, {
      route: '/forms',
      mocks: mocks(() => FORM_LIST),
    });
    await settle(8);
    t.equal(
      flat(page.one('forms-hidden-chart')).startsWith(
        en()[`forms.hiddenChart.${type}`]
      ),
      true,
      `${type}: says why no form here is its own`
    );
    // ui r149 (issue 116, 116-6): a micro-enterprise chooses among its own
    // B01-DNSN and B02-DNSN (testUiR149); this list has none of them.
    t.notOk(page.one('form-choice'), `${type}: no form to choose`);
    t.notOk(
      page.one('forms-books-link'),
      `${type}: no "Circular 133 books" link`
    );
    page.unmount();
    const byAddress = await mountPage(FORMS, {
      route: '/forms?form=VN-B02-DNN&from=2026-01-01&to=2026-12-31',
      mocks: mocks(() => FORM_LIST),
    });
    await settle(8);
    t.equal(
      plain(byAddress.text('forms-other-type')),
      en()[`forms.otherType.${type}`].replace(
        '{form}',
        'Báo cáo kết quả hoạt động kinh doanh'
      ),
      `${type}: a DNN form by address, in words`
    );
    byAddress.unmount();
  }
  signedIn('en', 'tt133');
  const tt133 = await mountPage(FORMS, {
    route: '/forms',
    mocks: mocks(() => ({
      statutoryForms: {
        ...FORM_LIST.statutoryForms,
        forms: FORM_LIST.statutoryForms.forms.map((f) => ({
          ...f,
          applies: true,
        })),
      },
    })),
  });
  await settle(8);
  t.deepEqual(
    [!!tt133.one('forms-hidden-chart'), !!tt133.one('form-choice')],
    [false, true],
    'tt133: as before'
  );
  tt133.unmount();
});

const BOOK = (id: string, applies: boolean) => ({
  id,
  country: 'Vietnam',
  name: { local: id, en: id },
  basis: id.endsWith('HKD')
    ? 'Thông tư 152/2025/TT-BTC'
    : 'Thông tư 133/2016/TT-BTC',
  source: { text: 'x', url: 'https://example.invalid/', kind: 'secondary' },
  reads: { kind: 'journal' },
  columns: [],
  status: 'preview',
  statusNote: '',
  applies,
});

test('task 112b 4b: Accounting books for a household and a micro-enterprise: only their own; a DNN book by address in words', async (t) => {
  for (const [type, hkd] of [
    ['household', true],
    ['micro', false],
    ['tt133', false],
  ] as const) {
    signedIn('en', type);
    const list = {
      accountingBooks: {
        count: 3,
        books: [
          BOOK('VN-S03a-DNN', type === 'tt133'),
          BOOK('VN-S1a-HKD', hkd),
          BOOK('VN-S2a-HKD', hkd),
        ],
      },
    };
    const page = await mountPage(BOOKS, {
      route: '/books',
      mocks: mocks(() => list),
    });
    await settle(8);
    const ids = page.byTest('book-item').map((n) => n.props['data-book']);
    t.deepEqual(
      ids,
      type === 'household'
        ? ['VN-S1a-HKD', 'VN-S2a-HKD']
        : type === 'micro'
        ? []
        : ['VN-S03a-DNN', 'VN-S1a-HKD', 'VN-S2a-HKD'],
      `${type}: the books listed`
    );
    t.equal(
      !!page.one('books-none-yet'),
      type === 'micro',
      `${type}: "none yet" only when none is its own`
    );
    t.equal(
      !!page.one('books-forms-link'),
      type === 'tt133',
      `${type}: the Circular 133 intro and forms link only for tt133`
    );
    page.unmount();
    if (type === 'tt133') continue;
    const byAddress = await mountPage(BOOKS, {
      route: '/books?book=VN-S03a-DNN',
      mocks: mocks(() => list),
    });
    await settle(8);
    t.equal(
      byAddress.text('book-not-own'),
      en()[`books.notOwn.${type}`].replace('{book}', 'S03a-DNN'),
      `${type}: a DNN book by address, in words`
    );
    t.notOk(byAddress.one('book-unknown'), `${type}: not "unknown"`);
    byAddress.unmount();
  }
});

test('task 112b 4c: Reports: no Statutory forms link for a household or a micro-enterprise', async (t) => {
  const linkFor = async (type: string) => {
    signedIn('en', type);
    const { hasOwnerMenu } = await import('../src/lib/nav');
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page; task vn12 piece 7: for
      // an owner's menu, the accountant's page and the menu's own sections.
      route: '/reports',
      props: { section: hasOwnerMenu() ? 'nav.accountant' : 'nav.reports' },
      mocks: mocks(() => ({})),
    });
    const bar = await mountPage(path.join(src, 'components/NavBar.vue'), {
      route: '/books',
    });
    const hrefs = [...allNodes(n.root), ...allNodes(bar.root)]
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
    n.unmount();
    bar.unmount();
    t.ok(hrefs.includes('/tb') && hrefs.includes('/books'), `${type}: read`);
    return hrefs.includes('/forms');
  };
  t.deepEqual(
    [
      await linkFor('household'),
      await linkFor('micro'),
      await linkFor('tt133'),
      await linkFor('tt99'),
    ],
    // ui r149 (issue 116, 116-6): a micro-enterprise has its own B01-DNSN
    // and B02-DNSN there; a household with no earlier type stays without.
    [false, true, true, true],
    'hidden for a household; micro, tt133 and tt99 shown'
  );
});

test('task 112b 5: the hidden-chart types are the server’s; the words in en, vi and pl', async (t) => {
  // Read loosely, so that this spec still loads before the list exists.
  const o = (await import('../src/lib/organizationType')) as Any;
  t.deepEqual(
    [...((o.HIDDEN_CHART_TYPES as string[] | undefined) ?? [])].sort(),
    ORGANIZATION_TYPES.filter((x) => x.hiddenChart)
      .map((x) => x.value)
      .sort(),
    'the page’s list = models/organizationType’s hiddenChart'
  );
  const keys = [
    'household.revenueToToday',
    'household.taxStatusNone',
    'household.partSpan',
    'household.bookNote.VN-S1a-HKD',
    'household.bookNote.VN-S2a-HKD',
    'household.technicalNote',
    'forms.otherType.household',
    'forms.otherType.micro',
    'forms.hiddenChart.household',
    'forms.hiddenChart.micro',
    'forms.householdLink',
    'forms.booksLinkPlain',
    'books.intro.household',
    'books.intro.micro',
    'books.notOwn.household',
    'books.notOwn.micro',
    'books.noneYet',
  ];
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k]),
      [],
      `${lang}: every new word`
    );
  }
  t.notOk(
    /cuối kỳ/.test(words('vi')['household.statusChanged']),
    'vi: the change line no longer says "the status at the period’s end"'
  );
});

test('cleanup: signed out; the globals this spec added taken back (ui r151, verifier-2 r108 S4-1)', (t) =>
  takeBack(t, before, shared));
