/**
 * issue 109 (task vn11, Product/UX 14): the year's payroll tax return,
 * 05/QTT-TNCN with annex 05-1, on the PIT returns page. Synthetic data only
 * (gallery/sample/pitYear.ts, made by get_pit_finalisation), the API mocked.
 * 1. The periods: each year above its own quarters; the page opens on the
 *    return due next.
 * 2. A whole year pasted once serves its quarters (S2-1); a code resident
 *    on one line and not another is said at its line; 413 in words.
 * 3. What was filed, typed and compared on the page, never sent.
 * 4. The months with no payroll (S2-2), non-residents, the CSV.
 * 5. The page: the year read as a POST, the checks first, ten people then
 *    all, a quarter opened from the year with the same payroll.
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
const PAGE = path.join(src, 'pages/PitReturn.vue');
const TOKEN = 'synthetic-owner-key-vn11-year';

let shared: typeof import('../src/lib/session') | null = null;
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
  }
  return shared;
}
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string | number>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? String(p[n]) : x));
/** Type into a field as the browser would (its input event). */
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

/** Twelve months for NV001, August left out, and a non-resident in May. */
const YEAR_PASTED = [
  'month\tcode\tname\tgrossPay\tdependants\tresident',
  ...Array.from({ length: 12 }, (_, i) => i + 1)
    .filter((m) => m !== 8)
    .map(
      (m) => `2026-${String(m).padStart(2, '0')}\tNV001\tA\t15000000\t1\tyes`
    ),
  '2026-05\tNN01\tB\t30000000\t0\tno',
].join('\n');

/** Issue 446: these salaries were paid on their month's last day. */
const LAST_DAY = { day: 31, of: 'same' as const };
async function paidOnLastDay(page: Any) {
  await choose(page.root, 'pit-return-paid-when', 'same');
  fill(page.one('pit-return-paid-day'), '31');
  await settle(2);
}

test('vn11 year 1: the periods, each year above its own quarters; the page opens on the return due next', async (t) => {
  const p = await import('../src/lib/pitReturn');
  t.deepEqual(p.pitPeriods('2027-02-10'), [
    '2027',
    '2027-Q1',
    '2026',
    '2026-Q4',
    '2026-Q3',
  ]);
  t.deepEqual(
    [p.pitPeriodOf('2026'), p.pitPeriodOf('2025'), p.pitPeriodOf('2026-Q3')],
    ['2026', null, '2026-Q3'],
    'a year from 2026, the form’s first'
  );
  t.deepEqual(
    [
      ['2026-12-17', '2026-Q3'],
      ['2027-01-31', '2026-Q4'],
      ['2027-02-01', '2026-Q4'],
      ['2027-02-02', '2026'],
      ['2027-03-31', '2026'],
      ['2027-04-01', '2027-Q1'],
      // 31 January 2027 is a Sunday: Q4 2026's day is Monday 1 February.
      ['2028-01-31', '2027-Q4'],
      ['2028-02-01', '2027'],
    ].map(([today]) => [today, p.duePeriod(today)]),
    [
      ['2026-12-17', '2026-Q3'],
      ['2027-01-31', '2026-Q4'],
      ['2027-02-01', '2026-Q4'],
      ['2027-02-02', '2026'],
      ['2027-03-31', '2026'],
      ['2027-04-01', '2027-Q1'],
      ['2028-01-31', '2027-Q4'],
      ['2028-02-01', '2027'],
    ]
  );
  t.equal(
    p.duePeriod('2032-02-02'),
    '2031-Q4',
    '31 January 2032 is a Saturday: the quarter’s day is Monday 2 February'
  );
  t.equal(p.duePeriod('2032-02-03'), '2031');
  t.deepEqual(
    [p.duePeriod('2029-04-02'), p.duePeriod('2029-04-03')],
    ['2028', '2029-Q1'],
    '31 March 2029 is a Saturday: the year’s day is Monday 2 April'
  );
  t.equal(p.periodMonths('2026').length, 12);
  t.deepEqual(
    [
      p.monthsShort(['2026-01', '2026-02', '2026-03', '2026-05']),
      p.monthsShort(['2026-08']),
      p.monthsShort([]),
    ],
    ['1–3, 5', '8', '']
  );
  t.end();
});

test('vn11 year 2: a year pasted once serves its quarters; residency said at its line; 413 in words', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const year = p.parseRuns(YEAR_PASTED, '2026', 'I', [], LAST_DAY);
  t.deepEqual(year.problems, []);
  t.equal(year.runs.length, 11, 'one run a month given');
  t.deepEqual(year.left, [], 'a year leaves nothing out');
  const q3 = p.parseRuns(YEAR_PASTED, '2026-Q3', 'I', [], LAST_DAY);
  t.deepEqual(
    [q3.problems, q3.used, q3.left.length],
    [[], ['2026-07', '2026-09'], 9],
    'the quarter takes July and September, and names the other nine'
  );
  const q2 = p.parseRuns(
    ['month\tcode\tgrossPay\tdependants', '2026-01\tNV001\t1000\t0'].join('\n'),
    '2026-Q3',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    q2.problems.map((x) => [x.key, x.params]),
    [['pitReturn.problem.otherMonths', { period: '2026-Q3', months: '1' }]],
    'none of the quarter’s months: said, with the ones there are'
  );
  const mixed = p.parseRuns(
    [
      'month\tcode\tgrossPay\tdependants\tresident',
      '2026-01\tNV001\t1000\t0\tyes',
      '2026-02\tNV001\t1000\t0\tno',
    ].join('\n'),
    '2026',
    'I',
    [],
    LAST_DAY
  );
  t.deepEqual(
    mixed.problems.map((x) => [x.line, x.key, x.params]),
    [[3, 'pitReturn.problem.residency', { code: 'NV001', line: '2' }]],
    'resident on one line, not on another: at the second, naming the first'
  );
  t.equal(
    p.pitReturnRefusalKey(new ApiError(413, 'body_too_large', 'too large')),
    'pitReturn.refused.tooLarge'
  );
  t.end();
});

test('vn11 year 3: what was filed is compared as typed, in whole đồng', async (t) => {
  const y = await import('../src/lib/pitYear');
  const { PIT_YEAR_MISSING: ret } = await import('../gallery/sample/pitYear');
  t.deepEqual(y.filedAgainst(undefined, '100'), { state: 'empty' });
  t.deepEqual(y.filedAgainst('  ', '100'), { state: 'empty' });
  t.deepEqual(y.filedAgainst('18tr', '100'), { state: 'wrong' });
  t.deepEqual(y.filedAgainst('1.5', '100'), { state: 'wrong' });
  for (const typed of [
    '18000000',
    '18.000.000 đ',
    '18,000,000 VND',
    '18 000 000₫',
  ])
    t.deepEqual(
      y.filedAgainst(typed, '18000000.00'),
      { state: 'given', filed: '18000000', difference: '0.00', ties: true },
      typed
    );
  const rows = y.quarterRows(ret, {
    '2026-Q1': '18000000',
    '2026-Q2': '18000000',
    '2026-Q3': '11000000',
  });
  t.deepEqual(
    rows.map((r) => [r.quarter, r.ownForm, r.filed.state]),
    [
      ['2026-Q1', false, 'given'],
      ['2026-Q2', false, 'given'],
      ['2026-Q3', true, 'given'],
      ['2026-Q4', true, 'empty'],
    ],
    'Q3 and Q4 have their own return on this page'
  );
  t.equal(
    (rows[2].filed as Any).difference,
    '-1000000.00',
    'filed less payroll'
  );
  t.deepEqual(y.quartersDiffer(rows), ['2026-Q3']);
  t.equal(y.filedTotal(rows), null, 'a total once all four are given');
  const all = y.quarterRows(ret, {
    '2026-Q1': '18000000',
    '2026-Q2': '18000000',
    '2026-Q3': '11000000',
    '2026-Q4': '18000000',
  });
  t.deepEqual(y.filedTotal(all), {
    filed: '65000000.00',
    difference: '-1000000.00',
  });
  t.end();
});

test('vn11 year 4: months with no payroll, non-residents, and the CSV with everyone', async (t) => {
  const y = await import('../src/lib/pitYear');
  const s = await import('../gallery/sample/pitYear');
  const used = s.MONTHS_NO_AUGUST;
  t.deepEqual(y.monthsMissing(2026, used, '2027-02-10'), ['2026-08']);
  t.deepEqual(
    y.monthsMissing(2026, used.slice(0, 5), '2026-07-15'),
    ['2026-06'],
    'a year not over: only the months that have ended'
  );
  t.deepEqual(y.nonResidents(s.PIT_YEAR_MISSING), {
    count: 1,
    tax: '66000000.00',
  });
  t.equal(
    y.nonResidents({
      ...s.PIT_YEAR_MISSING,
      indicators: s.PIT_YEAR_MISSING.indicators.map((i) =>
        i.id === '16' ? { ...i, value: 1 } : i
      ),
    }).count,
    1,
    'a resident without a labour contract is in the annex, not in [16]: still not a non-resident'
  );
  t.equal(
    y.nonResidents(s.PIT_YEAR_MANY).count,
    1,
    '63 people, 62 in the annex'
  );
  const csv = y.pitYearCsv(s.PIT_YEAR_MANY, { missing: [], typed: {} });
  const lines = csv.split('\r\n');
  t.equal(
    lines.filter((l) => /^\d+,NV\d{3},/.test(l)).length,
    62,
    'every resident, not the first ten'
  );
  t.ok(
    lines.includes(
      '[22],Tổng thu nhập chịu thuế trả cho cá nhân,22443000000.00,VNĐ,'
    )
  );
  t.ok(
    lines.some((l) => l.startsWith('total,,,22083000000.00,')),
    'the annex’s totals'
  );
  t.equal(y.pitYearFileName(s.PIT_YEAR_MANY), '05QTTTNCN-2026.csv');
  t.end();
});

function yearMocks(calls: Any[]) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: {
        view: async (_tk: string, name: string, q: Any) => {
          calls.push(['GET', name, q]);
          return {};
        },
        viewPost: async (_tk: string, name: string, body: Any) => {
          calls.push(['POST', name, body]);
          const s = await import('../gallery/sample/pitYear');
          const q = await import('../gallery/sample/pitReturn');
          return name === 'pit-finalisation'
            ? { pitFinalisation: s.PIT_YEAR_MISSING }
            : { pitReturn: q.PIT_RETURN_Q3 };
        },
      },
      token: () => TOKEN,
      handleError: (e: unknown) => String(e),
    },
  };
}

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`vn11 year 5 (${lang}): the year read as a POST, checks first, filed compared on the page, a quarter opened with the same payroll`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    const calls: Any[] = [];
    const page = await mountPage(PAGE, {
      route: '/pit-return?period=2026',
      mocks: yearMocks(calls),
    });
    try {
      await settle(6);
      const opts = allNodes(page.root)
        .filter((n) => n.tag === 'option')
        .map((n) => String(n.props.value));
      t.ok(
        opts.includes('2026') && opts.includes('2026-Q3'),
        'the year and its quarters'
      );
      await choose(page.root, 'pit-return-region', 'I');
      await paidOnLastDay(page);
      fill(page.one('pit-return-runs'), YEAR_PASTED);
      await page.click('pit-return-show');
      await settle(8);
      t.deepEqual(
        calls.map((c) => [c[0], c[1], c[2].year, c[2].runs.length]),
        [['POST', 'pit-finalisation', 2026, 11]],
        'one POST for the year, its eleven months'
      );
      t.ok(page.one('pit-year-sheet'), 'the year shown');
      const checks = flat(page.one('pit-return-issues'));
      t.ok(
        checks.includes(
          fillIn(m, 'pitYear.check.missing', { months: '8' }).split('.')[0]
        ),
        'August is said first'
      );
      t.ok(
        flat(page.one('pit-year-missing')).includes(
          fillIn(m, 'pitYear.monthsMissing', { months: '8' })
        ),
        'and above the form'
      );
      t.ok(
        flat(page.one('pit-year-non-residents')).length > 0,
        'the non-resident left out of the annex is said'
      );
      fill(page.one('pit-filed-2026-Q3'), '11.000.000 đ');
      await settle(4);
      const q3 = allNodes(page.one('pit-year-quarters')!).find(
        (n) => n.props['data-quarter'] === '2026-Q3'
      )!;
      t.ok(
        flat(q3).includes(
          (await import('../src/lib/format'))
            .amt('-1000000', 'VND')
            .replace(/\s+/g, ' ')
        ),
        'the difference as typed'
      );
      t.ok(
        flat(page.one('pit-return-issues')).includes('2026-Q3'),
        'and the quarter that differs, at the top'
      );
      t.equal(calls.length, 1, 'what was filed is never sent');
      t.notOk(/\{\w+\}/.test(flat(page.root)), 'every word filled');
      t.equal(
        allNodes(page.one('pit-year-people')!).filter(
          (n) => n.props['data-code']
        ).length,
        Math.min(10, 2),
        'the annex rows shown'
      );
      // Q3 from the year's table: the same payroll, read for the quarter.
      const link = allNodes(page.root).find(
        (n) => n.props['data-test'] === 'pit-year-open-quarter'
      )!;
      t.equal(
        link.props.href,
        '/pit-return?period=2026-Q3&region=I',
        'the link keeps the region (PUX 15 S2-1)'
      );
      for (const h of [link.props.onClick].flat())
        if (typeof h === 'function') (h as (e: unknown) => void)({});
      await page.push(String(link.props.href));
      await settle(8);
      t.deepEqual(
        calls.slice(1).map((c) => [c[1], c[2].period, c[2].runs.length]),
        [['pit-return', '2026-Q3', 2]],
        'the quarter read at once, July and September'
      );
      t.ok(page.one('pit-return-sheet'), 'its return shown');
      t.notOk(
        flat(page.root).includes(m['pitReturn.problem.region']),
        'not asked for the region again'
      );
      t.ok(
        flat(page.one('pit-return-months-used')).includes(
          fillIn(m, 'pitReturn.monthsUsed', { months: '7, 9' })
        ),
        'which months it used, and which it left'
      );
      t.equal(
        flat(page.one('pit-return-missing')),
        fillIn(m, 'pitYear.monthsMissing', { months: '8' }),
        'and the month it has no payroll for, as the year says it (PUX 15 S3-3)'
      );
      t.ok(
        flat(page.one('pit-return-issues')).includes(
          fillIn(m, 'pitReturn.check.missing', { months: '8' })
        ),
        'first under “To look at”'
      );
      await choose(page.root, 'pit-return-quarter', '2026');
      await settle(6);
      t.equal(calls.length, 2, 'back to the year: nothing read until asked');
      await page.click('pit-return-show');
      await settle(8);
      t.equal(
        (page.one('pit-filed-2026-Q3')?.props as Any)?.value,
        '11.000.000 đ',
        'what was typed for Q3 is still there'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });

test('vn11 year 6: 63 people: ten first, then all, the focus on the first added', async (t) => {
  asOwner('en');
  const s = await import('../gallery/sample/pitYear');
  const page = await mountPage(path.join(src, 'components/PitYearSheet.vue'), {
    props: {
      ret: s.PIT_YEAR_MANY,
      used: s.MONTHS_2026,
      missing: [],
      filed: {},
    },
  });
  try {
    await settle(4);
    const rows = () =>
      allNodes(page.one('pit-year-people')!).filter(
        (n) => n.tag === 'tr' && n.props['data-code']
      ).length;
    t.equal(rows(), 10);
    t.ok(flat(page.one('pit-year-sums')).includes('62'), 'totals for all');
    t.ok(flat(page.one('pit-year-show-all')).includes('62'));
    await page.click('pit-year-show-all');
    await settle(4);
    t.equal(rows(), 62);
    t.equal(page.one('pit-year-show-all'), null, 'the button goes');
  } finally {
    page.unmount();
  }
  t.end();
});

test('vn11 year 6b: on paper, a code and its months never break (Product/UX 15 S2-2)', async (t) => {
  asOwner('en');
  const s = await import('../gallery/sample/pitYear');
  const file = path.join(src, 'components/PitYearPaper.vue');
  const page = await mountPage(file, {
    props: {
      ret: s.PIT_YEAR_MANY,
      used: s.MONTHS_2026,
      missing: [],
      filed: {},
      companyName: 'Sample Co (sample)',
    },
  });
  try {
    await settle(4);
    const rows = allNodes(page.root).filter(
      (n) => n.props['data-test'] === 'paper-row'
    );
    t.equal(rows.length, 62, 'everyone on paper');
    const cells = rows.map((r) =>
      r.children.filter(
        (c): c is TestNode => typeof c !== 'string' && c.tag === 'td'
      )
    );
    t.ok(
      cells.every(
        (c) =>
          String(c[1].props.class).includes('pit-paper-code') &&
          String(c[2].props.class).includes('pit-paper-months')
      ),
      'each row’s code and months cells are marked'
    );
  } finally {
    page.unmount();
  }
  const css = fs.readFileSync(file, 'utf8');
  const rule =
    /\.pit-paper \.pit-paper-code,\s*\.pit-paper \.pit-paper-months \{\s*white-space: nowrap;\s*\}/;
  t.ok(rule.test(css), 'both keep to one line');
  t.notOk(
    /overflow-wrap:\s*anywhere/.test(css),
    'nothing on the paper breaks anywhere'
  );
  t.end();
});

test('vn11 year 7: the words in each language, the page’s name covers both returns', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('pitYear.'));
  t.ok(keys.length > 30, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const w = words(lang);
    t.deepEqual(
      keys.filter(
        (k) => !w[k] && !/\.(one|other)$/.test(k) && k !== 'pitYear.line.21'
      ),
      [],
      `${lang}: none missing`
    );
  }
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const w = words(lang);
    t.ok(
      /05\/KK/.test(w['nav.pitReturn']) && /05\/QTT/.test(w['nav.pitReturn']),
      `${lang}: the menu names both`
    );
    t.ok(
      w['pitReturn.runs'].includes('{period}'),
      `${lang}: the runs’ label names its period`
    );
  }
  t.end();
});

test('cleanup: testPitYear109', (t) => {
  forgetCompiled();
  t.end();
});

test('446: a pasted salary belongs to the period in which it was paid', async (t) => {
  const p = await import('../src/lib/pitReturn');
  const sheet = (...rows: string[]) =>
    ['month\tcode\tgrossPay\tdependants\tpayment date', ...rows].join('\n');
  const line = (month: string, day = '') =>
    `${month}\tNV001\t20000000\t0\t${day}`;
  const of = (r: { runs: { period: string; payrollDate: string }[] }) =>
    r.runs.map((x) => [x.period, x.payrollDate]);
  const all = sheet(
    line('2026-11', '5/12/2026'),
    line('2026-12', '2027-01-05'),
    line('2027-01', '5.2.2027')
  );
  const q4 = p.parseRuns(all, '2026-Q4', 'I');
  t.deepEqual(q4.problems, []);
  t.deepEqual(of(q4), [['2026-11', '2026-12-05']]);
  t.deepEqual([q4.used, q4.left], [['2026-12'], ['2026-12', '2027-01']]);
  const q1 = p.parseRuns(all, '2027-Q1', 'I');
  t.deepEqual(of(q1), [
    ['2026-12', '2027-01-05'],
    ['2027-01', '2027-02-05'],
  ]);
  t.deepEqual([q1.used, q1.left], [['2027-01', '2027-02'], ['2026-11']]);
  // One answer for the lines without a day; "12" is last December then.
  const next = { day: 5, of: 'next' as const };
  const numbers = sheet(line('12'), line('1'), line('2', '2027-02-26'));
  t.deepEqual(of(p.parseRuns(numbers, '2027-Q1', 'I', [], next)), [
    ['2026-12', '2027-01-05'],
    ['2027-01', '2027-02-05'],
    ['2027-02', '2027-02-26'],
  ]);
  // Without either, nothing is assumed.
  const none = p.parseRuns(
    sheet(line('2026-12'), line('2027-01')),
    '2027-Q1',
    'I'
  );
  t.deepEqual(none.runs, []);
  t.deepEqual(none.problems, [
    {
      line: 0,
      key: 'pitReturn.problem.noDay',
      params: { months: '2026-12, 2027-01' },
    },
  ]);
  for (const bad of ['31/2/2027', '2027-13-01', 'soon', '1/2/27'])
    t.deepEqual(
      p.parseRuns(sheet(line('2027-01', bad)), '2027-Q1', 'I').problems[0].key,
      'pitReturn.problem.paidOn',
      bad
    );
  // A salary in two parts, over the year's end: each in its own quarter.
  const parts = sheet(
    line('2026-12', '2026-12-30'),
    line('2026-12', '2027-01-10')
  );
  t.deepEqual(of(p.parseRuns(parts, '2026-Q4', 'I')), [
    ['2026-12', '2026-12-30'],
  ]);
  t.deepEqual(of(p.parseRuns(parts, '2027-Q1', 'I')), [
    ['2026-12', '2027-01-10'],
  ]);
  t.equal(p.paydayOf('2027-01', { day: 31, of: 'next' }), '2027-02-28');
  t.end();
});
