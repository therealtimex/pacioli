/**
 * Pacioli (#105 piece 105-6, preview): the Form 990-PF summary's parts
 * that read the books by account, pure (cents): Part I (columns (a), (b)
 * and (d)) and Part II (book values at the year's start and end, and the
 * fair value at its end), by the nonprofit chart's numbers with the
 * foundation's own accounts; the due date; Part XIV's interim words; the
 * parts not covered. Words: Product/UX words-105-6, its answer and 105-6b.
 *
 * Lines: Instructions for Form 990-PF (2025), Parts I and II
 * (www.irs.gov/instructions/i990pf, checked 2026-12-12). Column (d) is on
 * the cash receipts and disbursements method (Section I), so its figures
 * are 105-5's. A preview, never a filing.
 */
import { formatOwnerAmount as money, fromCents } from './us990';

export const PART_I_LINES: Record<string, string> = {
  '1': 'Contributions, gifts, grants, etc., received',
  '3': 'Interest on savings and temporary cash investments',
  '4': 'Dividends and interest from securities',
  '6a': 'Net gain or (loss) from sale of assets',
  '7': 'Capital gain net income',
  '11': 'Other income',
  '12': 'Total',
  '13': 'Compensation of officers, directors, trustees, etc.',
  '14': 'Other employee salaries and wages',
  '16c': 'Other professional fees',
  '18': 'Taxes',
  '19': 'Depreciation and depletion',
  '20': 'Occupancy',
  '23': 'Other expenses',
  '24': 'Total operating and administrative expenses',
  '25': 'Contributions, gifts, grants paid',
  '26': 'Total expenses and disbursements',
  '27a': 'Excess of revenue over expenses and disbursements',
  '27b': 'Net investment income',
  '27c': 'Adjusted net income',
};

export const PART_II_LINES: Record<string, string> = {
  '1': 'Cash—non-interest-bearing',
  '2': 'Savings and temporary cash investments',
  '3': 'Accounts receivable',
  '4': 'Pledges receivable',
  '8': 'Inventories for sale or use',
  '9': 'Prepaid expenses and deferred charges',
  '13': 'Investments—other',
  '14': 'Land, buildings, and equipment',
  '15': 'Other assets',
  '16': 'Total assets',
  '17': 'Accounts payable and accrued expenses',
  '18': 'Grants payable',
  '19': 'Deferred revenue',
  '21': 'Mortgages and other notes payable',
  '22': 'Other liabilities',
  '23': 'Total liabilities',
  '24': 'Net assets without donor restrictions',
  '25': 'Net assets with donor restrictions',
  '29': 'Total net assets or fund balances',
  '30': 'Total liabilities and net assets/fund balances',
};

/** An account, by its number's chain (the account and its groups). */
export interface ChartAccount {
  name: string;
  /** Its own number and its groups' numbers, nearest first. */
  numbers: string[];
  rootType: string;
}

const under = (a: ChartAccount, ...codes: string[]) =>
  a.numbers.some((n) => codes.includes(n));

/**
 * Part I's line for an income account (column (a)), or why it isn't on
 * Part I: `unrealized` (4950), `unplaced` (the preparer places it).
 */
export function incomeLine(
  a: ChartAccount
): string | 'unrealized' | 'unplaced' {
  if (under(a, '4950')) return 'unrealized';
  if (under(a, '4911')) return '4';
  if (under(a, '4910')) return '3';
  if (under(a, '4941')) return '6a';
  if (under(a, '4100')) return '1';
  if (under(a, '4200', '4300', '4920', '4930')) return '11';
  return 'unplaced';
}

/** Part I's line for an expense account, or `unplaced`. */
export function expenseLine(a: ChartAccount): string | 'unplaced' {
  if (under(a, '5500')) return '25';
  if (under(a, '5100', '6100', '7100')) return '14';
  if (under(a, '6200', '6500')) return '16c';
  if (under(a, '6600')) return '18';
  if (under(a, '6400')) return '19';
  if (under(a, '5300', '6300')) return '20';
  if (under(a, '5000', '6000', '7000', '8000')) return '23';
  return 'unplaced';
}

/** Part II's line for a balance sheet account. */
export function balanceLine(a: ChartAccount): string {
  if (a.rootType === 'Asset') {
    if (under(a, '1010')) return '1';
    if (under(a, '1000')) return '2';
    if (under(a, '1150')) return '4';
    if (under(a, '1100')) return '3';
    if (under(a, '1200')) return '9';
    if (under(a, '1300')) return '8';
    if (under(a, '1400')) return '13';
    if (under(a, '1500')) return '14';
    return '15';
  }
  if (a.rootType === 'Liability') {
    if (under(a, '2010', '2100', '2200')) return '17';
    if (under(a, '2500')) return '18';
    if (under(a, '2400')) return '19';
    if (under(a, '2700')) return '21';
    return '22';
  }
  if (under(a, '3200')) return '25';
  return '24';
}

/** The 15th day of the 5th month after the year ends (as stated, not rolled). */
export function dueDate(toDate: string): string {
  const [y, m] = toDate.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + 5, 15));
  return d.toISOString().slice(0, 10);
}

/** Product/UX words-105-6 §1, its Q1 and S4 (Form 8868: its instructions, 01/2026). */
export function dueWords(due: string) {
  return `Due ${due} (the 15th day of the 5th month after the year ends; if that's a weekend or legal holiday, the next business day), filed electronically. Your preparer can ask for 6 more months to file with Form 8868; the tax is still due by ${due}.`;
}

// Product/UX on to-productux-105-6b.
export const COLUMN_C_PART_I =
  "Pacioli leaves column (c), adjusted net income, empty. It's needed only if the foundation claims a loss from a charitable activity as a qualifying distribution, or keeps a common fund; your preparer says if either applies.";

// Product/UX words-105-6 §5, Q3 (the parts by number, with the form's
// titles; Instructions for Form 990-PF (2025), contents).
export const NOT_IN_SUMMARY =
  "Not in this summary, your preparer's: Part III (Analysis of Changes in Net Assets or Fund Balances), Part VI-A (Statements Regarding Activities), Part VI-B (Statements Regarding Activities for Which Form 4720 May Be Required), Part VII (Information About Officers, Directors, Trustees, Foundation Managers, Highly Paid Employees, and Contractors), Part VIII-A (Summary of Direct Charitable Activities), Part VIII-B (Summary of Program-Related Investments), Part XIII (Private Operating Foundations), Part XV-A (Analysis of Income-Producing Activities), Part XV-B (Relationship of Activities to the Accomplishment of Exempt Purposes) and Part XVI (Information Regarding Transfers to and Transactions and Relationships With Noncharitable Exempt Organizations); rents and royalties; program-related investments; the elections in Part XII; and the schedules. Pacioli doesn't file the return.";

export function unplacedWords(account: string, amount: bigint) {
  return `${account}, ${money(
    amount
  )}: Pacioli doesn't place this account on Part I. Your preparer places it.`;
}

/** Product/UX words-105-6 §2 and its S4 on the guard. */
export function checkWords(
  year: string,
  revenue: bigint,
  expenses: bigint,
  difference: bigint
) {
  return difference === 0n
    ? `Part I matches the books: revenue ${money(revenue)} and expenses ${money(
        expenses
      )}, as the trial balance has them for ${year}.`
    : `Part I doesn't match the books by ${money(
        difference < 0n ? -difference : difference
      )}. Don't use these figures; ask your agent to check which accounts are missing from Part I.`;
}

/** Product/UX words-105-6 §4 and Q2. */
export function partXIVWords(paid: bigint, approved: bigint) {
  return `Part XIV lists each grant paid in the year and each one approved but not paid. Pacioli doesn't record each grant on its own yet, so your preparer lists them. In total: paid ${money(
    paid
  )} (5500 less the change in 2500); approved and not paid at the year's end, ${money(
    approved
  )} (2500 - Grants payable).`;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Product/UX words-105-6 §3: column (c) for investments. */
export function fairValueWords(toDate: string, value: bigint | null) {
  return value === null
    ? `The fair market value at ${toDate} isn't recorded, so column (c) for investments is empty. Record ${
        MONTHS[Number(toDate.slice(5, 7)) - 1]
      }'s value in the approval page's settings, under Investment values.`
    : `Fair market value at ${toDate}: ${money(
        value
      )}, as you recorded from the custodian statements.`;
}

/** Product/UX words-105-6 §1 and its S4: the headline. */
export function summaryHeadline(
  year: string,
  tax: bigint,
  distribution: { decided: boolean; toDistribute: bigint; by: string }
) {
  const second = !distribution.decided
    ? "the minimum distribution can't be worked out yet (see below)"
    : distribution.toDistribute > 0n
    ? `to distribute by ${distribution.by}: ${money(distribution.toDistribute)}`
    : 'minimum distribution met';
  return `Form 990-PF for ${year}, a preview: excise tax ${money(
    tax
  )}; ${second}.`;
}

export interface LineItem {
  account: string;
  amount: string;
}
export interface PartLine {
  line: string;
  label: string;
  a: string | null;
  b: string | null;
  d: string | null;
  accounts: {
    account: string;
    a: string;
    b: string | null;
    d: string | null;
  }[];
}

export const cents = fromCents;
