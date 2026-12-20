/**
 * ui r152 (lead handoff team-5c74c0a5ec1e0bfa0566da71):
 * - Item 1 (milestone-verify v0.4.10 S3-1): Statutory forms offers no CSV
 *   and no PDF of a Circular 58 statement when any day of the period is in
 *   a fiscal year still on Circular 132 (the form's own `regime`, not only
 *   the last day's); a refusal is worded by its code in the reader's
 *   language, never the server's English (fail-first, en/vi/pl).
 * - Item 2 (Product/UX v0.4.10 S4): no internal question id shown.
 * Synthetic only (rule 9): r149's fixtures.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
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

const TT132_YEARS = [
  { fiscalYearStart: '2026-01-01', fiscalYearEnd: '2026-06-30' },
];
const refusal = (reason: string, extra: Any = {}) =>
  new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    `VN-B02-DNSN for 2026-06-01..2026-07-31 is refused (${reason}). Nothing was printed.`,
    { reason, ...extra }
  );
const fontRefusal = () =>
  new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'Characters without a font.', {
    printCode: 'FONT_MISSING',
    characters: ['漢'],
    suggestedFont: 'NotoSansCJK.ttf',
    fontDir: '/fonts',
  });

/**
 * A micro-enterprise's B02-DNSN: the books list's regime on the period's
 * last day (`regimeTo`), the form with `regime.tt132` when the period
 * touches such a year, and a CSV or PDF that answers or refuses.
 */
function microMocks(o: {
  regimeTo: 'TT132' | 'TT58';
  tt132?: boolean;
  csvErr?: () => Error;
  pdfErr?: () => Error;
  formWaits?: boolean;
}) {
  const asked = { csv: 0, pdf: 0 };
  const mocks = apiMocks({
    view: async (_tk: string, name: string, q: Any = {}) => {
      if (name === 'statutory-forms')
        return { statutoryForms: { count: 0, forms: formsFor('micro') } };
      if (name === 'accounting-books')
        return {
          accountingBooks: {
            ...R149.microBooks2027,
            micro: { ...R149.microBooks2027.micro, regime: o.regimeTo },
          },
        };
      if (name === 'statutory-form') {
        if (q.format === 'csv') {
          asked.csv++;
          if (o.csvErr) throw o.csvErr();
          return { statutoryForm: { ...R149.b02Dnsn, csv: 'a,b\r\n' } };
        }
        if (o.formWaits) return new Promise(() => {});
        return {
          statutoryForm: {
            ...R149.b02Dnsn,
            ...(o.tt132 ? { regime: { tt132: TT132_YEARS } } : {}),
          },
        };
      }
      return {};
    },
    formPdf: async () => {
      asked.pdf++;
      if (o.pdfErr) throw o.pdfErr();
      return { bytes: new Uint8Array([37, 80, 68, 70]) };
    },
  });
  return { mocks, asked };
}
async function formsPage(
  lang: Lang,
  route: string,
  o: Parameters<typeof microMocks>[0]
) {
  asOwner(lang, 'micro');
  const m = microMocks(o);
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route,
    mocks: m.mocks,
  });
  await settle(10);
  return { page, asked: m.asked };
}
const ACROSS = '/forms?form=VN-B02-DNSN&from=2026-06-01&to=2026-07-31';
const LATER = '/forms?form=VN-B02-DNSN&from=2026-07-01&to=2026-12-31';
const EARLIER = '/forms?form=VN-B02-DNSN&from=2026-01-01&to=2026-06-30';
const click = async (n: TestNode | null) => {
  await (n?.props.onClick as ((e: unknown) => unknown) | undefined)?.({
    preventDefault() {},
  });
  await settle(10);
};
const alerts = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.role === 'alert')
    .map(flat)
    .filter(Boolean);

for (const lang of LANGS) {
  test(`ui r152 1a: B02-DNSN in ${lang} over a period touching a Circular 132 year: no CSV, no PDF, the words why (milestone v0.4.10 S3-1)`, async (t) => {
    const m = words(lang);
    const cases: [string, string, Parameters<typeof microMocks>[0], boolean][] =
      [
        [
          'across 2026-07-01 (the last day TT58)',
          ACROSS,
          { regimeTo: 'TT58', tt132: true },
          true,
        ],
        [
          'wholly in a TT132 year',
          EARLIER,
          { regimeTo: 'TT132', tt132: true },
          true,
        ],
        ['wholly in a TT58 year', LATER, { regimeTo: 'TT58' }, false],
      ];
    for (const [what, route, o, tt132] of cases) {
      const { page, asked } = await formsPage(lang, route, o);
      try {
        t.deepEqual(
          [
            !!page.one('csv'),
            !!page.one('form-pdf'),
            flat(page.one('form-tt132')),
          ],
          tt132 ? [false, false, m['forms.tt132NotPrinted']] : [true, true, ''],
          `${what}: ${
            tt132 ? 'no CSV or PDF, said why' : 'CSV and PDF offered'
          }`
        );
        t.deepEqual(
          asked,
          { csv: 0, pdf: 0 },
          `${what}: nothing asked of the server`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('ui r152 1b: a Circular 58 form’s CSV and PDF wait for its figures (they say whether a Circular 132 year is in the period)', async (t) => {
  const { page } = await formsPage('en', ACROSS, {
    regimeTo: 'TT58',
    formWaits: true,
  });
  try {
    t.deepEqual(
      [!!page.one('csv'), !!page.one('form-pdf')],
      [false, false],
      'not offered while the form is read'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r152 1c: a refusal of the CSV or PDF in ${lang}: worded by its code, never the server’s English (milestone v0.4.10 S3-1)`, async (t) => {
    const m = words(lang);
    const cases: [string, () => Error, string][] = [
      [
        'TT132_YEAR_NOT_PRINTED',
        () => refusal('TT132_YEAR_NOT_PRINTED', { years: TT132_YEARS }),
        m['forms.tt132NotPrinted'],
      ],
      [
        'another reason',
        () => refusal('SOME_NEW_REASON'),
        fillIn(m['forms.refused'], { code: 'SOME_NEW_REASON' }),
      ],
      [
        'FONT_MISSING',
        fontRefusal,
        fillIn(m['print.fontMissing'], {
          characters: '漢',
          font: 'NotoSansCJK.ttf',
          folder: '/fonts',
        }),
      ],
    ];
    for (const [what, err, said] of cases) {
      // The page offers both (the form said no TT132 year), the server refuses.
      const { page, asked } = await formsPage(lang, LATER, {
        regimeTo: 'TT58',
        csvErr: err,
        pdfErr: err,
      });
      try {
        await click(page.one('csv'));
        await click(page.one('form-pdf'));
        t.deepEqual(asked, { csv: 1, pdf: 1 }, `${what}: both asked`);
        t.equal(
          alerts(page.root).find((x) => x === said) ??
            alerts(page.root)[0] ??
            '',
          said,
          `${what}: the CSV’s refusal in words`
        );
        t.equal(
          flat(page.one('form-pdf-error')),
          said,
          `${what}: the PDF’s refusal in words`
        );
        t.notOk(
          allNodes(page.root).some((n) =>
            /BUSINESS_RULE_VIOLATION|Nothing was printed|Characters without a font/.test(
              flat(n)
            )
          ),
          `${what}: no server English, no code prefix`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('ui r153 2: a refused PDF after a refused CSV shows one alert, the latest try’s (Product/UX r152 S4-1)', async (t) => {
  const err = () => refusal('SOME_NEW_REASON');
  const { page, asked } = await formsPage('en', LATER, {
    regimeTo: 'TT58',
    csvErr: err,
    pdfErr: err,
  });
  const shown = () => ({
    csv: allNodes(page.one('csv')?.parent ?? page.root).filter(
      (n) => n.props.role === 'alert'
    ).length,
    pdf: page.byTest('form-pdf-error').length,
  });
  try {
    await click(page.one('csv'));
    t.deepEqual(shown(), { csv: 1, pdf: 0 }, 'the CSV refused: its alert');
    await click(page.one('form-pdf'));
    t.deepEqual(
      shown(),
      { csv: 0, pdf: 1 },
      'then the PDF refused: its alert alone'
    );
    await click(page.one('csv'));
    t.deepEqual(shown(), { csv: 1, pdf: 0 }, 'the CSV again: its alone');
    t.deepEqual(asked, { csv: 2, pdf: 1 }, 'each try asked once');
  } finally {
    page.unmount();
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r153 3 (${lang}): the household page’s own refusal and the TT58 preview’s source note, in the reader’s words (verifier-2 r113 S4-2)`, async (t) => {
    const m = words(lang);
    const english =
      'This company is not a household business (organizationType: micro)';
    asOwner(lang, 'micro');
    const hh = await mountPage(path.join(pages, 'Household.vue'), {
      route: '/household?from=2026-01-01&to=2026-12-31',
      mocks: apiMocks({
        view: async () => {
          throw new ApiError(
            422,
            'BUSINESS_RULE_VIOLATION',
            `${english}; this is for a Vietnamese household business only.`,
            {
              reason: 'NOT_HOUSEHOLD',
              organizationType: 'micro',
            }
          );
        },
      }),
    });
    try {
      await settle(10);
      const text = allNodes(hh.root).map(flat).join(' ');
      t.ok(
        text.includes(
          fillIn(m['household.notHousehold'], { type: m['orgType.micro'] })
        ),
        'the refusal in words, naming the company’s type'
      );
      t.notOk(
        /BUSINESS_RULE_VIOLATION|organizationType/.test(text),
        'no code, no server English'
      );
    } finally {
      hh.unmount();
    }
    const note =
      'Layout read from a reproduction of TT58 (sample), not from the Official Gazette: secondary.';
    asOwner(lang, 'micro');
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: LATER,
      mocks: apiMocks({
        view: async (_tk: string, name: string) => {
          if (name === 'statutory-forms')
            return { statutoryForms: { count: 0, forms: formsFor('micro') } };
          if (name === 'accounting-books')
            return {
              accountingBooks: {
                ...R149.microBooks2027,
                micro: { ...R149.microBooks2027.micro, regime: 'TT58' },
              },
            };
          if (name === 'statutory-form')
            return {
              statutoryForm: {
                ...R149.b02Dnsn,
                form: {
                  ...R149.b02Dnsn.form,
                  status: 'preview',
                  statusNote: note,
                },
              },
            };
          return {};
        },
      }),
    });
    try {
      await settle(10);
      const banner = page.one('form-preview');
      const folded = page.one('form-preview-note');
      const enNode = allNodes(banner ?? page.root).find(
        (n) => n.props.lang === 'en'
      );
      // Task vn10 (Product/UX ask 2, S4-1): in English too.
      t.deepEqual(
        [
          !!folded,
          flat(enNode),
          allNodes(folded ?? page.root).some(
            (n) => n.tag === 'summary' && flat(n) === m['forms.layoutNotes']
          ),
        ],
        [true, note, true],
        `${lang}: under “${m['forms.layoutNotes']}”, marked as English`
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r153 3b: the tax status’s NOT_HOUSEHOLD on a day: its own words', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { notHouseholdWords } =
    require('../src/lib/household') as typeof import('../src/lib/household');
  const m = words('en');
  const tr = (k: string, v: Record<string, string> = {}) => fillIn(m[k], v);
  const err = (d: Any) => new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', d);
  t.equal(
    notHouseholdWords(
      err({
        reason: 'NOT_HOUSEHOLD',
        organizationType: 'tt133',
        asOf: '2026-03-01',
      }),
      tr,
      (x) => m[`orgType.${x}`]
    ),
    fillIn(m['household.notHouseholdOn'], {
      date: '2026-03-01',
      type: m['orgType.tt133'],
    }),
    'a day: that day, the type then'
  );
  t.equal(
    notHouseholdWords(
      err({ reason: 'NOT_HOUSEHOLD', organizationType: null }),
      tr,
      () => 'x'
    ),
    fillIn(m['household.notHousehold'], { type: m['forms.otherType.noType'] }),
    'no type set: “not set”'
  );
  t.equal(
    notHouseholdWords(err({ reason: 'OTHER' }), tr, () => 'x'),
    null,
    'another refusal: not this'
  );
  t.end();
});

test('ui r152 2: no internal question id (Q-116-…) or “open question” in what owners read (Product/UX v0.4.10 S4)', (t) => {
  for (const lang of LANGS) {
    const shown = Object.entries(words(lang)).filter(([, v]) =>
      /\bQ-\d{2,}|open question|câu hỏi mở|otwarte pytanie/.test(String(v))
    );
    t.deepEqual(
      shown.map(([k]) => k),
      [],
      `${lang}: none`
    );
    t.ok(
      /accountant|kế toán|księgow/.test(words(lang)['forms.tt132NotPrinted']),
      `${lang}: the TT132 line names the accountant`
    );
  }
  t.end();
});

test('ui r152 3: Books over a Circular 132 year with no group: the forms’ reason first (verifier v0.4.10 S4-2); the radios’ words beside them (S4-1)', async (t) => {
  const ab = await import('../src/lib/accountingBooks');
  for (const lang of LANGS) {
    const m = words(lang);
    const micro = {
      ...R149.microBooks2027.micro,
      asOf: '2026-12-31',
      regime: 'TT132',
      fiscalYearStart: '2026-01-01',
      group: null,
      books: [],
      earliestFrom: '2027-01-01',
      next: null,
    };
    const lines = ab.bookNotKeptLines(
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'No tax group is set.', {
        reason: 'BOOK_NOT_KEPT',
        book: 'VN-S2a-DNSN',
        groups: [1],
      }),
      micro as Any,
      { from: '2026-01-01', to: '2026-12-31' },
      (k: string, v: Record<string, string> = {}) => fillIn(m[k], v),
      lang
    );
    t.equal(
      lines?.[0],
      fillIn(m['books.micro.tt132Wait'], {
        date: '2026-01-01',
        first: '2027-01-01',
      }),
      `${lang}: S2a in a TT132 year with no group: the Circular 132 year first, as the forms`
    );
  }
  // S4-1: a long label wraps beside its radio, not under it (probed live
  // at vi 390 in team/ui-dev/r152/radio-*.json).
  // Sweep 12-19 (set3 FU 1): the two forms went (unused since Settings'
  // TaxGroup took them over); TaxGroup's own radios are read instead.
  const code = fs.readFileSync(
    path.join(src, 'components', 'TaxGroup.vue'),
    'utf8'
  );
  const labels = [
    ...code.matchAll(
      /<label[^>]*class="radio break-words"[^>]*>([\s\S]*?)<\/label>/g
    ),
  ];
  t.ok(
    labels.some((l) => l[0].includes('micro-tax-group-choice')) &&
      labels.some((l) => l[0].includes('household-tax-status-choice')),
    'TaxGroup: the tax group’s and the tax status’s radios'
  );
  for (const l of labels)
    t.ok(
      /<span class="min-w-0 flex-1" data-test="radio-words">/.test(l[1]),
      'TaxGroup: the words in their own shrinking box beside the radio'
    );
  t.end();
});

test('ui r152 5: line 13’s notes read the same on the sheet and in the CSV (Product/UX r151 S4-2)', async (t) => {
  const py = await import('../src/lib/payrollYear');
  const { PAYROLL_YEAR_CA } = await import('../gallery/sample/payrollYear');
  const en = words('en');
  const coded = [
    {
      code: 'f940_early_deposits',
      params: { amount: '300.00', before: '2026-01-01' },
    },
    {
      code: 'f940_earlier_year_first',
      // core r111's params (ui r185: the three sentences need them all).
      params: {
        year: 2025,
        form: '432.00',
        shortfall: '12.00',
        paid: '0.00',
        due: '2026-01-31',
        took: '360.00',
        rest: '0.00',
      },
    },
  ];
  const year = {
    ...PAYROLL_YEAR_CA,
    form940: {
      ...PAYROLL_YEAR_CA.form940,
      notes: [
        ...PAYROLL_YEAR_CA.form940.notes,
        'VIEW TEXT ONE',
        'VIEW TEXT TWO',
      ],
      noteCodes: [...PAYROLL_YEAR_CA.form940.noteCodes!, ...coded],
    },
  };
  const csv = py.payrollYearCsv(year as Any);
  const line13 = csv.split('\r\n').find((r) => r.startsWith('13,')) ?? '';
  for (const c of coded) {
    const sheet = py.codedNoteWords(
      { place: 'line13', code: c.code, params: c.params as Any, text: '' },
      (k, v) => fillIn(en[k], v),
      {
        money: (v) => String(v),
        rate: (r) => r,
        form: { year: year.form940.year, from: year.form940.from },
      }
    );
    t.ok(
      sheet && line13.includes(sheet),
      `${c.code}: the sheet’s English words in the CSV`
    );
  }
  t.notOk(
    /VIEW TEXT/.test(csv),
    'no view wording left in the CSV for a worded code'
  );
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
