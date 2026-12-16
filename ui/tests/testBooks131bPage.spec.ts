/**
 * core2 r131b (Product/UX r131 S2-1, S2-2, S3; the lead): Accounting books
 * and the household page after a household's status changes mid-year, and
 * a Circular 99 company's books, the server mocked, on synthetic pages only
 * (shared rule 9):
 * 1. a household's books: its statuses' own first, the others folded; a
 *    status book opens on its status's days, said in words;
 * 2. the household page: S2c, S2d and S2e-HKD under S2b-HKD, each linked to
 *    Accounting books on its part's days;
 * 3. a Circular 99 company: Circular 99's words, its own books first, the
 *    others folded; Statutory forms links to "Accounting books (Circular
 *    99)";
 * 4. the words in en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { HOUSEHOLD_SPLIT } from '../gallery/sample/household';
import type { HouseholdView } from '../src/lib/household';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const SHEET = path.join(src, 'components/HouseholdSheet.vue');
const FORMS = path.join(src, 'pages/StatutoryForms.vue');
const BOOKS = path.join(src, 'pages/AccountingBooks.vue');
const LEDGER = path.join(src, 'pages/Ledger.vue');
const TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
/**
 * verifier-2 core2-verify r131b (REVISE): what this file adds to the
 * process (the session as found, the globals it defines) is put back in
 * its last test, so a later spec in the same process (testDonors,
 * testDonorRestrictions, testApprovalUi) starts as it would alone.
 */
let saved: Record<string, unknown> | null = null;
let addedNavigator = false;
let addedWindow = false;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      addedNavigator = true;
    }
    if (!('window' in g)) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
      addedWindow = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    const now = shared.session as Any;
    saved = {
      ...now,
      ...(now.decider ? { decider: { ...now.decider } } : {}),
    };
  }
  return shared;
}
function signedIn(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-vn', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
function mocks(answer: (name: string, q: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      return answer(name, query);
    },
    bookPdf: async () => ({
      bytes: new Uint8Array([37]),
      mediaType: 'application/pdf',
      fileName: 'x.pdf',
    }),
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': { downloadBytes() {} },
  };
}

const FIRST = { from: '2026-01-01', to: '2026-06-30' };
const SECOND = { from: '2026-07-01', to: '2026-12-31' };
const BOOK = (
  id: string,
  applies: boolean,
  more: { kept?: boolean; days?: { from: string; to: string } | null } = {}
) => ({
  id,
  country: 'Vietnam',
  name: { local: `Sổ ${id}`, en: id },
  basis: 'Thông tư (synthetic)',
  source: { text: 'x', url: 'https://example.invalid/', kind: 'secondary' },
  reads: { kind: 'journal' },
  columns: [],
  status: 'preview',
  statusNote: '',
  applies,
  ...more,
});
/** A household on % of revenue, then on taxable income from 07-01. */
const HOUSEHOLD_LIST = {
  accountingBooks: {
    count: 8,
    books: [
      BOOK('VN-S03a-DNN', false),
      BOOK('VN-S1a-HKD', true, { kept: false, days: null }),
      BOOK('VN-S2a-HKD', true, { kept: true, days: FIRST }),
      BOOK('VN-S2b-HKD', true, { kept: true, days: SECOND }),
      BOOK('VN-S2c-HKD', true, { kept: true, days: SECOND }),
      BOOK('VN-S2d-HKD', true, { kept: true, days: SECOND }),
      BOOK('VN-S2e-HKD', true, { kept: true, days: SECOND }),
      BOOK('VN-S3a-HKD', true, { kept: true, days: null }),
    ],
  },
};
const ANY_BOOK = (id: string) => ({
  accountingBook: {
    book: BOOK(id, true),
    from: '',
    to: '',
    currency: 'VND',
    columns: [],
    sections: [],
    checks: [],
  },
});
const answer = (list: unknown) => (name: string, q: Record<string, unknown>) =>
  name === 'accounting-books' ? list : ANY_BOOK(String(q.book));
const ids = (nodes: TestNode[]) => nodes.map((n) => n.props['data-book']);
const hrefs = (n: TestNode | null) =>
  n
    ? allNodes(n)
        .map((x) => x.props?.href)
        .filter((h): h is string => typeof h === 'string')
    : [];

/* ------------------------------------------------------------------ */

test('r131b 1: a household’s own books first, the others folded; a status book opens on its status’s days', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'household');
    const m = words(lang);
    const page = await mountPage(BOOKS, {
      route: '/books',
      mocks: mocks(answer(HOUSEHOLD_LIST)),
    });
    await settle(8);
    const others = page.one('books-others');
    const own = page
      .byTest('book-item')
      .filter((n) => !allNodes(others!).includes(n));
    t.deepEqual(
      ids(own),
      [
        'VN-S2a-HKD',
        'VN-S2b-HKD',
        'VN-S2c-HKD',
        'VN-S2d-HKD',
        'VN-S2e-HKD',
        'VN-S3a-HKD',
      ],
      `${lang}: the books a status of the year keeps, and S3a-HKD`
    );
    t.deepEqual(
      ids(
        allNodes(others!).filter((n) => n.props['data-test'] === 'book-item')
      ),
      ['VN-S1a-HKD'],
      `${lang}: S1a-HKD folded; no DNN book at all`
    );
    t.ok(
      flat(others).includes(m['books.others.household'].replace('{n}', '1')),
      `${lang}: the fold says why, with its count`
    );
    // Task ga8 (verifier v5): the intro (WholeText) and the household
    // page's link stay two sentences, a space apart.
    t.ok(
      flat(page.root).includes(
        `${m['books.intro.household']} ${m['forms.householdLink']}`
      ),
      `${lang}: the intro, a space, then the household page's link`
    );
    const link = (id: string) =>
      hrefs(page.where('data-book', id)[0]).find((h) => h.includes('book='));
    t.deepEqual(
      [link('VN-S2c-HKD'), link('VN-S2a-HKD'), link('VN-S3a-HKD')],
      [
        '/books?book=VN-S2c-HKD&from=2026-07-01&to=2026-12-31',
        '/books?book=VN-S2a-HKD&from=2026-01-01&to=2026-06-30',
        '/books?book=VN-S3a-HKD',
      ],
      `${lang}: each status book opens on its status’s days; S3a-HKD on the year`
    );
    page.unmount();
  }

  // By address, no period: the status's days are read, and said.
  signedIn('en', 'household');
  reads = [];
  const bare = await mountPage(BOOKS, {
    route: '/books?book=VN-S2c-HKD',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(10);
  t.deepEqual(
    reads
      .filter((r) => r.name === 'accounting-book')
      .map((r) => [r.query.book, r.query.from, r.query.to]),
    [['VN-S2c-HKD', '2026-07-01', '2026-12-31']],
    'S2c-HKD read on the taxable-income days, not the year'
  );
  t.ok(
    flat(bare.one('book-status-days')).startsWith(
      words('en')['books.statusDays'].split('{from}')[0]
    ),
    'the days are said'
  );
  bare.unmount();

  // A period in the address wins.
  reads = [];
  const chosen = await mountPage(BOOKS, {
    route: '/books?book=VN-S2c-HKD&from=2026-01-01&to=2026-12-31',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(10);
  t.deepEqual(
    reads
      .filter((r) => r.name === 'accounting-book')
      .map((r) => [r.query.from, r.query.to]),
    [['2026-01-01', '2026-12-31']],
    'the period chosen is read'
  );
  chosen.unmount();
});

test('r131b 2: the household page lists S2c, S2d and S2e-HKD under S2b-HKD, each on its part’s days', async (t) => {
  const h = JSON.parse(JSON.stringify(HOUSEHOLD_SPLIT)) as HouseholdView;
  const parts = h.parts!;
  const last = parts[parts.length - 1];
  last.status = 'taxableIncome';
  last.book = 'VN-S2b-HKD';
  last.otherBooks = ['VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'].map((id) => ({
    id,
    name: { local: `Sổ ${id}`, en: id },
  }));
  // task hh7: the technical note names a code too (synthetic words).
  if (last.read) last.read.book.statusNote = 'Mapped as S2b-HKD (synthetic)';
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'household');
    const page = await mountPage(SHEET, {
      props: { h },
      mocks: mocks(() => ({})),
    });
    await settle(4);
    const lists = page.byTest('household-other-books');
    t.equal(lists.length, 1, `${lang}: one list, under the S2b-HKD part`);
    t.ok(
      flat(lists[0]).includes(words(lang)['household.otherBooks']),
      `${lang}: said in the page’s language`
    );
    t.deepEqual(
      page
        .byTest('household-other-book')
        .map((n) => [n.props['data-book'], hrefs(n)[0]]),
      ['VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'].map((id) => [
        id,
        `/books?book=${id}&from=${last.from}&to=${last.to}`,
      ]),
      `${lang}: each linked on the part’s own days`
    );
    // task hh7 (Product/UX hh6 S4-2): each shown code kept whole; the ids in
    // the links stay plain. Task ga8 (issue 169): by a nowrap span, no word
    // joiners.
    const whole = (n: TestNode) =>
      allNodes(n)
        .filter((x) =>
          String(x.props.class ?? '')
            .split(/\s+/)
            .includes('whitespace-nowrap')
        )
        .map((x) => textOf(x));
    t.ok(
      page.byTest('household-other-book').every((n) => {
        const code = String(n.props['data-book']).replace(/^VN-/, '');
        return (
          textOf(n).includes(`(${code})`) &&
          !/\u2060/.test(textOf(n)) &&
          whole(n).includes(code)
        );
      }),
      `${lang}: the codes kept whole`
    );
    const note = page.byTest('household-book-status-note').pop()!;
    t.deepEqual(
      [textOf(note).trim(), whole(note)],
      ['Mapped as S2b-HKD (synthetic)', ['S2b-HKD']],
      `${lang}: the note's code kept whole`
    );
    page.unmount();
  }
});

test('r131c (merged with ui r149): the list is read on its period’s last day; a status book’s own days don’t move it', async (t) => {
  // A household on % of revenue until 06-30, then on taxable income: S2a-HKD
  // is kept 01-01..06-30, a span that ends before the year does.
  const listReads = () =>
    reads.filter((r) => r.name === 'accounting-books').map((r) => r.query.asOf);
  const bookReads = () =>
    reads
      .filter((r) => r.name === 'accounting-book')
      .map((r) => [r.query.book, r.query.from, r.query.to]);
  signedIn('en', 'household');

  // The list alone: read once, on the default period's last day.
  reads = [];
  const plain = await mountPage(BOOKS, {
    route: '/books',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(10);
  const yearEnd = listReads();
  t.equal(yearEnd.length, 1, 'the list is read once');
  t.equal(typeof yearEnd[0], 'string', 'on a day (asOf, ui r149)');
  plain.unmount();

  // S2a-HKD by address, no period: read over its status's days; the list
  // stays on the same day, read once (a status book's days that moved the
  // list's day would reload the list, drop the book, and read again).
  reads = [];
  const bare = await mountPage(BOOKS, {
    route: '/books?book=VN-S2a-HKD',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(12);
  t.deepEqual(
    bookReads(),
    [['VN-S2a-HKD', FIRST.from, FIRST.to]],
    'S2a-HKD read on the % of revenue days, once'
  );
  t.deepEqual(
    listReads(),
    yearEnd,
    'the list read once, on the period’s last day, not the status’s'
  );
  t.ok(bare.one('book-status-days'), 'the days are said');
  bare.unmount();

  // A period in the address: the list on its last day, the book over it.
  reads = [];
  const chosen = await mountPage(BOOKS, {
    route: '/books?book=VN-S2a-HKD&from=2026-01-01&to=2026-03-31',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(12);
  t.deepEqual(listReads(), ['2026-03-31'], 'the list on the period’s end');
  t.deepEqual(
    bookReads(),
    [['VN-S2a-HKD', '2026-01-01', '2026-03-31']],
    'the period chosen is read'
  );
  t.notOk(
    chosen.one('book-status-days'),
    'another period: the status’s days aren’t said'
  );
  chosen.unmount();

  // Opened from the list (its link carries the status's days): said.
  const linked = await mountPage(BOOKS, {
    route: `/books?book=VN-S2a-HKD&from=${FIRST.from}&to=${FIRST.to}`,
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(12);
  t.ok(linked.one('book-status-days'), 'the status’s days: said');
  linked.unmount();
});

test('r131b 3: a Circular 99 company: its words, its own books first, the others folded; Forms says Circular 99', async (t) => {
  const list = {
    accountingBooks: {
      count: 4,
      books: [
        BOOK('VN-S03a-DNN', false),
        BOOK('VN-S03b-DNN', false),
        BOOK('VN-S03a-DN', true),
        BOOK('VN-S1a-HKD', false),
      ],
    },
  };
  for (const [type, intro, link] of [
    ['tt99', 'books.intro.tt99', 'forms.booksLink.tt99'],
    ['tt133', 'books.intro', 'forms.booksLink'],
  ] as const) {
    for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
      signedIn(lang, type);
      const m = words(lang);
      const page = await mountPage(BOOKS, {
        route: '/books',
        mocks: mocks(answer(list)),
      });
      await settle(8);
      t.ok(
        flat(page.one('accounting-books')).includes(m[intro]),
        `${type} ${lang}: ${intro}`
      );
      const items = ids(page.byTest('book-item'));
      const others = page.one('books-others');
      t.deepEqual(
        [items[0], items.slice(1)],
        type === 'tt99'
          ? ['VN-S03a-DN', ['VN-S03a-DNN', 'VN-S03b-DNN', 'VN-S1a-HKD']]
          : ['VN-S03a-DN', ['VN-S03a-DNN', 'VN-S03b-DNN', 'VN-S1a-HKD']],
        `${type} ${lang}: what applies first`
      );
      t.ok(
        flat(others).includes(m['books.others'].replace('{n}', '3')),
        `${type} ${lang}: the rest folded under one line`
      );
      t.ok(
        flat(page.where('data-book', 'VN-S03a-DN')[0]).includes(
          m['books.about.VN-S03a-DNN']
        ),
        `${type} ${lang}: S03a-DN says what it is (as S03a-DNN)`
      );
      page.unmount();

      const forms = await mountPage(FORMS, {
        route: '/forms',
        mocks: mocks((name) =>
          name === 'statutory-forms'
            ? { statutoryForms: { count: 0, forms: [] } }
            : {}
        ),
      });
      await settle(8);
      t.equal(
        flat(forms.one('forms-books-link')),
        m[link],
        `${type} ${lang}: Forms links to ${m[link]}`
      );
      forms.unmount();
    }
  }
});

test('r131b 4: the words in en, vi and pl; no issue numbers as "#N"', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    for (const k of [
      'books.intro.tt99',
      'forms.booksLink.tt99',
      'books.others',
      'books.others.household',
      'books.statusDays',
      'household.otherBooks',
      'books.sourceSecondary',
    ]) {
      t.ok(m[k], `${lang}: ${k}`);
      t.notOk(/#\d/.test(m[k] ?? ''), `${lang}: ${k} has no "#N"`);
    }
    t.notOk(
      /133/.test(m['books.sourceSecondary']),
      `${lang}: the layout's source names no circular (the link does)`
    );
    t.ok(/99/.test(m['books.intro.tt99']), `${lang}: Circular 99 named`);
  }
  t.end();
});

test('r132 item 2 (verify2 r131c S3-1): a household’s folded book no status keeps still opens', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'household');
    const page = await mountPage(BOOKS, {
      route: '/books',
      mocks: mocks(answer(HOUSEHOLD_LIST)),
    });
    await settle(8);
    const s1a = page.where('data-book', 'VN-S1a-HKD')[0];
    t.ok(
      allNodes(page.one('books-others')!).includes(s1a),
      `${lang}: S1a-HKD is folded (no status of the year keeps it)`
    );
    t.deepEqual(
      [s1a?.props['data-applies'], hrefs(s1a).find((h) => h.includes('book='))],
      ['yes', '/books?book=VN-S1a-HKD'],
      `${lang}: and still opens, on the address's period (no status days)`
    );
    page.unmount();
  }
});

test('r132 item 3 (verify2 r131c S4-1): Circular 99’s words follow the type on the period’s last day, not today’s', async (t) => {
  const list = (organizationType: string) => ({
    accountingBooks: {
      count: 2,
      books: [BOOK('VN-S03a-DNN', false), BOOK('VN-S03a-DN', true)],
      organizationType,
    },
  });
  // Today's type (the session's) one way, the period's end the other.
  for (const [today, onDay, intro, link] of [
    ['tt133', 'tt99', 'books.intro.tt99', 'forms.booksLink.tt99'],
    ['tt99', 'tt133', 'books.intro', 'forms.booksLink'],
  ] as const) {
    signedIn('en', today);
    const m = words('en');
    const page = await mountPage(BOOKS, {
      route: '/books?from=2026-01-01&to=2026-12-31',
      mocks: mocks(answer(list(onDay))),
    });
    await settle(8);
    t.ok(
      flat(page.one('accounting-books')).includes(m[intro]),
      `today ${today}, ${onDay} on 12-31: Accounting books says ${intro}`
    );
    page.unmount();
    const forms = await mountPage(FORMS, {
      route: '/forms?from=2026-01-01&to=2026-12-31',
      mocks: mocks((name) =>
        name === 'statutory-forms'
          ? { statutoryForms: { count: 0, forms: [], organizationType: onDay } }
          : {}
      ),
    });
    await settle(8);
    t.equal(
      flat(forms.one('forms-books-link')),
      m[link],
      `today ${today}, ${onDay} on 12-31: Forms links to ${m[link]}`
    );
    forms.unmount();
  }
});

test('r132 item 4 (Product/UX r131b S3): a period that takes in another status’s days says so and links to the status’s days', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'household');
    const m = words(lang);
    // S2c-HKD's status (taxable income) keeps it 07-01..12-31; the year
    // takes in the % of revenue days before.
    const wide = await mountPage(BOOKS, {
      route: '/books?book=VN-S2c-HKD&from=2026-01-01&to=2026-12-31',
      mocks: mocks(answer(HOUSEHOLD_LIST)),
    });
    await settle(12);
    const mixed = wide.one('book-status-days-mixed');
    t.ok(
      flat(mixed).startsWith(m['books.statusDaysMixed'].split('{from}')[0]),
      `${lang}: the period takes in another status’s days: said`
    );
    t.deepEqual(
      [
        flat(wide.one('book-status-days-link')),
        hrefs(mixed).find((h) => h.includes('book=')),
      ],
      [
        m['books.statusDaysLink'],
        '/books?book=VN-S2c-HKD&from=2026-07-01&to=2026-12-31',
      ],
      `${lang}: with a link to the status’s days`
    );
    t.notOk(
      wide.one('book-status-days'),
      `${lang}: not the "opened on the days" line`
    );
    wide.unmount();
  }

  // Inside the status's days nothing mixes: neither line.
  signedIn('en', 'household');
  const inside = await mountPage(BOOKS, {
    route: '/books?book=VN-S2c-HKD&from=2026-08-01&to=2026-09-30',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(12);
  t.deepEqual(
    [!!inside.one('book-status-days'), !!inside.one('book-status-days-mixed')],
    [false, false],
    'a period inside the status’s days: neither line'
  );
  inside.unmount();
});

test('r132b item 1 (Product/UX r132 S3-1): the ledger names the Opening Entry in its opening, and marks one in the period', async (t) => {
  const LEDGER_VIEW = (more: Record<string, unknown>) => ({
    ledger: {
      account: '1111 - Tiền Việt Nam',
      isGroup: false,
      accounts: ['1111 - Tiền Việt Nam'],
      rootType: 'Asset',
      currency: 'VND',
      foreignCurrency: null,
      from: '2026-01-01',
      to: '2026-12-31',
      openingFrom: null,
      totals: { debit: '0.00', credit: '5000000.00' },
      movement: '-5000000.00',
      closingBalance: '15000000.00',
      count: 1,
      ...more,
    },
  });
  const line = (name: string, extra: Record<string, unknown> = {}) => ({
    date: '2026-01-01',
    referenceType: 'JournalEntry',
    referenceName: name,
    account: '1111 - Tiền Việt Nam',
    party: null,
    remark: null,
    debit: '0.00',
    credit: '5000000.00',
    balance: '15000000.00',
    ...extra,
  });
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'tt133');
    const m = words(lang);
    const page = await mountPage(LEDGER, {
      route: '/ledger?account=1111&from=2026-01-01&to=2026-12-31',
      mocks: mocks(() =>
        LEDGER_VIEW({
          openingBalance: '20000000.00',
          openingEntries: [{ name: 'JV-0001', date: '2026-01-01' }],
          lines: [line('JV-0002')],
        })
      ),
    });
    await settle(8);
    const named = page.one('ledger-opening-entries');
    t.ok(
      flat(named).includes(m['ledger.openingIncludes']) &&
        hrefs(named).some((h) => h.endsWith('/JV-0001')),
      `${lang}: the opening says it includes the Opening Entry, linked`
    );
    t.notOk(
      flat(page.one('ledger-doc')).startsWith(m['ledger.openingEntry']),
      `${lang}: the day-one expense is a journal entry`
    );
    page.unmount();

    const later = await mountPage(LEDGER, {
      route: '/ledger?account=1111&from=2026-01-01&to=2026-12-31',
      mocks: mocks(() =>
        LEDGER_VIEW({
          openingBalance: '0.00',
          openingEntries: [],
          lines: [
            line('JV-0003', {
              openingEntry: true,
              debit: '10000000.00',
              credit: '0.00',
              balance: '10000000.00',
            }),
          ],
          totals: { debit: '10000000.00', credit: '0.00' },
          closingBalance: '10000000.00',
        })
      ),
    });
    await settle(8);
    t.deepEqual(
      [
        !!later.one('ledger-opening-entries'),
        flat(later.one('ledger-doc')).startsWith(m['ledger.openingEntry']),
      ],
      [false, true],
      `${lang}: an Opening Entry in the period says so on its line`
    );
    later.unmount();
  }
});

test('r132b item 2 (Product/UX r132 S3-2): a period that never touches the status’s days says every day is another status’s', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'household');
    const m = words(lang);
    // S2c-HKD's status keeps it from 07-01; January to June are all before.
    const page = await mountPage(BOOKS, {
      route: '/books?book=VN-S2c-HKD&from=2026-01-01&to=2026-06-30',
      mocks: mocks(answer(HOUSEHOLD_LIST)),
    });
    await settle(12);
    const line = page.one('book-status-days-mixed');
    t.deepEqual(
      [
        line?.props['data-outside'],
        flat(line).startsWith(m['books.statusDaysOutside'].split('{from}')[0]),
        flat(line).includes(m['books.statusDaysOutside'].split('{to}')[1]),
        hrefs(line).find((h) => h.includes('book=')),
      ],
      [
        'yes',
        true,
        true,
        '/books?book=VN-S2c-HKD&from=2026-07-01&to=2026-12-31',
      ],
      `${lang}: outside those days, said so; the same link`
    );
    page.unmount();
  }
  // Overlapping: still "also … mix".
  signedIn('en', 'household');
  const wide = await mountPage(BOOKS, {
    route: '/books?book=VN-S2c-HKD&from=2026-06-01&to=2026-07-31',
    mocks: mocks(answer(HOUSEHOLD_LIST)),
  });
  await settle(12);
  t.equal(
    wide.one('book-status-days-mixed')?.props['data-outside'],
    'no',
    'a period across the change: the "mix" words'
  );
  wide.unmount();
});

/**
 * core2 r133 item 2 (Product/UX r132b S4): as ui r151b's recording
 * document, it finds only what the mounted page shows now, so a focus tried
 * while the list is being reread (its data null) finds nothing, as live.
 */
function recordFocus() {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  const at: { page: Any } = { page: null };
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) =>
      at.page && at.page.one(id) ? { focus: () => calls.push(`#${id}`) } : null,
  };
  return { calls, at, restore: () => void (g.document = saved) };
}
/** Follow a router-link: its handlers in the one click (ui r151b). */
async function follow(n: TestNode | null) {
  const e = { preventDefault() {}, button: 0, defaultPrevented: false };
  await Promise.all(
    [n?.props.onClick]
      .flat()
      .filter((h): h is (e: unknown) => unknown => typeof h === 'function')
      .map((h) => h(e))
  );
  await later();
}
/** The reads answer a task later, as the server does. */
const later = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 15));
    await settle(10);
  }
};
const slowly = (list: unknown) => (name: string, q: Record<string, unknown>) =>
  new Promise((r) => setTimeout(() => r(answer(list)(name, q)), 5));

test('r133 item 2 (Product/UX r132b S4): after "Open it on those days", focus goes to the line that replaces it, whether the list is reread or not', async (t) => {
  signedIn('en', 'household');
  const cases: [string, string, string][] = [
    // S2c: the year to its days, 07-01..12-31: the same end, no reread.
    ['VN-S2c-HKD', '2026-01-01', '2026-12-31'],
    // S2a: the year to 01-01..06-30: the end changes, the list is reread.
    ['VN-S2a-HKD', '2026-01-01', '2026-12-31'],
    ['VN-S2a-HKD', '2026-03-01', '2026-09-30'],
  ];
  for (const [book, from, to] of cases) {
    const rec = recordFocus();
    const page = await mountPage(BOOKS, {
      route: `/books?book=${book}&from=${from}&to=${to}`,
      mocks: mocks(slowly(HOUSEHOLD_LIST)),
    });
    rec.at.page = page;
    try {
      await later();
      await follow(page.one('book-status-days-link'));
      t.deepEqual(
        [rec.calls, !!page.one('book-status-days')],
        [['#book-status-days'], true],
        `${book} from ${from}..${to}: the status days line, focused once`
      );
      rec.calls.length = 0;
      const days = page.route().query;
      await page.push(
        `/books?book=${book}&from=${days.from}&to=${days.to}&x=1`
      );
      await later();
      t.deepEqual(rec.calls, [], `${book}: not again while it stays on them`);
    } finally {
      rec.restore();
      page.unmount();
    }
  }
  // Typing the days into the address isn't following the link: no move.
  for (const [book, days] of [
    ['VN-S2a-HKD', '&from=2026-01-01&to=2026-06-30'],
    ['VN-S2c-HKD', '&from=2026-07-01&to=2026-12-31'],
  ]) {
    const rec = recordFocus();
    const page = await mountPage(BOOKS, {
      route: `/books?book=${book}&from=2026-01-01&to=2026-12-31`,
      mocks: mocks(slowly(HOUSEHOLD_LIST)),
    });
    rec.at.page = page;
    try {
      await later();
      await page.push(`/books?book=${book}${days}`);
      await later();
      t.deepEqual(
        [rec.calls, !!page.one('book-status-days')],
        [[], true],
        `${book}, the days by address: the line shows, focus stays where it was`
      );
    } finally {
      rec.restore();
      page.unmount();
    }
  }
});

/** A household on % of revenue all year: one status, no change. */
const ONE_STATUS_LIST = {
  accountingBooks: {
    count: 8,
    books: [
      BOOK('VN-S03a-DNN', false),
      BOOK('VN-S1a-HKD', true, { kept: false, days: null }),
      BOOK('VN-S2a-HKD', true, {
        kept: true,
        days: { from: '2026-01-01', to: '2026-12-31' },
      }),
      BOOK('VN-S2b-HKD', true, { kept: false, days: null }),
      BOOK('VN-S2c-HKD', true, { kept: false, days: null }),
      BOOK('VN-S2d-HKD', true, { kept: false, days: null }),
      BOOK('VN-S2e-HKD', true, { kept: false, days: null }),
      BOOK('VN-S3a-HKD', true, { kept: true, days: null }),
    ],
  },
};

test('r134 item 0 (Product/UX r131b): a household with one status all year folds every book no status keeps, with the count', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang, 'household');
    const m = words(lang);
    const page = await mountPage(BOOKS, {
      route: '/books',
      mocks: mocks(answer(ONE_STATUS_LIST)),
    });
    await settle(8);
    const others = page.one('books-others');
    const own = page
      .byTest('book-item')
      .filter((n) => !others || !allNodes(others).includes(n));
    t.deepEqual(
      [
        ids(own),
        others
          ? ids(
              allNodes(others).filter(
                (n) => n.props['data-test'] === 'book-item'
              )
            )
          : null,
        flat(others).includes(m['books.others.household'].replace('{n}', '5')),
      ],
      [
        ['VN-S2a-HKD', 'VN-S3a-HKD'],
        ['VN-S1a-HKD', 'VN-S2b-HKD', 'VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'],
        true,
      ],
      `${lang}: S2a-HKD and S3a-HKD its own; the other five folded, said with 5`
    );
    t.equal(
      hrefs(page.where('data-book', 'VN-S2a-HKD')[0]).find((h) =>
        h.includes('book=')
      ),
      '/books?book=VN-S2a-HKD&from=2026-01-01&to=2026-12-31',
      `${lang}: S2a-HKD opens on the year, its status’s days`
    );
    page.unmount();
  }
});

test('r134 item 0 (verifier-2 r133 S4-1, mutant F2): a follow that ends on other days drops the flag; the days reached by hand later move no focus', async (t) => {
  signedIn('en', 'household');
  const rec = recordFocus();
  const page = await mountPage(BOOKS, {
    route: '/books?book=VN-S2a-HKD&from=2026-01-01&to=2026-12-31',
    mocks: mocks(slowly(HOUSEHOLD_LIST)),
  });
  rec.at.page = page;
  try {
    await later();
    // The link, then another period before the reread lands.
    const e = { preventDefault() {}, button: 0, defaultPrevented: false };
    await Promise.all(
      [page.one('book-status-days-link')?.props.onClick]
        .flat()
        .filter((h): h is (e: unknown) => unknown => typeof h === 'function')
        .map((h) => h(e))
    );
    await page.push('/books?book=VN-S2a-HKD&from=2026-03-01&to=2026-09-30');
    await later();
    t.deepEqual(rec.calls, [], 'the list back on other days: no focus');
    await page.push('/books?book=VN-S2a-HKD&from=2026-01-01&to=2026-06-30');
    await later();
    t.deepEqual(
      [rec.calls, !!page.one('book-status-days')],
      [[], true],
      'the days reached by hand: the line shows, focus stays where it was'
    );
  } finally {
    rec.restore();
    page.unmount();
  }
});

test('r131b: teardown: the session as found, the globals this file added removed', (t) => {
  if (shared && saved) {
    const { decider, ...rest } = saved as Any;
    Object.assign(shared.session, rest);
    if (decider) Object.assign((shared.session as Any).decider, decider);
  }
  if (addedNavigator) delete (globalThis as Any).navigator;
  if (addedWindow) delete (globalThis as Any).window;
  t.notEqual(shared?.session.lang, undefined, 'a language left');
  t.equal(
    (shared?.session.companyView as Any)?.organizationType ?? null,
    (saved?.companyView as Any)?.organizationType ?? null,
    'the company view as found'
  );
  t.ok(forgetCompiled() > 0, 'the pages compiled here are forgotten');
  t.end();
});
