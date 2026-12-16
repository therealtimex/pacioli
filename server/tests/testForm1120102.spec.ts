/**
 * #102 part 1 (core2 r138; plan team/core-dev-2/plan-102-form1120.md):
 * get_form_1120_summary (page 1, Schedule L, Schedule M-2, which schedules)
 * and set_account_form_1120_line, on synthetic C corporations (rule 9).
 *
 * - A, calendar 2025: the issue's example. Book net income 100,000 after
 *   18,000 of federal income tax expense, 3,000 of meals and a 500 penalty:
 *   line 28 is 120,000 (the M-1 of part 2 adds the same back). Books start
 *   2025-01-01 with an Opening Entry; a 30,000 cash dividend in December.
 *   Then an account no default places: unmapped, then set on line 26.
 * - S, calendar 2025, small: receipts and assets under 250,000 (Schedule K
 *   question 13), a property dividend and a stock dividend.
 * - J, a July fiscal year: taxYear 2025 is 2025-07-01..2026-06-30; assets
 *   of 10,000,000 or more (Schedule M-3), receipts of 500,000 or more
 *   (Form 1125-E).
 * - P, a sole proprietor: refused.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, TEST_RETURN_REASON } from 'tests/helpers';
import { invokeAgentTool } from 'agent-tools/invoke';
import { AgentToolError } from 'agent-tools/errors';
import { closeCore, resolveSetupWizardOptions } from 'server/core';
import { parseCalendarDate } from 'utils/dates';
import {
  defaultScheduleCLine,
  unmappedWhy as scUnmappedWhy,
} from 'regional/forms/usScheduleC';
import {
  carriedBeyond,
  corpChart,
  distributionReturns,
  equityMovements,
  returnEvents,
  paidFromOpening,
  splitByWeight,
  tradeRoles,
} from 'agent-tools/forms/usLines';
import {
  defaultCorpKey,
  defaultLKey,
  smallCorporationTest,
} from 'regional/forms/usCorpLines';
import {
  FORM_1120_LINE_VALUES,
  FORM_1120_YEARS,
  SCHEDULE_L_LINE_VALUES,
  installmentDues,
  unmappedWhy as corpUnmappedWhy,
} from 'regional/forms/usForm1120';
import usAccount from 'schemas/regional/us/Account.json';
import {
  decideReturn,
  formatOwnerAmount,
  normallyTest,
  toCents,
} from 'regional/forms/us990';
import { handleApprovalsRequest, VIEWER_VIEWS } from 'agent-tools/approverHttp';
import { handleViewRequest, VIEW_ROUTES } from 'agent-tools/viewHttp';
import { usLegalHolidays } from 'models/payroll/us/rates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];
let seq = 0;

async function company(
  name: string,
  organizationType: string,
  fiscalYearStart = '2025-01-01'
): Promise<Fyo> {
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: name,
      fiscalYearStart,
      organizationType,
    } as Any),
    fyo
  );
  opened.push(fyo);
  return fyo;
}

async function own(f: Fyo, name: string, parentAccount: string) {
  const parent = await f.doc.getDoc('Account', parentAccount);
  await f.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType: parent.rootType as string,
      isGroup: false,
    })
    .sync();
}

async function post(
  f: Fyo,
  date: string,
  rows: [string, number, number, string?][],
  entryType = 'Journal Entry'
) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(date),
    userRemark: `synthetic ${entryType} ${date}`,
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  await je.submit();
}

const summary = async (f: Fyo, taxYear = '2025') =>
  (await invokeAgentTool(f, 'get_form_1120_summary', { taxYear }))
    .result as Any;
const setLine = async (f: Fyo, account: string, line: string | null) =>
  (
    await invokeAgentTool(f, 'set_account_form_1120_line', {
      idempotencyKey: `form1120-key-${++seq}`,
      agentId: 'f1120-agent',
      reason: 'form 1120 test',
      account,
      line,
    })
  ).result as Any;
async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as AgentToolError;
    return [
      err.code,
      (err.details as Any)?.reason ?? (err.details as Any)?.field,
      err.message,
    ];
  }
}
const p1 = (r: Any, lines: string[]) =>
  lines.map((l) => [l, r.page1.find((x: Any) => x.line === l).amount]);
/** Schedule L's lines with a figure: [line, beginning, end, net?]. */
const lFigures = (r: Any) =>
  r.scheduleL.lines
    .filter((l: Any) => l.beginning !== '0.00' || l.end !== '0.00')
    .map((l: Any) =>
      l.net
        ? [l.line, l.beginning, l.end, l.net.beginning, l.net.end]
        : [l.line, l.beginning, l.end]
    );
const m2 = (r: Any) => r.scheduleM2.lines.map((l: Any) => [l.line, l.amount]);
/**
 * core2 r141 (verifier-2 r140 S3-2): a settledBy always adds up to its
 * movement's amount; the ones that don't.
 */
const unsummed = (moves: Any[]) =>
  moves
    .filter(
      (m) =>
        m.settledBy &&
        toCents(m.settledBy.cash) +
          toCents(m.settledBy.property) +
          toCents(m.settledBy.open) !==
          toCents(m.amount)
    )
    .map((m) => [m.date, m.amount, m.settledBy]);

let A: Fyo;
let S: Fyo;
let J: Fyo;
let P: Fyo;
let W: Fyo;
let R: Fyo;
let V: Fyo;

test('setup: A (the issue), S (small), J (July year, large), P (sole proprietor)', async (t) => {
  A = await company('Synthetic Widgets Inc', 'c-corp');
  await own(A, 'Federal Income Tax Expense', 'Indirect Expenses');
  await own(A, 'Business Meals', 'Indirect Expenses');
  await own(A, 'Tax Penalties', 'Indirect Expenses');
  await post(
    A,
    '2025-01-01',
    [
      ['Cash', 50000, 0],
      ['Capital Stock', 0, 40000],
      ['Retained Earnings', 0, 10000],
    ],
    'Opening Entry'
  );
  await post(A, '2025-03-10', [
    ['Cash', 300000, 0],
    ['Sales', 0, 300000],
  ]);
  for (const [account, amount] of [
    ['Salary', 150000],
    ['Office Rent', 28500],
    ['Business Meals', 3000],
    ['Tax Penalties', 500],
    ['Federal Income Tax Expense', 18000],
  ] as [string, number][])
    await post(A, '2025-06-30', [
      [account, amount, 0],
      ['Cash', 0, amount],
    ]);
  await post(A, '2025-12-15', [
    ['Dividends Paid', 30000, 0],
    ['Cash', 0, 30000],
  ]);

  S = await company('Synthetic Small Corp', 'c-corp');
  await own(S, 'Marketable Securities', 'Investments');
  await post(
    S,
    '2025-01-01',
    [
      ['Cash', 20000, 0],
      ['Marketable Securities', 15000, 0],
      ['Capital Stock', 0, 25000],
      ['Retained Earnings', 0, 10000],
    ],
    'Opening Entry'
  );
  await post(S, '2025-04-01', [
    ['Cash', 200000, 0],
    ['Service', 0, 200000],
  ]);
  await post(S, '2025-04-02', [
    ['Office Maintenance Expenses', 190000, 0],
    ['Cash', 0, 190000],
  ]);
  // A property dividend (investments at book value) and a stock dividend.
  await post(S, '2025-11-01', [
    ['Dividends Paid', 5000, 0],
    ['Marketable Securities', 0, 5000],
  ]);
  await post(S, '2025-11-02', [
    ['Retained Earnings', 2000, 0],
    ['Capital Stock', 0, 2000],
  ]);

  J = await company('Synthetic July Holdings', 'c-corp', '2025-07-01');
  await post(
    J,
    '2025-07-01',
    [
      ['Cash', 10000000, 0],
      ['Capital Stock', 0, 10000000],
    ],
    'Opening Entry'
  );
  await post(J, '2026-03-01', [
    ['Cash', 600000, 0],
    ['Sales', 0, 600000],
  ]);
  await post(J, '2026-07-01', [
    ['Cash', 1000, 0],
    ['Sales', 0, 1000],
  ]);

  P = await company('Synthetic Sole Studio', 'sole-proprietor');

  // Product/UX r138 S3-1: the payroll pack's expense account (models/
  // payroll/us/accounts.ts: "Payroll Tax Expense" under Indirect Expenses).
  W = await company('Synthetic Payroll Corp', 'c-corp');
  await own(W, 'Payroll Tax Expense', 'Indirect Expenses');
  await post(W, '2025-02-01', [
    ['Cash', 100000, 0],
    ['Sales', 0, 100000],
  ]);
  await post(W, '2025-02-28', [
    ['Salary', 30000, 0],
    ['Payroll Tax Expense', 3495, 0],
    ['Cash', 0, 33495],
  ]);

  // verifier-2 r138 S3s (r138c): an appropriation, a dividend paid partly
  // in cash and partly in land, and Dividends Paid closed to Retained
  // Earnings by an ordinary journal entry.
  R = await company('Synthetic Retained Corp', 'c-corp');
  await own(R, 'Land', 'Fixed Assets');
  const reParent = (await R.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(R, 'Retained Earnings - Appropriated', reParent);
  await post(
    R,
    '2025-01-01',
    [
      ['Cash', 50000, 0],
      ['Land', 20000, 0],
      ['Capital Stock', 0, 40000],
      ['Retained Earnings', 0, 30000],
    ],
    'Opening Entry'
  );
  await post(R, '2025-03-01', [
    ['Cash', 10000, 0],
    ['Sales', 0, 10000],
  ]);
  await post(R, '2025-06-01', [
    ['Retained Earnings', 3000, 0],
    ['Retained Earnings - Appropriated', 0, 3000],
  ]);
  await post(R, '2025-09-01', [
    ['Dividends Paid', 7000, 0],
    ['Cash', 0, 2000],
    ['Land', 0, 5000],
  ]);
  // Mid-month: no closing entry (models/statements/closingEntries.ts
  // wants a period's last day), so only the internal skip keeps it off 3
  // and 6. The rest on the year's last day: a recognised close.
  await post(R, '2025-12-15', [
    ['Retained Earnings', 3000, 0],
    ['Dividends Paid', 0, 3000],
  ]);
  await post(R, '2025-12-31', [
    ['Retained Earnings', 4000, 0],
    ['Dividends Paid', 0, 4000],
  ]);

  V = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(V, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Mẫu Thuế Mỹ',
      bankName: 'Ngân hàng Mẫu',
      organizationType: 'tt133',
    } as Any),
    V
  );
  opened.push(V);
  t.pass('four companies');
  t.end();
});

test('#102: the issue’s example: line 28 is 120,000 from book net income of 100,000', async (t) => {
  const r = await summary(A);
  t.deepEqual(
    [
      r.status,
      r.complete,
      r.taxYear,
      r.fromDate,
      r.toDate,
      r.months,
      p1(r, ['1a', '1c', '3', '11', '13', '16', '26', '27', '28']),
      r.meals,
      r.page1.find((l: Any) => l.line === '30').amount,
    ],
    [
      'preview',
      true,
      '2025',
      '2025-01-01',
      '2025-12-31',
      12,
      [
        ['1a', '300000.00'],
        ['1c', '300000.00'],
        ['3', '300000.00'],
        ['11', '300000.00'],
        ['13', '150000.00'],
        ['16', '28500.00'],
        ['26', '1500.00'],
        ['27', '180000.00'],
        ['28', '120000.00'],
      ],
      {
        line: '26',
        total: '3000.00',
        percent: 50,
        deductible: '1500.00',
        notDeductible: '1500.00',
        source:
          'Instructions for Form 1120 (2025), https://www.irs.gov/instructions/i1120, Line 26, Meals',
      },
      null,
    ],
    'page 1: sales, salary, rent and half the meals; 29a onward the preparer’s'
  );
  t.deepEqual(
    [
      r.tie.netIncomePerBooks,
      r.tie.differences.map((d: Any) => [d.kind, d.account ?? null, d.amount]),
      r.tie.ties,
      r.outside.map((o: Any) => [
        o.account,
        o.amount,
        o.by,
        o.why.split(':')[0],
      ]),
      r.unmapped,
    ],
    [
      '100000.00',
      [
        ['outside', 'Federal Income Tax Expense', '18000.00'],
        ['outside', 'Tax Penalties', '500.00'],
        ['meals-not-deductible', null, '1500.00'],
      ],
      true,
      [
        [
          'Federal Income Tax Expense',
          '18000.00',
          'name',
          'federal income tax',
        ],
        [
          'Tax Penalties',
          '500.00',
          'name',
          'a fine or similar penalty paid to a government',
        ],
      ],
      [],
    ],
    '100,000 + 18,000 + 500 + 1,500 = 120,000: each difference named'
  );
  t.ok(
    r.statusNote.includes('check with a US preparer') &&
      !r.page1.some((l: Any) => l.line === '31' && l.amount !== null),
    'a preview; no tax computed'
  );
  t.end();
});

test('#102: A’s Schedule L ties to the books, and M-2 to line 25', async (t) => {
  const r = await summary(A);
  t.deepEqual(
    lFigures(r),
    [
      ['1', '50000.00', '120000.00'],
      ['15', '50000.00', '120000.00'],
      ['22b', '40000.00', '40000.00'],
      ['25', '10000.00', '80000.00'],
      ['28', '50000.00', '120000.00'],
    ],
    'the Opening Entry of the first day in the beginning column; the year’s profit not yet closed in line 25'
  );
  t.deepEqual(
    [r.scheduleL.tie.ties, r.scheduleL.tie.totalAssets, r.scheduleL.unmapped],
    [true, { beginning: '50000.00', end: '120000.00' }, []],
    'line 15 is the books’ total assets, and equals line 28'
  );
  t.deepEqual(
    [
      m2(r),
      r.scheduleM2.items.map((i: Any) => [i.line, i.date, i.account, i.amount]),
      r.scheduleM2.tie.ties,
    ],
    [
      [
        ['1', '10000.00'],
        ['2', '100000.00'],
        ['3', '0.00'],
        ['4', '110000.00'],
        ['5a', '30000.00'],
        ['5b', '0.00'],
        ['5c', '0.00'],
        ['6', '0.00'],
        ['7', '30000.00'],
        ['8', '80000.00'],
      ],
      [['5a', '2025-12-15', 'Dividends Paid', '30000.00']],
      true,
    ],
    'M-2: 10,000 + 100,000 − 30,000 cash dividends = 80,000 = L 25'
  );
  t.deepEqual(
    [r.schedules.L, r.schedules.M1, r.schedules.M2, r.schedules.M3],
    ['required', 'required', 'required', 'notRequired'],
    'receipts of 300,000: L, M-1 and M-2 required'
  );
  t.end();
});

test('#102: an account no default places is listed, never guessed; the company sets its line', async (t) => {
  await own(A, 'Quixotic Outlays', 'Indirect Expenses');
  await post(A, '2025-06-01', [
    ['Quixotic Outlays', 700, 0],
    ['Cash', 0, 700],
  ]);
  const before = await summary(A);
  t.deepEqual(
    [
      before.complete,
      before.unmapped.map((u: Any) => [u.account, u.amount]),
      p1(before, ['28']),
      before.tie.ties,
      before.statusNote.includes('Not final: 1 account is on no line.'),
    ],
    [
      false,
      [['Quixotic Outlays', '700.00']],
      [['28', '120000.00']],
      true,
      true,
    ],
    'unmapped: line 28 leaves it out, the tie names it'
  );
  const set = await setLine(A, 'Quixotic Outlays', '26');
  const again = await setLine(A, 'Quixotic Outlays', '26');
  const after = await summary(A);
  t.deepEqual(
    [
      [set.changed, set.before.line, set.after.line, set.after.by],
      [again.changed, again.auditRecord],
      after.complete,
      p1(after, ['26', '28']),
      after.page1
        .find((l: Any) => l.line === '26')
        .accounts.map((a: Any) => [a.account, a.by]),
    ],
    [
      [true, null, '26', 'company'],
      [false, null],
      true,
      [
        ['26', '2200.00'],
        ['28', '119300.00'],
      ],
      [
        ['Business Meals', 'name'],
        ['Quixotic Outlays', 'company'],
      ],
    ],
    'set on 26 by the company: recorded once, on the line'
  );
  t.ok(set.auditRecord, 'an audit record');
  t.end();
});

test('#102 r138b (Product/UX S3-2, S4-1): the CSV: account names split by "; ", the tie labelled, the schedules in words', async (t) => {
  const csv = (
    (
      await invokeAgentTool(A, 'get_form_1120_summary', {
        taxYear: '2025',
        format: 'csv',
      })
    ).result as Any
  ).csv as string;
  const row = (start: string) =>
    csv.split('\n').find((l) => l.startsWith(start));
  t.deepEqual(
    [row('page1,26,'), row('tie,'), row('schedules,')?.split(',').slice(0, 5)],
    [
      'page1,26,Other deductions (attach statement),2200.00,Business Meals; Quixotic Outlays,"Includes meals at 50%: 1,500.00 of 3,000.00."',
      'tie,net income per books,99300.00,line 28,119300.00,difference,0.00',
      [
        'schedules',
        'Schedule L required',
        'Schedule M-1 required',
        'Schedule M-2 required',
        'Schedule M-3 not required',
      ],
    ],
    'each account apart; every figure named'
  );
  t.end();
});

test('#102: set_account_form_1120_line refuses a line of the wrong kind', async (t) => {
  const r = await Promise.all([
    refusal(setLine(A, 'Sales', '13')),
    refusal(setLine(A, 'Salary', '1a')),
    refusal(setLine(A, 'Cash', '16')),
    refusal(setLine(A, 'Cash', '1a')),
    refusal(setLine(A, 'Creditors', '22b')),
    refusal(setLine(P, 'Salary', '13')),
  ]);
  t.deepEqual(
    r.map((x) => x && [x[0], x[1]]),
    [
      ['VALIDATION_ERROR', 'line'],
      ['VALIDATION_ERROR', 'line'],
      ['VALIDATION_ERROR', 'line'],
      ['VALIDATION_ERROR', 'line'],
      ['VALIDATION_ERROR', 'line'],
      ['BUSINESS_RULE_VIOLATION', 'FORM_1120_NOT_A_C_CORPORATION'],
    ],
    'income on an expense line, an expense on an income line, an asset on a liability line, a page-1 line on an asset, a liability on equity; a sole proprietor'
  );
  t.deepEqual(
    [r[2]?.[2], r[3]?.[2]],
    [
      'line: Schedule L line 16 is for liabilities; "Cash" is an asset account',
      'line: "Cash" is an asset account: it takes a Schedule L line (assets 1–14, liabilities 16–21, equity 22a–27); 1a is not one',
    ],
    'the words'
  );
  t.end();
});

test('#102: S is small (question 13): L, M-1 and M-2 not required; its distributions by what was given', async (t) => {
  const r = await summary(S);
  t.deepEqual(
    [
      r.schedules.smallCorporation,
      [r.schedules.L, r.schedules.M1, r.schedules.M2, r.schedules.M3],
      r.schedules.distributions,
    ],
    [
      {
        small: true,
        totalReceipts: '200000.00',
        totalAssets: '40000.00',
        limit: '250000.00',
        source:
          'Form 1120 (2025), https://www.irs.gov/pub/irs-pdf/f1120.pdf (Created 9/26/25), Schedule K, question 13; Instructions for Form 1120 (2025), https://www.irs.gov/instructions/i1120, Schedule L',
        question13: true,
      },
      ['notRequired', 'notRequired', 'notRequired', 'notRequired'],
      { cash: '0.00', property: '5000.00' },
    ],
    'receipts 200,000 and assets 40,000: question 13 Yes, with the property distributed'
  );
  t.deepEqual(
    [m2(r), lFigures(r), r.scheduleM2.tie.ties, r.scheduleL.tie.ties],
    [
      [
        ['1', '10000.00'],
        ['2', '10000.00'],
        ['3', '0.00'],
        ['4', '20000.00'],
        ['5a', '0.00'],
        ['5b', '2000.00'],
        ['5c', '5000.00'],
        ['6', '0.00'],
        ['7', '7000.00'],
        ['8', '13000.00'],
      ],
      [
        ['1', '20000.00', '30000.00'],
        ['9', '15000.00', '10000.00'],
        ['15', '35000.00', '40000.00'],
        ['22b', '25000.00', '27000.00'],
        ['25', '10000.00', '13000.00'],
        ['28', '35000.00', '40000.00'],
      ],
      true,
      true,
    ],
    'still shown: a stock dividend (5b) and a property dividend (5c); M-2 ties to L 25'
  );
  t.end();
});

test('#102: a Schedule L line set on a group: its accounts take it, `from` the group', async (t) => {
  const before = await summary(S);
  const set = await setLine(S, 'Investments', '4');
  const after = await summary(S);
  const on = (r: Any, l: string) =>
    r.scheduleL.lines
      .find((x: Any) => x.line === l)
      .accounts.map((a: Any) => [a.account, a.by, a.from ?? null]);
  t.deepEqual(
    [on(before, '9'), [set.changed, set.after], on(after, '4'), on(after, '9')],
    [
      [['Marketable Securities', 'group', null]],
      [
        true,
        {
          own: '4',
          line: '4',
          by: 'company',
          estimatedTax: { own: null, holds: false, by: 'name' },
        },
      ],
      [['Marketable Securities', 'company', 'Investments']],
      [],
    ],
    'by the Standard group (9), then the company’s line on the group (4)'
  );
  await setLine(S, 'Investments', null);
  t.end();
});

test('#102: after the year-end close, S’s page 1, Schedule L and M-2 read the same', async (t) => {
  const before = await summary(S);
  // The year's income and expense closed to Retained Earnings on its last
  // day (#49 recognises a close by its rows and date).
  await post(S, '2025-12-31', [
    ['Service', 200000, 0],
    ['Office Maintenance Expenses', 0, 190000],
    ['Retained Earnings', 0, 10000],
  ]);
  const after = await summary(S);
  const view = (r: Any) => [
    p1(r, ['1a', '14', '28']),
    r.tie.netIncomePerBooks,
    lFigures(r),
    m2(r),
    r.scheduleM2.items.map((i: Any) => [i.line, i.account, i.amount]),
    r.scheduleL.lines
      .find((l: Any) => l.line === '25')
      .accounts.map((a: Any) => [a.account, a.end]),
  ];
  t.deepEqual(view(after).slice(0, 5), view(before).slice(0, 5), 'the same');
  t.deepEqual(
    [view(before)[5], view(after)[5]],
    [
      [
        ['Dividends Paid', '-5000.00'],
        ['Income and expense not yet closed', '10000.00'],
        ['Retained Earnings', '8000.00'],
      ],
      [
        ['Dividends Paid', '-5000.00'],
        ['Retained Earnings', '18000.00'],
      ],
    ],
    'line 25 the same: the year’s profit is in Retained Earnings after the close'
  );
  t.end();
});

test('#102: J’s July year: the fiscal year that begins in 2025; M-3 at 10 million; Form 1125-E listed', async (t) => {
  const r = await summary(J);
  t.deepEqual(
    [
      r.fromDate,
      r.toDate,
      p1(r, ['1a', '28']),
      [r.schedules.M1, r.schedules.M3],
      r.forThePreparer.map((x: Any) => x.item),
      lFigures(r).filter((l: Any) => l[0] === '15'),
    ],
    [
      '2025-07-01',
      '2026-06-30',
      [
        ['1a', '600000.00'],
        ['28', '600000.00'],
      ],
      ['M3Instead', 'required'],
      ['lines-29a-36', 'schedule-j-line-13', 'form-2220', 'form-1125-e'],
      [['15', '10000000.00', '10600000.00']],
    ],
    'the 2026-07-01 sale is the next year’s; assets of 10.6 million: M-3 instead of M-1'
  );
  t.end();
});

test('#102 r138b (Product/UX S3-1): the employer’s payroll taxes are taxes (1120 line 17, Schedule C 23), not wages', async (t) => {
  const r = await summary(W);
  t.deepEqual(
    [
      p1(r, ['13', '17', '28']),
      r.page1
        .find((l: Any) => l.line === '17')
        .accounts.map((a: Any) => [a.account, a.amount, a.by]),
    ],
    [
      [
        ['13', '30000.00'],
        ['17', '3495.00'],
        ['28', '66505.00'],
      ],
      [['Payroll Tax Expense', '3495.00', 'name']],
    ],
    'the payroll pack’s Payroll Tax Expense on 17; wages 30,000 on 13'
  );
  const names = [
    'Payroll Tax Expense',
    'Payroll Taxes',
    'Employer FICA',
    'Employer Social Security',
    'Employer Medicare Tax',
    'FUTA Expense',
    'Federal Unemployment Tax',
    'SUTA',
    'State Unemployment Insurance',
    'Salary',
    'Wages',
    'Payroll',
  ];
  const y = FORM_1120_YEARS[0];
  t.deepEqual(
    names.map((name) => {
      const k = defaultCorpKey({ name, rootType: 'Expense' })?.key;
      const w = k ? y.places[k] : undefined;
      return [
        name,
        !w ? null : 'outside' in w ? 'outside' : w.line,
        defaultScheduleCLine({ name, rootType: 'Expense' })?.line ?? null,
      ];
    }),
    [
      ['Payroll Tax Expense', '17', '23'],
      ['Payroll Taxes', '17', '23'],
      ['Employer FICA', '17', '23'],
      ['Employer Social Security', '17', '23'],
      ['Employer Medicare Tax', '17', '23'],
      ['FUTA Expense', '17', '23'],
      ['Federal Unemployment Tax', '17', '23'],
      ['SUTA', '17', '23'],
      ['State Unemployment Insurance', '17', '23'],
      ['Salary', '13', '26'],
      ['Wages', '13', '26'],
      ['Payroll', '13', '26'],
    ],
    '[Form 1120, Schedule C]: payroll taxes 17 / 23; wages 13 / 26; federal unemployment tax is not federal income tax'
  );
  t.end();
});

test('#102 r138c (verifier-2 r138 S3-1..3): an appropriation on 6, a cash-and-land dividend split 5a/5c, a closing JE skipped', async (t) => {
  const r = await summary(R);
  t.deepEqual(
    [
      m2(r),
      r.scheduleM2.items.map((x: Any) => [x.line, x.account, x.amount]),
      lFigures(r).filter((l: Any) => ['24', '25'].includes(l[0])),
      r.scheduleM2.tie.ties,
      r.scheduleL.tie.ties,
    ],
    [
      [
        ['1', '30000.00'],
        ['2', '10000.00'],
        ['3', '0.00'],
        ['4', '40000.00'],
        ['5a', '2000.00'],
        ['5b', '0.00'],
        ['5c', '5000.00'],
        ['6', '3000.00'],
        ['7', '10000.00'],
        ['8', '30000.00'],
      ],
      [
        ['6', 'Retained Earnings', '3000.00'],
        ['5a', 'Dividends Paid', '2000.00'],
        ['5c', 'Dividends Paid', '5000.00'],
      ],
      [
        ['24', '0.00', '3000.00'],
        ['25', '30000.00', '30000.00'],
      ],
      true,
      true,
    ],
    'M-2: appropriation 6 (not 5b); 7,000 split 2,000 cash / 5,000 land by the credits; the Dividends Paid close neither 3 nor 6'
  );
  t.end();
});

test('#102 r138c: a split by weight adds up to the cent (largest remainder; ties cash, property, stock, other)', (t) => {
  t.deepEqual(
    [
      splitByWeight(
        10000n,
        new Map([
          ['property', 6733n],
          ['cash', 3367n],
        ])
      ),
      splitByWeight(
        100n,
        new Map([
          ['other', 1n],
          ['stock', 1n],
          ['cash', 1n],
        ])
      ),
      splitByWeight(
        700000n,
        new Map([
          ['property', 500000n],
          ['cash', 200000n],
        ])
      ),
    ],
    [
      [
        ['cash', 3334n],
        ['property', 6666n],
      ],
      [
        ['cash', 34n],
        ['stock', 33n],
        ['other', 33n],
      ],
      [
        ['cash', 200000n],
        ['property', 500000n],
      ],
    ],
    '100.00 by 33.67/67.33: 33.34 + 66.66; 1.00 three ways: 0.34 + 0.33 + 0.33'
  );
  t.end();
});

test('#102 r138c (the lead): on Schedule C, a federal income tax account is outside, with the why and Line 23 as the source', async (t) => {
  await own(P, 'Federal Income Tax Expense', 'Indirect Expenses');
  await post(P, '2026-04-15', [
    ['Federal Income Tax Expense', 1200, 0],
    ['Cash', 0, 1200],
  ]);
  const r = (
    await invokeAgentTool(P, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  const why =
    'federal income tax, the self-employment tax included: not deductible on Schedule C (Instructions for Schedule C (2026), Line 23, "Do not deduct the following")';
  t.deepEqual(
    [
      r.outside.map((x: Any) => [x.account, x.amount, x.why]),
      r.lines
        .find((l: Any) => l.line === '23')
        .accounts.map((a: Any) => a.account),
      [
        'Federal Income Tax Expense',
        'Federal Income Taxes',
        'Provision for Income Taxes',
        'Income Tax Expense',
        'Federal Unemployment Tax',
        'Property Taxes',
      ].map((name) => {
        const d = defaultScheduleCLine({ name, rootType: 'Expense' });
        return [name, d?.line ?? null, d?.why ?? null];
      }),
    ],
    [
      [['Federal Income Tax Expense', '1200.00', why]],
      [],
      [
        ['Federal Income Tax Expense', 'outside', why],
        ['Federal Income Taxes', 'outside', why],
        ['Provision for Income Taxes', 'outside', why],
        ['Income Tax Expense', 'outside', why],
        ['Federal Unemployment Tax', '23', null],
        ['Property Taxes', '23', null],
      ],
    ],
    'outside Schedule C, never line 23; federal unemployment and property taxes stay on 23'
  );
  t.end();
});

test('#102 r138d (Product/UX r138c): self-employment tax and state income tax are outside Schedule C; a corporation’s state income tax is line 17', async (t) => {
  await own(P, 'Self-Employment Tax', 'Indirect Expenses');
  await own(P, 'State Income Tax', 'Indirect Expenses');
  await post(P, '2026-04-15', [
    ['Self-Employment Tax', 900, 0],
    ['State Income Tax', 400, 0],
    ['Cash', 0, 1300],
  ]);
  const r = (
    await invokeAgentTool(P, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  const SE =
    'self-employment tax: not deductible on Schedule C (Instructions for Schedule C (2026), Line 23, "Do not deduct the following. Federal income taxes, including your self-employment tax"); one-half is deducted on Schedule 1 (Form 1040), line 15';
  const STATE =
    'state or local income tax: not a Schedule C deduction; Schedule A (Form 1040) if the owner itemizes (Pub. 334 (2025), Taxes, "Income taxes"). A state tax on gross income directly attributable to the business is deductible on line 23';
  const y = FORM_1120_YEARS[0];
  t.deepEqual(
    [
      r.outside
        .filter((x: Any) => x.account !== 'Federal Income Tax Expense')
        .map((x: Any) => [x.account, x.amount, x.why]),
      r.lines
        .find((l: Any) => l.line === '23')
        .accounts.map((a: Any) => a.account),
      [
        'Self-Employment Tax',
        'SE Tax',
        'Self Employment Taxes',
        'State Income Tax',
        'State Income Tax Expense',
        'Local Income Taxes',
        'State Gross Receipts Tax',
        'State Tax on Gross Income',
        'State Gross Income Tax',
        'Federal and State Income Tax',
      ].map((name) => {
        const d = defaultScheduleCLine({ name, rootType: 'Expense' });
        const k = defaultCorpKey({ name, rootType: 'Expense' })?.key;
        const w = k ? y.places[k] : undefined;
        return [
          name,
          d?.line ?? null,
          d?.why === SE
            ? 'SE'
            : d?.why === STATE
            ? 'STATE'
            : d?.why
            ? 'other'
            : null,
          !w ? null : 'outside' in w ? 'outside' : w.line,
        ];
      }),
    ],
    [
      [
        ['Self-Employment Tax', '900.00', SE],
        ['State Income Tax', '400.00', STATE],
      ],
      [],
      [
        ['Self-Employment Tax', 'outside', 'SE', '17'],
        ['SE Tax', 'outside', 'SE', '17'],
        ['Self Employment Taxes', 'outside', 'SE', '17'],
        ['State Income Tax', 'outside', 'STATE', '17'],
        ['State Income Tax Expense', 'outside', 'STATE', '17'],
        ['Local Income Taxes', 'outside', 'STATE', '17'],
        ['State Gross Receipts Tax', '23', null, '17'],
        ['State Tax on Gross Income', '23', null, '17'],
        ['State Gross Income Tax', '23', null, '17'],
        ['Federal and State Income Tax', 'outside', 'other', 'outside'],
      ],
    ],
    '[name, Schedule C line, its why, Form 1120 line]: SE and state income tax outside Schedule C; a tax on gross income stays on 23; a corporation’s state income tax on 17'
  );
  t.end();
});

test('#102 r138e (verifier-2 r138d S3-1): federal highway use, excise and fuel taxes are taxes (Schedule C 23, 1120 17); only federal income tax is outside', async (t) => {
  await own(P, 'Federal Highway Use Tax', 'Indirect Expenses');
  await post(P, '2026-08-31', [
    ['Federal Highway Use Tax', 550, 0],
    ['Cash', 0, 550],
  ]);
  const r = (
    await invokeAgentTool(P, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  const y = FORM_1120_YEARS[0];
  t.deepEqual(
    [
      r.lines
        .find((l: Any) => l.line === '23')
        .accounts.map((a: Any) => [a.account, a.amount, a.by]),
      r.outside.map((x: Any) => x.account),
      [
        'Federal Highway Use Tax',
        'Federal Excise Tax',
        'Federal Fuel Tax',
        'Federal Unemployment Tax',
        'FUTA',
        'Federal Income Tax',
        'Federal Income Taxes',
        'Federal Income Tax Expense',
        'Federal and State Income Tax',
      ].map((name) => {
        const k = defaultCorpKey({ name, rootType: 'Expense' })?.key;
        const w = k ? y.places[k] : undefined;
        return [
          name,
          defaultScheduleCLine({ name, rootType: 'Expense' })?.line ?? null,
          !w ? null : 'outside' in w ? 'outside' : w.line,
        ];
      }),
    ],
    [
      [['Federal Highway Use Tax', '550.00', 'name']],
      ['Federal Income Tax Expense', 'Self-Employment Tax', 'State Income Tax'],
      [
        ['Federal Highway Use Tax', '23', '17'],
        ['Federal Excise Tax', '23', '17'],
        // Schedule C 9 with the fuel, not 23: "Taxes on gasoline, diesel
        // fuel, and other motor fuels … are usually included as part of the
        // cost of the fuel. Don't deduct these taxes as a separate item."
        // (Pub. 334 (2025), Taxes, "Fuel taxes"). Deducted either way.
        ['Federal Fuel Tax', '9', '17'],
        ['Federal Unemployment Tax', '23', '17'],
        ['FUTA', '23', '17'],
        ['Federal Income Tax', 'outside', 'outside'],
        ['Federal Income Taxes', 'outside', 'outside'],
        ['Federal Income Tax Expense', 'outside', 'outside'],
        ['Federal and State Income Tax', 'outside', 'outside'],
      ],
    ],
    '[name, Schedule C line, Form 1120 line]: Line 23 deducts "Federal highway use tax."; fuel taxes with the fuel (9); only federal income tax is outside'
  );
  t.end();
});

test('#102 part 2 (r139; verifier-2 r138e S3): a federal tax name that says neither income nor a deductible kind is unmapped; a provision or bare income tax is federal income tax', async (t) => {
  await own(W, 'Federal Taxes', 'Indirect Expenses');
  await post(W, '2025-12-15', [
    ['Federal Taxes', 18000, 0],
    ['Cash', 0, 18000],
  ]);
  await own(P, 'Federal Tax Expense', 'Indirect Expenses');
  await post(P, '2026-09-30', [
    ['Federal Tax Expense', 700, 0],
    ['Cash', 0, 700],
  ]);
  const c = await summary(W);
  const sc = (
    await invokeAgentTool(P, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  const y = FORM_1120_YEARS[0];
  t.deepEqual(
    [
      c.unmapped.map((x: Any) => [x.account, x.amount]),
      c.complete,
      p1(c, ['17', '28']),
      sc.unmapped.map((x: Any) => [x.account, x.amount]),
      [
        'Federal Taxes',
        'Federal Tax Expense',
        'Provision for Federal Taxes',
        'Federal Tax Provision',
        'Tax Provision',
        'Provision for Income Taxes - Current',
        'Fed Income Tax',
        'Income Taxes',
        'Provision for Property Taxes',
        'Property Tax Provision',
        'Employer Federal Taxes',
        'Federal Excise Tax',
      ].map((name) => {
        const k = defaultCorpKey({ name, rootType: 'Expense' })?.key;
        const w = k ? y.places[k] : undefined;
        return [
          name,
          defaultScheduleCLine({ name, rootType: 'Expense' })?.line ?? null,
          !w ? null : 'outside' in w ? 'outside' : w.line,
        ];
      }),
    ],
    [
      [['Federal Taxes', '18000.00']],
      false,
      [
        ['17', '3495.00'],
        ['28', '66505.00'],
      ],
      [['Federal Tax Expense', '700.00']],
      [
        ['Federal Taxes', null, null],
        ['Federal Tax Expense', null, null],
        ['Provision for Federal Taxes', 'outside', 'outside'],
        ['Federal Tax Provision', 'outside', 'outside'],
        ['Tax Provision', 'outside', 'outside'],
        ['Provision for Income Taxes - Current', 'outside', 'outside'],
        ['Fed Income Tax', 'outside', 'outside'],
        ['Income Taxes', 'outside', 'outside'],
        ['Provision for Property Taxes', '23', '17'],
        ['Property Tax Provision', '23', '17'],
        ['Employer Federal Taxes', '23', '17'],
        ['Federal Excise Tax', '23', '17'],
      ],
    ],
    '[name, Schedule C, Form 1120]: "Federal Taxes" listed for the company on both forms (never on 17 or 23); the provision names outside'
  );
  // core2 r139c (Product/UX r139 S3, S4s): why, and the choice, in words
  // for people; no tool name in the CSV.
  const csv = (
    (
      await invokeAgentTool(W, 'get_form_1120_summary', {
        taxYear: '2025',
        format: 'csv',
      })
    ).result as Any
  ).csv as string;
  const why1120 =
    'a federal tax that doesn’t say which: federal income tax isn’t deductible (outside; Schedule M-1 line 2), while a deductible federal tax (excise, highway use, fuel, FUTA) goes on line 17. Choose which this account is.';
  const whyC =
    'a federal tax that doesn’t say which: federal income tax isn’t deductible on Schedule C (outside), while a deductible federal tax (excise, highway use, FUTA) goes on line 23, and a federal fuel tax with the fuel (line 9). Choose which this account is.';
  t.deepEqual(
    [
      c.unmapped.map((x: Any) => x.why),
      c.tie.differences
        .filter((d: Any) => d.kind === 'unmapped')
        .map((d: Any) => d.why),
      sc.unmapped.map((x: Any) => x.why),
      sc.tie.differences
        .filter((d: Any) => d.kind === 'unmapped')
        .map((d: Any) => d.why),
      c.scheduleM1.tie.note,
      csv.split('\n').filter((l) => l.startsWith('unmapped,')),
      csv.includes('set_account_'),
      [
        corpUnmappedWhy('Quixotic Outlays', 'Expense'),
        corpUnmappedWhy('Federal Taxes', 'Income'),
        scUnmappedWhy('Quixotic Outlays', 'Expense'),
        scUnmappedWhy('Federal Excise Tax', 'Expense'),
      ],
    ],
    [
      [why1120],
      [why1120],
      [whyC],
      [whyC],
      'Line 10 is 18,000.00 less than page 1, line 28: accounts on no line (Federal Taxes) are in the books’ income but not on page 1. Choose their lines.',
      [
        'unmapped,account number,account,amount,root type,why',
        `unmapped,,Federal Taxes,18000.00,Expense,"${why1120}"`,
      ],
      false,
      [
        'on no line yet: choose its Form 1120 line',
        'on no line yet: choose its Form 1120 line',
        'on no line yet: choose its Schedule C line',
        'on no line yet: choose its Schedule C line',
      ],
    ],
    'the unmapped federal tax says why and gives the choice on both forms; the rest say choose its line; no tool name in the CSV'
  );
  t.end();
});

test('#102 part 2 (r139): Schedule M-1 from the books: the issue’s A ties to line 28; each item on its line', async (t) => {
  const a = await summary(A);
  // T: tax-exempt interest (7), entertainment (5c), an asset sale's book
  // gain (7), an expense the company set outside (5), depreciation as
  // booked (listed for the preparer on 5a/8a).
  const T = await company('Synthetic Muni Holdings', 'c-corp');
  await own(T, 'Municipal Bond Interest', 'Indirect Income');
  await own(T, 'Client Entertainment', 'Indirect Expenses');
  await own(T, 'Depreciation Expense', 'Indirect Expenses');
  await own(T, 'Lobbying', 'Indirect Expenses');
  t.equal(
    (await setLine(T, 'Lobbying', 'outside')).line ?? 'outside',
    'outside'
  );
  await post(T, '2025-05-01', [
    ['Cash', 51600, 0],
    ['Sales', 0, 50000],
    ['Municipal Bond Interest', 0, 1200],
    ['Gain/Loss on Asset Disposal', 0, 400],
  ]);
  await post(T, '2025-06-01', [
    ['Client Entertainment', 800, 0],
    ['Depreciation Expense', 3000, 0],
    ['Lobbying', 250, 0],
    ['Cash', 0, 4050],
  ]);
  const r = await summary(T);
  const lines = (x: Any) =>
    x.scheduleM1.lines.map((l: Any) => [l.line, l.amount]);
  t.deepEqual(
    [
      lines(a),
      a.scheduleM1.items.map((i: Any) => [i.line, i.key, i.amount]),
      a.scheduleM1.tie,
      [a.scheduleM1.state, (await summary(J)).scheduleM1.state],
    ],
    [
      [
        ['1', '99300.00'],
        ['2', '18000.00'],
        ['3', null],
        ['4', null],
        ['5', '2000.00'],
        ['5a', null],
        ['5b', null],
        ['5c', '1500.00'],
        ['6', '119300.00'],
        ['7', '0.00'],
        ['8', null],
        ['8a', null],
        ['8b', null],
        ['9', '0.00'],
        ['10', '119300.00'],
      ],
      [
        ['2', 'federalIncomeTax', '18000.00'],
        ['5c', 'mealsNotDeducted', '1500.00'],
        ['5', 'finesPenalties', '500.00'],
      ],
      {
        line10: '119300.00',
        line28: '119300.00',
        ties: true,
        difference: '0.00',
        note: 'Line 10 equals page 1, line 28. The listed lines count as 0 here; the preparer’s figures change both.',
      },
      ['required', 'M3Instead'],
    ],
    'A: 99,300 per books + 18,000 federal income tax + 1,500 meals + 500 penalties = 119,300 = line 28'
  );
  t.deepEqual(
    [
      p1(r, ['5', '20', '28']),
      r.outside.map((o: Any) => [o.account, o.amount]),
      lines(r).filter((l: Any) =>
        ['1', '5', '5c', '6', '7', '9', '10'].includes(l[0])
      ),
      r.scheduleM1.items.map((i: Any) => [
        i.line,
        i.key,
        i.amount,
        i.accounts.map((x: Any) => x.account),
      ]),
      r.scheduleM1.tie.ties,
      r.scheduleM1.lines.find((l: Any) => l.line === '8a').note,
    ],
    [
      [
        ['5', '0.00'],
        ['20', '3000.00'],
        ['28', '47000.00'],
      ],
      [
        ['Client Entertainment', '800.00'],
        ['Gain/Loss on Asset Disposal', '-400.00'],
        ['Lobbying', '250.00'],
        ['Municipal Bond Interest', '1200.00'],
      ],
      [
        ['1', '47550.00'],
        ['5', '1050.00'],
        ['5c', '800.00'],
        ['6', '48600.00'],
        ['7', '1600.00'],
        ['9', '1600.00'],
        ['10', '47000.00'],
      ],
      [
        ['5c', 'entertainment', '800.00', ['Client Entertainment']],
        ['7', 'assetDisposalBook', '400.00', ['Gain/Loss on Asset Disposal']],
        ['7', 'taxExemptInterest', '1200.00', ['Municipal Bond Interest']],
        ['5', 'outsideByCompany', '250.00', ['Lobbying']],
      ],
      true,
      'The preparer’s: the books’ depreciation, 3,000.00, is deducted on page 1 as booked; when the tax figure (Form 4562) is more, the difference goes here.',
    ],
    'T: municipal bond interest off line 5 and on M-1 7; the book gain on 7; entertainment 5c; Lobbying (company: outside) on 5; 47,550 + 1,050 − 1,600 = 47,000 = line 28'
  );
  t.end();
});

test('#102 part 2 (r139): the M-1 in the CSV: header rows, the items with their accounts, the tie', async (t) => {
  const csv = (
    (
      await invokeAgentTool(A, 'get_form_1120_summary', {
        taxYear: '2025',
        format: 'csv',
      })
    ).result as Any
  ).csv as string;
  const rows = csv.split('\n').filter((l) => l.startsWith('scheduleM1'));
  t.deepEqual(
    [
      rows[0],
      rows.find((l) => l.startsWith('scheduleM1,10,')),
      rows
        .filter((l) => l.startsWith('scheduleM1-item,'))
        .map((l) => l.split(',').slice(0, 5).join(',')),
      ...rows.filter((l) => l.startsWith('scheduleM1-tie,')),
    ],
    [
      'scheduleM1,line,label,amount,note',
      'scheduleM1,10,"Income (page 1, line 28)—line 6 less line 9",119300.00,',
      [
        'scheduleM1-item,line,key,amount,accounts',
        'scheduleM1-item,2,federalIncomeTax,18000.00,Federal Income Tax Expense',
        'scheduleM1-item,5c,mealsNotDeducted,1500.00,Business Meals',
        'scheduleM1-item,5,finesPenalties,500.00,Tax Penalties',
      ],
      'scheduleM1-tie,line 10,line 28,difference,ties,note',
      'scheduleM1-tie,119300.00,119300.00,0.00,yes,"Line 10 equals page 1, line 28. The listed lines count as 0 here; the preparer’s figures change both."',
    ],
    'M-1 rows under their own headers; line 10 = line 28'
  );
  t.end();
});

test('#102 part 2 (r139; the lead, tools-dev): a dividend through Dividends Payable is classified by what settled it; settledBy on each', async (t) => {
  const D = await company('Synthetic Payable Corp', 'c-corp');
  await own(D, 'Land', 'Fixed Assets');
  await own(D, 'Dividends Payable', 'Current Liabilities');
  // 1,000 owed from last year (on the Opening Entry), paid in land in
  // February: that payment is last year's, not the January declaration's.
  await post(
    D,
    '2025-01-01',
    [
      ['Cash', 100000, 0],
      ['Land', 30000, 0],
      ['Capital Stock', 0, 50000],
      ['Retained Earnings', 0, 79000],
      ['Dividends Payable', 0, 1000],
    ],
    'Opening Entry'
  );
  await post(D, '2025-01-31', [
    ['Dividends Paid', 10000, 0],
    ['Dividends Payable', 0, 10000],
  ]);
  await post(D, '2025-02-15', [
    ['Dividends Payable', 1000, 0],
    ['Land', 0, 1000],
  ]);
  await post(D, '2025-03-20', [
    ['Dividends Payable', 10000, 0],
    ['Land', 0, 6000],
    ['Cash', 0, 4000],
  ]);
  // One declaration debiting two equity accounts, paid in June: each row
  // shares the one settlement, none takes December's.
  await post(D, '2025-06-01', [
    ['Dividends Paid', 3000, 0],
    ['Retained Earnings', 2000, 0],
    ['Dividends Payable', 0, 5000],
  ]);
  await post(D, '2025-06-15', [
    ['Dividends Payable', 5000, 0],
    ['Cash', 0, 5000],
  ]);
  // Declared in December, 2,000 paid, 3,000 open at the year's end.
  await post(D, '2025-12-01', [
    ['Dividends Paid', 5000, 0],
    ['Dividends Payable', 0, 5000],
  ]);
  await post(D, '2025-12-20', [
    ['Dividends Payable', 2000, 0],
    ['Cash', 0, 2000],
  ]);
  const chart = await corpChart(D, []);
  const moves = await equityMovements(
    D,
    chart,
    ['Dividends Paid', 'Retained Earnings'],
    { fromDate: '2025-01-01', toDate: '2025-12-31' }
  );
  const r = await summary(D);
  t.deepEqual(
    [
      moves
        .map((m) => [m.date, m.account, m.kind, m.amount, m.settledBy ?? null])
        .sort((a, b) =>
          `${a[0]}${a[1]}${a[2]}`.localeCompare(`${b[0]}${b[1]}${b[2]}`)
        ),
      m2(r).filter((l: Any) => ['1', '5a', '5c', '8'].includes(l[0])),
      r.scheduleM2.tie.ties,
      r.schedules.distributions,
    ],
    [
      [
        [
          '2025-01-31',
          'Dividends Paid',
          'cash',
          '4000.00',
          { cash: '4000.00', property: '0.00', open: '0.00' },
        ],
        [
          '2025-01-31',
          'Dividends Paid',
          'property',
          '6000.00',
          { cash: '0.00', property: '6000.00', open: '0.00' },
        ],
        [
          '2025-06-01',
          'Dividends Paid',
          'cash',
          '3000.00',
          { cash: '3000.00', property: '0.00', open: '0.00' },
        ],
        [
          '2025-06-01',
          'Retained Earnings',
          'cash',
          '2000.00',
          { cash: '2000.00', property: '0.00', open: '0.00' },
        ],
        [
          '2025-12-01',
          'Dividends Paid',
          'cash',
          '5000.00',
          { cash: '2000.00', property: '0.00', open: '3000.00' },
        ],
      ],
      [
        ['1', '79000.00'],
        ['5a', '14000.00'],
        ['5c', '6000.00'],
        ['8', '59000.00'],
      ],
      true,
      { cash: '14000.00', property: '6000.00' },
    ],
    'the land that settled the January declaration is 5c; last year’s 1,000 isn’t taken; June’s two equity rows share one settlement; December’s 3,000 still open stays cash with open 3,000'
  );
  t.end();
});

test('#102 part 2 (r139d; tools-dev’s proposal on Product/UX r154): named settlements go to their party first; what was owed at the start and paid this year is listed, not this year’s M-2', async (t) => {
  const K = await company('Synthetic Shareholders Corp', 'c-corp');
  await own(K, 'Dividends Payable', 'Current Liabilities');
  await own(K, 'Land', 'Fixed Assets');
  const A_ = 'Alex (synthetic)';
  const R_ = 'Riley (synthetic)';
  const J_ = 'Jordan (synthetic)';
  for (const name of [A_, R_, J_])
    await K.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(
    K,
    '2025-01-01',
    [
      ['Cash', 100000, 0],
      ['Land', 20000, 0],
      ['Dividends Payable', 0, 500, R_],
      ['Retained Earnings', 0, 119500],
    ],
    'Opening Entry'
  );
  await post(K, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  // Last year’s 500 to Riley, paid this year: not this year’s M-2.
  await post(K, '2025-03-01', [
    ['Dividends Payable', 500, 0, R_],
    ['Cash', 0, 500],
  ]);
  await post(K, '2025-12-18', [
    ['Dividends Paid', 1800, 0],
    ['Dividends Payable', 0, 1800, A_],
  ]);
  // An unnamed declaration, partly paid; then Riley’s own, paid in land.
  await post(K, '2025-12-20', [
    ['Dividends Paid', 1500, 0],
    ['Dividends Payable', 0, 1500],
  ]);
  // Land to Jordan, who declared nothing: never Alex’s.
  await post(K, '2025-12-21', [
    ['Dividends Payable', 300, 0, J_],
    ['Land', 0, 300],
  ]);
  await post(K, '2025-12-27', [
    ['Dividends Payable', 1000, 0, A_],
    ['Cash', 0, 1000],
  ]);
  await post(K, '2025-12-28', [
    ['Dividends Payable', 1000, 0],
    ['Cash', 0, 1000],
  ]);
  await post(K, '2025-12-29', [
    ['Dividends Paid', 500, 0],
    ['Dividends Payable', 0, 500, R_],
  ]);
  await post(K, '2025-12-30', [
    ['Dividends Payable', 500, 0, R_],
    ['Land', 0, 500],
  ]);
  const chart = await corpChart(K, []);
  const span = { fromDate: '2025-01-01', toDate: '2025-12-31' };
  const r = await summary(K);
  t.deepEqual(
    [
      r.scheduleM2.items.map((m: Any) => [
        m.line,
        m.date,
        m.amount,
        m.settledBy ?? null,
      ]),
      (await paidFromOpening(K, chart, ['Dividends Paid'], span)).map((p) => [
        p.date,
        p.account,
        p.party,
        p.amount,
        p.kind,
      ]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      [r.scheduleM2.paidFromLastYear.total, r.scheduleM2.paidFromLastYear.note],
      (
        (
          await invokeAgentTool(K, 'get_form_1120_summary', {
            taxYear: '2025',
            format: 'csv',
          })
        ).result as Any
      ).csv
        .split('\n')
        .filter((l: string) => l.startsWith('scheduleM2-paid-from-last-year'))
        .map((l: string) => l.split(',').slice(0, 7).join(',')),
    ],
    [
      [
        [
          '5a',
          '2025-12-18',
          '1800.00',
          { cash: '1800.00', property: '0.00', open: '0.00' },
        ],
        [
          '5a',
          '2025-12-20',
          '1200.00',
          { cash: '200.00', property: '0.00', open: '1000.00' },
        ],
        [
          '5c',
          '2025-12-20',
          '300.00',
          { cash: '0.00', property: '300.00', open: '0.00' },
        ],
        [
          '5c',
          '2025-12-29',
          '500.00',
          { cash: '0.00', property: '500.00', open: '0.00' },
        ],
      ],
      [['2025-03-01', 'Dividends Payable', R_, '500.00', 'cash']],
      [
        ['5a', '3000.00'],
        ['5c', '800.00'],
      ],
      [
        '500.00',
        'Dividends owed at the year’s start and paid in it: 500.00. They were declared before the year, so they reduced retained earnings then (that year’s line 5); paying them now isn’t on this year’s Schedule M-2.',
      ],
      [
        'scheduleM2-paid-from-last-year,date,account,party,amount,kind,reference',
        `scheduleM2-paid-from-last-year,2025-03-01,Dividends Payable,${R_},500.00,cash,${r.scheduleM2.paidFromLastYear.payments[0].referenceName}`,
      ],
    ],
    'Alex’s 1,800: 1,000 named + 800 unnamed cash, never Jordan’s land; the unnamed 1,500: Jordan’s land 300 (5c), cash 200, 1,000 open; Riley’s land settles Riley’s own (5c); last year’s 500 to Riley listed apart, not on 5a'
  );
  t.deepEqual(unsummed(r.scheduleM2.items), [], 'each settledBy adds up');
  t.end();
});

test('#102 part 2 (r139d, shared C; Product/UX r154 S2-1): one declaration with a row per shareholder, only Alex paid: Alex settled, Riley open', async (t) => {
  const Z = await company('Synthetic Shareholders S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  await own(Z, 'Distributions Payable', 'Current Liabilities');
  const A_ = 'Alex (synthetic)';
  const R_ = 'Riley (synthetic)';
  for (const name of [A_, R_])
    await Z.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  // The owner records the shares (as in testSCorp101).
  const token = 'test-approver-token-form1120-102-0123456789abcdef';
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  try {
    for (const [party, shares] of [
      [A_, 60],
      [R_, 40],
    ] as const) {
      const res = (await handleApprovalsRequest(
        {
          method: 'POST',
          action: 'settings',
          query: {},
          body: {
            shareholding: { kind: 'issued', date: '2025-01-01', party, shares },
            approverId: 'Owner (synthetic)',
            approverKind: 'human',
            reason: 'shareholders (synthetic)',
          },
          headers: { authorization: `Bearer ${token}` },
        },
        { getFyo: () => Z }
      )) as { status: number };
      t.equal(res.status, 200, `${party} holds ${shares} shares`);
    }
  } finally {
    if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = was;
  }
  await post(Z, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(Z, '2025-12-18', [
    ['Shareholder Distributions', 1800, 0, A_],
    ['Shareholder Distributions', 1200, 0, R_],
    ['Distributions Payable', 0, 1800, A_],
    ['Distributions Payable', 0, 1200, R_],
  ]);
  await post(Z, '2025-12-27', [
    ['Distributions Payable', 1800, 0, A_],
    ['Cash', 0, 1800],
  ]);
  const moves = await equityMovements(
    Z,
    await corpChart(Z, []),
    ['Shareholder Distributions'],
    { fromDate: '2025-01-01', toDate: '2025-12-31' }
  );
  t.deepEqual(
    moves.map((m) => [m.party, m.kind, m.amount, m.settledBy ?? null]),
    [
      [
        A_,
        'cash',
        '1800.00',
        { cash: '1800.00', property: '0.00', open: '0.00' },
      ],
      [
        R_,
        'cash',
        '1200.00',
        { cash: '0.00', property: '0.00', open: '1200.00' },
      ],
    ],
    'each shareholder’s row takes its own payable row (not 1,080 paid + 720 open each)'
  );
  t.deepEqual(unsummed(moves), [], 'each settledBy adds up');
  t.end();
});

test('#102 part 2 (r139b; Product/UX r138c S4, verifier-2 r138 S4-2): each M-2 item names the other side and the remark; a reversal on line 3 is said; the CSV item rows under a header', async (t) => {
  const Q = await company('Synthetic Remarks Corp', 'c-corp');
  await own(Q, 'Dividends Payable', 'Current Liabilities');
  const reParent = (await Q.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Q, 'Retained Earnings - Appropriated', reParent);
  await post(Q, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(Q, '2025-04-01', [
    ['Dividends Paid', 6000, 0],
    ['Cash', 0, 6000],
  ]);
  await post(Q, '2025-05-01', [
    ['Cash', 1000, 0],
    ['Dividends Paid', 0, 1000],
  ]);
  await post(Q, '2025-07-01', [
    ['Dividends Paid', 2000, 0],
    ['Dividends Payable', 0, 2000],
  ]);
  await post(Q, '2025-08-01', [
    ['Dividends Payable', 2000, 0],
    ['Cash', 0, 2000],
  ]);
  // Line 3 too, but nothing came back in: no note.
  await post(Q, '2025-09-01', [
    ['Retained Earnings - Appropriated', 500, 0],
    ['Retained Earnings', 0, 500],
  ]);
  const r = await summary(Q);
  const csv = (
    (
      await invokeAgentTool(Q, 'get_form_1120_summary', {
        taxYear: '2025',
        format: 'csv',
      })
    ).result as Any
  ).csv as string;
  const back =
    'Other increase: cash or property back into retained earnings, such as a distribution returned or reversed. A preparer may net a reversal against line 5 instead.';
  t.deepEqual(
    [
      r.scheduleM2.items.map((x: Any) => [
        x.line,
        x.date,
        x.amount,
        x.against,
        x.remark,
        x.note,
        x.settledBy ?? null,
      ]),
      csv.split('\n').filter((l) => l.startsWith('scheduleM2-item')),
    ],
    [
      [
        [
          '5a',
          '2025-04-01',
          '6000.00',
          ['Cash'],
          'synthetic Journal Entry 2025-04-01',
          null,
          null,
        ],
        [
          '3',
          '2025-05-01',
          '1000.00',
          ['Cash'],
          'synthetic Journal Entry 2025-05-01',
          back,
          null,
        ],
        [
          '5a',
          '2025-07-01',
          '2000.00',
          ['Dividends Payable'],
          'synthetic Journal Entry 2025-07-01',
          null,
          { cash: '2000.00', property: '0.00', open: '0.00' },
        ],
        [
          '3',
          '2025-09-01',
          '500.00',
          ['Retained Earnings - Appropriated'],
          'synthetic Journal Entry 2025-09-01',
          null,
          null,
        ],
      ],
      [
        'scheduleM2-item,line,date,account,amount,reference,against,remark,note',
        `scheduleM2-item,5a,2025-04-01,Dividends Paid,6000.00,${r.scheduleM2.items[0].referenceName},Cash,synthetic Journal Entry 2025-04-01,`,
        `scheduleM2-item,3,2025-05-01,Dividends Paid,1000.00,${r.scheduleM2.items[1].referenceName},Cash,synthetic Journal Entry 2025-05-01,"${back}"`,
        `scheduleM2-item,5a,2025-07-01,Dividends Paid,2000.00,${r.scheduleM2.items[2].referenceName},Dividends Payable,synthetic Journal Entry 2025-07-01,`,
        `scheduleM2-item,3,2025-09-01,Retained Earnings,500.00,${r.scheduleM2.items[3].referenceName},Retained Earnings - Appropriated,synthetic Journal Entry 2025-09-01,`,
      ],
    ],
    'against, remark, the line-3 note, settledBy through the payable; the CSV header row'
  );
  t.end();
});

test('#102 part 2 (r139d; verifier-2 r139 S2-1, Product/UX r139b S3): a payable pays last year’s tax first, listed apart; tax paid straight to the expense is named with the way out', async (t) => {
  const I = await company('Synthetic Payable Tax Corp', 'c-corp');
  await own(I, 'Income Tax Payable', 'Current Liabilities');
  await own(I, 'Federal Income Tax Expense', 'Indirect Expenses');
  await post(
    I,
    '2025-01-01',
    [
      ['Cash', 50000, 0],
      ['Income Tax Payable', 0, 4000],
      ['Retained Earnings', 0, 46000],
    ],
    'Opening Entry'
  );
  const pay = (date: string, account: string, amount: number) =>
    post(I, date, [
      [account, amount, 0],
      ['Cash', 0, amount],
    ]);
  await pay('2025-04-15', 'Income Tax Payable', 4000); // 2024’s balance due
  await pay('2025-04-15', 'Income Tax Payable', 2000);
  await pay('2025-06-16', 'Income Tax Payable', 2000);
  await pay('2025-09-15', 'Federal Income Tax Expense', 2000);
  await post(I, '2025-12-31', [
    ['Federal Income Tax Expense', 9000, 0],
    ['Income Tax Payable', 0, 9000],
  ]);
  const et = (await summary(I)).estimatedTax;
  const ref = et.paidToExpense[0]?.references[0];
  t.deepEqual(
    [
      et.accounts.map((a: Any) => [a.account, a.by]),
      et.earlierYear.payments.map((p: Any) => [p.date, p.amount]),
      et.earlierYear.total,
      et.payments.map((p: Any) => [p.date, p.amount, p.installment]),
      et.installments.map((i: Any) => [i.installment, i.paid]),
      et.total,
      et.paidToExpense.map((e: Any) => [e.account, e.amount, e.note]),
      et.note,
    ],
    [
      [['Income Tax Payable', 'name']],
      [['2025-04-15', '4000.00']],
      '4000.00',
      [
        ['2025-04-15', '2000.00', 1],
        ['2025-06-16', '2000.00', 2],
      ],
      [
        [1, '2000.00'],
        [2, '2000.00'],
        [3, '0.00'],
        [4, '0.00'],
      ],
      '4000.00',
      [
        [
          'Federal Income Tax Expense',
          '2000.00',
          `Federal Income Tax Expense (an expense) was paid 2,000.00 out of cash or bank (${ref}): a payment booked to the expense isn’t read as an estimated tax payment. Move it to an asset account such as Prepaid Federal Income Tax, or your preparer enters it.`,
        ],
      ],
      `The year’s payments into Income Tax Payable out of cash or bank, for Schedule J line 14. Each installment is due by the 15th of the tax year’s 4th, 6th, 9th and 12th months, moved past a weekend or legal holiday to the next business day (the due date shown). Whether installments were required and on time (Form 2220) is the preparer’s. 4,000.00 paid this year settled what Income Tax Payable owed at the year’s start, an earlier year’s tax: not this year’s estimated tax, listed apart.`,
    ],
    'line 14 is 4,000 (not 8,000): 2024’s 4,000 paid first and listed apart; the 2,000 paid to the expense named, its sentence on the item, not in the note (core2 r151)'
  );
  const csv = (
    (
      await invokeAgentTool(I, 'get_form_1120_summary', {
        taxYear: '2025',
        format: 'csv',
      })
    ).result as Any
  ).csv as string;
  const rows = csv.split('\n').filter((l) => l.startsWith('estimatedTax'));
  t.deepEqual(
    [
      rows[0],
      rows[1].startsWith(
        'estimatedTax,"Schedule J, line 14",4000.00,"The year’s payments'
      ),
      rows.slice(2, 4),
      rows
        .filter((l) => l.startsWith('estimatedTax-payment'))
        .map((l) => l.split(',').slice(0, 5).join(',')),
    ],
    [
      'estimatedTax,line,total,note',
      true,
      [
        'estimatedTax-installment,installment,printed,due,paid',
        'estimatedTax-installment,1,2025-04-15,2025-04-15,2000.00',
      ],
      [
        'estimatedTax-payment,date,account,amount,installment',
        'estimatedTax-payment,2025-04-15,Income Tax Payable,2000.00,1',
        'estimatedTax-payment,2025-06-16,Income Tax Payable,2000.00,2',
        'estimatedTax-payment,2025-04-15,Income Tax Payable,4000.00,an earlier year’s tax',
        'estimatedTax-payment,2025-09-15,Federal Income Tax Expense,2000.00,paid to the expense: not read',
      ],
    ],
    'the CSV: line 14’s total and note, the installments, each payment by what it is'
  );
  t.end();
});

test('#102 part 2 (r139e, lead): GET /api/view/form-1120-summary, as Schedule C’s: the owner reads it (JSON, CSV); the agent key 403; no key 401', async (t) => {
  const OWNER = 'test-approver-token-form1120-view-0123456789abcdef';
  const AGENT = 'test-agent-token-form1120-view-0123456789abcdef';
  const was = {
    approver: process.env.PACIOLI_APPROVER_TOKEN,
    agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  };
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const view = (
    f: Fyo,
    query: Record<string, string>,
    token: string | null = OWNER
  ) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'form-1120-summary',
        query,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      } as Any,
      { getFyo: () => f } as Any
    ) as Promise<{ status?: number; payload: Any }>;
  try {
    const json = await view(A, { taxYear: '2025' });
    const csv = await view(A, { taxYear: '2025', format: 'csv' });
    const tool = await summary(A);
    const agent = await view(A, { taxYear: '2025' }, AGENT);
    const none = await view(A, { taxYear: '2025' }, null);
    const bad = await view(A, { taxYear: '25' });
    const sole = await view(P, { taxYear: '2025' });
    t.deepEqual(
      [
        [json.status ?? 200, csv.status ?? 200],
        json.payload.form1120.page1,
        json.payload.form1120.scheduleM1.tie,
        String(csv.payload.form1120.csv).split('\n')[0],
        [agent.status, agent.payload.code],
        none.status,
        [bad.status, bad.payload.details?.field],
        [sole.status, sole.payload.details?.reason],
        (VIEW_ROUTES as readonly string[]).includes('form-1120-summary'),
        VIEWER_VIEWS.has('form-1120-summary'),
      ],
      [
        [200, 200],
        tool.page1,
        tool.scheduleM1.tie,
        String(
          (
            (
              await invokeAgentTool(A, 'get_form_1120_summary', {
                taxYear: '2025',
                format: 'csv',
              })
            ).result as Any
          ).csv
        ).split('\n')[0],
        [403, 'FORBIDDEN'],
        401,
        [400, 'taxYear'],
        [422, 'FORM_1120_NOT_A_C_CORPORATION'],
        true,
        true,
      ],
      'the tool’s answer under form1120; refusals as the tool’s; a viewer reads it too'
    );
  } finally {
    if (was.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = was.approver;
    if (was.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    else process.env.PACIOLI_AGENT_TOOL_TOKEN = was.agent;
  }
  t.end();
});

test('#102 part 2 (r139b, verifier-2 r138 S4-1): total assets of exactly 10,000,000 take Schedule M-3; one cent less, M-1', async (t) => {
  const X = await company('Synthetic Ten Million Corp', 'c-corp');
  await own(X, 'Office Supplies', 'Indirect Expenses');
  await post(X, '2025-01-02', [
    ['Cash', 10000000, 0],
    ['Sales', 0, 10000000],
  ]);
  const at = async () => {
    const r = await summary(X);
    return [
      lFigures(r).filter((l: Any) => l[0] === '15'),
      [r.schedules.M1, r.schedules.M3],
      r.scheduleM1.state,
    ];
  };
  const exactly = await at();
  await post(X, '2025-12-30', [
    ['Office Supplies', 0.01, 0],
    ['Cash', 0, 0.01],
  ]);
  t.deepEqual(
    [exactly, await at()],
    [
      [[['15', '0.00', '10000000.00']], ['M3Instead', 'required'], 'M3Instead'],
      [[['15', '0.00', '9999999.99']], ['required', 'notRequired'], 'required'],
    ],
    '10,000,000 or more: M-3 [I-1120 (2025), Schedule M-3]'
  );
  t.end();
});

test('#102 part 2 (r139b): estimated tax payments for Schedule J line 14, by installment; the account by name or the company’s', async (t) => {
  const E = await company('Synthetic Estimates Corp', 'c-corp');
  await own(E, 'Prepaid Federal Income Tax', 'Current Assets');
  await own(E, 'Income Tax Deposits', 'Current Assets');
  await own(E, 'State Income Tax Payable', 'Current Liabilities');
  // The payroll pack's withholding liability: what employees owe, not
  // the corporation's own tax.
  await own(E, 'Federal Income Tax Withheld', 'Current Liabilities');
  // Named "estimated tax", but the state's: not Schedule J line 14.
  await own(E, 'Estimated Tax - State', 'Current Assets');
  await own(E, 'Federal Income Tax Expense', 'Indirect Expenses');
  const pay = (date: string, account: string, amount: number) =>
    post(E, date, [
      [account, amount, 0],
      ['Cash', 0, amount],
    ]);
  await post(E, '2025-01-02', [
    ['Cash', 100000, 0],
    ['Sales', 0, 100000],
  ]);
  await pay('2025-04-15', 'Prepaid Federal Income Tax', 5000);
  await pay('2025-06-16', 'Prepaid Federal Income Tax', 5000);
  await pay('2025-12-15', 'Prepaid Federal Income Tax', 5000);
  await pay('2026-01-15', 'Prepaid Federal Income Tax', 3000);
  await pay('2025-11-01', 'Income Tax Deposits', 700);
  await pay('2025-05-01', 'Federal Income Tax Withheld', 400);
  await pay('2025-06-10', 'Estimated Tax - State', 900);
  // Not payments: a reclass from another liability, and the accrual.
  await post(E, '2025-08-01', [
    ['Prepaid Federal Income Tax', 100, 0],
    ['State Income Tax Payable', 0, 100],
  ]);
  await post(E, '2025-12-31', [
    ['Federal Income Tax Expense', 15100, 0],
    ['Prepaid Federal Income Tax', 0, 15100],
  ]);
  const et = async () => (await summary(E)).estimatedTax;
  const set = async (account: string, estimatedTax: boolean | null) =>
    (
      await invokeAgentTool(E, 'set_account_form_1120_line', {
        idempotencyKey: `form1120-key-${++seq}`,
        agentId: 'f1120-agent',
        reason: 'form 1120 test',
        account,
        estimatedTax,
      })
    ).result as Any;
  const shape = (x: Any) => [
    x.accounts.map((a: Any) => [a.account, a.by]),
    x.payments.map((p: Any) => [p.date, p.account, p.amount, p.installment]),
    x.installments.map((i: Any) => [i.installment, i.printed, i.due, i.paid]),
    x.total,
  ];
  const byName = shape(await et());
  const on = await set('Income Tax Deposits', true);
  const both = shape(await et());
  const off = await set('Prepaid Federal Income Tax', false);
  const deposits = shape(await et());
  await set('Prepaid Federal Income Tax', null);
  await set('Income Tax Deposits', null);
  const none = await summary(S);
  t.deepEqual(
    [
      byName,
      [on.changed, on.after.estimatedTax, on.after.line],
      both[3],
      [off.after.estimatedTax, deposits],
      shape(await et()),
      [none.estimatedTax.accounts, none.estimatedTax.note],
      [
        installmentDues('2025-01-01', usLegalHolidays),
        installmentDues('2025-07-01', usLegalHolidays),
        installmentDues('2022-01-01', (y) =>
          y === 2022 ? ['2022-04-15'] : null
        ),
        installmentDues('2027-01-01', usLegalHolidays),
      ].map((ds) => ds.map((d) => [d.printed, d.due, d.holidaysKnown])),
    ],
    [
      [
        [['Prepaid Federal Income Tax', 'name']],
        [
          ['2025-04-15', 'Prepaid Federal Income Tax', '5000.00', 1],
          ['2025-06-16', 'Prepaid Federal Income Tax', '5000.00', 2],
          ['2025-12-15', 'Prepaid Federal Income Tax', '5000.00', 4],
        ],
        [
          [1, '2025-04-15', '2025-04-15', '5000.00'],
          [2, '2025-06-15', '2025-06-16', '5000.00'],
          [3, '2025-09-15', '2025-09-15', '0.00'],
          [4, '2025-12-15', '2025-12-15', '5000.00'],
        ],
        '15000.00',
      ],
      [true, { own: 'yes', holds: true, by: 'company' }, '6'],
      '15700.00',
      [
        { own: 'no', holds: false, by: 'company' },
        [
          [['Income Tax Deposits', 'company']],
          [['2025-11-01', 'Income Tax Deposits', '700.00', 4]],
          [
            [1, '2025-04-15', '2025-04-15', '0.00'],
            [2, '2025-06-15', '2025-06-16', '0.00'],
            [3, '2025-09-15', '2025-09-15', '0.00'],
            [4, '2025-12-15', '2025-12-15', '700.00'],
          ],
          '700.00',
        ],
      ],
      byName,
      [
        [],
        'No account holds the federal income tax payments yet: set the account that holds them. Pacioli doesn’t guess.',
      ],
      [
        [
          ['2025-04-15', '2025-04-15', true],
          ['2025-06-15', '2025-06-16', true],
          ['2025-09-15', '2025-09-15', true],
          ['2025-12-15', '2025-12-15', true],
        ],
        [
          ['2025-10-15', '2025-10-15', true],
          ['2025-12-15', '2025-12-15', true],
          ['2026-03-15', '2026-03-16', true],
          ['2026-06-15', '2026-06-15', true],
        ],
        // Emancipation Day observed on Friday 2022-04-15: Monday 04-18.
        [
          ['2022-04-15', '2022-04-18', true],
          ['2022-06-15', '2022-06-15', true],
          ['2022-09-15', '2022-09-15', true],
          ['2022-12-15', '2022-12-15', true],
        ],
        // A year without the holiday table: weekends only, and said.
        [
          ['2027-04-15', '2027-04-15', false],
          ['2027-06-15', '2027-06-15', false],
          ['2027-09-15', '2027-09-15', false],
          ['2027-12-15', '2027-12-15', false],
        ],
      ],
    ],
    'by name; 06-16 is the 2nd installment’s (06-15 a Sunday); next year’s and non-cash debits left out; the company’s yes and no; none: never guessed'
  );
  t.deepEqual(
    [
      await refusal(set('Federal Income Tax Expense', true)),
      await refusal(
        invokeAgentTool(E, 'set_account_form_1120_line', {
          idempotencyKey: `form1120-key-${++seq}`,
          agentId: 'f1120-agent',
          reason: 'form 1120 test',
          account: 'Cash',
        })
      ),
    ],
    [
      [
        'VALIDATION_ERROR',
        'estimatedTax',
        'estimatedTax: the federal income tax payments are held on an asset or liability account; "Federal Income Tax Expense" is an expense account. A payment booked to an expense isn’t read as an estimated tax payment: move it to an asset account such as Prepaid Federal Income Tax and set that one, or your preparer enters it.',
      ],
      ['VALIDATION_ERROR', 'line', 'line: give line, estimatedTax, or both'],
    ],
    'estimatedTax on an expense account, and a call with neither, refused'
  );
  t.end();
});

test('#102 part 2 (r140 S2; agent-dev r206, tools-dev’s report): a dividend declared and paid in one entry is cash, nothing open; part paid in the entry, the rest by what settled it', async (t) => {
  const O = await company('Synthetic One Entry Corp', 'c-corp');
  await own(O, 'Dividends Payable', 'Current Liabilities');
  await own(O, 'Land', 'Fixed Assets');
  const B_ = 'Blair (synthetic)';
  await O.doc.getNewDoc(ModelNameEnum.Party, { name: B_, role: 'Both' }).sync();
  await post(O, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Land', 5000, 0],
    ['Sales', 0, 55000],
  ]);
  await post(O, '2025-06-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 1000, B_],
    ['Dividends Payable', 1000, 0, B_],
    ['Cash', 0, 1000],
  ]);
  // 400 paid in the entry; the 600 left is paid in land later.
  await post(O, '2025-07-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 1000, B_],
    ['Dividends Payable', 400, 0, B_],
    ['Cash', 0, 400],
  ]);
  await post(O, '2025-08-01', [
    ['Dividends Payable', 600, 0, B_],
    ['Land', 0, 600],
  ]);
  const r = await summary(O);
  t.deepEqual(
    [
      r.scheduleM2.items.map((m: Any) => [
        m.line,
        m.date,
        m.amount,
        m.settledBy ?? null,
      ]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      r.scheduleM2.paidFromLastYear.total,
    ],
    [
      [
        ['5a', '2025-06-01', '1000.00', null],
        ['5a', '2025-07-01', '400.00', null],
        [
          '5c',
          '2025-07-01',
          '600.00',
          { cash: '0.00', property: '600.00', open: '0.00' },
        ],
      ],
      [
        ['5a', '1400.00'],
        ['5c', '600.00'],
      ],
      '0.00',
    ],
    'declared and paid at once: 1,000 cash on 5a (not 500 + 500 open); the 07-01 entry: 400 cash, the 600 through the payable paid in land (5c)'
  );
  t.deepEqual(unsummed(r.scheduleM2.items), [], 'each settledBy adds up');
  // The shared C on an S corporation (tools-dev pins the 1120-S’s 16d).
  const Z = await company('Synthetic One Entry S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  await own(Z, 'Distributions Payable', 'Current Liabilities');
  await Z.doc.getNewDoc(ModelNameEnum.Party, { name: B_, role: 'Both' }).sync();
  await post(Z, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(Z, '2025-06-01', [
    ['Shareholder Distributions', 1000, 0],
    ['Distributions Payable', 0, 1000, B_],
    ['Distributions Payable', 1000, 0, B_],
    ['Cash', 0, 1000],
  ]);
  const moves = await equityMovements(
    Z,
    await corpChart(Z, []),
    ['Shareholder Distributions'],
    { fromDate: '2025-01-01', toDate: '2025-12-31' }
  );
  t.deepEqual(
    moves.map((m) => [m.date, m.kind, m.amount, m.settledBy ?? null]),
    [['2025-06-01', 'cash', '1000.00', null]],
    'the S corporation’s one-entry distribution: 1,000 cash, nothing declared and open'
  );
  t.end();
});

test('#102 part 2 (r140; verifier-2 r139e S4-1): a receivable settling a dividend payable counts as cash', async (t) => {
  const X = await company('Synthetic Receivable Corp', 'c-corp');
  await own(X, 'Dividends Payable', 'Current Liabilities');
  const A_ = 'Alex (synthetic)';
  await X.doc.getNewDoc(ModelNameEnum.Party, { name: A_, role: 'Both' }).sync();
  await post(X, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  // Alex owed the company 1,000; the dividend is set off against it.
  await post(X, '2025-03-01', [
    ['Debtors', 1000, 0, A_],
    ['Cash', 0, 1000],
  ]);
  await post(X, '2025-12-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 1000, A_],
  ]);
  await post(X, '2025-12-15', [
    ['Dividends Payable', 1000, 0, A_],
    ['Debtors', 0, 1000, A_],
  ]);
  const r = await summary(X);
  t.deepEqual(
    [
      r.scheduleM2.items.map((m: Any) => [
        m.line,
        m.amount,
        m.settledBy ?? null,
      ]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
    ],
    [
      [['5a', '1000.00', { cash: '1000.00', property: '0.00', open: '0.00' }]],
      [
        ['5a', '1000.00'],
        ['5c', '0.00'],
      ],
    ],
    'settled against Alex’s receivable: cash (5a), not property'
  );
  t.deepEqual(unsummed(r.scheduleM2.items), [], 'each settledBy adds up');
  t.end();
});

test('#102 part 2 (r141; verifier-2 r140 S3-1/S3-2): a declaring entry that also pays an earlier declaration, or another party’s, pays it; cash given in the entry counts in settledBy', async (t) => {
  const Y = await company('Synthetic Pay Ahead Corp', 'c-corp');
  await own(Y, 'Dividends Payable', 'Current Liabilities');
  await own(Y, 'Land', 'Fixed Assets');
  const A_ = 'Alex (synthetic)';
  const B_ = 'Blair (synthetic)';
  const J_ = 'Jordan (synthetic)';
  for (const name of [A_, B_, J_])
    await Y.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(Y, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Land', 5000, 0],
    ['Sales', 0, 55000],
  ]);
  await post(Y, '2025-03-01', [
    ['Dividends Paid', 500, 0],
    ['Dividends Payable', 0, 500, B_],
  ]);
  await post(Y, '2025-03-05', [
    ['Dividends Paid', 700, 0],
    ['Dividends Payable', 0, 700, A_],
  ]);
  // S3-1: declare B’s Q2 and pay Q1 + Q2 at once.
  await post(Y, '2025-06-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 1000, B_],
    ['Dividends Payable', 1500, 0, B_],
    ['Cash', 0, 1500],
  ]);
  // S3-2: declare B’s 1,000 (unpaid) and pay Alex’s 700 in the same entry.
  await post(Y, '2025-07-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 1000, B_],
    ['Dividends Payable', 700, 0, A_],
    ['Cash', 0, 700],
  ]);
  // Part cash in the entry, part declared and still owed.
  await post(Y, '2025-08-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 600, A_],
    ['Cash', 0, 400],
  ]);
  // Part land in the entry, the rest declared and paid in land later.
  await post(Y, '2025-09-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 600, J_],
    ['Land', 0, 400],
  ]);
  await post(Y, '2025-09-15', [
    ['Dividends Payable', 600, 0, J_],
    ['Land', 0, 600],
  ]);
  const r = await summary(Y);
  t.deepEqual(
    [
      r.scheduleM2.items.map((m: Any) => [
        m.line,
        m.date,
        m.amount,
        m.settledBy ?? null,
      ]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      unsummed(r.scheduleM2.items),
    ],
    [
      [
        [
          '5a',
          '2025-03-01',
          '500.00',
          { cash: '500.00', property: '0.00', open: '0.00' },
        ],
        [
          '5a',
          '2025-03-05',
          '700.00',
          { cash: '700.00', property: '0.00', open: '0.00' },
        ],
        ['5a', '2025-06-01', '1000.00', null],
        [
          '5a',
          '2025-07-01',
          '1000.00',
          { cash: '0.00', property: '0.00', open: '1000.00' },
        ],
        [
          '5a',
          '2025-08-01',
          '1000.00',
          { cash: '400.00', property: '0.00', open: '600.00' },
        ],
        [
          '5c',
          '2025-09-01',
          '1000.00',
          { cash: '0.00', property: '1000.00', open: '0.00' },
        ],
      ],
      [
        ['5a', '4200.00'],
        ['5c', '1000.00'],
      ],
      [],
    ],
    'B’s 03-01 paid by the 06-01 excess (not open); Alex’s 700 paid in B’s 07-01 entry (B’s 1,000 open, not 588.24); 08-01: 400 cash + 600 open = 1,000; 09-01: 400 land in the entry + 600 land later = 1,000 property'
  );
  // The shared C on an S corporation (tools-dev pins the 1120-S’s 16d).
  const Z = await company('Synthetic Pay Ahead S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  await own(Z, 'Distributions Payable', 'Current Liabilities');
  for (const name of [A_, B_])
    await Z.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(Z, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(Z, '2025-03-01', [
    ['Shareholder Distributions', 500, 0],
    ['Distributions Payable', 0, 500, B_],
  ]);
  await post(Z, '2025-03-05', [
    ['Shareholder Distributions', 700, 0],
    ['Distributions Payable', 0, 700, A_],
  ]);
  await post(Z, '2025-06-01', [
    ['Shareholder Distributions', 1000, 0],
    ['Distributions Payable', 0, 1000, B_],
    ['Distributions Payable', 1500, 0, B_],
    ['Cash', 0, 1500],
  ]);
  await post(Z, '2025-07-01', [
    ['Shareholder Distributions', 1000, 0],
    ['Distributions Payable', 0, 1000, B_],
    ['Distributions Payable', 700, 0, A_],
    ['Cash', 0, 700],
  ]);
  const moves = await equityMovements(
    Z,
    await corpChart(Z, []),
    ['Shareholder Distributions'],
    { fromDate: '2025-01-01', toDate: '2025-12-31' }
  );
  t.deepEqual(
    [
      moves.map((m) => [m.date, m.kind, m.amount, m.settledBy?.open ?? null]),
      unsummed(moves),
    ],
    [
      [
        ['2025-03-01', 'cash', '500.00', '0.00'],
        ['2025-03-05', 'cash', '700.00', '0.00'],
        ['2025-06-01', 'cash', '1000.00', null],
        ['2025-07-01', 'cash', '1000.00', '1000.00'],
      ],
      [],
    ],
    'the S corporation: open only B’s 07-01 1,000; each settledBy adds up'
  );
  t.end();
});

test('#102 part 2 (r145; Product/UX on tools r159, S2-2): payable lines that add up to the distribution are taken as written: a supplier’s credit, a cash expense or a shareholder loan in the declaring entry isn’t apportioned in', async (t) => {
  const SUP = 'Harbor Supplies (synthetic)';
  const R_ = 'Riley (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string, loan: string) => {
    await own(f, payable, 'Current Liabilities');
    await own(f, loan, 'Current Liabilities');
    await own(f, 'Due to Owners (synthetic)', 'Current Liabilities');
    await own(f, 'Office Supplies (synthetic)', 'Indirect Expenses');
    await own(f, 'Land', 'Fixed Assets');
    await f.doc
      .getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' })
      .sync();
    await f.doc
      .getNewDoc(ModelNameEnum.Party, { name: SUP, role: 'Supplier' })
      .sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Land', 5000, 0],
      ['Sales', 0, 55000],
    ]);
    // The supplier case: 1,000 to Riley, 200 of supplies on credit.
    await post(f, '2025-08-01', [
      [dist, 1000, 0],
      ['Office Supplies (synthetic)', 200, 0],
      [payable, 0, 1000, R_],
      ['Creditors', 0, 200, SUP],
    ]);
    // A cash expense in the same entry.
    await post(f, '2025-09-01', [
      [dist, 1000, 0],
      [payable, 0, 1000, R_],
      ['Office Supplies (synthetic)', 200, 0],
      ['Cash', 0, 200],
    ]);
    // A land sale for cash in the same entry (the entry’s own property).
    await post(f, '2025-09-15', [
      [dist, 1000, 0],
      [payable, 0, 1000, R_],
      ['Cash', 200, 0],
      ['Land', 0, 200],
    ]);
    // A shareholder loan (no type, not named for distributions) beside it.
    await post(f, '2025-10-01', [
      [dist, 1000, 0],
      ['Cash', 300, 0],
      [payable, 0, 1000, R_],
      [loan, 0, 300, R_],
    ]);
    // Declared to a payable not named for distributions, beside a supplier.
    await post(f, '2025-11-01', [
      [dist, 1000, 0],
      ['Office Supplies (synthetic)', 200, 0],
      ['Due to Owners (synthetic)', 0, 1000, R_],
      ['Creditors', 0, 200, SUP],
    ]);
    await post(f, '2025-12-21', [
      ['Due to Owners (synthetic)', 1000, 0, R_],
      ['Cash', 0, 1000],
    ]);
    await post(f, '2025-12-20', [
      [payable, 4000, 0, R_],
      ['Cash', 0, 4000],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const Q = await company('Synthetic Supplier Credit Corp', 'c-corp');
  const moves = await run(
    Q,
    'Dividends Paid',
    'Dividends Payable',
    'Loan from Shareholder (synthetic)'
  );
  const r = await summary(Q);
  const paid = { cash: '1000.00', property: '0.00', open: '0.00' };
  t.deepEqual(
    [
      moves.map((m) => [m.date, m.kind, m.amount, m.settledBy ?? null]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      unsummed(r.scheduleM2.items),
    ],
    [
      [
        ['2025-08-01', 'cash', '1000.00', paid],
        ['2025-09-01', 'cash', '1000.00', paid],
        ['2025-09-15', 'cash', '1000.00', paid],
        ['2025-10-01', 'cash', '1000.00', paid],
        ['2025-11-01', 'cash', '1000.00', paid],
      ],
      [
        ['5a', '5000.00'],
        ['5c', '0.00'],
      ],
      [],
    ],
    'each 1,000 settled in cash by Riley’s 12-20 payment: not 833.33 + 166.67 open (the supplier’s credit), not split with the cash expense, the land sold or the loan; 11-01 on Due to Owners (no type) beside the supplier'
  );
  // The same on an S corporation (tools-dev pins the 1120-S’s 16d).
  const Z = await company('Synthetic Supplier Credit S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  const zm = await run(
    Z,
    'Shareholder Distributions',
    'Distributions Payable',
    'Loan from Shareholder (synthetic)'
  );
  t.deepEqual(
    zm.map((m) => [m.date, m.kind, m.amount, m.settledBy ?? null]),
    [
      ['2025-08-01', 'cash', '1000.00', paid],
      ['2025-09-01', 'cash', '1000.00', paid],
      ['2025-09-15', 'cash', '1000.00', paid],
      ['2025-10-01', 'cash', '1000.00', paid],
      ['2025-11-01', 'cash', '1000.00', paid],
    ],
    'the S corporation: 5,000 made, none open'
  );
  t.end();
});

test('#102 part 2 (r153; verifier-2’s r150 S3-1, Product/UX’s answer (A)): paid beyond in one year, declared the next, counted once', async (t) => {
  const R_ = 'Riley (synthetic)';
  const B_ = 'Blair (synthetic)';
  const J_ = 'Jordan (synthetic)';
  const C_ = 'Casey (synthetic)';
  const A_ = 'Alex (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string) => {
    await own(f, payable, 'Current Liabilities');
    for (const name of [R_, B_, J_, C_, A_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // 2025: each paid 1,000 with nothing declared.
    for (const p of [R_, B_, J_, C_])
      await post(f, '2025-12-20', [
        [payable, 1000, 0, p],
        ['Cash', 0, 1000],
      ]);
    // 2026: (1) Riley 1,000 declared; (2) Blair 1,500, 500 paid 02-01;
    // (3) Jordan 600 (400 stays carried); (4) Alex 1,000 (Casey's debit
    // untouched).
    for (const [p, x] of [
      [R_, 1000],
      [B_, 1500],
      [J_, 600],
      [A_, 1000],
    ] as [string, number][])
      await post(f, '2026-01-15', [
        [dist, x, 0],
        [payable, 0, x, p],
      ]);
    await post(f, '2026-02-01', [
      [payable, 500, 0, B_],
      ['Cash', 0, 500],
    ]);
    const chart = await corpChart(f, []);
    const show = (moves: Any[]) =>
      moves.map((m) => [
        m.date,
        m.party,
        m.kind,
        m.amount,
        m.paidBeyond ?? false,
        (m.countedEarlier ?? []).map((e: Any) => [e.date, e.amount, e.kind]),
        m.settledBy ?? null,
      ]);
    return [
      show(
        await equityMovements(f, chart, [dist], {
          fromDate: '2025-01-01',
          toDate: '2025-12-31',
        })
      ),
      show(
        await equityMovements(f, chart, [dist], {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
        })
      ),
    ];
  };
  const paid = (c: string, o = '0.00') => ({
    cash: c,
    property: '0.00',
    open: o,
  });
  const want = [
    [R_, B_, J_, C_].map((p) => [
      '2025-12-20',
      p,
      'cash',
      '1000.00',
      true,
      [],
      paid('1000.00'),
    ]),
    [
      [
        '2026-01-15',
        R_,
        'earlier',
        '1000.00',
        false,
        [['2025-12-20', '1000.00', 'cash']],
        null,
      ],
      [
        '2026-01-15',
        B_,
        'earlier',
        '1000.00',
        false,
        [['2025-12-20', '1000.00', 'cash']],
        null,
      ],
      ['2026-01-15', B_, 'cash', '500.00', false, [], paid('500.00')],
      [
        '2026-01-15',
        J_,
        'earlier',
        '600.00',
        false,
        [['2025-12-20', '600.00', 'cash']],
        null,
      ],
      ['2026-01-15', A_, 'cash', '1000.00', false, [], paid('0.00', '1000.00')],
    ],
  ];
  const Q = await company('Synthetic Paid Then Declared Corp', 'c-corp');
  t.deepEqual(
    await run(Q, 'Dividends Paid', 'Dividends Payable'),
    want,
    '2025 counts each paid; 2026: Riley’s 1,000 earlier (not counted), Blair 1,000 earlier + 500 as usual, Jordan 600 earlier (400 stays), Alex’s open 1,000 (Casey’s debit untouched)'
  );
  const Z = await company('Synthetic Paid Then Declared S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    await run(Z, 'Shareholder Distributions', 'Distributions Payable'),
    want,
    'the S corporation the same'
  );
  t.end();
});

test('#102 part 2 (r153): the Form 1120 says it: the tie in the year paid, the item and the tie in the year declared', async (t) => {
  const R_ = 'Riley (synthetic)';
  const P = 'Dividends Payable';
  // The year paid (calendar 2025).
  const Q = await company('Synthetic Paid Beyond Tie Corp', 'c-corp');
  await own(Q, P, 'Current Liabilities');
  await Q.doc.getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' }).sync();
  await post(Q, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  t.equal(
    (await summary(Q)).scheduleM2.tie.note,
    'Line 8 is Schedule L line 25 at the year’s end. A difference is shown, never forced.',
    'r154: nothing named, the opener as before'
  );
  await post(Q, '2025-12-20', [
    [P, 1000, 0, R_],
    ['Cash', 0, 1000],
  ]);
  const r = await summary(Q);
  const paidRef = r.scheduleM2.items.find(
    (i: Any) => i.date === '2025-12-20'
  ).referenceName;
  t.deepEqual(
    [r.scheduleM2.tie.difference, r.scheduleM2.tie.note],
    [
      '-1000.00',
      `Line 8 should equal Schedule L line 25 at the year’s end; a difference is shown, never forced. Line 8 is 1,000.00 less than Schedule L line 25: 1,000.00 paid from dividends payables beyond what was declared (${paidRef}) is counted in line 5a; the books' retained earnings fall only when it's declared.`,
    ],
    'the year paid: line 8 is 1,000.00 less, named'
  );
  t.ok(
    r.scheduleM2.tie.reasons[0].startsWith('1,000.00 paid from dividends'),
    'r157 (Product/UX’s r156 S4): reasons[0] gives the cause, not the lead'
  );

  // The year declared: a July year, paid in tax year 2024, declared in 2025.
  const F = await company(
    'Synthetic July Declared Corp',
    'c-corp',
    '2025-07-01'
  );
  await own(F, P, 'Current Liabilities');
  await F.doc.getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' }).sync();
  await post(F, '2025-06-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(F, '2025-06-20', [
    [P, 1000, 0, R_],
    ['Cash', 0, 1000],
  ]);
  await post(F, '2025-08-01', [
    ['Dividends Paid', 1000, 0],
    [P, 0, 1000, R_],
  ]);
  const y = await summary(F);
  const item = y.scheduleM2.items.find((i: Any) => i.date === '2025-08-01');
  t.deepEqual(
    [
      item.line,
      item.counted,
      item.note,
      m2(y).filter((l: Any) => l[0] === '5a'),
      y.scheduleM2.tie.difference,
      y.scheduleM2.tie.note,
    ],
    [
      '5a',
      false,
      `${R_}: 1,000.00 declared 2025-08-01 was paid on 2025-06-20 and counted in 2024's line 5a: not counted again.`,
      [['5a', '0.00']],
      '0.00',
      `Line 8 is Schedule L line 25 at the year’s end. A difference is shown, never forced. The 1,000.00 carried in line 1 closes here: it was declared on 2025-08-01 (${item.referenceName}) and isn't counted again in line 5a.`,
    ],
    'the year declared: listed, not counted; r155: line 1 carried it, so line 8 ties and the closing sentence says so'
  );
  t.end();
});

test('#102 part 2 (r155; Product/UX’s (a)): M-2 line 1 continues last year’s line 8 after a payment beyond; the four cases on a July year', async (t) => {
  const R_ = 'Riley (synthetic)';
  const P = 'Dividends Payable';
  const jeOf = async (f: Fyo, day: string) =>
    (
      (await f.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { userRemark: `synthetic Journal Entry ${day}` },
      })) as Any[]
    )[0].name as string;
  /** A July year: 1,000 paid 2025-06-20 (tax year 2024), then `declare`d 08-01. */
  const books = async (name: string, paid: number, declare: number) => {
    const F = await company(name, 'c-corp', '2025-07-01');
    await own(F, P, 'Current Liabilities');
    await F.doc
      .getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' })
      .sync();
    await post(F, '2025-06-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    if (paid)
      await post(F, '2025-06-20', [
        [P, paid, 0, R_],
        ['Cash', 0, paid],
      ]);
    if (declare)
      await post(F, '2025-08-01', [
        ['Dividends Paid', declare, 0],
        [P, 0, declare, R_],
      ]);
    const y = await summary(F);
    const line1 = y.scheduleM2.lines.find((l: Any) => l.line === '1');
    return {
      F,
      y,
      got: [
        line1.amount,
        line1.note ?? null,
        m2(y).find((l: Any) => l[0] === '5a')[1],
        y.scheduleM2.tie.line8,
        y.scheduleM2.tie.difference,
        y.scheduleM2.tie.note,
        y.forThePreparer
          .filter((i: Any) => i.item === 'schedule-m2-line-1')
          .map((i: Any) => [i.line, i.amount, i.note]),
      ],
    };
  };
  const line1Note = (x: string, ref: string) =>
    `Line 1 is 2024's line 8, ${x} less than the books' retained earnings at the year's start (Schedule L line 25): ${x} paid in 2024 beyond what was declared (${ref}) was counted in 2024's line 5a, and the books' retained earnings fall only when it's declared.`;
  const preparer = (x: string) => [
    [
      'Schedule M-2, 1',
      x,
      "Line 1 is 2024's line 8 as Pacioli works it out from these books. If the 2024 return was filed with a different line 8, line 1 is the filed figure: the preparer's.",
    ],
  ];
  const tied =
    'Line 8 is Schedule L line 25 at the year’s end. A difference is shown, never forced.';
  const named =
    'Line 8 should equal Schedule L line 25 at the year’s end; a difference is shown, never forced.';

  // (1) declared the next year: line 1 carries 1,000; line 8 ties.
  const d1 = await books('Synthetic Carried Declared Corp', 1000, 1000);
  const paid1 = await jeOf(d1.F, '2025-06-20');
  const decl1 = await jeOf(d1.F, '2025-08-01');
  t.deepEqual(
    d1.got,
    [
      '49000.00',
      line1Note('1,000.00', paid1),
      '0.00',
      '49000.00',
      '0.00',
      `${tied} The 1,000.00 carried in line 1 closes here: it was declared on 2025-08-01 (${decl1}) and isn't counted again in line 5a.`,
      preparer('49000.00'),
    ],
    '(1) declared: line 1 49,000.00 (the books’ 50,000.00 less 1,000.00), line 8 ties, the closing sentence'
  );

  // (2) not declared by the year's end: line 8 is 1,000.00 less, carried words.
  const d2 = await books('Synthetic Carried Undeclared Corp', 1000, 0);
  const paid2 = await jeOf(d2.F, '2025-06-20');
  t.deepEqual(
    d2.got,
    [
      '49000.00',
      line1Note('1,000.00', paid2),
      '0.00',
      '49000.00',
      '-1000.00',
      `${named} Line 8 is 1,000.00 less than Schedule L line 25: 1,000.00 paid in 2024 beyond what was declared (${paid2}) was counted in 2024's line 5a; the books' retained earnings fall only when it's declared.`,
      preparer('49000.00'),
    ],
    '(2) not declared: 1,000.00 less, naming 2024'
  );
  t.ok(
    d2.y.scheduleM2.tie.reasons[0].startsWith('1,000.00 paid in 2024'),
    'r157: reasons[0] gives the cause, not the lead'
  );

  // (3) 600 of the 1,000 declared: 400 less, the 400 named.
  const d3 = await books('Synthetic Carried Part Declared Corp', 1000, 600);
  const paid3 = await jeOf(d3.F, '2025-06-20');
  const decl3 = await jeOf(d3.F, '2025-08-01');
  t.deepEqual(
    d3.got,
    [
      '49000.00',
      line1Note('1,000.00', paid3),
      '0.00',
      '49000.00',
      '-400.00',
      `${named} Line 8 is 400.00 less than Schedule L line 25: 400.00 paid in 2024 beyond what was declared (${paid3}) was counted in 2024's line 5a; the books' retained earnings fall only when it's declared. The 600.00 carried in line 1 closes here: it was declared on 2025-08-01 (${decl3}) and isn't counted again in line 5a.`,
      preparer('49000.00'),
    ],
    '(3) 600 declared: 400.00 less, the 400 named, the 600 closes'
  );

  // (4) no payment beyond: the books' figure, no note, no item.
  const d4 = await books('Synthetic Carried None Corp', 0, 0);
  t.deepEqual(
    d4.got,
    ['50000.00', null, '0.00', '50000.00', '0.00', tied, []],
    '(4) nothing carried: line 1 the books’, no note, no preparer item'
  );
  t.end();
});

test('#102 part 2 (r156; Product/UX’s r155 S3-1, S4s): still carried is what the declarations left; property says 5c; tie.reasons', async (t) => {
  const R_ = 'Riley (synthetic)';
  const P = 'Dividends Payable';
  const jeOf = async (f: Fyo, day: string) =>
    (
      (await f.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { userRemark: `synthetic Journal Entry ${day}` },
      })) as Any[]
    )[0].name as string;
  const start = async (name: string) => {
    const F = await company(name, 'c-corp', '2025-07-01');
    await own(F, P, 'Current Liabilities');
    await F.doc
      .getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' })
      .sync();
    await post(F, '2025-06-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    return F;
  };
  const named =
    'Line 8 should equal Schedule L line 25 at the year’s end; a difference is shown, never forced.';

  // S3-1: 400 on 06-10, 600 on 06-20 (tax year 2024); 600 declared 08-01.
  const F = await start('Synthetic Still Carried Corp');
  await post(F, '2025-06-10', [
    [P, 400, 0, R_],
    ['Cash', 0, 400],
  ]);
  await post(F, '2025-06-20', [
    [P, 600, 0, R_],
    ['Cash', 0, 600],
  ]);
  await post(F, '2025-08-01', [
    ['Dividends Paid', 600, 0],
    [P, 0, 600, R_],
  ]);
  const [a, b, d] = [
    await jeOf(F, '2025-06-10'),
    await jeOf(F, '2025-06-20'),
    await jeOf(F, '2025-08-01'),
  ];
  const y = await summary(F);
  const reasons = [
    `400.00 paid in 2024 beyond what was declared (${a}) was counted in 2024's line 5a; the books' retained earnings fall only when it's declared.`,
    `The 600.00 carried in line 1 closes here: it was declared on 2025-08-01 (${d}) and isn't counted again in line 5a.`,
  ];
  t.deepEqual(
    [
      y.scheduleM2.items
        .filter((i: Any) => i.date === '2025-08-01')
        .map((i: Any) => i.note),
      y.scheduleM2.lines.find((l: Any) => l.line === '1').note,
      y.scheduleM2.tie.difference,
      y.scheduleM2.tie.reasons,
      y.scheduleM2.tie.note,
    ],
    [
      [
        `${R_}: 600.00 declared 2025-08-01 was paid on 2025-06-20 and counted in 2024's line 5a: not counted again.`,
      ],
      `Line 1 is 2024's line 8, 1,000.00 less than the books' retained earnings at the year's start (Schedule L line 25): 1,000.00 paid in 2024 beyond what was declared (${a} and ${b}) was counted in 2024's line 5a, and the books' retained earnings fall only when it's declared.`,
      '-400.00',
      reasons,
      [
        named,
        `Line 8 is 400.00 less than Schedule L line 25: ${reasons[0]}`,
        reasons[1],
      ].join(' '),
    ],
    'the 600 declared settles 06-20 (the item); the 400 still carried is 06-10 (the tie); r157: reasons drop the note’s "Line 8 is … less" lead'
  );

  // S4: paid in property, not declared: 5c, in line 1’s note and the tie.
  const G = await start('Synthetic Carried Property Corp');
  await own(G, 'Artwork (synthetic)', 'Current Assets');
  await post(G, '2025-06-03', [
    ['Artwork (synthetic)', 1000, 0],
    ['Cash', 0, 1000],
  ]);
  await post(G, '2025-06-20', [
    [P, 1000, 0, R_],
    ['Artwork (synthetic)', 0, 1000],
  ]);
  const g = await jeOf(G, '2025-06-20');
  const z = await summary(G);
  t.deepEqual(
    [
      z.scheduleM2.lines.find((l: Any) => l.line === '1').note,
      z.scheduleM2.tie.reasons,
    ],
    [
      `Line 1 is 2024's line 8, 1,000.00 less than the books' retained earnings at the year's start (Schedule L line 25): 1,000.00 paid in 2024 beyond what was declared (${g}) was counted in 2024's line 5c, and the books' retained earnings fall only when it's declared.`,
      [
        `1,000.00 paid in 2024 beyond what was declared (${g}) was counted in 2024's line 5c; the books' retained earnings fall only when it's declared.`,
      ],
    ],
    'property carried: line 5c'
  );
  const tiedReasons = (
    await summary(await start('Synthetic Nothing Carried Corp'))
  ).scheduleM2.tie.reasons;
  t.deepEqual(tiedReasons, [], 'nothing named: no reasons');
  t.end();
});

test('#102 part 2 (r157; verifier-2’s r155 S3-1, Product/UX’s answer): a carried payment returned in the later year goes on line 3', async (t) => {
  const R_ = 'Riley (synthetic)';
  const P = 'Dividends Payable';
  const jeOf = async (f: Fyo, day: string) =>
    (
      (await f.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { userRemark: `synthetic Journal Entry ${day}` },
      })) as Any[]
    )[0].name as string;
  /** A July year: Riley paid `paid` on 2025-06-20 (tax year 2024). */
  const start = async (name: string, paid: number, paidOn = '2025-06-20') => {
    const F = await company(name, 'c-corp', '2025-07-01');
    await own(F, P, 'Current Liabilities');
    await F.doc
      .getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' })
      .sync();
    await post(F, '2025-06-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    await post(F, paidOn, [
      [P, paid, 0, R_],
      ['Cash', 0, paid],
    ]);
    return F;
  };
  const back = (f: Fyo, day: string, x: number) =>
    post(f, day, [
      ['Cash', x, 0],
      [P, 0, x, R_],
    ]);
  const read = async (f: Fyo) => {
    const y = await summary(f);
    return {
      y,
      got: [
        y.scheduleM2.items
          .filter((i: Any) => i.line === '3')
          .map((i: Any) => [i.amount, i.party, i.note]),
        m2(y).find((l: Any) => l[0] === '3')[1],
        y.scheduleM2.tie.line8,
        y.scheduleM2.tie.difference,
        y.scheduleM2.tie.reasons,
      ],
    };
  };
  // core2 r158 (Product/UX's r157 S4): "The Y paid" for the whole of it.
  const returnNote = (x: string, of: string, paid: string, r: string) =>
    `${
      x === of ? 'The' : `${x} of the`
    } ${of} paid to ${R_} in 2024 beyond what was declared (${paid}) was returned on 2025-09-01 (${r}). 2024's line 5a counted it as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`;

  // (1) verifier-2's Q3: 1,000 carried, 400 returned 2025-09-01.
  const A = await start('Synthetic Carried Returned Corp', 1000);
  await back(A, '2025-09-01', 400);
  const [pa, ra] = [await jeOf(A, '2025-06-20'), await jeOf(A, '2025-09-01')];
  const a = await read(A);
  t.deepEqual(
    a.got,
    [
      [['400.00', R_, returnNote('400.00', '1,000.00', pa, ra)]],
      '400.00',
      '49400.00',
      '-600.00',
      [
        `600.00 paid in 2024 beyond what was declared (${pa}) was counted in 2024's line 5a; the books' retained earnings fall only when it's declared.`,
        `The 400.00 carried in line 1 closes here: it was returned on 2025-09-01 (${ra}) and is added back on line 3.`,
      ],
    ],
    '(1) the 400 returned on line 3; line 8 49,400.00; −600.00 all named'
  );
  const nextCarried = (
    await carriedBeyond(A, await corpChart(A, []), '2026-07-01')
  ).reduce((x, c) => x + c.amount, 0n);
  t.equal(
    toCents(a.y.scheduleM2.tie.scheduleL25) - nextCarried,
    toCents(a.y.scheduleM2.tie.line8),
    '(5) next year’s line 1 (the books’ 50,000.00 less the 600.00 still carried) continues this year’s line 8, 49,400.00'
  );

  // (2) a return and a declaration in one year: ties, one sentence.
  const B = await start('Synthetic Carried Declared Returned Corp', 1000);
  await post(B, '2025-08-01', [
    ['Dividends Paid', 600, 0],
    [P, 0, 600, R_],
  ]);
  await back(B, '2025-09-01', 400);
  const [pb, db, rb] = [
    await jeOf(B, '2025-06-20'),
    await jeOf(B, '2025-08-01'),
    await jeOf(B, '2025-09-01'),
  ];
  t.deepEqual(
    (await read(B)).got,
    [
      [
        [
          '400.00',
          R_,
          // core2 r160 (Product/UX): where the other part went, in date order.
          `Of the 1,000.00 paid to ${R_} in 2024 beyond what was declared (${pb}), 600.00 was declared on 2025-08-01 (${db}), and the other 400.00 was returned on 2025-09-01 (${rb}). 2024's line 5a counted the 400.00 as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`,
        ],
      ],
      '400.00',
      '49400.00',
      '0.00',
      [
        `The 1,000.00 carried in line 1 closes here: 600.00 was declared on 2025-08-01 (${db}) and isn't counted again in line 5a, and 400.00 was returned on 2025-09-01 (${rb}) and is added back on line 3.`,
      ],
    ],
    '(2) 600 declared + 400 returned: ties, one closing sentence naming both'
  );

  // (3) a return beyond what's carried: line 3 takes the 1,000 only.
  const C = await start('Synthetic Carried Overreturned Corp', 1000);
  await back(C, '2025-09-01', 1300);
  const [pc, rc] = [await jeOf(C, '2025-06-20'), await jeOf(C, '2025-09-01')];
  t.deepEqual(
    (await read(C)).got,
    [
      [
        [
          '1000.00',
          R_,
          // core2 r158b: Product/UX's words, verbatim but for the names.
          `The 1,000.00 paid to ${R_} in 2024 beyond what was declared (${pc}) was returned on 2025-09-01 (${rc}), with 300.00 more. 2024's line 5a counted the 1,000.00 as a dividend, so it's added back here; the books' retained earnings never fell. The other 300.00 is owed back to them (a credit on ${P}), not on line 3. How the repayment is treated for the shareholder is the preparer's.`,
        ],
      ],
      '1000.00',
      '50000.00',
      '0.00',
      [
        `The 1,000.00 carried in line 1 closes here: it was returned on 2025-09-01 (${rc}) and is added back on line 3.`,
      ],
    ],
    '(3) 1,300 returned: line 3 1,000.00; the 300 is a credit owed back, not line 3'
  );
  // core2 r158 (tools-dev): the shared helper the Form 1120-S AAA calls.
  {
    const chart = await corpChart(C, []);
    const span = { fromDate: '2025-07-01', toDate: '2026-06-30' };
    const moves = await equityMovements(C, chart, ['Retained Earnings'], span);
    const x = await distributionReturns(C, chart, moves, span);
    t.deepEqual(
      [
        x.carriedIn.map((c) => [c.party, c.referenceName, String(c.amount)]),
        x.returned.map((r) => [
          r.party,
          r.date,
          r.referenceName,
          String(r.amount),
          r.of.map((o) => [o.referenceName, String(o.amount)]),
        ]),
        x.overReturned.map((o) => [o.party, o.referenceName, String(o.amount)]),
        x.stillOut.length,
      ],
      [
        [[R_, pc, '100000']],
        [[R_, '2025-09-01', rc, '100000', [[pc, '100000']]]],
        [[R_, rc, '30000']],
        0,
      ],
      'r158: distributionReturns (cents): 1,000 carried, 1,000 returned of it, 300 over-returned, nothing still out'
    );
  }

  // core2 r160 (Product/UX): a return before the declaration keeps the
  // dates in order (the declaration still settles first, r156).
  const E = await start('Synthetic Returned Then Declared Corp', 1000);
  await back(E, '2025-08-01', 400);
  await post(E, '2025-09-01', [
    ['Dividends Paid', 600, 0],
    [P, 0, 600, R_],
  ]);
  const [pe, re, de] = [
    await jeOf(E, '2025-06-20'),
    await jeOf(E, '2025-08-01'),
    await jeOf(E, '2025-09-01'),
  ];
  t.deepEqual(
    (await read(E)).got[0],
    [
      [
        '400.00',
        R_,
        `Of the 1,000.00 paid to ${R_} in 2024 beyond what was declared (${pe}), 400.00 was returned on 2025-08-01 (${re}), and the other 600.00 was declared on 2025-09-01 (${de}). 2024's line 5a counted the 400.00 as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`,
      ],
    ],
    'r160: returned 08-01, then declared 09-01: the dates in order'
  );
  // core2 r160: a declaration, then a return beyond what's left.
  const G = await start('Synthetic Declared Then Overreturned Corp', 1000);
  await post(G, '2025-08-01', [
    ['Dividends Paid', 600, 0],
    [P, 0, 600, R_],
  ]);
  await back(G, '2025-09-01', 700);
  const [pg, dg, rg] = [
    await jeOf(G, '2025-06-20'),
    await jeOf(G, '2025-08-01'),
    await jeOf(G, '2025-09-01'),
  ];
  t.deepEqual(
    (await read(G)).got.slice(0, 2),
    [
      [
        [
          '400.00',
          R_,
          `Of the 1,000.00 paid to ${R_} in 2024 beyond what was declared (${pg}), 600.00 was declared on 2025-08-01 (${dg}), and the other 400.00 was returned on 2025-09-01 (${rg}), with 300.00 more. 2024's line 5a counted the 400.00 as a dividend, so it's added back here; the books' retained earnings never fell. The other 300.00 is owed back to them (a credit on ${P}), not on line 3. How the repayment is treated for the shareholder is the preparer's.`,
        ],
      ],
      '400.00',
    ],
    'r160: declared 600, then 700 back: the other 400.00 returned, with 300.00 more owed back'
  );

  // core2 r161 (verifier-2's r160 S3-1, Product/UX's answer-r161): by
  // date. The whole 1,000.00 came back on 08-01, so nothing was carried
  // when 600.00 was declared on 09-01: a new 2025 dividend (5a), owed on
  // the payable, not "owed back" from an over-return.
  const K = await start('Synthetic Returned Whole Then Declared Corp', 1000);
  await back(K, '2025-08-01', 1000);
  await post(K, '2025-09-01', [
    ['Dividends Paid', 600, 0],
    [P, 0, 600, R_],
  ]);
  const [pk, rk] = [await jeOf(K, '2025-06-20'), await jeOf(K, '2025-08-01')];
  const k = await read(K);
  t.deepEqual(
    [
      k.got.slice(0, 4),
      m2(k.y).find((l: Any) => l[0] === '5a')[1],
      k.y.scheduleM2.items.filter((i: Any) =>
        String(i.note).includes('not counted again')
      ).length,
    ],
    [
      [
        [
          [
            '1000.00',
            R_,
            returnNote('1,000.00', '1,000.00', pk, rk).replace(
              '2025-09-01',
              '2025-08-01'
            ),
          ],
        ],
        '1000.00',
        '49400.00',
        '0.00',
      ],
      '600.00',
      0,
    ],
    'r161: returned whole 08-01, declared 600 09-01: line 3 1,000.00 (the whole item, nothing owed back); 5a 600.00; no "not counted again"; ties at 49,400.00'
  );

  // core2 r161: on the same day the declaration settles first (Product/UX,
  // answer-r161), so a whole return that day takes only what's left.
  const Q = await start('Synthetic Same Day Declared Returned Corp', 1000);
  await post(Q, '2025-08-01', [
    ['Dividends Paid', 600, 0],
    [P, 0, 600, R_],
  ]);
  await back(Q, '2025-08-01', 1000);
  const q = await read(Q);
  t.deepEqual(
    [q.got[1], m2(q.y).find((l: Any) => l[0] === '5a')[1], q.got[2], q.got[3]],
    ['400.00', '0.00', '49400.00', '0.00'],
    'r161: same day: the 600 declared settles first (not in 5a), the return takes the other 400 (line 3), 600 owed back'
  );

  // core2 r161 (verifier-2's r160 S4-1): two returns on the same payment.
  // The first reads alone; the second says where the first part went.
  const H = await start('Synthetic Two Returns Corp', 1000);
  await back(H, '2025-08-01', 400);
  await back(H, '2025-09-01', 600);
  const [ph, rh1, rh2] = [
    await jeOf(H, '2025-06-20'),
    await jeOf(H, '2025-08-01'),
    await jeOf(H, '2025-09-01'),
  ];
  t.deepEqual(
    (await read(H)).got.slice(0, 4),
    [
      [
        [
          '400.00',
          R_,
          `400.00 of the 1,000.00 paid to ${R_} in 2024 beyond what was declared (${ph}) was returned on 2025-08-01 (${rh1}). 2024's line 5a counted it as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`,
        ],
        [
          '600.00',
          R_,
          `Of the 1,000.00 paid to ${R_} in 2024 beyond what was declared (${ph}), 400.00 was returned on 2025-08-01 (${rh1}), and the other 600.00 was returned on 2025-09-01 (${rh2}). 2024's line 5a counted the 600.00 as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`,
        ],
      ],
      '1000.00',
      '50000.00',
      '0.00',
    ],
    'r161: two returns: line 3 1,000.00, ties; the second says where the first 400.00 went'
  );
  // core2 r161 (Product/UX's words-r171b S4): three events, "A, B and C".
  const J = await start('Synthetic Declared Twice Returned Corp', 1000);
  await post(J, '2025-08-01', [
    ['Dividends Paid', 300, 0],
    [P, 0, 300, R_],
  ]);
  await back(J, '2025-09-01', 300);
  await back(J, '2025-10-01', 400);
  const [pj, dj, rj1, rj2] = [
    await jeOf(J, '2025-06-20'),
    await jeOf(J, '2025-08-01'),
    await jeOf(J, '2025-09-01'),
    await jeOf(J, '2025-10-01'),
  ];
  t.deepEqual(
    (await read(J)).got[0][1],
    [
      '400.00',
      R_,
      `Of the 1,000.00 paid to ${R_} in 2024 beyond what was declared (${pj}), 300.00 was declared on 2025-08-01 (${dj}), 300.00 of the other 700.00 was returned on 2025-09-01 (${rj1}) and the other 400.00 was returned on 2025-10-01 (${rj2}). 2024's line 5a counted the 400.00 as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`,
    ],
    'r161: three events read "A, B and C"'
  );

  // (4) a same-year return: nothing carried, so it nets in 5a (r150/r147).
  const D = await start(
    'Synthetic Same Year Returned Corp',
    1000,
    '2025-08-01'
  );
  await back(D, '2025-09-01', 400);
  const d = await read(D);
  t.deepEqual(
    [d.got[0], d.got[1], m2(d.y).find((l: Any) => l[0] === '5a')[1]],
    [[], '0.00', '600.00'],
    '(4) paid and returned in the same year: no line 3; 5a 600.00'
  );
  t.end();
});

test('#102 part 2 (r157; Product/UX on tools r165, one rule with the 1120-S): a supplier by role, an invoice in the year, or one still open at the year’s end', async (t) => {
  const P = 'Dividends Payable';
  const F = await company('Synthetic Trade Rule Corp', 'c-corp', '2025-01-01');
  await own(F, P, 'Current Liabilities');
  const ap = (
    (await F.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Payable', isGroup: false },
    })) as Any[]
  )[0].name as string;
  await F.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Supplies (synthetic)',
      itemType: 'Product',
      rate: F.pesa(100),
      incomeAccount: 'Sales',
      expenseAccount: (
        (await F.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType: 'Expense', isGroup: false },
        })) as Any[]
      )[0].name,
    } as Any)
    .sync();
  const parties = {
    settled: 'Old Settled (synthetic)',
    open: 'Old Open (synthetic)',
    inYear: 'In Year (synthetic)',
    none: 'No Invoice (synthetic)',
    advance: 'Old Open Plus Advance (synthetic)',
    paidLater: 'Old Paid After Year End (synthetic)',
    paidInYear: 'Old Paid In The Year (synthetic)',
  };
  for (const name of Object.values(parties))
    await F.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(F, '2024-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  const bill = async (party: string, day: string) => {
    const pi = F.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
      party,
      account: ap,
      date: parseCalendarDate(day),
    } as Any);
    await pi.append('items', {
      item: 'Supplies (synthetic)',
      quantity: 1,
      rate: F.pesa(100),
    } as Any);
    await pi.sync();
    await pi.submit();
    return pi.name as string;
  };
  // core2 r158: settled by a JE line naming the invoice (WP10); an
  // unallocated debit on Creditors settles no invoice (the advance below).
  const settledBill = await bill(parties.settled, '2024-03-01');
  const je = F.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2024-04-01'),
    userRemark: 'synthetic settlement',
  });
  await je.append('accounts', {
    account: ap,
    debit: F.pesa(100),
    credit: F.pesa(0),
    party: parties.settled,
    referenceType: ModelNameEnum.PurchaseInvoice,
    referenceName: settledBill,
  } as Any);
  await je.append('accounts', {
    account: 'Cash',
    debit: F.pesa(0),
    credit: F.pesa(100),
  } as Any);
  await je.sync();
  await je.submit();
  // tools-dev's S3 on r157: an old unpaid invoice plus a larger advance on
  // the same Creditors account; the party's balance nets to them owing,
  // but the invoice is still open.
  await bill(parties.advance, '2024-03-03');
  await post(F, '2024-05-01', [
    [ap, 2000, 0, parties.advance],
    ['Cash', 0, 2000],
  ]);
  // Unpaid at the year's start and paid in it: trade (Product/UX).
  const inYearPaid = await bill(parties.paidInYear, '2024-03-05');
  const pay1 = F.doc.getNewDoc(ModelNameEnum.Payment, {
    party: parties.paidInYear,
    date: parseCalendarDate('2025-06-15'),
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: ap,
    amount: F.pesa(100),
  } as Any);
  await pay1.append('for', {
    referenceType: ModelNameEnum.PurchaseInvoice,
    referenceName: inYearPaid,
    amount: F.pesa(100),
  } as Any);
  await pay1.sync();
  await pay1.submit();
  // Paid only after the year's end.
  const laterBill = await bill(parties.paidLater, '2024-03-04');
  const pay = F.doc.getNewDoc(ModelNameEnum.Payment, {
    party: parties.paidLater,
    date: parseCalendarDate('2026-01-15'),
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: ap,
    amount: F.pesa(100),
  } as Any);
  await pay.append('for', {
    referenceType: ModelNameEnum.PurchaseInvoice,
    referenceName: laterBill,
    amount: F.pesa(100),
  } as Any);
  await pay.sync();
  await pay.submit();
  await bill(parties.open, '2024-03-02');
  await bill(parties.inYear, '2025-03-01');
  for (const [i, party] of [
    parties.settled,
    parties.open,
    parties.inYear,
    parties.none,
  ].entries())
    await post(F, `2025-08-0${i + 1}`, [
      [P, 500, 0, party],
      ['Cash', 0, 500],
    ]);
  const y = await summary(F);
  const said = (party: string) =>
    y.forThePreparer
      .filter(
        (i: Any) =>
          i.item === 'distribution-never-declared' && i.note.startsWith(party)
      )
      .map((i: Any) => i.note.slice(party.length, party.length + 31));
  t.deepEqual(
    [
      said(parties.settled),
      said(parties.open),
      said(parties.inYear),
      said(parties.none),
    ],
    [
      [' was paid 500.00 from Dividends'],
      [', a supplier in these books, wa'],
      [', a supplier in these books, wa'],
      [' was paid 500.00 from Dividends'],
    ],
    'an old settled invoice: neither; an old one still open: a supplier; one in the year: a supplier; Both with no invoice: neither'
  );
  const span = { fromDate: '2025-01-01', toDate: '2025-12-31' };
  t.deepEqual(
    [
      await tradeRoles(F, parties.settled, span),
      await tradeRoles(F, parties.open, span),
      await tradeRoles(F, parties.inYear, span),
      await tradeRoles(F, parties.none, span),
    ],
    [[], ['supplier'], ['supplier'], []],
    'the shared helper tradeRoles (the 1120-S calls it too)'
  );
  t.deepEqual(
    [
      await tradeRoles(F, parties.advance, span),
      await tradeRoles(F, parties.paidInYear, span),
      await tradeRoles(F, parties.paidLater, span),
      await tradeRoles(F, parties.paidLater, {
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      }),
      await tradeRoles(F, parties.paidLater, {
        fromDate: '2027-01-01',
        toDate: '2027-12-31',
      }),
      // An invoice dated after the span says nothing about it.
      await tradeRoles(F, parties.inYear, {
        fromDate: '2024-01-01',
        toDate: '2024-12-31',
      }),
    ],
    [['supplier'], ['supplier'], ['supplier'], ['supplier'], [], []],
    'r158 (Product/UX’s refined rule): unpaid at the year’s start by the invoice’s own amount; an advance on Creditors doesn’t hide it; paid in the year counts; settled before the year doesn’t'
  );
  t.end();
});

test('#102 part 2 (r154; verifier-2’s r153 S4s E1/E2): the carried payments cited newest first, dated oldest first; one on the year’s first day is the year’s own', async (t) => {
  const R_ = 'Riley (synthetic)';
  const B_ = 'Blair (synthetic)';
  const P = 'Dividends Payable';
  const F = await company(
    'Synthetic Carried Order Corp',
    'c-corp',
    '2025-07-01'
  );
  await own(F, P, 'Current Liabilities');
  for (const name of [R_, B_])
    await F.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(F, '2025-04-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  // Tax year 2024: Riley paid 600 (05-01) and 1,000 (06-20), nothing declared.
  await post(F, '2025-05-01', [
    [P, 600, 0, R_],
    ['Cash', 0, 600],
  ]);
  await post(F, '2025-06-20', [
    [P, 1000, 0, R_],
    ['Cash', 0, 1000],
  ]);
  // Tax year 2025: Blair paid 500 on its first day; both declared 08-01.
  await post(F, '2025-07-01', [
    [P, 500, 0, B_],
    ['Cash', 0, 500],
  ]);
  for (const [p, x] of [
    [R_, 1200],
    [B_, 500],
  ] as [string, number][])
    await post(F, '2025-08-01', [
      ['Dividends Paid', x, 0],
      [P, 0, x, p],
    ]);
  const moves = await equityMovements(
    F,
    await corpChart(F, []),
    ['Dividends Paid'],
    { fromDate: '2025-07-01', toDate: '2026-06-30' }
  );
  t.deepEqual(
    moves.map((m) => [
      m.party,
      m.kind,
      m.amount,
      (m.countedEarlier ?? []).map((e) => [e.date, e.amount]),
    ]),
    [
      [
        R_,
        'earlier',
        '1200.00',
        [
          ['2025-06-20', '1000.00'],
          ['2025-05-01', '200.00'],
        ],
      ],
      [B_, 'cash', '500.00', []],
    ],
    'E1: the newest carried payment first (1,000 of 06-20, then 200 of 05-01); E2: Blair’s payment on the year’s first day settles in the year, not carried'
  );
  const y = await summary(F);
  t.deepEqual(
    y.scheduleM2.items
      .filter((i: Any) => i.party === R_)
      .map((i: Any) => i.note),
    [
      `${R_}: 1,200.00 declared 2025-08-01 was paid on 2025-05-01 and 2025-06-20 and counted in 2024's line 5a: not counted again.`,
    ],
    'the dates in the note oldest first'
  );
  t.end();
});

test('#102 part 2 (r152; Product/UX’s answer (C)): a payment beyond to a party nothing was ever declared to says so for the preparer, a supplier named as one', async (t) => {
  const A_ = 'Alex (synthetic)';
  const H_ = 'Harbor Supplies (synthetic)';
  const J_ = 'Jordan (synthetic)';
  const Q = await company('Synthetic Never Declared To Corp', 'c-corp');
  const P = 'Dividends Payable';
  await own(Q, P, 'Current Liabilities');
  await Q.doc.getNewDoc(ModelNameEnum.Party, { name: A_, role: 'Both' }).sync();
  await Q.doc.getNewDoc(ModelNameEnum.Party, { name: J_, role: 'Both' }).sync();
  await Q.doc
    .getNewDoc(ModelNameEnum.Party, { name: H_, role: 'Supplier' })
    .sync();
  await post(Q, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  // pay-other: Alex paid 1,000 beyond on 10-20, declared 3,000 on 12-15.
  await post(Q, '2025-10-20', [
    [P, 1000, 0, A_],
    ['Cash', 0, 1000],
  ]);
  await post(Q, '2025-12-15', [
    ['Dividends Paid', 3000, 0],
    [P, 0, 3000, A_],
  ]);
  await post(Q, '2025-12-20', [
    [P, 3000, 0, A_],
    ['Cash', 0, 3000],
  ]);
  // verifier-2's supplier, 500; Jordan, 300; nothing ever declared to them.
  await post(Q, '2025-08-01', [
    [P, 500, 0, H_],
    ['Cash', 0, 500],
  ]);
  await post(Q, '2025-09-01', [
    [P, 300, 0, J_],
    ['Cash', 0, 300],
  ]);
  // Jordan returns 100: a credit naming them that declares nothing.
  await post(Q, '2025-09-10', [
    ['Cash', 100, 0],
    [P, 0, 100, J_],
  ]);
  const r = await summary(Q);
  const ref = (date: string) =>
    r.scheduleM2.items.find((i: Any) => i.date === date)?.referenceName;
  const sentence = (who: string, amount: string, date: string) =>
    `${who} was paid ${amount} from ${P} (${ref(
      date
    )}, ${date}), and nothing was ever declared to them. It's counted as a dividend to them (Schedule M-2, line 5a). If they aren't a shareholder, the entry is moved to the right account and this changes.`;
  t.deepEqual(
    [
      r.scheduleM2.items
        .filter((i: Any) => i.line === '5a')
        .map((i: Any) => [i.date, i.party, i.amount, i.note]),
      m2(r).filter((l: Any) => l[0] === '5a'),
      r.forThePreparer
        .filter((x: Any) => x.item === 'distribution-never-declared')
        .map((x: Any) => [x.line, x.amount, x.note]),
    ],
    [
      [
        [
          '2025-08-01',
          H_,
          '500.00',
          sentence(`${H_}, a supplier in these books,`, '500.00', '2025-08-01'),
        ],
        ['2025-09-01', J_, '200.00', sentence(J_, '200.00', '2025-09-01')],
        ['2025-10-20', A_, '1000.00', null],
        ['2025-12-15', A_, '3000.00', null],
      ],
      [['5a', '4700.00']],
      [
        [
          'Schedule M-2, 5a',
          '500.00',
          sentence(`${H_}, a supplier in these books,`, '500.00', '2025-08-01'),
        ],
        ['Schedule M-2, 5a', '200.00', sentence(J_, '200.00', '2025-09-01')],
      ],
    ],
    'the supplier named as one; Jordan plainly (their return declares nothing); Alex, declared to on 12-15, no sentence'
  );
  t.end();
});

test('#102 part 2 (r150; tools-dev’s r162 find, Product/UX’s r161b S4-1 ruling): a payment beyond on a distributions payable nothing was declared through counts, on the distributions account', async (t) => {
  const A_ = 'Alex (synthetic)';
  const R_ = 'Riley (synthetic)';
  const run = async (f: Fyo, payable: string) => {
    await own(f, payable, 'Current Liabilities');
    for (const name of [A_, R_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // tools-dev's repro: 400 paid, returned, then 300 paid.
    await post(f, '2025-03-01', [
      [payable, 400, 0, A_],
      ['Cash', 0, 400],
    ]);
    await post(f, '2025-04-01', [
      ['Cash', 400, 0],
      [payable, 0, 400, A_],
    ]);
    await post(f, '2025-12-20', [
      [payable, 300, 0, A_],
      ['Cash', 0, 300],
    ]);
    // Product/UX's: no declarations, 1,000 paid naming Riley.
    await post(f, '2025-06-01', [
      [payable, 1000, 0, R_],
      ['Cash', 0, 1000],
    ]);
  };
  const span = { fromDate: '2025-01-01', toDate: '2025-12-31' };
  const show = (moves: Any[]) =>
    moves.map((m) => [
      m.date,
      m.account,
      m.party,
      m.amount,
      m.paidBeyond ?? false,
      m.against,
    ]);
  const Q = await company('Synthetic Never Declared Corp', 'c-corp');
  await run(Q, 'Dividends Payable');
  const r = await summary(Q);
  t.deepEqual(
    [
      show(
        await equityMovements(
          Q,
          await corpChart(Q, []),
          ['Dividends Paid'],
          span
        )
      ),
      m2(r).filter((l: Any) => l[0] === '5a'),
    ],
    [
      [
        [
          '2025-06-01',
          'Dividends Paid',
          R_,
          '1000.00',
          true,
          ['Dividends Payable'],
        ],
        [
          '2025-12-20',
          'Dividends Paid',
          A_,
          '300.00',
          true,
          ['Dividends Payable'],
        ],
      ],
      [['5a', '1300.00']],
    ],
    'counted on Dividends Paid, dated each payment; 5a 1,300.00'
  );
  t.deepEqual(
    await equityMovements(
      Q,
      await corpChart(Q, []),
      ['Retained Earnings'],
      span
    ),
    [],
    'with no account named for dividends or distributions among them: not counted'
  );
  const Z = await company('Synthetic Never Declared S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  await run(Z, 'Distributions Payable');
  t.deepEqual(
    show(
      await equityMovements(
        Z,
        await corpChart(Z, []),
        ['Shareholder Distributions'],
        span
      )
    ),
    [
      [
        '2025-06-01',
        'Shareholder Distributions',
        R_,
        '1000.00',
        true,
        ['Distributions Payable'],
      ],
      [
        '2025-12-20',
        'Shareholder Distributions',
        A_,
        '300.00',
        true,
        ['Distributions Payable'],
      ],
    ],
    'the S corporation: on Shareholder Distributions'
  );
  t.end();
});

test('#102 part 2 (r149; Product/UX’s r161b-pair S3-1, ruling (B)): the payment cited is the one still out; declarations as r146c', async (t) => {
  const A_ = 'Alex (synthetic)';
  const R_ = 'Riley (synthetic)';
  const B_ = 'Blair (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string) => {
    await own(f, payable, 'Current Liabilities');
    for (const name of [A_, R_, B_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // debit-back-returned: Alex paid 400 (nothing declared), returned it,
    // then paid 300.
    await post(f, '2025-03-01', [
      [payable, 400, 0, A_],
      ['Cash', 0, 400],
    ]);
    await post(f, '2025-04-01', [
      ['Cash', 400, 0],
      [payable, 0, 400, A_],
    ]);
    await post(f, '2025-12-20', [
      [payable, 300, 0, A_],
      ['Cash', 0, 300],
    ]);
    // debit-back-declared: Blair paid 400 (nothing declared), 400
    // declared, then paid 300: as r146c, 03-01 is the one beyond.
    await post(f, '2025-03-02', [
      [payable, 400, 0, B_],
      ['Cash', 0, 400],
    ]);
    await post(f, '2025-04-02', [
      [dist, 400, 0],
      [payable, 0, 400, B_],
    ]);
    await post(f, '2025-12-21', [
      [payable, 300, 0, B_],
      ['Cash', 0, 300],
    ]);
    // installments-extra: Riley declared 1,000, paid 500 + 500, then
    // 1,000 again.
    await post(f, '2025-10-01', [
      [dist, 1000, 0],
      [payable, 0, 1000, R_],
    ]);
    await post(f, '2025-10-10', [
      [payable, 500, 0, R_],
      ['Cash', 0, 500],
    ]);
    await post(f, '2025-10-20', [
      [payable, 500, 0, R_],
      ['Cash', 0, 500],
    ]);
    await post(f, '2025-11-15', [
      [payable, 1000, 0, R_],
      ['Cash', 0, 1000],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const beyond = (moves: Any[]) =>
    moves.filter((m) => m.paidBeyond).map((m) => [m.date, m.party, m.amount]);
  const want = [
    ['2025-03-02', B_, '300.00'],
    ['2025-11-15', R_, '1000.00'],
    ['2025-12-20', A_, '300.00'],
  ];
  const Q = await company('Synthetic Still Out Corp', 'c-corp');
  t.deepEqual(
    beyond(await run(Q, 'Dividends Paid', 'Dividends Payable')),
    want,
    'returned: 12-20, not the 03-01 returned in full; declared: 03-01 (r146c); installments: 11-15'
  );
  const Z = await company('Synthetic Still Out S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    beyond(await run(Z, 'Shareholder Distributions', 'Distributions Payable')),
    want,
    'the S corporation the same'
  );
  t.end();
});

test('#102 part 2 (r147; Product/UX’s ruling on verifier-2’s r146b S3-1, S4-1/S4-2, r145 S4-1): a debit on a shared shareholder account is a loan; an overpayment returned counts for no one; a tax line beside a declaration is not it', async (t) => {
  const A_ = 'Alex (synthetic)';
  const B_ = 'Blair (synthetic)';
  const R_ = 'Riley (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string) => {
    const shared = 'Due to Shareholders (synthetic)';
    const owners = 'Due to Owners (synthetic)';
    const tax = 'Sales Tax Payable (synthetic)';
    await own(f, payable, 'Current Liabilities');
    await own(f, shared, 'Current Liabilities');
    await own(f, owners, 'Current Liabilities');
    await own(f, 'Office Supplies (synthetic)', 'Indirect Expenses');
    await f.doc
      .getNewDoc('Account', {
        name: tax,
        parentAccount: 'Current Liabilities',
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      })
      .sync();
    for (const name of [A_, B_, R_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // S4-1: Alex paid 1,200 on a 1,000 declaration, then returned 200.
    await post(f, '2025-03-01', [
      [dist, 1000, 0],
      [payable, 0, 1000, A_],
    ]);
    await post(f, '2025-04-01', [
      [payable, 1200, 0, A_],
      ['Cash', 0, 1200],
    ]);
    await post(f, '2025-05-01', [
      ['Cash', 200, 0],
      [payable, 0, 200, A_],
    ]);
    // Product/UX's shared-advance: 2,000 advanced to Riley on a shared
    // shareholder account; 1,000 distributed by setting it off.
    await post(f, '2025-06-01', [
      [shared, 2000, 0, R_],
      ['Cash', 0, 2000],
    ]);
    await post(f, '2025-09-01', [
      [dist, 1000, 0],
      [shared, 0, 1000, R_],
    ]);
    // An advance to Blair repaid in cash: no distribution.
    await post(f, '2025-07-01', [
      [shared, 500, 0, B_],
      ['Cash', 0, 500],
    ]);
    await post(f, '2025-08-01', [
      ['Cash', 500, 0],
      [shared, 0, 500, B_],
    ]);
    // r145 S4-1 (K5), r146b S4-2: a tax line beside an unnamed declaration
    // on an account not named for distributions: the declaration is its
    // own line, as written.
    await post(f, '2025-07-10', [
      [dist, 1000, 0],
      ['Office Supplies (synthetic)', 100, 0],
      [owners, 0, 1000],
      [tax, 0, 100],
    ]);
    await post(f, '2025-07-15', [
      [owners, 1000, 0],
      ['Cash', 0, 1000],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const paid = (c: string) => ({ cash: c, property: '0.00', open: '0.00' });
  const want = [
    ['2025-03-01', A_, '1000.00', false, paid('1000.00')],
    ['2025-07-10', null, '1000.00', false, paid('1000.00')],
    ['2025-09-01', R_, '1000.00', false, paid('1000.00')],
  ];
  const show = (moves: Any[]) =>
    moves.map((m) => [
      m.date,
      m.party,
      m.amount,
      m.paidBeyond ?? false,
      m.settledBy ?? null,
    ]);
  const Q = await company('Synthetic Shared Advance Corp', 'c-corp');
  const moves = await run(Q, 'Dividends Paid', 'Dividends Payable');
  const r = await summary(Q);
  t.deepEqual(
    [show(moves), m2(r).filter((l: Any) => l[0] === '5a')],
    [want, [['5a', '3000.00']]],
    'Riley’s 1,000 still owed is a loan; Blair’s repaid advance and Alex’s returned 200 count for no one; the tax line is not the declaration'
  );
  const Z = await company('Synthetic Shared Advance S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    show(await run(Z, 'Shareholder Distributions', 'Distributions Payable')),
    want,
    'the S corporation the same (tools-dev pins 16d 1,000.00 on shared-advance)'
  );
  t.end();
});

test('#102 part 2 (r146c; tools-dev r161b, Product/UX r161 S2-1): what a payment paid beyond what was declared to them by its day is that payment’s; a payment ahead of a declaration still settles it', async (t) => {
  const A_ = 'Alex (synthetic)';
  const R_ = 'Riley (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string) => {
    await own(f, payable, 'Current Liabilities');
    for (const name of [A_, R_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // pay-other: Alex paid 1,000 on 10-20 with nothing declared to him;
    // 3,000 declared 12-15, paid 3,000 on 12-20.
    await post(f, '2025-10-20', [
      [payable, 1000, 0, A_],
      ['Cash', 0, 1000],
    ]);
    await post(f, '2025-12-15', [
      [dist, 3000, 0],
      [payable, 0, 3000, A_],
    ]);
    await post(f, '2025-12-20', [
      [payable, 3000, 0, A_],
      ['Cash', 0, 3000],
    ]);
    // pay-ahead: Riley paid 1,000 on 03-15, declared 1,000 on 06-01; an
    // unnamed 600 declared 04-01 and paid unnamed 04-15. Riley's payment
    // goes to Riley's own later declaration first (as before r146c), not
    // to the unnamed one declared before it.
    await post(f, '2025-04-01', [
      [dist, 600, 0],
      [payable, 0, 600],
    ]);
    await post(f, '2025-04-15', [
      [payable, 600, 0],
      ['Cash', 0, 600],
    ]);
    await post(f, '2025-03-15', [
      [payable, 1000, 0, R_],
      ['Cash', 0, 1000],
    ]);
    await post(f, '2025-06-01', [
      [dist, 1000, 0],
      [payable, 0, 1000, R_],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const show = (moves: Any[]) =>
    moves.map((m) => [
      m.date,
      m.party,
      m.amount,
      m.paidBeyond ?? false,
      m.settledBy?.open ?? null,
    ]);
  const want = [
    ['2025-04-01', null, '600.00', false, '0.00'],
    ['2025-06-01', R_, '1000.00', false, '0.00'],
    ['2025-10-20', A_, '1000.00', true, '0.00'],
    ['2025-12-15', A_, '3000.00', false, '0.00'],
  ];
  const Q = await company('Synthetic Pay Other Corp', 'c-corp');
  t.deepEqual(
    show(await run(Q, 'Dividends Paid', 'Dividends Payable')),
    want,
    'Alex’s beyond is the 10-20 payment; the 12-20 payment settles 12-15 exactly; Riley’s payment ahead settles 06-01'
  );
  const Z = await company('Synthetic Pay Other S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    show(await run(Z, 'Shareholder Distributions', 'Distributions Payable')),
    want,
    'the S corporation the same'
  );
  t.end();
});

test('#102 part 2 (r146b; verifier-2 r146 S1-1): a supplier’s ordinary payment is no distribution; a loan repaid is none; only what a party was paid beyond what they were owed on the payable', async (t) => {
  const R_ = 'Riley (synthetic)';
  const V_ = 'Vendor Supply Co (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string) => {
    const loan = 'Loan from Shareholder (synthetic)';
    await own(f, payable, 'Current Liabilities');
    await own(f, loan, 'Current Liabilities');
    await own(f, 'Office Supplies (synthetic)', 'Indirect Expenses');
    await f.doc
      .getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' })
      .sync();
    await f.doc
      .getNewDoc(ModelNameEnum.Party, { name: V_, role: 'Supplier' })
      .sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // verifier-2's probe: an ordinary purchase on credit; the r145
    // supplier shape; the vendor paid both bills.
    await post(f, '2025-03-01', [
      ['Office Supplies (synthetic)', 5000, 0],
      ['Creditors', 0, 5000, V_],
    ]);
    await post(f, '2025-08-01', [
      [dist, 1000, 0],
      ['Office Supplies (synthetic)', 200, 0],
      [payable, 0, 1000, R_],
      ['Creditors', 0, 200, V_],
    ]);
    await post(f, '2025-09-01', [
      [payable, 1200, 0, R_],
      ['Cash', 0, 1200],
    ]);
    await post(f, '2025-10-01', [
      ['Creditors', 5200, 0, V_],
      ['Cash', 0, 5200],
    ]);
    // The vendor prepaid 300 (their side in debit): a trade payable is
    // never a distribution.
    await post(f, '2025-11-01', [
      ['Creditors', 300, 0, V_],
      ['Cash', 0, 300],
    ]);
    // Riley returns the 200, then is paid it again: still 200 in all.
    await post(f, '2025-09-15', [
      ['Cash', 200, 0],
      [payable, 0, 200, R_],
    ]);
    await post(f, '2025-09-20', [
      [payable, 200, 0, R_],
      ['Cash', 0, 200],
    ]);
    // Riley lends 5,000; 1,000 is distributed through the loan; it is
    // repaid in full: only the 1,000 is a distribution.
    await post(f, '2025-02-01', [
      ['Cash', 5000, 0],
      [loan, 0, 5000, R_],
    ]);
    await post(f, '2025-05-01', [
      [dist, 1000, 0],
      [loan, 0, 1000, R_],
    ]);
    await post(f, '2025-06-01', [
      [loan, 6000, 0, R_],
      ['Cash', 0, 6000],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const paid = (c: string) => ({ cash: c, property: '0.00', open: '0.00' });
  const want = [
    ['2025-05-01', 'debit', R_, '1000.00', paid('1000.00')],
    ['2025-08-01', 'debit', R_, '1000.00', paid('1000.00')],
    // r149: the 200 still out is 09-20's (09-15 returned 09-01's 200).
    ['2025-09-20', 'debit', R_, '200.00', paid('200.00')],
  ];
  const show = (moves: Any[]) =>
    moves.map((m) => [m.date, m.side, m.party, m.amount, m.settledBy ?? null]);
  const Q = await company('Synthetic Vendor Paid Corp', 'c-corp');
  const moves = await run(Q, 'Dividends Paid', 'Dividends Payable');
  const r = await summary(Q);
  t.deepEqual(
    [
      show(moves),
      m2(r).filter((l: Any) => ['5a'].includes(l[0])),
      unsummed(r.scheduleM2.items),
    ],
    [want, [['5a', '2200.00']], []],
    'the vendor’s 10-01 payment, its prepayment and the loan repaid are no distribution; Riley’s 200 paid beyond the 1,000 owed is, once'
  );
  const Z = await company('Synthetic Vendor Paid S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    show(await run(Z, 'Shareholder Distributions', 'Distributions Payable')),
    want,
    'the S corporation the same'
  );
  t.end();
});

test('#102 part 2 (r146; tools-dev on r160, Product/UX’s S4-2 ruling): a payment naming a shareholder with nothing of their own to settle is their distribution when paid; another’s declaration stays open', async (t) => {
  const A_ = 'Alex (synthetic)';
  const B_ = 'Blair (synthetic)';
  const R_ = 'Riley (synthetic)';
  const run = async (f: Fyo, dist: string, payable: string) => {
    await own(f, payable, 'Current Liabilities');
    await own(f, 'Land', 'Fixed Assets');
    const other = `${payable} 2 (synthetic)`;
    await own(f, other, 'Current Liabilities');
    for (const name of [A_, B_, R_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Land', 5000, 0],
      ['Sales', 0, 55000],
    ]);
    // On another payable, all declarations paid: 300 declared and paid,
    // then 200 more paid to no one. That 200 names no shareholder, so it
    // counts for no one (it stays a debit on the payable).
    await post(f, '2025-03-01', [
      [dist, 300, 0],
      [other, 0, 300],
    ]);
    await post(f, '2025-03-05', [
      [other, 500, 0],
      ['Cash', 0, 500],
    ]);
    // tools-dev's repro: declared to Blair, paid to Alex.
    await post(f, '2025-07-01', [
      [dist, 1000, 0],
      [payable, 0, 1000, B_],
    ]);
    await post(f, '2025-12-20', [
      [payable, 1000, 0, A_],
      ['Cash', 0, 1000],
    ]);
    // Land given to Alex through the payable: theirs, in property.
    await post(f, '2025-12-22', [
      [payable, 700, 0, A_],
      ['Land', 0, 700],
    ]);
    // Blair's later declaration, open: the leftovers fall before it.
    await post(f, '2025-12-28', [
      [dist, 500, 0],
      [payable, 0, 500, B_],
    ]);
    // 600 declared to no one; Riley paid 1,000: 600 of it settles that
    // (rule 2: Riley's), 400 is Riley's beyond it.
    await post(f, '2025-08-01', [
      [dist, 600, 0],
      [payable, 0, 600],
    ]);
    await post(f, '2025-08-05', [
      [payable, 1000, 0, R_],
      ['Cash', 0, 1000],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const paid = (c: string) => ({ cash: c, property: '0.00', open: '0.00' });
  const want = [
    ['2025-03-01', 'debit', null, '300.00', paid('300.00')],
    [
      '2025-07-01',
      'debit',
      B_,
      '1000.00',
      { cash: '0.00', property: '0.00', open: '1000.00' },
    ],
    ['2025-08-01', 'debit', R_, '600.00', paid('600.00')],
    ['2025-08-05', 'debit', R_, '400.00', paid('400.00')],
    ['2025-12-20', 'debit', A_, '1000.00', paid('1000.00')],
    [
      '2025-12-22',
      'debit',
      A_,
      '700.00',
      { cash: '0.00', property: '700.00', open: '0.00' },
    ],
    [
      '2025-12-28',
      'debit',
      B_,
      '500.00',
      { cash: '0.00', property: '0.00', open: '500.00' },
    ],
  ];
  const show = (moves: Any[]) =>
    moves.map((m) => [m.date, m.side, m.party, m.amount, m.settledBy ?? null]);
  const Q = await company('Synthetic Paid Beyond Corp', 'c-corp');
  const moves = await run(Q, 'Dividends Paid', 'Dividends Payable');
  // r146c (for tools r161b): the paid-beyond movements say so, with their
  // payment's entry and day; no declaration does.
  const refOf = async (date: string) =>
    (
      (await Q.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date'],
      })) as Any[]
    ).find((e) => String(e.date).startsWith(date))?.name;
  t.deepEqual(
    moves
      .filter((m: Any) => m.paidBeyond)
      .map((m: Any) => [m.date, m.party, m.amount, m.referenceName]),
    [
      ['2025-08-05', R_, '400.00', await refOf('2025-08-05')],
      ['2025-12-20', A_, '1000.00', await refOf('2025-12-20')],
      ['2025-12-22', A_, '700.00', await refOf('2025-12-22')],
    ],
    'paidBeyond on the payments beyond, citing each payment'
  );
  t.equal(
    moves.filter(
      (m: Any) => m.paidBeyond !== undefined && m.paidBeyond !== true
    ).length,
    0,
    'never false: absent on every other movement'
  );
  const r = await summary(Q);
  t.deepEqual(
    [
      show(moves),
      moves
        .filter((m: Any) => m.date === '2025-12-20')
        .map((m: Any) => [m.account, m.against, m.kind]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      unsummed(r.scheduleM2.items),
    ],
    [
      want,
      [['Dividends Paid', ['Dividends Payable'], 'cash']],
      [
        ['5a', '3800.00'],
        ['5c', '700.00'],
      ],
      [],
    ],
    'Alex’s 1,000 counts for Alex when paid; Blair’s 1,000 stays open for Blair; Riley 600 + 400; Alex’s land in property; an unnamed 200 paid beyond counts for no one'
  );
  const Z = await company('Synthetic Paid Beyond S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    show(await run(Z, 'Shareholder Distributions', 'Distributions Payable')),
    want,
    'the S corporation the same (tools-dev pins 16d and the K-1s)'
  );
  t.end();
});

test('#102 part 2 (r145; tools-dev and Product/UX on tools r159, S2-1 rule 2): a payment naming a shareholder counts under them, whatever declaration it settles; a declaration’s payable line names it', async (t) => {
  const A_ = 'Alex (synthetic)';
  const B_ = 'Blair (synthetic)';
  const R_ = 'Riley (synthetic)';
  const run = async (
    f: Fyo,
    dist: string,
    payable: string,
    backParty?: string
  ) => {
    await own(f, payable, 'Current Liabilities');
    for (const name of [A_, B_, R_])
      await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
    // The shareholders, for the S corporation’s named equity line.
    if (backParty)
      for (const party of [A_, B_, R_])
        await f.doc
          .getNewDoc('Shareholding', {
            party,
            shares: 100,
            effectiveFrom: parseCalendarDate('2025-01-01'),
            kind: 'issued',
            changeDate: parseCalendarDate('2025-01-01'),
            approverId: 'Owner (synthetic)',
            reason: 'synthetic',
          })
          .sync();
    await post(f, '2025-01-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    // tools-dev’s repro: declared to no one, paid to Blair.
    await post(f, '2025-07-01', [
      [dist, 1000, 0],
      [payable, 0, 1000],
    ]);
    await post(f, '2025-08-01', [
      [payable, 1000, 0, B_],
      ['Cash', 0, 1000],
    ]);
    // Declared to no one, paid 600 to Alex and 400 to Blair.
    await post(f, '2025-08-15', [
      [dist, 1000, 0],
      [payable, 0, 1000],
    ]);
    await post(f, '2025-08-20', [
      [payable, 600, 0, A_],
      [payable, 400, 0, B_],
      ['Cash', 0, 1000],
    ]);
    // Product/UX’s payback: Riley declared 1,000 while Alex paid 300 back
    // (named on the equity line on an S corporation only: core r109);
    // Riley paid later.
    await post(f, '2025-09-01', [
      [dist, 1000, 0],
      [payable, 0, 1000, R_],
      ['Cash', 300, 0],
      backParty ? [dist, 0, 300, backParty] : [dist, 0, 300],
    ]);
    await post(f, '2025-12-20', [
      [payable, 1000, 0, R_],
      ['Cash', 0, 1000],
    ]);
    return equityMovements(f, await corpChart(f, []), [dist], {
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    });
  };
  const paid = (c: string) => ({ cash: c, property: '0.00', open: '0.00' });
  const want = [
    ['2025-07-01', 'debit', B_, '1000.00', paid('1000.00')],
    ['2025-08-15', 'debit', A_, '600.00', paid('600.00')],
    ['2025-08-15', 'debit', B_, '400.00', paid('400.00')],
    ['2025-09-01', 'debit', R_, '1000.00', paid('1000.00')],
  ];
  const back = (party: string | null) => [
    '2025-09-01',
    'credit',
    party,
    '300.00',
    null,
  ];
  const show = (moves: Any[]) =>
    moves.map((m) => [m.date, m.side, m.party, m.amount, m.settledBy ?? null]);
  const Q = await company('Synthetic Named Payment Corp', 'c-corp');
  const moves = await run(Q, 'Dividends Paid', 'Dividends Payable');
  const r = await summary(Q);
  t.deepEqual(
    [
      show(moves),
      m2(r).filter((l: Any) => ['3', '5a'].includes(l[0])),
      unsummed(r.scheduleM2.items),
    ],
    [
      [...want, back(null)],
      [
        ['3', '300.00'],
        ['5a', '3000.00'],
      ],
      [],
    ],
    'Blair’s payment names 07-01; 08-15 split 600 Alex / 400 Blair by who was paid; 09-01 is Riley’s (its payable line), not unnamed for Alex’s paid-back 300'
  );
  const Z = await company('Synthetic Named Payment S Corp', 's-corp');
  const reParent = (await Z.doc.getDoc('Account', 'Retained Earnings'))
    .parentAccount as string;
  await own(Z, 'Shareholder Distributions', reParent);
  t.deepEqual(
    show(
      await run(Z, 'Shareholder Distributions', 'Distributions Payable', A_)
    ),
    [...want, back(A_)],
    'the S corporation the same (tools-dev pins the K-1s)'
  );
  t.end();
});

test('#102 part 2 (r143; verifier-2 r141 S4-1): a declaring entry with a Cash row per payee; rows each smaller than what the entry’s payment took, on one account and across two', async (t) => {
  const Y = await company('Synthetic Payee Rows Corp', 'c-corp');
  await own(Y, 'Dividends Payable', 'Current Liabilities');
  await own(Y, 'Land', 'Fixed Assets');
  await own(Y, 'Plant Equipment', 'Fixed Assets');
  const A_ = 'Alex (synthetic)';
  const B_ = 'Blair (synthetic)';
  const C_ = 'Casey (synthetic)';
  const R_ = 'Riley (synthetic)';
  const J_ = 'Jordan (synthetic)';
  for (const name of [A_, B_, C_, R_, J_])
    await Y.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(Y, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Land', 5000, 0],
    ['Plant Equipment', 5000, 0],
    ['Sales', 0, 60000],
  ]);
  for (const [date, party, amount] of [
    ['2025-03-01', A_, 300],
    ['2025-03-02', B_, 500],
    ['2025-03-03', R_, 600],
    ['2025-03-04', J_, 500],
  ] as [string, string, number][])
    await post(Y, date, [
      ['Dividends Paid', amount, 0],
      ['Dividends Payable', 0, amount, party],
    ]);
  // P5: Casey’s 2,000, 1,000 in cash now; Alex’s 300 paid by its own row.
  // (A Cash row takes no party, so the ledger posts one Cash row per entry:
  // the case below on Land is the one with rows apart on one account.)
  await post(Y, '2025-06-01', [
    ['Dividends Paid', 2000, 0],
    ['Dividends Payable', 0, 1000, C_],
    ['Cash', 0, 1000],
    ['Dividends Payable', 300, 0, A_],
    ['Cash', 0, 300],
  ]);
  // Blair’s 500 out of three Cash rows (one ledger row of 1,000).
  await post(Y, '2025-07-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 500, C_],
    ['Dividends Payable', 500, 0, B_],
    ['Cash', 0, 300],
    ['Cash', 0, 300],
    ['Cash', 0, 400],
  ]);
  // Riley’s 600 takes from Land 400 and Plant Equipment 400.
  await post(Y, '2025-08-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 800, C_],
    ['Dividends Payable', 600, 0, R_],
    ['Land', 0, 400],
    ['Plant Equipment', 0, 400],
  ]);
  // Jordan’s 500 out of two Land rows of 400, one per payee (Land, untyped,
  // takes a party, so the ledger keeps both rows): each row under 500.
  await post(Y, '2025-09-01', [
    ['Dividends Paid', 1000, 0],
    ['Dividends Payable', 0, 700, C_],
    ['Dividends Payable', 500, 0, J_],
    ['Land', 0, 400, J_],
    ['Land', 0, 400, C_],
  ]);
  const r = await summary(Y);
  t.deepEqual(
    [
      r.scheduleM2.items.map((m: Any) => [
        m.line,
        m.date,
        m.amount,
        m.settledBy ?? null,
      ]),
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      unsummed(r.scheduleM2.items),
    ],
    [
      [
        [
          '5a',
          '2025-03-01',
          '300.00',
          { cash: '300.00', property: '0.00', open: '0.00' },
        ],
        [
          '5a',
          '2025-03-02',
          '500.00',
          { cash: '500.00', property: '0.00', open: '0.00' },
        ],
        [
          '5c',
          '2025-03-03',
          '600.00',
          { cash: '0.00', property: '600.00', open: '0.00' },
        ],
        [
          '5c',
          '2025-03-04',
          '500.00',
          { cash: '0.00', property: '500.00', open: '0.00' },
        ],
        [
          '5a',
          '2025-06-01',
          '2000.00',
          { cash: '1000.00', property: '0.00', open: '1000.00' },
        ],
        [
          '5a',
          '2025-07-01',
          '1000.00',
          { cash: '500.00', property: '0.00', open: '500.00' },
        ],
        [
          '5a',
          '2025-08-01',
          '800.00',
          { cash: '0.00', property: '0.00', open: '800.00' },
        ],
        // Given straight in the entry, not through the payable: no
        // settledBy, as any property dividend paid at once.
        ['5c', '2025-08-01', '200.00', null],
        [
          '5a',
          '2025-09-01',
          '700.00',
          { cash: '0.00', property: '0.00', open: '700.00' },
        ],
        ['5c', '2025-09-01', '300.00', null],
      ],
      [
        ['5a', '5300.00'],
        ['5c', '1600.00'],
      ],
      [],
    ],
    'Alex’s 300 by its own Cash row, Casey’s 1,000 by the other; 07-01: Blair’s 500 out of 1,000 in three rows leaves 500 cash for Casey’s 1,000 (500 open); 08-01: Riley’s 600 out of Land 400 + Plant Equipment 400 leaves 200 property, 800 open; 09-01: Jordan’s 500 out of two Land rows of 400 leaves 300, not 400 (uncapped) nor 0 (each row taking the whole 500)'
  );
  t.end();
});

test('#102 part 2 (r140; Product/UX r139c/d S4s): an Opening Entry on the year’s first day, the books begun earlier, is owed at the start; each payment to the expense dated in the CSV', async (t) => {
  const M = await company('Synthetic Mid Books Corp', 'c-corp');
  await own(M, 'Dividends Payable', 'Current Liabilities');
  await own(M, 'Income Tax Payable', 'Current Liabilities');
  await own(M, 'Federal Income Tax Expense', 'Indirect Expenses');
  await own(M, 'Land', 'Fixed Assets');
  // The books began 2024-06-30; the 2025 Opening Entry restates them.
  await post(M, '2024-06-30', [
    ['Cash', 1000, 0],
    ['Capital Stock', 0, 1000],
  ]);
  await post(
    M,
    '2025-01-01',
    [
      ['Cash', 60000, 0],
      ['Dividends Payable', 0, 500],
      ['Income Tax Payable', 0, 800],
      ['Capital Stock', 0, 58700],
    ],
    'Opening Entry'
  );
  await post(M, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Land', 5000, 0],
    ['Sales', 0, 55000],
  ]);
  await post(M, '2025-03-01', [
    ['Dividends Payable', 500, 0],
    ['Cash', 0, 500],
  ]);
  await post(M, '2025-04-15', [
    ['Income Tax Payable', 1800, 0],
    ['Cash', 0, 1800],
  ]);
  await post(M, '2025-05-01', [
    ['Federal Income Tax Expense', 300, 0],
    ['Cash', 0, 300],
  ]);
  await post(M, '2025-07-01', [
    ['Federal Income Tax Expense', 200, 0],
    ['Cash', 0, 200],
  ]);
  await post(M, '2025-11-01', [
    ['Dividends Paid', 4000, 0],
    ['Dividends Payable', 0, 4000],
  ]);
  await post(M, '2025-11-20', [
    ['Dividends Payable', 3000, 0],
    ['Cash', 0, 3000],
  ]);
  await post(M, '2025-11-25', [
    ['Dividends Payable', 1000, 0],
    ['Land', 0, 1000],
  ]);
  const r = await summary(M);
  const csv = (
    (
      await invokeAgentTool(M, 'get_form_1120_summary', {
        taxYear: '2025',
        format: 'csv',
      })
    ).result as Any
  ).csv as string;
  t.deepEqual(
    [
      m2(r).filter((l: Any) => ['5a', '5c'].includes(l[0])),
      r.scheduleM2.paidFromLastYear.payments.map((p: Any) => [
        p.date,
        p.amount,
        p.kind,
      ]),
      r.estimatedTax.earlierYear.payments.map((p: Any) => [p.date, p.amount]),
      r.estimatedTax.payments.map((p: Any) => [
        p.date,
        p.amount,
        p.installment,
      ]),
      r.estimatedTax.paidToExpense.map((e: Any) => [
        e.account,
        e.amount,
        e.payments.map((p: Any) => [p.date, p.amount]),
      ]),
      csv
        .split('\n')
        .filter((l) => l.includes('paid to the expense: not read'))
        .map((l) => l.split(',').slice(0, 5).join(',')),
    ],
    [
      [
        ['5a', '3000.00'],
        ['5c', '1000.00'],
      ],
      [['2025-03-01', '500.00', 'cash']],
      [['2025-04-15', '800.00']],
      [['2025-04-15', '1000.00', 1]],
      [
        [
          'Federal Income Tax Expense',
          '500.00',
          [
            ['2025-05-01', '300.00'],
            ['2025-07-01', '200.00'],
          ],
        ],
      ],
      [
        'estimatedTax-payment,2025-05-01,Federal Income Tax Expense,300.00,paid to the expense: not read',
        'estimatedTax-payment,2025-07-01,Federal Income Tax Expense,200.00,paid to the expense: not read',
      ],
    ],
    'the 2025-01-01 Opening Entry’s 500 and 800 are owed at the start: the 03-01 payment is last year’s (5a 3,000 / 5c 1,000, not 3,500 / 500); 800 of the 04-15 tax is an earlier year’s; each payment to the expense its own dated row'
  );
  // Left out on purpose: such an entry touching retained earnings is that
  // day’s declaration, as Schedule L reads it.
  const N = await company('Synthetic Mid Books Declared Corp', 'c-corp');
  await own(N, 'Dividends Payable', 'Current Liabilities');
  await post(N, '2024-06-30', [
    ['Cash', 1000, 0],
    ['Capital Stock', 0, 1000],
  ]);
  await post(
    N,
    '2025-01-01',
    [
      ['Retained Earnings', 500, 0],
      ['Dividends Payable', 0, 500],
    ],
    'Opening Entry'
  );
  await post(N, '2025-03-01', [
    ['Dividends Payable', 500, 0],
    ['Cash', 0, 500],
  ]);
  const n = await summary(N);
  t.deepEqual(
    [
      n.scheduleM2.items.map((m: Any) => [m.line, m.date, m.amount]),
      n.scheduleM2.paidFromLastYear.total,
    ],
    [[['5a', '2025-01-01', '500.00']], '0.00'],
    'an Opening Entry debiting retained earnings on the first day stays that day’s declaration'
  );
  t.end();
});

test('#102 part 2 (r140; agreed with tools-dev, Product/UX words-r140): the tax depreciation given puts line 20 at it and M-1 5a or 8a takes the difference; not given, line 20 says how', async (t) => {
  const D = await company('Synthetic Depreciation Corp', 'c-corp');
  await own(D, 'Depreciation Expense', 'Indirect Expenses');
  await post(D, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(D, '2025-12-31', [
    ['Depreciation Expense', 10000, 0],
    ['Accumulated Depreciation', 0, 10000],
  ]);
  const read = async (f: Fyo, taxDepreciation?: string) =>
    (
      await invokeAgentTool(f, 'get_form_1120_summary', {
        taxYear: '2025',
        ...(taxDepreciation === undefined ? {} : { taxDepreciation }),
      })
    ).result as Any;
  const shape = (r: Any) => {
    const l20 = r.page1.find((l: Any) => l.line === '20');
    const m = (line: string) =>
      r.scheduleM1.lines.find((l: Any) => l.line === line);
    return [
      r.taxDepreciation,
      [l20.amount, l20.note],
      p1(r, ['28'])[0][1],
      ['5', '5a', '8', '8a', '9', '10'].map((l) => m(l).amount),
      [m('5a').note, m('8a').note],
      r.scheduleM1.items
        .filter((i: Any) => /epreciation/.test(i.key))
        .map((i: Any) => [i.line, i.key, i.amount]),
      r.tie.differences
        .filter((d: Any) => d.kind === 'depreciation')
        .map((d: Any) => [d.amount, d.why]),
      [r.tie.ties, r.scheduleM1.tie.ties],
      r.forThePreparer.find((x: Any) => x.item === 'form-4562')?.note ?? null,
    ];
  };
  const none = await read(D);
  t.deepEqual(
    shape(none).slice(0, 4),
    [
      null,
      [
        '10000.00',
        'The books’ depreciation, 10,000.00. If the tax depreciation (Form 4562) differs, give it, and the difference goes on Schedule M-1.',
      ],
      '40000.00',
      ['0.00', null, null, null, '0.00', '40000.00'],
    ],
    'not given: line 20 is the books’ 10,000 and says the option; 5a/8/8a the preparer’s'
  );
  t.deepEqual(
    shape(await read(D, '7000.00')),
    [
      '7000.00',
      [
        '7000.00',
        'The tax figure given (Form 4562): 7,000.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 5a.',
      ],
      '43000.00',
      ['3000.00', '3000.00', '0.00', '0.00', '0.00', '43000.00'],
      [
        'The books’ depreciation, 10,000.00, less the tax figure given, 7,000.00.',
        'None: the tax figure given is less than the books’ depreciation (line 5a).',
      ],
      [['5a', 'bookDepreciation', '3000.00']],
      [
        [
          '3000.00',
          'the tax depreciation given (Form 4562), 7,000.00, in place of the books’ 10,000.00',
        ],
      ],
      [true, true],
      'Line 20 uses the tax figure given, 7,000.00. Form 4562 itself is the preparer’s.',
    ],
    'given less: line 20 7,000; 5a 3,000; line 28 and M-1 line 10 43,000'
  );
  t.deepEqual(
    shape(await read(D, '12000.00')).slice(1, 8),
    [
      [
        '12000.00',
        'The tax figure given (Form 4562): 12,000.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 8a.',
      ],
      '38000.00',
      ['0.00', '0.00', '2000.00', '2000.00', '2000.00', '38000.00'],
      [
        'None: the tax figure given is more than the books’ depreciation (line 8a).',
        'The tax figure given, 12,000.00, less the books’ depreciation, 10,000.00.',
      ],
      [['8a', 'taxDepreciation', '2000.00']],
      [
        [
          '-2000.00',
          'the tax depreciation given (Form 4562), 12,000.00, in place of the books’ 10,000.00',
        ],
      ],
      [true, true],
    ],
    'given more: 8a 2,000 (a deduction), 8 and 9 the same; line 28 38,000'
  );
  t.deepEqual(
    shape(await read(D, '10000.00')).slice(1, 8),
    [
      [
        '10000.00',
        'The tax figure given (Form 4562): 10,000.00, the same as the books’.',
      ],
      '40000.00',
      ['0.00', '0.00', '0.00', '0.00', '0.00', '40000.00'],
      [
        'None: the tax figure given equals the books’ depreciation.',
        'None: the tax figure given equals the books’ depreciation.',
      ],
      [],
      [],
      [true, true],
    ],
    'given equal: 5a and 8a 0.00, no item, no difference'
  );
  t.deepEqual(
    shape(await read(D, '0.00')).slice(1, 4),
    [
      [
        '0.00',
        'The tax figure given (Form 4562): 0.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 5a.',
      ],
      '50000.00',
      ['10000.00', '10000.00', '0.00', '0.00', '0.00', '50000.00'],
    ],
    'given 0.00 (Product/UX S4): 5a takes all of the books’ 10,000'
  );
  // No depreciation in the books (Product/UX S3-3).
  const E = await company('Synthetic No Depreciation Corp', 'c-corp');
  await post(E, '2025-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  const e = shape(await read(E, '5000.00'));
  t.deepEqual(
    [e[1], e[2], e[3], e[7], e[8]],
    [
      [
        '5000.00',
        'The books show no depreciation. The tax figure given, 5,000.00, is all on Schedule M-1, line 8a.',
      ],
      '45000.00',
      ['0.00', '0.00', '5000.00', '5000.00', '5000.00', '45000.00'],
      [true, true],
      'Line 20 uses the tax figure given, 5,000.00. Form 4562 itself is the preparer’s.',
    ],
    'no book depreciation: all 5,000 on 8a'
  );
  const csvOf = async (taxDepreciation?: string) =>
    String(
      (
        (
          await invokeAgentTool(D, 'get_form_1120_summary', {
            taxYear: '2025',
            format: 'csv',
            ...(taxDepreciation === undefined ? {} : { taxDepreciation }),
          })
        ).result as Any
      ).csv
    )
      .split('\n')
      .filter((l) => l.startsWith('taxDepreciation,'));
  t.deepEqual(
    [
      await csvOf(),
      await csvOf('7000.00'),
      await refusal(read(D, '-5')),
      await refusal(read(D, '1.234')),
    ].map((x) => (Array.isArray(x) && x.length === 3 ? x.slice(0, 2) : x)),
    [
      ['taxDepreciation,,,not given or saved: line 20 is the books’ depreciation'],
      [
        'taxDepreciation,7000.00,,given: line 20 is this figure; Schedule M-1 reconciles the books’',
      ],
      ['VALIDATION_ERROR', 'taxDepreciation'],
      ['VALIDATION_ERROR', 'taxDepreciation'],
    ],
    'the CSV says which figure line 20 used; a negative or sub-cent figure refused'
  );
  // The view takes the same figure.
  const OWNER = 'test-approver-token-form1120-dep-0123456789abcdef';
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  try {
    const v = (await handleViewRequest(
      {
        method: 'GET',
        route: 'form-1120-summary',
        query: { taxYear: '2025', taxDepreciation: '7000.00' },
        headers: { authorization: `Bearer ${OWNER}` },
      } as Any,
      { getFyo: () => D } as Any
    )) as { status?: number; payload: Any };
    t.deepEqual(
      [
        v.status ?? 200,
        v.payload.form1120.taxDepreciation,
        p1(v.payload.form1120, ['20', '28']),
      ],
      [
        200,
        '7000.00',
        [
          ['20', '7000.00'],
          ['28', '43000.00'],
        ],
      ],
      'the view passes taxDepreciation through'
    );
  } finally {
    if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = was;
  }
  t.end();
});

test('#102 (r142; Product/UX r157 S4, the lead): formatOwnerAmount groups thousands in sentences; the 1120 and Schedule C say 10,000.00; the 990 keeps its whole-dollar words', async (t) => {
  t.deepEqual(
    [
      0n,
      5n,
      99n,
      100n,
      99999n,
      100000n,
      -200000n,
      -50n,
      100000000n,
      123456789n,
    ].map((c) => formatOwnerAmount(c)),
    [
      '0.00',
      '0.05',
      '0.99',
      '1.00',
      '999.99',
      '1,000.00',
      '\u22122,000.00',
      '\u22120.50',
      '1,000,000.00',
      '1,234,567.89',
    ],
    'cents in; grouped, two decimals, the sign first'
  );
  t.deepEqual(
    [
      formatOwnerAmount('250000.00'),
      formatOwnerAmount('-18000.5'),
      formatOwnerAmount(100000n, { dropZeroCents: true }),
      formatOwnerAmount(123456n, { dropZeroCents: true }),
      formatOwnerAmount(0n, { dropZeroCents: true }),
    ],
    ['250,000.00', '\u221218,000.50', '1,000', '1,234.56', '0'],
    'a decimal string in; the 990’s whole dollars without .00'
  );
  // The preparer items and the schedules’ notes on the 1120.
  const s = await summary(S);
  const j = await summary(J);
  const e = j.forThePreparer.find((x: Any) => x.item === 'form-1125-e');
  t.deepEqual(
    [
      /both under 250,000\.00:/.test(s.schedules.note),
      /are 10,000,000\.00 or more:/.test(j.schedules.note),
      /^Total receipts are [\d,]+\.\d\d, 500,000\.00 or more: Form 1125-E/.test(
        e?.note ?? ''
      ),
      /\d{4}\.\d\d/.test(
        [s.schedules.note, j.schedules.note, e?.note ?? ''].join(' ')
      ),
    ],
    [true, true, true, false],
    'the small corporation’s, M-3’s and Form 1125-E’s limits grouped; no ungrouped amount left'
  );
  // Schedule C (2026): line 24b and the not-final note.
  const C = await company(
    'Synthetic Separators Studio',
    'sole-proprietor',
    '2026-01-01'
  );
  await own(C, 'Business Meals', 'Indirect Expenses');
  await own(C, 'Quixotic Outlays', 'Indirect Expenses');
  await post(C, '2026-02-02', [
    ['Cash', 60000, 0],
    ['Sales', 0, 60000],
  ]);
  await post(C, '2026-03-02', [
    ['Business Meals', 3000, 0],
    ['Quixotic Outlays', 1250, 0],
    ['Cash', 0, 4250],
  ]);
  const sc = (
    await invokeAgentTool(C, 'get_schedule_c_summary', { year: '2026' })
  ).result as Any;
  t.deepEqual(
    [
      sc.lines.find((l: Any) => l.line === '24b').note,
      /is left out of line 31 until it is placed, which makes it 1,250\.00 higher\./.test(
        sc.lines.find((l: Any) => l.line === '31').note
      ),
      /, which makes it 1,250\.00 higher; place each/.test(sc.tie.note),
      sc.lines.find((l: Any) => l.line === '24b').amount,
    ],
    ['3,000.00 of meals at 50%: 1,500.00', true, true, '1500.00'],
    'Schedule C’s sentences grouped; its amounts plain'
  );
  t.end();
});

test('#102 (r142b; Product/UX on words-r142): never the process locale; the CSV keeps its columns; years and form numbers untouched; the 990 keeps cents and never rounds across a limit', async (t) => {
  // 1. The process locale (and Intl itself) changes nothing.
  const saved = {
    lang: process.env.LANG,
    lcAll: process.env.LC_ALL,
    nf: Intl.NumberFormat,
    numLocale: Number.prototype.toLocaleString,
    bigLocale: BigInt.prototype.toLocaleString,
  };
  const out: string[] = [];
  try {
    for (const loc of ['pl_PL.UTF-8', 'vi_VN.UTF-8']) {
      process.env.LANG = loc;
      process.env.LC_ALL = loc;
      // A locale-reading formatter would print "10 000,00" / "10.000,00".
      (Intl as Any).NumberFormat = function () {
        throw new Error('the process locale was read');
      };
      Number.prototype.toLocaleString = function () {
        return '10.000,00';
      };
      BigInt.prototype.toLocaleString = function () {
        return '10.000,00';
      };
      out.push(formatOwnerAmount(1000000n), formatOwnerAmount('-1234.50'));
    }
  } finally {
    (Intl as Any).NumberFormat = saved.nf;
    Number.prototype.toLocaleString = saved.numLocale;
    BigInt.prototype.toLocaleString = saved.bigLocale;
    for (const [k, v] of [
      ['LANG', saved.lang],
      ['LC_ALL', saved.lcAll],
    ] as const)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  }
  t.deepEqual(
    out,
    ['10,000.00', '\u22121,234.50', '10,000.00', '\u22121,234.50'],
    'pl-PL and vi-VN: still en-US grouping'
  );
  // 2. The CSV: a note whose only comma is an amount’s stays one column.
  const csv = String(
    (
      (
        await invokeAgentTool(A, 'get_form_1120_summary', {
          taxYear: '2025',
          format: 'csv',
        })
      ).result as Any
    ).csv
  );
  const fields = (line: string) => {
    const f: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q && ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = !q;
      else if (ch === ',' && !q) {
        f.push(cur);
        cur = '';
      } else cur += ch;
    }
    f.push(cur);
    return f;
  };
  const page1 = csv.split('\n').filter((l) => l.startsWith('page1,'));
  const meals = page1.map(fields).find((f) => f[1] === '26');
  t.deepEqual(
    [[...new Set(page1.map((l) => fields(l).length))], meals?.[5], meals?.[3]],
    [[6], 'Includes meals at 50%: 1,500.00 of 3,000.00.', '2200.00'],
    'every page1 row has the header’s 6 columns; the note read back whole; the amount column plain'
  );
  // 3. Only amounts change: the year, the form and line numbers stay.
  const e = (await summary(J)).forThePreparer.find(
    (x: Any) => x.item === 'form-1125-e'
  );
  t.ok(
    /^Total receipts are \d{1,3}(,\d{3})*\.\d\d, 500,000\.00 or more: Form 1125-E, Compensation of Officers \(Instructions for Form 1120 \(2025\), https:\/\/www\.irs\.gov\/instructions\/i1120, Line 12\)\.$/.test(
      e?.note ?? ''
    ),
    `the 1125-E note: "2025", "1120", "1125-E" and "Line 12" untouched, the amounts grouped (${e?.note})`
  );
  // 4. The 990: cents kept, no rounding across 200,000.
  const known = new Map([
    [
      2024,
      {
        fiscalYear: 2024,
        amount: toCents('60000.00'),
        source: 'stated' as const,
      },
    ],
    [
      2025,
      {
        fiscalYear: 2025,
        amount: toCents('60000.00'),
        source: 'stated' as const,
      },
    ],
    [
      2026,
      {
        fiscalYear: 2026,
        amount: toCents('199999.50'),
        source: 'stated' as const,
      },
    ],
  ]);
  const d = decideReturn({
    fiscalYear: 2026,
    grossReceipts: toCents('199999.50'),
    grossReceiptsComplete: true,
    totalAssets: toCents('100000.00'),
    normally: normallyTest(2026, 2020, known),
  });
  t.deepEqual(
    [d.returnType, d.reasons.find((r) => r.startsWith('gross receipts 1'))],
    [
      '990-EZ',
      'gross receipts 199,999.50 under 200,000 and total assets 100,000 under 500,000, so 990-EZ',
    ],
    'the 990: 199,999.50 keeps its cents, under 200,000; whole dollars stay without .00'
  );
  t.end();
});

test('#102: refused: a year Pacioli has no form for, a year the IRS hasn’t published, a sole proprietor', async (t) => {
  t.deepEqual(
    [
      await refusal(summary(A, '2026')),
      await refusal(summary(A, '2024')),
      await refusal(summary(P)),
      await refusal(summary(V)),
    ],
    [
      [
        'VALIDATION_ERROR',
        'taxYear',
        "taxYear: The IRS hasn't published the 2026 Form 1120 yet; Pacioli will add it when it does.",
      ],
      [
        'VALIDATION_ERROR',
        'taxYear',
        "taxYear: Pacioli has Form 1120 for 2025 only (the form's lines and rules come from that year's IRS form and instructions); 2024 isn't in its table, so there is no summary for it.",
      ],
      [
        'BUSINESS_RULE_VIOLATION',
        'FORM_1120_NOT_A_C_CORPORATION',
        'The Form 1120 summary is for a US C corporation (organization type "c-corp") on the tax year\'s last day, 2025-12-31; this company is of type "sole-proprietor". An S corporation files Form 1120-S, a sole proprietor Schedule C.',
      ],
      [
        'BUSINESS_RULE_VIOLATION',
        'FORM_1120_NOT_A_C_CORPORATION',
        'The Form 1120 summary is for a US C corporation (organization type "c-corp") on the tax year\'s last day, 2025-12-31; this company is not a US company.',
      ],
    ],
    'in words'
  );
  t.end();
});

test('#102 (core2 r151; ui-dev, Product/UX r159 S3-1): the schedules note names no field and no “later version”', async (t) => {
  const small = await company('Synthetic Schedules Small Corp', 'c-corp');
  await post(small, '2025-03-01', [
    ['Cash', 1000, 0],
    ['Sales', 0, 1000],
  ]);
  const big = await company('Synthetic Schedules Large Corp', 'c-corp');
  await post(big, '2025-03-01', [
    ['Cash', 300000, 0],
    ['Sales', 0, 300000],
  ]);
  const of = async (f: Fyo) => {
    const x = (await summary(f)).schedules;
    return [x.smallCorporation.small, x.smallCorporation.limit, x.note];
  };
  t.deepEqual(
    [await of(small), await of(big)],
    [
      [
        true,
        '250000.00',
        "Total receipts and total assets at the year's end are both under 250,000.00: Schedule K question 13 is Yes, and Schedules L, M-1 and M-2 aren't required (shown anyway). Question 13 then asks for the year's cash distributions and the book value of property distributions.",
      ],
      [false, '250000.00', 'Schedules L, M-1 and M-2 are required.'],
    ],
    'the limit a plain amount; the notes in words only'
  );
  t.end();
});

test('#102 (core2 r148; ui-dev, Product/UX words-r159 S3-1): the gate’s details carry onDay, the tax year’s last day, when it runs for a year', async (t) => {
  const details = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return (e as AgentToolError).details;
    }
  };
  t.deepEqual(
    [await details(summary(P)), await details(setLine(P, 'Salary', '13'))],
    [
      {
        reason: 'FORM_1120_NOT_A_C_CORPORATION',
        organizationType: 'sole-proprietor',
        countryCode: 'us',
        onDay: '2025-12-31',
      },
      {
        reason: 'FORM_1120_NOT_A_C_CORPORATION',
        organizationType: 'sole-proprietor',
        countryCode: 'us',
      },
    ],
    'the summary names the day; set_account_form_1120_line has no year, so no onDay'
  );
  t.end();
});

test('#102: the Standard chart’s defaults, pinned one by one', async (t) => {
  const accounts = (await A.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'accountType', 'isGroup', 'parentAccount'],
  })) as Any[];
  const parents = (name: string) => {
    const out: string[] = [];
    let at = accounts.find((a) => a.name === name)?.parentAccount;
    while (at) {
      out.push(at);
      at = accounts.find((a) => a.name === at)?.parentAccount;
    }
    return out;
  };
  const y = FORM_1120_YEARS[0];
  const placed = (a: Any) => {
    if (a.rootType === 'Income' || a.rootType === 'Expense') {
      const d = defaultCorpKey(a);
      if (!d) return 'unmapped';
      const w = y.places[d.key];
      return 'outside' in w ? 'outside' : w.line;
    }
    const d = defaultLKey({ ...a, parents: parents(a.name) });
    return d
      ? `L${y.scheduleL.find((l) => l.keys?.includes(d.key))?.line}`
      : 'unmapped';
  };
  const own = new Set([
    'Federal Income Tax Expense',
    'Business Meals',
    'Tax Penalties',
    'Quixotic Outlays',
  ]);
  const got = Object.fromEntries(
    accounts
      .filter((a) => !a.isGroup && !own.has(a.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => [a.name, placed(a)])
  );
  t.deepEqual(
    got,
    {
      'Accumulated Depreciation': 'L10b',
      'Administrative Expenses': '26',
      Bank: 'L1',
      'Bank Overdraft Account': 'L17',
      Buildings: 'L10a',
      'Capital Equipments': 'L10a',
      'Capital Stock': 'L22b',
      Cash: 'L1',
      'Cash Over/Short': '26',
      'Commission on Sales': '26',
      'Cost of Goods Sold': '2',
      Creditors: 'L16',
      Debtors: 'L2a',
      Depreciation: '20',
      Discounts: '1b',
      'Dividends Paid': 'L25',
      'Earnest Money': 'L6',
      'Electronic Equipments': 'L10a',
      'Entertainment Expenses': 'outside',
      'Exchange Gain/Loss': '26',
      'Expenses Included In Valuation': '2',
      'Freight and Forwarding Charges': '26',
      'Furnitures and Fixtures': 'L10a',
      'Gain/Loss on Asset Disposal': 'outside',
      'Legal Expenses': '26',
      'Marketing Expenses': '22',
      'Miscellaneous Expenses': '26',
      'Office Equipments': 'L10a',
      'Office Maintenance Expenses': '14',
      'Office Rent': '16',
      'Opening Balance Equity': 'L26',
      'Payroll Payable': 'L18',
      'Plants and Machineries': 'L10a',
      'Postal Expenses': '26',
      'Print and Stationery': '26',
      'Retained Earnings': 'L25',
      'Round Off': '26',
      Salary: '13',
      Sales: '1a',
      'Sales Expenses': '26',
      'Secured Loans': 'L20',
      Service: '1a',
      Softwares: 'L10a',
      'Stock Adjustment': '2',
      'Stock In Hand': 'L3',
      'Stock Received But Not Billed': 'L18',
      'Telephone Expenses': '26',
      'Temporary Opening': 'L14',
      'Travel Expenses': '26',
      'Unsecured Loans': 'L20',
      'Utility Expenses': '26',
      'Write Off': '15',
    },
    'every leaf account of the US Standard chart on its 2025 line (Duties and Taxes, Investments, Loans and Advances, Tax Assets are groups there: their accounts take the group’s default)'
  );
  t.end();
});

test('#102: the schema’s options are the table’s values; the small-corporation test is strict', async (t) => {
  const options = (field: string) =>
    (usAccount.fields.find((f) => f.fieldname === field) as Any).options
      .map((o: Any) => o.value)
      .filter(Boolean);
  t.deepEqual(
    [options('form1120Line'), options('scheduleLLine')],
    [[...FORM_1120_LINE_VALUES], [...SCHEDULE_L_LINE_VALUES]],
    'Account.form1120Line and Account.scheduleLLine'
  );
  const limit = FORM_1120_YEARS[0].limits[0];
  t.deepEqual(
    [
      smallCorporationTest(
        { totalReceipts: 24999999n, totalAssets: 24999999n },
        limit
      ).small,
      smallCorporationTest({ totalReceipts: 25000000n, totalAssets: 0n }, limit)
        .small,
      smallCorporationTest({ totalReceipts: 0n, totalAssets: 25000000n }, limit)
        .small,
    ],
    [true, false, false],
    'both under 250,000.00; 250,000.00 itself is not under'
  );
  t.end();
});

test('#102 r159 (verifier-2’s r157 Q5 and r156 S4): a return across two carried payments takes the oldest first; after a partial declaration too', async (t) => {
  const R_ = 'Riley (synthetic)';
  const P = 'Dividends Payable';
  const jeOf = async (f: Fyo, day: string) =>
    (
      (await f.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { userRemark: `synthetic Journal Entry ${day}` },
      })) as Any[]
    )[0].name as string;
  /** A July year from 2023: Riley paid 300 (tax year 2023) and 700 (2024). */
  const start = async (name: string) => {
    const F = await company(name, 'c-corp', '2023-07-01');
    await own(F, P, 'Current Liabilities');
    await F.doc
      .getNewDoc(ModelNameEnum.Party, { name: R_, role: 'Both' })
      .sync();
    await post(F, '2023-07-02', [
      ['Cash', 50000, 0],
      ['Sales', 0, 50000],
    ]);
    await post(F, '2024-03-01', [
      [P, 300, 0, R_],
      ['Cash', 0, 300],
    ]);
    await post(F, '2025-06-20', [
      [P, 700, 0, R_],
      ['Cash', 0, 700],
    ]);
    return F;
  };
  const read = async (f: Fyo) => {
    const y = await summary(f);
    return [
      y.scheduleM2.items
        .filter((i: Any) => i.line === '3')
        .map((i: Any) => [i.amount, i.note]),
      y.scheduleM2.tie.line8,
      y.scheduleM2.tie.difference,
      y.scheduleM2.tie.reasons,
    ];
  };
  const tail =
    "2023's and 2024's line 5a counted it as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.";

  // Q5: 500 returned takes the 300 of 2023 first, then 200 of the 700.
  const A = await start('Synthetic Return Oldest First Corp');
  await post(A, '2025-09-01', [
    ['Cash', 500, 0],
    [P, 0, 500, R_],
  ]);
  const [a1, a2, ar] = [
    await jeOf(A, '2024-03-01'),
    await jeOf(A, '2025-06-20'),
    await jeOf(A, '2025-09-01'),
  ];
  t.deepEqual(
    await read(A),
    [
      [
        [
          '500.00',
          `500.00 of the 1,000.00 paid to ${R_} in 2023 and 2024 beyond what was declared (${a1} and ${a2}) was returned on 2025-09-01 (${ar}). ${tail}`,
        ],
      ],
      '49500.00',
      '-500.00',
      [
        `500.00 paid in 2024 beyond what was declared (${a2}) was counted in 2024's line 5a; the books' retained earnings fall only when it's declared.`,
        `The 500.00 carried in line 1 closes here: it was returned on 2025-09-01 (${ar}) and is added back on line 3.`,
      ],
    ],
    'Q5: line 3 500.00; line 8 49,500.00; the 500.00 left is 2024’s (the 300 of 2023 went first)'
  );

  // After a partial declaration: 400 declared, then 500 returned.
  const B = await start('Synthetic Declared Then Returned Corp');
  await post(B, '2025-08-01', [
    ['Dividends Paid', 400, 0],
    [P, 0, 400, R_],
  ]);
  await post(B, '2025-09-01', [
    ['Cash', 500, 0],
    [P, 0, 500, R_],
  ]);
  const [b1, b2, bd, br] = [
    await jeOf(B, '2024-03-01'),
    await jeOf(B, '2025-06-20'),
    await jeOf(B, '2025-08-01'),
    await jeOf(B, '2025-09-01'),
  ];
  // The declaration takes the newest first (r156): 400 of the 700. The
  // return then takes the oldest: the 300, then 200 of the 700's 300 left.
  t.deepEqual(
    await read(B),
    [
      [
        [
          '500.00',
          // core2 r160 (Product/UX, answer-r159-q5b.md)
          `Of the 1,000.00 paid to ${R_} in 2023 and 2024 beyond what was declared (${b1} and ${b2}), 400.00 was declared on 2025-08-01 (${bd}), and 500.00 of the other 600.00 was returned on 2025-09-01 (${br}). 2023's and 2024's line 5a counted the 500.00 as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`,
        ],
      ],
      '49500.00',
      '-100.00',
      [
        `100.00 paid in 2024 beyond what was declared (${b2}) was counted in 2024's line 5a; the books' retained earnings fall only when it's declared.`,
        `The 900.00 carried in line 1 closes here: 400.00 was declared on 2025-08-01 (${bd}) and isn't counted again in line 5a, and 500.00 was returned on 2025-09-01 (${br}) and is added back on line 3.`,
      ],
    ],
    'after a partial declaration: the 100.00 left is 2024’s; 900.00 closes (400 declared, 500 returned)'
  );
  // core2 r160b (tools-dev): the shared events the 1120-S AAA calls too.
  {
    const chart = await corpChart(B, []);
    const span = { fromDate: '2025-07-01', toDate: '2026-06-30' };
    const moves = await equityMovements(
      B,
      chart,
      ['Dividends Paid', 'Retained Earnings'],
      span
    );
    const x = await distributionReturns(B, chart, moves, span);
    const r = x.returned[0];
    const from = x.carriedIn.filter((c) =>
      r.of.some((o) => o.referenceName === c.referenceName)
    );
    t.deepEqual(
      returnEvents(moves, x.returned, from, r).map((e) => [
        e.date,
        e.referenceName,
        e.verb,
        String(e.amount),
        String(e.before),
        e.self,
      ]),
      [
        ['2025-08-01', bd, 'declared', '40000', '100000', false],
        ['2025-09-01', br, 'returned', '50000', '60000', true],
      ],
      'r160b: returnEvents (cents): 400 declared of the 1,000; then 500 returned of the other 600'
    );
  }
  t.end();
});

test('#102 r159 (verifier-2’s r158 probe W1–W7): tradeRoles by an old invoice’s own unpaid amount: a JE or credit note naming it in the year, the first and last days, the customer side', async (t) => {
  const F = await company('Synthetic Trade Paths Corp', 'c-corp', '2025-01-01');
  const acct = async (accountType: string) =>
    (
      (await F.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType, isGroup: false },
      })) as Any[]
    )[0].name as string;
  const ap = await acct('Payable');
  const ar = await acct('Receivable');
  await F.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Path Supplies (synthetic)',
      itemType: 'Product',
      rate: F.pesa(100),
      incomeAccount: 'Sales',
      expenseAccount: (
        (await F.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType: 'Expense', isGroup: false },
        })) as Any[]
      )[0].name,
    } as Any)
    .sync();
  const W = {
    jeIn: 'W1 JE In Year (synthetic)',
    cnIn: 'W2 Credit Note In Year (synthetic)',
    cnBefore: 'W3 Credit Note Before (synthetic)',
    payBefore: 'W4 Paid 12-31 (synthetic)',
    payFirst: 'W5 Paid 01-01 (synthetic)',
    cust: 'W6 Old Open Customer (synthetic)',
    custPaid: 'W7 Customer Paid Before (synthetic)',
  };
  for (const name of Object.values(W))
    await F.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await post(F, '2024-01-02', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  const inv = async (
    schema: string,
    party: string,
    day: string,
    extra: Any = {},
    quantity = 1
  ) => {
    const d = F.doc.getNewDoc(schema, {
      party,
      account: schema === ModelNameEnum.SalesInvoice ? ar : ap,
      date: parseCalendarDate(day),
      ...extra,
    } as Any);
    await d.append('items', {
      item: 'Path Supplies (synthetic)',
      quantity,
      rate: F.pesa(100),
    } as Any);
    await d.sync();
    await d.submit();
    return d.name as string;
  };
  const jeFor = async (party: string, name: string, day: string) => {
    const je = F.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate(day),
      userRemark: 'synthetic settlement',
    });
    await je.append('accounts', {
      account: ap,
      debit: F.pesa(100),
      credit: F.pesa(0),
      party,
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: name,
    } as Any);
    await je.append('accounts', {
      account: 'Cash',
      debit: F.pesa(0),
      credit: F.pesa(100),
    } as Any);
    await je.sync();
    await je.submit();
  };
  const payFor = async (
    schema: string,
    party: string,
    name: string,
    day: string
  ) => {
    const sale = schema === ModelNameEnum.SalesInvoice;
    const p = F.doc.getNewDoc(ModelNameEnum.Payment, {
      party,
      date: parseCalendarDate(day),
      paymentType: sale ? 'Receive' : 'Pay',
      paymentMethod: 'Cash',
      account: sale ? ar : 'Cash',
      paymentAccount: sale ? 'Cash' : ap,
      amount: F.pesa(100),
    } as Any);
    await p.append('for', {
      referenceType: schema,
      referenceName: name,
      amount: F.pesa(100),
    } as Any);
    await p.sync();
    await p.submit();
  };
  const PI = ModelNameEnum.PurchaseInvoice;
  const SI = ModelNameEnum.SalesInvoice;
  await jeFor(W.jeIn, await inv(PI, W.jeIn, '2024-03-01'), '2025-02-01');
  const cnInBill = await inv(PI, W.cnIn, '2024-03-01');
  await inv(
    PI,
    W.cnIn,
    '2025-02-01',
    { returnAgainst: cnInBill, isReturn: true, returnReason: TEST_RETURN_REASON },
    -1
  );
  const cnBeforeBill = await inv(PI, W.cnBefore, '2024-03-01');
  await inv(
    PI,
    W.cnBefore,
    '2024-06-01',
    { returnAgainst: cnBeforeBill, isReturn: true, returnReason: TEST_RETURN_REASON },
    -1
  );
  await payFor(
    PI,
    W.payBefore,
    await inv(PI, W.payBefore, '2024-03-01'),
    '2024-12-31'
  );
  await payFor(
    PI,
    W.payFirst,
    await inv(PI, W.payFirst, '2024-03-01'),
    '2025-01-01'
  );
  await inv(SI, W.cust, '2024-03-01');
  await payFor(
    SI,
    W.custPaid,
    await inv(SI, W.custPaid, '2024-03-01'),
    '2024-11-30'
  );
  const span = { fromDate: '2025-01-01', toDate: '2025-12-31' };
  const got: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(W)) got[k] = await tradeRoles(F, p, span);
  t.deepEqual(
    got,
    {
      jeIn: ['supplier'],
      cnIn: ['supplier'],
      cnBefore: [],
      payBefore: [],
      payFirst: ['supplier'],
      cust: ['customer'],
      custPaid: [],
    },
    'W1 a JE naming it in the year, W2 a credit note in the year: unpaid at the start; W3 a credit note before, W4 paid on the last day before: not; W5 paid on the first day: unpaid at the start; W6/W7 the customer side'
  );
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close().catch(() => undefined);
  await closeCore();
  t.end();
});
