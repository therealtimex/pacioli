/**
 * Issue 120 (task cs1, c2b's D9): Singapore's three Form C-S account lists
 * in Settings' Tax group. What each list may hold, which accounts another
 * list already holds, and the save's refusals in the owner's words. The
 * server's checks (agent-tools/sgCitChoices.ts, checkedSgCitLists) decide;
 * this only keeps the owner from choices it would refuse.
 *
 * - Non-deductible: expense accounts, not Tax Expenses, not under it, not a
 *   group that takes it in (item 1 already adds it back).
 * - Non-taxable and separate-source: income accounts, not Direct Income,
 *   not under it, not a group that takes it in (the trade's revenue).
 * - An account is in one list only: an account, a group above it or one
 *   under it in another list holds it.
 */
import { ApiError } from './api';

export type SgCitList =
  | 'nonDeductibleAccounts'
  | 'nonTaxableAccounts'
  | 'separateSourceAccounts';
export const SG_CIT_LISTS: SgCitList[] = [
  'nonDeductibleAccounts',
  'nonTaxableAccounts',
  'separateSourceAccounts',
];
/** The words' own key per list (settings.sgCit.<part>.<short>). */
export const SG_CIT_SHORT: Record<SgCitList, string> = {
  nonDeductibleAccounts: 'nonDeductible',
  nonTaxableAccounts: 'nonTaxable',
  separateSourceAccounts: 'separateSource',
};
export const TAX_GROUP = 'Tax Expenses';
export const REVENUE_GROUP = 'Direct Income';

export type SgCitLists = Record<SgCitList, string[]>;

/** A chart account as /api/view/accounts gives it. */
export interface SgChartAccount {
  name: string;
  accountNumber?: string | null;
  rootType: string;
  parentAccount?: string | null;
  isGroup?: boolean;
  level: number;
  disabled?: boolean;
}

/** The accounts above `name`, nearest first. */
export function ancestorsOf(chart: SgChartAccount[], name: string): string[] {
  const parent = new Map(chart.map((a) => [a.name, a.parentAccount ?? null]));
  const out: string[] = [];
  let at = parent.get(name) ?? null;
  while (at && !out.includes(at)) {
    out.push(at);
    at = parent.get(at) ?? null;
  }
  return out;
}

/** The same account, or one above or under the other. */
export function related(
  chart: SgChartAccount[],
  a: string,
  b: string
): boolean {
  return (
    a === b ||
    ancestorsOf(chart, a).includes(b) ||
    ancestorsOf(chart, b).includes(a)
  );
}

/**
 * The accounts a list may hold, in the chart's order. Disabled ones too
 * (task a5l, cs1 FU 4, Product/UX a5l Q5): an account disabled after the
 * year still holds that year's entries, and Form C-S counts them, so the
 * owner can list it; the row marks it.
 */
export function pickable(
  chart: SgChartAccount[],
  list: SgCitList
): SgChartAccount[] {
  const income = list !== 'nonDeductibleAccounts';
  const root = income ? 'Income' : 'Expense';
  const barred = income ? REVENUE_GROUP : TAX_GROUP;
  const hasBarred = chart.some((a) => a.name === barred);
  return chart.filter(
    (a) => a.rootType === root && !(hasBarred && related(chart, a.name, barred))
  );
}

/** The other list that holds `name` (it, a group above, one under), or null. */
export function heldElsewhere(
  chart: SgChartAccount[],
  lists: SgCitLists,
  list: SgCitList,
  name: string
): SgCitList | null {
  for (const other of SG_CIT_LISTS) {
    if (other === list) continue;
    if (lists[other].some((n) => related(chart, n, name))) return other;
  }
  return null;
}

/** Names a list holds that its box doesn't show (renamed, deleted, moved). */
export function notShown(
  chart: SgChartAccount[],
  list: SgCitList,
  names: readonly string[]
): string[] {
  const shown = new Set(pickable(chart, list).map((a) => a.name));
  return names.filter((n) => !shown.has(n));
}

/** "811 Fines"; a name that starts with its code (or has none), as it is. */
export function accountWords(a: SgChartAccount): string {
  return !a.accountNumber || a.name.startsWith(a.accountNumber)
    ? a.name
    : `${a.accountNumber} ${a.name}`;
}

/**
 * Product/UX cs1 ask 2 (S3-1, S4-1): words that never break at their
 * hyphens ("non-" / "taxable"). Task ga9 (issue 169): kept whole by spans
 * (WholeText's `keep`), never word joiners, which a copy would carry into
 * a spreadsheet or a tax portal. A saved day needs nothing: WholeText's
 * own rule keeps an ISO date whole, and the other languages' dates never
 * break. These are the hyphenated words of a list's name, to keep.
 */
export const hyphenWords = (s: string) =>
  s.split(/\s+/).filter((w) => /\p{L}-\p{L}/u.test(w));

export type Translate = (
  key: string,
  params?: Record<string, string>
) => string;

/** The closed row's line for one list: its names (or none) and its day. */
export function listLine(
  t: Translate,
  list: SgCitList,
  names: readonly string[],
  savedOn: string | null
): string {
  const short = SG_CIT_SHORT[list];
  const line = t(`settings.sgCit.line.${short}`, {
    list: names.length ? names.join(', ') : t('settings.sgCit.none'),
  });
  return names.length && savedOn
    ? `${line} ${t('settings.sgCit.savedOn', { date: savedOn })}`
    : line;
}

export const REFUSALS = [
  'notInChart',
  'notExpense',
  'notIncome',
  'taxExpenses',
  'directIncome',
  'twoLists',
] as const;
export type SgCitRefusal = typeof REFUSALS[number];

/**
 * A save's refusal at one list (`details.refusal`, task cs1), in the
 * owner's words; null for any other error (the row's Alert says it).
 */
export function refusalAt(
  err: unknown,
  t: Translate
): { list: SgCitList; words: string; keep: string[] } | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as {
    field?: string;
    refusal?: string;
    account?: string;
    otherList?: string;
  };
  const list = /^sgCitChoices\.(\w+)\[\d+\]$/.exec(d.field ?? '')?.[1] as
    | SgCitList
    | undefined;
  const refusal = d.refusal as SgCitRefusal | undefined;
  if (!list || !SG_CIT_LISTS.includes(list)) return null;
  if (!refusal || !REFUSALS.includes(refusal)) return null;
  const other = SG_CIT_LISTS.find((l) => l === d.otherList);
  const otherWords = other
    ? t(`settings.sgCit.listIn.${SG_CIT_SHORT[other]}`)
    : '';
  return {
    list,
    words: t(`settings.sgCit.refused.${refusal}`, {
      name: d.account ?? '',
      other: otherWords,
    }),
    // Task w1215 (cs1 FU 9): "non-" / "taxable" never splits, as the bracket.
    keep: hyphenWords(otherWords),
  };
}
