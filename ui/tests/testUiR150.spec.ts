/**
 * ui r150 (issue 103, from core r104): the year on Payroll taxes. Form 940
 * by line (lines 4 and 5 said, never 0), Schedule A, the runs not given a
 * state, Part 5, the balance; the FUTA deposits by quarter (carried under
 * $500, late); the ties in plain words, FUTA Payable short by exactly the
 * credit reduction saying what to do; the W-3's totals and their ties; a
 * nonprofit's W-3 without a Form 940; the year read only when shown, once
 * per year; CSV and print as the quarter's. The samples are the views'
 * answers from synthetic companies (gallery/sample/payrollYear.ts).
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
  FORM_940_LINES,
  FORM_940_PART5,
  nothingDue,
  payrollYearCsv,
  payrollYearFileName,
  NOTE_PLACES,
  NOTES_SAID,
  shownNotes,
  w3TieBox,
  w3TiesInOrder,
} from '../src/lib/payrollYear';
import {
  PAYROLL_YEAR_CA,
  PAYROLL_YEAR_LATE,
  PAYROLL_YEAR_NONPROFIT,
} from '../gallery/sample/payrollYear';
import { PAYROLL_Q1_LATE } from '../gallery/sample/payrollTaxes';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  mountSfc,
  settle,
  textOf,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const holder = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-pty-r150-'));
const savedHolder = process.env.REALTIMEX_PTY_HOLDER_DIR;
process.env.REALTIMEX_PTY_HOLDER_DIR = holder;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages', 'PayrollTaxes.vue');
const SHEET = path.join(src, 'components', 'PayrollYearSheet.vue');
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
function asOwner(lang: Lang = 'en', view: Record<string, unknown> = {}) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: COMPANY,
    companyView: { ...COMPANY_VIEW, ...view },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

/** The five views answered from samples; each call recorded. */
function mocked(
  year: Any,
  calls: [string, Record<string, string>][],
  opts: { refuse?: ApiError; csv?: [string, string][] } = {}
) {
  const quarter = PAYROLL_Q1_LATE as Any;
  const api = {
    view: async (_tk: string, name: string, q: Record<string, string>) => {
      calls.push([name, q]);
      if (opts.refuse) throw opts.refuse;
      if (name === 'form-940') return { form940: year.form940 };
      if (name === 'w2-totals') return { w2Totals: year.w2Totals };
      if (name === 'form-941') return { form941: quarter.form941 };
      if (name === 'deposit-schedule')
        return { depositSchedule: quarter.schedule };
      if (name === 'payroll-liabilities')
        return { payrollLiabilities: quarter.liabilities };
      throw new Error(`unexpected view ${name}`);
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes: () => undefined,
      downloadText: (text: string, name: string) =>
        void opts.csv?.push([text, name]),
    },
  };
}
const names = (calls: [string, Record<string, string>][]) =>
  calls.map((c) => c[0]).sort();

/** The year sheet alone, mounted with a sample. */
async function sheetOf(year: Any, lang: Lang = 'en', nonprofit = false) {
  asOwner(lang, nonprofit ? { reportingPack: 'us-nonprofit' } : {});
  const m = mountSfc(SHEET, { year, nonprofit });
  await settle(2);
  const all = () => allNodes(m.root);
  const byTest = (id: string) =>
    all().filter((n) => n.props['data-test'] === id);
  return {
    m,
    byTest,
    text: (id: string) => byTest(id).map(flat).join(' '),
    one: (id: string) => byTest(id)[0] ?? null,
    where: (k: string, v: unknown) => all().filter((n) => n.props[k] === v),
    all: () => flat(m.root),
  };
}

/* ------------------------------------------------------------------ */

test('r150 a: the likeliest tie, coded by core r105: FUTA Payable short by exactly line 11', (t) => {
  const tie = PAYROLL_YEAR_CA.form940.ties.find(
    (x) => x.tie === 'futa_account'
  )!;
  t.deepEqual(
    [tie.code, tie.params],
    [
      'f940_futa_short_by_credit_reduction',
      { amount: PAYROLL_YEAR_CA.form940.lines!['11'] },
    ],
    'California at 0.6% only: the code and the amount to accrue (line 11)'
  );
  t.deepEqual(
    ['box_1', 'box_4', 'box_2_runs', 'states'].map(w3TieBox),
    ['1', '4', null, null],
    'a W-3 tie’s box'
  );
  t.end();
});

test('r150 b: the CSV holds the year, and nothing per person', (t) => {
  const csv = payrollYearCsv(PAYROLL_YEAR_CA);
  const rows = csv.split('\r\n');
  t.ok(csv.endsWith('\r\n'), 'CRLF lines');
  for (const l of [...FORM_940_LINES, ...FORM_940_PART5])
    t.ok(
      rows.some((r) => r.split(',')[0] === l),
      `line ${l} has its row`
    );
  t.ok(
    rows.some((r) => /^4,,not in the books: /.test(r)) &&
      rows.some((r) => /^5,,"not in the books: [^"]*\$7,000\)"$/.test(r)),
    'lines 4 and 5: empty, never 0, with the reason (Product/UX S4)'
  );
  t.ok(
    rows.some((r) => r.startsWith('scheduleA,CA,')),
    'Schedule A’s state'
  );
  t.ok(
    rows.some((r) => r.startsWith('2026-Q4,') && r.includes(',open,')),
    'the deposits by quarter, with their status'
  );
  t.ok(
    rows.some((r) => r.startsWith('futa_account,no,')),
    'the ties, the one off said no'
  );
  t.ok(
    rows.includes('c,,not known: the company keeps no employee totals'),
    'box c not known: empty, with the reason'
  );
  t.ok(
    rows.some((r) => r.startsWith('state,CA,')),
    'the W-3’s state row'
  );
  t.notOk(
    rows.some((r) => /employee/i.test(r.split(',')[0])) ||
      /employee/i.test(
        rows
          .filter((r) => /^(line|tie|w3 box|quarter|scheduleA),/.test(r))
          .join()
      ),
    'no employee column or row (a reason may name the employee’s year)'
  );
  t.equal(payrollYearFileName(PAYROLL_YEAR_CA), 'Payroll-taxes-2026-year.csv');
  const np = payrollYearCsv(PAYROLL_YEAR_NONPROFIT).split('\r\n');
  t.ok(np.includes('form940Applies,no'), 'a nonprofit: no Form 940');
  t.notOk(
    np.some((r) => r.split(',')[0] === '12'),
    'and no lines for it'
  );
  t.ok(
    np.some((r) => r.split(',')[0] === '1' && r !== '1,'),
    'its W-3 box 1 still there'
  );
  t.end();
});

test('r150 c: every new word in en, vi and pl, and not left in English', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) =>
    /^payrollTaxes\.(f940\.|w3\.|part\.|note\.|yearHeading$|previewYear$|status\.carried$)/.test(
      k
    )
  );
  t.ok(keys.length >= 80, `${keys.length} keys`);
  for (const l of FORM_940_LINES)
    t.ok(en[`payrollTaxes.f940.line.${l}`], `line ${l} worded`);
  for (const l of FORM_940_PART5)
    t.ok(en[`payrollTaxes.f940.line.${l}`], `line ${l} worded`);
  for (const lang of ['vi', 'pl'] as const) {
    const m = words(lang);
    const missing = keys.filter((k) => !m[k]);
    t.deepEqual(missing, [], `${lang}: none missing`);
    const same = keys.filter(
      (k) => m[k] === en[k] && !/^Form 940|^W-3|^Schedule A/.test(en[k])
    );
    t.deepEqual(same, [], `${lang}: none left in English`);
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    const off = keys.filter((k) => vars(m[k]) !== vars(en[k]));
    t.deepEqual(off, [], `${lang}: the same {vars}`);
  }
  t.ok(
    /journal entry/.test(en['payrollTaxes.f940.tie.futa_account.short']) &&
      /0\.6%/.test(en['payrollTaxes.f940.tie.futa_account.short']),
    'the likely tie says what to do: accrue by a journal entry'
  );
  t.end();
});

test('r150 d: Form 940 by line; lines 4 and 5 said, never 0', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const s = await sheetOf(PAYROLL_YEAR_CA, lang);
    try {
      const rows = s.byTest('payroll-year-940-line');
      t.deepEqual(
        rows.map((n) => n.props['data-line']),
        [...FORM_940_LINES],
        `${lang}: lines 1a to 15, in the form’s order`
      );
      const line = (l: string) => flat(s.where('data-line', l)[0]);
      for (const l of ['4', '5']) {
        t.ok(
          line(l).includes(
            m[
              l === '4'
                ? 'payrollTaxes.f940.notInBooks'
                : 'payrollTaxes.f940.asLine4'
            ]
          ),
          `${lang}: line ${l} said (line 5 "as line 4", Product/UX S4)`
        );
        t.notOk(/\b0[.,]00\b/.test(line(l)), `${lang}: line ${l} not 0`);
      }
      t.ok(line('1a').includes('CA'), `${lang}: line 1a: the one state’s code`);
      t.ok(
        line('2').includes(m['payrollTaxes.f940.line2Yes']),
        `${lang}: line 2 ticked (credit reduction)`
      );
      t.ok(
        s.text('payroll-year-940-line6') === m['payrollTaxes.f940.line6Here'] &&
          s.text('payroll-year-940-line910') ===
            m['payrollTaxes.f940.line910Here'],
        `${lang}: lines 6 and 9–10 say how they’re made`
      );
      t.ok(
        s.text('payroll-year-balance').length > 0,
        `${lang}: the balance said`
      );
      t.ok(
        s.byTest('payroll-year-schedule-a').length === 1 &&
          /CA/.test(s.text('payroll-year-schedule-a')) &&
          /1[.,]5\s?%/.test(s.text('payroll-year-schedule-a')),
        `${lang}: Schedule A: CA at 1.5%`
      );
      t.deepEqual(
        s.byTest('payroll-year-part5-line').map((n) => n.props['data-line']),
        [...FORM_940_PART5],
        `${lang}: Part 5 (line 12 over $500)`
      );
      t.equal(
        s.byTest('payroll-year-unallocated').length,
        0,
        `${lang}: every run has its state`
      );
    } finally {
      s.m.unmount();
    }
  }
  t.end();
});

test('r150 e: the balance due names line 14; Part 5 only over $500', async (t) => {
  const m = words('en');
  let s = await sheetOf(PAYROLL_YEAR_LATE);
  try {
    t.ok(
      s
        .text('payroll-year-balance')
        .startsWith(m['payrollTaxes.f940.balanceDue'].split('{amount}')[0]) &&
        /2,118\.00/.test(s.text('payroll-year-balance')),
      'line 14’s 2,118.00 due, said with the preview'
    );
  } finally {
    s.m.unmount();
  }
  const small = {
    ...PAYROLL_YEAR_CA,
    form940: {
      ...PAYROLL_YEAR_CA.form940,
      part5Required: false,
      lines: { ...PAYROLL_YEAR_CA.form940.lines, '14': '0.00', '15': '12.00' },
    },
  };
  s = await sheetOf(small);
  try {
    t.equal(s.byTest('payroll-year-part5').length, 0, 'no Part 5');
    t.ok(
      /line 15/.test(s.text('payroll-year-balance')) &&
        /12\.00/.test(s.text('payroll-year-balance')),
      'an overpayment: line 15'
    );
  } finally {
    s.m.unmount();
  }
  t.end();
});

test('r150 f: FUTA deposits by quarter: carried, open, late', async (t) => {
  const m = words('en');
  let s = await sheetOf(PAYROLL_YEAR_CA);
  try {
    t.deepEqual(
      s.byTest('payroll-year-deposit').map((n) => n.props['data-status']),
      ['carried', 'carried', 'carried', 'open'],
      'under $500 carried to Q4; Q4 not yet due'
    );
    const q4 = flat(s.byTest('payroll-year-deposit')[3]);
    t.ok(
      /2027/.test(q4) && /735\.00/.test(q4),
      'Q4 due in 2027 with the credit reduction: 735.00'
    );
    t.ok(
      flat(s.byTest('payroll-year-deposit')[0]).includes(
        m['payrollTaxes.status.carried']
      ),
      'carried in words'
    );
  } finally {
    s.m.unmount();
  }
  s = await sheetOf(PAYROLL_YEAR_LATE);
  try {
    t.equal(
      s.byTest('payroll-year-deposit')[0].props['data-status'],
      'late',
      'Q1 late'
    );
    t.ok(
      /4 days late/.test(flat(s.byTest('payroll-year-status')[0])),
      'Q1 late by 4 days, in words'
    );
  } finally {
    s.m.unmount();
  }
  t.end();
});

test('r150 g: the ties in plain words; the short one says what to do', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const s = await sheetOf(PAYROLL_YEAR_CA, lang);
    try {
      const tie = (k: string) =>
        flat(s.where('data-tie', k).find((n) => n.tag === 'li') as TestNode);
      const short = tie('futa_account');
      const head = m['payrollTaxes.f940.tie.futa_account.short'].split('{')[0];
      t.ok(
        short.includes(head) && short.includes('525'),
        `${lang}: FUTA Payable short by line 11 (525.00), said plainly`
      );
      t.notOk(/Line 12 \(/.test(short), `${lang}: not the plain difference`);
      for (const k of ['futa_runs', 'outside_runs', 'bases', 'states'])
        t.ok(
          tie(k).includes(
            m[`payrollTaxes.f940.tie.${k}.ok`].split('{')[0].trim()
          ),
          `${lang}: ${k} ok in words`
        );
      for (const k of ['box_1', 'box_2', 'box_4', 'box_2_runs'])
        t.ok(tie(k).length > 0, `${lang}: W-3 tie ${k} said`);
    } finally {
      s.m.unmount();
    }
  }
  const s = await sheetOf(PAYROLL_YEAR_LATE);
  try {
    const states = flat(
      s.where('data-tie', 'states').find((n) => n.tag === 'li') as TestNode
    );
    t.ok(
      /PRUN-2026-08-y26-1, with 3,000\.00 of FUTA wages/.test(states),
      'the states tie names the run and its FUTA wages (core r105’s code)'
    );
    t.ok(
      /PRUN-2026-08-y26-1/.test(s.text('payroll-year-unallocated')) &&
        /3,000\.00/.test(s.text('payroll-year-unallocated')),
      'the run not given a state, named with its FUTA wages'
    );
  } finally {
    s.m.unmount();
  }
  const off = {
    ...PAYROLL_YEAR_CA,
    w2Totals: {
      ...PAYROLL_YEAR_CA.w2Totals,
      ties: PAYROLL_YEAR_CA.w2Totals.ties.map((x) =>
        x.tie === 'box_1'
          ? {
              ...x,
              ok: false,
              actual: '100.00',
              expected: '90.00',
              difference: '10.00',
            }
          : x
      ),
    },
  };
  const w = await sheetOf(off);
  try {
    const b1 = flat(
      w.where('data-tie', 'box_1').find((n) => n.tag === 'li') as TestNode
    );
    t.ok(
      /Box 1 \(100\.00\) differs from the four Forms 941 \(90\.00\) by 10\.00/.test(
        b1
      ),
      'a W-3 box off: the difference named'
    );
  } finally {
    w.m.unmount();
  }
  t.end();
});

test('r150 h: the W-3: boxes 1–7, box c, states and localities', async (t) => {
  const m = words('en');
  let s = await sheetOf(PAYROLL_YEAR_CA);
  try {
    t.deepEqual(
      s.byTest('payroll-year-w3-box').map((n) => n.props['data-box']),
      ['1', '2', '3', '4', '5', '6', '7', 'c'],
      'boxes 1 to 7 and c'
    );
    t.ok(
      flat(s.where('data-box', 'c')[0]).includes(m['payrollTaxes.w3.cUnknown']),
      'box c not known: said, not 0'
    );
    t.ok(/^CA:/.test(s.text('payroll-year-w3-places')), 'the state row');
    t.ok(
      s.text('payroll-year-w3-boxes8to14') === m['payrollTaxes.w3.boxes8to14'],
      'boxes 8–14: the provider’s'
    );
  } finally {
    s.m.unmount();
  }
  const kept = {
    ...PAYROLL_YEAR_CA,
    w2Totals: {
      ...PAYROLL_YEAR_CA.w2Totals,
      w3: {
        ...PAYROLL_YEAR_CA.w2Totals.w3,
        c: 3,
        localities: [{ locality: 'NYC', '18': '10.00', '19': '1.00' }],
      },
    },
  };
  s = await sheetOf(kept);
  try {
    t.equal(flat(s.where('data-box', 'c')[0]).slice(-1), '3', 'box c: 3');
    t.ok(/NYC:/.test(s.text('payroll-year-w3-places')), 'the locality row');
  } finally {
    s.m.unmount();
  }
  t.end();
});

test('r150 i: the page reads the year only when shown, once per year', async (t) => {
  asOwner();
  const calls: [string, Record<string, string>][] = [];
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=3',
    mocks: mocked(PAYROLL_YEAR_CA, calls),
  });
  try {
    await settle(8);
    t.deepEqual(
      names(calls),
      ['deposit-schedule', 'form-941', 'payroll-liabilities'],
      'the quarter: its three views, not the year’s'
    );
    t.equal(page.byTest('payroll-year-sheet').length, 0, 'no year sheet');
    t.equal(
      // Task ga4 (Product/UX ask 4 S3-1): Quarter / Year are Tabs.
      page.one('payroll-taxes-part-quarter')?.props['aria-selected'],
      true,
      'Quarter chosen'
    );
    calls.length = 0;
    await page.click('payroll-taxes-part-year');
    await settle(8);
    t.deepEqual(page.route().query, {
      year: '2026',
      quarter: '3',
      part: 'year',
    });
    t.deepEqual(
      calls,
      [
        ['form-940', { year: '2026' }],
        ['w2-totals', { year: '2026' }],
      ],
      'the year: its two views once, by year alone'
    );
    t.equal(page.byTest('payroll-year-sheet').length, 1, 'the year sheet');
    t.equal(page.byTest('payroll-taxes-sheet').length, 0, 'not the quarter’s');
    t.ok(
      !allNodes(page.root).some(
        (n) => n.tag === 'select' && n.props.id === 'payroll-taxes-quarter'
      ),
      'no quarter select for the year'
    );
    t.equal(
      page.text('payroll-taxes-preview'),
      words('en')['payrollTaxes.previewYear'],
      'the preview names Form 940 and the W-3'
    );
    calls.length = 0;
    await page.push('/payroll-taxes?year=2026&quarter=1&part=year');
    await settle(8);
    t.deepEqual(calls, [], 'a quarter change: the year not read again');
    await page.push('/payroll-taxes?year=2025&quarter=1&part=year');
    await settle(8);
    t.deepEqual(
      calls,
      [
        ['form-940', { year: '2025' }],
        ['w2-totals', { year: '2025' }],
      ],
      'another year: read once'
    );
    calls.length = 0;
    await page.click('payroll-taxes-part-quarter');
    await settle(8);
    t.equal(page.route().query.part, undefined, 'back to the quarter');
    t.deepEqual(
      names(calls),
      ['deposit-schedule', 'form-941', 'payroll-liabilities'],
      'the quarter’s views'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('r150 j: CSV and print as the quarter’s', async (t) => {
  asOwner();
  const calls: [string, Record<string, string>][] = [];
  const csv: [string, string][] = [];
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&quarter=4&part=year',
    mocks: mocked(PAYROLL_YEAR_CA, calls, { csv }),
  });
  try {
    await settle(8);
    await page.click('csv');
    await settle(4);
    t.equal(csv.length, 1, 'one download');
    t.equal(csv[0]?.[0], payrollYearCsv(PAYROLL_YEAR_CA), 'the year’s CSV');
    t.equal(csv[0]?.[1], 'Payroll-taxes-2026-year.csv', 'its name');
    const sheet = page.one('payroll-year-sheet');
    t.ok(
      String(sheet?.props.class).split(/\s+/).includes('payroll-taxes-sheet'),
      'printed by the quarter’s rule (the same class)'
    );
    t.ok(
      allNodes(sheet as TestNode).some(
        (n) =>
          String(n.props.class ?? '').includes('tax-print-only') &&
          flat(n) === words('en')['payrollTaxes.previewYear']
      ),
      'the print headed by the year’s preview'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('r150 k: a nonprofit: the no-FUTA words once, its W-3 still shown', async (t) => {
  asOwner('en', { reportingPack: 'us-nonprofit' });
  const calls: [string, Record<string, string>][] = [];
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&part=year',
    mocks: mocked(PAYROLL_YEAR_NONPROFIT, calls),
  });
  try {
    await settle(8);
    t.equal(page.byTest('payroll-taxes-no-futa').length, 1, 'r102b’s words');
    t.equal(page.byTest('payroll-year-940').length, 0, 'no Form 940');
    t.equal(page.byTest('payroll-year-deposits').length, 0, 'no deposits');
    t.equal(page.byTest('payroll-year-no-940').length, 0, 'said once only');
    t.equal(page.byTest('payroll-year-w3').length, 1, 'the W-3 shows');
  } finally {
    page.unmount();
  }
  const s = await sheetOf(PAYROLL_YEAR_NONPROFIT);
  try {
    t.equal(
      s.text('payroll-year-no-940'),
      words('en')['payrollTaxes.f940.noAccount'],
      'off the nonprofit chart: no FUTA Payable account, said'
    );
  } finally {
    s.m.unmount();
  }
  t.end();
});

test('r150 l: 2027 refused in words', async (t) => {
  asOwner();
  const calls: [string, Record<string, string>][] = [];
  const refuse = new ApiError(400, 'VALIDATION_ERROR', 'no rates', {
    reason: 'PAYROLL_YEAR_UNKNOWN',
  } as Any);
  const page = await mountPage(PAGE, {
    route: '/payroll-taxes?year=2026&part=year',
    mocks: mocked(PAYROLL_YEAR_CA, calls, { refuse }),
  });
  try {
    await settle(8);
    t.equal(
      page.text('payroll-taxes-refused'),
      words('en')['payrollTaxes.refused.year'],
      'the year’s rates not in Pacioli'
    );
    t.equal(page.byTest('payroll-year-sheet').length, 0, 'no sheet');
  } finally {
    page.unmount();
  }
  t.end();
});

test('r150b m: the lib: coded notes placed, ties in box order, nothing due', (t) => {
  const f = PAYROLL_YEAR_CA.form940;
  t.deepEqual(
    f.noteCodes!.map((c) => c.code),
    [
      'f940_lines_4_5',
      'f940_lines_9_10',
      'f940_credit_reduction',
      'holidays_unknown',
    ],
    'the sample’s codes, as core r105 gives them'
  );
  t.deepEqual(
    shownNotes(f.notes, f.noteCodes, 'form').map((n) => [n.place, n.code]),
    [
      ['scheduleA', 'f940_credit_reduction'],
      ['due', 'holidays_unknown'],
    ],
    'lines 4/5 and 9/10 already said; the credit reduction by Schedule A; the holidays by Due'
  );
  t.deepEqual(
    shownNotes(
      ['a', 'b', 'c', 'd'],
      [
        {
          code: 'f940_early_deposits',
          params: { amount: '300.00', before: '2026-01-01' },
        },
        {
          code: 'f940_earlier_year_first',
          params: { year: 2025, shortfall: '12.00', took: '12.00' },
        },
        { code: 'something_new', params: {} },
        { code: 'f940_part5_blank', params: { over: '500' } },
      ],
      'form'
    ).map((n) => [n.place, n.code, n.text]),
    [
      ['line13', 'f940_early_deposits', 'a'],
      ['line13', 'f940_earlier_year_first', 'b'],
      ['form', null, 'c'],
    ],
    'line 13’s two notes beside it; an unknown code in English under the form; Part 5 blank not repeated'
  );
  t.deepEqual(
    shownNotes(['x'], undefined, 'w3').map((n) => [n.place, n.code]),
    [['w3', null]],
    'a note with no code: in English, under its table'
  );
  t.deepEqual(
    shownNotes(
      PAYROLL_YEAR_CA.w2Totals.notes,
      PAYROLL_YEAR_CA.w2Totals.noteCodes,
      'w3'
    ),
    [],
    'the W-2 notes the sheet already says'
  );
  t.ok(
    [...NOTES_SAID].every((c) => !(c in NOTE_PLACES)),
    'a note is either said already or placed, not both'
  );
  for (const lang of LANGS)
    t.deepEqual(
      Object.keys(NOTE_PLACES).filter((c) =>
        // ui r185 (words-r185 W1): the earlier year's note is its sentences.
        c === 'f940_earlier_year_first'
          ? !['form', 'formPaid', 'took', 'tookRest', 'rest', 'outside'].every(
              (k) => words(lang)[`payrollTaxes.f940Year.${k}`]
            )
          : !words(lang)[`payrollTaxes.note.${c}`]
      ),
      [],
      `${lang}: every placed code has words`
    );
  t.deepEqual(
    w3TiesInOrder(PAYROLL_YEAR_CA.w2Totals.ties).map((x) => x.tie),
    [
      'box_1',
      'box_2',
      'box_2_runs',
      'box_3',
      'box_4',
      'box_5',
      'box_6',
      'box_7',
    ],
    'the W-3 ties by box, box 2’s runs after box 2'
  );
  const q = (liability: string, carriedIn: string, paid: string) =>
    nothingDue({
      ...PAYROLL_YEAR_CA.form940.quarters[0],
      liability,
      carriedIn,
      paid,
    });
  t.deepEqual(
    [
      q('0.00', '0.00', '0.00'),
      q('0.00', '210.00', '0.00'),
      q('18.00', '0.00', '0.00'),
      q('0.00', '0.00', '5.00'),
    ],
    [true, false, false, false],
    'nothing due: no liability, nothing carried in, nothing paid'
  );
  t.end();
});

test('r150b n: Product/UX r150 on the sheet', async (t) => {
  const li = (n: TestNode | null) =>
    allNodes(n as TestNode).find(
      (x) => x.props['data-test'] === 'payroll-year-note'
    );
  let s = await sheetOf(PAYROLL_YEAR_LATE);
  try {
    const heads = allNodes(s.one('payroll-year-deposit-table') as TestNode)
      .filter((n) => n.tag === 'th' && n.props.scope === 'col')
      .map(flat);
    t.equal(
      heads.indexOf(words('en')['payrollTaxes.col.state']),
      1,
      'the status column second, visible at 390 (S3-1)'
    );
    const q2 = s.byTest('payroll-year-deposit')[1];
    t.equal(
      q2.props['data-status'],
      'nothing',
      'Q2: no liability, nothing carried, nothing paid'
    );
    t.ok(
      flat(q2).includes(words('en')['payrollTaxes.f940.nothingDue']) &&
        flat(
          allNodes(q2).find((n) => n.props['data-test'] === 'payroll-year-due')
        ) === '—',
      '“Nothing due”, with no due date (S3-2)'
    );
    t.equal(
      s.byTest('payroll-year-deposit')[2].props['data-status'],
      'carried',
      'Q3’s 18.00: carried'
    );
    t.ok(
      s
        .text('payroll-year-unallocated')
        .includes(words('en')['payrollTaxes.f940.unallocatedDo']) &&
        !/needs each run’s one state/.test(s.text('payroll-year-unallocated')),
      'the runs not given a state: what to do (S3-4)'
    );
  } finally {
    s.m.unmount();
  }
  for (const [lang, pct] of [
    ['en', '1.5%'],
    ['vi', '1,5%'],
    ['pl', '1,5%'],
  ] as const) {
    s = await sheetOf(PAYROLL_YEAR_CA, lang);
    try {
      t.ok(
        s.text('payroll-year-schedule-a').includes(`× ${pct} =`),
        `${lang}: the rate ${pct} (S4)`
      );
      const sched = s.one('payroll-year-notes-schedule-a');
      const dep = s.one('payroll-year-notes-deposits');
      const m = words(lang);
      t.ok(
        li(sched)?.props['data-code'] === 'f940_credit_reduction' &&
          li(sched)?.props.lang === undefined &&
          flat(sched) ===
            m['payrollTaxes.note.f940_credit_reduction']
              .replace('{rates}', `CA ${pct}`)
              .replace('{year}', '2026'),
        `${lang}: the credit reduction’s source by Schedule A, in ${lang} (S3-3)`
      );
      t.ok(
        li(dep)?.props['data-code'] === 'holidays_unknown' &&
          li(dep)?.props.lang === undefined &&
          flat(dep) ===
            m['payrollTaxes.note.holidays_unknown'].replace('{years}', '2027'),
        `${lang}: the 2027 holiday caveat by the due dates, in ${lang} (S3-3)`
      );
      t.equal(
        s.byTest('payroll-year-notes-form').length,
        0,
        `${lang}: nothing else for the form`
      );
      t.equal(
        s.byTest('payroll-year-notes-w3').length,
        0,
        `${lang}: the W-2 notes already said`
      );
      t.notOk(
        /Lines 4 and 5 need/.test(s.all()),
        `${lang}: lines 4/5’s note not repeated`
      );
      t.deepEqual(
        s
          .where('data-tie', 'box_1')
          .concat(
            ...[
              'box_2',
              'box_2_runs',
              'box_3',
              'box_4',
              'box_5',
              'box_6',
              'box_7',
            ].map((k) => s.where('data-tie', k))
          )
          .filter((n) => n.tag === 'li').length,
        8,
        `${lang}: eight W-3 ties`
      );
    } finally {
      s.m.unmount();
    }
  }
  const order = await sheetOf(PAYROLL_YEAR_CA);
  try {
    const ties = allNodes(order.one('payroll-year-w3') as TestNode)
      .filter((n) => n.tag === 'li' && n.props['data-tie'])
      .map((n) => n.props['data-tie']);
    t.deepEqual(
      ties,
      [
        'box_1',
        'box_2',
        'box_2_runs',
        'box_3',
        'box_4',
        'box_5',
        'box_6',
        'box_7',
      ],
      'the W-3 ties in box order on the sheet (S4)'
    );
  } finally {
    order.m.unmount();
  }
  // core r105's line 13 notes (r67b R1 and P2) and codes the page lacks.
  const extra = {
    ...PAYROLL_YEAR_CA,
    form940: {
      ...PAYROLL_YEAR_CA.form940,
      notes: [
        ...PAYROLL_YEAR_CA.form940.notes,
        'early (English)',
        'earlier (English)',
        'A new note.',
      ],
      noteCodes: [
        ...PAYROLL_YEAR_CA.form940.noteCodes!,
        {
          code: 'f940_early_deposits',
          params: { amount: '300.00', before: '2026-01-01' },
        },
        {
          code: 'f940_earlier_year_first',
          params: { year: 2025, shortfall: '12.00', took: '12.00' },
        },
        { code: 'something_new', params: {} },
      ],
    },
    w2Totals: {
      ...PAYROLL_YEAR_CA.w2Totals,
      notes: ['runs (English)', 'A new W-2 note.'],
      noteCodes: [
        {
          code: 'w2_runs_without_totals',
          params: { kept: 1, total: 3, without: ['PRUN-A', 'PRUN-B'] },
        },
        { code: 'w2_something_new', params: {} },
      ],
    },
  };
  s = await sheetOf(extra, 'pl');
  try {
    const m = words('pl');
    const row13 = s.where('data-line', '13')[0];
    const by13 = allNodes(row13).filter(
      (n) => n.props['data-test'] === 'payroll-year-note'
    );
    t.deepEqual(
      by13.map((n) => [n.props['data-code'], n.props.lang]),
      [
        ['f940_early_deposits', undefined],
        ['f940_earlier_year_first', undefined],
      ],
      'line 13’s two notes beside line 13, in Polish'
    );
    t.ok(
      flat(by13[0]).startsWith(
        m['payrollTaxes.note.f940_early_deposits'].split('{')[0]
      ) &&
        /300,00/.test(flat(by13[0])) &&
        /01\.01\.2026/.test(flat(by13[0])),
      'the deposit before January 1: its amount and day, the Polish way'
    );
    t.ok(
      /2025/.test(flat(by13[1])) &&
        /12,00/.test(flat(by13[1])) &&
        !/\{/.test(flat(by13[1])),
      'the earlier year’s shortfall: year and amounts filled'
    );
    const form = s.one('payroll-year-notes-form');
    t.ok(
      flat(form) === 'A new note.' &&
        li(form)?.props.lang === 'en' &&
        li(form)?.props['data-code'] === '',
      'a code the page has no words for: in English (lang en) under the form'
    );
    const w3 = allNodes(s.one('payroll-year-notes-w3') as TestNode).filter(
      (n) => n.props['data-test'] === 'payroll-year-note'
    );
    t.deepEqual(
      w3.map((n) => [n.props['data-code'], n.props.lang]),
      [
        ['w2_runs_without_totals', undefined],
        ['', 'en'],
      ],
      'the W-2 notes under the W-3: the coded one in Polish, the new one in English'
    );
    t.ok(
      /PRUN-A, PRUN-B/.test(flat(w3[0])) &&
        /\b1\b/.test(flat(w3[0])) &&
        /\b3\b/.test(flat(w3[0])),
      'the runs without totals named, with their count'
    );
  } finally {
    s.m.unmount();
  }
  // Ortiz Studio's Q4 (Product/UX S3-2): due 2027-02-01, nothing owed or paid.
  const quiet = {
    ...PAYROLL_YEAR_LATE,
    form940: {
      ...PAYROLL_YEAR_LATE.form940,
      quarters: PAYROLL_YEAR_LATE.form940.quarters.map((q) =>
        q.quarter.endsWith('Q4')
          ? {
              ...q,
              liability: '0.00',
              carriedIn: '0.00',
              amountDue: '0.00',
              paid: '0.00',
              status: 'paid' as const,
            }
          : q
      ),
    },
  };
  s = await sheetOf(quiet);
  try {
    const q4 = s.byTest('payroll-year-deposit')[3];
    t.ok(
      q4.props['data-status'] === 'nothing' &&
        flat(
          allNodes(q4).find((n) => n.props['data-test'] === 'payroll-year-due')
        ) === '—' &&
        !/2027/.test(flat(q4)) &&
        !flat(q4).includes(words('en')['payrollTaxes.status.paid']),
      'a zero Q4 with a due date: “Nothing due”, no date, not “Paid on time”'
    );
  } finally {
    s.m.unmount();
  }
  s = await sheetOf(PAYROLL_YEAR_NONPROFIT, 'en', true);
  try {
    t.notOk(
      ['form', 'schedule-a', 'deposits'].some(
        (k) => s.byTest(`payroll-year-notes-${k}`).length
      ),
      'a nonprofit: the 501(c)(3) note not repeated'
    );
  } finally {
    s.m.unmount();
  }
  t.end();
});

test('ui r185 (Product/UX core r111 S3, words-r185 W1 and W1b): the earlier year’s note in its sentences, by what went to it; a deposit that went to an earlier year, under its quarter', async (t) => {
  const { translate } = await import('../src/lib/i18n');
  const { amt } = await import('../src/lib/format');
  const f = PAYROLL_YEAR_CA.form940;
  const params = (o: Record<string, string>) => ({
    year: 2025,
    form: '432.00',
    shortfall: '12.00',
    paid: '0.00',
    due: '2026-01-31',
    took: '0.00',
    rest: '0.00',
    ...o,
  });
  const cases: [string, Record<string, string>, string[]][] = [
    ['took only', { took: '360.00' }, ['form', 'took', 'outside']],
    [
      'paid by the due date, took and the rest',
      { paid: '100.00', took: '200.00', rest: '160.00' },
      ['formPaid', 'tookRest', 'outside'],
    ],
    ['the rest only', { rest: '50.00' }, ['form', 'rest', 'outside']],
    ['nothing went to it', {}, []],
  ];
  for (const lang of LANGS)
    for (const [what, o, keys] of cases) {
      const q = params(o);
      const year = {
        ...PAYROLL_YEAR_CA,
        form940: {
          ...f,
          notes: [...f.notes, 'VIEW ENGLISH ONE'],
          noteCodes: [
            ...(f.noteCodes ?? []),
            { code: 'f940_earlier_year_first', params: q },
          ],
          quarters: f.quarters.map((x, i) =>
            i === 1
              ? {
                  ...x,
                  notes: ['VIEW ENGLISH QUARTER'],
                  noteCodes: [
                    {
                      code: 'f940_deposit_to_earlier_year',
                      params: {
                        amount: '360.00',
                        date: '2026-04-30',
                        year: 2025,
                      },
                    },
                  ],
                }
              : x
          ),
        },
      };
      const s = await sheetOf(year, lang);
      try {
        const money = (v: string) => amt(v, 'USD');
        const vars = {
          year: '2025',
          form: money(q.form),
          shortfall: money(q.shortfall),
          paid: money(q.paid),
          due: q.due,
          took: money(q.took),
          rest: money(q.rest),
          total: money('360.00'),
          from: f.from,
          thisYear: String(f.year),
        };
        const note = s.where('data-code', 'f940_earlier_year_first')[0];
        t.deepEqual(
          [flat(note), note?.props.lang],
          keys.length
            ? [
                keys
                  .map((k) =>
                    translate(lang, `payrollTaxes.f940Year.${k}`, vars)
                  )
                  .join(' '),
                undefined,
              ]
            : ['VIEW ENGLISH ONE', 'en'],
          `${lang}, ${what}: ${keys.join(' + ') || 'the view’s English'}`
        );
        const order = allNodes(s.one('payroll-year-deposit-table')!)
          .map((n) => n.props['data-test'])
          .filter((x) =>
            /^payroll-year-deposit(-note)?$/.test(String(x ?? ''))
          );
        const row = s.one('payroll-year-deposit-note');
        const cell = row ? allNodes(row).find((n) => n.tag === 'td') : null;
        t.deepEqual(
          [order, flat(row), cell?.props.lang, cell?.props.colspan],
          [
            [
              'payroll-year-deposit',
              'payroll-year-deposit',
              'payroll-year-deposit-note',
              'payroll-year-deposit',
              'payroll-year-deposit',
            ],
            translate(lang, 'payrollTaxes.note.f940_deposit_to_earlier_year', {
              amount: money('360.00'),
              date: '2026-04-30',
              year: '2025',
            }),
            undefined,
            '6',
          ],
          `${lang}, ${what}: Q2’s deposit to 2025, under Q2, across the table`
        );
      } finally {
        s.m.unmount();
      }
    }
  t.end();
});

test('r150: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  if (savedHolder === undefined) delete process.env.REALTIMEX_PTY_HOLDER_DIR;
  else process.env.REALTIMEX_PTY_HOLDER_DIR = savedHolder;
  fs.rmSync(holder, { recursive: true, force: true });
  t.end();
});
