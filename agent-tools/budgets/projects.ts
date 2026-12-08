/**
 * #93: projects compared (plan team/task/93/PLAN-v1.md; lead's decisions in
 * team/task/93/brief.md).
 *
 * A project's budget and actual are for the whole project, whatever the
 * dates: an event's costs often start in the fiscal year before it.
 *
 * - actual: every live ledger row (reverted = false) tagged with the
 *   project, on an income or expense account, any date, in the account's
 *   direction (income credit − debit, expense debit − credit). Closing
 *   entries are left out, as the P&L leaves them out.
 * - budget: every budget line naming the project, whatever its budget,
 *   fiscal year or month (the budget's period only files the line).
 *
 * Per account (income, then expense, each in chart order; then each
 * section's total and the net = income − expense), for each project in
 * the order given: budget (null: no line names that account and project),
 * actual, actual as % of budget, and the change in actual from the previous
 * project in the list (amount and %).
 *
 * Nothing here writes: a budget is not a posting.
 */
import { Fyo } from 'fyo';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { parseUnits, Units, ZERO } from '../decimal';
import { csvLine } from '../tools/vnReports';
import {
  AccountInfo,
  BUDGET_LINE,
  direction,
  loadAccounts,
  show,
} from './budgets';

export interface ProjectChange {
  /** actual − the previous project's actual. */
  amount: string;
  /** amount ÷ |previous actual| × 100, one decimal; null when that is 0. */
  percent: string | null;
}

export interface ProjectFigures {
  project: string;
  /** null: no budget line names this account (or section) and project. */
  budget: string | null;
  actual: string;
  /** actual ÷ budget × 100, one decimal; null without a budget or at 0. */
  percentOfBudget: string | null;
  /** null for the first project in the list. */
  change: ProjectChange | null;
}

export interface ProjectComparisonRow {
  account: string;
  accountNumber: string | null;
  rootType: string;
  /** Rows posted on a group account itself (older books). */
  postedOnGroup: boolean;
  projects: ProjectFigures[];
}

export interface ProjectComparisonSection {
  accounts: ProjectComparisonRow[];
  total: { projects: ProjectFigures[] };
}

/** v2 (lead): the budgets one project's lines were summed from. */
export interface ProjectBudgets {
  project: string;
  budgets: { name: string; fromDate: string; toDate: string }[];
}

/** A budget's fiscal year in words: "2024", or "2024–2025" across two. */
export function budgetYear(b: { fromDate: string; toDate: string }): string {
  const from = b.fromDate.slice(0, 4);
  const to = b.toDate.slice(0, 4);
  return from === to ? from : `${from}–${to}`;
}

export interface ProjectComparison {
  projects: string[];
  currency: string;
  /** The budgets whose lines were counted, by name (all projects). */
  budgets: string[];
  /** v2: per project, in order, the budgets its lines were summed from. */
  budgetsByProject: ProjectBudgets[];
  /**
   * v2 (S2-1): budgets of overlapping years naming a listed project in
   * common, and the one of each that was counted (`budgets` chose it).
   */
  overlaps: {
    projects: string[];
    budgets: { name: string; fromDate: string; toDate: string }[];
    counted: string;
  }[];
  note: string;
  income: ProjectComparisonSection;
  expense: ProjectComparisonSection;
  /** income − expense. */
  net: { projects: ProjectFigures[] };
  csv?: string;
}

export const COMPARISON_NOTE =
  "A project's budget and actual are for the whole project, whatever the dates (budgetsByProject names the budgets summed for each): actual is every posted ledger row tagged with the project on an income or expense account (closing entries left out), in the account's own direction (income credit − debit, expense debit − credit); budget is every budget line naming the project, whatever its budget, fiscal year or month. budget null: no budget. percentOfBudget = actual ÷ budget × 100 and change.percent = change ÷ |previous actual| × 100, one decimal, rounded half away from zero; null when the divisor is 0. change compares each project with the one before it in the list. A section's total budget sums the accounts that have one, while its actual counts every account, so an unbudgeted cost raises the total's percentOfBudget; the net's budget counts a section with no budget as 0.";

/** a ÷ b × 100 at one decimal, half away from zero; null when b is 0. */
export function percentOf(a: Units, b: Units): string | null {
  if (b === ZERO) return null;
  const negative = a < ZERO !== b < ZERO && a !== ZERO;
  const n = (a < ZERO ? -a : a) * 1000n;
  const d = b < ZERO ? -b : b;
  const tenths = (2n * n + d) / (2n * d);
  return `${negative && tenths !== 0n ? '-' : ''}${tenths / 10n}.${
    tenths % 10n
  }`;
}

/** Per account and project: units, or absent. */
type Sums = Map<string, Map<string, Units>>;

const addTo = (m: Sums, account: string, project: string, u: Units) => {
  const by = m.get(account) ?? new Map<string, Units>();
  by.set(project, (by.get(project) ?? ZERO) + u);
  m.set(account, by);
};

/** The live ledger's actuals per account and project (income and expense). */
export async function projectActuals(
  fyo: Fyo,
  accounts: Map<string, AccountInfo>,
  projects: string[]
): Promise<Sums> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName', 'project'],
    filters: { reverted: false, project: ['in', projects] },
  })) as Record<string, unknown>[];
  const closing = await closingEntryNamesForStatements(fyo);
  const out: Sums = new Map();
  for (const r of rows) {
    const acc = accounts.get(r.account as string);
    if (!acc || (acc.rootType !== 'Income' && acc.rootType !== 'Expense'))
      continue;
    if (closing.has(r.referenceName as string)) continue;
    const net =
      (parseUnits(String(r.debit ?? '0')) ?? ZERO) -
      (parseUnits(String(r.credit ?? '0')) ?? ZERO);
    addTo(out, acc.name, r.project as string, net * direction(acc.rootType));
  }
  return out;
}

export interface ProjectBudgetLine {
  budget: string;
  account: string;
  project: string;
  amount: Units;
}

/** Every budget line naming one of the projects, with its budget. */
export async function projectBudgetLines(
  fyo: Fyo,
  projects: string[]
): Promise<ProjectBudgetLine[]> {
  const rows = (await fyo.db.getAllRaw(BUDGET_LINE, {
    fields: ['parent', 'account', 'project', 'amount'],
    filters: { project: ['in', projects] },
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    budget: r.parent as string,
    account: r.account as string,
    project: r.project as string,
    amount: parseUnits(String(r.amount ?? '0')) ?? ZERO,
  }));
}

/** The comparison from loaded sums (pure: no database). */
export function compareProjects(args: {
  projects: string[];
  accounts: Map<string, AccountInfo>;
  budget: Sums;
  actual: Sums;
  decimals: number;
}): Pick<ProjectComparison, 'income' | 'expense' | 'net'> {
  const { projects, accounts, budget, actual, decimals } = args;
  const v = (u: Units) => show(u, decimals);
  const pathOf = (name: string): string[] => {
    const out: string[] = [];
    let cur: string | null = name;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      out.unshift(cur);
      cur = accounts.get(cur)?.parentAccount ?? null;
    }
    return out;
  };
  /** One project's figures in a list: budget, actual, %, change. */
  const figures = (
    cells: { budget: Units | null; actual: Units }[]
  ): ProjectFigures[] =>
    cells.map((c, i) => {
      const prev = i > 0 ? cells[i - 1].actual : null;
      const prevAbs = prev !== null && prev < ZERO ? -prev : prev;
      return {
        project: projects[i],
        budget: c.budget === null ? null : v(c.budget),
        actual: v(c.actual),
        percentOfBudget:
          c.budget === null ? null : percentOf(c.actual, c.budget),
        change:
          prev === null
            ? null
            : {
                amount: v(c.actual - prev),
                percent: percentOf(c.actual - prev, prevAbs as Units),
              },
      };
    });
  const section = (
    rootType: 'Income' | 'Expense'
  ): {
    out: ProjectComparisonSection;
    cells: { budget: Units | null; actual: Units }[];
  } => {
    const names = [...new Set([...budget.keys(), ...actual.keys()])]
      .filter((n) => accounts.get(n)?.rootType === rootType)
      .filter((n) =>
        projects.some(
          (p) =>
            budget.get(n)?.has(p) || (actual.get(n)?.get(p) ?? ZERO) !== ZERO
        )
      )
      .sort((a, b) => {
        const ka = pathOf(a).join('\u0000');
        const kb = pathOf(b).join('\u0000');
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    const totals = projects.map(() => ({
      budget: null as Units | null,
      actual: ZERO,
    }));
    const rows = names.map((name) => {
      const acc = accounts.get(name)!;
      const cells = projects.map((p, i) => {
        const b = budget.get(name)?.get(p);
        const a = actual.get(name)?.get(p) ?? ZERO;
        if (b !== undefined) totals[i].budget = (totals[i].budget ?? ZERO) + b;
        totals[i].actual += a;
        return { budget: b ?? null, actual: a };
      });
      return {
        account: name,
        accountNumber: acc.accountNumber,
        rootType,
        postedOnGroup: acc.isGroup,
        projects: figures(cells),
      };
    });
    return {
      out: { accounts: rows, total: { projects: figures(totals) } },
      cells: totals,
    };
  };
  const income = section('Income');
  const expense = section('Expense');
  const net = projects.map((_, i) => {
    const bi = income.cells[i].budget;
    const be = expense.cells[i].budget;
    return {
      budget: bi === null && be === null ? null : (bi ?? ZERO) - (be ?? ZERO),
      actual: income.cells[i].actual - expense.cells[i].actual,
    };
  });
  return {
    income: income.out,
    expense: expense.out,
    net: { projects: figures(net) },
  };
}

/**
 * The comparison's CSV: one row per account (or total) and project. v2
 * (lead): the total and net rows name, in `budgets`, the budgets the
 * project's lines were summed from, each with its year ("Events 2024
 * (2024) + Events 2025 (2025)"); their `account` reads "Total income",
 * "Total expense" or "Net".
 */
export function comparisonCsv(
  c: Pick<ProjectComparison, 'income' | 'expense' | 'net'>,
  budgetsByProject: ProjectBudgets[] = []
): string {
  const named = new Map(
    budgetsByProject.map((p) => [
      p.project,
      p.budgets.map((b) => `${b.name} (${budgetYear(b)})`).join(' + '),
    ])
  );
  const header = [
    'section',
    'account',
    'accountNumber',
    'kind',
    'project',
    'budget',
    'actual',
    'percentOfBudget',
    'changeAmount',
    'changePercent',
    'budgets',
  ];
  const line = (
    section: string,
    account: string,
    accountNumber: string | null,
    kind: string,
    f: ProjectFigures
  ) =>
    csvLine([
      section,
      account,
      accountNumber,
      kind,
      f.project,
      f.budget,
      f.actual,
      f.percentOfBudget,
      f.change?.amount,
      f.change?.percent,
      kind === 'account' ? null : named.get(f.project) ?? '',
    ]);
  const out = [csvLine(header)];
  for (const key of ['income', 'expense'] as const) {
    for (const r of c[key].accounts)
      for (const f of r.projects)
        out.push(line(key, r.account, r.accountNumber, 'account', f));
    for (const f of c[key].total.projects)
      out.push(
        line(
          key,
          key === 'income' ? 'Total income' : 'Total expense',
          null,
          'total',
          f
        )
      );
  }
  for (const f of c.net.projects) out.push(line('net', 'Net', null, 'net', f));
  return `${out.join('\n')}\n`;
}

export { loadAccounts };
