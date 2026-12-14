/**
 * #76 (task 76): the owner pages from Product/UX's owner-UI review of
 * v0.4.0, rendered with the API mocked, on synthetic data only.
 * - S2-4 Sign-in: "Paste your sign-in key", one line on where it is, the
 *   path and the command behind "Where is it?", the last name used on this
 *   device remembered (lib/signinName, never anything from the key), and a
 *   cashier's sign-in labelled on its own.
 * - S3-7 Cost centres: each centre's income and cost for the year to date,
 *   from the P&L by cost centre, linking to it.
 * - S3-8 Companies: "Its id" behind Advanced; one rule for showing a key
 *   again, and Replace/Unlink no longer say "shown once".
 * - S3-9 Month end: while not ready, "Review the N open items" is the
 *   primary action and closing secondary; the confirmation lists what
 *   stays open.
 * - S3-10 Settings: "Require a second approver" is a switch; the reason is
 *   asked in the confirmation (the audit keeps one).
 * - S4-2 Home: an empty year shows an empty state with the next step, not
 *   0–1 axes.
 * - S4-3 Status colours: Draft outline, Waiting amber, Posted green,
 *   Rejected or cancelled red, Not used neutral.
 * - Every new word in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf, type TestNode } from './sfc';
import { fillRowReason, openRow, saveRow } from './settingsRowDriver';

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const LANGS = ['en', 'vi', 'pl'] as Lang[];
const words = (lang: Lang) => LANGUAGES.find((l) => l.code === lang)!.messages;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
let addedWindow = false;
const stored = new Map<string, string>();

function ensureGlobals() {
  if (typeof navigator === 'undefined') {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
    addedNavigator = true;
  }
  const g = globalThis as unknown as { window?: Any };
  if (!g.window) {
    g.window = {};
    addedWindow = true;
  }
  const memory = {
    getItem: (k: string) => (stored.has(k) ? stored.get(k)! : null),
    setItem: (k: string, v: string) => void stored.set(k, String(v)),
    removeItem: (k: string) => void stored.delete(k),
  };
  if (!g.window.localStorage) g.window.localStorage = memory;
  if (!g.window.sessionStorage) g.window.sessionStorage = memory;
}

function session(lang: Lang) {
  ensureGlobals();
  if (!sharedSession) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    savedSession = { ...sharedSession.session };
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Sample owner',
    lang,
    token: 'synthetic-token',
    companyView: null,
    company: {
      id: 'main',
      name: 'Sample Trading Co',
      currency: 'USD',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    owner: true,
  });
  return sharedSession.session;
}

function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { checkBuild: async () => undefined },
    'lib/useApi': {
      api,
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

/** Type into a field as the browser would (its input event). */
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}

const within = (outer: TestNode | null, testId: string) =>
  !!outer && allNodes(outer).some((n) => n.props['data-test'] === testId);

/* ------------------------------------------------------------------ */
/* S2-4 Sign-in                                                         */
/* ------------------------------------------------------------------ */

const help = {
  mode: 'source',
  tokenFile: '/synthetic/data/approver.token',
  fromEnv: false,
  setup: null,
  platform: 'darwin',
};

for (const lang of LANGS) {
  test(`#76 S2-4: sign-in in ${lang}: paste your key, where it is behind a disclosure, the cashier on its own line`, async (t) => {
    const m = words(lang);
    session(lang);
    stored.clear();
    const page = await mountPage(path.join(pages, 'SignIn.vue'), {
      route: '/signin',
      mocks: apiMocks({ signInHelp: async () => help }),
    });
    const label = allNodes(page.root).find(
      (n) => n.props.for === 'signin-token'
    );
    t.equal(
      label ? textOf(label).trim() : '',
      m['signin.token'],
      'the field: the sign-in key'
    );
    t.ok(page.text('signin-where-line').length > 0, 'one line on where it is');
    const where = page.one('signin-where');
    t.equal(where?.tag, 'details', '"Where is it?" is a disclosure');
    t.ok(
      textOf(where!).includes(m['signin.where.title']),
      'its summary: Where is it?'
    );
    t.ok(within(where, 'token-file'), 'the path is inside it');
    t.ok(within(where, 'token-command'), 'the command is inside it');
    t.notOk(page.before('token-file', 'signin-where'), 'not outside before it');
    t.equal(
      page.text('signin-cashier-label'),
      m['signin.cashierLabel'],
      'a cashier is told apart'
    );
    page.unmount();
    t.end();
  });
}

test('#76 S2-4: the words', (t) => {
  const en = words('en');
  t.equal(en['signin.token'], 'Paste your sign-in key');
  t.equal(en['signin.where.title'], 'Where is it?');
  for (const l of LANGUAGES)
    t.notOk(
      /token/i.test(l.messages['signin.token']),
      `${l.code}: no "token" in the field`
    );
  t.end();
});

test('#76 S2-4: the last name used on this device, in one function (lib/signinName)', async (t) => {
  ensureGlobals();
  stored.clear();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const names = require('../src/lib/signinName') as Any;
  t.equal(names.rememberedName(), '', 'none yet');
  names.rememberName('  Sample owner ');
  t.equal(names.rememberedName(), 'Sample owner', 'kept, trimmed');
  t.deepEqual(
    [...stored.keys()].filter((k) => k.includes('signinName')),
    ['pacioli.ui.signinName'],
    'one localStorage key'
  );
  t.notOk(
    [...stored.values()].some((v) => v.includes('synthetic-token')),
    'nothing from the key'
  );
  names.rememberName('');
  t.equal(names.rememberedName(), 'Sample owner', 'an empty name keeps the last');
  t.end();
});

test('#76 S2-4: a remembered name isn’t asked again; "Not you?" opens the field; a sign-in keeps the name', async (t) => {
  const m = words('en');
  session('en');
  stored.clear();
  stored.set('pacioli.ui.signinName', 'Sample owner');
  const page = await mountPage(path.join(pages, 'SignIn.vue'), {
    route: '/signin',
    mocks: apiMocks({
      signInHelp: async () => help,
      session: async () => ({ role: 'approver' }),
      check: async () => ({}),
    }),
  });
  t.ok(
    page.text('signin-as').includes('Sample owner'),
    'signing in as the remembered name'
  );
  t.notOk(page.one('name'), 'no name field');
  await page.click('signin-not-you');
  t.ok(page.one('name'), '"Not you?" opens the field');
  t.ok(m['signin.notYou'], 'its word');
  fill(page.one('name'), 'Second owner');
  fill(page.one('token'), 'synthetic-approver-key-76');
  const form = allNodes(page.root).find((n) => n.tag === 'form');
  await (form?.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  t.equal(
    stored.get('pacioli.ui.signinName'),
    'Second owner',
    'the accepted sign-in keeps its name for next time'
  );
  t.notOk(
    [...stored.entries()].some(
      ([k, v]) => k === 'pacioli.ui.signinName' && v.includes('synthetic')
    ),
    'not the key'
  );
  page.unmount();
  t.end();
});

/* ------------------------------------------------------------------ */
/* S3-7 Cost centres                                                    */
/* ------------------------------------------------------------------ */

const dims = {
  dimensions: {
    costCenters: [
      {
        name: 'All centres',
        isGroup: true,
        children: [
          { name: 'Shop', parent: 'All centres' },
          { name: 'Workshop', parent: 'All centres' },
        ],
      },
    ],
    projects: [],
  },
};
const byCentre = {
  by: 'costCenter',
  fromDate: '2026-01-01',
  toDate: '2026-11-30',
  columns: [{ key: 'Shop', label: 'Shop' }, { key: null, label: '' }],
  income: {
    accounts: [],
    total: { amounts: ['1500.00', '20.00'], total: '1520.00' },
  },
  expense: {
    accounts: [],
    total: { amounts: ['400.00', '5.00'], total: '405.00' },
  },
  netProfit: { amounts: ['1100.00', '15.00'], total: '1115.00' },
};

for (const lang of LANGS) {
  test(`#76 S3-7: cost centres in ${lang}: income and cost this year, to the P&L by centre`, async (t) => {
    const m = words(lang);
    session(lang);
    const asked: Any[] = [];
    const page = await mountPage(path.join(pages, 'Dimensions.vue'), {
      route: '/dimensions',
      mocks: apiMocks({
        view: async (_tk: string, route: string, q: Any) => {
          asked.push({ route, q });
          return route === 'dimensions' ? dims : { profitAndLoss: byCentre };
        },
      }),
    });
    const pl = asked.find((a) => a.route === 'profit-and-loss');
    t.equal(pl?.q?.groupBy, 'costCenter', 'one P&L by cost centre');
    t.notOk(pl?.q?.from, 'the server’s year to date');
    const shop = page.where('data-name', 'Shop')[0];
    const cells = (n: TestNode | undefined, id: string) =>
      n
        ? allNodes(n)
            .filter((x) => x.props['data-test'] === id)
            .map((x) => textOf(x).trim())
            .join('')
        : '';
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { amt, day } = require('../src/lib/format') as Any;
    t.equal(cells(shop, 'dims-cc-income'), amt('1500.00'), 'Shop’s income');
    t.equal(cells(shop, 'dims-cc-cost'), amt('400.00'), 'Shop’s cost');
    const work = page.where('data-name', 'Workshop')[0];
    t.equal(cells(work, 'dims-cc-income'), '—', 'nothing booked: a dash');
    const group = page.where('data-name', 'All centres')[0];
    t.equal(cells(group, 'dims-cc-income'), '', 'a group: no figures');
    t.ok(
      page.text('dims-cc-range').includes(day('2026-01-01', lang)) &&
        page.text('dims-cc-range').includes(day('2026-11-30', lang)),
      'the range said, in the language’s dates'
    );
    t.equal(
      page.one('dims-pl-link')?.props.href,
      '/pl?groupBy=costCenter',
      'links to the P&L by cost centre'
    );
    t.ok(m['dims.col.income'] && m['dims.col.cost'], 'column words');
    page.unmount();
    t.end();
  });
}

/* ------------------------------------------------------------------ */
/* S3-8 Companies                                                       */
/* ------------------------------------------------------------------ */

for (const lang of LANGS) {
  test(`#76 S3-8: Companies in ${lang}: the id behind Advanced, the key rule said once`, async (t) => {
    const m = words(lang);
    session(lang);
    const page = await mountPage(path.join(pages, 'Companies.vue'), {
      route: '/companies',
      mocks: apiMocks({
        companies: async () => ({
          owner: true,
          companies: [
            {
              id: 'main',
              name: 'Sample Trading Co',
              country: 'United States',
              currency: 'USD',
              current: true,
            },
          ],
          broken: [],
          archived: [],
          countries: [],
        }),
      }),
    });
    const adv = page.one('companies-advanced');
    t.equal(adv?.tag, 'details', 'Advanced is a disclosure');
    t.ok(within(adv, 'companies-new-id'), '"Its id" is inside it');
    t.ok(textOf(adv!).includes(m['companies.new.advanced']), 'its word');
    t.equal(
      page.byTest('companies-key-rule').length,
      1,
      'the rule for showing a key again, once'
    );
    t.equal(page.text('companies-key-rule'), m['companies.keyRule']);
    page.unmount();
    t.end();
  });
}

test('#76 S3-8: Replace and Unlink no longer say the new agent key is shown once', (t) => {
  const en = words('en');
  for (const k of [
    'companies.act.what.replaceKey',
    'companies.act.what.replaceKeyUnlinked',
    'companies.act.what.unlink',
  ]) {
    t.notOk(/shown once/.test(en[k]), `${k}: not "shown once"`);
    t.ok(/show it again/.test(en[k]), `${k}: can be shown again`);
  }
  t.ok(/never/i.test(en['companies.keyRule']), 'the rule names what never is');
  t.end();
});

/* ------------------------------------------------------------------ */
/* S3-9 Month end                                                       */
/* ------------------------------------------------------------------ */

const notReady = {
  fromDate: '2026-11-01',
  toDate: '2026-11-30',
  currency: 'USD',
  ready: false,
  drafts: {
    count: 2,
    documents: [
      { schemaName: 'SalesInvoice', name: 'SINV-1001', date: '2026-11-03', party: 'Sample Customer' },
      { schemaName: 'SalesInvoice', name: 'SINV-1002', date: '2026-11-04', party: 'Sample Customer' },
    ],
  },
  openApprovals: { count: 1, approvals: [
    { id: 'APR-0001', action: 'submit', status: 'pending', schemaName: 'JournalEntry', name: 'JV-1001', date: '2026-11-05' },
  ], batches: [] },
  unreconciledBankLines: { count: 0, lines: [] },
  trialBalance: { balanced: true, totals: {} },
  lock: { lockDate: '2026-10-31', lastChange: null, periodLocked: false },
  yearEnd: null,
};

function monthEndMocks(check: Any) {
  return apiMocks({
    periodLock: async () => ({
      periodLock: { lockDate: '2026-10-31', lastChange: null, history: [] },
    }),
    view: async () => ({ periodClose: check }),
  });
}

for (const lang of LANGS) {
  test(`#76 S3-9: month end in ${lang}: not ready, review first, close second and what stays open`, async (t) => {
    const m = words(lang);
    session(lang);
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2026-11-01&to=2026-11-30',
      mocks: monthEndMocks(notReady),
    });
    const review = page.one('close-review-open');
    t.ok(review, 'Review the open items');
    t.equal(review?.props['data-variant'], 'primary', 'primary');
    t.ok(textOf(review!).includes('3'), 'with the count (2 drafts + 1 approval)');
    const close = page.one('close-send-ask');
    t.equal(close?.props['data-variant'], 'outline', 'closing is secondary');
    t.ok(page.before('close-review-open', 'close-send-ask'), 'review comes first');
    fill(page.one('close-reason'), 'November done, synthetic');
    await page.click('close-send-ask');
    const open = page.byTest('close-confirm-open-item').map((n) => textOf(n).trim());
    t.equal(open.length, 2, 'the confirmation lists each open item');
    t.ok(
      open[0].length > 0 && open.join(' ').includes('2'),
      'drafts and approvals named'
    );
    t.ok(m['close.reviewOpen.other'] || m['close.reviewOpen'], 'its word');
    page.unmount();
    t.end();
  });
}

for (const lang of LANGS) {
  test(`ui r164 W2 (core2 r164, Product/UX words-core2-r164): month end in ${lang}: a first fiscal year that isn’t 12 months is named by both dates; a 12-month year as before`, async (t) => {
    const m = words(lang) as Record<string, string>;
    // The page's t shows a date in the session's form (pl: 31.12.2026).
    const D = (iso: string) =>
      lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
    const fillIn = (m: Record<string, string>, k: string, p: Record<string, string | number>) => m[k].replace(/\{(\w+)\}/g, (_x, n: string) => String(p[n]));
    const at = async (yearEnd: Any) => {
      session(lang);
      const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
        route: '/month-end?from=2026-12-01&to=2026-12-31',
        mocks: monthEndMocks({
          ...notReady,
          fromDate: '2026-12-01',
          toDate: '2026-12-31',
          yearEnd,
        }),
      });
      const text = textOf(page.one('check-year-end')!).replace(/\s+/g, ' ').trim();
      page.unmount();
      return text;
    };
    const base = {
      fiscalYearEnd: '2026-12-31',
      closingEntries: [],
      closingDrafts: ['JV-1009'],
    };
    t.deepEqual(
      [
        await at({ ...base, fiscalYearStart: '2025-10-15', otherLength: true }),
        await at({ ...base, fiscalYearStart: '2026-01-01' }),
        await at(base),
      ],
      [
        fillIn(m, 'close.yearEndFirst', {
          start: D('2025-10-15'),
          end: D('2026-12-31'),
          posted: 0,
          drafts: 1,
        }),
        fillIn(m, 'close.yearEnd', { date: D('2026-12-31'), posted: 0, drafts: 1 }),
        fillIn(m, 'close.yearEnd', { date: D('2026-12-31'), posted: 0, drafts: 1 }),
      ],
      'otherLength: “the first fiscal year”, by both dates; 12 months (or an older answer): as before'
    );
    t.end();
  });
}

test('ui r165 (core2 r165, Product/UX words-core2-r165): the statements’ line when “previous year” meets a first year that isn’t 12 months: its dates and the server’s length in the session’s plural forms; or no earlier year; nothing for a 12-month year', async (t) => {
  const note = path.join(src, 'components', 'FirstYearCompareNote.vue');
  const fy = (months: number, days: number) => ({
    comparative: {
      fiscalYear: {
        start: '2025-10-15',
        end: '2026-12-31',
        otherLength: true,
        length: { months, days },
      },
    },
  });
  const said = async (lang: Lang, data: Any) => {
    session(lang);
    const c = await mountPage(note, { props: { data } });
    const n = c.one('first-year-compare');
    const text = n ? textOf(n).replace(/\s+/g, ' ').trim() : null;
    c.unmount();
    return text;
  };
  const D = (lang: Lang, iso: string) =>
    lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
  const LEN: Record<Lang, string[]> = {
    en: ['14 months and 17 days', '14 months', '2 months and 17 days', '1 month and 1 day', '17 days'],
    vi: ['14 tháng 17 ngày', '14 tháng', '2 tháng 17 ngày', '1 tháng 1 ngày', '17 ngày'],
    pl: ['14 miesięcy i 17 dni', '14 miesięcy', '2 miesiące i 17 dni', '1 miesiąc i 1 dzień', '17 dni'],
  } as Record<Lang, string[]>;
  for (const lang of LANGS) {
    const m = words(lang) as Record<string, string>;
    const sentence = (length: string) =>
      m['cmp.firstYearBefore']
        .replace('{start}', D(lang, '2025-10-15'))
        .replace('{end}', D(lang, '2026-12-31'))
        .replace('{length}', length);
    t.deepEqual(
      [
        await said(lang, fy(14, 17)),
        await said(lang, fy(14, 0)),
        await said(lang, fy(2, 17)),
        await said(lang, fy(1, 1)),
        await said(lang, fy(0, 17)),
      ],
      LEN[lang].map(sentence),
      `${lang}: the length as the server counted it, in the language’s forms (“14 months”, no “0 days”)`
    );
    t.deepEqual(
      [
        await said(lang, { comparative: null, noComparison: { compare: 'previousYear', note: 'server English' } }),
        await said(lang, { comparative: { fromDate: '2025-01-01' } }),
        await said(lang, null),
      ],
      [m['cmp.noEarlierYear'], null, null],
      `${lang}: no earlier year: its words, not the server’s English; a 12-month year or no data: nothing`
    );
  }
  for (const page of ['ProfitAndLoss.vue', 'CashFlow.vue', 'ChangesInEquity.vue'])
    t.ok(
      /<FirstYearCompareNote :data="[^"]+" \/>/.test(
        fs.readFileSync(path.join(pages, page), 'utf8')
      ),
      `${page} shows the line`
    );
  t.end();
});

test('#76 S3-9: ready: closing is the primary action, no review button', async (t) => {
  session('en');
  const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: monthEndMocks({
      ...notReady,
      ready: true,
      drafts: { count: 0, documents: [] },
      openApprovals: { count: 0, approvals: [], batches: [] },
    }),
  });
  t.notOk(page.one('close-review-open'), 'no review');
  t.equal(page.one('close-send-ask')?.props['data-variant'], 'primary');
  page.unmount();
  t.end();
});

/**
 * core2 r133 item 1 (the lead's 12-10 decision): the trial balance line
 * shows the opening and the period as Trial balance does, and names the
 * Opening Entry that starts the books; balanced stays the check's.
 */
for (const lang of LANGS) {
  test(`core2 r133 item 1: month end in ${lang}: the trial balance's opening and period, and the opening entry that starts the books`, async (t) => {
    const m = words(lang);
    session(lang);
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2026-01-01&to=2026-12-31',
      mocks: monthEndMocks({
        ...notReady,
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
        trialBalance: {
          balanced: true,
          totals: {
            openingDebit: '200.00',
            openingCredit: '200.00',
            debit: '5.00',
            credit: '5.00',
            closingDebit: '200.00',
            closingCredit: '200.00',
          },
          openingEntries: [{ name: 'JV-0001', date: '2026-01-01' }],
        },
      }),
    });
    const split = page.one('check-tb-split');
    const text = split ? textOf(split).replace(/\s+/g, ' ') : '';
    const [before] = m['close.tbSplit'].split('{opening}');
    const links = split
      ? allNodes(split)
          .map((x) => x.props?.href)
          .filter((h): h is string => typeof h === 'string')
      : [];
    t.deepEqual(
      [
        text.includes(before.trim()),
        /200[.,]00/.test(text) && /5[.,]00/.test(text),
        text.includes(m['close.tbOpeningIncludes']),
        links.some((h) => h.endsWith('/JV-0001')),
      ],
      [true, true, true, true],
      `${lang}: opening 200, the period 5, closing 200; the entry named and linked`
    );
    page.unmount();
    t.end();
  });
}

test('core2 r133 item 1: month end: no totals (an older answer), no split line; no entry, no words for one', async (t) => {
  session('en');
  const m = words('en');
  let page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: monthEndMocks(notReady),
  });
  t.notOk(page.one('check-tb-split'), 'totals {}: none');
  page.unmount();
  page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: monthEndMocks({
      ...notReady,
      trialBalance: {
        balanced: true,
        totals: { openingDebit: '1.00', openingCredit: '1.00', debit: '0.00', credit: '0.00', closingDebit: '1.00', closingCredit: '1.00' },
        openingEntries: [],
      },
    }),
  });
  const split = page.one('check-tb-split');
  t.ok(
    split && !textOf(split).includes(m['close.tbOpeningIncludes']),
    'a split, no opening entry words'
  );
  page.unmount();
  t.end();
});

/* ------------------------------------------------------------------ */
/* S3-10 Settings                                                       */
/* ------------------------------------------------------------------ */

for (const lang of LANGS) {
  test(`#76 S3-10 (task set3, Q3): settings in ${lang}: On/Off in a row; the row's reason, shown in the confirmation`, async (t) => {
    const m = words(lang);
    session(lang);
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: apiMocks({
        approvalSettings: async () => ({
          settings: {
            requireSecondApprover: false,
            purchaseOrderApprovalAbove: null,
            timeZone: 'UTC',
            timeZoneSource: 'set',
          },
        }),
        approverActions: async () => ({ actions: [] }),
        setApprovalSettings: async (_tk: string, body: Any) => {
          sent.push(body);
          return { changed: true, settings: { requireSecondApprover: true } };
        },
      }),
    });
    // task set3 (Product/UX Q3): a change row, On / Off radios (no Switch);
    // the row asks the reason; the confirmation shows it, read only.
    t.notOk(page.one('second-switch'), 'no switch');
    t.equal(page.text('second-state'), m['settings.off'], 'off');
    await openRow(page, 'second-approver');
    const on = page.one('second-on');
    t.equal(on?.props.type, 'radio', 'On is a radio');
    t.ok(page.one('second-off'), 'and Off');
    const change = on?.props.onChange;
    if (typeof change === 'function') (change as () => void)();
    await settle();
    await saveRow(page, 'second-approver');
    t.equal(sent.length, 0, 'no reason: nothing sent');
    t.notOk(page.one('settings-confirm'), 'no confirmation without one');
    fillRowReason(page, 'second-approver', 'Two people from now on, synthetic');
    await saveRow(page, 'second-approver');
    t.ok(page.one('settings-confirm'), 'the confirmation');
    t.notOk(page.one('settings-confirm-reason'), 'it asks no reason again');
    t.ok(
      textOf(page.one('settings-confirm')!).includes(
        'Two people from now on, synthetic'
      ),
      'it shows the row’s reason'
    );
    await page.click('settings-send');
    t.equal(sent[0]?.requireSecondApprover, true, 'turned on');
    t.equal(sent[0]?.reason, 'Two people from now on, synthetic', 'with it');
    t.ok(m['settings.second.switch'], 'the choice’s legend');
    page.unmount();
    t.end();
  });
}

/* ------------------------------------------------------------------ */
/* S4-2 Home                                                            */
/* ------------------------------------------------------------------ */

const zeroPl = {
  fromDate: '2026-01-01',
  toDate: '2026-02-28',
  periodicity: 'monthly',
  currency: 'USD',
  periods: [
    { label: '2026-01', fromDate: '2026-01-01', toDate: '2026-01-31' },
    { label: '2026-02', fromDate: '2026-02-01', toDate: '2026-02-28' },
  ],
  comparative: null,
  income: { accounts: [], total: { amounts: ['0.00', '0.00'], total: '0.00' } },
  expense: { accounts: [], total: { amounts: ['0.00', '0.00'], total: '0.00' } },
  netProfit: { amounts: ['0.00', '0.00'], total: '0.00' },
};
const bank = (balance: string) => ({
  ledger: {
    account: 'Sample Bank',
    openingBalance: balance,
    lines: [],
  },
});

for (const lang of LANGS) {
  test(`#76 S4-2: Home in ${lang}: an empty year shows the next step, no axes`, async (t) => {
    const m = words(lang);
    session(lang);
    const page = await mountPage(
      path.join(src, 'components', 'HomeCharts.vue'),
      {
        route: '/',
        props: {
          fiscalYearStart: '2000-01-01',
          fiscalYearEnd: '2999-12-31',
          currency: 'USD',
          bankAccounts: ['Sample Bank'],
        },
        mocks: apiMocks({
          view: async (_tk: string, route: string) =>
            route === 'ledger' ? bank('0.00') : { profitAndLoss: zeroPl },
        }),
      }
    );
    t.equal(page.byTest('chart-svg').length, 0, 'no chart drawn');
    const empty = page.one('charts-empty');
    t.ok(empty, 'one empty state');
    t.ok(textOf(empty!).includes(m['chart.empty']), 'what’s missing');
    t.ok(within(empty, 'charts-empty-next'), 'the next step');
    page.unmount();
    t.end();
  });
}

test('#76 S4-2: a year with figures still draws its charts; the hidden bank line reads plainly', async (t) => {
  session('en');
  const page = await mountPage(path.join(src, 'components', 'HomeCharts.vue'), {
    route: '/',
    props: {
      fiscalYearStart: '2000-01-01',
      fiscalYearEnd: '2999-12-31',
      currency: 'USD',
      bankAccounts: ['Sample Bank'],
    },
    mocks: apiMocks({
      view: async (_tk: string, route: string) =>
        route === 'ledger'
          ? bank('0.00')
          : {
              profitAndLoss: {
                ...zeroPl,
                income: {
                  accounts: [],
                  total: { amounts: ['10.00', '0.00'], total: '10.00' },
                },
              },
            },
    }),
  });
  t.ok(page.byTest('chart-svg').length >= 1, 'charts drawn');
  t.notOk(page.one('charts-empty'), 'no empty state');
  page.unmount();
  const en = words('en');
  t.notOk(
    /no balance, no statement and no lines/.test(en['home.bankHidden.one']),
    'not the odd sentence'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* S4-3 Status colours                                                  */
/* ------------------------------------------------------------------ */

test('#76 S4-3: one rule for a document’s colour, used by every document badge', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { documentTone } = require('../src/lib/statusTone') as Any;
  t.deepEqual(
    ['draft', 'Draft', 'posted', 'Posted', 'cancelled', 'Cancelled', 'closed', 'confirmed'].map(
      documentTone
    ),
    ['outline', 'outline', 'success', 'success', 'danger', 'danger', 'default', 'info'],
    'Draft outline, posted green, cancelled red, closed neutral'
  );
  for (const f of [
    'pages/DocumentPage.vue',
    'pages/Orders.vue',
    'pages/OrderDetail.vue',
    'components/StockLinksCard.vue',
  ]) {
    const text = fs.readFileSync(path.join(src, f), 'utf8');
    t.ok(text.includes('documentTone'), `${f} uses it`);
    t.notOk(/draft'\s*\n?\s*\?\s*'warning'|draft: 'warning'/.test(text), `${f}: no amber draft`);
  }
  t.end();
});

test('#76 S4-3: approvals keep theirs: waiting amber, posted green, rejected red, not used neutral', async (t) => {
  session('en');
  const tone = async (status: string) => {
    const page = await mountPage(
      path.join(src, 'components', 'StatusBadge.vue'),
      { props: { status } }
    );
    const v = allNodes(page.root).find((n) => n.props['data-status'])?.props[
      'data-variant'
    ];
    page.unmount();
    return v;
  };
  t.deepEqual(
    [await tone('pending'), await tone('posted'), await tone('rejected'), await tone('unused')],
    ['warning', 'success', 'danger', 'default']
  );
  t.end();
});

test('#76 S4-3: the gallery’s Badge shows the status set', (t) => {
  const text = fs.readFileSync(
    path.resolve(__dirname, '../gallery/entries/ui/Badge.ts'),
    'utf8'
  );
  t.ok(/variant: 'outline' }, \(\) => 'Draft'/.test(text), 'Draft outline');
  t.ok(/variant: 'warning' }, \(\) => 'Waiting'/.test(text), 'Waiting amber');
  t.ok(/variant: 'success' }, \(\) => 'Posted'/.test(text), 'Posted green');
  t.ok(/variant: 'danger' }, \(\) => 'Cancelled'/.test(text), 'Cancelled red');
  t.ok(/'Not used'/.test(text), 'Not used neutral');
  t.end();
});

/* ------------------------------------------------------------------ */
/* v2: Product/UX's follow-ups on v1 and the verifier's mutants          */
/* ------------------------------------------------------------------ */

/** focusHeading with focusAfter recorded (where each action sends focus). */
function focusSpy() {
  const went: string[] = [];
  return {
    went,
    mock: {
      ...focusHeading,
      focusAfter: async (sel: string) => {
        went.push(sel);
        return true;
      },
    },
  };
}

for (const lang of LANGS) {
  test(`#76 v2 S3: month end in ${lang}: the decision under "Not ready", Review to the first list, each summary line to its list`, async (t) => {
    const m = words(lang);
    session(lang);
    const spy = focusSpy();
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2026-11-01&to=2026-11-30',
      mocks: {
        ...monthEndMocks(notReady),
        'lib/focusHeading': spy.mock,
      },
    });
    t.ok(page.before('check-ready', 'check-decide'), 'after "Not ready"');
    t.ok(page.before('check-decide', 'check-items'), 'before the summary');
    t.ok(within(page.one('check-decide'), 'close-review-open'), 'Review in it');
    t.ok(within(page.one('check-decide'), 'close-anyway'), 'Close anyway in it');
    t.equal(page.text('close-anyway'), m['close.closeAnyway']);
    t.ok(page.before('check-decide', 'check-drafts'), 'above the lists');
    await page.click('close-review-open');
    t.deepEqual(spy.went, ['#check-drafts-title'], 'Review: the first list');
    t.ok(
      allNodes(page.one('check-drafts')!).some(
        (n) => n.props.id === 'check-drafts-title'
      ),
      'which is the drafts list’s heading'
    );
    const links = page.byTest('check-item-link');
    t.deepEqual(
      links.map((n) => n.props['data-to']),
      ['check-drafts-title', 'check-approvals-title'],
      'one link per open check'
    );
    spy.went.length = 0;
    for (const n of links) await (n.props.onClick as () => unknown)();
    t.deepEqual(
      spy.went,
      ['#check-drafts-title', '#check-approvals-title'],
      'each to its own list'
    );
    spy.went.length = 0;
    await page.click('close-anyway');
    t.deepEqual(spy.went, ['#close-reason'], 'Close anyway: to the reason');
    page.unmount();
    t.end();
  });
}

test('#76 v2 S3: ready: no decision row', async (t) => {
  session('en');
  const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: monthEndMocks({
      ...notReady,
      ready: true,
      drafts: { count: 0, documents: [] },
      openApprovals: { count: 0, approvals: [], batches: [] },
    }),
  });
  t.notOk(page.one('check-decide'));
  t.equal(page.byTest('check-item-link').length, 0, 'nothing to link');
  page.unmount();
  t.end();
});

test('#76 v2 S4 1 and S4 5: the cashier’s words and the key rule', (t) => {
  const en = words('en');
  const pl = words('pl');
  t.equal(
    en['signin.cashierLabel'],
    'Cashier? Paste the sign-in key the owner gave you; no name needed.'
  );
  t.ok(
    pl['signin.cashierLabel'].includes(
      'Wklej klucz logowania otrzymany od właściciela'
    ),
    'pl: a sign-in key, not a user name'
  );
  t.notOk(/login/i.test(pl['companies.keyRule']), 'pl key rule: no "login"');
  t.ok(pl['companies.keyRule'].includes('klucz logowania kasjera'));
  t.ok(
    en['companies.keyRule'].startsWith(
      'Any open company’s agent key and a further company’s approver key can be shown again here; each showing is recorded.'
    ),
    'en: as Product/UX put it, "open" as the server serves (verifier note 3)'
  );
  t.ok(/đang mở/.test(words('vi')['companies.keyRule']), 'vi: open');
  t.ok(/otwartej/.test(pl['companies.keyRule']), 'pl: open');
  t.end();
});

for (const lang of LANGS) {
  test(`#76 v2 S4 3: cost centres in ${lang}: the lines with no centre, said`, async (t) => {
    const m = words(lang);
    session(lang);
    const page = await mountPage(path.join(pages, 'Dimensions.vue'), {
      route: '/dimensions',
      mocks: apiMocks({
        view: async (_tk: string, route: string) =>
          route === 'dimensions' ? dims : { profitAndLoss: byCentre },
      }),
    });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { amt } = require('../src/lib/format') as Any;
    t.equal(
      page.text('dims-cc-unassigned'),
      m['dims.unassigned']
        .replace('{income}', amt('20.00'))
        .replace('{cost}', amt('5.00')),
      'income and cost of the Unassigned column'
    );
    page.unmount();
    t.end();
  });
}

test('#76 v2 S4 3: nothing without a centre: no line', async (t) => {
  session('en');
  const none = {
    ...byCentre,
    income: { accounts: [], total: { amounts: ['1500.00', '0.00'], total: '1500.00' } },
    expense: { accounts: [], total: { amounts: ['400.00', '0.00'], total: '400.00' } },
  };
  const page = await mountPage(path.join(pages, 'Dimensions.vue'), {
    route: '/dimensions',
    mocks: apiMocks({
      view: async (_tk: string, route: string) =>
        route === 'dimensions' ? dims : { profitAndLoss: none },
    }),
  });
  t.notOk(page.one('dims-cc-unassigned'));
  page.unmount();
  t.end();
});

test('#76 v2 S4 4: an order’s progress ("To bill") has one colour on the list and on its page', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { orderStateTone } = require('../src/lib/statusTone') as Any;
  t.deepEqual(
    ['toBill', 'toDeliver', 'completed'].map(orderStateTone),
    ['info', 'info', 'success']
  );
  const list = fs.readFileSync(path.join(pages, 'Orders.vue'), 'utf8');
  const one = fs.readFileSync(path.join(pages, 'OrderDetail.vue'), 'utf8');
  t.ok(/orderStateTone\(o\.state\)/.test(list), 'the list');
  t.ok(/orderStateTone\(o\.progress\.state\)/.test(one), 'the page');
  t.notOk(/'success' : 'outline'/.test(one), 'not outline on the page');
  t.end();
});

/* The verifier's four surviving mutants (verdict-v1, follow-up 2). */

test('#76 v2 (m2): a refused key keeps no name', async (t) => {
  session('en');
  stored.clear();
  const page = await mountPage(path.join(pages, 'SignIn.vue'), {
    route: '/signin',
    mocks: apiMocks({
      signInHelp: async () => help,
      session: async () => ({ role: 'approver' }),
      check: async () => {
        throw new ApiError(401, 'unauthorized', 'synthetic refusal');
      },
    }),
  });
  fill(page.one('name'), 'Refused person');
  fill(page.one('token'), 'synthetic-wrong-key-76');
  const form = allNodes(page.root).find((n) => n.tag === 'form');
  await (form?.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  t.ok(page.one('signin-error'), 'refused');
  t.notOk(stored.has('pacioli.ui.signinName'), 'no name kept');
  page.unmount();
  t.end();
});

test('#76 v2 (m4): a year with cash and nothing booked still draws its charts', async (t) => {
  session('en');
  const page = await mountPage(path.join(src, 'components', 'HomeCharts.vue'), {
    route: '/',
    props: {
      fiscalYearStart: '2000-01-01',
      fiscalYearEnd: '2999-12-31',
      currency: 'USD',
      bankAccounts: ['Sample Bank'],
    },
    mocks: apiMocks({
      view: async (_tk: string, route: string) =>
        route === 'ledger' ? bank('250.00') : { profitAndLoss: zeroPl },
    }),
  });
  t.notOk(page.one('charts-empty'), 'no empty state');
  t.ok(page.byTest('chart-svg').length >= 1, 'charts drawn (cash)');
  page.unmount();
  t.end();
});

test('#76 v2 (m6): Advanced opens by itself once the id is typed', async (t) => {
  session('en');
  const page = await mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies',
    mocks: apiMocks({
      companies: async () => ({
        owner: true,
        companies: [
          { id: 'main', name: 'Sample Trading Co', country: 'United States', currency: 'USD', current: true },
        ],
        broken: [],
        archived: [],
        countries: [],
      }),
    }),
  });
  t.notOk(page.one('companies-advanced')?.props.open, 'closed at first');
  fill(page.one('companies-new-id'), 'sample-two');
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  t.ok(page.one('companies-advanced')?.props.open, 'open once typed');
  page.unmount();
  t.end();
});

/* ------------------------------------------------------------------ */
/* Words                                                                */
/* ------------------------------------------------------------------ */

const NEW_KEYS = [
  'signin.where.title',
  'signin.where.line',
  'signin.cashierLabel',
  'signin.as',
  'signin.notYou',
  'dims.col.income',
  'dims.col.cost',
  'dims.ytd',
  'dims.toPl',
  'companies.new.advanced',
  'companies.keyRule',
  // A plural family: .other in every language (testI18n checks each
  // language's own forms).
  'close.reviewOpen.other',
  'close.confirm.openList',
  'settings.second.switch',
  'chart.empty',
  'chart.emptyNext',
  'chart.emptyLink',
  'close.closeAnyway',
  'dims.unassigned',
];

/**
 * v121 (issue 124): a ready period whose B02 leaves out 611: the warning
 * under the ready line, in the owner's words; the number once; lower for a
 * credit; nothing when the statements are complete or the key is absent.
 */
const LEFT_OUT_KEYS = [
  'close.leftOut.higher',
  'close.leftOut.lower',
  'close.leftOut.position',
  'close.leftOut.unread',
];
const vnReady = (warnings: Any[]) => ({
  ...notReady,
  currency: 'VND',
  ready: true,
  drafts: { count: 0, documents: [] },
  openApprovals: { count: 0, approvals: [], batches: [] },
  statementCompleteness: {
    forms: [
      { form: 'VN-B02-DNN', fromDate: '2026-11-01', toDate: '2026-11-30' },
      { form: 'VN-B01a-DNN', asOf: '2026-11-30' },
    ],
    complete: warnings.length === 0,
    warnings,
  },
});
const w611 = {
  form: 'VN-B02-DNN',
  account: '611',
  accountNumber: '611',
  label: '611 - Mua hàng',
  amount: '560525.00',
  profitEffect: '560525.00',
  words: { local: 'server words', en: 'server words' },
};
for (const lang of LANGS) {
  test(`v121 (issue 124): month end in ${lang}: ready, and what B02 leaves out under it`, async (t) => {
    const m = words(lang);
    session(lang);
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2026-11-01&to=2026-11-30',
      mocks: monthEndMocks(
        vnReady([
          w611,
          { ...w611, account: '711', accountNumber: '711', label: 'Other income', amount: '-100.00', profitEffect: '-100.00' },
          { ...w611, form: 'VN-B01a-DNN', account: '138', accountNumber: '138', label: '138 - Phải thu khác', amount: '50.00', profitEffect: undefined },
        ])
      ),
    });
    const alerts = page.byTest('check-left-out').map((n) => textOf(n));
    t.equal(alerts.length, 3, 'one alert per warning');
    t.ok(
      alerts[0].includes('611 - Mua hàng') &&
        !alerts[0].includes('611 (611') &&
        alerts[0].includes('VN-B01a-DNN') &&
        !alerts[0].includes('server words') &&
        !/\{\w+\}/.test(alerts.join(' ')),
      `${lang}: 611 named once, the B01 named, the page's own words: ${alerts[0]}`
    );
    const [higher, lower] = {
      en: ['higher', 'lower'],
      vi: ['cao hơn', 'thấp hơn'],
      pl: ['wyższy', 'niższy'],
    }[lang as 'en' | 'vi' | 'pl'];
    t.ok(
      alerts[0].startsWith('VN-B02-DNN') && alerts[0].includes(higher),
      `${lang}: a debit left out: profit higher`
    );
    t.ok(
      alerts[1].includes('711 (Other income)') && alerts[1].includes(lower),
      `${lang}: a credit left out: lower, named with its label`
    );
    t.ok(
      alerts[2].startsWith('VN-B01a-DNN') &&
        alerts[2].includes('138 - Phải thu khác') &&
        alerts[2].includes(m['close.leftOut.position'].split('{date}')[1].slice(0, 10)),
      `${lang}: a B01 balance left out`
    );
    t.ok(page.one('check-ready'), 'the ready line stays');
    page.unmount();
    t.end();
  });
}

test('v121 (issue 124): complete statements, or a company outside Vietnam: no warning', async (t) => {
  session('en');
  for (const check of [vnReady([]), { ...notReady, ready: true }]) {
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2026-11-01&to=2026-11-30',
      mocks: monthEndMocks(check),
    });
    t.equal(page.byTest('check-left-out').length, 0, 'no warning');
    page.unmount();
  }
  t.end();
});

test('v121 (issue 124): the words in en, vi and pl, with en’s placeholders', (t) => {
  const en = words('en');
  for (const l of LANGUAGES) {
    for (const k of LEFT_OUT_KEYS) {
      const ph = (s: string | undefined) =>
        (s ?? '').match(/\{\w+\}/g)?.sort().join() ?? '';
      t.ok(l.messages[k], `${l.code} ${k}`);
      t.equal(ph(l.messages[k]), ph(en[k]), `${l.code} ${k}: placeholders`);
    }
  }
  t.end();
});

test('#76: every new word in en, vi and pl, with en’s placeholders', (t) => {
  const en = words('en');
  for (const l of LANGUAGES) {
    const missing = NEW_KEYS.filter((k) => !l.messages[k]);
    t.deepEqual(missing, [], `${l.code}: all there`);
    for (const k of NEW_KEYS) {
      const ph = (s: string | undefined) =>
        (s ?? '').match(/\{\w+\}/g)?.sort().join() ?? '';
      if (l.messages[k])
        t.equal(ph(l.messages[k]), ph(en[k]), `${l.code} ${k}: placeholders`);
    }
  }
  t.end();
});

test('#76: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  if (addedWindow) delete (globalThis as unknown as { window?: unknown }).window;
  t.end();
});
