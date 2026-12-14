/**
 * issue 102 (ui r159, words-r159 and Product/UX's answer): the Form 1120
 * page, on the view `GET /api/view/form-1120-summary`
 * (get_form_1120_summary), the server mocked, on synthetic summaries only
 * (ui/gallery/sample/form1120.ts, answered by the view itself for a
 * synthetic C corporation; shared rule 9: every token a stand-in).
 * - Product/UX's condition: while `complete` is false the tie says line 28
 *   isn't final, never "Every difference is explained";
 * - S3-1: a company of another type on the tax year's last day: its type,
 *   its return (Schedule C linked), and Settings; the day once the
 *   details carry onDay (core2 r148);
 * - S3-2: never a signed amount in words (line 28, M-1, M-2);
 * - S3-3: what isn't line 14 named in its heading; M-2's paid from last
 *   year with its note;
 * - Q2/Q3: the years (this year back to 2025, the refusals in words); the
 *   tax depreciation in the address, so the CSV and Print carry it, and
 *   the way back to the books';
 * - the short year, no tax account, page 1 glossed in vi and pl;
 * - Print (the browser's), the link in Reports for a US C corporation
 *   only, a viewer reads it; the words in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Form1120 } from '../src/lib/form1120';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  FORM_1120_CORP,
  FORM_1120_NOT_FINAL,
  FORM_1120_TAX_DEPRECIATION,
} from '../gallery/sample/form1120';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Form1120.vue');
const SHEET = path.join(src, 'components/Form1120Sheet.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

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
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(
  lang: Lang = 'en',
  country = 'United States',
  organizationType: string | null = 'c-corp'
) {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample US (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample US',
      currency: 'USD',
      country,
      organizationType,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
/** en's words with their {placeholders} filled. */
const w = (key: string, vars: Record<string, string | number> = {}) =>
  en()[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const byTest = (root: TestNode | null | undefined, id: string) =>
  root ? allNodes(root).find((n) => n.props['data-test'] === id) : undefined;
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
function mocks(answer: (query: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
/** The view's refusals, as core2 r139e/r148 answer them. */
const typeRefusal = (organizationType: string | null, onDay?: string) =>
  new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'Form 1120 is for a US C corporation.',
    {
      reason: 'FORM_1120_NOT_A_C_CORPORATION',
      organizationType,
      countryCode: 'us',
      ...(onDay ? { onDay } : {}),
    }
  );
const yearRefusal = (years?: string[]) =>
  new ApiError(400, 'VALIDATION_ERROR', 'taxYear: not in the table', {
    field: 'taxYear',
    ...(years ? { years } : {}),
  });
/** 2025: the corporation (with tax depreciation: that one); else refused. */
const answer = (q: Record<string, unknown>) =>
  q.taxYear === '2023'
    ? yearRefusal()
    : q.taxYear !== '2025'
    ? yearRefusal(['2025'])
    : q.format === 'csv'
    ? { form1120: { csv: 'key,value,source,note\nstatus,Preview\n' } }
    : {
        form1120: q.taxDepreciation
          ? FORM_1120_TAX_DEPRECIATION
          : FORM_1120_CORP,
      };

async function money() {
  const fmt = await import('../src/lib/format');
  return (v: string) => fmt.amt(v, 'USD');
}
async function sheet(
  f: Form1120 = FORM_1120_CORP,
  lang: Lang = 'en',
  route = '/form-1120?taxYear=2025'
) {
  asOwner(lang);
  return mountPage(SHEET, { props: { f }, mocks: mocks(() => ({})), route });
}
const lineRow = (root: TestNode, line: string) =>
  allNodes(byTest(root, 'form-1120-page1')!).find(
    (n) => n.tag === 'tr' && n.props['data-line'] === line
  );
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel || typeof sel.props.onChange !== 'function')
    throw new Error(`no select #${id}`);
  (sel.props.onChange as (e: unknown) => void)({ target: { value } });
  await settle(4);
}

test('ui r159 1: the helpers: the year, the years, the refusals, the way of a difference, who sees it', async (t) => {
  const l = await import('../src/lib/form1120');
  t.deepEqual(
    [
      l.form1120YearOf(undefined, '2026-12-10'),
      l.form1120YearOf(undefined, '2025-06-01'),
      l.form1120YearOf('2024', '2026-12-10'),
      l.form1120YearOf('20x5', '2028-01-01'),
      l.form1120Years('2026-12-10', '2025'),
      l.form1120Years('2026-12-10', '2027'),
    ],
    [
      '2025',
      '2025',
      '2024',
      // Task vp1: never after the table's last year (no 2027 form).
      '2025',
      ['2026', '2025'],
      ['2027', '2026', '2025'],
    ],
    'Schedule C’s way (Q2): the latest ended year, never before 2025; this year back to 2025'
  );
  // Task vp1 (issue 154, Product/UX ga4 ask 4 S4-2): 1 January 2027 opens
  // on 2025, the last year with a form, not 2026 (none yet).
  t.deepEqual(
    [
      l.form1120YearOf(undefined, '2027-01-01'),
      l.form1120YearOf(undefined, '2026-01-01'),
      l.form1120YearOf('2026', '2027-01-01'),
      l.form1120Years('2027-01-01', l.form1120YearOf(undefined, '2027-01-01')),
    ],
    ['2025', '2025', '2026', ['2027', '2026', '2025']],
    'task vp1: the default year stays within the table; an address’s year and the list are kept'
  );
  // The UI's last year is the server's, for each of the three forms.
  const { FORM_1120_YEARS } = await import('../../regional/forms/usForm1120');
  const { FORM_1120S_YEARS } = await import(
    '../../regional/forms/usForm1120S'
  );
  const { FORM_1065_YEARS } = await import('../../regional/forms/usForm1065');
  t.deepEqual(
    [FORM_1120_YEARS, FORM_1120S_YEARS, FORM_1065_YEARS].map((ys) =>
      Math.max(...ys.map((y) => y.year))
    ),
    [l.FORM_1120_LAST_YEAR, l.FORM_1120_LAST_YEAR, l.FORM_1120_LAST_YEAR],
    'task vp1: FORM_1120_LAST_YEAR is the last year of the server’s 1120, 1120-S and 1065 tables'
  );
  t.deepEqual(
    [
      l.form1120Query('2025', null),
      l.form1120Query('2025', '7000.00'),
      l.taxDepreciationOf('7,000.00'),
      l.taxDepreciationOf('-5'),
      l.form1120FileName({ taxYear: '2025' }),
    ],
    [
      { taxYear: '2025' },
      { taxYear: '2025', taxDepreciation: '7000.00' },
      '7000.00',
      null,
      'form-1120-2025-preview.csv',
    ],
    'the tax depreciation: a plain amount in the query, or nothing'
  );
  t.deepEqual(
    [
      l.form1120Refusal(typeRefusal('s-corp'), '2025'),
      l.form1120Refusal(typeRefusal('s-corp', '2025-12-31'), '2025'),
      l.form1120Refusal(yearRefusal(['2025']), '2026'),
      l.form1120Refusal(yearRefusal(['2025']), '2024'),
      l.form1120Refusal(yearRefusal(), '2023'),
      l.form1120Refusal(new ApiError(500, 'INTERNAL', 'x', null), '2025'),
    ],
    [
      { kind: 'type', type: 's-corp', onDay: null },
      { kind: 'type', type: 's-corp', onDay: '2025-12-31' },
      { kind: 'later', years: ['2025'] },
      { kind: 'earlier', years: ['2025'] },
      { kind: 'noFiscalYear' },
      null,
    ],
    'the refusals: the type (with its day once core2 r148 gives it), a year after or before the table, no fiscal year; anything else an error'
  );
  t.deepEqual(
    [
      l.missBy('139930.00', '140680.00'),
      l.missBy('100.10', '100.00'),
      l.missBy('5.00', '5'),
      l.wayOf('-2000.00'),
    ],
    [
      { way: 'less', amount: '750.00' },
      { way: 'more', amount: '0.10' },
      null,
      { way: 'less', amount: '2000.00' },
    ],
    'a difference as a way and a plain amount, in exact cents (S3-2)'
  );
  t.deepEqual(
    [
      l.isCCorporation({
        country: 'United States',
        organizationType: 'c-corp',
      }),
      l.isCCorporation({
        country: 'United States',
        organizationType: 's-corp',
      }),
      l.isCCorporation({ country: 'Vietnam', organizationType: 'c-corp' }),
      l.isCCorporation(null),
      l.returnFor('sole-proprietor'),
      l.returnFor('partnership'),
      l.returnFor(null),
    ],
    [
      true,
      false,
      false,
      false,
      { form: 'Schedule C (Form 1040)', to: '/schedule-c' },
      { form: 'Form 1065', to: '/form-1065' },
      null,
    ],
    'a US C corporation only; each other type’s return'
  );
});

test('ui r159 2: the sheet: page 1 by line with its accounts, the tie, the schedules, estimated tax, the preparer', async (t) => {
  const usd = await money();
  const s = await sheet();
  const value = (line: string) =>
    flat(byTest(lineRow(s.root, line), 'value') as TestNode);
  t.deepEqual(
    [value('1a'), value('13'), value('27'), value('28')],
    [usd('250000.00'), usd('80000.00'), usd('109320.00'), usd('140680.00')],
    'page 1 by line, as the view gives it'
  );
  t.equal(
    allNodes(lineRow(s.root, '1a')!).find((n) => n.props.lang === 'en')?.props
      .lang,
    'en',
    'the label as printed, marked English'
  );
  t.notOk(
    byTest(lineRow(s.root, '1a'), 'gloss'),
    'en: no gloss under the label'
  );
  t.ok(
    byTest(lineRow(s.root, '29a'), 'listed'),
    'a line for the preparer: no amount'
  );
  t.notOk(s.one('form-1120-meals'), 'no meals: no meals line');
  t.equal(
    s.text('form-1120-ties'),
    en()['f1120.ties'],
    'complete and tied: every difference explained'
  );
  t.ok(
    flat(byTest(s.root, 'form-1120-tie')).includes(
      w('f1120.diff.outside', {
        account: 'Entertainment Expenses',
        amount: usd('3000.00'),
      })
    ),
    'each difference named'
  );
  t.equal(
    s.text('form-1120-m1-tie'),
    en()['f1120.m1Ties'],
    'M-1 line 10 equals line 28'
  );
  t.equal(
    s.text('form-1120-m2-tie'),
    en()['f1120.m2Ties'],
    'M-2 line 8 equals L line 25'
  );
  t.ok(
    flat(byTest(s.root, 'form-1120-m2-items')).includes('JV-1010'),
    'the dividend on M-2 with its entry'
  );
  t.deepEqual(
    [
      flat(s.one('form-1120-payments')).includes(w('f1120.afterFourth')) ||
        flat(s.one('form-1120-payments')).includes(
          w('f1120.installmentN', { n: 4 })
        ),
      s.text('form-1120-et-total'),
    ],
    [true, w('f1120.estimatedTotal', { amount: usd('18000.00') })],
    'the payments with their installments, and line 14’s total'
  );
  const inst2 = allNodes(s.one('form-1120-installments')!).find(
    (n) => n.props['data-installment'] === 2
  );
  const fmt = await import('../src/lib/format');
  t.ok(
    flat(inst2).includes(
      w('f1120.movedFrom', { printed: fmt.day('2025-06-15') })
    ),
    'an installment moved past a weekend says the printed day'
  );
  t.ok(
    allNodes(s.one('form-1120-preparer')!).some(
      (n) => n.props['data-item'] === 'form-4562'
    ) &&
      flat(s.one('form-1120-preparer')).includes(
        en()['f1120.preparer.form-4562']
      ),
    'what the preparer decides, by name'
  );
  // issue 143 (PRODUCTUX-1 S3-3): print says which in all three cases.
  t.deepEqual(
    [
      flat(s.one('form-1120-tax-depreciation')),
      s.one('form-1120-tax-depreciation')?.props.class,
    ],
    [
      w('f1120.taxDepreciationNone', { year: '2025' }),
      'form-1120-print-only text-sm',
    ],
    'nothing given or saved: on paper, the books’ depreciation'
  );
  t.notOk(
    s.one('form-1120-not-final') ||
      s.one('form-1120-short-year') ||
      s.one('form-1120-no-tax-account'),
    'none of the other states'
  );
  s.unmount();
});

test('ui r159 3 (Product/UX condition): an account on no line: Not final, the tie note, never “explained”', async (t) => {
  const usd = await money();
  const s = await sheet(FORM_1120_NOT_FINAL);
  t.equal(FORM_1120_NOT_FINAL.tie.ties, true, 'the view’s tie adds up…');
  t.equal(FORM_1120_NOT_FINAL.complete, false, '…but it isn’t complete');
  const ties = s.one('form-1120-ties');
  t.deepEqual(
    [s.text('form-1120-ties'), ties?.props['data-ties']],
    [en()['f1120.tieNotFinal'], 'not-final'],
    'the tie says line 28 isn’t final'
  );
  t.notOk(
    flat(s.root).includes(en()['f1120.ties']),
    'never “Every difference is explained.”'
  );
  t.ok(
    flat(s.one('form-1120-not-final')).includes(en()['f1120.notFinal']) &&
      flat(s.one('form-1120-not-final')).includes(
        w('f1120.notFinalWhy', { n: 1 })
      ),
    'the Not final badge and why, on top'
  );
  t.ok(
    flat(s.one('form-1120-unmapped')).includes('Synthetic Puzzle Costs'),
    'the account on no line, listed'
  );
  t.equal(
    String(s.one('form-1120-unmapped')?.props.tabindex),
    '-1',
    'the list takes the focus'
  );
  t.ok(
    s
      .text('form-1120-m1-tie')
      .startsWith(w('f1120.m1Miss.less', { amount: usd('750.00') })) &&
      s.one('form-1120-m1-unmapped'),
    'M-1: 750.00 less, never −750.00, and why (S3-2)'
  );
  t.notOk(
    /[-−]\s?\$?750/.test(flat(s.root)),
    'no signed amount anywhere in the words'
  );
  s.unmount();
});

test('ui r159 3b (hash routing): the Not final buttons keep the owner on the page: a click scrolls to the list and focuses it', async (t) => {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) => ({
      scrollIntoView: () => calls.push(`scroll ${id}`),
      focus: () => calls.push(`focus ${id}`),
    }),
  };
  try {
    const s = await sheet(FORM_1120_NOT_FINAL);
    t.notOk(
      allNodes(s.root).some(
        (n) => n.tag === 'a' && String(n.props.href ?? '').startsWith('#')
      ),
      'no “#” link: the app routes by the “#”'
    );
    for (const where of ['form-1120-not-final', 'form-1120-ties']) {
      const btn = allNodes(s.one(where)!).find((n) => n.tag === 'button');
      calls.length = 0;
      (btn?.props.onClick as ((e: unknown) => void) | undefined)?.({});
      t.deepEqual(
        [btn?.props.type, calls],
        ['button', ['scroll form-1120-unmapped', 'focus form-1120-unmapped']],
        `${where}: scrolls to the accounts on no line and focuses them`
      );
    }
    s.unmount();
  } finally {
    g.document = saved;
  }
});

test('ui r159 4 (S3-2): line 28 off the books: the way and a plain amount, never signed', async (t) => {
  const usd = await money();
  for (const [diff, way] of [
    ['-12.50', 'less'],
    ['12.50', 'more'],
  ] as const) {
    const s = await sheet({
      ...FORM_1120_CORP,
      tie: { ...FORM_1120_CORP.tie, ties: false, difference: diff },
    });
    t.deepEqual(
      [s.text('form-1120-ties'), s.one('form-1120-ties')?.props['data-ties']],
      [w(`f1120.tieMiss.${way}`, { amount: usd('12.50') }), 'false'],
      `${diff}: “${way} than”, with 12.50`
    );
    s.unmount();
  }
  const m2 = await sheet({
    ...FORM_1120_CORP,
    scheduleM2: {
      ...FORM_1120_CORP.scheduleM2,
      tie: {
        ...FORM_1120_CORP.scheduleM2.tie,
        line8: '127000.00',
        ties: false,
        difference: '-680.00',
      },
    },
  });
  t.equal(
    m2.text('form-1120-m2-tie'),
    w('f1120.m2Miss.less', { amount: usd('680.00') }),
    'M-2: line 8 680.00 less than L line 25'
  );
  m2.unmount();
});

test('ui r159 5 (S3-3, Q3): tax depreciation, estimated tax not counted, last year’s dividend, no tax account, a short year', async (t) => {
  const usd = await money();
  const fmt = await import('../src/lib/format');
  const dep = await sheet(
    FORM_1120_TAX_DEPRECIATION,
    'en',
    '/form-1120?taxYear=2025&taxDepreciation=7000.00'
  );
  t.equal(
    flat(dep.one('form-1120-tax-depreciation')),
    w('f1120.taxDepreciationSaved', { year: '2025', amount: usd('7000.00') }),
    'issue 143: line 20 uses the tax depreciation saved for the year, on paper'
  );
  t.notOk(
    dep.one('form-1120-books-depreciation'),
    'the way back is the card’s now (PRODUCTUX-1 Q5)'
  );
  t.ok(
    flat(dep.one('form-1120-tie')).includes(
      w('f1120.diff.depreciationMore', { amount: usd('2000.00') })
    ),
    'the depreciation difference in words: 2,000.00 more, not −2,000.00'
  );
  dep.unmount();

  const more: Form1120 = {
    ...FORM_1120_CORP,
    estimatedTax: {
      ...FORM_1120_CORP.estimatedTax,
      earlierYear: {
        payments: [
          {
            date: '2025-03-14',
            account: 'Prepaid Federal Income Tax',
            amount: '900.00',
            referenceType: 'JournalEntry',
            referenceName: 'JV-0901',
          },
        ],
        total: '900.00',
      },
      paidToExpense: [
        {
          account: 'Federal Income Tax Expense',
          amount: '400.00',
          references: ['JV-0915'],
          payments: [
            {
              date: '2025-09-15',
              amount: '400.00',
              referenceName: 'JV-0915',
            },
          ],
        },
      ],
    } as Form1120['estimatedTax'],
    scheduleM2: {
      ...FORM_1120_CORP.scheduleM2,
      paidFromLastYear: {
        payments: [
          {
            date: '2025-01-20',
            account: 'Dividends Payable',
            amount: '2500.00',
            referenceType: 'JournalEntry',
            referenceName: 'JV-0120',
          },
        ],
        total: '2500.00',
        note: 'Declared in 2024, so on 2024’s M-2.',
      },
    } as Form1120['scheduleM2'],
  };
  const m = await sheet(more);
  t.ok(
    flat(m.one('form-1120-earlier-year')).startsWith(
      en()['f1120.earlierYearTitle']
    ) && flat(m.one('form-1120-earlier-year')).includes('JV-0901'),
    'S3-3: “Paid on an earlier year’s tax: not line 14”'
  );
  t.ok(
    flat(m.one('form-1120-to-expense')).startsWith(
      en()['f1120.toExpenseTitle']
    ) &&
      flat(m.one('form-1120-to-expense')).includes(en()['f1120.toExpenseWhy']),
    'S3-3: “Paid straight to the expense: not in line 14”, and what to do'
  );
  t.ok(
    flat(m.one('form-1120-m2-last-year')).includes(
      en()['f1120.fromLastYearTitle']
    ) &&
      flat(m.one('form-1120-m2-last-year')).includes(
        'Declared in 2024, so on 2024’s M-2.'
      ),
    'S3-3: declared before this year, paid in it, with the view’s note'
  );
  t.equal(
    m.text('form-1120-et-total'),
    w('f1120.estimatedTotal', { amount: usd('18000.00') }),
    'neither is counted in line 14'
  );
  m.unmount();

  const none = await sheet({
    ...FORM_1120_CORP,
    estimatedTax: {
      ...FORM_1120_CORP.estimatedTax,
      accounts: [],
      payments: [],
      total: '0.00',
    },
  });
  t.deepEqual(
    [
      none.text('form-1120-no-tax-account'),
      !!none.one('form-1120-installments'),
      !!none.one('form-1120-et-total'),
    ],
    [en()['f1120.noTaxAccount'], false, false],
    'no tax account named: the sentence, no installments, no 0.00 total'
  );
  none.unmount();

  const short = await sheet({
    ...FORM_1120_CORP,
    fromDate: '2025-07-01',
    months: 6,
  });
  t.equal(
    short.text('form-1120-short-year'),
    w('f1120.shortYear', {
      months: 6,
      from: fmt.day('2025-07-01'),
      to: fmt.day(FORM_1120_CORP.toDate),
    }),
    'a short year: said, with its dates'
  );
  short.unmount();
});

test('ui r159 6 (Q1): page 1 and the headings glossed in vi; the labels stay as printed', async (t) => {
  const s = await sheet(FORM_1120_CORP, 'vi');
  const vi = words('vi');
  t.deepEqual(
    [
      flat(byTest(lineRow(s.root, '1a'), 'gloss')),
      flat(allNodes(lineRow(s.root, '1a')!).find((n) => n.props.lang === 'en')),
    ],
    [vi['f1120.line.1a'], 'Gross receipts or sales'],
    'the printed label in English, the session’s words under it'
  );
  for (const k of [
    'f1120.page1Title',
    'f1120.tieTitle',
    'f1120.scheduleLTitle',
    'f1120.estimatedTitle',
  ])
    t.ok(flat(s.root).includes(vi[k]), `${k} in vi`);
  s.unmount();
});

test('ui r159 7: the page: the year, the tax depreciation in the address, the preview on top, CSV and Print', async (t) => {
  asOwner();
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/form-1120?taxYear=2025',
    mocks: mocks(answer),
  });
  t.deepEqual(
    reads,
    [{ name: 'form-1120-summary', query: { taxYear: '2025' } }],
    'reads the view for the address’s year'
  );
  t.equal(
    page.text('form-1120-preview'),
    en()['scheduleC.preview'],
    'the preview sentence (Schedule C’s)'
  );
  t.ok(page.before('form-1120-preview', 'form-1120-sheet'), 'on top');
  t.ok(page.one('csv') && page.one('form-1120-print'), 'CSV and Print');
  t.deepEqual(
    allNodes(page.one('form-1120-year')!)
      .filter((n) => n.tag === 'option')
      .map((n) => n.props.value)
      .slice(-1),
    ['2025'],
    'the years end at 2025'
  );

  // issue 143: the card, above the sheet, in place of the one-off field.
  t.deepEqual(
    [
      page.before('tax-dep', 'form-1120-sheet'),
      flat(page.one('tax-dep-line')),
      flat(page.one('tax-dep-open')),
      page.one('form-1120-dep-form') ?? null,
    ],
    [true, w('taxDep.none', { line: '20', year: '2025' }), 'Set', null],
    'nothing saved: the card says so, with Set'
  );
  page.unmount();
  // An agent's link: its figure is the view's query, and the CSV carries it.
  reads = [];
  const linked = await mountPage(PAGE, {
    route: '/form-1120?taxYear=2025&taxDepreciation=7000.00',
    mocks: mocks(answer),
  });
  t.deepEqual(
    reads,
    [
      {
        name: 'form-1120-summary',
        query: { taxYear: '2025', taxDepreciation: '7000.00' },
      },
    ],
    'the address’s figure is the view’s query'
  );
  await linked.click('csv');
  await settle(4);
  t.deepEqual(
    reads[reads.length - 1],
    {
      name: 'form-1120-summary',
      query: { taxYear: '2025', taxDepreciation: '7000.00', format: 'csv' },
    },
    'the CSV carries it'
  );
  // PRODUCTUX-1 S3-1: another year drops the link's figure.
  await choose(linked.root, 'form-1120-year', '2026');
  t.deepEqual(
    linked.route().query,
    { taxYear: '2026' },
    'another year: the link’s figure dropped'
  );
  linked.unmount();
  const pageSrc = fs.readFileSync(PAGE, 'utf8');
  t.notOk(
    /api\.(post|put|patch|delete|approve|decide)\b|localStorage|sessionStorage/.test(
      pageSrc
    ),
    'reads only: nothing saved, for an owner or a viewer'
  );
});

test('ui r159 8 (Q2, S3-1): the refusals in words', async (t) => {
  asOwner();
  const fmt = await import('../src/lib/format');
  const page = await mountPage(PAGE, {
    route: '/form-1120?taxYear=2025',
    mocks: mocks(answer),
  });
  await choose(page.root, 'form-1120-year', '2026');
  t.equal(
    page.text('form-1120-refused'),
    w('f1120.refused.later', { year: '2026', years: '2025' }),
    '2026: not published yet'
  );
  t.notOk(
    page.one('form-1120-sheet') ||
      page.one('csv') ||
      page.one('form-1120-print'),
    'no summary, nothing to print'
  );
  t.ok(page.one('form-1120-preview'), 'the preview sentence still on top');
  page.unmount();
  for (const [year, key, vars] of [
    ['2024', 'f1120.refused.earlier', { year: '2024', years: '2025' }],
    ['2023', 'f1120.refused.noFiscalYear', { year: '2023' }],
  ] as const) {
    const p = await mountPage(PAGE, {
      route: `/form-1120?taxYear=${year}`,
      mocks: mocks(answer),
    });
    t.equal(p.text('form-1120-refused'), w(key, vars), `${year}: ${key}`);
    p.unmount();
  }

  const typeWords = async (type: string | null, onDay?: string) => {
    const p = await mountPage(PAGE, {
      route: '/form-1120?taxYear=2025',
      mocks: mocks(() => typeRefusal(type, onDay)),
    });
    const box = p.one('form-1120-refused');
    const out = {
      text: flat(box),
      link: allNodes(box!).find((n) => n.tag === 'a')?.props.href ?? null,
    };
    p.unmount();
    return out;
  };
  const s = await typeWords('s-corp');
  t.ok(
    s.text.startsWith(
      w('f1120.refused.typeLastDay', { type: en()['orgType.s-corp'] })
    ) &&
      s.text.includes('Form 1120-S') &&
      s.text.endsWith(en()['f1120.refused.ifWrong']) &&
      !s.text.includes('FORM_1120'),
    'an S corporation on the year’s last day: its type, its return, Settings; no code'
  );
  const dated = await typeWords('s-corp', '2025-12-31');
  t.ok(
    dated.text.startsWith(
      w('f1120.refused.typeOn', {
        date: fmt.day('2025-12-31'),
        type: en()['orgType.s-corp'],
      })
    ),
    'core2 r148: the day named once the details carry onDay'
  );
  const sole = await typeWords('sole-proprietor');
  t.deepEqual(
    [sole.link, sole.text.includes('Schedule C (Form 1040)')],
    ['/schedule-c', true],
    'a sole proprietor: Schedule C, linked'
  );
  const partner = await typeWords('partnership');
  t.deepEqual(
    [partner.link, partner.text.includes('Form 1065')],
    ['/form-1065', true],
    'a partnership: Form 1065, linked (ui r162)'
  );
  const unset = await typeWords(null);
  t.ok(
    unset.text.includes(en()['f1120.refused.noType']) &&
      !unset.text.includes(en()['f1120.refused.itsReturn']),
    'no type set: said, and no return named'
  );

  const failing = await mountPage(PAGE, {
    route: '/form-1120?taxYear=2025',
    mocks: mocks(
      () => new ApiError(500, 'INTERNAL', 'synthetic failure', null)
    ),
  });
  t.ok(
    // Task ga4: StateBlock's error, in words, without the server's code.
    flat(failing.root).includes('synthetic failure') &&
      !flat(failing.root).includes('INTERNAL') &&
      !failing.one('form-1120-refused'),
    'another error shows as one'
  );
  failing.unmount();
});

test('ui r159 9: Print is the browser’s, of the summary only', async (t) => {
  asOwner();
  const g = globalThis as Any;
  let printed = 0;
  const ownWindow = !g.window;
  if (ownWindow) g.window = { addEventListener() {}, removeEventListener() {} };
  const was = g.window.print;
  g.window.print = () => {
    printed++;
  };
  const page = await mountPage(PAGE, {
    route: '/form-1120?taxYear=2025',
    mocks: mocks(answer),
  });
  const added: string[] = [];
  const classList = g.document.body.classList;
  g.document.body.classList = {
    ...classList,
    add: (c: string) => added.push(c),
    remove() {},
  };
  await page.click('form-1120-print');
  t.deepEqual(
    [printed, added],
    [1, ['form-1120-printing']],
    'the print dialog, with the page marked for the print sheet'
  );
  g.document.body.classList = classList;
  g.window.print = was;
  if (ownWindow) delete g.window;
  page.unmount();
  const sheetSrc = fs.readFileSync(SHEET, 'utf8');
  t.ok(
    /@media print \{[^]*body\.form-1120-printing \* \{\s*visibility: hidden;[^]*body\.form-1120-printing \.form-1120-sheet \*/.test(
      sheetSrc
    ) &&
      /form-1120-print-only[^]*scheduleC\.preview/.test(sheetSrc) &&
      /form-1120-printing \.form-1120-screen-only \{\s*display: none/.test(
        sheetSrc
      ),
    'the print sheet keeps only the summary, headed by the preview sentence, without the link back'
  );
});

test('ui r159 10: Reports → Form 1120 for a US C corporation only; a viewer reads it too', async (t) => {
  const navFor = async (country: string, type: string | null) => {
    asOwner('en', country, type);
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page.
      route: '/reports',
      props: { section: 'nav.reports' },
      mocks: mocks(() => ({})),
    });
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/form-1120'
    );
    n.unmount();
    // G3 S6: the link's name; its line on what the page shows follows it.
    const nameOf = (a: TestNode) =>
      allNodes(a).find((x) =>
        String(x.props.class ?? '').includes('section-link-name')
      );
    return link ? flat(nameOf(link)) : null;
  };
  t.deepEqual(
    [
      await navFor('United States', 'c-corp'),
      await navFor('United States', 's-corp'),
      await navFor('United States', 'sole-proprietor'),
      await navFor('Vietnam', 'c-corp'),
    ],
    [en()['nav.form1120'], null, null, null],
    'in Reports for a US C corporation only'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [
      cred.viewerMayOpen('form-1120'),
      nav.ROUTE_TITLES['form-1120'],
      cred.readText((k) => en()[k] ?? k, {
        id: 'r1',
        credential: 'c1',
        credentialKind: 'approver',
        at: '2026-12-10T00:00:00Z',
        route: 'form-1120-summary',
        path: '/api/view/form-1120-summary',
        query: { taxYear: '2025' },
        kind: { view: 'form-1120-summary', params: {} },
      } as Any),
    ],
    [true, 'f1120.title', en()['nav.form1120']],
    'a viewer opens it (as Schedule C); the tab’s title; a named approver’s read in words'
  );
});

test('ui r159 11: the words, in en, vi and pl', async (t) => {
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('f1120.') || k === 'nav.form1120'
  );
  const params = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ['vi', 'pl'] as const) {
    const lw = words(lang);
    t.deepEqual(
      keys.filter((k) => lw[k] === undefined),
      [],
      `${lang}: every word of the page`
    );
    t.deepEqual(
      keys.filter(
        (k) => lw[k] && params(lw[k]).join() !== params(en()[k]).join()
      ),
      [],
      `${lang}: the same placeholders`
    );
  }
  t.deepEqual(
    FORM_1120_CORP.page1
      .map((l) => [l.line, l.label])
      .filter(([l, label]) => en()[`f1120.line.${l}`] !== label),
    [],
    'en: each line’s words are the label as printed'
  );
  t.deepEqual(
    FORM_1120_CORP.forThePreparer
      .map((p) => p.item)
      .filter((i) => !en()[`f1120.preparer.${i}`]),
    [],
    'en: words for every item the preparer decides'
  );
  t.notOk(
    keys.some((k) => /\.(other|one|few|many)$/.test(k)),
    'no key ends like a plural category'
  );
});

test('ui r159a 1 (Product/UX r159 S3-1, words-r159a): which schedules are required, in the session’s words from the fields; the server’s note only as a fallback', async (t) => {
  const l = await import('../src/lib/form1120');
  const fmt = await import('../src/lib/format');
  const usd = (v: string) => fmt.amt(v, 'USD');
  const base = FORM_1120_CORP.schedules;
  const small = {
    ...base,
    smallCorporation: { ...base.smallCorporation!, small: true },
    L: 'notRequired' as const,
    M1: 'notRequired' as const,
    M2: 'notRequired' as const,
    distributions: { cash: '10000.00', property: '2500.00' },
  };
  const m3 = {
    ...base,
    M1: 'M3Instead' as const,
    M3: 'required' as const,
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const W = words(lang);
    const tr = (k: string, p: Record<string, string | number> = {}) =>
      W[k].replace(/\{(\w+)\}/g, (_m, n: string) => String(p[n]));
    t.deepEqual(
      [
        l.schedulesWords(base, usd, tr),
        l.schedulesWords(small, usd, tr),
        l.schedulesWords(m3, usd, tr),
      ],
      [
        W['f1120.schedules.required'],
        tr('f1120.schedules.small', {
          limit: usd('250000.00'),
          cash: usd('10000.00'),
          property: usd('2500.00'),
        }),
        tr('f1120.schedules.m3', { limit: usd('10000000.00') }),
      ],
      `${lang}: required; small, with property distributions above 0 (Product/UX’s pin); M-3 instead of M-1`
    );
  }
  t.equal(
    l.schedulesWords(
      { ...base, L: 'notRequired', note: 'synthetic server note' },
      usd,
      (k) => k
    ),
    'synthetic server note',
    'a combination the page doesn’t know: the server’s note'
  );
  t.ok(
    en()['f1120.schedules.small'].includes(
      'the book value of property distributions'
    ),
    'S4-1: the book value of property distributions'
  );
  const s = await sheet(FORM_1120_CORP, 'vi');
  t.equal(
    flat(s.one('form-1120-schedules-words')),
    words('vi')['f1120.schedules.required'],
    'the sheet says it in the session’s words, not the server’s English note'
  );
  s.unmount();
});

test('ui r159a 2: core2 r152’s preparer item by name in en/vi/pl; one decimal in exact cents (verifier-2 r127 S4-1)', async (t) => {
  const item = {
    item: 'distribution-never-declared',
    line: 'Schedule M-2, 5a',
    amount: '1500.00',
    note: 'synthetic note',
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = await sheet(
      {
        ...FORM_1120_CORP,
        forThePreparer: [...FORM_1120_CORP.forThePreparer, item],
      } as Form1120,
      lang
    );
    const li = allNodes(s.one('form-1120-preparer')!).find(
      (n) => n.props['data-item'] === 'distribution-never-declared'
    );
    t.ok(
      flat(li).startsWith(
        words(lang)['f1120.preparer.distribution-never-declared']
      ),
      `${lang}: “Counted as a dividend, never declared (Schedule M-2)”`
    );
    s.unmount();
  }
  const l = await import('../src/lib/form1120');
  t.deepEqual(
    [l.missBy('5.5', '5'), l.missBy('1.5', '1.50'), l.wayOf('-0.5')],
    [{ way: 'more', amount: '0.50' }, null, { way: 'less', amount: '0.50' }],
    'one decimal is tens of cents: 5.5 is 0.50 more than 5'
  );
});

test('ui r159b 1 (Product/UX r159a S4s, r155 S3-2, words-r159b): a schedule’s line said as “Schedule M-2, line 5a”; an M-2 item counted in an earlier year marked, its amount kept; every server sentence lang="en"', async (t) => {
  const usd = await money();
  const f = {
    ...FORM_1120_CORP,
    scheduleM2: {
      ...FORM_1120_CORP.scheduleM2,
      items: [
        ...FORM_1120_CORP.scheduleM2.items,
        {
          ...FORM_1120_CORP.scheduleM2.items[0],
          date: '2025-08-01',
          amount: '2500.00',
          referenceName: 'JV-0901',
          note: 'synthetic: paid and counted in 2024’s line 5a: not counted again.',
          counted: false as const,
        },
      ],
    },
    forThePreparer: [
      ...FORM_1120_CORP.forThePreparer,
      {
        item: 'schedule-m2-line-1',
        line: 'Schedule M-2, 1',
        amount: '49000.00',
        note: 'synthetic: line 1 carried from last year.',
      },
      {
        item: 'synthetic-plain',
        line: '20',
        amount: '5.00',
        note: 'synthetic: a plain line.',
      },
    ],
  } as Form1120;
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const W = words(lang);
    const s = await sheet(f, lang);
    const items = allNodes(s.one('form-1120-m2-items')!).filter(
      (n) => n.tag === 'li'
    );
    const notCounted = items.find((n) => n.props['data-counted'] === 'no');
    t.ok(
      notCounted &&
        flat(notCounted).startsWith(`${W['f1120.m2NotCounted']} ·`) &&
        flat(notCounted).includes(usd('2500.00').replace(/\s+/g, ' ')) &&
        items.filter((n) => n.props['data-counted'] === 'no').length === 1,
      `${lang}: the item counted in an earlier year: the marker first, its amount kept; the other unmarked`
    );
    // verifier-2 r131 S4-1: the server leaves `counted` out of every other
    // item; none of them carries the marker's words.
    t.ok(
      f.scheduleM2.items.filter((i) => !('counted' in i)).length ===
        items.length - 1 &&
        items
          .filter((n) => n !== notCounted)
          .every((n) => !flat(n).includes(W['f1120.m2NotCounted'])),
      `${lang}: an item without \`counted\` shows no marker`
    );
    const li = (item: string) =>
      allNodes(s.one('form-1120-preparer')!).find(
        (n) => n.props['data-item'] === item
      );
    t.ok(
      flat(li('schedule-m2-line-1')).startsWith(
        `${W['f1120.preparer.schedule-m2-line-1']} · ${W['f1120.onScheduleLine']
          .replace('{schedule}', 'Schedule M-2')
          .replace('{line}', '1')
          .replace('{amount}', usd('49000.00'))}`.replace(/\s+/g, ' ')
      ),
      `${lang}: “Line 1 carried from last year’s return (Schedule M-2) · Schedule M-2, line 1: 49,000.00”`
    );
    t.ok(
      flat(li('synthetic-plain')).includes(
        W['f1120.onLine']
          .replace('{line}', '20')
          .replace('{amount}', usd('5.00'))
      ),
      `${lang}: a plain line stays “Line 20: …”`
    );
    const english = [
      f.scheduleM2.items[1].note!,
      'synthetic: line 1 carried from last year.',
      f.tie.differences[0].why,
      f.outside[0].why,
      f.estimatedTax.note,
    ];
    // The tie's why, inside its own item (the same text may be elsewhere).
    const d0 = f.tie.differences[0];
    const tieItem = allNodes(s.one('form-1120-sheet')!).find(
      (n) => n.tag === 'li' && n.props['data-kind'] === d0.kind
    );
    t.ok(
      tieItem &&
        allNodes(tieItem).some(
          (x) => x !== tieItem && flat(x) === d0.why && x.props.lang === 'en'
        ),
      `${lang}: lang="en" on the tie difference’s why, in its item`
    );
    for (const text of english) {
      const n = allNodes(s.root ?? s.one('form-1120-sheet')!).find(
        (x) => flat(x) === text && x.props.lang === 'en'
      );
      t.ok(n, `${lang}: lang="en" on “${text.slice(0, 40)}…”`);
    }
    s.unmount();
  }
});

test('ui r159b 2 (Product/UX r155 S3-1; core2 r155/r156): M-2 line 1’s note under the line, and the tie’s reasons after the page’s own opener, both lang="en"; nothing when the server gives none', async (t) => {
  const usd = await money();
  const m2 = FORM_1120_CORP.scheduleM2;
  const f = {
    ...FORM_1120_CORP,
    scheduleM2: {
      ...m2,
      lines: m2.lines.map((l) =>
        l.line === '1'
          ? { ...l, note: 'synthetic: last year’s line 8, 50,000.00.' }
          : l
      ),
      tie: {
        ...m2.tie,
        line8: '127380.00',
        ties: false,
        difference: '-300.00',
        note: 'Line 8 should equal Schedule L line 25 at the year’s end; a difference is shown, never forced. synthetic reason one. synthetic reason two.',
        reasons: ['synthetic reason one.', 'synthetic reason two.'],
      },
    },
  } as Form1120;
  for (const lang of ['en', 'vi'] as Lang[]) {
    const W = words(lang);
    const s = await sheet(f, lang);
    const note = s.one('form-1120-m2-line-note');
    t.deepEqual(
      [flat(note), note?.props.lang],
      ['synthetic: last year’s line 8, 50,000.00.', 'en'],
      `${lang}: line 1’s note under it, in English`
    );
    const reasons = allNodes(s.one('form-1120-m2-reasons')!).filter(
      (n) => n.tag === 'li'
    );
    t.deepEqual(
      [
        flat(s.one('form-1120-m2-tie')),
        reasons.map((n) => [flat(n), n.props.lang]),
      ],
      [
        W['f1120.m2Miss.less']
          .replace('{amount}', usd('300.00'))
          .replace(/\s+/g, ' '),
        [
          ['synthetic reason one.', 'en'],
          ['synthetic reason two.', 'en'],
        ],
      ],
      `${lang}: the page’s opener in its words, then each reason as given; the note never cut`
    );
    s.unmount();
  }
  const plain = await sheet(FORM_1120_CORP, 'en');
  t.deepEqual(
    [
      !!plain.one('form-1120-m2-line-note'),
      !!plain.one('form-1120-m2-reasons'),
    ],
    [false, false],
    'no note and no reasons from the server: nothing added'
  );
  plain.unmount();
});

test('ui r163 (Product/UX, the preparer titles): every item the view can send has a title in en, vi and pl; none shows its line twice; the same item twice', async (t) => {
  const view = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/tools/usForm1120.ts'),
    'utf8'
  );
  const ids = [
    ...new Set([...view.matchAll(/\bitem: '([a-z0-9-]+)'/g)].map((m) => m[1])),
  ];
  t.ok(ids.length >= 13, `the view’s items read (${ids.length})`);
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    t.deepEqual(
      ids.filter((i) => !words(lang)[`f1120.preparer.${i}`]),
      [],
      `${lang}: each has a title`
    );
  const items = [
    ...ids.map((item, n) => ({
      item,
      line: `${n + 1}`,
      amount: '1.00',
      note: 'synthetic',
    })),
    { item: 'form-1125-a', line: '2', amount: '2.00', note: 'synthetic' },
    { item: 'a-later-item', line: '99', amount: '3.00', note: 'synthetic' },
  ];
  const s = await sheet({
    ...FORM_1120_CORP,
    forThePreparer: items,
  } as Form1120);
  const lis = allNodes(byTest(s.root, 'form-1120-preparer')!).filter(
    (n) => n.tag === 'li' && n.props['data-item']
  );
  const title = (n: TestNode) =>
    flat(allNodes(n).find((x) => x.props.class === 'font-semibold'));
  t.deepEqual(
    lis.map(title),
    items.map((i) => en()[`f1120.preparer.${i.item}`] ?? i.item),
    'each title in words; the same item twice (keyed by place); one the page doesn’t know shows its id'
  );
  t.notOk(
    lis.some((n, i) => title(n) === items[i].line),
    'no line as its own title'
  );
  s.unmount();
});

test('ui r164 (Product/UX r163b S4): a title whose place follows after the “·” has no bracketed place; “M-2 5b” reads Schedule M-2, line 5b', async (t) => {
  const fmt = await import('../src/lib/format');
  const usd = (v: string) => fmt.amt(v, 'USD');
  const FOLLOWS = [
    'f1120.preparer.form-4562',
    'f1120.preparer.distribution-never-declared',
    'f1120.preparer.schedule-m2-line-1',
    'f1120.preparer.charitable-limit',
    'f1120.preparer.form-1125-a',
    'f1120.preparer.form-1125-e',
    'f1120.preparer.meals-exceptions',
    'f1120.preparer.stock-distributions',
    'f1120s.preparer.meals-exceptions',
    'f1120s.preparer.property-distributions',
    'f1120s.preparer.shareholder-loans',
    'f1120s.preparer.distribution-returned',
    'f1120s.preparer.c-year-dividend-returned',
  ];
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    t.deepEqual(
      FOLLOWS.filter((k) => /\(/.test(words(lang)[k] ?? '(')),
      [],
      `${lang}: no bracketed place`
    );
  t.ok(
    /\(/.test(en()['f1120.preparer.form-2220']),
    'kept where nothing follows: Form 2220 (Schedule J, line 14)'
  );
  const s = await sheet({
    ...FORM_1120_CORP,
    forThePreparer: [
      {
        item: 'stock-distributions',
        line: 'M-2 5b',
        amount: '300.00',
        note: 'synthetic',
      },
      {
        item: 'meals-exceptions',
        line: '26',
        amount: '3000.00',
        note: 'synthetic',
      },
    ],
  } as Form1120);
  const lis = allNodes(byTest(s.root, 'form-1120-preparer')!).filter(
    (n) => n.tag === 'li' && n.props['data-item']
  );
  t.deepEqual(
    lis.map((n) => flat(n).replace(/ ?synthetic$/, '')),
    [
      `${en()['f1120.preparer.stock-distributions']} · ${w(
        'f1120.onScheduleLine',
        {
          schedule: 'Schedule M-2',
          line: '5b',
          amount: usd('300.00'),
        }
      )}`,
      `${en()['f1120.preparer.meals-exceptions']} · ${w('f1120.onLine', {
        line: '26',
        amount: usd('3000.00'),
      })}`,
    ],
    'the place once, after the “·”'
  );
  s.unmount();
});

test('ui r159: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

// ui r155: signed out, the language and the globals as before, so the next
// file isn't this company's.
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
