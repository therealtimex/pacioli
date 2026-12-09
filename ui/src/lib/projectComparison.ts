/**
 * #93 projects compared, read-only for the page (ProjectComparison.vue). No
 * Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts, the #93 test).
 *
 * `GET /api/view/project-comparison?projects&budgets&format`, as the agent's
 * `get_project_comparison`: per income and expense account, each project's
 * budget (null: no budget), actual, actual as % of budget and the change
 * from the previous project; each section's total and the net. The page
 * shows the view's figures as they come, so the page and the tool agree.
 */
import type { Lang } from './i18n';
import { formatAmount } from './money';

export interface ProjectChange {
  amount: string;
  percent: string | null;
}

export interface ProjectFigures {
  project: string;
  budget: string | null;
  actual: string;
  percentOfBudget: string | null;
  change: ProjectChange | null;
}

export interface ProjectComparisonRow {
  account: string;
  accountNumber: string | null;
  rootType: string;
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

export interface ProjectComparison {
  projects: string[];
  currency: string;
  budgets: string[];
  budgetsByProject: ProjectBudgets[];
  overlaps: Overlap[];
  note: string;
  income: ProjectComparisonSection;
  expense: ProjectComparisonSection;
  net: { projects: ProjectFigures[] };
  csv?: string;
}

/** v4: the budgets of overlapping years naming one project (or several
 * projects overlapping in the same budgets); one of them counts for them. */
export interface Overlap {
  projects: string[];
  budgets: { name: string; fromDate: string; toDate: string }[];
  /** In an answer: the one of them that was counted. */
  counted?: string;
}

/** The view's refusal of overlapping budgets (409, field `budgets`). */
export interface BudgetsConflict {
  project: string;
  budgets: string[];
  /** Every overlap, each to choose one budget of. */
  overlaps: Overlap[];
}

/** At most this many projects side by side (the tool's limit). */
export const MAX_PROJECTS = 12;

/**
 * The projects in a page's address, in order: `?projects=` repeated (or
 * one), each trimmed, blanks and repeats dropped, at most MAX_PROJECTS.
 */
export function namesFromQuery(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const name = v.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out.slice(0, MAX_PROJECTS);
}

/** The list with one name moved up (-1) or down (+1); unchanged at an end. */
export function moved(list: string[], name: string, by: -1 | 1): string[] {
  const i = list.indexOf(name);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** The view's query: names as a JSON array (a name may hold a comma). */
export function comparisonParams(
  projects: string[],
  budgets: string[],
  format?: 'csv'
): Record<string, string | undefined> {
  return {
    projects: JSON.stringify(projects),
    budgets: budgets.length ? JSON.stringify(budgets) : undefined,
    format,
  };
}

/** A true minus (−) for the hyphen a formatted negative starts with. */
const trueMinus = (text: string) => text.replace(/^-/, '−');

/** A percentage string (one decimal) as the language writes it: "101.6%". */
export const percentText = (
  p: string | null,
  lang: Lang = 'en'
): string | null =>
  p === null ? null : `${trueMinus(formatAmount(p, 1, lang))}%`;

const isZero = (v: string) => /^-?0(\.0+)?$/.test(v);

/** A change's percentage with its sign: "+20.0%", "−4.5%", "0.0%". */
export function changePercentText(
  p: string | null,
  lang: Lang = 'en'
): string | null {
  if (p === null) return null;
  const text = percentText(p, lang)!;
  return p.startsWith('-') || isZero(p) ? text : `+${text}`;
}

/**
 * A budget or actual figure, a negative with a true minus as the change
 * and % columns have it (ui r137, the bookkeeper's v0.4.5 check: the net
 * row read "-1,440.00"): "−1,440.00", "1,440.00". No sign for a positive.
 * `format` writes an amount (the page's amt).
 */
export function amountText(
  value: string,
  format: (v: string) => string
): string {
  return trueMinus(format(value));
}

/**
 * A change's amount with its sign, as the % column has it (S3 2):
 * "+2,000.00", "−500.00", "0.00". `format` writes an amount (the page's amt).
 */
export function signedAmount(
  value: string,
  format: (v: string) => string
): string {
  if (isZero(value)) return format(value.replace(/^-/, ''));
  return value.startsWith('-')
    ? `−${format(value.slice(1))}`
    : `+${format(value)}`;
}

/** A change as one cell (S2-2): "+1,440.00 · +20.0%", or the amount alone. */
export function changeCell(
  change: ProjectChange,
  format: (v: string) => string,
  lang: Lang = 'en'
): string {
  const pct = changePercentText(change.percent, lang);
  const amount = signedAmount(change.amount, format);
  return pct ? `${amount} · ${pct}` : amount;
}

/** Names as the language lists them: "A and B", "A, B and C" (S4). */
export function andList(names: string[], lang: Lang = 'en'): string {
  // Intl.ListFormat is ES2021; the UI's lib setting is older.
  const List = (
    Intl as unknown as {
      ListFormat?: new (lang: string, o: { type: 'conjunction' }) => {
        format(names: string[]): string;
      };
    }
  ).ListFormat;
  try {
    if (List) return new List(lang, { type: 'conjunction' }).format(names);
  } catch {
    /* an unknown language: the plain list below */
  }
  return names.join(', ');
}

/** v3 (S3 1): the table shows, and so opens at its end, from this width. */
export const TABLE_FROM_PX = 640;

/**
 * v3 (S3 1): where the frame opens: at its end (the newest project next to
 * the Account column) wherever the table shows; at its start below.
 */
export const frameStart = (
  viewportWidth: number,
  scrollWidth: number,
  clientWidth: number
): number =>
  viewportWidth >= TABLE_FROM_PX ? Math.max(0, scrollWidth - clientWidth) : 0;

/**
 * v3 (S4 4): the comparison's address from Budgets narrowed to a project:
 * the project, and the budget being read when it is in one of the
 * project's overlaps (so the comparison counts what was just read).
 */
export function compareQuery(
  project: string,
  budget: string | null,
  conflict: BudgetsConflict | null
): { projects: string[]; budgets?: string[] } {
  const inOverlap =
    budget !== null &&
    (conflict?.overlaps ?? []).some((o) =>
      o.budgets.some((b) => b.name === budget)
    );
  return inOverlap
    ? { projects: [project], budgets: [budget] }
    : { projects: [project] };
}

/** The sections in order, with their words' keys. */
export const SECTIONS = ['income', 'expense'] as const;
export type Section = typeof SECTIONS[number];

/** The CSV's file name: the projects compared. */
export function comparisonCsvName(projects: string[]): string {
  const safe = (s: string) =>
    s
      .normalize('NFC')
      .replace(/[\\/:*?"<>|\s,]+/g, '-')
      .replace(/^-+|-+$/g, '');
  return ['projects-compared', ...projects.map(safe)]
    .filter(Boolean)
    .join('-')
    .slice(0, 180)
    .concat('.csv');
}

/** A budget's fiscal year in words: "2024", or "2024–2025" across two. */
export function budgetYear(b: { fromDate: string; toDate: string }): string {
  const from = b.fromDate.slice(0, 4);
  const to = b.toDate.slice(0, 4);
  return from === to ? from : `${from}–${to}`;
}

/** A project's budgets as the footnote names them: "Events 2024 (2024) + …". */
export const budgetsText = (p: ProjectBudgets): string =>
  p.budgets.map((b) => `${b.name} (${budgetYear(b)})`).join(' + ');

/**
 * The overlaps' choices as the address holds them (`budgets`): for each
 * overlap, the budget chosen in it, if exactly one is.
 */
export function picksOf(
  overlaps: Overlap[],
  chosen: string[]
): (string | null)[] {
  return overlaps.map((o) => {
    const picked = o.budgets.filter((b) => chosen.includes(b.name));
    return picked.length === 1 ? picked[0].name : null;
  });
}

/** The `budgets` to ask for: one pick per overlap, the unpicked left out. */
export const budgetsFromPicks = (picks: (string | null)[]): string[] => [
  // v4: one budget can be the pick of two overlaps (a chain), once.
  ...new Set(picks.filter((p): p is string => Boolean(p))),
];

/** The overlapping budgets the view named in a 409, else null. */
export function budgetsConflictOf(details: unknown): BudgetsConflict | null {
  const d = details as Record<string, unknown> | null | undefined;
  if (
    !d ||
    d.field !== 'budgets' ||
    !Array.isArray(d.budgets) ||
    typeof d.project !== 'string'
  )
    return null;
  const budgets = d.budgets.filter((b): b is string => typeof b === 'string');
  const overlaps = (Array.isArray(d.overlaps) ? d.overlaps : [])
    .map((o) => o as Record<string, unknown>)
    .filter((o) => Array.isArray(o.budgets))
    .map((o) => ({
      projects: (Array.isArray(o.projects) ? o.projects : []).filter(
        (p): p is string => typeof p === 'string'
      ),
      budgets: (o.budgets as Record<string, unknown>[])
        .filter((b) => typeof b?.name === 'string')
        .map((b) => ({
          name: b.name as string,
          fromDate: typeof b.fromDate === 'string' ? b.fromDate : '',
          toDate: typeof b.toDate === 'string' ? b.toDate : '',
        })),
    }));
  return {
    project: d.project,
    budgets,
    overlaps: overlaps.length
      ? overlaps
      : [
          {
            projects: [d.project],
            budgets: budgets.map((name) => ({
              name,
              fromDate: '',
              toDate: '',
            })),
          },
        ],
  };
}

const csvCell = (c: string | null | undefined): string => {
  const t = c ?? '';
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/**
 * S4: the page's CSV, the table as it shows it: one row per account (then
 * the totals and the net), per project its budget, actual and % of budget,
 * and from the second its change (amount and %). Figures are the view's
 * exact strings; `words` are the page's column words.
 */
export function sideBySideCsv(
  c: ProjectComparison,
  words: {
    account: string;
    budget: string;
    actual: string;
    percent: string;
    change: (previous: string) => string;
    changePercent: string;
    totalIncome: string;
    totalExpense: string;
    net: string;
    /** v3 (S3 2): the last row's label, "Budgets summed". */
    budgetsSummed: string;
  }
): string {
  const head = [words.account];
  c.projects.forEach((p, i) => {
    head.push(
      `${p} ${words.budget}`,
      `${p} ${words.actual}`,
      `${p} ${words.percent}`
    );
    if (i > 0)
      head.push(
        `${p} ${words.change(c.projects[i - 1])}`,
        `${p} ${words.changePercent}`
      );
  });
  const row = (label: string, figures: ProjectFigures[]) => {
    const cells = [label];
    figures.forEach((f, i) => {
      cells.push(f.budget ?? '', f.actual, f.percentOfBudget ?? '');
      if (i > 0) cells.push(f.change?.amount ?? '', f.change?.percent ?? '');
    });
    return cells.map(csvCell).join(',');
  };
  const out = [head.map(csvCell).join(',')];
  for (const s of SECTIONS) {
    for (const a of c[s].accounts) out.push(row(a.account, a.projects));
    out.push(
      row(
        s === 'income' ? words.totalIncome : words.totalExpense,
        c[s].total.projects
      )
    );
  }
  out.push(row(words.net, c.net.projects));
  // v3 (S3 2): what "budget" means, each project's list in its Budget column.
  const summed = [words.budgetsSummed];
  c.projects.forEach((p, i) => {
    const of = c.budgetsByProject?.find((x) => x.project === p);
    summed.push(of ? budgetsText(of) : '', '', '');
    if (i > 0) summed.push('', '');
  });
  out.push(summed.map(csvCell).join(','));
  return `${out.join('\n')}\n`;
}
