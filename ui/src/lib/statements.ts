/**
 * The financial statement pages (#2, #3, #4): the view payloads
 * (agent-tools/VIEW.md, "The financial statements") and what the pages
 * derive from them. No Vue, no DOM. Amounts are shown as the view gives
 * them; nothing is summed or re-paired here.
 */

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
}

export interface ProfitAndLoss {
  fromDate: string;
  toDate: string;
  periodicity: 'monthly' | 'quarterly' | 'yearly';
  currency: string;
  periods: Period[];
  comparative: {
    compare: string;
    fromDate: string;
    toDate: string;
    periods: Period[];
  } | null;
  income: { accounts: StatementAccount[]; total: PeriodAmounts };
  expense: { accounts: StatementAccount[]; total: PeriodAmounts };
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

export interface BalanceSection {
  accounts: BalanceAccount[];
  total: string;
  comparativeTotal?: string;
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
    comparative?: {
      accountsTotal?: string;
      profitBroughtForward?: string;
      profitForPeriod?: string;
      total?: string;
    } | null;
  };
  totalAsset: string;
  totalLiability: string;
  totalEquity: string;
  totalLiabilityAndEquity: string;
  balanced: boolean;
  comparative: {
    compare: string;
    date: string;
    periodStart: string;
    totalAsset: string;
    totalLiability: string;
    totalEquity: string;
    totalLiabilityAndEquity: string;
    balanced: boolean;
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
}

/**
 * The columns, as the view gives them: each period, the total, then (with
 * a comparison) each comparison period and its total. The two sets are
 * not paired here: a range that does not start on the 1st can give a
 * different number of comparison periods, and each is shown as it comes.
 */
export function plColumns(pl: ProfitAndLoss): StatementColumn[] {
  const cols: StatementColumn[] = pl.periods.map((p, i) => ({
    key: `p${i}`,
    label: p.label,
    comparative: false,
  }));
  cols.push({
    key: 'total',
    label: 'pl.total',
    labelKey: true,
    comparative: false,
  });
  if (pl.comparative) {
    pl.comparative.periods.forEach((p, i) =>
      cols.push({ key: `c${i}`, label: p.label, comparative: true })
    );
    cols.push({
      key: 'ctotal',
      label: 'pl.compareTotal',
      labelKey: true,
      comparative: true,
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
}

function valuesOf(a: PeriodAmounts, pl: ProfitAndLoss): string[] {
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
    s: { accounts: StatementAccount[]; total: PeriodAmounts },
    totalKey: string
  ) => {
    for (const a of s.accounts)
      rows.push({
        kind: 'account',
        label: a.account,
        level: a.level,
        isGroup: a.isGroup,
        values: valuesOf(a, pl),
      });
    rows.push({
      kind: 'total',
      label: totalKey,
      labelKey: true,
      level: 0,
      isGroup: true,
      values: valuesOf(s.total, pl),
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
  kind: 'section' | 'account' | 'profit' | 'total' | 'grand';
  label: string;
  labelKey?: boolean;
  level: number;
  isGroup: boolean;
  balance: string;
  /** The comparison's figure; '' when there is no comparison. */
  comparative: string;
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
      });
  };
  const total = (
    key: string,
    value: string,
    comparative: string | undefined,
    kind: BalanceRow['kind'] = 'total'
  ) =>
    rows.push({
      kind,
      label: key,
      labelKey: true,
      level: 0,
      isGroup: true,
      balance: value,
      comparative: cmp ? comparative ?? '' : '',
    });

  head('bs.asset');
  accounts(bs.asset);
  total('bs.totalAsset', bs.totalAsset, bs.comparative?.totalAsset);
  head('bs.liability');
  accounts(bs.liability);
  total('bs.totalLiability', bs.totalLiability, bs.comparative?.totalLiability);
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
  });
  total('bs.totalEquity', bs.totalEquity, bs.comparative?.totalEquity);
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

/** A file name for a statement's CSV: its kind and its dates, nothing else. */
export function csvFileName(
  kind: string,
  ...dates: (string | null | undefined)[]
): string {
  const parts = [kind, ...dates.filter(Boolean)].map((p) =>
    String(p)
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
  by: 'costCenter' | 'project';
  fromDate: string;
  toDate: string;
  columns: { key: string | null; label: string }[];
  income: { accounts: StatementAccount[]; total: PeriodAmounts };
  expense: { accounts: StatementAccount[]; total: PeriodAmounts };
  netProfit: PeriodAmounts;
}

/** Whether the view's answer is the grouped one. */
export const isGrouped = (
  pl: ProfitAndLoss | GroupedProfitAndLoss
): pl is GroupedProfitAndLoss =>
  Array.isArray((pl as GroupedProfitAndLoss).columns);

/** Its columns: each name, Unassigned (an i18n key), then the total. */
export function groupedPlColumns(g: GroupedProfitAndLoss): StatementColumn[] {
  return [
    ...g.columns.map((c, i) => ({
      key: `g${i}`,
      label: c.key ?? 'pl.unassigned',
      labelKey: c.key === null,
      plain: c.key !== null,
      comparative: false,
    })),
    { key: 'total', label: 'pl.total', labelKey: true, comparative: false },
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
