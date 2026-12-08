/**
 * #43 budgets (tools-dev, master 6162dbd6; names compare ignoring case
 * since b10bad36), read-only for the page. No Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 *
 * - `GET /api/view/budgets?name`: the budgets (name, fiscal year, counts);
 *   with `name`, one with its lines and its history (each change: kind,
 *   the budget before and after, who, when, why).
 * - `GET /api/view/budget-variance?budget&fromPeriod&toPeriod&account&cumulative&format`:
 *   per account and month the budget, the actual and the variance
 *   (actual − budget), groups summed up the tree, each row's range total.
 *
 * A budget is set only through the agent's `set_budget`, never here.
 */
import { toUnits, unitsToString } from './money';

export interface BudgetSummary {
  name: string;
  fromDate: string;
  toDate: string;
  description: string | null;
  lineCount: number;
  accountCount: number;
}

export interface BudgetLine {
  account: string;
  /** #93: the line's cost centre and project (null: none). */
  costCenter?: string | null;
  project?: string | null;
  period: string;
  amount: string;
}

/** A budget as `set_budget` stores it (and as a change's before/after). */
export interface BudgetContent {
  name: string;
  fromDate: string;
  toDate: string;
  description: string | null;
  lines: BudgetLine[];
}

export interface BudgetChange {
  auditRecord: string;
  tool: string;
  kind: string;
  before: BudgetContent | null;
  after: BudgetContent | null;
  note: string | null;
  at: string | null;
  agentId: string | null;
  reason: string | null;
}

export interface BudgetDetail extends BudgetContent {
  history: BudgetChange[];
}

export interface VariancePeriod {
  period: string;
  budget: string;
  actual: string;
  variance: string;
  cumulativeBudget?: string;
  cumulativeActual?: string;
  cumulativeVariance?: string;
}

export interface VarianceRow {
  account: string;
  /**
   * lead r51 (tools-dev, master adb98277): rows posted on a group account
   * itself, as their own row first under the group (`account` the group,
   * `isGroup` false, budget 0), so the variance ties to the P&L.
   */
  postedOnGroup?: boolean;
  accountNumber: string | null;
  rootType: string;
  isGroup: boolean;
  disabled: boolean;
  parentAccount: string | null;
  level: number;
  periods: VariancePeriod[];
  total: { budget: string; actual: string; variance: string };
}

export interface BudgetVariance {
  budget: string;
  fromPeriod: string;
  toPeriod: string;
  currency: string;
  note: string;
  rows: VarianceRow[];
  csv?: string;
}

/** The budgets by fiscal year, the latest year first, names in order. */
export function budgetsByYear(
  budgets: BudgetSummary[]
): { fromDate: string; toDate: string; budgets: BudgetSummary[] }[] {
  const years = new Map<
    string,
    { fromDate: string; toDate: string; budgets: BudgetSummary[] }
  >();
  for (const b of budgets) {
    const key = `${b.fromDate}..${b.toDate}`;
    const y = years.get(key) ?? {
      fromDate: b.fromDate,
      toDate: b.toDate,
      budgets: [],
    };
    y.budgets.push(b);
    years.set(key, y);
  }
  return [...years.values()]
    .sort((a, b) =>
      a.fromDate === b.fromDate
        ? b.toDate.localeCompare(a.toDate)
        : b.fromDate.localeCompare(a.fromDate)
    )
    .map((y) => ({
      ...y,
      budgets: [...y.budgets].sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

/**
 * The budget a page shows: the one the address names (the view finds it
 * whatever the case), else the first of the latest fiscal year; null
 * without budgets.
 */
export function chosenBudget(
  budgets: BudgetSummary[],
  asked: string
): string | null {
  if (asked) return asked;
  return budgetsByYear(budgets)[0]?.budgets[0]?.name ?? null;
}

/** The months of a budget, YYYY-MM, from the calendar fields (never a Date). */
export function budgetMonths(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  let y = Number(fromDate.slice(0, 4));
  let m = Number(fromDate.slice(5, 7));
  const end = toDate.slice(0, 7);
  if (!y || !m || !end) return out;
  for (;;) {
    const p = `${y}-${String(m).padStart(2, '0')}`;
    out.push(p);
    if (p >= end || out.length >= 24) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export const ROOT_TYPES = [
  'Income',
  'Expense',
  'Asset',
  'Liability',
  'Equity',
] as const;
const BALANCE_SHEET = new Set(['Asset', 'Liability', 'Equity']);

/** A balance sheet account: its actual is the movement, not the balance. */
export const isBalanceSheet = (rootType: string) => BALANCE_SHEET.has(rootType);

/** Which of the three a month's cells show. */
export const FIGURES = ['variance', 'actual', 'budget'] as const;
export type Figure = typeof FIGURES[number];

/** A month's figure, its running figure with `cumulative`. */
export function cellOf(
  p: VariancePeriod,
  figure: Figure,
  cumulative: boolean
): string {
  if (cumulative) {
    const k =
      figure === 'budget'
        ? 'cumulativeBudget'
        : figure === 'actual'
        ? 'cumulativeActual'
        : 'cumulativeVariance';
    return p[k] ?? p[figure];
  }
  return p[figure];
}

/**
 * The words for a variance as the view gives it (actual − budget): above
 * zero "over budget", below "under budget", zero "on budget". The amount is
 * its size; the sign stays the view's (shown in the figure itself).
 */
export function varianceWords(variance: string): {
  key: 'budgets.over' | 'budgets.under' | 'budgets.on';
  amount: string;
} {
  const u = toUnits(variance) ?? 0n;
  if (u === 0n) return { key: 'budgets.on', amount: unitsToString(0n) };
  return {
    key: u > 0n ? 'budgets.over' : 'budgets.under',
    amount: unitsToString(u < 0n ? -u : u),
  };
}

/**
 * A row's key: the group and its own row share `account` (lead r51), so
 * the own row is told apart by `postedOnGroup`.
 */
export const rowKey = (r: { account: string; postedOnGroup?: boolean }) =>
  r.postedOnGroup ? `${r.account}\u0000own` : r.account;

/** The rows in sections by root type, in the view's order. */
export function rowSections(
  rows: VarianceRow[]
): { rootType: string; rows: VarianceRow[] }[] {
  const out: { rootType: string; rows: VarianceRow[] }[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.rootType === r.rootType) last.rows.push(r);
    else out.push({ rootType: r.rootType, rows: [r] });
  }
  return out;
}

export interface LineChange {
  account: string;
  /** The account's year total before and after (null: no lines then). */
  before: string | null;
  after: string | null;
  /** Months whose amount changed, added or removed. */
  months: string[];
}

/**
 * What a change did, per account: the totals before and after and the
 * months that moved; and whether the dates or the description changed.
 */
export function budgetChangeSummary(c: {
  before: BudgetContent | null;
  after: BudgetContent | null;
}): {
  lines: LineChange[];
  dates: boolean;
  description: boolean;
} {
  const index = (b: BudgetContent | null) => {
    const m = new Map<string, Map<string, bigint>>();
    for (const l of b?.lines ?? []) {
      const by = m.get(l.account) ?? new Map<string, bigint>();
      by.set(l.period, (by.get(l.period) ?? 0n) + (toUnits(l.amount) ?? 0n));
      m.set(l.account, by);
    }
    return m;
  };
  const before = index(c.before);
  const after = index(c.after);
  const accounts = [...new Set([...before.keys(), ...after.keys()])].sort(
    (a, b) => a.localeCompare(b)
  );
  const sum = (m?: Map<string, bigint>) =>
    m ? unitsToString([...m.values()].reduce((a, v) => a + v, 0n)) : null;
  const lines: LineChange[] = [];
  for (const account of accounts) {
    const b = before.get(account);
    const a = after.get(account);
    const periods = [
      ...new Set([...(b?.keys() ?? []), ...(a?.keys() ?? [])]),
    ].sort();
    const months = periods.filter((p) => b?.get(p) !== a?.get(p));
    if (!months.length) continue;
    lines.push({ account, before: sum(b), after: sum(a), months });
  }
  return {
    lines,
    dates: Boolean(
      c.before &&
        c.after &&
        (c.before.fromDate !== c.after.fromDate ||
          c.before.toDate !== c.after.toDate)
    ),
    description: Boolean(
      c.before &&
        c.after &&
        (c.before.description ?? null) !== (c.after.description ?? null)
    ),
  };
}

/** The CSV's file name: the budget's months and the subtree, if any. */
export function budgetCsvName(v: {
  budget: string;
  fromPeriod: string;
  toPeriod: string;
  account?: string | null;
  cumulative?: boolean;
  /** #93: the cost centre or project filtered on, if any. */
  dimension?: string | null;
}): string {
  const safe = (s: string) =>
    s
      .normalize('NFC')
      .replace(/[\\/:*?"<>|\s]+/g, '-')
      .replace(/^-+|-+$/g, '');
  return [
    'budget',
    safe(v.budget),
    v.fromPeriod,
    v.toPeriod,
    v.account ? safe(v.account) : '',
    v.dimension ? safe(v.dimension) : '',
    v.cumulative ? 'cumulative' : '',
  ]
    .filter(Boolean)
    .join('-')
    .concat('.csv');
}

/** The last day of a YYYY-MM month, YYYY-MM-DD. */
export function monthEnd(period: string): string {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(d).padStart(2, '0')}`;
}

/**
 * The running figures from the first month shown, as `get_budget_variance`
 * gives them with `cumulative`: exact (bigint) sums of the view's own month
 * figures. The page asks the view for them (`cumulative=true`, tools-dev's
 * fix, lead r51); this stays as the suite's cross-check of the view.
 */
export function withRunning(v: BudgetVariance): BudgetVariance {
  return {
    ...v,
    rows: v.rows.map((r) => {
      let b = 0n;
      let a = 0n;
      return {
        ...r,
        periods: r.periods.map((p) => {
          b += toUnits(p.budget) ?? 0n;
          a += toUnits(p.actual) ?? 0n;
          return {
            ...p,
            cumulativeBudget: unitsToString(b),
            cumulativeActual: unitsToString(a),
            cumulativeVariance: unitsToString(a - b),
          };
        }),
      };
    }),
  };
}
