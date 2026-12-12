/**
 * Pacioli (#105 piece 105-6, tools-dev; plan-105 §6, Product/UX
 * words-105-6, its answer and 105-6b): the Form 990-PF summary.
 *
 * - The words, pure: the due date (the 15th day of the 5th month, the
 *   weekend rule said, Form 8868 and the tax still due), the headline's
 *   three forms, the check against the books (and its guard), the fair
 *   value's two sentences, Part XIV's interim words, the account mapping.
 * - The summary on a synthetic foundation's 2025 books: Part I by account
 *   in columns (a), (b), (d) (grants paid and the cash adjustment from
 *   105-5); 4950 not on Part I; an unplaced account listed; the check; Part
 *   II at the year's start and end with column (c) for cash and the
 *   recorded year-end investment value; Part XIV's totals; the CSV; the
 *   Form 990 summary's link; the refusal before 2025.
 * Synthetic figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import {
  balanceLine,
  cashRowWords,
  checkWords,
  distributionLineTitles,
  notOnPartIWords,
  COLUMN_C_PART_I,
  dueDate,
  dueWords,
  expenseLine,
  fairValueWords,
  incomeLine,
  NOT_IN_SUMMARY,
  partXIVWords,
  unlinkedGrantWords,
  partXIVTieWords,
  partXIVLabel,
  summaryHeadline,
} from 'regional/forms/us990pfSummary';
import { FORM_990PF_PREVIEW_NOTE } from 'regional/forms/us990pf';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { form990pfSummaryOf } from '../tools/us990pfSummary';
import { csvLine } from '../tools/vnReports';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const c = (dollars: number) => BigInt(Math.round(dollars * 100));
const acct = (rootType: string, ...numbers: string[]) => ({
  name: numbers[0],
  numbers,
  rootType,
});

test('the words: the due date and its rule, the headline, the check, the fair value, Part XIV', (t) => {
  t.deepEqual(
    [
      dueDate('2026-12-31'),
      dueDate('2026-06-30'),
      dueWords('2027-05-15'),
      summaryHeadline('2026', c(834), {
        decided: true,
        toDistribute: c(17666),
        by: '2027-12-31',
      }),
      summaryHeadline('2026', c(834), {
        decided: true,
        toDistribute: 0n,
        by: '2027-12-31',
      }),
      summaryHeadline('2026', c(834), {
        decided: false,
        toDistribute: 0n,
        by: '',
      }),
      checkWords('2026', c(128000), c(96500), 0n),
      checkWords('2026', c(128000), c(96500), -c(250)),
      fairValueWords('2026-12-31', c(1950000)),
      fairValueWords('2026-12-31', null),
      partXIVWords(c(64000), c(6000)),
      unlinkedGrantWords(3, '2025', c(4500)),
      // Product/UX on r194: Q2's tie (they agree; they don't; all linked)
      // and Q1's label.
      partXIVTieWords(c(58000), c(6000), c(64000)),
      partXIVTieWords(c(57000), c(6000), c(64000)),
      partXIVTieWords(c(64000), 0n, c(64000)),
      partXIVLabel({
        recipient: 'Reading Bridge (synthetic)',
        relationship: 'None',
        recipientStatus: 'PC',
        purpose: 'After-school reading program 2025–26',
      }),
      // Product/UX on 105-6 as built: S3-1, S3-2, S4-1, S4-3.
      dueWords('2026-05-15', '2026-12-12'),
      dueWords('2026-05-15', '2026-05-15'),
      summaryHeadline(
        '2025',
        c(834),
        { decided: true, toDistribute: c(17666), by: '2026-12-31' },
        '2027-01-10'
      ),
      checkWords('2025', c(66000), c(83234), 0n, {
        revenueOnPartI: c(60000),
        revenueToPlace: c(1000),
        unrealized: c(5000),
        expensesOnPartI: c(83234),
        expensesToPlace: 0n,
      }),
      checkWords('2025', c(55000), c(9000), 0n, {
        revenueOnPartI: c(60000),
        revenueToPlace: 0n,
        unrealized: -c(5000),
        expensesOnPartI: c(8000),
        expensesToPlace: c(1000),
      }),
      checkWords('2025', c(60000), c(9000), 0n, {
        revenueOnPartI: c(60000),
        revenueToPlace: 0n,
        unrealized: 0n,
        expensesOnPartI: c(9000),
        expensesToPlace: 0n,
      }),
      fairValueWords('2025-12-31', 0n, false),
      fairValueWords('2025-12-31', c(5000), false),
      notOnPartIWords(
        '4950 - Unrealized gains and losses on investments',
        c(5000)
      ),
      cashRowWords(-c(4000)),
      cashRowWords(c(4000)),
      distributionLineTitles('2025')['XII 6f'],
    ],
    [
      '2027-05-15',
      '2026-11-15',
      "Due 2027-05-15 (the 15th day of the 5th month after the year ends; if that's a weekend or legal holiday, the next business day), filed electronically. Your preparer can ask for 6 more months to file with Form 8868; the tax is still due by 2027-05-15.",
      'Form 990-PF for 2026, a preview: excise tax 834.00; to distribute by 2027-12-31: 17,666.00.',
      'Form 990-PF for 2026, a preview: excise tax 834.00; minimum distribution met.',
      "Form 990-PF for 2026, a preview: excise tax 834.00; the minimum distribution can't be worked out yet (see below).",
      'Part I matches the books: revenue 128,000.00 and expenses 96,500.00, as the trial balance has them for 2026.',
      "Part I doesn't match the books by 250.00. Don't use these figures; ask your agent to check which accounts are missing from Part I.",
      'Fair market value at 2026-12-31: 1,950,000.00, as you recorded from the custodian statements.',
      "The fair market value at 2026-12-31 isn't recorded, so column (c) for investments is empty. Record December's value in the approval page's settings, under Investment values.",
      "Part XIV lists each grant paid in the year (line 3a) and each one approved in it and not paid by its end (line 3b). In total: paid 64,000.00 (5500 less the change in 2500); approved and not paid at the year's end, 6,000.00 (2500 - Grants payable).",
      "3 grant payments in 2025, 4,500.00 in all, aren't linked to a grant record, so Part XIV's list leaves them out. Your preparer lists them, or ask your agent to record their grants.",
      "Line 3a's grants, 58,000.00, and the 6,000.00 not linked to a grant make the 64,000.00 paid.",
      "Line 3a's grants and the payments not linked to a grant come to 63,000.00, not the 64,000.00 paid. Ask your agent to check the year's grant payments.",
      null,
      'Reading Bridge (synthetic) — relationship: none; status: PC: After-school reading program 2025–26',
      'This return was due 2026-05-15 (the 15th day of the 5th month after the year ends, or the next business day), or 6 months later if your preparer asked for more time with Form 8868. The tax was due by 2026-05-15 either way.',
      dueWords('2026-05-15'),
      'Form 990-PF for 2025, a preview: excise tax 834.00; 17,666.00 was to be distributed by 2026-12-31.',
      'Part I matches the books: revenue 66,000.00 (60,000.00 on Part I, 1,000.00 for your preparer to place, and 5,000.00 of unrealized gains, which Part I leaves out) and expenses 83,234.00, as the trial balance has them for 2025.',
      'Part I matches the books: revenue 55,000.00 (60,000.00 on Part I and −5,000.00 of unrealized gains and losses, which Part I leaves out) and expenses 9,000.00 (8,000.00 on Part I and 1,000.00 for your preparer to place), as the trial balance has them for 2025.',
      'Part I matches the books: revenue 60,000.00 and expenses 9,000.00, as the trial balance has them for 2025.',
      'No investments at 2025-12-31.',
      'No investments in the books at 2025-12-31, but a value of 5,000.00 is recorded for it. Ask your agent to record the investments.',
      '4950 - Unrealized gains and losses on investments, 5,000.00: Part I leaves out unrealized gains and losses.',
      "Expenses not yet paid at the year's end (column (d) counts cash paid)",
      "Earlier years' expenses paid this year (column (d) counts cash paid)",
      'Undistributed income for 2025. This amount must be distributed in 2026',
    ],
    'Product/UX words-105-6 with its Q1–Q3 and S4s, and its as-built S3s and S4s'
  );
  t.end();
});

test('the mapping by number: Part I lines, Part II lines', (t) => {
  t.deepEqual(
    [
      ['4110', '4100'],
      ['4910', '4900'],
      ['4911', '4900'],
      ['4941', '4900'],
      ['4950', '4900'],
      ['4210', '4200'],
      ['4800'],
    ].map((n) => incomeLine(acct('Income', ...n))),
    ['1', '3', '4', '6a', 'unrealized', '11', 'unplaced'],
    'income'
  );
  t.deepEqual(
    [
      ['5500', '5000'],
      ['6100', '6000'],
      ['7100', '7000'],
      ['6500', '6000'],
      ['6600', '6000'],
      ['6400', '6000'],
      ['5300', '5000'],
      ['8100', '8000'],
      ['9100'],
    ].map((n) => expenseLine(acct('Expense', ...n))),
    ['25', '14', '14', '16c', '18', '19', '20', '23', 'unplaced'],
    'expenses'
  );
  t.deepEqual(
    [
      acct('Asset', '1010', '1000'),
      acct('Asset', '1020', '1000'),
      acct('Asset', '1150', '1100'),
      acct('Asset', '1110', '1100'),
      acct('Asset', '1490', '1400'),
      acct('Asset', '1590', '1500'),
      acct('Liability', '2100'),
      acct('Liability', '2500'),
      acct('Liability', '2700'),
      acct('Liability', '2600'),
      acct('Equity', '3200'),
      acct('Equity', '3100'),
    ].map(balanceLine),
    ['1', '2', '4', '3', '13', '14', '17', '18', '21', '22', '25', '24'],
    'Part II'
  );
  t.end();
});

// The summary on the books.

const APPROVER_TOKEN = 'test-approver-token-summary-105-0123456789abcdef';
const opened: Fyo[] = [];

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.end();
});

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Summary Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function post(fyo: Fyo, date: string, rows: [string, number, number][]) {
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account: m.get(account),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}

const settings = (fyo: Fyo, body: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'from the preparer (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const monthEnds = (year: number) =>
  Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(year, i + 1, 0)).toISOString().slice(0, 10)
  );

test('the summary on a foundation’s 2025 books', async (t) => {
  const fyo = await company('private-foundation');
  await post(fyo, '2024-12-31', [
    ['1410', 1950000, 0],
    ['1010', 50000, 0],
    ['3100', 0, 2000000],
  ]);
  await post(fyo, '2025-03-01', [
    ['5500', 70000, 0],
    ['2500', 0, 70000],
  ]);
  await post(fyo, '2025-04-01', [
    ['2500', 64000, 0],
    ['1410', 0, 64000],
  ]);
  await post(fyo, '2025-05-01', [
    ['6100', 10000, 0],
    ['2010', 0, 10000],
  ]);
  await post(fyo, '2025-06-30', [
    ['1410', 60000, 0],
    ['4911', 0, 60000],
  ]);
  await post(fyo, '2025-07-01', [
    ['2010', 6000, 0],
    ['1410', 0, 6000],
  ]);
  await post(fyo, '2025-08-01', [
    ['7100', 2400, 0],
    ['1410', 0, 2400],
  ]);
  await post(fyo, '2025-09-15', [
    ['1490', 5000, 0],
    ['4950', 0, 5000],
  ]);
  const other = fyo.doc.getNewDoc(ModelNameEnum.Account, {
    name: '4600 - Sundry support (synthetic)',
    accountNumber: '4600',
    parentAccount: 'Revenue and support',
    rootType: 'Income',
    isGroup: false,
  });
  await other.sync();
  await post(fyo, '2025-10-01', [
    ['1010', 1000, 0],
    ['4600', 0, 1000],
  ]);
  await post(fyo, '2025-12-31', [
    ['6600', 834, 0],
    ['2600', 0, 834],
  ]);
  for (const asOf of monthEnds(2025)) {
    const r = await settings(fyo, {
      investmentValuation: {
        account: '1410',
        asOf,
        fairValue: '1950000.00',
        source: `Custodian statement ${asOf.slice(0, 7)} (synthetic)`,
      },
    });
    if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  }
  await settings(fyo, {
    form990pfFigure: {
      fiscalYear: '2025',
      kind: 'opening',
      amount: '0',
      source: 'Form 990-PF 2024, Part XII (synthetic)',
    },
  });
  const r = await form990pfSummaryOf({ fyo, store: undefined } as Any, '2025', {
    today: '2026-03-01',
  });
  const line = (l: string) => r.partI.lines.find((x: Any) => x.line === l);
  const bal = (l: string) => r.partII.lines.find((x: Any) => x.line === l);
  const cols = (x: Any) => [x?.a, x?.b, x?.d];
  t.deepEqual(
    [
      [r.status, r.statusNote],
      r.headline,
      [r.dueDate, r.dueWords],
      cols(line('4')),
      cols(line('12')),
      cols(line('14')),
      line('14')?.accounts,
      cols(line('18')),
      cols(line('23')),
      line('23')?.accounts.map((x: Any) => x.account),
      cols(line('24')),
      cols(line('25')),
      cols(line('26')),
      [line('27a')?.a, line('27b')?.b, cols(line('27c'))],
      r.partI.unplaced,
      r.partI.notOnPartI,
      r.partI.check,
      [r.partI.netInvestmentIncomeMatches, r.partI.columnC],
    ],
    [
      ['preview', FORM_990PF_PREVIEW_NOTE],
      'Form 990-PF for 2025, a preview: excise tax 834.00; to distribute by 2026-12-31: 27,676.26.',
      ['2026-05-15', dueWords('2026-05-15')],
      ['60000.00', '60000.00', null],
      ['60000.00', '60000.00', null],
      ['12400.00', '0.00', '10000.00'],
      [
        {
          account: '6100 - Administrative salaries and benefits',
          a: '10000.00',
          b: '0.00',
          d: '10000.00',
        },
        {
          account: '7100 - Fundraising salaries and benefits',
          a: '2400.00',
          b: null,
          d: null,
        },
      ],
      ['834.00', null, null],
      ['0.00', null, '-4000.00'],
      ["Expenses not yet paid at the year's end (column (d) counts cash paid)"],
      ['13234.00', '0.00', '6000.00'],
      ['70000.00', null, '64000.00'],
      ['83234.00', '0.00', '70000.00'],
      ['-23234.00', '60000.00', [null, null, null]],
      [
        {
          account: '4600 - Sundry support (synthetic)',
          amount: '1000.00',
          words:
            "4600 - Sundry support (synthetic), 1,000.00: Pacioli doesn't place this account on Part I. Your preparer places it.",
        },
      ],
      [
        {
          account: '4950 - Unrealized gains and losses on investments',
          amount: '5000.00',
          why: 'unrealized',
          words:
            '4950 - Unrealized gains and losses on investments, 5,000.00: Part I leaves out unrealized gains and losses.',
        },
      ],
      {
        revenue: '66000.00',
        expenses: '83234.00',
        difference: '0.00',
        words:
          'Part I matches the books: revenue 66,000.00 (60,000.00 on Part I, 1,000.00 for your preparer to place, and 5,000.00 of unrealized gains, which Part I leaves out) and expenses 83,234.00, as the trial balance has them for 2025.',
      },
      [true, COLUMN_C_PART_I],
    ],
    'Part I: (a) by account, (b) from the excise tax, (d) from 105-5 on the cash basis; the check'
  );
  t.deepEqual(
    [
      [bal('1')?.start, bal('1')?.end, bal('1')?.fairValue],
      [bal('13')?.start, bal('13')?.end, bal('13')?.fairValue],
      [bal('16')?.start, bal('16')?.end, bal('16')?.fairValue],
      [bal('17')?.end, bal('18')?.end, bal('22')?.end, bal('23')?.end],
      [bal('24')?.end, bal('25')?.end, bal('29')?.end, bal('30')?.end],
      r.partII.fairValueWords,
      r.partXIV,
      r.notInSummary,
      [
        r.partsIVandV.tax,
        r.partsIXtoXII.decided,
        r.partsIXtoXII.partXII.line6f,
      ],
    ],
    [
      ['50000.00', '51000.00', '51000.00'],
      ['1950000.00', '1942600.00', '1950000.00'],
      ['2000000.00', '1993600.00', '2001000.00'],
      ['4000.00', '6000.00', '834.00', '10834.00'],
      ['1982766.00', '0.00', '1982766.00', '1993600.00'],
      'Fair market value at 2025-12-31: 1,950,000.00, as you recorded from the custodian statements.',
      {
        paid: '64000.00',
        approvedNotPaid: '6000.00',
        words: partXIVWords(c(64000), c(6000)),
        // No Grant record in these books: Part XIV's lists are empty, and
        // the one payment (2025-04-01) is named as not linked.
        line3a: [],
        line3b: [],
        line3bWords:
          "Part XIV line 3b lists only grants approved in 2025: an older grant still unpaid isn't listed again (Form 990-PF instructions).",
        tieWords:
          "Line 3a's grants, 0.00, and the 64,000.00 not linked to a grant make the 64,000.00 paid.",
        unlinked: {
          count: 1,
          total: '64000.00',
          words:
            "1 grant payment in 2025, 64,000.00, isn't linked to a grant record, so Part XIV's list leaves it out. Your preparer lists it, or ask your agent to record its grant.",
        },
      },
      NOT_IN_SUMMARY,
      ['834.00', true, '27676.26'],
    ],
    'Part II at book and fair value; Part XIV’s totals; the parts not covered'
  );

  const csv = (
    await invokeAgentTool(fyo, 'get_form_990pf_summary', {
      fiscalYear: '2025',
      format: 'csv',
    })
  ).result as Any;
  const lines = String(csv.csv).split('\n');
  const form990 = (
    await invokeAgentTool(fyo, 'get_form_990_summary', {
      fiscalYear: '2025',
      firstTaxYear: '2025',
    })
  ).result as Any;
  let refused: unknown[] = [];
  try {
    await invokeAgentTool(fyo, 'get_form_990pf_summary', {
      fiscalYear: '2024',
    });
  } catch (e) {
    const x = e as AgentToolError;
    refused = [x.code, x.details?.reason, x.message];
  }
  // Product/UX S3-1: read after both dates have gone.
  const late = await form990pfSummaryOf(
    { fyo, store: undefined } as Any,
    '2025',
    { today: '2027-01-10' }
  );
  t.deepEqual(
    [
      lines.slice(0, 3),
      lines.includes(
        'I,4,Dividends and interest from securities,b,60000.00,4911 - Dividends and interest from securities'
      ),
      [
        "I,unplaced,Not placed: your preparer's,a,1000.00,4600 - Sundry support (synthetic)",
        'I,not on Part I,Left out of Part I: unrealized gains and losses,a,5000.00,4950 - Unrealized gains and losses on investments',
        'IX,1a,Average monthly fair market value of securities,,1950000.00,',
        'XII,6f,Undistributed income for 2025. This amount must be distributed in 2026,,27676.26,',
        "XIV,not linked,Grant payments with no grant record: your preparer's,,64000.00,",
      ].map((l) => lines.includes(l)),
      [form990.formLinesNote, form990.form990pfSummary],
      refused,
      [late.headline, late.dueWords],
    ],
    [
      [csvLine([FORM_990PF_PREVIEW_NOTE]), 'key,value', 'fiscalYear,2025'],
      true,
      [true, true, true, true, true],
      [
        'These are Form 990 lines, kept for reference. A private foundation files Form 990-PF instead: see the Form 990-PF summary.',
        { route: '/api/view/form-990pf-summary', fiscalYear: '2025' },
      ],
      [
        'VALIDATION_ERROR',
        'FORM_990PF_YEAR_BEFORE_THE_FORM',
        "Pacioli's Form 990-PF figures start with 2025, so there's no Form 990-PF summary for 2024. Choose 2025 or later.",
      ],
      [
        'Form 990-PF for 2025, a preview: excise tax 834.00; 27,676.26 was to be distributed by 2026-12-31.',
        dueWords('2026-05-15', '2027-01-10'),
      ],
    ],
    'the CSV as #94; the Form 990 summary links here; 2024 refused'
  );
  t.end();
});

test('tools r194: Part XIV 3a and 3b from the Grant record (105-2a); a payment with no record is named', async (t) => {
  const fyo = await company('private-foundation');
  const READING = 'Reading Bridge (synthetic)';
  const CLINIC = 'Harbor Clinic (synthetic)';
  for (const name of [READING, CLINIC])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  const entry = async (
    date: string,
    rows: [string, number, number, string?][]
  ) => {
    const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: new Date(`${date}T00:00:00`),
    });
    for (const [account, debit, credit, party] of rows)
      await je.append('accounts', {
        account: m.get(account),
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
        ...(party ? { party } : {}),
      } as Any);
    await je.sync();
    await je.submit();
    return String(je.name);
  };
  const grant = async (
    over: Record<string, unknown>,
    entries: { kind: string; journalEntry: string }[]
  ) => {
    const g = fyo.doc.getNewDoc(ModelNameEnum.Grant, {
      unconditional: true,
      ...over,
    } as Any);
    for (const e of entries) await g.append('entries', e as Any);
    await g.sync();
    return String(g.name);
  };
  await post(fyo, '2024-12-31', [
    ['1010', 100000, 0],
    ['3100', 0, 100000],
  ]);
  // A: committed 30,000 on approval, 18,000 paid in June: 3a 18,000 and
  // 3b 12,000.
  const aCommit = await entry('2025-03-10', [
    ['5500', 30000, 0],
    ['2500', 0, 30000, READING],
  ]);
  const aPaid = await entry('2025-06-01', [
    ['2500', 18000, 0, READING],
    ['1010', 0, 18000],
  ]);
  const a = await grant(
    {
      grantee: READING,
      recipientStatus: 'PC',
      purpose: 'After-school reading program 2025–26',
      approvedOn: '2025-03-10',
      amount: fyo.pesa(30000),
    },
    [
      { kind: 'commitment', journalEntry: aCommit },
      { kind: 'payment', journalEntry: aPaid },
    ]
  );
  // B: paid on approval, 5,000: 3a only.
  const bPaid = await entry('2025-04-02', [
    ['5500', 5000, 0],
    ['1010', 0, 5000],
  ]);
  const b = await grant(
    {
      grantee: CLINIC,
      recipientStatus: 'SO I',
      purpose: 'Free dental clinic for children',
      approvedOn: '2025-04-01',
      amount: fyo.pesa(5000),
    },
    [{ kind: 'payment', journalEntry: bPaid }]
  );
  // A grant paid straight from the bank with no Grant record.
  await entry('2025-08-01', [
    ['5500', 1500, 0],
    ['1010', 0, 1500],
  ]);

  const r = (
    await invokeAgentTool(fyo, 'get_form_990pf_summary', { fiscalYear: '2025' })
  ).result as Any;
  const csv = String(
    (
      (
        await invokeAgentTool(fyo, 'get_form_990pf_summary', {
          fiscalYear: '2025',
          format: 'csv',
        })
      ).result as Any
    ).csv
  ).split('\n');
  const row = (
    grant: string,
    recipient: string,
    recipientStatus: string,
    purpose: string,
    amount: string
  ) => ({
    grant,
    recipient,
    relationship: 'None',
    recipientStatus,
    purpose,
    amount,
  });
  t.deepEqual(
    [
      [r.partXIV.paid, r.partXIV.approvedNotPaid],
      r.partXIV.line3a,
      r.partXIV.line3b,
      r.partXIV.unlinked,
      r.partXIV.tieWords,
      [
        `XIV,3a,Reading Bridge (synthetic) — relationship: none; status: PC: After-school reading program 2025–26,,18000.00,${a}`,
        `XIV,3a,Harbor Clinic (synthetic) — relationship: none; status: SO I: Free dental clinic for children,,5000.00,${b}`,
        `XIV,3b,Reading Bridge (synthetic) — relationship: none; status: PC: After-school reading program 2025–26,,12000.00,${a}`,
        "XIV,not linked,Grant payments with no grant record: your preparer's,,1500.00,",
      ].map((l) => csv.includes(l)),
    ],
    [
      ['24500.00', '12000.00'],
      [
        row(
          a,
          READING,
          'PC',
          'After-school reading program 2025–26',
          '18000.00'
        ),
        row(b, CLINIC, 'SO I', 'Free dental clinic for children', '5000.00'),
      ],
      [
        row(
          a,
          READING,
          'PC',
          'After-school reading program 2025–26',
          '12000.00'
        ),
      ],
      {
        count: 1,
        total: '1500.00',
        words:
          "1 grant payment in 2025, 1,500.00, isn't linked to a grant record, so Part XIV's list leaves it out. Your preparer lists it, or ask your agent to record its grant.",
      },
      "Line 3a's grants, 23,000.00, and the 1,500.00 not linked to a grant make the 24,500.00 paid.",
      [true, true, true, true],
    ],
    '3a: each grant’s payments in the year; 3b: what’s left on a grant approved in it; the totals still from the books; the 1,500.00 with no record named, in the CSV too'
  );
  t.end();
});

test('verifier-2 r194 S2-1: a grant reduced back to income (Dr 2500 / Cr 4920) isn’t paid', async (t) => {
  const fyo = await company('private-foundation');
  const READING = 'Reading Bridge (synthetic)';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: READING, role: 'Both' })
    .sync();
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  const entry = async (
    date: string,
    rows: [string, number, number, string?][]
  ) => {
    const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: new Date(`${date}T00:00:00`),
    });
    for (const [account, debit, credit, party] of rows)
      await je.append('accounts', {
        account: m.get(account),
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
        ...(party ? { party } : {}),
      } as Any);
    await je.sync();
    await je.submit();
    return String(je.name);
  };
  await post(fyo, '2024-12-31', [
    ['1010', 100000, 0],
    ['3100', 0, 100000],
  ]);
  // C: committed 10,000 in 2025; in 2026 the board withdraws 1,000 of it
  // (an earlier year's grant: Cr 4920) and nothing is paid.
  const commit = await entry('2025-05-01', [
    ['5500', 10000, 0],
    ['2500', 0, 10000, READING],
  ]);
  const g = fyo.doc.getNewDoc(ModelNameEnum.Grant, {
    grantee: READING,
    recipientStatus: 'PC',
    purpose: 'After-school reading program 2025–26',
    approvedOn: '2025-05-01',
    amount: fyo.pesa(10000),
    unconditional: true,
  } as Any);
  await g.append('entries', {
    kind: 'commitment',
    journalEntry: commit,
  } as Any);
  await g.sync();
  const reduction = await entry('2026-03-01', [
    ['2500', 1000, 0, READING],
    ['4920', 0, 1000],
  ]);
  await g.append('entries', {
    kind: 'reduction',
    journalEntry: reduction,
  } as Any);
  await g.sync();

  const r = (
    await invokeAgentTool(fyo, 'get_form_990pf_summary', { fiscalYear: '2026' })
  ).result as Any;
  const dist = (
    await invokeAgentTool(fyo, 'get_form_990pf_distribution', {
      fiscalYear: '2026',
    })
  ).result as Any;
  const line25 = r.partI.lines.find((x: Any) => x.line === '25');
  t.deepEqual(
    [
      [
        dist.partXI.grantsPaid,
        dist.partXI.grantsPayableChange,
        dist.partXI.grantsWrittenBack,
      ],
      dist.sentences.grantsPaid,
      line25?.d ?? null,
      [
        r.partXIV.paid,
        r.partXIV.line3a,
        r.partXIV.unlinked,
        r.partXIV.tieWords,
      ],
    ],
    [
      ['0.00', '-1000.00', '1000.00'],
      "Grants paid: 5500 - Grants to organizations and individuals, less the change in 2500 - Grants payable; 1,000.00 reduced back to 4920 - Miscellaneous income isn't paid, so it's left out.",
      null,
      ['0.00', [], null, null],
    ],
    'Part XI pays nothing for the reduction; Part I 25(d) is empty; Part XIV neither counts it as unlinked nor warns'
  );
  t.end();
});

test('close the companies', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
