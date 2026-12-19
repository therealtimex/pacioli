/**
 * Issue 239 round 2: explain a change (spec 05, 4.1–4.3, 4.5, 4.7).
 *
 * Read-only. A subject (an account, a group with its subtree, total
 * income, total expense, net profit, or a cash bridge step by its line) is
 * compared with a base (the previous period or the same period last year,
 * both through comparisonFor as get_profit_and_loss compares, or the
 * budget, as get_budget_variance reads it), and its change is split into
 * drivers by one dimension: account, party, cost centre, project or
 * document. Every driver is either in the top N or in the rest; the sums
 * are exact (top N + rest = change, ups + downs = change).
 *
 * Amounts (4.2): a P&L subject is get_profit_and_loss's (closing entries
 * left out, book-start opening entries counted), each in its own
 * direction; a balance-sheet subject is its balance at the range's end
 * against the balance at the base's end; a step is its own amount in the
 * cash bridge, as a cash effect, with `statementMoves` for what the
 * statement moved between lines, so its keys sum to the step.
 *
 * Worth explaining (4.3): |percent| ≥ 10% (or a base of 0) and |change| ≥
 * the larger of 1% of this period's income or expense and a floor (VND
 * 1,000,000; 100 in any other currency). The thresholds only flag: the
 * drivers are never filtered by them.
 *
 * Item drivers (price and volume) are round 3: `item` is refused with
 * NO_ITEM_SOURCE until then.
 */
import { Fyo } from 'fyo';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import { CASH_FLOW_LINES } from 'models/statements/classification';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import {
  packText,
  reportingPack,
  US_NONPROFIT,
} from 'models/statements/packWords';
import { AccountInfo, loadAccounts } from '../budgets/budgets';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { addDays } from '../money';
import {
  budgetVariance,
  getBudget,
  variancePercent,
  varianceFavourable,
} from '../tools/budgets';
import { getCashFlowStatementTool } from '../tools/cashFlowEquity';
import { findChartAccount } from '../tools/chart';
import { companyDecimals } from '../tools/imports';
import { checkPeriod, comparisonFor } from '../tools/statements';
import { ToolContext } from '../types';
import { bridgeSteps, CashFlowOut, Lang, sayAmount, signed } from './bridge';
import {
  ItemRange,
  itemSourcesOf,
  ItemSources,
  priceVolume,
  PriceVolume,
  PV_CONVENTION,
  readItems,
} from './items';

export const BASES = ['previousPeriod', 'previousYear', 'budget'] as const;
export type ChangeBase = typeof BASES[number];
export const DIMENSIONS = [
  'account',
  'party',
  'costCenter',
  'project',
  'document',
  'item',
] as const;
export type ChangeDimension = typeof DIMENSIONS[number];
export const SUBTOTALS = ['totalIncome', 'totalExpense', 'netProfit'] as const;
type Subtotal = typeof SUBTOTALS[number];

/** The top N by default, and its bounds. */
export const DEFAULT_TOP = 5;
export const MAX_TOP = 20;
/** How many drivers the sentence names. */
export const SENTENCE_DRIVERS = 3;

/** 4.3's v1 constants, echoed in the answer. */
export const PERCENT_TEST = 10n;
export const SHARE_PERCENT = 1n;
const FLOORS: Record<string, Units> = { VND: 1_000_000n };
const FLOOR_OTHER = 100n;
/** What a budget does not carry (4.5: BUDGET_HAS_NO_DIMENSION). */
const NOT_IN_BUDGET: readonly ChangeDimension[] = ['party', 'item', 'document'];

export interface ChangeArgs {
  subject: string;
  fromDate: string;
  toDate: string;
  base?: ChangeBase;
  budget?: string;
  dimension?: ChangeDimension;
  top?: number;
  party?: string;
}

const u = (v: unknown): Units => parseUnits(v) ?? ZERO;
const SCALE_ONE = 10n ** 12n;
const s = (v: Units): string => formatUnits(v, 2);

type Side = 'debit' | 'credit';
type SubjectKind = 'account' | 'subtotal' | 'step';

interface Subject {
  kind: SubjectKind;
  key: string;
  label: string;
  /** For the sentence in vi, when the words are ours (subtotals). */
  labelVi: string;
  accountNumber: string | null;
  /** Income for net profit (up is favourable); null for a step. */
  rootType: string | null;
  isGroup: boolean;
  /** P&L, balance sheet or step. */
  area: 'pl' | 'bs' | 'step';
  /** The direction each row counts in. */
  side: Side;
  accounts: string[];
}

interface Row {
  account: string;
  debit: Units;
  credit: Units;
  party: string | null;
  costCenter: string | null;
  project: string | null;
  referenceType: string;
  referenceName: string;
}

export interface Key {
  id: string;
  key: string | null;
  label: string;
  current: Units | null;
  base: Units | null;
  change: Units;
  inCurrent: boolean;
  inBase: boolean;
  referenceType?: string;
  referenceName?: string;
  /** Round 3, dimension item: its quantities, and price and volume (4.6). */
  quantity?: { current: Units; base: Units };
  pv?: PriceVolume;
}

const refuse = (
  field: string,
  reason: string,
  message: string,
  more: Record<string, unknown> = {}
) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason,
    ...more,
  });

const lastDayOf = (month: string) => addDays(`${monthAfter(month)}-01`, -1);
function monthAfter(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
const isWholeMonths = (from: string, to: string) =>
  from.endsWith('-01') && to === lastDayOf(to.slice(0, 7));

const MONTHS_EN = [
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

/** The line keys a step subject may name. */
const STEP_LINES = new Set<string>([
  ...CASH_FLOW_LINES.map((l) => l.key),
  'unclassified',
]);

async function subjectOf(
  ctx: ToolContext,
  value: string,
  accounts: Map<string, AccountInfo>,
  labels: Map<string, string>
): Promise<Subject> {
  const v = value.trim();
  const of = (rootTypes: string[]) =>
    [...accounts.values()]
      .filter((a) => rootTypes.includes(a.rootType))
      .map((a) => a.name)
      .sort();
  if ((SUBTOTALS as readonly string[]).includes(v)) {
    const key = v as Subtotal;
    const pack = await reportingPack(ctx.fyo);
    const words: Record<Subtotal, [string, string]> = {
      totalIncome: ['Revenue', 'Doanh thu'],
      totalExpense: ['Expenses', 'Chi phí'],
      netProfit: [
        packText(pack, 'Net profit'),
        pack === US_NONPROFIT ? 'Thay đổi tài sản thuần' : 'Lợi nhuận',
      ],
    };
    return {
      kind: 'subtotal',
      key,
      label: words[key][0],
      labelVi: words[key][1],
      accountNumber: null,
      rootType: key === 'totalExpense' ? 'Expense' : 'Income',
      isGroup: true,
      area: 'pl',
      side: key === 'totalExpense' ? 'debit' : 'credit',
      accounts:
        key === 'netProfit'
          ? of(['Income', 'Expense'])
          : of([key === 'totalIncome' ? 'Income' : 'Expense']),
    };
  }
  if (v.startsWith('step:')) {
    const line = v.slice(5);
    if (!STEP_LINES.has(line))
      throw fieldError(
        'subject',
        `"${line}" is no cash bridge step that has drivers: give "step:" and one of ${[
          ...STEP_LINES,
        ].join(
          ', '
        )} (get_cash_bridge's steps; the operating subtotal and the exchange effect on cash have none)`
      );
    return {
      kind: 'step',
      key: line,
      label: line,
      labelVi: line,
      accountNumber: null,
      rootType: null,
      isGroup: false,
      area: 'step',
      side: 'credit',
      accounts: [],
    };
  }
  const account = await findChartAccount(ctx.fyo, v, 'subject');
  const info = accounts.get(account.name);
  const rootType = info?.rootType ?? '';
  const children = new Map<string, string[]>();
  for (const a of accounts.values())
    if (a.parentAccount)
      children.set(a.parentAccount, [
        ...(children.get(a.parentAccount) ?? []),
        a.name,
      ]);
  const subtree: string[] = [];
  const walk = (n: string) => {
    subtree.push(n);
    for (const c of children.get(n) ?? []) walk(c);
  };
  walk(account.name);
  const pl = rootType === 'Income' || rootType === 'Expense';
  return {
    kind: 'account',
    key: account.name,
    label: labelOf(labels, account.name),
    labelVi: labelOf(labels, account.name),
    accountNumber: info?.accountNumber ?? null,
    rootType,
    isGroup: Boolean(info?.isGroup),
    area: pl ? 'pl' : 'bs',
    side: rootType === 'Asset' || rootType === 'Expense' ? 'debit' : 'credit',
    accounts: subtree.sort(),
  };
}

/** The live rows on these accounts up to `to` (from `from` when given). */
async function rowsOf(
  fyo: Fyo,
  accounts: string[],
  range: { from?: string; to: string },
  skip: Set<string> | null,
  party?: string
): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < accounts.length; i += 400) {
    const raw = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'debit',
        'credit',
        'party',
        'costCenter',
        'project',
        'referenceType',
        'referenceName',
      ],
      filters: {
        reverted: false,
        account: ['in', accounts.slice(i, i + 400)],
        date: range.from
          ? ['<', addDays(range.to, 1), '>=', range.from]
          : ['<', addDays(range.to, 1)],
        ...(party !== undefined ? { party } : {}),
      } as never,
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[];
    for (const r of raw) {
      const referenceType = String(r.referenceType ?? '');
      const referenceName = String(r.referenceName ?? '');
      if (skip && referenceType === 'JournalEntry' && skip.has(referenceName))
        continue;
      out.push({
        account: String(r.account),
        debit: u(r.debit),
        credit: u(r.credit),
        party: (r.party as string) || null,
        costCenter: (r.costCenter as string) || null,
        project: (r.project as string) || null,
        referenceType,
        referenceName,
      });
    }
  }
  return out;
}

const amountOf = (r: Row, side: Side) =>
  side === 'debit' ? r.debit - r.credit : r.credit - r.debit;

const NO_KEY: Record<string, [string, string]> = {
  party: ['no party', 'không có đối tác'],
  costCenter: ['unassigned', 'chưa gán'],
  project: ['unassigned', 'chưa gán'],
};
/** Round 3: what no item line or stock move explains (4.5 "The remainder"). */
const REMAINDERS: Record<string, [string, string]> = {
  notFromItemLines: ['not from item lines', 'không từ dòng hàng hóa'],
  notFromStockMoves: ['not from stock moves', 'không từ biến động kho'],
};
const STATEMENT_MOVES: [string, string] = [
  'moved by the statement',
  'báo cáo chuyển dòng',
];

function keyOf(
  r: Row,
  dimension: ChangeDimension,
  labels: Map<string, string>
): Omit<Key, 'current' | 'base' | 'change' | 'inCurrent' | 'inBase'> {
  switch (dimension) {
    case 'account':
      return {
        id: r.account,
        key: r.account,
        label: labelOf(labels, r.account),
      };
    case 'document':
      return {
        id: `${r.referenceType}/${r.referenceName}`,
        key: `${r.referenceType}/${r.referenceName}`,
        label: `${r.referenceType} ${r.referenceName}`,
        referenceType: r.referenceType,
        referenceName: r.referenceName,
      };
    default: {
      const value =
        dimension === 'party'
          ? r.party
          : dimension === 'costCenter'
          ? r.costCenter
          : r.project;
      return value
        ? { id: value, key: value, label: value }
        : { id: '\u0000', key: null, label: NO_KEY[dimension][0] };
    }
  }
}

/** Keys from rows: `current` and `base` add up, or (movement) only the change. */
function collect(
  keys: Map<string, Key>,
  rows: Row[],
  side: Side,
  dimension: ChangeDimension,
  labels: Map<string, string>,
  into: 'current' | 'base' | 'movement'
) {
  for (const r of rows) {
    const k = keyOf(r, dimension, labels);
    const amount = amountOf(r, side);
    const was = keys.get(k.id) ?? {
      ...k,
      current: into === 'movement' ? null : ZERO,
      base: into === 'movement' ? null : ZERO,
      change: ZERO,
      inCurrent: false,
      inBase: false,
    };
    if (into === 'current') {
      was.current = (was.current ?? ZERO) + amount;
      was.change += amount;
      was.inCurrent = true;
    } else if (into === 'base') {
      was.base = (was.base ?? ZERO) + amount;
      was.change -= amount;
      was.inBase = true;
    } else {
      was.change += amount;
      was.inCurrent = true;
    }
    keys.set(k.id, was);
  }
}

/**
 * Round 3, dimension item: the items of both ranges as keys, and each
 * source's remainder (the subject's rows on its accounts less what its
 * items add up to) as its own key, so the keys always sum to the change.
 */
async function itemKeys(
  fyo: Fyo,
  keys: Map<string, Key>,
  sources: ItemSources,
  side: Side,
  party: string | undefined,
  ranges: { current: ItemRange; base: ItemRange },
  ledger: { current: Row[]; base: Row[] }
) {
  const read = {
    current: await readItems(fyo, sources, ranges.current, side, party),
    base: await readItems(fyo, sources, ranges.base, side, party),
  };
  for (const into of ['current', 'base'] as const)
    for (const f of read[into].items.values()) {
      const id = `\u0002${f.item}`;
      const was = keys.get(id) ?? {
        id,
        key: f.item,
        label: f.item,
        current: ZERO,
        base: ZERO,
        change: ZERO,
        inCurrent: false,
        inBase: false,
        quantity: { current: ZERO, base: ZERO },
      };
      was[into] = (was[into] ?? ZERO) + f.amount;
      was.quantity![into] += f.quantity;
      was.change += into === 'current' ? f.amount : -f.amount;
      if (into === 'current') was.inCurrent = true;
      else was.inBase = true;
      keys.set(id, was);
    }
  const stockAccounts = new Set(
    [sources.stock, sources.shipments].filter((a): a is string => !!a)
  );
  const onLines = new Set(sources.invoice);
  const remainder = (
    key: 'notFromItemLines' | 'notFromStockMoves',
    on: Set<string>,
    from: 'fromLines' | 'fromStock'
  ) => {
    const of = (rows: Row[]) =>
      rows
        .filter((r) => on.has(r.account))
        .reduce((a, r) => a + amountOf(r, side), ZERO);
    const current = of(ledger.current) - read.current[from];
    const base = of(ledger.base) - read.base[from];
    keys.set(`\u0001${key}`, {
      id: `\u0001${key}`,
      key,
      label: REMAINDERS[key][0],
      current,
      base,
      change: current - base,
      inCurrent: current !== ZERO,
      inBase: base !== ZERO,
    });
  };
  if (onLines.size) remainder('notFromItemLines', onLines, 'fromLines');
  if (stockAccounts.size)
    remainder('notFromStockMoves', stockAccounts, 'fromStock');
}

/** 4.5's ranking: |Δ| descending, then the label, then the key, by code point. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function rankKeys<
  T extends { change: Units; label: string; id: string }
>(keys: T[]): T[] {
  return [...keys].sort(
    (a, b) =>
      (abs(b.change) > abs(a.change)
        ? 1
        : abs(b.change) < abs(a.change)
        ? -1
        : 0) ||
      byCodePoint(a.label, b.label) ||
      byCodePoint(a.id, b.id)
  );
}

function favourableOf(rootType: string | null, change: Units): boolean | null {
  if (!rootType) return null;
  return varianceFavourable(rootType, change);
}

/** The amount threshold (4.3): 1% of the larger of income and expense, or the floor. */
async function thresholdOf(
  fyo: Fyo,
  accounts: Map<string, AccountInfo>,
  from: string,
  to: string,
  skip: Set<string>
) {
  const names = (rootType: string) =>
    [...accounts.values()]
      .filter((a) => a.rootType === rootType)
      .map((a) => a.name);
  const sum = async (rootType: string, side: Side) =>
    (await rowsOf(fyo, names(rootType), { from, to }, skip)).reduce(
      (a, r) => a + amountOf(r, side),
      ZERO
    );
  const income = await sum('Income', 'credit');
  const expense = await sum('Expense', 'debit');
  return thresholdFrom(
    income,
    expense,
    companyCurrency(fyo),
    companyDecimals(fyo)
  );
}

/** 4.3's amount threshold from the period's income and expense. */
export function thresholdFrom(
  income: Units,
  expense: Units,
  currency: string,
  decimals: number
) {
  const floor = (FLOORS[currency] ?? FLOOR_OTHER) * SCALE_ONE;
  const larger = income > expense ? income : expense;
  const share = roundHalfAwayFromZero(
    (larger * SHARE_PERCENT) / 100n,
    decimals
  );
  const from: 'income' | 'expense' | 'floor' =
    share >= floor ? (income >= expense ? 'income' : 'expense') : 'floor';
  return {
    amount: share >= floor ? share : floor,
    from,
    income,
    expense,
    share,
    floor,
  };
}

/**
 * 4.3's two tests. The percent test reads the percent as shown (one
 * decimal): at least 10, or a base of 0; a step has none (null) and is
 * decided by the amount test alone.
 */
export function worthTests(b: {
  step: boolean;
  percent: string | null;
  baseIsZero: boolean;
  change: Units;
  threshold: Units;
}) {
  const percentTest = b.step
    ? null
    : b.baseIsZero ||
      (b.percent !== null && abs(u(b.percent)) >= PERCENT_TEST * SCALE_ONE);
  const amountTest = abs(b.change) >= b.threshold;
  return {
    percentTest,
    amountTest,
    worth: b.step ? amountTest : Boolean(percentTest && amountTest),
  };
}

export async function explainChange(
  ctx: ToolContext,
  args: ChangeArgs,
  /** Round 4: every key in `drivers` (the drivers page's CSV), past `top`. */
  opts: { all?: boolean } = {}
) {
  const { fyo } = ctx;
  const base: ChangeBase = args.base ?? 'previousPeriod';
  const dimension: ChangeDimension = args.dimension ?? 'account';
  const asked = args.top ?? DEFAULT_TOP;
  if (!Number.isInteger(asked) || asked < 1 || asked > MAX_TOP)
    throw fieldError('top', `must be a whole number from 1 to ${MAX_TOP}`);
  const top = opts.all ? Number.MAX_SAFE_INTEGER : asked;
  const { fromDate, toDate } = args;
  checkPeriod('fromDate', fromDate, 'toDate', toDate);

  const accounts = await loadAccounts(fyo);
  const labels = await accountLabels(fyo);
  const subject = await subjectOf(ctx, args.subject, accounts, labels);

  // 4.5's refusal precedence. 1: dates, the comparison (noComparison and
  // the overlap refusal pass through as get_profit_and_loss gives them).
  const plan =
    base === 'budget' ? null : await comparisonFor(fyo, fromDate, toDate, base);
  // 2: a step compares with the period before only.
  if (subject.kind === 'step' && base !== 'previousPeriod')
    throw refuse(
      'base',
      'STEP_NEEDS_PREVIOUS_PERIOD',
      `base: a bridge step is the period's own cash effect, so it takes base "previousPeriod" only (got "${base}"). Nothing was read.`
    );
  if (subject.kind === 'step' && args.party !== undefined)
    throw fieldError(
      'party',
      'a bridge step is read whole (its statementMoves are no party\'s); ask for dimension "party" instead'
    );
  // 3: the budget's months, then its choice.
  let budgetName: string | null = null;
  if (base === 'budget') {
    if (!isWholeMonths(fromDate, toDate)) {
      const accepts = {
        fromDate: `${fromDate.slice(0, 7)}-01`,
        toDate: lastDayOf(toDate.slice(0, 7)),
      };
      throw refuse(
        fromDate.endsWith('-01') ? 'toDate' : 'fromDate',
        'BUDGET_NEEDS_WHOLE_MONTHS',
        `base "budget": a budget is set by month, so the range must be whole months; ${fromDate}..${toDate} is not. The nearest whole months are ${accepts.fromDate}..${accepts.toDate}. Nothing was read.`,
        { accepts }
      );
    }
    const chosen = await budgetVariance(fyo, {
      budget: args.budget,
      fromPeriod: fromDate.slice(0, 7),
      toPeriod: toDate.slice(0, 7),
      account: subject.kind === 'account' ? subject.key : undefined,
    });
    budgetName = chosen.budget;
  }
  // 4: what a budget does not carry.
  if (
    base === 'budget' &&
    (NOT_IN_BUDGET.includes(dimension) || args.party !== undefined)
  )
    throw refuse(
      NOT_IN_BUDGET.includes(dimension) ? 'dimension' : 'party',
      'BUDGET_HAS_NO_DIMENSION',
      `a budget is set by account, cost centre and project only, so base "budget" can't be split or filtered by ${
        NOT_IN_BUDGET.includes(dimension) ? dimension : 'party'
      }. Use base "previousPeriod" or "previousYear", or dimension account, costCenter or project. Nothing was read.`
    );
  // 5: cost centres and projects are on income and expense rows only.
  if (
    (dimension === 'costCenter' || dimension === 'project') &&
    subject.area !== 'pl'
  )
    throw refuse(
      'dimension',
      'DIMENSION_NOT_ON_BALANCE_SHEET',
      `dimension "${dimension}": only income and expense rows carry one, so a ${
        subject.area === 'step' ? 'bridge step' : 'balance-sheet account'
      } has none. Use account, party or document. Nothing was read.`
    );
  // 6: items: invoice lines on income and expense accounts, every stock
  // move on the stock account, shipments on cost of sales; else refused.
  let itemSources: ItemSources | null = null;
  if (dimension === 'item') {
    itemSources = await itemSourcesOf(fyo, subject.accounts, subject.area);
    if (!itemSources)
      throw refuse(
        'dimension',
        'NO_ITEM_SOURCE',
        `dimension "item": "${subject.label}" has nothing to read items from. Items come from invoice lines on income and expense accounts, every stock move on the stock account, and shipments on cost of sales. Use account, party or document. Nothing was read.`
      );
    if (itemSources.stock && args.party !== undefined)
      throw fieldError(
        'party',
        'the stock account by item is read from every stock move, and a stock move carries no party; leave party out'
      );
  }

  const currency = companyCurrency(fyo);
  const closing = await closingEntryNamesForStatements(fyo);
  const threshold = await thresholdOf(fyo, accounts, fromDate, toDate, closing);
  const keys = new Map<string, Key>();
  let current: Units | null = null;
  let baseAmount: Units | null = null;
  let change: Units = ZERO;
  let against: {
    base: ChangeBase;
    fromDate: string | null;
    toDate: string | null;
    budget: string | null;
    note: string | null;
  } = { base, fromDate: null, toDate: null, budget: null, note: null };
  let noComparison: { compare: string; note: string } | null = null;
  let stepAccounts: string[] = [];
  let statementMoves: Units | null = null;

  if (subject.kind === 'step') {
    const cf = (await getCashFlowStatementTool.run(ctx, {
      fromDate,
      toDate,
      periodicity: 'none',
    })) as CashFlowOut;
    const step = bridgeSteps(cf).find(
      (x) => x.kind === 'step' && x.line === subject.key
    );
    const skip = new Set<string>([
      ...closing,
      ...(cf.basis.openingEntries ?? []),
      ...(cf.basis.revaluationEntries ?? []),
    ]);
    stepAccounts = (step?.accounts ?? []).map((a) => a.account);
    subject.label = step?.label ?? subject.key;
    subject.labelVi = subject.label;
    const rows = stepAccounts.length
      ? await rowsOf(fyo, stepAccounts, { from: fromDate, to: toDate }, skip)
      : [];
    collect(keys, rows, 'credit', dimension, labels, 'movement');
    current = u(step?.amount ?? '0');
    change = current;
    statementMoves =
      change - [...keys.values()].reduce((a, k) => a + k.change, ZERO);
    keys.set('\u0001statementMoves', {
      id: '\u0001statementMoves',
      key: 'statementMoves',
      label: STATEMENT_MOVES[0],
      current: null,
      base: null,
      change: statementMoves,
      inCurrent: true,
      inBase: false,
    });
    const cmp = plan?.cmp;
    against = {
      base,
      fromDate: cmp?.fromDate ?? null,
      toDate: cmp?.toDate ?? null,
      budget: null,
      note: null,
    };
  } else if (base === 'budget') {
    const filter = async (extra: {
      costCenter?: string | null;
      project?: string | null;
    }) =>
      budgetVariance(fyo, {
        budget: budgetName!,
        fromPeriod: fromDate.slice(0, 7),
        toPeriod: toDate.slice(0, 7),
        account: subject.kind === 'account' ? subject.key : undefined,
        ...extra,
      });
    type VRow = Awaited<ReturnType<typeof budgetVariance>>['rows'][number];
    const totalOf = (rows: VRow[]) => {
      if (subject.kind === 'account') {
        const r = rows.find((x) => x.account === subject.key);
        return {
          budget: u(r?.total.budget ?? '0'),
          actual: u(r?.total.actual ?? '0'),
        };
      }
      let b = ZERO;
      let a = ZERO;
      for (const r of rows) {
        if (r.parentAccount) continue;
        const sign =
          subject.key === 'netProfit' && r.rootType === 'Expense' ? -1n : 1n;
        if (
          subject.key === 'netProfit'
            ? r.rootType !== 'Income' && r.rootType !== 'Expense'
            : r.rootType !== subject.rootType
        )
          continue;
        b += sign * u(r.total.budget);
        a += sign * u(r.total.actual);
      }
      return { budget: b, actual: a };
    };
    const whole = await filter({});
    const t = totalOf(whole.rows);
    current = t.actual;
    baseAmount = t.budget;
    change = current - baseAmount;
    if (dimension === 'account') {
      const within = new Set(subject.accounts);
      for (const r of whole.rows) {
        if (r.isGroup || !within.has(r.account)) continue;
        const sign =
          subject.key === 'netProfit' && r.rootType === 'Expense' ? -1n : 1n;
        const a = sign * u(r.total.actual);
        const b = sign * u(r.total.budget);
        if (a === ZERO && b === ZERO) continue;
        const id = `${r.account}${r.postedOnGroup ? '\u0000group' : ''}`;
        keys.set(id, {
          id,
          key: r.account,
          label: labelOf(labels, r.account),
          current: a,
          base: b,
          change: a - b,
          inCurrent: a !== ZERO,
          inBase: b !== ZERO,
        });
      }
    } else {
      // costCenter or project: get_budget_variance itself, per value.
      const budget = await getBudget(fyo, budgetName!);
      const within = new Set(subject.accounts);
      const months = new Set<string>();
      for (
        let m = fromDate.slice(0, 7);
        m <= toDate.slice(0, 7);
        m = monthAfter(m)
      )
        months.add(m);
      const values = new Set<string | null>();
      for (const l of budget?.lines ?? [])
        if (within.has(l.account) && months.has(l.period))
          values.add(l[dimension as 'costCenter' | 'project'] ?? null);
      for (const r of await rowsOf(
        fyo,
        subject.accounts,
        { from: fromDate, to: toDate },
        closing
      ))
        values.add(r[dimension as 'costCenter' | 'project'] ?? null);
      for (const value of [...values]) {
        const part = totalOf((await filter({ [dimension]: value })).rows);
        if (part.actual === ZERO && part.budget === ZERO) continue;
        const id = value ?? '\u0000';
        keys.set(id, {
          id,
          key: value,
          label: value ?? NO_KEY[dimension]?.[0] ?? 'unassigned',
          current: part.actual,
          base: part.budget,
          change: part.actual - part.budget,
          inCurrent: part.actual !== ZERO,
          inBase: part.budget !== ZERO,
        });
      }
    }
    against = {
      base,
      fromDate,
      toDate,
      budget: budgetName,
      note: null,
    };
  } else if (!plan?.cmp) {
    noComparison = plan?.noComparison
      ? { compare: plan.noComparison.compare, note: plan.noComparison.note }
      : null;
  } else {
    const cmp = plan.cmp;
    against = {
      base,
      fromDate: cmp.fromDate,
      toDate: cmp.toDate,
      budget: null,
      note: cmp.note ?? null,
    };
    if (itemSources) {
      // Round 3: P&L rows over each range, a balance at each end.
      const pl = subject.area === 'pl';
      const ranges = pl
        ? {
            current: { from: fromDate, to: toDate },
            base: { from: cmp.fromDate, to: cmp.toDate },
          }
        : { current: { to: toDate }, base: { to: cmp.toDate } };
      const ledger = {
        current: await rowsOf(
          fyo,
          subject.accounts,
          ranges.current,
          pl ? closing : null,
          args.party
        ),
        base: await rowsOf(
          fyo,
          subject.accounts,
          ranges.base,
          pl ? closing : null,
          args.party
        ),
      };
      await itemKeys(
        fyo,
        keys,
        itemSources,
        subject.side,
        args.party,
        ranges,
        ledger
      );
      current = ledger.current.reduce(
        (a, r) => a + amountOf(r, subject.side),
        ZERO
      );
      baseAmount = ledger.base.reduce(
        (a, r) => a + amountOf(r, subject.side),
        ZERO
      );
    } else if (subject.area === 'pl') {
      const cur = await rowsOf(
        fyo,
        subject.accounts,
        { from: fromDate, to: toDate },
        closing,
        args.party
      );
      const was = await rowsOf(
        fyo,
        subject.accounts,
        { from: cmp.fromDate, to: cmp.toDate },
        closing,
        args.party
      );
      collect(keys, cur, subject.side, dimension, labels, 'current');
      collect(keys, was, subject.side, dimension, labels, 'base');
      current = cur.reduce((a, r) => a + amountOf(r, subject.side), ZERO);
      baseAmount = was.reduce((a, r) => a + amountOf(r, subject.side), ZERO);
    } else if (dimension === 'document') {
      // Balance sheet: the documents posting in (base end, current end].
      const moved = await rowsOf(
        fyo,
        subject.accounts,
        { from: addDays(cmp.toDate, 1), to: toDate },
        null,
        args.party
      );
      collect(keys, moved, subject.side, dimension, labels, 'movement');
      const all = async (to: string) =>
        (await rowsOf(fyo, subject.accounts, { to }, null, args.party)).reduce(
          (a, r) => a + amountOf(r, subject.side),
          ZERO
        );
      current = await all(toDate);
      baseAmount = await all(cmp.toDate);
    } else {
      const cur = await rowsOf(
        fyo,
        subject.accounts,
        { to: toDate },
        null,
        args.party
      );
      const was = await rowsOf(
        fyo,
        subject.accounts,
        { to: cmp.toDate },
        null,
        args.party
      );
      collect(keys, cur, subject.side, dimension, labels, 'current');
      collect(keys, was, subject.side, dimension, labels, 'base');
      current = cur.reduce((a, r) => a + amountOf(r, subject.side), ZERO);
      baseAmount = was.reduce((a, r) => a + amountOf(r, subject.side), ZERO);
    }
    change = current - baseAmount;
  }

  // Keys whose current and base are both 0 explain nothing.
  for (const [id, k] of keys)
    if (
      k.key !== 'statementMoves' &&
      k.change === ZERO &&
      (k.current ?? ZERO) === ZERO &&
      (k.base ?? ZERO) === ZERO
    )
      keys.delete(id);

  // Round 3, 4.6: an income subject's items split into price and volume.
  const pvOn =
    dimension === 'item' &&
    subject.area === 'pl' &&
    subject.rootType === 'Income' &&
    subject.key !== 'netProfit';
  const decimals = companyDecimals(fyo);
  if (pvOn)
    for (const k of keys.values())
      if (k.quantity)
        k.pv = priceVolume(
          { quantity: k.quantity.current, amount: k.current ?? ZERO },
          { quantity: k.quantity.base, amount: k.base ?? ZERO },
          decimals
        );
  const ranked = rankKeys([...keys.values()]);
  const shown = noComparison ? [] : ranked.slice(0, top);
  const restKeys = noComparison ? [] : ranked.slice(top);
  const sum = (ks: Key[], f: (k: Key) => boolean = () => true) =>
    ks.filter(f).reduce((a, k) => a + k.change, ZERO);
  const ups = sum(ranked, (k) => k.change > ZERO);
  const downs = sum(ranked, (k) => k.change < ZERO);
  const rest = {
    amount: s(sum(restKeys)),
    count: restKeys.length,
    ups: s(sum(restKeys, (k) => k.change > ZERO)),
    downs: s(sum(restKeys, (k) => k.change < ZERO)),
  };
  const isMovement =
    subject.kind === 'step' ||
    (subject.area === 'bs' && dimension === 'document');
  const pct = (c: Units, b: Units | null) =>
    b === null ? null : variancePercent(c, b);
  const drivers = shown.map((k) => ({
    key: k.key,
    label: k.label,
    ...(k.referenceType !== undefined
      ? { referenceType: k.referenceType, referenceName: k.referenceName }
      : {}),
    current: k.current === null ? null : s(k.current),
    base: k.base === null ? null : s(k.base),
    change: s(k.change),
    percent: pct(k.change, k.base),
    favourable: favourableOf(
      subject.area === 'pl' ? subject.rootType : null,
      k.change
    ),
    flag: flagOf(k, dimension, isMovement, subject.area),
    ...(k.quantity
      ? {
          quantity: {
            current: formatUnits(k.quantity.current, 0),
            base: formatUnits(k.quantity.base, 0),
          },
        }
      : {}),
    ...(k.pv
      ? {
          priceVolume: {
            case: k.pv.case,
            volume: s(k.pv.volume),
            price: s(k.pv.price),
            new: s(k.pv.new),
            gone: s(k.pv.gone),
            reason: k.pv.reason,
          },
        }
      : {}),
  }));
  // Round 3: the remainders, and 4.6's totals over every item (shown or not).
  const remainderOf = (key: string) => {
    const k = keys.get(`\u0001${key}`);
    return k ? s(k.change) : s(ZERO);
  };
  const items =
    dimension === 'item' && itemSources && !noComparison
      ? {
          sources: {
            invoiceLines: itemSources.invoice.length > 0,
            stockMoves: itemSources.stock !== null,
            shipments: itemSources.shipments !== null,
          },
          notFromItemLines: itemSources.invoice.length
            ? remainderOf('notFromItemLines')
            : null,
          notFromStockMoves:
            itemSources.stock || itemSources.shipments
              ? remainderOf('notFromStockMoves')
              : null,
          priceVolume: pvOn
            ? (() => {
                const all = [...keys.values()].filter((k) => k.pv);
                const total = (f: (p: PriceVolume) => Units) =>
                  s(all.reduce((a, k) => a + f(k.pv!), ZERO));
                return {
                  volume: total((p) => p.volume),
                  price: total((p) => p.price),
                  new: total((p) => p.new),
                  gone: total((p) => p.gone),
                  notFromItemLines: remainderOf('notFromItemLines'),
                  convention: PV_CONVENTION,
                };
              })()
            : null,
        }
      : undefined;

  const percent = noComparison
    ? null
    : subject.kind === 'step'
    ? null
    : pct(change, baseAmount);
  const favourable = noComparison
    ? null
    : favourableOf(subject.area === 'pl' ? subject.rootType : null, change);

  // 4.3: worth explaining.
  const tests = worthTests({
    step: subject.kind === 'step',
    percent,
    baseIsZero: baseAmount === ZERO,
    change,
    threshold: threshold.amount,
  });
  const percentTest = noComparison ? null : tests.percentTest;
  const amountTest = noComparison ? null : tests.amountTest;
  const worth = noComparison ? null : tests.worth;
  const thresholds = {
    percent: String(PERCENT_TEST),
    share: String(SHARE_PERCENT),
    amount: s(threshold.amount),
    from: threshold.from,
    income: s(threshold.income),
    expense: s(threshold.expense),
    floor: s(threshold.floor),
  };

  const out = {
    subject: {
      kind: subject.kind,
      key: subject.key,
      label: subject.label,
      accountNumber: subject.accountNumber,
      rootType: subject.rootType,
      isGroup: subject.isGroup,
      ...(subject.kind === 'step' ? { accounts: stepAccounts } : {}),
    },
    fromDate,
    toDate,
    currency,
    against,
    ...(noComparison ? { noComparison } : {}),
    dimension,
    top: asked,
    filters: { party: args.party ?? null },
    current: current === null ? null : s(current),
    base: baseAmount === null ? null : s(baseAmount),
    change: noComparison ? null : s(change),
    percent,
    favourable,
    worthExplaining: {
      value: worth,
      percentTest,
      amountTest,
      thresholds,
      sentence: ruleSentence(thresholds, currency),
    },
    drivers,
    rest,
    ups: s(ups),
    downs: s(downs),
    ...(subject.kind === 'step'
      ? { statementMoves: s(statementMoves ?? ZERO) }
      : {}),
    ...(items ? { items } : {}),
    ties: {
      drivers: noComparison ? null : sum(shown) + sum(restKeys) === change,
      upsAndDowns: noComparison ? null : ups + downs === change,
    },
    sentence: changeSentence({
      subject,
      against,
      noComparison,
      change,
      percent,
      favourable,
      baseIsZero: baseAmount === ZERO,
      worth,
      percentTest,
      amountTest,
      threshold: threshold.amount,
      drivers: shown,
      dimension,
      isMovement,
      rest: restKeys.length ? sum(restKeys) : null,
      party: args.party ?? null,
    }),
  };
  return out;
}

export function flagOf(
  k: Key,
  dimension: ChangeDimension,
  movement: boolean,
  area: Subject['area']
): 'new' | 'gone' | 'both' | null {
  // Statement moves and round 3's remainders are no document or item.
  if (movement || k.current === null || k.base === null) return null;
  if (k.id.startsWith('\u0001')) return null;
  if (dimension === 'document' && area === 'pl')
    return k.inCurrent && k.inBase ? 'both' : k.inCurrent ? 'new' : 'gone';
  if (k.base === ZERO && k.current !== ZERO) return 'new';
  if (k.current === ZERO && k.base !== ZERO) return 'gone';
  return null;
}

/** The figures a sentence says, each typed (4.7: built only from the output). */
export interface ChangePart {
  part: 'subject' | 'driver' | 'volume' | 'price' | 'rest' | 'threshold';
  label?: string;
  /** The party filter, when given (v49 S3-1). */
  party?: string;
  amount?: string;
  percent?: string | null;
  flag?: string | null;
}

/** A percent as said: the decimal mark of the language, "−" for minus. */
const sayPercent = (p: string, lang: Lang) =>
  `${(lang === 'vi' ? p.replace('.', ',') : p).replace(/^-/, '−')}%`;

function ruleSentence(
  t: { percent: string; share: string; amount: string; from: string },
  currency: string
) {
  const amount = u(t.amount);
  const why = {
    en:
      t.from === 'floor'
        ? `the floor for ${currency}`
        : `${t.share}% of this period's ${
            t.from === 'income' ? 'income' : 'expenses'
          }`,
    vi:
      t.from === 'floor'
        ? `mức sàn cho ${currency}`
        : `${t.share}% ${t.from === 'income' ? 'thu nhập' : 'chi phí'} kỳ này`,
  };
  return {
    en: `We explain a change when it is at least ${
      t.percent
    }% and at least ${currency} ${sayAmount(amount, 'en')} (${why.en}).`,
    vi: `Chúng tôi giải thích một thay đổi khi nó từ ${
      t.percent
    }% trở lên và từ ${sayAmount(amount, 'vi')} ${currency} trở lên (${
      why.vi
    }).`,
    parts: [
      { part: 'threshold', amount: t.amount, percent: t.percent },
    ] as ChangePart[],
  };
}

function againstWords(against: {
  base: ChangeBase;
  fromDate: string | null;
  toDate: string | null;
}) {
  if (against.base === 'budget')
    return { en: 'against the budget', vi: 'so với ngân sách' };
  if (against.base === 'previousYear')
    return {
      en: 'on the same period last year',
      vi: 'so với cùng kỳ năm trước',
    };
  const { fromDate, toDate } = against;
  if (
    fromDate &&
    toDate &&
    fromDate.slice(0, 7) === toDate.slice(0, 7) &&
    isWholeMonths(fromDate, toDate)
  )
    return {
      en: `on ${MONTHS_EN[Number(fromDate.slice(5, 7)) - 1]}`,
      vi: 'so với tháng trước',
    };
  return { en: 'on the previous period', vi: 'so với kỳ trước' };
}

/**
 * Round 3, 4.7: an income item's price and volume in words ("2,000 from
 * more sold, 1,100 from a higher price"); amounts unsigned, the words give
 * the direction. New and gone say so in their flag; case 1 is all price.
 */
export function pvWords(pv: PriceVolume | undefined, lang: Lang): string {
  if (!pv) return '';
  const words: string[] = [];
  const say = (v: Units) => sayAmount(abs(v), lang);
  if (pv.case === 1)
    words.push(
      lang === 'en'
        ? `${say(pv.price)} from price, with no quantity before`
        : `${say(pv.price)} do giá, kỳ gốc không có số lượng`
    );
  if (pv.case === 4) {
    if (pv.volume !== ZERO)
      words.push(
        lang === 'en'
          ? `${say(pv.volume)} from ${pv.volume > ZERO ? 'more' : 'fewer'} sold`
          : `${say(pv.volume)} do bán ${pv.volume > ZERO ? 'nhiều' : 'ít'} hơn`
      );
    if (pv.price !== ZERO)
      words.push(
        lang === 'en'
          ? `${say(pv.price)} from a ${
              pv.price > ZERO ? 'higher' : 'lower'
            } price`
          : `${say(pv.price)} do giá ${pv.price > ZERO ? 'cao' : 'thấp'} hơn`
      );
  }
  return words.length ? ` (${words.join(', ')})` : '';
}

function changeSentence(b: {
  subject: Subject;
  against: { base: ChangeBase; fromDate: string | null; toDate: string | null };
  noComparison: { note: string } | null;
  change: Units;
  percent: string | null;
  favourable: boolean | null;
  baseIsZero: boolean;
  worth: boolean | null;
  percentTest: boolean | null;
  amountTest: boolean | null;
  threshold: Units;
  drivers: Key[];
  dimension: ChangeDimension;
  isMovement: boolean;
  rest: Units | null;
  party: string | null;
}) {
  const parts: ChangePart[] = [];
  const { subject } = b;
  // v49 S3-1: a party filter is said with the subject, so the figure is
  // never read as the subject's whole change ("Revenue from Q fell …").
  const income = subject.rootType === 'Income' && subject.key !== 'netProfit';
  const name = b.party
    ? {
        en: `${subject.label} ${income ? 'from' : 'for'} ${b.party}`,
        vi: `${subject.labelVi} ${income ? 'từ' : 'của'} ${b.party}`,
      }
    : { en: subject.label, vi: subject.labelVi };
  parts.push({
    part: 'subject',
    label: subject.label,
    ...(b.party ? { party: b.party } : {}),
    amount: s(b.change),
    percent: b.percent,
  });
  if (b.noComparison)
    return {
      en: `${name.en}: ${b.noComparison.note}`,
      vi: `${name.vi}: sổ sách không có năm nào trước đó để so sánh.`,
      parts,
    };
  const against = againstWords(b.against);
  const one = (lang: Lang) => {
    const paren: string[] = [];
    // v49 S4-1: after "rose" or "fell" the percent needs no sign.
    if (b.percent !== null)
      paren.push(sayPercent(b.percent.replace(/^-/, ''), lang));
    else if (b.baseIsZero && subject.kind !== 'step')
      paren.push(lang === 'en' ? 'new' : 'mới');
    if (b.favourable !== null)
      paren.push(
        lang === 'en'
          ? b.favourable
            ? 'favourable'
            : 'unfavourable'
          : b.favourable
          ? 'thuận lợi'
          : 'bất lợi'
      );
    const p = paren.length ? ` (${paren.join(', ')})` : '';
    if (!b.worth) {
      if (b.change === ZERO)
        return lang === 'en'
          ? `${name.en} did not change ${against.en}, so it is not explained.`
          : `${name.vi} không đổi ${against.vi}, nên không cần giải thích.`;
      const thr = sayAmount(b.threshold, lang);
      // 4.7: the rule, with the percent only.
      const q = b.percent !== null ? ` (${sayPercent(b.percent, lang)})` : '';
      const under =
        b.percentTest === false && b.amountTest === false
          ? lang === 'en'
            ? `under both the ${PERCENT_TEST}% test and the ${thr} amount test`
            : `dưới cả ngưỡng ${PERCENT_TEST}% và ngưỡng số tiền ${thr}`
          : b.percentTest === false
          ? lang === 'en'
            ? `under the ${PERCENT_TEST}% test`
            : `dưới ngưỡng ${PERCENT_TEST}%`
          : lang === 'en'
          ? `under the ${thr} amount test`
          : `dưới ngưỡng số tiền ${thr}`;
      return lang === 'en'
        ? `${name.en} moved ${sayAmount(
            b.change,
            lang
          )}${q}, ${under}, so it is not explained.`
        : `${name.vi} thay đổi ${sayAmount(
            b.change,
            lang
          )}${q}, ${under}, nên không cần giải thích.`;
    }
    const head =
      subject.kind === 'step'
        ? lang === 'en'
          ? `${name.en} was ${signed(b.change, lang)} in cash this period`
          : `${name.vi}: ${signed(b.change, lang)} tiền trong kỳ`
        : b.change === ZERO
        ? lang === 'en'
          ? `${name.en} did not change ${against.en}`
          : `${name.vi} không đổi ${against.vi}`
        : lang === 'en'
        ? `${name.en} ${b.change > ZERO ? 'rose' : 'fell'} ${sayAmount(
            b.change,
            lang
          )}${p} ${against.en}`
        : `${name.vi} ${b.change > ZERO ? 'tăng' : 'giảm'} ${sayAmount(
            b.change,
            lang
          )}${p} ${against.vi}`;
    const said = b.drivers.slice(0, SENTENCE_DRIVERS).map((k) => {
      const label =
        lang === 'vi'
          ? k.key === null
            ? NO_KEY[b.dimension]?.[1] ?? k.label
            : k.key === 'statementMoves' && b.isMovement
            ? STATEMENT_MOVES[1]
            : k.id.startsWith('\u0001') && REMAINDERS[k.key]
            ? REMAINDERS[k.key][1]
            : k.label
          : k.label;
      const flag = b.isMovement
        ? null
        : flagOf(k, b.dimension, b.isMovement, subject.area);
      const flagWord =
        flag === 'new'
          ? lang === 'en'
            ? ' (new)'
            : ' (mới)'
          : flag === 'gone'
          ? lang === 'en'
            ? ' (gone)'
            : ' (không còn)'
          : '';
      const amount =
        flag === 'new' && k.change > ZERO
          ? sayAmount(k.change, lang)
          : signed(k.change, lang);
      return `${label}${flagWord} ${amount}${pvWords(k.pv, lang)}`;
    });
    const restShown = b.drivers.length > SENTENCE_DRIVERS || b.rest !== null;
    const restAmount =
      b.drivers.slice(SENTENCE_DRIVERS).reduce((a, k) => a + k.change, ZERO) +
      (b.rest ?? ZERO);
    if (restShown)
      said.push(
        `${lang === 'en' ? 'the rest' : 'phần còn lại'} ${signed(
          restAmount,
          lang
        )}`
      );
    return said.length ? `${head}: ${said.join('; ')}.` : `${head}.`;
  };
  if (b.worth) {
    for (const k of b.drivers.slice(0, SENTENCE_DRIVERS)) {
      parts.push({
        part: 'driver',
        label: k.label,
        amount: s(k.change),
        flag: b.isMovement
          ? null
          : flagOf(k, b.dimension, b.isMovement, subject.area),
      });
      // Round 3: the price and volume an item's words give, each typed.
      if (k.pv && k.pv.case === 4) {
        if (k.pv.volume !== ZERO)
          parts.push({
            part: 'volume',
            label: k.label,
            amount: s(k.pv.volume),
          });
        if (k.pv.price !== ZERO)
          parts.push({ part: 'price', label: k.label, amount: s(k.pv.price) });
      } else if (k.pv && k.pv.case === 1)
        parts.push({ part: 'price', label: k.label, amount: s(k.pv.price) });
    }
    if (b.drivers.length > SENTENCE_DRIVERS || b.rest !== null)
      parts.push({
        part: 'rest',
        amount: s(
          b.drivers
            .slice(SENTENCE_DRIVERS)
            .reduce((a, k) => a + k.change, ZERO) + (b.rest ?? ZERO)
        ),
      });
  } else if (b.change !== ZERO) {
    parts.push({ part: 'threshold', amount: s(b.threshold) });
  }
  return { en: one('en'), vi: one('vi'), parts };
}

export type ExplainedChange = Awaited<ReturnType<typeof explainChange>>;

/**
 * Round 4 (Product/UX S4): what a subject can be split by, for the drivers
 * page's "Split by": leaving out what can't apply (4.5's refusals) and a
 * cost centre or project with nothing in either range. Nothing is written.
 */
export async function dimensionsFor(
  ctx: ToolContext,
  args: {
    subject: string;
    fromDate: string;
    toDate: string;
    base?: ChangeBase;
    party?: string;
  }
): Promise<ChangeDimension[]> {
  const { fyo } = ctx;
  const accounts = await loadAccounts(fyo);
  const labels = await accountLabels(fyo);
  const subject = await subjectOf(ctx, args.subject, accounts, labels);
  const base = args.base ?? 'previousPeriod';
  const out = new Set<ChangeDimension>(['account']);
  if (subject.kind === 'step')
    return DIMENSIONS.filter((d) =>
      ['account', 'party', 'document'].includes(d)
    );
  if (base !== 'budget') out.add('party').add('document');
  if (subject.area === 'pl') {
    const plan =
      base === 'budget'
        ? null
        : await comparisonFor(fyo, args.fromDate, args.toDate, base);
    const ranges = [
      { from: args.fromDate, to: args.toDate },
      ...(plan?.cmp ? [{ from: plan.cmp.fromDate, to: plan.cmp.toDate }] : []),
    ];
    const closing = await closingEntryNamesForStatements(fyo);
    for (const r of ranges)
      for (const row of await rowsOf(
        fyo,
        subject.accounts,
        r,
        closing,
        args.party
      )) {
        if (row.costCenter) out.add('costCenter');
        if (row.project) out.add('project');
      }
  }
  if (base !== 'budget') {
    const sources = await itemSourcesOf(fyo, subject.accounts, subject.area);
    if (sources && !(sources.stock && args.party !== undefined))
      out.add('item');
  }
  return DIMENSIONS.filter((d) => out.has(d));
}

/** Round 4: which of these keys are group accounts (a row that narrows to its subtree). */
export async function groupAccounts(
  fyo: Fyo,
  keys: (string | null)[]
): Promise<string[]> {
  const accounts = await loadAccounts(fyo);
  return keys.filter(
    (k): k is string => !!k && !!accounts.get(k)?.isGroup
  );
}
