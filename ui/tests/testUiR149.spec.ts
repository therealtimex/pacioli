/**
 * ui r149 (lead, team/lead/handoffs/ui-r149-followups-116-6.md; issue 116,
 * issue 112, issue 108, issue 110), on synthetic data only, with the API
 * mocked by the server's own answers (fixtures/r149Views.json: a micro
 * company in group 4 from 2027 and a TT133 company's B09-DNN, captured
 * through handleViewRequest).
 * 1. issue 116 (116-6): setup says what micro brings and who is micro (a
 *    note, never a check); Statutory forms offers a micro company its own
 *    B01-DNSN and B02-DNSN (and no other type does), with who submits them;
 *    a Circular 58 book shows its own TT132 note, its fixed rows have the
 *    reader's words, and its PDF refusal for a TT132 year is said in words.
 * 2. 01/GTGT says which form a household, or a micro paying VAT as a % of
 *    revenue, files instead.
 * 3. B09-DNN's narrative rows say who fills them, as the CSV and PDF do.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { MICRO_CRITERIA } from '../../regional/vnMicro';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const R149 = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/r149Views.json'), 'utf8')
);

let shared: typeof import('../src/lib/session') | null = null;
/**
 * ui r149 (verifier-2 r107 S4-1): what ses() added to the process, so the
 * cleanup test takes back exactly that, and the next spec in the shard
 * (testOwnerPages76) finds neither this spec's store nor its session.
 */
const added = {
  navigator: false,
  window: false,
  localStorage: false,
  sessionStorage: false,
  lang: '',
};
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      added.navigator = true;
    }
    if (!g.window) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
      added.window = true;
    }
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    added.localStorage = !g.window.localStorage;
    added.sessionStorage = !g.window.sessionStorage;
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    added.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-r149', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2027-01-01',
      fiscalYearEnd: '2027-12-31',
      organizationType,
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
/** A day as the page shows it: Polish writes dd.mm.yyyy (t's own dates). */
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const fillIn = (w: string | undefined, vars: Record<string, string>) =>
  Object.entries(vars).reduce(
    (s, [k, v]) => s.split(`{${k}}`).join(v),
    w ?? '(no words)'
  );

function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes: () => {},
      downloadText: () => {},
      fileText: (x: string) => x,
    },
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
const options = (root: TestNode, id: string) =>
  allNodes(allNodes(root).find((n) => n.tag === 'select' && n.props.id === id)!)
    .filter((n) => n.tag === 'option')
    .map((n) => String(n.props.value));

/* ------------------------------------------------------------------ */
/* 1. issue 116 (116-6)                                                */
/* ------------------------------------------------------------------ */

const TT133_CHART = 'Vietnam - Hệ thống tài khoản TT133';
const vnType = (value: string, label: string, hiddenChart = false) => ({
  value,
  label,
  available: true,
  chartOfAccounts: TT133_CHART,
  issue: null,
  hiddenChart,
});
const VIETNAM = {
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZones: ['Asia/Ho_Chi_Minh'],
  charts: [TT133_CHART],
  defaultChart: TT133_CHART,
  organizationTypes: [
    vnType('tt133', 'Small or medium enterprise (Circular 133/2016)'),
    vnType('micro', 'Micro-enterprise (Circular 58/2026)', true),
  ],
  defaultOrganizationType: 'tt133',
};
/** The ids a field's aria-describedby names. */
const describedBy = (root: TestNode, id: string) =>
  String(
    allNodes(root).find((n) => n.tag === 'select' && n.props.id === id)?.props[
      'aria-describedby'
    ] ?? ''
  )
    .split(/\s+/)
    .filter(Boolean);
/** How a reader's words write a number of billions of đồng. */
const BILLION: Record<Lang, (n: number) => string> = {
  en: (n) => `${n} billion đồng`,
  vi: (n) => `${n} tỷ đồng`,
  pl: (n) => `${n} mld đồng`,
} as Record<Lang, (n: number) => string>;

for (const lang of LANGS) {
  test(`ui r149 1a: setup in ${lang}: micro says what it brings and who is micro, a note and never a check`, async (t) => {
    const m = words(lang);
    asOwner(lang, 'tt133');
    ses().session.token = '';
    const page = await mountPage(path.join(pages, 'SetupCompany.vue'), {
      route: '/setup',
      mocks: apiMocks({
        setupStatus: async () => ({ setupNeeded: true, countries: [VIETNAM] }),
      }),
    });
    try {
      await settle(6);
      t.notOk(page.one('setup-micro-eligibility'), 'tt133: no micro note');
      await choose(page.root, 'setup-org-type', 'micro');
      t.equal(
        flat(page.one('setup-chart-of-type')),
        m['orgType.brings.micro'],
        'micro: what it brings, in the chart line’s place'
      );
      const note = flat(page.one('setup-micro-eligibility'));
      t.ok(note.startsWith(m['setup.microEligibility']), 'the note');
      // Product/UX r149 S4: the basis in plainer words than the server's
      // caveat, with the same rule and question.
      const basis = flat(page.one('setup-micro-basis'));
      t.ok(
        basis === m['setup.microEligibilityBasis'] &&
          basis.includes('80/2021') &&
          !basis.includes('Q-116'),
        'its basis: Decree 80/2021, a question for the accountant (ui r152: no internal id)'
      );
      for (const row of MICRO_CRITERIA) {
        t.ok(
          note.includes(BILLION[lang](row.maxRevenue / 1e9)) &&
            note.includes(BILLION[lang](row.maxCapital / 1e9)) &&
            note.includes(String(row.maxInsuredHeadcount)),
          `${row.sector}: the figures are regional/vnMicro.ts’s`
        );
      }
      t.deepEqual(
        describedBy(page.root, 'setup-org-type'),
        ['setup-chart-of-type', 'setup-micro-eligibility', 'setup-chart-later'],
        'the field is described by the note too'
      );
      t.notOk(page.one('setup-type-brings'), 'what it brings, said once');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r149 1a2: Companies (a new company): the same note, described by the field', (t) => {
  const vue = fs.readFileSync(path.join(pages, 'Companies.vue'), 'utf8');
  t.ok(
    vue.includes('id="companies-micro-eligibility"') &&
      /'companies-micro-eligibility'/.test(vue),
    'the note, and the field names it'
  );
  t.end();
});

/** The forms the server lists for a company of `type` (applies by type). */
function formsFor(type: string) {
  return (R149.microForms as Any[]).map((f) => ({
    ...f,
    applies:
      type === 'micro'
        ? /58\/2026/.test(f.basis)
        : type === 'tt133'
        ? /133\/2016/.test(f.basis)
        : f.applies,
  }));
}
function formsMocks(
  type: string,
  reads: Any[],
  form: Any,
  books: Any = R149.microBooks2027
) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([name, q]);
      if (name === 'statutory-forms')
        return { statutoryForms: { count: 0, forms: formsFor(type) } };
      if (name === 'accounting-books') return { accountingBooks: books };
      if (name === 'statutory-form') return { statutoryForm: form(q) };
      return {};
    },
  });
}

for (const lang of LANGS) {
  test(`ui r149 1b: Statutory forms in ${lang}: a micro company is offered its B01-DNSN and B02-DNSN, read, with who submits them`, async (t) => {
    const m = words(lang);
    asOwner(lang, 'micro');
    const reads: Any[] = [];
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B01-DNSN&from=2027-01-01&to=2027-12-31',
      mocks: formsMocks('micro', reads, (q: Any) =>
        q.form === 'VN-B02-DNSN' ? R149.b02Dnsn : R149.b01Dnsn
      ),
    });
    try {
      await settle(10);
      t.deepEqual(
        options(page.root, 'form-choice').filter((v) => v.startsWith('VN-')),
        ['VN-B01-DNSN', 'VN-B02-DNSN'],
        'its own two, no Circular 133 or 99 form'
      );
      t.ok(
        flat(page.one('forms-hidden-chart')).startsWith(
          m['forms.hiddenChart.micro']
        ),
        'the notice says its statements are below'
      );
      t.deepEqual(
        reads.filter((r) => r[0] === 'statutory-form').map((r) => r[1].form),
        ['VN-B01-DNSN'],
        'B01-DNSN read'
      );
      t.ok(page.one('form-preview'), 'its preview note');
      t.equal(
        flat(page.one('form-filing')),
        fillIn(m['forms.filing.due'], { date: D(lang, '2028-03-30') }),
        'group 4 submits it: by 2028-03-30'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r149 1b2: a TT133 company isn’t offered B01-DNSN or B02-DNSN; by address, said in words', async (t) => {
  const m = words('en');
  asOwner('en', 'tt133');
  const reads: Any[] = [];
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B01-DNSN&from=2027-01-01&to=2027-12-31',
    mocks: formsMocks('tt133', reads, () => R149.b01Dnsn),
  });
  try {
    await settle(10);
    t.notOk(
      options(page.root, 'form-choice').some((v) => v.endsWith('-DNSN')),
      'not in the list'
    );
    t.equal(
      flat(page.one('forms-other-type')),
      fillIn(m['forms.otherType.tt58'], {
        form: R149.b01Dnsn.form.name.local,
        type: m['orgType.tt133'],
      }),
      'by address: a Circular 58 statement, for a micro-enterprise'
    );
    t.deepEqual(
      reads.filter((r) => r[0] === 'statutory-form'),
      [],
      'not read'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r149 1b3: filing in words: group 1 or 3 doesn’t submit; no group: unknown (Product/UX r149 S2-1)', async (t) => {
  for (const [filing, key, vars] of [
    [
      { group: 1, required: false, due: null },
      'forms.filing.none',
      { group: '1' },
    ],
    // S2-1: the server's answer with no group set: required false too.
    [{ group: null, required: false, due: null }, 'forms.filing.unknown', {}],
    [{ group: null, required: null, due: null }, 'forms.filing.unknown', {}],
  ] as const) {
    asOwner('pl', 'micro');
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B01-DNSN&from=2027-01-01&to=2027-12-31',
      mocks: formsMocks('micro', [], () => ({ ...R149.b01Dnsn, filing })),
    });
    try {
      await settle(10);
      t.equal(
        flat(page.one('form-filing')),
        fillIn(words('pl')[key], vars as Record<string, string>),
        `${key}, in the reader’s words (pl), not the server’s English`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r149 1b4: B01-DNSN in ${lang} over a Circular 132 year: the figures, the books’ words, no PDF and no Circular 58 filing line (Product/UX r149 S2-2)`, async (t) => {
    const m = words(lang);
    for (const regime of ['TT132', 'TT58'] as const) {
      asOwner(lang, 'micro');
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: '/forms?form=VN-B01-DNSN&from=2026-01-01&to=2026-12-31',
        mocks: formsMocks(
          'micro',
          [],
          () => ({
            ...R149.b01Dnsn,
            filing: {
              ...R149.b01Dnsn.filing,
              group: 1,
              required: false,
              due: null,
            },
          }),
          {
            ...R149.microBooks2027,
            micro: { ...R149.microBooks2027.micro, regime },
          }
        ),
      });
      try {
        await settle(10);
        const tt132 = regime === 'TT132';
        t.ok(page.one('form-preview'), `${regime}: the statement read`);
        t.equal(
          !!page.one('form-pdf'),
          !tt132,
          `${regime}: Save as PDF ${tt132 ? 'left out' : 'offered'}`
        );
        t.equal(
          flat(page.one('form-tt132')),
          tt132 ? m['forms.tt132NotPrinted'] : '',
          `${regime}: the books’ words ${tt132 ? 'said' : 'not said'}`
        );
        t.equal(
          flat(page.one('form-filing')),
          tt132 ? '' : fillIn(m['forms.filing.none'], { group: '1' }),
          `${regime}: the Circular 58 filing line ${
            tt132 ? 'left out' : 'said'
          }`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

for (const lang of LANGS) {
  test(`ui r149 1c: a Circular 58 book in ${lang}: its TT132 note above it; its fixed rows in the reader’s words (none in vi)`, async (t) => {
    const s = await import('../gallery/sample/accountingBooks');
    asOwner(lang, 'micro');
    const page = await mountPage(
      path.join(src, 'components/AccountingBookSheet.vue'),
      { props: { book: s.S2B_DNSN_TT132 }, mocks: apiMocks({}) }
    );
    try {
      await settle(4);
      const note = s.S2B_DNSN_TT132.micro!.spans[0].regimeNote!;
      t.equal(
        flat(page.one('book-micro-note')),
        `2026-01-01 – 2026-12-31: ${note[lang as 'en']}`,
        'the TT132 year’s note, with its days'
      );
      const total = allNodes(page.root).find(
        (n) => n.props['data-kind'] === 'groupTotal'
      );
      t.equal(
        flat(total).includes(words(lang)['books.row.groupTotal']),
        lang !== 'vi',
        'groupTotal: the reader’s words under the form’s, outside Vietnamese'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r149 1c2: every fixed row kind the server names has the reader’s words', (t) => {
  const engine = fs.readFileSync(
    path.join(__dirname, '../../agent-tools/books/engine.ts'),
    'utf8'
  );
  const union = /export type BookRowKind =([\s\S]*?);/.exec(
    engine.replace(/\/\/.*$/gm, '')
  )![1];
  const kinds = [...union.matchAll(/'([a-zA-Z]+)'/g)]
    .map((x) => x[1])
    .filter((k) => k !== 'entry');
  t.ok(kinds.length >= 22, `the server's union read: ${kinds.length} kinds`);
  for (const lang of LANGS) {
    const m = words(lang);
    t.deepEqual(
      kinds.filter((k) => !m[`books.row.${k}`]),
      [],
      `${lang}: ${kinds.length} kinds`
    );
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r149 1d: Accounting books in ${lang}: no Save as PDF over a Circular 132 year (Product/UX r149 S3); a refusal anyway is said in words, not the server’s code`, async (t) => {
    const s = await import('../gallery/sample/accountingBooks');
    asOwner(lang, 'micro');
    const tt132 = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
      route: '/books?book=VN-S2b-DNSN&from=2026-01-01&to=2026-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'accounting-book'
            ? { accountingBook: s.S2B_DNSN_TT132 }
            : { accountingBooks: R149.microBooks2027 },
      }),
    });
    try {
      await settle(10);
      t.ok(tt132.one('book-micro-note'), 'TT132: the note says why');
      t.notOk(tt132.one('book-pdf'), 'TT132: no Save as PDF');
    } finally {
      tt132.unmount();
    }
    const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
      route: '/books?book=VN-S2b-DNSN&from=2027-01-01&to=2027-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'accounting-book'
            ? { accountingBook: s.S2B_DNSN }
            : { accountingBooks: R149.microBooks2027 },
        bookPdf: async () => {
          throw new ApiError(
            422,
            'BUSINESS_RULE_VIOLATION',
            'VN-S2b-DNSN is a Circular 58 book, and 2026-01-01..2026-12-31 is in a fiscal year that began before 2026-07-01 … Nothing was printed.',
            {
              field: 'fromDate',
              reason: 'TT132_YEAR_NOT_PRINTED',
              question: 'Q-116-2',
            }
          );
        },
      }),
    });
    try {
      await settle(10);
      const btn = page.one('book-pdf');
      t.ok(btn, 'TT58: Save as PDF');
      for (const h of [btn?.props.onClick].flat())
        if (typeof h === 'function') await h();
      await settle(4);
      const said = flat(page.one('book-pdf-error'));
      t.equal(said, words(lang)['books.micro.tt132NotPrinted'], 'in words');
      t.notOk(/BUSINESS_RULE|TT132_YEAR/.test(said), 'no server code');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

/* ------------------------------------------------------------------ */
/* 2. 01/GTGT: which form is theirs                                    */
/* ------------------------------------------------------------------ */

const VAT_SAMPLE = async () =>
  (await import('../gallery/sample/vatReturn')) as Any;

async function vatPage(
  type: string,
  group: number | null,
  lang: Lang,
  next: Any = undefined
) {
  asOwner(lang, type);
  const reads: Any[] = [];
  const sample = await VAT_SAMPLE();
  const ret = Object.values(sample).find(
    (v: Any) => v && typeof v === 'object' && v.form === '01/GTGT'
  );
  const page = await mountPage(path.join(pages, 'VatReturn.vue'), {
    route: '/vat-return?period=2026-Q3',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any = {}) => {
        reads.push([name, q]);
        if (name === 'accounting-books')
          return {
            accountingBooks: {
              ...R149.microBooks2027,
              micro: {
                ...R149.microBooks2027.micro,
                group,
                ...(next === undefined ? {} : { next }),
              },
            },
          };
        return { vatReturn: ret };
      },
    }),
  });
  await settle(8);
  return { page, reads };
}

test('ui r149 2: 01/GTGT on a household’s and a micro’s menu says which form is theirs; the return still reads', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const [type, group, key] of [
      ['household', null, 'vatReturn.notTheirs.household'],
      ['micro', 1, 'vatReturn.notTheirs.microPercent'],
      ['micro', 2, 'vatReturn.notTheirs.microPercent'],
      ['micro', null, 'vatReturn.notTheirs.microNoGroup'],
      ['micro', 3, ''],
      ['micro', 4, ''],
      ['tt133', null, ''],
    ] as const) {
      const { page, reads } = await vatPage(type, group, lang);
      try {
        const said = page.one('vat-return-not-theirs');
        t.equal(
          said ? flat(said) : '',
          key ? fillIn(m[key], { group: String(group ?? '') }) : '',
          `${lang} ${type} ${group ?? '-'}: ${
            key || 'no line (01/GTGT is its own)'
          }`
        );
        t.ok(page.one('vat-return-sheet'), `${lang} ${type}: the return read`);
        const books = reads.filter((r) => r[0] === 'accounting-books');
        t.deepEqual(
          books.map((r) => r[1].asOf),
          type === 'micro' ? ['2026-09-30'] : [],
          `${lang} ${type}: the group on the period’s last day (micro only)`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

// tools r151 (verify2 r108 S4): no group on the period's last day, but one
// recorded to apply from a later day (a Circular 132 year's, tools r147c).
test('tools r151: a micro with a group recorded for later: the line names it and its first day; next null: as before', async (t) => {
  const NEXT = {
    effectiveFrom: '2027-01-01',
    recordedFrom: '2026-08-01',
    group: 3,
    words: { en: 'x', vi: 'x', pl: 'x' },
    books: [],
  };
  for (const lang of LANGS) {
    const m = words(lang);
    for (const [next, key, fill] of [
      [
        NEXT,
        'vatReturn.notTheirs.microRecorded',
        // pl's dates as the page shows them (day.month.year).
        { group: '3', date: lang === 'pl' ? '01.01.2027' : '2027-01-01' },
      ],
      [null, 'vatReturn.notTheirs.microNoGroup', { group: '' }],
    ] as const) {
      const { page } = await vatPage('micro', null, lang, next);
      try {
        const said = page.one('vat-return-not-theirs');
        t.equal(
          said ? flat(said) : '',
          fillIn(m[key], fill),
          `${lang} next ${next ? 'group 3 from 2027-01-01' : 'null'}: ${key}`
        );
      } finally {
        page.unmount();
      }
    }
    t.ok(
      /\b3\b/.test(
        fillIn(m['vatReturn.notTheirs.microRecorded'], {
          group: '3',
          date: '2027-01-01',
        })
      ) &&
        m['vatReturn.notTheirs.microRecorded'].startsWith(
          m['vatReturn.notTheirs.microNoGroup'].split(':')[0]
        ),
      `${lang}: the same opening ("no group applies"), then the recorded group`
    );
  }
  t.end();
});

test('ui r149 2b: the words name the forms as a preview, for an accountant to confirm', (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of [
      'household',
      'microPercent',
      'microNoGroup',
      'microRecorded',
    ]) {
      const w = m[`vatReturn.notTheirs.${k}`];
      t.ok(
        /01\/CNKD|04\/GTGT/.test(w) && /01\/GTGT/.test(w),
        `${lang} ${k}: names both forms`
      );
    }
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. B09-DNN's narrative rows                                         */
/* ------------------------------------------------------------------ */

test('task vn10: on a form with several columns the accountant’s words run across them, in one cell', async (t) => {
  asOwner('en', 'tt133');
  const b09 = R149.b09Dnn as Any;
  const [first] = b09.columns;
  const form = {
    ...b09,
    columns: [first, { ...first, key: 'second' }, { ...first, key: 'third' }],
    lines: [
      b09.lines.find((l: Any) => l.code === 'I'),
      {
        ...b09.lines.find((l: Any) => l.code === 'I'),
        code: 'F1',
        fill: null,
        source: { kind: 'accounts', terms: [] },
        amounts: { [first.key]: '1.00', second: '2.00', third: '3.00' },
      },
    ],
  };
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B09-DNN&from=2026-01-01&to=2026-12-31',
    mocks: formsMocks('tt133', [], () => form),
  });
  try {
    await settle(10);
    const cellsOf = (code: string) =>
      allNodes(
        allNodes(page.root).find(
          (n) => n.tag === 'tr' && n.props['data-code'] === code
        )!
      )
        .filter((n) => n.tag === 'td' && n.props['data-label'])
        .slice(-3)
        .map((n) => n.props.colspan ?? null);
    const words1 = page.byTest('form-line-fill');
    t.deepEqual(
      [
        words1.length,
        words1[0].props.colspan,
        words1[0].props['data-label'] ?? null,
      ],
      [1, 3, null],
      'the words: one cell over the three figure columns, named by none of them'
    );
    t.deepEqual(cellsOf('F1'), [null, null, null], 'figures: a cell each');
  } finally {
    page.unmount();
  }
});

for (const lang of LANGS) {
  test(`ui r149 3: B09-DNN in ${lang}: a narrative row says who writes it, in its first column, as CSV and PDF do; never 0`, async (t) => {
    asOwner(lang, 'tt133');
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B09-DNN&from=2026-01-01&to=2026-12-31',
      mocks: formsMocks('tt133', [], () => R149.b09Dnn),
    });
    try {
      await settle(10);
      const rows = allNodes(page.root).filter(
        (n) => n.tag === 'tr' && n.props['data-code']
      );
      const rowI = rows.find((r) => r.props['data-code'] === 'I');
      const cells = allNodes(rowI!)
        .filter((n) => n.tag === 'td')
        .map((n) => flat(n));
      const lineI = (R149.b09Dnn.lines as Any[]).find((l) => l.code === 'I');
      // Product/UX r149 S4: Polish in Polish (the server has vi and en).
      const fill =
        lang === 'vi' ? lineI.fill.local : words(lang)['forms.fill.writes'];
      t.ok(cells.includes(fill), `I: “${fill}”`);
      t.notOk(cells.includes('0'), 'I: no 0');
      // Product/UX r149 S3: a pointer names the note as the list does, and
      // opens it; never the internal id.
      const see = page.byTest('form-line-see');
      const v3 = (R149.microForms as Any[]).find(
        (f) => f.id === 'VN-B09-DNN-V03'
      );
      // Product/UX r149 recheck S4: Polish names the note in Polish.
      const v3name =
        lang === 'vi'
          ? v3.name.local
          : words(lang)['forms.noteName.VN-B09-DNN-V03'];
      const what = /:\s*(.+)$/.exec(v3name)![1];
      t.ok(
        see.some(
          (n) =>
            flat(n) ===
              fillIn(words(lang)['forms.fill.see'], { note: 'V.3', what }) &&
            JSON.stringify(n.props.to ?? n.props.href ?? '').includes(
              'VN-B09-DNN-V03'
            )
        ),
        `V.3: “${fillIn(words(lang)['forms.fill.see'], {
          note: 'V.3',
          what,
        })}”, a link to it`
      );
      t.equal(
        see.length,
        (R149.b09Dnn.lines as Any[]).filter((l) =>
          /^See /.test(l.fill?.en ?? '')
        ).length,
        'every pointer row a link'
      );
      t.notOk(
        flat(page.one('statutory-forms')).includes('See VN-') ||
          flat(page.one('statutory-forms')).includes('Xem VN-'),
        'no internal id shown'
      );
      t.equal(
        page.byTest('form-line-fill').length,
        (R149.b09Dnn.lines as Any[]).filter(
          (l) => l.source.kind === 'none' && l.fill
        ).length,
        'every line someone else fills says so, once'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

/* ------------------------------------------------------------------ */
/* 4. 112b follow-up 8: by the period's last day; the menu's link      */
/* ------------------------------------------------------------------ */

/**
 * A company that was TT133 in 2026 and a household from 2027-01-01: the
 * lists answer by asOf (the server's shape: asOf, organizationType).
 */
const dayOf = (asOf: string | undefined) =>
  asOf && asOf < '2027-01-01' ? 'tt133' : 'household';
function byDayMocks(reads: Any[]) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([name, q.asOf]);
      const type = dayOf(q.asOf);
      if (name === 'statutory-forms')
        return {
          statutoryForms: {
            ...(q.asOf ? { asOf: q.asOf, organizationType: type } : {}),
            count: 0,
            forms: (R149.microForms as Any[]).map((f) => ({
              ...f,
              applies: type === 'tt133' && /133\/2016/.test(f.basis),
            })),
          },
        };
      if (name === 'accounting-books')
        return {
          accountingBooks: {
            ...(q.asOf ? { asOf: q.asOf, organizationType: type } : {}),
            count: 0,
            books: (R149.microBooks2027.books as Any[]).map((b) => ({
              ...b,
              applies:
                type === 'tt133' ? /-DNN$/.test(b.id) : /-HKD$/.test(b.id),
            })),
          },
        };
      if (name === 'statutory-form') return { statutoryForm: R149.b09Dnn };
      return {};
    },
  });
}

test('ui r149 4a: Statutory forms reads the forms (and the type) on the period’s last day, again when it moves', async (t) => {
  asOwner('en', 'household');
  const reads: Any[] = [];
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?from=2026-01-01&to=2026-12-31',
    mocks: byDayMocks(reads),
  });
  try {
    await settle(10);
    t.notOk(page.one('forms-hidden-chart'), '2026 (TT133 then): no notice');
    t.ok(
      options(page.root, 'form-choice').includes('VN-B01a-DNN'),
      '2026: Circular 133’s forms offered, though a household today'
    );
    await page.push('/forms?from=2027-01-01&to=2027-12-31');
    await settle(10);
    t.ok(page.one('forms-hidden-chart'), '2027 (a household): the notice');
    t.notOk(page.one('form-choice'), '2027: no form to choose');
    t.deepEqual(
      reads.filter((r) => r[0] === 'statutory-forms').map((r) => r[1]),
      ['2026-12-31', '2027-12-31'],
      'the list by each period’s last day, once each'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 419: a form that finds accounts by number names those it can’t have', async (t) => {
  const named = async (lang: Lang, withoutNumber?: Any[]) => {
    asOwner(lang, 'tt133');
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B09-DNN&from=2026-01-01&to=2026-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) => {
          if (name === 'statutory-forms')
            return {
              statutoryForms: {
                count: 0,
                forms: (R149.microForms as Any[]).map((f) => ({
                  ...f,
                  applies: true,
                })),
              },
            };
          if (name === 'statutory-form')
            return {
              statutoryForm: {
                ...R149.b09Dnn,
                ...(withoutNumber ? { withoutNumber } : {}),
              },
            };
          return {};
        },
      }),
    });
    await settle(10);
    const notice = page.one('form-without-number');
    const text = notice ? flat(notice) : null;
    page.unmount();
    return text;
  };
  const accounts = [{ account: 'VAT in' }, { account: 'x', label: 'Till' }];
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const said = await named(lang, accounts);
    t.ok(said?.includes('VAT in, Till'), `${lang}: ${String(said)}`);
    t.notOk(said?.includes('{'), `${lang}: all filled in`);
  }
  t.equal(await named('en'), null, 'nothing to say, no notice');
  t.end();
});

test('ui r149 4b: Accounting books reads the books (and the type) on the period’s last day, again when it moves', async (t) => {
  asOwner('en', 'household');
  const reads: Any[] = [];
  const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
    route: '/books?from=2026-01-01&to=2026-12-31',
    mocks: byDayMocks(reads),
  });
  try {
    await settle(10);
    const ids = () =>
      page.byTest('book-item').map((n) => String(n.props['data-book']));
    t.ok(
      ids().includes('VN-S03a-DNN') && ids().includes('VN-S1a-HKD'),
      '2026 (TT133 then): every book, as for any TT133 company'
    );
    await page.push('/books?from=2027-01-01&to=2027-12-31');
    await settle(10);
    t.deepEqual(
      ids(),
      ['VN-S1a-HKD', 'VN-S2a-HKD'],
      '2027 (a household): its own books only'
    );
    t.deepEqual(
      reads.filter((r) => r[0] === 'accounting-books').map((r) => r[1]),
      ['2026-12-31', '2027-12-31'],
      'the list by each period’s last day, once each'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r149 4c: the menu keeps Statutory forms for a household while an earlier type had DNN forms; this company’s history only', async (t) => {
  const th = await import('../src/lib/typeHistory');
  const history = (dnnForms: boolean) => ({
    organizationTypes: {
      booksStart: '2026-01-05',
      today: '2027-02-01',
      types: [
        {
          organizationType: 'tt133',
          from: '2026-01-05',
          to: '2026-12-31',
          dnnForms: true,
          dnnBooks: true,
        },
        {
          organizationType: 'household',
          from: '2027-01-01',
          to: null,
          dnnForms: false,
          dnnBooks: false,
        },
      ].slice(dnnForms ? 0 : 1),
      dnnForms,
      dnnBooks: dnnForms,
    },
  });
  const linkShown = async () => {
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // Task vn12 piece 7: a household's is on the accountant's page.
      route: '/reports',
      props: { section: 'nav.accountant' },
      mocks: apiMocks({ view: async () => ({}) }),
    });
    const hrefs = allNodes(n.root)
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
    const shown = hrefs.includes('/forms');
    t.ok(hrefs.includes('/tb'), 'the links were read');
    n.unmount();
    return shown;
  };
  try {
    asOwner('en', 'household');
    th.clearTypeHistory();
    t.equal(await linkShown(), false, 'not read: today’s type (no link)');
    await th.loadTypeHistory('sample-r149', async () => history(true));
    t.equal(await linkShown(), true, 'TT133 in 2026: the link stays');
    th.clearTypeHistory();
    await th.loadTypeHistory('sample-r149', async () => history(false));
    t.equal(await linkShown(), false, 'a household from the start: none');
    th.clearTypeHistory();
    await th.loadTypeHistory('another-company', async () => history(true));
    t.equal(await linkShown(), false, 'another company’s history: not used');
    th.clearTypeHistory();
    await th.loadTypeHistory('sample-r149', async () => {
      throw new Error('synthetic: refused');
    });
    t.equal(th.typesFor('sample-r149'), null, 'a failed read: unknown');
  } finally {
    th.clearTypeHistory();
  }
  t.end();
});

test('ui r149 4d: the app reads the history for a household only, by the organization-types view', (t) => {
  const app = fs.readFileSync(path.join(src, 'App.vue'), 'utf8');
  t.ok(
    /isHousehold\(cv\)/.test(app) &&
      /loadTypeHistory\(id,/.test(app) &&
      /'organization-types'/.test(app),
    'App.vue: loadTypeHistory on organization-types, for a household'
  );
  t.end();
});

test('ui r149 4e: 01/GTGT reads a micro’s group on a future period’s last day too (a held change)', async (t) => {
  asOwner('en', 'micro');
  const reads: Any[] = [];
  const page = await mountPage(path.join(pages, 'VatReturn.vue'), {
    route: '/vat-return?period=2027-Q1',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any = {}) => {
        reads.push([name, q.asOf]);
        return name === 'accounting-books'
          ? { accountingBooks: { micro: { group: 1 } } }
          : { vatReturn: null };
      },
    }),
  });
  try {
    await settle(8);
    t.deepEqual(
      reads.filter((r) => r[0] === 'accounting-books').map((r) => r[1]),
      ['2027-03-31'],
      'asOf 2027-03-31'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r149 4f: the micro line says “On {date}” for a day that isn’t today, “Today” for today (Product/UX r149 recheck S3 1)', async (t) => {
  const { microBooksLines } = await import('../src/lib/accountingBooks');
  const fmt = await import('../src/lib/format');
  const m = { ...R149.microBooks2027.micro };
  for (const lang of LANGS) {
    const w = words(lang);
    const tt = (k: string, v: Record<string, string> = {}) => fillIn(w[k], v);
    const vars = {
      date: m.asOf,
      group: String(m.group),
      // tools r148: vi's group words lowered mid-sentence ("nhóm 4 (nộp
      // thuế …)"), and the group's line comes before the S4 books' line.
      words:
        lang === 'vi'
          ? m.groupWords.vi.charAt(0).toLocaleLowerCase('vi') +
            m.groupWords.vi.slice(1)
          : m.groupWords[lang],
      books: m.books.map((b: string) => b.replace(/^VN-/, '')).join(', '),
    };
    t.deepEqual(
      [
        microBooksLines(m, tt, lang, '2026-12-10').at(-2),
        microBooksLines(m, tt, lang, m.asOf).at(-2),
        microBooksLines(m, tt, lang).at(-2),
      ],
      [
        tt('books.micro.groupOn', vars),
        tt('books.micro.group', vars),
        tt('books.micro.group', vars),
      ],
      `${lang}: another day “On”; today, or no today given (tools-dev’s callers), “Today”`
    );
  }
  asOwner('en', 'micro');
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?from=2027-01-01&to=2027-12-31',
    mocks: formsMocks('micro', [], () => R149.b01Dnsn),
  });
  try {
    await settle(10);
    const key =
      m.asOf === fmt.today() ? 'books.micro.group' : 'books.micro.groupOn';
    t.ok(
      page
        .byTest('forms-micro-books')
        .map(flat)
        .some((x) => x.startsWith(words('en')[key].split('{date}')[0])),
      `the page: ${key}`
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r149 4g: after a change to household, Statutory forms says until when the earlier type’s forms read, with a link that sets that period (Product/UX r149 recheck S3 2)', async (t) => {
  const th = await import('../src/lib/typeHistory');
  const history = (to: string) => ({
    organizationTypes: {
      booksStart: '2026-01-05',
      today: '2026-12-20',
      types: [
        {
          organizationType: 'tt133',
          from: '2026-01-05',
          to,
          dnnForms: true,
          dnnBooks: true,
        },
        {
          organizationType: 'household',
          from: '2026-12-10',
          to: null,
          dnnForms: false,
          dnnBooks: false,
        },
      ],
      dnnForms: true,
      dnnBooks: true,
    },
  });
  const look = async (lang: Lang, route: string) => {
    asOwner(lang, 'household');
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route,
      mocks: byDayMocks([]),
    });
    await settle(10);
    const line = page.one('forms-earlier-type');
    const link = page.one('forms-earlier-type-link');
    const out = {
      line: line ? flat(line) : '',
      to: link ? JSON.stringify(link.props.to ?? link.props.href ?? '') : '',
    };
    page.unmount();
    return out;
  };
  try {
    for (const lang of LANGS) {
      const m = words(lang);
      th.clearTypeHistory();
      await th.loadTypeHistory('sample-r149', async () =>
        history('2026-12-09')
      );
      // byDayMocks answers household for asOf from 2027: use a 2027 end.
      const got = await look(lang, '/forms?from=2026-01-01&to=2027-01-31');
      const type = m['orgType.tt133'];
      t.equal(
        got.line,
        `${fillIn(m['forms.earlierTypeLine'], {
          to: D(lang, '2026-12-09'),
          type,
        })} ${fillIn(m['forms.earlierTypeLink'], {
          from: D(lang, '2026-01-01'),
          to: D(lang, '2026-12-09'),
        })}`,
        `${lang}: the line, then its link`
      );
      t.ok(
        got.to.includes('2026-01-01') && got.to.includes('2026-12-09'),
        `${lang}: the link reads 2026-01-01 – 2026-12-09`
      );
    }
    th.clearTypeHistory();
    t.equal(
      (await look('en', '/forms?from=2026-01-01&to=2027-01-31')).line,
      '',
      'no history read: no line'
    );
    await th.loadTypeHistory('sample-r149', async () => history('2026-12-09'));
    t.equal(
      (await look('en', '/forms?from=2027-01-01&to=2027-01-31')).line,
      '',
      'a period after the change: no line'
    );
  } finally {
    th.clearTypeHistory();
  }
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back (verifier-2 r107 S4-1)', (t) => {
  const g = globalThis as Any;
  if (shared) {
    shared.signOut();
    shared.session.lang = added.lang as Lang;
    t.deepEqual(
      [
        shared.session.token,
        shared.session.company,
        shared.session.companyView,
      ],
      [null, null, null],
      'signed out: no token, company or view'
    );
  }
  if (added.window) delete g.window;
  else if (g.window) {
    if (added.localStorage) delete g.window.localStorage;
    if (added.sessionStorage) delete g.window.sessionStorage;
  }
  if (added.navigator) delete g.navigator;
  t.ok(
    (!added.window || g.window === undefined) &&
      (!added.navigator || typeof navigator === 'undefined') &&
      (added.window ||
        !g.window ||
        ((!added.localStorage || g.window.localStorage === undefined) &&
          (!added.sessionStorage || g.window.sessionStorage === undefined))),
    'window, navigator and the stores: as before this spec'
  );
  t.end();
});
