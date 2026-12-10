/**
 * #89: a US nonprofit company's pages say Statement of Activities,
 * Statement of Financial Position, change in net assets and net assets, in
 * en, vi and pl, and no profit, loss, equity or retained-earnings words.
 *
 * Rendered (#58 style): the pages get the views of a synthetic association
 * set up with chartOfAccounts "us-nonprofit" (the issue's festival month,
 * made up; shared rule 9), through the real view handler. The words switch
 * in one place, `t()` (session.ts packKey): a key without an `np.`
 * override falls through unchanged, and a company without the pack reads
 * every page as before.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleViewRequest } from '../../agent-tools/viewHttp';
import { TABLES } from '../src/lib/i18n';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const root = path.resolve(__dirname, '..', '..');
const APPROVER_TOKEN = 'test-approver-token-np-words-0123456789ab';
const fyo: Fyo = getTestFyo();
const std: Fyo = getTestFyo();

const FORBIDDEN: Record<string, RegExp> = {
  en: /retained earnings|(?<!non)profit|\bloss\b|equity|balance sheet/i,
  vi: /lợi nhuận|vốn chủ sở hữu|bảng cân đối|kết quả kinh doanh|(^|[\s:.,])(lãi|lỗ)([\s:.,]|$)/i,
  pl: /zysk|\bstrat[aey]?\b|kapita|\bbilans\b(?! otwarcia)|zyski zatrzymane/i, // "bilans otwarcia": the opening balance
};

const TITLES: Record<string, [string, string]> = {
  en: ['Statement of activities', 'Statement of financial position'],
  vi: ['Báo cáo hoạt động', 'Báo cáo tình hình tài chính'],
  pl: ['Sprawozdanie z działalności', 'Sprawozdanie z sytuacji finansowej'],
};

async function setUp(company: Fyo, name: string, chart?: string) {
  const options = await resolveSetupWizardOptions(company, {
    country: 'United States',
    companyName: name,
    fiscalYearStart: '2026-01-01',
    ...(chart ? { chartOfAccounts: chart } : {}),
  });
  await setupInstance(':memory:', options, company);
}

async function entry(
  company: Fyo,
  date: string,
  lines: [string, number, number][]
) {
  const je = company.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of lines) {
    await je.append('accounts', {
      account,
      debit: company.pesa(debit),
      credit: company.pesa(credit),
    } as Any);
  }
  await je.sync();
  await je.submit();
}

async function view(
  company: Fyo,
  route: string,
  query: Record<string, string>
) {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => company }
  )) as { status: number; payload: Any };
  if (out.status !== 200) {
    throw new Error(`${route}: ${out.status} ${JSON.stringify(out.payload)}`);
  }
  return out.payload;
}

/** The api the pages call, answering from the company's own view handler. */
const apiFor = (company: Fyo) => ({
  'lib/useApi': {
    api: {
      view: async (
        _tk: string,
        name: string,
        q: Record<string, unknown> = {}
      ) =>
        view(
          company,
          name,
          Object.fromEntries(
            Object.entries(q)
              .filter(([, v]) => v !== undefined && v !== null)
              .map(([k, v]) => [k, String(v)])
          )
        ),
    },
    token: () => APPROVER_TOKEN,
    handleError: String,
  },
});

const PAGES: [string, string][] = [
  ['ProfitAndLoss.vue', '/pl?from=2026-06-01&to=2026-06-30'],
  ['BalanceSheet.vue', '/bs?date=2026-06-30'],
  ['ChangesInEquity.vue', '/changes-in-equity?from=2026-01-01&to=2026-06-30'],
  ['CashFlow.vue', '/cash-flow?from=2026-01-01&to=2026-06-30'],
];

async function pageText(company: Fyo, page: string, route: string) {
  const m = await mountPage(path.join(root, 'ui/src/pages', page), {
    route,
    mocks: apiFor(company),
  });
  try {
    for (let i = 0; i < 40; i++) await settle(2);
    return textOf(m.root).replace(/\s+/g, ' ').trim();
  } finally {
    m.unmount();
  }
}

test('setup: a pack company with the festival month, and a Standard one', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setUp(fyo, 'Riverside Community Association', 'us-nonprofit');
  const n = async (no: string) =>
    String(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountNumber: no },
        })) as Any[]
      )[0].name
    );
  const cash = await n('1010');
  await entry(fyo, '2026-06-06', [
    [cash, 42500, 0],
    [await n('4310'), 0, 20000],
    [await n('4320'), 0, 15000],
    [await n('4330'), 0, 7500],
  ]);
  await entry(fyo, '2026-06-10', [
    [await n('8100'), 25000, 0],
    [await n('8200'), 12000, 0],
    [await n('8300'), 3000, 0],
    [cash, 0, 40000],
  ]);
  await setUp(std, 'Standard Chart Shop');
  await entry(std, '2026-06-06', [
    ['Cash', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  t.pass('both set up');
});

test('the np. overrides: in every language, and one switch', async (t) => {
  const ses = await import('../src/lib/session');
  const keys = Object.keys(TABLES.en).filter((k) => k.startsWith('np.'));
  t.ok(keys.length >= 40, `${keys.length} np. keys`);
  for (const lang of ['vi', 'pl'] as const) {
    t.deepEqual(
      keys.filter((k) => !(k in TABLES[lang])),
      [],
      `${lang} has every np. key`
    );
  }
  const before = { view: ses.session.companyView, lang: ses.session.lang };
  try {
    ses.session.lang = 'en';
    ses.session.companyView = (await view(std, 'company', {})).company;
    const plain = [ses.t('pl.title'), ses.t('bs.title'), ses.t('nav.home')];
    ses.session.companyView = (await view(fyo, 'company', {})).company;
    t.equal((ses.session.companyView as Any)?.reportingPack, 'us-nonprofit');
    t.deepEqual(
      [ses.t('pl.title'), ses.t('bs.title'), ses.t('nav.home')],
      ['Statement of activities', 'Statement of financial position', plain[2]],
      'a pack company: the overrides; a key with none (nav.home) falls through'
    );
    const { csvFileName } = await import('../src/lib/statements');
    t.deepEqual(
      [
        csvFileName('profit-and-loss', '2026-06-01', '2026-06-30'),
        csvFileName('balance-sheet', '2026-06-30'),
        csvFileName('changes-in-equity', '2026-01-01', '2026-06-30'),
      ],
      [
        'statement-of-activities_2026-06-01_2026-06-30.csv',
        'statement-of-financial-position_2026-06-30.csv',
        'changes-in-net-assets_2026-01-01_2026-06-30.csv',
      ],
      'the CSV file names by the pack statements too'
    );
    t.deepEqual(
      plain.slice(0, 2),
      ['Profit and loss', 'Balance sheet'],
      'a company without the pack: unchanged'
    );
  } finally {
    ses.session.companyView = before.view;
    ses.session.lang = before.lang;
  }
});

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`${lang}: the pack company's statement pages and navigation`, async (t) => {
    const ses = await import('../src/lib/session');
    const before = { view: ses.session.companyView, lang: ses.session.lang };
    try {
      ses.session.lang = lang;
      ses.session.companyView = (await view(fyo, 'company', {})).company;
      const texts: Record<string, string> = {};
      for (const [page, route] of PAGES) {
        texts[page] = await pageText(fyo, page, route);
        t.notOk(
          FORBIDDEN[lang].test(texts[page]),
          `${page}: no profit or equity words${
            FORBIDDEN[lang].test(texts[page])
              ? ` (found "${FORBIDDEN[lang].exec(texts[page])![0]}")`
              : ''
          }`
        );
      }
      const [soa, sfp] = TITLES[lang];
      t.ok(texts['ProfitAndLoss.vue'].includes(soa), `P&L page: "${soa}"`);
      t.ok(
        texts['BalanceSheet.vue'].includes(sfp),
        `balance sheet page: "${sfp}"`
      );
      t.ok(
        texts['ProfitAndLoss.vue'].includes(TABLES[lang]['np.pl.netProfit']),
        `P&L page: "${TABLES[lang]['np.pl.netProfit']}"`
      );
      t.ok(
        texts['BalanceSheet.vue'].includes(
          TABLES[lang]['np.bs.totalLiabilityAndEquity']
        ),
        `balance sheet page: "${TABLES[lang]['np.bs.totalLiabilityAndEquity']}"`
      );
      const nav = await mountPage(
        path.join(root, 'ui/src/components/NavBar.vue'),
        {
          route: '/pl',
        }
      );
      const navText = textOf(nav.root).replace(/\s+/g, ' ');
      nav.unmount();
      t.notOk(FORBIDDEN[lang].test(navText), 'navigation: none either');
    } finally {
      ses.session.companyView = before.view;
      ses.session.lang = before.lang;
    }
  });
}

const V2_EN: [string, Record<string, string>, string, string][] = [
  // [key, params, the pack's words, a company without the pack's]
  [
    'chart.incomeExpense',
    {},
    'Revenue and support and expenses by month',
    'Income and expenses by month',
  ],
  ['chart.income', {}, 'Revenue and support', 'Income'],
  ['pl.totalIncome', {}, 'Total revenue and support', 'Total income'],
  ['pl.totalExpense', {}, 'Total expenses', 'Total expense'],
  [
    'ce.basis.chart',
    { chart: 'US-Nonprofit', count: '0' },
    'Chart: United States - Nonprofit (net assets). Closing entries in the period: 0.',
    'Chart: US-Nonprofit. Closing entries in the period: 0.',
  ],
  [
    'cf.basis.chart',
    { chart: 'US-Nonprofit', cash: '2' },
    'Chart: United States - Nonprofit (net assets). Cash accounts: 2.',
    'Chart: US-Nonprofit. Cash accounts: 2.',
  ],
];

test('v2 (Product/UX S4 1, 2, 4): totals, Home chart and the chart name', async (t) => {
  const ses = await import('../src/lib/session');
  const before = { view: ses.session.companyView, lang: ses.session.lang };
  try {
    ses.session.lang = 'en';
    ses.session.companyView = (await view(fyo, 'company', {})).company;
    t.deepEqual(
      V2_EN.map(([k, p]) => ses.t(k, p)),
      V2_EN.map((x) => x[2]),
      'a pack company'
    );
    ses.session.companyView = (await view(std, 'company', {})).company;
    t.deepEqual(
      V2_EN.map(([k, p]) => ses.t(k, p)),
      V2_EN.map((x) => x[3]),
      'a company without the pack: as before'
    );
    for (const lang of ['vi', 'pl'] as const) {
      ses.session.lang = lang;
      ses.session.companyView = (await view(fyo, 'company', {})).company;
      const basis = [
        ses.t('ce.basis.chart', { chart: 'US-Nonprofit', count: '0' }),
        ses.t('cf.basis.chart', { chart: 'US-Nonprofit', cash: '2' }),
      ];
      t.deepEqual(
        basis.filter((x) => x.includes('US-Nonprofit')),
        [],
        `${lang}: the chart named as at setup`
      );
      t.deepEqual(
        V2_EN.slice(0, 4).filter(([k]) => !(`np.${k}` in TABLES[lang])),
        [],
        `${lang}: the totals and Home chart words`
      );
    }
  } finally {
    ses.session.companyView = before.view;
    ses.session.lang = before.lang;
  }
});

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`v2 (S3 3), ${lang}: changes in net assets, without before with, no owner rows`, async (t) => {
    const ses = await import('../src/lib/session');
    const before = { view: ses.session.companyView, lang: ses.session.lang };
    try {
      ses.session.lang = lang;
      ses.session.companyView = (await view(fyo, 'company', {})).company;
      const text = await pageText(fyo, ...PAGES[2]);
      const without = TABLES[lang]['np.ce.col.retainedEarnings'];
      const withR = TABLES[lang]['np.ce.col.otherEquity'];
      t.ok(
        text.indexOf(without) >= 0 &&
          text.indexOf(without) < text.indexOf(withR),
        `"${without}" before "${withR}"`
      );
      t.deepEqual(
        [
          TABLES[lang]['np.ce.row.contributions'],
          TABLES[lang]['np.ce.row.distributions'],
          TABLES[lang]['ce.row.contributions'],
          TABLES[lang]['ce.row.distributions'],
          'US-Nonprofit',
        ].filter((w) => text.includes(w)),
        [],
        'no owner rows, no chart code'
      );
      const cf = await pageText(fyo, ...PAGES[3]);
      t.notOk(cf.includes('US-Nonprofit'), 'cash flow: no chart code');
      if (lang === 'en') {
        const pl = await pageText(fyo, ...PAGES[0]);
        t.ok(
          pl.includes('Total revenue and support') &&
            pl.includes('Total expenses'),
          'the statement of activities: its totals'
        );
      }
    } finally {
      ses.session.companyView = before.view;
      ses.session.lang = before.lang;
    }
  });
}

test('v2 (S3 2): setup and New company say what the nonprofit chart is', async (t) => {
  const { NONPROFIT_CHART } = (await import('../src/lib/setup')) as Any;
  t.equal(NONPROFIT_CHART, 'United States - Nonprofit (net assets)');
  const ses = await import('../src/lib/session');
  const us = {
    name: 'United States',
    code: 'us',
    currency: 'USD',
    fiscalYearStart: '01-01',
    dateFormat: 'MM/dd/yyyy',
    charts: ['Standard Chart of Accounts', NONPROFIT_CHART],
    defaultChart: 'Standard Chart of Accounts',
    timeZone: null,
    timeZones: ['America/New_York'],
  };
  const india = {
    ...us,
    name: 'India',
    code: 'in',
    currency: 'INR',
    charts: ['India - Chart of Accounts'],
    defaultChart: 'India - Chart of Accounts',
    timeZone: 'Asia/Kolkata',
    timeZones: ['Asia/Kolkata'],
  };
  const g = globalThis as Record<string, unknown>;
  const was = { setInterval: g.setInterval, clearInterval: g.clearInterval };
  Object.assign(g, {
    setInterval: () => 1,
    clearInterval: () => undefined,
  });
  const setupText = async (country: Any, lang: 'en' | 'vi' | 'pl') => {
    const m = await mountPage(
      path.join(root, 'ui/src/pages/SetupCompany.vue'),
      {
        route: '/setup',
        mocks: {
          'lib/useApi': {
            api: {
              setupStatus: async () => ({
                setupNeeded: true,
                mode: 'page',
                claim: { required: false, done: false },
                countries: [country],
              }),
              createCompany: async () => ({ created: true, company: {} }),
            },
          },
          'lib/setupGate': { setupFinished: () => undefined },
        },
      }
    );
    try {
      for (let i = 0; i < 20; i++) await settle(2);
      return textOf(m.root).replace(/\s+/g, ' ');
    } finally {
      m.unmount();
    }
  };
  const before = ses.session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      ses.session.lang = lang;
      const help = TABLES[lang]['setup.chartNonprofitHelp'];
      t.ok(help, `${lang}: the help line`);
      t.ok(
        (await setupText(us, lang)).includes(help),
        `${lang}: shown for the United States`
      );
      t.notOk(
        (await setupText(india, lang)).includes(help),
        `${lang}: not for India`
      );
    }
  } finally {
    ses.session.lang = before;
    Object.assign(g, was);
  }
  t.equal(
    TABLES.en['setup.chartNonprofitHelp'],
    'Nonprofit (net assets): for a 501(c)(3) organization, such as a charity. Net assets instead of equity, and the Statement of activities and Statement of financial position. Payroll computes no FUTA, which a 501(c)(3) organization doesn’t owe; another kind of 501(c) organization owes FUTA and isn’t supported yet. The chart can’t be changed later.',
    "en: Product/UX's words; core r102: the chart is for 501(c)(3) organizations (the lead's decision, 12-10)"
  );
  for (const lang of ['vi', 'pl'] as const)
    t.ok(
      TABLES[lang]['setup.chartNonprofitHelp'].includes('501(c)(3)') &&
        TABLES[lang]['setup.chartNonprofitHelp'].includes('FUTA'),
      `${lang}: says 501(c)(3) and FUTA too`
    );
  const fs = await import('fs');
  const companies = fs.readFileSync(
    path.join(root, 'ui/src/pages/Companies.vue'),
    'utf8'
  );
  t.ok(
    companies.includes("t('setup.chartNonprofitHelp')") &&
      companies.includes('offersNonprofitChart('),
    'New company on Companies: the same line, on the same condition'
  );
});

test('en: a company without the pack reads its pages as before', async (t) => {
  const ses = await import('../src/lib/session');
  const before = { view: ses.session.companyView, lang: ses.session.lang };
  try {
    ses.session.lang = 'en';
    ses.session.companyView = (await view(std, 'company', {})).company;
    const pl = await pageText(std, ...PAGES[0]);
    const bs = await pageText(std, ...PAGES[1]);
    t.ok(pl.includes('Profit and loss') && pl.includes('Net profit'), 'P&L');
    t.ok(
      bs.includes('Balance sheet') &&
        bs.includes('Total liabilities and equity'),
      'balance sheet'
    );
  } finally {
    ses.session.companyView = before.view;
    ses.session.lang = before.lang;
  }
});

/*
 * core r102b (verifier r66 S3-1): the pages this file compiled bound the real
 * modules it didn't mock (lib/download among them). Forgotten here, so a later
 * spec's mocks reach its own mounts (testUiR146's tt99 CSV and PDF).
 */
test('teardown: compiled pages forgotten', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

closeTestFyo(fyo, __filename);
closeTestFyo(std, __filename);
