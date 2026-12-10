/**
 * issue 112 part 1 (task 112): a household business's page, on the view
 * `GET /api/view/household`, the server mocked, on synthetic pages only
 * (ui/gallery/sample/household.ts; shared rule 9):
 * - one read of the view for the address's period; the preview on top;
 * - money in and out; the revenue against the threshold, its status, the
 *   duty in the page's language once over it, Pacioli's 80 % rule; a year
 *   the table lacks said in words;
 * - the tax status, or that it isn't set;
 * - S1a-HKD's rows, amounts as money, words left as words; a check that
 *   does not tie shown; the PDF from its button;
 * - the link in Reports for a household business only;
 * - the words in en, vi and pl.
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
  HOUSEHOLD_NO_YEAR,
} from '../gallery/sample/household';
import type { HouseholdView } from '../src/lib/household';
import { allNodes, forgetCompiled, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Household.vue');
const SHEET = path.join(src, 'components/HouseholdSheet.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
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
  }
  return shared;
}
function asOwner(lang: Lang = 'en', organizationType = 'household') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-hkd', name: 'Café Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Café Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
let pdfs: Record<string, unknown>[] = [];
let saved: string[] = [];
function mocks(answer: (q: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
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
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
    'lib/download': {
      downloadBytes: (_b: Uint8Array, name: string) => void saved.push(name),
    },
  };
}

async function sheet(h: HouseholdView, lang: Lang = 'en') {
  asOwner(lang);
  return mountPage(SHEET, { props: { h }, mocks: mocks(() => ({})) });
}

test('issue 112 1: the page: one read for the period, the preview on top, the PDF', async (t) => {
  asOwner();
  reads = [];
  pdfs = [];
  saved = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-08-01&to=2026-08-31',
    mocks: mocks(() => ({ household: HOUSEHOLD_NEAR })),
  });
  t.deepEqual(
    reads,
    [{ name: 'household', query: { from: '2026-08-01', to: '2026-08-31' } }],
    'reads the household view once, for the address’s period'
  );
  t.equal(
    page.text('household-preview'),
    en()['household.preview'],
    'the preview'
  );
  t.ok(page.before('household-preview', 'household-sheet'), 'on top');
  await page.click('household-pdf');
  t.deepEqual(
    [pdfs, saved],
    [
      [{ book: 'VN-S1a-HKD', from: '2026-08-01', to: '2026-08-31' }],
      ['VN-S1a-HKD-2026-08-01-2026-08-31.pdf'],
    ],
    'the PDF: S1a-HKD for the period, saved under its name'
  );
  page.unmount();

  const failing = await mountPage(PAGE, {
    route: '/household?from=2026-08-01&to=2026-08-31',
    mocks: mocks(
      () =>
        new ApiError(
          422,
          'BUSINESS_RULE_VIOLATION',
          'This company is not a household business',
          null
        )
    ),
  });
  t.ok(
    flat(failing.root).includes('This company is not a household business'),
    'a refusal is shown, with the preview'
  );
  t.ok(failing.one('household-preview'), 'the preview still on top');
  failing.unmount();
});

test('issue 112 2: near the threshold: money in and out, the status, the rule, no duty', async (t) => {
  const s = await sheet(HOUSEHOLD_NEAR);
  t.deepEqual(
    [s.text('household-in'), s.text('household-out')],
    ['100,000,000', '12,500,000'],
    'money in and out, as whole đồng'
  );
  t.equal(s.text('household-status'), en()['household.status.near'], 'near');
  t.ok(
    s.text('household-revenue').includes('800,000,000'),
    `the revenue for the year: ${s.text('household-revenue')}`
  );
  t.ok(/80 %/.test(s.text('household-rule')), 'the 80 % rule, in words');
  t.notOk(s.one('household-duty'), 'no duty while under it');
  t.ok(
    s.text('household-tax-status').includes('Not subject to VAT or PIT'),
    'the tax status, in the page’s language'
  );
  const rows = allNodes(s.one('household-book-table')!).filter(
    (n) => n.tag === 'tr' && n.props['data-kind'] !== undefined
  );
  t.deepEqual(
    rows.map((r) => [
      r.props['data-kind'],
      ...allNodes(r)
        .filter((n) => n.tag === 'td')
        .map((n) => flat(n)),
    ]),
    [
      [
        'entry',
        '2026-08-15',
        'Bán hàng tại quầy ngày 15/08/2026 (2 hóa đơn)',
        '100,000,000',
      ],
      ['total', '', 'Tổng cộng', '100,000,000'],
    ],
    'S1a-HKD: a till day and the total'
  );
  // #71: the book scrolls in its own frame, focusable and named.
  const frame = s.one('household-book-frame')!;
  t.deepEqual(
    [
      frame.props.role,
      String(frame.props.tabindex),
      !!frame.props['aria-label'],
    ],
    ['region', '0', true],
    'the book’s frame: a named region that takes focus'
  );
  s.unmount();
});

test('issue 112 3: over it: the duty in the page’s language; no status set; a year the table lacks', async (t) => {
  const vi = await sheet(HOUSEHOLD_CROSSED, 'vi');
  t.equal(
    vi.text('household-status'),
    words('vi')['household.status.crossed'],
    'đã vượt ngưỡng'
  );
  t.ok(/30 ngày/.test(vi.text('household-duty')), 'the duty, in Vietnamese');
  t.ok(
    vi.text('household-crossed-on').includes('15'),
    'over it since 15 November'
  );
  t.ok(
    vi
      .text('household-tax-status')
      .includes(words('vi')['household.taxStatusUnset']),
    'no tax status set: said'
  );
  vi.unmount();
  const old = await sheet(HOUSEHOLD_NO_YEAR);
  t.equal(
    old.text('household-threshold-refused'),
    en()['household.thresholdNoYear'],
    'a year the table lacks, in words'
  );
  t.notOk(old.one('household-status'), 'no status for it');
  old.unmount();
});

test('issue 112 4: words in an amount cell stay words; a check that does not tie is shown', async (t) => {
  const words68 = 'Chưa xác nhận thuế suất (Nghị định 68/2026)';
  const odd: HouseholdView = {
    ...HOUSEHOLD_NEAR,
    book: {
      ...HOUSEHOLD_NEAR.book,
      sections: [
        {
          key: 'x',
          heading: '',
          rows: [
            {
              kind: 'groupVat',
              cells: {
                postingDate: '',
                description: 'Thuế GTGT',
                amount: words68,
              },
            },
          ],
        },
      ],
      checks: [
        {
          id: 'revenue-equals-till-plus-other',
          label: { local: 'Tổng doanh thu = bán tại quầy + khác', en: '' },
          ties: false,
          differences: ['till 1.00 + other 0.00 = 1.00, book 2.00'],
        },
      ],
    },
  };
  const s = await sheet(odd);
  t.ok(
    flat(s.one('household-book-table')).includes(words68),
    'the words, as they are'
  );
  t.ok(
    s.text('household-untied').includes('book 2.00'),
    'the difference shown'
  );
  s.unmount();
});

test('issue 112 5: Reports → the household page, for a household business only', async (t) => {
  const navFor = async (type: string) => {
    asOwner('en', type);
    const n = await mountPage(path.join(src, 'components/NavBar.vue'), {
      route: '/tb',
      mocks: mocks(() => ({})),
    });
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/household'
    );
    n.unmount();
    return link ? flat(link) : null;
  };
  t.deepEqual(
    [await navFor('household'), await navFor('tt133')],
    [en()['nav.household'], null],
    'in Reports for a household business only'
  );
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [nav.ROUTE_TITLES.household, nav.PAGE_WIDTHS.household],
    ['household.title', '72'],
    'its tab title and width'
  );
});

test('issue 112 6: the words, in en, vi and pl', async (t) => {
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('household.') || k === 'nav.household'
  );
  t.ok(keys.length >= 20, `the page’s words (${keys.length})`);
  const params = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => w[k] === undefined),
      [],
      `${lang}: every word`
    );
    t.deepEqual(
      keys.filter(
        (k) => w[k] && params(w[k]).join() !== params(en()[k]).join()
      ),
      [],
      `${lang}: the same placeholders`
    );
  }
  t.equal(words('vi')['household.moneyIn'], 'Tiền vào', 'vi: tiền vào');
  t.equal(words('vi')['household.moneyOut'], 'Tiền ra', 'vi: tiền ra');
});

test('issue 112: teardown', (t) => {
  // A later spec's nav reads the country and type (testNavSections,
  // testApprovalUi): leave the session as found.
  const s = ses();
  s.signOut();
  Object.assign(s.session, { company: null, companyView: null, lang: 'en' });
  t.equal(s.session.companyView, null, 'no company view left behind');
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
