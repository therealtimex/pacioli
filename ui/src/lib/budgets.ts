/**
 * #43 budgets (tools-dev, master 6162dbd6; names compare ignoring case
 * since b10bad36), read-only for the page. No Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 *
 * - `GET /api/view/budgets?name`: the budgets (name, fiscal year, counts);
 *   with `name`, one with its lines and its history (each change: kind,
 *   the budget before and after, who, when, why).
 * - `GET /api/view/budget-variance?budget&fromPeriod&toPeriod&account&cumulative&ytd&format`:
 *   per account and month the budget, the actual and the variance
 *   (actual − budget), groups summed up the tree, each row's range total.
 *
 * A budget is set only through the agent's `set_budget`, never here.
 */
import { toUnits, unitsToString } from './money';

/**
 * Issue 233 round 2: how a budget stands. `setBefore`: stored before budget
 * approvals, in force and never changed. Older servers send none (read as
 * setBefore).
 */
export type BudgetStatus = 'draft' | 'official' | 'superseded' | 'setBefore';

/** A budget's newest approval request (get_budgets `request`). */
export interface BudgetRequest {
  id: string;
  status: string;
  requestedAt: string | null;
  decidedAt: string | null;
  approverId: string | null;
  decisionReason: string | null;
  lapsed: boolean;
}

export interface BudgetStandingFields {
  status?: BudgetStatus;
  revises?: string | null;
  approval?: string | null;
  officialSince?: string | null;
  approvedBy?: string | null;
  supersededBy?: string | null;
  supersededAt?: string | null;
  request?: BudgetRequest | null;
}

export interface BudgetSummary extends BudgetStandingFields {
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

export interface BudgetDetail extends BudgetContent, BudgetStandingFields {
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
  /**
   * Issue 233: variance ÷ the budget's size × 100, one decimal (null for a
   * budget of 0); favourable by the account's side (null on budget and on
   * balance sheet accounts); the year to date with `ytd`.
   */
  percent?: string | null;
  favourable?: boolean | null;
  ytdBudget?: string;
  ytdActual?: string;
  ytdVariance?: string;
  ytdPercent?: string | null;
  ytdFavourable?: boolean | null;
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
  total: {
    budget: string;
    actual: string;
    variance: string;
    percent?: string | null;
    favourable?: boolean | null;
  };
}

export interface BudgetVariance {
  budget: string;
  fromPeriod: string;
  toPeriod: string;
  currency: string;
  note: string;
  /** Issue 233: the favourable rule, and why balance sheet rows have none. */
  favourableNote?: string;
  /** Issue 233, with `ytd`: the month the year to date counts from. */
  ytdFrom?: string;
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
  // Issue 233 round 2: the latest year's first card (a budget in force
  // before a draft of its own).
  return budgetCards(budgets)[0]?.cards[0]?.budget.name ?? null;
}

/* ------------------------------------------------------------------ */
/* Issue 233 round 2: official and draft budgets on the cards          */
/* ------------------------------------------------------------------ */

const statusOf = (b: BudgetStandingFields): BudgetStatus =>
  b.status ?? 'setBefore';

/** In force: official, or set before budget approvals. */
export const budgetInForce = (b: BudgetStandingFields) =>
  statusOf(b) === 'official' || statusOf(b) === 'setBefore';

export interface BudgetCard {
  budget: BudgetSummary;
  /** Drafts revising it (or a version it replaced); newest name last. */
  revisions: BudgetSummary[];
  /** The versions it replaced, newest first. */
  earlier: BudgetSummary[];
}

/**
 * Product/UX PRODUCTUX-233 (round 2): one card per budget in force, and per
 * draft of its own (no `revises`); a revision is a line in the card of the
 * budget it revises, and a superseded version a line in the card of what
 * replaced it. A revision whose base was superseded since goes to the card
 * of what replaced it (the line says its base is no longer official). In
 * fiscal years as budgetsByYear, budgets in force first, then by name.
 */
export function budgetCards(
  budgets: BudgetSummary[]
): { fromDate: string; toDate: string; cards: BudgetCard[] }[] {
  const byName = new Map(budgets.map((b) => [b.name, b]));
  // The card a budget's line belongs on: follow supersededBy to the
  // version in force (or a draft of its own); null when none is found.
  const holder = (name: string | null | undefined): string | null => {
    const seen = new Set<string>();
    let n = name ?? null;
    while (n && !seen.has(n)) {
      seen.add(n);
      const b = byName.get(n);
      if (!b) return null;
      if (statusOf(b) !== 'superseded') return n;
      n = b.supersededBy ?? null;
    }
    return null;
  };
  const own = (b: BudgetSummary) =>
    budgetInForce(b) || (statusOf(b) === 'draft' && !b.revises);
  const cards = new Map<string, BudgetCard>();
  for (const b of budgets)
    if (own(b)) cards.set(b.name, { budget: b, revisions: [], earlier: [] });
  for (const b of budgets) {
    if (own(b)) continue;
    const at = holder(
      statusOf(b) === 'superseded' ? b.supersededBy : b.revises
    );
    const card = at ? cards.get(at) : undefined;
    if (!card) {
      // Nothing to hang it on: a card of its own.
      cards.set(b.name, { budget: b, revisions: [], earlier: [] });
    } else if (statusOf(b) === 'superseded') card.earlier.push(b);
    else card.revisions.push(b);
  }
  for (const c of cards.values()) {
    c.revisions.sort((x, y) => x.name.localeCompare(y.name));
    c.earlier.sort((x, y) =>
      (y.supersededAt ?? '').localeCompare(x.supersededAt ?? '')
    );
  }
  return budgetsByYear([...cards.values()].map((c) => c.budget)).map((y) => ({
    fromDate: y.fromDate,
    toDate: y.toDate,
    cards: y.budgets
      .map((b) => cards.get(b.name)!)
      .sort(
        (x, y) =>
          Number(budgetInForce(y.budget)) - Number(budgetInForce(x.budget)) ||
          x.budget.name.localeCompare(y.budget.name)
      ),
  }));
}

/**
 * A draft's request, in words: waiting, rejected (with the reason), lapsed,
 * or not asked; null once approved (the budget is official then).
 */
export function budgetRequestWords(
  b: BudgetStandingFields
): { key: string; reason?: string; id?: string } | null {
  if (statusOf(b) !== 'draft') return null;
  const r = b.request;
  if (!r || r.status === 'superseded') return { key: 'budgets.requestNone' };
  if (r.lapsed) return { key: 'budgets.requestLapsed', id: r.id };
  if (r.status === 'pending')
    return { key: 'budgets.requestPending', id: r.id };
  if (r.status === 'rejected')
    return {
      key: 'budgets.requestRejected',
      reason: r.decisionReason ?? '',
      id: r.id,
    };
  return { key: 'budgets.requestNone' };
}

/**
 * The one line above the table naming the version shown (Product/UX
 * round 2): official since, by whom; set before; a draft (revising what);
 * superseded by what, when. `date` is the caller's (the session's format).
 */
/**
 * A budget approval's "Revises …" line (verifier 233b S3-2): what its base
 * was, not only what it is now. Superseded (by this revision's approve, or
 * another's since), an official base still says when it was official and
 * who approved it; a set-before one says it was set before and when it was
 * replaced.
 */
/**
 * A budget's fiscal year in a sentence (verifier 233b S4-3): "2026" when it
 * is a calendar year, "2026–27" when it runs April 2026 to March 2027.
 */
export function budgetYearLabel(
  fromDate: string | null | undefined,
  toDate: string | null | undefined
): string {
  const a = (fromDate ?? '').slice(0, 4);
  const z = (toDate ?? '').slice(0, 4);
  return !z || z === a ? a : `${a}\u2013${z.slice(2)}`;
}

export function budgetRevisesLine(
  r: {
    name: string;
    status: string | null;
    officialSince: string | null;
    approvedBy: string | null;
    supersededAt?: string | null;
  },
  date: (iso: string | null | undefined) => string
): { key: string; params: Record<string, string> } {
  const name = r.name;
  if (r.status === 'superseded')
    return r.officialSince
      ? {
          key: 'budgetApproval.revisesWas',
          params: {
            name,
            date: date(r.officialSince),
            until: date(r.supersededAt),
            by: r.approvedBy ?? '',
          },
        }
      : {
          key: 'budgetApproval.revisesSetBeforeReplaced',
          params: { name, until: date(r.supersededAt) },
        };
  if (r.officialSince)
    return {
      key: 'budgetApproval.revises',
      params: { name, date: date(r.officialSince), by: r.approvedBy ?? '' },
    };
  return { key: 'budgetApproval.revisesSetBefore', params: { name } };
}

export function budgetVersionLine(
  b: BudgetStandingFields & { name: string },
  date: (iso: string | null | undefined) => string
): { key: string; params: Record<string, string> } {
  const s = statusOf(b);
  if (s === 'official')
    return {
      key: 'budgets.shownOfficial',
      params: {
        name: b.name,
        date: date(b.officialSince),
        by: b.approvedBy ?? '',
      },
    };
  if (s === 'superseded')
    return {
      key: 'budgets.shownSuperseded',
      params: {
        name: b.name,
        by: b.supersededBy ?? '',
        date: date(b.supersededAt),
      },
    };
  if (s === 'draft')
    return b.revises
      ? {
          key: 'budgets.shownDraftRevises',
          params: { name: b.name, base: b.revises },
        }
      : { key: 'budgets.shownDraft', params: { name: b.name } };
  return { key: 'budgets.shownSetBefore', params: { name: b.name } };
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

/**
 * A month's figure, or with `ytd` its year to date (issue 233: in the
 * running total's place, Product/UX; the same figures when the range
 * starts with the budget's first month).
 */
export function cellOf(
  p: VariancePeriod,
  figure: Figure,
  ytd: boolean
): string {
  if (ytd) {
    const k =
      figure === 'budget'
        ? 'ytdBudget'
        : figure === 'actual'
        ? 'ytdActual'
        : 'ytdVariance';
    return p[k] ?? p[figure];
  }
  return p[figure];
}

/**
 * Issue 233: a range total's variance in words, by the account's side, as
 * the view gives it (actual − budget). Income and balance sheet accounts
 * are above or below budget, expenses over or under it; 0 is on budget.
 * `mark` is the view's favourable (none on balance sheet accounts or on
 * budget); `percent` the view's, if there is a budget.
 */
export function varianceWords(
  total: {
    variance: string;
    percent?: string | null;
    favourable?: boolean | null;
  },
  rootType: string
): {
  key:
    | 'budgets.above'
    | 'budgets.below'
    | 'budgets.over'
    | 'budgets.under'
    | 'budgets.on';
  percent: string | null;
  mark: 'budgets.favourable' | 'budgets.unfavourable' | null;
} {
  const u = toUnits(total.variance) ?? 0n;
  const expense = rootType === 'Expense';
  const key =
    u === 0n
      ? 'budgets.on'
      : u > 0n
      ? expense
        ? 'budgets.over'
        : 'budgets.above'
      : expense
      ? 'budgets.under'
      : 'budgets.below';
  return {
    key,
    percent: u === 0n ? null : total.percent ?? null,
    mark:
      total.favourable === true
        ? 'budgets.favourable'
        : total.favourable === false
        ? 'budgets.unfavourable'
        : null,
  };
}

/**
 * "+12.5 %" in the session's number format ("+12,5 %"); a minus as the
 * amounts show it (U+2212), not the hyphen Intl gives; a no-break space
 * before "%", so the two never split (Product/UX 233a as-built S3).
 */
export function percentText(percent: string, lang: string): string {
  return `${new Intl.NumberFormat(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  })
    .format(Number(percent))
    .replace(/^[-\u2212]/, '\u2212')}\u00a0%`;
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
  /** Issue 233: the year to date (in the running total's place). */
  ytd?: boolean;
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
    v.ytd ? 'year-to-date' : '',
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
