/**
 * Pacioli (issue 265, task co1 round 2 step 4; the table "Which side a row
 * takes" in the plan, agreed by the finance architect and the core): which
 * side of a cooperative's year an unmarked income or expense row is on:
 * with members, with others, or the indivisible fund's. Decree 113/2024
 * Art. 20 (from 2027-02-01, Decree 440/2026 Art. 24); Circular 71/2024.
 *
 * **The only place for these rules.** The split, the page and the agent ask
 * here. A line's own purpose (models/cooperative/linePurposes.ts) goes
 * first, so it is the caller who asks only for what nobody marked.
 *
 * Pure. An account is known by its number or a parent's, so a sub-account
 * somebody added under 642 is management costs too.
 */
import { ModelNameEnum } from 'models/types';

/**
 * - `sale`: the side of the sale it belongs to: its invoice, or for a
 *   shipment's cost, the sale shipped;
 * - `shared`: between members and others on the basis the owner states;
 *   the fund bears none;
 * - `tax`: corporate income tax, in the parts the owner states;
 * - `confirm`: on the list the owner gives a side to;
 * - `unknown`: not known until its line is marked.
 */
export type DefaultSide =
  | 'fund'
  | 'others'
  | 'sale'
  | 'shared'
  | 'tax'
  | 'confirm'
  | 'unknown';

export interface SideRow {
  /** The account's number, then its parents', nearest first. */
  numbers: readonly string[];
  root: 'Income' | 'Expense';
  /** The posted document's type. */
  referenceType: string;
  /** A row of the entry that sells an indivisible asset. */
  sellsIndivisibleAsset?: boolean;
  /**
   * An income row of an entry that credits the indivisible fund: a
   * correction, such as interest on the fund's savings found on 515.
   */
  movesToFund?: boolean;
  /** A sale's discount after tax, in a row of its own: a lower price. */
  discountsSale?: boolean;
}

const COST_OF_SALES = '632';
const MANAGEMENT = '642';
const INCOME_TAX = '821';
const FINANCIAL = ['515', '635'];
const OTHER_INCOME = '711';
const OTHER_COSTS = '811';

const under = (r: Pick<SideRow, 'numbers'>, ...numbers: string[]) =>
  r.numbers.some((n) => numbers.includes(n));

export function defaultSide(r: SideRow): DefaultSide {
  // Read as one entry: the price alone on the fund's side would leave the
  // book value with others.
  if (r.sellsIndivisibleAsset) return 'fund';
  // The fund already has the money, so it comes off the fund's side: left
  // with others, the same money would be paid to the fund again.
  if (r.movesToFund && r.root === 'Income') return 'fund';
  // Whatever account it is on: 811 alone would leave it with others.
  if (r.discountsSale) return 'sale';
  if (under(r, COST_OF_SALES))
    return r.referenceType === (ModelNameEnum.Shipment as string)
      ? 'sale'
      : 'unknown';
  if (under(r, MANAGEMENT)) return 'shared';
  if (under(r, INCOME_TAX)) return 'tax';
  if (under(r, ...FINANCIAL)) return 'others';
  if (under(r, OTHER_INCOME, OTHER_COSTS))
    // A gift or a grant is a journal entry, and may be the fund's.
    return r.referenceType === (ModelNameEnum.JournalEntry as string)
      ? 'confirm'
      : 'others';
  // A sale's own costs too: its discount, points and rounding.
  if (r.referenceType === (ModelNameEnum.SalesInvoice as string)) return 'sale';
  if (r.root === 'Income') return 'others';
  return r.referenceType === (ModelNameEnum.PurchaseInvoice as string)
    ? 'unknown'
    : 'confirm';
}

/** Interest and other financial income (515). */
export const isFinancialIncome = (
  r: Pick<SideRow, 'numbers' | 'root'>
): boolean => r.root === 'Income' && under(r, '515');

/**
 * What decides an account's rows, when the owner's list of costs by side
 * can't: `line` the purpose of each line, `basis` the basis for management
 * costs, `tax` the parts of income tax; null: the list decides them. The
 * list is read for journal entries' rows and for costs of no other rule.
 */
export function decidedElsewhere(
  r: Pick<SideRow, 'numbers' | 'root'>
): 'line' | 'basis' | 'tax' | null {
  const side = defaultSide({
    ...r,
    referenceType: ModelNameEnum.JournalEntry,
  });
  if (side === 'confirm') return null;
  return side === 'shared' ? 'basis' : side === 'tax' ? 'tax' : 'line';
}

/**
 * Whether the owner may put an account on the list as shared between
 * members and others. Never other income or costs (a gift of 100 shared at
 * 20% would count 20 as income from members, who bought nothing), nor the
 * cost of goods sold, nor any income.
 */
export function maySharePurpose(r: Pick<SideRow, 'numbers' | 'root'>): boolean {
  return (
    r.root === 'Expense' &&
    !under(r, COST_OF_SALES, OTHER_INCOME, OTHER_COSTS, INCOME_TAX)
  );
}
