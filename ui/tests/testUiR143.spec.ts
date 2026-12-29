/**
 * ui r143 (lead, team/lead/handoffs/ui-r143-reads-pit-cit-followups.md), on
 * synthetic data only, with the API mocked:
 * 1. Repeat reads on open (verifier-2 ui-verify2 r99, Product/UX r142):
 *    opening or reloading a report page read the same period 2–3 times, in
 *    #95's read log. The company (its zone, then its view) arrives after the
 *    page is made, and each time the period came back as a new object with
 *    the same values. Pages watch the period's values now; one read on
 *    open, after sign-in and on reload.
 * 2. The PIT (05/KK-TNCN) and CIT quarters pages (#109, agent r182/r183):
 *    the PIT return a POST view, its runs pasted on the page (never stored
 *    or sent beyond its columns); the CIT quarters' question in the
 *    address, one read; the last days; the caveat.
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
import { fillRowReason, openRow, rowOpen, saveRow } from './settingsRowDriver';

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
// ui r145 (milestone-verify v0.4.8 r2, R2): the year in the fixture
// company's zone (UTC), not the process's: they differ around New Year.
const YEAR = String(new Date().getUTCFullYear());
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
 * yet; just after sign-in, the session's company (its zone) is. ui r145:
 * with the session's flags as loadCompany sets them, from its start (App's
 * immediate watch on the token) until each answer is in.
 */
function opening(
  how: 'reload' | 'sign-in',
  country = 'Vietnam',
  view: () => unknown = () => COMPANY_VIEW(country)
) {
  const s = asOwner('en', country) as Any;
  s.companyView = null;
  s.companyLoading = true;
  s.zoneLoading = how === 'reload';
  if (how === 'reload') s.company = null;
  return async () => {
    if (how === 'reload') {
      s.company = COMPANY(country) as Any;
      s.zoneLoading = false;
      await settle(6);
    }
    s.companyView = view() as Any;
    s.companyLoading = false;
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

/** Issue 446: these salaries were paid on their month's last day. */
const LAST_DAY = { day: 31, of: 'same' as const };
async function paidOnLastDay(page: Any) {
  await choose(page.root, 'pit-return-paid-when', 'same');
  fill(page.one('pit-return-paid-day'), '31');
  await settle(2);
}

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
      let oldBooksReads = 0;
      const page = await mountPage(path.join(pages, 'TrialBalance.vue'), {
        route,
        mocks: apiMocks({
          view: async (_tk: string, name: string, q: Any = {}) => {
            // Issue 309: the section under it, whatever the period.
            if (name === 'old-books') oldBooksReads++;
            else reads.push([name, q.from, q.to]);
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
        t.equal(oldBooksReads, 1, 'and the comparisons once');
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
    // ui r144: the source link moved into the line's cell (no column).
    t.equal(heads.length, 3 + 6, 'the form’s columns');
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
      // task set1: the type is a row; its editor names the chart.
      await openRow(page, 'org-type');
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
      fillRowReason(page, 'org-type', 'We are a nonprofit, synthetic');
      await saveRow(page, 'org-type');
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
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', to);
      fillRowReason(page, 'org-type', 'Synthetic reason');
      await saveRow(page, 'org-type');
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
    // task set1: the type is a row; Save with the type it is says so in
    // the row, and nothing asks or is sent.
    const asks = () => !!page.one('settings-confirm');
    const said = () => flat(page.one('setting-error'));
    await openRow(page, 'org-type');
    fillRowReason(page, 'org-type', 'Synthetic reason');
    await saveRow(page, 'org-type');
    t.ok(
      !asks() && said().includes(words('en')['company.orgType.pickAnother']),
      'the type it is: Save says to choose another, nothing asked'
    );
    await choose(page.root, 'org-type-new', 'nonprofit');
    await saveRow(page, 'org-type');
    t.ok(asks(), 'another type: it asks');
    await page.click('settings-cancel');
    await choose(page.root, 'org-type-new', 'c-corp');
    await saveRow(page, 'org-type');
    t.ok(!asks(), 'back to the same: it doesn’t again');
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

/* ------------------------------------------------------------------ */
/* 2. The PIT return 05/KK-TNCN and the CIT quarters (issue 109)       */
/* ------------------------------------------------------------------ */

const PASTED = [
  'month\tcode\tname\tgrossPay\tdependants\tresident',
  '2026-07\tNV001\tSample Person A\t15,000,000\t1\tyes',
  '7\tEXP-01\tSample Person B\t20.000.000\t0\tno',
  '2026-08\tNV001\tSample Person A\t15000000\t1\t',
].join('\n');

test('ui r143 2a: the PIT return’s quarter, and the pasted runs read for the view', async (t) => {
  const p = await import('../src/lib/pitReturn');
  t.equal(p.pitQuarterOf('2026-Q3'), '2026-Q3', 'a quarter from 2026-Q3');
  t.equal(p.pitQuarterOf('2026-Q2'), null, 'before the form: none');
  t.equal(p.pitQuarterOf('2026-09'), null, 'a month: none');
  t.equal(p.lastQuarter('2026-12-09'), '2026-Q3', 'the quarter just ended');
  t.equal(p.lastQuarter('2026-08-01'), '2026-Q3', 'never before the form');
  t.deepEqual(p.quarterMonths('2026-Q4'), ['2026-10', '2026-11', '2026-12']);
  t.deepEqual(
    p.pitQuarters('2027-02-01'),
    ['2027-Q1', '2026-Q4', '2026-Q3'],
    'the quarters to choose, latest first'
  );
  const out = p.parseRuns(PASTED, '2026-Q3', 'I', [], LAST_DAY);
  t.deepEqual(out.problems, [], 'a sheet pasted from a spreadsheet: read');
  t.deepEqual(
    out.runs,
    [
      {
        period: '2026-07',
        payrollDate: '2026-07-31',
        region: 'I',
        employees: [
          { code: 'NV001', grossPay: '15000000', dependants: 1 },
          {
            code: 'EXP-01',
            grossPay: '20000000',
            dependants: 0,
            resident: false,
          },
        ],
      },
      {
        period: '2026-08',
        payrollDate: '2026-08-31',
        region: 'I',
        employees: [{ code: 'NV001', grossPay: '15000000', dependants: 1 }],
      },
    ],
    'one run a month, amounts in whole đồng, a non-resident said; the name column never read'
  );
  t.notOk(
    JSON.stringify(out.runs).includes('Sample Person'),
    'no name in what is sent'
  );
  const csv = p.parseRuns(
    p.runsTemplate('2026-Q3'),
    '2026-Q3',
    'II',
    [],
    LAST_DAY
  );
  t.deepEqual(
    [csv.problems, csv.runs.map((r) => r.period)],
    [[], ['2026-07', '2026-08', '2026-09']],
    'the template reads back: a CSV with commas'
  );
  const bad = p.parseRuns(
    [
      'month,code,grossPay,dependants',
      '2027-08,NV001,1000,0',
      '2026-07,079123456789,1000,0',
      '2026-07,NV002,lots,0',
      '2026-07,NV003,1000,0',
      '2026-07,NV003,1000,0',
    ].join('\n'),
    '2026-Q3',
    '',
    [],
    LAST_DAY
  );
  t.deepEqual(
    bad.problems.map((x) => [x.line, x.key]),
    [
      [0, 'pitReturn.problem.region'],
      [2, 'pitReturn.problem.month'],
      [3, 'pitReturn.problem.code'],
      [4, 'pitReturn.problem.amount'],
      [6, 'pitReturn.problem.twice'],
    ],
    'each problem at its line: the region, a month of another year, a personal ID, an amount, a code twice'
  );
  // Task vn11 (Product/UX 14 S2-1): the year's other months are left out.
  const year = p.parseRuns(
    [
      'month,code,grossPay,dependants',
      '2026-01,NV001,1000,0',
      '2026-07,NV001,1000,0',
      '2026-10,NV001,1000,0',
      '2026-11,NV001,1000,0',
    ].join('\n'),
    '2026-Q3',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    [year.problems, year.used, year.left],
    [[], ['2026-07'], ['2026-01', '2026-10', '2026-11']],
    'a whole year pasted serves a quarter: its months used, the rest named'
  );
  t.deepEqual(bad.runs, [], 'and nothing to send');
  t.deepEqual(
    p
      .parseRuns('code,grossPay\nNV001,1', '2026-Q3', 'I', [], LAST_DAY)
      .problems.map((x) => [x.key, x.params?.columns]),
    [['pitReturn.problem.columns', 'month, dependants']],
    'a header without the needed columns'
  );
  t.equal(
    p.pitReturnRefusalKey({
      details: { reason: 'PIT_RETURN_FORM_NOT_VERIFIED' },
    }),
    'pitReturn.refused.beforeForm'
  );
  t.equal(
    p.pitReturnRefusalKey({
      code: 'BUSINESS_RULE_VIOLATION',
      details: { field: 'region' },
    }),
    'pitReturn.refused.notVietnam'
  );
  const sample = await import('../gallery/sample/pitReturn');
  const text = p.pitReturnCsv(sample.PIT_RETURN_Q3);
  t.ok(
    text.startsWith('form,05/KK-TNCN\r\n'),
    'the CSV: plain, the form first'
  );
  t.ok(
    /\r\n\[35\],.*,9750000\.00,VNĐ,\r\n/.test(text),
    'an indicator: number, label, value, unit'
  );
  t.ok(
    /\r\nEXP-01,no,2026-08 2026-09,45000000\.00/.test(text),
    'the people by code'
  );
  t.equal(p.pitReturnFileName(sample.PIT_RETURN_Q3), '05KKTNCN-2026-Q3.csv');
  t.end();
});

test('ui r143 2b: the CIT quarters’ inputs: checked, and the view’s query', async (t) => {
  const c = await import('../src/lib/citQuarters');
  t.deepEqual(
    c.citQuery({
      year: '2026',
      annualEstimate: '300,000,000',
      annualFinalised: '',
      priorYearInQ1: '',
    }),
    { query: { year: '2026', annualEstimate: '300000000' } },
    'the year and the estimate, in whole đồng; nothing empty sent'
  );
  t.deepEqual(
    c.citQuery({
      year: '2025',
      annualEstimate: '',
      annualFinalised: 'x',
      priorYearInQ1: '',
    }),
    {
      problems: {
        year: 'citQuarters.problem.year',
        annualFinalised: 'citQuarters.problem.amount',
      },
    },
    'each problem at its field (ui r146: the estimate is optional)'
  );
  const sample = await import('../gallery/sample/pitReturn');
  const text = c.citQuartersCsv(sample.CIT_2026_SHORT);
  t.ok(text.startsWith('year,2026\r\n'), 'the CSV: plain');
  t.ok(
    text.includes('\r\ndeadline,2027-02-01\r\n'),
    'issue 109 F: the fourth quarter’s last day'
  );
  t.ok(
    text.includes(
      '\r\n2026-Q3,2026-07-01,2026-09-30,2026-11-02,70000000.00,,50000000.00,0.00,20000000.00\r\n'
    ),
    'a quarter'
  );
  t.end();
});

function pitMocks(calls: Any[], answer: () => Promise<Any>) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any) => {
      calls.push(['GET', name, q]);
      return {};
    },
    viewPost: async (_tk: string, name: string, body: Any) => {
      calls.push(['POST', name, body]);
      return answer();
    },
  });
}

for (const lang of LANGS) {
  test(`ui r143 2c: the PIT page in ${lang}: nothing read on open; the runs pasted, sent as a POST; the return shown`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    const calls: Any[] = [];
    const sample = await import('../gallery/sample/pitReturn');
    const page = await mountPage(path.join(pages, 'PitReturn.vue'), {
      route: '/pit-return?period=2026-Q3',
      mocks: pitMocks(calls, async () => ({ pitReturn: sample.PIT_RETURN_Q3 })),
    });
    try {
      await settle(6);
      t.deepEqual(calls, [], 'nothing read on open (it needs the runs)');
      t.equal(
        flat(page.one('pit-return-preview')),
        m['vatReturn.preview'],
        'the preview sentence on top'
      );
      t.equal(
        flat(page.one('pit-return-runs-from')),
        m['pitReturn.runsFrom'],
        'where the runs come from, said plainly'
      );
      await page.click('pit-return-show');
      t.deepEqual(calls, [], 'no region, no runs: nothing sent');
      t.ok(
        flat(page.one('pit-return-problems')).includes(
          m['pitReturn.problem.region']
        ),
        'said: the region'
      );
      await choose(page.root, 'pit-return-region', 'I');
      await paidOnLastDay(page);
      fill(page.one('pit-return-runs'), PASTED);
      await page.click('pit-return-show');
      await settle(6);
      t.deepEqual(
        calls.map((c) => [
          c[0],
          c[1],
          c[2].period,
          c[2].runs.length,
          'pitAccount' in c[2],
        ]),
        [['POST', 'pit-return', '2026-Q3', 2, false]],
        'one POST read: the quarter and its two months’ runs'
      );
      t.notOk(
        JSON.stringify(calls).includes('Sample Person'),
        'the pasted names never sent'
      );
      t.ok(page.one('pit-return-sheet'), 'the return shown');
      t.ok(
        page.one('pit-return-print') && page.one('csv'),
        'Print and CSV, as the VAT return'
      );
      t.ok(
        flat(page.one('pit-return-sheet')).includes(
          lang === 'vi' ? '3 người' : lang === 'pl' ? '3 osoby' : '3 people'
        ),
        'people as a count'
      );
      t.notOk(/\{\w+\}/.test(flat(page.root)), 'every word filled');
      await choose(page.root, 'pit-return-quarter', '2026-Q4');
      await settle(4);
      t.notOk(
        page.one('pit-return-sheet'),
        'another quarter: the last answer goes'
      );
      t.equal(calls.length, 1, 'and nothing read for it until asked');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r143 2d: the PIT page: the view’s refusal in words', async (t) => {
  const m = words('en');
  asOwner('en');
  const page = await mountPage(path.join(pages, 'PitReturn.vue'), {
    route: '/pit-return?period=2026-Q3&region=II',
    mocks: pitMocks([], async () => {
      throw new ApiError(
        422,
        'BUSINESS_RULE_VIOLATION',
        '2026-Q2 is before 2026-Q3 …',
        {
          field: 'period',
          reason: 'PIT_RETURN_FORM_NOT_VERIFIED',
        }
      );
    }),
  });
  try {
    await settle(6);
    await paidOnLastDay(page);
    fill(page.one('pit-return-runs'), PASTED);
    await page.click('pit-return-show');
    await settle(6);
    t.equal(
      flat(page.one('pit-return-refused')),
      m['pitReturn.refused.beforeForm'],
      'in words, no code'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

for (const how of ['reload', 'sign-in'] as const) {
  test(`ui r143 2e: the CIT page opened with its question (${how}): one read; the last days, the caveat`, async (t) => {
    const arrive = opening(how);
    const calls: Any[] = [];
    const sample = await import('../gallery/sample/pitReturn');
    const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
      route: '/cit-quarters?year=2026&annualEstimate=300000000',
      mocks: apiMocks({
        view: async (_tk: string, name: string, q: Any) => {
          calls.push([name, q]);
          return { citQuarters: sample.CIT_2026_SHORT };
        },
      }),
    });
    try {
      await settle(6);
      await arrive();
      t.deepEqual(
        calls,
        [['cit-quarters', { year: '2026', annualEstimate: '300000000' }]],
        'one read, of the question in the address'
      );
      const m = words('en');
      t.equal(
        flat(page.one('cit-quarters-preview')),
        m['vatReturn.preview'],
        'the preview on top'
      );
      t.equal(
        flat(page.one('cit-quarters-deadline')),
        `${m['taxDue.note']}${m['citQuarters.deadline']}`,
        'issue 109 F: what moves a last day, and the quarters without one'
      );
      t.equal(
        flat(page.one('cit-quarters-caveat')),
        m['citQuarters.priorYearCaveat'],
        'no earlier year stated: the caveat'
      );
      t.ok(page.one('cit-quarters-print'), 'Print');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r143 2f: the CIT page: nothing read without the estimate; Show sends the question to the address; the caveat goes once stated', async (t) => {
  asOwner('en');
  const calls: Any[] = [];
  const sample = await import('../gallery/sample/pitReturn');
  const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
    route: '/cit-quarters',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        calls.push([name, q]);
        return {
          citQuarters: q.priorYearInQ1
            ? sample.CIT_2026_STATED
            : sample.CIT_2026_SHORT,
        };
      },
    }),
  });
  try {
    await settle(6);
    // ui r146 (agent r186): the estimate is optional; the year is read.
    t.deepEqual(
      calls.map((c) => Object.keys(c[1])),
      [['year']],
      'no estimate: the year read, once'
    );
    t.notOk(
      page.one('cit-quarters-annualEstimate')?.props['aria-invalid'],
      'nothing asked for at the estimate'
    );
    fill(page.one('cit-quarters-annualEstimate'), '300.000.000');
    fill(page.one('cit-quarters-priorYearInQ1'), '10000000');
    await page.click('cit-quarters-show');
    await settle(8);
    t.equal(calls.length, 2, 'one more read');
    t.equal(
      calls[1][1].priorYearInQ1,
      '10000000',
      'with the earlier year’s tax'
    );
    t.equal(
      page.router.currentRoute.value.query.annualEstimate,
      '300000000',
      'the question in the address'
    );
    t.notOk(page.one('cit-quarters-caveat'), 'stated: no caveat');
    t.ok(
      flat(page.one('cit-quarters-prior')).length > 0,
      'the earlier year said'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r143 2g: Reports → Vietnam: both pages, for a Vietnamese company; titles, widths, a viewer’s, the read log', async (t) => {
  const nav = fs.readFileSync(path.join(src, 'lib/nav.ts'), 'utf8');
  for (const [to, key] of [
    ['/pit-return', 'nav.pitReturn'],
    ['/cit-quarters', 'nav.citQuarters'],
  ])
    t.ok(
      // ui r148a: the entry may span lines (notHousehold added).
      new RegExp(`to: '${to}',\\s*key: '${key}',\\s*vietnam: true`).test(nav),
      `${to}: a report link, Vietnam only`
    );
  const n = await import('../src/lib/nav');
  t.deepEqual(
    [
      n.ROUTE_TITLES['pit-return'],
      n.ROUTE_TITLES['cit-quarters'],
      n.PAGE_WIDTHS['pit-return'],
      n.PAGE_WIDTHS['cit-quarters'],
    ],
    // Task ga4 (lead's OK Q3): 48 rem, the width they had with a return;
    // task vn11 (Product/UX 15 S3-1): the PIT page 72, for the year's annex.
    ['pitReturn.title', 'citQuarters.title', '72', '48']
  );
  const c = await import('../src/lib/credentials');
  t.ok(
    c.VIEWER_PAGES.has('pit-return') && c.VIEWER_PAGES.has('cit-quarters'),
    'a viewer opens both (VIEWER_VIEWS has them)'
  );
  const m = words('en');
  const tr = (k: string, p: Record<string, string | number> = {}) =>
    (m[k] ?? k).replace(/\{(\w+)\}/g, (x, k2: string) =>
      k2 in p ? String(p[k2]) : x
    );
  t.equal(
    c.readText(tr, {
      route: 'pit-return',
      path: '/api/view/pit-return',
      query: {},
    } as Any),
    m['nav.pitReturn'],
    'the PIT read: its kind (the runs are never logged)'
  );
  t.equal(
    c.readText(tr, {
      route: 'cit-quarters',
      path: '/api/view/cit-quarters',
      query: { year: '2026', annualEstimate: '1' },
    } as Any),
    `${m['nav.citQuarters']}, 2026`,
    'the CIT read: by its year'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(
    /name: 'pit-return', component: PitReturn/.test(router) &&
      /name: 'cit-quarters', component: CitQuarters/.test(router),
    'routed'
  );
  for (const id of ['PitReturnSheet', 'CitQuartersSheet'])
    t.ok(
      fs.existsSync(path.resolve(src, `../gallery/entries/${id}.ts`)),
      `a gallery entry: ${id}`
    );
  t.end();
});

test('ui r143 2h: api.viewPost: a POST with the JSON body, the token in its header', async (t) => {
  const { createApi } = await import('../src/lib/api');
  const seen: Any[] = [];
  const api = createApi('/', (async (url: string, init: Any) => {
    seen.push([
      url,
      init.method,
      init.headers['content-type'],
      JSON.parse(init.body),
      init.headers.authorization,
    ]);
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, pitReturn: { form: '05/KK-TNCN' } }),
    };
  }) as Any);
  const out = await api.viewPost<Any>('synthetic-key', 'pit-return', {
    period: '2026-Q3',
    runs: [],
  });
  t.deepEqual(seen, [
    [
      '/api/view/pit-return',
      'POST',
      'application/json',
      { period: '2026-Q3', runs: [] },
      'Bearer synthetic-key',
    ],
  ]);
  t.deepEqual(
    out,
    { pitReturn: { form: '05/KK-TNCN' } },
    'the answer unwrapped'
  );
  t.end();
});

test('ui r143 2i: the sheets’ row headings keep their case (a quarter, a code, “Non-resident”, a badge), as the live run showed', (t) => {
  // .tbl th sets small capitals for column headings; a row heading in the
  // PIT and CIT sheets is a label or a sentence, and read in capitals it was
  // "NON-RESIDENT" and "SECONDARY SOURCE". A utility class alone loses to
  // `.tbl th`, so the rule is `.tbl th.th-row`.
  const css = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
  const rule = /\.tbl th\.th-row \{([^}]*)\}/.exec(css)?.[1] ?? '';
  t.ok(
    /normal-case/.test(rule) &&
      /tracking-normal/.test(rule) &&
      /font-normal/.test(rule),
    `.tbl th.th-row: normal case, tracking and weight (${rule.trim()})`
  );
  for (const f of ['PitReturnSheet.vue', 'CitQuartersSheet.vue']) {
    const s = fs.readFileSync(path.join(src, 'components', f), 'utf8');
    const rows = s.match(/<th\s+scope="row"[^>]*>/g) ?? [];
    const plain = rows.filter(
      (r) => !/\bth-row\b/.test(r) && !/\btax-id\b/.test(r)
    );
    t.ok(
      rows.length > 0 && plain.length === 0,
      `${f}: every row heading is a th-row (${plain.join(' ')})`
    );
  }
  // At 390 px a quarter's dates broke inside a date ("2026-03-" / "31").
  const cit = fs.readFileSync(
    path.join(src, 'components', 'CitQuartersSheet.vue'),
    'utf8'
  );
  t.ok(
    /<span class="whitespace-nowrap">\{\{ day\(q\.fromDate\) \}\} –<\/span\s*>/.test(
      cit
    ) &&
      /<span class="whitespace-nowrap">\{\{\s*day\(q\.toDate\)\s*\}\}<\/span>/.test(
        cit
      ),
    'a quarter’s two dates each on one line'
  );
  t.ok(
    /–<\/span\s*>\{\{\s*' '\s*\}\}<span class="whitespace-nowrap">/.test(cit),
    'with a real space between them (a newline alone is dropped)'
  );
  // The gallery's pass found the PIT sheet's frame scrolling at 560 px
  // without saying so: each frame is a labelled region, reached by keyboard,
  // as the statements' are.
  for (const f of ['PitReturnSheet.vue', 'CitQuartersSheet.vue']) {
    const s = fs.readFileSync(path.join(src, 'components', f), 'utf8');
    const frames = s.match(/<Card[^>]*overflow-x-auto[^>]*>/g) ?? [];
    const bare = frames.filter(
      (c) =>
        !/role="region"/.test(c) ||
        !/tabindex="0"/.test(c) ||
        !/:aria-label="\s*t\('statement\.frame'/.test(c)
    );
    t.ok(
      frames.length > 0 && bare.length === 0,
      `${f}: each of ${frames.length} scroll frames is a labelled region`
    );
  }
  t.end();
});

// Product/UX on 6cf42079 (S2): every dot and comma was dropped, so an
// amount with decimals ("25,000,000.00", Excel's Number format) was read
// 100 times too large. A separator is read only between groups of three; a
// final ".00"/",00" of zeros is dropped; anything else is not an amount.
const AMOUNTS_READ: [string, string][] = [
  ['25,000,000.00', '25000000'],
  ['25.000.000,00', '25000000'],
  ['25 000 000', '25000000'],
  ['25,000,000', '25000000'],
  ['25.000.000', '25000000'],
  ['25000000.0', '25000000'],
  ['25000000', '25000000'],
  // verifier-2's r100 rows.
  ['15.000.000', '15000000'],
  ['15,000,000.00', '15000000'],
  ['15.000.000,00', '15000000'],
];
const AMOUNTS_REFUSED = [
  '25.000.000,50',
  '1.5',
  '25,000,000.5',
  '1.000.00',
  '12,34,567',
  '1,0000',
  '25.000,000',
  '15000000.5',
];

test('ui r143 4a: an amount is whole đồng: groups of three, a final .00 or ,00 dropped, anything else refused (PIT and CIT)', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const c = await import('../src/lib/citQuarters');
  const sheet = (gross: string) =>
    ['month\tcode\tgrossPay\tdependants', `2026-07\tNV001\t${gross}\t0`].join(
      '\n'
    );
  for (const [typed, read] of AMOUNTS_READ) {
    const r = p.parseRuns(sheet(typed), '2026-Q3', 'I', [], LAST_DAY);
    t.equal(
      r.runs[0]?.employees[0]?.grossPay,
      read,
      `PIT: “${typed}” is ${read}`
    );
    const q = c.citQuery({
      year: '2026',
      annualEstimate: typed,
      annualFinalised: '',
      priorYearInQ1: '',
    });
    t.equal(
      'query' in q ? q.query.annualEstimate : null,
      read,
      `CIT: “${typed}” is ${read}`
    );
  }
  for (const typed of AMOUNTS_REFUSED) {
    const r = p.parseRuns(sheet(typed), '2026-Q3', 'I', [], LAST_DAY);
    t.deepEqual(
      r.problems.map((x) => [x.line, x.key]),
      [[2, 'pitReturn.problem.amount']],
      `PIT: “${typed}” is not an amount, nothing sent`
    );
    const q = c.citQuery({
      year: '2026',
      annualEstimate: '1',
      annualFinalised: typed,
      priorYearInQ1: '',
    });
    t.equal(
      'problems' in q ? q.problems.annualFinalised : null,
      'citQuarters.problem.amount',
      `CIT: “${typed}” is not an amount`
    );
  }
  const both = p.parseRuns(
    [
      'month\tcode\tgrossPay\tdependants\tinsuranceSalary\ttaxExemptPay',
      '2026-07\tNV001\t25.000.000,00\t0\t5.000.000,00\t1,000,000.00',
    ].join('\n'),
    '2026-Q3',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    both.runs[0]?.employees[0],
    {
      code: 'NV001',
      grossPay: '25000000',
      dependants: 0,
      insuranceSalary: '5000000',
      taxExemptPay: '1000000',
    },
    'the same rule for the insurance salary and the tax-exempt pay'
  );
  t.end();
});

for (const lang of ['en', 'vi'] as Lang[]) {
  test(`ui r143 4b: the PIT and CIT pages in ${lang}: an amount with decimals is sent as whole đồng; one with a fraction is named, nothing sent`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    const fmt = (en: string, vi: string) => (lang === 'vi' ? vi : en);
    const calls: Any[] = [];
    const sample = await import('../gallery/sample/pitReturn');
    const pit = await mountPage(path.join(pages, 'PitReturn.vue'), {
      route: '/pit-return?period=2026-Q3&region=I',
      mocks: pitMocks(calls, async () => ({ pitReturn: sample.PIT_RETURN_Q3 })),
    });
    try {
      await settle(6);
      await paidOnLastDay(pit);
      fill(
        pit.one('pit-return-runs'),
        [
          'month\tcode\tgrossPay\tdependants',
          `2026-07\tNV001\t${fmt('25,000,000.00', '25.000.000,00')}\t1`,
        ].join('\n')
      );
      await pit.click('pit-return-show');
      await settle(6);
      t.equal(
        calls[0]?.[2]?.runs?.[0]?.employees?.[0]?.grossPay,
        '25000000',
        'PIT: 25,000,000.00 is sent as 25000000, not 2500000000'
      );
      await paidOnLastDay(pit);
      fill(
        pit.one('pit-return-runs'),
        [
          'month\tcode\tgrossPay\tdependants',
          `2026-07\tNV001\t${fmt('25,000,000.50', '25.000.000,50')}\t1`,
        ].join('\n')
      );
      await pit.click('pit-return-show');
      await settle(6);
      t.equal(calls.length, 1, 'PIT: a fraction of a đồng: nothing sent');
      t.ok(
        flat(pit.one('pit-return-problems')).includes(
          m['pitReturn.problem.line'].split('{line}')[0]
        ) && flat(pit.one('pit-return-problems')).includes(' 2'),
        'PIT: named by its line'
      );
    } finally {
      pit.unmount();
    }
    const cit: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
      route: '/cit-quarters',
      mocks: apiMocks({
        view: async (_tk: string, name: string, q: Any) => {
          cit.push([name, q]);
          return { citQuarters: sample.CIT_2026_SHORT };
        },
      }),
    });
    try {
      await settle(6);
      // ui r146: the year alone is read on open (the estimate is optional).
      const opened = cit.length;
      fill(
        page.one('cit-quarters-annualEstimate'),
        fmt('120,000,000.00', '120.000.000,00')
      );
      await page.click('cit-quarters-show');
      await settle(8);
      t.equal(
        cit[cit.length - 1]?.[1]?.annualEstimate,
        '120000000',
        'CIT: 120,000,000.00 is read as 120000000'
      );
      fill(page.one('cit-quarters-annualEstimate'), fmt('1.5', '1,5'));
      await page.click('cit-quarters-show');
      await settle(6);
      t.equal(cit.length, opened + 1, 'CIT: 1.5 is not read');
      t.equal(
        page.one('cit-quarters-annualEstimate')?.props['aria-invalid'],
        true,
        'CIT: said at its field'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r143 4c: the PIT runs’ headings in the reader’s words (en, vi, pl, or as the template names them), the template’s months as numbers, the month line says how to write one', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const sheets: [string, string][] = [
    [
      'en',
      'Month\tCode\tGross pay\tDependants\tInsurance salary\tTax-exempt pay\tResident',
    ],
    [
      'vi',
      'Tháng\tMã NV\tLương gộp\tNgười phụ thuộc\tLương đóng bảo hiểm\tPhần miễn thuế\tCư trú',
    ],
    [
      'pl',
      'Miesiąc\tKod\tWynagrodzenie brutto\tOsoby na utrzymaniu\tPodstawa składek\tCzęść zwolniona\tRezydent',
    ],
  ];
  for (const [lang, head] of sheets) {
    const r = p.parseRuns(
      [
        head,
        '2026-07\tNV001\t25.000.000\t1\t20.000.000\t1.000.000\tkhông',
      ].join('\n'),
      '2026-Q3',
      'I',
      [],
      LAST_DAY
    );
    t.deepEqual(
      [r.problems, r.runs[0]?.employees[0]],
      [
        [],
        {
          code: 'NV001',
          grossPay: '25000000',
          dependants: 1,
          insuranceSalary: '20000000',
          taxExemptPay: '1000000',
          resident: false,
        },
      ],
      `${lang} headings read`
    );
  }
  const lines = p.runsTemplate('2026-Q4').trim().split(/\r\n/);
  t.deepEqual(
    lines.slice(1).map((l) => l.split(',')[0]),
    ['10', '11', '12'],
    'the template’s months as numbers, which Excel leaves alone'
  );
  t.equal(
    lines[0],
    p.RUN_COLUMNS.join(','),
    'its headings as the program names them'
  );
  const bad = p.parseRuns(
    ['month\tcode\tgrossPay\tdependants', 'Oct-26\tNV001\t1\t0'].join('\n'),
    '2026-Q4',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    bad.problems[0]?.params,
    { month: 'Oct-26', quarter: '2026-Q4', example: '2026-10', number: '10' },
    'a month not read: the line gives the forms to write'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    const said = m['pitReturn.problem.month'];
    t.ok(
      said.includes('{example}') && said.includes('{number}'),
      `${lang}: the month line says how to write it`
    );
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r143 4d: the PIT page in ${lang}: each column in the reader’s words; where the runs go, said without “sent”; a missing heading by its own words`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'PitReturn.vue'), {
      route: '/pit-return?period=2026-Q3&region=I',
      mocks: pitMocks(calls, async () => ({})),
    });
    try {
      await settle(6);
      const cols = page.byTest('pit-return-column');
      t.equal(cols.length, 8, 'the eight columns listed');
      for (const [i, c] of [
        'month',
        'code',
        'grossPay',
        'dependants',
        'insuranceSalary',
        'taxExemptPay',
        'resident',
        'paidOn',
      ].entries()) {
        const s = flat(cols[i]);
        t.ok(
          s.includes(m[`pitReturn.runCol.${c}`]) &&
            s.includes(c) &&
            s.includes(m[`pitReturn.runColWhat.${c}`]),
          `${c}: its heading, the template’s name, what it is`
        );
      }
      t.ok(
        m['pitReturn.runColWhat.grossPay'].length > 20,
        'gross pay: says it includes the exempt part'
      );
      const from = m['pitReturn.runsFrom'];
      t.notOk(
        /\bsent\b|gửi|wysył/.test(from),
        'where the runs go: nothing reads as sent to the tax office'
      );
      t.notOk(
        /\bsent\b|gửi|wysył/.test(m['pitReturn.runsHelp']),
        'nor under the box'
      );
      t.notOk(
        /\{columns\}/.test(m['pitReturn.runsHelp']),
        'the help names no program list'
      );
      await paidOnLastDay(page);
      fill(page.one('pit-return-runs'), 'Tháng\tCode\n2026-07\tNV001');
      await page.click('pit-return-show');
      await settle(4);
      const said = flat(page.one('pit-return-problems'));
      t.ok(
        said.includes(m['pitReturn.runCol.grossPay']) &&
          said.includes(m['pitReturn.runCol.dependants']),
        `a missing heading by its words (${said.slice(0, 120)})`
      );
      t.deepEqual(calls, [], 'nothing sent');
      t.notOk(/\{\w+\}/.test(flat(page.root)), 'every word filled');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r143 4e: the CIT page: the view’s refusal of an earlier year’s tax above Q1 lands at its field, in words (verifier-2 r100 S3 1)', async (t) => {
  const m = words('en');
  asOwner('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
    route:
      '/cit-quarters?year=2026&annualEstimate=300000000&priorYearInQ1=999999999999',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        calls.push([name, q]);
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'priorYearInQ1 is more than Q1 set aside',
          { field: 'priorYearInQ1' }
        );
      },
    }),
  });
  try {
    await settle(8);
    t.equal(calls.length, 1, 'one read');
    t.equal(
      page.one('cit-quarters-priorYearInQ1')?.props['aria-invalid'],
      true,
      'the field marked'
    );
    t.ok(
      flat(page.root).includes(m['citQuarters.problem.priorAboveQ1']),
      'its words at the field'
    );
    t.notOk(page.one('cit-quarters-refused'), 'not a page refusal');
    t.notOk(page.one('cit-quarters-sheet'), 'no sheet');
    t.notOk(flat(page.root).includes('VALIDATION_ERROR'), 'no code shown');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r143 4f: the PIT runs: dependants from 0 to 20, 21 named at its line (verifier-2 r100 S4 1)', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const run = (dep: string) =>
    p.parseRuns(
      ['month\tcode\tgrossPay\tdependants', `2026-07\tNV001\t1\t${dep}`].join(
        '\n'
      ),
      '2026-Q3',
      'I',
      [],
      LAST_DAY
    );
  t.equal(run('20').runs[0]?.employees[0]?.dependants, 20, '20 read');
  t.deepEqual(
    run('21').problems.map((x) => [x.line, x.key, x.params?.value]),
    [[2, 'pitReturn.problem.dependants', '21']],
    '21 named at its line, nothing sent'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* ui r145 (milestone-verify v0.4.8 r2, R2): no read before the company */
/* ------------------------------------------------------------------ */

test('ui r145 a: useLoad waits while the company loads (zone, then fiscal year), then reads once', async (t) => {
  const s = asOwner('en') as Any;
  s.zoneLoading = true;
  s.companyLoading = true;
  const { useLoad } = await import('../src/lib/useLoad');
  let calls = 0;
  const l = useLoad(async () => ++calls);
  void l.load();
  void l.load();
  await settle(4);
  t.equal(calls, 0, 'nothing read while the company loads');
  t.equal(l.loading.value, true, 'loading meanwhile');
  s.zoneLoading = false;
  await settle(4);
  t.equal(calls, 0, 'the zone alone: still waiting for the fiscal year');
  s.companyLoading = false;
  await settle(6);
  t.equal(calls, 1, 'then one read, however often it was asked');
  t.equal(l.data.value, 1, 'its answer kept');
  t.equal(l.loading.value, false, 'and no longer loading');
  void l.load();
  await settle(4);
  t.equal(calls, 2, 'once in, a load reads at once');
  t.end();
});

test('ui r145 c: loadCompany: the company is loading until its view (fiscal year) is read; the shell holds the page meanwhile', async (t) => {
  const s = ses();
  const { loadCompany } = await import('../src/lib/companyLoad');
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { company: null, companyView: null });
  let answerView: (v: Any) => void = () => {};
  const view = new Promise((r) => (answerView = r));
  const done = loadCompany(TOKEN, {
    session: async () => ({ company: COMPANY('Vietnam') as Any }),
    companies: async () => ({ owner: true }),
    companyView: () => view as Any,
  });
  t.equal(
    (s.session as Any).companyLoading,
    true,
    'from the start (App’s watch runs it before any page)'
  );
  await settle(4);
  t.equal(s.session.zoneLoading, false, 'the zone is known');
  t.equal(
    (s.session as Any).companyLoading,
    true,
    'the company is still loading: its fiscal year isn’t known'
  );
  answerView(COMPANY_VIEW('Vietnam'));
  await done;
  t.equal((s.session as Any).companyLoading, false, 'then known');
  const shell = fs.readFileSync(
    path.join(src, 'components', 'AppShell.vue'),
    'utf8'
  );
  t.ok(
    /session\.token && \(session\.zoneLoading \|\| session\.companyLoading\)/.test(
      shell
    ),
    'the shell holds the page meanwhile'
  );
  (s.session as Any).companyLoading = true;
  s.signOut();
  t.equal(
    (s.session as Any).companyLoading,
    false,
    'signed out mid-load: not loading'
  );
  (s.session as Any).companyLoading = true;
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  t.equal(
    (s.session as Any).companyLoading,
    false,
    'another sign-in starts clear (its own load sets it)'
  );
  t.end();
});

test('ui r145 d: a page left while the company loads reads nothing afterwards', async (t) => {
  const arrive = opening('reload');
  const reads: Any[] = [];
  const page = await mountPage(path.join(pages, 'TrialBalance.vue'), {
    route: '/tb',
    mocks: apiMocks({
      view: async (_tk: string, name: string) => {
        reads.push(name);
        return {};
      },
    }),
  });
  await settle(6);
  page.unmount();
  await arrive();
  await settle(6);
  t.deepEqual(reads, [], 'nothing read for a page that’s gone');
  t.end();
});

/** A fiscal year from April: the default period differs at any hour. */
const FROM_APRIL = (country: string) => ({
  ...COMPANY_VIEW(country),
  fiscalYearStart: `${Number(YEAR) - 1}-04-01`,
  fiscalYearEnd: `${YEAR}-03-31`,
});
/** Every page that reads with a default from the period or today. */
const DEFAULT_PAGES: [string, string, string?][] = [
  ['TrialBalance', '/tb'],
  ['ProfitAndLoss', '/pl'],
  ['BalanceSheet', '/bs'],
  ['GeneralLedger', '/gl'],
  ['Ledger', '/ledger?account=1111'],
  ['Vat', '/vat'],
  ['GstRegister', '/gst', 'India'],
  ['CashFlow', '/cf'],
  ['ChangesInEquity', '/equity'],
  ['StatutoryForms', '/forms?form=VN-F01-DNN'],
  ['VatReturn', '/vat-return'],
  ['CitQuarters', '/cit-quarters?annualEstimate=120000000'],
  ['MonthEnd', '/month-end'],
  ['PartyStatement', '/statement?party=Sample%20Customer'],
  ['Overdue', '/overdue'],
  ['Donors', '/donors', 'United States'],
  ['FixedAssets', '/assets'],
  ['Schedules', '/schedules'],
  ['StockBalance', '/stock/balance'],
  ['StockLedger', '/stock/ledger'],
  ['StockTie', '/stock/tie'],
  ['StockTrace', '/stock/trace?item=Sample%20Item'],
  ['ReceivedNotBilled', '/stock/received-not-billed'],
];
for (const how of ['reload', 'sign-in'] as const) {
  test(`ui r145 b: every page with a default period or date, opened on ${how}: nothing read before the company is in, then each view once`, async (t) => {
    for (const [file, route, country = 'Vietnam'] of DEFAULT_PAGES) {
      const arrive = opening(how, country, () => FROM_APRIL(country));
      const reads: [string, string, boolean][] = [];
      const api = new Proxy(
        {},
        {
          get:
            (_o, method: string) =>
            async (_tk: string, ...rest: Any[]) => {
              const [name, q] =
                method === 'view' ? [rest[0], rest[1]] : [method, rest[0]];
              // Read with the company's fiscal year in, or before it.
              const inYet = !!ses().session.companyView;
              reads.push([String(name), JSON.stringify(q ?? {}), inYet]);
              if (method === 'periodLock')
                return {
                  periodLock: {
                    lockDate: '2026-09-30',
                    history: [],
                    lastChange: null,
                  },
                };
              if (name === 'statutory-forms') return formsList();
              // Pages that can't show an empty answer: a refusal.
              if (/^(donor|item-)/.test(String(name)))
                throw new ApiError(404, 'NOT_FOUND', 'synthetic: none');
              return {};
            },
        }
      );
      const page = await mountPage(path.join(pages, `${file}.vue`), {
        route,
        mocks: apiMocks(api as Any),
      });
      try {
        await settle(8);
        await arrive();
        await settle(4);
        // The lock date and the dimensions have no period and no today:
        // read at once, as before.
        const early = reads.filter(
          (r) => !r[2] && !['periodLock', 'dimensions'].includes(r[0])
        );
        t.deepEqual(early, [], `${file} (${route}): nothing read before`);
        // The same question twice (a page may ask two: stock's balance and
        // its unfiltered list).
        const names = reads.map((r) => r[0]);
        const asked = reads.map((r) => `${r[0]} ${r[1]}`);
        const twice = asked.filter((n, i) => asked.indexOf(n) !== i);
        // Known, and not the zone (a follow-up): unfiltered, the stock
        // balance and its list of items ask the same question.
        const known = file === 'StockBalance' ? 1 : 0;
        t.ok(
          twice.length <= known,
          `${file}: each read once (${names.join(', ')})`
        );
        t.ok(names.length > 0, `${file}: read once in`);
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('ui v128: USD payroll runs keep separate document rates and discard private columns', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const sheet =
    'month\tcode\tgrossPay\tdependants\tjournalEntry\tprivateName\n2026-07\tNV001\t40000000\t0\tJV-PAY-USD-A\tPrivate synthetic name\n2026-07\tNV001\t30000000\t0\tJV-PAY-USD-B\tPrivate synthetic name';
  const parsed = p.parseRuns(sheet, '2026-Q3', 'I', [], LAST_DAY);
  t.deepEqual(
    parsed.problems,
    [],
    'same anonymous code may appear in different payroll vouchers'
  );
  t.deepEqual(
    parsed.runs.map((r) => r.journalEntry),
    ['JV-PAY-USD-A', 'JV-PAY-USD-B'],
    'each voucher stays separate'
  );
  t.notOk(
    JSON.stringify(parsed.runs).includes('Private synthetic'),
    'private columns discarded'
  );
  t.notOk(
    p.runsTemplate('2026-Q3').split('\n')[0].includes('journalEntry'),
    'VND template unchanged'
  );
  t.ok(
    p.runsTemplate('2026-Q3', true).split('\n')[0].includes('journalEntry'),
    'foreign template names its voucher'
  );
  t.end();
});

for (const lang of LANGS) {
  test(`ui v128: USD PIT sheet and document sources in ${lang}`, async (t) => {
    const s = asOwner(lang);
    s.companyView!.currency = 'USD';
    s.company!.currency = 'USD';
    const sample = await import('../gallery/sample/pitReturn');
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'PitReturn.vue'), {
      route: '/pit-return?period=2026-Q3&region=I',
      mocks: pitMocks(calls, async () => ({
        pitReturn: sample.PIT_RETURN_USD_RATE_CHANGED,
      })),
    });
    try {
      await settle(6);
      await choose(page.root, 'pit-return-region', 'I');
      await paidOnLastDay(page);
      fill(
        page.one('pit-return-runs'),
        'month\tcode\tgrossPay\tdependants\tjournalEntry\n2026-07\tNV001\t40000000\t0\tJV-PAY-USD-A'
      );
      await page.click('pit-return-show');
      await settle(6);
      t.equal(
        calls[0]?.[2].runs[0].journalEntry,
        'JV-PAY-USD-A',
        'voucher included in the explicit read'
      );
      const said = flat(page.root);
      t.ok(said.includes('USD'), 'books currency shown');
      t.ok(
        said.includes('JV-PAY-USD-A') && said.includes('JV-PAY-USD-B'),
        'both document sources named'
      );
      t.notOk(/\{\w+\}/.test(said), 'localized parameters filled');
      t.ok(page.one('pit-return-sheet'), 'complete preview shown');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

for (const owner of [true, false]) {
  test(`ui v128: missing payroll rates, owner=${owner}`, async (t) => {
    asOwner('en');
    if (!owner) ses().signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'viewer');
    const page = await mountPage(path.join(pages, 'PitReturn.vue'), {
      route: '/pit-return?period=2026-Q3&region=I',
      mocks: pitMocks([], async () => {
        throw new ApiError(422, 'VALIDATION_ERROR', 'internal tool message', {
          reason: 'VND_RATE_MISSING',
          count: 2,
          documents: ['JV-A', 'JV-B'].map((referenceName) => ({
            referenceType: 'JournalEntry',
            referenceName,
          })),
        });
      }),
    });
    try {
      await settle(6);
      await paidOnLastDay(page);
      fill(page.one('pit-return-runs'), PASTED);
      await page.click('pit-return-show');
      await settle(6);
      t.ok(page.one('pit-return-missing-rates'), 'one complete refusal');
      t.equal(
        !!page.one('vat-return-rate-action'),
        owner,
        'only owner gets the agent action'
      );
      t.ok(
        flat(page.root).includes('JV-A') && flat(page.root).includes('JV-B'),
        'both vouchers named'
      );
      t.notOk(page.one('pit-return-sheet'), 'no partial tax form');
      t.notOk(
        flat(page.root).includes('internal tool message'),
        'internal wording absent'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui v128: entry-required diagnostics map the refused run back to each pasted line', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const sheet =
    'month\tcode\tgrossPay\tdependants\tjournalEntry\n2026-07\tNV001\t40000000\t0\tJV-A\n2026-07\tNN002\t30000000\t0\t';
  t.deepEqual(
    p.parseRuns(sheet, '2026-Q3', 'I', [0], LAST_DAY).problems,
    [
      {
        line: 3,
        key: 'pitReturn.problem.entryRequired',
        params: { code: 'NN002', month: '2026-07' },
      },
    ],
    'only the refused blank-entry run is named by line, code and month'
  );
  t.deepEqual(
    p.parseRuns(sheet, '2026-Q3', 'I', [], LAST_DAY).problems,
    [],
    'the browser never guesses whether a run owes PIT'
  );
  asOwner('en');
  const page = await mountPage(path.join(pages, 'PitReturn.vue'), {
    route: '/pit-return?period=2026-Q3&region=I',
    mocks: pitMocks([], async () => {
      throw new ApiError(422, 'VALIDATION_ERROR', 'internal', {
        reason: 'PIT_PAYROLL_ENTRY_REQUIRED',
        runs: [{ index: 0, period: '2026-07' }],
      });
    }),
  });
  try {
    await settle(6);
    await paidOnLastDay(page);
    fill(page.one('pit-return-runs'), sheet);
    await page.click('pit-return-show');
    await settle(6);
    const said = flat(page.one('pit-return-problems'));
    t.ok(
      said.includes('NN002') && said.includes('2026-07') && said.includes('3'),
      'specific field problem shown'
    );
    t.notOk(page.one('pit-return-refused'), 'no duplicate general refusal');
    t.notOk(page.one('pit-return-sheet'), 'no partial form');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r143: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
