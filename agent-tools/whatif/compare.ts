/**
 * Issue 234 round 3 (plan team/task/fp3/plan.md Q1, Q3; lead's OK
 * team/task/fp3/LEAD-OK.md): the figures behind compare_whatif and
 * promote_whatif. Pure: maps in, maps and lists out.
 *
 * Every figure is #233's: the month's net movement in the account's own
 * direction, closing entries left out for income and expense
 * (budgets/budgets.ts movementsOf). Rows and the tree are varianceRows'.
 */
import {
  AccountInfo,
  monthsOf,
  varianceRows,
  VarianceRow,
} from '../budgets/budgets';
import { SCALE, Units, ZERO } from '../decimal';
import type { CopyMarker } from './builder';

/** Per key (an account, or a promotion's line key) and month. */
export type Figures = Map<string, Map<string, Units>>;

/** Round 2's envelope for a copy side, from its marker. */
export function whatIfEnvelope(marker: CopyMarker) {
  return {
    copyId: marker.copyId,
    name: marker.name,
    basedOn: {
      company: marker.companyId,
      asOf: marker.asOf,
      sourceSha256: marker.sourceSha256,
    },
    simulated: true as const,
  };
}

/** The number of months from `from` to `to` (YYYY-MM), counted, not capped. */
export function monthSpan(from: string, to: string): number {
  return (
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    Number(to.slice(5, 7)) -
    Number(from.slice(5, 7)) +
    1
  );
}

export const MAX_COMPARE_MONTHS = 24;

/** The months from..to, at most MAX_COMPARE_MONTHS; null when longer. */
export function compareMonths(from: string, to: string): string[] | null {
  const n = monthSpan(from, to);
  if (n < 1 || n > MAX_COMPARE_MONTHS) return null;
  return monthsOf(`${from}-01`, `${to}-01`);
}

/**
 * One chart for both sides: the books' accounts, and an account only a copy
 * has, from that copy (none today: a copy posts journal entries only).
 */
export function mergeAccounts(
  books: Map<string, AccountInfo>,
  ...copies: Map<string, AccountInfo>[]
): Map<string, AccountInfo> {
  const out = new Map(books);
  for (const c of copies)
    for (const [name, a] of c) if (!out.has(name)) out.set(name, a);
  return out;
}

/** Budget lines (already narrowed by cost centre and project) by account. */
export function budgetFigures(
  lines: { account: string; period: string; amount: Units }[]
): Figures {
  const out: Figures = new Map();
  for (const l of lines) {
    const m = out.get(l.account) ?? new Map<string, Units>();
    m.set(l.period, (m.get(l.period) ?? ZERO) + l.amount);
    out.set(l.account, m);
  }
  return out;
}

/** A compare row: varianceRows' row with the two sides named. */
export interface CompareRow extends Omit<VarianceRow, 'cells'> {
  cells: { period: string; whatIf: Units; other: Units }[];
}

/**
 * The copy (`whatIf`) against the other side, in varianceRows' tree: the
 * other side takes the budget's place, the copy the actual's.
 */
export function compareRows(
  accounts: Map<string, AccountInfo>,
  months: string[],
  whatIf: Figures,
  other: Figures,
  within: string | null
): CompareRow[] {
  return varianceRows(accounts, months, other, whatIf, within).map((r) => ({
    ...r,
    cells: r.cells.map((c) => ({
      period: c.period,
      whatIf: c.actual,
      other: c.budget,
    })),
  }));
}

/**
 * Income − expense per month for a side, from its leaf figures, within an
 * account's subtree when given (as the rows are).
 */
export function profitOf(
  accounts: Map<string, AccountInfo>,
  months: string[],
  figures: Figures,
  within: string | null
): Map<string, Units> {
  const under = (name: string) => {
    if (!within) return true;
    const seen = new Set<string>();
    let cur: string | null = name;
    while (cur && !seen.has(cur)) {
      if (cur === within) return true;
      seen.add(cur);
      cur = accounts.get(cur)?.parentAccount ?? null;
    }
    return false;
  };
  const out = new Map(months.map((m) => [m, ZERO]));
  for (const [name, byMonth] of figures) {
    const a = accounts.get(name);
    if (!a || !under(name)) continue;
    const sign =
      a.rootType === 'Income' ? 1n : a.rootType === 'Expense' ? -1n : 0n;
    if (sign === 0n) continue;
    for (const m of months)
      out.set(m, out.get(m)! + sign * (byMonth.get(m) ?? ZERO));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* promote_whatif's lines                                              */
/* ------------------------------------------------------------------ */

const SEP = '\u0000';

/** A promotion's line key: account, cost centre, project. */
export function lineKey(
  account: string,
  costCenter: string | null,
  project: string | null
): string {
  return [account, costCenter ?? '', project ?? ''].join(SEP);
}

function splitKey(key: string) {
  const [account, costCenter, project] = key.split(SEP);
  return {
    account,
    costCenter: costCenter || null,
    project: project || null,
  };
}

export type PromoteAccounts = 'profitAndLoss' | 'all';

export const PL_ROOTS = ['Income', 'Expense'];
export const ALL_ROOTS = ['Income', 'Expense', 'Asset', 'Liability', 'Equity'];

/**
 * The key a ledger row of the copy is grouped by: the account; with
 * `byDimension`, also its cost centre and project, on income and expense
 * accounts only (a budget line takes them only there, as ledger rows do).
 */
export function promoteKeyOf(
  accounts: Map<string, AccountInfo>,
  byDimension: boolean
) {
  return (row: {
    account: string;
    costCenter: string | null;
    project: string | null;
  }): string => {
    const rootType = accounts.get(row.account)?.rootType;
    return byDimension && (rootType === 'Income' || rootType === 'Expense')
      ? lineKey(row.account, row.costCenter, row.project)
      : lineKey(row.account, null, null);
  };
}

/** Why a key's figures can't be a line in the books' budget. */
export type LeftReason =
  | 'account_not_in_books'
  | 'posted_on_group'
  | 'account_disabled'
  | 'account_other_currency'
  | 'cost_centre_not_in_books'
  | 'cost_centre_is_group'
  | 'project_not_in_books';

export const LEFT_WORDS: Record<LeftReason, string> = {
  account_not_in_books: 'the books have no such account',
  posted_on_group:
    'posted on a group account (older books); a budget line takes a leaf account',
  account_disabled:
    'the account is disabled in the books; a budget line takes an enabled account',
  account_other_currency:
    "the account is in another currency; budgets are in the company's currency",
  cost_centre_not_in_books: 'the books have no such cost centre',
  cost_centre_is_group:
    'the cost centre is a group in the books; a budget line takes a leaf centre',
  project_not_in_books: 'the books have no such project',
};

export interface PromoteBooks {
  accounts: Map<string, AccountInfo>;
  currency: string;
  costCenters: Map<string, { isGroup: boolean }>;
  projects: Set<string>;
  decimals: number;
}

export interface PromoteLine {
  account: string;
  costCenter: string | null;
  project: string | null;
  period: string;
  amount: Units;
}

export interface LeftEntry {
  account: string;
  costCenter: string | null;
  project: string | null;
  rootType: string;
  reason: LeftReason;
  /** The year's net movement set aside (0 when its months cancel out). */
  year: Units;
  /** Each month with ledger rows, its net movement. */
  months: { period: string; amount: Units }[];
}

export interface RootTotal {
  rootType: string;
  /** The copy's figures in scope. */
  copy: Units;
  /** In the draft's lines. */
  promoted: Units;
  /** Set aside (`left`). */
  left: Units;
  /** promoted − (copy − left): what rounding to the minor unit moved. */
  rounding: Units;
}

export interface Promotion {
  lines: PromoteLine[];
  left: LeftEntry[];
  /** Months with ledger rows that net to exactly 0: no line (a budget's 0). */
  zeroMonths: {
    account: string;
    costCenter: string | null;
    project: string | null;
    period: string;
  }[];
  /** Sums finer than the minor unit, rounded half away from zero. */
  rounded: {
    account: string;
    costCenter: string | null;
    project: string | null;
    period: string;
    from: Units;
    to: Units;
  }[];
  totals: RootTotal[];
}

/** Half away from zero, to a multiple of `unit`. */
export function roundToUnit(amount: Units, unit: bigint): Units {
  const r = amount % unit;
  if (r === ZERO) return amount;
  const size = r < ZERO ? -r : r;
  const down = amount - r;
  if (size * 2n >= unit) return down + (amount < ZERO ? -unit : unit);
  return down;
}

/**
 * The draft's lines from the copy's movements (keyed by promoteKeyOf), for
 * `months`, against the books' chart: income and expense (`profitAndLoss`)
 * or every root type (`all`). A key whose account, cost centre or project
 * can't take a line in the books is set aside in `left` with its reason
 * and figures, never dropped; months netting to exactly 0 are listed in
 * `zeroMonths` and give no line.
 */
export function promoteLines(
  movements: Figures,
  copyAccounts: Map<string, AccountInfo>,
  books: PromoteBooks,
  months: string[],
  scope: PromoteAccounts
): Promotion {
  const roots = scope === 'all' ? ALL_ROOTS : PL_ROOTS;
  const unit = 10n ** BigInt(SCALE - books.decimals);
  const lines: PromoteLine[] = [];
  const left: LeftEntry[] = [];
  const zeroMonths: Promotion['zeroMonths'] = [];
  const rounded: Promotion['rounded'] = [];
  const totals = new Map<string, RootTotal>(
    roots.map((r) => [
      r,
      { rootType: r, copy: ZERO, promoted: ZERO, left: ZERO, rounding: ZERO },
    ])
  );
  const reasonOf = (
    k: ReturnType<typeof splitKey>,
    acc: AccountInfo | undefined
  ): LeftReason | null => {
    if (!acc) return 'account_not_in_books';
    if (acc.isGroup) return 'posted_on_group';
    if (acc.disabled) return 'account_disabled';
    if (acc.currency && acc.currency !== books.currency)
      return 'account_other_currency';
    if (k.costCenter) {
      const c = books.costCenters.get(k.costCenter);
      if (!c) return 'cost_centre_not_in_books';
      if (c.isGroup) return 'cost_centre_is_group';
    }
    if (k.project && !books.projects.has(k.project))
      return 'project_not_in_books';
    return null;
  };
  for (const key of [...movements.keys()].sort()) {
    const k = splitKey(key);
    const acc = books.accounts.get(k.account);
    const rootType = acc?.rootType ?? copyAccounts.get(k.account)?.rootType;
    if (!rootType || !roots.includes(rootType)) continue;
    const byMonth = movements.get(key)!;
    const inMonths = months.filter((m) => byMonth.has(m));
    if (!inMonths.length) continue;
    const total = totals.get(rootType)!;
    const reason = reasonOf(k, acc);
    if (reason) {
      const ms = inMonths.map((m) => ({ period: m, amount: byMonth.get(m)! }));
      const year = ms.reduce((s, x) => s + x.amount, ZERO);
      left.push({ ...k, rootType, reason, year, months: ms });
      total.copy += year;
      total.left += year;
      continue;
    }
    for (const m of inMonths) {
      const amount = byMonth.get(m)!;
      total.copy += amount;
      if (amount === ZERO) {
        zeroMonths.push({ ...k, period: m });
        continue;
      }
      const to = roundToUnit(amount, unit);
      if (to !== amount) rounded.push({ ...k, period: m, from: amount, to });
      total.promoted += to;
      if (to === ZERO) continue;
      lines.push({ ...k, period: m, amount: to });
    }
  }
  for (const t of totals.values()) t.rounding = t.promoted - (t.copy - t.left);
  return { lines, left, zeroMonths, rounded, totals: [...totals.values()] };
}
