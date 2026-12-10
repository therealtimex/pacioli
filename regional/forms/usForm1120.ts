/**
 * Pacioli (#102, preview; core2 r138): Form 1120, U.S. Corporation Income
 * Tax Return, for a US C corporation. The dated table of the form's lines,
 * its numbering of the shared meaning keys (regional/forms/usCorpLines.ts),
 * Schedule L and M-2 as printed, and the limits that decide which
 * schedules are required. The figures are agent-tools/tools/usForm1120.ts's.
 *
 * A tax year is the fiscal year that begins in it (Instructions for Form
 * 1120, Period Covered: "File the 2025 return for calendar year 2025 and
 * fiscal years that begin in 2025 and end in 2026"). Only the years in
 * FORM_1120_YEARS are answered; adding one is a row here and its pins
 * (plan-102-form1120.md §5). Pacioli files nothing.
 */
import { FEDERAL_TAX_UNSAID_WORDS } from './usCorpLines';
import type { CorpKey, LKey, SmallCorporationLimit } from './usCorpLines';

export { fromCents, toCents } from './us990';

export const FORM_1120_PREVIEW_NOTE =
  'Preview: check with a US preparer. Not a filing.';

const F2025 =
  'Form 1120 (2025), https://www.irs.gov/pub/irs-pdf/f1120.pdf (Created 9/26/25)';
const I2025 =
  'Instructions for Form 1120 (2025), https://www.irs.gov/instructions/i1120';

export interface Form1120Line {
  line: string;
  label: string;
  /**
   * account: accounts go on it; total: worked out from other lines;
   * listed: never computed, the preparer's (29a onward).
   */
  kind: 'account' | 'total' | 'listed';
  /** For an account line: the keys on it. */
  keys?: readonly CorpKey[];
}

/** Where a key goes on this form: a page-1 line, or outside with a why. */
export type Form1120Place =
  | { line: string; percent?: number }
  | { outside: string };

export interface ScheduleLLine {
  line: string;
  label: string;
  /** The keys whose balances are on it (none: a total). */
  keys?: readonly LKey[];
  /** Printed in parentheses in (a)/(c), less than the line above it. */
  less?: true;
  total?: 'assets' | 'liabilitiesAndEquity';
}

export interface Form1120Limit extends SmallCorporationLimit {
  id:
    | 'smallCorporation'
    | 'scheduleM3'
    | 'form1125E'
    | 'meals'
    | 'charity'
    | 'estimatedTax';
  /** What the row asks, in words. */
  when: string;
}

export interface Form1120Year {
  year: number;
  form: string;
  instructions: string;
  checkedOn: string;
  page1: readonly Form1120Line[];
  places: Readonly<Record<CorpKey, Form1120Place>>;
  scheduleL: readonly ScheduleLLine[];
  m2: readonly { line: string; label: string }[];
  /**
   * Schedule M-1 as printed (core2 r139). account: from the books'
   * book-to-tax items; total: worked out; listed: the preparer's, never
   * computed (a figure Pacioli doesn't have: tax depreciation, the
   * charity limit, capital loss limits, income not on the books).
   */
  m1: readonly {
    line: string;
    label: string;
    kind: 'account' | 'total' | 'listed';
  }[];
  limits: readonly Form1120Limit[];
}

const acct = (line: string, label: string, ...keys: CorpKey[]) =>
  ({ line, label, kind: 'account', keys } as const);
const total = (line: string, label: string) =>
  ({ line, label, kind: 'total' } as const);
const listed = (line: string, label: string) =>
  ({ line, label, kind: 'listed' } as const);

export const OUTSIDE_WHY = {
  federalIncomeTax: `federal income tax: not a deduction (${I2025}, Line 17: do not include "Federal income taxes"); Schedule M-1 line 2 adds it back`,
  finesPenalties: `a fine or similar penalty paid to a government: generally not deductible (${I2025}, Line 26, "Fines or similar penalties"; section 162(f))`,
  entertainment: `entertainment: generally not deductible (${I2025}, Line 26, "Travel, meals, and entertainment")`,
  assetDisposal:
    "the books' gain or loss on a business asset sold or disposed of: line 9 takes Form 4797's figure, from the tax basis the preparer keeps, not this account's",
  taxExemptInterest: `tax-exempt interest: not income on page 1 (${I2025}, Line 5: "Report tax-exempt interest on Schedule K, item 9"); Schedule M-1 line 7 takes it out`,
  company:
    'set outside Form 1120 for this company (set_account_form_1120_line)',
} as const;

/** The tax years Pacioli has the form for, each from the IRS's own pages. */
export const FORM_1120_YEARS: readonly Form1120Year[] = [
  {
    year: 2025,
    form: F2025,
    instructions: I2025,
    checkedOn: '2026-12-10',
    page1: [
      acct('1a', 'Gross receipts or sales', 'grossReceipts'),
      acct('1b', 'Returns and allowances', 'returnsAllowances'),
      total('1c', 'Balance. Subtract line 1b from line 1a'),
      acct('2', 'Cost of goods sold (attach Form 1125-A)', 'costOfGoodsSold'),
      total('3', 'Gross profit. Subtract line 2 from line 1c'),
      acct(
        '4',
        'Dividends and inclusions (Schedule C, line 23)',
        'dividendIncome'
      ),
      acct('5', 'Interest', 'interestIncome'),
      acct('6', 'Gross rents', 'rentIncome'),
      acct('7', 'Gross royalties', 'royaltyIncome'),
      acct(
        '8',
        'Capital gain net income (attach Schedule D (Form 1120))',
        'capitalGains'
      ),
      acct(
        '9',
        'Net gain or (loss) from Form 4797, Part II, line 17 (attach Form 4797)',
        'form4797'
      ),
      acct(
        '10',
        'Other income (see instructions—attach statement)',
        'otherIncome'
      ),
      total('11', 'Total income. Add lines 3 through 10'),
      acct(
        '12',
        'Compensation of officers (see instructions—attach Form 1125-E)',
        'officers'
      ),
      acct('13', 'Salaries and wages (less employment credits)', 'salaries'),
      acct('14', 'Repairs and maintenance', 'repairs'),
      acct('15', 'Bad debts', 'badDebts'),
      acct('16', 'Rents', 'rents'),
      acct('17', 'Taxes and licenses', 'taxesLicenses'),
      acct('18', 'Interest (see instructions)', 'interestExpense'),
      acct('19', 'Charitable contributions', 'charity'),
      acct(
        '20',
        'Depreciation from Form 4562 not claimed on Form 1125-A or elsewhere on return (attach Form 4562)',
        'depreciation'
      ),
      acct('21', 'Depletion', 'depletion'),
      acct('22', 'Advertising', 'advertising'),
      acct('23', 'Pension, profit-sharing, etc., plans', 'pension'),
      acct('24', 'Employee benefit programs', 'benefits'),
      acct(
        '25',
        'Energy efficient commercial buildings deduction (attach Form 7205)',
        'energyDeduction'
      ),
      acct(
        '26',
        'Other deductions (attach statement)',
        'otherDeductions',
        'meals'
      ),
      total('27', 'Total deductions. Add lines 12 through 26'),
      total(
        '28',
        'Taxable income before net operating loss deduction and special deductions. Subtract line 27 from line 11'
      ),
      listed('29a', 'Net operating loss deduction (see instructions)'),
      listed('29b', 'Special deductions (Schedule C, line 24)'),
      listed('29c', 'Add lines 29a and 29b'),
      listed('30', 'Taxable income. Subtract line 29c from line 28'),
      listed('31', 'Total tax (Schedule J, line 12)'),
      listed(
        '32',
        'First installment of section 1062 applicable net tax liability'
      ),
      listed(
        '33',
        'Total payments, credits, and section 1062 applicable net tax liability (Schedule J, line 23)'
      ),
      listed('34', 'Estimated tax penalty'),
      listed('35', 'Amount owed'),
      listed('36', 'Overpayment'),
    ],
    places: {
      grossReceipts: { line: '1a' },
      returnsAllowances: { line: '1b' },
      costOfGoodsSold: { line: '2' },
      dividendIncome: { line: '4' },
      interestIncome: { line: '5' },
      taxExemptInterest: { outside: OUTSIDE_WHY.taxExemptInterest },
      rentIncome: { line: '6' },
      royaltyIncome: { line: '7' },
      capitalGains: { line: '8' },
      form4797: { line: '9' },
      otherIncome: { line: '10' },
      officers: { line: '12' },
      salaries: { line: '13' },
      repairs: { line: '14' },
      badDebts: { line: '15' },
      rents: { line: '16' },
      taxesLicenses: { line: '17' },
      interestExpense: { line: '18' },
      charity: { line: '19' },
      depreciation: { line: '20' },
      depletion: { line: '21' },
      advertising: { line: '22' },
      pension: { line: '23' },
      benefits: { line: '24' },
      energyDeduction: { line: '25' },
      otherDeductions: { line: '26' },
      meals: { line: '26', percent: 50 },
      federalIncomeTax: { outside: OUTSIDE_WHY.federalIncomeTax },
      finesPenalties: { outside: OUTSIDE_WHY.finesPenalties },
      entertainment: { outside: OUTSIDE_WHY.entertainment },
      assetDisposal: { outside: OUTSIDE_WHY.assetDisposal },
    },
    scheduleL: [
      { line: '1', label: 'Cash', keys: ['cash'] },
      {
        line: '2a',
        label: 'Trade notes and accounts receivable',
        keys: ['receivables'],
      },
      {
        line: '2b',
        label: 'Less allowance for bad debts',
        keys: ['badDebtAllowance'],
        less: true,
      },
      { line: '3', label: 'Inventories', keys: ['inventories'] },
      {
        line: '4',
        label: 'U.S. government obligations',
        keys: ['usGovernmentObligations'],
      },
      {
        line: '5',
        label: 'Tax-exempt securities (see instructions)',
        keys: ['taxExemptSecurities'],
      },
      {
        line: '6',
        label: 'Other current assets (attach statement)',
        keys: ['otherCurrentAssets'],
      },
      {
        line: '7',
        label: 'Loans to shareholders',
        keys: ['loansToShareholders'],
      },
      {
        line: '8',
        label: 'Mortgage and real estate loans',
        keys: ['mortgageLoans'],
      },
      {
        line: '9',
        label: 'Other investments (attach statement)',
        keys: ['otherInvestments'],
      },
      {
        line: '10a',
        label: 'Buildings and other depreciable assets',
        keys: ['depreciableAssets'],
      },
      {
        line: '10b',
        label: 'Less accumulated depreciation',
        keys: ['accumulatedDepreciation'],
        less: true,
      },
      { line: '11a', label: 'Depletable assets', keys: ['depletableAssets'] },
      {
        line: '11b',
        label: 'Less accumulated depletion',
        keys: ['accumulatedDepletion'],
        less: true,
      },
      { line: '12', label: 'Land (net of any amortization)', keys: ['land'] },
      {
        line: '13a',
        label: 'Intangible assets (amortizable only)',
        keys: ['intangibles'],
      },
      {
        line: '13b',
        label: 'Less accumulated amortization',
        keys: ['accumulatedAmortization'],
        less: true,
      },
      {
        line: '14',
        label: 'Other assets (attach statement)',
        keys: ['otherAssets'],
      },
      { line: '15', label: 'Total assets', total: 'assets' },
      { line: '16', label: 'Accounts payable', keys: ['accountsPayable'] },
      {
        line: '17',
        label: 'Mortgages, notes, bonds payable in less than 1 year',
        keys: ['shortTermNotes'],
      },
      {
        line: '18',
        label: 'Other current liabilities (attach statement)',
        keys: ['otherCurrentLiabilities'],
      },
      {
        line: '19',
        label: 'Loans from shareholders',
        keys: ['loansFromShareholders'],
      },
      {
        line: '20',
        label: 'Mortgages, notes, bonds payable in 1 year or more',
        keys: ['longTermNotes'],
      },
      {
        line: '21',
        label: 'Other liabilities (attach statement)',
        keys: ['otherLiabilities'],
      },
      {
        line: '22a',
        label: 'Capital stock: Preferred stock',
        keys: ['capitalStockPreferred'],
      },
      {
        line: '22b',
        label: 'Capital stock: Common stock',
        keys: ['capitalStockCommon'],
      },
      {
        line: '23',
        label: 'Additional paid-in capital',
        keys: ['paidInCapital'],
      },
      {
        line: '24',
        label: 'Retained earnings—Appropriated (attach statement)',
        keys: ['retainedAppropriated'],
      },
      {
        line: '25',
        label: 'Retained earnings—Unappropriated',
        keys: ['retained'],
      },
      {
        line: '26',
        label: 'Adjustments to shareholders’ equity (attach statement)',
        keys: ['equityAdjustments'],
      },
      {
        line: '27',
        label: 'Less cost of treasury stock',
        keys: ['treasuryStock'],
        less: true,
      },
      {
        line: '28',
        label: 'Total liabilities and shareholders’ equity',
        total: 'liabilitiesAndEquity',
      },
    ],
    // Copied from [F-1120] Schedule M-1, Reconciliation of Income (Loss)
    // per Books With Income per Return.
    m1: [
      { line: '1', label: 'Net income (loss) per books', kind: 'total' },
      { line: '2', label: 'Federal income tax per books', kind: 'account' },
      {
        line: '3',
        label: 'Excess of capital losses over capital gains',
        kind: 'listed',
      },
      {
        line: '4',
        label:
          'Income subject to tax not recorded on books this year (itemize)',
        kind: 'listed',
      },
      {
        line: '5',
        label:
          'Expenses recorded on books this year not deducted on this return (itemize)',
        kind: 'account',
      },
      { line: '5a', label: 'Depreciation', kind: 'listed' },
      { line: '5b', label: 'Charitable contributions', kind: 'listed' },
      { line: '5c', label: 'Travel and entertainment', kind: 'account' },
      { line: '6', label: 'Add lines 1 through 5', kind: 'total' },
      {
        line: '7',
        label:
          'Income recorded on books this year not included on this return (itemize)',
        kind: 'account',
      },
      {
        line: '8',
        label:
          'Deductions on this return not charged against book income this year (itemize)',
        kind: 'listed',
      },
      { line: '8a', label: 'Depreciation', kind: 'listed' },
      { line: '8b', label: 'Charitable contributions', kind: 'listed' },
      { line: '9', label: 'Add lines 7 and 8', kind: 'total' },
      {
        line: '10',
        label: 'Income (page 1, line 28)—line 6 less line 9',
        kind: 'total',
      },
    ],
    m2: [
      { line: '1', label: 'Balance at beginning of year' },
      { line: '2', label: 'Net income (loss) per books' },
      { line: '3', label: 'Other increases (itemize)' },
      { line: '4', label: 'Add lines 1, 2, and 3' },
      { line: '5a', label: 'Distributions: Cash' },
      { line: '5b', label: 'Distributions: Stock' },
      { line: '5c', label: 'Distributions: Property' },
      { line: '6', label: 'Other decreases (itemize)' },
      { line: '7', label: 'Add lines 5 and 6' },
      { line: '8', label: 'Balance at end of year (line 4 less line 7)' },
    ],
    limits: [
      {
        id: 'smallCorporation',
        when: 'Schedules L, M-1 and M-2 are not required when total receipts (page 1, line 1a plus lines 4 through 10) for the tax year and total assets at its end are both under the amount (Schedule K, question 13 answered Yes)',
        amount: '250000.00',
        effectiveFrom: '2025-01-01',
        source: `${F2025}, Schedule K, question 13; ${I2025}, Schedule L`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'scheduleM3',
        when: 'Schedule M-3 instead of Schedule M-1 at total assets on the last day of the tax year of the amount or more',
        amount: '10000000.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Item A, Schedule M-3 (Form 1120)`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'form1125E',
        when: 'Form 1125-E (Compensation of Officers) at total receipts of the amount or more',
        amount: '500000.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Line 12`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'meals',
        when: 'the deductible share of non-entertainment meals, in percent',
        amount: '50.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Line 26, Meals`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'charity',
        when: 'charitable contributions: generally at most this percent of taxable income figured without them (listed, never applied)',
        amount: '10.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Line 19, Limitation on deduction`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'estimatedTax',
        when: 'estimated tax installments are required when the expected tax is the amount or more; due the 15th day of the 4th, 6th, 9th and 12th months of the tax year',
        amount: '500.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Estimated Tax Payments`,
        checkedOn: '2026-12-10',
      },
    ],
  },
];

export function form1120Year(year: number): Form1120Year | undefined {
  return FORM_1120_YEARS.find((y) => y.year === year);
}

export function limitOf(
  y: Form1120Year,
  id: Form1120Limit['id']
): Form1120Limit {
  return y.limits.find((l) => l.id === id) as Form1120Limit;
}

/**
 * core2 r139 (#102 part 2, plan §6): the account holding the federal
 * income tax payments. The company's `Account.form1120EstimatedTax` ("yes"
 * or "no") first; else an asset or liability named for them, never one
 * named for another tax or for what is withheld from others.
 */
export const ESTIMATED_TAX_FIELD = 'form1120EstimatedTax';
export const ESTIMATED_TAX_WORDS =
  /\b(estimated|prepaid) (federal )?(income )?tax|\bfederal income tax(es)? (payable|prepaid|receivable|deposits?)|^income tax(es)? (payable|prepaid|receivable)/i;
export const NOT_ESTIMATED_TAX_WORDS =
  /withh?eld|withholding|employee|employer|\b(state|local|city|sales|payroll|property|franchise)\b/i;

/** [I-1120 (2025)], word for word. */
export const ESTIMATED_TAX_SOURCE = `${I2025}, Estimated Tax Payments: "The installments are due by the 15th day of the 4th, 6th, 9th, and 12th months of the tax year. If any date falls on a Saturday, Sunday, or legal holiday, the installment is due on the next regular business day."; Schedule J, Line 14: "Enter any estimated tax payments the corporation made for the current tax year."`;

/**
 * The four installments: printed, the 15th of the tax year's 4th, 6th,
 * 9th and 12th months from its first day (YYYY-MM-DD); due, moved past a
 * Saturday, Sunday or legal holiday to the next business day [I-1120
 * (2025)]. core2 r139d (Product/UX r139b S2): the holidays are the
 * year's US legal holidays (the payroll table's, Pub 15 §11; IRC §7503
 * counts the District of Columbia's), given by `holidays`; a year it
 * doesn't hold (null) is moved past weekends only, and says so.
 */
export function installmentDues(
  firstDay: string,
  holidays: (year: number) => readonly string[] | null = () => null
): { printed: string; due: string; holidaysKnown: boolean }[] {
  const y = Number(firstDay.slice(0, 4));
  const m = Number(firstDay.slice(5, 7)) - 1;
  return [3, 5, 8, 11].map((k) => {
    const t = m + k;
    const yy = y + Math.floor(t / 12);
    const mm = (t % 12) + 1;
    const printed = `${yy}-${String(mm).padStart(2, '0')}-15`;
    let due = printed;
    let known = true;
    for (;;) {
      const d = new Date(`${due}T00:00:00.000Z`);
      const list = holidays(d.getUTCFullYear());
      if (!list) known = false;
      const wd = d.getUTCDay();
      if (wd !== 0 && wd !== 6 && !list?.includes(due)) break;
      d.setUTCDate(d.getUTCDate() + 1);
      due = d.toISOString().slice(0, 10);
    }
    return { printed, due, holidaysKnown: known };
  });
}

/**
 * core2 r139c (Product/UX r139 S3, S4-2): why an account is on no line,
 * in words for people (no tool name). A federal tax name that says
 * neither income tax nor a deductible kind gets the choice.
 */
export const UNMAPPED_WHY = 'on no line yet: choose its Form 1120 line';
export const FEDERAL_TAX_UNSAID_WHY =
  'a federal tax that doesn’t say which: federal income tax isn’t deductible (outside; Schedule M-1 line 2), while a deductible federal tax (excise, highway use, fuel, FUTA) goes on line 17. Choose which this account is.';

/** The why for an account on no line. */
export const unmappedWhy = (name: string, rootType: string) =>
  rootType === 'Expense' && FEDERAL_TAX_UNSAID_WORDS.test(name)
    ? FEDERAL_TAX_UNSAID_WHY
    : UNMAPPED_WHY;

/** The value of `Account.form1120Line` that keeps an account off the return. */
export const OUTSIDE = 'outside';
/** The value that puts an account on line 26 as meals, at the year's share. */
export const MEALS = 'meals';

/**
 * The values `Account.form1120Line` takes: every page-1 account line of any
 * year in the table, `meals` and `outside`. Kept in step with
 * schemas/regional/us/Account.json (pinned).
 */
export const FORM_1120_LINE_VALUES: readonly string[] = [
  ...new Set(
    FORM_1120_YEARS.flatMap((y) =>
      y.page1.filter((l) => l.kind === 'account').map((l) => l.line)
    )
  ),
  MEALS,
  OUTSIDE,
];

/** The key a company's line value stands for in a year (line 26: other deductions). */
export function keyOfLine(y: Form1120Year, value: string): CorpKey | undefined {
  if (value === MEALS) return 'meals';
  return y.page1.find((l) => l.line === value && l.kind === 'account')
    ?.keys?.[0];
}

/**
 * The values `Account.scheduleLLine` takes (shared with the 1120-S, lead
 * decision 1): Schedule L's account lines as the 1120 numbers them.
 */
export const SCHEDULE_L_LINE_VALUES: readonly string[] = [
  ...new Set(
    FORM_1120_YEARS.flatMap((y) =>
      y.scheduleL.filter((l) => l.keys).map((l) => l.line)
    )
  ),
];

/** The Schedule L key a company's `scheduleLLine` stands for. */
export function lKeyOfLine(value: string): LKey | undefined {
  for (const y of FORM_1120_YEARS) {
    const l = y.scheduleL.find((x) => x.line === value && x.keys);
    if (l) return l.keys?.[0];
  }
  return undefined;
}
