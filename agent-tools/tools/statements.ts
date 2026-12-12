/**
 * Financial statements for agents (Spike 08; issues #2, #3, #4):
 * get_profit_and_loss, get_balance_sheet and get_general_ledger, built on
 * reports/ProfitAndLoss, reports/BalanceSheet and reports/GeneralLedger.
 *
 * The same conventions as get_trial_balance: dates are calendar days, both
 * ends inclusive; only live ledger rows (reverted = false), so a cancelled
 * document and its reversal both drop out; amounts are exact decimal
 * strings in the company currency (the reports sum the stored decimals with
 * pesa). `format: "csv"` gives the rows as CSV text in `csv` instead of the
 * row objects; the totals come either way. The CSV columns are fixed (see
 * *_CSV_COLUMNS, pinned in the tests).
 *
 * Comparative columns (issues #2 and #3 as widened): the P&L for the
 * previous period or the same period a year earlier, and the balance sheet
 * at the previous period's end, the same date a year earlier or a given
 * date. Both come from one report run over every column, so the current and
 * comparative figures share one account tree, row for row.
 *
 * `profitAndLoss` and `balanceSheetAt` are exported for the statements that
 * build on these (cash flow, changes in equity, Vietnam's B01a/B02-DNN):
 * each account row carries its rootType, accountType and accountNumber.
 */
import {
  packCode,
  packHead,
  packText,
  reportingPack,
  US_NONPROFIT,
} from 'models/statements/packWords';
import type { ReportingPack } from 'models/statements/packWords';
import { netAssetsWithRestrictionsAt } from 'models/baseModels/DonorRestriction/restrictions';
import { Fyo } from 'fyo';
import { isPesa } from 'fyo/utils';
import { DateTime } from 'luxon';
import { Money } from 'pesa';
import {
  fiscalYearStartOn,
  statedFiscalYear,
  yearOfStated,
} from 'models/fiscalYear';
import { monthsMap, getForwardDateRanges } from 'reports/AccountReport';
import { BalanceSheet } from 'reports/BalanceSheet/BalanceSheet';
import { GeneralLedger } from 'reports/GeneralLedger/GeneralLedger';
import {
  ProfitAndLoss,
  StatementSection,
} from 'reports/ProfitAndLoss/ProfitAndLoss';
import {
  AccountListNode,
  DateRange,
  DimensionFilter,
  LedgerEntry,
  Periodicity,
} from 'reports/types';
import { fieldError } from '../errors';
import { companyCurrency, dimensionsOfRow } from '../helpers';
import {
  accountRows,
  remarksOf,
  resolveAccount,
  treeOf,
} from '../ledgerAccounts';
import { addDays, moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { csvLine } from './vnReports';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import {
  fundActivity,
  fundPosition,
  FUND_WORDS,
} from 'models/fund/fundStatements';
import type { FundLine } from 'models/fund/fundStatements';

export const format = s.optional(
  s.enum(
    ['json', 'csv'] as const,
    '"json" (default): rows as objects. "csv": the rows as CSV text in `csv` instead, in fixed columns; the totals are given either way.'
  )
);

export const PERIODICITY: Record<string, Periodicity> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

/** At most this many periods (columns, comparative ones included). */
export const MAX_PERIODS = 120;

export const PL_COMPARE = ['previousPeriod', 'previousYear'] as const;
export type PlCompare = typeof PL_COMPARE[number];
export const BS_COMPARE = ['previousPeriodEnd', 'sameDateLastYear'] as const;
export type BsCompare = typeof BS_COMPARE[number];

export const PROFIT_AND_LOSS_CSV_COLUMNS = [
  'section',
  'account',
  'label',
  'parentAccount',
  'level',
  'isGroup',
  '<one column per period, headed by its label>',
  'total',
  '<with compare: one column per comparative period, headed by its label>',
  '<with compare: comparativeTotal>',
] as const;
export const BALANCE_SHEET_CSV_COLUMNS = [
  'section',
  'account',
  'label',
  'parentAccount',
  'level',
  'isGroup',
  'balance',
] as const;
export const GENERAL_LEDGER_CSV_COLUMNS = [
  'date',
  'account',
  'label',
  'party',
  'referenceType',
  'referenceName',
  'remark',
  'debit',
  'credit',
  'balance',
] as const;

const zero = (fyo: Fyo) => fyo.pesa(0);
const iso = (d: DateTime) => d.toISODate();
const day = (date: string) => DateTime.fromISO(date);
const isMonthEnd = (d: DateTime) => d.plus({ days: 1 }).day === 1;

/** A range's last day: ranges end exclusive. */
const lastDay = (r: DateRange) => iso(r.toDate.minus({ days: 1 }));

function periodLabel(from: string, to: string): string {
  if (from.endsWith('-01') && isMonthEnd(day(to))) {
    const a = from.slice(0, 7);
    const b = to.slice(0, 7);
    return a === b ? a : `${a}..${b}`;
  }
  return `${from}..${to}`;
}

export const periodOf = (r: DateRange) => {
  const from = iso(r.fromDate);
  const to = lastDay(r);
  return { label: periodLabel(from, to), fromDate: from, toDate: to };
};

export function checkPeriod(
  fromField: string,
  from: string,
  toField: string,
  to: string
) {
  if (to < from) {
    throw fieldError(toField, `must be on or after ${fromField} (${from})`);
  }
}

/** Every Money in a result as a decimal string. */
export function strings<T>(value: T): Strings<T> {
  if (isPesa(value)) return moneyToString(value) as Strings<T>;
  if (Array.isArray(value)) return value.map(strings) as Strings<T>;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, strings(v)])
    ) as Strings<T>;
  }
  return value as Strings<T>;
}
export type Strings<T> = T extends Money
  ? string
  : T extends (infer U)[]
  ? Strings<U>[]
  : T extends object
  ? { [K in keyof T]: Strings<T[K]> }
  : T;

export interface AccountLine {
  account: string;
  /** #48: what to show for it: its label, else its name (the key). */
  label: string;
  parentAccount: string | null;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  level: number;
  isGroup: boolean;
}

const accountLine = (n: AccountListNode): AccountLine => ({
  account: n.name,
  label: n.name,
  parentAccount: n.parentAccount ?? null,
  rootType: n.rootType,
  accountType: n.accountType ?? null,
  accountNumber: n.accountNumber ?? null,
  level: n.level ?? 0,
  isGroup: Boolean(n.isGroup),
});

/* ------------------------------------------------------------------ */
/* The answers' types (#72, #77; lead core-task r82)                   */
/* ------------------------------------------------------------------ */

/*
 * What get_profit_and_loss, get_balance_sheet and get_general_ledger
 * return, as types, so a caller (the UI, the design gallery) can name a
 * statement's rows. Types only: no figure, key or runtime path depends on
 * them. Amounts are exact decimal strings in the company currency.
 *
 * Each tool pins its answer to its type:
 * `const pinned: Pinned<typeof answer, T> = answer` compiles only when the
 * answer the tool builds and T have the same keys, with the same types,
 * optional in the same places, at every depth (else `pinned` is `never`).
 * ts-node type-checks what each spec run loads, so a key added, dropped,
 * renamed or retyped on one side only fails every spec that loads the tool,
 * and tsc.
 */

/** `true` when A and B are the same type (keys, their types, optionality, at every depth). */
export type Same<A, B> = (<G>() => G extends A ? 1 : 2) extends <
  G
>() => G extends B ? 1 : 2
  ? true
  : false;
/** B when A is the same type as B, else never (nothing but never is assignable to it). */
export type Pinned<A, B> = Same<A, B> extends true ? B : never;

/** A statement column: its label ("Jan 2027", "2027-01-01 – 2027-03-15") and days. */
export interface StatementPeriod {
  label: string;
  fromDate: string;
  toDate: string;
}

/** One amount per period, and their total. */
export interface StatementAmounts {
  amounts: string[];
  total: string;
}

/** A row's or a total's amounts; `comparative` only with compare. */
export interface StatementFigures extends StatementAmounts {
  comparative?: StatementAmounts;
}

/** `periodicity` as asked ("monthly" by default; "none": one column, #72). */
export type StatementPeriodicity = 'monthly' | 'quarterly' | 'yearly' | 'none';

/** The cost centre or project filter echoed: null: none; "unassigned": rows without one. */
export interface StatementDimensionFilter {
  costCenter: string | null;
  project: string | null;
}

/** A P&L account row: the account (tree order, `level`, `isGroup`) and its figures. */
export interface ProfitAndLossAccountRow
  extends AccountLine,
    StatementFigures {}

/** The P&L's `income` or `expense`: its account rows and the section total. */
export interface ProfitAndLossSection {
  accounts: ProfitAndLossAccountRow[];
  total: StatementFigures;
}

/** core2 r165: the year compared with, when it isn't 12 months (a first fiscal year), with its length for the page's words. */
export interface StatementComparisonYear {
  start: string;
  end: string;
  otherLength: true;
  length: { months: number; days: number };
}

/** `comparative` (with compare) on the P&L and the cash flow: the comparison's dates and periods. */
export interface StatementComparative {
  compare: PlCompare;
  fromDate: string;
  toDate: string;
  /** core2 r165: why the two columns differ in length (the year before is a first year of another length). */
  note?: string;
  fiscalYear?: StatementComparisonYear;
  periods: StatementPeriod[];
}

/** core2 r165: compare asked, none given (a whole first fiscal year that isn't 12 months: no earlier year in the books). */
export interface StatementNoComparison {
  compare: PlCompare;
  note: string;
}

interface ProfitAndLossHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  periodicity: StatementPeriodicity;
  closingEntries: 'included' | 'excluded';
  currency: string;
  source: string;
  /** Only with costCenter or project. */
  filters?: StatementDimensionFilter;
  periods: StatementPeriod[];
  comparative: StatementComparative | null;
  noComparison?: StatementNoComparison;
}

/** get_profit_and_loss (no groupBy, format json). */
export interface ProfitAndLossAnswer extends ProfitAndLossHead {
  income: ProfitAndLossSection;
  expense: ProfitAndLossSection;
  netProfit: StatementFigures;
}

/** get_profit_and_loss (no groupBy, format csv): the totals and the csv. */
export interface ProfitAndLossCsvAnswer extends ProfitAndLossHead {
  totalIncome: StatementFigures;
  totalExpense: StatementFigures;
  netProfit: StatementFigures;
  rowCount: number;
  csv: string;
}

/** A groupBy column: a cost centre's or project's name, or null for Unassigned. */
export interface StatementDimensionColumn {
  key: string | null;
  label: string;
}

/** A grouped P&L account row: one amount per column, and the total. */
export interface ProfitAndLossByDimensionAccountRow
  extends AccountLine,
    StatementAmounts {}

/** A grouped P&L section. */
export interface ProfitAndLossByDimensionSection {
  accounts: ProfitAndLossByDimensionAccountRow[];
  total: StatementAmounts;
}

interface ProfitAndLossByDimensionHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  /** #90: `netAssetClass` on a US nonprofit pack company only. */
  groupBy: 'costCenter' | 'project' | 'netAssetClass';
  closingEntries: 'included' | 'excluded';
  currency: string;
  source: string;
  columns: StatementDimensionColumn[];
}

/** get_profit_and_loss with groupBy (format json). */
export interface ProfitAndLossByDimensionAnswer
  extends ProfitAndLossByDimensionHead {
  income: ProfitAndLossByDimensionSection;
  expense: ProfitAndLossByDimensionSection;
  netProfit: StatementAmounts;
}

/** get_profit_and_loss with groupBy (format csv). */
export interface ProfitAndLossByDimensionCsvAnswer
  extends ProfitAndLossByDimensionHead {
  totalIncome: StatementAmounts;
  totalExpense: StatementAmounts;
  netProfit: StatementAmounts;
  rowCount: number;
  csv: string;
}

/** A balance-sheet account row; `comparativeBalance` only with a comparison. */
export interface BalanceSheetAccountRow extends AccountLine {
  balance: string;
  comparativeBalance?: string;
}

/** The balance sheet's `asset` or `liability`. */
export interface BalanceSheetSection {
  accounts: BalanceSheetAccountRow[];
  total: string;
  comparativeTotal?: string;
}

/** #90: net assets by class (a US nonprofit pack company only); they add up to `total`. */
export interface BalanceSheetNetAssets {
  withoutDonorRestrictions: string;
  withDonorRestrictions: string;
}

/** Equity's figures: its accounts, the profit not yet closed, the total. */
export interface BalanceSheetEquityFigures {
  accountsTotal: string;
  profitBroughtForward: string;
  profitForPeriod: string;
  total: string;
  netAssets?: BalanceSheetNetAssets;
}

/** The balance sheet's `equity`; `comparative` only with a comparison. */
export interface BalanceSheetEquity extends BalanceSheetEquityFigures {
  accounts: BalanceSheetAccountRow[];
  comparative?: BalanceSheetEquityFigures;
}

/** The balance sheet's totals at one date. */
export interface BalanceSheetTotals {
  totalAsset: string;
  totalLiability: string;
  totalEquity: string;
  totalLiabilityAndEquity: string;
  balanced: boolean;
}

/** The balance sheet's `comparative`: "date" when compareDate was given. */
export interface BalanceSheetComparative extends BalanceSheetTotals {
  compare: BsCompare | 'date';
  date: string;
  periodStart: string;
}

interface BalanceSheetHead extends BalanceSheetTotals {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  date: string;
  periodStart: string;
  currency: string;
  source: string;
  comparative: BalanceSheetComparative | null;
}

/** get_balance_sheet (format json). */
export interface BalanceSheetAnswer extends BalanceSheetHead {
  asset: BalanceSheetSection;
  liability: BalanceSheetSection;
  equity: BalanceSheetEquity;
}

/** get_balance_sheet (format csv). */
export interface BalanceSheetCsvAnswer extends BalanceSheetHead {
  rowCount: number;
  csv: string;
}

/** The general ledger's `filters`: what was asked, resolved. */
export interface GeneralLedgerFilters extends StatementDimensionFilter {
  account: string | null;
  /** The account's leaves (itself when it isn't a group); null without account. */
  accounts: string[] | null;
  party: string | null;
  referenceType: string | null;
  referenceName: string | null;
}

/** A `byDimension` row (with groupBy): one cost centre or project, or Unassigned (key null). */
export interface GeneralLedgerDimensionRow {
  key: string | null;
  label: string;
  debit: string;
  credit: string;
  balance: string;
}

/** A general ledger line, with the running balance after it. */
export interface GeneralLedgerLine {
  date: string;
  account: string;
  label: string;
  party: string | null;
  referenceType: string;
  referenceName: string;
  remark: string | null;
  debit: string;
  credit: string;
  balance: string;
  /** Only when set on the row (#42). */
  costCenter?: string;
  project?: string;
}

interface GeneralLedgerHead {
  fromDate: string;
  toDate: string;
  currency: string;
  source: string;
  filters: GeneralLedgerFilters;
  openingBalance: string;
  totals: { debit: string; credit: string };
  closingBalance: string;
  count: number;
  offset: number;
  limit: number;
  nextOffset: number | null;
  broughtForward: string;
  carriedForward: string;
  /** Only with groupBy. */
  byDimension?: GeneralLedgerDimensionRow[];
}

/** get_general_ledger (format json): one page of lines. */
export interface GeneralLedgerAnswer extends GeneralLedgerHead {
  lines: GeneralLedgerLine[];
}

/** get_general_ledger (format csv). */
export interface GeneralLedgerCsvAnswer extends GeneralLedgerHead {
  rowCount: number;
  csv: string;
}

/* ------------------------------------------------------------------ */
/* Profit and loss                                                     */
/* ------------------------------------------------------------------ */

/**
 * The comparison period for fromDate..toDate: the same dates a year earlier
 * (a month's last day stays its last day), or the period of the same length
 * just before it (in whole months when the range is whole months).
 */
export function comparisonRange(
  fromDate: string,
  toDate: string,
  compare: PlCompare
): { fromDate: string; toDate: string } {
  const f = day(fromDate);
  const t = day(toDate);
  if (compare === 'previousYear') {
    const pt = t.minus({ years: 1 });
    return {
      fromDate: iso(f.minus({ years: 1 })),
      toDate: iso(isMonthEnd(t) ? pt.endOf('month').startOf('day') : pt),
    };
  }

  if (fromDate.endsWith('-01') && isMonthEnd(t)) {
    const months = (t.year - f.year) * 12 + t.month - f.month + 1;
    return {
      fromDate: iso(f.minus({ months })),
      toDate: iso(f.minus({ days: 1 })),
    };
  }
  const days = Math.round(t.diff(f, 'days').days) + 1;
  return {
    fromDate: iso(f.minus({ days })),
    toDate: iso(f.minus({ days: 1 })),
  };
}

/**
 * core2 r165 (P3; Product/UX words-core2-r165 W2): which whole first fiscal
 * years get no "previous year" column. (a) "otherLength": only a first year
 * that isn't 12 months (built); (b) "every": every company's first year,
 * which changes what 12-month companies see: the lead routes it to the
 * Human, and widening is this one value.
 */
export const FIRST_YEAR_NO_COMPARISON: 'otherLength' | 'every' = 'otherLength';
export const NO_EARLIER_YEAR_NOTE =
  "There's no earlier year in these books to compare with.";

const counted = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Whole months, then days, from start to the day after end. */
export function yearLength(start: string, end: string) {
  const a = day(start);
  const b = day(end).plus({ days: 1 });
  const months = Math.floor(b.diff(a, 'months').months);
  const days = Math.round(b.diff(a.plus({ months }), 'days').days);
  return { months, days };
}

/**
 * core2 r165 (P3 of plan-first-year-15m.md): the comparison for
 * fromDate..toDate. "previousYear" on a whole fiscal year (models/
 * fiscalYear) is the whole fiscal year before it, whatever their lengths,
 * as the statutory forms have compared since core2 r137; with a note (W1)
 * when that year isn't 12 months. A whole first fiscal year that isn't 12
 * months gets none (W2, FIRST_YEAR_NO_COMPARISON). Otherwise
 * comparisonRange's dates, refused when they overlap the range (W3). For a
 * 12-month company every answer is comparisonRange's.
 */
export async function comparisonFor(
  fyo: Fyo,
  fromDate: string,
  toDate: string,
  compare: PlCompare
): Promise<{
  cmp: {
    fromDate: string;
    toDate: string;
    note?: string;
    fiscalYear?: StatementComparisonYear;
  } | null;
  noComparison?: StatementNoComparison;
}> {
  if (compare === 'previousYear') {
    const stated = await statedFiscalYear(fyo);
    const fy = yearOfStated(stated, fromDate);
    if (stated && fy.start === fromDate && fy.end === toDate) {
      const first = fy.start === stated.start && fy.end === stated.end;
      if (
        first &&
        (FIRST_YEAR_NO_COMPARISON === 'every' || stated.otherLength)
      ) {
        return { cmp: null, noComparison: { compare, note: NO_EARLIER_YEAR_NOTE } };
      }
      const before = yearOfStated(stated, addDays(fy.start, -1));
      if (before.otherLength) {
        const length = yearLength(before.start, before.end);
        const words =
          length.days && length.months
            ? `${counted(length.months, 'month')} and ${counted(length.days, 'day')}`
            : length.months
            ? counted(length.months, 'month')
            : counted(length.days, 'day');
        return {
          cmp: {
            fromDate: before.start,
            toDate: before.end,
            note: `The year before is the first fiscal year, ${before.start} – ${before.end}: ${words}, not 12, so the two columns cover different lengths of time.`,
            fiscalYear: {
              start: before.start,
              end: before.end,
              otherLength: true,
              length,
            },
          },
        };
      }
    }
  }
  const cmp = comparisonRange(fromDate, toDate, compare);
  if (cmp.toDate >= fromDate) {
    throw fieldError(
      'compare',
      `${String(compare)} gives ${cmp.fromDate}..${cmp.toDate}, which overlaps the range: compare a whole fiscal year, a range of at most a year, or use previousPeriod.`
    );
  }
  return { cmp };
}

export interface Figures {
  amounts: Money[];
  total: Money;
  comparative?: { amounts: Money[]; total: Money };
}

/**
 * The profit and loss for fromDate..toDate in periods, and optionally for a
 * comparison period in the same periods; also used by get_balance_sheet for
 * the period's profit.
 */
export async function profitAndLoss(
  fyo: Fyo,
  options: {
    fromDate: string;
    toDate: string;
    periodicity?: Periodicity;
    compare?: PlCompare;
    /** Count posted year-end closing entries (default: leave them out). */
    includeClosingEntries?: boolean;
    /** #72: one period, the whole range, whatever its length. */
    wholeRange?: boolean;
    /**
     * #42 P3: only a cost centre's rows (with the centres under it) or a
     * project's; null: the rows without one ("unassigned").
     */
    dimensions?: DimensionFilter;
  }
) {
  const { fromDate, toDate, compare } = options;
  const months = monthsMap[options.periodicity ?? 'Monthly'];
  const ranges = (from: string, to: string): DateRange[] =>
    options.wholeRange
      ? [{ fromDate: day(from), toDate: day(to).plus({ days: 1 }) }]
      : getForwardDateRanges(day(from), day(to).plus({ days: 1 }), months);

  const main = ranges(fromDate, toDate);
  // core2 r165: by the fiscal year (comparisonFor).
  const plan = compare
    ? await comparisonFor(fyo, fromDate, toDate, compare)
    : { cmp: null };
  const cmp = plan.cmp;
  const comp = cmp ? ranges(cmp.fromDate, cmp.toDate) : [];
  if (main.length + comp.length > MAX_PERIODS) {
    throw fieldError(
      'periodicity',
      `gives ${
        main.length + comp.length
      } periods; at most ${MAX_PERIODS} (choose a longer periodicity or a shorter range)`
    );
  }

  // One run over every column: one account tree for all of them.
  const report = new ProfitAndLoss(fyo);
  report.basedOn = 'Date Range';
  report.periodicity = options.periodicity ?? 'Monthly';
  report.fromDate = cmp ? cmp.fromDate : fromDate;
  report.toDate = toDate;
  report._dateRanges = [...comp, ...main];
  report.excludeClosingEntries = !options.includeClosingEntries;
  report.dimensions = options.dimensions;
  await report._setRawData();
  const statement = await report.getStatement();

  const figures = (n: AccountListNode): Figures => {
    const of = (rs: DateRange[]) => {
      const amounts = rs.map((r) => n.valueMap?.get(r)?.balance ?? zero(fyo));
      return {
        amounts,
        total: amounts.reduce((a, v) => a.add(v), zero(fyo)),
      };
    };
    return cmp ? { ...of(main), comparative: of(comp) } : of(main);
  };
  const section = (sec: StatementSection) => ({
    accounts: sec.accounts.map((n) => ({ ...accountLine(n), ...figures(n) })),
    total: figures(sec.total),
  });

  return {
    periods: main.map(periodOf),
    comparative: cmp
      ? { compare: compare!, ...cmp, periods: comp.map(periodOf) }
      : null,
    ...(plan.noComparison ? { noComparison: plan.noComparison } : {}),
    income: section(statement.income),
    expense: section(statement.expense),
    netProfit: figures(statement.profit),
  };
}

/**
 * Pacioli (#42 P3, lead core2-task r71): the P&L for fromDate..toDate in
 * columns by cost centre or project: one column per value found on the
 * period's income and expense rows, then "unassigned" (rows without one),
 * then the total. Each column is the P&L itself with that filter, so it
 * follows the P&L's rules: posted closing entries left out unless asked
 * (#49), so a year's close, which zeroes each account without a centre,
 * never swells "unassigned". The columns add up to the total, account by
 * account. A cost centre column is a leaf (rows go to leaves only); a
 * group's figure is its children's sum (filter the P&L by the group).
 */
/** #90: the Statement of Activities' columns, in ASC 958's order. */
export const NET_ASSET_CLASS_COLUMNS = [
  { key: 'withoutDonorRestrictions', label: 'Without donor restrictions' },
  { key: 'withDonorRestrictions', label: 'With donor restrictions' },
] as const;

export async function profitAndLossByDimension(
  fyo: Fyo,
  options: {
    fromDate: string;
    toDate: string;
    by: 'costCenter' | 'project' | 'netAssetClass';
    includeClosingEntries?: boolean;
  }
) {
  const { fromDate, toDate, by } = options;
  const run = (dimensions?: DimensionFilter) =>
    profitAndLoss(fyo, {
      fromDate,
      toDate,
      periodicity: 'Yearly',
      includeClosingEntries: options.includeClosingEntries,
      dimensions,
    });
  const whole = await run();
  const parts: Awaited<ReturnType<typeof profitAndLoss>>[] = [];
  let columns: { key: string | null; label: string }[];
  if (by === 'netAssetClass') {
    // #90 (US nonprofit pack): the Statement of Activities' two columns. A
    // row naming a donor restriction is with donor restrictions; the two
    // add up to the total, account by account.
    columns = NET_ASSET_CLASS_COLUMNS.map((c) => ({ ...c }));
    for (const c of NET_ASSET_CLASS_COLUMNS)
      parts.push(await run({ netAssetClass: c.key }));
  } else {
    // The values on the period's rows (live rows, any account: only income
    // and expense rows carry one).
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [by],
      filters: {
        reverted: false,
        date: ['<', addDays(toDate, 1), '>=', fromDate],
        [by]: ['!=', ''],
      },
    })) as Record<string, unknown>[];
    const values = [
      ...new Set(
        rows
          .map((r) => r[by])
          .filter((v): v is string => typeof v === 'string' && !!v)
      ),
    ].sort((a, b) => a.localeCompare(b));
    columns = [
      ...values.map((v) => ({ key: v, label: v })),
      { key: null, label: 'Unassigned' },
    ];
    for (const c of columns) {
      parts.push(await run({ [by]: c.key }));
    }
  }
  const totalsOf = (
    pick: (pl: Awaited<ReturnType<typeof profitAndLoss>>) => {
      accounts: (AccountLine & Figures)[];
    }
  ) => {
    const byAccount = parts.map(
      (pl) => new Map(pick(pl).accounts.map((a) => [a.account, a.total]))
    );
    return pick(whole).accounts.map((a) => {
      const amounts = byAccount.map((m) => m.get(a.account) ?? zero(fyo));
      return { ...a, amounts, total: a.total };
    });
  };
  const sectionOf = (key: 'income' | 'expense') => ({
    accounts: totalsOf((pl) => pl[key]).map(
      ({ comparative: _c, ...rest }) => rest
    ),
    total: {
      amounts: parts.map((pl) => pl[key].total.total),
      total: whole[key].total.total,
    },
  });
  return {
    by,
    fromDate,
    toDate,
    columns: columns.map((c) => ({ key: c.key, label: c.label })),
    income: sectionOf('income'),
    expense: sectionOf('expense'),
    netProfit: {
      amounts: parts.map((pl) => pl.netProfit.total),
      total: whole.netProfit.total,
    },
  };
}

/* ------------------------------------------------------------------ */
/* #42 P4 step 4 (lead r120): by cost centre and project               */
/* ------------------------------------------------------------------ */

export const dimensionFilterInputs = {
  costCenter: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          '#42: only the rows of this cost centre, with the centres under it (a group takes all its descendants); null: the rows with no cost centre (unassigned). Only income and expense rows carry one.',
      })
    )
  ),
  project: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          "#42: only this project's rows; null: the rows with no project (unassigned).",
      })
    )
  ),
};

/** The filter given, each name checked (NOT_FOUND on its field); undefined: none. */
export async function dimensionFilterOf(
  fyo: Fyo,
  args: { costCenter?: string | null; project?: string | null }
): Promise<DimensionFilter | undefined> {
  if (args.costCenter === undefined && args.project === undefined)
    return undefined;
  if (args.costCenter && !(await fyo.db.exists('CostCenter', args.costCenter)))
    throw fieldError(
      'costCenter',
      `cost centre "${args.costCenter}" does not exist (see list_dimensions)`,
      'NOT_FOUND'
    );
  if (args.project && !(await fyo.db.exists('Project', args.project)))
    throw fieldError(
      'project',
      `project "${args.project}" does not exist (see list_dimensions)`,
      'NOT_FOUND'
    );
  return {
    ...(args.costCenter !== undefined ? { costCenter: args.costCenter } : {}),
    ...(args.project !== undefined ? { project: args.project } : {}),
  };
}

/** The filter as the result echoes it (null: unassigned; absent: none). */
export const filterEcho = (d: DimensionFilter | undefined) => ({
  costCenter: d && 'costCenter' in d ? d.costCenter ?? 'unassigned' : null,
  project: d && 'project' in d ? d.project ?? 'unassigned' : null,
});

const plInput = s.object({
  fromDate: s.date('First day of the first period (inclusive).'),
  toDate: s.date('Last day of the last period (inclusive).'),
  periodicity: s.optional(
    s.enum(
      ['monthly', 'quarterly', 'yearly', 'none'] as const,
      'Length of each period (column), counted from fromDate: "monthly" (default), "quarterly" or "yearly". The last period ends at toDate. "none": one period, the whole range, whatever its length.'
    )
  ),
  includeClosingEntries: s.optional(
    s.boolean(
      'Count posted closing entries (default false: a closed year shows its activity, not the entries that moved its result to equity). Closing entries are those of type Closing Entry and closes recognised by their accounts (made by hand or imported; into retained earnings or a sole proprietor’s capital), the same ones get_cash_flow_statement and get_changes_in_equity leave out.'
    )
  ),
  compare: s.optional(
    s.enum(
      PL_COMPARE,
      'Add comparative columns: "previousYear" (the same dates a year earlier; the range must be at most a year; core2 r165: a whole fiscal year compares with the whole fiscal year before it, whatever its length, with `comparative.note` and `comparative.fiscalYear` when that year isn\'t 12 months, and a whole first fiscal year that isn\'t 12 months gets none: `comparative` null and `noComparison` {compare, note}) or "previousPeriod" (the period of the same length just before fromDate, in whole months when the range is whole months), in the same periodicity.'
    )
  ),
  ...dimensionFilterInputs,
  groupBy: s.optional(
    s.enum(
      ['costCenter', 'project', 'netAssetClass', 'fund'] as const,
      '#104 P1b, a homeowners\' or condo association only: "fund" gives the Statement of revenues, expenses and changes in fund balances: each income and expense account in its fund\'s column ("Operating fund", "Reserve fund"), then "Total"; "Excess (deficit) of revenues over expenses"; then per fund "Fund balance at start", the excess, "Transfers in (out)" and "Fund balance at end" (changesInFundBalances). Not with periodicity, compare, costCenter, project or format csv. #42: one column per cost centre (or project) found on the range\'s income and expense rows, then Unassigned (rows without one), then the total, over the whole range; the columns add up to the total, account by account. A cost centre column is a leaf (a group\'s figure: filter by the group). #90, a US nonprofit pack company only: "netAssetClass" gives the Statement of Activities in two columns, "withoutDonorRestrictions" and "withDonorRestrictions" (a row naming a donor restriction), then the total; 4800 Net assets released from restrictions reads +X / −X / 0. Not with periodicity, compare, costCenter or project.'
    )
  ),
  format,
});

export const getProfitAndLossTool: ReadTool = {
  name: 'get_profit_and_loss',
  kind: 'read',
  description:
    'Profit and loss (income statement) for fromDate..toDate (both inclusive) from the live ledger, in periods of a periodicity counted from fromDate (monthly by default; the last period ends at toDate). `income` and `expense` each list their account tree in order (`level` 0 for a root, `isGroup` for a group, which includes its accounts; `rootType`, `accountType`, `accountNumber`) with one amount per period and a `total`, and the section total; income is credit − debit, expense debit − credit. `netProfit` = income − expense, per period and in total; it equals the trial balance\'s income and expense accounts for the same dates. `compare` adds comparative figures (`comparative` on each row and total, the comparison dates and periods in `comparative` at the top): the same period a year earlier, or the previous period. Amounts are exact decimal strings in the company currency. Each account row also has `label` (#48: its label, else its name; `account` stays the key). format "csv" gives the rows in the columns section, account, label, parentAccount, level, isGroup, one column per period (headed by its label), total, and with compare one column per comparative period and comparativeTotal.',
  input: plInput,
  async run(ctx, args: InferShape<typeof plInput.shape>) {
    const { fyo } = ctx;
    checkPeriod('fromDate', args.fromDate, 'toDate', args.toDate);
    if (args.groupBy === 'fund') return fundProfitAndLoss(fyo, args);
    if (args.groupBy) return groupedProfitAndLoss(fyo, args);
    const periodicity = args.periodicity ?? 'monthly';
    const dimensions = await dimensionFilterOf(fyo, args);
    const pl = strings(
      await profitAndLoss(fyo, {
        fromDate: args.fromDate,
        toDate: args.toDate,
        // #72: "none" is one period over the whole range.
        periodicity: PERIODICITY[periodicity] ?? 'Yearly',
        wholeRange: periodicity === 'none',
        compare: args.compare,
        includeClosingEntries: args.includeClosingEntries,
        dimensions,
      })
    );

    // #48: each account row shows its label (else its name), the key kept.
    const labels = await accountLabels(fyo);
    for (const sec of [pl.income, pl.expense]) {
      for (const a of sec.accounts) a.label = labelOf(labels, a.account);
    }

    // #89: a pack company's statement name and words (packWords.ts).
    const pack = await reportingPack(fyo);
    const head = {
      ...packHead(pack, 'profitAndLoss'),
      fromDate: args.fromDate,
      toDate: args.toDate,
      periodicity,
      closingEntries: args.includeClosingEntries
        ? ('included' as const)
        : ('excluded' as const),
      currency: companyCurrency(fyo),
      source:
        'reports/ProfitAndLoss (entry selection, periods, account tree); exact pesa sums',
      // #42: the dimension filter (null: none; "unassigned": rows without one).
      ...(dimensions ? { filters: filterEcho(dimensions) } : {}),
      periods: pl.periods,
      comparative: pl.comparative,
      ...(pl.noComparison ? { noComparison: pl.noComparison } : {}),
    };

    if (args.format !== 'csv') {
      const answer = {
        ...head,
        income: pl.income,
        expense: pl.expense,
        netProfit: pl.netProfit,
      };
      const pinned: Pinned<typeof answer, ProfitAndLossAnswer> = answer;
      return pinned;
    }

    type Row = Strings<Figures>;
    const values = (v: Row) => [
      ...v.amounts,
      v.total,
      ...(pl.comparative
        ? [...v.comparative!.amounts, v.comparative!.total]
        : []),
    ];
    const row = (section: string, a: AccountLine & Row) =>
      csvLine([
        section,
        a.account,
        a.label,
        a.parentAccount,
        a.level,
        a.isGroup ? 1 : 0,
        ...values(a),
      ]);
    const totalRow = (section: string, generic: string, v: Row) => {
      const label = packText(pack, generic);
      return csvLine([
        packCode(pack, section),
        label,
        label,
        '',
        '',
        '',
        ...values(v),
      ]);
    };
    const lines = [
      csvLine([
        ...PROFIT_AND_LOSS_CSV_COLUMNS.slice(0, 6),
        ...pl.periods.map((p) => p.label),
        'total',
        ...(pl.comparative
          ? [...pl.comparative.periods.map((p) => p.label), 'comparativeTotal']
          : []),
      ]),
      ...pl.income.accounts.map((a) => row('income', a)),
      totalRow('income', 'Total Income', pl.income.total),
      ...pl.expense.accounts.map((a) => row('expense', a)),
      totalRow('expense', 'Total Expense', pl.expense.total),
      totalRow('netProfit', 'Net Profit', pl.netProfit),
    ];
    const answer = {
      ...head,
      totalIncome: pl.income.total,
      totalExpense: pl.expense.total,
      netProfit: pl.netProfit,
      rowCount: pl.income.accounts.length + pl.expense.accounts.length,
      csv: `${lines.join('\n')}\n`,
    };
    const pinned: Pinned<typeof answer, ProfitAndLossCsvAnswer> = answer;
    return pinned;
  },
};

/* ------------------------------------------------------------------ */
/* Balance sheet                                                       */
/* ------------------------------------------------------------------ */

/**
 * The first day of the fiscal year that contains `date`. core2 r163: from
 * models/fiscalYear (the one year model).
 */
export async function fiscalYearStartOf(
  fyo: Fyo,
  date: string
): Promise<string> {
  return fiscalYearStartOn(fyo, date);
}

export interface BalanceSheetColumn {
  date: string;
  periodStart: string;
  totalAsset: Money;
  totalLiability: Money;
  equityAccounts: Money;
  profitBroughtForward: Money;
  profitForPeriod: Money;
  totalEquity: Money;
  totalLiabilityAndEquity: Money;
  balanced: boolean;
  /** #90: a US nonprofit pack company only: net assets with donor restrictions. */
  netAssetsWith?: Money;
}

/**
 * The balance sheet at several dates (oldest first), from one report run so
 * the columns share one account tree; each column's profit is split at its
 * own periodStart. Account rows carry `balances[i]` for `dates[i]`.
 */
export async function balanceSheetAt(
  fyo: Fyo,
  columns: { date: string; periodStart: string }[]
) {
  for (const c of columns) {
    checkPeriod('periodStart', c.periodStart, 'date', c.date);
  }
  const report = new BalanceSheet(fyo);
  report.basedOn = 'Date Range';
  report.fromDate = columns[0].date;
  report.toDate = columns[columns.length - 1].date;
  // Rows before the first range count in it; each column accumulates.
  report._dateRanges = columns.map((c, i) => ({
    fromDate: i ? day(columns[i - 1].date).plus({ days: 1 }) : day(c.date),
    toDate: day(c.date).plus({ days: 1 }),
  }));
  await report._setRawData();
  const statement = await report.getStatement();
  const ranges = report._dateRanges;
  const balances = (n: AccountListNode) =>
    ranges.map((r) => n.valueMap?.get(r)?.balance ?? zero(fyo));

  const out: BalanceSheetColumn[] = [];
  // #90: net assets by class on a US nonprofit pack company.
  const pack = (await reportingPack(fyo)) === US_NONPROFIT;
  for (const [i, c] of columns.entries()) {
    const at = (n: AccountListNode) => balances(n)[i];
    const forPeriod = (
      await profitAndLoss(fyo, {
        fromDate: c.periodStart,
        toDate: c.date,
        periodicity: 'Yearly',
        // The profit not yet closed: a posted closing entry has moved it.
        includeClosingEntries: true,
      })
    ).netProfit.total;
    const totalAsset = at(statement.asset.total);
    const totalLiabilityAndEquity = at(statement.totalLiabilityAndEquity);
    const netAssetsWith = pack
      ? await netAssetsWithRestrictionsAt(fyo, c.date)
      : undefined;
    out.push({
      date: c.date,
      periodStart: c.periodStart,
      totalAsset,
      totalLiability: at(statement.liability.total),
      equityAccounts: at(statement.equity.total),
      profitBroughtForward: at(statement.profit).sub(forPeriod),
      profitForPeriod: forPeriod,
      totalEquity: at(statement.totalEquity),
      totalLiabilityAndEquity,
      balanced: totalAsset.eq(totalLiabilityAndEquity),
      ...(netAssetsWith ? { netAssetsWith } : {}),
    });
  }

  const section = (sec: StatementSection) =>
    sec.accounts.map((n) => ({ ...accountLine(n), balances: balances(n) }));
  return {
    columns: out,
    asset: section(statement.asset),
    liability: section(statement.liability),
    equity: section(statement.equity),
  };
}

const bsInput = s.object({
  date: s.date(
    'The balance sheet date (inclusive): balances after every live row up to and including it.'
  ),
  periodStart: s.optional(
    s.date(
      "First day of the period whose profit is shown as the period's profit (default: the start of the fiscal year that contains date). Profit before it is shown as profit brought forward. Both are carried into equity."
    )
  ),
  compare: s.optional(
    s.enum(
      BS_COMPARE,
      'Add a comparative column: "previousPeriodEnd" (the day before periodStart: with the default periodStart, the previous fiscal year\'s closing date) or "sameDateLastYear". Or give compareDate.'
    )
  ),
  compareDate: s.optional(
    s.date(
      'Add a comparative column at this date (before date). Not with compare.'
    )
  ),
  groupBy: s.optional(
    s.enum(
      ['fund'] as const,
      '#104 P1b, a homeowners\' or condo association only: one column per fund ("Operating fund", "Reserve fund"), then "Total"; each fund\'s assets equal its liabilities plus its fund balance. What the funds owe each other is worded by balance, "Due from {other} fund" (an asset) or "Due to {other} fund" (a liability), and is 0 in Total. Not with compare, compareDate or format csv.'
    )
  ),
  format,
});

export const getBalanceSheetTool: ReadTool = {
  name: 'get_balance_sheet',
  kind: 'read',
  description:
    'Balance sheet as at a date from the live ledger: every row up to and including that date. `asset`, `liability` and `equity` each list their account tree in order (`level`, `isGroup`, `rootType`, `accountType`, `accountNumber`) with a `balance`, and the section total; assets are debit − credit, liabilities and equity credit − debit. Frappe Books posts no closing entries, so the profit not yet moved to an equity account is carried into equity: `equity.profitBroughtForward` (all income − expense before periodStart), `equity.profitForPeriod` (periodStart..date, which equals get_profit_and_loss for those dates) and `equity.total` = equity accounts + both. `totalLiabilityAndEquity` = liabilities + equity, and `balanced` says whether it equals total assets. periodStart defaults to the start of the fiscal year that contains date. `compare` ("previousPeriodEnd", "sameDateLastYear") or `compareDate` adds a comparative column: `comparativeBalance` on each account, `comparativeTotal` on each section, `equity.comparative`, and the comparative totals with their date and periodStart (the start of the fiscal year that contains it) in `comparative`. Amounts are exact decimal strings in the company currency. Each account row also has `label` (#48: its label, else its name; `account` stays the key). format "csv" gives the rows in the columns section, account, label, parentAccount, level, isGroup, balance, and with a comparison comparativeBalance.',
  input: bsInput,
  async run(ctx, args: InferShape<typeof bsInput.shape>) {
    const { fyo } = ctx;
    if (args.groupBy === 'fund') {
      for (const field of ['compare', 'compareDate'] as const)
        if (args[field] !== undefined)
          throw fieldError('groupBy', `groupBy "fund" isn't combined with ${field}`);
      if (args.format === 'csv')
        throw fieldError('format', 'groupBy "fund" answers in JSON; ask without format');
      const p = await fundPosition(fyo, args.date);
      if (!p) throw fieldError('groupBy', NOT_AN_ASSOCIATION);
      const answer: FundBalanceSheetAnswer = {
        title: 'Balance sheet by fund',
        reportingPack: await reportingPack(fyo),
        date: args.date,
        groupBy: 'fund' as const,
        currency: companyCurrency(fyo),
        source:
          'models/fund/fundStatements.ts fundPosition (ledger rows by fund); exact pesa sums',
        columns: [...p.columns, FUND_WORDS.total],
        assets: p.assets.map(fundLineOut),
        totalAssets: fundLineOut(p.totalAssets),
        liabilities: p.liabilities.map(fundLineOut),
        totalLiabilities: fundLineOut(p.totalLiabilities),
        fundBalances: fundLineOut(p.fundBalances),
        balanced: p.balanced,
      };
      return answer;
    }
    const periodStart =
      args.periodStart ?? (await fiscalYearStartOf(fyo, args.date));
    checkPeriod('periodStart', periodStart, 'date', args.date);
    if (args.compare && args.compareDate) {
      throw fieldError('compareDate', 'give compare or compareDate, not both');
    }
    let compareDate = args.compareDate ?? null;
    if (args.compare === 'previousPeriodEnd') {
      compareDate = addDays(periodStart, -1);
    } else if (args.compare === 'sameDateLastYear') {
      const d = day(args.date);
      const before = d.minus({ years: 1 });
      compareDate = iso(
        isMonthEnd(d) ? before.endOf('month').startOf('day') : before
      );
    }
    if (compareDate !== null && compareDate >= args.date) {
      throw fieldError(
        args.compareDate ? 'compareDate' : 'compare',
        `the comparison date ${compareDate} must be before date (${args.date})`
      );
    }

    const columns = [{ date: args.date, periodStart }];
    if (compareDate) {
      columns.unshift({
        date: compareDate,
        periodStart: await fiscalYearStartOf(fyo, compareDate),
      });
    }
    const bs = await balanceSheetAt(fyo, columns);
    const cur = bs.columns.length - 1;
    const prev = compareDate ? 0 : null;
    const money = (v: Money) => moneyToString(v);

    // #48: each account row shows its label (else its name), the key kept.
    const labels = await accountLabels(fyo);
    const section = (
      rows: (AccountLine & { balances: Money[] })[],
      total: (c: BalanceSheetColumn) => Money
    ) => ({
      accounts: rows.map(({ balances, ...line }) => ({
        ...line,
        label: labelOf(labels, line.account),
        balance: money(balances[cur]),
        ...(prev === null ? {} : { comparativeBalance: money(balances[prev]) }),
      })),
      total: money(total(bs.columns[cur])),
      ...(prev === null
        ? {}
        : { comparativeTotal: money(total(bs.columns[prev])) }),
    });
    const equityOf = (c: BalanceSheetColumn) => ({
      accountsTotal: money(c.equityAccounts),
      profitBroughtForward: money(c.profitBroughtForward),
      profitForPeriod: money(c.profitForPeriod),
      total: money(c.totalEquity),
      ...(c.netAssetsWith
        ? {
            netAssets: {
              withoutDonorRestrictions: money(
                c.totalEquity.sub(c.netAssetsWith)
              ),
              withDonorRestrictions: money(c.netAssetsWith),
            },
          }
        : {}),
    });
    const totalsOf = (c: BalanceSheetColumn) => ({
      totalAsset: money(c.totalAsset),
      totalLiability: money(c.totalLiability),
      totalEquity: money(c.totalEquity),
      totalLiabilityAndEquity: money(c.totalLiabilityAndEquity),
      balanced: c.balanced,
    });

    const asset = section(bs.asset, (c) => c.totalAsset);
    const liability = section(bs.liability, (c) => c.totalLiability);
    const equityRows = section(bs.equity, (c) => c.equityAccounts);
    const equity = {
      accounts: equityRows.accounts,
      ...equityOf(bs.columns[cur]),
      ...(prev === null ? {} : { comparative: equityOf(bs.columns[prev]) }),
    };
    // #89: a pack company's statement name and words (packWords.ts).
    const pack = await reportingPack(fyo);
    const head = {
      ...packHead(pack, 'balanceSheet'),
      date: args.date,
      periodStart,
      currency: companyCurrency(fyo),
      source:
        'reports/BalanceSheet (entry selection, account tree, profit not closed); exact pesa sums',
    };
    const comparative =
      prev === null
        ? null
        : {
            compare: args.compare ?? ('date' as const),
            date: bs.columns[prev].date,
            periodStart: bs.columns[prev].periodStart,
            ...totalsOf(bs.columns[prev]),
          };
    const totals = totalsOf(bs.columns[cur]);

    if (args.format !== 'csv') {
      const answer = {
        ...head,
        asset,
        liability,
        equity,
        ...totals,
        comparative,
      };
      const pinned: Pinned<typeof answer, BalanceSheetAnswer> = answer;
      return pinned;
    }

    const withCmp = (current: string, previous?: string) =>
      prev === null ? [current] : [current, previous ?? ''];
    const row = (
      section: string,
      a: AccountLine & { balance: string; comparativeBalance?: string }
    ) =>
      csvLine([
        section,
        a.account,
        a.label,
        a.parentAccount,
        a.level,
        a.isGroup ? 1 : 0,
        ...withCmp(a.balance, a.comparativeBalance),
      ]);
    const totalRow = (
      section: string,
      generic: string,
      pick: (c: BalanceSheetColumn) => Money
    ) => {
      const label = packText(pack, generic);
      return csvLine([
        packCode(pack, section),
        label,
        label,
        '',
        '',
        '',
        ...withCmp(
          money(pick(bs.columns[cur])),
          prev === null ? undefined : money(pick(bs.columns[prev]))
        ),
      ]);
    };
    const lines = [
      csvLine([
        ...BALANCE_SHEET_CSV_COLUMNS,
        ...(prev === null ? [] : ['comparativeBalance']),
      ]),
      ...asset.accounts.map((a) => row('asset', a)),
      totalRow('asset', 'Total Asset', (c) => c.totalAsset),
      ...liability.accounts.map((a) => row('liability', a)),
      totalRow('liability', 'Total Liability', (c) => c.totalLiability),
      ...equity.accounts.map((a) => row(packCode(pack, 'equity'), a)),
      totalRow(
        'equity',
        'Profit Brought Forward',
        (c) => c.profitBroughtForward
      ),
      totalRow('equity', 'Profit for the Period', (c) => c.profitForPeriod),
      totalRow('equity', 'Total Equity', (c) => c.totalEquity),
      // #90: net assets by class (a pack company only).
      ...(bs.columns[cur].netAssetsWith
        ? [
            totalRow(
              'netAssets',
              'Net assets without donor restrictions',
              (c) => c.totalEquity.sub(c.netAssetsWith ?? zero(fyo))
            ),
            totalRow(
              'netAssets',
              'Net assets with donor restrictions',
              (c) => c.netAssetsWith ?? zero(fyo)
            ),
          ]
        : []),
      totalRow(
        'total',
        'Total Liability and Equity',
        (c) => c.totalLiabilityAndEquity
      ),
    ];
    const answer = {
      ...head,
      ...totals,
      comparative,
      rowCount:
        asset.accounts.length +
        liability.accounts.length +
        equity.accounts.length,
      csv: `${lines.join('\n')}\n`,
    };
    const pinned: Pinned<typeof answer, BalanceSheetCsvAnswer> = answer;
    return pinned;
  },
};

/* ------------------------------------------------------------------ */
/* General ledger                                                      */
/* ------------------------------------------------------------------ */

/**
 * Every document type that posts ledger rows: models/posting/gate.ts
 * POSTING_SCHEMAS (testStockTools pins that the two agree).
 */
export const GL_REFERENCE_TYPES = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
] as const;

const glInput = s.object({
  fromDate: s.date('First day (inclusive).'),
  toDate: s.date('Last day (inclusive).'),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Only this account: a name or code. A group takes every account under it.',
    })
  ),
  party: s.optional(
    s.string({ max: 200, description: 'Only rows with this party.' })
  ),
  referenceType: s.optional(
    s.enum(GL_REFERENCE_TYPES, 'Only rows posted by this kind of document.')
  ),
  referenceName: s.optional(
    s.string({
      max: 200,
      description: 'Only rows posted by this document (its name).',
    })
  ),
  ...dimensionFilterInputs,
  groupBy: s.optional(
    s.enum(
      ['costCenter', 'project'] as const,
      '#42: adds `byDimension`, the period\'s matching rows summed per cost centre (or project), then Unassigned (rows without one): debit, credit and debit − credit each. The lines are as without it.'
    )
  ),
  limit: s.optional(
    s.int({
      min: 1,
      max: 5000,
      description: 'Lines per page (default 500, at most 5000).',
    })
  ),
  offset: s.optional(
    s.int({
      min: 0,
      max: 10_000_000,
      description:
        'Lines to skip (default 0); pass nextOffset for the next page.',
    })
  ),
  format,
});

type GlFilters = {
  account?: string;
  party?: string;
  referenceType?: string;
  referenceName?: string;
  /** #42 P3: by cost centre (with the centres under it) or project. */
  dimensions?: DimensionFilter;
};

/** The report's live rows for the filters, oldest first (date, then posting order). */
export async function ledgerRows(
  fyo: Fyo,
  filters: GlFilters,
  fromDate: string | undefined,
  toDate: string
): Promise<LedgerEntry[]> {
  const report = new GeneralLedger(fyo);
  report.ascending = true;
  report.reverted = false;
  report.referenceType = (filters.referenceType ??
    'All') as GeneralLedger['referenceType'];
  report.toDate = toDate;
  report.fromDate = fromDate;
  report.account = filters.account;
  report.party = filters.party;
  report.referenceName = filters.referenceName;
  report.dimensions = filters.dimensions;
  await report._setRawData();
  const day = (e: LedgerEntry) => e.date!.toISOString().slice(0, 10);
  return [...report._rawData].sort((a, b) => {
    const da = day(a);
    const db = day(b);
    return da === db ? a.name - b.name : da.localeCompare(db);
  });
}

export const getGeneralLedgerTool: ReadTool = {
  name: 'get_general_ledger',
  kind: 'read',
  description:
    'General ledger for fromDate..toDate (both inclusive) across accounts, from the live ledger, optionally only for an account (name or code; a group takes every account under it), a party, a kind of document (referenceType) and/or one document (referenceName). Lines are in date order, then posting order, with a running balance (debit − credit, net of the opening). `openingBalance` is the matching rows before fromDate, `totals` the debits and credits of every matching line in the period (not only this page), and `closingBalance` = opening + debits − credits; for an account they equal its trial balance row. Paged: `count` lines in all, `limit` per page (default 500) from `offset`; `nextOffset` is null on the last page; `broughtForward` and `carriedForward` are the running balance before and after this page. Amounts are exact decimal strings in the company currency. Each line also has `label` (#48: the account\'s label, else its name). format "csv" gives the page in the columns date, account, label, party, referenceType, referenceName, remark, debit, credit, balance, between a brought-forward and a carried-forward (or closing) row.',
  input: glInput,
  async run(ctx, args: InferShape<typeof glInput.shape>) {
    const { fyo } = ctx;
    checkPeriod('fromDate', args.fromDate, 'toDate', args.toDate);
    const filters: GlFilters = {};
    let accounts: string[] | null = null;
    if (args.account !== undefined) {
      const all = await accountRows(fyo);
      const root = await resolveAccount(fyo, args.account, all);
      filters.account = root.name;
      accounts = treeOf(root, all).leaves;
    }
    if (args.party !== undefined) {
      if (!(await fyo.db.exists('Party', args.party))) {
        throw fieldError(
          'party',
          `Party "${args.party}" does not exist`,
          'NOT_FOUND'
        );
      }
      filters.party = args.party;
    }
    if (args.referenceType !== undefined)
      filters.referenceType = args.referenceType;
    filters.dimensions = await dimensionFilterOf(fyo, args);
    if (args.referenceName !== undefined) {
      if (
        args.referenceType &&
        !(await fyo.db.exists(args.referenceType, args.referenceName))
      ) {
        throw fieldError(
          'referenceName',
          `${args.referenceType} "${args.referenceName}" does not exist`,
          'NOT_FOUND'
        );
      }
      filters.referenceName = args.referenceName;
    }

    const before = await ledgerRows(
      fyo,
      filters,
      undefined,
      addDays(args.fromDate, -1)
    );
    const rows = await ledgerRows(fyo, filters, args.fromDate, args.toDate);
    const opening = before.reduce(
      (a, e) => a.add(e.debit ?? 0).sub(e.credit ?? 0),
      zero(fyo)
    );

    const limit = args.limit ?? 500;
    const offset = args.offset ?? 0;
    let debit = zero(fyo);
    let credit = zero(fyo);
    let balance = opening;
    let broughtForward = opening;
    const page: (LedgerEntry & { running: Money })[] = [];
    rows.forEach((e, i) => {
      if (i === offset) broughtForward = balance;
      debit = debit.add(e.debit ?? 0);
      credit = credit.add(e.credit ?? 0);
      balance = balance.add(e.debit ?? 0).sub(e.credit ?? 0);
      if (i >= offset && i < offset + limit)
        page.push({ ...e, running: balance });
    });
    if (offset >= rows.length) broughtForward = balance;
    const carriedForward = page.length
      ? page[page.length - 1].running
      : broughtForward;
    const nextOffset = offset + limit < rows.length ? offset + limit : null;

    const remarks = await remarksOf(
      fyo,
      page.map((e) => ({
        referenceType: e.referenceType,
        referenceName: e.referenceName,
      }))
    );
    // #48: each line shows the account's label (else its name), the key kept.
    const labels = await accountLabels(fyo);
    const lines = page.map((e) => ({
      date: e.date!.toISOString().slice(0, 10),
      account: e.account,
      label: labelOf(labels, e.account as string),
      party: e.party || null,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      remark: remarks.get(`${e.referenceType}:${e.referenceName}`) ?? null,
      debit: moneyToString(e.debit),
      credit: moneyToString(e.credit),
      balance: moneyToString(e.running),
      // #42: the row's cost centre and project, when set.
      ...dimensionsOfRow(e as unknown as Record<string, unknown>),
    }));

    const head = {
      fromDate: args.fromDate,
      toDate: args.toDate,
      currency: companyCurrency(fyo),
      source: 'reports/GeneralLedger (entry selection); exact pesa sums',
      filters: {
        account: filters.account ?? null,
        accounts,
        party: filters.party ?? null,
        referenceType: filters.referenceType ?? null,
        referenceName: filters.referenceName ?? null,
        ...filterEcho(filters.dimensions),
      },
      openingBalance: moneyToString(opening),
      totals: { debit: moneyToString(debit), credit: moneyToString(credit) },
      closingBalance: moneyToString(balance),
      count: rows.length,
      offset,
      limit,
      nextOffset,
      broughtForward: moneyToString(broughtForward),
      carriedForward: moneyToString(carriedForward),
      // #42: the period's rows by cost centre or project (not only this page).
      ...(args.groupBy
        ? { byDimension: byDimensionOf(fyo, rows, args.groupBy) }
        : {}),
    };

    if (args.format !== 'csv') {
      const answer = { ...head, lines };
      const pinned: Pinned<typeof answer, GeneralLedgerAnswer> = answer;
      return pinned;
    }

    const last = nextOffset === null;
    const csv = [
      csvLine([...GENERAL_LEDGER_CSV_COLUMNS]),
      csvLine([
        args.fromDate,
        offset === 0 ? 'Opening Balance' : 'Brought Forward',
        offset === 0 ? 'Opening Balance' : 'Brought Forward',
        '',
        '',
        '',
        '',
        '',
        '',
        head.broughtForward,
      ]),
      ...lines.map((l) =>
        csvLine([
          l.date,
          l.account,
          l.label,
          l.party,
          l.referenceType,
          l.referenceName,
          l.remark,
          l.debit,
          l.credit,
          l.balance,
        ])
      ),
      csvLine([
        args.toDate,
        last ? 'Closing Balance' : 'Carried Forward',
        last ? 'Closing Balance' : 'Carried Forward',
        '',
        '',
        '',
        '',
        '',
        '',
        head.carriedForward,
      ]),
    ];
    const answer = {
      ...head,
      rowCount: lines.length,
      csv: `${csv.join('\n')}\n`,
    };
    const pinned: Pinned<typeof answer, GeneralLedgerCsvAnswer> = answer;
    return pinned;
  },
};

/* ------------------------------------------------------------------ */
/* #42 P4 step 4: the grouped P&L and the GL's byDimension              */
/* ------------------------------------------------------------------ */

/** core r138 (#104 P6): a line of a statement by fund, as the view gives it. */
export interface FundStatementLine {
  account?: string;
  label: string;
  /** One per fund, in `columns` order (the last column, Total, is `total`). */
  amounts: string[];
  total: string;
}

/** get_profit_and_loss groupBy "fund" (#104 P1b). */
export interface FundProfitAndLossAnswer {
  title: string;
  reportingPack: ReportingPack | null;
  fromDate: string;
  toDate: string;
  groupBy: 'fund';
  currency: string;
  source: string;
  columns: string[];
  revenues: FundStatementLine[];
  totalRevenues: FundStatementLine;
  expenses: FundStatementLine[];
  totalExpenses: FundStatementLine;
  excess: FundStatementLine;
  changesInFundBalances: FundStatementLine[];
}

/** get_balance_sheet groupBy "fund" (#104 P1b). */
export interface FundBalanceSheetAnswer {
  title: string;
  reportingPack: ReportingPack | null;
  date: string;
  groupBy: 'fund';
  currency: string;
  source: string;
  columns: string[];
  assets: FundStatementLine[];
  totalAssets: FundStatementLine;
  liabilities: FundStatementLine[];
  totalLiabilities: FundStatementLine;
  fundBalances: FundStatementLine;
  balanced: boolean;
}

const fundLineOut = (l: FundLine): FundStatementLine => ({
  ...(l.account ? { account: l.account } : {}),
  label: l.label,
  amounts: l.amounts.map(moneyToString),
  total: moneyToString(l.total),
});

const NOT_AN_ASSOCIATION =
  "fund is the statement by fund of a homeowners' or condo association; this company has no funds";

/**
 * #104 P1b: get_profit_and_loss groupBy "fund", the Statement of revenues,
 * expenses and changes in fund balances (models/fund/fundStatements.ts;
 * Product/UX words-104 W3).
 */
async function fundProfitAndLoss(
  fyo: Fyo,
  args: InferShape<typeof plInput.shape>
): Promise<FundProfitAndLossAnswer> {
  for (const field of ['periodicity', 'compare', 'costCenter', 'project'] as const)
    if (args[field] !== undefined)
      throw fieldError(
        'groupBy',
        `groupBy "fund" gives one column per fund over the whole range, so it isn't combined with ${field}; ask without groupBy for that`
      );
  if (args.format === 'csv')
    throw fieldError('format', 'groupBy "fund" answers in JSON; ask without format');
  const a = await fundActivity(fyo, args.fromDate, args.toDate);
  if (!a) throw fieldError('groupBy', NOT_AN_ASSOCIATION);
  return {
    title: a.title,
    reportingPack: await reportingPack(fyo),
    fromDate: args.fromDate,
    toDate: args.toDate,
    groupBy: 'fund' as const,
    currency: companyCurrency(fyo),
    source:
      'models/fund/fundStatements.ts fundActivity (ledger rows by fund; posted closing entries left out of revenues and expenses); exact pesa sums',
    columns: [...a.columns, FUND_WORDS.total],
    revenues: a.revenues.map(fundLineOut),
    totalRevenues: fundLineOut(a.totalRevenues),
    expenses: a.expenses.map(fundLineOut),
    totalExpenses: fundLineOut(a.totalExpenses),
    excess: fundLineOut(a.excess),
    changesInFundBalances: [
      a.changes.start,
      a.changes.excess,
      a.changes.transfers,
      ...(a.changes.other ? [a.changes.other] : []),
      a.changes.end,
    ].map(fundLineOut),
  };
}

/**
 * get_profit_and_loss with groupBy: P3's profitAndLossByDimension, one
 * column per value, then Unassigned, then the total, over the whole range.
 * Closing entries are left out unless includeClosingEntries (a year's
 * close, which zeroes each account without a centre, would otherwise land
 * in Unassigned).
 */
async function groupedProfitAndLoss(
  fyo: Fyo,
  args: InferShape<typeof plInput.shape>
) {
  for (const field of ['periodicity', 'compare', 'costCenter', 'project'] as const)
    if (args[field] !== undefined)
      throw fieldError(
        'groupBy',
        `groupBy gives one column per ${args.groupBy} over the whole range, so it isn't combined with ${field}; ask without groupBy for that`
      );
  const by = args.groupBy as 'costCenter' | 'project' | 'netAssetClass';
  if (by === 'netAssetClass' && (await reportingPack(fyo)) !== US_NONPROFIT)
    throw fieldError(
      'groupBy',
      "netAssetClass is the Statement of Activities' columns for a company on the US nonprofit chart; this company has no net asset classes"
    );
  const pl = strings(
    await profitAndLossByDimension(fyo, {
      fromDate: args.fromDate,
      toDate: args.toDate,
      by,
      includeClosingEntries: args.includeClosingEntries,
    })
  );
  const labels = await accountLabels(fyo);
  for (const sec of [pl.income, pl.expense])
    for (const a of sec.accounts)
      (a as { label?: string }).label = labelOf(labels, a.account);
  const pack = await reportingPack(fyo);
  const head = {
    ...packHead(pack, 'profitAndLoss'),
    fromDate: args.fromDate,
    toDate: args.toDate,
    groupBy: by,
    closingEntries: args.includeClosingEntries
      ? ('included' as const)
      : ('excluded' as const),
    currency: companyCurrency(fyo),
    source:
      'agent-tools/tools/statements.ts profitAndLossByDimension (one P&L per column); exact pesa sums',
    columns: pl.columns,
  };
  if (args.format !== 'csv') {
    const answer = {
      ...head,
      income: pl.income,
      expense: pl.expense,
      netProfit: pl.netProfit,
    };
    const pinned: Pinned<typeof answer, ProfitAndLossByDimensionAnswer> =
      answer;
    return pinned;
  }
  type Row = { amounts: string[]; total: string };
  const row = (
    section: string,
    a: Row & { account: string; label?: string; parentAccount?: unknown; level?: unknown; isGroup?: unknown }
  ) =>
    csvLine([
      section,
      a.account,
      a.label ?? a.account,
      (a.parentAccount as string | null) ?? '',
      (a.level as number | undefined) ?? '',
      a.isGroup ? 1 : 0,
      ...a.amounts,
      a.total,
    ]);
  const totalRow = (section: string, generic: string, v: Row) => {
    const label = packText(pack, generic);
    return csvLine([
      packCode(pack, section),
      label,
      label,
      '',
      '',
      '',
      ...v.amounts,
      v.total,
    ]);
  };
  const lines = [
    csvLine([
      ...PROFIT_AND_LOSS_CSV_COLUMNS.slice(0, 6),
      ...pl.columns.map((c) => c.label),
      'total',
    ]),
    ...pl.income.accounts.map((a) => row('income', a as never)),
    totalRow('income', 'Total Income', pl.income.total),
    ...pl.expense.accounts.map((a) => row('expense', a as never)),
    totalRow('expense', 'Total Expense', pl.expense.total),
    totalRow('netProfit', 'Net Profit', pl.netProfit),
  ];
  const answer = {
    ...head,
    totalIncome: pl.income.total,
    totalExpense: pl.expense.total,
    netProfit: pl.netProfit,
    rowCount: pl.income.accounts.length + pl.expense.accounts.length,
    csv: `${lines.join('\n')}\n`,
  };
  const pinned: Pinned<typeof answer, ProfitAndLossByDimensionCsvAnswer> =
    answer;
  return pinned;
}

/** The period's GL rows summed per cost centre or project, Unassigned last. */
function byDimensionOf(
  fyo: Fyo,
  rows: LedgerEntry[],
  by: 'costCenter' | 'project'
) {
  const sums = new Map<string | null, { debit: Money; credit: Money }>();
  for (const e of rows) {
    const key = (e[by] as string | null | undefined) || null;
    const s = sums.get(key) ?? { debit: zero(fyo), credit: zero(fyo) };
    s.debit = s.debit.add(e.debit ?? 0);
    s.credit = s.credit.add(e.credit ?? 0);
    sums.set(key, s);
  }
  return [...sums.entries()]
    .sort(([a], [b]) =>
      a === null ? 1 : b === null ? -1 : a.localeCompare(b)
    )
    .map(([key, v]) => ({
      key,
      label: key ?? 'Unassigned',
      debit: moneyToString(v.debit),
      credit: moneyToString(v.credit),
      balance: moneyToString(v.debit.sub(v.credit)),
    }));
}
