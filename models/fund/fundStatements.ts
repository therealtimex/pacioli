/**
 * Pacioli #104 P1b (core-dev; plan-104 §P1, Product/UX words-104 W2 and
 * W3): a homeowners' association's statements by fund, from the ledger,
 * exact.
 *
 * - **Statement of revenues, expenses and changes in fund balances**
 *   (`fundActivity`): each income and expense account in its fund's column
 *   (Operating fund, Reserve fund, Total); "Excess (deficit) of revenues
 *   over expenses"; then, per fund, "Fund balance at start", the excess,
 *   "Transfers in (out)" (the 39xx accounts) and "Fund balance at end".
 *   Posted closing entries are left out of revenues and expenses (they
 *   move the year's result into the fund balances, within each fund).
 * - **Balance sheet by fund** (`fundPosition`): each account in its fund's
 *   column. The interfund pair is worded by balance (W2): the fund that is
 *   owed shows "Due from {other} fund" (an asset), the one that owes "Due
 *   to {other} fund" (a liability); in Total the two eliminate (0). Each
 *   fund's assets equal its liabilities plus its fund balance, the result
 *   not yet closed included.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import {
  accountFunds,
  isFundTransferAccount,
  listFunds,
  OPERATING,
} from './funds';
import type { FundInfo } from './funds';

export const FUND_STATEMENT_TITLE =
  'Statement of revenues, expenses and changes in fund balances';
export const FUND_WORDS = {
  excess: 'Excess (deficit) of revenues over expenses',
  start: 'Fund balance at start',
  transfers: 'Transfers in (out)',
  other: 'Other changes in fund balances',
  end: 'Fund balance at end',
  total: 'Total',
} as const;

interface Row {
  account: string;
  date: string;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
}

interface AccountRow {
  name: string;
  rootType: string;
  accountNumber: string | null;
  isGroup: unknown;
}

export interface FundLine {
  account: string | null;
  label: string;
  /** One amount per fund, in `columns` order. */
  amounts: Money[];
  total: Money;
}

const nextDay = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** "Reserve fund" → "reserve fund", for "Due to reserve fund". */
const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

async function context(fyo: Fyo) {
  const funds = await listFunds(fyo);
  const operating = funds.find((f) => f.kind === OPERATING);
  if (!operating) return null;
  const fundOf = await accountFunds(fyo, operating.name);
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'rootType', 'accountNumber', 'isGroup'],
  })) as unknown as AccountRow[];
  const byName = new Map(accounts.map((a) => [a.name, a]));
  const index = new Map(funds.map((f, i) => [f.name, i]));
  return { funds, operating, fundOf, byName, index };
}

async function rowsUpTo(fyo: Fyo, toDate: string): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false, date: ['<', nextDay(toDate)] },
  })) as unknown as Row[];
}

const net = (fyo: Fyo, r: Row) =>
  fyo.pesa(String(r.debit ?? 0)).sub(fyo.pesa(String(r.credit ?? 0)));

const isTransfer = (a: AccountRow | undefined) =>
  !!a && isFundTransferAccount(a);

function lineOf(
  fyo: Fyo,
  n: number,
  account: string | null,
  label: string
): FundLine {
  return {
    account,
    label,
    amounts: Array.from({ length: n }, () => fyo.pesa(0)),
    total: fyo.pesa(0),
  };
}

function add(line: FundLine, i: number, m: Money) {
  line.amounts[i] = line.amounts[i].add(m);
  line.total = line.total.add(m);
}

function sumLines(fyo: Fyo, n: number, lines: FundLine[], label: string) {
  const out = lineOf(fyo, n, null, label);
  for (const l of lines) {
    l.amounts.forEach((m, i) => (out.amounts[i] = out.amounts[i].add(m)));
    out.total = out.total.add(l.total);
  }
  return out;
}

const nonZero = (l: FundLine) =>
  !l.total.isZero() || l.amounts.some((m) => !m.isZero());

export interface FundActivity {
  title: string;
  columns: string[];
  revenues: FundLine[];
  totalRevenues: FundLine;
  expenses: FundLine[];
  totalExpenses: FundLine;
  excess: FundLine;
  changes: {
    start: FundLine;
    excess: FundLine;
    transfers: FundLine;
    /** Entries straight to a fund balance in the period; shown when not 0. */
    other: FundLine | null;
    end: FundLine;
  };
}

/** null when the company has no funds (not the association chart). */
export async function fundActivity(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<FundActivity | null> {
  const ctx = await context(fyo);
  if (!ctx) return null;
  const { funds, operating, fundOf, byName, index } = ctx;
  const n = funds.length;
  const closing = await closingEntryNamesForStatements(fyo);
  const rows = await rowsUpTo(fyo, toDate);
  const revenue = new Map<string, FundLine>();
  const expense = new Map<string, FundLine>();
  const start = lineOf(fyo, n, null, FUND_WORDS.start);
  const end = lineOf(fyo, n, null, FUND_WORDS.end);
  const transfers = lineOf(fyo, n, null, FUND_WORDS.transfers);
  for (const r of rows) {
    const a = byName.get(r.account);
    if (!a) continue;
    const i = index.get(fundOf.get(r.account) ?? operating.name) ?? 0;
    const d =
      (storedCalendarDate(r.date) ?? String(r.date).slice(0, 10)) >= fromDate;
    const credit = net(fyo, r).neg();
    const pl = a.rootType === 'Income' || a.rootType === 'Expense';
    // The fund balance: equity and the result, closed or not.
    if (pl || a.rootType === 'Equity') {
      add(end, i, credit);
      if (!d) add(start, i, credit);
    }
    if (!d) continue;
    if (isTransfer(a)) add(transfers, i, credit);
    const isClosing =
      r.referenceType === ModelNameEnum.JournalEntry &&
      closing.has(r.referenceName);
    if (!pl || isClosing) continue;
    const map = a.rootType === 'Income' ? revenue : expense;
    const line = map.get(a.name) ?? lineOf(fyo, n, a.name, a.name);
    add(line, i, a.rootType === 'Income' ? credit : credit.neg());
    map.set(a.name, line);
  }
  const sorted = (m: Map<string, FundLine>) =>
    [...m.values()]
      .filter(nonZero)
      .sort((x, y) => (x.label < y.label ? -1 : x.label > y.label ? 1 : 0));
  const revenues = sorted(revenue);
  const expenses = sorted(expense);
  const totalRevenues = sumLines(fyo, n, revenues, 'Total revenues');
  const totalExpenses = sumLines(fyo, n, expenses, 'Total expenses');
  const excess = lineOf(fyo, n, null, FUND_WORDS.excess);
  totalRevenues.amounts.forEach((m, i) =>
    add(excess, i, m.sub(totalExpenses.amounts[i]))
  );
  const other = lineOf(fyo, n, null, FUND_WORDS.other);
  end.amounts.forEach((m, i) =>
    add(
      other,
      i,
      m.sub(start.amounts[i]).sub(excess.amounts[i]).sub(transfers.amounts[i])
    )
  );
  return {
    title: FUND_STATEMENT_TITLE,
    columns: funds.map((f) => f.name),
    revenues,
    totalRevenues,
    expenses,
    totalExpenses,
    excess,
    changes: {
      start,
      excess: { ...excess },
      transfers,
      other: nonZero(other) ? other : null,
      end,
    },
  };
}

export interface FundPosition {
  date: string;
  columns: string[];
  assets: FundLine[];
  totalAssets: FundLine;
  liabilities: FundLine[];
  totalLiabilities: FundLine;
  /** Each fund's balance at the date, its result not yet closed included. */
  fundBalances: FundLine;
  /** Each fund's assets less liabilities less fund balance: 0 when balanced. */
  balanced: boolean;
}

/** The interfund accounts: each fund's own, and the operating fund's. */
function interfundSides(funds: FundInfo[], operating: FundInfo) {
  const sides = new Map<string, { fund: string; other: string }>();
  for (const f of funds) {
    if (f.kind === OPERATING) continue;
    if (f.interfundAccount)
      sides.set(f.interfundAccount, { fund: f.name, other: operating.name });
    if (f.operatingInterfundAccount)
      sides.set(f.operatingInterfundAccount, {
        fund: operating.name,
        other: f.name,
      });
  }
  return sides;
}

export async function fundPosition(
  fyo: Fyo,
  date: string
): Promise<FundPosition | null> {
  const ctx = await context(fyo);
  if (!ctx) return null;
  const { funds, operating, fundOf, byName, index } = ctx;
  const n = funds.length;
  const sides = interfundSides(funds, operating);
  const balance = new Map<string, Money>();
  const fundBalances = lineOf(fyo, n, null, FUND_WORDS.end);
  for (const r of await rowsUpTo(fyo, date)) {
    const a = byName.get(r.account);
    if (!a) continue;
    if (a.rootType === 'Asset' || a.rootType === 'Liability')
      balance.set(
        r.account,
        (balance.get(r.account) ?? fyo.pesa(0)).add(net(fyo, r))
      );
    else
      add(
        fundBalances,
        index.get(fundOf.get(r.account) ?? operating.name) ?? 0,
        net(fyo, r).neg()
      );
  }
  const assets: FundLine[] = [];
  const liabilities: FundLine[] = [];
  const names = [...balance.keys()].sort();
  for (const name of names) {
    const b = balance.get(name)!;
    if (b.isZero()) continue;
    const a = byName.get(name)!;
    const i = index.get(fundOf.get(name) ?? operating.name) ?? 0;
    const side = sides.get(name);
    if (side) {
      // W2: worded by balance; in Total the pair eliminates.
      const owed = b.isPositive();
      const line = lineOf(
        fyo,
        n,
        name,
        `${owed ? 'Due from' : 'Due to'} ${lower(side.other)}`
      );
      line.amounts[i] = owed ? b : b.neg();
      (owed ? assets : liabilities).push(line);
      continue;
    }
    const line = lineOf(fyo, n, name, name);
    add(line, i, a.rootType === 'Asset' ? b : b.neg());
    (a.rootType === 'Asset' ? assets : liabilities).push(line);
  }
  const totalAssets = sumLines(fyo, n, assets, 'Total assets');
  const totalLiabilities = sumLines(fyo, n, liabilities, 'Total liabilities');
  const balanced =
    totalAssets.amounts.every((m, i) =>
      m.sub(totalLiabilities.amounts[i]).eq(fundBalances.amounts[i])
    ) && totalAssets.total.sub(totalLiabilities.total).eq(fundBalances.total);
  return {
    date,
    columns: funds.map((f) => f.name),
    assets,
    totalAssets,
    liabilities,
    totalLiabilities,
    fundBalances,
    balanced,
  };
}
