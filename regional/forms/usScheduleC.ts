/**
 * Pacioli (#99, preview): Schedule C (Form 1040), Profit or Loss From
 * Business, for a US sole proprietor or single-member LLC: the dated table
 * of the form's lines and rules by tax year, and the default line of an
 * account. The figures are agent-tools/tools/usScheduleC.ts's.
 *
 * Only the years in SCHEDULE_C_YEARS are answered; any other is refused.
 * Each year's lines are as printed on that year's form (2026 added line
 * 16b, vehicle loan interest), and its rules cite the IRS page they come
 * from. Pacioli files nothing.
 */

import {
  FEDERAL_INCOME_TAX_WORDS,
  FEDERAL_TAX_UNSAID_WORDS,
} from './usCorpLines';
export { fromCents, toCents } from './us990';

export const SCHEDULE_C_PREVIEW_NOTE =
  'Preview: review with a US preparer. Not a filing.';

export type ScheduleCPart = 'I' | 'II' | 'III';

export interface ScheduleCLine {
  line: string;
  part: ScheduleCPart;
  label: string;
  /**
   * account: accounts go on it (the mapping); total: worked out from other
   * lines; listed: never computed, the preparer's (line 30).
   */
  kind: 'account' | 'total' | 'listed';
  /** For an account line: income or expense accounts. */
  root?: 'Income' | 'Expense';
}

export interface ScheduleCYear {
  year: number;
  form: string;
  instructions: string;
  checkedOn: string;
  lines: readonly ScheduleCLine[];
  meals: {
    line: '24b';
    /** The deductible share, in percent. */
    percent: number;
    rule: string;
    source: string;
    /** Listed for the preparer, never applied. */
    exception: string;
  };
  /** The business standard mileage rates, shown in the vehicle item only. */
  mileage: { from: string; to: string; centsPerMile: string }[];
  mileageSource: string;
  /**
   * #172 (task us2): the header's lines F, I and J as printed on the
   * year's form, and where the 471(c) inventory treatment is described.
   * The answers are the owner's (agent-tools/scheduleCChoices.ts) or, for
   * line I, the 1099 totals'.
   */
  header: {
    F: string;
    I: string;
    J: string;
    inventory471c: string;
    source: string;
    checkedOn: string;
  };
  /**
   * #174 (task us6): what the year's instructions say about the Forms 1099
   * received, verbatim. Line 1 asks for a statement when the 1099-NEC
   * total is above line 1; for 1099-K, Part I only points to the form's
   * Instructions for Payee and IRS.gov/Gig (no statement is asked).
   */
  received1099: {
    /** Line 1's sentence, as printed (it says "box 1a of Forms 1099-NEC"). */
    statement: string;
    statementSource: string;
    /** Part I's 1099-K pointer, as printed. */
    k: string;
    kSource: string;
    checkedOn: string;
  };
}

const I2026 = 'https://www.irs.gov/instructions/i1040sc';

/** The tax years Pacioli has the form for, each from the IRS's own pages. */
export const SCHEDULE_C_YEARS: readonly ScheduleCYear[] = [
  {
    year: 2026,
    form: 'Schedule C (Form 1040) 2026, https://www.irs.gov/pub/irs-pdf/f1040sc.pdf (created 5/15/26)',
    instructions: `Instructions for Schedule C (Form 1040) (2026), ${I2026}`,
    checkedOn: '2026-12-09',
    lines: [
      {
        line: '1',
        part: 'I',
        label: 'Gross receipts or sales',
        kind: 'account',
        root: 'Income',
      },
      {
        line: '2',
        part: 'I',
        label: 'Returns and allowances',
        kind: 'account',
        root: 'Income',
      },
      {
        line: '3',
        part: 'I',
        label: 'Subtract line 2 from line 1',
        kind: 'total',
      },
      {
        line: '4',
        part: 'I',
        label: 'Cost of goods sold (from line 42)',
        kind: 'account',
        root: 'Expense',
      },
      { line: '5', part: 'I', label: 'Gross profit', kind: 'total' },
      {
        line: '6',
        part: 'I',
        label: 'Other income',
        kind: 'account',
        root: 'Income',
      },
      { line: '7', part: 'I', label: 'Gross income', kind: 'total' },
      {
        line: '8',
        part: 'II',
        label: 'Advertising',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '9',
        part: 'II',
        label: 'Car and truck expenses',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '10',
        part: 'II',
        label: 'Commissions and fees',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '11',
        part: 'II',
        label: 'Contract labor',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '12',
        part: 'II',
        label: 'Depletion',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '13',
        part: 'II',
        label: 'Depreciation and section 179 expense deduction',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '14',
        part: 'II',
        label: 'Employee benefit programs (other than on line 19)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '15',
        part: 'II',
        label: 'Insurance (other than health)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '16a',
        part: 'II',
        label: 'Interest: mortgage (paid to banks, etc.)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '16b',
        part: 'II',
        label: 'Interest: vehicle loan',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '16c',
        part: 'II',
        label: 'Interest: other',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '17',
        part: 'II',
        label: 'Legal and professional services',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '18',
        part: 'II',
        label: 'Office expense',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '19',
        part: 'II',
        label: 'Pension and profit-sharing plans',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '20a',
        part: 'II',
        label: 'Rent or lease: vehicles, machinery, and equipment',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '20b',
        part: 'II',
        label: 'Rent or lease: other business property',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '21',
        part: 'II',
        label: 'Repairs and maintenance',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '22',
        part: 'II',
        label: 'Supplies (not included in Part III)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '23',
        part: 'II',
        label: 'Taxes and licenses',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '24a',
        part: 'II',
        label: 'Travel',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '24b',
        part: 'II',
        label: 'Deductible meals',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '25',
        part: 'II',
        label: 'Utilities',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '26',
        part: 'II',
        label: 'Wages (less employment credits)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '27a',
        part: 'II',
        label: 'Energy efficient commercial buildings deduction (Form 7205)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '27b',
        part: 'II',
        label: 'Other expenses (from line 48)',
        kind: 'account',
        root: 'Expense',
      },
      {
        line: '28',
        part: 'II',
        label: 'Total expenses before expenses for business use of home',
        kind: 'total',
      },
      {
        line: '29',
        part: 'II',
        label: 'Tentative profit or (loss)',
        kind: 'total',
      },
      {
        line: '30',
        part: 'II',
        label: 'Expenses for business use of your home',
        kind: 'listed',
      },
      { line: '31', part: 'II', label: 'Net profit or (loss)', kind: 'total' },
      {
        line: '35',
        part: 'III',
        label: 'Inventory at beginning of year',
        kind: 'total',
      },
      {
        line: '36-39',
        part: 'III',
        label:
          'Purchases, labor, materials and other costs (lines 36 to 39, together)',
        kind: 'total',
      },
      {
        line: '40',
        part: 'III',
        label: 'Add lines 35 through 39',
        kind: 'total',
      },
      {
        line: '41',
        part: 'III',
        label: 'Inventory at end of year',
        kind: 'total',
      },
      { line: '42', part: 'III', label: 'Cost of goods sold', kind: 'total' },
    ],
    meals: {
      line: '24b',
      percent: 50,
      rule: '“In most cases, you can deduct only 50% of your business meal expenses, including meals incurred while away from home on business.” Entertainment is never on lines 24a or 24b.',
      source: `${I2026}, Line 24b, Amount of Deduction`,
      exception:
        'Meals during or incident to a period of duty subject to the Department of Transportation’s hours-of-service limits are 80% deductible; meals included in wages, or sold to customers, are fully deductible (Line 24b, “Exception to the 50% limit for meals”). Pacioli applies 50% to every account on line 24b.',
    },
    mileage: [
      { from: '2026-01-01', to: '2026-06-30', centsPerMile: '72.5' },
      { from: '2026-07-01', to: '2026-12-31', centsPerMile: '76' },
    ],
    mileageSource: `${I2026}, Line 9, Standard mileage rate`,
    header: {
      F: 'Accounting method: (1) Cash (2) Accrual (3) Other (specify)',
      I: 'Did you make any payments in 2026 that would require you to file Form(s) 1099? See instructions',
      J: 'If “Yes,” did you or will you file required Form(s) 1099?',
      inventory471c:
        'Exception for small business taxpayers: keep an inventory; or keep none and treat inventory as nonincidental material or supplies, or conform to the financial accounting treatment of inventories',
      source: `Schedule C (Form 1040) 2026, https://www.irs.gov/pub/irs-pdf/f1040sc.pdf, lines F, I and J; ${I2026}, Line F, Line I, and Part III, Exception for small business taxpayers`,
      checkedOn: '2026-12-15',
    },
    // Instructions for Schedule C (Form 1040) (2026), Part I. Income and
    // Line 1, https://www.irs.gov/instructions/i1040sc ("Page Last Reviewed
    // or Updated: 03-Dec-2026"), read 2026-12-15.
    received1099: {
      statement:
        'If the total amounts that were reported in box 1a of Forms 1099-NEC are more than the total you are reporting on line 1, attach a statement explaining the difference.',
      statementSource: `Instructions for Schedule C (Form 1040) (2026), Line 1, ${I2026}`,
      k: '1099-K. For more information about what is reported on Form 1099-K, see the Instructions for Payee included on that form and go to IRS.gov/Gig.',
      kSource: `Instructions for Schedule C (Form 1040) (2026), Part I. Income, ${I2026}`,
      checkedOn: '2026-12-15',
    },
  },
];

export function scheduleCYear(year: number): ScheduleCYear | undefined {
  return SCHEDULE_C_YEARS.find((y) => y.year === year);
}

/** The value of an account that never goes on Schedule C. */
export const OUTSIDE = 'outside';

/**
 * The values `Account.scheduleCLine` takes: every account line of any year
 * in the table, and `outside`. Kept in step with
 * schemas/regional/us/Account.json (pinned).
 */
export const SCHEDULE_C_LINE_VALUES: readonly string[] = [
  ...new Set(
    SCHEDULE_C_YEARS.flatMap((y) =>
      y.lines.filter((l) => l.kind === 'account').map((l) => l.line)
    )
  ),
  OUTSIDE,
];

/** The root an account line takes (undefined: not an account line). */
export function rootOfLine(line: string): 'Income' | 'Expense' | undefined {
  for (const y of SCHEDULE_C_YEARS) {
    const l = y.lines.find((x) => x.line === line && x.kind === 'account');
    if (l) return l.root;
  }
  return undefined;
}

export interface DefaultLine {
  line: string;
  by: 'type' | 'standard' | 'name';
  /** Why, for an account outside Schedule C. */
  why?: string;
}

const ENTERTAINMENT =
  'entertainment: not deductible, never on lines 24a or 24b (Instructions for Schedule C (2026), Line 24b)';
/**
 * core2 r138c (the lead): federal income tax is the owner's, never a
 * Schedule C deduction (Instructions for Schedule C (2026), Line 23: "Do not
 * deduct the following. Federal income taxes, including your
 * self-employment tax.").
 */
const FEDERAL_INCOME_TAX =
  'federal income tax, the self-employment tax included: not deductible on Schedule C (Instructions for Schedule C (2026), Line 23, "Do not deduct the following")';
// The federal words are shared with the Form 1120 (usCorpLines): income
// tax only (core2 r138e; Line 23 deducts "Federal highway use tax." and
// "Federal unemployment tax paid."), and a federal tax name that says
// neither income nor a deductible kind is left unmapped (core2 r139).
/**
 * core2 r138d (Product/UX r138c S3): the owner's self-employment tax is
 * never a Schedule C deduction (Line 23: "Federal income taxes, including
 * your self-employment tax"); half of it is deducted on Schedule 1.
 */
const SELF_EMPLOYMENT_TAX =
  'self-employment tax: not deductible on Schedule C (Instructions for Schedule C (2026), Line 23, "Do not deduct the following. Federal income taxes, including your self-employment tax"); one-half is deducted on Schedule 1 (Form 1040), line 15';
const SELF_EMPLOYMENT_TAX_WORDS = /self.?employment tax|\bSE tax\b/i;
/**
 * core2 r138d (the lead's question): a state or local tax on net income is
 * the owner's, on Schedule A if itemized; only a state tax on gross income
 * directly attributable to the business is a Schedule C deduction (Pub.
 * 334 (2025), Taxes, "Income taxes"). So a name with "gross" stays on 23.
 */
const STATE_INCOME_TAX =
  'state or local income tax: not a Schedule C deduction; Schedule A (Form 1040) if the owner itemizes (Pub. 334 (2025), Taxes, "Income taxes"). A state tax on gross income directly attributable to the business is deductible on line 23';
const STATE_INCOME_TAX_WORDS =
  /^(?!.*\b(gross|federal)\b).*\b(state|local|city|municipal)\b.*\bincome tax/i;
const OWNER_HEALTH =
  'the owner’s own health insurance: Schedule 1 (Form 1040), line 17, not Schedule C (Instructions for Schedule C (2026), Line 14)';

/** By the account's type (the core's accountType). */
const BY_TYPE: Record<string, string> = {
  'Cost of Goods Sold': '4',
  'Stock Adjustment': '4',
  'Expenses Included In Valuation': '4',
  Depreciation: '13',
  'Round Off': '27b',
};

/** The Standard chart's income and expense accounts, by exact name. */
const STANDARD: Record<string, string> = {
  Sales: '1',
  Service: '1',
  'Administrative Expenses': '27b',
  'Commission on Sales': '10',
  'Entertainment Expenses': OUTSIDE,
  'Freight and Forwarding Charges': '27b',
  'Legal Expenses': '17',
  'Marketing Expenses': '8',
  'Miscellaneous Expenses': '27b',
  'Office Maintenance Expenses': '21',
  'Office Rent': '20b',
  'Postal Expenses': '18',
  'Print and Stationery': '18',
  Salary: '26',
  'Sales Expenses': '27b',
  'Telephone Expenses': '25',
  'Travel Expenses': '24a',
  'Utility Expenses': '25',
  'Write Off': '27b',
  'Exchange Gain/Loss': '27b',
  // v2 (verifier note 2): the Standard chart's last three.
  Discounts: '2',
  'Cash Over/Short': '27b',
  'Gain/Loss on Asset Disposal': OUTSIDE,
};

/** A company's own accounts, by words in the name, in this order. */
/** A name rule's line: leave the account unmapped (listed), stop. */
const UNMAPPED = 'unmapped';

/**
 * core2 r139c (Product/UX r139 S3): why an account is on no line, for
 * people (no tool name); a federal tax that doesn't say which gets the
 * choice. A federal fuel tax is part of the fuel's cost (Pub. 334 (2025),
 * Taxes, "Fuel taxes"): line 9 with the fuel.
 */
export const UNMAPPED_WHY = 'on no line yet: choose its Schedule C line';
export const FEDERAL_TAX_UNSAID_WHY =
  'a federal tax that doesn’t say which: federal income tax isn’t deductible on Schedule C (outside), while a deductible federal tax (excise, highway use, FUTA) goes on line 23, and a federal fuel tax with the fuel (line 9). Choose which this account is.';

/** The why for an account on no line. */
export const unmappedWhy = (name: string, rootType: string) =>
  rootType === 'Expense' && FEDERAL_TAX_UNSAID_WORDS.test(name)
    ? FEDERAL_TAX_UNSAID_WHY
    : UNMAPPED_WHY;

const BY_NAME: readonly [RegExp, string, 'Income' | 'Expense'][] = [
  [/\b(return|allowance)/i, '2', 'Income'],
  [/\b(interest|dividend|other income|gain|refund|credit)/i, '6', 'Income'],
  [/\b(sales|service|fee|revenue|consult|commission|income)/i, '1', 'Income'],
  // The employer's payroll taxes are line 23, never 26 (Instructions for
  // Schedule C, Line 23: "Social security and Medicare taxes paid to match
  // required withholding from your employees' wages", "Federal
  // unemployment tax paid", state unemployment fund contributions "if they
  // are considered taxes under state law"). Product/UX r138 S3-1.
  [
    /payroll tax|employer\b.*\b(tax|fica|social security|medicare)|\b(fica|futa|suta|sui)\b|unemployment (tax|insurance)|social security tax|medicare tax/i,
    '23',
    'Expense',
  ],
  [
    /\b(owner|proprietor|self).*(health|medical)|(health|medical).*\b(owner|proprietor|self)/i,
    OUTSIDE,
    'Expense',
  ],
  // After the payroll-tax rule ("Federal Unemployment Tax" is line 23).
  [SELF_EMPLOYMENT_TAX_WORDS, OUTSIDE, 'Expense'],
  // Before the federal words ("State Income Tax Expense" is state).
  [STATE_INCOME_TAX_WORDS, OUTSIDE, 'Expense'],
  [FEDERAL_INCOME_TAX_WORDS, OUTSIDE, 'Expense'],
  [FEDERAL_TAX_UNSAID_WORDS, UNMAPPED, 'Expense'],
  [/entertain/i, OUTSIDE, 'Expense'],
  [/\bmeal/i, '24b', 'Expense'],
  [/advertis|marketing|promotion/i, '8', 'Expense'],
  [/(vehicle|car|auto|truck)\s+loan/i, '16b', 'Expense'],
  [/mortgage/i, '16a', 'Expense'],
  [/interest/i, '16c', 'Expense'],
  [
    /(equipment|machinery|machine|vehicle|car|truck)\s+(rent|lease|hire)|(rent|lease)\w*\s+(of\s+)?(equipment|machinery|vehicle)/i,
    '20a',
    'Expense',
  ],
  [/\b(rent|lease)/i, '20b', 'Expense'],
  [/repair|maintenance/i, '21', 'Expense'],
  [/\bcar\b|truck|vehicle|mileage|fuel|gasoline|parking|toll/i, '9', 'Expense'],
  [/commission/i, '10', 'Expense'],
  [/contract\s*labou?r|contractor|freelanc/i, '11', 'Expense'],
  [/depletion/i, '12', 'Expense'],
  [/depreciation|amortization|amortisation/i, '13', 'Expense'],
  [/pension|401\s*\(?k|retirement|profit.?sharing|sep.?ira/i, '19', 'Expense'],
  [/employee benefit|health plan|benefits/i, '14', 'Expense'],
  [/insurance/i, '15', 'Expense'],
  [
    /legal|attorney|lawyer|accounting|bookkeeping|professional|audit/i,
    '17',
    'Expense',
  ],
  [/suppl(y|ies)/i, '22', 'Expense'],
  [
    /software|subscription|office|postage|postal|stationery|printing/i,
    '18',
    'Expense',
  ],
  [/\btax|licen[cs]e|permit/i, '23', 'Expense'],
  [/travel|airfare|flight|hotel|lodging/i, '24a', 'Expense'],
  [/utilit|telephone|phone|internet|electric/i, '25', 'Expense'],
  [/salar|wage|payroll/i, '26', 'Expense'],
  [
    /bank (fee|charge)|merchant fee|bad debt|write.?off|freight|shipping|dues|training|education/i,
    '27b',
    'Expense',
  ],
];

/** v2: a business asset's sale or disposal is reported on Form 4797. */
const ASSET_DISPOSAL =
  'the sale or disposal of a business asset: Form 4797 (Sales of Business Property), not Schedule C';

const whyOutside = (line: string, name: string) =>
  line !== OUTSIDE
    ? undefined
    : /entertain/i.test(name)
    ? ENTERTAINMENT
    : /asset disposal/i.test(name)
    ? ASSET_DISPOSAL
    : SELF_EMPLOYMENT_TAX_WORDS.test(name)
    ? SELF_EMPLOYMENT_TAX
    : STATE_INCOME_TAX_WORDS.test(name)
    ? STATE_INCOME_TAX
    : FEDERAL_INCOME_TAX_WORDS.test(name)
    ? FEDERAL_INCOME_TAX
    : OWNER_HEALTH;

/**
 * An account's default line when the company set none: by its type, else
 * the Standard chart's own name, else words in its name; undefined when
 * nothing says (the account is listed as unmapped, never guessed further).
 */
export function defaultScheduleCLine(account: {
  name: string;
  rootType: string;
  accountType?: string | null;
}): DefaultLine | undefined {
  const { name, rootType } = account;
  if (rootType !== 'Income' && rootType !== 'Expense') return undefined;
  const byType = account.accountType ? BY_TYPE[account.accountType] : undefined;
  if (byType && rootOfLine(byType) === rootType)
    return { line: byType, by: 'type' };
  const std = STANDARD[name];
  if (
    std &&
    (std === OUTSIDE ? rootType === 'Expense' : rootOfLine(std) === rootType)
  )
    return {
      line: std,
      by: 'standard',
      ...(std === OUTSIDE ? { why: whyOutside(std, name) } : {}),
    };
  for (const [re, line, root] of BY_NAME) {
    if (root !== rootType || !re.test(name)) continue;
    if (line === UNMAPPED) return undefined;
    return {
      line,
      by: 'name',
      ...(line === OUTSIDE ? { why: whyOutside(line, name) } : {}),
    };
  }
  return undefined;
}

/** Why an account set `outside` by the company is: the company's word. */
export const OUTSIDE_BY_COMPANY =
  'set outside Schedule C for this company (set_account_schedule_c_line)';

/** The deductible share of a meals figure, to the cent, half up. */
export function deductibleMeals(cents: bigint, percent: number): bigint {
  const p = BigInt(percent);
  const neg = cents < 0n;
  const a = neg ? -cents : cents;
  const d = (a * p + 50n) / 100n;
  return neg ? -d : d;
}
