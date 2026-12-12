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
export function dueWords(due: string, today?: string) {
  // Product/UX on 105-6 as built, S3-1: once the date has gone, said past.
  if (today && today > due)
    return `This return was due ${due} (the 15th day of the 5th month after the year ends, or the next business day), or 6 months later if your preparer asked for more time with Form 8868. The tax was due by ${due} either way.`;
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
/** "A", "A and B", "A, B, and C" (Product/UX's S3-2 sample). */
function andList(parts: string[]) {
  return parts.length < 3
    ? parts.join(' and ')
    : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

/** What makes up the books' revenue and expenses (Product/UX S3-2). */
export interface CheckSplit {
  revenueOnPartI: bigint;
  revenueToPlace: bigint;
  unrealized: bigint;
  expensesOnPartI: bigint;
  expensesToPlace: bigint;
}

function splitWords(parts: [bigint, string][]) {
  const named = parts.filter(([v]) => v !== 0n);
  // Nothing besides Part I's own figure: no brackets.
  if (!named.length || (named.length === 1 && named[0] === parts[0])) return '';
  return ` (${andList(named.map(([v, w]) => `${money(v)}${w}`))})`;
}

export function checkWords(
  year: string,
  revenue: bigint,
  expenses: bigint,
  difference: bigint,
  split?: CheckSplit
) {
  // Product/UX on 105-6 as built, S3-2: the books' figure taken apart, a
  // part named only when it isn't 0.
  const r = split
    ? splitWords([
        [split.revenueOnPartI, ' on Part I'],
        [split.revenueToPlace, ' for your preparer to place'],
        [
          split.unrealized,
          split.unrealized < 0n
            ? ' of unrealized gains and losses, which Part I leaves out'
            : ' of unrealized gains, which Part I leaves out',
        ],
      ])
    : '';
  const e = split
    ? splitWords([
        [split.expensesOnPartI, ' on Part I'],
        [split.expensesToPlace, ' for your preparer to place'],
      ])
    : '';
  return difference === 0n
    ? `Part I matches the books: revenue ${money(
        revenue
      )}${r} and expenses ${money(
        expenses
      )}${e}, as the trial balance has them for ${year}.`
    : `Part I doesn't match the books by ${money(
        difference < 0n ? -difference : difference
      )}. Don't use these figures; ask your agent to check which accounts are missing from Part I.`;
}

/**
 * Part XIV's totals (Product/UX words-105-6 §4). 105-2a's Grant record
 * gives the lists (lines 3a and 3b); the totals stay from the books.
 */
export function partXIVWords(paid: bigint, approved: bigint) {
  return `Part XIV lists each grant paid in the year (line 3a) and each one approved in it and not paid by its end (line 3b). In total: paid ${money(
    paid
  )} (5500 less the change in 2500); approved and not paid at the year's end, ${money(
    approved
  )} (2500 - Grants payable).`;
}

/**
 * Product/UX on r194 Q2: line 3a's grants and the unlinked payments tied
 * to the books' paid total, said when some aren't linked or they don't
 * agree; null when every payment is linked and they agree.
 */
export function partXIVTieWords(
  line3a: bigint,
  unlinked: bigint,
  paid: bigint
) {
  if (line3a + unlinked === paid)
    return unlinked === 0n
      ? null
      : `Line 3a's grants, ${money(line3a)}, and the ${money(
          unlinked
        )} not linked to a grant make the ${money(paid)} paid.`;
  return `Line 3a's grants and the payments not linked to a grant come to ${money(
    line3a + unlinked
  )}, not the ${money(
    paid
  )} paid. Ask your agent to check the year's grant payments.`;
}

/** Product/UX on r194 Q1: a Part XIV row's CSV label, in the form's order. */
export function partXIVLabel(g: {
  recipient: string;
  relationship: string;
  recipientStatus: string;
  purpose: string;
}) {
  const relationship = g.relationship === 'None' ? 'none' : g.relationship;
  return `${g.recipient} — relationship: ${relationship}; status: ${g.recipientStatus}: ${g.purpose}`;
}

/** Product/UX words-105-2a Q3: grant payments with no Grant record. */
export function unlinkedGrantWords(n: number, year: string, total: bigint) {
  return n === 1
    ? `1 grant payment in ${year}, ${money(
        total
      )}, isn't linked to a grant record, so Part XIV's list leaves it out. Your preparer lists it, or ask your agent to record its grant.`
    : `${n} grant payments in ${year}, ${money(
        total
      )} in all, aren't linked to a grant record, so Part XIV's list leaves them out. Your preparer lists them, or ask your agent to record their grants.`;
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
export function fairValueWords(
  toDate: string,
  value: bigint | null,
  hasInvestments = true
) {
  // Product/UX on 105-6 as built, S4-1: nothing recorded, nothing held.
  if (!hasInvestments)
    // Product/UX on 105-6f, S4-b: a value recorded with nothing booked.
    return value !== null && value !== 0n
      ? `No investments in the books at ${toDate}, but a value of ${money(
          value
        )} is recorded for it. Ask your agent to record the investments.`
      : `No investments at ${toDate}.`;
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
  distribution: { decided: boolean; toDistribute: bigint; by: string },
  today?: string
) {
  const second = !distribution.decided
    ? "the minimum distribution can't be worked out yet (see below)"
    : distribution.toDistribute > 0n
    ? // Product/UX on 105-6 as built, S3-1: past once that day has gone.
      today && today > distribution.by
      ? // Product/UX on 105-6f, S4-a: the amount first.
        `${money(distribution.toDistribute)} was to be distributed by ${
          distribution.by
        }`
      : `to distribute by ${distribution.by}: ${money(
          distribution.toDistribute
        )}`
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

/** Product/UX on 105-6 as built, S3-2: 4950's words. */
export function notOnPartIWords(account: string, amount: bigint) {
  return `${account}, ${money(
    amount
  )}: Part I leaves out unrealized gains and losses.`;
}

/** Product/UX S4-3: column (d)'s cash row on line 23, by its sign. */
export function cashRowWords(adjustment: bigint) {
  return adjustment < 0n
    ? "Expenses not yet paid at the year's end (column (d) counts cash paid)"
    : "Earlier years' expenses paid this year (column (d) counts cash paid)";
}

/**
 * Product/UX S4-2: the CSV's Parts IX–XII rows, labelled with the form's
 * printed titles (Form 990-PF (2025), pages 8–9, the line's own words).
 */
export function distributionLineTitles(year: string) {
  const last = String(Number(year) - 1);
  const next = String(Number(year) + 1);
  return {
    'IX 1a': 'Average monthly fair market value of securities',
    'IX 1b': 'Average of monthly cash balances',
    'IX 6': 'Minimum investment return',
    'X 7': 'Distributable amount as adjusted',
    'XI 4': 'Qualifying distributions',
    'XII 6e': `Undistributed income for ${last}`,
    'XII 6f': `Undistributed income for ${year}. This amount must be distributed in ${next}`,
  } as Record<string, string>;
}

export const UNPLACED_LABEL = "Not placed: your preparer's";
export const NOT_ON_PART_I_LABEL =
  'Left out of Part I: unrealized gains and losses';

export const cents = fromCents;
