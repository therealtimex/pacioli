/**
 * ui r143 (lead, team/lead/handoffs/ui-r143-reads-pit-cit-followups.md), on
 * synthetic data only, with the API mocked:
 * 1. Repeat reads on open (verifier-2 ui-verify2 r99, Product/UX r142):
 *    opening or reloading a report page read the same period 2–3 times, in
 *    #95's read log. The company (its zone, then its view) arrives after the
 *    page is made, and each time the period came back as a new object with
 *    the same values. Pages watch the period's values now; one read on
 *    open, after sign-in and on reload.
 * 2. The PIT (05/KK-TNCN) and CIT quarters pages (#109, agent r182/r183).
 * 3. r142's follow-ups: Product/UX S3-1 (F01 in English at 1280), S3-2
 *    (Settings names the chart a type brings), its S4 words; verifier-2's
 *    three unpinned edges (r99 S4 1–3).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

let shared: typeof import('../src/lib/session') | null = null;
let saved: Record<string, unknown> | null = null;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    // Another spec may leave `window` declared but undefined.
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
    saved = { ...shared.session };
  }
  return shared;
}
const YEAR = String(new Date().getFullYear());
const COMPANY = (country: string) => ({
  id: 'sample',
  name: 'Sample Co (sample)',
  currency: country === 'Vietnam' ? 'VND' : 'USD',
  timeZone: 'UTC',
  timeZoneSource: 'set',
});
const COMPANY_VIEW = (country: string) => ({
  companyName: 'Sample Co (sample)',
  currency: country === 'Vietnam' ? 'VND' : 'USD',
  country,
  fiscalYearStart: `${YEAR}-01-01`,
  fiscalYearEnd: `${YEAR}-12-31`,
});
function asOwner(lang: Lang = 'en', country = 'Vietnam') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: COMPANY(country),
    companyView: COMPANY_VIEW(country),
  });
  return s.session;
}
/**
 * The page opened before the company arrived: on reload, neither is known
 * yet; just after sign-in, the session's company (its zone) is.
 */
function opening(how: 'reload' | 'sign-in', country = 'Vietnam') {
  const s = asOwner('en', country);
  s.companyView = null;
  if (how === 'reload') s.company = null;
  return async () => {
    if (how === 'reload') {
      s.company = COMPANY(country) as Any;
      await settle(6);
    }
    s.companyView = COMPANY_VIEW(country) as Any;
    await settle(6);
  };
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
  };
}
/** Type into a field as the browser would (its input event). */
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
/** A Select's change, as the browser sends it. */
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
const options = (root: TestNode, id: string) =>
  allNodes(allNodes(root).find((n) => n.tag === 'select' && n.props.id === id)!)
    .filter((n) => n.tag === 'option')
    .map((n) => ({
      value: n.props.value,
      disabled: !!n.props.disabled,
      text: flat(n),
    }));
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const F01_COLUMNS = [
  ['openingDebit', 'Số dư đầu năm - Nợ', 'Opening balance, debit'],
  ['openingCredit', 'Số dư đầu năm - Có', 'Opening balance, credit'],
  ['periodDebit', 'Số phát sinh trong năm - Nợ', 'Movements, debit'],
  ['periodCredit', 'Số phát sinh trong năm - Có', 'Movements, credit'],
  ['closingDebit', 'Số dư cuối năm - Nợ', 'Closing balance, debit'],
  ['closingCredit', 'Số dư cuối năm - Có', 'Closing balance, credit'],
];
/** F01-DNN as get_statutory_form gives it (core2 r120): an account table. */
function f01(ties: boolean) {
  const tc: Record<string, string> = {
    openingDebit: '100000000.00',
    openingCredit: '100000000.00',
    periodDebit: '5000000.00',
    periodCredit: '5000000.00',
    closingDebit: '105000000.00',
    closingCredit: ties ? '105000000.00' : '95000000.00',
  };
  const check = (id: string, debit: string, credit: string) => {
    const difference = (Number(tc[debit]) - Number(tc[credit])).toFixed(2);
    return {
      id,
      label: { local: 'Nợ = Có', en: 'Debit = credit' },
      lines: ['TC', 'TC'] as [string, string],
      columns: [debit, credit],
      ties: difference === '0.00',
      difference,
      byColumn: [
        {
          column: debit,
          against: credit,
          ties: difference === '0.00',
          difference,
        },
      ],
    };
  };
  return {
    form: {
      id: 'VN-F01-DNN',
      country: 'Vietnam',
      name: { local: 'Bảng cân đối tài khoản', en: 'Trial balance' },
      basis: 'TT133 Điều 83',
      kind: 'period',
      status: 'preview',
      statusNote: null,
      layout: 'accountTable',
    },
    currency: 'VND',
    columns: F01_COLUMNS.map(([key, local, en]) => ({
      key,
      label: { local, en },
      fromDate: `${YEAR}-01-01`,
      toDate: `${YEAR}-12-31`,
    })),
    lines: [
      {
        code: '111',
        label: { local: 'Tiền mặt', en: 'Cash' },
        level: 1,
        note: null,
        source: { kind: 'trialBalance', account: '111' },
        amounts: { ...tc },
        trace: [{ column: 'closingDebit', terms: [] }],
      },
      {
        code: 'TC',
        label: { local: 'Tổng cộng', en: 'Total' },
        level: 1,
        note: null,
        source: { kind: 'none', reason: 'total' },
        amounts: tc,
        trace: [],
      },
    ],
    checks: [
      check('opening', 'openingDebit', 'openingCredit'),
      check('closing', 'closingDebit', 'closingCredit'),
    ],
    coverage: { unmapped: [], overlapping: [], oneSided: [] },
    leftOut: [],
    warnings: [],
  };
}
const formsList = () => ({
  statutoryForms: {
    count: 1,
    forms: [{ ...f01(true).form, columns: [], applies: true }],
  },
});

const TT133 = 'Vietnam - Hệ thống tài khoản TT133';
const STANDARD = 'Standard Chart of Accounts';
const NONPROFIT = 'United States - Nonprofit (net assets)';
const type = (
  value: string,
  label: string,
  chart: string | null,
  issue: number | null = null
) => ({
  value,
  label,
  available: chart !== null,
  chartOfAccounts: chart,
  issue,
});
const VN_TYPES = [
  type('tt133', 'Small or medium enterprise (Circular 133/2016)', TT133),
  type('tt99', 'Enterprise on Circular 99/2025', null, 110),
  type('micro', 'Micro-enterprise (Circular 58/2026)', null, 116),
  type('household', 'Household business (Circular 152/2025)', null, 112),
  type('cooperative', 'Cooperative (Circular 71/2024)', null, 113),
];
const US_TYPES = [
  type('sole-proprietor', 'Sole proprietor or single-member LLC', null, 99),
  type('partnership', 'Partnership or multi-member LLC', null, 100),
  type('s-corp', 'S corporation', null, 101),
  type('c-corp', 'C corporation', STANDARD),
  type('nonprofit', 'Nonprofit', NONPROFIT),
];
const VIETNAM = {
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZones: ['Asia/Ho_Chi_Minh'],
  charts: [TT133, STANDARD],
  defaultChart: TT133,
  organizationTypes: VN_TYPES,
  defaultOrganizationType: 'tt133',
};
const US = {
  name: 'United States',
  code: 'us',
  currency: 'USD',
  fiscalYearStart: null,
  dateFormat: 'MM/dd/yyyy',
  timeZone: null,
  timeZones: ['America/New_York', 'America/Los_Angeles'],
  charts: [STANDARD, NONPROFIT],
  defaultChart: STANDARD,
  organizationTypes: US_TYPES,
  defaultOrganizationType: 'c-corp',
};
const INDIA = {
  name: 'India',
  code: 'in',
  currency: 'INR',
  fiscalYearStart: '04-01',
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Kolkata',
  timeZones: ['Asia/Kolkata'],
  charts: [STANDARD],
  defaultChart: STANDARD,
  organizationTypes: [],
  defaultOrganizationType: null,
};

/* ------------------------------------------------------------------ */
/* 1. One read on open                                                 */
/* ------------------------------------------------------------------ */

test('ui r143 1a: a period with the same values is the same period', async (t) => {
  const vue = await import('vue');
  const p = await import('../src/lib/period');
  const source = vue.reactive({ from: '2026-10-01', to: '2026-10-31', n: 0 });
  const period = p.steady(() => ({ from: source.from, to: source.to, n: 0 }));
  const first = period.value;
  let fired = 0;
  const stop = vue.watch(period, () => void fired++);
  source.n++;
  await settle(2);
  t.equal(
    period.value,
    first,
    'recomputed with the same values: the same object'
  );
  t.equal(fired, 0, 'so a watcher of it doesn’t fire');
  source.to = '2026-11-30';
  await settle(2);
  t.equal(fired, 1, 'another value: it fires');
  t.deepEqual(period.value, { from: '2026-10-01', to: '2026-11-30', n: 0 });
  stop();
  t.end();
});

for (const how of ['reload', 'sign-in'] as const) {
  for (const route of ['/tb?from=2026-10-01&to=2026-10-31', '/tb'] as const) {
    test(`ui r143 1b: the trial balance, opened (${route}) on ${how}: one read`, async (t) => {
      const arrive = opening(how);
      const reads: Any[] = [];
      const page = await mountPage(path.join(pages, 'TrialBalance.vue'), {
        route,
        mocks: apiMocks({
          view: async (_tk: string, name: string, q: Any = {}) => {
            reads.push([name, q.from, q.to]);
            return {};
          },
        }),
      });
      try {
        await settle(6);
        await arrive();
        t.deepEqual(
          reads,
          [
            route === '/tb'
              ? ['trial-balance', `${YEAR}-01-01`, `${YEAR}-12-31`]
              : ['trial-balance', '2026-10-01', '2026-10-31'],
          ],
          'one read, of its period (was: 3, one more as the zone and the company arrived)'
        );
      } finally {
        page.unmount();
      }
      t.end();
    });
  }

  test(`ui r143 1c: F01, opened on ${how}: one read of the form`, async (t) => {
    const arrive = opening(how);
    const reads: Any[] = [];
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: `/forms?form=VN-F01-DNN&from=${YEAR}-01-01&to=${YEAR}-12-31`,
      mocks: apiMocks({
        view: async (_tk: string, name: string, q: Any = {}) => {
          reads.push([name, q.form ?? '']);
          return name === 'statutory-forms'
            ? formsList()
            : { statutoryForm: f01(true) };
        },
      }),
    });
    try {
      await settle(8);
      await arrive();
      t.deepEqual(
        reads,
        [
          ['statutory-forms', ''],
          ['statutory-form', 'VN-F01-DNN'],
        ],
        'the list, then the form once (was: the form twice)'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });

  test(`ui r143 1d: month-end, opened on ${how}: one period check`, async (t) => {
    const arrive = opening(how);
    const reads: Any[] = [];
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end',
      mocks: apiMocks({
        periodLock: async () => ({
          periodLock: {
            lockDate: '2026-09-30',
            history: [],
            lastChange: null,
          },
        }),
        view: async (_tk: string, name: string, q: Any = {}) => {
          reads.push([name, q.from, q.to]);
          return { periodClose: null };
        },
      }),
    });
    try {
      await settle(8);
      await arrive();
      t.deepEqual(
        reads,
        [['period-close', '2026-10-01', '2026-10-31']],
        'one check, of the month after the lock (was: two)'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r143 1e: every page on usePeriod gets it steady', (t) => {
  const period = fs.readFileSync(path.join(src, 'lib/period.ts'), 'utf8');
  t.ok(
    /export function usePeriod[\s\S]*steady\(/.test(period),
    'usePeriod’s period is steady: the same values, the same object'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. r142's follow-ups                                                */
/* ------------------------------------------------------------------ */

test('ui r143 3a: F01 in English: a period all columns share is not under each heading; the source button is short', async (t) => {
  const s = asOwner('en');
  void s;
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: `/forms?form=VN-F01-DNN&from=${YEAR}-01-01&to=${YEAR}-12-31`,
    mocks: apiMocks({
      view: async (_tk: string, name: string) =>
        name === 'statutory-forms' ? formsList() : { statutoryForm: f01(true) },
    }),
  });
  try {
    await settle(8);
    const heads = allNodes(page.root)
      .filter((n) => n.props.role === 'columnheader')
      .map(flat);
    t.equal(heads.length, 3 + 6 + 1, 'the form’s columns');
    t.notOk(
      heads.some((h) => h.includes(`${YEAR}-01-01`) || h.includes('01/01')),
      `no heading repeats the period (${heads[3]})`
    );
    t.ok(
      heads[3].includes('Số dư đầu năm - Nợ') &&
        heads[3].includes('Opening balance, debit'),
      'each still says its column, in both languages'
    );
    const m = words('en');
    t.ok(
      m['forms.showTrace'].length <= words('vi')['forms.showTrace'].length + 6,
      `the source button is short in English ("${m['forms.showTrace']}")`
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r143 3a2: columns with their own dates keep them under their headings', async (t) => {
  asOwner('en');
  const b01 = f01(true);
  b01.columns = [
    {
      key: 'closingDebit',
      label: { local: 'Số cuối năm', en: 'End of year' },
      date: `${YEAR}-12-31`,
    } as Any,
    {
      key: 'openingDebit',
      label: { local: 'Số đầu năm', en: 'Start of year' },
      date: `${YEAR}-01-01`,
    } as Any,
  ];
  b01.checks = [];
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: `/forms?form=VN-F01-DNN&from=${YEAR}-01-01&to=${YEAR}-12-31`,
    mocks: apiMocks({
      view: async (_tk: string, name: string) =>
        name === 'statutory-forms' ? formsList() : { statutoryForm: b01 },
    }),
  });
  try {
    await settle(8);
    const heads = allNodes(page.root)
      .filter((n) => n.props.role === 'columnheader')
      .map(flat);
    t.ok(
      /31/.test(heads[3]) && /01/.test(heads[4]) && heads[3] !== heads[4],
      `each its own date (${heads[3]} | ${heads[4]})`
    );
  } finally {
    page.unmount();
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r143 3b: F01’s tie line in ${lang}: the line’s name, the columns without the shared period`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: `/forms?form=VN-F01-DNN&from=${YEAR}-01-01&to=${YEAR}-12-31`,
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'statutory-forms'
            ? formsList()
            : { statutoryForm: f01(false) },
      }),
    });
    try {
      await settle(8);
      const text = flat(page.one('form-tie'));
      const line = lang === 'vi' ? 'TC (Tổng cộng)' : 'TC (Total)';
      t.ok(text.includes(line), `the line by its name: ${line}`);
      t.ok(
        text.includes(
          lang === 'vi'
            ? 'Số dư cuối năm - Nợ'
            : 'Số dư cuối năm - Nợ (Closing balance, debit)'
        ),
        lang === 'vi'
          ? 'the column in Vietnamese'
          : 'the column in Vietnamese, with its English label'
      );
      t.notOk(text.includes(`${YEAR}-01-01`), `no period in it: ${text}`);
      t.notOk(/\{\w+\}/.test(text), 'every word filled');
      void m;
    } finally {
      page.unmount();
    }
    t.end();
  });
}

function settingsMocks(
  sent: Any[],
  opts: { type?: string | null; types?: Any[]; refuse?: ApiError } = {}
) {
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/New_York',
    timeZoneSource: 'set',
    organizationType: opts.type === undefined ? 'c-corp' : opts.type,
    organizationTypes: opts.types ?? US_TYPES,
  });
  return apiMocks({
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (opts.refuse) throw opts.refuse;
      return {
        changed: true,
        actionId: 'APA-0007',
        settings: { ...settings(), organizationType: body.organizationType },
      };
    },
  });
}

for (const lang of LANGS) {
  test(`ui r143 3c: Settings in ${lang} names the chart a type brings: under Type, in the confirmation, in the notice`, async (t) => {
    const m = words(lang);
    asOwner(lang, 'United States');
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: settingsMocks(sent),
    });
    try {
      await settle(6);
      t.equal(
        flat(page.one('org-type-chart')),
        fillIn(m, 'setup.chartOfType', { chart: STANDARD }),
        'under Type: the chosen type’s chart'
      );
      await choose(page.root, 'org-type-new', 'nonprofit');
      t.equal(
        flat(page.one('org-type-chart')),
        fillIn(m, 'setup.chartOfType', { chart: NONPROFIT }),
        'another type: its chart'
      );
      fill(page.one('org-type-reason'), 'We are a nonprofit, synthetic');
      await page.click('org-type-change');
      const confirm = flat(page.one('settings-confirm'));
      t.ok(
        confirm.includes(
          fillIn(m, 'settings.orgType.chartChanges', { chart: NONPROFIT })
        ),
        'the confirmation: the chart changes, to which'
      );
      t.notOk(
        confirm.includes(m['settings.orgType.confirmWhat'] ?? '\u0000'),
        'not the old hedge ("if the type’s chart isn’t this company’s")'
      );
      await page.click('settings-send');
      t.ok(
        flat(page.one('settings-notice')).includes(NONPROFIT),
        'the notice says the chart too'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r143 3c2: Settings: a type with the same chart says the chart stays; with no type now, the chart it becomes', async (t) => {
  const m = words('en');
  asOwner('en', 'United States');
  const twin = [
    ...US_TYPES.slice(0, 4),
    type('s-corp-2', 'S corporation (same chart)', STANDARD),
    US_TYPES[4],
  ];
  for (const [now, to, key, chart] of [
    ['c-corp', 's-corp-2', 'settings.orgType.chartStays', STANDARD],
    [null, 'nonprofit', 'settings.orgType.chartBecomes', NONPROFIT],
  ] as const) {
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: settingsMocks([], { type: now, types: twin }),
    });
    try {
      await settle(6);
      await choose(page.root, 'org-type-new', to);
      fill(page.one('org-type-reason'), 'Synthetic reason');
      await page.click('org-type-change');
      t.ok(
        flat(page.one('settings-confirm')).includes(fillIn(m, key, { chart })),
        `${now ?? 'no type'} → ${to}: ${key}`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r143 3d: setup in ${lang}: a type not available yet says so in words; its issue under the field; the available first`, async (t) => {
    const m = words(lang);
    const s = asOwner(lang);
    s.token = '';
    const page = await mountPage(path.join(pages, 'SetupCompany.vue'), {
      route: '/setup',
      mocks: apiMocks({
        setupStatus: async () => ({
          setupNeeded: true,
          countries: [VIETNAM, US, INDIA],
        }),
      }),
    });
    try {
      await settle(6);
      const vn = options(page.root, 'setup-org-type');
      t.equal(
        vn[1].text,
        fillIn(m, 'setup.orgTypeNotYet', { type: m['orgType.tt99'] }),
        `in words, no issue number in the option (${vn[1].text})`
      );
      t.notOk(/issue|\d{3}\)/.test(vn[1].text), 'no "issue" in it');
      const later = flat(page.one('setup-types-later'));
      t.ok(
        ['110', '116', '112', '113'].every((n) => later.includes(n)),
        `the issues said once, under the field (${later})`
      );
      const help = flat(page.one('setup-country-help'));
      t.equal(
        help,
        m['setup.countryHelpTypes'],
        'the country help no longer says "the first three"'
      );
      await choose(page.root, 'setup-country', 'United States');
      t.deepEqual(
        options(page.root, 'setup-org-type').map((o) => o.value),
        ['c-corp', 'nonprofit', 'sole-proprietor', 'partnership', 's-corp'],
        'the United States: the two available first'
      );
      t.equal(form(page), 'c-corp', 'the default still chosen');
      await choose(page.root, 'setup-country', 'India');
      t.equal(
        flat(page.one('setup-country-help')),
        m['setup.countryHelp'],
        'India (a chart to choose): as before'
      );
      t.notOk(page.one('setup-types-later'), 'and no types');
    } finally {
      page.unmount();
    }
    t.end();
  });
}
const form = (page: { root: TestNode }) =>
  allNodes(page.root).find(
    (n) => n.tag === 'select' && n.props.id === 'setup-org-type'
  )?.props.value ?? '';

test('ui r143 3e: the words: not available yet, LLC in Vietnamese, the Polish confirmation', (t) => {
  t.ok(
    words('vi')['setup.orgTypeNotYet'].includes('chưa hỗ trợ'),
    'vi: chưa hỗ trợ'
  );
  t.ok(
    words('pl')['setup.orgTypeNotYet'].includes('jeszcze niedostępny'),
    'pl: jeszcze niedostępny'
  );
  for (const k of ['orgType.sole-proprietor', 'orgType.partnership']) {
    const w = words('vi')[k];
    t.ok(
      /công ty TNHH/.test(w) && /\((single|multi)-member LLC\)$/.test(w),
      `vi ${k}: công ty TNHH, the English in brackets (${w})`
    );
  }
  t.ok(
    /Nowy rodzaj: \{type\}/.test(words('pl')['settings.orgType.confirm']),
    'pl: the new type after a colon, not in a case after "na"'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of [
      'setup.orgTypeNotYet',
      'setup.orgTypesLater',
      'setup.countryHelpTypes',
      'settings.orgType.chartStays',
      'settings.orgType.chartChanges',
      'settings.orgType.chartBecomes',
      'settings.orgType.changedChart',
    ])
      t.ok(m[k], `${lang}: ${k}`);
    t.notOk(
      /first three|ba mục đầu|trzy pierwsze/.test(m['setup.countryHelpTypes']),
      `${lang}: no "first three"`
    );
  }
  t.end();
});

test('ui r143 3f: verifier-2’s edges: Change only for another type; a type required; the server’s default, not the first', async (t) => {
  asOwner('en', 'United States');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks([]),
  });
  try {
    await settle(6);
    const disabled = () => !!page.one('org-type-change')?.props.disabled;
    t.ok(disabled(), 'the type it is: Change can’t be pressed');
    await choose(page.root, 'org-type-new', 'nonprofit');
    t.notOk(disabled(), 'another type: it can');
    await choose(page.root, 'org-type-new', 'c-corp');
    t.ok(disabled(), 'back to the same: it can’t again');
  } finally {
    page.unmount();
  }
  const s = await import('../src/lib/setup');
  const none = {
    ...VIETNAM,
    organizationTypes: VN_TYPES.map((x) => ({
      ...x,
      available: false,
      chartOfAccounts: null,
    })),
    defaultOrganizationType: null,
  };
  const f = s.formFor(none as Any, '2026-12-09', 'Sông Hồng (sample)');
  t.deepEqual(
    s
      .setupIssues({ ...f, organizationType: '' }, [none as Any])
      .filter((i) => i.field === 'organizationType'),
    [{ field: 'organizationType', key: 'setup.issue.typeRequired' }],
    'a country with types, none with a pack: a type is required'
  );
  const second = {
    ...US,
    organizationTypes: [
      type('c-corp', 'C corporation', STANDARD),
      type('nonprofit', 'Nonprofit', NONPROFIT),
    ],
    defaultOrganizationType: 'nonprofit',
  };
  const g = s.formFor(second as Any, '2026-12-09');
  t.deepEqual(
    [g.organizationType, g.chartOfAccounts],
    ['nonprofit', NONPROFIT],
    'the server’s default, though it isn’t the first with a pack'
  );
  t.end();
});

test('ui r143: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
