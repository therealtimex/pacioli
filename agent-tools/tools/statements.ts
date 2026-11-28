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
 */
import { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import { Money } from 'pesa';
import { BalanceSheet } from 'reports/BalanceSheet/BalanceSheet';
import { GeneralLedger } from 'reports/GeneralLedger/GeneralLedger';
import {
  ProfitAndLoss,
  StatementSection,
} from 'reports/ProfitAndLoss/ProfitAndLoss';
import {
  AccountListNode,
  DateRange,
  LedgerEntry,
  Periodicity,
} from 'reports/types';
import { toCalendarDate } from 'utils/dates';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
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

const format = s.optional(
  s.enum(
    ['json', 'csv'] as const,
    '"json" (default): rows as objects. "csv": the rows as CSV text in `csv` instead, in fixed columns; the totals are given either way.'
  )
);

const PERIODICITY: Record<string, Periodicity> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

/** At most this many periods (columns) in one profit and loss. */
export const MAX_PERIODS = 120;

export const PROFIT_AND_LOSS_CSV_COLUMNS = [
  'section',
  'account',
  'parentAccount',
  'level',
  'isGroup',
  '<one column per period, headed by its label>',
  'total',
] as const;
export const BALANCE_SHEET_CSV_COLUMNS = [
  'section',
  'account',
  'parentAccount',
  'level',
  'isGroup',
  'balance',
] as const;
export const GENERAL_LEDGER_CSV_COLUMNS = [
  'date',
  'account',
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

/** A range's last day: ranges end exclusive. */
const lastDay = (r: DateRange) => iso(r.toDate.minus({ days: 1 }));

function periodLabel(from: string, to: string): string {
  const monthStart = from.endsWith('-01');
  const monthEnd = DateTime.fromISO(to).plus({ days: 1 }).day === 1;
  if (monthStart && monthEnd) {
    const a = from.slice(0, 7);
    const b = to.slice(0, 7);
    return a === b ? a : `${a}..${b}`;
  }
  return `${from}..${to}`;
}

function checkPeriod(
  fromField: string,
  from: string,
  toField: string,
  to: string
) {
  if (to < from) {
    throw fieldError(toField, `must be on or after ${fromField} (${from})`);
  }
}

interface AccountLine {
  account: string;
  parentAccount: string | null;
  level: number;
  isGroup: boolean;
}

const accountLine = (n: AccountListNode): AccountLine => ({
  account: n.name,
  parentAccount: n.parentAccount ?? null,
  level: n.level ?? 0,
  isGroup: Boolean(n.isGroup),
});

/* ------------------------------------------------------------------ */
/* Profit and loss                                                     */
/* ------------------------------------------------------------------ */

const plInput = s.object({
  fromDate: s.date('First day of the first period (inclusive).'),
  toDate: s.date('Last day of the last period (inclusive).'),
  periodicity: s.optional(
    s.enum(
      ['monthly', 'quarterly', 'yearly'] as const,
      'Length of each period (column), counted from fromDate: "monthly" (default), "quarterly" or "yearly". The last period ends at toDate.'
    )
  ),
  format,
});

/**
 * The profit and loss for fromDate..toDate in periods; also used by
 * get_balance_sheet for the period's profit.
 */
export async function profitAndLoss(
  fyo: Fyo,
  fromDate: string,
  toDate: string,
  periodicity: Periodicity = 'Monthly'
) {
  const report = new ProfitAndLoss(fyo);
  report.basedOn = 'Date Range';
  report.periodicity = periodicity;
  report.fromDate = fromDate;
  report.toDate = toDate;
  await report._setDateRanges();
  if (report._dateRanges!.length > MAX_PERIODS) {
    throw fieldError(
      'periodicity',
      `gives ${
        report._dateRanges!.length
      } periods; at most ${MAX_PERIODS} (choose a longer periodicity or a shorter range)`
    );
  }
  await report._setRawData();
  const statement = await report.getStatement();
  const { ranges } = statement;

  const amounts = (n: AccountListNode) => {
    const values = ranges.map((r) => n.valueMap?.get(r)?.balance ?? zero(fyo));
    return {
      amounts: values,
      total: values.reduce((a, v) => a.add(v), zero(fyo)),
    };
  };
  const section = (sec: StatementSection) => ({
    accounts: sec.accounts.map((n) => ({ ...accountLine(n), ...amounts(n) })),
    total: amounts(sec.total),
  });

  return {
    periods: ranges.map((r) => {
      const from = iso(r.fromDate);
      const to = lastDay(r);
      return { label: periodLabel(from, to), fromDate: from, toDate: to };
    }),
    income: section(statement.income),
    expense: section(statement.expense),
    netProfit: amounts(statement.profit),
  };
}

type Amounts = { amounts: Money[]; total: Money };
const amountStrings = (a: Amounts) => ({
  amounts: a.amounts.map(moneyToString),
  total: moneyToString(a.total),
});

export const getProfitAndLossTool: ReadTool = {
  name: 'get_profit_and_loss',
  kind: 'read',
  description:
    'Profit and loss (income statement) for fromDate..toDate (both inclusive) from the live ledger, in periods of a periodicity counted from fromDate (monthly by default; the last period ends at toDate). `income` and `expense` each list their account tree in order (`level` 0 for a root, `isGroup` for a group, which includes its accounts) with one amount per period and a `total`, and the section total; income is credit − debit, expense debit − credit. `netProfit` = income − expense, per period and in total; it equals the trial balance\'s income and expense accounts for the same dates. Amounts are exact decimal strings in the company currency. format "csv" gives the rows in the columns section, account, parentAccount, level, isGroup, one column per period (headed by its label), total.',
  input: plInput,
  async run(ctx, args: InferShape<typeof plInput.shape>) {
    const { fyo } = ctx;
    checkPeriod('fromDate', args.fromDate, 'toDate', args.toDate);
    const periodicity = args.periodicity ?? 'monthly';
    const pl = await profitAndLoss(
      fyo,
      args.fromDate,
      args.toDate,
      PERIODICITY[periodicity]
    );

    const section = (sec: typeof pl.income) => ({
      accounts: sec.accounts.map((a) => ({
        account: a.account,
        parentAccount: a.parentAccount,
        level: a.level,
        isGroup: a.isGroup,
        ...amountStrings(a),
      })),
      total: amountStrings(sec.total),
    });
    const income = section(pl.income);
    const expense = section(pl.expense);
    const head = {
      fromDate: args.fromDate,
      toDate: args.toDate,
      periodicity,
      currency: companyCurrency(fyo),
      source:
        'reports/ProfitAndLoss (entry selection, periods, account tree); exact pesa sums',
      periods: pl.periods,
    };
    const totals = {
      totalIncome: income.total,
      totalExpense: expense.total,
      netProfit: amountStrings(pl.netProfit),
    };

    if (args.format !== 'csv') {
      return {
        ...head,
        income: { accounts: income.accounts, total: income.total },
        expense: { accounts: expense.accounts, total: expense.total },
        netProfit: totals.netProfit,
      };
    }

    const row = (
      section: string,
      a: {
        account: string;
        parentAccount: string | null;
        level: number | '';
        isGroup: boolean | '';
      },
      v: { amounts: string[]; total: string }
    ) =>
      csvLine([
        section,
        a.account,
        a.parentAccount,
        a.level,
        a.isGroup === '' ? '' : a.isGroup ? 1 : 0,
        ...v.amounts,
        v.total,
      ]);
    const totalRow = (
      section: string,
      label: string,
      v: { amounts: string[]; total: string }
    ) =>
      row(
        section,
        { account: label, parentAccount: null, level: '', isGroup: '' },
        v
      );
    const lines = [
      csvLine([
        ...PROFIT_AND_LOSS_CSV_COLUMNS.slice(0, 5),
        ...pl.periods.map((p) => p.label),
        'total',
      ]),
      ...income.accounts.map((a) => row('income', a, a)),
      totalRow('income', 'Total Income', income.total),
      ...expense.accounts.map((a) => row('expense', a, a)),
      totalRow('expense', 'Total Expense', expense.total),
      totalRow('netProfit', 'Net Profit', totals.netProfit),
    ];
    return {
      ...head,
      ...totals,
      rowCount: income.accounts.length + expense.accounts.length,
      csv: `${lines.join('\n')}\n`,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Balance sheet                                                       */
/* ------------------------------------------------------------------ */

const bsInput = s.object({
  date: s.date(
    'The balance sheet date (inclusive): balances after every live row up to and including it.'
  ),
  periodStart: s.optional(
    s.date(
      "First day of the period whose profit is shown as the period's profit (default: the start of the fiscal year that contains date). Profit before it is shown as profit brought forward. Both are carried into equity."
    )
  ),
  format,
});

/** The first day of the fiscal year that contains `date`. */
export async function fiscalYearStartOf(
  fyo: Fyo,
  date: string
): Promise<string> {
  const value = await fyo.getValue('AccountingSettings', 'fiscalYearStart');
  const monthDay = toCalendarDate(value as Date | string)?.slice(5) ?? '01-01';
  const year = Number(date.slice(0, 4));
  const sameYear = `${year}-${monthDay}`;
  return sameYear <= date ? sameYear : `${year - 1}-${monthDay}`;
}

export const getBalanceSheetTool: ReadTool = {
  name: 'get_balance_sheet',
  kind: 'read',
  description:
    'Balance sheet as at a date from the live ledger: every row up to and including that date. `asset`, `liability` and `equity` each list their account tree in order (`level`, `isGroup`) with a `balance`, and the section total; assets are debit − credit, liabilities and equity credit − debit. Frappe Books posts no closing entries, so the profit not yet moved to an equity account is carried into equity: `equity.profitBroughtForward` (all income − expense before periodStart), `equity.profitForPeriod` (periodStart..date, which equals get_profit_and_loss for those dates) and `equity.total` = equity accounts + both. `totalLiabilityAndEquity` = liabilities + equity, and `balanced` says whether it equals total assets. periodStart defaults to the start of the fiscal year that contains date. Amounts are exact decimal strings in the company currency. format "csv" gives the rows in the columns section, account, parentAccount, level, isGroup, balance.',
  input: bsInput,
  async run(ctx, args: InferShape<typeof bsInput.shape>) {
    const { fyo } = ctx;
    const periodStart =
      args.periodStart ?? (await fiscalYearStartOf(fyo, args.date));
    checkPeriod('periodStart', periodStart, 'date', args.date);

    const report = new BalanceSheet(fyo);
    report.basedOn = 'Date Range';
    report.consolidateColumns = true;
    report.fromDate = args.date;
    report.toDate = args.date;
    await report._setDateRanges();
    await report._setRawData();
    const statement = await report.getStatement();
    const [range] = statement.ranges;
    const balance = (n: AccountListNode) =>
      n.valueMap?.get(range)?.balance ?? zero(fyo);

    const forPeriod = (
      await profitAndLoss(fyo, periodStart, args.date, 'Yearly')
    ).netProfit.total;
    const profit = balance(statement.profit);
    const broughtForward = profit.sub(forPeriod);

    const section = (sec: StatementSection) => ({
      accounts: sec.accounts.map((n) => ({
        ...accountLine(n),
        balance: moneyToString(balance(n)),
      })),
      total: moneyToString(balance(sec.total)),
    });
    const asset = section(statement.asset);
    const liability = section(statement.liability);
    const equityAccounts = section(statement.equity);
    const totalAsset = balance(statement.asset.total);
    const totalLiabilityAndEquity = balance(statement.totalLiabilityAndEquity);

    const equity = {
      accounts: equityAccounts.accounts,
      accountsTotal: equityAccounts.total,
      profitBroughtForward: moneyToString(broughtForward),
      profitForPeriod: moneyToString(forPeriod),
      total: moneyToString(balance(statement.totalEquity)),
    };
    const head = {
      date: args.date,
      periodStart,
      currency: companyCurrency(fyo),
      source:
        'reports/BalanceSheet (entry selection, account tree, profit not closed); exact pesa sums',
    };
    const totals = {
      totalAsset: asset.total,
      totalLiability: liability.total,
      totalEquity: equity.total,
      totalLiabilityAndEquity: moneyToString(totalLiabilityAndEquity),
      balanced: totalAsset.eq(totalLiabilityAndEquity),
    };

    if (args.format !== 'csv') {
      return { ...head, asset, liability, equity, ...totals };
    }

    const row = (section: string, a: AccountLine & { balance: string }) =>
      csvLine([
        section,
        a.account,
        a.parentAccount,
        a.level,
        a.isGroup ? 1 : 0,
        a.balance,
      ]);
    const totalRow = (section: string, label: string, value: string) =>
      csvLine([section, label, '', '', '', value]);
    const lines = [
      csvLine([...BALANCE_SHEET_CSV_COLUMNS]),
      ...asset.accounts.map((a) => row('asset', a)),
      totalRow('asset', 'Total Asset', asset.total),
      ...liability.accounts.map((a) => row('liability', a)),
      totalRow('liability', 'Total Liability', liability.total),
      ...equity.accounts.map((a) => row('equity', a)),
      totalRow('equity', 'Profit Brought Forward', equity.profitBroughtForward),
      totalRow('equity', 'Profit for the Period', equity.profitForPeriod),
      totalRow('equity', 'Total Equity', equity.total),
      totalRow(
        'total',
        'Total Liability and Equity',
        totals.totalLiabilityAndEquity
      ),
    ];
    return {
      ...head,
      ...totals,
      rowCount:
        asset.accounts.length +
        liability.accounts.length +
        equity.accounts.length,
      csv: `${lines.join('\n')}\n`,
    };
  },
};

/* ------------------------------------------------------------------ */
/* General ledger                                                      */
/* ------------------------------------------------------------------ */

export const GL_REFERENCE_TYPES = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'Shipment',
  'PurchaseReceipt',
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
};

/** The report's live rows for the filters, oldest first (date, then posting order). */
async function ledgerRows(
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
    'General ledger for fromDate..toDate (both inclusive) across accounts, from the live ledger, optionally only for an account (name or code; a group takes every account under it), a party, a kind of document (referenceType) and/or one document (referenceName). Lines are in date order, then posting order, with a running balance (debit − credit, net of the opening). `openingBalance` is the matching rows before fromDate, `totals` the debits and credits of every matching line in the period (not only this page), and `closingBalance` = opening + debits − credits; for an account they equal its trial balance row. Paged: `count` lines in all, `limit` per page (default 500) from `offset`; `nextOffset` is null on the last page; `broughtForward` and `carriedForward` are the running balance before and after this page. Amounts are exact decimal strings in the company currency. format "csv" gives the page in the columns date, account, party, referenceType, referenceName, remark, debit, credit, balance, between a brought-forward and a carried-forward (or closing) row.',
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
    const lines = page.map((e) => ({
      date: e.date!.toISOString().slice(0, 10),
      account: e.account,
      party: e.party || null,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      remark: remarks.get(`${e.referenceType}:${e.referenceName}`) ?? null,
      debit: moneyToString(e.debit),
      credit: moneyToString(e.credit),
      balance: moneyToString(e.running),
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
    };

    if (args.format !== 'csv') {
      return { ...head, lines };
    }

    const last = nextOffset === null;
    const csv = [
      csvLine([...GENERAL_LEDGER_CSV_COLUMNS]),
      csvLine([
        args.fromDate,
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
        '',
        '',
        '',
        '',
        '',
        '',
        head.carriedForward,
      ]),
    ];
    return { ...head, rowCount: lines.length, csv: `${csv.join('\n')}\n` };
  },
};
