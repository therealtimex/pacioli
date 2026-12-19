/**
 * Issue 241: a small chart and saved covenant sets, for the gallery's
 * Lenders states and ui/tests. Synthetic only (shared rule 9): made-up
 * lenders, accounts, days and action ids. Pure data: only `import type`,
 * so a test can load it without the UI.
 */
import type { CovenantSet } from '../../src/lib/covenants';
import type { SgChartAccount } from '../../src/lib/sgCitLists';

const acc = (
  name: string,
  rootType: string,
  parentAccount: string | null,
  level: number,
  isGroup = false
): SgChartAccount => ({
  name,
  accountNumber: null,
  rootType,
  parentAccount,
  level,
  isGroup,
});

/** The chart, depth first, as /api/view/accounts gives it. */
export const COVENANT_CHART: SgChartAccount[] = [
  acc('Source of Funds (Liabilities)', 'Liability', null, 0, true),
  acc(
    'Current Liabilities',
    'Liability',
    'Source of Funds (Liabilities)',
    1,
    true
  ),
  acc('Creditors', 'Liability', 'Current Liabilities', 2),
  acc('Bank Facilities', 'Liability', 'Source of Funds (Liabilities)', 1, true),
  acc('Term Loan', 'Liability', 'Bank Facilities', 2),
  acc('Revolving Credit', 'Liability', 'Bank Facilities', 2),
  acc('Loans-Non Current', 'Liability', 'Source of Funds (Liabilities)', 1),
  acc('Expenses', 'Expense', null, 0, true),
  acc('Interest on Loan', 'Expense', 'Expenses', 1),
  acc('Income Tax', 'Expense', 'Expenses', 1),
  acc('Dep-Plant & Machinery', 'Expense', 'Expenses', 1),
  acc('Rental-Premises', 'Expense', 'Expenses', 1),
];

/** Bank D: four covenants, the loans by their group. */
export const BANK_D: CovenantSet = {
  lender: 'Bank D (sample)',
  covenants: [
    {
      measure: 'currentRatio',
      comparator: '>=',
      threshold: '1.50',
      testFrequency: 'quarterly',
    },
    {
      measure: 'debtToEquity',
      comparator: '<=',
      threshold: '2.00',
      testFrequency: 'quarterly',
      basis: 'totalLiabilities',
    },
    {
      measure: 'dscr',
      comparator: '>=',
      threshold: '1.25',
      testFrequency: 'quarterly',
    },
    {
      measure: 'minimumCash',
      comparator: '>=',
      threshold: '100000',
      testFrequency: 'monthly',
    },
  ],
  loanAccounts: ['Bank Facilities', 'Loans-Non Current'],
  interestAccounts: ['Interest on Loan'],
  incomeTaxAccounts: null,
  depreciationAccounts: null,
  amortisationAccounts: null,
  nextTwelveMonthsDebtService: { amount: '148000', statedOn: '2026-12-31' },
  note: 'Facility letter of 15 Jan 2026 (sample)',
  actionId: 'APA-0301',
  savedOn: '2026-12-18',
};

/** Lender E: no longer tested, with a saved account the chart lost. */
export const LENDER_E: CovenantSet = {
  lender: 'Lender E (sample)',
  covenants: [],
  loanAccounts: ['Old Overdraft'],
  interestAccounts: [],
  incomeTaxAccounts: null,
  depreciationAccounts: null,
  amortisationAccounts: null,
  nextTwelveMonthsDebtService: null,
  note: null,
  actionId: 'APA-0302',
  savedOn: '2026-12-18',
};
