/**
 * task 103p (issue 103 round 4): Reports → Payroll taxes, mounted (#58),
 * on synthetic data only (ui/gallery/sample/payrollTaxes.ts, read from a
 * synthetic company), with the API mocked:
 *
 * a. one read per view on open, after sign-in and on reload, and once per
 *    Show (useLoad watched by value, as ui r143 made it);
 * b. the 941 by line, its ties said plainly; the deposits due with late,
 *    short, unpaid in words; the schedule's reason and the $100,000 day;
 *    what's owed by agency; "preview, not filed" on top and at the balance;
 * c. the books that don't reach the lookback: the stated schedule asked
 *    for, sent in the address;
 * d. refusals in words; the CSV;
 * e. en, vi and pl: every word in all three, none shown as its key;
 * f. Reports → US only; title, width, a viewer's page, the read log.
 *
 * REALTIMEX_PTY_HOLDER_DIR is a temp folder (#3663), exact path.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  defaultQuarter,
  payrollInputsOf,
  payrollQueries,
  payrollTaxesCsv,
  quarterDates,
} from '../src/lib/payrollTaxes';
import {
  PAYROLL_Q1_LATE,
  PAYROLL_Q2_SWITCH,
  PAYROLL_Q3_SEMIWEEKLY,
  PAYROLL_UNKNOWN,
} from '../gallery/sample/payrollTaxes';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const holder = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-pty-103p-'));
const savedHolder = process.env.REALTIMEX_PTY_HOLDER_DIR;
process.env.REALTIMEX_PTY_HOLDER_DIR = holder;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages', 'PayrollTaxes.vue');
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
const COMPANY = {
  id: 'sample',
  name: 'Sample Co (sample)',
  currency: 'USD',
  timeZone: 'UTC',
  timeZoneSource: 'set',
};
const COMPANY_VIEW = {
  companyName: 'Sample Co (sample)',
  currency: 'USD',
  country: 'United States',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
};
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: COMPANY,
    companyView: COMPANY_VIEW,
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

/** The three views answered from a sample; each call recorded. */
function mocked(
  sample: Any,
  calls: [string, Record<string, string>][],
  refuse?: ApiError
) {
  const api = {
    view: async (_tk: string, name: string, q: Record<string, string>) => {
      calls.push([name, q]);
      if (refuse) throw refuse;
      if (name === 'form-941') return { form941: sample.form941 };
      if (name === 'deposit-schedule')
        return { depositSchedule: sample.schedule };
      if (name === 'payroll-liabilities')
        return { payrollLiabilities: sample.liabilities };
      throw new Error(`unexpected view ${name}`);
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
  };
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

/* ------------------------------------------------------------------ */

test('103p a1: the default quarter is the last one ended, within the rates table', (t) => {
  t.deepEqual(
    [
      defaultQuarter('2026-12-09'),
      defaultQuarter('2026-01-15'),
      defaultQuarter('2026-04-01'),
      defaultQuarter('2028-03-01'),
      defaultQuarter('2024-05-01'),
    ],
    [
      { year: '2026', quarter: '3' },
      { year: '2025', quarter: '4' },
      { year: '2026', quarter: '1' },
      { year: '2026', quarter: '4' },
      { year: '2025', quarter: '1' },
    ]
  );
  t.deepEqual(
    [quarterDates('2026', '1'), quarterDates('2026', '2').to],
    [{ from: '2026-01-01', to: '2026-03-31' }, '2026-06-30'],
    'the quarter’s dates for the liabilities view'
  );
  t.deepEqual(
    payrollInputsOf(
      { year: '2031', quarter: '9', stated: 'weekly' },
      '2026-12-09'
    ),
    { year: '2026', quarter: '3', stated: '' },
    'an address the page can’t use falls back, never sent as is'
  );
  t.end();
});

test('103p a2: one read per view on open, and once more per Show', async (t) => {
  asOwner('en');
  const calls: [string, Record<string, string>][] = [];
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=1',
    mocks: mocked(PAYROLL_Q1_LATE, calls),
  });
  try {
    await settle(8);
    t.deepEqual(
      calls,
      [
        ['form-941', { year: '2026', quarter: '1' }],
        // v2 (Product/UX S3-1): the year's schedule, for what's past due
        // from other quarters; the sheet keeps the quarter's dues.
        ['deposit-schedule', { year: '2026' }],
        ['payroll-liabilities', { from: '2026-01-01', to: '2026-03-31' }],
      ],
      'on open: each view once, for the quarter in the address'
    );
    await page.click('payroll-taxes-show');
    await settle(8);
    t.equal(calls.length, 6, 'Show, same quarter: each view once more');
    await choose(page.root, 'payroll-taxes-quarter', '2');
    await page.click('payroll-taxes-show');
    await settle(8);
    t.deepEqual(
      [calls.length, page.route().query.quarter],
      [9, '2'],
      'another quarter: in the address, each view once'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('103p a3: opened before the company arrives (reload, sign-in): still one read per view', async (t) => {
  for (const how of ['reload', 'sign-in'] as const) {
    const s = asOwner('en');
    s.companyView = null;
    if (how === 'reload') s.company = null;
    const calls: [string, Record<string, string>][] = [];
    const page = await mountPage(PAGE, {
      route: '/payroll-taxes?year=2026&quarter=1',
      mocks: mocked(PAYROLL_Q1_LATE, calls),
    });
    try {
      if (how === 'reload') {
        s.company = COMPANY as Any;
        await settle(6);
      }
      s.companyView = COMPANY_VIEW as Any;
      await settle(8);
      t.equal(calls.length, 3, `${how}: three reads, one per view`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('103p b1: Q1, monthly: the late deposit in words; the 941 by line; every tie; the agencies', async (t) => {
  asOwner('en');
  const m = words('en');
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=1',
    mocks: mocked(PAYROLL_Q1_LATE, []),
  });
  try {
    await settle(8);
    t.ok(
      page.text('payroll-taxes-preview').includes('not filed or paid'),
      'the preview sentence on top'
    );
    t.ok(
      page.text('payroll-taxes-why').startsWith('Monthly: taxes of $0.00') ||
        page.text('payroll-taxes-why').startsWith('Monthly: taxes of'),
      `the schedule's reason: ${page.text('payroll-taxes-why')}`
    );
    t.ok(
      /\$50,000/.test(page.text('payroll-taxes-why')),
      'the lookback rule said'
    );
    t.deepEqual(
      page.byTest('payroll-taxes-due').map((n) => n.props['data-status']),
      ['paid', 'late', 'paid'],
      'three monthly dues: paid, late, paid'
    );
    t.ok(
      page
        .byTest('payroll-taxes-status')
        .map(flat)
        .some((x) => /2 days late/.test(x)),
      'February’s: paid 2 days late, in words'
    );
    t.equal(
      page.byTest('payroll-taxes-line').length,
      19,
      'lines 1 to 15a, in the form’s order'
    );
    const line = (l: string) => flat(page.where('data-line', l)[0] as TestNode);
    t.ok(
      line('5a').includes('30,000.00') && line('5a').includes('3,720.00'),
      line('5a')
    );
    t.ok(line('3').includes('2,990.00'), `line 3: ${line('3')}`);
    t.equal(
      page.byTest('payroll-taxes-tie-badge').map(flat).join('|'),
      [
        m['payrollTaxes.tieOk'],
        m['payrollTaxes.tieOk'],
        m['payrollTaxes.tieOff'],
        m['payrollTaxes.tieOk'],
      ].join('|'),
      'line 3, line 7 and the bases tie; a correction outside a run is to check'
    );
    t.ok(
      flat(page.where('data-tie', 'outside_runs')[0] as TestNode).includes(
        'outside an imported payroll run'
      ),
      'said plainly, not as core’s note'
    );
    t.ok(
      page.text('payroll-taxes-balance').includes('A preview, not filed'),
      '“not filed” at the balance due, where the owner would pay'
    );
    t.ok(
      page.text('payroll-taxes-box').startsWith('Monthly depositor'),
      'line 16: monthly'
    );
    const agencies = page.byTest('payroll-taxes-agency').map(flat);
    t.ok(
      agencies[0].startsWith('IRS: Form 941') &&
        agencies[0].includes('Deposits: ') &&
        agencies[0].includes('2,520.00'),
      `the IRS (941): deposits by date and amount, $2,520.00 owed: ${agencies[0]}`
    );
    t.ok(
      agencies.some((a) => a.startsWith('State: CA')),
      'the state, by its code'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('103p b2: Q2: the $100,000 day, semiweekly after; short and unpaid; line 16 Schedule B', async (t) => {
  asOwner('en');
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=2',
    mocks: mocked(PAYROLL_Q2_SWITCH, []),
  });
  try {
    await settle(8);
    // v2: the switch is the quarter's why; the year's lookback after it.
    const why = page.text('payroll-taxes-why');
    t.ok(
      /reached \$100,000/.test(why) && /semiweekly from/.test(why),
      `the $100,000 day and the switch: ${why}`
    );
    t.ok(
      page.text('payroll-taxes-next-day').startsWith('Before that, monthly:'),
      'then the lookback, as before the switch (one colon: ui r147)'
    );
    t.deepEqual(
      page.byTest('payroll-taxes-due').map((n) => n.props['data-status']),
      ['short', 'unpaid'],
      'the next-day due short, June’s unpaid'
    );
    const st = page.byTest('payroll-taxes-status').map(flat);
    // The samples are measured to 2026-12-09 (v2).
    t.ok(/^Short: 10\.00 paid, 205 days past due$/.test(st[0]), st[0]);
    t.ok(/^Unpaid, 175 days past due$/.test(st[1]), st[1]);
    t.ok(
      page.text('payroll-taxes-dues').includes('$100,000: next business day'),
      'the next-day kind in words'
    );
    t.ok(
      page.text('payroll-taxes-box').startsWith('Semiweekly depositor'),
      'line 16: the semiweekly box (Schedule B)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('103p c: the books don’t reach the lookback: the schedule asked for, and sent in the address', async (t) => {
  asOwner('en');
  const calls: [string, Record<string, string>][] = [];
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=1',
    mocks: mocked(PAYROLL_UNKNOWN, calls),
  });
  try {
    await settle(8);
    t.ok(page.one('payroll-taxes-needs-stated'), 'says the schedule is needed');
    t.ok(page.one('payroll-taxes-stated'), 'and offers it');
    t.ok(
      page.text('payroll-taxes-no-dues').includes('No due dates'),
      'no dues yet'
    );
    await choose(page.root, 'payroll-taxes-stated', 'semiweekly');
    await page.click('payroll-taxes-show');
    await settle(8);
    t.equal(page.route().query.stated, 'semiweekly', 'in the address');
    t.deepEqual(
      calls.slice(3).map(([n, q]) => [n, q.stated]),
      [
        ['form-941', 'semiweekly'],
        ['deposit-schedule', 'semiweekly'],
        ['payroll-liabilities', undefined],
      ],
      'sent to the 941 and the schedule (not stored: a call input)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('103p d: refusals in words; the CSV', async (t) => {
  asOwner('en');
  for (const [reason, key] of [
    ['PAYROLL_NOT_US', 'payrollTaxes.refused.notUs'],
    ['PAYROLL_YEAR_UNKNOWN', 'payrollTaxes.refused.year'],
  ]) {
    const page = await mountPage(PAGE, {
      route: '/payroll-taxes?year=2026&quarter=1',
      mocks: mocked(
        PAYROLL_Q1_LATE,
        [],
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'refused', { reason })
      ),
    });
    try {
      await settle(8);
      t.equal(page.text('payroll-taxes-refused'), words('en')[key], reason);
      t.notOk(page.one('payroll-taxes-sheet'), `${reason}: no sheet`);
    } finally {
      page.unmount();
    }
  }
  const csv = payrollTaxesCsv(PAYROLL_Q2_SWITCH);
  t.ok(csv.startsWith('preview,Preview from the books'), 'the preview first');
  for (const row of [
    'becameSemiweekly,2026-05-16',
    '16,semiweekly,113730.00',
    '16 day,2026-05-15,111200.00',
    'next-day,2026-05-15,2026-05-15,111200.00,2026-05-18,10.00,,short,205',
    '5a,410000.00,50840.00',
  ])
    t.ok(csv.includes(`${row}\r\n`), `CSV: ${row}`);
  t.notOk(/PRUN|JV-|Journal/.test(csv), 'no run or voucher names in the CSV');
  t.end();
});

test('103p e: en, vi and pl: every word in all three; none shown as its key', async (t) => {
  const keys = (l: Lang) =>
    Object.keys(words(l)).filter(
      (k) => k.startsWith('payrollTaxes.') || k === 'nav.payrollTaxes'
    );
  t.ok(keys('en').length > 90, `${keys('en').length} words`);
  t.deepEqual(keys('vi').sort(), keys('en').sort(), 'vi has every key');
  t.deepEqual(keys('pl').sort(), keys('en').sort(), 'pl has every key');
  for (const lang of LANGS) {
    asOwner(lang);
    for (const sample of [
      PAYROLL_Q1_LATE,
      PAYROLL_Q2_SWITCH,
      PAYROLL_UNKNOWN,
    ]) {
      const page = await mountPage(PAGE, {
        route: `/payroll-taxes?year=2026&quarter=${sample.form941.quarter}`,
        mocks: mocked(sample, []),
      });
      try {
        await settle(8);
        const text = flat(page.root);
        t.notOk(
          /payrollTaxes\.|vatReturn\.|statement\./.test(text),
          `${lang}, Q${sample.form941.quarter}${
            sample === PAYROLL_UNKNOWN ? ' (unknown)' : ''
          }: no key shown`
        );
        t.ok(
          text.includes(words(lang)['payrollTaxes.preview']),
          `${lang}: the preview sentence`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('103p f: Reports → US only; title, width, a viewer’s page, the read log, routed, a gallery entry', async (t) => {
  const nav = fs.readFileSync(path.join(src, 'lib/nav.ts'), 'utf8');
  t.ok(
    /to: '\/payroll-taxes',\s+key: 'nav\.payrollTaxes',\s+us: true/.test(nav),
    'a report link, US only'
  );
  const n = await import('../src/lib/nav');
  t.deepEqual(
    [n.ROUTE_TITLES['payroll-taxes'], n.PAGE_WIDTHS['payroll-taxes']],
    // Task ga4 (Product/UX ask 4 Q1): 72 rem, the quarter and the year alike.
    ['payrollTaxes.title', '72']
  );
  const c = await import('../src/lib/credentials');
  t.ok(
    c.VIEWER_PAGES.has('payroll-taxes'),
    'a viewer opens it (VIEWER_VIEWS has its three views)'
  );
  const m = words('en');
  const tr = (k: string, p: Record<string, string | number> = {}) =>
    (m[k] ?? k).replace(/\{(\w+)\}/g, (x, k2: string) =>
      k2 in p ? String(p[k2]) : x
    );
  const read = (route: string, query: Record<string, string>) =>
    c.readText(tr, { route, path: `/api/view/${route}`, query } as Any);
  t.deepEqual(
    [
      read('form-941', { year: '2026', quarter: '2' }),
      read('deposit-schedule', { year: '2026', quarter: '2' }),
      read('deposit-schedule', { year: '2026' }),
      read('payroll-liabilities', { from: '2026-04-01', to: '2026-06-30' }),
    ],
    [
      'Form 941, Q2 2026',
      'Payroll tax deposit schedule, Q2 2026',
      'Payroll tax deposit schedule, 2026',
      'Payroll taxes owed by agency, 2026-04-01 – 2026-06-30',
    ],
    'the read log in words'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(/name: 'payroll-taxes', component: PayrollTaxes/.test(router), 'routed');
  t.ok(
    fs.existsSync(path.resolve(src, '../gallery/entries/PayrollTaxesSheet.ts')),
    'a gallery entry'
  );
  t.deepEqual(
    payrollQueries({ year: '2026', quarter: '4', stated: '' }).liabilities,
    { from: '2026-10-01', to: '2026-12-31' }
  );
  t.end();
});

test('103p v2 g1 (Product/UX S2): the schedule in force for the quarter shown, on the page and in the CSV', async (t) => {
  asOwner('en');
  const seen: Record<string, [string, string, string]> = {};
  for (const [q, sample] of [
    ['1', PAYROLL_Q1_LATE],
    ['2', PAYROLL_Q2_SWITCH],
    ['3', PAYROLL_Q3_SEMIWEEKLY],
  ] as const) {
    const page = await mountPage(PAGE, {
      route: `/payroll-taxes?year=2026&quarter=${q}`,
      mocks: mocked(sample, []),
    });
    try {
      await settle(8);
      seen[q] = [
        page.text('payroll-taxes-schedule-value'),
        page.text('payroll-taxes-why'),
        page.text('payroll-taxes-next-day'),
      ];
    } finally {
      page.unmount();
    }
  }
  t.equal(seen['1'][0], 'Monthly', 'Q1, before the switch: Monthly');
  t.ok(seen['1'][1].startsWith('Monthly: taxes of'), 'Q1: the lookback why');
  t.ok(
    seen['1'][2].startsWith(
      'Later in 2026, taxes reached $100,000 on 2026-05-15 (due the next business day)'
    ),
    `Q1: the switch said as later (S4-2): ${seen['1'][2]}`
  );
  t.equal(
    seen['2'][0],
    'Monthly until 2026-05-15, semiweekly from 2026-05-16',
    'Q2, the switch quarter: both, with the dates'
  );
  t.ok(
    seen['2'][1].startsWith('Taxes reached $100,000 on 2026-05-15'),
    `Q2: why, first: ${seen['2'][1]}`
  );
  t.equal(
    seen['3'][0],
    'Semiweekly',
    'Q3: Semiweekly, not the lookback’s Monthly'
  );
  t.ok(
    seen['3'][1].startsWith('Taxes reached $100,000 on 2026-05-15') &&
      seen['3'][1].includes('semiweekly from 2026-05-16'),
    `Q3: why: ${seen['3'][1]}`
  );
  const row = (csv: string, k: string) =>
    csv.split('\r\n').find((l) => l.startsWith(`${k},`));
  t.deepEqual(
    [
      row(payrollTaxesCsv(PAYROLL_Q1_LATE), 'schedule'),
      row(payrollTaxesCsv(PAYROLL_Q2_SWITCH), 'schedule'),
      row(payrollTaxesCsv(PAYROLL_Q3_SEMIWEEKLY), 'schedule'),
      row(payrollTaxesCsv(PAYROLL_Q3_SEMIWEEKLY), 'scheduleBasis'),
      row(payrollTaxesCsv(PAYROLL_Q1_LATE), 'scheduleBasis'),
    ],
    [
      'schedule,monthly',
      'schedule,monthly-then-semiweekly',
      'schedule,semiweekly',
      'scheduleBasis,100000-day',
      'scheduleBasis,lookback',
    ],
    'the CSV’s schedule row follows the quarter'
  );
  t.end();
});

test('103p v2 g2 (Product/UX S3-1): what is past due from other quarters, near the top, with a link; the table keeps the quarter’s dues', async (t) => {
  asOwner('en');
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=3',
    mocks: mocked(PAYROLL_Q3_SEMIWEEKLY, []),
  });
  try {
    await settle(8);
    const text = page.text('payroll-taxes-past-due');
    t.ok(
      text.includes('Q2 2026') && text.includes('113,720.00'),
      `Q2's 113,720.00 still unpaid, said on Q3: ${text}`
    );
    t.ok(
      page.before('payroll-taxes-past-due', 'payroll-taxes-dues'),
      'above the quarter’s deposits'
    );
    const link = page.one('payroll-taxes-past-due-link');
    const href = String(
      link?.props.href ??
        allNodes(link!).find((n) => n.props.href)?.props.href ??
        ''
    );
    t.ok(
      /\/payroll-taxes\?year=2026&quarter=2$/.test(href),
      `a link to Q2: ${href}`
    );
    t.equal(
      page.byTest('payroll-taxes-due').length,
      0,
      'Q3 has no dues of its own'
    );
  } finally {
    page.unmount();
  }
  const q1 = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=1',
    mocks: mocked(PAYROLL_Q1_LATE, []),
  });
  try {
    await settle(8);
    t.equal(
      q1.byTest('payroll-taxes-due').length,
      3,
      'Q1: its three dues only'
    );
    t.ok(
      q1.text('payroll-taxes-past-due').includes('Q2 2026'),
      'Q1 names Q2’s past-due deposits too (outside the quarter shown)'
    );
  } finally {
    q1.unmount();
  }
  const csv = payrollTaxesCsv(PAYROLL_Q3_SEMIWEEKLY);
  t.ok(csv.includes('pastDue,2026-Q2,113720.00\r\n'), 'the CSV says it too');
  t.notOk(/\r\nnext-day,/.test(csv), 'the CSV’s dues are the quarter’s');
  t.end();
});

test('103p v2 g3 (Product/UX S3-2): the $2,500 rule’s prior-quarter caveat, in words, on its quarter only', async (t) => {
  for (const lang of LANGS) {
    asOwner(lang);
    for (const [sample, shown] of [
      [PAYROLL_Q1_LATE, true],
      [PAYROLL_Q2_SWITCH, false],
    ] as const) {
      const page = await mountPage(PAGE, {
        route: `/payroll-taxes?year=2026&quarter=${sample.form941.quarter}`,
        mocks: mocked(sample, []),
      });
      try {
        await settle(8);
        const text = page.text('payroll-taxes-prior-zero');
        t.equal(
          !!text,
          shown,
          `${lang} Q${sample.form941.quarter}: ${shown ? 'said' : 'not said'}`
        );
        if (shown)
          t.ok(
            text.includes('2025') && !/payrollTaxes\./.test(text),
            `${lang}: names the prior quarter: ${text}`
          );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

/*
 * core r102b (Product/UX r102 S2): on the nonprofit chart there's no Form
 * 940, and the page says why, once: the chart is for 501(c)(3)
 * organizations, which owe no FUTA. Not on any other company.
 */
test('core r102b: a nonprofit is told why there is no Form 940; a Standard-chart company isn’t', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = asOwner(lang);
    s.companyView = { ...COMPANY_VIEW, reportingPack: 'us-nonprofit' } as Any;
    const m = words(lang);
    const page = await mountPage(PAGE, {
      route: '/payroll-taxes?year=2026&quarter=1',
      mocks: mocked(PAYROLL_Q1_LATE, []),
    });
    try {
      await settle(8);
      t.equal(
        page.text('payroll-taxes-no-futa'),
        m['payrollTaxes.noFuta'],
        `${lang}: the nonprofit line`
      );
      t.ok(
        m['payrollTaxes.noFuta'].includes('501(c)(3)') &&
          m['payrollTaxes.noFuta'].includes('FUTA') &&
          m['payrollTaxes.noFuta'].includes('940'),
        `${lang}: 940, 501(c)(3) and FUTA in it`
      );
    } finally {
      page.unmount();
    }
  }
  asOwner('en');
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=1',
    mocks: mocked(PAYROLL_Q1_LATE, []),
  });
  try {
    await settle(8);
    t.equal(
      page.byTest('payroll-taxes-no-futa').length,
      0,
      'Standard chart: no such line'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('103p: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  if (savedHolder === undefined) delete process.env.REALTIMEX_PTY_HOLDER_DIR;
  else process.env.REALTIMEX_PTY_HOLDER_DIR = savedHolder;
  fs.rmSync(holder, { recursive: true, force: true });
  t.end();
});
