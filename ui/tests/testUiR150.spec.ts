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
  creditReductionShort,
  FORM_940_LINES,
  FORM_940_PART5,
  payrollYearCsv,
  payrollYearFileName,
  w3TieBox,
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
    where: (k: string, v: unknown) => all().filter((n) => n.props[k] === v),
    all: () => flat(m.root),
  };
}

/* ------------------------------------------------------------------ */

test('r150 a: the likeliest tie: FUTA Payable short by exactly line 11', (t) => {
  t.equal(
    creditReductionShort(PAYROLL_YEAR_CA.form940),
    PAYROLL_YEAR_CA.form940.lines!['11'],
    'California at 0.6% only: the credit reduction is the amount to accrue'
  );
  t.equal(
    creditReductionShort(PAYROLL_YEAR_LATE.form940),
    '2100.00',
    'the late year too: short by its line 11'
  );
  const paid = {
    ...PAYROLL_YEAR_CA.form940,
    ties: PAYROLL_YEAR_CA.form940.ties.map((x) =>
      x.tie === 'futa_account' ? { ...x, ok: true, difference: '0.00' } : x
    ),
  };
  t.equal(creditReductionShort(paid), null, 'a clean tie: nothing to accrue');
  const other = {
    ...PAYROLL_YEAR_CA.form940,
    ties: PAYROLL_YEAR_CA.form940.ties.map((x) =>
      x.tie === 'futa_account' ? { ...x, difference: '-10.00' } : x
    ),
  };
  t.equal(
    creditReductionShort(other),
    null,
    'short by something else: not called the credit reduction'
  );
  const over = {
    ...PAYROLL_YEAR_CA.form940,
    ties: PAYROLL_YEAR_CA.form940.ties.map((x) =>
      x.tie === 'futa_account'
        ? { ...x, difference: PAYROLL_YEAR_CA.form940.lines!['11'] }
        : x
    ),
  };
  t.equal(creditReductionShort(over), null, 'over by line 11 is not short');
  t.equal(
    creditReductionShort(PAYROLL_YEAR_NONPROFIT.form940),
    null,
    'no Form 940: nothing'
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
    rows.includes('4,') && rows.includes('5,'),
    'lines 4 and 5: empty, never 0'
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
  t.ok(rows.includes('c,'), 'box c not known: empty');
  t.ok(
    rows.some((r) => r.startsWith('state,CA,')),
    'the W-3’s state row'
  );
  t.notOk(/employee/i.test(csv), 'no employee column or row');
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
    /^payrollTaxes\.(f940\.|w3\.|part\.|yearHeading$|previewYear$|status\.carried$)/.test(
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
          line(l).includes(m['payrollTaxes.f940.notInBooks']),
          `${lang}: line ${l} says it needs each employee’s year`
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
      /PRUN-2026-08-y26-1 \(CA, NV\)/.test(states),
      'the states tie names the run and its states'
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
      page.one('payroll-taxes-part-quarter')?.props['aria-pressed'],
      'true',
      'Quarter pressed'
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

test('r150: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  if (savedHolder === undefined) delete process.env.REALTIMEX_PTY_HOLDER_DIR;
  else process.env.REALTIMEX_PTY_HOLDER_DIR = savedHolder;
  fs.rmSync(holder, { recursive: true, force: true });
  t.end();
});
