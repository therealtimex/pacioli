/**
 * Issue 120 (task cs1): a small Singapore-shaped chart and saved Form C-S
 * account lists, for the gallery's Tax group states and ui/tests. Synthetic
 * only (shared rule 9): made-up accounts, days and action ids. Pure data:
 * only `import type`, so a test can load it without the UI.
 */
import type { ApprovalSettings } from '../../src/lib/api';
import type { SgChartAccount } from '../../src/lib/sgCitLists';

const acc = (
  name: string,
  rootType: string,
  parentAccount: string | null,
  level: number,
  o: Partial<SgChartAccount> = {}
): SgChartAccount => ({
  name,
  accountNumber: null,
  rootType,
  parentAccount,
  level,
  isGroup: false,
  ...o,
});
const group = { isGroup: true };

/** The chart, depth first, as /api/view/accounts gives it. */
export const SG_CIT_CHART: SgChartAccount[] = [
  acc('Application of Funds (Assets)', 'Asset', null, 0, group),
  acc('Sample Bank', 'Asset', 'Application of Funds (Assets)', 1),
  acc('Expenses', 'Expense', null, 0, group),
  acc('Direct Expenses', 'Expense', 'Expenses', 1, group),
  acc('Cost of Goods Sold', 'Expense', 'Direct Expenses', 2),
  acc('Indirect Expenses', 'Expense', 'Expenses', 1, group),
  acc('Fines and Penalties', 'Expense', 'Indirect Expenses', 2),
  acc('Let Property Expenses', 'Expense', 'Indirect Expenses', 2),
  acc('Office Rent', 'Expense', 'Indirect Expenses', 2),
  acc('Old Entertainment', 'Expense', 'Indirect Expenses', 2, {
    disabled: true,
  }),
  acc('S-Plate Car Expenses', 'Expense', 'Indirect Expenses', 2),
  acc('Tax Expenses', 'Expense', 'Expenses', 1, group),
  acc('Tax Expenses 1', 'Expense', 'Tax Expenses', 2),
  acc('Income', 'Income', null, 0, group),
  acc('Direct Income', 'Income', 'Income', 1, group),
  acc('Sales Income', 'Income', 'Direct Income', 2),
  acc('Indirect Income', 'Income', 'Income', 1, group),
  acc('Gain on Disposal of FA', 'Income', 'Indirect Income', 2),
  acc('Government Grants', 'Income', 'Indirect Income', 2),
  acc('Interest Income', 'Income', 'Indirect Income', 2, group),
  acc('Fixed Deposit Interest Earned', 'Income', 'Interest Income', 3),
  acc('Other Income', 'Income', 'Indirect Income', 2),
];

type Lists = NonNullable<ApprovalSettings['sgCitChoices']>;
type SavedOn = NonNullable<ApprovalSettings['sgCitChoicesSavedOn']>;

/** Two lists saved, one empty. */
export const SG_CIT_SAVED: { lists: Lists; savedOn: SavedOn } = {
  lists: {
    nonDeductibleAccounts: ['Fines and Penalties', 'S-Plate Car Expenses'],
    nonTaxableAccounts: [],
    separateSourceAccounts: ['Other Income'],
  },
  savedOn: {
    nonDeductibleAccounts: '2026-12-03',
    nonTaxableAccounts: null,
    separateSourceAccounts: '2026-11-20',
  },
};

/** A group ticked; a saved name no longer in the chart (Old Rent). */
export const SG_CIT_GROUP_AND_STALE: { lists: Lists; savedOn: SavedOn } = {
  lists: {
    nonDeductibleAccounts: ['Indirect Expenses'],
    nonTaxableAccounts: ['Gain on Disposal of FA'],
    separateSourceAccounts: ['Other Income', 'Old Rent'],
  },
  savedOn: {
    nonDeductibleAccounts: '2026-12-03',
    nonTaxableAccounts: '2026-12-03',
    separateSourceAccounts: '2026-11-20',
  },
};

/** Nothing saved yet. */
export const SG_CIT_NONE: { lists: Lists; savedOn: SavedOn } = {
  lists: {
    nonDeductibleAccounts: [],
    nonTaxableAccounts: [],
    separateSourceAccounts: [],
  },
  savedOn: {
    nonDeductibleAccounts: null,
    nonTaxableAccounts: null,
    separateSourceAccounts: null,
  },
};
