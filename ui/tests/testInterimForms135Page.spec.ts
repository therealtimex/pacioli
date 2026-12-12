/**
 * core2 r135 (issue 110, the lead's core2-task r135), on synthetic data only,
 * with the API mocked: Statutory forms and Circular 99's interim statements
 * (B01a-DN, B02a-DN, B03a-DN).
 * - An interim statement takes its period (from, to), even B01a-DN, which is
 *   at the period's end; the page offers the fiscal year's quarters and its
 *   first half as buttons, the chosen one pressed.
 * - Any other period: the form isn't read (no refusal to wait for), and the
 *   page says what the statement is for; no CSV or PDF button.
 * - Read: the period said in words, and the readings where the circular is
 *   unclear, as a question for the accountant, in en, vi and pl, with no
 *   internal id.
 * - A Circular 133 company is never offered them.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { amt, day } from '../src/lib/format';
import { INTERIM_READING_KEYS } from '../src/lib/reports';
import { VN_TT99_INTERIM } from '../../regional/forms/vnTT99Interim';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const PAGE = path.join(pages, 'StatutoryForms.vue');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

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
  }
  return shared;
}
const Y = '2026';
function asOwner(lang: Lang, type: string) {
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
      fiscalYearStart: `${Y}-01-01`,
      fiscalYearEnd: `${Y}-12-31`,
      organizationType: type,
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const apiMocks = (api: Record<string, unknown>) => ({
  'lib/focusHeading': { ...focusHeading },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': { api, token: () => TOKEN, handleError },
  'lib/download': {
    downloadBytes() {},
    downloadText() {},
    fileText: (x: string) => x,
  },
});
const fillIn = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const click = async (n: TestNode | undefined) => {
  for (const h of [n?.props.onClick].flat())
    if (typeof h === 'function') await (h as (e: unknown) => unknown)({});
  await settle(8);
};

const B99 =
  'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B02a-DN';
const P = (
  key: string,
  local: string,
  en: string,
  fromDate: string,
  toDate: string
) => ({ key, name: { local, en }, fromDate, toDate });
const PERIODS = [
  P('Q1', 'Quý I', 'Q1', `${Y}-01-01`, `${Y}-03-31`),
  P('Q2', 'Quý II', 'Q2', `${Y}-04-01`, `${Y}-06-30`),
  P('Q3', 'Quý III', 'Q3', `${Y}-07-01`, `${Y}-09-30`),
  P('Q4', 'Quý IV', 'Q4', `${Y}-10-01`, `${Y}-12-31`),
  P('H1', '6 tháng đầu năm', 'First half', `${Y}-01-01`, `${Y}-06-30`),
];
const summary = (
  id: string,
  kind: 'position' | 'period',
  applies: boolean,
  interim: boolean,
  interimSet?: 'full' | 'condensed'
) => ({
  id,
  country: 'Vietnam',
  name: { local: `Mẫu ${id}`, en: `Form ${id}` },
  basis: B99,
  kind,
  columns: [],
  status: 'preview',
  statusNote: null,
  applies,
  ...(interim ? { interim: true, periods: PERIODS } : {}),
  ...(interimSet ? { interimSet } : {}),
});
const LIST = (t99: boolean) => ({
  statutoryForms: {
    asOf: `${Y}-06-30`,
    organizationType: t99 ? 'tt99' : 'tt133',
    count: 5,
    forms: [
      summary('VN-B01-DN', 'position', t99, false),
      summary('VN-B01a-DN', 'position', t99, true, 'full'),
      summary('VN-B02a-DN', 'period', t99, true, 'full'),
      summary('VN-B03a-DN', 'period', t99, true, 'full'),
      // core2 r136b: the condensed set's B02b-DN.
      summary('VN-B02b-DN', 'period', t99, true, 'condensed'),
    ],
  },
});
const HALF_EN =
  "A question for your accountant: the form prints a quarter's columns and the year to date's. For the first half, Pacioli shows both pairs, which hold the same six months. If it takes only one pair, Pacioli will drop the second.";
const HALF_VI =
  'Câu hỏi cho kế toán của bạn: mẫu in cột của quý và cột lũy kế từ đầu năm; với 6 tháng đầu năm, Pacioli hiển thị cả hai cặp cột, cùng số liệu của 6 tháng. Nếu báo cáo chỉ cần một cặp cột, Pacioli sẽ bỏ cặp thứ hai.';
/** get_statutory_form's answer for an interim form over a period. */
/** ui r154: the form's source note, as the server gives one (TT99's is English). */
let NOTE: string | null = null;
/** v121 (issue 121): the books start inside Q2 with the year as one sum. */
let UNKNOWN = false;
const READ = (id: string, q: Any) => {
  const p = PERIODS.find((x) => x.fromDate === q.from && x.toDate === q.to)!;
  return {
    statutoryForm: {
      form: {
        id,
        country: 'Vietnam',
        name: { local: `Mẫu ${id}`, en: `Form ${id}` },
        basis: B99,
        kind: 'period',
        status: 'preview',
        statusNote: NOTE,
      },
      currency: 'VND',
      columns: [
        {
          key: 'current',
          label: {
            local: `${p.name.local} - Năm nay`,
            en: `${p.name.en}, this year`,
          },
          fromDate: p.fromDate,
          toDate: p.toDate,
        },
      ],
      lines: [
        {
          code: '01',
          label: { local: 'Doanh thu', en: 'Revenue' },
          level: 1,
          note: null,
          source: { kind: 'none', reason: 'synthetic' },
          amounts: { current: '0.00' },
          trace: [],
        },
        ...(UNKNOWN
          ? [
              {
                code: '60',
                label: { local: 'Lợi nhuận sau thuế', en: 'Profit after tax' },
                level: 1,
                note: null,
                source: { kind: 'formula', expression: '50-51-52' },
                amounts: { current: null },
                indeterminate: ['current'],
                trace: [],
              },
              {
                code: '51',
                label: { local: 'Thuế hiện hành', en: 'Current tax' },
                level: 1,
                note: null,
                source: { kind: 'formula', expression: '0' },
                amounts: { current: '0.00' },
                trace: [],
              },
            ]
          : []),
      ],
      checks: [],
      coverage: { unmapped: [], overlapping: [], oneSided: [] },
      leftOut: [],
      warnings: [],
      interim: {
        key: p.key,
        kind: p.key === 'H1' ? 'half' : 'quarter',
        fromDate: p.fromDate,
        toDate: p.toDate,
        fiscalYearStart: `${Y}-01-01`,
        name: p.name,
        readings:
          p.key === 'H1'
            ? [{ question: 'Q-110-5', words: { local: HALF_VI, en: HALF_EN } }]
            : [],
        ...(UNKNOWN
          ? {
              indeterminate: [
                {
                  column: 'current',
                  fromDate: p.fromDate,
                  toDate: p.toDate,
                  openingDate: `${Y}-05-01`,
                  openingEntries: ['JV-0001'],
                  accounts: [
                    {
                      account: '5111',
                      label: 'Doanh thu bán hàng hóa',
                      accountNumber: '5111',
                      amount: '-80.00',
                    },
                  ],
                  words: { local: 'synthetic vi', en: 'synthetic en' },
                },
              ],
            }
          : {}),
      },
      csv: `${id},synthetic`,
    },
  };
};
async function open(route: string, t99 = true, slow = false) {
  const calls: [string, Any][] = [];
  const page = await mountPage(PAGE, {
    route,
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        calls.push([name, q]);
        // core2 r136: the reads answer a task later, as the server does.
        if (slow) await new Promise((r) => setTimeout(r, 5));
        return name === 'statutory-forms' ? LIST(t99) : READ(q.form, q);
      },
      formPdf: async () => ({ bytes: new Uint8Array() }),
    }),
  });
  await settle(10);
  return { page, calls };
}
const reads = (calls: [string, Any][]) =>
  calls
    .filter((c) => c[0] === 'statutory-form')
    .map((c) => [
      c[1].form,
      c[1].from ?? null,
      c[1].to ?? null,
      c[1].asOf ?? null,
    ]);
const buttons = (page: Any) =>
  allNodes(page.one('form-interim-periods')!)
    .filter((n) => n.props['data-period'])
    .map((n) => [n.props['data-period'], flat(n), n.props['aria-pressed']]);

test('r135: B02a-DN on Q2: read for its period, the quarters and the first half offered, Q2 pressed, the period said', async (t) => {
  for (const lang of LANGS) {
    asOwner(lang, 'tt99');
    const m = words(lang);
    const { page, calls } = await open(
      `/forms?form=VN-B02a-DN&from=${Y}-04-01&to=${Y}-06-30`
    );
    try {
      const name = (k: string) =>
        lang === 'vi'
          ? PERIODS.find((p) => p.key === k)!.name.local
          : m[`forms.interim.period.${k}`];
      t.deepEqual(
        [reads(calls), buttons(page)],
        [
          [['VN-B02a-DN', `${Y}-04-01`, `${Y}-06-30`, null]],
          ['Q1', 'Q2', 'Q3', 'Q4', 'H1'].map((k) => [
            k,
            name(k),
            k === 'Q2' ? 'true' : 'false',
          ]),
        ],
        `${lang}: read once on its period; five periods, Q2 pressed`
      );
      t.equal(
        flat(page.one('form-interim')),
        fillIn(m['forms.interim.reads'], {
          period: m['forms.interim.periodIn.Q2'],
          from: day(`${Y}-04-01`),
          to: day(`${Y}-06-30`),
        }).replace(/\s+/g, ' '),
        `${lang}: the period said in words`
      );
      t.deepEqual(
        [
          page.byTest('form-interim-reading').length,
          !!page.one('form-interim-off'),
        ],
        [0, false],
        `${lang}: a quarter: no question on it`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('r135: the first half: its reading, as a question for the accountant, in each language, with no internal id', async (t) => {
  for (const lang of LANGS) {
    asOwner(lang, 'tt99');
    const m = words(lang);
    const { page } = await open(
      `/forms?form=VN-B02a-DN&from=${Y}-01-01&to=${Y}-06-30`
    );
    try {
      const said = page.byTest('form-interim-reading').map(flat);
      t.deepEqual(
        said,
        [
          lang === 'vi'
            ? HALF_VI
            : lang === 'en'
            ? HALF_EN
            : m['forms.interim.reading.halfYearColumns'],
        ],
        `${lang}: the reading in the page’s language`
      );
      t.ok(
        /^(A question for your accountant|Câu hỏi cho kế toán của bạn|Pytanie do Twojego księgowego): /.test(
          said[0]
        ) && !/Q-110|#\d/.test(flat(page.root)),
        `${lang}: said as a question for the accountant; no internal id on the page`
      );
      t.equal(
        buttons(page).find((b) => b[2] === 'true')?.[0],
        'H1',
        `${lang}: the first half pressed`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('r135: another period (the year): not read; the page says what it is for, offers the periods, no CSV or PDF; a period chosen reads it', async (t) => {
  asOwner('en', 'tt99');
  const m = words('en');
  const { page, calls } = await open(
    `/forms?form=VN-B02a-DN&from=${Y}-01-01&to=${Y}-12-31`
  );
  try {
    t.deepEqual(
      [
        reads(calls),
        flat(page.one('form-interim-off')),
        !!page.one('form-pdf'),
        !!page.one('csv'),
        buttons(page).filter((b) => b[2] === 'true'),
      ],
      [
        [],
        fillIn(m['forms.interim.choosePeriod'], { form: 'B02a-DN' }),
        false,
        false,
        [],
      ],
      'the year: no read, said in words, no CSV or PDF, nothing pressed'
    );
    const q2 = allNodes(page.one('form-interim-periods')!).find(
      (n) => n.props['data-period'] === 'Q2'
    );
    await click(q2);
    t.deepEqual(
      [
        [page.route().query.from, page.route().query.to],
        reads(calls),
        !!page.one('form-interim-off'),
      ],
      [
        [`${Y}-04-01`, `${Y}-06-30`],
        [['VN-B02a-DN', `${Y}-04-01`, `${Y}-06-30`, null]],
        false,
      ],
      'Q2 chosen: the address moves, the form is read on Q2'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('r135: B01a-DN, at the period’s end, still takes the period: from and to, not asOf; the period fields shown', async (t) => {
  asOwner('en', 'tt99');
  const { page, calls } = await open(
    `/forms?form=VN-B01a-DN&from=${Y}-07-01&to=${Y}-09-30`
  );
  try {
    t.deepEqual(
      [reads(calls), !!page.one('period'), !!page.one('as-of')],
      [[['VN-B01a-DN', `${Y}-07-01`, `${Y}-09-30`, null]], true, false],
      'read on Q3’s from and to; From and To, not “As of”'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('r135: a Circular 133 company is never offered the interim statements', async (t) => {
  asOwner('en', 'tt133');
  const { page } = await open(`/forms?from=${Y}-04-01&to=${Y}-06-30`, false);
  try {
    const offered = allNodes(page.root)
      .filter((n) => n.tag === 'option')
      .map((n) => n.props.value);
    t.deepEqual(
      ['VN-B01a-DN', 'VN-B02a-DN', 'VN-B03a-DN'].filter((id) =>
        offered.includes(id)
      ),
      [],
      'none of the three in the list'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r154 4 (Product/UX on core2 r135): an interim statement’s English source note is folded on vi and pl pages, as r153 folds the preview’s', async (t) => {
  NOTE =
    'Bản xem trước, cần kế toán rà soát. Preview, needs local review: the mapping follows Circular 99/2025/TT-BTC (sample).';
  try {
    for (const lang of LANGS) {
      asOwner(lang, 'tt99');
      const m = words(lang);
      const { page } = await open(
        `/forms?form=VN-B02a-DN&from=${Y}-04-01&to=${Y}-06-30`
      );
      try {
        const banner = page.one('form-preview');
        const folded = page.one('form-preview-note');
        const en = allNodes(banner ?? page.root).find(
          (n) => n.props.lang === 'en'
        );
        if (lang === 'en')
          t.deepEqual(
            [!!folded, flat(banner).includes(NOTE)],
            [false, true],
            'en: the note as it is'
          );
        else
          t.deepEqual(
            [
              !!folded,
              flat(en),
              allNodes(folded ?? page.root).some(
                (n) => n.tag === 'summary' && flat(n) === m['forms.layoutNotes']
              ),
            ],
            [true, NOTE, true],
            `${lang}: folded under “${m['forms.layoutNotes']}”, marked as English`
          );
      } finally {
        page.unmount();
      }
    }
  } finally {
    NOTE = null;
  }
  t.end();
});

test('v121 (issue 121): a figure that can’t be told shows a dash, said why under the period, in en, vi and pl', async (t) => {
  UNKNOWN = true;
  try {
    for (const lang of LANGS) {
      asOwner(lang, 'tt99');
      const m = words(lang);
      const { page } = await open(
        `/forms?form=VN-B02a-DN&from=${Y}-04-01&to=${Y}-06-30`
      );
      try {
        const cell = (code: string) =>
          flat(
            page
              .byTest('form-line')
              .find((n: Any) => n.props['data-code'] === code)
              ?.children.filter((c) => c.tag === 'td')
              .slice(-1)[0]
          );
        t.deepEqual(
          [
            cell('60'),
            cell('51'),
            page.byTest('form-interim-indeterminate').map(flat),
          ],
          [
            '—',
            amt('0.00'),
            [
              fillIn(m['forms.interim.indeterminate'], {
                date: day(`${Y}-05-01`),
                period: m['forms.interim.periodIn.Q2'],
                from: day(`${Y}-04-01`),
                entries: 'JV-0001',
              }).replace(/\s+/g, ' '),
            ],
          ],
          `${lang}: 60 a dash, 51 its figure; the words once, in the page’s language`
        );
        t.ok(
          !/Q-110|#\d|null|undefined|\{/.test(
            flat(page.one('form-interim-indeterminate'))
          ),
          `${lang}: no id, no placeholder left`
        );
        // Product/UX v121 S2-1: the alert names the opening to change.
        t.ok(
          flat(page.one('form-interim-indeterminate')).includes('JV-0001'),
          `${lang}: the alert names the opening entry`
        );
      } finally {
        page.unmount();
      }
    }
  } finally {
    UNKNOWN = false;
  }
  t.end();
});

test('r135: the words, in en, vi and pl: every key, no internal id, no “#”', (t) => {
  const keys = [
    'forms.interim.periods',
    'forms.interim.period.Q1',
    'forms.interim.period.Q2',
    'forms.interim.period.Q3',
    'forms.interim.period.Q4',
    'forms.interim.period.H1',
    'forms.interim.choosePeriod',
    'forms.interim.reads',
    'forms.interim.periodIn.Q1',
    'forms.interim.periodIn.Q2',
    'forms.interim.periodIn.Q3',
    'forms.interim.periodIn.Q4',
    'forms.interim.periodIn.H1',
    'forms.interim.set.full',
    // core2 r137: a fifth quarter, and r136's and r137's readings.
    'forms.interim.period.Q5',
    'forms.interim.periodIn.Q5',
    'forms.interim.reading.financialAndOther',
    'forms.interim.reading.reclassified62',
    'forms.interim.reading.numberingB09a',
    'forms.interim.reading.longYear',
    'forms.interim.set.condensed',
    'forms.interim.reading.halfYearColumns',
    'forms.interim.reading.total100',
    'forms.interim.indeterminate',
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k] || /Q-110|#/.test(m[k])),
      [],
      `${lang}: all there, no id`
    );
    t.ok(
      ['halfYearColumns', 'total100'].every((k) =>
        /^(A question for your accountant|Câu hỏi cho kế toán của bạn|Pytanie do Twojego księgowego): /.test(
          m[`forms.interim.reading.${k}`]
        )
      ),
      `${lang}: the readings are questions for the accountant`
    );
    // v121 verdict v1 S2: the way out takes the sum out of the {date}
    // opening first, so following it never counts the months twice.
    const wayOut = {
      en: 'take the income and expenses out of the opening entry {entries} of {date}: ',
      vi: 'tách doanh thu và chi phí khỏi bút toán số dư đầu kỳ {entries} ngày {date}: ',
      pl: 'wyjmij przychody i koszty z wpisu otwarcia {entries} z dnia {date}: ',
    }[lang as 'en' | 'vi' | 'pl'];
    t.ok(
      m['forms.interim.indeterminate'].includes(wayOut),
      `${lang}: the way out takes the sum out of the opening first`
    );
  }
  t.end();
});

/** core2 r136: document.getElementById finds only what the page shows. */
function recordFocus() {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  const at: { page: Any } = { page: null };
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) =>
      at.page && at.page.one(id) ? { focus: () => calls.push(`#${id}`) } : null,
  };
  return { calls, at, restore: () => void (g.document = saved) };
}
const later = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 15));
    await settle(10);
  }
};

test('r136 item 1 (Product/UX r135 S3): a period chosen keeps focus on its button, once read: from another period, from a quarter, and not when it is already the one shown', async (t) => {
  asOwner('en', 'tt99');
  const rec = recordFocus();
  const { page, calls } = await open(
    `/forms?form=VN-B02a-DN&from=${Y}-01-01&to=${Y}-12-31`,
    true,
    true
  );
  rec.at.page = page;
  const press = async (key: string) => {
    for (const h of [page.one(`form-interim-${key}`)?.props.onClick].flat())
      if (typeof h === 'function') await (h as (e: unknown) => unknown)({});
    await later();
  };
  try {
    await later();
    await press('Q3');
    t.deepEqual(
      [rec.calls.splice(0), reads(calls).pop()],
      [['#form-interim-Q3'], ['VN-B02a-DN', `${Y}-07-01`, `${Y}-09-30`, null]],
      'from the year: Q3 read, focus on its button'
    );
    await press('H1');
    t.deepEqual(
      [rec.calls.splice(0), page.one('form-interim-H1')?.props['aria-pressed']],
      [['#form-interim-H1'], 'true'],
      'from Q3: the first half read, focus on its button, pressed'
    );
    const n = calls.length;
    await press('H1');
    t.deepEqual(
      [rec.calls.splice(0), calls.length - n],
      [[], 0],
      'the period shown already: nothing read, focus not moved'
    );
    await page.push(`/forms?form=VN-B02a-DN&from=${Y}-04-01&to=${Y}-06-30`);
    await later();
    t.deepEqual(rec.calls, [], 'a period reached by address: no focus moved');
  } finally {
    rec.restore();
    page.unmount();
  }
  t.end();
});

test('r136 item 3 (Product/UX r135 S4): the period mid-sentence, the notice’s form, the first half’s reading', async (t) => {
  t.deepEqual(
    LANGS.map((lang) => [
      lang,
      fillIn(words(lang)['forms.interim.reads'], {
        period: words(lang)['forms.interim.periodIn.H1'],
        from: 'F',
        to: 'T',
      }),
      fillIn(words(lang)['forms.interim.reads'], {
        period: words(lang)['forms.interim.periodIn.Q2'],
        from: 'F',
        to: 'T',
      }),
    ]),
    [
      [
        'en',
        'An interim statement for the first half: F – T.',
        'An interim statement for Q2: F – T.',
      ],
      [
        'vi',
        'Báo cáo giữa niên độ cho 6 tháng đầu năm: F – T.',
        'Báo cáo giữa niên độ cho quý II: F – T.',
      ],
      [
        'pl',
        'Sprawozdanie śródroczne za pierwsze półrocze: F – T.',
        'Sprawozdanie śródroczne za II kwartał: F – T.',
      ],
    ],
    '“for the first half”, “za pierwsze półrocze”, “za II kwartał”'
  );
  for (const lang of LANGS) {
    asOwner(lang, 'tt99');
    const { page } = await open(
      `/forms?form=VN-B02a-DN&from=${Y}-01-01&to=${Y}-12-31`
    );
    try {
      t.equal(
        flat(page.one('form-interim-off')),
        fillIn(words(lang)['forms.interim.choosePeriod'], {
          form: lang === 'vi' ? 'Mẫu VN-B02a-DN' : 'B02a-DN',
        }),
        `${lang}: the notice names the form ${
          lang === 'vi' ? 'in Vietnamese' : 'by its code'
        }`
      );
    } finally {
      page.unmount();
    }
  }
  t.deepEqual(
    LANGS.map((lang) =>
      words(lang)['forms.interim.reading.halfYearColumns'].split('. ').pop()
    ),
    [
      'If it takes only one pair, Pacioli will drop the second.',
      'Nếu báo cáo chỉ cần một cặp cột, Pacioli sẽ bỏ cặp thứ hai.',
      'Jeśli wymaga tylko jednej pary, Pacioli usunie drugą.',
    ],
    'the first half’s reading says who drops the second pair'
  );
  t.end();
});

test('r136b (Product/UX r136 S4-2): the form choice says full or condensed in the reader’s words, beside the Vietnamese name; not in Vietnamese', async (t) => {
  const seen: [string, string[]][] = [];
  for (const lang of LANGS) {
    asOwner(lang, 'tt99');
    const { page } = await open(
      `/forms?form=VN-B02a-DN&from=${Y}-04-01&to=${Y}-06-30`
    );
    try {
      seen.push([
        lang,
        allNodes(page.root)
          .filter(
            (n) =>
              n.tag === 'option' &&
              ['VN-B02a-DN', 'VN-B02b-DN', 'VN-B01-DN'].includes(
                n.props.value as string
              )
          )
          .map((n) => flat(n)),
      ]);
    } finally {
      page.unmount();
    }
  }
  t.deepEqual(
    seen,
    [
      [
        'en',
        [
          'Mẫu VN-B01-DN',
          'Mẫu VN-B02a-DN (full)',
          'Mẫu VN-B02b-DN (condensed)',
        ],
      ],
      ['vi', ['Mẫu VN-B01-DN', 'Mẫu VN-B02a-DN', 'Mẫu VN-B02b-DN']],
      [
        'pl',
        [
          'Mẫu VN-B01-DN',
          'Mẫu VN-B02a-DN (pełne)',
          'Mẫu VN-B02b-DN (skrócone)',
        ],
      ],
    ],
    'en “(full)” / “(condensed)”, pl “(pełne)” / “(skrócone)”; vi’s name says it; an annual form gets nothing'
  );
  t.end();
});

test('r137 (Product/UX r136b S3): every interim reading the server says has the page’s words in en, vi and pl, so a Polish page never falls back to English', (t) => {
  const readings = new Map<string, { local: string; en: string }>();
  for (const d of VN_TT99_INTERIM)
    for (const r of d.interim?.readings ?? [])
      readings.set(r.question, r.words);
  const rows = [...readings].map(([q, w]) => {
    const key = INTERIM_READING_KEYS[q];
    const say = (lang: Lang) =>
      key ? words(lang)[`forms.interim.reading.${key}`] : undefined;
    return [
      q,
      !!key,
      say('en') === w.en,
      say('vi') === w.local,
      !!say('pl') &&
        say('pl') !== w.en &&
        say('pl')!.startsWith('Pytanie do Twojego księgowego: '),
    ];
  });
  t.deepEqual(
    rows,
    [...readings.keys()].map((q) => [q, true, true, true, true]),
    `each of ${[...readings.keys()].join(
      ', '
    )}: a key; en and vi the server’s words; pl its own`
  );
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
