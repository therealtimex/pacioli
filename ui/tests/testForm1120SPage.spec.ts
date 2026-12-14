/**
 * issue 101 (ui r161, words-r161 and Product/UX's answers): the Form 1120-S
 * page, on the view `GET /api/view/form-1120s-summary`
 * (get_form_1120s_summary), the server mocked, on synthetic summaries only
 * (ui/gallery/sample/form1120s.ts, answered by the view itself for
 * Product/UX's synthetic S corporation; shared rule 9: every token a
 * stand-in).
 * - Q2: the distribution checks first, after the status notices, hidden
 *   when none; Q3: in the approval card's words; the owner's way to
 *   settle one in Settings, a viewer's none;
 * - Q1: one K-1 block per shareholder, its share of the year in words;
 * - Schedule K and its tie to the books by line 18, never signed;
 * - Schedule M-2's column (a): line 1 by how it is known, columns (b)–(d)
 *   for the preparer once, the year's distributions;
 * - S3-1 and its Correction: the refusal's type in the owner's words, its
 *   return linked where the page exists, S ended inside the year, S from
 *   inside it, S from after it; the years' refusals;
 * - the preparer's items by name; Reports for a US S corporation only;
 *   the words in en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Form1120S } from '../src/lib/form1120s';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  FORM_1120S_CORP,
  FORM_1120S_NO_AAA,
} from '../gallery/sample/form1120s';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Form1120S.vue');
const SHEET = path.join(src, 'components/Form1120SSheet.vue');
const OWNER_TOKEN = 'synthetic-owner-key';
const VIEWER_TOKEN = 'synthetic-viewer-key';

let shared: typeof import('../src/lib/session') | null = null;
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
function as(
  who: 'owner' | 'viewer',
  lang: Lang = 'en',
  country = 'United States',
  organizationType: string | null = 's-corp',
  fiscalYearStart = '2025-01-01'
) {
  const s = ses();
  if (who === 'owner')
    s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else s.signIn(VIEWER_TOKEN, 'Sample Viewer', 'viewer', null, 'v1');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample S (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample S',
      currency: 'USD',
      country,
      organizationType,
      fiscalYearStart,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const w = (key: string, vars: Record<string, string | number> = {}) =>
  en()[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const byTest = (root: TestNode | null | undefined, id: string) =>
  root ? allNodes(root).find((n) => n.props['data-test'] === id) : undefined;
const allByTest = (root: TestNode | null | undefined, id: string) =>
  root ? allNodes(root).filter((n) => n.props['data-test'] === id) : [];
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
/** The view's type refusal, as tools r157's assertSCorpThroughout gives it. */
const typeRefusal = (details: Record<string, unknown>) =>
  new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'The Form 1120-S summary is for a tax year the company is an S corporation throughout.',
    { reason: 'FORM_1120S_NOT_AN_S_CORPORATION', countryCode: 'us', ...details }
  );
const yearRefusal = (years?: string[]) =>
  new ApiError(400, 'VALIDATION_ERROR', 'taxYear: not in the table', {
    field: 'taxYear',
    ...(years ? { years } : {}),
  });
const answer = (q: Record<string, unknown>) =>
  q.taxYear === '2023'
    ? yearRefusal()
    : q.taxYear !== '2025'
    ? yearRefusal(['2025'])
    : q.format === 'csv'
    ? { form1120s: { csv: 'key,value\nstatus,Preview\n' } }
    : { form1120s: FORM_1120S_CORP };

async function money() {
  const fmt = await import('../src/lib/format');
  return (v: string) => fmt.amt(v, 'USD');
}
async function sheet(
  f: Form1120S = FORM_1120S_CORP,
  who: 'owner' | 'viewer' = 'owner',
  lang: Lang = 'en'
) {
  as(who, lang);
  return mountPage(SHEET, {
    props: { f },
    mocks: mocks(() => ({})),
    route: '/form-1120-s?taxYear=2025',
  });
}
const row = (root: TestNode, section: string, line: string) =>
  allNodes(byTest(root, section)!).find(
    (n) => n.tag === 'tr' && n.props['data-line'] === line
  );

test('ui r161 1: the helpers: the S start against the year, the schedules, the opening, the percent, who sees it, the refusal’s details', async (t) => {
  const s = await import('../src/lib/form1120s');
  const l = await import('../src/lib/form1120');
  t.deepEqual(
    [
      s.sRefusalNext('2025-07-01', null, '2025', '2025-01-01'),
      s.sRefusalNext('2025-01-01', '2025-04-01', '2025', '2025-01-01'),
      s.sRefusalNext('2025-01-01', '2026-01-01', '2025', '2025-01-01'),
      s.sRefusalNext('2025-01-01', '2026-03-15', '2025', '2025-01-01'),
      s.sRefusalNext('2025-07-01', '2026-02-01', '2025', '2025-07-01'),
      s.sRefusalNext('2025-07-01', '2026-07-01', '2025', '2025-07-01'),
      s.sRefusalNext('2025-01-01', null, '2025', null),
    ],
    [
      { key: 'f1120s.refused.ended', params: {} },
      { key: 'f1120s.refused.fromInside', params: { date: '2025-04-01' } },
      {
        key: 'f1120s.refused.fromLater',
        params: { date: '2026-01-01', year: '2026' },
      },
      {
        key: 'f1120s.refused.fromLater',
        params: { date: '2026-03-15', year: '2027' },
      },
      { key: 'f1120s.refused.fromInside', params: { date: '2026-02-01' } },
      {
        key: 'f1120s.refused.fromLater',
        params: { date: '2026-07-01', year: '2026' },
      },
      null,
    ],
    'S3-1 (Correction): ended inside the year; S from inside it (a July year runs into the next calendar year); from after it, the first tax year starting on or after that day'
  );
  const money = (v: string) => `$${v}`;
  const t_ = (k: string, p: Record<string, string | number> = {}) =>
    `${k}${JSON.stringify(p)}`;
  const sc = FORM_1120S_CORP.schedules;
  t.deepEqual(
    [
      s.schedulesWords1120S(sc, money, t_),
      s.schedulesWords1120S(
        {
          ...sc,
          smallCorporation: {
            small: true,
            limit: '250000.00',
            question12: true,
          },
        },
        money,
        t_
      ),
      s.schedulesWords1120S(
        { ...sc, L: 'required', M1: 'required', M2: 'required' },
        money,
        t_
      ),
      s.schedulesWords1120S(
        { ...sc, L: 'required', M2: 'notRequired' },
        money,
        t_
      ),
    ],
    [
      t_('f1120s.schedules.small', { limit: '$250000.00', question: '11' }),
      t_('f1120s.schedules.small', { limit: '$250000.00', question: '12' }),
      t_('f1120.schedules.required'),
      sc.note,
    ],
    'which schedules: small (question 11, its number from the server’s key: Product/UX S4), all required, else the server’s note'
  );
  t.deepEqual(
    [
      ...['stated', 'rolled', 'firstSYear', 'unknown', 'other'].map(
        s.openingKey
      ),
      s.percentWords('60.0000'),
      s.percentWords('33.3333'),
      s.percentWords('12.5000'),
      s.percentWords('100'),
      s.form1120SFileName({ taxYear: '2025' }),
    ],
    [
      'f1120s.opening.stated',
      'f1120s.opening.rolled',
      'f1120s.opening.firstSYear',
      'f1120s.opening.unknown',
      null,
      '60',
      '33.3333',
      '12.5',
      '100',
      'form-1120-s-2025-preview.csv',
    ],
    'line 1 by how it is known; a percent without trailing zeros; the CSV’s name'
  );
  t.deepEqual(
    [
      s.isSCorporation({
        country: 'United States',
        organizationType: 's-corp',
      }),
      s.isSCorporation({
        country: 'United States',
        organizationType: 'c-corp',
      }),
      s.isSCorporation({ country: 'Vietnam', organizationType: 's-corp' }),
      s.isSCorporation(null),
      l.returnFor('c-corp'),
      l.returnFor('s-corp'),
    ],
    [
      true,
      false,
      false,
      false,
      { form: 'Form 1120', to: '/form-1120' },
      { form: 'Form 1120-S', to: '/form-1120-s' },
    ],
    'a US S corporation only; Form 1120 and Form 1120-S linked both ways'
  );
  t.deepEqual(
    [
      l.form1120Refusal(
        typeRefusal({
          organizationType: 'c-corp',
          day: '2025-01-01',
          sCorporationFrom: '2026-01-01',
        }),
        '2025',
        'FORM_1120S_NOT_AN_S_CORPORATION'
      ),
      l.form1120Refusal(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
          reason: 'FORM_1120S_NOT_AN_S_CORPORATION',
          countryCode: 'vn',
        }),
        '2025',
        'FORM_1120S_NOT_AN_S_CORPORATION'
      ),
    ],
    [
      {
        kind: 'type',
        type: 'c-corp',
        onDay: '2025-01-01',
        sFrom: '2026-01-01',
      },
      { kind: 'type', type: null, onDay: null, country: 'vn' },
    ],
    'the refusal’s day (`day`), the S start and the country read from the details'
  );
});

test('ui r161 2 (Q2, Q3): the checks first, in the card’s words; the owner’s way to settle one, a viewer’s none; hidden when none', async (t) => {
  const s = await sheet();
  const sections = allNodes(s.root)
    .filter((n) => n.tag === 'section')
    .map((n) => n.props['data-test']);
  t.deepEqual(
    sections.slice(0, 2),
    ['form-1120-s-checks', 'form-1120-s-page1'],
    'the checks come first, before Page 1'
  );
  const checks = byTest(s.root, 'form-1120-s-checks')!;
  t.ok(
    flat(checks).startsWith(en()['f1120s.checksTitle']),
    'headed “Distribution checks for your tax preparer”'
  );
  const items = allNodes(checks).filter((n) => n.tag === 'li');
  const head = (li: TestNode) =>
    flat(li)
      .slice(0, flat(li).indexOf(flat(byTest(li, 'note'))))
      .trim();
  t.deepEqual(
    items.map(head),
    [
      `${en()['distChecks.name.wages']} · Alex Park (sample) · ${
        en()['distChecks.status.unknown']
      }`,
      `${en()['distChecks.name.wages']} · Riley Chen (sample) · ${
        en()['distChecks.status.unknown']
      }`,
      `${en()['distChecks.name.proportion']} · Alex Park (sample) · ${
        en()['distChecks.status.listed']
      }`,
      `${en()['distChecks.name.proportion']} · Riley Chen (sample) · ${
        en()['distChecks.status.listed']
      }`,
    ],
    'name · shareholder · status, in the approval card’s words'
  );
  t.deepEqual(
    items.map((li) => [
      byTest(li, 'note')?.props.lang,
      flat(byTest(li, 'note')) ===
        FORM_1120S_CORP.checks[items.indexOf(li)].note,
    ]),
    items.map(() => ['en', true]),
    'each with the server’s note, marked English'
  );
  const fixes = allByTest(checks, 'form-1120-s-check-fix');
  t.deepEqual(
    fixes.map((f) => [f.props.href, flat(f)]),
    [
      ['/shareholders?focus=codes', en()['f1120s.checks.statePayroll']],
      ['/shareholders?focus=codes', en()['f1120s.checks.statePayroll']],
    ],
    'the owner: state the payroll code on the Shareholders page (set5), for each no-wages check that names it'
  );
  s.unmount();

  const v = await sheet(FORM_1120S_NO_AAA, 'viewer');
  t.deepEqual(
    [
      allByTest(v.root, 'form-1120-s-check-fix').length,
      !!byTest(v.root, 'form-1120-s-opening-fix'),
      flat(byTest(v.root, 'form-1120-s-opening')),
    ],
    [0, false, en()['f1120s.opening.unknown']],
    'a viewer: the same words, no way into Settings'
  );
  v.unmount();

  const o = await sheet(FORM_1120S_NO_AAA);
  const aaa = allNodes(byTest(o.root, 'form-1120-s-checks')!).find(
    (n) => n.tag === 'li' && n.props['data-check'] === 'beyond-aaa'
  )!;
  t.deepEqual(
    [
      flat(aaa).startsWith(
        `${en()['distChecks.name.aaa']} · ${en()['distChecks.status.unknown']}`
      ),
      byTest(aaa, 'form-1120-s-check-fix')?.props.href,
      flat(byTest(aaa, 'form-1120-s-check-fix')),
    ],
    [true, '/settings?focus=s-corp-aaa', en()['f1120s.opening.open']],
    'beyond the AAA can’t be told without line 1: no shareholder named, the owner’s way to state the opening AAA'
  );
  o.unmount();

  const none = await sheet({ ...FORM_1120S_CORP, checks: [] });
  t.notOk(
    byTest(none.root, 'form-1120-s-checks'),
    'hidden when there are none'
  );
  none.unmount();
});

test('ui r161 3: Schedule K by line; line 18 tied to the books, each difference in words and never signed; M-1', async (t) => {
  const usd = await money();
  const s = await sheet();
  const k = byTest(s.root, 'form-1120-s-schedule-k')!;
  t.ok(flat(k).startsWith(en()['f1120s.kTitle']), 'headed');
  t.deepEqual(
    [
      allByTest(s.root, 'gloss').length,
      flat(
        allNodes(row(s.root, 'form-1120-s-page1', '22')!).find(
          (n) => n.props.lang === 'en'
        )
      ),
    ],
    [0, en()['f1120s.line.22']],
    'en: page 1 as printed, no gloss under it'
  );
  t.deepEqual(
    [
      flat(byTest(row(s.root, 'form-1120-s-schedule-k', '1'), 'value')),
      flat(byTest(row(s.root, 'form-1120-s-schedule-k', '2'), 'value')),
      byTest(row(s.root, 'form-1120-s-schedule-k', '1'), 'note')?.props.lang,
      flat(byTest(row(s.root, 'form-1120-s-schedule-k', '18'), 'value')),
    ],
    [usd('139000.00'), en()['scheduleC.listed'], 'en', usd('140000.00')],
    'line 1 with its note (English), a listed line For the preparer, line 18'
  );
  const tie = byTest(s.root, 'form-1120-s-tie')!;
  t.deepEqual(
    allNodes(tie)
      .filter((n) => n.tag === 'li')
      .map((li) => flat(li).split(' ').slice(0, 6).join(' ')),
    [
      w('f1120s.diff.outside', {
        account: 'Federal Income Tax',
        amount: usd('300.00'),
      })
        .split(' ')
        .slice(0, 6)
        .join(' '),
      w('f1120s.diff.nondeductible', { amount: usd('1500.00') })
        .split(' ')
        .slice(0, 6)
        .join(' '),
    ],
    'each difference in the page’s words'
  );
  t.equal(
    flat(byTest(tie, 'form-1120-s-ties')),
    en()['f1120.ties'],
    'it ties: “Every difference is explained.”'
  );
  t.equal(
    flat(byTest(s.root, 'form-1120-s-m1-tie')),
    en()['f1120s.m1Ties'],
    'M-1 line 8 equals Schedule K line 18'
  );
  s.unmount();

  const off: Form1120S = {
    ...FORM_1120S_CORP,
    taxDepreciation: '7000.00',
    tie: {
      ...FORM_1120S_CORP.tie,
      line18: '133000.00',
      differences: [
        ...FORM_1120S_CORP.tie.differences,
        { kind: 'taxExempt', amount: '-400.00', why: 'tax-exempt interest' },
        {
          kind: 'depreciation',
          amount: '-7000.00',
          why: 'the tax depreciation given',
        },
      ],
      ties: false,
      difference: '-6600.00',
    },
    scheduleM1: {
      ...FORM_1120S_CORP.scheduleM1,
      tie: {
        ...FORM_1120S_CORP.scheduleM1.tie,
        line8: '139000.00',
        ties: false,
      },
    },
  };
  const o = await sheet(off);
  const tieText = flat(byTest(o.root, 'form-1120-s-tie'));
  t.ok(
    tieText.includes(w('f1120s.diff.taxExempt', { amount: usd('400.00') })) &&
      tieText.includes(
        w('f1120s.diff.depreciationMore', { amount: usd('7000.00') })
      ),
    'tax-exempt income and more tax depreciation, in words with plain amounts'
  );
  t.equal(
    flat(byTest(o.root, 'form-1120-s-ties')),
    w('f1120s.tieMiss.less', { amount: usd('6600.00') }),
    'line 18 off the books: the way and a plain amount'
  );
  t.equal(
    flat(byTest(o.root, 'form-1120-s-m1-tie')),
    w('f1120s.m1Miss.less', { amount: usd('1000.00') }),
    'M-1: the way and a plain amount'
  );
  t.notOk(
    /[-−]\s?\$?(6,600|7,000|400|1,000)/.test(flat(o.root)),
    'never signed'
  );
  t.ok(
    flat(byTest(o.root, 'form-1120-s-tax-depreciation')).startsWith(
      w('f1120s.taxDepreciationGiven', { amount: usd('7000.00') })
    ),
    'the tax depreciation for line 14, said'
  );
  o.unmount();
});

test('ui r161 4: Schedule M-2, column (a): (b)–(d) for the preparer once; line 1 by how it is known; the year’s distributions', async (t) => {
  const usd = await money();
  const s = await sheet();
  const m2 = byTest(s.root, 'form-1120-s-schedule-m2')!;
  t.ok(flat(m2).startsWith(en()['f1120s.m2Title']), 'headed');
  t.equal(
    flat(m2).split(en()['scheduleC.listed']).length - 1,
    1,
    'For the preparer once, for columns (b)–(d)'
  );
  t.ok(
    flat(byTest(m2, 'form-1120-s-m2-other-columns')).startsWith(
      en()['f1120s.m2OtherColumns']
    ),
    'naming the three columns'
  );
  const opening = byTest(m2, 'form-1120-s-opening')!;
  t.deepEqual(
    [opening.props['data-by'], flat(opening)],
    ['stated', w('f1120s.opening.stated', { amount: usd('0.00') })],
    'line 1 as stated by the owner, under line 1'
  );
  t.ok(
    flat(row(s.root, 'form-1120-s-schedule-m2', '8')).endsWith(usd('90500.00')),
    'line 8, column (a)'
  );
  const dists = allNodes(byTest(m2, 'form-1120-s-distributions')!).filter(
    (n) => n.tag === 'li'
  );
  const fmt = await import('../src/lib/format');
  t.deepEqual(
    [dists.length, flat(dists[0]), flat(dists[2]), flat(dists[3])],
    [
      5,
      w('f1120s.dist', {
        date: fmt.day('2025-12-15'),
        amount: usd('30000.00'),
        kind: en()['f1120s.distKind.cash'],
        party: 'Alex Park (sample)',
        reference: 'JV-1008',
      }),
      w('f1120s.distNoParty', {
        date: fmt.day('2025-12-22'),
        amount: usd('2000.00'),
        kind: en()['f1120s.distKind.cash'],
        reference: FORM_1120S_CORP.scheduleM2.distributions[2].referenceName,
      }),
      w('f1120s.dist', {
        date: fmt.day('2025-12-28'),
        amount: usd('5000.00'),
        kind: en()['f1120s.distKind.property'],
        party: 'Alex Park (sample)',
        reference: FORM_1120S_CORP.scheduleM2.distributions[3].referenceName,
      }),
    ],
    'each distribution dated, with its shareholder or none, cash or property'
  );
  t.equal(
    byTest(m2, 'form-1120-s-m2-note')?.props.lang,
    'en',
    'the server’s note, English'
  );
  s.unmount();

  for (const [by, key] of [
    ['rolled', 'f1120s.opening.rolled'],
    ['firstSYear', 'f1120s.opening.firstSYear'],
  ] as const) {
    const p = await sheet({
      ...FORM_1120S_CORP,
      scheduleM2: {
        ...FORM_1120S_CORP.scheduleM2,
        opening: {
          ...FORM_1120S_CORP.scheduleM2.opening,
          by,
          amount: '1200.00',
        },
      },
    });
    t.equal(
      flat(byTest(p.root, 'form-1120-s-opening')),
      w(key, { amount: usd('1200.00') }),
      `line 1 ${by}`
    );
    p.unmount();
  }
  const u = await sheet(FORM_1120S_NO_AAA);
  const op = byTest(u.root, 'form-1120-s-opening')!;
  t.deepEqual(
    [
      flat(op).startsWith(en()['f1120s.opening.unknown']),
      byTest(op, 'form-1120-s-opening-fix')?.props.href,
      allByTest(byTest(u.root, 'form-1120-s-schedule-m2'), 'unknown').length,
    ],
    [true, '/settings?focus=s-corp-aaa', 4],
    'line 1 unknown: the owner states it on the S corporation card; the lines it carries show no figure'
  );
  u.unmount();
});

test('ui r161 5 (Q1): one K-1 block per shareholder: the share of the year in words, each box, box 16 code D; the note once', async (t) => {
  const usd = await money();
  const s = await sheet();
  const k1 = byTest(s.root, 'form-1120-s-k1')!;
  const blocks = allNodes(k1).filter((n) => n.props['data-shareholder']);
  t.deepEqual(
    blocks.map((b) => b.props['data-shareholder']),
    ['Alex Park (sample)', 'Riley Chen (sample)'],
    'a block for each shareholder'
  );
  const alex = blocks[0];
  t.deepEqual(
    [
      flat(byTest(alex, 'share')),
      allNodes(byTest(alex, 'boxes')!)
        .filter((n) => n.tag === 'li')
        .map((n) => n.props['data-box']),
      flat(byTest(alex, 'distributions')),
    ],
    [
      w('f1120s.k1Share', { percent: '60', days: 21900 }),
      ['1', '4', '16 C'],
      w('f1120s.k1Distributions', { amount: usd('35000.00') }),
    ],
    'Product/UX S4: “Share of the year: 60% (21900 share-days: shares held × days).”; the boxes; box 16 D'
  );
  t.ok(
    flat(
      allNodes(byTest(alex, 'boxes')!).find((n) => n.props['data-box'] === '1')
    ).startsWith(
      `${w('f1120s.k1Box', { box: '1' })} · Ordinary business income`
    ),
    'each box with its label as printed'
  );
  t.deepEqual(
    [
      allByTest(k1, 'form-1120-s-k1-note').length,
      byTest(k1, 'form-1120-s-k1-note')?.props.lang,
    ],
    [1, 'en'],
    'the server’s K-1 note once, English'
  );
  s.unmount();
  const none = await sheet({ ...FORM_1120S_CORP, k1: [] });
  t.notOk(byTest(none.root, 'form-1120-s-k1'), 'no shareholders, no K-1s');
  none.unmount();
});

test('ui r161 6: the preparer’s items by name; a place said as “Schedule K, line 16d”; an item the page doesn’t know shows its id (ui r163)', async (t) => {
  const usd = await money();
  const items = [
    ...FORM_1120S_CORP.forThePreparer,
    { item: 'something-new', line: 'K 17d', amount: null, note: 'new' },
    { item: 'stock-movements', line: 'M-2 (a) 7', amount: '10.00', note: 'x' },
  ];
  const s = await sheet({ ...FORM_1120S_CORP, forThePreparer: items });
  const li = (item: string) =>
    allNodes(byTest(s.root, 'form-1120-s-preparer')!).find(
      (n) => n.tag === 'li' && n.props['data-item'] === item
    )!;
  const title = (item: string) =>
    flat(allNodes(li(item)).find((n) => n.props.class === 'font-semibold'));
  t.deepEqual(
    [
      title('lines-23a-28'),
      title('property-distributions'),
      title('something-new'),
    ],
    [
      en()['f1120s.preparer.lines-23a-28'],
      en()['f1120s.preparer.property-distributions'],
      'something-new',
    ],
    'by name; unknown: its id, never its line twice (ui r163)'
  );
  t.ok(
    flat(li('property-distributions')).includes(
      w('f1120.onScheduleLine', {
        schedule: 'Schedule K',
        line: '16d',
        amount: usd('5000.00'),
      })
    ) &&
      flat(li('meals-exceptions')).includes(
        w('f1120.onLine', { line: '20', amount: usd('2000.00') })
      ) &&
      flat(li('stock-movements')).includes(
        w('f1120.onScheduleLine', {
          schedule: 'Schedule M-2',
          line: '7',
          amount: usd('10.00'),
        })
      ),
    'Schedule K, line 16d; Line 20; Schedule M-2, line 7 (ui r163)'
  );
  t.ok(
    allNodes(byTest(s.root, 'form-1120-s-preparer')!)
      .filter((n) => n.tag === 'li')
      .every((n) => allNodes(n).some((x) => x.props.lang === 'en')),
    'each server note English'
  );
  s.unmount();
});

test('ui r161 7: vi: page 1 glossed under the English label; headings in Vietnamese; every server sentence English', async (t) => {
  const s = await sheet(FORM_1120S_CORP, 'owner', 'vi');
  const r22 = row(s.root, 'form-1120-s-page1', '22')!;
  t.deepEqual(
    [
      flat(allNodes(r22).find((n) => n.props.lang === 'en')),
      flat(byTest(r22, 'gloss')),
    ],
    [
      'Ordinary business income (loss). Subtract line 21 from line 6',
      words('vi')['f1120s.line.22'],
    ],
    'line 22: as printed, then its Vietnamese'
  );
  t.ok(
    flat(byTest(s.root, 'form-1120-s-checks')).startsWith(
      words('vi')['f1120s.checksTitle']
    ),
    'the checks’ heading in Vietnamese'
  );
  const notes = [
    ...allByTest(s.root, 'note'),
    byTest(s.root, 'form-1120-s-k1-note')!,
    byTest(s.root, 'form-1120-s-m2-note')!,
  ];
  t.ok(
    notes.length > 6 && notes.every((n) => n.props.lang === 'en'),
    'the server’s sentences marked English'
  );
  s.unmount();
});

test('ui r161 8 (S3-1 and its Correction): the refusals in words', async (t) => {
  const fmt = await import('../src/lib/format');
  const words1 = async (
    details: Record<string, unknown>,
    fy = '2025-01-01'
  ) => {
    as('owner', 'en', 'United States', 'c-corp', fy);
    const p = await mountPage(PAGE, {
      route: '/form-1120-s?taxYear=2025',
      mocks: mocks(() => typeRefusal(details)),
    });
    const box = p.one('form-1120-s-refused');
    const out = {
      text: flat(box),
      link: allNodes(box!).find((n) => n.tag === 'a')?.props.href ?? null,
      linkText: flat(allNodes(box!).find((n) => n.tag === 'a')),
      sheet: !!p.one('form-1120-s-sheet'),
    };
    p.unmount();
    return out;
  };
  const head = (date: string, type: string) =>
    w('f1120s.refused.typeOn', {
      date: fmt.day(date),
      type: en()[`orgType.${type}`],
    });
  const itsReturn = `${en()['f1120.refused.itsReturn']} Form 1120.`;
  const ifWrong = en()['f1120.refused.ifWrong'];
  const c = await words1({ organizationType: 'c-corp', day: '2025-01-01' });
  t.deepEqual(
    [c.text, c.link, c.linkText, c.sheet],
    [
      `${head('2025-01-01', 'c-corp')} ${itsReturn} ${ifWrong}`,
      '/form-1120',
      'Form 1120',
      false,
    ],
    'a C corporation: its type in the owner’s words, Form 1120 linked (the stop outside the link: Product/UX r161 S4), Settings; no sheet'
  );
  const later = await words1({
    organizationType: 'c-corp',
    day: '2025-01-01',
    sCorporationFrom: '2026-01-01',
  });
  t.equal(
    later.text,
    `${head('2025-01-01', 'c-corp')} ${itsReturn} ${w(
      'f1120s.refused.fromLater',
      { date: fmt.day('2026-01-01'), year: '2026' }
    )} ${ifWrong}`,
    'Product/UX r161 S3-1: the type, its return, then “choose 2026 or later”, then Settings, each sentence spaced'
  );
  const inside = await words1({
    organizationType: 'c-corp',
    day: '2025-01-01',
    sCorporationFrom: '2025-04-01',
  });
  t.equal(
    inside.text,
    `${head('2025-01-01', 'c-corp')} ${itsReturn} ${w(
      'f1120s.refused.fromInside',
      { date: fmt.day('2025-04-01') }
    )} ${ifWrong}`,
    'S from inside the year: an election takes effect at a tax year’s start; the preparer checks (never “two short tax years”)'
  );
  const ended = await words1({ organizationType: 'c-corp', day: '2025-09-01' });
  t.equal(
    ended.text,
    `${head('2025-09-01', 'c-corp')} ${itsReturn} ${
      en()['f1120s.refused.ended']
    } ${ifWrong}`,
    'S ended inside the year: two short tax years, the preparer’s'
  );
  const partner = await words1({
    organizationType: 'partnership',
    day: '2025-01-01',
  });
  t.deepEqual(
    [partner.text, partner.link],
    [
      `${head('2025-01-01', 'partnership')} ${
        en()['f1120.refused.itsReturn']
      } Form 1065. ${ifWrong}`,
      '/form-1065',
    ],
    'a partnership: Form 1065 named and linked (ui r162)'
  );
  const notUs = await words1({ countryCode: 'vn' });
  t.equal(
    notUs.text,
    en()['f1120s.refused.notUs'],
    'not a US company: said, nothing else'
  );
  t.notOk(
    [c, later, inside, ended, partner, notUs].some((x) =>
      /FORM_1120S|BUSINESS_RULE/.test(x.text)
    ),
    'never a code'
  );

  as('owner');
  for (const [year, key, vars] of [
    ['2026', 'f1120s.refused.later', { year: '2026', years: '2025' }],
    ['2024', 'f1120s.refused.earlier', { year: '2024', years: '2025' }],
    ['2023', 'f1120s.refused.noFiscalYear', { year: '2023' }],
  ] as const) {
    const p = await mountPage(PAGE, {
      route: `/form-1120-s?taxYear=${year}`,
      mocks: mocks(answer),
    });
    t.equal(p.text('form-1120-s-refused'), w(key, vars), `${year}: ${key}`);
    p.unmount();
  }
});

test('ui r161 9: the page: reads the view, the preview on top, line 14’s tax depreciation into the address, CSV and Print', async (t) => {
  as('owner');
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/form-1120-s?taxYear=2025',
    mocks: mocks(answer),
  });
  t.deepEqual(
    reads,
    [{ name: 'form-1120s-summary', query: { taxYear: '2025' } }],
    'reads the 1120-S view for the address’s year'
  );
  t.ok(
    page.before('form-1120-s-preview', 'form-1120-s-sheet'),
    'the preview on top'
  );
  t.ok(page.one('csv') && page.one('form-1120-s-print'), 'CSV and Print');
  // issue 143: the card is for line 14; the owner sets it there.
  t.deepEqual(
    [
      flat(page.one('tax-dep-line')),
      flat(page.one('tax-dep-open')),
      page.one('tax-dep-view-form') ?? null,
    ],
    [
      en()['taxDep.none']
        .replace('{line}', '14')
        .replace('{year}', '2025'),
      'Set',
      null,
    ],
    'the tax depreciation is for line 14; the owner gets Set'
  );
  page.unmount();
  // A viewer: a one-off figure for this view, into the address.
  as('viewer');
  reads = [];
  const seen = await mountPage(PAGE, {
    route: '/form-1120-s?taxYear=2025',
    mocks: mocks(answer),
  });
  t.notOk(seen.one('tax-dep-open'), 'a viewer: no Set');
  const input = allNodes(seen.root).find(
    (n) => n.tag === 'input' && n.props.id === 'tax-dep-view'
  )!;
  (input.props.onInput as (e: unknown) => void)({
    target: { value: '7,000.00' },
  });
  await settle(2);
  await (
    seen.one('tax-dep-view-form')!.props.onSubmit as (e: unknown) => unknown
  )({ preventDefault() {} });
  await settle(4);
  t.deepEqual(
    [seen.route().query, reads[reads.length - 1].query],
    [
      { taxYear: '2025', taxDepreciation: '7000.00' },
      { taxYear: '2025', taxDepreciation: '7000.00' },
    ],
    'Show: into the address, and read with it'
  );
  seen.unmount();
});

test('ui r161 10: Reports → Form 1120-S for a US S corporation only; a viewer reads it too', async (t) => {
  const navFor = async (country: string, type: string | null) => {
    as('owner', 'en', country, type);
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page.
      route: '/reports',
      props: { section: 'nav.reports' },
      mocks: mocks(() => ({})),
    });
    const hrefs = allNodes(n.root)
      .filter((x) => x.tag === 'a')
      .map((x) => x.props.href);
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/form-1120-s'
    );
    n.unmount();
    // G3 S6: the link's name; its line on what the page shows follows it.
    const nameOf = (a: TestNode) =>
      allNodes(a).find((x) =>
        String(x.props.class ?? '').includes('section-link-name')
      );
    return [link ? flat(nameOf(link)) : null, hrefs.includes('/form-1120')];
  };
  t.deepEqual(
    [
      await navFor('United States', 's-corp'),
      await navFor('United States', 'c-corp'),
      await navFor('United States', 'partnership'),
      await navFor('Vietnam', 's-corp'),
    ],
    [
      [en()['nav.form1120s'], false],
      [null, true],
      [null, false],
      [null, false],
    ],
    'Form 1120-S for a US S corporation, Form 1120 for a C corporation'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [
      cred.viewerMayOpen('form-1120-s'),
      nav.ROUTE_TITLES['form-1120-s'],
      cred.readText((k) => en()[k] ?? k, {
        id: 'r1',
        credential: 'c1',
        credentialKind: 'approver',
        at: '2026-12-11T00:00:00Z',
        route: 'form-1120s-summary',
        path: '/api/view/form-1120s-summary',
        query: { taxYear: '2025' },
        kind: { view: 'form-1120s-summary', params: {} },
      } as Any),
    ],
    [true, 'f1120s.title', en()['nav.form1120s']],
    'a viewer opens it; the tab’s title; a named approver’s read in words'
  );
});

test('ui r161 11: the words, in en, vi and pl', async (t) => {
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('f1120s.') || k === 'nav.form1120s'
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
    FORM_1120S_CORP.page1
      .map((l) => [l.line, l.label])
      .filter(([l, label]) => en()[`f1120s.line.${l}`] !== label),
    [],
    'en: each page 1 line’s words are the label as printed'
  );
  const ITEMS = [
    'lines-23a-28',
    'm2-columns-b-d',
    'meals-exceptions',
    'property-distributions',
    'distributions-not-named',
    'distributions-declared-not-paid',
    'distributions-declared-before',
    'distributions-paid-over-declared',
    'distributions-paid-over-declared-unnamed',
    'opening-owed-to-shareholders',
    'net-negative-adjustment',
    'shareholder-loans',
    'shareholder-payable-debit',
    'shareholder-tax-paid',
    'stock-movements',
    'section-1377a2-election',
    'short-tax-year',
    'capital-gains',
    'rental-real-estate',
    'form-4562',
    'form-1125-a',
    'form-1125-e',
  ];
  t.deepEqual(
    ITEMS.filter((i) => !en()[`f1120s.preparer.${i}`]),
    [],
    'en: words for each of the 22 items the server lists'
  );
  t.deepEqual(
    [
      en()['f1120s.preparer.shareholder-loans'],
      en()['f1120s.preparer.shareholder-payable-debit'],
    ],
    [
      // ui r164 (Product/UX r163b S4): the place follows after the “·”.
      'Loans to shareholders',
      'A shareholder’s debit on a payable: advance or loan?',
    ],
    'Product/UX S4s: the two titles'
  );
  t.notOk(
    keys.some((k) => /\.(other|one|few|many)$/.test(k)),
    'no key ends like a plural category'
  );
});

test('ui r163 (Product/UX, the preparer titles): every item the view can send has a title in en, vi and pl; M-2’s places in words; the same item twice', async (t) => {
  const fs = await import('fs');
  const view = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/tools/usForm1120S.ts'),
    'utf8'
  );
  const ids = [
    ...new Set([...view.matchAll(/\bitem: '([a-z0-9-]+)'/g)].map((m) => m[1])),
    // tools r171b's, worded ahead of its merge.
    'c-year-dividend-returned',
    // tools r175's (Product/UX words-r175 Q3), worded ahead of its merge.
    'distribution-counted-earlier',
  ];
  t.ok(ids.length >= 24, `the view’s items read (${ids.length})`);
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    t.deepEqual(
      ids.filter((i) => !words(lang)[`f1120s.preparer.${i}`]),
      [],
      `${lang}: each has a title`
    );
  const usd = await money();
  const base = { amount: null, note: 'synthetic' };
  const items = [
    ...ids.map((item) => ({ ...base, item, line: 'top of page 1' })),
    {
      ...base,
      item: 'distribution-returned',
      line: 'M-2 (a) 3',
      amount: '500.00',
    },
    {
      ...base,
      item: 'c-year-dividend-returned',
      line: 'M-2 (c)',
      amount: '1000.00',
    },
  ];
  const s = await sheet({ ...FORM_1120S_CORP, forThePreparer: items });
  const lis = allNodes(byTest(s.root, 'form-1120-s-preparer')!).filter(
    (n) => n.tag === 'li' && n.props['data-item']
  );
  const title = (n: TestNode) =>
    flat(allNodes(n).find((x) => x.props.class === 'font-semibold'));
  t.deepEqual(
    lis.map(title),
    items.map((i) => en()[`f1120s.preparer.${i.item}`]),
    'each title in words, the same item twice (keyed by place)'
  );
  t.deepEqual(
    lis.slice(-2).map((n) =>
      flat(n)
        .split(' · ')[1]
        .replace(/ ?synthetic$/, '')
    ),
    [
      w('f1120.onScheduleLine', {
        schedule: 'Schedule M-2',
        line: '3',
        amount: usd('500.00'),
      }),
      w('f1120.onScheduleColumn', {
        schedule: 'Schedule M-2',
        column: 'c',
        amount: usd('1000.00'),
      }),
    ],
    'Product/UX S4: “Schedule M-2, line 3”, “Schedule M-2, column (c)”'
  );
  s.unmount();
});

test('ui r164/r165 (Product/UX words-r164, r164 S4): a net negative adjustment has no bracketed place; with an amount, the place once after the “·”', async (t) => {
  const usd = await money();
  const item = (amount: string | null) => ({
    item: 'net-negative-adjustment',
    line: 'M-2 (a) 7',
    amount,
    note: 'synthetic',
  });
  const s = await sheet({
    ...FORM_1120S_CORP,
    forThePreparer: [item(null), item('250.00')],
  });
  const lis = allNodes(byTest(s.root, 'form-1120-s-preparer')!).filter(
    (n) => n.tag === 'li' && n.props['data-item']
  );
  t.deepEqual(
    lis.map((n) =>
      flat(n)
        .replace(/ ?synthetic$/, '')
        .replace(/\s+/g, ' ')
        .trim()
    ),
    [
      en()['f1120s.preparer.net-negative-adjustment'],
      `${en()['f1120s.preparer.net-negative-adjustment']} · ${w(
        'f1120.onScheduleLine',
        { schedule: 'Schedule M-2', line: '7', amount: usd('250.00') }
      )}`,
    ],
    'no amount: the title alone; an amount: the place once, after the “·” (Product/UX r164 S4)'
  );
  t.deepEqual(
    [
      en()['f1120s.preparer.net-negative-adjustment'],
      en()['f1120s.preparer.net-negative-adjustment'],
      en()['f1120s.preparer.lines-23a-28'],
      words('en')['f1120.preparer.schedule-m2-line-1'],
    ],
    [
      'A net negative adjustment',
      'A net negative adjustment',
      'Tax and payments (lines 23a–28)',
      'Carried from last year’s return',
    ],
    'lines 23a–28 never has an amount: its bracket stays; 1120’s M-2 line 1 says “line 1” once'
  );
  s.unmount();
  t.end();
});

test('ui r163b (verifier’s milestone S2): the year’s shareholders not all recorded: k1 null; the page renders, the view’s sentence in the K-1s’ place, for the owner and a viewer', async (t) => {
  const note =
    'No shareholders are recorded for this year: the owner records them on the Shareholders page, under Lists; the K-1s come then.';
  const noK1: Form1120S = { ...FORM_1120S_CORP, k1: null, k1Note: note };
  for (const who of ['owner', 'viewer'] as const) {
    as(who);
    const page = await mountPage(PAGE, {
      route: '/form-1120-s?taxYear=2025',
      mocks: mocks(() => ({ form1120s: noK1 })),
    });
    try {
      const box = page.one('form-1120-s-k1');
      const none = page.one('form-1120-s-k1-none');
      t.deepEqual(
        [
          !!page.one('form-1120-s-sheet'),
          !!page.one('form-1120-s-preparer'),
          !!box,
          allNodes(none!)
            .filter((n) => n.tag === 'p')
            .map(flat),
          page.one('form-1120-s-k1-why')?.props.lang,
          allNodes(box!).filter((n) => n.props['data-shareholder']).length,
          page.one('form-1120-s-k1-note'),
        ],
        [true, true, true, [en()['f1120s.k1None'], note], 'en', 0, null],
        `${who}: the sheet whole; the K-1s’ place: our line (words-r163b Q1), then the view’s sentence once, in English; no K-1 blocks`
      );
    } finally {
      page.unmount();
    }
  }
  const s = await sheet();
  t.deepEqual(
    [
      allNodes(byTest(s.root, 'form-1120-s-k1')!).filter(
        (n) => n.props['data-shareholder']
      ).length,
      byTest(s.root, 'form-1120-s-k1-none') ?? null,
      flat(byTest(s.root, 'form-1120-s-k1-note')),
    ],
    [FORM_1120S_CORP.k1!.length, null, FORM_1120S_CORP.k1Note],
    'with K-1s: the blocks and the note, as before'
  );
  s.unmount();
});

test('ui r161: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
