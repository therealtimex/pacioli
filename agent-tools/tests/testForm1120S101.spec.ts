/**
 * #101 part 2 (tools r153; plan-101-scorp.md §1, §3–§5):
 * get_form_1120s_summary (page 1, Schedule K, L, M-2 column (a), the K-1s,
 * the three checks) and set_account_form_1120s_line, on synthetic S
 * corporations (rule 9).
 *
 * - E, the issue's example: 75 and 25 shares all 2025; line 22 is 80,000,
 *   so box 1 is 60,000 and 20,000. Interest of 1,000 is stated separately
 *   (K 4, box 4: 750 / 250), meals of 3,000 are half on line 20 and half
 *   nondeductible (K 16c). Distributions in proportion; AAA stated 5,000.
 * - M, a mid-year sale (A sells 25 to C on 2025-06-30): box 1 of 100,000.01
 *   by share-days sums exactly. Each check: B has a payroll code and no
 *   wages, C has none (unknown), the distributions are out of proportion,
 *   and beyond the AAA (stated negative).
 * - R, the AAA rolled forward: unknown until stated; 2025's line 8 opens
 *   2026 (a 2026 table injected: the IRS hasn't posted 2026, which the
 *   summary refuses in words); a stated 2026 figure wins.
 * - F, a C corporation electing S from this fiscal year (by the clock): 2025
 *   refused; its first S year's AAA starts at zero (verifier-2 r153 S2-1).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { ensureSCorpAccounts } from 'models/sCorp/accounts';
import { parseCalendarDate } from 'utils/dates';
import {
  FORM_1120S_LINE_VALUES,
  form1120SYear,
  FORM_1120S_YEARS,
} from 'regional/forms/usForm1120S';
import usAccount from 'schemas/regional/us/Account.json';
import { handleApprovalsRequest, VIEWER_VIEWS } from '../approverHttp';
import { handleViewRequest, VIEW_ROUTES } from '../viewHttp';
import { invokeAgentTool } from '../invoke';
import { runInCompany } from '../companyContext';
import { makeCredential } from 'server/credentials';
import { aaaFor, aaaLines } from '../tools/usForm1120S';
import { organizationTypeHistory } from 'models/organizationType';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-form-1120s-0123456789abcdef';
const auth = () => ({ authorization: `Bearer ${APPROVER_TOKEN}` });
const opened: Fyo[] = [];
const A = 'Shareholder A (synthetic)';
const B = 'Shareholder B (synthetic)';
const C = 'Shareholder C (synthetic)';
const DIST = 'Shareholder Distributions';
const PAYABLE = 'Distributions Payable';
let seq = 0;

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(name: string, organizationType = 's-corp') {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `${name} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const p of [A, B, C])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: p, role: 'Both' })
      .sync();
  if (organizationType === 's-corp') await ensureSCorpAccounts(fyo);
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

/** A submitted journal entry: [account, debit, credit, party?]. */
async function post(
  f: Fyo,
  date: string,
  rows: [string, number, number, string?][],
  entryType = 'Journal Entry'
) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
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

/**
 * A distribution to `party`: declared to Distributions Payable (an untyped
 * liability takes the party; an equity line takes none), then paid.
 */
async function distribute(f: Fyo, date: string, party: string, amount: number) {
  if (!(await f.db.exists('Account', PAYABLE)))
    await own(f, PAYABLE, 'Current Liabilities');
  await post(f, date, [
    [DIST, amount, 0],
    [PAYABLE, 0, amount, party],
  ]);
  await post(f, date, [
    [PAYABLE, amount, 0, party],
    ['Cash', 0, amount],
  ]);
}

const settings = async (fyo: Fyo, body: Any) => {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: '1120-S figures (synthetic)',
      },
      headers: auth(),
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  return r;
};
const getSettings = async (fyo: Fyo) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        action: 'settings',
        query: {},
        body: {},
        headers: auth(),
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any }
  ).payload.settings;

const summary = async (f: Fyo, taxYear = '2025', format?: string) =>
  (
    await invokeAgentTool(f, 'get_form_1120s_summary', {
      taxYear,
      ...(format ? { format } : {}),
    })
  ).result as Any;
const setLine = async (f: Fyo, account: string, line: string | null) =>
  (
    await invokeAgentTool(f, 'set_account_form_1120s_line', {
      idempotencyKey: `form1120s-key-${++seq}`,
      agentId: 'f1120s-agent',
      reason: 'form 1120-S test',
      account,
      line,
    })
  ).result as Any;
async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const x = e as Any;
    return [
      x.code,
      x.details?.reason ?? x.details?.field ?? null,
      String(x.message),
    ];
  }
}
const lines = (xs: Any[], want: string[]) =>
  want.map((l) => [l, xs.find((x: Any) => x.line === l).amount]);
const m2 = (r: Any) => r.scheduleM2.lines.map((l: Any) => [l.line, l.aaa]);
const k1 = (r: Any) =>
  r.k1.map((x: Any) => [
    x.shareholder,
    x.percent,
    ...x.boxes.map((b: Any) => `${b.box}:${b.amount}`),
    `16 D:${x.distributions}`,
  ]);
const m1 = (r: Any) => r.scheduleM1.lines.map((l: Any) => [l.line, l.amount]);
const checks = (r: Any) =>
  r.checks.map((c: Any) => [c.check, c.shareholder, c.status, c.amount]);
/** The 2025 table under another year: the roll-forward's pin only. */
const withYear = (year: number) => [
  ...FORM_1120S_YEARS,
  { ...form1120SYear(2025)!, year },
];

let E: Fyo;
let M: Fyo;
let R: Fyo;
let F: Fyo;

test('setup: E (the issue), M (a mid-year sale and the checks), R (rolled forward), F (elects from this fiscal year)', async (t) => {
  E = await company('Form 1120-S Example Inc');
  await own(E, 'Interest Income', 'Indirect Income');
  await own(E, 'Business Meals', 'Indirect Expenses');
  await post(
    E,
    '2025-01-01',
    [
      ['Cash', 50000, 0],
      ['Capital Stock', 0, 50000],
    ],
    'Opening Entry'
  );
  await post(E, '2025-03-10', [
    ['Cash', 201500, 0],
    ['Sales', 0, 201500],
  ]);
  await post(E, '2025-04-10', [
    ['Cash', 1000, 0],
    ['Interest Income', 0, 1000],
  ]);
  for (const [account, amount] of [
    ['Salary', 120000],
    ['Business Meals', 3000],
  ] as [string, number][])
    await post(E, '2025-06-30', [
      [account, amount, 0],
      ['Cash', 0, amount],
    ]);
  await distribute(E, '2025-12-15', A, 30000);
  await distribute(E, '2025-12-15', B, 10000);
  for (const [party, shares] of [
    [A, 75],
    [B, 25],
  ] as [string, number][])
    t.equal(
      (
        await settings(E, {
          shareholding: { kind: 'issued', date: '2025-01-01', party, shares },
        })
      ).status,
      200,
      `E: ${shares} shares issued`
    );
  t.equal(
    (
      await settings(E, {
        sCorpOpeningAAA: { fiscalYear: '2025', amount: '5000' },
      })
    ).status,
    200,
    'E: the opening AAA stated'
  );

  M = await company('Form 1120-S Sale Inc');
  for (const [party, shares] of [
    [A, 75],
    [B, 25],
  ] as [string, number][])
    await settings(M, {
      shareholding: { kind: 'issued', date: '2025-01-01', party, shares },
    });
  t.equal(
    (
      await settings(M, {
        shareholding: {
          kind: 'transferred',
          date: '2025-06-30',
          from: A,
          to: C,
          shares: 25,
        },
      })
    ).status,
    200,
    'M: A sells 25 to C on 2025-06-30'
  );

  R = await company('Form 1120-S Rolled Inc');
  await post(R, '2025-02-01', [
    ['Cash', 10000, 0],
    ['Sales', 0, 10000],
  ]);
  await distribute(R, '2025-11-01', A, 4000);
  await post(R, '2026-02-01', [
    ['Cash', 2000, 0],
    ['Sales', 0, 2000],
  ]);

  F = await company('Form 1120-S Elects Inc', 'c-corp');
  const elect = await settings(F, {
    organizationType: 's-corp',
    organizationTypeFrom: 'thisFiscalYear',
  });
  t.equal(
    elect.status,
    200,
    `F: s-corp from this fiscal year's start, by the clock (${
      elect.payload.organizationTypeRequest?.words ??
      elect.payload.error?.message
    })`
  );
  t.end();
});

test('E, the issue’s example: line 22 is 80,000; box 1 60,000 / 20,000; interest stated separately; meals half nondeductible', async (t) => {
  const r = await summary(E);
  t.deepEqual(
    [r.status, r.complete, r.taxYear, r.fromDate, r.toDate, r.statusNote],
    [
      'preview',
      true,
      '2025',
      '2025-01-01',
      '2025-12-31',
      'Preview: check with a US preparer. Not a filing.',
    ],
    'a complete preview, the calendar year'
  );
  t.deepEqual(
    lines(r.page1, ['1a', '1c', '3', '6', '8', '20', '21', '22', '23a']),
    [
      ['1a', '201500.00'],
      ['1c', '201500.00'],
      ['3', '201500.00'],
      ['6', '201500.00'],
      ['8', '120000.00'],
      ['20', '1500.00'],
      ['21', '121500.00'],
      ['22', '80000.00'],
      ['23a', null],
    ],
    'page 1: trade or business only; meals at 50% on line 20; 23a the preparer’s'
  );
  t.deepEqual(
    lines(r.scheduleK, ['1', '2', '4', '5a', '12a', '16c', '16d', '18']),
    [
      ['1', '80000.00'],
      ['2', null],
      ['4', '1000.00'],
      ['5a', '0.00'],
      ['12a', '0.00'],
      ['16c', '1500.00'],
      ['16d', '40000.00'],
      ['18', '81000.00'],
    ],
    'Schedule K: 1 = line 22, interest on 4, the meals not deductible on 16c, distributions 16d, 18 = 1 + 4'
  );
  t.deepEqual(
    [
      r.tie.netIncomePerBooks,
      r.tie.line18,
      r.tie.ties,
      r.tie.differences.map((d: Any) => [d.kind, d.amount]),
    ],
    ['79500.00', '81000.00', true, [['nondeductible', '1500.00']]],
    'the tie: books 79,500 + nondeductible 1,500 = line 18'
  );
  t.deepEqual(
    k1(r),
    [
      [A, '75.0000', '1:60000.00', '4:750.00', '16 C:1125.00', '16 D:30000.00'],
      [B, '25.0000', '1:20000.00', '4:250.00', '16 C:375.00', '16 D:10000.00'],
    ],
    'K-1: box 1 is 60,000 and 20,000; box 4 and 16 C by share-days; 16 D each one’s own'
  );
  t.deepEqual(
    m2(r),
    [
      ['1', '5000.00'],
      ['2', '80000.00'],
      ['3', '1000.00'],
      ['4', '0.00'],
      ['5', '-1500.00'],
      ['6', '84500.00'],
      ['7', '40000.00'],
      ['8', '44500.00'],
    ],
    'M-2 (a): stated 5,000 + 80,000 + 1,000 − 1,500 − 40,000'
  );
  t.equal(r.scheduleM2.opening.by, 'stated', 'line 1 as stated');
  t.match(
    r.scheduleM2.opening.note,
    /^As stated by /,
    'as stated (Product/UX r153 S3-3)'
  );
  t.doesNotMatch(r.scheduleM2.opening.note, /as filed/, 'not "as filed"');
  t.ok(
    r.scheduleM2.lines.every(
      (l: Any) =>
        l.ptep === null &&
        l.accumulatedEP === null &&
        l.otherAdjustments === null
    ),
    'columns (b)–(d) the preparer’s'
  );
  t.deepEqual(
    checks(r),
    [
      ['no-wages', A, 'unknown', '30000.00'],
      ['no-wages', B, 'unknown', '10000.00'],
    ],
    'in proportion and within the AAA; no payroll codes: wages unknown, listed'
  );
  t.deepEqual(
    [
      r.scheduleL.tie.ties,
      r.schedules.smallCorporation.question11,
      r.schedules.L,
    ],
    [true, true, 'notRequired'],
    'Schedule L ties; receipts 202,500 → Schedule B question 11 Yes'
  );
  // tools r154: Schedule M-1 on core2's book-to-tax items.
  t.deepEqual(
    m1(r),
    [
      ['1', '79500.00'],
      ['2', null],
      ['3', '1500.00'],
      ['3a', null],
      ['3b', '1500.00'],
      ['4', '81000.00'],
      ['5', '0.00'],
      ['5a', '0.00'],
      ['6', null],
      ['6a', null],
      ['7', '0.00'],
      ['8', '81000.00'],
    ],
    'M-1: 79,500 per books + the meals not deducted 1,500 (3b) = 81,000 = K 18; interest is on K 4, no M-1 item'
  );
  t.deepEqual(
    [
      r.scheduleM1.tie.ties,
      r.scheduleM1.tie.line18,
      r.scheduleM1.state,
      r.schedules.M1,
      r.schedules.M3,
      r.forThePreparer.some((x: Any) => x.item === 'm1'),
    ],
    [true, '81000.00', 'notRequired', 'notRequired', 'notRequired', false],
    'line 8 ties to K 18; not required under question 11 (shown); no "later version" item'
  );
  const csv = (await summary(E, '2025', 'csv')).csv as string;
  t.deepEqual(
    [
      csv.split('\n')[1],
      csv.includes(`k1-box,${A},1,60000.00`),
      csv.includes('scheduleM2-a,8,'),
    ],
    ['status,Preview: check with a US preparer. Not a filing.', true, true],
    'CSV: the preview line, the K-1 boxes, M-2'
  );
  t.end();
});

test('M, a mid-year sale: box 1 by share-days sums exactly; each check listed, never refused', async (t) => {
  // Payroll: A is paid wages as E001; B's code E009 has none.
  const bank = (
    (await M.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountType: 'Bank', isGroup: false },
    })) as Any[]
  )[0].name;
  const mapping = (
    await invokeAgentTool(M, 'set_payroll_mapping', {
      idempotencyKey: `form1120s-key-${++seq}`,
      agentId: 'f1120s-agent',
      reason: 'payroll (synthetic)',
      name: 'P',
      preset: 'us-payroll',
      states: ['CA'],
      localities: [],
      expenseAccount: 'Salary',
      bankAccount: bank,
      keepEmployeeTotals: true,
    })
  ).result as Any;
  const header = mapping.mapping.sheetHeader as string[];
  const row: Record<string, string> = {
    code: 'E001',
    gross_pay: '5000',
    fit_withheld: '500',
    ss_employee: '310',
    medicare_employee: '72.50',
    state_withheld_CA: '200',
    net_pay: '3917.50',
    fit_wages: '5000',
    ss_wages: '5000',
    medicare_wages: '5000',
    futa_wages: '5000',
    suta_wages_CA: '5000',
  };
  const run = (
    await invokeAgentTool(M, 'import_payroll_run', {
      idempotencyKey: `form1120s-key-${++seq}`,
      agentId: 'f1120s-agent',
      reason: 'payroll (synthetic)',
      mapping: 'P',
      period: '2025-03',
      content: [
        header.join(','),
        header.map((h) => row[h] ?? '0').join(','),
      ].join('\n'),
      paymentDate: '2025-03-28',
    })
  ).result as Any;
  await (await M.doc.getDoc('JournalEntry', run.journalEntry.name)).submit();
  await post(M, '2025-05-01', [
    ['Cash', 105000.01, 0],
    ['Sales', 0, 105000.01],
  ]);
  await distribute(M, '2025-12-01', A, 10000);
  await distribute(M, '2025-12-01', B, 10000);
  for (const [party, payrollCode] of [
    [A, 'E001'],
    [B, 'E009'],
  ])
    t.equal(
      (await settings(M, { shareholderPayrollCode: { party, payrollCode } }))
        .status,
      200,
      `${party}: payroll code ${payrollCode} stated`
    );
  t.equal(
    (
      await settings(M, {
        sCorpOpeningAAA: { fiscalYear: '2025', amount: '-90000.00' },
      })
    ).status,
    200,
    'a negative opening AAA stated'
  );

  const r = await summary(M);
  t.deepEqual(
    [r.complete, lines(r.page1, ['1a', '8', '22'])],
    [
      true,
      [
        ['1a', '105000.01'],
        ['8', '5000.00'],
        ['22', '100000.01'],
      ],
    ],
    'line 22 is 100,000.01'
  );
  const box1 = r.k1.map((x: Any) => [
    x.shareholder,
    x.shareDays,
    x.percent,
    x.boxes.find((b: Any) => b.box === '1').amount,
  ]);
  t.deepEqual(
    box1,
    [
      [A, 75 * 181 + 50 * 184, '62.3973', '62397.27'],
      [B, 25 * 365, '25.0000', '25000.00'],
      [C, 25 * 184, '12.6027', '12602.74'],
    ],
    'A holds 75 through the sale day, 50 after; C from 2025-07-01; the cent of rounding to the largest remainder'
  );
  t.equal(
    box1.reduce((x: number, b: Any) => x + Math.round(Number(b[3]) * 100), 0),
    10000001,
    'the boxes sum to line 22 exactly'
  );
  t.ok(
    r.forThePreparer.some((x: Any) => x.item === 'section-1377a2-election'),
    'shares changed hands: the §1377(a)(2) election listed'
  );
  t.deepEqual(
    checks(r),
    [
      ['no-wages', B, 'flag', '10000.00'],
      ['out-of-proportion', A, 'flag', '10000.00'],
      ['out-of-proportion', B, 'flag', '10000.00'],
      ['out-of-proportion', C, 'flag', '0.00'],
      ['beyond-aaa', null, 'flag', '9999.99'],
    ],
    'no wages for B (E009); A has E001 wages; 50/50 against 62.4/25/12.6; 20,000 against an AAA of 10,000.01'
  );
  t.deepEqual(
    m2(r).filter((l: Any) => ['1', '6', '7', '8'].includes(l[0])),
    [
      ['1', '-90000.00'],
      ['6', '10000.01'],
      ['7', '10000.01'],
      ['8', '0.00'],
    ],
    'distributions reduce the AAA, not below zero'
  );
  t.match(
    r.checks.find((c: Any) => c.check === 'no-wages').note,
    /reasonable compensation/,
    'the no-wages check quotes the instructions’ caution'
  );
  t.end();
});

test('R, the AAA rolled forward: unknown until stated, then 2025’s line 8 opens 2026; a stated 2026 figure wins; 2026 itself refused in words', async (t) => {
  const before = await summary(R);
  t.deepEqual(
    [
      before.scheduleM2.opening.by,
      m2(before).map((l: Any) => l[1]),
      checks(before),
    ],
    [
      'unknown',
      [null, '10000.00', '0.00', '0.00', '0.00', null, null, null],
      [
        ['no-wages', A, 'unknown', '4000.00'],
        ['out-of-proportion', null, 'unknown', '4000.00'],
        ['beyond-aaa', null, 'unknown', '4000.00'],
      ],
    ],
    'no earlier year in the books: line 1 unknown, never guessed'
  );
  t.match(
    before.checks.find((c: Any) => c.check === 'out-of-proportion').note,
    /^The year's distributions to named shareholders are 4,000\.00;/,
    'grouped in words (verifier-2 r158 S4-1)'
  );
  t.equal(before.k1, null, 'no shareholders recorded: no K-1s');
  t.match(before.k1Note, /No shareholders are recorded/, before.k1Note);
  t.match(
    before.scheduleM2.opening.note,
    /The owner states it for 2025 in Settings: 2024's closing figure.*If 2025 is the company's first year, the AAA starts at 0: state 0\./,
    'names the year to state, and 0 for a first year (Product/UX r153 S3-2)'
  );
  t.deepEqual(
    before.scheduleM2.opening.toState,
    { setting: 'sCorpOpeningAAA', fiscalYear: '2025' },
    'and, for an agent, the setting'
  );
  const early = await settings(R, {
    sCorpOpeningAAA: { fiscalYear: '2024', amount: '5000' },
  });
  t.deepEqual(
    [early.status, early.payload.details?.reason],
    [400, 'OPENING_AAA_BEFORE_THE_BOOKS'],
    String(early.payload.error ?? early.payload.message)
  );
  t.match(
    String(early.payload.error ?? early.payload.message),
    /state 2024's closing AAA as the opening for fiscal year 2025/,
    'a year before the books: refused, naming the year to state'
  );
  // S4-3: a code stated, but no payroll in the books.
  await settings(R, {
    shareholderPayrollCode: { party: A, payrollCode: 'E005' },
  });
  const noRuns = await summary(R);
  t.match(
    noRuns.checks.find((c: Any) => c.check === 'no-wages').note,
    /no payroll runs for 2025 are in the books/,
    'no payroll at all: said so'
  );
  // S4-1, S4-4: the CSV has a header per section and no tool or key names.
  const csv = (await summary(R, '2025', 'csv')).csv as string;
  t.deepEqual(
    [
      csv.includes(
        'tie,net income per books,Schedule K line 18,not explained,ties'
      ),
      csv.includes('preparer,item,line,amount,note'),
      csv.includes('check,check,shareholder,status,amount,note'),
      /sCorpOpeningAAA|shareholderPayrollCode|keepEmployeeTotals|set_account_form_1120s_line|approver surface/.test(
        csv
      ),
    ],
    [true, true, true, false],
    'headers per section; owner words, no tool names'
  );

  await settings(R, {
    sCorpOpeningAAA: { fiscalYear: '2025', amount: '1000.00' },
  });
  const y25 = await aaaFor(R, 2025);
  const y26 = await aaaFor(R, 2026, withYear(2026));
  t.deepEqual(
    [
      y25.opening.by,
      y25.lines['8'],
      y26.opening.by,
      y26.opening.amount,
      y26.lines['8'],
    ],
    ['stated', 700000n, 'rolled', 700000n, 900000n],
    '2025: 1,000 + 10,000 − 4,000 = 7,000; 2026 opens at 7,000 and ends at 9,000'
  );
  await settings(R, { sCorpOpeningAAA: { fiscalYear: '2026', amount: '500' } });
  const y26b = await aaaFor(R, 2026, withYear(2026));
  t.deepEqual(
    [y26b.opening.by, y26b.opening.amount],
    ['stated', 50000n],
    'a stated figure wins'
  );
  t.deepEqual(
    (await getSettings(R)).sCorpStatedFigures.openingAAA.map((x: Any) => [
      x.fiscalYearStart,
      x.amount,
    ]),
    [
      ['2025-01-01', '1000.00'],
      ['2026-01-01', '500.00'],
    ],
    'GET settings shows what is stated'
  );
  const same = await settings(R, {
    sCorpOpeningAAA: { fiscalYear: '2026', amount: '500.00' },
  });
  t.deepEqual(
    [same.payload.changed, same.payload.sCorpOpeningAAARequest.words],
    [
      false,
      'Nothing changed: the opening AAA for the year from 2026-01-01 is already 500.00.',
    ],
    'the same figure again changes nothing'
  );
  t.deepEqual(
    await refusal(summary(R, '2026')),
    [
      'VALIDATION_ERROR',
      'taxYear',
      "taxYear: The IRS hasn't posted the final 2026 Form 1120-S yet; Pacioli adds it when it does.",
    ],
    '2026 refused in words'
  );
  // A negative AAA: distributions don't take it lower (I-1120S, M-2).
  await distribute(R, '2026-03-01', A, 1000);
  await settings(R, {
    sCorpOpeningAAA: { fiscalYear: '2026', amount: '-5000' },
  });
  const neg = await aaaFor(R, 2026, withYear(2026));
  t.deepEqual(
    [neg.lines['6'], neg.lines['7'], neg.lines['8'], neg.beyond],
    [-300000n, 0n, -300000n, 100000n],
    '−5,000 + 2,000 = −3,000: line 7 is 0, line 8 −3,000; the 1,000 is beyond the AAA'
  );
  t.end();
});

test('F, a C corporation that elects S from this fiscal year: 2025 refused; its first S year’s AAA starts at zero', async (t) => {
  // verifier-2 r153 S2-1: the election is dated by the clock (this fiscal
  // year's start), so read the day from F's own history, never a year.
  const sFrom = (await organizationTypeHistory(F)).find(
    (h) => h.toType === 's-corp'
  )!.effectiveFrom;
  const sYear = Number(sFrom.slice(0, 4));
  t.ok(sFrom >= '2026-01-01', `F is S from ${sFrom}: after 2025`);
  const no = await refusal(summary(F));
  t.deepEqual(
    no?.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'FORM_1120S_NOT_AN_S_CORPORATION'],
    String(no?.[2])
  );
  t.match(
    String(no?.[2]),
    new RegExp(
      `on 2025-01-01 this company was a C corporation\\. It is an S corporation from ${sFrom}: the summary is for the tax years from then\\.`
    ),
    'in words, naming the S start (Product/UX r153 S3-1)'
  );
  t.doesNotMatch(
    String(no?.[2]),
    /short tax years/,
    'no two short years for an election'
  );
  const y = await aaaFor(F, sYear, withYear(sYear));
  t.deepEqual(
    [y.opening.by, y.opening.amount],
    ['firstSYear', 0n],
    y.opening.note
  );
  t.end();
});

test('set_account_form_1120s_line: K lines, outside, Schedule L by the 1120-S numbering; refusals', async (t) => {
  const moved = await setLine(E, 'Interest Income', '5');
  t.deepEqual(
    [moved.changed, moved.before.line, moved.after.line, moved.after.by],
    [true, 'K4', '5', 'company'],
    'interest moved onto page 1 line 5'
  );
  t.equal(
    (await summary(E)).page1.find((l: Any) => l.line === '5').amount,
    '1000.00',
    'and the summary follows'
  );
  await setLine(E, 'Interest Income', null);
  const dist = await setLine(E, DIST, 'L24');
  const stored = (await E.doc.getDoc('Account', DIST)).scheduleLLine;
  t.deepEqual(
    [dist.after.line, dist.after.own, dist.after.storedScheduleLLine, stored],
    ['L24', 'L24', '25', '25'],
    'L24 (retained earnings) is stored by meaning, as the 1120’s 25'
  );
  t.deepEqual(
    (await refusal(setLine(E, 'Salary', 'K4')))?.slice(0, 2),
    ['VALIDATION_ERROR', 'line'],
    'an expense on an income line: refused'
  );
  t.deepEqual(
    (await refusal(setLine(E, 'Cash', 'L22')))?.slice(0, 2),
    ['VALIDATION_ERROR', 'line'],
    'an asset on an equity line: refused'
  );
  t.deepEqual(
    (
      await refusal(
        setLine(
          await company('Form 1120-S C Corp Inc', 'c-corp'),
          'Salary',
          '8'
        )
      )
    )?.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'FORM_1120S_NOT_AN_S_CORPORATION'],
    'not an S corporation today: refused'
  );
  t.end();
});

test('the schema: Account.form1120sLine offers exactly the table’s values', (t) => {
  const field = (usAccount as Any).fields.find(
    (f: Any) => f.fieldname === 'form1120sLine'
  );
  t.deepEqual(
    field.options.map((o: Any) => o.value),
    ['', ...FORM_1120S_LINE_VALUES],
    'kept in step'
  );
  t.end();
});

test('payroll codes: refused when taken or not a code', async (t) => {
  const taken = await settings(M, {
    shareholderPayrollCode: { party: C, payrollCode: 'E001' },
  });
  const bad = await settings(M, {
    shareholderPayrollCode: { party: C, payrollCode: 'Jane Doe' },
  });
  t.deepEqual(
    [taken.status, taken.payload.details?.reason, bad.status],
    [422, 'PAYROLL_CODE_TAKEN', 400],
    'one code is one employee; a name is not a code'
  );
  t.deepEqual(
    (await getSettings(M)).sCorpStatedFigures.payrollCodes.map((x: Any) => [
      x.party,
      x.payrollCode,
    ]),
    [
      [A, 'E001'],
      [B, 'E009'],
    ],
    'GET settings shows them'
  );
  t.end();
});

test('a property distribution: in 16d at the books’ value, listed for its fair market value; no shareholder named, listed too', async (t) => {
  const P = await company('Form 1120-S Property Inc');
  await own(P, 'Marketable Securities', 'Investments');
  await post(
    P,
    '2025-01-01',
    [
      ['Marketable Securities', 3000, 0],
      ['Capital Stock', 0, 3000],
    ],
    'Opening Entry'
  );
  await post(P, '2025-09-01', [
    [DIST, 3000, 0],
    ['Marketable Securities', 0, 3000],
  ]);
  const r = await summary(P);
  const item = (id: string) => r.forThePreparer.find((x: Any) => x.item === id);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      item('property-distributions')?.amount,
      item('distributions-not-named')?.amount,
    ],
    ['3000.00', '3000.00', '3000.00'],
    'line 16d 3,000; the fair market value is the preparer’s; no shareholder on the entry'
  );
  t.match(
    item('property-distributions').note,
    /property, given in the distribution's own entry or in payment of a payable it was declared to, are at the books' value here.*fair market value on the date of distribution/,
    'in words, and what it covers: its own entry or a payable (Product/UX r153 new S3; lead r154 item 2)'
  );
  t.doesNotMatch(
    item('property-distributions').note,
    /isn't counted here|checks such payables/,
    'no payable caveat left: core2 r139 reads what settled the payable'
  );
  t.match(
    item('distributions-not-named').note,
    /Name the shareholder on the entry’s distributions line: a shareholder holding shares on the entry’s day\.$/,
    'the words: the distributions line itself, now that core r109 takes a party there'
  );
  t.doesNotMatch(
    item('distributions-not-named').note,
    /payable line|once the books accept/,
    'no payable workaround left (lead r154 item 1; Product/UX r153 release condition)'
  );
  t.end();
});

test('core r109: one entry naming the shareholder on the distributions line reaches 16d and the K-1, with nothing listed as unnamed', async (t) => {
  const O = await company('Form 1120-S One Entry Inc');
  await post(
    O,
    '2025-01-01',
    [
      ['Cash', 10000, 0],
      ['Capital Stock', 0, 10000],
    ],
    'Opening Entry'
  );
  t.equal(
    (
      await settings(O, {
        shareholding: {
          kind: 'issued',
          date: '2025-01-01',
          party: A,
          shares: 100,
        },
      })
    ).status,
    200,
    'O: 100 shares issued to A'
  );
  await post(O, '2025-11-30', [
    [DIST, 2500, 0, A],
    ['Cash', 0, 2500],
  ]);
  const r = await summary(O);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      k1(r).map((x: Any[]) => [x[0], x[x.length - 1]]),
      r.forThePreparer.some((x: Any) => x.item === 'distributions-not-named'),
    ],
    ['2500.00', [[A, '16 D:2500.00']], false],
    'Dr Shareholder Distributions (party A) / Cr Cash: 16d 2,500, all of it on A’s K-1 box 16 code D'
  );
  t.end();
});

test('V, distributions through a payable (core2 r139’s settledBy): settled in property is property; unpaid at the year’s end isn’t this year’s 16d, listed', async (t) => {
  const V = await company('Form 1120-S Payables Inc');
  await own(V, 'Marketable Securities', 'Investments');
  await own(V, PAYABLE, 'Current Liabilities');
  await post(
    V,
    '2025-01-01',
    [
      ['Cash', 10000, 0],
      ['Marketable Securities', 5000, 0],
      ['Capital Stock', 0, 15000],
    ],
    'Opening Entry'
  );
  t.equal(
    (
      await settings(V, {
        shareholding: {
          kind: 'issued',
          date: '2025-01-01',
          party: A,
          shares: 100,
        },
      })
    ).status,
    200,
    'V: 100 shares issued to A'
  );
  t.equal(
    (
      await settings(V, {
        sCorpOpeningAAA: { fiscalYear: '2025', amount: '0' },
      })
    ).status,
    200,
    'V: the AAA opens at 0 (stated)'
  );
  await post(V, '2025-03-10', [
    ['Cash', 20000, 0],
    ['Sales', 0, 20000],
  ]);
  // Declared 5,000, then paid with the securities.
  await post(V, '2025-06-01', [
    [DIST, 5000, 0],
    [PAYABLE, 0, 5000, A],
  ]);
  await post(V, '2025-07-01', [
    [PAYABLE, 5000, 0, A],
    ['Marketable Securities', 0, 5000],
  ]);
  // Declared 3,000 on 12-20; 1,000 paid on 12-28, 2,000 still owed.
  await post(V, '2025-12-20', [
    [DIST, 3000, 0],
    [PAYABLE, 0, 3000, A],
  ]);
  await post(V, '2025-12-28', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const r = await summary(V);
  const item = (id: string) => r.forThePreparer.find((x: Any) => x.item === id);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      item('property-distributions')?.amount,
      item('distributions-declared-not-paid')?.amount,
      k1(r).map((x: Any[]) => [x[0], x[x.length - 1]]),
    ],
    ['6000.00', '5000.00', '2000.00', [[A, '16 D:6000.00']]],
    '16d 6,000 made (5,000 in property through the payable + 1,000 cash); 2,000 declared, unpaid, listed; A’s box 16 D 6,000'
  );
  t.deepEqual(
    m2(r).filter((x: Any[]) => ['7', '8'].includes(x[0])),
    [
      ['7', '6000.00'],
      ['8', '14000.00'],
    ],
    'the AAA takes the distributions made, not the one still owed'
  );
  t.match(
    item('distributions-declared-not-paid').note,
    /^Distributions declared to a payable and not paid, in cash or property, by the year's end \(paid oldest first for each shareholder\): Shareholder A \(synthetic\) 2,000\.00 declared 2025-12-20\. Not in this year's line 16d, on no K-1 and out of the AAA\. Line 16d takes the distributions made in the year \(.*Line 16d; IRC §1368\(a\)\), so they count in the year they're paid: the preparer's\.$/,
    'in words: who, when, why, and whose'
  );
  t.end();
});

test('out-of-proportion: the percentage rounds half up (11,000 of 41,000 is 26.8293%), as draft_shareholder_distribution says (Product/UX r203b S4-1)', async (t) => {
  const H = await company('Form 1120-S Half Up Inc');
  await post(
    H,
    '2025-01-01',
    [
      ['Cash', 50000, 0],
      ['Capital Stock', 0, 50000],
    ],
    'Opening Entry'
  );
  for (const party of [A, B])
    t.equal(
      (
        await settings(H, {
          shareholding: {
            kind: 'issued',
            date: '2025-01-01',
            party,
            shares: 50,
          },
        })
      ).status,
      200,
      `H: 50 shares issued to ${party}`
    );
  for (const [party, amount] of [
    [A, 11000],
    [B, 30000],
  ] as [string, number][])
    await post(H, '2025-11-30', [
      [DIST, amount, 0, party],
      ['Cash', 0, amount],
    ]);
  const r = await summary(H);
  const a = r.checks.find(
    (c: Any) => c.check === 'out-of-proportion' && c.shareholder === A
  );
  t.match(
    a?.note ?? '',
    /received 26\.8293% of the year's distributions to named shareholders and holds 50\.0000% of its share-days/,
    'A: 26.8293%, rounded half up, not 26.8292%'
  );
  // tools r158 (Product/UX words-r158 case 1): only amounts change: the
  // percentages, the tolerance and the code section stay as they are.
  t.equal(
    a?.note,
    `${A} received 26.8293% of the year's distributions to named shareholders and holds 50.0000% of its share-days: more than 1 percentage point apart. An S corporation has one class of stock, so distributions follow shares (IRC §1361(b)(1)(D)); the preparer checks.`,
    'the whole sentence, untouched by grouping'
  );
  t.end();
});

/** An S corporation with A 60 / B 40 from 2025-01-01, the AAA stated 0. */
async function sixtyForty(
  t: test.Test,
  name: string,
  opening: [string, number, number, string?][]
) {
  const f = await company(name);
  await own(f, 'Marketable Securities', 'Investments');
  await own(f, PAYABLE, 'Current Liabilities');
  await own(f, 'Due to Shareholders', 'Current Liabilities');
  await post(f, '2025-01-01', opening, 'Opening Entry');
  for (const [party, shares] of [
    [A, 60],
    [B, 40],
  ] as [string, number][])
    t.equal(
      (
        await settings(f, {
          shareholding: { kind: 'issued', date: '2025-01-01', party, shares },
        })
      ).status,
      200,
      `${name}: ${shares} shares to ${party}`
    );
  t.equal(
    (
      await settings(f, {
        sCorpOpeningAAA: { fiscalYear: '2025', amount: '0' },
      })
    ).status,
    200,
    `${name}: the AAA opens at 0`
  );
  await post(f, '2025-02-01', [
    ['Cash', 20000, 0],
    ['Sales', 0, 20000],
  ]);
  return f;
}

test('W1, Product/UX r154 S2-1 + S2-2: one declaration with a payable row per shareholder, only one paid; 500 owed at the start, paid this year', async (t) => {
  const W = await sixtyForty(t, 'Form 1120-S Per Shareholder Inc', [
    ['Cash', 100000, 0],
    [PAYABLE, 0, 500, B],
    ['Capital Stock', 0, 99500],
  ]);
  await post(W, '2025-03-01', [
    [PAYABLE, 500, 0, B],
    ['Cash', 0, 500],
  ]);
  await post(W, '2025-12-18', [
    [DIST, 1800, 0, A],
    [DIST, 1200, 0, B],
    [PAYABLE, 0, 1800, A],
    [PAYABLE, 0, 1200, B],
  ]);
  await post(W, '2025-12-27', [
    [PAYABLE, 1800, 0, A],
    ['Cash', 0, 1800],
  ]);
  const r = await summary(W);
  const item = (id: string) => r.forThePreparer.find((x: Any) => x.item === id);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      k1(r).map((x: Any[]) => [x[0], x[x.length - 1]]),
      item('property-distributions')?.amount ?? null,
      item('distributions-declared-not-paid')?.amount,
      item('distributions-declared-before')?.amount,
    ],
    [
      '2300.00',
      [
        [A, '16 D:1800.00'],
        [B, '16 D:500.00'],
      ],
      null,
      '1200.00',
      '500.00',
    ],
    'A paid 1,800 in cash, all A’s; B’s 1,200 still owed (no property for anyone); B’s 500 owed at the start and paid 03-01 is this year’s: 16d 2,300'
  );
  t.deepEqual(
    m2(r).filter((x: Any[]) => x[0] === '7'),
    [['7', '2300.00']],
    'the AAA takes the 500 paid this year too'
  );
  t.match(
    item('distributions-declared-not-paid').note,
    /\(paid oldest first for each shareholder\): Shareholder B \(synthetic\) 1,200\.00 declared 2025-12-18\. Not/,
    'only B’s 1,200 is owed (Product/UX S4: with its amount)'
  );
  t.notOk(
    item('opening-owed-to-shareholders'),
    'an opening payable named for distributions is read, so not listed'
  );
  t.match(
    item('distributions-declared-before').note,
    /^Distributions declared before this year and paid in it \(Shareholder B \(synthetic\) 500\.00 paid 2025-03-01\): in this year's line 16d, the K-1s and the AAA, since a distribution counts in the year it is made \(.*Line 16d; IRC §1368\(a\)\)\.$/,
    'in words'
  );
  t.end();
});

test('verifier-2 r154d S4-1: owed to a shareholder at the books’ start on an account not named for distributions is listed, never guessed', async (t) => {
  // verifier-2 r155 S3-1: C holds no shares, so C's 200 isn't owed to a
  // shareholder; S4-1: A's 300 is owed by A to the company (a debit), so not
  // listed either. Only B's 500 is.
  const D = await sixtyForty(t, 'Form 1120-S Due To Inc', [
    ['Cash', 100000, 0],
    ['Due to Shareholders', 0, 500, B],
    ['Due to Shareholders', 0, 200, C],
    ['Due to Shareholders', 300, 0, A],
    ['Capital Stock', 0, 99600],
  ]);
  await post(D, '2025-03-01', [
    ['Due to Shareholders', 500, 0, B],
    ['Cash', 0, 500],
  ]);
  const r = await summary(D);
  const item = r.forThePreparer.find(
    (x: Any) => x.item === 'opening-owed-to-shareholders'
  );
  t.deepEqual(
    [r.scheduleK.find((l: Any) => l.line === '16d').amount, item?.amount],
    ['0.00', '500.00'],
    'not counted in 16d (no guess); listed with its amount'
  );
  t.match(
    item?.note ?? '',
    /^Owed to shareholders when the books begin, on an account not named for distributions \(Due to Shareholders: Shareholder B \(synthetic\) 500\.00\)\. If it is a distribution declared before the books began, .*line 16d.*if it is a loan from the shareholder, its repayment is line 16e\. The preparer's\. An account named for distributions payable \(such as "Distributions Payable"\) is read\.$/,
    'in words: which, whose, what it might be, and how to have it read'
  );
  t.end();
});

test('W2, Product/UX r154 S3: a shareholder’s own settlement goes to their own declaration before an unnamed one', async (t) => {
  const W = await sixtyForty(t, 'Form 1120-S Named First Inc', [
    ['Cash', 100000, 0],
    ['Marketable Securities', 2000, 0],
    ['Capital Stock', 0, 102000],
  ]);
  await post(W, '2025-12-20', [
    [DIST, 2000, 0],
    [PAYABLE, 0, 2000],
  ]);
  await post(W, '2025-12-28', [
    [PAYABLE, 1000, 0],
    ['Cash', 0, 1000],
  ]);
  await post(W, '2025-12-29', [
    [DIST, 2000, 0, B],
    [PAYABLE, 0, 2000, B],
  ]);
  await post(W, '2025-12-30', [
    [PAYABLE, 2000, 0, B],
    ['Marketable Securities', 0, 2000],
  ]);
  const r = await summary(W);
  const item = (id: string) => r.forThePreparer.find((x: Any) => x.item === id);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      k1(r).map((x: Any[]) => [x[0], x[x.length - 1]]),
      item('property-distributions')?.amount,
      item('distributions-not-named')?.amount,
      item('distributions-declared-not-paid')?.amount,
    ],
    [
      '3000.00',
      [
        [A, '16 D:0.00'],
        [B, '16 D:2000.00'],
      ],
      '2000.00',
      '1000.00',
      '1000.00',
    ],
    'B’s securities settle B’s own 12-29 declaration; the unnamed 12-20 one gets the 1,000 cash and stays 1,000 owed'
  );
  t.match(
    item('distributions-declared-not-paid').note,
    /: 1,000\.00 declared 2025-12-20 \([A-Z]+-\d+\): the entry names no shareholder, so the preparer assigns it\. Not/,
    'the unnamed declaration owes 1,000, grouped (r158), with its entry and why (tools r159, Product/UX words-r159 S3)'
  );
  t.end();
});

test('entertainment is M-1 line 3b, travel and entertainment (verifier-2 r154 S3-1)', async (t) => {
  const Q = await company('Form 1120-S Entertainment Inc');
  await own(Q, 'Client Entertainment', 'Indirect Expenses');
  await post(
    Q,
    '2025-01-01',
    [
      ['Cash', 10000, 0],
      ['Capital Stock', 0, 10000],
    ],
    'Opening Entry'
  );
  await post(Q, '2025-04-01', [
    ['Cash', 10000, 0],
    ['Sales', 0, 10000],
  ]);
  await post(Q, '2025-04-02', [
    ['Client Entertainment', 400, 0],
    ['Cash', 0, 400],
  ]);
  const r = await summary(Q);
  t.deepEqual(
    [
      m1(r).filter((x: Any[]) => ['1', '3', '3b', '8'].includes(x[0])),
      r.scheduleM1.items.map((i: Any) => [i.line, i.key, i.amount]),
    ],
    [
      [
        ['1', '9600.00'],
        ['3', '400.00'],
        ['3b', '400.00'],
        ['8', '10000.00'],
      ],
      [['3b', 'entertainment', '400.00']],
    ],
    'entertainment 400 on 3b (in line 3), line 8 10,000 = K 18'
  );
  t.end();
});

test('T, tax-exempt interest (core2 r139’s key): K 16a and box 16 A, in neither line 18 nor the AAA; M-1 5a and line 3; total assets at the M-3 limit', async (t) => {
  const T = await company('Form 1120-S Tax Exempt Inc');
  for (const [name, parent] of [
    ['Municipal Bond Interest', 'Indirect Income'],
    ['Bond Coupons', 'Indirect Income'],
    ['Fines and Penalties', 'Indirect Expenses'],
    ['Federal Income Tax', 'Indirect Expenses'],
  ])
    await own(T, name, parent);
  // Total assets at the year's end exactly 10,000,000: cash only.
  await post(
    T,
    '2025-01-01',
    [
      ['Cash', 9948400, 0],
      ['Capital Stock', 0, 9948400],
    ],
    'Opening Entry'
  );
  t.equal(
    (
      await settings(T, {
        shareholding: {
          kind: 'issued',
          date: '2025-01-01',
          party: A,
          shares: 100,
        },
      })
    ).status,
    200,
    'T: 100 shares issued to A'
  );
  for (const [account, amount] of [
    ['Sales', 50000],
    ['Municipal Bond Interest', 2000],
    ['Bond Coupons', 400],
  ] as [string, number][])
    await post(T, '2025-05-15', [
      ['Cash', amount, 0],
      [account, 0, amount],
    ]);
  for (const [account, amount] of [
    ['Fines and Penalties', 500],
    ['Federal Income Tax', 300],
  ] as [string, number][])
    await post(T, '2025-06-15', [
      [account, amount, 0],
      ['Cash', 0, amount],
    ]);
  const moved = await setLine(T, 'Bond Coupons', 'K16a');
  t.deepEqual(
    [moved.changed, moved.after.line, moved.after.by],
    [true, 'K16a', 'company'],
    'set_account_form_1120s_line takes K 16a'
  );
  const r = await summary(T);
  const k = (l: string) => r.scheduleK.find((x: Any) => x.line === l).amount;
  t.deepEqual(
    [k('1'), k('4'), k('16a'), k('16c'), k('18')],
    ['50000.00', '0.00', '2400.00', '500.00', '50000.00'],
    'municipal bond interest by its words and the coupons by the company: 16a 2,400, not K 4 and not in line 18'
  );
  t.deepEqual(
    k1(r),
    [[A, '100.0000', '1:50000.00', '16 A:2400.00', '16 C:500.00', '16 D:0.00']],
    'box 16 code A by share-days'
  );
  t.deepEqual(
    m2(r).filter((x: Any[]) => ['2', '3', '5'].includes(x[0])),
    [
      ['2', '50000.00'],
      ['3', '0.00'],
      ['5', '-500.00'],
    ],
    'the AAA: tax-exempt interest is no addition (line 3 0), the fines reduce it'
  );
  t.deepEqual(
    m1(r),
    [
      ['1', '51600.00'],
      ['2', null],
      ['3', '800.00'],
      ['3a', null],
      ['3b', '0.00'],
      ['4', '52400.00'],
      ['5', '2400.00'],
      ['5a', '2400.00'],
      ['6', null],
      ['6a', null],
      ['7', '2400.00'],
      ['8', '50000.00'],
    ],
    'M-1: 51,600 + fines 500 + federal income tax 300 (line 3) − tax-exempt interest 2,400 (5a) = 50,000 = K 18'
  );
  t.deepEqual(
    r.scheduleM1.items.map((i: Any) => [i.line, i.key, i.amount]),
    [
      ['3', 'federalIncomeTax', '300.00'],
      ['3', 'finesPenalties', '500.00'],
      ['5a', 'taxExemptInterest', '2400.00'],
    ],
    'the items, numbered by the 1120-S'
  );
  t.deepEqual(
    [
      r.scheduleM1.tie.ties,
      r.tie.ties,
      r.tie.differences.find((d: Any) => d.kind === 'taxExempt')?.amount,
    ],
    [true, true, '-2400.00'],
    'both ties hold; the tie names the tax-exempt interest'
  );
  t.deepEqual(
    [
      r.scheduleL.tie.line15.end,
      r.schedules.M3,
      r.schedules.M1,
      r.scheduleM1.state,
    ],
    ['10000000.00', 'required', 'M3Instead', 'M3Instead'],
    'total assets exactly 10,000,000: Schedule M-3 instead of M-1 (the limit is inclusive)'
  );
  t.match(
    r.scheduleM1.note,
    /Schedule M-3 \(Form 1120-S\) is required instead.*Pacioli doesn’t build it/,
    'M-3 in words'
  );
  t.match(
    r.forThePreparer.find((x: Any) => x.item === 'm2-columns-b-d').note,
    /This year’s tax-exempt interest, 2,400\.00 \(Schedule K line 16a\), adds to column \(d\), never to the AAA\./,
    'column (d) named for the preparer'
  );
  const csv = (await summary(T, '2025', 'csv')).csv as string;
  t.deepEqual(
    [
      csv.includes('scheduleM1,line,label,amount,note'),
      csv.includes('scheduleM1,5a,Tax-exempt interest,2400.00,'),
      csv.includes('scheduleM1-tie,50000.00,50000.00,0.00,yes'),
      /taxExemptInterest|federalIncomeTax|finesPenalties/.test(csv),
    ],
    [true, true, true, false],
    'CSV: M-1 under header rows; the items in words, no key names'
  );
  t.end();
});

test('the AAA: the instructions’ own example (I-1120S, Schedule M-2, Example)', (t) => {
  // Line 22 10,000; K 2 (3,000); 4 4,000; 5a 16,000; 12a 24,000; 12e 3,000;
  // 16c 6,000; 16d 65,000; starting balances of zero (dollars, as cents).
  const c = (d: number) => BigInt(d * 100);
  const x = aaaLines(
    {
      page1: { '22': c(10000) },
      k: {
        '2': c(-3000),
        '4': c(4000),
        '5a': c(16000),
        '12a': c(24000),
        '12e': c(3000),
        '16c': c(6000),
        '16d': c(65000),
      },
    },
    { amount: 0n, by: 'stated', note: '' }
  );
  t.deepEqual(
    [
      ['1', '2', '3', '4', '5', '6', '7', '8'].map(
        (l) => Number(x.lines[l as keyof typeof x.lines]) / 100
      ),
      x.netNegativeAdjustment,
      Number(x.beyond) / 100,
    ],
    [[0, 10000, 20000, 0, -36000, -6000, 0, -6000], true, 65000],
    'line 3 20,000 (K 4 and 5a); line 5 36,000 (K 2, 12a, 12e, 16c); line 7 zero: distributions can’t reduce the AAA below zero'
  );
  t.end();
});

test('GET /api/view/form-1120s-summary, as the Form 1120’s (tools r154, the lead’s ask): the owner reads it (JSON, CSV); the agent key 403; no key 401; refusals as the tool’s', async (t) => {
  const AGENT = 'test-agent-token-form-1120s-view-0123456789abcdef';
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const view = (
    f: Fyo,
    query: Record<string, string>,
    token: string | null = APPROVER_TOKEN
  ) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'form-1120s-summary',
        query,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      } as Any,
      { getFyo: () => f } as Any
    ) as Promise<{ status?: number; payload: Any }>;
  try {
    const json = await view(E, { taxYear: '2025' });
    const csv = await view(E, { taxYear: '2025', format: 'csv' });
    const tool = await summary(E);
    const toolCsv = (await summary(E, '2025', 'csv')).csv as string;
    const agent = await view(E, { taxYear: '2025' }, AGENT);
    const none = await view(E, { taxYear: '2025' }, null);
    const bad = await view(E, { taxYear: '25' });
    const c = await view(F, { taxYear: '2025' });
    // tools r178 (verifier-2 r170 S4-1, its 1120-S half): a viewer's own
    // read, not only the list: the same answer as the owner's.
    const asViewer = await runInCompany(
      {
        id: 'main',
        fyo: () => E,
        approverToken: () => APPROVER_TOKEN,
        agentToken: () => AGENT,
      },
      async () => {
        const made = await makeCredential(
          E,
          { kind: 'viewer', fullName: 'Viewer (synthetic)' },
          {
            approverId: 'Owner (synthetic)',
            approverKind: 'human',
            reason: 'r178 test',
          }
        );
        const res = await view(E, { taxYear: '2025' }, made.token);
        // tools r179 (verifier-2 r178 S4-1, #95): recorded as the viewer's
        // read, which the owner key's never is.
        const reads = (await E.db.getAllRaw('CredentialRead', {
          fields: ['credential', 'credentialKind', 'route'],
          filters: { route: 'form-1120s-summary' },
        })) as Any[];
        return {
          ...res,
          reads: reads.map((r) => [
            r.credential === made.credential.id,
            r.credentialKind,
            r.route,
          ]),
        };
      }
    );
    t.deepEqual(
      [
        [json.status ?? 200, csv.status ?? 200],
        json.payload.form1120s.scheduleK,
        json.payload.form1120s.scheduleM1.tie,
        json.payload.form1120s.k1,
        String(csv.payload.form1120s.csv).split('\n').slice(0, 2),
        [agent.status, agent.payload.code],
        none.status,
        [asViewer.status ?? 200, asViewer.payload],
        asViewer.reads,
        [bad.status, bad.payload.details?.field],
        [c.status, c.payload.details?.reason],
        (VIEW_ROUTES as readonly string[]).includes('form-1120s-summary'),
        VIEWER_VIEWS.has('form-1120s-summary'),
      ],
      [
        [200, 200],
        tool.scheduleK,
        tool.scheduleM1.tie,
        tool.k1,
        toolCsv.split('\n').slice(0, 2),
        [403, 'FORBIDDEN'],
        401,
        [200, json.payload],
        [[true, 'viewer', 'form-1120s-summary']],
        [400, 'taxYear'],
        [422, 'FORM_1120S_NOT_AN_S_CORPORATION'],
        true,
        true,
      ],
      'the tool’s answer under form1120s; refusals as the tool’s; a viewer reads it too'
    );
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  t.end();
});

/* ---- tools r157 (core2 r140, words-r157): the tax depreciation on the 1120-S's own lines ---- */

/** Product/UX words-r157 S3-2: on 3a whenever a figure is given and the books have depreciation. */
const PART =
  ' If the books’ depreciation includes depreciation in cost of goods sold (Form 1125-A) or on rental real estate (Form 8825), that part isn’t a difference: the preparer takes it off line 3a; if it’s more than line 3a, the rest goes on line 6a.';
/** tools r157b (Product/UX r157 build S3-1): the figure the same or more: on 6a. */
const PART6 =
  ' If the books’ depreciation includes depreciation in cost of goods sold (Form 1125-A) or on rental real estate (Form 8825), that part isn’t in the comparison: the preparer adds it to line 6a.';

test('r157 (words-r157 §2): the tax depreciation given puts line 14 at it and M-1 3a or 6a takes the difference; line 22, K-1 box 1 and the AAA follow; not given, line 14 says how', async (t) => {
  const D = await sixtyForty(t, 'Form 1120-S Depreciation Inc', [
    ['Cash', 100000, 0],
    ['Capital Stock', 0, 100000],
  ]);
  await own(D, 'Depreciation Expense', 'Indirect Expenses');
  await post(D, '2025-12-31', [
    ['Depreciation Expense', 10000, 0],
    ['Accumulated Depreciation', 0, 10000],
  ]);
  const read = async (f: Fyo, taxDepreciation?: string) =>
    (
      await invokeAgentTool(f, 'get_form_1120s_summary', {
        taxYear: '2025',
        ...(taxDepreciation === undefined ? {} : { taxDepreciation }),
      })
    ).result as Any;
  const shape = (r: Any) => {
    const l14 = r.page1.find((l: Any) => l.line === '14');
    const m = (line: string) =>
      r.scheduleM1.lines.find((l: Any) => l.line === line);
    return [
      r.taxDepreciation,
      [l14.amount, l14.note],
      r.page1.find((l: Any) => l.line === '22').amount,
      ['3', '3a', '4', '6', '6a', '7', '8'].map((l) => m(l).amount),
      [m('3a').note, m('6a').note],
      r.scheduleM1.items
        .filter((i: Any) => /epreciation/.test(i.key))
        .map((i: Any) => [i.line, i.key, i.amount]),
      r.tie.differences
        .filter((d: Any) => d.kind === 'depreciation')
        .map((d: Any) => [d.amount, d.why]),
      [r.tie.ties, r.scheduleM1.tie.ties],
      r.forThePreparer.find((x: Any) => x.item === 'form-4562')?.note ?? null,
      r.k1.map((x: Any) => [
        x.shareholder,
        x.boxes.find((b: Any) => b.box === '1')?.amount,
      ]),
      r.scheduleM2.lines.find((l: Any) => l.line === '2').aaa,
    ];
  };
  t.deepEqual(
    shape(await read(D)),
    [
      null,
      [
        '10000.00',
        'The books’ depreciation, 10,000.00. If the tax depreciation (Form 4562 line 22, for an S corporation already without section 179, less any on Form 1125-A or Form 8825) differs, give it, and the difference goes on Schedule M-1.',
      ],
      '10000.00',
      ['0.00', null, '10000.00', null, null, '0.00', '10000.00'],
      [
        'The preparer’s: the books’ depreciation, 10,000.00, is deducted on page 1 (line 14) as booked; when the tax figure (Form 4562) is less than the books’, the difference goes here.',
        'The preparer’s: the books’ depreciation, 10,000.00, is deducted on page 1 (line 14) as booked; when the tax figure (Form 4562) is more than the books’, the difference goes here.',
      ],
      [],
      [],
      [true, true],
      'Line 14 uses the books’ depreciation, 10,000.00. Give the tax figure to use it instead.',
      [
        [A, '6000.00'],
        [B, '4000.00'],
      ],
      '10000.00',
    ],
    'not given: line 14 is the books’ 10,000 and says the option; 3a/6/6a the preparer’s'
  );
  t.deepEqual(
    shape(await read(D, '7000.00')),
    [
      '7000.00',
      [
        '7000.00',
        'The tax figure given (Form 4562): 7,000.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 3a.',
      ],
      '13000.00',
      ['3000.00', '3000.00', '13000.00', '0.00', '0.00', '0.00', '13000.00'],
      [
        `The books’ depreciation, 10,000.00, less the tax figure given, 7,000.00.${PART}`,
        'None: the tax figure given is less than the books’ depreciation (line 3a).',
      ],
      [['3a', 'bookDepreciation', '3000.00']],
      [
        [
          '3000.00',
          'the tax depreciation given (Form 4562), 7,000.00, in place of the books’ 10,000.00',
        ],
      ],
      [true, true],
      'Line 14 uses the tax figure given, 7,000.00. Form 4562 itself is the preparer’s; section 179 goes on Schedule K line 11.',
      [
        [A, '7800.00'],
        [B, '5200.00'],
      ],
      '13000.00',
    ],
    'given less: line 14 7,000; 3a 3,000; line 22, M-1 line 8, box 1 and AAA line 2 at 13,000'
  );
  t.deepEqual(
    shape(await read(D, '12000.00')).slice(1, 11),
    [
      [
        '12000.00',
        'The tax figure given (Form 4562): 12,000.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 6a.',
      ],
      '8000.00',
      ['0.00', '0.00', '10000.00', '2000.00', '2000.00', '2000.00', '8000.00'],
      [
        'None: the tax figure given is more than the books’ depreciation (line 6a).',
        `The tax figure given, 12,000.00, less the books’ depreciation, 10,000.00.${PART6}`,
      ],
      [['6a', 'taxDepreciation', '2000.00']],
      [
        [
          '-2000.00',
          'the tax depreciation given (Form 4562), 12,000.00, in place of the books’ 10,000.00',
        ],
      ],
      [true, true],
      'Line 14 uses the tax figure given, 12,000.00. Form 4562 itself is the preparer’s; section 179 goes on Schedule K line 11.',
      [
        [A, '4800.00'],
        [B, '3200.00'],
      ],
      '8000.00',
    ],
    'given more: 6a 2,000, 6 the same, 7 = 5 + 6; line 22 8,000'
  );
  t.deepEqual(
    shape(await read(D, '10000.00')).slice(1, 8),
    [
      [
        '10000.00',
        'The tax figure given (Form 4562): 10,000.00, the same as the books’.',
      ],
      '10000.00',
      ['0.00', '0.00', '10000.00', '0.00', '0.00', '0.00', '10000.00'],
      [
        'None: the tax figure given equals the books’ depreciation.',
        `None: the tax figure given equals the books’ depreciation.${PART6}`,
      ],
      [],
      [],
      [true, true],
    ],
    'given equal: 3a and 6a 0.00, no item, no difference'
  );
  // Product/UX words-r157: a loss year: AAA line 4; the box 1s negative, adding up.
  const loss = await read(D, '30000.00');
  // tools r158 (Product/UX words-r158 case 2): the loss year's sentences
  // print amounts unsigned, grouped (the minus, if one ever prints, is
  // core2's formatOwnerAmount, shared with the Form 1120); the signs are
  // in the amount fields (line 22, box 1).
  const sentences: string[] = [];
  const collect = (v: unknown, key = ''): void => {
    if (typeof v === 'string') {
      if (['note', 'why', 'rule', 'k1Note'].includes(key)) sentences.push(v);
    } else if (Array.isArray(v)) v.forEach((x) => collect(x, key));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) collect(x, k);
  };
  collect(loss);
  t.deepEqual(
    [
      sentences.filter((x) => /(^|[\s(:,])[-−]\d/.test(x)),
      sentences.some((x) => x.includes('30,000.00')),
      sentences.filter((x) => /\d{4,}\.\d{2}/.test(x)),
    ],
    [[], true, []],
    'loss year: no signed amount in a sentence; 30,000.00 grouped; no ungrouped amount anywhere'
  );
  t.deepEqual(
    [
      shape(loss)[2],
      shape(loss)[3],
      shape(loss)[9],
      m2(loss).filter((l: Any) => ['2', '4'].includes(l[0])),
      loss.scheduleK.find((l: Any) => l.line === '1').amount,
    ],
    [
      '-10000.00',
      [
        '0.00',
        '0.00',
        '10000.00',
        '20000.00',
        '20000.00',
        '20000.00',
        '-10000.00',
      ],
      [
        [A, '-6000.00'],
        [B, '-4000.00'],
      ],
      [
        ['2', '0.00'],
        ['4', '-10000.00'],
      ],
      '-10000.00',
    ],
    'given 30,000: a 10,000 loss; 6a 20,000; AAA line 4; box 1 -6,000 / -4,000'
  );
  t.deepEqual(
    shape(await read(D, '0.00')).slice(1, 4),
    [
      [
        '0.00',
        'The tax figure given (Form 4562): 0.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 3a.',
      ],
      '20000.00',
      ['10000.00', '10000.00', '20000.00', '0.00', '0.00', '0.00', '20000.00'],
    ],
    'given 0.00 (Product/UX words-r140 S4): 3a takes all of the books’ 10,000'
  );

  // No depreciation in the books (Product/UX words-r140 S3-3).
  const N = await sixtyForty(t, 'Form 1120-S No Depreciation Inc', [
    ['Cash', 100000, 0],
    ['Capital Stock', 0, 100000],
  ]);
  const n = shape(await read(N, '5000.00'));
  t.deepEqual(
    [n[1], n[2], n[3], n[7], n[8]],
    [
      [
        '5000.00',
        'The books show no depreciation. The tax figure given, 5,000.00, is all on Schedule M-1, line 6a.',
      ],
      '15000.00',
      ['0.00', '0.00', '20000.00', '5000.00', '5000.00', '5000.00', '15000.00'],
      [true, true],
      'Line 14 uses the tax figure given, 5,000.00. Form 4562 itself is the preparer’s; section 179 goes on Schedule K line 11.',
    ],
    'no book depreciation: all 5,000 on 6a'
  );
  const neither = await read(N);
  t.deepEqual(
    [
      neither.page1.find((l: Any) => l.line === '14').note,
      neither.forThePreparer.find((x: Any) => x.item === 'form-4562') ?? null,
    ],
    [
      'The books show no depreciation. If the company has tax depreciation (Form 4562 line 22, for an S corporation already without section 179, less any on Form 1125-A or Form 8825), give it: it goes on line 14 and on Schedule M-1, line 6a.',
      null,
    ],
    'neither (Product/UX r157 build S3-2): line 14 says the figure can be given; no Form 4562 item'
  );

  // tools r157b (words-r157b (4), Product/UX's condition): the books'
  // depreciation accounts stay findable in every given case.
  const where = async (taxDepreciation?: string) => {
    const r = await read(D, taxDepreciation);
    const l14 = r.page1.find((l: Any) => l.line === '14');
    const item = r.scheduleM1.items.find((i: Any) => /epreciation/.test(i.key));
    return [
      l14.source,
      l14.accounts.map((a: Any) => [a.account, a.amount]),
      item
        ? [item.line, item.accounts.map((a: Any) => [a.account, a.amount])]
        : null,
    ];
  };
  const books = [['Depreciation Expense', '10000.00']];
  t.deepEqual(
    [
      await where(),
      await where('7000.00'),
      await where('12000.00'),
      await where('10000.00'),
    ],
    [
      ['books', books, null],
      ['given', [], ['3a', books]],
      ['given', [], ['6a', books]],
      ['given', books, null],
    ],
    'line 14: books or given; differing, the accounts are on M-1’s item; equal (no item), on line 14, adding up to the figure'
  );

  const csvOf = async (taxDepreciation?: string) =>
    String(
      (
        (
          await invokeAgentTool(D, 'get_form_1120s_summary', {
            taxYear: '2025',
            format: 'csv',
            ...(taxDepreciation === undefined ? {} : { taxDepreciation }),
          })
        ).result as Any
      ).csv
    ).split('\n');
  const notGiven = await csvOf();
  const given = await csvOf('7000.00');
  const rowOf = (rows: string[], key: string) =>
    rows.filter((l) => l.startsWith(key));
  t.deepEqual(
    [
      rowOf(notGiven, 'taxDepreciation,'),
      rowOf(given, 'taxDepreciation,'),
      /^page1,14,[^,]*,10000\.00,[^,]*Depreciation Expense/.test(
        rowOf(notGiven, 'page1,14,')[0]
      ),
      /^page1,14,[^,]*,7000\.00,given \(Form 4562\),/.test(
        rowOf(given, 'page1,14,')[0]
      ),
      (await refusal(read(D, '-5')))?.slice(0, 2),
      (await refusal(read(D, '1.234')))?.slice(0, 2),
    ],
    [
      ['taxDepreciation,,,not given or saved: line 14 is the books’ depreciation'],
      [
        'taxDepreciation,7000.00,,given: line 14 is this figure; Schedule M-1 reconciles the books’',
      ],
      true,
      true,
      ['VALIDATION_ERROR', 'taxDepreciation'],
      ['VALIDATION_ERROR', 'taxDepreciation'],
    ],
    'the CSV says which figure line 14 used, and its source (Product/UX r157 build S4-3); a negative or sub-cent figure refused'
  );

  // The page reads the same figure (the shared form1120Query).
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'form-1120s-summary',
      query: { taxYear: '2025', taxDepreciation: '7000.00' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => D } as Any
  );
  t.deepEqual(
    [
      (view as Any).status ?? 200,
      (view as Any).payload.form1120s.taxDepreciation,
      (view as Any).payload.form1120s.page1.find((l: Any) => l.line === '14')
        .amount,
    ],
    [200, '7000.00', '7000.00'],
    'the view passes the figure through'
  );
  t.end();
});

test('r157 (Product/UX words-r157): a part-year shareholder with a figure given: box 1s add up to K line 1 to the cent', async (t) => {
  const cents = (v: string) => Math.round(Number(v) * 100);
  const before = await summary(M);
  const after = (
    await invokeAgentTool(M, 'get_form_1120s_summary', {
      taxYear: '2025',
      taxDepreciation: '1000.01',
    })
  ).result as Any;
  const k1Of = (r: Any) =>
    r.scheduleK.find((l: Any) => l.line === '1').amount as string;
  const box1 = (r: Any) =>
    r.k1.map((x: Any) => x.boxes.find((b: Any) => b.box === '1').amount);
  t.equal(
    cents(k1Of(after)),
    cents(k1Of(before)) - 100001,
    'K line 1 falls by the figure (no books’ depreciation)'
  );
  t.equal(after.k1.length, 3, 'A, B and C (C from 2025-06-30)');
  t.equal(
    box1(after).reduce((s: number, v: string) => s + cents(v), 0),
    cents(k1Of(after)),
    `box 1s ${box1(after).join(' + ')} = ${k1Of(after)}`
  );
  t.end();
});

test('r157 (core2 r140’s one-entry fix): a distribution declared and paid in one entry is 16d and K-1 D in full; nothing declared, not paid', async (t) => {
  const O = await sixtyForty(t, 'Form 1120-S One Entry Inc', [
    ['Cash', 100000, 0],
    ['Capital Stock', 0, 100000],
  ]);
  await post(O, '2025-06-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary(O);
  const item = (id: string) => r.forThePreparer.find((x: Any) => x.item === id);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      k1(r).map((x: Any[]) => [x[0], x[x.length - 1]]),
      item('distributions-declared-not-paid') ?? null,
    ],
    [
      '1000.00',
      [
        [A, '16 D:0.00'],
        [B, '16 D:1000.00'],
      ],
      null,
    ],
    '16d 1,000; B’s box 16 D 1,000; no declared-not-paid item (it counted 500 before core2 r140)'
  );
  t.end();
});

test('tools r173 (Product/UX words-r163b Q2, PRODUCTUX-r172.md S2): the days no shareholder held shares, as they are: one run, several runs, one day', async (t) => {
  const noteOf = async (
    name: string,
    changes: { kind: string; date: string; shares: number }[]
  ) => {
    const f = await company(name);
    for (const c of changes)
      t.equal(
        (await settings(f, { shareholding: { ...c, party: A } })).status,
        200,
        `${name}: ${c.kind} ${c.shares} on ${c.date}`
      );
    const r = await summary(f);
    return [r.k1, r.k1Note];
  };
  const TAIL =
    "no shareholder held shares, so those days' part would go to no one. The owner records the shareholders for those days on the Shareholders page, under Lists. The K-1s come when every day of the year has its shareholders recorded.";
  t.deepEqual(
    [
      await noteOf('Gap January Inc', [
        { kind: 'issued', date: '2025-02-01', shares: 100 },
      ]),
      await noteOf('Gap Two Runs Inc', [
        { kind: 'issued', date: '2025-02-01', shares: 100 },
        { kind: 'correction', date: '2025-06-01', shares: 0 },
        { kind: 'correction', date: '2025-06-11', shares: 100 },
      ]),
      await noteOf('Gap One Day Inc', [
        { kind: 'issued', date: '2025-01-02', shares: 100 },
      ]),
    ],
    [
      [null, `From 2025-01-01 to 2025-01-31 (31 days), ${TAIL}`],
      [
        null,
        `From 2025-01-01 to 2025-01-31 and from 2025-06-01 to 2025-06-10 (41 days), ${TAIL}`,
      ],
      [
        null,
        // tools r173b (Product/UX r173 S4): one day is "that day".
        "On 2025-01-01 (1 day), no shareholder held shares, so that day's part would go to no one. The owner records the shareholders for that day on the Shareholders page, under Lists. The K-1s come when every day of the year has its shareholders recorded.",
      ],
    ],
    'the runs themselves, not the year (it read "On 31 day(s) from 2025-01-01 to 2025-12-31")'
  );
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
