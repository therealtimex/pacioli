/**
 * #18 (lead's agent-task team-c5ee5a4d, from verifier-2's r43/r45 note):
 * the root types each account type may sit under. The core ties a type to
 * a root nowhere except a few field filters (Item.incomeAccount Income,
 * Item.expenseAccount Expense or, for a stock item, Liability), so this is
 * the plain meaning of each type:
 *
 * - Stock, Receivable, Bank, Cash, Fixed Asset, Accumulated Depreciation
 *   (a contra-asset): Asset.
 * - Payable, Stock Received But Not Billed: Liability.
 * - Tax: Liability, or Asset where the chart keeps input tax there (VN 133).
 * - Cost of Goods Sold, Depreciation, Expense Account: Expense.
 * - Income Account: Income. Equity: Equity.
 * - Types lead's list didn't name, as the Standard, India and Vietnam charts
 *   use them: Chargeable (an expense charged on, e.g. freight), Stock
 *   Adjustment and Expenses Included In Valuation: Expense; Round Off:
 *   Expense or Income; Temporary (opening and suspense accounts): Asset or
 *   Liability.
 *
 * create_account and change_account_type refuse a type under any other
 * root; update_inventory_settings checks it again. list_account_type_
 * mismatches shows existing accounts that don't fit, changing none.
 */
import { Fyo } from 'fyo';
import type { ACCOUNT_TYPES } from './tools/chart';

type Root = 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';

export const ACCOUNT_TYPE_ROOTS: Record<typeof ACCOUNT_TYPES[number], Root[]> =
  {
    Stock: ['Asset'],
    Receivable: ['Asset'],
    Bank: ['Asset'],
    Cash: ['Asset'],
    'Fixed Asset': ['Asset'],
    'Accumulated Depreciation': ['Asset'],
    Payable: ['Liability'],
    'Stock Received But Not Billed': ['Liability'],
    Tax: ['Liability', 'Asset'],
    'Cost of Goods Sold': ['Expense'],
    Depreciation: ['Expense'],
    'Expense Account': ['Expense'],
    'Income Account': ['Income'],
    Equity: ['Equity'],
    Chargeable: ['Expense'],
    // lead (core2 r9): also a contra-inventory account under Asset, as the
    // ae, gt and ni packs keep it.
    'Stock Adjustment': ['Expense', 'Asset'],
    'Expenses Included In Valuation': ['Expense'],
    'Round Off': ['Expense', 'Income'],
    Temporary: ['Asset', 'Liability'],
  };

/** Why `type` may not sit under `root`, naming `account`; null when it may. */
export function typeRootProblem(
  account: string,
  type: string | null | undefined,
  root: string | null | undefined
): string | null {
  if (!type || !root) return null;
  const allowed = ACCOUNT_TYPE_ROOTS[type as keyof typeof ACCOUNT_TYPE_ROOTS];
  if (!allowed || allowed.includes(root as Root)) return null;
  return `"${account}" is under the ${root} root; an account of type ${type} belongs under ${allowed.join(
    ' or '
  )}`;
}

export interface TypeRootMismatch {
  name: string;
  accountNumber: string | null;
  rootType: string;
  accountType: string;
  isGroup: boolean;
  allowedRoots: string[];
}

/** Every typed account whose root does not fit its type (read-only). */
export async function accountTypeMismatches(
  fyo: Fyo
): Promise<TypeRootMismatch[]> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'rootType', 'accountType', 'isGroup'],
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows
    .filter((r) =>
      typeRootProblem(
        String(r.name),
        r.accountType as string,
        r.rootType as string
      )
    )
    .map((r) => ({
      name: String(r.name),
      accountNumber: (r.accountNumber as string) || null,
      rootType: String(r.rootType),
      accountType: String(r.accountType),
      isGroup: Boolean(r.isGroup),
      allowedRoots:
        ACCOUNT_TYPE_ROOTS[r.accountType as keyof typeof ACCOUNT_TYPE_ROOTS],
    }));
}
