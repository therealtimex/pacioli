/**
 * Pacioli (#102 Form 1120, shared with #101 Form 1120-S; core2 r138, plan
 * team/core-dev-2/plan-102-form1120.md §7, agreed with tools-dev): what an
 * account *means* on a US corporation's return, independent of any form's
 * line numbers. Each form numbers these keys in its own dated table
 * (regional/forms/usForm1120.ts; the 1120-S's in #101): a page-1 line, a
 * named schedule line (the 1120-S's Schedule K), or outside the return with
 * a why. So the Standard chart's defaults are written once.
 *
 * Pure: no database. The engine that reads the chart and the company's own
 * settings is agent-tools/forms/usLines.ts.
 */
import { fromCents, toCents } from './us990';

/** Income and expense: what an account is on page 1 of a corporate return. */
export const CORP_INCOME_KEYS = [
  'grossReceipts',
  'returnsAllowances',
  'dividendIncome',
  'interestIncome',
  // core2 r139 (tools-dev's ask c): interest the books name tax-exempt is
  // not page-1 income on either form (1120: Schedule K item 9 and M-1
  // line 7; 1120-S: K 16a and M-1 5a).
  'taxExemptInterest',
  'rentIncome',
  'royaltyIncome',
  'capitalGains',
  'form4797',
  'otherIncome',
] as const;

export const CORP_EXPENSE_KEYS = [
  'costOfGoodsSold',
  'officers',
  'salaries',
  'repairs',
  'badDebts',
  'rents',
  'taxesLicenses',
  'interestExpense',
  'charity',
  'depreciation',
  'depletion',
  'advertising',
  'pension',
  'benefits',
  'energyDeduction',
  'otherDeductions',
  'meals',
  // Never deductible as booked: each form says where, usually outside.
  'federalIncomeTax',
  'finesPenalties',
  'entertainment',
  'assetDisposal',
] as const;

export type CorpIncomeKey = typeof CORP_INCOME_KEYS[number];
export type CorpExpenseKey = typeof CORP_EXPENSE_KEYS[number];
export type CorpKey = CorpIncomeKey | CorpExpenseKey;

export const rootOfCorpKey = (k: string): 'Income' | 'Expense' | undefined =>
  (CORP_INCOME_KEYS as readonly string[]).includes(k)
    ? 'Income'
    : (CORP_EXPENSE_KEYS as readonly string[]).includes(k)
    ? 'Expense'
    : undefined;

/** Why a default put an account where it is. */
export type PlacedBy = 'company' | 'type' | 'standard' | 'name' | 'group';

export interface DefaultKey<K extends string> {
  key: K;
  by: Exclude<PlacedBy, 'company'>;
}

interface AccountLike {
  name: string;
  rootType: string;
  accountType?: string | null;
  /** The groups above it, nearest first (names). */
  parents?: readonly string[];
}

/* ------------------------------------------------------------------ */
/* Page 1: income and expense                                          */
/* ------------------------------------------------------------------ */

const PL_BY_TYPE: Record<string, CorpKey> = {
  'Cost of Goods Sold': 'costOfGoodsSold',
  'Stock Adjustment': 'costOfGoodsSold',
  'Expenses Included In Valuation': 'costOfGoodsSold',
  Depreciation: 'depreciation',
  'Round Off': 'otherDeductions',
};

/**
 * The Standard chart's income and expense accounts by exact name, and the
 * ones Pacioli adds to it (Discounts, Cash Over/Short; r151's card fees).
 */
const PL_STANDARD: Record<string, CorpKey> = {
  Sales: 'grossReceipts',
  Service: 'grossReceipts',
  Discounts: 'returnsAllowances',
  'Administrative Expenses': 'otherDeductions',
  'Commission on Sales': 'otherDeductions',
  'Entertainment Expenses': 'entertainment',
  'Freight and Forwarding Charges': 'otherDeductions',
  'Legal Expenses': 'otherDeductions',
  'Marketing Expenses': 'advertising',
  'Miscellaneous Expenses': 'otherDeductions',
  'Office Maintenance Expenses': 'repairs',
  'Office Rent': 'rents',
  'Postal Expenses': 'otherDeductions',
  'Print and Stationery': 'otherDeductions',
  Salary: 'salaries',
  'Sales Expenses': 'otherDeductions',
  'Telephone Expenses': 'otherDeductions',
  'Travel Expenses': 'otherDeductions',
  'Utility Expenses': 'otherDeductions',
  'Write Off': 'badDebts',
  'Exchange Gain/Loss': 'otherDeductions',
  'Cash Over/Short': 'otherDeductions',
  'Gain/Loss on Asset Disposal': 'assetDisposal',
};

/** A company's own accounts, by words in the name, in this order. */
/**
 * Federal income tax by its name, shared with Schedule C (core2 r139,
 * verifier-2 r138e S3): "federal … income tax", "fed … income tax", a bare
 * "income tax(es)" (state and local are read before this), "… income tax
 * expense", "provision for (federal) (income) tax(es)", "(federal) tax
 * provision". On a corporation these name the income-tax provision.
 */
export const FEDERAL_INCOME_TAX_WORDS =
  /\bfed(eral)?\b.*\bincome tax|^income tax(es)?\b|income tax(es)? expense|provision for (fed(eral)? )?(income )?tax(es)?\b|^(fed(eral)? |income |federal income )?tax(es)? provision\b/i;

/**
 * A federal tax whose name says neither income nor a deductible kind
 * ("Federal Taxes", "Federal Tax Expense"): left unmapped and listed for
 * the company, never guessed (core2 r139, verifier-2 r138e S3). The
 * deductible federal kinds keep their lines: highway use, excise, fuel,
 * and the employer's payroll taxes (read before this).
 */
export const FEDERAL_TAX_UNSAID_WORDS =
  /^(?!.*\b(highway|excise|fuel|unemployment|futa|payroll|fica|social security|medicare|employer|customs|dut(y|ies))\b).*\bfed(eral)?\b.*\btax/i;

/** A rule's key, or null: leave the account unmapped and stop. */
const PL_BY_NAME: readonly [RegExp, CorpKey | null][] = [
  // Income
  [/\b(return|allowance)/i, 'returnsAllowances'],
  [/dividend/i, 'dividendIncome'],
  // Before the plain interest words (core2 r139).
  [
    /tax.?exempt|municipal (bond|interest)|\bmuni(cipal)? bonds?\b/i,
    'taxExemptInterest',
  ],
  [/interest/i, 'interestIncome'],
  [/royalt/i, 'royaltyIncome'],
  [/\brent/i, 'rentIncome'],
  [/capital gain/i, 'capitalGains'],
  [/other income|\bgain\b|refund|recover/i, 'otherIncome'],
  [/sales|service|fee|revenue|consult|commission|income/i, 'grossReceipts'],
  // Expense. The employer's payroll taxes first: taxes, not wages, and not
  // federal income tax (Instructions for Form 1120 (2025), Line 17: "Enter
  // taxes paid or accrued during the tax year", none of its exclusions
  // takes them; Line 13 is "salaries and wages paid"). Product/UX r138 S3-1.
  [
    /payroll tax|employer\b.*\b(tax|fica|social security|medicare)|\b(fica|futa|suta|sui)\b|unemployment (tax|insurance)|social security tax|medicare tax/i,
    'taxesLicenses',
  ],
  // A state or local income tax is a corporation's tax on line 17 (its
  // exclusions name federal income taxes only): before the words below,
  // which would read "State Income Tax Expense" as federal (core2 r138d).
  [
    /^(?!.*\bfederal\b).*\b(state|local|city|municipal)\b.*\bincome tax/i,
    'taxesLicenses',
  ],
  // Then the not-deductible ones. Federal income tax only (core2 r138e,
  // verifier-2 r138d S3-1): federal highway use, excise and fuel taxes are
  // line 17 (its exclusions name federal income taxes only).
  [FEDERAL_INCOME_TAX_WORDS, 'federalIncomeTax'],
  [FEDERAL_TAX_UNSAID_WORDS, null],
  [/penalt|\bfines?\b/i, 'finesPenalties'],
  [/entertain/i, 'entertainment'],
  [/\bmeal/i, 'meals'],
  [/officer/i, 'officers'],
  [/cost of (goods|sales)/i, 'costOfGoodsSold'],
  [/advertis|marketing|promotion/i, 'advertising'],
  [/interest/i, 'interestExpense'],
  [/pension|401\s*\(?k|retirement|profit.?sharing/i, 'pension'],
  [/charit|donation|contribution/i, 'charity'],
  [/employee benefit|health plan|benefits/i, 'benefits'],
  [/\b(rent|lease)/i, 'rents'],
  [/repair|maintenance/i, 'repairs'],
  [/bad debt|write.?off/i, 'badDebts'],
  [/depletion/i, 'depletion'],
  // Amortization is line 26 on the 1120 (Instructions, Line 26).
  [/amortization|amortisation/i, 'otherDeductions'],
  [/depreciation/i, 'depreciation'],
  [/salar|wage|payroll/i, 'salaries'],
  [/\btax|licen[cs]e|permit/i, 'taxesLicenses'],
  [
    /legal|accounting|bookkeeping|professional|audit|suppl(y|ies)|software|subscription|office|postage|postal|stationery|printing|utilit|telephone|phone|internet|electric|travel|airfare|hotel|insurance|bank (fee|charge)|merchant|card fee|freight|shipping|dues|training|education|commission|contract/i,
    'otherDeductions',
  ],
];

/**
 * An income or expense account's default meaning when the company set
 * none: by its type, else the Standard chart's name, else words in its
 * name; undefined when nothing says (listed unmapped, never guessed).
 */
export function defaultCorpKey(
  account: AccountLike
): DefaultKey<CorpKey> | undefined {
  const { name, rootType } = account;
  if (rootType !== 'Income' && rootType !== 'Expense') return undefined;
  const byType = account.accountType
    ? PL_BY_TYPE[account.accountType]
    : undefined;
  if (byType && rootOfCorpKey(byType) === rootType)
    return { key: byType, by: 'type' };
  const std = PL_STANDARD[name];
  if (std && rootOfCorpKey(std) === rootType)
    return { key: std, by: 'standard' };
  for (const [re, key] of PL_BY_NAME) {
    if (key === null) {
      if (rootType === 'Expense' && re.test(name)) return undefined;
      continue;
    }
    if (rootOfCorpKey(key) === rootType && re.test(name))
      return { key, by: 'name' };
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Schedule L: the balance sheet                                       */
/* ------------------------------------------------------------------ */

export const L_ASSET_KEYS = [
  'cash',
  'receivables',
  'badDebtAllowance',
  'inventories',
  'usGovernmentObligations',
  'taxExemptSecurities',
  'otherCurrentAssets',
  'loansToShareholders',
  'mortgageLoans',
  'otherInvestments',
  'depreciableAssets',
  'accumulatedDepreciation',
  'depletableAssets',
  'accumulatedDepletion',
  'land',
  'intangibles',
  'accumulatedAmortization',
  'otherAssets',
] as const;

export const L_LIABILITY_KEYS = [
  'accountsPayable',
  'shortTermNotes',
  'otherCurrentLiabilities',
  'loansFromShareholders',
  'longTermNotes',
  'otherLiabilities',
] as const;

/** Equity differs between the 1120 and the 1120-S: by key (tools-dev ask 2). */
export const L_EQUITY_KEYS = [
  'capitalStockPreferred',
  'capitalStockCommon',
  'paidInCapital',
  'retainedAppropriated',
  'retained',
  'equityAdjustments',
  'treasuryStock',
] as const;

export type LAssetKey = typeof L_ASSET_KEYS[number];
export type LLiabilityKey = typeof L_LIABILITY_KEYS[number];
export type LEquityKey = typeof L_EQUITY_KEYS[number];
export type LKey = LAssetKey | LLiabilityKey | LEquityKey;

/** Shown as "less" in the form's (a)/(c) columns: they reduce the line above. */
export const L_CONTRA_KEYS: readonly LKey[] = [
  'badDebtAllowance',
  'accumulatedDepreciation',
  'accumulatedDepletion',
  'accumulatedAmortization',
  'treasuryStock',
];

export const sideOfLKey = (k: string): 'asset' | 'liability' | 'equity' =>
  (L_ASSET_KEYS as readonly string[]).includes(k)
    ? 'asset'
    : (L_LIABILITY_KEYS as readonly string[]).includes(k)
    ? 'liability'
    : 'equity';

const sideOfRoot = (rootType: string) =>
  rootType === 'Asset'
    ? 'asset'
    : rootType === 'Liability'
    ? 'liability'
    : rootType === 'Equity'
    ? 'equity'
    : undefined;

/** Where an account no default places sits, so the totals still tie. */
export const L_UNPLACED: Record<'asset' | 'liability' | 'equity', LKey> = {
  asset: 'otherAssets',
  liability: 'otherLiabilities',
  equity: 'equityAdjustments',
};

const L_BY_TYPE: Record<string, LKey> = {
  Cash: 'cash',
  Bank: 'cash',
  Receivable: 'receivables',
  Stock: 'inventories',
  'Fixed Asset': 'depreciableAssets',
  'Accumulated Depreciation': 'accumulatedDepreciation',
  Payable: 'accountsPayable',
  Tax: 'otherCurrentLiabilities',
  'Stock Received But Not Billed': 'otherCurrentLiabilities',
  Temporary: 'otherAssets',
};

const L_STANDARD: Record<string, LKey> = {
  'Loans and Advances (Assets)': 'otherCurrentAssets',
  'Earnest Money': 'otherCurrentAssets',
  'Tax Assets': 'otherCurrentAssets',
  Investments: 'otherInvestments',
  'Payroll Payable': 'otherCurrentLiabilities',
  'Bank Overdraft Account': 'shortTermNotes',
  'Secured Loans': 'longTermNotes',
  'Unsecured Loans': 'longTermNotes',
  'Capital Stock': 'capitalStockCommon',
  'Retained Earnings': 'retained',
  'Dividends Paid': 'retained',
  // #101 (tools-dev): an S corporation's distributions, an Equity leaf.
  'Shareholder Distributions': 'retained',
  'Opening Balance Equity': 'equityAdjustments',
};

/** Words, by side, in this order; a type's default may be refined by them. */
const L_BY_NAME: Record<'asset' | 'liability' | 'equity', [RegExp, LKey][]> = {
  asset: [
    [/allowance|doubtful/i, 'badDebtAllowance'],
    [/accumulated amorti[sz]ation/i, 'accumulatedAmortization'],
    [/accumulated depletion/i, 'accumulatedDepletion'],
    [/accumulated depreciation/i, 'accumulatedDepreciation'],
    [/shareholder|stockholder|officer/i, 'loansToShareholders'],
    [/treasury bill|t-bill|u\.?s\.? government/i, 'usGovernmentObligations'],
    [/municipal|tax.?exempt/i, 'taxExemptSecurities'],
    [/mortgage|real estate loan/i, 'mortgageLoans'],
    [/\bland\b/i, 'land'],
    [/goodwill|patent|trademark|copyright|intangible/i, 'intangibles'],
    [/depletable|mineral|timber/i, 'depletableAssets'],
    [/investment/i, 'otherInvestments'],
    [/prepaid|deposit|advance/i, 'otherCurrentAssets'],
  ],
  liability: [
    [/shareholder|stockholder|officer/i, 'loansFromShareholders'],
    [/overdraft|line of credit|current portion/i, 'shortTermNotes'],
    [/loan|note|mortgage|bond/i, 'longTermNotes'],
    [
      /payable|accrued|tax|deposit|deferred revenue/i,
      'otherCurrentLiabilities',
    ],
  ],
  equity: [
    [/preferred/i, 'capitalStockPreferred'],
    [/paid.?in|apic|share premium/i, 'paidInCapital'],
    [/treasury/i, 'treasuryStock'],
    [/\bappropriated/i, 'retainedAppropriated'],
    [/retained|dividend|distribution/i, 'retained'],
    [/capital stock|common stock|share capital/i, 'capitalStockCommon'],
  ],
};

/** Words that refine a fixed asset's type default. */
const FIXED_ASSET_REFINE: readonly LKey[] = [
  'land',
  'intangibles',
  'depletableAssets',
];

/** The Standard chart's groups, for an account nothing else places. */
const L_BY_GROUP: Record<string, LKey> = {
  'Current Assets': 'otherCurrentAssets',
  'Fixed Assets': 'depreciableAssets',
  Investments: 'otherInvestments',
  'Current Liabilities': 'otherCurrentLiabilities',
  'Loans (Liabilities)': 'longTermNotes',
};

/**
 * A balance-sheet account's default Schedule L meaning: by type (a fixed
 * asset refined by words: land, intangibles), the Standard name, words,
 * then the Standard group above it; undefined: unmapped (sits on
 * L_UNPLACED, listed).
 */
export function defaultLKey(
  account: AccountLike
): DefaultKey<LKey> | undefined {
  const side = sideOfRoot(account.rootType);
  if (!side) return undefined;
  const words = L_BY_NAME[side];
  const byWords = words.find(([re]) => re.test(account.name))?.[1];
  const byType = account.accountType
    ? L_BY_TYPE[account.accountType]
    : undefined;
  if (byType && sideOfLKey(byType) === side) {
    if (
      byType === 'depreciableAssets' &&
      byWords &&
      FIXED_ASSET_REFINE.includes(byWords)
    )
      return { key: byWords, by: 'name' };
    if (
      byType === 'accumulatedDepreciation' &&
      byWords === 'accumulatedAmortization'
    )
      return { key: byWords, by: 'name' };
    return { key: byType, by: 'type' };
  }
  const std = L_STANDARD[account.name];
  if (std && sideOfLKey(std) === side) return { key: std, by: 'standard' };
  if (byWords) return { key: byWords, by: 'name' };
  for (const g of account.parents ?? []) {
    const k = L_BY_GROUP[g];
    if (k && sideOfLKey(k) === side) return { key: k, by: 'group' };
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Whether L, M-1 and M-2 are required (1120 Sch. K q13, 1120-S q11)   */
/* ------------------------------------------------------------------ */

export interface SmallCorporationLimit {
  /** Both must be under it, in dollars as a decimal string. */
  amount: string;
  source: string;
  effectiveFrom: string;
  checkedOn: string;
}

export interface SmallCorporationAnswer {
  /** true: L, M-1 and M-2 aren't required (the form's question answered Yes). */
  small: boolean;
  totalReceipts: string;
  totalAssets: string;
  limit: string;
  source: string;
}

/**
 * Pure (tools-dev ask 4): total receipts for the year and total assets at
 * its end both under the limit. Amounts in cents. Each form sums its own total receipts
 * (1120: line 1a plus lines 4 through 10); the assets are Schedule L line
 * 15 column (d), or the 1120-S's own.
 */
export function smallCorporationTest(
  figures: { totalReceipts: bigint; totalAssets: bigint },
  limit: SmallCorporationLimit
): SmallCorporationAnswer {
  const cents = toCents(limit.amount);
  return {
    small: figures.totalReceipts < cents && figures.totalAssets < cents,
    totalReceipts: fromCents(figures.totalReceipts),
    totalAssets: fromCents(figures.totalAssets),
    limit: limit.amount,
    source: limit.source,
  };
}
