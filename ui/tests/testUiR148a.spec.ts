/**
 * ui r148a (lead, team/lead/handoffs/ui-r148a-cit-pages-hidden-chart.md;
 * Product/UX's S2 on task 112b), on synthetic data only, with the API
 * mocked: the CIT pages (03/TNDN and CIT by quarter) for a household
 * business and a micro-enterprise, whose B02-DNN the server now refuses.
 * 1. A household: neither CIT link in Reports; by address, each page says
 *    in its own words (en, vi, pl) that a household doesn't file it, with
 *    no form and no read.
 * 2. A micro-enterprise: issue 116 piece 5 reads both pages, for the years
 *    its return is given; a year it can't have is said in the page's words,
 *    under the year and Show alone (Product/UX S2-1..3, Q1's links).
 * 3. The server's refusal (FORM_NOT_FOR_ORGANIZATION_TYPE, the type
 *    changed under the page) reads the same: no BUSINESS_RULE_VIOLATION and
 *    no tool's name on the page.
 * 4. A TT133 company: both pages as before.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import * as format from '../src/lib/format';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const PAGES = [
  ['cit-return', 'CitReturn.vue', '/cit-return?year=2026'],
  ['cit-quarters', 'CitQuarters.vue', '/cit-quarters?year=2026'],
] as const;

let shared: typeof import('../src/lib/session') | null = null;
/** ui r155: what this spec found, taken back at its end. */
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
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(
  lang: Lang,
  organizationType: string,
  credential = 'owner',
  extra: Record<string, unknown> = {},
  role: 'approver' | 'viewer' = 'approver'
) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', role, null, credential);
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType,
      ...extra,
    },
  });
}
const MICRO_REASONS = [
  ['CIT_RETURN_TT132_YEAR', 'tt132Year'],
  ['CIT_RETURN_TYPE_CHANGED', 'typeChanged'],
  ['CIT_RETURN_NO_TAX_GROUP', 'noTaxGroup'],
  ['CIT_RETURN_TAX_GROUP_CHANGED', 'taxGroupChanged'],
  ['CIT_RETURN_CIT_ON_REVENUE', 'citOnRevenue'],
  ['CIT_RETURN_FOREIGN_BOOKS', 'foreignBooks'],
] as const;
/** Issue 116 piece 5: the server's refusal of a micro-enterprise's year. */
const yearRefusal = (reason: string) =>
  new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server words', {
    field: 'year',
    reason,
  });
/**
 * The page's today (null: the clock's). Every mount here has the same
 * lib/format mock, since a page keeps the module it first loaded.
 */
let TODAY: string | null = null;
/** The chart the accounts read gives (null: none). */
let CHART_READ: unknown = null;
function atToday<T>(day: string, m: T): T {
  TODAY = day;
  return m;
}
const wordsOf = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

/** The server's refusal of B02-DNN for a hidden-chart type (task 112b). */
const refusal = (type: string) =>
  new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    `get_cit_return (A1 is B02-DNN line 50): VN-B02-DNN is a Circular 133/2016 form for an enterprise. This company is (organization type ${type}). Nothing was read.`,
    {
      field: 'form',
      reason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
      form: 'VN-B02-DNN',
      organizationType: type,
    }
  );
/**
 * The API: `refuse` for every read (issue 116 piece 5: only `onlyYear`'s,
 * when given); `years` gets each CIT read's year and `saves` each save.
 */
function mocks(
  reads: string[],
  refuse: Error | null = null,
  years: string[] = [],
  onlyYear: string | null = null,
  saves: unknown[] = [],
  queries: Record<string, string>[] = []
) {
  const api = {
    setApprovalSettings: async (_tk: string, body: unknown) => {
      saves.push(body);
      return {};
    },
    view: async (
      _tk: string,
      name: string,
      query: Record<string, string> = {}
    ) => {
      reads.push(name);
      if (name === 'accounts')
        return (
          CHART_READ ?? { chart: { count: 0, accounts: [] }, history: null }
        );
      if (name === 'cit-return-choices')
        return {
          citReturnChoices: null,
          cooperativeRevenueMethodAttested: false,
        };
      if (name === 'cit-return' || name === 'cit-quarters')
        years.push(String(query.year)), queries.push({ ...query });
      if (refuse && (onlyYear === null || query.year === onlyYear))
        throw refuse;
      if (name === 'cit-return') {
        const s = await import('../gallery/sample/citReturn');
        return { citReturn: s.CIT_RETURN_PAYABLE };
      }
      const q = await import('../gallery/sample/pitReturn');
      return { citQuarters: q.CIT_2026_STATED };
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/format': { ...format, today: () => TODAY ?? format.today() },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes() {},
      downloadText() {},
      fileText: (x: string) => x,
    },
  };
}
const RAW =
  /BUSINESS_RULE_VIOLATION|get_cit_return|get_cit_quarters|VN-B02-DNN:|organization type household|organization type micro|\/api\//;

test('ui r148a 1: Reports: no CIT link for a household business; both for a micro-enterprise and a TT133 company', async (t) => {
  const linksFor = async (type: string) => {
    asOwner('en', type);
    const { hasOwnerMenu } = await import('../src/lib/nav');
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page; task vn12 piece 7: for
      // an owner's menu, the accountant's page and the menu's Tax section.
      route: '/reports',
      props: { section: hasOwnerMenu() ? 'nav.accountant' : 'nav.reports' },
      mocks: mocks([]),
    });
    const bar = await mountPage(path.join(src, 'components/NavBar.vue'), {
      route: '/pit-return',
      mocks: mocks([]),
    });
    const hrefs = [...allNodes(n.root), ...allNodes(bar.root)]
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
    n.unmount();
    bar.unmount();
    t.ok(hrefs.includes('/pit-return'), `${type}: the tax links were read`);
    return ['/cit-return', '/cit-quarters'].filter((h) => hrefs.includes(h));
  };
  t.deepEqual(await linksFor('household'), [], 'household: neither');
  t.deepEqual(
    await linksFor('micro'),
    ['/cit-return', '/cit-quarters'],
    'micro: both (its words are on the pages)'
  );
  t.deepEqual(
    await linksFor('tt133'),
    ['/cit-return', '/cit-quarters'],
    'TT133: both, as before'
  );
  t.end();
});

test('ui r148a 2: by address, a household business: each CIT page says why in its own words, with no form and no read', async (t) => {
  for (const type of ['household', 'micro']) {
    for (const lang of LANGS) {
      const m = words(lang);
      for (const [id, file, route] of PAGES) {
        // Issue 116 piece 5: a micro-enterprise's CIT pages are read (the
        // tests after this one).
        if (type === 'micro') continue;
        asOwner(lang, type);
        const reads: string[] = [];
        const page = await mountPage(path.join(pages, file), {
          route,
          mocks: mocks(reads),
        });
        try {
          await settle(8);
          const said = page.one(`${id}-hidden-chart`);
          t.ok(
            said && flat(said).includes(m[`cit.hiddenChart.${type}`]),
            `${type} ${lang} ${id}: in the page’s words`
          );
          t.equal(
            page.one(`${id}-hidden-chart-link`)?.props.href,
            type === 'household' ? '/household' : '/books',
            `${type} ${lang} ${id}: the way to its own books`
          );
          t.notOk(page.one(`${id}-form`), `${type} ${lang} ${id}: no form`);
          t.notOk(
            page.one(`${id}-preview`),
            `${type} ${lang} ${id}: no preview banner over nothing`
          );
          t.deepEqual(
            reads.filter((r) => r === id),
            [],
            `${type} ${lang} ${id}: nothing read`
          );
          t.notOk(
            RAW.test(flat(page.root)),
            `${type} ${lang} ${id}: no server words`
          );
        } finally {
          page.unmount();
        }
      }
    }
  }
  t.end();
});

test('issue 116 piece 5: a micro-enterprise’s CIT pages are read; a year or group it can’t have is said in the page’s words', async (t) => {
  for (const [id, file, route] of PAGES) {
    const words = id === 'cit-return' ? 'citReturn' : 'citQuarters';
    for (const lang of LANGS) {
      const m = wordsOf(lang);
      asOwner(lang, 'micro');
      const reads: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route,
        mocks: mocks(reads),
      });
      try {
        await settle(8);
        t.notOk(
          page.one(`${id}-hidden-chart`),
          `${id} ${lang}: no words for the type`
        );
        t.ok(reads.includes(id), `${id} ${lang}: read`);
        t.ok(page.one(`${id}-form`), `${id} ${lang}: the form is there`);
      } finally {
        page.unmount();
      }
      for (const [reason, key] of MICRO_REASONS) {
        asOwner(lang, 'micro');
        const refused = await mountPage(path.join(pages, file), {
          route,
          mocks: mocks([], yearRefusal(reason)),
        });
        try {
          await settle(8);
          const said = flat(refused.one(`${id}-refused`));
          t.ok(
            said.includes(
              m[`${words}.refused.${key}`].replace(/\{year\}/g, '2026')
            ),
            `${id} ${lang} ${reason}: in the page’s words`
          );
          t.notOk(
            said.includes('server words'),
            `${id} ${lang} ${reason}: not the server’s`
          );
        } finally {
          refused.unmount();
        }
      }
    }
  }
  t.end();
});

test('issue 116 piece 5 (Product/UX S2-1): with no year in the address, a year the company can’t have opens this year; one named in the address keeps its note', async (t) => {
  for (const [id, file] of PAGES) {
    for (const reason of ['CIT_RETURN_TT132_YEAR', 'CIT_RETURN_TYPE_CHANGED']) {
      asOwner('en', 'micro');
      const years: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route: `/${id}`,
        mocks: atToday(
          '2027-05-10',
          mocks([], yearRefusal(reason), years, '2026')
        ),
      });
      try {
        await settle(12);
        t.deepEqual(
          years,
          ['2026', '2027'],
          `${id} ${reason}: 2026 refused, then 2027 read`
        );
        t.notOk(
          page.one(`${id}-refused`),
          `${id} ${reason}: no note over 2027`
        );
        t.ok(page.one(`${id}-form`), `${id} ${reason}: 2027’s form`);
        t.equal(
          page.one(`${id}-year-input`)?.props.value,
          '2027',
          `${id} ${reason}: the year field says 2027`
        );
      } finally {
        page.unmount();
      }
    }
    for (const reason of [
      'CIT_RETURN_NO_TAX_GROUP',
      'CIT_RETURN_CIT_ON_REVENUE',
    ]) {
      asOwner('en', 'micro');
      const years: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route: `/${id}`,
        mocks: atToday(
          '2027-05-10',
          mocks([], yearRefusal(reason), years, '2026')
        ),
      });
      try {
        await settle(12);
        t.deepEqual(
          years,
          ['2026'],
          `${id} ${reason}: another year wouldn’t help: 2026’s note`
        );
      } finally {
        page.unmount();
      }
    }
    asOwner('en', 'micro');
    const years: string[] = [];
    const named = await mountPage(path.join(pages, file), {
      route: `/${id}?year=2026`,
      mocks: atToday(
        '2027-05-10',
        mocks([], yearRefusal('CIT_RETURN_TT132_YEAR'), years, '2026')
      ),
    });
    try {
      await settle(12);
      t.deepEqual(years, ['2026'], `${id}: 2026 named: read once`);
      t.ok(named.one(`${id}-refused`), `${id}: its note stays`);
    } finally {
      named.unmount();
    }
  }
  TODAY = null;
  t.end();
});

test('issue 116 piece 5 (Product/UX S2-2, Q1): a year with no figures: the year and Show alone, which saves nothing; Settings’ tax group or Tax on revenue as the way on', async (t) => {
  for (const [id, file] of PAGES) {
    for (const [reason, href] of [
      ['CIT_RETURN_CIT_ON_REVENUE', '/revenue-tax?quarter=2026-Q4'],
      ['CIT_RETURN_NO_TAX_GROUP', '/settings?focus=tax-group'],
      // Follow-up (Product/UX S4-3): 2027 has begun, so it is linked.
      ['CIT_RETURN_TT132_YEAR', 'next'],
      ['CIT_RETURN_TAX_GROUP_CHANGED', null],
    ] as const) {
      asOwner('en', 'micro');
      const saves: unknown[] = [];
      const years: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route: `/${id}?year=2026`,
        mocks: atToday(
          '2027-05-10',
          mocks([], yearRefusal(reason), years, '2026', saves)
        ),
      });
      try {
        await settle(12);
        const form = page.one(`${id}-form`);
        t.ok(form, `${id} ${reason}: the form is there`);
        t.deepEqual(
          allNodes(form!)
            .filter((n) => n.props['data-field'])
            .map((n) => n.props['data-field']),
          [],
          `${id} ${reason}: no field but the year`
        );
        t.ok(page.one(`${id}-year-input`), `${id} ${reason}: the year`);
        const show = page.one(`${id}-show`)!;
        t.equal(
          flat(show),
          wordsOf('en')[
            id === 'cit-return' ? 'citReturn.show' : 'citQuarters.show'
          ],
          `${id} ${reason}: Show, not Save and show`
        );
        t.notOk(
          page.one(`${id}-not-owner`),
          `${id} ${reason}: no note about saving`
        );
        await (show.props.onClick as () => Promise<void>)();
        await settle(8);
        t.deepEqual(saves, [], `${id} ${reason}: Show saved nothing`);
        const want = href === 'next' ? `/${id}?year=2027` : href;
        t.equal(
          page.one(`${id}-refused-link`)?.props.href ?? null,
          want,
          `${id} ${reason}: ${want ?? 'no link'}`
        );
      } finally {
        page.unmount();
      }
    }
  }
  TODAY = null;
  t.end();
});

test('issue 116 piece 5 (Product/UX S2-2): Show on a refused year: the address’s choices aren’t saved or sent; a named approver isn’t told about saving; a year with a return brings the fields back', async (t) => {
  const setYear = (n: TestNode | null | undefined, value: string) => {
    // The native <select>'s change, as choosing sends it.
    const h = n?.props.onChange;
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') f({ target: { value } });
  };
  const reason = 'CIT_RETURN_CIT_ON_REVENUE';
  // The owner, with a rate in the address: nothing saved.
  asOwner('en', 'micro');
  const saves: unknown[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026&rate=15',
    mocks: atToday(
      '2027-05-10',
      mocks([], yearRefusal(reason), [], '2026', saves)
    ),
  });
  try {
    await settle(12);
    t.ok(page.one('cit-return-refused'), '2026 refused');
    await (page.one('cit-return-show')!.props.onClick as () => Promise<void>)();
    await settle(8);
    t.deepEqual(
      saves,
      [],
      'the link’s rate isn’t saved for a year with no return'
    );
    setYear(page.one('cit-return-year-input'), '2027');
    await (page.one('cit-return-show')!.props.onClick as () => Promise<void>)();
    await settle(12);
    t.notOk(page.one('cit-return-refused'), '2027 read: no note');
    t.ok(
      allNodes(page.one('cit-return-form')!).some(
        (n) => n.props['data-field'] === 'rate'
      ),
      '2027: the fields are back'
    );
  } finally {
    page.unmount();
  }
  // A named approver: no "only the owner saves" note over a year with none.
  asOwner('en', 'micro', 'APC-0003');
  const named = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: atToday('2027-05-10', mocks([], yearRefusal(reason), [], '2026')),
  });
  try {
    await settle(12);
    t.ok(named.one('cit-return-refused'), 'named approver: 2026 refused');
    t.notOk(
      named.one('cit-return-not-owner'),
      'named approver: no note about saving'
    );
  } finally {
    named.unmount();
  }
  // The quarters: Show reads the year alone (the address's amounts go).
  asOwner('en', 'micro');
  const queries: Record<string, string>[] = [];
  const q = await mountPage(path.join(pages, 'CitQuarters.vue'), {
    route: '/cit-quarters?year=2026&annualEstimate=100',
    mocks: atToday(
      '2027-05-10',
      mocks([], yearRefusal(reason), [], '2026', [], queries)
    ),
  });
  try {
    await settle(12);
    t.equal(
      queries[0]?.annualEstimate,
      '100',
      'quarters: read with the address’s estimate'
    );
    await (q.one('cit-quarters-show')!.props.onClick as () => Promise<void>)();
    await settle(12);
    t.deepEqual(
      queries[queries.length - 1],
      { year: '2026' },
      'quarters: Show reads the year alone'
    );
  } finally {
    q.unmount();
  }
  TODAY = null;
  t.end();
});

test('issue 116 piece 5 (Q1): Tax on revenue on a year ended goes to its last quarter; this year’s, to today’s', async (t) => {
  const { citYearLink } = await import('../src/lib/citReturn');
  t.deepEqual(
    citYearLink('citOnRevenue', '2026', '2027')?.to.query,
    { quarter: '2026-Q4' },
    'a year ended'
  );
  t.deepEqual(
    citYearLink('citOnRevenue', '2027', '2027')?.to.query,
    {},
    'this year'
  );
  t.equal(
    citYearLink('typeChanged', '2027', '2027'),
    null,
    'the accountant’s: no link'
  );
  t.end();
});

test('issue 116 follow-up (Product/UX S3-1, verifier v35 S3-2): no tax group: the owner is told to set it, with the link; a named approver or a viewer, that the owner sets it, with none', async (t) => {
  for (const [id, file] of PAGES) {
    const page0 = id === 'cit-return' ? 'citReturn' : 'citQuarters';
    for (const [who, credential, role, key] of [
      ['owner', 'owner', 'approver', 'noTaxGroup'],
      ['named approver', 'APC-0003', 'approver', 'noTaxGroupByOwner'],
      ['viewer', 'viewer-key', 'viewer', 'noTaxGroupByOwner'],
    ] as const) {
      asOwner('en', 'micro', credential, {}, role);
      const page = await mountPage(path.join(pages, file), {
        route: `/${id}?year=2027`,
        mocks: atToday(
          '2027-05-10',
          mocks([], yearRefusal('CIT_RETURN_NO_TAX_GROUP'), [], '2027')
        ),
      });
      try {
        await settle(12);
        const want = wordsOf('en')
          [`${page0}.refused.${key}`].split('{year}')
          .join('2027');
        t.ok(
          flat(page.one(`${id}-refused`)).includes(want),
          `${id} ${who}: ${key}`
        );
        // Verifier v35 S3-2: Settings is an owner page (a named approver
        // is sent home, a viewer to the approvals), so only the owner's
        // note links it.
        t.equal(
          page.one(`${id}-refused-link`)?.props.href ?? null,
          who === 'owner' ? '/settings?focus=tax-group' : null,
          `${id} ${who}: ${
            who === 'owner' ? "the tax group's card" : 'no link'
          }`
        );
      } finally {
        page.unmount();
      }
    }
  }
  for (const lang of LANGS)
    for (const page0 of ['citReturn', 'citQuarters']) {
      const m = words(lang);
      const [mine, theirs] = [
        m[`${page0}.refused.noTaxGroup`],
        m[`${page0}.refused.noTaxGroupByOwner`],
      ];
      t.ok(
        theirs && theirs !== mine && theirs.includes('{year}'),
        `${lang} ${page0}: the words for someone else, with the year`
      );
    }
  TODAY = null;
  t.end();
});

test('issue 116 follow-up (Product/UX fu S3): Tax on revenue is linked only for a sign-in that may open it: the owner and a named approver, not a viewer', async (t) => {
  for (const [id, file] of PAGES) {
    for (const [who, credential, role, href] of [
      ['owner', 'owner', 'approver', '/revenue-tax?quarter=2026-Q4'],
      [
        'named approver',
        'APC-0003',
        'approver',
        '/revenue-tax?quarter=2026-Q4',
      ],
      ['viewer', 'viewer-key', 'viewer', null],
    ] as const) {
      asOwner('en', 'micro', credential, {}, role);
      const page = await mountPage(path.join(pages, file), {
        route: `/${id}?year=2026`,
        mocks: atToday(
          '2027-05-10',
          mocks([], yearRefusal('CIT_RETURN_CIT_ON_REVENUE'), [], '2026')
        ),
      });
      try {
        await settle(12);
        t.ok(page.one(`${id}-refused`), `${id} ${who}: the note`);
        t.equal(
          page.one(`${id}-refused-link`)?.props.href ?? null,
          href,
          `${id} ${who}: ${href ? 'the link' : 'no link'}`
        );
      } finally {
        page.unmount();
      }
    }
  }
  const { citYearLink } = await import('../src/lib/citReturn');
  const { redirectFor } = await import('../src/lib/credentials');
  for (const [reason, page] of [
    ['noTaxGroup', 'settings'],
    ['citOnRevenue', 'revenue-tax'],
  ] as const)
    for (const [role, named] of [
      ['approver', false],
      ['approver', true],
      ['viewer', false],
    ] as const)
      t.equal(
        !!citYearLink(
          reason,
          '2026',
          '2027',
          (p) => !redirectFor(role, named, p)
        ),
        !redirectFor(role, named, page),
        `${reason}, ${role}${
          named ? ' (named)' : ''
        }: linked as the router opens ${page}`
      );
  TODAY = null;
  t.end();
});

test('issue 116 follow-up (Product/UX S3-2): the year list starts at the books’ first year (2026 at the earliest), and so does the year opened', async (t) => {
  for (const [id, file] of PAGES) {
    for (const [booksStart, list, opened] of [
      ['2027-02-01', '2027', '2027'],
      [null, '2027 2026', '2026'],
      ['2025-03-01', '2027 2026', '2026'],
      // Verifier v35 S4-1 (U5): books starting after this year: this year.
      ['2028-01-01', '2027', '2027'],
    ] as const) {
      asOwner('en', 'tt133', 'owner', { booksStart });
      const years: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route: `/${id}`,
        mocks: atToday('2027-05-10', mocks([], null, years)),
      });
      try {
        await settle(12);
        t.equal(
          allNodes(page.one(`${id}-year-input`)!)
            .filter((n) => n.tag === 'option')
            .map((n) => String(n.props.value))
            .join(' '),
          list,
          `${id} books from ${booksStart ?? 'nothing posted'}: ${list}`
        );
        t.equal(
          years[0],
          opened,
          `${id} books from ${booksStart}: opens ${opened}`
        );
      } finally {
        page.unmount();
      }
    }
  }
  TODAY = null;
  t.end();
});

test('issue 116 follow-up (Product/UX S3-3): an owner’s menu has no chart: [B4]’s accounts start closed under what’s ticked; a viewer’s stay open', async (t) => {
  CHART_READ = {
    chart: {
      count: 3,
      accounts: [
        { name: 'Chi phí khác', accountNumber: '811', level: 0, isGroup: true },
        { name: 'Tiền phạt', accountNumber: '811-01', level: 1 },
        { name: 'Chi phí khác', accountNumber: '811-02', level: 1 },
      ],
    },
    history: null,
  };
  try {
    asOwner('en', 'micro');
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2027',
      mocks: atToday('2027-05-10', mocks([])),
    });
    try {
      await settle(12);
      const fold = page.one('cit-return-fold-nonDeductibleAccounts');
      t.equal(fold?.tag, 'details', 'owner: a fold');
      t.notOk(fold?.props.open, 'owner: closed');
      const summary = () =>
        flat(allNodes(fold!).find((n) => n.tag === 'summary'));
      t.equal(
        summary(),
        wordsOf('en')['citReturn.tickedNone'],
        'nothing ticked'
      );
      const box = allNodes(
        page
          .byTest('cit-return-account')
          .find((n) => n.props['data-code'] === '811-01')!
      ).find((n) => n.tag === 'input')!;
      (box.props.onChange as (e: unknown) => void)({
        target: { checked: true },
      });
      await settle(4);
      t.equal(summary(), 'Ticked: 811-01', 'what’s ticked, by code');
    } finally {
      page.unmount();
    }
    asOwner('en', 'micro', 'viewer-key', {}, 'viewer');
    const viewer = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2027',
      mocks: atToday('2027-05-10', mocks([])),
    });
    try {
      await settle(12);
      const fold = viewer.one('cit-return-fold-nonDeductibleAccounts');
      t.equal(fold?.tag, 'div', 'viewer: no fold');
      t.equal(
        viewer.byTest('cit-return-account').length,
        3,
        'viewer: the list'
      );
    } finally {
      viewer.unmount();
    }
  } finally {
    CHART_READ = null;
  }
  TODAY = null;
  t.end();
});

test('verifier v35 S4-1 (U8): a year the page doesn’t offer says the books’ first year', async (t) => {
  asOwner('en', 'tt133', 'owner', { booksStart: '2027-02-01' });
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2019',
    mocks: atToday('2027-05-10', mocks([])),
  });
  try {
    await settle(12);
    t.equal(
      flat(page.one('cit-return-year-choose')),
      'Choose a year from 2027',
      'from 2027, not 2026'
    );
  } finally {
    page.unmount();
  }
  TODAY = null;
  t.end();
});

test('verifier v35 S3-1 (U10, U11, U17, U18): each account list a problem opens stays open after a tick; closed by hand, a new problem opens it again', async (t) => {
  CHART_READ = {
    chart: {
      count: 6,
      accounts: [
        { name: 'Chi phí khác', accountNumber: '811', level: 0, isGroup: true },
        { name: 'Tiền phạt', accountNumber: '811-01', level: 1 },
        { name: 'Chi phí khác', accountNumber: '811-02', level: 1 },
        {
          name: 'Chi phí tài chính',
          accountNumber: '635',
          level: 0,
          isGroup: true,
        },
        { name: 'Lãi vay', accountNumber: '635-01', level: 1 },
        { name: 'Lãi vay khác', accountNumber: '635-02', level: 1 },
        {
          name: 'Doanh thu tài chính',
          accountNumber: '515',
          level: 0,
          isGroup: true,
        },
        { name: 'Lãi tiền gửi', accountNumber: '515-01', level: 1 },
        { name: 'Lãi cho vay', accountNumber: '515-02', level: 1 },
      ],
    },
    history: null,
  };
  try {
    for (const [list, code, other, boxes] of [
      ['nonDeductibleAccounts', '811-01', '811-02', 'cit-return-account'],
      ['interestAccounts', '635-01', '635-02', 'cit-return-interest-account'],
      [
        'interestIncomeAccounts',
        '515-01',
        '515-02',
        'cit-return-interest-account',
      ],
    ] as const) {
      asOwner('en', 'micro');
      const refuse = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'words', {
        field: `${list}[0]`,
      });
      // The save refuses the same account (the owner's second try).
      const m = mocks([], refuse);
      m['lib/useApi'].api.setApprovalSettings = async () => {
        throw new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'words', {
          field: `citReturnChoices.${list}[0]`,
        });
      };
      const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
        route: `/cit-return?year=2027&${list}=${code}`,
        mocks: atToday('2027-05-10', m),
      });
      try {
        await settle(12);
        const fold = () => page.one(`cit-return-fold-${list}`)!;
        t.equal(fold()?.tag, 'details', `${list}: a fold`);
        t.equal(fold().props.open, true, `${list}: the problem opens it`);
        // U17: its summary reads its own list.
        t.equal(
          flat(allNodes(fold()).find((n) => n.tag === 'summary')),
          `Ticked: ${code}`,
          `${list}: its own ticked accounts`
        );
        const box = allNodes(
          allNodes(fold()).find(
            (n) =>
              n.props['data-test'] === boxes && n.props['data-code'] === other
          )!
        ).find((n) => n.tag === 'input')!;
        (box.props.onChange as (e: unknown) => void)({
          target: { checked: true },
        });
        await settle(4);
        t.equal(fold().props.open, true, `${list}: still open after a tick`);
        (fold().props.onToggle as (e: unknown) => void)({
          target: { open: false },
        });
        await settle(4);
        t.equal(fold().props.open, false, `${list}: closed by hand`);
        await (
          page.one('cit-return-show')!.props.onClick as () => Promise<void>
        )();
        await settle(12);
        t.equal(
          fold().props.open,
          true,
          `${list}: a refused save opens it again`
        );
      } finally {
        page.unmount();
      }
    }
  } finally {
    CHART_READ = null;
  }
  TODAY = null;
  t.end();
});

test('issue 116 follow-up (Product/UX S4-3): a Circular 132 year links the next once it has begun; the quarters’ year follows the link', async (t) => {
  const { citYearLink } = await import('../src/lib/citReturn');
  t.equal(citYearLink('tt132Year', '2026', '2026'), null, 'not begun: none');
  t.deepEqual(
    citYearLink('tt132Year', '2026', '2027'),
    {
      to: { query: { year: '2027' } },
      key: 'citReturn.refused.nextYearLink',
      params: { year: '2027' },
    },
    'begun: the next year, on the same page'
  );
  // Verifier v35 S4-1 (U15): the return page's link says the year too.
  asOwner('en', 'micro');
  const r = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: atToday(
      '2027-05-10',
      mocks([], yearRefusal('CIT_RETURN_TT132_YEAR'), [], '2026')
    ),
  });
  try {
    await settle(12);
    t.equal(
      flat(r.one('cit-return-refused-link')),
      'Show 2027',
      'the return’s link words'
    );
  } finally {
    r.unmount();
  }
  asOwner('en', 'micro');
  const years: string[] = [];
  const q = await mountPage(path.join(pages, 'CitQuarters.vue'), {
    route: '/cit-quarters?year=2026',
    mocks: atToday(
      '2027-05-10',
      mocks([], yearRefusal('CIT_RETURN_TT132_YEAR'), years, '2026')
    ),
  });
  try {
    await settle(12);
    t.equal(
      flat(q.one('cit-quarters-refused-link')),
      'Show 2027',
      'the link’s words'
    );
    await q.push('/cit-quarters?year=2027');
    await settle(12);
    t.equal(years[years.length - 1], '2027', '2027 read');
    t.equal(
      String(q.one('cit-quarters-year-input')?.props.value),
      '2027',
      'the year field says 2027'
    );
  } finally {
    q.unmount();
  }
  TODAY = null;
  t.end();
});

test('ui r148a 3: the server’s refusal for the type (changed under the page) reads the same: words, no form, no raw code', async (t) => {
  for (const type of ['household', 'micro', 'tt99']) {
    for (const [id, file, route] of PAGES) {
      // The session still says TT133; the server refuses by the type in force.
      asOwner('vi', 'tt133');
      const reads: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route,
        mocks: mocks(reads, refusal(type)),
      });
      try {
        await settle(8);
        const m = words('vi');
        const key = type === 'tt99' ? 'another' : type;
        t.ok(
          flat(page.one(`${id}-hidden-chart`)).includes(
            m[`cit.hiddenChart.${key}`]
          ),
          `${type} ${id}: said in the page’s words`
        );
        t.notOk(page.one(`${id}-form`), `${type} ${id}: the form goes`);
        t.notOk(
          RAW.test(flat(page.root)),
          `${type} ${id}: no BUSINESS_RULE_VIOLATION, no tool name`
        );
        t.equal(
          reads.filter((r) => r === id).length,
          1,
          `${type} ${id}: read once, not again`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r148a 3b: another refusal with the same code (not a Vietnamese company) reads as before, not as the type’s', async (t) => {
  const notVietnam = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'region: not a Vietnamese company',
    { field: 'region' }
  );
  const m = words('en');
  for (const [id, file, route] of PAGES) {
    asOwner('en', 'tt133');
    const page = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks([], notVietnam),
    });
    try {
      await settle(8);
      t.notOk(page.one(`${id}-hidden-chart`), `${id}: not said as the type’s`);
      t.ok(
        flat(page.one(`${id}-refused`)).includes(
          m['citQuarters.refused.notVietnam']
        ),
        `${id}: its own words, as before`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r148a 4: a TT133 company: both CIT pages as before (the form, a read, no such words)', async (t) => {
  for (const [id, file, route] of PAGES) {
    asOwner('en', 'tt133');
    const reads: string[] = [];
    const page = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks(reads),
    });
    try {
      await settle(8);
      t.ok(page.one(`${id}-form`), `${id}: the form`);
      t.ok(
        page.one(
          id === 'cit-return' ? 'cit-return-sheet' : 'cit-quarters-sheet'
        ),
        `${id}: and what it read`
      );
      t.notOk(page.one(`${id}-hidden-chart`), `${id}: no such words`);
      t.equal(reads.filter((r) => r === id).length, 1, `${id}: read once`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r148a 5: the words: each type in en, vi and pl, with no server or tool words', (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of ['household', 'micro', 'another']) {
      const w = m[`cit.hiddenChart.${k}`];
      t.ok(
        w && !RAW.test(w) && !/_/.test(w),
        `${lang} ${k}: ${w ? 'said' : 'missing'}`
      );
    }
  }
  t.end();
});

// ui r155 (a reversed run, after verifier-2 r115 S3-2): signed out, the
// language and the globals as before, so the next file isn't this
// Vietnamese company's (testNavSections showed its /einvoices).
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
