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
  note: string;
  income: ProjectComparisonSection;
  expense: ProjectComparisonSection;
  net: { projects: ProjectFigures[] };
  csv?: string;
}

/** The view's refusal of overlapping budgets (409, field `budgets`). */
export interface BudgetsConflict {
  project: string;
  budgets: string[];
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

/** A percentage string (one decimal) as the language writes it: "101.6%". */
export const percentText = (
  p: string | null,
  lang: Lang = 'en'
): string | null => (p === null ? null : `${formatAmount(p, 1, lang)}%`);

/** A change's percentage with its sign: "+20.0%", "-4.5%", "0.0%". */
export function changePercentText(
  p: string | null,
  lang: Lang = 'en'
): string | null {
  if (p === null) return null;
  const text = percentText(p, lang)!;
  return p.startsWith('-') || /^0(\.0+)?$/.test(p) ? text : `+${text}`;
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

/** A project's budgets as the footnote names them: "Events 2024 (2024), …". */
export const budgetsText = (p: ProjectBudgets): string =>
  p.budgets.map((b) => `${b.name} (${budgetYear(b)})`).join(', ');

/**
 * The budgets ticked when the view refuses overlapping budgets (verifier
 * v1 note 1): those counted so far (the address's, else every budget),
 * less the two that overlap, so the reader picks one of them and a
 * project's other years' budgets don't drop out unseen.
 */
export function defaultTicked(
  all: string[],
  chosen: string[],
  conflict: BudgetsConflict
): string[] {
  return (chosen.length ? chosen : all).filter(
    (b) => !conflict.budgets.includes(b)
  );
}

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
  return {
    project: d.project,
    budgets: d.budgets.filter((b): b is string => typeof b === 'string'),
  };
}
