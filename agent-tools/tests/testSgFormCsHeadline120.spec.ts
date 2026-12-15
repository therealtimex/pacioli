/**
 * Issue 120: get_sg_form_cs_headline, the headline figures of
 * Singapore's Form C-S (agent-tools/tools/sgFormCsHeadline.ts), on a
 * synthetic Singapore company whose financial year runs 1 April to 31
 * March (stated first year 2024-04-01..2025-03-31, so FY2025 is YA 2026 and
 * FY2026 is YA 2027).
 *
 * FY2025 (to 31 March 2025):
 * - revenue: Sales Income 120,000 (bank), 30,000 (Debtors), 20,000.50 and
 *   100 on 31 March; Management Income 10,000: 180,100.50 (to enter
 *   180,101). A sale of 999 on 1 April 2025 is FY2026's; one of 1,000,000
 *   submitted then cancelled counts nowhere.
 * - other income left out: interest 1,234.56 and a grant 5,000.
 * - Cost of Goods Sold 60,000; Directors Fees 24,000; Salary-Executive
 *   36,000, CPF 6,120, Bonus-Performance 3,000 (SDF 150, FWL 1,200 and
 *   Staff Welfare 500 left out); Medical 800; Travel 2,000 and Staff
 *   Transport 300; Entertainment 1,500 (Staff Meals 400 left out); rent
 *   12,000; Tax Expenses 1 3,000.
 * - year end: Stock in Hand 7,500, Debtors 30,000, VISA Receivable 250.
 * Expected: item 1 38,365.06 (profit 35,365.06 + tax 3,000), 24
 * 180,100.50, 25 120,100.50, 26 24,000, 27 45,120, 28 800, 29 2,300, 30
 * 1,500, 31 7,500, 32 30,000.
 *
 * FY2026 walks revenue over the limits on the exact amount: 200,000.00,
 * 200,000.01, 200,000.40 (to enter 200,000, still above), 5,000,000.00,
 * 5,000,000.01, then a loss. Later it reaches 10,000,000.00, which books
 * kept in yen don't compare with the limits (issue 120).
 *
 * All names, numbers and figures are made up.
 */
import { existsSync, readFileSync } from 'fs';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import path from 'path';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import { SG_CIT_DEFAULTS, SG_FORM_CS_LABELS } from '../sgCit';
import {
  getSgFormCsHeadlineTool,
  sgFormCsHeadlineOf,
} from '../tools/sgFormCsHeadline';
import { GST_F5_PREVIEW_NOTE } from '../tools/sgGstF5';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SG_CHART = 'Singapore - Chart of Accounts';
const fyo: Fyo = getTestFyo();
const ctx = { fyo, store: undefined } as Any;
const who = { agentId: 'sg-form-cs-120', reason: 'Form C-S test (synthetic)' };
let seq = 0;
const k = (s: string) => `sg-form-cs-120-${s}-${++seq}`;

const CUSTOMER = 'Sample Customer Pte. Ltd.';
const BANK = 'Sample Bank';
const FY2025 = '2025-03-31';
const FY2026 = '2026-03-31';

/**
 * The repo's internal-name check (testSgInvoiceNowPrepare120's), widened
 * to the shapes work notes use: a letter or two and a number (owner
 * questions, decisions, quotes, IRAS sources), issue numbers, sweeps and
 * slices. The accountant's CIT-n labels don't match it.
 */
const INTERNAL_NAME =
  /\bslice \d|question [A-Z]\d|\bQ-IN-|\blead[’']s [A-Z]{1,2}\d|accountant answers [A-Z]\d|\bOQ\d|\b[DLPQS]\d{1,2}\b|\bC\d{1,2}\b|#\d|\bsweep\b|\bslice\b|\bplan-\d/;
/** A key that would carry a tax figure. */
const TAX_KEY = /tax|rate|chargeable|exempt|rebate|payable/i;
/** A label that would name one. */
const TAX_LABEL = /rate|chargeable|exempt|rebate|payable|tax ?due/i;

const answers: Any[] = [];
const refusals: AgentToolError[] = [];

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

async function cs(fiscalYearEnd: string | undefined, today: string) {
  const r = await sgFormCsHeadlineOf(
    ctx,
    fiscalYearEnd ? { fiscalYearEnd } : {},
    { today }
  );
  answers.push(r);
  return r as Any;
}

async function refused(
  fiscalYearEnd: string | undefined,
  today: string
): Promise<AgentToolError> {
  try {
    await sgFormCsHeadlineOf(ctx, fiscalYearEnd ? { fiscalYearEnd } : {}, {
      today,
    });
  } catch (err) {
    if (err instanceof AgentToolError) {
      refusals.push(err);
      return err;
    }
    throw err;
  }
  throw new Error('get_sg_form_cs_headline unexpectedly answered');
}

/** A journal entry: [account, debit, credit, party?]; posted unless draft. */
async function journal(
  date: string,
  rows: [string, number, number, string?][],
  how: 'post' | 'draft' | 'cancel' = 'post'
): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: rows.map(([account, debit, credit, party]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    })),
  } as DocValueMap);
  await doc.sync();
  if (how === 'draft') return doc;
  await doc.submit();
  if (how === 'cancel') await doc.cancel();
  return doc;
}

const item = (r: Any, n: number) => r.items.find((i: Any) => i.item === n);
const exacts = (r: Any) =>
  Object.fromEntries(r.items.map((i: Any) => [i.item, i.exact]));
const toEnters = (r: Any) =>
  Object.fromEntries(r.items.map((i: Any) => [i.item, i.toEnter]));
const amounts = (rows: Any[] | undefined) =>
  Object.fromEntries(
    (rows ?? [])
      .filter((a) => a.amount !== '0.00')
      .map((a: Any) => [a.account, a.amount])
  );
const codes = (r: Any) => r.warnings.map((w: Any) => w.code);
const questionIds = (r: Any) => r.ownerQuestions.map((q: Any) => q.id);
const FIVE = [
  'incorporated-in-singapore',
  'only-normally-taxed-income',
  'no-excluded-claims',
  'investment-holding',
  'dormant',
];

/** Every [path, key, value] in an answer. */
function walk(
  x: unknown,
  at = '',
  out: [string, string, unknown][] = []
): [string, string, unknown][] {
  if (Array.isArray(x)) x.forEach((v, i) => walk(v, `${at}[${i}]`, out));
  else if (x && typeof x === 'object') {
    for (const [key, v] of Object.entries(x)) {
      out.push([`${at}.${key}`, key, v]);
      walk(v, `${at}.${key}`, out);
    }
  }
  return out;
}
const stringsOf = (x: unknown) =>
  walk(x).filter(([, , v]) => typeof v === 'string') as [
    string,
    string,
    string
  ][];

test('setup: a Singapore company on its own chart, financial year 1 April to 31 March', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Trading Pte. Ltd.',
    bankName: BANK,
    fiscalYearStart: '2024-04-01',
    fiscalYearEnd: FY2025,
  });
  t.equal(options.chartOfAccounts, SG_CHART);
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  t.end();
});

test('refused: a year with no posted entries (drafts and cancelled entries only) never calls the company dormant', async (t) => {
  const empty = await refused(FY2025, '2025-06-15');
  await journal(
    '2024-06-30',
    [
      [BANK, 500, 0],
      ['Sales Income', 0, 500],
    ],
    'draft'
  );
  await journal(
    '2024-07-31',
    [
      [BANK, 700, 0],
      ['Sales Income', 0, 700],
    ],
    'cancel'
  );
  const still = await refused(FY2025, '2025-06-15');
  for (const err of [empty, still]) {
    t.deepEqual(
      [err.code, err.details?.reason, err.details?.preview],
      [
        'BUSINESS_RULE_VIOLATION',
        'SG_FORM_CS_NO_POSTED_ENTRIES',
        GST_F5_PREVIEW_NOTE,
      ]
    );
    t.ok(/dormant/.test(err.message) && /owner/.test(err.message));
    t.ok(
      /whether the company carried on business or had any income that year/.test(
        err.message
      ),
      "it asks about business and income, as IRAS's definition does"
    );
    t.notOk(
      /\b(is|was|seems|looks|appears)( to be)? dormant\b|\bdormant company\b(?! may)/i.test(
        err.message.replace('IRAS has a form for dormant companies', '')
      ),
      'the words never call the company dormant'
    );
    t.equal(
      (err.details?.ownerQuestion as Any)?.id,
      'dormant',
      'they point to the owner question'
    );
    t.notOk('items' in (err.details ?? {}), 'nothing read');
  }
  t.end();
});

test('refused: no year ended yet, not a year end, a year of assessment not read, a company outside Singapore', async (t) => {
  const none = await refused(undefined, '2025-01-15');
  t.deepEqual(
    [none.details?.reason, none.details?.currentYearEnd],
    ['SG_FORM_CS_NO_ENDED_YEAR', FY2025]
  );
  for (const [date, nearest] of [
    ['2024-12-31', FY2025],
    ['2025-04-30', FY2025],
    ['2025-12-31', FY2026],
  ]) {
    const err = await refused(date, '2026-06-15');
    t.deepEqual(
      [err.details?.reason, err.details?.field, err.details?.nearestYearEnd],
      ['SG_FORM_CS_NOT_A_YEAR_END', 'fiscalYearEnd', nearest],
      `${date} isn't a year end; ${nearest} is the nearest`
    );
  }
  for (const [date, ya] of [
    ['2024-03-31', 2025],
    ['2027-03-31', 2028],
  ] as const) {
    const err = await refused(date, '2027-06-15');
    t.deepEqual(
      [err.details?.reason, err.details?.ya],
      ['SG_FORM_CS_YA_NOT_READ', ya]
    );
  }
  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  settings.countryCode = 'us';
  try {
    const err = await refused(FY2025, '2025-06-15');
    t.deepEqual(
      [err.code, err.details?.reason, err.details?.preview],
      [
        'BUSINESS_RULE_VIOLATION',
        'SG_FORM_CS_NOT_SINGAPORE',
        GST_F5_PREVIEW_NOTE,
      ]
    );
  } finally {
    settings.countryCode = country;
  }
  t.end();
});

test('FY2025 posted: sales, other income, costs, staff, tax and balances; a cancelled sale; an April sale', async (t) => {
  await journal('2024-05-10', [
    [BANK, 120000, 0],
    ['Sales Income', 0, 120000],
  ]);
  await journal('2024-06-10', [
    ['Debtors', 30000, 0, CUSTOMER],
    ['Sales Income', 0, 30000],
  ]);
  await journal('2024-07-01', [
    [BANK, 10000, 0],
    ['Management Income', 0, 10000],
  ]);
  await journal('2025-02-15', [
    [BANK, 20000.5, 0],
    ['Sales Income', 0, 20000.5],
  ]);
  await journal(FY2025, [
    [BANK, 100, 0],
    ['Sales Income', 0, 100],
  ]);
  await journal('2025-04-01', [
    [BANK, 999, 0],
    ['Sales Income', 0, 999],
  ]);
  await journal(
    '2024-12-01',
    [
      [BANK, 1000000, 0],
      ['Sales Income', 0, 1000000],
    ],
    'cancel'
  );
  await journal('2024-08-01', [
    [BANK, 1234.56, 0],
    ['Fixed Deposit Interest Earned', 0, 1234.56],
  ]);
  await journal('2024-09-01', [
    [BANK, 5000, 0],
    ['Government Grants', 0, 5000],
  ]);
  await journal('2024-10-01', [
    ['Cost of Goods Sold', 60000, 0],
    [BANK, 0, 60000],
  ]);
  const staff: [string, number][] = [
    ['Directors Fees', 24000],
    ['Salary-Executive', 36000],
    ['CPF', 6120],
    ['Bonus-Performance', 3000],
    ['SDF', 150],
    ['FWL', 1200],
    ['Staff Welfare', 500],
    ['Medical Expenses', 800],
    ['Travel Expenses', 2000],
    ['Staff Transport', 300],
    ['Entertainment Expenses', 1500],
    ['Staff Meals', 400],
    ['Rental-Premises', 12000],
  ];
  await journal('2024-10-31', [
    ...staff.map(([a, v]) => [a, v, 0] as [string, number, number]),
    [BANK, 0, staff.reduce((s, [, v]) => s + v, 0)],
  ]);
  await journal(FY2025, [
    ['Tax Expenses 1', 3000, 0],
    ['Income Tax Payable', 0, 3000],
  ]);
  await journal(FY2025, [
    ['Stock in Hand', 7500, 0],
    [BANK, 0, 7500],
  ]);
  await journal('2025-01-15', [
    ['VISA Receivable', 250, 0],
    [BANK, 0, 250],
  ]);
  t.pass('posted');
  t.end();
});

test('FY2025 (YA 2026): the items, the accounts read and those left out', async (t) => {
  const r = await cs(FY2025, '2025-06-15');
  t.equal(r.preview, GST_F5_PREVIEW_NOTE);
  t.deepEqual(r.financialYear, {
    start: '2024-04-01',
    end: FY2025,
    months: 12,
    days: 0,
    ended: true,
    figuresTo: FY2025,
  });
  t.deepEqual([r.ya.year, r.ya.dueDate], [2026, '2026-11-30']);
  t.equal(r.currency, 'SGD');
  t.deepEqual(
    r.items.map((i: Any) => i.item),
    [1, 24, 25, 26, 27, 28, 29, 30, 31, 32],
    "IRAS's order"
  );
  t.deepEqual(
    r.items.map((i: Any) => i.label),
    r.items.map((i: Any) => SG_FORM_CS_LABELS[i.item]),
    "IRAS's labels"
  );
  t.deepEqual(exacts(r), {
    1: '38365.06',
    24: '180100.50',
    25: '120100.50',
    26: '24000.00',
    27: '45120.00',
    28: '800.00',
    29: '2300.00',
    30: '1500.00',
    31: '7500.00',
    32: '30000.00',
  });
  t.deepEqual(toEnters(r), {
    1: '38365',
    24: '180101',
    25: '120101',
    26: '24000',
    27: '45120',
    28: '800',
    29: '2300',
    30: '1500',
    31: '7500',
    32: '30000',
  });
  t.deepEqual(r.revenue, item(r, 24), 'revenue is item 24');
  t.deepEqual(amounts(r.revenue.accounts), {
    'Management Income': '10000.00',
    'Sales Income': '170100.50',
  });
  t.deepEqual(amounts(r.revenue.leftOut), {
    'Fixed Deposit Interest Earned': '1234.56',
    'Government Grants': '5000.00',
  });
  t.deepEqual(amounts(item(r, 1).accounts), { 'Tax Expenses 1': '3000.00' });
  t.deepEqual(amounts(item(r, 27).accounts), {
    'Salary-Executive': '36000.00',
    CPF: '6120.00',
    'Bonus-Performance': '3000.00',
  });
  t.deepEqual(amounts(item(r, 27).leftOut), {
    SDF: '150.00',
    FWL: '1200.00',
    'Staff Welfare': '500.00',
  });
  t.deepEqual(amounts(item(r, 30).leftOut), { 'Staff Meals': '400.00' });
  t.deepEqual(amounts(item(r, 32).leftOut), { 'VISA Receivable': '250.00' });
  t.deepEqual(codes(r), [
    'INCOME_LEFT_OUT_OF_REVENUE',
    'TAX_EXPENSES_ADDED_BACK',
    'MEDICAL_ABOVE_ONE_PERCENT',
  ]);
  const added = r.warnings.find(
    (w: Any) => w.code === 'TAX_EXPENSES_ADDED_BACK'
  );
  t.deepEqual(
    added.accounts,
    [{ account: 'Tax Expenses 1', amount: '3000.00' }],
    'the Tax Expenses accounts added back, named for the owner to confirm'
  );
  t.ok(/income tax/.test(added.message) && /owner/.test(added.message));
  t.deepEqual(
    [
      r.eligibility.summary,
      r.eligibility.lite.withinRevenue,
      r.eligibility.cs.withinRevenue,
    ],
    ['lite-or-cs-if', true, true]
  );
  t.deepEqual(questionIds(r), FIVE);
  const covered = [
    ...r.items.map((i: Any) => i.item),
    ...r.notFilled.flatMap((n: Any) => n.items),
  ].sort((a: number, b: number) => a - b);
  t.deepEqual(
    covered,
    Array.from({ length: 48 }, (_, i) => i + 1),
    'items 1 to 48, each once: in items or not filled (21 to 23 included)'
  );
  t.equal(
    r.notFilled.find((n: Any) => n.items.includes(21))?.why,
    'IRAS’s user guide lists the unutilised capital allowances, losses and donations carried forward among the lines myTax computes; Pacioli doesn’t work them out.',
    'items 21 to 23: myTax works them out'
  );
  const dormant = r.ownerQuestions.find((q: Any) => q.id === 'dormant');
  t.deepEqual(
    [dormant.source.quotes, dormant.source.also[0].quotes],
    [
      [
        'Therefore, dormant companies can file Form C-S or Form for Dormant Company instead.',
      ],
      [
        'A dormant company is one that does not carry on business and has no income for the whole of the basis period.',
      ],
    ],
    "the dormant question quotes IRAS's forms and its definition"
  );
  const normal = r.ownerQuestions.find(
    (q: Any) => q.id === 'only-normally-taxed-income'
  );
  t.deepEqual(
    [normal.source.page, normal.source.also[0].page],
    [
      'IRAS, FAQs on Filing of Form C-S/ Form C-S (Lite), question 1',
      'IRAS, Explanatory Notes to Form C-S for YA 2026, Part A, qualifying condition 2',
    ],
    'the normal-income question cites the FAQ and the notes, Part A, for its exceptions'
  );
  t.notOk(
    /published/.test(r.source.guide.title),
    "the guide's title carries no date"
  );
  t.end();
});

test("the default year follows the company's financial year and today, never the calendar year", async (t) => {
  const given = await cs(FY2025, '2025-06-15');
  for (const today of ['2025-04-01', '2025-06-15', '2026-02-01', FY2026]) {
    const r = await cs(undefined, today);
    t.deepEqual(
      [r.financialYear.start, r.financialYear.end, r.ya.year],
      ['2024-04-01', FY2025, 2026],
      `today ${today}: the latest year ended is 1 April 2024 to 31 March 2025`
    );
    t.deepEqual(r.items, given.items);
  }
  const later = await cs(undefined, '2026-04-01');
  t.deepEqual(
    [later.financialYear.end, later.ya.year],
    [FY2026, 2027],
    'on 1 April 2026, FY2026'
  );
  const late = await cs(FY2025, '2026-12-14');
  t.ok(codes(late).includes('DUE_DATE_PASSED'), "YA 2026's due date passed");
  t.notOk(codes(given).includes('DUE_DATE_PASSED'), 'not yet in June 2025');
  t.end();
});

test('FY2026 (YA 2027): the revenue limits on the exact amount, "or below"', async (t) => {
  const at = async () => cs(FY2026, '2026-06-15');
  await journal('2025-08-01', [
    [BANK, 199001, 0],
    ['Sales Income', 0, 199001],
  ]);
  let r = await at();
  t.deepEqual(
    [r.revenue.exact, r.eligibility.lite.withinRevenue, r.eligibility.summary],
    ['200000.00', true, 'lite-or-cs-if'],
    '200,000.00 is within Form C-S (Lite)'
  );
  t.ok(codes(r).includes('YA_NOTES_NOT_PUBLISHED'), 'YA 2027 warns');
  t.equal(r.ya.year, 2027);
  t.deepEqual(amounts(r.revenue.accounts), { 'Sales Income': '200000.00' });

  await journal('2025-09-01', [
    [BANK, 0.01, 0],
    ['Sales Income', 0, 0.01],
  ]);
  r = await at();
  t.deepEqual(
    [
      r.revenue.exact,
      r.revenue.toEnter,
      r.eligibility.lite.withinRevenue,
      r.eligibility.cs.withinRevenue,
      r.eligibility.summary,
    ],
    ['200000.01', '200000', false, true, 'cs-if'],
    '200,000.01 is above'
  );

  await journal('2025-09-02', [
    [BANK, 0.39, 0],
    ['Sales Income', 0, 0.39],
  ]);
  r = await at();
  t.deepEqual(
    [r.revenue.exact, r.revenue.toEnter, r.eligibility.summary],
    ['200000.40', '200000', 'cs-if'],
    '200,000.40 enters as 200,000 but is above: the exact amount decides'
  );

  await journal('2025-10-01', [
    [BANK, 4799999.6, 0],
    ['Sales Income', 0, 4799999.6],
  ]);
  r = await at();
  t.deepEqual(
    [
      r.revenue.exact,
      r.eligibility.cs.withinRevenue,
      r.eligibility.summary,
      r.eligibility.formC.aboveCsThreshold,
    ],
    ['5000000.00', true, 'cs-if', false],
    '5,000,000.00 is within Form C-S'
  );
  t.deepEqual(questionIds(r), FIVE, 'no concession question at $5 million');

  await journal('2025-11-01', [
    [BANK, 0.01, 0],
    ['Sales Income', 0, 0.01],
  ]);
  r = await at();
  t.deepEqual(
    [
      r.revenue.exact,
      r.eligibility.cs.withinRevenue,
      r.eligibility.summary,
      r.eligibility.formC.aboveCsThreshold,
    ],
    ['5000000.01', false, 'form-c-unless-concession', true],
    '5,000,000.01 is above'
  );
  t.deepEqual(
    questionIds(r),
    [...FIVE, 'filed-form-cs-last-year'],
    'the concession question above $5 million'
  );
  t.ok(
    /concession is for one year only: if revenue is above \$5 million again the next year, the company files Form C\./.test(
      r.eligibility.words
    ),
    'the words say the concession is for one year only'
  );
  t.end();
});

test('FY2026: a loss year keeps its signs; the form still comes from revenue', async (t) => {
  await journal(FY2026, [
    ['Cost of Goods Sold', 6000000.51, 0],
    [BANK, 0, 6000000.51],
  ]);
  const r = await cs(FY2026, '2026-06-15');
  t.deepEqual(
    [
      item(r, 25).exact,
      item(r, 25).toEnter,
      item(r, 1).exact,
      item(r, 1).toEnter,
    ],
    ['-1000000.50', '-1000001', '-1000000.50', '-1000001'],
    'a negative half dollar rounds away from zero'
  );
  t.notOk(
    codes(r).includes('TAX_EXPENSES_ADDED_BACK'),
    'no Tax Expenses to add back: no warning'
  );
  t.equal(r.eligibility.summary, 'form-c-unless-concession');
  t.end();
});

test('FY2026 not ended: figures to date, with YEAR_NOT_ENDED', async (t) => {
  const r = await cs(FY2026, '2025-08-15');
  t.deepEqual(
    [r.financialYear.ended, r.financialYear.figuresTo, r.revenue.exact],
    [false, '2025-08-15', '200000.00'],
    'to 15 August 2025: the April and August sales only'
  );
  const w = r.warnings.find((x: Any) => x.code === 'YEAR_NOT_ENDED');
  t.equal(w?.figuresTo, '2025-08-15');
  t.end();
});

test('a year ending today has not ended: figures to today, with YEAR_NOT_ENDED', async (t) => {
  const r = await cs(FY2025, FY2025);
  t.deepEqual(
    [
      r.financialYear.ended,
      r.financialYear.figuresTo,
      codes(r).includes('YEAR_NOT_ENDED'),
    ],
    [false, '2025-03-31', true],
    'on 31 March 2025, FY2025 is still running'
  );
  t.end();
});

test('a renamed account counts 0, named in ACCOUNT_NOT_IN_CHART, and nothing throws', async (t) => {
  await fyo.db.rename(
    ModelNameEnum.Account,
    'Directors Fees',
    'Directors Fees (old)'
  );
  await fyo.db.rename(
    ModelNameEnum.Account,
    'Tax Expenses',
    'Income Tax (renamed)'
  );
  try {
    const r = await cs(FY2025, '2025-06-15');
    t.deepEqual(
      [item(r, 26).exact, item(r, 1).exact],
      ['0.00', '35365.06'],
      'item 26 is 0; item 1 has no tax to add back'
    );
    t.deepEqual(
      r.warnings
        .filter((w: Any) => w.code === 'ACCOUNT_NOT_IN_CHART')
        .map((w: Any) => [w.item, w.account]),
      [
        [1, 'Tax Expenses'],
        [26, 'Directors Fees'],
      ]
    );
  } finally {
    await fyo.db.rename(
      ModelNameEnum.Account,
      'Income Tax (renamed)',
      'Tax Expenses'
    );
    await fyo.db.rename(
      ModelNameEnum.Account,
      'Directors Fees (old)',
      'Directors Fees'
    );
  }
  t.equal(item(await cs(FY2025, '2025-06-15'), 26).exact, '24000.00', 'back');
  t.end();
});

test('books not in SGD: BOOKS_NOT_SGD and its default', async (t) => {
  const settings = fyo.singles.SystemSettings!;
  const was = settings.currency;
  settings.currency = 'USD';
  try {
    const r = await cs(FY2025, '2025-06-15');
    t.ok(codes(r).includes('BOOKS_NOT_SGD'));
    t.ok(r.defaults.some((d: Any) => d.question === 'CIT-15'));
  } finally {
    settings.currency = was;
  }
  t.end();
});

test("books not in SGD: the revenue isn't compared with the limits, which are in Singapore dollars", async (t) => {
  // FY2026's revenue to 10,000,000.00: Form C by the number alone, but far
  // below S$200,000 when it is yen.
  await journal('2026-01-15', [
    [BANK, 4999999.99, 0],
    ['Sales Income', 0, 4999999.99],
  ]);
  const eligibility = (r: Any) => [
    r.eligibility.lite.withinRevenue,
    r.eligibility.cs.withinRevenue,
    r.eligibility.formC.aboveCsThreshold,
    r.eligibility.summary,
  ];
  const settings = fyo.singles.SystemSettings!;
  const was = settings.currency;
  // Direct Income renamed: ACCOUNT_NOT_IN_CHART's words for item 24.
  const revenueNotInChart = async () => {
    await fyo.db.rename(
      ModelNameEnum.Account,
      'Direct Income',
      'Direct Income (old)'
    );
    try {
      return (await cs(FY2025, '2025-06-15')).warnings
        .filter((w: Any) => w.code === 'ACCOUNT_NOT_IN_CHART' && w.item === 24)
        .map((w: Any) => w.message);
    } finally {
      await fyo.db.rename(
        ModelNameEnum.Account,
        'Direct Income (old)',
        'Direct Income'
      );
    }
  };
  try {
    settings.currency = 'JPY';
    t.deepEqual(
      await revenueNotInChart(),
      [
        'Item 24 reads the account "Direct Income", which isn\'t in the chart (renamed or removed), so it counts 0 for it. Revenue then reads 0. The accountant can say which account holds it now.',
      ],
      'in yen, revenue reads 0 and no form is pointed to'
    );
    const yen = await cs(FY2026, '2026-06-15');
    t.equal(yen.revenue.exact, '10000000.00');
    t.deepEqual(
      eligibility(yen),
      [null, null, null, 'not-sgd'],
      '10,000,000.00 in yen: not known, never true or false'
    );
    t.deepEqual(
      [yen.eligibility.lite.threshold, yen.eligibility.cs.threshold],
      ['200000.00', '5000000.00'],
      'the limits stay in the answer'
    );
    const words = yen.eligibility.words;
    t.ok(
      words.startsWith('The books are kept in JPY, not Singapore dollars') &&
        words.includes(
          'S$200,000 or below for Form C-S (Lite), S$5 million or below for Form C-S'
        ) &&
        words.includes("Convert the year's revenue to Singapore dollars"),
      'the words name the currency and the limits, and the way out'
    );
    t.ok(
      words.endsWith(
        'If it is above S$5 million, the question below about filing Form C-S the year before applies.'
      ),
      'the words point to the concession question'
    );
    t.notOk(
      /Form C(?!-S)|files Form/.test(words),
      'no Form C conclusion in the words'
    );
    t.deepEqual(
      questionIds(yen),
      [...FIVE, 'filed-form-cs-last-year'],
      'the concession question, as it may apply once converted'
    );
    t.ok(codes(yen).includes('BOOKS_NOT_SGD'));

    settings.currency = 'USD';
    const dollars = await cs(FY2025, '2025-06-15');
    t.deepEqual(
      [dollars.revenue.exact, ...eligibility(dollars)],
      ['180100.50', null, null, null, 'not-sgd'],
      '180,100.50 in US dollars: not compared either'
    );
    t.ok(dollars.eligibility.words.includes('kept in USD'));

    settings.currency = '';
    const unset = await cs(FY2025, '2025-06-15');
    t.ok(
      unset.eligibility.words.startsWith(
        'The books are kept in another currency'
      ),
      'no currency set: another currency'
    );
  } finally {
    settings.currency = was;
  }
  const sgd = await cs(FY2026, '2026-06-15');
  t.deepEqual(
    eligibility(sgd),
    [false, false, true, 'form-c-unless-concession'],
    'the same books in SGD: above $5 million'
  );
  t.deepEqual(
    await revenueNotInChart(),
    [
      'Item 24 reads the account "Direct Income", which isn\'t in the chart (renamed or removed), so it counts 0 for it. Revenue then reads 0, so the form it points to isn’t reliable. The accountant can say which account holds it now.',
    ],
    'in SGD, the form revenue points to isn’t reliable'
  );
  t.end();
});

test('a first year over 12 months is refused (CIT-16); a short one warns', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const stated = async (start: string, end: string) => {
    await settings.setAndSync('fiscalYearStart', parseCalendarDate(start));
    await settings.setAndSync('fiscalYearEnd', parseCalendarDate(end));
  };
  try {
    await settings.setAndSync(
      'fiscalYearStart',
      parseCalendarDate('2024-01-01')
    );
    const err = await refused(FY2025, '2025-06-15');
    t.deepEqual(
      [
        err.details?.reason,
        err.details?.months,
        (err.details?.default as Any)?.question,
      ],
      ['SG_FORM_CS_YEAR_OVER_12_MONTHS', 15, 'CIT-16']
    );
    await settings.setAndSync(
      'fiscalYearStart',
      parseCalendarDate('2024-07-01')
    );
    const r = await cs(FY2025, '2025-06-15');
    t.deepEqual(
      [r.financialYear.months, codes(r).includes('SHORT_YEAR')],
      [9, true]
    );
    // 12 months and 11 days: a rounded month count says 12; the dates don't.
    await stated('2025-03-21', FY2026);
    const just = await refused(FY2026, '2026-06-15');
    t.deepEqual(
      [just.details?.reason, (just.details?.financialYear as Any)?.start],
      ['SG_FORM_CS_YEAR_OVER_12_MONTHS', '2025-03-21'],
      '21 March 2025 to 31 March 2026 is over 12 months'
    );
    t.deepEqual(
      [just.details?.months, just.details?.days],
      [12, 11],
      'its length by its dates: 12 months and 11 days'
    );
    t.ok(/is 12 months and 11 days, longer than 12 months/.test(just.message));
    t.ok(/attribute/.test(just.message) && !/splits/.test(just.message));
    // A leap year: from 29 February, 12 months end on 28 February.
    await stated('2024-02-29', '2025-02-28');
    const leap = await cs('2025-02-28', '2025-06-15');
    t.deepEqual(
      [leap.financialYear.start, leap.financialYear.months, codes(leap)],
      [
        '2024-02-29',
        12,
        ['INCOME_LEFT_OUT_OF_REVENUE', 'MEDICAL_ABOVE_ONE_PERCENT'],
      ],
      '29 February 2024 to 28 February 2025 is 12 months: answered, no SHORT_YEAR (the tax entry of 31 March is outside it)'
    );
    // 11 months and 20 days: a rounded month count says 12; it's short.
    await stated('2025-01-12', '2025-12-31');
    const short = await cs('2025-12-31', '2026-06-15');
    const warned = short.warnings.find((w: Any) => w.code === 'SHORT_YEAR');
    t.deepEqual(
      [
        short.financialYear.months,
        short.financialYear.days,
        warned?.months,
        warned?.days,
      ],
      [11, 20, 11, 20],
      '12 January to 31 December 2025 is short: 11 months and 20 days'
    );
    t.ok(
      /is 11 months and 20 days, shorter than 12 months/.test(warned?.message)
    );
    await stated('2024-02-29', '2025-03-01');
    t.equal(
      (await refused('2025-03-01', '2025-06-15')).details?.reason,
      'SG_FORM_CS_YEAR_OVER_12_MONTHS',
      '29 February 2024 to 1 March 2025 is over'
    );
  } finally {
    await stated('2024-04-01', FY2025);
  }
  const twelve = await cs(FY2025, '2025-06-15');
  t.deepEqual(
    [twelve.financialYear.months, codes(twelve).includes('SHORT_YEAR')],
    [12, false],
    '1 April to 31 March: 12 months, answered'
  );
  t.end();
});

test('medical expenses above 1% of item 27 warn (CIT-7), at exactly 1% not; no figure moves', async (t) => {
  const medicalOf = (r: Any) =>
    r.warnings.filter((w: Any) => w.code === 'MEDICAL_ABOVE_ONE_PERCENT');
  // FY2025: Medical Expenses 800 against item 27's 45,120 (1% is 451.20).
  const fy2025 = await cs(FY2025, '2025-06-15');
  const [w] = medicalOf(fy2025);
  t.deepEqual(
    [w?.item, w?.medical, w?.remuneration, w?.threshold, w?.question],
    [28, '800.00', '45120.00', '451.20', 'CIT-7'],
    'fires: 800.00 is more than 1% of 45,120.00'
  );
  t.deepEqual(
    w?.source?.quotes,
    [
      'Deductible medical expenses (including cash allowance in lieu of medical expenses and medical insurance) are capped at 1% of total employees’ remuneration.',
    ],
    "IRAS's words, exactly"
  );
  t.ok(
    w?.message.includes(w.source.quotes[0]) &&
      /Item 28 stays as in the financial statements/.test(w?.message),
    'the message quotes IRAS and says item 28 stays as it is'
  );
  t.deepEqual(
    [item(fy2025, 28).exact, item(fy2025, 28).toEnter],
    ['800.00', '800'],
    'no figure moves'
  );
  t.ok(
    fy2025.defaults.some((d: Any) => d.question === 'CIT-7'),
    'CIT-7 is listed'
  );

  // FY2026: no medical expenses yet, so no warning.
  t.deepEqual(medicalOf(await cs(FY2026, '2026-06-15')), [], "doesn't fire");

  // Remuneration 10,000 and medical 100: exactly 1%, no warning; a cent
  // more, the warning.
  await journal('2025-12-01', [
    ['Salary-Executive', 10000, 0],
    ['Medical Expenses', 100, 0],
    [BANK, 0, 10100],
  ]);
  const at = await cs(FY2026, '2026-06-15');
  t.deepEqual(
    [item(at, 27).exact, item(at, 28).exact, medicalOf(at)],
    ['10000.00', '100.00', []],
    'exactly 1% (100.00 of 10,000.00): no warning'
  );
  await journal('2025-12-02', [
    ['Medical Expenses', 0.01, 0],
    [BANK, 0, 0.01],
  ]);
  const above = await cs(FY2026, '2026-06-15');
  t.deepEqual(
    medicalOf(above).map((x: Any) => [x.medical, x.threshold]),
    [['100.01', '100.00']],
    'a cent above 1%: the warning'
  );
  t.deepEqual(
    [item(above, 28).exact, item(above, 28).toEnter],
    ['100.01', '100'],
    'and item 28 is still the books'
  );
  t.end();
});

test('defaults: each one used, labelled CIT-n, once', async (t) => {
  for (const r of answers) {
    const labels = r.defaults.map((d: Any) => d.question);
    t.equal(new Set(labels).size, labels.length, 'once each');
    const fromItems = new Set(r.items.map((i: Any) => i.default));
    const expected = [
      'CIT-1',
      'CIT-2',
      'CIT-6',
      'CIT-7',
      'CIT-8',
      'CIT-14',
      ...(r.currency === 'SGD' ? [] : ['CIT-15']),
      'CIT-17',
    ];
    if (
      JSON.stringify(labels) !== JSON.stringify(expected) ||
      ![...fromItems].every((d) => labels.includes(d)) ||
      r.defaults.some((d: Any) => d.assumed !== SG_CIT_DEFAULTS[d.question])
    ) {
      t.fail(`defaults: ${JSON.stringify(labels)}`);
      return t.end();
    }
  }
  t.pass(
    `${answers.length} answers: every default used is listed and labelled`
  );
  t.end();
});

test('owner questions: always asked, never answered from the books', async (t) => {
  for (const r of answers) {
    const keys = r.ownerQuestions.map((q: Any) => Object.keys(q).join(','));
    if (
      !FIVE.every((id) => questionIds(r).includes(id)) ||
      keys.some((x: string) => x !== 'id,question,why,source') ||
      walk(r.eligibility).some(([, key]) =>
        /dormant|holding|incorporated|answer/i.test(key)
      )
    ) {
      t.fail(`owner questions: ${JSON.stringify(r.ownerQuestions)}`);
      return t.end();
    }
  }
  t.pass(`${answers.length} answers: the questions carry no answer`);
  t.end();
});

test('no tax figure anywhere: no tax key, no tax label, no 17% outside its owner question', async (t) => {
  const bad: string[] = [];
  for (const r of answers) {
    for (const [at, key, v] of walk(r)) {
      if (TAX_KEY.test(key)) bad.push(`key ${at}`);
      if (key === 'label' && typeof v === 'string' && TAX_LABEL.test(v))
        bad.push(`label ${at}`);
    }
    const others = {
      ...r,
      ownerQuestions: r.ownerQuestions.filter(
        (q: Any) => q.id !== 'only-normally-taxed-income'
      ),
    };
    // The medical hint's code names 1% of remuneration, not a tax rate.
    const words = JSON.stringify(others).replace(
      /MEDICAL_ABOVE_ONE_PERCENT/g,
      ''
    );
    if (/17 ?%|per ?cent/i.test(words)) bad.push('17%');
  }
  t.deepEqual(bad, []);
  t.end();
});

test('no internal names in any string returned, refused or described', async (t) => {
  const found = [
    ...answers.flatMap((r) => stringsOf(r)),
    ...refusals.flatMap((e) => [
      ['message', 'message', e.message] as [string, string, string],
      ...stringsOf(e.details),
    ]),
    ['description', 'description', getSgFormCsHeadlineTool.description] as [
      string,
      string,
      string
    ],
  ]
    .filter(([, , v]) => INTERNAL_NAME.test(v))
    .map(([at, , v]) => `${at}: ${v}`);
  t.deepEqual(found, []);
  t.ok(answers.length > 10 && refusals.length > 5, 'checked many');
  t.end();
});

test('live rows only: a posted year-end closing entry changes nothing', async (t) => {
  const before = await cs(FY2025, '2025-06-15');
  const plan = await planYearEndClosing(fyo, { toDate: FY2025 });
  const names = await draftClosingEntries(fyo, plan);
  for (const name of names) {
    await (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name)).submit();
  }
  t.ok(names.length > 0, 'the close posted');
  const after = await cs(FY2025, '2025-06-15');
  t.deepEqual(after.items, before.items, 'the same items');
  t.deepEqual(codes(after), codes(before), 'the same warnings');
  t.end();
});

test('the docs section, the tool list row and the changelog entry name no internal work', async (t) => {
  const read = (file: string) =>
    readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
  const docs = read('docs/statutory-forms.md');
  const from = docs.indexOf('## Singapore: Form C-S headline figures');
  const next = docs.indexOf('\n## ', from + 1);
  const texts: [string, string][] = [
    ['docs', docs.slice(from, next < 0 ? undefined : next)],
    [
      'README',
      read('agent-tools/README.md')
        .split('\n')
        .filter((l) => l.startsWith('| `get_sg_form_cs_headline` |'))
        .join('\n'),
    ],
    // The entry waits in changelog.d/ until a release gathers it into
    // CHANGELOG.md (task rel20): read it wherever it is.
    [
      'changelog',
      existsSync(
        path.join(
          __dirname,
          '..',
          '..',
          'changelog.d/sg-cit-form-cs-headline.md'
        )
      )
        ? read('changelog.d/sg-cit-form-cs-headline.md')
        : read('CHANGELOG.md')
            .split('\n')
            .filter((l) =>
              l.startsWith(
                '- **Singapore: your agent previews your Form C-S figures**'
              )
            )
            .join('\n'),
    ],
    ['description', getSgFormCsHeadlineTool.description],
  ];
  t.ok(
    from >= 0 && texts[1][1].length > 0 && texts[2][1].length > 0,
    'the section, the row and the changelog entry exist'
  );
  // Issue 120: the docs say what items 21 to 23 are, as the answers do, and
  // the changelog entry shows the form only for books in Singapore dollars.
  t.deepEqual(
    [
      texts[0][1].includes(
        "items 21 to 23 (the unutilised capital allowances, losses and donations carried forward, which IRAS's user guide lists among the lines myTax computes)"
      ),
      texts[0][1].includes("notes don't describe"),
      texts[2][1].includes(
        'which form your revenue points to (Form C-S (Lite), Form C-S or Form C) when your books are in Singapore dollars'
      ),
    ],
    [true, false, true],
    'items 21 to 23 in the docs; the form, in the changelog, for books in SGD'
  );
  t.deepEqual(
    texts
      .filter(([, x]) =>
        /\bslice\b|\bthe lead\b|\blead['’]s\b|\bQ\d+\b|\bC\d+\b|\b[DL]\d+\b|\bOQ\d|\bsweep\b|\bplan-\d/.test(
          x
        )
      )
      .map(([at]) => at),
    [],
    'no slice, lead, quote, source, decision or sweep code'
  );
  t.end();
});

test('the registry lists it as a read and invokeAgentTool reaches it', async (t) => {
  t.equal(AGENT_TOOLS.get_sg_form_cs_headline?.kind, 'read');
  const via = (
    await invokeAgentTool(fyo, 'get_sg_form_cs_headline', {
      fiscalYearEnd: FY2025,
    })
  ).result as Any;
  t.deepEqual(via.items, (await cs(FY2025, '2025-06-15')).items);
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
