/**
 * Pacioli (#100 P3, tools r163; plan-100-partnership.md §5–§6, words-r163
 * with Product/UX's OK and their S2-1/S2-2): Form 1065, U.S. Return of
 * Partnership Income, as a dated table. Labels are read from the 2025 form;
 * each line names where it comes from. A year with no row is refused, never
 * guessed (the 2026 row once its final instructions are read).
 */
import type { CorpKey, LKey, SmallCorporationLimit } from './usCorpLines';

export { fromCents, toCents } from './us990';

export const FORM_1065_PREVIEW_NOTE =
  'Preview: check with a US preparer. Not a filing.';

const F2025 =
  'Form 1065 (2025), https://www.irs.gov/pub/irs-prior/f1065--2025.pdf';
const I2025 =
  'Instructions for Form 1065 (2025), https://www.irs.gov/instructions/i1065';
const K1F2025 =
  'Schedule K-1 (Form 1065) (2025), https://www.irs.gov/pub/irs-prior/f1065sk1--2025.pdf';
const K1I2025 =
  "Partner's Instructions for Schedule K-1 (Form 1065) (2025), https://www.irs.gov/instructions/i1065sk1";

export interface Form1065Line {
  line: string;
  label: string;
  /** account: accounts go on it; total: worked out; listed: the preparer's; guaranteed: line 10. */
  kind: 'account' | 'total' | 'listed' | 'guaranteed';
}

/**
 * Where a key goes on the 1065: a page-1 line, a Schedule K line (stated
 * separately, never in line 23), outside with a why, or on no line with a
 * why (unmapped: the 1065 has no line for it, e.g. officers).
 */
export type Form1065Place =
  | { line: string; percent?: number }
  | { schedule: 'K'; line: string; why: string }
  | { outside: string }
  | { none: string };

export interface ScheduleK1065Line {
  line: string;
  label: string;
  /**
   * line1: page 1 line 23; keys: the accounts placed here; gpServices /
   * gpCapital / gpTotal: the guaranteed payments; nondeductible: 18c (keys
   * and the meals not deductible); cash / property: 19a / 19b; selfEmployment:
   * 14a; listed: the preparer's.
   */
  kind:
    | 'line1'
    | 'keys'
    | 'gpServices'
    | 'gpCapital'
    | 'gpTotal'
    | 'nondeductible'
    | 'cash'
    | 'property'
    | 'selfEmployment'
    | 'listed';
  /** Added (income) or taken away (deduction) in the Analysis line 1. */
  inAnalysis?: 1 | -1;
  /** The K-1 box (and code) a partner's share of it goes in. */
  k1?: string;
}

export interface ScheduleL1065Line {
  line: string;
  label: string;
  keys?: readonly LKey[];
  less?: true;
  total?: 'assets' | 'liabilitiesAndCapital';
  /** No account goes here: the preparer's (line 18, nonrecourse loans). */
  listed?: true;
}

export interface Form1065Limit extends SmallCorporationLimit {
  id: 'receipts' | 'assets' | 'scheduleM3' | 'meals';
  when: string;
}

export interface Form1065Year {
  year: number;
  form: string;
  instructions: string;
  k1Form: string;
  k1Instructions: string;
  checkedOn: string;
  page1: readonly Form1065Line[];
  places: Readonly<Record<CorpKey, Form1065Place>>;
  scheduleK: readonly ScheduleK1065Line[];
  scheduleL: readonly ScheduleL1065Line[];
  m1: readonly {
    line: string;
    label: string;
    kind: 'account' | 'total' | 'listed';
  }[];
  m2: readonly { line: string; label: string }[];
  limits: readonly Form1065Limit[];
  /** The K-1's item L lines, as printed. */
  itemL: readonly { key: ItemLKey; label: string }[];
  /** Words from the instructions, cited where they're used. */
  cites: {
    limitedSE: string;
    dueDate: string;
  };
}

export type ItemLKey =
  | 'beginning'
  | 'contributed'
  | 'currentYear'
  | 'other'
  | 'withdrawals'
  | 'ending';

const acct = (line: string, label: string) =>
  ({ line, label, kind: 'account' } as const);
const total = (line: string, label: string) =>
  ({ line, label, kind: 'total' } as const);
const listed = (line: string, label: string) =>
  ({ line, label, kind: 'listed' } as const);

const SEPARATE = `a partnership states it separately on Schedule K, not in ordinary business income (${I2025}, page 1: trade or business income and expenses only)`;
const NONDEDUCTIBLE = `not deductible: Schedule K line 18c, Nondeductible expenses (${I2025})`;
const TAX_EXEMPT = `tax-exempt interest: Schedule K line 18a, not in ordinary business income; Schedule M-1 line 6a`;

export const OUTSIDE_WHY_1065 = {
  federalIncomeTax:
    "federal income tax: a partnership pays none; its income is taxed to its partners. A tax booked here is a partner's own (a distribution to them) or the preparer's",
  assetDisposal:
    "the books' gain or loss on a business asset sold or disposed of: page 1 line 6 (or Schedule K line 10) takes Form 4797's figure, from the tax basis the preparer keeps, not this account's",
  officers:
    "a partnership has no officers' line: a partner's pay is a guaranteed payment (line 10, an account under Guaranteed Payments to Partners naming the partner); an employee's is wages (line 9)",
} as const;

export const FORM_1065_YEARS: readonly Form1065Year[] = [
  {
    year: 2025,
    form: F2025,
    instructions: I2025,
    k1Form: K1F2025,
    k1Instructions: K1I2025,
    checkedOn: '2026-12-11',
    page1: [
      acct('1a', 'Gross receipts or sales'),
      acct('1b', 'Returns and allowances'),
      total('1c', 'Balance. Subtract line 1b from line 1a'),
      acct('2', 'Cost of goods sold (attach Form 1125-A)'),
      total('3', 'Gross profit. Subtract line 2 from line 1c'),
      listed(
        '4',
        'Ordinary income (loss) from other partnerships, estates, and trusts (attach statement)'
      ),
      listed('5', 'Net farm profit (loss) (attach Schedule F (Form 1040))'),
      acct(
        '6',
        'Net gain (loss) from Form 4797, Part II, line 17 (attach Form 4797)'
      ),
      acct('7', 'Other income (loss) (attach statement)'),
      total('8', 'Total income (loss). Combine lines 3 through 7'),
      acct(
        '9',
        'Salaries and wages (other than to partners) (less employment credits)'
      ),
      {
        line: '10',
        label: 'Guaranteed payments to partners',
        kind: 'guaranteed',
      },
      acct('11', 'Repairs and maintenance'),
      acct('12', 'Bad debts'),
      acct('13', 'Rent'),
      acct('14', 'Taxes and licenses'),
      acct('15', 'Interest (see instructions)'),
      acct('16a', 'Depreciation (if required, attach Form 4562)'),
      listed(
        '16b',
        'Less depreciation reported on Form 1125-A and elsewhere on return'
      ),
      total('16c', 'Line 16a less line 16b'),
      acct('17', 'Depletion (Do not deduct oil and gas depletion.)'),
      acct('18', 'Retirement plans, etc.'),
      acct('19', 'Employee benefit programs'),
      acct(
        '20',
        'Energy efficient commercial buildings deduction (attach Form 7205)'
      ),
      acct('21', 'Other deductions (attach statement)'),
      total(
        '22',
        'Total deductions. Add the amounts shown in the far right column for lines 9 through 21'
      ),
      total(
        '23',
        'Ordinary business income (loss). Subtract line 22 from line 8'
      ),
      listed(
        '24',
        'Interest due under the look-back method—completed long-term contracts (attach Form 8697)'
      ),
      listed(
        '25',
        'Interest due under the look-back method—income forecast method (attach Form 8866)'
      ),
      listed('26', 'BBA AAR imputed underpayment (see instructions)'),
      listed('27', 'Other taxes (see instructions)'),
      listed('28', 'Total balance due. Add lines 24 through 27'),
      listed('29', 'Elective payment election amount from Form 3800'),
      listed('30', 'Payment (see instructions)'),
      listed('31', 'Amount owed'),
      listed('32', 'Overpayment'),
    ],
    places: {
      grossReceipts: { line: '1a' },
      returnsAllowances: { line: '1b' },
      costOfGoodsSold: { line: '2' },
      form4797: { line: '6' },
      otherIncome: { line: '7' },
      officers: { none: OUTSIDE_WHY_1065.officers },
      salaries: { line: '9' },
      repairs: { line: '11' },
      badDebts: { line: '12' },
      rents: { line: '13' },
      taxesLicenses: { line: '14' },
      interestExpense: { line: '15' },
      depreciation: { line: '16a' },
      depletion: { line: '17' },
      advertising: { line: '21' },
      pension: { line: '18' },
      benefits: { line: '19' },
      energyDeduction: { line: '20' },
      otherDeductions: { line: '21' },
      meals: { line: '21', percent: 50 },
      interestIncome: { schedule: 'K', line: '5', why: SEPARATE },
      dividendIncome: { schedule: 'K', line: '6a', why: SEPARATE },
      royaltyIncome: { schedule: 'K', line: '7', why: SEPARATE },
      rentIncome: {
        schedule: 'K',
        line: '3a',
        why: `${SEPARATE}; rental real estate goes through Form 8825 to line 2 instead: the preparer's`,
      },
      capitalGains: {
        schedule: 'K',
        line: '9a',
        why: `${SEPARATE}; the books don't hold the holding period: a short-term part goes on line 8, the preparer's`,
      },
      charity: { schedule: 'K', line: '13a', why: SEPARATE },
      taxExemptInterest: { schedule: 'K', line: '18a', why: TAX_EXEMPT },
      finesPenalties: { schedule: 'K', line: '18c', why: NONDEDUCTIBLE },
      entertainment: { schedule: 'K', line: '18c', why: NONDEDUCTIBLE },
      federalIncomeTax: { outside: OUTSIDE_WHY_1065.federalIncomeTax },
      assetDisposal: { outside: OUTSIDE_WHY_1065.assetDisposal },
    },
    scheduleK: [
      {
        line: '1',
        label: 'Ordinary business income (loss) (page 1, line 23)',
        kind: 'line1',
        inAnalysis: 1,
        k1: '1',
      },
      {
        line: '2',
        label: 'Net rental real estate income (loss) (attach Form 8825)',
        kind: 'listed',
        inAnalysis: 1,
        k1: '2',
      },
      { line: '3a', label: 'Other gross rental income (loss)', kind: 'keys' },
      {
        line: '3b',
        label: 'Expenses from other rental activities (attach statement)',
        kind: 'listed',
      },
      {
        line: '3c',
        label: 'Other net rental income (loss). Subtract line 3b from line 3a',
        kind: 'keys',
        inAnalysis: 1,
        k1: '3',
      },
      {
        line: '4a',
        label: 'Guaranteed payments: Services',
        kind: 'gpServices',
        k1: '4a',
      },
      {
        line: '4b',
        label: 'Guaranteed payments: Capital',
        kind: 'gpCapital',
        k1: '4b',
      },
      {
        line: '4c',
        label: 'Guaranteed payments: Total. Add lines 4a and 4b',
        kind: 'gpTotal',
        inAnalysis: 1,
        k1: '4c',
      },
      {
        line: '5',
        label: 'Interest income',
        kind: 'keys',
        inAnalysis: 1,
        k1: '5',
      },
      {
        line: '6a',
        label: 'Ordinary dividends',
        kind: 'keys',
        inAnalysis: 1,
        k1: '6a',
      },
      { line: '6b', label: 'Qualified dividends', kind: 'listed' },
      { line: '6c', label: 'Dividend equivalents', kind: 'listed' },
      { line: '7', label: 'Royalties', kind: 'keys', inAnalysis: 1, k1: '7' },
      {
        line: '8',
        label:
          'Net short-term capital gain (loss) (attach Schedule D (Form 1065))',
        kind: 'listed',
        inAnalysis: 1,
        k1: '8',
      },
      {
        line: '9a',
        label:
          'Net long-term capital gain (loss) (attach Schedule D (Form 1065))',
        kind: 'keys',
        inAnalysis: 1,
        k1: '9a',
      },
      { line: '9b', label: 'Collectibles (28%) gain (loss)', kind: 'listed' },
      {
        line: '9c',
        label: 'Unrecaptured section 1250 gain (attach statement)',
        kind: 'listed',
      },
      {
        line: '10',
        label: 'Net section 1231 gain (loss) (attach Form 4797)',
        kind: 'listed',
        inAnalysis: 1,
        k1: '10',
      },
      {
        line: '11',
        label: 'Other income (loss) (see instructions)',
        kind: 'listed',
        inAnalysis: 1,
        k1: '11',
      },
      {
        line: '12',
        label: 'Section 179 deduction (attach Form 4562)',
        kind: 'listed',
        inAnalysis: -1,
        k1: '12',
      },
      {
        line: '13a',
        label: 'Cash contributions',
        kind: 'keys',
        inAnalysis: -1,
        k1: '13',
      },
      {
        line: '13b',
        label: 'Noncash contributions',
        kind: 'listed',
        inAnalysis: -1,
      },
      {
        line: '13c',
        label: 'Investment interest expense',
        kind: 'listed',
        inAnalysis: -1,
      },
      {
        line: '13d',
        label: 'Section 59(e)(2) expenditures',
        kind: 'listed',
        inAnalysis: -1,
      },
      {
        line: '13e',
        label: 'Other deductions (see instructions)',
        kind: 'listed',
        inAnalysis: -1,
      },
      {
        line: '14a',
        label: 'Net earnings (loss) from self-employment',
        kind: 'selfEmployment',
        k1: '14 A',
      },
      { line: '14b', label: 'Gross farming or fishing income', kind: 'listed' },
      { line: '14c', label: 'Gross nonfarm income', kind: 'listed' },
      {
        line: '18a',
        label: 'Tax-exempt interest income',
        kind: 'keys',
        k1: '18 A',
      },
      { line: '18b', label: 'Other tax-exempt income', kind: 'listed' },
      {
        line: '18c',
        label: 'Nondeductible expenses',
        kind: 'nondeductible',
        k1: '18 C',
      },
      {
        line: '19a',
        label: 'Distributions of cash and marketable securities',
        kind: 'cash',
        k1: '19 A',
      },
      {
        line: '19b',
        label: 'Distributions of other property',
        kind: 'property',
        k1: '19 C',
      },
      { line: '20a', label: 'Investment income', kind: 'listed' },
      { line: '20b', label: 'Investment expenses', kind: 'listed' },
      {
        line: '21',
        label: 'Total foreign taxes paid or accrued',
        kind: 'listed',
        inAnalysis: -1,
      },
    ],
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
        label: 'U.S. Government obligations',
        keys: ['usGovernmentObligations'],
      },
      {
        line: '5',
        label: 'Tax-exempt securities',
        keys: ['taxExemptSecurities'],
      },
      {
        line: '6',
        label: 'Other current assets (attach statement)',
        keys: ['otherCurrentAssets'],
      },
      {
        line: '7a',
        label: 'Loans to partners (or persons related to partners)',
        keys: ['loansToShareholders'],
      },
      {
        line: '7b',
        label: 'Mortgage and real estate loans',
        keys: ['mortgageLoans'],
      },
      {
        line: '8',
        label: 'Other investments (attach statement)',
        keys: ['otherInvestments'],
      },
      {
        line: '9a',
        label: 'Buildings and other depreciable assets',
        keys: ['depreciableAssets'],
      },
      {
        line: '9b',
        label: 'Less accumulated depreciation',
        keys: ['accumulatedDepreciation'],
        less: true,
      },
      { line: '10a', label: 'Depletable assets', keys: ['depletableAssets'] },
      {
        line: '10b',
        label: 'Less accumulated depletion',
        keys: ['accumulatedDepletion'],
        less: true,
      },
      { line: '11', label: 'Land (net of any amortization)', keys: ['land'] },
      {
        line: '12a',
        label: 'Intangible assets (amortizable only)',
        keys: ['intangibles'],
      },
      {
        line: '12b',
        label: 'Less accumulated amortization',
        keys: ['accumulatedAmortization'],
        less: true,
      },
      {
        line: '13',
        label: 'Other assets (attach statement)',
        keys: ['otherAssets'],
      },
      { line: '14', label: 'Total assets', total: 'assets' },
      { line: '15', label: 'Accounts payable', keys: ['accountsPayable'] },
      {
        line: '16',
        label: 'Mortgages, notes, bonds payable in less than 1 year',
        keys: ['shortTermNotes'],
      },
      {
        line: '17',
        label: 'Other current liabilities (attach statement)',
        keys: ['otherCurrentLiabilities'],
      },
      { line: '18', label: 'All nonrecourse loans', listed: true },
      {
        line: '19a',
        label: 'Loans from partners (or persons related to partners)',
        keys: ['loansFromShareholders'],
      },
      {
        line: '19b',
        label: 'Mortgages, notes, bonds payable in 1 year or more',
        keys: ['longTermNotes'],
      },
      {
        line: '20',
        label: 'Other liabilities (attach statement)',
        keys: ['otherLiabilities'],
      },
      {
        line: '21',
        label: "Partners' capital accounts",
        keys: [
          'capitalStockPreferred',
          'capitalStockCommon',
          'paidInCapital',
          'retainedAppropriated',
          'retained',
          'equityAdjustments',
          'treasuryStock',
        ],
      },
      {
        line: '22',
        label: 'Total liabilities and capital',
        total: 'liabilitiesAndCapital',
      },
    ],
    m1: [
      { line: '1', label: 'Net income (loss) per books', kind: 'account' },
      {
        line: '2',
        label:
          'Income included on Schedule K, lines 1, 2, 3c, 5, 6a, 7, 8, 9a, 10, and 11, not recorded on books this year (itemize)',
        kind: 'listed',
      },
      {
        line: '3',
        label: 'Guaranteed payments (other than health insurance)',
        kind: 'account',
      },
      {
        line: '4',
        label:
          'Expenses recorded on books this year not included on Schedule K, lines 1 through 13e, and 21 (itemize)',
        kind: 'account',
      },
      { line: '4a', label: 'Depreciation', kind: 'listed' },
      { line: '4b', label: 'Travel and entertainment', kind: 'account' },
      { line: '5', label: 'Add lines 1 through 4', kind: 'total' },
      {
        line: '6',
        label:
          'Income recorded on books this year not included on Schedule K, lines 1 through 11 (itemize)',
        kind: 'account',
      },
      { line: '6a', label: 'Tax-exempt interest', kind: 'account' },
      {
        line: '7',
        label:
          'Deductions included on Schedule K, lines 1 through 13e, and 21, not charged against book income this year (itemize)',
        kind: 'listed',
      },
      { line: '7a', label: 'Depreciation', kind: 'listed' },
      { line: '8', label: 'Add lines 6 and 7', kind: 'total' },
      {
        line: '9',
        label:
          'Income (loss) (Analysis of Net Income (Loss) per Return, line 1). Subtract line 8 from line 5',
        kind: 'total',
      },
    ],
    m2: [
      { line: '1', label: 'Balance at beginning of year' },
      { line: '2a', label: 'Capital contributed: Cash' },
      { line: '2b', label: 'Capital contributed: Property' },
      { line: '3', label: 'Net income (loss) (see instructions)' },
      { line: '4', label: 'Other increases (itemize)' },
      { line: '5', label: 'Add lines 1 through 4' },
      { line: '6a', label: 'Distributions: Cash' },
      { line: '6b', label: 'Distributions: Property' },
      { line: '7', label: 'Other decreases (itemize)' },
      { line: '8', label: 'Add lines 6 and 7' },
      {
        line: '9',
        label: 'Balance at end of year. Subtract line 8 from line 5',
      },
    ],
    itemL: [
      { key: 'beginning', label: 'Beginning capital account' },
      { key: 'contributed', label: 'Capital contributed during the year' },
      { key: 'currentYear', label: 'Current year net income (loss)' },
      { key: 'other', label: 'Other increase (decrease) (attach explanation)' },
      { key: 'withdrawals', label: 'Withdrawals and distributions' },
      { key: 'ending', label: 'Ending capital account' },
    ],
    limits: [
      {
        id: 'receipts',
        when: "Schedule B question 4(a): the partnership's total receipts for the tax year were less than the amount",
        amount: '250000.00',
        effectiveFrom: '2025-01-01',
        source: `${F2025}, Schedule B, question 4a; ${I2025}, Question 4 ("total receipts" is page 1 line 1a plus lines 4 through 7, and more)`,
        checkedOn: '2026-12-11',
      },
      {
        id: 'assets',
        when: "Schedule B question 4(b): the partnership's total assets at the end of the tax year were less than the amount",
        amount: '1000000.00',
        effectiveFrom: '2025-01-01',
        source: `${F2025}, Schedule B, question 4b`,
        checkedOn: '2026-12-11',
      },
      {
        id: 'scheduleM3',
        when: 'Schedule M-3 (Form 1065) at total assets at the end of the tax year of the amount or more',
        amount: '10000000.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Schedule M-3`,
        checkedOn: '2026-12-11',
      },
      {
        id: 'meals',
        when: 'the deductible share of non-entertainment meals, in percent; the rest is a nondeductible expense (Schedule K line 18c)',
        amount: '50.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Line 21, Other Deductions`,
        checkedOn: '2026-12-11',
      },
    ],
    cites: {
      limitedSE: `${I2025}, Line 14a, Limited partners`,
      dueDate: `${I2025}, When To File`,
    },
  },
];

export function form1065Year(year: number): Form1065Year | undefined {
  return FORM_1065_YEARS.find((y) => y.year === year);
}

export function limitOf1065(
  y: Form1065Year,
  id: Form1065Limit['id']
): Form1065Limit {
  return y.limits.find((l) => l.id === id) as Form1065Limit;
}
