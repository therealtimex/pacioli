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
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  HOUSEHOLD_CROSSED,
  HOUSEHOLD_NEAR,
  HOUSEHOLD_NO_YEAR,
  HOUSEHOLD_S2A,
} from '../gallery/sample/household';
import type { HouseholdView } from '../src/lib/household';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import { fillRowReason, openRow, rowOpen, saveRow } from './settingsRowDriver';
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
/**
 * Task ga8 (issue 169): a value kept whole by a nowrap span (WholeText),
 * with no word joiner left in what the node shows.
 */
const wholeIn = (n: TestNode | null | undefined, value: string) =>
  !!n &&
  !/\u2060/.test(textOf(n)) &&
  allNodes(n).some(
    (x) =>
      String(x.props.class ?? '').split(/\s+/).includes('whitespace-nowrap') &&
      textOf(x) === value
  );
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
let pdfs: Record<string, unknown>[] = [];
let saved: string[] = [];
let posts: Any[] = [];
function mocks(answer: (q: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      return { settings: {}, changed: true, actionId: 'APA-0009' };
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

/**
 * Task set3 (issue 142): Settings opened on the household tax status row,
 * as the page's Change link opens it (?focus=household-tax-status).
 */
async function statusRow(
  setApprovalSettings: (...a: Any[]) => unknown,
  /** task hh6: settings over the defaults (a status in force, correctable). */
  over: Record<string, unknown> = {}
) {
  const api = {
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        organizationType: 'household',
        householdTaxStatus: {
          asOf: '2026-11-30',
          status: null,
          effectiveFrom: null,
        },
        ...over,
      },
    }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings,
  };
  const page = await mountPage(path.join(src, 'pages/Settings.vue'), {
    route: '/settings?focus=household-tax-status',
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
    },
  });
  await waitFor(() => rowOpen(page, 'household-tax-status'));
  return page;
}
/** The second status, a reason, Save. */
async function chooseAndSave(page: Awaited<ReturnType<typeof statusRow>>) {
  const choice = page.byTest('household-tax-status-choice')[1];
  (choice.props.onChange as (e: unknown) => void)({});
  await settle();
  fillRowReason(page, 'household-tax-status', 'synthetic');
  await saveRow(page, 'household-tax-status');
  for (let i = 0; i < 10; i++) await settle(2);
}
/** The row's refusal, without its "Not saved" title. */
const rowError = (page: Awaited<ReturnType<typeof statusRow>>) =>
  flat(page.where('id', 'household-tax-status-error')[0]).replace(
    en()['settingsRow.notSaved'],
    ''
  );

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
  t.ok(/80%/.test(s.text('household-rule')), 'the 80% rule, in words');
  t.notOk(s.one('household-duty'), 'no duty while under it');
  t.notOk(
    s.one('household-duty-register-by'),
    'no registration date while under it'
  );
  t.ok(
    s.one('household-duty-other'),
    "Decree 254's triggers show whatever the revenue (from 1 July 2026)"
  );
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
      // v2: each section under its heading (the business location).
      ['heading'],
      [
        'entry',
        '2026-08-15',
        'Bán hàng tại quầy ngày 15/08/2026 (2 hóa đơn)',
        '100,000,000',
      ],
      ['total', '', 'Tổng cộng Total', '100,000,000'],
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
  // #140 (task hh6): the date to register by, the page's own words and
  // date; Decree 254's triggers under it.
  t.equal(
    vi.text('household-duty-register-by'),
    words('vi')['household.einvoiceRegisterBy']
      .replace('{by}', '2027-01-30')
      .replace('{quarter}', 'quý IV/2026'),
    'register by 2027-01-30, after quý IV/2026'
  );
  // task hh7 (Product/UX hh7 S3-1): the date kept whole; task ga8: by a
  // span, not word joiners.
  t.ok(
    wholeIn(vi.one('household-duty-register-by'), '2027-01-30'),
    'the register-by date kept whole'
  );
  t.ok(
    /254\/2026/.test(vi.text('household-duty-other')),
    "Decree 254's other triggers, in Vietnamese"
  );
  // task hh7 (Product/UX hh6 S4-1): the date is the alert's last sentence;
  // the triggers stay apart.
  t.deepEqual(
    [
      vi.text('household-duty').endsWith(vi.text('household-duty-register-by')),
      vi.text('household-duty').includes('254/2026'),
    ],
    [true, false],
    'register-by inside the alert, last; the triggers outside it'
  );
  t.ok(
    vi.text('household-crossed-on').includes('15'),
    'over it since 15 November'
  );
  t.ok(
    vi
      .text('household-tax-status')
      .includes(words('vi')['household.taxStatusUnsetOther']),
    'no tax status set: said (the owner sets it on this page)'
  );
  // v2 (Product/UX S2-1): with no status, no book is presented as theirs.
  t.deepEqual(
    [
      vi.text('household-book-heading'),
      plain(vi.text('household-book-needs-status')),
    ],
    [
      words('vi')['household.revenueLines'],
      words('vi')['household.bookNeedsStatusOther'],
    ],
    'no status: "Doanh thu trong kỳ", and why there is no book yet'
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
  // task hh7 (Product/UX hh7 S3-1): in English too, the date kept whole.
  const enCrossed = await sheet(HOUSEHOLD_CROSSED);
  t.ok(
    wholeIn(enCrossed.one('household-duty-register-by'), '2027-01-30'),
    'en: the register-by date never breaks at its hyphens'
  );
  enCrossed.unmount();
  // #140 (task hh6), last: mounting pl sets the session's language.
  const pl = await sheet(HOUSEHOLD_CROSSED, 'pl');
  t.ok(
    pl.text('household-duty-register-by').includes('30.01.2027') &&
      pl.text('household-duty-register-by').includes('IV kwartał 2026'),
    `pl writes the date its own way: ${pl.text('household-duty-register-by')}`
  );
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
            // task ga8 (Product/UX ga8 ask 4 Q3): a book with no entries
            // shows no table, so one entry here.
            {
              kind: 'entry',
              cells: {
                postingDate: '2026-11-03',
                description: 'Bán hàng (synthetic)',
                amount: '1.00',
              },
            },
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

test('issue 112 5: the household page in the menu, for a household business only (task vn12 piece 7: no longer inside Reports)', async (t) => {
  const navFor = async (type: string) => {
    asOwner('en', type);
    const n = await mountPage(path.join(src, 'components/NavBar.vue'), {
      route: '/',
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
    'in the menu for a household business only'
  );
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [nav.ROUTE_TITLES.household, nav.PAGE_WIDTHS.household],
    ['household.title', '72'],
    'its tab title and width'
  );
});

test('issue 112 v2 1: % of revenue: S2a-HKD by business line, the change said; vi: the threshold line in Vietnamese', async (t) => {
  const s = await sheet(HOUSEHOLD_S2A);
  t.ok(
    s.text('household-book-heading').endsWith('(S2a-HKD)'),
    `the status's book, its code: ${s.text('household-book-heading')}`
  );
  t.ok(
    // task hh7 (Product/UX hh6 S4-2): the code kept whole; task ga8
    // (Product/UX ga8 ask 4 Q2): a span on the code only.
    wholeIn(s.one('household-book-heading'), 'S2a-HKD'),
    'the code kept whole'
  );
  t.notOk(s.one('household-book-needs-status'), 'no "choose a status" line');
  const heads = allNodes(s.one('household-book-table')!)
    .filter((n) => n.tag === 'tr' && n.props['data-kind'] === 'heading')
    .map((n) => flat(n));
  t.deepEqual(
    heads,
    [
      '1. Ngành nghề: Bánh ngọt',
      '2. Ngành nghề: Đồ uống',
      'Tổng số thuế phải nộp',
    ],
    "each business line's group, then the tax payable, under its heading"
  );
  t.ok(
    flat(s.one('household-book-table')).includes('Chưa chọn nhóm ngành nghề'),
    'the tax rows say no sector group is chosen yet (issue 134)'
  );
  // task 112b: a change inside the period now splits the book (one per
  // status, testHousehold112bPage); one part says no change.
  t.notOk(s.one('household-status-changed'), 'one part: no change line');
  s.unmount();

  const vi = await sheet(
    {
      ...HOUSEHOLD_CROSSED,
      threshold: { ...HOUSEHOLD_CROSSED.threshold!, percentOfThreshold: 112.5 },
    },
    'vi'
  );
  const limit = vi.text('household-limit');
  t.ok(
    /112,5%/.test(limit) && /Nghị định 141\/2026/.test(limit),
    `vi: "112,5%" and the decree in Vietnamese: ${limit}`
  );
  t.notOk(/Decree|in force/.test(limit), 'vi: no English in the line');
  vi.unmount();
  const pl = await sheet(
    {
      ...HOUSEHOLD_CROSSED,
      threshold: { ...HOUSEHOLD_CROSSED.threshold!, percentOfThreshold: 112.5 },
    },
    'pl'
  );
  t.ok(
    /112,5%/.test(pl.text('household-limit')) &&
      /Dekret 141/.test(pl.text('household-limit')),
    `pl: ${pl.text('household-limit')}`
  );
  pl.unmount();
});

for (const lang of ['vi', 'en', 'pl'] as const) {
  test(`vn12 (issue 188, the verifier’s v10 S3) ${lang}: the book’s fixed rows in the reader’s words too, once each; a sale’s row has none`, async (t) => {
    const s = await sheet(HOUSEHOLD_S2A, lang);
    const fixed = HOUSEHOLD_S2A.book.sections
      .flatMap((x) => x.rows)
      .filter((r) => r.kind !== 'entry' && r.cells.description);
    t.ok(fixed.length >= 5, 'the sample has the groups’ and the payable rows');
    t.deepEqual(
      s.byTest('household-row-words').map((n) => flat(n)),
      lang === 'vi' ? [] : fixed.map((r) => words(lang)[`books.row.${r.kind}`]),
      lang === 'vi'
        ? 'Vietnamese: the form’s words, said once'
        : 'each fixed row has its words, in the rows’ order'
    );
    s.unmount();
  });
}

test("issue 112 v2 2: the page prints the status's book; no PDF without one", async (t) => {
  asOwner();
  pdfs = [];
  saved = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-10-01&to=2026-12-31',
    mocks: mocks(() => ({ household: HOUSEHOLD_S2A })),
  });
  await page.click('household-pdf');
  t.deepEqual(
    pdfs,
    [{ book: 'VN-S2a-HKD', from: '2026-10-01', to: '2026-12-31' }],
    "the PDF is S2a-HKD, the status's book"
  );
  page.unmount();
  const none = await mountPage(PAGE, {
    route: '/household?from=2026-11-01&to=2026-11-30',
    mocks: mocks(() => ({ household: HOUSEHOLD_CROSSED })),
  });
  t.notOk(none.one('household-pdf'), 'no status: no PDF');
  t.equal(
    plain(none.text('household-book-needs-status')),
    en()['household.bookNeedsStatusOwner'],
    'the owner is asked to choose the status first'
  );
  none.unmount();
  const later = await mountPage(PAGE, {
    route: '/household?from=2026-11-01&to=2026-11-30',
    mocks: mocks(() => ({
      household: {
        ...HOUSEHOLD_CROSSED,
        bookFor: { status: 'taxableIncome', book: null, changes: [] },
      },
    })),
  });
  t.deepEqual(
    [!!later.one('household-pdf'), later.text('household-book-later')],
    [false, en()['household.bookLater']],
    'taxable income: S2b–S2e come later, no PDF'
  );
  later.unmount();
});

test('ui r153 3: the tax status refused for a day the company wasn’t a household: said in words, not the server’s English', async (t) => {
  asOwner();
  const m = mocks(() => ({ household: HOUSEHOLD_CROSSED }));
  (m['lib/useApi'].api as Any).setApprovalSettings = async () => {
    throw new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'This company is not a household business on 2026-01-01 (organizationType: tt133); the tax status is for a Vietnamese household business (household, Circular 152/2025) only, from a day it is one.',
      { reason: 'NOT_HOUSEHOLD', organizationType: 'tt133', asOf: '2026-01-01' }
    );
  };
  // task set3: in Settings' Tax group, where the page's Change goes.
  const page = await statusRow(
    (m['lib/useApi'].api as Any).setApprovalSettings as () => unknown
  );
  try {
    await chooseAndSave(page);
    t.equal(
      rowError(page),
      en()
        ['household.notHouseholdOn'].replace('{date}', '2026-01-01')
        .replace('{type}', en()['orgType.tt133']),
      'the day, the type then, in words'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

// task hh6 (issue 136 follow-up 5): the 2-year lock and the 3 billion
// rule were shown as "CODE: the server's English"; now the server's own
// words (details.words) in the page's language.
for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`task hh6 item 3 (${lang}): INCOME_METHOD_LOCKED and REVENUE_METHOD_ENDED in the owner’s language`, async (t) => {
    const refusals: [string, Record<string, string>][] = [
      [
        'INCOME_METHOD_LOCKED',
        {
          en: 'Locked until 2028 (synthetic en).',
          vi: 'Khóa đến năm 2028 (synthetic vi).',
          pl: 'Zablokowane do 2028 (synthetic pl).',
        },
      ],
      [
        'REVENUE_METHOD_ENDED',
        {
          en: 'Over 3 billion in 2025 (synthetic en).',
          vi: 'Trên 03 tỷ năm 2025 (synthetic vi).',
          pl: 'Ponad 3 mld w 2025 (synthetic pl).',
        },
      ],
    ];
    for (const [reason, w] of refusals) {
      asOwner(lang);
      const page = await statusRow(async () => {
        throw new ApiError(
          422,
          'BUSINESS_RULE_VIOLATION',
          'The server’s English, never shown.',
          { reason, words: w }
        );
      });
      try {
        await chooseAndSave(page);
        const shown = flat(
          page.where('id', 'household-tax-status-error')[0]
        ).replace(words(lang)['settingsRow.notSaved'], '');
        t.equal(shown, w[lang], `${reason}: the words in ${lang}`);
        t.notOk(
          /BUSINESS_RULE_VIOLATION|server’s English/.test(shown),
          `${reason}: no code, no server English`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('task hh6 item 4: today’s entry, made by mistake, is corrected with its own tick', async (t) => {
  const IN_FORCE = {
    thisFiscalYearStart: '2026-01-01',
    householdTaxStatus: {
      asOf: '2026-12-14',
      status: 'taxableIncome',
      effectiveFrom: '2026-01-01',
      correctable: {
        seq: 1,
        status: 'taxableIncome',
        effectiveFrom: '2026-01-01',
      },
    },
  };
  const box = (page: Awaited<ReturnType<typeof statusRow>>) =>
    page.byTest('household-tax-status-correction-box')[0];
  const choose = async (
    page: Awaited<ReturnType<typeof statusRow>>,
    i: number
  ) => {
    const choice = page.byTest('household-tax-status-choice')[i];
    (choice.props.onChange as (e: unknown) => void)({});
    await settle();
  };
  const save = async (page: Awaited<ReturnType<typeof statusRow>>) => {
    fillRowReason(page, 'household-tax-status', 'nhập nhầm (synthetic)');
    await saveRow(page, 'household-tax-status');
    for (let i = 0; i < 10; i++) await settle(2);
  };

  // Ticked: the correction goes with the status.
  asOwner();
  let posts: Any[] = [];
  let page = await statusRow(async (_tok: string, body: Any) => {
    posts.push(body.householdTaxStatus);
    return { settings: {}, changed: true };
  }, IN_FORCE);
  try {
    t.notOk(box(page), 'the same status: no tick offered');
    await choose(page, 1);
    t.ok(box(page), 'another status on the same day: the tick is offered');
    t.equal(
      flat(page.byTest('household-tax-status-correction')[0]).includes(
        en()['household.taxStatusCorrection'].replace('{day}', '2026-01-01')
      ),
      true,
      'it names the entry’s day'
    );
    // Product/UX answer 2 S3-1: the box stays beside its sentence on a
    // phone (one items-start line, no wrapping row).
    t.deepEqual(
      [
        String(box(page).props.class).split(' ').sort().join(' '),
        /flex-wrap/.test(
          String(page.byTest('household-tax-status-correction')[0].props.class)
        ),
      ],
      ['flex-shrink-0 h-4 mt-0.5 w-4', false],
      'the box keeps its size and sits level with the label’s first line'
    );
    (box(page).props['onUpdate:modelValue'] as (v: boolean) => void)(true);
    await settle();
    await save(page);
    t.deepEqual(
      posts,
      [
        {
          status: 'revenuePercent',
          effectiveFrom: '2026-01-01',
          correction: true,
        },
      ],
      'sent with correction: true'
    );
  } finally {
    page.unmount();
  }

  // Not ticked, and the lock refuses: the hint says how to correct.
  asOwner();
  posts = [];
  page = await statusRow(async (_tok: string, body: Any) => {
    posts.push(body.householdTaxStatus);
    throw new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'Locked.', {
      reason: 'INCOME_METHOD_LOCKED',
      words: { en: 'Locked (synthetic).', vi: 'Khóa.', pl: 'Blokada.' },
    });
  }, IN_FORCE);
  try {
    await choose(page, 1);
    await save(page);
    t.deepEqual(
      posts,
      [{ status: 'revenuePercent', effectiveFrom: '2026-01-01' }],
      'not ticked: no correction key'
    );
    t.equal(
      rowError(page),
      `Locked (synthetic). ${en()['household.taxStatusCorrectionHint'].replace(
        '{day}',
        '2026-01-01'
      )}`,
      'the lock’s words, then how to correct today’s mistake'
    );
  } finally {
    page.unmount();
  }

  // Nothing correctable today: no tick.
  asOwner();
  page = await statusRow(async () => ({ settings: {} }), {
    ...IN_FORCE,
    householdTaxStatus: { ...IN_FORCE.householdTaxStatus, correctable: null },
  });
  try {
    await choose(page, 1);
    t.notOk(box(page), 'recorded another day: no tick');
  } finally {
    page.unmount();
  }
  t.end();
});

test('task vn12 (issue 189): a change that hasn’t started is taken back, to the status in force today', async (t) => {
  asOwner();
  const posts: Any[] = [];
  const page = await statusRow(
    async (_tok: string, body: Any) => {
      posts.push(body.householdTaxStatus);
      return { settings: {}, changed: true };
    },
    {
      thisFiscalYearStart: '2026-01-01',
      householdTaxStatus: {
        asOf: '2026-12-16',
        status: 'revenuePercent',
        effectiveFrom: '2026-01-01',
        correctable: {
          seq: 2,
          status: 'taxableIncome',
          effectiveFrom: '2027-01-01',
          until: '2027-04-30',
        },
      },
    }
  );
  try {
    const row = flat(page.byTest('household-tax-status-correction')[0]);
    t.ok(
      row.includes(
        en()
          ['household.taxStatusTakeBack'].replace('{day}', '2027-01-01')
          .replace(
            '{status}',
            en()['household.taxStatusName.taxableIncome']
          )
      ) &&
        row.includes(
          en()['household.taxStatusTakeBackHelp'].replace(
            '{until}',
            '2027-04-30'
          )
        ),
      'the row opens on that day, with the tick and its last day'
    );
    // Only opened: not an edit, so another row may open in its place.
    await openRow(page, 'po-threshold');
    t.deepEqual(
      [
        rowOpen(page, 'household-tax-status'),
        rowOpen(page, 'po-threshold'),
      ],
      [false, true],
      'untouched, the row gives way'
    );
    await openRow(page, 'household-tax-status');
    const box = page.byTest('household-tax-status-correction-box')[0];
    (box.props['onUpdate:modelValue'] as (v: boolean) => void)(true);
    await settle();
    await openRow(page, 'po-threshold');
    t.deepEqual(
      [
        rowOpen(page, 'household-tax-status'),
        rowOpen(page, 'po-threshold'),
      ],
      [true, false],
      'ticked, it is an edit and stays'
    );
    fillRowReason(page, 'household-tax-status', 'đổi lại (synthetic)');
    // Not ticked: said at the tick, nothing sent (Product/UX ask 1 S3-2).
    (box.props['onUpdate:modelValue'] as (v: boolean) => void)(false);
    await settle();
    await saveRow(page, 'household-tax-status');
    t.deepEqual(
      [posts.length, rowError(page)],
      [
        0,
        en()['household.taxStatusTakeBackTick'].replace('{day}', '2027-01-01'),
      ],
      'without the tick nothing is sent, and the row says what to tick'
    );
    (box.props['onUpdate:modelValue'] as (v: boolean) => void)(true);
    await settle();
    await saveRow(page, 'household-tax-status');
    for (let i = 0; i < 10; i++) await settle(2);
    t.deepEqual(
      posts,
      [
        {
          status: 'revenuePercent',
          effectiveFrom: '2027-01-01',
          correction: true,
        },
      ],
      'saved, though it is the status in force today'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('task vn12 (Product/UX ask 1b S3-4): from 1 January the row says how to take the status back', async (t) => {
  asOwner();
  const page = await statusRow(async () => ({ settings: {}, changed: true }), {
    thisFiscalYearStart: '2027-01-01',
    householdTaxStatus: {
      asOf: '2027-01-05',
      status: 'taxableIncome',
      effectiveFrom: '2027-01-01',
      correctable: {
        seq: 2,
        status: 'taxableIncome',
        effectiveFrom: '2027-01-01',
        until: '2027-04-30',
      },
    },
  });
  try {
    const pick = page.byTest('household-tax-status-take-back-pick');
    t.equal(
      flat(pick[0]),
      en()
        ['household.taxStatusTakeBackPick'].replace(
          '{status}',
          en()['household.taxStatusName.taxableIncome']
        )
        .replace('{day}', '2027-01-01')
        .replace('{until}', '2027-04-30'),
      'opened on the status in force: choose another one first'
    );
    const choice = page.byTest('household-tax-status-choice')[1];
    (choice.props.onChange as (e: unknown) => void)({});
    await settle();
    t.ok(
      page.byTest('household-tax-status-correction-box')[0],
      'another status: the tick'
    );
    t.notOk(
      page.byTest('household-tax-status-take-back-pick')[0],
      'in place of the line'
    );
  } finally {
    page.unmount();
  }
  // Follow-up 4: an earlier run still locks, so the server would refuse it.
  const locked = await statusRow(async () => ({ settings: {}, changed: true }), {
    thisFiscalYearStart: '2027-01-01',
    householdTaxStatus: {
      asOf: '2027-01-05',
      status: 'taxableIncome',
      effectiveFrom: '2027-01-01',
      correctable: {
        seq: 2,
        status: 'taxableIncome',
        effectiveFrom: '2027-01-01',
        until: '2027-04-30',
        to: ['notSubject'],
      },
    },
  });
  try {
    t.notOk(
      locked.byTest('household-tax-status-take-back-pick')[0],
      'not offered'
    );
    const boxes: boolean[] = [];
    for (const i of [1, 0]) {
      const c = locked.byTest('household-tax-status-choice')[i];
      (c.props.onChange as (e: unknown) => void)({});
      await settle();
      boxes.push(
        !!locked.byTest('household-tax-status-correction-box')[0]
      );
    }
    t.deepEqual(
      boxes,
      [false, true],
      'no tick for PIT on revenue; not subject can still correct it'
    );
  } finally {
    locked.unmount();
  }
  // Already taken back: nothing is offered as if it were still to do.
  const done = await statusRow(async () => ({ settings: {}, changed: true }), {
    thisFiscalYearStart: '2027-01-01',
    householdTaxStatus: {
      asOf: '2027-01-05',
      status: 'revenuePercent',
      effectiveFrom: '2027-01-01',
      correctable: {
        seq: 3,
        status: 'revenuePercent',
        effectiveFrom: '2027-01-01',
        until: '2027-04-30',
      },
    },
  });
  try {
    t.notOk(
      done.byTest('household-tax-status-take-back-pick')[0],
      'taken back: no such line'
    );
  } finally {
    done.unmount();
  }
  t.end();
});

// task hh7 (issue 136): a second status for a recorded day is refused on
// the normal path; the row shows the server's words in the page's language
// and, when the entry may still be corrected today, how to tick it.
for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`task hh7 (${lang}): STATUS_DATE_TAKEN on the household status row`, async (t) => {
    const w = {
      en: 'Already recorded (synthetic en).',
      vi: 'Đã có dòng (synthetic vi).',
      pl: 'Już zapisany (synthetic pl).',
    };
    const IN_FORCE = (correctable: boolean) => ({
      thisFiscalYearStart: '2026-01-01',
      householdTaxStatus: {
        asOf: '2026-12-14',
        status: 'taxableIncome',
        effectiveFrom: '2026-01-01',
        correctable: correctable
          ? { seq: 1, status: 'taxableIncome', effectiveFrom: '2026-01-01' }
          : null,
      },
    });
    for (const correctable of [true, false]) {
      asOwner(lang);
      const page = await statusRow(async () => {
        throw new ApiError(
          422,
          'BUSINESS_RULE_VIOLATION',
          'The server’s English, never shown.',
          { reason: 'STATUS_DATE_TAKEN', correctable, words: w }
        );
      }, IN_FORCE(correctable));
      try {
        // Not subject, on the entry's own day, not ticked.
        const choice = page.byTest('household-tax-status-choice')[0];
        (choice.props.onChange as (e: unknown) => void)({});
        await settle();
        fillRowReason(page, 'household-tax-status', 'đổi (synthetic)');
        await saveRow(page, 'household-tax-status');
        for (let i = 0; i < 10; i++) await settle(2);
        const shown = flat(
          page.where('id', 'household-tax-status-error')[0]
        ).replace(words(lang)['settingsRow.notSaved'], '');
        t.equal(
          shown,
          correctable
            ? `${w[lang]} ${words(lang)['household.taxStatusCorrectionTick']}`
            : w[lang],
          correctable
            ? 'recorded today: the words, then how to tick the correction'
            : 'recorded another day: the words alone'
        );
        t.notOk(
          /STATUS_DATE_TAKEN|BUSINESS_RULE_VIOLATION|server’s English/.test(
            shown
          ),
          'no code, no server English'
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('ui r154 1 (Product/UX r153 S4-4): the tax status refused for a day before the company became a household names the day it became one', async (t) => {
  asOwner();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const th =
    require('../src/lib/typeHistory') as typeof import('../src/lib/typeHistory');
  const types = {
    booksStart: '2026-01-01',
    today: '2026-12-10',
    dnnForms: false,
    dnnBooks: false,
    types: [
      {
        organizationType: 'tt133',
        from: '2026-01-01',
        to: '2026-02-28',
        dnnForms: true,
        dnnBooks: true,
      },
      {
        organizationType: 'household',
        from: '2026-03-01',
        to: null,
        dnnForms: false,
        dnnBooks: false,
      },
    ],
  };
  const m = mocks(() => ({ household: HOUSEHOLD_CROSSED }));
  // The history App.vue reads at sign-in, for this company.
  th.typeHistory.companyId = ses().session.company?.id ?? null;
  th.typeHistory.types = types as never;
  (m['lib/useApi'].api as Any).setApprovalSettings = async () => {
    throw new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'This company is not a household business on 2026-01-01 (organizationType: tt133); …',
      {
        reason: 'NOT_HOUSEHOLD',
        organizationType: 'tt133',
        asOf: '2026-01-01',
      }
    );
  };
  // task set3: in Settings' Tax group, where the page's Change goes.
  const page = await statusRow(
    (m['lib/useApi'].api as Any).setApprovalSettings as () => unknown
  );
  try {
    await chooseAndSave(page);
    t.equal(
      rowError(page),
      en()
        ['household.notHouseholdUntil'].replace('{date}', '2026-01-01')
        .replace('{type}', en()['orgType.tt133'])
        .split('{from}')
        .join('2026-03-01'),
      'the day refused, the type then, and the day it became a household'
    );
    t.equal(
      th.householdFromAfter(types, '2026-03-01'),
      null,
      'a household already that day: no later day'
    );
  } finally {
    th.clearTypeHistory();
    page.unmount();
  }
  t.end();
});

test('issue 112 v2 3 (task set3): the owner sets the tax status in Settings; the page links there', async (t) => {
  asOwner();
  reads = [];
  posts = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-11-01&to=2026-11-30',
    mocks: mocks(() => ({ household: HOUSEHOLD_CROSSED })),
  });
  t.equal(
    page.text('household-tax-status-unset'),
    en()['household.taxStatusUnsetOwner'],
    'not set: "set it with Change"'
  );
  t.equal(
    page.one('household-tax-status-change')?.props.href,
    '/settings?focus=household-tax-status',
    'Change opens the row in Settings (Product/UX Q5)'
  );
  t.notOk(page.one('household-tax-status-form'), 'no form on the page');
  page.unmount();

  // Settings, the Tax group's row, opened by the link. The server sends
  // the start of the fiscal year holding the company's today
  // (organizationType.ts, thisFiscalYearStart); the mock sends it the same
  // way, from the page's own today, so the row's day follows the year it
  // is run in (#152: a fixed 2026 broke from 2027-01-01). The household
  // books run January to December.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { today } =
    require('../src/lib/format') as typeof import('../src/lib/format');
  const yearStart = `${today().slice(0, 4)}-01-01`;
  const api = {
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        organizationType: 'household',
        thisFiscalYearStart: yearStart,
        householdTaxStatus: {
          asOf: '2026-11-30',
          status: null,
          effectiveFrom: null,
        },
      },
    }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      return { settings: {}, changed: true, actionId: 'APA-0009' };
    },
  };
  const settings = await mountPage(path.join(src, 'pages/Settings.vue'), {
    route: '/settings?focus=household-tax-status',
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
    },
  });
  try {
    await waitFor(() => rowOpen(settings, 'household-tax-status'));
    t.ok(rowOpen(settings, 'household-tax-status'), 'the link opens the row');
    t.equal(
      settings.byTest('household-tax-status-choice').length,
      3,
      'the three statuses'
    );
    const from = settings.where('id', 'household-tax-status-from')[0];
    t.equal(from?.props.value, yearStart, "from: the year's first day");
    fillRowReason(settings, 'household-tax-status', 'qua 1 tỷ (synthetic)');
    await saveRow(settings, 'household-tax-status');
    await settle(6);
    t.deepEqual(posts, [], 'nothing chosen: nothing sent');
    t.ok(
      flat(settings.root).includes(en()['household.taxStatusRequired']),
      'asks for a status'
    );
    const choice = settings.byTest('household-tax-status-choice')[1];
    (choice.props.onChange as (e: unknown) => void)({});
    await settle();
    await saveRow(settings, 'household-tax-status');
    for (let i = 0; i < 10; i++) await settle(2);
    t.deepEqual(
      posts,
      [
        {
          householdTaxStatus: {
            status: 'revenuePercent',
            effectiveFrom: yearStart,
          },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'qua 1 tỷ (synthetic)',
        },
      ],
      'sent once: the status, its day, the owner and the reason'
    );
    const row = settings.where('data-row', 'household-tax-status')[0];
    t.equal(
      flat(
        allNodes(row).find((n) => n.props['data-test'] === 'setting-saved')
      ),
      en()['household.taxStatusSaved'],
      'saved, said in the row'
    );
  } finally {
    settings.unmount();
  }

  // A named approver reads the status; only the owner sets it.
  const s = ses();
  s.session.credential = 'APC-0001';
  const named = await mountPage(PAGE, {
    route: '/household?from=2026-11-01&to=2026-11-30',
    mocks: mocks(() => ({ household: HOUSEHOLD_CROSSED })),
  });
  t.deepEqual(
    [
      !!named.one('household-tax-status-change'),
      named.text('household-tax-status-unset'),
    ],
    [false, en()['household.taxStatusUnsetOther']],
    'a named approver: no Change; "the owner sets it in Settings"'
  );
  named.unmount();
  s.session.credential = 'owner';
  t.end();
});

test('issue 112 v2 4: Home says when a household is over the threshold, with its page', async (t) => {
  const homeFor = async (
    type: string,
    th: HouseholdView['threshold'],
    role: 'approver' | 'viewer' = 'approver'
  ) => {
    asOwner('vi', type);
    const s = ses();
    s.session.role = role;
    const asked: string[] = [];
    const company = { ...s.session.companyView };
    const api = new Proxy(
      {},
      {
        get: (_o, name: string) =>
          name === 'view'
            ? async (_tk: string, route: string) => {
                asked.push(route);
                if (route === 'company') return { company };
                if (route === 'household')
                  return { household: { ...HOUSEHOLD_CROSSED, threshold: th } };
                if (route === 'bank') return { accounts: [] };
                return {};
              }
            : name === 'agentAccess'
            ? async () => ({
                owner: false,
                company: {
                  id: 'sample-hkd',
                  open: false,
                  count: 0,
                  firstAt: null,
                  last: null,
                  byReason: [],
                  keyInUseAt: null,
                  dismissedAt: null,
                  recent: [],
                },
              })
            : name === 'listBatches'
            ? async () => ({ batches: [] })
            : name === 'listApprovals'
            ? async () => ({ approvals: [] })
            : name === 'periodLock'
            ? async () => ({ periodLock: { lockDate: null } })
            : name === 'passkeys'
            ? async () => ({
                ...{ address: {}, passkeys: [], changes: [], events: [] },
              })
            : async () => ({}),
      }
    );
    const home = await mountPage(path.join(src, 'pages/Home.vue'), {
      route: '/',
      mocks: {
        ...mocks(() => ({})),
        'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
      },
    });
    for (let i = 0; i < 10; i++) await settle(2);
    // Task hm6: the line is the threshold card's detail on Needs you.
    const card = home
      .byTest('needs-you-card')
      .find((c) => flat(c).startsWith('Ngưỡng hoá đơn điện tử'));
    const part = (cls: string) =>
      card
        ? allNodes(card).find((n) =>
            String(n.props.class ?? '')
              .split(/\s+/)
              .includes(cls)
          )
        : undefined;
    const out = {
      line: flat(part('ui-needs-card-detail')),
      link: part('ui-needs-card-action')?.props.href ?? null,
      read: asked.includes('household'),
    };
    home.unmount();
    s.session.role = 'approver';
    return out;
  };
  const over = await homeFor('household', HOUSEHOLD_CROSSED.threshold);
  t.ok(
    over.line.startsWith('Doanh thu đã vượt 1 tỷ đồng') &&
      over.line.includes('15'),
    `over it: said on Home, with the day: ${over.line}`
  );
  t.equal(over.link, '/household', 'the way to its page');
  const near = await homeFor('household', HOUSEHOLD_NEAR.threshold);
  t.ok(/80%/.test(near.line), `near: the percent: ${near.line}`);
  const under = await homeFor('household', {
    ...HOUSEHOLD_NEAR.threshold!,
    status: 'under',
    percentOfThreshold: 10,
  });
  t.equal(under.line, '', 'under: nothing on Home');
  const sme = await homeFor('tt133', HOUSEHOLD_CROSSED.threshold);
  t.deepEqual(
    [sme.read, sme.line],
    [false, ''],
    'another company: the household view is not read'
  );
  const viewer = await homeFor(
    'household',
    HOUSEHOLD_CROSSED.threshold,
    'viewer'
  );
  t.equal(viewer.read, false, 'a viewer: not read (the view refuses one)');
});

test('issue 112 v2 5: Setup tells a household by what it brings, not by the chart’s name', async (t) => {
  const TT133 = 'Vietnam - Hệ thống tài khoản TT133';
  const type = (value: string, label: string, chart: string | null) => ({
    value,
    label,
    available: chart !== null,
    chartOfAccounts: chart,
    issue: null,
    hiddenChart: value === 'household',
  });
  const vietnam = {
    name: 'Vietnam',
    code: 'vn',
    currency: 'VND',
    fiscalYearStart: null,
    dateFormat: 'dd/MM/yyyy',
    timeZone: 'Asia/Ho_Chi_Minh',
    timeZones: ['Asia/Ho_Chi_Minh'],
    charts: [TT133],
    defaultChart: TT133,
    organizationTypes: [
      type('tt133', 'Small or medium enterprise (Circular 133/2016)', TT133),
      type('household', 'Household business (Circular 152/2025)', TT133),
    ],
    defaultOrganizationType: 'tt133',
  };
  asOwner('vi');
  const s = ses();
  s.session.token = '';
  const page = await mountPage(path.join(src, 'pages/SetupCompany.vue'), {
    route: '/setup',
    mocks: {
      ...mocks(() => ({})),
      'lib/focusHeading': { ...focusHeading },
      'lib/useApi': {
        api: {
          setupStatus: async () => ({
            setupNeeded: true,
            countries: [vietnam],
          }),
        },
        token: () => '',
        handleError,
      },
    },
  });
  try {
    await settle(6);
    t.ok(
      flat(page.one('setup-chart-of-type')).includes(TT133),
      'tt133: its chart named'
    );
    const sel = allNodes(page.root).find(
      (n) => n.tag === 'select' && n.props.id === 'setup-org-type'
    )!;
    for (const h of [sel.props.onChange].flat())
      if (typeof h === 'function')
        (h as (e: unknown) => void)({ target: { value: 'household' } });
    await settle(4);
    const line = flat(page.one('setup-chart-of-type'));
    t.deepEqual(
      [line, line.includes(TT133), !!page.one('setup-type-brings')],
      [words('vi')['orgType.brings.household'], false, false],
      'household: what it brings (S1a-HKD/S2a-HKD, the threshold), not "TT133"'
    );
  } finally {
    page.unmount();
    s.session.token = OWNER_TOKEN;
  }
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

test('vn12 piece 7 (verdict v19): the staff pay return under the household is the owner’s sign-in only', async (t) => {
  const seen: boolean[] = [];
  for (const credential of ['owner', 'APC-0001']) {
    asOwner();
    ses().session.credential = credential as never;
    const page = await mountPage(PAGE, {
      route: '/household?from=2026-08-01&to=2026-08-31',
      mocks: mocks(() => ({ household: HOUSEHOLD_NEAR })),
    });
    await settle(6);
    seen.push(!!page.one('household-pit'));
    page.unmount();
  }
  ses().session.credential = 'owner' as never;
  t.deepEqual(seen, [true, false], 'the owner; not a named approver');
  t.end();
});
