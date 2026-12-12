import path from 'path';
import test from 'tape';
import { defineComponent, h } from 'vue';
import { mountPage, mountSfc, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  addAmounts,
  approvalStaleWords,
  DIST_MEMBERS_SHOWN,
  distributionYearOfReference,
  entryLines,
  fractionHundredths,
  refusalWords,
} from '../src/lib/incomeDistribution';
import type {
  DistributionEntryView,
  IncomeDistributionPageView,
} from '../src/lib/incomeDistribution';
import {
  approvalApproveBlockers,
  approvalOutOfDate,
  signedPostingState,
} from '../src/lib/view';
import type { Approval } from '../src/lib/view';

/**
 * task d113 (issue 113 C7 part 2), on synthetic data only: a cooperative's
 * Income distribution page and its stale line on the approval page.
 * 1. Every new key in every language, the same placeholders, no plural
 *    category at a key's end.
 * 2. The entries in Product/UX S2-1's order, each with its own fact and
 *    way out; a redraft changes the stale one's way out; a viewer gets
 *    facts only.
 * 3. Refusals and stale facts in each language; an unknown refusal stays
 *    the server's English.
 * 4. Sums and fractions, exact.
 * 5. The page mounted: READY with every sum, a loss, a stale draft and its
 *    redraft, more than 20 members (Show all, the filter, the foot), a
 *    fallback beside its line, the year in the address; vi and pl.
 * 6. The approval page's state: out of date, Approve held back.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tr =
  (lang: Lang) => (key: string, params?: Record<string, string | number>) =>
    translate(lang, key, params);
const money = (v: string) => `₫ ${v}`;
const day = (iso: string) => iso;

test('1. every new key in every language, the same placeholders', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!.messages as Record<
    string,
    string
  >;
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith('dist.') ||
      ['nav.incomeDistribution', 'block.distributionStale'].includes(k)
  );
  t.ok(keys.length > 70, `${keys.length} keys`);
  const ph = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const l of LANGUAGES) {
    const m = l.messages as Record<string, string>;
    const wrong = keys.filter(
      (k) => typeof m[k] !== 'string' || ph(m[k]).join() !== ph(en[k]).join()
    );
    t.deepEqual(wrong, [], `${l.code}: all there`);
    if (l.code !== 'en')
      t.ok(
        keys.filter((k) => m[k] === en[k]).length <= 1,
        `${l.code}: translated (only the year option is the same)`
      );
  }
  t.ok(
    keys.every((k) => !/\.(other|one|few|many|zero|two)$/.test(k)),
    'no key ends like a plural category'
  );
  t.ok(
    /the year’s income distribution/.test(en['coop.preview']),
    'the preview note names the distribution again (k113 follow-up 9)'
  );
  t.end();
});

const entry = (
  name: string,
  over: Partial<DistributionEntryView> = {}
): DistributionEntryView => ({
  name,
  date: '2027-01-15',
  status: 'draft',
  approval: { id: `APR-${name}`, status: 'pending' },
  stale: null,
  ...over,
});
const moved = {
  kind: 'changed' as const,
  why: "Thành viên 02 (synthetic)'s share is now ₫ 4.120.000, not ₫ 4.000.000",
  fact: {
    what: 'member' as const,
    name: 'Thành viên 02 (synthetic)',
    now: '4120000',
    was: '4000000',
  },
};

test('2. the entries: posted, current, then stale, each with its way out (Product/UX S2-1)', (t) => {
  const en = tr('en');
  const year = { fiscalYear: '2026', toDate: '2026-12-31' };
  // One stale draft alone: the agent drafts it again.
  const alone = entryLines(
    { ...year, entries: [entry('JV-0042', { stale: moved })] },
    en,
    money,
    day,
    true
  );
  t.deepEqual(
    alone.map((l) => [l.entry.name, l.tone, l.text, l.wayOut]),
    [
      [
        'JV-0042',
        'warn',
        'Draft JV-0042, dated 2027-01-15, no longer matches the books: Thành viên 02 (synthetic)’s share is now ₫ 4120000, not ₫ 4000000. Posting it would be refused.',
        'Reject its approval; the agent drafts it again.',
      ],
    ]
  );
  // Redrafted: the current draft first; the stale one no longer says the
  // agent drafts again.
  const both = entryLines(
    {
      ...year,
      entries: [
        entry('JV-0042', { stale: moved }),
        entry('JV-0045', { date: '2027-01-20' }),
      ],
    },
    en,
    money,
    day,
    true
  );
  t.deepEqual(
    both.map((l) => [l.entry.name, l.tone, l.wayOut]),
    [
      ['JV-0045', 'neutral', null],
      [
        'JV-0042',
        'warn',
        'Reject its approval; the draft above takes its place.',
      ],
    ]
  );
  t.equal(
    both[0].text,
    'Draft JV-0045, dated 2027-01-20, matches the figures below.'
  );
  // Posted first; a draft beside a posted one can't post as well.
  const posted = entryLines(
    {
      ...year,
      entries: [
        entry('JV-0050', {
          approval: null,
          stale: {
            kind: 'posted',
            why: "2026's distribution is already posted (JV-0049)",
            fact: { what: 'posted', entries: ['JV-0049'] },
          },
        }),
        entry('JV-0049', { status: 'posted', approval: null }),
      ],
    },
    en,
    money,
    day,
    true
  );
  t.deepEqual(
    posted.map((l) => [l.entry.name, l.text, l.wayOut]),
    [
      ['JV-0049', 'Posted as JV-0049, dated 2027-01-15.', null],
      [
        'JV-0050',
        'Draft JV-0050 can’t post: 2026’s distribution is already posted (JV-0049).',
        'The agent discards it.',
      ],
    ]
  );
  // Posted, and the books moved since: one line, with its fact.
  const after = entryLines(
    {
      ...year,
      entries: [
        entry('JV-0049', { status: 'posted', approval: null, stale: moved }),
      ],
    },
    en,
    money,
    day,
    true
  );
  t.equal(after[0].tone, 'neutral');
  t.ok(
    after[0].text.startsWith(
      'Posted as JV-0049, dated 2027-01-15. The books have changed since: Thành viên 02'
    ),
    after[0].text
  );
  // A viewer: facts only, no way out (Product/UX S3-1).
  const viewer = entryLines(
    { ...year, entries: [entry('JV-0042', { stale: moved })] },
    en,
    money,
    day,
    false
  );
  t.equal(viewer[0].wayOut, null);
  t.end();
});

test('3. refusals and stale facts in each language; an unknown one is the server’s English', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const tt = tr(lang);
    const loss = refusalWords(
      { code: 'DISTRIBUTION_LOSS', message: 'en words', loss: '2500000' },
      { fiscalYear: '2026', toDate: '2026-12-31' },
      tt,
      money,
      day
    );
    t.deepEqual(
      loss,
      {
        text: translate(lang, 'dist.refusal.loss', {
          year: '2026',
          amount: '₫ 2500000',
        }),
        en: false,
      },
      `${lang}: LOSS in the page’s language, with its amount`
    );
    for (const code of [
      'DISTRIBUTION_NOTHING',
      'DISTRIBUTION_NO_CHARTER',
      'DISTRIBUTION_NO_BASIS',
    ])
      t.equal(
        refusalWords(
          { code, message: 'en' },
          { fiscalYear: '2026', toDate: '2026-12-31' },
          tt,
          money,
          day
        ).en,
        false,
        `${lang}: ${code} worded`
      );
    const other = refusalWords(
      {
        code: 'NOT_A_COOPERATIVE',
        message: 'On 2026-12-31 … not a cooperative.',
      },
      { fiscalYear: '2026', toDate: '2026-12-31' },
      tt,
      money,
      day
    );
    t.deepEqual(other, {
      text: 'On 2026-12-31 … not a cooperative.',
      en: true,
    });

    const a = approvalStaleWords(
      { ...moved, fiscalYear: '2026' },
      tt,
      money,
      day
    );
    t.equal(
      a.text,
      translate(lang, 'dist.approval.stale', {
        fact: translate(lang, 'dist.fact.share', {
          name: 'Thành viên 02 (synthetic)',
          now: '₫ 4120000',
          was: '₫ 4000000',
        }),
      }),
      `${lang}: the approval’s stale line`
    );
    t.equal(a.wayOut, translate(lang, 'dist.approval.wayOutAgain'));
    t.equal(a.replacedBy, null);
    // Product/UX d113-2 S3-1: a newer draft already matches: named.
    const rb = approvalStaleWords(
      {
        ...moved,
        fiscalYear: '2026',
        replacedBy: { entry: 'JV-1027', approvalId: 'APR-0054' },
      },
      tt,
      money,
      day
    );
    t.equal(
      rb.wayOut,
      translate(lang, 'dist.approval.wayOutReplaced', { entry: 'JV-1027' }),
      `${lang}: the way out names the redraft`
    );
    t.deepEqual(rb.replacedBy, { entry: 'JV-1027', approvalId: 'APR-0054' });
    const r = approvalStaleWords(
      {
        kind: 'refused',
        why: '…',
        fact: { what: 'refused', code: 'DISTRIBUTION_LOSS', loss: '100' },
        fiscalYear: '2026',
      },
      tt,
      money,
      day
    );
    t.ok(
      r.text.includes(
        translate(lang, 'dist.refusal.loss', { year: '2026', amount: '₫ 100' })
      ),
      `${lang}: a draft whose year now refuses`
    );
    t.equal(r.wayOut, translate(lang, 'dist.approval.wayOutDiscard'));
  }
  t.end();
});

test('4. sums and fractions, exact', (t) => {
  t.equal(addAmounts(['15500000', '5700000']), '21200000');
  t.equal(addAmounts(['0.10', '0.2', '-0.05']), '0.25');
  t.equal(addAmounts([]), '0');
  t.equal(fractionHundredths({ numerator: '1', denominator: '3' }), 3333);
  t.equal(fractionHundredths({ numerator: '2', denominator: '3' }), 6667);
  t.equal(fractionHundredths({ numerator: '0', denominator: '1' }), 0);
  t.equal(distributionYearOfReference('Income distribution 2026'), '2026');
  t.equal(distributionYearOfReference('Income distribution'), null);
  t.end();
});

/* ---- the page, mounted (API mocked, synthetic data) ---- */

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key-d113';
let shared: typeof import('../src/lib/session') | null = null;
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
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function signIn(lang: Lang, owner = true) {
  const s = ses();
  if (owner) s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'viewer');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-coop',
      name: 'HTX Mẫu (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'HTX Mẫu (synthetic)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'cooperative',
    },
  });
}
let reads: Record<string, unknown>[] = [];
function viewMocks(answer: () => unknown) {
  reads = [];
  return {
    'lib/useApi': {
      api: {
        view: async (_t: string, name: string, q: Any = {}) => {
          reads.push({ name, ...q });
          return { incomeDistribution: answer() };
        },
      },
      token: () => TOKEN,
      handleError: (e: unknown) => String(e),
    },
  };
}

const M = (
  i: number,
  byUse: string,
  byCapital: string,
  total: string,
  kind = 'official'
) => ({
  party: `Thành viên ${String(i).padStart(2, '0')} (synthetic)`,
  memberKind: kind,
  use: '8000000',
  capitalDays: '730000000',
  useFraction: { numerator: '1', denominator: '5' },
  capitalFraction: { numerator: '1', denominator: '24' },
  byUse,
  byCapital,
  total,
  words: '',
});
/** Product/UX's worked sketch: 100M; funds 21.2M; members 78.8M. */
function ready(over: Partial<IncomeDistributionPageView> = {}) {
  return {
    fiscalYear: '2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    years: [
      { year: '2026', fromDate: '2026-01-01', toDate: '2026-12-31' },
      { year: '2025', fromDate: '2025-01-01', toDate: '2025-12-31' },
    ],
    inProgress: false,
    currency: 'VND',
    note: '',
    refusal: null,
    entries: [],
    distribution: {
      fiscalYear: '2026',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      preview: true,
      incomeAfterTax: '100000000',
      fromMembers: '62000000',
      fromOthers: '38000000',
      basis: {
        revenue: '1000000000',
        revenueWithMembers: '600000000',
        costsWithMembers: '0',
        costsWithOthers: '0',
        costsSplitByRevenue: '900000000',
      },
      funds: [
        {
          name: 'Quỹ đầu tư phát triển',
          account: '4181',
          indivisible: true,
          fromMembers: '12400000',
          fromOthers: '3800000',
          amount: '16200000',
        },
        {
          name: 'Quỹ dự phòng',
          account: '4182',
          indivisible: false,
          fromMembers: '3100000',
          fromOthers: '1900000',
          amount: '5000000',
        },
      ],
      fromMembersLeft: '46500000',
      fromOthersLeft: '32300000',
      fromMembersByUse: '27900000',
      fromMembersByCapital: '18600000',
      fromOthersByUse: '0',
      fromOthersByCapital: '32300000',
      useShare: 6000,
      externalBasis: 'capital',
      useMeasure: 'sales',
      totalUse: '40000000',
      totalCapitalDays: '17520000000',
      members: [
        M(1, '13950000', '25450000', '39400000'),
        M(2, '9300000', '15270000', '24570000', 'associate-capital'),
        M(3, '4650000', '10180000', '14830000', 'left'),
      ],
      words: [],
      notes: [],
      fallbacks: [],
    },
    ...over,
  } as IncomeDistributionPageView;
}

test('5a. READY: the entry first, the figures, every sum; the year from the address', async (t) => {
  signIn('en');
  const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
    route: '/income-distribution?year=2026',
    mocks: viewMocks(() => ready()),
  });
  try {
    t.deepEqual(reads, [{ name: 'income-distribution', year: '2026' }]);
    t.ok(page.text('dist-entry-none').startsWith('Not drafted yet.'));
    t.ok(
      /^2026’s income after tax: .*100,000,000$/.test(
        page.text('dist-heading')
      ),
      page.text('dist-heading')
    );
    t.equal(page.byTest('dist-fund').length, 2);
    t.ok(page.text('dist-funds-total').includes('21,200,000'), 'funds in all');
    t.ok(page.text('dist-members-total').includes('78,800,000'), 'all members');
    t.ok(
      page.text('dist-by-capital-parts').includes('18,600,000') &&
        page.text('dist-by-capital-parts').includes('32,300,000'),
      'by capital: from members’ income and from others’'
    );
    const footer = page.text('dist-footer');
    t.ok(
      ['21,200,000', '78,800,000', '100,000,000'].every((x) =>
        footer.includes(x)
      ),
      footer
    );
    const left = page.text('dist-left');
    t.ok(left.includes('60% of it goes by use'), left);
    t.ok(left.includes('It goes by capital, as the charter says.'), left);
    t.equal(page.byTest('dist-rows-total').length, 0, 'all shown: one foot');
    t.equal(page.byTest('dist-members-all').length, 0, 'no Show all');
    const kinds = page
      .byTest('dist-member')
      .map((r) => textOf(r).replace(/\s+/g, ' '));
    t.ok(kinds[2].includes('Left'), 'a member who left says so');
    t.ok(
      kinds[0].includes('8,000,000 use · 20.00%') &&
        kinds[0].includes('4.17% of capital-days'),
      `each amount with its basis: ${kinds[0]}`
    );
    t.equal(page.byTest('dist-refusal').length, 0);
    t.equal(page.byTest('dist-in-progress').length, 0);
  } finally {
    page.unmount();
  }
  t.end();
});

test('5b. a stale draft and its redraft, in each language; a viewer reads facts only', async (t) => {
  const answer = () =>
    ready({
      entries: [
        entry('JV-0042', { stale: moved }),
        entry('JV-0045', { date: '2027-01-20' }),
      ],
    });
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
      route: '/income-distribution?year=2026',
      mocks: viewMocks(answer),
    });
    try {
      t.deepEqual(
        page
          .byTest('dist-entry')
          .map((e) => [e.props['data-entry'], e.props['data-state']]),
        [
          ['JV-0045', 'current'],
          ['JV-0042', 'stale'],
        ],
        `${lang}: the current draft first, then the stale one`
      );
      t.equal(
        page.byTest('dist-entry-way-out').map((n) => textOf(n).trim())[0],
        translate(lang, 'dist.wayOut.RejectReplaced')
      );
      t.equal(page.byTest('dist-entry-approval').length, 2, 'each its link');
    } finally {
      page.unmount();
    }
  }
  signIn('en', false);
  const viewer = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
    route: '/income-distribution?year=2026',
    mocks: viewMocks(answer),
  });
  try {
    t.equal(
      viewer.byTest('dist-entry-way-out').length,
      0,
      'viewer: no way out'
    );
  } finally {
    viewer.unmount();
  }
  t.end();
});

test('5c. a loss takes the figures’ place; no charter links to Settings for the owner only', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
      route: '/income-distribution?year=2026',
      mocks: viewMocks(() =>
        ready({
          distribution: null,
          refusal: {
            code: 'DISTRIBUTION_LOSS',
            message: '2026 ends in a loss …',
            loss: '12000000',
          },
        })
      ),
    });
    try {
      const text = page.text('dist-refusal');
      const words = translate(lang, 'dist.refusal.loss', {
        year: '2026',
        amount: '§',
      }).split('§');
      t.ok(
        text.startsWith(words[0]) && text.endsWith(words[1]),
        `${lang}: ${text}`
      );
      t.equal(page.byTest('dist-heading').length, 0, 'no figures');
      t.equal(
        page.byTest('dist-entries').length,
        0,
        'Product/UX d113-2 S3-2: no "not drafted yet" beside a refusal'
      );
    } finally {
      page.unmount();
    }
  }
  for (const owner of [true, false]) {
    signIn('en', owner);
    const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
      route: '/income-distribution',
      mocks: viewMocks(() =>
        ready({
          distribution: null,
          refusal: { code: 'DISTRIBUTION_NO_CHARTER', message: '…' },
        })
      ),
    });
    try {
      t.deepEqual(reads, [{ name: 'income-distribution' }], 'the default year');
      t.equal(
        page.byTest('dist-charter-link').length,
        owner ? 1 : 0,
        owner ? 'owner: the link' : 'viewer: none'
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('5d. 25 members: the first 20, the shown rows’ foot, then Show all; the filter; a fallback beside its line; a year in progress', async (t) => {
  signIn('en');
  const many = Array.from({ length: 25 }, (_, i) =>
    M(i + 1, '1000000', '2000000', '3000000')
  );
  const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
    route: '/income-distribution?year=2026',
    mocks: viewMocks(() => {
      const r = ready({ inProgress: true });
      r.distribution!.members = many;
      r.distribution!.fallbacks = [
        { code: 'NO_USE' },
        { code: 'UNNAMED_CAPITAL', amount: '500000' },
        { code: 'NO_MEMBER_SALES' },
      ];
      return r;
    }),
  });
  try {
    t.equal(page.byTest('dist-member').length, DIST_MEMBERS_SHOWN);
    t.ok(page.text('dist-rows-total').includes('60,000,000'), 'rows shown');
    // Product/UX d113-2 S3-4: the cards add up too.
    t.ok(
      page.text('dist-members-cards-shown').includes('60,000,000'),
      'a "Members shown" card'
    );
    t.equal(page.byTest('dist-cards-by-capital-parts').length, 1);
    // S3-5: a toggle that stays, with aria-expanded, naming both lists.
    const toggle = () => page.byTest('dist-members-all')[0];
    t.equal(toggle().props['aria-expanded'], false);
    t.equal(
      toggle().props['aria-controls'],
      'dist-members-table dist-members-cards'
    );
    await page.click('dist-members-all');
    t.equal(page.byTest('dist-member').length, 25);
    t.equal(page.byTest('dist-rows-total').length, 0, 'all shown');
    t.equal(page.byTest('dist-members-cards-shown').length, 0);
    t.equal(toggle()?.props['aria-expanded'], true, 'the toggle stays');
    t.equal(page.text('dist-members-all'), 'Show the first 20 only');
    await page.click('dist-members-all');
    t.equal(page.byTest('dist-member').length, DIST_MEMBERS_SHOWN, 'back');
    await page.click('dist-members-all');
    t.equal(page.byTest('dist-members-filter').length, 1, 'a filter from 21');
    const left = page.text('dist-left');
    t.ok(
      left.includes(
        'No member’s use is recorded this year, so all of it goes by capital'
      ),
      left
    );
    t.notOk(left.includes('goes by use ('), 'not the charter’s split');
    t.deepEqual(
      page.byTest('dist-fallback').map((n) => n.props['data-code']),
      ['NO_MEMBER_SALES', 'UNNAMED_CAPITAL'],
      'each fallback beside the line it changes'
    );
    t.ok(page.text('dist-in-progress').startsWith('2026 hasn’t ended yet'));
  } finally {
    page.unmount();
  }
  t.end();
});

test('6. the approval page: a stale distribution is out of date, Approve held back', (t) => {
  const a = {
    status: 'pending',
    effectiveStatus: 'stale',
    current: true,
    action: 'submit',
    posting: { lines: [] },
    postsDifferently: null,
    snapshotValid: true,
    distributionStale: { ...moved, fiscalYear: '2026' },
  } as unknown as Approval;
  t.ok(approvalOutOfDate(a), 'out of date, not changed since request');
  t.equal(signedPostingState(a), 'distribution');
  t.ok(approvalApproveBlockers(a).includes('block.distributionStale'));
  const fresh = {
    ...a,
    effectiveStatus: 'pending',
    distributionStale: undefined,
  };
  t.notOk(
    approvalApproveBlockers(fresh as Approval).includes(
      'block.distributionStale'
    )
  );
  t.end();
});

test('6b. the stale approval names the redraft for the owner; a viewer reads the fact only (Product/UX d113-2 S3-1)', (t) => {
  const a = {
    id: 'APR-0052',
    status: 'pending',
    effectiveStatus: 'stale',
    current: true,
    action: 'submit',
    posting: [],
    postsDifferently: null,
    snapshotValid: true,
    distributionStale: {
      ...moved,
      fiscalYear: '2026',
      replacedBy: { entry: 'JV-1027', approvalId: 'APR-0054' },
    },
  } as unknown as Approval;
  for (const owner of [true, false]) {
    signIn('en', owner);
    const c = mountSfc(
      path.join(components, 'SignedPosting.vue'),
      { approval: a, currency: 'VND' },
      {
        'vue-router': {
          RouterLink: defineComponent({
            props: { to: { type: Object, required: true } },
            setup:
              (_p, { slots, attrs }) =>
              () =>
                h('a', attrs, slots.default?.()),
          }),
        },
      }
    );
    try {
      const text = textOf(c.byTest('distribution-stale')!);
      const way = translate('en', 'dist.approval.wayOutReplaced', {
        entry: 'JV-1027',
      });
      t.equal(
        text.includes(way),
        owner,
        `${owner ? 'owner' : 'viewer'}: ${text}`
      );
      t.equal(
        !!c.byTest('distribution-replaced-link'),
        owner,
        owner ? 'the redraft’s approval linked' : 'no link'
      );
      t.notOk(
        text.includes(translate('en', 'dist.approval.wayOutAgain')),
        'never "drafts it again" beside a redraft'
      );
    } finally {
      c.unmount();
    }
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
