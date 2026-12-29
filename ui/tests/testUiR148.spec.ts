/**
 * ui r148 (lead, team/lead/handoffs/ui-r148-tt99-tax-pages.md; issue 110,
 * issue 109), on synthetic data only, with the API mocked by the server's
 * own answers for a Circular 99 company (fixtures/tt99TaxViews.json: the
 * views as handleViewRequest answered testTt99TaxPreviews' company, with
 * sales, purchases, payroll and a foreign contractor).
 * 1. Each tax page on tt99 (01/GTGT, 05/KK-TNCN, CIT by quarter, 03/TNDN),
 *    in en, vi and pl: what the server answered, with no Circular 133 word,
 *    form, account or link.
 * 2. 03/TNDN names the company's own income statement: B02-DN on tt99,
 *    B02-DNN on Circular 133 (A1's source and the rate check).
 * 3. The VAT return's refusal doesn't say "Circular 133 only".
 * 4. Setup and Companies: the type field is described by every line under
 *    it, and says when the chart can still change (Product/UX r102b S4).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const TT99 = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/tt99TaxViews.json'), 'utf8')
);

let shared: typeof import('../src/lib/session') | null = null;
/**
 * ui r149 (verifier-2 r107 S4-1): what ses() added to the process, so the
 * cleanup test takes back exactly that, and the next spec in the shard
 * (testOwnerPages76) finds neither this spec's store nor its session.
 */
const added = {
  navigator: false,
  window: false,
  localStorage: false,
  sessionStorage: false,
  lang: '',
};
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      added.navigator = true;
    }
    if (!g.window) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
      added.window = true;
    }
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    added.localStorage = !g.window.localStorage;
    added.sessionStorage = !g.window.sessionStorage;
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    added.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-tt99', name: 'Mẫu TT99 (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu TT99 (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType,
      chartOfAccounts: organizationType === 'tt99' ? 'vn-tt99' : 'vn-tt133',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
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

function mocks(reads: string[]) {
  const api = {
    view: async (_tk: string, name: string) => {
      reads.push(name);
      if (name === 'vat-return') return { vatReturn: TT99.vatReturn };
      if (name === 'cit-quarters') return { citQuarters: TT99.citQuarters };
      if (name === 'cit-return') return { citReturn: TT99.citReturn };
      if (name === 'cit-return-choices')
        return { citReturnChoices: null, cooperativeRevenueMethodAttested: false };
      if (name === 'accounts')
        return {
          chart: {
            count: TT99.expenseAccounts.length,
            accounts: TT99.expenseAccounts,
          },
          history: null,
        };
      return {};
    },
    viewPost: async (_tk: string, name: string) => {
      reads.push(name);
      return { pitReturn: TT99.pitReturn };
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes() {},
      downloadText() {},
      fileText: (x: string) => x,
    },
  };
}
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel) throw new Error(`no select #${id}`);
  for (const h of [sel.props.onChange].flat())
    if (typeof h === 'function')
      (h as (e: unknown) => void)({ target: { value } });
  await settle(4);
}
const PASTED = [
  'month\tcode\tname\tgrossPay\tdependants\tresident',
  '2026-07\tNV001\tSample Person A\t40,000,000\t0\tyes',
  '2026-07\tNV002\tSample Person B\t15,000,000\t0\tyes',
].join('\n');

/** Circular 133's own: its forms (…-DNN), the circular, 3385 (TT99: 3386). */
const TT133_ONLY =
  /DNN|Circular 133|Thông tư 133|okólnika 133|TT133|tt133|\b3385\b/;
const PAGES = [
  ['vat-return', 'VatReturn.vue', '/vat-return?period=2026-Q3'],
  ['pit-return', 'PitReturn.vue', '/pit-return?period=2026-Q3'],
  [
    'cit-quarters',
    'CitQuarters.vue',
    '/cit-quarters?year=2026&annualEstimate=130000000',
  ],
  ['cit-return', 'CitReturn.vue', '/cit-return?year=2026'],
] as const;

async function openOn(
  type: string,
  lang: Lang,
  [id, file, route]: readonly [string, string, string]
) {
  asOwner(lang, type);
  const reads: string[] = [];
  const page = await mountPage(path.join(pages, file), {
    route,
    mocks: mocks(reads),
  });
  await settle(8);
  if (id === 'pit-return') {
    await choose(page.root, 'pit-return-region', 'I');
    // Issue 446: when they were paid.
    await choose(page.root, 'pit-return-paid-when', 'same');
    fill(page.one('pit-return-paid-day'), '31');
    await settle(2);
    fill(page.one('pit-return-runs'), PASTED);
    await page.click('pit-return-show');
    await settle(8);
  }
  return { page, reads };
}

test('ui r148 1: each tax page on a Circular 99 company, in en, vi and pl: the server’s answer, and nothing of Circular 133’s', async (t) => {
  for (const lang of LANGS) {
    for (const p of PAGES) {
      const [id] = p;
      const { page, reads } = await openOn('tt99', lang, p);
      try {
        t.ok(page.one(`${id}-sheet`), `${lang} ${id}: the answer shown`);
        t.ok(reads.includes(id), `${lang} ${id}: read`);
        const text = flat(page.root);
        const hit = text.match(TT133_ONLY);
        t.notOk(
          hit,
          `${lang} ${id}: no Circular 133 word${
            hit
              ? `: “…${text.slice(
                  Math.max(0, hit.index! - 60),
                  hit.index! + 30
                )}…”`
              : ''
          }`
        );
        const links = allNodes(page.root)
          .filter((n) => n.tag === 'a')
          .map((n) => String(n.props.href ?? ''));
        t.deepEqual(
          links.filter((h) => TT133_ONLY.test(h)),
          [],
          `${lang} ${id}: no link to a Circular 133 form or book`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r148 2: 03/TNDN names the company’s own income statement: B02-DN on tt99, B02-DNN on Circular 133', async (t) => {
  const lib = await import('../src/lib/citReturn');
  t.equal(
    lib.incomeStatementOf(TT99.citReturn, 'tt133'),
    'B02-DN',
    'from A1’s source, tt99'
  );
  const tt133 = {
    ...TT99.citReturn,
    indicators: TT99.citReturn.indicators.map((i: Any) =>
      i.id === 'A1' ? { ...i, from: 'B02-DNN line 50' } : i
    ),
  };
  t.equal(
    lib.incomeStatementOf(tt133, 'tt99'),
    'B02-DNN',
    'from A1’s source, tt133'
  );
  const bare = {
    ...TT99.citReturn,
    indicators: TT99.citReturn.indicators.map((i: Any) =>
      i.id === 'A1' ? { ...i, from: undefined } : i
    ),
  };
  t.deepEqual(
    [lib.incomeStatementOf(bare, 'tt99'), lib.incomeStatementOf(bare, 'tt133')],
    ['B02-DN', 'B02-DNN'],
    'no source: by the company’s type'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    const { page } = await openOn('tt99', lang, PAGES[3]);
    try {
      const text = flat(page.one('cit-return-sheet'));
      const a1 = m['citReturn.from.A1']
        .replace('{form}', 'B02-DN')
        .replace('{line}', '50');
      t.ok(text.includes(a1), `${lang}: A1 from B02-DN line 50`);
      t.ok(
        text.includes(
          m['citReturn.issue.rate.nothingBooked'].split('{prior}')[0] + '2025'
        ) && text.includes(m['citReturn.issue.rate.atGeneral']),
        `${lang}: nothing booked the year before, so the rate can’t be told`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r148 3: the VAT return’s refusal doesn’t say Circular 133 only (Circular 99 is answered too)', (t) => {
  for (const lang of LANGS) {
    const w = words(lang)['vatReturn.refused.notVietnam'];
    t.notOk(TT133_ONLY.test(w) && !/99/.test(w), `${lang}: ${w}`);
  }
  t.end();
});

const TT133_CHART = 'Vietnam - Hệ thống tài khoản TT133';
const TT99_CHART = 'Vietnam - Hệ thống tài khoản TT99';
const vnType = (value: string, label: string, chart: string | null) => ({
  value,
  label,
  available: true,
  chartOfAccounts: chart,
  issue: null,
  hiddenChart: value === 'household' || value === 'micro',
});
const VIETNAM = {
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZones: ['Asia/Ho_Chi_Minh'],
  charts: [TT133_CHART, TT99_CHART],
  defaultChart: TT133_CHART,
  organizationTypes: [
    vnType(
      'tt133',
      'Small or medium enterprise (Circular 133/2016)',
      TT133_CHART
    ),
    vnType('tt99', 'Enterprise on Circular 99/2025', TT99_CHART),
    vnType('household', 'Household business (Circular 152/2025)', TT133_CHART),
  ],
  defaultOrganizationType: 'tt133',
};
/** The ids a field's aria-describedby names, each with its text. */
function described(root: TestNode, id: string) {
  const field = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  const ids = String(field?.props['aria-describedby'] ?? '')
    .split(/\s+/)
    .filter(Boolean);
  return ids.map((x) => {
    const n = allNodes(root).find((m) => m.props.id === x);
    return [x, n ? flat(n) : null] as const;
  });
}

for (const lang of LANGS) {
  test(`ui r148 4: setup in ${lang}: the type field is described by every line under it, and says when the chart can still change`, async (t) => {
    const m = words(lang);
    asOwner(lang, 'tt133');
    ses().session.token = '';
    const page = await mountPage(path.join(pages, 'SetupCompany.vue'), {
      route: '/setup',
      mocks: {
        ...mocks([]),
        'lib/useApi': {
          api: {
            setupStatus: async () => ({
              setupNeeded: true,
              countries: [VIETNAM],
            }),
          },
          token: () => '',
          handleError,
        },
      },
    });
    try {
      await settle(6);
      const later = m['setup.chartLater'];
      t.ok(later && !/can’t be changed later/.test(later), 'said as it holds');
      t.deepEqual(
        described(page.root, 'setup-org-type').map(([x, w]) => [x, !!w]),
        [
          ['setup-chart-of-type', true],
          ['setup-chart-later', true],
        ],
        'tt133: the chart and when it can change'
      );
      t.equal(flat(page.one('setup-chart-later')), later, 'the line, in words');
      await choose(page.root, 'setup-org-type', 'tt99');
      const tt99 = described(page.root, 'setup-org-type');
      t.deepEqual(
        tt99.map(([x]) => x),
        ['setup-chart-of-type', 'setup-type-brings', 'setup-chart-later'],
        'tt99: what it brings is read too'
      );
      t.equal(
        tt99[1][1],
        m['orgType.brings.tt99'],
        'the brings line is the one described'
      );
      await choose(page.root, 'setup-org-type', 'household');
      t.deepEqual(
        described(page.root, 'setup-org-type').map(([x, w]) => [x, w]),
        [
          ['setup-chart-of-type', m['orgType.brings.household']],
          ['setup-chart-later', later],
        ],
        'household: its brings line is the chart line, read once'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r148 4b: Companies (a new company): the same ids, and the line', (t) => {
  const vue = fs.readFileSync(path.join(pages, 'Companies.vue'), 'utf8');
  // ui r149: the ids as a list (the micro note joins them), in this order.
  const first = /:aria-describedby="([^"]*)"/.exec(vue)?.[1] ?? '';
  t.deepEqual(
    [...first.matchAll(/'(companies-[a-z-]+)'/g)].map((x) => x[1]),
    [
      'companies-chart-of-type',
      'companies-type-brings',
      'companies-micro-eligibility',
      'companies-chart-later',
    ],
    'the type field names the chart, brings and chart-later lines'
  );
  t.ok(
    vue.includes('id="companies-type-brings"') &&
      vue.includes('id="companies-chart-later"'),
    'each line has its id'
  );
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back (verifier-2 r107 S4-1)', (t) => {
  const g = globalThis as Any;
  if (shared) {
    shared.signOut();
    shared.session.lang = added.lang as Lang;
    t.deepEqual(
      [
        shared.session.token,
        shared.session.company,
        shared.session.companyView,
      ],
      [null, null, null],
      'signed out: no token, company or view'
    );
  }
  if (added.window) delete g.window;
  else if (g.window) {
    if (added.localStorage) delete g.window.localStorage;
    if (added.sessionStorage) delete g.window.sessionStorage;
  }
  if (added.navigator) delete g.navigator;
  t.ok(
    (!added.window || g.window === undefined) &&
      (!added.navigator || typeof navigator === 'undefined') &&
      (added.window ||
        !g.window ||
        ((!added.localStorage || g.window.localStorage === undefined) &&
          (!added.sessionStorage || g.window.sessionStorage === undefined))),
    'window, navigator and the stores: as before this spec'
  );
  t.end();
});
