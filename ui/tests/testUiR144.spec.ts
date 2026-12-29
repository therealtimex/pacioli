/**
 * ui r144 (lead, team/lead/handoffs/ui-r144-03tndn-followups.md), on
 * synthetic data only, with the API mocked:
 * 1. r143's follow-ups (team/ui-dev/follow-ups.md): F01's source link in the
 *    line's cell (Product/UX: "See its source" cut at 1280); the CIT
 *    quarters' Polish column at 390, percentages rounded in the reader's
 *    marks, the Q1 caveat once and only when Q1 set something aside, the
 *    deadline sentence; Polish [29]/[15]; "Employee" no code heading; the
 *    page waits for the company's fiscal year (a non-calendar year read
 *    twice); Vietnam's Settings type card with nothing to change to
 *    (r142 S4-3); a refusal in the confirmation alone (verifier-2 r99 S4-4);
 *    the Vietnamese region help and "(Human)".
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
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses() (ui r151, verifier-2 r108 S4-1). */
let before: GlobalsBefore | null = null;
let saved: Record<string, unknown> | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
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
    before.lang = shared.session.lang;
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

/* ------------------------------------------------------------------ */
/* 1. r143's follow-ups                                                */
/* ------------------------------------------------------------------ */

/** Issue 446: these salaries were paid on their month's last day. */
const LAST_DAY = { day: 31, of: 'same' as const };

test('ui r144 1a: F01: the source link in the line’s cell, under its name; no column of its own', async (t) => {
  asOwner('en');
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: `/forms?form=VN-F01-DNN&from=${YEAR}-01-01&to=${YEAR}-12-31`,
    mocks: apiMocks({
      view: async (_tk: string, name: string) =>
        name === 'statutory-forms' ? formsList() : { statutoryForm: f01(true) },
    }),
  });
  try {
    await settle(8);
    const heads = allNodes(page.root).filter(
      (n) => n.props.role === 'columnheader'
    );
    t.equal(heads.length, 3 + 6, 'line, code, note and the six amounts only');
    const row = page
      .byTest('form-line')
      .find((n) => n.props['data-code'] === '111')!;
    const lineCell = allNodes(row).find(
      (n) =>
        n.tag === 'td' && String(n.props.class ?? '').includes('cell-account')
    )!;
    t.ok(
      allNodes(lineCell).some((n) => n.props['data-test'] === 'trace-toggle'),
      'the source link sits in the line’s cell'
    );
    const toggle = allNodes(lineCell).find(
      (n) => n.props['data-test'] === 'trace-toggle'
    )!;
    t.equal(
      toggle.props['data-variant'],
      'link',
      'as a link, so the amounts get the width'
    );
    await (toggle.props.onClick as () => Promise<void>)();
    await settle(4);
    const trace = page.one('trace');
    const cell = allNodes(trace!).find((n) => n.tag === 'td');
    t.equal(cell?.props.colspan, 3 + 6, 'the source row spans the table');
  } finally {
    page.unmount();
  }
  t.end();
});

const CIT_ROUNDING = async () => {
  const sample = await import('../gallery/sample/pitReturn');
  const c = JSON.parse(JSON.stringify(sample.CIT_2026_SHORT));
  c.yearTotals.annualEstimate = '120000000.00';
  c.yearTotals.setAside = '83000000.00';
  c.yearTotals.setAsidePercentOfEstimate = 69.16;
  c.yearTotals.provisionalPaid = '83000000.00';
  c.yearTotals.provisionalPaidPercent = 69.16;
  return c;
};

for (const lang of LANGS) {
  test(`ui r144 1b: CIT quarters in ${lang}: percentages rounded, in the reader’s marks`, async (t) => {
    asOwner(lang);
    const cit = await CIT_ROUNDING();
    const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
      route: '/cit-quarters?year=2026&annualEstimate=120000000',
      mocks: apiMocks({ view: async () => ({ citQuarters: cit }) }),
    });
    try {
      await settle(8);
      const s = flat(page.one('cit-quarters-sheet'));
      const want = lang === 'en' ? '69.17%' : '69,17%';
      t.ok(s.includes(want), `83 of 120 is ${want}`);
      t.notOk(s.includes('69.16') || s.includes('69,16'), 'not cut');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r144 1c: the CIT Q1 caveat: once, and only when Q1 set something aside', async (t) => {
  asOwner('en');
  const m = words('en');
  const sample = await import('../gallery/sample/pitReturn');
  const noQ1 = JSON.parse(JSON.stringify(sample.CIT_2026_SHORT));
  noQ1.quarters[0].setAside = '0.00';
  for (const [cit, name, shown] of [
    [sample.CIT_2026_SHORT, 'Q1 set aside 90,000,000', true],
    [noQ1, 'Q1 set nothing aside', false],
  ] as const) {
    const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
      route: '/cit-quarters?year=2026&annualEstimate=300000000',
      mocks: apiMocks({ view: async () => ({ citQuarters: cit }) }),
    });
    try {
      await settle(8);
      t.equal(
        !!page.one('cit-quarters-caveat'),
        shown,
        `${name}: the caveat ${shown ? 'shown' : 'not shown'}`
      );
      t.notOk(
        page.where('data-code', 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR').length,
        `${name}: not again under To look at`
      );
      const all = flat(page.root);
      const said =
        all.split(m['citQuarters.priorYearCaveat'].slice(0, 40)).length - 1;
      t.ok(said <= 1, `${name}: said at most once (${said})`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r144 1d: words: the CIT deadline for the owner, the Polish column at 390, Polish [29]/[15], the Vietnamese region help and "(Human)"', (t) => {
  const en = words('en');
  const vi = words('vi');
  const pl = words('pl');
  t.equal(
    en['citQuarters.deadline'],
    'Quarters that ended before July 2026 have no date here: Pacioli hasn’t read the rule for them. Ask your accountant.',
    'en: the quarters without a date (issue 109 F)'
  );
  t.notOk(
    /văn bản gốc/.test(vi['citQuarters.deadline']),
    'vi: no "văn bản gốc"'
  );
  t.notOk(
    /tekstu źródłowego/.test(pl['citQuarters.deadline']),
    'pl: no "tekstu źródłowego"'
  );
  t.ok(
    pl['citQuarters.col.unpaid'].length <= 10,
    `pl: a short "not paid yet" (${pl['citQuarters.col.unpaid']})`
  );
  t.notOk(
    /pobor/.test(pl['pitReturn.line.29']),
    'pl [29]: not the military draft'
  );
  t.ok(
    pl['pitReturn.line.29'].includes('od których pobiera się podatek'),
    'pl [29]: people tax is withheld from'
  );
  t.notOk(/poborowi/.test(pl['pitReturn.secondaryWhy']), 'pl: the note too');
  t.ok(
    pl['pitReturn.line.15'].endsWith('wynagrodzenie'),
    'pl [15]: says what was paid'
  );
  t.equal(
    vi['pitReturn.regionHelp'],
    'Vùng của công ty quyết định mức trần bảo hiểm thất nghiệp, nên ảnh hưởng thu nhập chịu thuế.',
    'vi: the region decides the cap'
  );
  t.notOk(vi['settings.reasonHelp'].includes('(Human)'), 'vi: no "(Human)"');
  t.ok(
    vi['settings.reasonHelp'].includes(vi['approverKind.human']),
    'vi: the confirmation’s word'
  );
  t.end();
});

test('ui r144 1e: a PIT heading "Employee" is not the code: the code column is "Employee code"', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const r = p.parseRuns(
    [
      'Employee\tEmployee code\tmonth\tgrossPay\tdependants',
      'Sample\tNV001\t7\t15000000\t0',
    ].join('\n'),
    '2026-Q3',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    [r.problems, r.runs[0]?.employees[0]?.code],
    [[], 'NV001'],
    'the code from "Employee code", the names left on the page'
  );
  const names = p.parseRuns(
    ['Employee\tmonth\tgrossPay\tdependants', 'Sample\t7\t15000000\t0'].join(
      '\n'
    ),
    '2026-Q3',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    names.problems.map((x) => [x.key, x.params?.columns]),
    [['pitReturn.problem.columns', 'code']],
    'a sheet with only "Employee": the code is missing, never the names'
  );
  t.end();
});

test('ui r144 1f: a page waits for the company’s fiscal year: the company is loading until its view is read', async (t) => {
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
  await settle(4);
  t.equal(s.session.zoneLoading, false, 'the zone is known');
  t.equal(
    (s.session as Any).companyLoading,
    true,
    'the company is still loading: its fiscal year isn’t known'
  );
  answerView({
    ...COMPANY_VIEW('Vietnam'),
    fiscalYearStart: `${YEAR}-04-01`,
    fiscalYearEnd: `${Number(YEAR) + 1}-03-31`,
  });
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
    'the shell holds the page meanwhile, so the default period is the fiscal year from the start'
  );
  t.end();
});

test('ui r144 1g: Settings in Vietnam with one type to have: the type and the types to come, no form (r142 S4-3)', async (t) => {
  const m = words('en');
  asOwner('en');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks([], { type: 'tt133', types: VN_TYPES }),
  });
  try {
    await settle(6);
    t.ok(page.one('org-type-state'), 'the type now');
    t.notOk(page.one('org-type-new'), 'no list with nothing to choose');
    t.notOk(page.one('org-type-reason'), 'no reason');
    t.notOk(
      page.where('id', 'org-type-change')[0],
      'no Change (task set1: the row offers none)'
    );
    const later = flat(page.one('org-type-later'));
    t.ok(
      ['110', '112', '113', '116'].every((n) => later.includes(n)) &&
        later.startsWith(m['setup.orgTypesLater'].split('{')[0]),
      `the types to come, with their issues (${later.slice(0, 80)})`
    );
  } finally {
    page.unmount();
  }
  const us = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks([]),
  });
  try {
    await settle(6);
    await openRow(us, 'org-type');
    t.ok(
      us.one('org-type-new') && rowOpen(us, 'org-type'),
      'the United States: a type to change to, the form (the row, open)'
    );
  } finally {
    us.unmount();
  }
  t.end();
});

test('ui r144 1h: Settings: a refusal shows alone in the confirmation, with Go back; a failure to reach the server keeps Send (verifier-2 r99 S4-4)', async (t) => {
  asOwner('en', 'United States');
  const refusal = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    "The organization type can't change from c-corp to nonprofit: …",
    {
      field: 'organizationType',
      reason: 'POSTED_ENTRIES',
      chart: { from: STANDARD, to: NONPROFIT },
    }
  );
  for (const [err, sendStays, name] of [
    [refusal, false, 'refused'],
    [new ApiError(503, 'core_not_ready', 'starting'), true, 'no answer (503)'],
  ] as const) {
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: settingsMocks(sent, { refuse: err }),
    });
    try {
      await settle(6);
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', 'nonprofit');
      fillRowReason(page, 'org-type', 'We are a nonprofit, synthetic');
      await saveRow(page, 'org-type');
      await page.click('settings-send');
      await settle(4);
      t.ok(page.one('settings-error'), `${name}: said`);
      t.equal(
        !!page.one('settings-send'),
        sendStays,
        `${name}: Send ${
          sendStays
            ? 'stays (try again)'
            : 'goes: sending again would be refused again'
        }`
      );
      t.ok(page.one('settings-cancel'), `${name}: Go back`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The 03/TNDN page (get_cit_return, agent r184)                    */
/* ------------------------------------------------------------------ */

const CHART = {
  chart: {
    count: 5,
    accounts: [
      { name: 'Chi phí', accountNumber: '6', level: 0, isGroup: true },
      {
        name: 'Chi phí quản lý',
        accountNumber: '642',
        level: 1,
        isGroup: true,
      },
      { name: 'Chi phí bằng tiền khác', accountNumber: '6428', level: 2 },
      { name: 'Chi phí khác', accountNumber: '811', level: 1, isGroup: true },
      { name: 'Tiền phạt', accountNumber: '811-01', level: 2 },
      { name: 'No number', accountNumber: null, level: 1 },
    ],
  },
  history: null,
};
/** The page's mocks: the chart, then the return (or a refusal). */
function returnMocks(calls: Any[], answer: (q: Any) => Any = () => null) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any) => {
      calls.push([name, q]);
      if (name === 'accounts') return CHART;
      if (name === 'cit-return-choices')
        return {
          citReturnChoices: null,
          cooperativeRevenueMethodAttested: false,
        };
      const out = answer(q);
      if (out instanceof Error) throw out;
      const s = await import('../gallery/sample/citReturn');
      return { citReturn: out ?? s.CIT_RETURN_PAYABLE };
    },
  });
}
const returnReads = (calls: Any[]) =>
  calls.filter((c) => c[0] === 'cit-return');

test('ui r144 2a: the 03/TNDN question: the year from 2026, a rate as the view takes it, the accounts comma-separated, an amount in whole đồng', async (t) => {
  const c = await import('../src/lib/citReturn');
  const q = (i: Partial<import('../src/lib/citReturn').CitReturnInputs>) =>
    c.citReturnQuery({
      year: '2026',
      rate: '',
      nonDeductibleAccounts: [],
      priorYearInQ1: '',
      interestAccounts: [],
      interestIncomeAccounts: [],
      ...i,
    });
  t.deepEqual(q({}), { query: { year: '2026' } }, 'the year alone');
  t.deepEqual(
    q({ year: '2025' }),
    { problems: { year: 'citQuarters.problem.year' } },
    '2025: not asked'
  );
  for (const [typed, sent] of [
    ['15', '15'],
    ['17.5', '17.5'],
    ['17,5', '17.5'],
    ['15 %', '15'],
    ['20.00', '20'],
    ['50', '50'],
  ])
    t.deepEqual(
      q({ rate: typed }),
      { query: { year: '2026', rate: sent } },
      `rate "${typed}" → ${sent}`
    );
  for (const typed of ['0', '51', '-5', '15.123', 'abc', '100', '1e1'])
    t.deepEqual(
      q({ rate: typed }),
      { problems: { rate: 'citReturn.problem.rate' } },
      `rate "${typed}": refused at its field`
    );
  t.deepEqual(
    q({ nonDeductibleAccounts: ['811-01', ' 6428 ', '811-01', ''] }),
    { query: { year: '2026', nonDeductibleAccounts: '811-01,6428' } },
    'the accounts once each, comma-separated'
  );
  for (const [typed, sent] of [
    ['25.000.000', '25000000'],
    ['25,000,000.00', '25000000'],
    ['25000000', '25000000'],
  ])
    t.deepEqual(
      q({ priorYearInQ1: typed }),
      { query: { year: '2026', priorYearInQ1: sent } },
      `"${typed}": whole đồng`
    );
  for (const typed of ['25.000.000,50', '2,5', '-1', 'x'])
    t.deepEqual(
      q({ priorYearInQ1: typed }),
      { problems: { priorYearInQ1: 'citQuarters.problem.amount' } },
      `"${typed}": not whole đồng`
    );
  t.deepEqual(
    c.citReturnInputsOf({
      year: '2026',
      rate: '15',
      nonDeductibleAccounts: '811-01,6428',
    }),
    {
      year: '2026',
      rate: '15',
      nonDeductibleAccounts: ['811-01', '6428'],
      priorYearInQ1: '',
      interestAccounts: [],
      interestIncomeAccounts: [],
    },
    'the address back into the form'
  );
  const brv = (details: Any) =>
    new ApiError(422, 'BUSINESS_RULE_VIOLATION', '…', details);
  t.deepEqual(
    [
      c.citReturnRefusalKey(
        brv({ field: 'year', reason: 'CIT_RETURN_FORM_NOT_VERIFIED' })
      ),
      c.citReturnRefusalKey(
        brv({ field: 'year', reason: 'CIT_RETURN_CALENDAR_YEAR_ONLY' })
      ),
      c.citReturnRefusalKey(brv({ field: 'region' })),
      c.citReturnRefusalKey(
        new ApiError(400, 'VALIDATION_ERROR', 'rate: …', { field: 'rate' })
      ),
    ],
    [
      'citReturn.refused.formNotVerified',
      'citReturn.refused.calendarYearOnly',
      'citQuarters.refused.notVietnam',
      null,
    ],
    'the refusals of the question'
  );
  const sent = { year: '2026', nonDeductibleAccounts: '811-01,9999' };
  t.deepEqual(
    [
      c.citReturnFieldProblem(
        new ApiError(404, 'NOT_FOUND', '…', {
          field: 'nonDeductibleAccounts[1]',
        }),
        sent
      ),
      c.citReturnFieldProblem(
        new ApiError(400, 'VALIDATION_ERROR', '…', {
          field: 'nonDeductibleAccounts[0]',
        }),
        sent
      ),
      c.citReturnFieldProblem(
        new ApiError(400, 'VALIDATION_ERROR', '…', { field: 'rate' }),
        sent
      ),
    ],
    [
      {
        field: 'nonDeductibleAccounts',
        key: 'citReturn.problem.accountMissing',
        code: '9999',
      },
      {
        field: 'nonDeductibleAccounts',
        key: 'citReturn.problem.accountNotExpense',
        code: '811-01',
      },
      { field: 'rate', key: 'citReturn.problem.rate' },
    ],
    'a refused account by its code; the rate'
  );
  const s = await import('../gallery/sample/citReturn');
  const groups = c.notFilledGroups(s.CIT_RETURN_PAYABLE.notFilled);
  t.equal(
    groups.flatMap((g) => g.ids).length,
    23,
    'every line the books don’t fill, once'
  );
  t.ok(
    groups.every((g) => g.group),
    'each in a group with words'
  );
  t.equal(groups.length, 8, 'eight reasons, not 23 lines');
  t.deepEqual(
    s.CIT_RETURN_PAYABLE.appendices.map((a) => c.appendixCode(a.form)),
    ['03-2', '03-3', '03-4', '03-5', '03-6', '03-8', '03-9'],
    'the appendices by code'
  );
  const csv = c.citReturnCsv(s.CIT_RETURN_PAYABLE);
  t.ok(
    csv.includes('\r\nI1,') && csv.includes('result,payable,46000000.00'),
    'CSV: each indicator, the result'
  );
  t.equal(
    c.citReturnFileName(s.CIT_RETURN_PAYABLE),
    'CIT-return-03-TNDN-2026.csv'
  );
  t.end();
});

for (const lang of LANGS) {
  test(`ui r144 2b: the 03/TNDN page in ${lang}: one read of the address’s question; what is left to pay, the indicators, [B4], [G2], not filled, appendices, to look at`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026&nonDeductibleAccounts=811-01',
      mocks: returnMocks(calls),
    });
    try {
      await settle(8);
      t.deepEqual(
        returnReads(calls),
        [['cit-return', { year: '2026', nonDeductibleAccounts: '811-01' }]],
        'one read, of the question in the address'
      );
      t.equal(
        flat(page.one('cit-return-preview')),
        m['vatReturn.preview'],
        'the preview on top'
      );
      const result = flat(page.one('cit-return-result'));
      t.ok(
        result.startsWith(m['citReturn.result.payable'].split('{')[0]) &&
          result.includes('46'),
        `left to pay (${result})`
      );
      const rows = allNodes(page.root).filter((n) => n.props['data-indicator']);
      t.equal(rows.length, 24, 'the 24 indicators the books fill');
      const row = (id: string) =>
        rows.find((r) => r.props['data-indicator'] === id)!;
      t.ok(
        flat(row('A1')).includes('Tổng lợi nhuận kế toán trước thuế'),
        'the form’s Vietnamese label'
      );
      t.equal(
        flat(row('A1')).includes(words('en')['citReturn.line.A1']),
        lang === 'en',
        'the reader’s words beside it outside Vietnamese'
      );
      t.ok(
        // ui r148: the form is named (B02-DNN on this Circular 133 company).
        flat(row('A1')).includes(
          m['citReturn.from.A1']
            .replace('{form}', 'B02-DNN')
            .replace('{line}', '50')
        ),
        '[A1]: from B02-DNN line 50'
      );
      t.equal(
        flat(row('A1')).split('Tổng lợi nhuận kế toán trước thuế').length - 1,
        1,
        'the Vietnamese label once (not again as the reader’s words in Vietnamese)'
      );
      const c7a = flat(
        allNodes(row('C7a')).find((n) => n.props['data-test'] === 'value')!
      );
      t.equal(c7a, '20%', '[C7a]: a percent');
      t.notOk(
        allNodes(row('C7a')).some((n) => n.props['data-test'] === 'secondary'),
        '[C7a]: no "secondary source": Decree 320/2025 Art. 11 was read'
      );
      const i1 = flat(
        allNodes(row('I1')).find((n) => n.props['data-test'] === 'value')!
      );
      t.ok(/^46[.,\s  ]000[.,\s  ]000$/.test(i1), `[I1] in whole đồng (${i1})`);
      t.ok(
        flat(page.one('cit-return-b4')).includes('811-01'),
        '[B4]: the account named'
      );
      const g2 = flat(page.one('cit-return-g2'));
      t.ok(
        g2.includes('JV-2026-0041') && g2.includes('JV-2026-0163'),
        '[G2]: the payments counted'
      );
      t.ok(
        flat(page.one('cit-return-g2-window')).length > 0,
        '[G2]: the window to 31 March'
      );
      const nf = allNodes(page.one('cit-return-not-filled')!).filter(
        (n) => n.props['data-ids']
      );
      t.equal(nf.length, 8, 'not filled: grouped by why');
      t.ok(
        flat(page.one('cit-return-not-filled')).includes(
          m['citReturn.why.realEstate'].slice(0, 20)
        ),
        'in the reader’s words'
      );
      const ap = flat(page.one('cit-return-appendices'));
      t.ok(
        ap.includes(m['citReturn.appendix.03-2']) &&
          ap.includes(m['citReturn.appendix.03-9']),
        'the appendices, none filled'
      );
      t.ok(
        flat(page.one('cit-return-issues')).includes(
          m['citReturn.issue.rate.atGeneral']
        ),
        'the rate check, to look at'
      );
      t.ok(page.one('cit-return-print'), 'Print');
      t.ok(page.one('csv'), 'CSV');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r144 2c: the 03/TNDN page: the expense accounts ticked, a stated rate, Show: the question in the address, one more read', async (t) => {
  // issue 130 (task set2): the owner's Show now saves (ui/tests/
  // testUiSet2.spec.ts); a named approver's still puts the question in the
  // address, as here.
  asOwner('en').credential = 'APC-0002';
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: returnMocks(calls),
  });
  try {
    await settle(8);
    const boxes = page.byTest('cit-return-account');
    t.deepEqual(
      boxes.map((b) => b.props['data-code']),
      ['6', '642', '6428', '811', '811-01'],
      'the expense accounts with a number'
    );
    const tick = (code: string) => {
      const box = allNodes(
        boxes.find((b) => b.props['data-code'] === code)!
      ).find((n) => n.tag === 'input')!;
      for (const h of [box.props.onChange].flat())
        if (typeof h === 'function')
          (h as (e: unknown) => void)({ target: { checked: true } });
    };
    tick('811-01');
    tick('6428');
    fill(page.one('cit-return-rate'), '17');
    await settle(2);
    await page.click('cit-return-show');
    await settle(8);
    t.deepEqual(
      returnReads(calls).map((c) => c[1]),
      [
        { year: '2026' },
        { year: '2026', rate: '17', nonDeductibleAccounts: '811-01,6428' },
      ],
      'one read on open, one for the new question'
    );
    t.deepEqual(
      page.router.currentRoute.value.query,
      { year: '2026', rate: '17', nonDeductibleAccounts: '811-01,6428' },
      'the question in the address'
    );
    fill(page.one('cit-return-rate'), '60');
    await page.click('cit-return-show');
    await settle(4);
    t.equal(
      page.one('cit-return-rate')?.props['aria-invalid'],
      true,
      '60%: said at the field'
    );
    t.equal(returnReads(calls).length, 2, 'and not read');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r144 2d: the 03/TNDN page: a year before 2026, or a fiscal year not from 1 January, said in words without a read; the view’s refusals in words', async (t) => {
  const m = words('en');
  for (const [route, fy, key, year] of [
    [
      '/cit-return?year=2025',
      '01-01',
      'citReturn.refused.formNotVerified',
      '2025',
    ],
    [
      '/cit-return?year=2026',
      '04-01',
      'citReturn.refused.calendarYearOnly',
      '',
    ],
  ] as const) {
    const s = asOwner('en');
    s.companyView = {
      ...COMPANY_VIEW('Vietnam'),
      fiscalYearStart: `${YEAR}-${fy}`,
    } as Any;
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route,
      mocks: returnMocks(calls),
    });
    try {
      await settle(8);
      t.equal(
        flat(page.one('cit-return-refused')),
        fillIn(m, key, { year }),
        `${route}, year from ${fy}: in words`
      );
      t.equal(returnReads(calls).length, 0, 'nothing read');
      t.notOk(page.one('cit-return-sheet'), 'no return');
    } finally {
      page.unmount();
    }
  }
  asOwner('en');
  for (const [err, test_, want] of [
    [
      new ApiError(
        422,
        'BUSINESS_RULE_VIOLATION',
        'The company’s fiscal year …',
        { field: 'year', reason: 'CIT_RETURN_CALENDAR_YEAR_ONLY' }
      ),
      'cit-return-refused',
      m['citReturn.refused.calendarYearOnly'],
    ],
    [
      new ApiError(
        404,
        'NOT_FOUND',
        'nonDeductibleAccounts[0]: no account 811-01',
        { field: 'nonDeductibleAccounts[0]' }
      ),
      'cit-return-accounts-problem',
      fillIn(m, 'citReturn.problem.accountMissing', { code: '811-01' }),
    ],
  ] as const) {
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026&nonDeductibleAccounts=811-01',
      mocks: returnMocks(calls, () => err),
    });
    try {
      await settle(8);
      t.equal(flat(page.one(test_)), want, `the view’s ${err.code}: in words`);
      t.notOk(page.one('cit-return-sheet'), 'no return');
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r144 2e: the 03/TNDN sheet: a loss said once, overpaid, a late payment’s entry; a stated rate and an account counted once; short of the 80%', async (t) => {
  const m = words('en');
  const s = await import('../gallery/sample/citReturn');
  asOwner('en');
  for (const [ret, check] of [
    [
      s.CIT_RETURN_LOSS,
      (page: Any) => {
        t.ok(
          flat(page.one('cit-return-result')).startsWith(
            m['citReturn.result.overpaid'].split('{')[0]
          ),
          'overpaid'
        );
        t.ok(
          flat(page.one('cit-return-loss')).includes('150,000,000'),
          'the loss, with 03-2'
        );
        t.notOk(
          page.where('data-code', 'CIT_LOSS_YEAR').length,
          'not again under To look at'
        );
        t.ok(
          flat(page.one('cit-return-b4-none')) === m['citReturn.b4.none'],
          '[B4]: no account named, said'
        );
        t.equal(
          flat(page.one('cit-return-entry')),
          'JV-2027-0019',
          'the late payment’s entry'
        );
      },
    ],
    [
      s.CIT_RETURN_STATED,
      (page: Any) => {
        const row = allNodes(page.root).find(
          (n) => n.props['data-indicator'] === 'C8a'
        )!;
        t.ok(
          flat(row).includes('15%') &&
            allNodes(row).some((n) => n.props['data-test'] === 'stated'),
          '[C8a]: 15%, the rate you gave'
        );
        t.ok(
          flat(page.one('cit-return-b4-already')).includes('811-01'),
          '[B4]: an account counted once'
        );
        t.ok(
          flat(page.one('cit-return-provisional')).includes('11,040,000'),
          'short of the 80%, by how much'
        );
        t.notOk(
          flat(page.one('cit-return-provisional')).includes(
            m['citReturn.provisional.short'].split('{')[0]
          ),
          'said once: the shortfall, not also “don’t reach”'
        );
        t.notOk(page.one('cit-return-issues'), 'nothing else to look at');
      },
    ],
  ] as const) {
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026',
      mocks: returnMocks([], () => ret),
    });
    try {
      await settle(8);
      check(page);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r144 2f: Reports → Vietnam: the CIT return, for a Vietnamese company; title, width, a viewer’s, the read log; routed; a gallery entry', async (t) => {
  const nav = fs.readFileSync(path.join(src, 'lib/nav.ts'), 'utf8');
  t.ok(
    /to: '\/cit-return',\s*key: 'nav.citReturn',\s*vietnam: true/.test(nav),
    'a report link, Vietnam only'
  );
  const n = await import('../src/lib/nav');
  t.deepEqual(
    [n.ROUTE_TITLES['cit-return'], n.PAGE_WIDTHS['cit-return']],
    // Task ga4 (lead's OK Q3): 48 rem, the width it had with a return.
    ['citReturn.title', '48']
  );
  const c = await import('../src/lib/credentials');
  t.ok(
    c.VIEWER_PAGES.has('cit-return'),
    'a viewer opens it (VIEWER_VIEWS has it)'
  );
  const m = words('en');
  const tr = (k: string, p: Record<string, string | number> = {}) =>
    (m[k] ?? k).replace(/\{(\w+)\}/g, (x, k2: string) =>
      k2 in p ? String(p[k2]) : x
    );
  t.equal(
    c.readText(tr, {
      route: 'cit-return',
      path: '/api/view/cit-return',
      query: { year: '2026' },
    } as Any),
    `${m['nav.citReturn']}, 2026`,
    'the read: by its year'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(/name: 'cit-return', component: CitReturn/.test(router), 'routed');
  t.ok(
    fs.existsSync(path.resolve(src, '../gallery/entries/CitReturnSheet.ts')),
    'a gallery entry'
  );
  // Task fx111: a plural word counts by its base (the forms each language
  // needs are testApprovalUi's check: vi has only "other").
  const base = (k: string) => k.replace(/\.(zero|one|two|few|many|other)$/, '');
  for (const lang of LANGS) {
    const w = new Set(Object.keys(words(lang)).map(base));
    const missing = Object.keys(words('en')).filter(
      (k) => /^(citReturn\.|nav\.citReturn)/.test(k) && !w.has(base(k))
    );
    t.deepEqual(missing, [], `${lang}: every 03/TNDN word`);
  }
  t.end();
});

test('ui r144 2g: the 03/TNDN page: a link to another question clears the last one’s refusal and puts its accounts in the form', async (t) => {
  asOwner('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026&nonDeductibleAccounts=9999',
    mocks: returnMocks(calls, (q) =>
      q.nonDeductibleAccounts === '9999'
        ? new ApiError(
            404,
            'NOT_FOUND',
            'nonDeductibleAccounts[0]: no account 9999',
            { field: 'nonDeductibleAccounts[0]' }
          )
        : null
    ),
  });
  try {
    await settle(8);
    t.ok(page.one('cit-return-accounts-problem'), '9999: refused at the field');
    await page.push(
      '/cit-return?year=2026&nonDeductibleAccounts=811-01&rate=17'
    );
    await settle(8);
    t.notOk(
      page.one('cit-return-accounts-problem'),
      'the new question: the old refusal gone'
    );
    t.ok(page.one('cit-return-sheet'), 'its return shown');
    const ticked = page
      .byTest('cit-return-account')
      .filter((b) => allNodes(b).find((n) => n.tag === 'input')?.props.checked)
      .map((b) => b.props['data-code']);
    t.deepEqual(ticked, ['811-01'], 'its accounts ticked');
    t.equal(
      page.one('cit-return-rate')?.props.value,
      '17',
      'its rate in the field'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/**
 * 3. Product/UX on r144 (team/ui-dev/PRODUCTUX-r144.md): S2, [B4] offered
 * 821, the CIT expense, which [A1] (profit before tax) never deducted, so
 * ticking it added tax that isn't owed; S3-1, an earlier year's tax above
 * Q1's set-aside was a raw error and the return went; S3-2, CIT by quarter
 * still said 03/TNDN isn't made here.
 */
const CHART_821 = {
  ...CHART,
  chart: {
    accounts: [
      ...CHART.chart.accounts,
      {
        name: 'Chi phí thuế thu nhập doanh nghiệp',
        accountNumber: '821',
        level: 1,
        isGroup: true,
      },
      { name: 'Chi phí thuế TNDN hiện hành', accountNumber: '8211', level: 2 },
      { name: 'Chi phí thuế TNDN hoãn lại', accountNumber: '8212', level: 2 },
    ],
  },
};

test('ui r144 3a: [B4] leaves out 821, the CIT expense, and its sub-accounts (Product/UX S2)', async (t) => {
  asOwner('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        calls.push([name, q]);
        if (name === 'accounts') return CHART_821;
        if (name === 'cit-return-choices')
          return {
            citReturnChoices: null,
            cooperativeRevenueMethodAttested: false,
          };
        const s = await import('../gallery/sample/citReturn');
        return { citReturn: s.CIT_RETURN_PAYABLE };
      },
    }),
  });
  try {
    await settle(8);
    const codes = page
      .byTest('cit-return-account')
      .map((b) => b.props['data-code']);
    t.deepEqual(
      codes,
      ['6', '642', '6428', '811', '811-01'],
      'the expense accounts, without 821 and the accounts under it'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r144 3b: an earlier year’s tax above Q1’s set-aside: said at the field in words, the last return kept (Product/UX S3-1)', async (t) => {
  const c = await import('../src/lib/citReturn');
  const over = new ApiError(
    422,
    'VALIDATION_ERROR',
    'priorYearInQ1: 40000000.00 is more than Q1’s set-aside, 30000000.00',
    { field: 'priorYearInQ1' }
  );
  t.deepEqual(
    c.citReturnFieldProblem(over, { year: '2026', priorYearInQ1: '40000000' }),
    { field: 'priorYearInQ1', key: 'citQuarters.problem.priorAboveQ1' },
    'the lib: priorYearInQ1, in the CIT quarters’ words'
  );
  asOwner('en');
  const m = words('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: returnMocks(calls, (q) => (q.priorYearInQ1 ? over : null)),
  });
  try {
    await settle(8);
    t.ok(page.one('cit-return-sheet'), 'the return for 2026');
    fill(page.one('cit-return-priorYearInQ1'), '40000000');
    await settle(2);
    await page.click('cit-return-show');
    await settle(8);
    t.equal(returnReads(calls).length, 2, 'read once more');
    t.equal(
      page.one('cit-return-priorYearInQ1')?.props['aria-invalid'],
      true,
      'the field marked'
    );
    const all = flat(page.root);
    t.ok(
      all.includes(m['citQuarters.problem.priorAboveQ1']),
      'said in words at the field'
    );
    t.notOk(all.includes('VALIDATION_ERROR'), 'no raw error');
    t.ok(page.one('cit-return-sheet'), 'the last return kept');
    fill(page.one('cit-return-priorYearInQ1'), '');
    await settle(2);
    await page.click('cit-return-show');
    await settle(8);
    t.notOk(
      page.one('cit-return-priorYearInQ1')?.props['aria-invalid'],
      'emptied: the field clear'
    );
    t.ok(page.one('cit-return-sheet'), 'and the return shown');
  } finally {
    page.unmount();
  }
  // Opened on that address, there is no return to keep.
  const calls2: Any[] = [];
  const page2 = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026&priorYearInQ1=40000000',
    mocks: returnMocks(calls2, () => over),
  });
  try {
    await settle(8);
    t.equal(
      page2.one('cit-return-priorYearInQ1')?.props['aria-invalid'],
      true,
      'opened on it: the field marked'
    );
    t.notOk(page2.one('cit-return-sheet'), 'and no return');
  } finally {
    page2.unmount();
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r144 3c: CIT by quarter in ${lang}: 03/TNDN is in Reports → CIT return, linked for the year (Product/UX S3-2)`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const sample = await import('../gallery/sample/pitReturn');
    const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
      route: '/cit-quarters?year=2026&annualEstimate=300000000',
      mocks: apiMocks({
        view: async () => ({ citQuarters: sample.CIT_2026_SHORT }),
      }),
    });
    try {
      await settle(8);
      const link = page.one('cit-quarters-return-link');
      t.ok(link, 'a link to the return');
      const a = link && [link, ...allNodes(link)].find((n) => n.props.href);
      t.equal(
        a?.props.href,
        '/cit-return?year=2026',
        'to the CIT return for the same year'
      );
      t.equal(
        flat(link),
        `${m['nav.reports']} → ${m['nav.citReturn']}`,
        'named by where it is'
      );
      const said = flat(page.one('cit-quarters-finalisation'));
      t.ok(said.includes('03/TNDN'), 'names the form');
      for (const no of [
        'isn’t made here',
        'chưa được lập',
        'nie jest tu jeszcze',
      ])
        t.notOk(said.includes(no), `not "${no}"`);
      t.ok(
        m['citQuarters.finalisedHelp'].includes('[E]'),
        'the finalised field’s help points to the return’s [E]'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

for (const lang of LANGS) {
  test(`v128: USD CIT fields describe VND and both sheets show separate USD ledger in ${lang}`, async (t) => {
    const state = asOwner(lang);
    state.company = { ...COMPANY('Vietnam'), currency: 'USD' } as Any;
    const sample = await import('../gallery/sample/citVnd');
    const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
      route: '/cit-quarters?year=2026',
      mocks: apiMocks({
        view: async () => ({ citQuarters: sample.CIT_USD_QUARTERS }),
      }),
    });
    try {
      await settle(8);
      for (const key of ['priorYearInQ1', 'annualEstimate']) {
        const input = page.one(`cit-quarters-${key}`);
        t.ok(
          String(input?.props['aria-describedby']).includes(
            `cit-quarters-${key}-help`
          )
        );
        const help = allNodes(page.root).find(
          (n) => n.props.id === `cit-quarters-${key}-help`
        );
        t.ok(flat(help).includes('VND'), `${key} description names VND`);
      }
      const check = flat(page.one('cit-ledger-check'));
      t.ok(check.includes('USD'));
      t.notOk(check.includes('VND'), 'USD ledger section contains no VND');
      t.ok(check.includes(words(lang)['citVnd.ledger.fctWithheld']));
      t.ok(check.includes(words(lang)['citVnd.ledger.fctPaidInYear']));
      t.ok(page.one('cit-rate-sources'));
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('v128 annual CIT: VND field description, USD-only check, and complete missing-rate refusal for owner and viewer', async (t) => {
  const sample = await import('../gallery/sample/citVnd');
  for (const role of ['owner', 'viewer']) {
    const state = asOwner('en');
    state.company = { ...COMPANY('Vietnam'), currency: 'USD' } as Any;
    if (role === 'viewer') ses().signIn(TOKEN, 'Sample Viewer', 'viewer');
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026',
      mocks: returnMocks([], () => sample.CIT_USD_RETURN),
    });
    try {
      await settle(8);
      const help = allNodes(page.root).find(
        (n) => n.props.id === 'cit-return-priorYearInQ1-help'
      );
      t.ok(flat(help).includes('VND'));
      const check = flat(page.one('cit-ledger-check'));
      t.ok(check.includes('USD'));
      t.notOk(check.includes('VND'));
      t.ok(page.one('cit-exchange-omission'));
    } finally {
      page.unmount();
    }
    const missing = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026',
      mocks: returnMocks(
        [],
        () =>
          new ApiError(422, 'VALIDATION_ERROR', 'Sample missing rates', {
            reason: 'VND_RATE_MISSING',
            documents: [
              {
                referenceType: 'JournalEntry',
                referenceName: 'JV-SAMPLE-MISSING',
              },
            ],
          })
      ),
    });
    try {
      await settle(8);
      t.ok(missing.one('cit-missing-rates'));
      t.notOk(missing.one('cit-return-sheet'));
      t.equal(!!missing.one('vat-return-rate-action'), role === 'owner');
    } finally {
      missing.unmount();
    }
  }
  t.end();
});

for (const lang of LANGS) {
  test(`v128: Q1 field help names the actual EUR books currency in ${lang}`, async (t) => {
    const sample = await import('../gallery/sample/citVnd');
    for (const pageName of ['CitReturn', 'CitQuarters']) {
      const state = asOwner(lang);
      state.company = { ...COMPANY('Vietnam'), currency: 'EUR' } as Any;
      const annual = pageName === 'CitReturn';
      const page = await mountPage(path.join(pages, `${pageName}.vue`), {
        route: annual ? '/cit-return?year=2026' : '/cit-quarters?year=2026',
        mocks: annual
          ? returnMocks([], () => sample.CIT_USD_RETURN)
          : apiMocks({
              view: async () => ({ citQuarters: sample.CIT_USD_QUARTERS }),
            }),
      });
      try {
        await settle(8);
        const id = `${
          annual ? 'cit-return' : 'cit-quarters'
        }-priorYearInQ1-help`;
        const help = flat(allNodes(page.root).find((n) => n.props.id === id));
        t.ok(help.includes('EUR'), `${pageName}: actual books currency`);
        t.notOk(help.includes('USD'), `${pageName}: no fixed USD`);
        if (annual) {
          const warning = page.one('cit-exchange-omission');
          const item = allNodes(warning!).find(
            (n) => n.props.id === 'cit-exchange-item-0'
          );
          t.ok(
            flat(item).includes(words(lang)['citVnd.exchange.gain']),
            'gain side is named'
          );
          t.notOk(
            /[-−]50/.test(flat(item)),
            'gain amount has no loss-like minus'
          );
          t.ok(
            flat(warning).includes(
              lang === 'en'
                ? '1 line:'
                : lang === 'pl'
                ? '1 wiersz:'
                : '1 dòng:'
            ),
            'singular omission count'
          );
        }
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('cleanup: signed out; the globals this spec added taken back (ui r151, verifier-2 r108 S4-1)', (t) =>
  takeBack(t, before, shared));
