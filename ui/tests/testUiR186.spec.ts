import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { ApiError } from '../src/lib/api';
import { amt } from '../src/lib/format';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  associationKindRefusal,
  creditNoteFacts,
  FUND_ROW_KEYS,
  FUND_TOTAL_COLUMN,
  fundsOf,
  fundActivityRows,
  fundPositionRows,
  isCredit,
  notBalancedWords,
  shareOk,
  sharesTotalOff,
  tieWords,
  unitRefusal,
} from '../src/lib/association';
import type {
  FundBalanceSheetAnswer,
  FundProfitAndLossAnswer,
  PropertyUnitsAnswer,
  UnitLedgerAnswer,
} from '../src/lib/association';
import { viewerMayOpen } from '../src/lib/credentials';
import { FUND_WORDS } from '../../models/fund/fundStatements';
import { allNodes, mountPage, settle, textOf } from './sfc';
import { fillRowReason, openRow, rowOpen, saveRow } from './settingsRowDriver';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r186 (issue 104 P6, on core r138; Product/UX words-r186, r186b), on
 * synthetic data only, with the API mocked: an association's pages.
 * 1. Statements by fund: the rows worded by their place (FUND_WORDS
 *    pinned for parity), Due from / Due to by the fund (en lower-cased);
 *    the balance sheet's last row "Fund balances"; a fund that doesn't
 *    balance named, with its figures.
 * 2. The P&L and balance sheet offer "By fund" on an association only,
 *    read with groupBy=fund, and show the fund table.
 * 3. Units: the table by the kind of association (no Area for a
 *    residential one); the shares' total only when used and not 100;
 *    "Not in use"; the owner's forms, the share checked at its field;
 *    refusals at their field, what was typed kept; the line under Save.
 * 4. A unit's ledger: owner words, credit note, the tie under "All
 *    units", worded from the figures (tied and not).
 * 5. Settings' Association card: K7 names both meanings; the kind sent
 *    with a reason; nothing sent without one.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: Any) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');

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
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(lang: Lang, reportingPack: string | null) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample HOA (sample)',
      currency: 'USD',
      timeZone: 'America/New_York',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample HOA (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: reportingPack === 'us-hoa' ? 'hoa' : 'company',
      reportingPack,
      accounts: [],
      taxTemplates: [],
    },
  });
  return s.session;
}
const T = (lang: Lang) => (k: string, p?: Any) => translate(lang, k, p);
const money = (v: string) => `$${v}`;

const pick = (n: TestNode | null | undefined) =>
  (n?.props.onChange as (() => void) | undefined)?.();
function choose(n: TestNode | null | undefined, value: string) {
  if (!n) throw new Error('no select');
  for (const f of [n.props.onChange].flat())
    if (typeof f === 'function') f({ target: { value } });
}
function fill(n: TestNode | null | undefined, value: string) {
  if (!n) throw new Error('no field');
  const h = n.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
async function submit(page: Any, id: string) {
  for (const h of [page.one(id)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}
const errorAt = (page: Any, field: string) =>
  flat(
    page.byTest('field-error').find((n: Any) => n.props['data-field'] === field)
  );

/* ---------------- Synthetic answers ---------------- */

const line = (label: string, amounts: string[], account?: string) => ({
  ...(account ? { account } : {}),
  label,
  amounts,
  total: amounts.reduce((a, b) => a + Number(b), 0).toFixed(2),
});
const PL: FundProfitAndLossAnswer = {
  title: 'Statement of revenues, expenses and changes in fund balances',
  reportingPack: 'us-hoa',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  groupBy: 'fund',
  currency: 'USD',
  source: 'synthetic',
  // As core r138 sends it: the funds, then its total (verifier-2 r160 S2-1).
  columns: ['Operating fund', 'Reserve fund', FUND_WORDS.total],
  revenues: [
    line('4000 - Assessments', ['100.00', '20.00'], '4000 - Assessments'),
  ],
  totalRevenues: line('Total revenues', ['100.00', '20.00']),
  expenses: [
    line('6100 - Landscaping', ['40.00', '0.00'], '6100 - Landscaping'),
  ],
  totalExpenses: line('Total expenses', ['40.00', '0.00']),
  excess: line(FUND_WORDS.excess, ['60.00', '20.00']),
  changesInFundBalances: [
    line(FUND_WORDS.start, ['10.00', '200.00']),
    line(FUND_WORDS.transfers, ['-5.00', '5.00']),
    line(FUND_WORDS.other, ['0.00', '0.00']),
    line(FUND_WORDS.end, ['65.00', '225.00']),
  ],
} as Any;
const BS = (balanced: boolean): FundBalanceSheetAnswer =>
  ({
    title: 'Balance sheet by fund',
    reportingPack: 'us-hoa',
    date: '2026-12-31',
    groupBy: 'fund',
    currency: 'USD',
    source: 'synthetic',
    columns: ['Operating fund', 'Reserve fund', FUND_WORDS.total],
    assets: [
      line('1100 - Bank', ['70.00', '220.00'], '1100 - Bank'),
      line('Due from reserve fund', ['5.00', '0.00'], '1910 - Interfund'),
    ],
    totalAssets: line('Total assets', ['75.00', '220.00']),
    liabilities: [
      line('Due to operating fund', ['0.00', '5.00'], '1910 - Interfund'),
    ],
    totalLiabilities: line('Total liabilities', ['10.00', '5.00']),
    fundBalances: line(FUND_WORDS.end, [
      balanced ? '65.00' : '60.00',
      '215.00',
    ]),
    balanced,
  } as Any);
const UNITS = (
  kind: PropertyUnitsAnswer['associationKind'],
  shares: [string | null, string | null] = ['60.0000', '40.0000'],
  total = '100.0000'
): PropertyUnitsAnswer => ({
  date: '2026-12-11',
  associationKind: kind,
  associationKindLabel: null,
  units: [
    {
      name: 'Unit 101',
      share: shares[0],
      area: '850',
      residential: true,
      disabled: false,
      unitOwners: [
        { party: 'Sample Owner A', fromDate: '2026-01-01' },
        { party: 'Sample Owner B', fromDate: '2026-07-01' },
      ],
      unitOwner: 'Sample Owner B',
      withdrawnUnitOwners: [],
    },
    {
      name: 'Unit 102',
      share: shares[1],
      area: null,
      residential: false,
      disabled: true,
      unitOwners: [],
      withdrawnUnitOwners: [],
      unitOwner: null,
    },
  ],
  sharesTotal: total,
});
const LEDGER = (ties: boolean): UnitLedgerAnswer =>
  ({
    unit: 'Unit 101',
    lines: [
      {
        invoice: 'SINV-1001',
        date: '2026-03-01',
        unitOwner: 'Sample Owner A',
        unitOwnerFrom: null,
        unitOwnerUntil: '2026-06-30',
        returnAgainst: null,
        billed: '300.00',
        paid: '300.00',
        outstanding: '0.00',
      },
      {
        invoice: 'SINV-1002',
        date: '2026-08-01',
        unitOwner: 'Sample Owner B',
        unitOwnerFrom: '2026-07-01',
        unitOwnerUntil: null,
        returnAgainst: 'SINV-0999',
        billed: '-20.00',
        paid: '0.00',
        outstanding: '-20.00',
      },
    ],
    outstanding: '-20.00',
    tie: [
      {
        words: 'server words (never shown)',
        account: '1200 - Assessments Receivable',
        unitsOutstanding: '500.00',
        noUnitOutstanding: '30.00',
        unappliedReceipts: '10.00',
        withoutInvoice: '0.00',
        balance: ties ? '520.00' : '525.00',
        ties,
      },
    ],
  } as Any);

test('issue 356: what the amounts below zero on a credit note mean', (t) => {
  const facts = (paid: string, outstanding: string, returnAgainst = 'S-1') =>
    creditNoteFacts({
      returnAgainst: returnAgainst || null,
      paid,
      outstanding,
    }).map((f) => [f.key.split('.')[1], f.amount]);
  t.deepEqual(facts('0.00', '-300.00'), [['notMatched', '300.00']], 'open');
  t.deepEqual(facts('-300.00', '0.00'), [['paidBack', '300.00']], 'paid back');
  t.deepEqual(
    facts('-100.00', '-200.00'),
    [
      ['paidBack', '100.00'],
      ['notMatched', '200.00'],
    ],
    'in part: both'
  );
  t.deepEqual(facts('0.00', '0.00'), [], 'set off against its invoice: none');
  t.deepEqual(facts('-5.00', '-5.00', ''), [], 'an invoice: none');
  t.deepEqual(
    ['-0.01', '-1,000.00', '0.00', '-0.00', '20.00'].map(isCredit),
    [true, true, false, false, false],
    'below zero only'
  );
  t.end();
});

/* ---------------- 1. Statements by fund ---------------- */

test('ui r186 1: statements by fund: rows by their place, FUND_WORDS pinned, Due from/to by fund, a fund that doesn’t balance named', (t) => {
  ses();
  t.deepEqual(
    Object.keys(FUND_ROW_KEYS).sort(),
    [
      FUND_WORDS.excess,
      FUND_WORDS.start,
      FUND_WORDS.transfers,
      FUND_WORDS.other,
      FUND_WORDS.end,
    ].sort(),
    'the page’s row words match the core’s FUND_WORDS'
  );
  t.equal(
    FUND_TOTAL_COLUMN,
    FUND_WORDS.total,
    'the core’s total column, as the page drops it'
  );
  t.deepEqual(
    fundsOf(PL),
    ['Operating fund', 'Reserve fund'],
    'the funds: the columns but the core’s total'
  );
  t.deepEqual(
    fundsOf({ columns: ['Operating fund'] }),
    ['Operating fund'],
    'no total at the end: every column is a fund'
  );
  for (const lang of LANGS) {
    const tt = T(lang);
    const rows = fundActivityRows(PL, tt, lang);
    t.deepEqual(
      rows.map((r) => [r.kind, r.label]),
      [
        ['heading', tt('fundStmt.revenues')],
        ['account', '4000 - Assessments'],
        ['total', tt('fundStmt.totalRevenues')],
        ['heading', tt('fundStmt.expenses')],
        ['account', '6100 - Landscaping'],
        ['total', tt('fundStmt.totalExpenses')],
        ['result', tt('fundStmt.excess')],
        ['heading', tt('fundStmt.changes')],
        ['account', tt('fundStmt.start')],
        ['account', tt('fundStmt.transfers')],
        ['account', tt('fundStmt.otherChanges')],
        ['result', tt('fundStmt.end')],
      ],
      `${lang}: the activity statement’s rows`
    );
    t.deepEqual(
      rows[1].values,
      ['100.00', '20.00', '120.00'],
      `${lang}: one figure per fund, then the total`
    );
    const pos = fundPositionRows(BS(true), tt, lang);
    const fund = (f: string) => (lang === 'en' ? f.toLowerCase() : f);
    t.deepEqual(
      pos.map((r) => r.label),
      [
        tt('fundStmt.assets'),
        '1100 - Bank',
        tt('fundStmt.dueFrom', { fund: fund('Reserve fund') }),
        tt('fundStmt.totalAssets'),
        tt('fundStmt.liabilities'),
        tt('fundStmt.dueTo', { fund: fund('Operating fund') }),
        tt('fundStmt.totalLiabilities'),
        tt('fundStmt.fundBalances'),
      ],
      `${lang}: the balance sheet’s rows; Due from/to name the fund; the last row “Fund balances”`
    );
    t.notEqual(
      tt('fundStmt.fundBalances'),
      tt('fundStmt.end'),
      `${lang}: “Fund balances”, not the changes’ “at end”`
    );
    t.equal(
      notBalancedWords(BS(true), tt, money, lang),
      '',
      `${lang}: balanced: nothing`
    );
    t.equal(
      notBalancedWords(BS(false), tt, money, lang),
      tt('fundStmt.notBalancedFund', {
        fund: lang === 'en' ? 'operating fund' : 'Operating fund',
        net: '$65.00',
        balance: '$60.00',
      }),
      `${lang}: the fund that doesn’t balance, named with both figures`
    );
    const blind = {
      ...BS(false),
      totalAssets: { ...BS(false).totalAssets, amounts: [] },
    };
    t.equal(
      notBalancedWords(blind as Any, tt, money, lang),
      tt('fundStmt.notBalanced'),
      `${lang}: no figures: “at least one fund”`
    );
  }
  t.end();
});

/* ---------------- 2. The statement pages ---------------- */

const mocksWith = (
  view: (name: string, params: Any) => Any,
  extra: Any = {}
) => ({
  'lib/focusHeading': { ...focusHeading, focusAfter: async () => {} },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      view: async (_tk: string, name: string, params: Any) =>
        view(name, params ?? {}),
      ...extra,
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});

test('ui r186 2: the P&L and balance sheet offer “By fund” on an association only, read groupBy=fund and show the fund table', async (t) => {
  for (const [file, key, answer, route] of [
    [
      'ProfitAndLoss.vue',
      'profitAndLoss',
      PL,
      '/reports/profit-and-loss?groupBy=fund',
    ],
    [
      'BalanceSheet.vue',
      'balanceSheet',
      BS(false),
      '/reports/balance-sheet?groupBy=fund',
    ],
  ] as const) {
    for (const pack of ['us-hoa', null]) {
      asOwner('en', pack);
      const asked: Any[] = [];
      const page = await mountPage(path.join(pages, file), {
        route,
        mocks: mocksWith((name, params) => {
          asked.push(params);
          // Not by fund: no statement (this spec reads only the fund one).
          return pack && params.groupBy === 'fund' ? { [key]: answer } : {};
        }),
      });
      try {
        await settle(8);
        const options = page
          .byTest('bar-columns')
          .flatMap((n: Any) => allNodes(n))
          .filter((n: Any) => n.tag === 'option')
          .map((n: Any) => n.props.value);
        t.equal(
          options.includes('fund'),
          !!pack,
          `${file}, ${pack ?? 'another company'}: “By fund” ${
            pack ? 'offered' : 'not offered'
          }`
        );
        t.equal(
          asked.some((p) => p.groupBy === 'fund'),
          !!pack,
          `${file}, ${pack ?? 'another company'}: groupBy=fund ${
            pack ? 'read' : 'not sent'
          }`
        );
        if (pack) {
          t.deepEqual(
            page.byTest('fund-column').map((n: Any) => flat(n)),
            ['Operating fund', 'Reserve fund', 'Total'],
            `${file}: one column per fund, then Total, once`
          );
          const widths = page
            .byTest('fund-row')
            .filter((r: Any) => r.props['data-kind'] !== 'heading')
            .map(
              (r: Any) =>
                allNodes(r).filter(
                  (n: Any) => n.props['data-test'] === 'fund-figure'
                ).length
            );
          t.ok(
            widths.length > 0 &&
              widths.every(
                (w: number) => w === page.byTest('fund-column').length
              ),
            `${file}: every row as wide as the heads (${widths.join(',')})`
          );
          if (file === 'BalanceSheet.vue')
            t.ok(
              page.text('fund-not-balanced').includes('In the operating fund'),
              'the balance sheet names the fund that doesn’t balance'
            );
        } else
          t.equal(
            page.byTest('fund-table').length,
            0,
            `${file}: no fund table`
          );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r186 2b: by fund in vi and pl: the total headed in the reader’s words, once (verifier-2 r160 S2-1)', async (t) => {
  for (const lang of ['vi', 'pl'] as Lang[]) {
    for (const [file, key, answer] of [
      ['ProfitAndLoss.vue', 'profitAndLoss', PL],
      ['BalanceSheet.vue', 'balanceSheet', BS(true)],
    ] as const) {
      asOwner(lang, 'us-hoa');
      const page = await mountPage(path.join(pages, file), {
        route: `/${file === 'ProfitAndLoss.vue' ? 'pl' : 'bs'}?groupBy=fund`,
        mocks: mocksWith(() => ({ [key]: answer })),
      });
      try {
        await settle(8);
        t.deepEqual(
          page.byTest('fund-column').map((n: Any) => flat(n)),
          ['Operating fund', 'Reserve fund', T(lang)('fundStmt.total')],
          `${lang}, ${file}: the funds as stored, then Total in ${lang}, once`
        );
        t.equal(
          page
            .byTest('fund-figure')
            .filter((n: Any) => n.props['data-label'] === 'Total').length,
          0,
          `${lang}, ${file}: no figure labelled with the core’s English`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

/* ---------------- 3. Units ---------------- */

test('ui r186 3a: Units: by the kind of association; shares’ total only when used and off; Not in use', async (t) => {
  t.equal(
    sharesTotalOff(UNITS('condominium')),
    null,
    'shares add to 100: nothing'
  );
  t.equal(
    sharesTotalOff(UNITS('condominium', ['60.0000', '30.5000'], '90.5000')),
    '90.5000',
    'shares off 100: the total'
  );
  t.equal(
    sharesTotalOff(UNITS('condominium', [null, null], '0')),
    null,
    'no shares used: nothing'
  );
  t.deepEqual(
    ['', '0', '100', '12.3456', '99.99'].map(shareOk),
    [true, true, true, true, true],
    'shares from 0 to 100 with up to 4 places'
  );
  t.deepEqual(
    ['100.0001', '12.34567', '-1', 'abc', '1e2'].map(shareOk),
    [false, false, false, false, false],
    'beyond 100, a fifth place, negative, not a number: refused, never rounded'
  );
  for (const lang of LANGS) {
    const tt = T(lang);
    for (const kind of ['condominium', 'residential', null] as const) {
      asOwner(lang, 'us-hoa');
      const page = await mountPage(path.join(pages, 'Units.vue'), {
        route: '/units',
        mocks: mocksWith(() => ({
          propertyUnits: UNITS(kind, ['60.0000', '30.0000'], '90.0000'),
        })),
      });
      try {
        await settle(8);
        const heads = page
          .byTest('units-table')
          .flatMap((n: Any) => allNodes(n))
          .filter((n: Any) => n.tag === 'th' && n.props.scope === 'col')
          .map((n: Any) => flat(n));
        t.deepEqual(
          heads,
          [
            tt('propUnits.col.unit'),
            tt('propUnits.col.share'),
            ...(kind === 'residential' ? [] : [tt('propUnits.col.area')]),
            tt(`propUnits.col.home.${kind ?? 'none'}`),
            tt('propUnits.col.unitOwner', { date: '2026-12-11' }),
          ],
          `${lang}, ${kind ?? 'no kind'}: the columns`
        );
        t.equal(
          page.byTest('units-no-kind').length,
          kind ? 0 : 1,
          `${lang}, ${kind ?? 'no kind'}: “choose the kind” only with none`
        );
        t.equal(
          page.text('units-shares-total'),
          tt('propUnits.sharesTotal', { total: '90.0000' }),
          `${lang}: the shares’ total, not 100`
        );
        t.equal(
          page.text('unit-disabled'),
          tt('propUnits.disabled'),
          `${lang}: a unit not in use is tagged`
        );
        t.equal(
          page.byTest('unit-open')[0].props.href,
          '/units/Unit%20101',
          `${lang}: a unit opens its ledger`
        );
        // ui r189 (core r140): the withdraw shipped; its line went.
        t.equal(
          page.byTest('unit-owner-no-withdraw').length,
          0,
          `${lang}: no "can't be withdrawn yet" line`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r186 3b: Units: the add form: share checked at the field, reason required, refusals at their field, typed kept', async (t) => {
  const lang: Lang = 'en';
  const tt = T(lang);
  asOwner(lang, 'us-hoa');
  const sent: Any[] = [];
  let refuse: ApiError | null = null;
  const page = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units',
    mocks: mocksWith(() => ({ propertyUnits: UNITS('condominium') }), {
      propertyUnit: async (_tk: string, body: Any) => {
        sent.push(body);
        if (refuse) throw refuse;
        return { success: true };
      },
    }),
  });
  try {
    await settle(8);
    fill(page.one('unit-add-name'), 'Unit 103');
    fill(page.one('unit-add-share'), '12.34567');
    await submit(page, 'unit-add-submit');
    t.equal(sent.length, 0, 'a fifth decimal place: nothing sent');
    t.equal(
      errorAt(page, 'share'),
      tt('propUnits.refused.share'),
      'said at the share'
    );
    t.equal(
      errorAt(page, 'reason'),
      tt('decide.needReason'),
      'and the reason is required'
    );
    fill(page.one('unit-add-share'), '12.3456');
    fill(page.one('unit-add-party'), 'Sample Newcomer');
    fill(page.one('unit-add-from'), '2026-12-01');
    fill(page.one('unit-add-reason'), 'Synthetic: the deed for Unit 103');
    refuse = new ApiError(400, 'VALIDATION_ERROR', 'party missing', {
      field: 'unitOwner.party',
    });
    await submit(page, 'unit-add-submit');
    t.equal(sent.length, 1, 'sent once');
    t.deepEqual(
      sent[0],
      {
        action: 'create',
        name: 'Unit 103',
        share: '12.3456',
        residential: true,
        unitOwner: { party: 'Sample Newcomer', fromDate: '2026-12-01' },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'Synthetic: the deed for Unit 103',
      },
      'what was sent'
    );
    t.equal(
      errorAt(page, 'party'),
      tt('propUnits.refused.noPartyAdd', { party: 'Sample Newcomer' }),
      'a party not in the books: at the owner, with the way to add the unit now'
    );
    t.equal(
      page.one('unit-add-name')!.props.value,
      'Unit 103',
      'what was typed stays'
    );
    refuse = new ApiError(409, 'CONFLICT', 'exists', { field: 'name' });
    await submit(page, 'unit-add-submit');
    t.equal(
      errorAt(page, 'name'),
      tt('propUnits.add.exists', { unit: 'Unit 103' }),
      'a name taken: at the unit'
    );
    refuse = null;
    await submit(page, 'unit-add-submit');
    t.equal(
      page.text('unit-add-done'),
      tt('propUnits.add.done', { unit: 'Unit 103' }),
      'added: said'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r186 3c: Units: a change of owner: OWNERS_OUT_OF_ORDER at From, naming the owner already there; viewers see no forms', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    asOwner(lang, 'us-hoa');
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Units.vue'), {
      route: '/units',
      mocks: mocksWith(() => ({ propertyUnits: UNITS('condominium') }), {
        propertyUnit: async (_tk: string, body: Any) => {
          sent.push(body);
          throw new ApiError(400, 'VALIDATION_ERROR', 'two owners', {
            reason: 'OWNERS_OUT_OF_ORDER',
            field: 'owners',
          });
        },
      }),
    });
    try {
      await settle(8);
      const select = page.one('unit-owner-unit')!;
      const opts = allNodes(select)
        .filter((n: Any) => n.tag === 'option' && n.props.value)
        .map((n: Any) => n.props.value);
      t.deepEqual(
        opts,
        ['Unit 101'],
        `${lang}: units not in use aren’t offered`
      );
      choose(select, 'Unit 101');
      fill(page.one('unit-owner-party'), 'Sample Owner C');
      fill(page.one('unit-owner-from'), '2026-07-01');
      fill(page.one('unit-owner-reason'), 'Synthetic: the sale');
      await submit(page, 'unit-owner-submit');
      t.equal(sent.length, 1, `${lang}: sent`);
      t.equal(sent[0].action, 'owner', `${lang}: as a change of owner`);
      t.equal(
        errorAt(page, 'unit-owner-from'),
        tt('propUnits.refused.ownersOutOfOrder', {
          unit: 'Unit 101',
          date: '2026-07-01',
          owner: 'Sample Owner B',
        }),
        `${lang}: at From, naming the owner from that date`
      );
      t.equal(
        page.one('unit-owner-party')!.props.value,
        'Sample Owner C',
        `${lang}: typed kept`
      );
    } finally {
      page.unmount();
    }
  }
  const s = ses();
  asOwner('en', 'us-hoa');
  s.signIn(TOKEN, 'Sample Viewer', 'approver', null, 'viewer');
  const page = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units',
    mocks: mocksWith(() => ({ propertyUnits: UNITS('condominium') })),
  });
  try {
    await settle(8);
    t.equal(page.byTest('unit-row').length, 2, 'a viewer reads the units');
    t.equal(
      page.byTest('unit-add').length + page.byTest('unit-owner-form').length,
      0,
      'but no forms'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r186 3d: unit refusals: each reason to its field; another error as it comes', (t) => {
  const tt = T('en');
  const units = UNITS('condominium').units;
  const r = (e: unknown, form: 'add' | 'owner', asked: Any) =>
    unitRefusal(e, form, asked, tt, units);
  t.deepEqual(
    r(
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
        reason: 'NOT_AN_ASSOCIATION',
      }),
      'add',
      { unit: 'U' }
    ),
    { field: null, words: tt('propUnits.refused.notAssociation') },
    'not an association: above the form'
  );
  t.deepEqual(
    r(
      new ApiError(400, 'VALIDATION_ERROR', 'x', {
        reason: 'SHARE_OUT_OF_RANGE',
        field: 'share',
      }),
      'add',
      { unit: 'U' }
    ),
    { field: 'share', words: tt('propUnits.refused.share') },
    'share out of range: at the share'
  );
  t.deepEqual(
    r(new ApiError(400, 'VALIDATION_ERROR', 'x', { field: 'party' }), 'owner', {
      unit: 'Unit 101',
      party: 'P',
    }),
    { field: 'party', words: tt('propUnits.refused.noParty', { party: 'P' }) },
    'owner form, no party: U34 as is'
  );
  t.deepEqual(
    r(new ApiError(404, 'NOT_FOUND', 'x', { field: 'unit' }), 'owner', {
      unit: 'Unit 9',
    }),
    {
      field: 'unit',
      words: tt('propUnits.refused.noUnit', { unit: 'Unit 9' }),
    },
    'no such unit: at the unit'
  );
  t.equal(
    r(
      new ApiError(400, 'VALIDATION_ERROR', 'x', {
        reason: 'OWNERS_OUT_OF_ORDER',
      }),
      'owner',
      { unit: 'Unit 101', date: '2026-02-01' }
    ),
    null,
    'out of order with no owner on that date: as it comes'
  );
  t.equal(
    r(new Error('boom'), 'add', { unit: 'U' }),
    null,
    'another error: as it comes'
  );
  t.end();
});

test('g3 S10d: the Association card says "not an association" in the reader’s words, not the server’s code; another error as the app shows it', (t) => {
  const notOne = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'NOT_AN_ASSOCIATION',
    field: 'associationKind',
  });
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((l) =>
      associationKindRefusal(notOne, T(l))
    ),
    (['en', 'vi', 'pl'] as const).map((l) =>
      translate(l, 'settings.association.refusedNotAssociation')
    ),
    'in each language, its own words'
  );
  t.ok(
    !/BUSINESS_RULE_VIOLATION|NOT_AN_ASSOCIATION/.test(
      associationKindRefusal(notOne, T('en')) ?? ''
    ),
    'no code in what the owner reads'
  );
  t.deepEqual(
    [
      associationKindRefusal(
        new ApiError(403, 'FORBIDDEN', 'Only the owner.'),
        T('en')
      ),
      associationKindRefusal(new Error('boom'), T('en')),
    ],
    [null, null],
    'another refusal or error: null, so the card shows it as the app does'
  );
  t.end();
});

/* ---------------- 4. A unit's ledger ---------------- */

test('ui r186 4: a unit’s ledger: owner words, credit note, the tie under “All units” from the figures', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    for (const ties of [true, false]) {
      asOwner(lang, 'us-hoa');
      const asked: Any[] = [];
      const page = await mountPage(path.join(pages, 'UnitLedger.vue'), {
        route: '/units/Unit%20101',
        mocks: mocksWith((name, params) => {
          asked.push([name, params]);
          return { unitLedger: LEDGER(ties) };
        }),
      });
      try {
        await settle(8);
        t.deepEqual(
          asked[0],
          ['unit-ledger', { unit: 'Unit 101' }],
          `${lang}: reads the unit’s ledger`
        );
        t.deepEqual(
          page.byTest('unit-ledger-owner').map((n: Any) => flat(n)),
          [
            tt('propUnits.ownerUntil', {
              name: 'Sample Owner A',
              date: '2026-06-30',
            }),
            tt('propUnits.ownerFrom', {
              name: 'Sample Owner B',
              date: '2026-07-01',
            }),
          ],
          `${lang}: each line’s owner with their dates`
        );
        t.equal(
          page.text('unit-ledger-credit-note'),
          tt('unitLedger.creditNote', { invoice: 'SINV-0999' }),
          `${lang}: a credit note names its invoice`
        );
        t.deepEqual(
          page.byTest('unit-ledger-credit-fact').map((n: Any) => flat(n)),
          [tt('unitLedger.notMatched', { amount: amt('20.00') })],
          `${lang}: only the credit note says what its sign means`
        );
        t.equal(
          page.text('unit-ledger-outstanding'),
          tt('unitLedger.creditBalance', {
            unit: 'Unit 101',
            amount: amt('20.00'),
          }),
          `${lang}: a total below zero is a credit balance`
        );
        const x = LEDGER(ties).tie[0];
        t.equal(
          page.text('unit-ledger-tie'),
          tieWords(x, tt, (v) => amt(v)),
          `${lang}: the tie ${
            ties ? 'tied' : 'not tied'
          }, worded from its figures`
        );
        const shown = page.text('unit-ledger-tie');
        t.notOk(
          shown.includes('server words'),
          `${lang}: never the server’s sentence`
        );
        t.ok(
          page.before('unit-ledger-outstanding', 'unit-ledger-ties'),
          `${lang}: the tie after the unit’s outstanding`
        );
        t.ok(
          flat(page.one('unit-ledger-ties')).startsWith(
            tt('unitLedger.allUnits')
          ),
          `${lang}: headed “All units”`
        );
      } finally {
        page.unmount();
      }
    }
  }
  const tt = T('en');
  t.equal(
    tieWords(LEDGER(true).tie[0], tt, money),
    tt('unitLedger.tie', {
      units: '$500.00',
      noUnit: '$30.00',
      without: '',
      unapplied: '$10.00',
      balance: '$520.00',
      account: '1200 - Assessments Receivable',
    }),
    'tied: the sum equals the balance'
  );
  t.equal(
    tieWords(LEDGER(false).tie[0], tt, money),
    tt('unitLedger.tieOff', {
      units: '$500.00',
      noUnit: '$30.00',
      without: '',
      unapplied: '$10.00',
      balance: '$525.00',
      account: '1200 - Assessments Receivable',
      sum: '$520.00',
      diff: '$5.00',
    }),
    'not tied: the sum, the balance and a difference of 5.00'
  );
  const older: Any = { ...LEDGER(true).tie[0] };
  delete older.withoutInvoice;
  t.equal(
    tieWords(older, tt, money),
    tieWords(LEDGER(true).tie[0], tt, money),
    'an answer without the figure (issue 334) reads as none'
  );
  // Issue 334: owed, but in no unit's ledger: in the sum, and said after it.
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const w = T(lang);
    const amount = '$25.00';
    const without = w('unitLedger.tie.without', { amount });
    const note = w('unitLedger.tie.withoutNote', { amount });
    t.ok(without.includes(amount) && note.includes(amount), lang);
    const x = { ...LEDGER(true).tie[0], withoutInvoice: '25.00' };
    const agrees = tieWords({ ...x, balance: '545.00' }, w, money);
    t.ok(
      agrees.includes(`$30.00${without} − `) && agrees.endsWith(` ${note}`),
      `${lang}: ${agrees}`
    );
    t.equal(
      tieWords({ ...x, balance: '550.00', ties: false }, w, money),
      `${w('unitLedger.tieOff', {
        units: '$500.00',
        noUnit: '$30.00',
        without,
        unapplied: '$10.00',
        balance: '$550.00',
        account: '1200 - Assessments Receivable',
        sum: '$545.00',
        diff: '$5.00',
      })} ${note}`,
      `${lang}: with a difference too`
    );
  }
  t.end();
});

/* ---------------- 5. Settings' Association card ---------------- */

test('ui r186 5: the kind of association, a change row (task set3 P3): K7 names both meanings; sent with the row’s reason; the same kind said, not sent', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    asOwner(lang, 'us-hoa');
    const sent: Any[] = [];
    let reloads = 0;
    const page = await mountPage(path.join(components, 'AssociationRows.vue'), {
      route: '/settings',
      props: {
        association: {
          associationKind: 'condominium',
          associationKindLabel: 'Condominium management association',
          lateFeeRule: null,
          lateFeeItems: [],
        },
        owner: true,
        reload: () => {
          reloads++;
        },
      },
      mocks: mocksWith(() => ({}), {
        setApprovalSettings: async (_tk: string, body: Any) => {
          sent.push(body);
          return { success: true };
        },
      }),
    });
    const kinds = () => page.byTest('association-kind-choice');
    try {
      await settle(4);
      await openRow(page, 'association');
      t.deepEqual(
        [
          kinds().map((n: Any) => [n.props.type, n.props.checked]),
          page.byTest('association-tick-change').length,
        ],
        [
          [
            ['radio', true],
            ['radio', false],
          ],
          0,
        ],
        `${lang}: open: the two kinds as radios, the one in force chosen; no K7 yet`
      );
      fillRowReason(page, 'association', 'Synthetic: the board’s minutes');
      await saveRow(page, 'association');
      t.deepEqual(
        [
          sent.length,
          flat(page.where('id', 'association-error')[0]).includes(
            tt('settings.association.same')
          ),
        ],
        [0, true],
        `${lang}: the same kind: said in the row, nothing sent`
      );
      pick(kinds()[1]);
      await settle(4);
      // task set3 P3b v3 (the verifier's P3b v2 S4): another kind: the
      // error about the same kind goes.
      t.equal(
        flat(page.where('id', 'association-error')[0]),
        '',
        `${lang}: another kind: the error about the same kind goes`
      );
      t.equal(
        page.text('association-tick-change'),
        tt('settings.association.confirmKind', {
          old: tt('propUnits.col.home.condominium'),
          new: tt('propUnits.col.home.residential'),
        }),
        `${lang}: K7 names the old and new meaning`
      );
      await saveRow(page, 'association');
      await settle(8);
      t.deepEqual(
        sent,
        [
          {
            associationKind: 'residential',
            approverId: 'Sample Owner',
            approverKind: 'human',
            reason: 'Synthetic: the board’s minutes',
          },
        ],
        `${lang}: the kind sent with the owner and the row’s reason`
      );
      t.deepEqual(
        [
          flat(page.where('id', 'association-saved')[0]),
          rowOpen(page, 'association'),
          reloads,
        ],
        [
          tt('settings.association.done', {
            label: tt('settings.association.kind.residential'),
          }),
          false,
          1,
        ],
        `${lang}: closed, said, the page reread`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r186 6: Units is in the nav for an association only; a viewer may open Units and a unit’s ledger', async (t) => {
  const navFor = async (pack: string | null) => {
    asOwner('en', pack);
    // On a page of the Lists group, where Units is (the group open).
    const n = await mountPage(path.join(components, 'SectionPage.vue'), {
      // G3 S6: Lists' links are on its own page.
      route: '/lists',
      props: { section: 'nav.lists' },
      mocks: mocksWith(() => ({})),
    });
    try {
      await settle(4);
      return allNodes(n.root).some(
        (x: Any) => x.tag === 'a' && x.props.href === '/units'
      );
    } finally {
      n.unmount();
    }
  };
  t.deepEqual(
    [await navFor('us-hoa'), await navFor('us-nonprofit'), await navFor(null)],
    [true, false, false],
    'shown for an association, not for a nonprofit or another company'
  );
  t.deepEqual(
    [viewerMayOpen('units'), viewerMayOpen('unit-ledger')],
    [true, true],
    'a viewer reads them, as the other lists'
  );
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
