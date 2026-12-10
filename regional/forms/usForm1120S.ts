/**
 * Pacioli (#101 part 2, preview; tools r153, plan-101-scorp.md §4–§5, on
 * core-dev-2's shared engine, team/tools-dev/reply-102-split.md): Form
 * 1120-S, U.S. Income Tax Return for an S Corporation. The dated table of
 * the form's lines and its numbering of the shared meaning keys
 * (regional/forms/usCorpLines.ts): a page-1 line, a Schedule K line (an S
 * corporation states some items separately), or outside with a why; and
 * Schedule K, Schedule L's equity lines, Schedule M-2 and the K-1 boxes as
 * printed. The figures are agent-tools/tools/usForm1120S.ts's.
 *
 * Every line number and label here is read from the 2025 form itself (the
 * PDF below); the rules from the 2025 instructions, each named where used.
 * Only the years in FORM_1120S_YEARS are answered (2026 when the IRS posts
 * its final form). Pacioli files nothing.
 */
import type { CorpKey, LKey, SmallCorporationLimit } from './usCorpLines';

export { fromCents, toCents } from './us990';

export const FORM_1120S_PREVIEW_NOTE =
  'Preview: check with a US preparer. Not a filing.';

const F2025 = 'Form 1120-S (2025), https://www.irs.gov/pub/irs-pdf/f1120s.pdf';
const I2025 =
  'Instructions for Form 1120-S (2025), https://www.irs.gov/instructions/i1120s';
const K1I2025 =
  "Shareholder's Instructions for Schedule K-1 (Form 1120-S) (2025), https://www.irs.gov/instructions/i1120ssk";

export interface Form1120SLine {
  line: string;
  label: string;
  /** account: accounts go on it; total: worked out; listed: the preparer's. */
  kind: 'account' | 'total' | 'listed';
  keys?: readonly CorpKey[];
}

/**
 * Where a key goes on the 1120-S: a page-1 line, a Schedule K line (an
 * item stated separately, never in line 22), or outside with a why.
 */
export type Form1120SPlace =
  | { line: string; percent?: number }
  | { schedule: 'K'; line: string; why: string }
  | { outside: string };

export interface ScheduleKLine {
  line: string;
  label: string;
  /**
   * line1: page 1 line 22; keys: the accounts placed here; nondeductible:
   * 16c (keys placed there and the meals not deductible); distributions:
   * 16d; reconciliation: 18; listed: the preparer's.
   */
  kind:
    | 'line1'
    | 'keys'
    | 'nondeductible'
    | 'distributions'
    | 'reconciliation'
    | 'listed';
  /** Added (income) or taken away (deduction) in line 18. */
  in18?: 1 | -1;
  /** The K-1 box (and code) a shareholder's share of it goes in. */
  k1?: string;
}

export interface ScheduleLLine1120S {
  line: string;
  label: string;
  keys?: readonly LKey[];
  less?: true;
  total?: 'assets' | 'liabilitiesAndEquity';
}

export interface Form1120SLimit extends SmallCorporationLimit {
  id: 'smallCorporation' | 'scheduleM3' | 'form1125E' | 'meals' | 'proportion';
  when: string;
}

export interface Form1120SYear {
  year: number;
  form: string;
  instructions: string;
  k1Instructions: string;
  checkedOn: string;
  page1: readonly Form1120SLine[];
  places: Readonly<Record<CorpKey, Form1120SPlace>>;
  scheduleK: readonly ScheduleKLine[];
  scheduleL: readonly ScheduleLLine1120S[];
  m2: readonly { line: string; label: string }[];
  /**
   * Schedule M-1 as printed (tools r154, on core2's book-to-tax items):
   * "account" lines take the year's items, "listed" lines are the
   * preparer's (as Form 1120's M-1).
   */
  m1: readonly {
    line: string;
    label: string;
    kind: 'account' | 'total' | 'listed';
  }[];
  /** The Schedule K lines whose amounts total receipts adds (with 1a, 4, 5). */
  totalReceiptsK: readonly string[];
  limits: readonly Form1120SLimit[];
}

const acct = (line: string, label: string, ...keys: CorpKey[]) =>
  ({ line, label, kind: 'account', keys } as const);
const total = (line: string, label: string) =>
  ({ line, label, kind: 'total' } as const);
const listed = (line: string, label: string) =>
  ({ line, label, kind: 'listed' } as const);

const SEPARATE = `an S corporation states it separately on Schedule K, not in ordinary business income (${I2025}, page 1: "Include only trade or business income and expenses on lines 1a through 22")`;

export const OUTSIDE_WHY_1120S = {
  federalIncomeTax: `federal income tax: an S corporation's income is taxed to its shareholders; a tax the corporation itself owes (page 1, line 23) is the preparer's, never a deduction`,
  assetDisposal:
    "the books' gain or loss on a business asset sold or disposed of: page 1 line 4 (or Schedule K line 9) takes Form 4797's figure, from the tax basis the preparer keeps, not this account's",
  company:
    'set outside Form 1120-S for this company (set_account_form_1120s_line)',
} as const;

const TAX_EXEMPT = `tax-exempt interest: Schedule K line 16a, in neither line 18 nor the AAA; it goes to the other adjustments account, Schedule M-2 column (d) (${I2025}, Schedule M-2, Column (d)), and on Schedule M-1 line 5a`;

const NONDEDUCTIBLE = `not deductible: Schedule K line 16c, Nondeductible expenses (${I2025}), which also reduces the AAA (Schedule M-2 line 5)`;

export const FORM_1120S_YEARS: readonly Form1120SYear[] = [
  {
    year: 2025,
    form: F2025,
    instructions: I2025,
    k1Instructions: K1I2025,
    checkedOn: '2026-12-10',
    page1: [
      acct('1a', 'Gross receipts or sales', 'grossReceipts'),
      acct('1b', 'Less returns and allowances', 'returnsAllowances'),
      total('1c', 'Balance. Subtract line 1b from line 1a'),
      acct('2', 'Cost of goods sold (attach Form 1125-A)', 'costOfGoodsSold'),
      total('3', 'Gross profit. Subtract line 2 from line 1c'),
      acct(
        '4',
        'Net gain (loss) from Form 4797, Part II, line 17 (attach Form 4797)',
        'form4797'
      ),
      acct(
        '5',
        'Other income (loss) (see instructions—attach statement)',
        'otherIncome'
      ),
      total('6', 'Total income (loss). Add lines 3 through 5'),
      acct(
        '7',
        'Compensation of officers (see instructions—attach Form 1125-E)',
        'officers'
      ),
      acct('8', 'Salaries and wages (less employment credits)', 'salaries'),
      acct('9', 'Repairs and maintenance', 'repairs'),
      acct('10', 'Bad debts', 'badDebts'),
      acct('11', 'Rents', 'rents'),
      acct('12', 'Taxes and licenses', 'taxesLicenses'),
      acct('13', 'Interest (see instructions)', 'interestExpense'),
      acct(
        '14',
        'Depreciation from Form 4562 not claimed on Form 1125-A or elsewhere on return (attach Form 4562)',
        'depreciation'
      ),
      acct(
        '15',
        'Depletion (do not deduct oil and gas depletion)',
        'depletion'
      ),
      acct('16', 'Advertising', 'advertising'),
      acct('17', 'Pension, profit-sharing, etc., plans', 'pension'),
      acct('18', 'Employee benefit programs', 'benefits'),
      acct(
        '19',
        'Energy efficient commercial buildings deduction (attach Form 7205)',
        'energyDeduction'
      ),
      acct(
        '20',
        'Other deductions (attach statement)',
        'otherDeductions',
        'meals'
      ),
      total('21', 'Total deductions. Add lines 7 through 20'),
      total(
        '22',
        'Ordinary business income (loss). Subtract line 21 from line 6'
      ),
      listed(
        '23a',
        'Excess net passive income or LIFO recapture tax (see instructions)'
      ),
      listed('23b', 'Tax from Schedule D (Form 1120-S)'),
      listed(
        '23c',
        'Add lines 23a and 23b (see instructions for additional taxes)'
      ),
      listed(
        '24a',
        "Current year's estimated tax payments and preceding year's overpayment credited to the current year"
      ),
      listed('24b', 'Tax deposited with Form 7004'),
      listed('24c', 'Credit for federal tax paid on fuels (attach Form 4136)'),
      listed('24d', 'Elective payment election amount from Form 3800'),
      listed('24z', 'Add lines 24a through 24d'),
      listed('25', 'Estimated tax penalty (see instructions)'),
      listed('26', 'Amount owed'),
      listed('27', 'Overpayment'),
      listed(
        '28',
        'Enter amount from line 27: Credited to 2026 estimated tax, Refunded'
      ),
    ],
    places: {
      grossReceipts: { line: '1a' },
      returnsAllowances: { line: '1b' },
      costOfGoodsSold: { line: '2' },
      form4797: { line: '4' },
      otherIncome: { line: '5' },
      officers: { line: '7' },
      salaries: { line: '8' },
      repairs: { line: '9' },
      badDebts: { line: '10' },
      rents: { line: '11' },
      taxesLicenses: { line: '12' },
      interestExpense: { line: '13' },
      depreciation: { line: '14' },
      depletion: { line: '15' },
      advertising: { line: '16' },
      pension: { line: '17' },
      benefits: { line: '18' },
      energyDeduction: { line: '19' },
      otherDeductions: { line: '20' },
      meals: { line: '20', percent: 50 },
      // Stated separately (tools-dev ask 1 to core-dev-2's engine).
      interestIncome: { schedule: 'K', line: '4', why: SEPARATE },
      dividendIncome: { schedule: 'K', line: '5a', why: SEPARATE },
      royaltyIncome: { schedule: 'K', line: '6', why: SEPARATE },
      rentIncome: {
        schedule: 'K',
        line: '3a',
        why: `${SEPARATE}; rental real estate goes through Form 8825 to line 2 instead: the preparer's`,
      },
      capitalGains: {
        schedule: 'K',
        line: '8a',
        why: `${SEPARATE}; the books don't hold the holding period: a short-term part goes on line 7, the preparer's`,
      },
      charity: { schedule: 'K', line: '12a', why: SEPARATE },
      taxExemptInterest: { schedule: 'K', line: '16a', why: TAX_EXEMPT },
      finesPenalties: { schedule: 'K', line: '16c', why: NONDEDUCTIBLE },
      entertainment: { schedule: 'K', line: '16c', why: NONDEDUCTIBLE },
      federalIncomeTax: { outside: OUTSIDE_WHY_1120S.federalIncomeTax },
      assetDisposal: { outside: OUTSIDE_WHY_1120S.assetDisposal },
    },
    scheduleK: [
      {
        line: '1',
        label: 'Ordinary business income (loss) (page 1, line 22)',
        kind: 'line1',
        in18: 1,
        k1: '1',
      },
      {
        line: '2',
        label: 'Net rental real estate income (loss) (attach Form 8825)',
        kind: 'listed',
        in18: 1,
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
        in18: 1,
        k1: '3',
      },
      { line: '4', label: 'Interest income', kind: 'keys', in18: 1, k1: '4' },
      {
        line: '5a',
        label: 'Ordinary dividends',
        kind: 'keys',
        in18: 1,
        k1: '5a',
      },
      { line: '5b', label: 'Qualified dividends', kind: 'listed' },
      { line: '6', label: 'Royalties', kind: 'keys', in18: 1, k1: '6' },
      {
        line: '7',
        label:
          'Net short-term capital gain (loss) (attach Schedule D (Form 1120-S))',
        kind: 'listed',
        in18: 1,
        k1: '7',
      },
      {
        line: '8a',
        label:
          'Net long-term capital gain (loss) (attach Schedule D (Form 1120-S))',
        kind: 'keys',
        in18: 1,
        k1: '8a',
      },
      {
        line: '9',
        label: 'Net section 1231 gain (loss) (attach Form 4797)',
        kind: 'listed',
        in18: 1,
        k1: '9',
      },
      {
        line: '10',
        label: 'Other income (loss) (see instructions)',
        kind: 'listed',
        in18: 1,
        k1: '10',
      },
      {
        line: '11',
        label: 'Section 179 deduction (attach Form 4562)',
        kind: 'listed',
        in18: -1,
        k1: '11',
      },
      {
        line: '12a',
        label: 'Cash charitable contributions',
        kind: 'keys',
        in18: -1,
        k1: '12',
      },
      {
        line: '12b',
        label: 'Noncash charitable contributions',
        kind: 'listed',
        in18: -1,
      },
      {
        line: '12c',
        label: 'Investment interest expense',
        kind: 'listed',
        in18: -1,
      },
      {
        line: '12d',
        label: 'Section 59(e)(2) expenditures',
        kind: 'listed',
        in18: -1,
      },
      {
        line: '12e',
        label: 'Other deductions (see instructions)',
        kind: 'listed',
        in18: -1,
      },
      {
        line: '16a',
        label: 'Tax-exempt interest income',
        kind: 'keys',
        k1: '16 A',
      },
      {
        line: '16b',
        label: 'Other tax-exempt income',
        kind: 'listed',
        k1: '16 B',
      },
      {
        line: '16c',
        label: 'Nondeductible expenses',
        kind: 'nondeductible',
        k1: '16 C',
      },
      {
        line: '16d',
        label:
          'Distributions (attach statement if required) (see instructions)',
        kind: 'distributions',
        k1: '16 D',
      },
      {
        line: '16e',
        label: 'Repayment of loans from shareholders',
        kind: 'listed',
      },
      {
        line: '16f',
        label: 'Foreign taxes paid or accrued',
        kind: 'listed',
        in18: -1,
      },
      {
        line: '18',
        label:
          'Income (loss) reconciliation. Combine the total amounts on lines 1 through 10. From the result, subtract the sum of the amounts on lines 11 through 12e and 16f',
        kind: 'reconciliation',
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
      // Equity: the 1120-S's own numbering (core-dev-2's keys).
      {
        line: '22',
        label: 'Capital stock',
        keys: ['capitalStockPreferred', 'capitalStockCommon'],
      },
      {
        line: '23',
        label: 'Additional paid-in capital',
        keys: ['paidInCapital'],
      },
      {
        line: '24',
        label: 'Retained earnings',
        keys: ['retainedAppropriated', 'retained'],
      },
      {
        line: '25',
        label: 'Adjustments to shareholders’ equity (attach statement)',
        keys: ['equityAdjustments'],
      },
      {
        line: '26',
        label: 'Less cost of treasury stock',
        keys: ['treasuryStock'],
        less: true,
      },
      {
        line: '27',
        label: 'Total liabilities and shareholders’ equity',
        total: 'liabilitiesAndEquity',
      },
    ],
    m2: [
      { line: '1', label: 'Balance at beginning of tax year' },
      { line: '2', label: 'Ordinary income from page 1, line 22' },
      { line: '3', label: 'Other additions' },
      { line: '4', label: 'Loss from page 1, line 22' },
      { line: '5', label: 'Other reductions' },
      { line: '6', label: 'Combine lines 1 through 5' },
      { line: '7', label: 'Distributions' },
      {
        line: '8',
        label: 'Balance at end of tax year. Subtract line 7 from line 6',
      },
    ],
    totalReceiptsK: ['3a', '4', '5a', '6', '7', '8a', '9', '10'],
    m1: [
      { line: '1', label: 'Net income (loss) per books', kind: 'account' },
      {
        line: '2',
        label:
          'Income included on Schedule K, lines 1, 2, 3c, 4, 5a, 6, 7, 8a, 9, and 10, not recorded on books this year (itemize)',
        kind: 'listed',
      },
      {
        line: '3',
        label:
          'Expenses recorded on books this year not included on Schedule K, lines 1 through 12e, and 16f (itemize)',
        kind: 'account',
      },
      { line: '3a', label: 'Depreciation', kind: 'listed' },
      { line: '3b', label: 'Travel and entertainment', kind: 'account' },
      { line: '4', label: 'Add lines 1 through 3', kind: 'total' },
      {
        line: '5',
        label:
          'Income recorded on books this year not included on Schedule K, lines 1 through 10 (itemize)',
        kind: 'account',
      },
      { line: '5a', label: 'Tax-exempt interest', kind: 'account' },
      {
        line: '6',
        label:
          'Deductions included on Schedule K, lines 1 through 12e, and 16f, not charged against book income this year (itemize)',
        kind: 'listed',
      },
      { line: '6a', label: 'Depreciation', kind: 'listed' },
      { line: '7', label: 'Add lines 5 and 6', kind: 'total' },
      {
        line: '8',
        label:
          'Income (loss) (Schedule K, line 18). Subtract line 7 from line 4',
        kind: 'total',
      },
    ],
    limits: [
      {
        id: 'smallCorporation',
        when: 'Schedules L and M-1 are not required when total receipts for the tax year and total assets at its end are both less than the amount (Schedule B, question 11 answered Yes)',
        amount: '250000.00',
        effectiveFrom: '2025-01-01',
        source: `${F2025}, Schedule B, question 11; ${I2025}, Schedule B, Question 11`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'scheduleM3',
        when: 'Schedule M-3 (Form 1120-S) instead of Schedule M-1 at total assets on the last day of the tax year of the amount or more',
        amount: '10000000.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Schedule M-1 ("Corporations with total assets of $10 million or more on the last day of the tax year must file Schedule M-3 (Form 1120-S) instead of Schedule M-1")`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'form1125E',
        when: 'Form 1125-E (Compensation of Officers) at total receipts of the amount or more',
        amount: '500000.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Line 7`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'meals',
        when: 'the deductible share of non-entertainment meals, in percent; the rest is a nondeductible expense (Schedule K line 16c)',
        amount: '50.00',
        effectiveFrom: '2025-01-01',
        source: `${I2025}, Line 20, Other Deductions`,
        checkedOn: '2026-12-10',
      },
      {
        id: 'proportion',
        when: "a shareholder's share of the year's distributions differs from their share of the year's share-days by more than this many percentage points: listed (an S corporation has one class of stock, so distributions follow shares)",
        amount: '1.00',
        effectiveFrom: '2025-01-01',
        source:
          "IRC §1361(b)(1)(D) (one class of stock); plan-101-scorp.md §3, a check of Pacioli's, never a rule of the form",
        checkedOn: '2026-12-10',
      },
    ],
  },
];

export function form1120SYear(year: number): Form1120SYear | undefined {
  return FORM_1120S_YEARS.find((y) => y.year === year);
}

export function limitOf1120S(
  y: Form1120SYear,
  id: Form1120SLimit['id']
): Form1120SLimit {
  return y.limits.find((l) => l.id === id) as Form1120SLimit;
}

/** `Account.form1120sLine`'s value that keeps an account off the return. */
export const OUTSIDE = 'outside';
/** The value that puts an account on line 20 as meals, at the year's share. */
export const MEALS = 'meals';
/** The prefix of a Schedule K value: "K4", "K12a", "K16c". */
export const K_PREFIX = 'K';

/**
 * The values `Account.form1120sLine` takes: every page-1 account line of
 * any year, the Schedule K lines a key can be placed on (as "K4"), "meals"
 * and "outside". Kept in step with schemas/regional/us/Account.json
 * (pinned).
 */
export const FORM_1120S_LINE_VALUES: readonly string[] = [
  ...new Set([
    ...FORM_1120S_YEARS.flatMap((y) =>
      y.page1.filter((l) => l.kind === 'account').map((l) => l.line)
    ),
    ...FORM_1120S_YEARS.flatMap((y) =>
      Object.values(y.places)
        .filter(
          (p): p is { schedule: 'K'; line: string; why: string } =>
            'schedule' in p
        )
        .map((p) => `${K_PREFIX}${p.line}`)
    ),
  ]),
  MEALS,
  OUTSIDE,
];

/** The key a company's 1120-S value stands for in a year. */
export function keyOf1120SLine(
  y: Form1120SYear,
  value: string
): CorpKey | undefined {
  if (value === MEALS) return 'meals';
  if (value.startsWith(K_PREFIX)) {
    const line = value.slice(K_PREFIX.length);
    const hit = (Object.entries(y.places) as [CorpKey, Form1120SPlace][]).find(
      ([, p]) => 'schedule' in p && p.line === line
    );
    return hit?.[0];
  }
  return y.page1.find((l) => l.line === value && l.kind === 'account')
    ?.keys?.[0];
}
