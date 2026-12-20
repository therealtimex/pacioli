/**
 * The financial statement pages (#2, #3, #4): the view payloads
 * (agent-tools/VIEW.md, "The financial statements") and what the pages
 * derive from them. No Vue, no DOM. Amounts are shown as the view gives
 * them; nothing is summed or re-paired here.
 */
import type { StatementLedgerQuery } from '../../../agent-tools/viewTypes';
import { packKey } from './session';

/**
 * #72 R2: the query a column's `ledger` carries; with the row's account it
 * opens that row's ledger, which adds up to the figure (VIEW.md,
 * "Drill-down").
 */
export type LedgerQuery = StatementLedgerQuery;

/** Amounts for each period and their total, with the comparison's. */
export interface PeriodAmounts {
  amounts: string[];
  total: string;
  comparative?: { amounts: string[]; total: string } | null;
}

export interface StatementAccount extends PeriodAmounts {
  account: string;
  parentAccount: string | null;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  level: number;
  isGroup: boolean;
}

export interface Period {
  label: string;
  fromDate: string;
  toDate: string;
  /** #72: the ledger this period's column opens. */
  ledger?: LedgerQuery;
}

/** #72: the root account whose row equals a section's total, if one. */
export interface WithTotalAccount {
  totalAccount?: string | null;
}

export interface ProfitAndLoss {
  fromDate: string;
  toDate: string;
  periodicity: 'none' | 'monthly' | 'quarterly' | 'yearly';
  currency: string;
  periods: Period[];
  /** #72: the whole range's ledger (the total column). */
  ledger?: LedgerQuery;
  comparative: {
    compare: string;
    fromDate: string;
    toDate: string;
    periods: Period[];
    ledger?: LedgerQuery;
    /** core2 r165: the year compared with, when it isn't 12 months. */
    fiscalYear?: ComparedFirstYear;
  } | null;
  /** core2 r165 W2 (a): "previous year" on a whole first year that isn't 12 months. */
  noComparison?: NoComparison;

  income: {
    accounts: StatementAccount[];
    total: PeriodAmounts;
  } & WithTotalAccount;
  expense: {
    accounts: StatementAccount[];
    total: PeriodAmounts;
  } & WithTotalAccount;
  netProfit: PeriodAmounts;
  csv?: string;
}

export interface BalanceAccount {
  account: string;
  parentAccount: string | null;
  rootType: string;
  level: number;
  isGroup: boolean;
  balance: string;
  comparativeBalance?: string;
}

export interface BalanceSection extends WithTotalAccount {
  accounts: BalanceAccount[];
  total: string;
  comparativeTotal?: string;
}

/** #90 (the "#90 contract" §5): net assets without and with donor restrictions. */
export interface NetAssets {
  withoutDonorRestrictions: string;
  withDonorRestrictions: string;
}

/**
 * Issue 243 piece 3: equity kept under Liabilities or Assets with a balance
 * on the sheet's date (the view's `equityOutside`, absent when none).
 */
export interface EquityOutside {
  equityGroup: boolean;
  /** Without an Equity group: what the owner's step adds. */
  addEquityGroup?: { root: string; accounts: string[] };
  accounts: {
    account: string;
    rootType: string;
    parentAccount: string | null;
    /** On the sheet's date, as the sheet shows it. */
    balance: string;
    balanceToday: string;
    /** 0 today, or disabled: moved since this sheet's date (S3-1). */
    movedSince: boolean;
  }[];
}

export interface BalanceSheet {
  date: string;
  periodStart: string;
  currency: string;
  asset: BalanceSection;
  liability: BalanceSection;
  equity: BalanceSection & {
    accountsTotal: string;
    profitBroughtForward: string;
    profitForPeriod: string;
    /** #72: the P&L query behind the period's profit. */
    profitAndLoss?: LedgerQuery;
    comparative?: {
      accountsTotal?: string;
      profitBroughtForward?: string;
      profitForPeriod?: string;
      total?: string;
      profitAndLoss?: LedgerQuery;
      netAssets?: NetAssets;
    } | null;
    /** #90: a pack company's net assets by class (they add up to the total). */
    netAssets?: NetAssets;
  };
  totalAsset: string;
  totalLiability: string;
  totalEquity: string;
  totalLiabilityAndEquity: string;
  balanced: boolean;
  /** #72: periodStart to the date: a row's ledger closes at its balance. */
  ledger?: LedgerQuery;
  /** Issue 243 piece 3. */
  equityOutside?: EquityOutside;
  comparative: {
    compare: string;
    date: string;
    periodStart: string;
    totalAsset: string;
    totalLiability: string;
    totalEquity: string;
    totalLiabilityAndEquity: string;
    balanced: boolean;
    ledger?: LedgerQuery;
  } | null;
  csv?: string;
}

export interface GeneralLedgerLine {
  date: string;
  account: string;
  party: string | null;
  referenceType: string;
  referenceName: string;
  remark: string | null;
  debit: string;
  credit: string;
  balance: string;
  /** #42: when set. */
  costCenter?: string;
  project?: string;
}

/** #42: the period's matching rows summed per cost centre or project. */
export interface DimensionSum {
  /** null: the rows without one (Unassigned). */
  key: string | null;
  label: string;
  debit: string;
  credit: string;
  balance: string;
}

export interface GeneralLedger {
  fromDate: string;
  toDate: string;
  currency: string;
  filters: {
    account: string | null;
    accounts: string[] | null;
    party: string | null;
    referenceType: string | null;
    referenceName: string | null;
  };
  openingBalance: string;
  totals: { debit: string; credit: string };
  closingBalance: string;
  count: number;
  offset: number;
  limit: number;
  nextOffset: number | null;
  broughtForward: string;
  carriedForward: string;
  lines: GeneralLedgerLine[];
  /** #42: with groupBy. */
  byDimension?: DimensionSum[];
  csv?: string;
}

/* ------------------------------------------------------------------ */
/* Profit and loss                                                      */
/* ------------------------------------------------------------------ */

export interface StatementColumn {
  key: string;
  /** A period's label ("2026-10", "2026-01-01..2026-03-31") or an i18n key. */
  label: string;
  /** label is an i18n key (a total column), not a period label. */
  labelKey?: boolean;
  /** #42: label is a name (a cost centre or project), not a date range. */
  plain?: boolean;
  comparative: boolean;
  /** #72: the ledger query for this column (add the row's account). */
  ledger?: LedgerQuery;
}

/**
 * #72 R2: where a figure goes: the row's account's ledger with the
 * column's query, or null (no account, or a view from before #72).
 * Every query key is kept as the view gives it, so the ledger counts the
 * rows the statement counted.
 */
export function ledgerLink(
  account: string | null | undefined,
  q: LedgerQuery | null | undefined,
  origin?: LedgerOrigin | null
): { path: string; query: Record<string, string> } | null {
  if (!account || !q) return null;
  const query: Record<string, string> = { account };
  for (const [k, v] of Object.entries(q))
    if (typeof v === 'string' && v !== '') query[k] = v;
  if (origin) {
    // Lead r130 (Product/UX S3 2): where the ledger was opened from, so its
    // back link returns there, to the same period; a cash-flow figure too.
    query.via = origin.via;
    query.back = backOf(origin.back);
    if (origin.via === 'cf' && origin.figure) {
      query.figure = origin.figure;
      // Lead r132: the period the figure is for, so the ledger says it only
      // while it shows that period.
      query.figurePeriod = `${query.from ?? ''}..${query.to ?? ''}`;
    }
  }
  return { path: '/ledger', query };
}

/** The statements a ledger can be opened from (lead r130), by its path. */
export const LEDGER_ORIGINS = { pl: '/pl', bs: '/bs', cf: '/cf' } as const;
export type LedgerVia = keyof typeof LEDGER_ORIGINS;
export interface LedgerOrigin {
  via: LedgerVia;
  /** The statement's own address query (its period, columns, filters). */
  back: Record<string, unknown>;
  /**
   * A cash-flow figure as the statement shows it (its sign), for the
   * link's own period (`figurePeriod`).
   */
  figure?: string;
}

/** A statement's query as one string (only its string values). */
function backOf(q: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q))
    if (typeof v === 'string' && v !== '') p.set(k, v);
  return p.toString();
}

/**
 * The ledger's way back (lead r130): to the statement it was opened from,
 * with that statement's query, or to the trial balance for the period. An
 * unknown `via` is the trial balance; `figure` only from a cash flow, only
 * while the ledger shows the period it is for (lead r132), and
 * only a decimal.
 */
export function ledgerBack(
  query: Record<string, unknown>,
  period: { from: string; to: string }
): {
  via: LedgerVia | null;
  to: { path: string; query: Record<string, string> };
  figure: string | null;
} {
  const via =
    typeof query.via === 'string' &&
    Object.prototype.hasOwnProperty.call(LEDGER_ORIGINS, query.via)
      ? (query.via as LedgerVia)
      : null;
  if (!via)
    return {
      via: null,
      to: { path: '/tb', query: { from: period.from, to: period.to } },
      figure: null,
    };
  const back: Record<string, string> = {};
  if (typeof query.back === 'string')
    for (const [k, v] of new URLSearchParams(query.back)) back[k] = v;
  const f = query.figure;
  return {
    via,
    to: { path: LEDGER_ORIGINS[via], query: back },
    figure:
      via === 'cf' &&
      typeof f === 'string' &&
      /^-?\d+(\.\d+)?$/.test(f) &&
      query.figurePeriod === `${period.from}..${period.to}`
        ? f
        : null,
  };
}

/** #72 R2: the P&L behind a balance sheet's profit for the period. */
export function profitLink(
  q: LedgerQuery | null | undefined
): { path: string; query: Record<string, string> } | null {
  if (!q) return null;
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(q))
    if (typeof v === 'string' && v !== '') query[k] = v;
  return { path: '/pl', query };
}

/**
 * The columns, as the view gives them: each period, the total, then (with
 * a comparison) each comparison period and its total. The two sets are
 * not paired here: a range that does not start on the 1st can give a
 * different number of comparison periods, and each is shown as it comes.
 */
export function plColumns(pl: ProfitAndLoss): StatementColumn[] {
  if (isOneColumn(pl)) {
    // #72 R1: one column: the range, opening the range's ledger (the
    // period's and the total's figures are the same).
    const one: StatementColumn[] = [
      {
        key: 'total',
        label: pl.periods[0].label,
        comparative: false,
        ledger: pl.ledger ?? pl.periods[0].ledger,
      },
    ];
    if (pl.comparative)
      one.push({
        key: 'ctotal',
        label: pl.comparative.periods[0]?.label ?? 'pl.compareTotal',
        labelKey: !pl.comparative.periods[0],
        comparative: true,
        ledger: pl.comparative.ledger ?? pl.comparative.periods[0]?.ledger,
      });
    return one;
  }
  const cols: StatementColumn[] = pl.periods.map((p, i) => ({
    key: `p${i}`,
    label: p.label,
    comparative: false,
    ledger: p.ledger,
  }));
  cols.push({
    key: 'total',
    label: 'pl.total',
    labelKey: true,
    comparative: false,
    ledger: pl.ledger,
  });
  if (pl.comparative) {
    pl.comparative.periods.forEach((p, i) =>
      cols.push({
        key: `c${i}`,
        label: p.label,
        comparative: true,
        ledger: p.ledger,
      })
    );
    cols.push({
      key: 'ctotal',
      label: 'pl.compareTotal',
      labelKey: true,
      comparative: true,
      ledger: pl.comparative.ledger,
    });
  }
  return cols;
}

export interface StatementRow {
  kind: 'account' | 'total' | 'net';
  /** An account's name, or an i18n key for a total row. */
  label: string;
  labelKey?: boolean;
  level: number;
  isGroup: boolean;
  /** One value per column of plColumns, in order. */
  values: string[];
  /** #72: the account whose ledger a figure opens (none: no link). */
  account?: string;
}

/**
 * #72 R1 (Product/UX's v0.4.1 check: the cash flow showed the same figure
 * twice): asked for one column (`periodicity=none`), the view gives one
 * period, the whole range, whose figure is the total's; it is shown once.
 */
export function isOneColumn(pl: {
  periodicity?: string;
  periods: unknown[];
}): boolean {
  return pl.periodicity === 'none' && pl.periods.length === 1;
}

function valuesOf(a: PeriodAmounts, pl: ProfitAndLoss): string[] {
  if (isOneColumn(pl)) {
    const one = [a.total];
    if (pl.comparative) one.push(a.comparative?.total ?? '');
    return one;
  }
  const out = [...a.amounts, a.total];
  if (pl.comparative) {
    const c = a.comparative ?? { amounts: [], total: '' };
    pl.comparative.periods.forEach((_, i) => out.push(c.amounts[i] ?? ''));
    out.push(c.total ?? '');
  }
  return out;
}

/** Income, its total, expense, its total, then net profit. */
export function plRows(pl: ProfitAndLoss): StatementRow[] {
  const rows: StatementRow[] = [];
  const section = (
    s: {
      accounts: StatementAccount[];
      total: PeriodAmounts;
    } & WithTotalAccount,
    totalKey: string
  ) => {
    for (const a of s.accounts)
      rows.push({
        kind: 'account',
        label: a.account,
        level: a.level,
        isGroup: a.isGroup,
        values: valuesOf(a, pl),
        account: a.account,
      });
    rows.push({
      kind: 'total',
      label: totalKey,
      labelKey: true,
      level: 0,
      isGroup: true,
      values: valuesOf(s.total, pl),
      ...(s.totalAccount ? { account: s.totalAccount } : {}),
    });
  };
  section(pl.income, 'pl.totalIncome');
  section(pl.expense, 'pl.totalExpense');
  rows.push({
    kind: 'net',
    label: 'pl.netProfit',
    labelKey: true,
    level: 0,
    isGroup: true,
    values: valuesOf(pl.netProfit, pl),
  });
  return rows;
}

/* ------------------------------------------------------------------ */
/* Balance sheet                                                        */
/* ------------------------------------------------------------------ */

export interface BalanceRow {
  /** `netAssets`: #90's split of the total by class (no ledger behind it). */
  kind: 'section' | 'account' | 'profit' | 'total' | 'grand' | 'netAssets';
  label: string;
  labelKey?: boolean;
  level: number;
  isGroup: boolean;
  balance: string;
  /** The comparison's figure; '' when there is no comparison. */
  comparative: string;
  /** #72: the account whose ledger the figures open. */
  account?: string;
  /** #72: the profit for the period opens the P&L instead. */
  profit?: LedgerQuery;
  comparativeProfit?: LedgerQuery;
}

/**
 * Assets, liabilities, equity: each section's accounts and total. Equity
 * shows the profit brought forward and the profit for the period as rows
 * of their own (its total includes both), then the total of liabilities
 * and equity.
 */
export function bsRows(bs: BalanceSheet): BalanceRow[] {
  const cmp = Boolean(bs.comparative);
  const rows: BalanceRow[] = [];
  const head = (key: string) =>
    rows.push({
      kind: 'section',
      label: key,
      labelKey: true,
      level: 0,
      isGroup: true,
      balance: '',
      comparative: '',
    });
  const accounts = (s: BalanceSection) => {
    for (const a of s.accounts)
      rows.push({
        kind: 'account',
        label: a.account,
        level: a.level,
        isGroup: a.isGroup,
        balance: a.balance,
        comparative: cmp ? a.comparativeBalance ?? '' : '',
        account: a.account,
      });
  };
  const total = (
    key: string,
    value: string,
    comparative: string | undefined,
    kind: BalanceRow['kind'] = 'total',
    account?: string | null
  ) =>
    rows.push({
      kind,
      label: key,
      labelKey: true,
      level: 0,
      isGroup: true,
      balance: value,
      comparative: cmp ? comparative ?? '' : '',
      ...(account ? { account } : {}),
    });

  head('bs.asset');
  accounts(bs.asset);
  total(
    'bs.totalAsset',
    bs.totalAsset,
    bs.comparative?.totalAsset,
    'total',
    bs.asset.totalAccount
  );
  head('bs.liability');
  accounts(bs.liability);
  total(
    'bs.totalLiability',
    bs.totalLiability,
    bs.comparative?.totalLiability,
    'total',
    bs.liability.totalAccount
  );
  head('bs.equity');
  accounts(bs.equity);
  const ec = bs.equity.comparative ?? null;
  rows.push({
    kind: 'profit',
    label: 'bs.profitBroughtForward',
    labelKey: true,
    level: 1,
    isGroup: false,
    balance: bs.equity.profitBroughtForward,
    comparative: cmp ? ec?.profitBroughtForward ?? '' : '',
  });
  rows.push({
    kind: 'profit',
    label: 'bs.profitForPeriod',
    labelKey: true,
    level: 1,
    isGroup: false,
    balance: bs.equity.profitForPeriod,
    comparative: cmp ? ec?.profitForPeriod ?? '' : '',
    ...(bs.equity.profitAndLoss ? { profit: bs.equity.profitAndLoss } : {}),
    ...(cmp && ec?.profitAndLoss
      ? { comparativeProfit: ec.profitAndLoss }
      : {}),
  });
  total('bs.totalEquity', bs.totalEquity, bs.comparative?.totalEquity);
  // #90: of which without and with donor restrictions (a pack company).
  const na = bs.equity.netAssets;
  if (na)
    for (const k of [
      'withoutDonorRestrictions',
      'withDonorRestrictions',
    ] as const)
      rows.push({
        kind: 'netAssets',
        label: `bs.netAssets.${k}`,
        labelKey: true,
        level: 1,
        isGroup: false,
        balance: na[k],
        comparative: cmp ? ec?.netAssets?.[k] ?? '' : '',
      });
  total(
    'bs.totalLiabilityAndEquity',
    bs.totalLiabilityAndEquity,
    bs.comparative?.totalLiabilityAndEquity,
    'grand'
  );
  return rows;
}

/* ------------------------------------------------------------------ */
/* CSV download                                                         */
/* ------------------------------------------------------------------ */

/**
 * #89: a pack company's statements, by their own names in a file name too
 * (the words are packKey's, in session.ts).
 */
const NONPROFIT_FILE_KINDS: Record<string, string> = {
  'profit-and-loss': 'statement-of-activities',
  'balance-sheet': 'statement-of-financial-position',
  'changes-in-equity': 'changes-in-net-assets',
};

/** A file name for a statement's CSV: its kind and its dates, nothing else. */
export function csvFileName(
  kind: string,
  ...dates: (string | null | undefined)[]
): string {
  const named =
    packKey('pl.title') === 'np.pl.title'
      ? NONPROFIT_FILE_KINDS[kind] ?? kind
      : kind;
  // ui r180 (verifier-2 r105 S4-1): letters keep their base before the
  // ASCII filter ("Khách Mẫu" → "Khach-Mau", đ → d), as suggestedId does.
  const parts = [named, ...dates.filter(Boolean)].map((p) =>
    String(p)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      // ui r181 (Product/UX r180 S4): Polish Ł/ł have no base under NFD.
      .replace(/ł/g, 'l')
      .replace(/Ł/g, 'L')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-|-$/g, '')
  );
  return `${parts.join('_')}.csv`;
}

/* ------------------------------------------------------------------ */
/* #42 P4 step 4: the P&L by cost centre or project                     */
/* ------------------------------------------------------------------ */

/**
 * The P&L with `groupBy` (agent-tools statements.ts
 * profitAndLossByDimension): a column per cost centre (or project) found
 * on the range's rows, then Unassigned (`key: null`), then the total; each
 * account's `amounts` per column and `total`. Same tree as the P&L.
 */
export interface GroupedProfitAndLoss {
  /** #90: `netAssetClass`, a pack company's without/with donor restrictions. */
  by: 'costCenter' | 'project' | 'netAssetClass';
  fromDate: string;
  toDate: string;
  columns: { key: string | null; label: string; ledger?: LedgerQuery }[];
  /** #72: the whole range's ledger (the total column). */
  ledger?: LedgerQuery;
  income: {
    accounts: StatementAccount[];
    total: PeriodAmounts;
  } & WithTotalAccount;
  expense: {
    accounts: StatementAccount[];
    total: PeriodAmounts;
  } & WithTotalAccount;
  netProfit: PeriodAmounts;
}

/** #90: whether the grouped answer is by net asset class. */
export const isByClass = (g: GroupedProfitAndLoss) =>
  g.by === 'netAssetClass' ||
  (g as { groupBy?: string }).groupBy === 'netAssetClass';

/** Whether the view's answer is the grouped one. */
export const isGrouped = (
  pl: ProfitAndLoss | GroupedProfitAndLoss
): pl is GroupedProfitAndLoss =>
  Array.isArray((pl as GroupedProfitAndLoss).columns);

/**
 * Its columns: each name, Unassigned (an i18n key), then the total. #90: by
 * class, each column's words come from its key (`pl.class.<key>`), not the
 * server's English label.
 */
export function groupedPlColumns(g: GroupedProfitAndLoss): StatementColumn[] {
  const byClass = isByClass(g);
  return [
    ...g.columns.map((c, i) => ({
      key: `g${i}`,
      label: byClass && c.key ? `pl.class.${c.key}` : c.key ?? 'pl.unassigned',
      labelKey: c.key === null || byClass,
      plain: c.key !== null && !byClass,
      comparative: false,
      ledger: c.ledger,
    })),
    {
      key: 'total',
      label: 'pl.total',
      labelKey: true,
      comparative: false,
      ledger: g.ledger,
    },
  ];
}

/** Its rows, as plRows: one value per groupedPlColumns column. */
export function groupedPlRows(g: GroupedProfitAndLoss): StatementRow[] {
  return plRows({
    ...(g as unknown as ProfitAndLoss),
    periods: g.columns.map((c) => ({ label: c.key ?? '' })),
    comparative: null,
  } as unknown as ProfitAndLoss);
}

/**
 * core2 r165 (Product/UX words-core2-r165 W1): with "previous year", the
 * year compared with when it isn't 12 months, by its dates and length as
 * the server counted it (the page never counts).
 */
export type ComparedFirstYear = {
  start: string;
  end: string;
  otherLength: true;
  length: { months: number; days: number };
};
/** core2 r165 W2 (a): "previous year" asked, none given (a whole first fiscal year that isn't 12 months). */
export type NoComparison = { compare: string; note: string };

type Tr = (key: string, params?: Record<string, string | number>) => string;
type Tn = (
  key: string,
  count: number,
  params?: Record<string, string | number>
) => string;

/** "14 months and 17 days", "14 months", "17 days", in the session's plural forms. */
export function lengthWords(
  length: { months: number; days: number },
  t: Tr,
  tn: Tn
): string {
  const months = length.months ? tn('cmp.months', length.months) : '';
  const days = length.days ? tn('cmp.days', length.days) : '';
  return months && days
    ? t('cmp.monthsAndDays', { months, days })
    : months || days;
}

/**
 * The line under the compare range: the first year compared with, or no
 * earlier year; null when neither (a 12-month year, or no compare).
 */
export function firstYearCompareText(
  d:
    | {
        comparative?: { fiscalYear?: ComparedFirstYear } | null;
        noComparison?: NoComparison;
      }
    | null
    | undefined,
  t: Tr,
  tn: Tn
): string | null {
  if (d?.noComparison) return t('cmp.noEarlierYear');
  const fy = d?.comparative?.fiscalYear;
  if (fy?.otherLength && fy.length)
    return t('cmp.firstYearBefore', {
      start: fy.start,
      end: fy.end,
      length: lengthWords(fy.length, t, tn),
    });
  return null;
}
