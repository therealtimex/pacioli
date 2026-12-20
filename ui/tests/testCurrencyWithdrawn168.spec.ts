/**
 * Issue 168 (task cur2, piece 2; Product/UX cur2 ask 2): a company kept in a
 * currency no longer in use. The words in en, vi and pl (lib/withdrawnCurrency),
 * Settings' note under the Currency value (Q4), the New company form filled
 * in from Home's link (Q2), and the dismissal kept per person (Q3). Home's
 * attention itself is in testHomePage.spec.ts.
 *
 * Synthetic data only.
 */
import path from 'path';
import test from 'tape';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import {
  currencyWithdrawnOf,
  newCompanyFill,
  newCompanyLink,
  offersNewCompany,
  storeWithdrawnDismissed,
  withdrawnCurrencyWords,
  withdrawnDismissed,
} from '../src/lib/withdrawnCurrency';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SRC = path.resolve(__dirname, '../src');

const BGN = {
  code: 'BGN',
  country: 'Bulgaria',
  replacedBy: 'EUR',
  since: '2026-01',
  euro: true,
};
const HRK = { ...BGN, code: 'HRK', country: 'Croatia', since: '2023-01' };
const MRO = {
  code: 'MRO',
  country: 'Mauritania',
  replacedBy: 'MRU',
  since: '2017-12',
  euro: false,
};

const messages = (lang: string) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const tr = (lang: string) => (key: string, params?: Record<string, string>) =>
  (messages(lang)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (m, k: string) => params?.[k] ?? m
  );
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let shared: typeof import('../src/lib/session') | null = null;
function ses(lang: Lang, credential = 'owner') {
  const g = globalThis as Any;
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  if (!('window' in g))
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  if (!shared)
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
  shared.signIn(
    'synthetic-token',
    'Sample Owner',
    'approver',
    null,
    credential
  );
  Object.assign(shared.session, {
    lang,
    company: { id: 'main', name: 'Sample Sofia Co', currency: 'BGN' },
  });
  return shared;
}

test('issue 168: the words, in en, vi and pl, for each kind of code', (t) => {
  const want: Record<string, [string, string, string]> = {
    en: [
      'This company keeps its books in BGN. Bulgaria has used the euro since 1 January 2026, so everything from that day must be booked in euro. Pacioli can’t change a company’s currency: set up a company in euro, and ask your accountant how to bring 2026 across.',
      'This company keeps its books in HRK, which Croatia replaced with the euro on 1 January 2023. Pacioli can’t change a company’s currency: ask your accountant how to carry these books into a euro company.',
      'This company keeps its books in MRO, which was withdrawn in December 2017; Mauritania now uses MRU. Pacioli can’t change a company’s currency: ask your accountant how to carry these books into a company in MRU.',
    ],
    vi: [
      'Công ty này ghi sổ bằng BGN. Bulgaria dùng đồng euro từ ngày 1/1/2026, nên mọi nghiệp vụ từ ngày đó phải ghi bằng euro. Pacioli không đổi được tiền tệ của một công ty: hãy lập một công ty dùng euro, và hỏi kế toán cách chuyển sổ năm 2026 sang đó.',
      'Công ty này ghi sổ bằng HRK, đồng tiền mà Croatia đã thay bằng euro từ ngày 1/1/2023. Pacioli không đổi được tiền tệ của một công ty: hãy hỏi kế toán cách chuyển sổ này sang một công ty dùng euro.',
      'Công ty này ghi sổ bằng MRO, đồng tiền đã bị thu hồi từ tháng 12/2017; Mauritania hiện dùng MRU. Pacioli không đổi được tiền tệ của một công ty: hãy hỏi kế toán cách chuyển sổ này sang một công ty dùng MRU.',
    ],
    pl: [
      'Ta firma prowadzi księgi w walucie BGN. Od 1 stycznia 2026 r. Bulgaria używa euro, więc wszystko od tego dnia trzeba księgować w euro. Pacioli nie zmienia waluty firmy: załóż firmę w euro i zapytaj księgowego, jak przenieść do niej rok 2026.',
      'Ta firma prowadzi księgi w walucie HRK; od 1 stycznia 2023 r. w kraju Croatia obowiązuje euro. Pacioli nie zmienia waluty firmy: zapytaj księgowego, jak przenieść te księgi do firmy w euro.',
      'Ta firma prowadzi księgi w walucie MRO, wycofanej z obiegu (12.2017); Mauritania używa teraz MRU. Pacioli nie zmienia waluty firmy: zapytaj księgowego, jak przenieść te księgi do firmy w walucie MRU.',
    ],
  };
  for (const lang of ['en', 'vi', 'pl']) {
    t.deepEqual(
      [BGN, HRK, MRO].map((w) => withdrawnCurrencyWords(w, lang, tr(lang))),
      want[lang],
      `${lang}: BGN (now), HRK (an older euro), MRO (another)`
    );
    for (const k of [
      'currencyWithdrawn.title',
      'currencyWithdrawn.newCompany',
      'currencyWithdrawn.dismiss',
    ])
      t.ok(messages(lang)[k], `${lang}: ${k}`);
  }
  t.end();
});

test('issue 168: only a code replaced in Pacioli’s time offers a new company', (t) => {
  t.deepEqual(
    [BGN, HRK, MRO].map(offersNewCompany),
    [true, false, false],
    'BGN (2026) yes; HRK (2023) and MRO (2017) no'
  );
  t.deepEqual(
    [
      currencyWithdrawnOf(BGN),
      currencyWithdrawnOf(null),
      currencyWithdrawnOf({ code: 'BGN' }),
      currencyWithdrawnOf({ ...BGN, since: '2026' }),
    ],
    [BGN, null, null, null],
    'the server’s field checked: anything malformed is no note'
  );
  t.end();
});

test('issue 168: the link and the form’s fill round-trip; anything else fills nothing', (t) => {
  const link = newCompanyLink(
    {
      companyName: 'Sample Sofia Co',
      country: 'Bulgaria',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: null,
    },
    BGN
  ) as { name: string; query: Record<string, string> };
  t.equal(link.name, 'companies', 'to Companies');
  t.deepEqual(
    newCompanyFill(link.query),
    {
      country: 'Bulgaria',
      companyName: 'Sample Sofia Co (EUR)',
      currency: 'EUR',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    'name (EUR), country, EUR and the fiscal year'
  );
  t.deepEqual(
    [
      newCompanyFill({}),
      newCompanyFill({ company: 'main' }),
      newCompanyFill({ new: 'withdrawn' }),
      newCompanyFill({
        new: 'withdrawn',
        country: 'Bulgaria',
        currency: 'eur',
        fyStart: '2026-01-01',
        fyEnd: 'soon',
      }),
    ],
    [null, null, null, { country: 'Bulgaria' }],
    'no link, another link, no country: nothing; a bad code or day: left to the country'
  );
  t.end();
});

test('sweep: a new-company link keeps this company’s chosen chart', (t) => {
  const link = newCompanyLink(
    {
      companyName: 'Sample Sofia Co',
      country: 'Bulgaria',
      chartOfAccounts: 'Bulgaria - owner-chosen chart',
    },
    BGN
  ) as { query: Record<string, string> };
  t.equal(link.query.chart, 'Bulgaria - owner-chosen chart');
  t.equal(
    newCompanyFill(link.query)?.chartOfAccounts,
    'Bulgaria - owner-chosen chart',
    'the form receives this company’s chart instead of the country default'
  );
  t.end();
});

test('issue 168: dismissed per company, person and code', (t) => {
  const kept = new Map<string, string>();
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  };
  const me = { company: 'main', person: 'owner', code: 'BGN' };
  t.notOk(withdrawnDismissed(me, store), 'not yet');
  storeWithdrawnDismissed(me, store);
  t.deepEqual(
    [
      withdrawnDismissed(me, store),
      withdrawnDismissed({ ...me, person: 'APC-0001' }, store),
      withdrawnDismissed({ ...me, company: 'second' }, store),
      withdrawnDismissed({ ...me, code: 'HRK' }, store),
      withdrawnDismissed(me, null),
    ],
    [true, false, false, false, false],
    'only for that one; no storage: shown'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Settings: the note under Currency (Q4)                              */
/* ------------------------------------------------------------------ */

const profile = (withdrawn: unknown) => ({
  name: 'Sample Sofia Co',
  country: 'Bulgaria',
  countryCode: 'bg',
  currency: (withdrawn as { code?: string } | null)?.code ?? 'EUR',
  currencyWithdrawn: withdrawn,
  fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
  chart: null,
  taxCode: null,
  contact: { email: null, phone: null, address: null },
  lapses: {},
});

async function companyGroup(withdrawn: unknown, owner = true) {
  return mountPage(path.join(SRC, 'components', 'CompanyGroup.vue'), {
    props: {
      company: profile(withdrawn),
      sgIds: null,
      owner,
      companyId: 'main',
      reload: async () => true,
    },
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/useApi': {
        api: {},
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
    },
  });
}

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`issue 168: Settings in ${lang}: a note under the Currency value, always`, async (t) => {
    ses(lang);
    const T = tr(lang);
    const page = await companyGroup(BGN);
    const note = page.one('company-currency-withdrawn');
    const row = page.where('data-row', 'company-currency')[0];
    const inRow = (n: TestNode | undefined, test: string) => {
      const stack = n ? [n] : [];
      while (stack.length) {
        const x = stack.shift()!;
        if (x.props['data-test'] === test) return true;
        stack.push(...((x.children ?? []) as TestNode[]));
      }
      return false;
    };
    t.deepEqual(
      [
        note?.props['data-level'],
        inRow(row, 'company-currency-withdrawn'),
        flat(note).startsWith(
          withdrawnCurrencyWords(BGN, lang, T).replace(/\s+/g, ' ')
        ),
        flat(page.one('company-currency-withdrawn-new')),
      ],
      ['note', true, true, T('currencyWithdrawn.newCompany')],
      'a note in the Currency row, its words, the euro company link'
    );
    page.unmount();
    t.end();
  });
}

test('issue 168: Settings: no link for an older code or anyone but the owner; no note for a current one', async (t) => {
  ses('en');
  const old = await companyGroup(HRK);
  t.deepEqual(
    [
      !!old.one('company-currency-withdrawn'),
      !!old.one('company-currency-withdrawn-new'),
    ],
    [true, false],
    'HRK: the note, no link'
  );
  old.unmount();
  ses('en', 'APC-0001');
  const named = await companyGroup(BGN, false);
  t.deepEqual(
    [
      !!named.one('company-currency-withdrawn'),
      !!named.one('company-currency-withdrawn-new'),
    ],
    [true, false],
    'a named approver: the note, no link'
  );
  named.unmount();
  ses('en');
  const current = await companyGroup(null);
  t.notOk(current.one('company-currency-withdrawn'), 'EUR: no note');
  current.unmount();
  t.end();
});

/* ------------------------------------------------------------------ */
/* Companies: the New company form, filled in (Q2)                     */
/* ------------------------------------------------------------------ */

test('issue 168: Home’s link fills the New company form and focuses its first field', async (t) => {
  ses('en');
  const focused: string[] = [];
  const g = globalThis as Any;
  const doc = g.document;
  const restore = doc ? { querySelector: doc.querySelector } : null;
  if (doc)
    doc.querySelector = (sel: string) =>
      sel === '#companies-name'
        ? { focus: () => focused.push(sel), scrollIntoView: () => undefined }
        : null;
  const link = newCompanyLink(
    {
      companyName: 'Sample Sofia Co',
      country: 'Bulgaria',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    BGN
  ) as { query: Record<string, string> };
  const qs = new URLSearchParams(link.query).toString();
  try {
    const page = await mountPage(path.join(SRC, 'pages', 'Companies.vue'), {
      route: `/companies?${qs}`,
      mocks: {
        'lib/focusHeading': { ...focusHeading },
        'lib/build': { checkBuild: async () => undefined },
        'lib/useApi': {
          api: {
            companies: async () => ({
              owner: true,
              companies: [
                {
                  id: 'main',
                  name: 'Sample Sofia Co',
                  country: 'Bulgaria',
                  currency: 'BGN',
                  current: true,
                },
              ],
              broken: [],
              archived: [],
              countries: [
                {
                  name: 'Bulgaria',
                  currency: 'EUR',
                  fiscalYearStart: '01-01',
                  charts: ['Standard'],
                  defaultChart: 'Standard',
                  types: [],
                },
              ],
            }),
          },
          token: () => 'synthetic-token',
          handleError: (e: unknown) => String(e),
        },
      },
    });
    for (let i = 0; i < 5; i++) await settle(2);
    const value = (test: string) => page.one(test)?.props.value;
    t.deepEqual(
      [
        value('companies-new-name'),
        value('companies-new-currency'),
        value('companies-new-fy-start'),
        value('companies-new-chart') ?? 'Standard',
      ],
      ['Sample Sofia Co (EUR)', 'EUR', '2026-01-01', 'Standard'],
      'name (EUR), EUR, the same fiscal year, the country’s chart'
    );
    t.deepEqual(focused, ['#companies-name'], 'focus on the name field');
    page.unmount();
  } finally {
    if (doc && restore) doc.querySelector = restore.querySelector;
  }
  t.end();
});
