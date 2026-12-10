/**
 * Pacioli (Spike 04 / WP1.4): Bảng cân đối số phát sinh (TT133 trial
 * balance) for a period.
 *
 * - Live ledger rows only (`reverted = 0`): a cancelled document and its
 *   reversal are both marked reverted and are left out together.
 * - One row per numbered account (TT133 code), in code order, each parent
 *   right before its children. Parents are rolled up from their children.
 * - Opening and closing are **net** on the side they fall, for leaves and
 *   parents alike (so 421 can show a debit, and a parent whose children sit
 *   on opposite sides shows their net). Period columns are gross.
 * - Totals are the level-1 rows: opening and closing debit equal credit, and
 *   the period totals equal the ledger's debits and credits in the period,
 *   exactly.
 *
 * Dates are calendar dates (`YYYY-MM-DD`); a ledger row's date is the UTC
 * midnight of its document's calendar date.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { bookStartOpeningRowsOn } from 'reports/statements/ledger';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { isCalendarDateString } from 'utils/dates';

export interface TrialBalanceInput {
  fromDate: string;
  toDate: string;
  /** Include accounts with nothing in any column. Default false. */
  includeZero?: boolean;
  /**
   * core2 r125/r127 (the lead's 12-09 ruling, one book-start rule): the
   * trial balance follows B01. When the books start on `fromDate` with an
   * opening entry (#85's rule), that entry's rows are the opening, not the
   * period's movements. Default true (F01-DNN and get_trial_balance_tt133
   * alike); false reads every row dated in the period as its movement.
   */
  bookStartOpening?: boolean;
}

export interface TrialBalanceAmounts {
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalanceRow extends TrialBalanceAmounts {
  account: string;
  accountNumber: string | null;
  /** The account's own name, without the code. */
  name: string;
  parentAccount: string | null;
  /** 1 for a top-level code (111, 112, …), 2 for its children, … */
  level: number;
  isGroup: boolean;
}

export interface TrialBalanceResult {
  fromDate: string;
  toDate: string;
  currency: string;
  rows: TrialBalanceRow[];
  totals: TrialBalanceAmounts;
}

interface AccountRecord {
  name: string;
  accountNumber?: string | null;
  parentAccount?: string | null;
  isGroup?: number | boolean;
}

interface Sums {
  opening: Money;
  periodDebit: Money;
  periodCredit: Money;
}

function ownName(account: AccountRecord): string {
  const code = account.accountNumber;
  if (code && account.name.startsWith(`${code} - `)) {
    return account.name.slice(code.length + 3);
  }

  if (code && account.name.endsWith(` - ${code}`)) {
    return account.name.slice(0, -(code.length + 3));
  }

  return account.name;
}

export async function getTrialBalanceTT133(
  fyo: Fyo,
  input: TrialBalanceInput
): Promise<TrialBalanceResult> {
  const { fromDate, toDate } = input;
  if (!isCalendarDateString(fromDate) || !isCalendarDateString(toDate)) {
    throw new ValidationError(
      `fromDate and toDate must be YYYY-MM-DD (got ${String(
        fromDate
      )}, ${String(toDate)}).`
    );
  }

  if (fromDate > toDate) {
    throw new ValidationError(
      `fromDate ${fromDate} is after toDate ${toDate}.`
    );
  }

  const currency = (fyo.singles.SystemSettings?.currency as string) || '';
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const out = (m: Money) => m.round(decimals);
  const zero = () => fyo.pesa(0);

  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'parentAccount', 'isGroup'],
  })) as unknown as AccountRecord[];
  const byName = new Map(accounts.map((a) => [a.name, a]));
  const children = new Map<string | null, AccountRecord[]>();
  for (const account of accounts) {
    const parent =
      account.parentAccount && byName.has(account.parentAccount)
        ? account.parentAccount
        : null;
    children.set(parent, [...(children.get(parent) ?? []), account]);
  }

  const sums = new Map<string, Sums>();
  const sumsOf = (name: string) => {
    let s = sums.get(name);
    if (!s) {
      s = { opening: zero(), periodDebit: zero(), periodCredit: zero() };
      sums.set(name, s);
    }

    return s;
  };

  const openers =
    input.bookStartOpening ?? true
      ? new Set(
          (await bookStartOpeningRowsOn(fyo, fromDate)).map(
            (r) => r.referenceName
          )
        )
      : new Set<string>();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false },
  })) as {
    account: string;
    date: string;
    debit: string;
    credit: string;
    referenceType: string;
    referenceName: string;
  }[];
  for (const row of rows) {
    const day = String(row.date).slice(0, 10);
    if (day > toDate) {
      continue;
    }

    const s = sumsOf(row.account);
    const opens =
      day === fromDate &&
      row.referenceType === ModelNameEnum.JournalEntry &&
      openers.has(row.referenceName);
    if (day < fromDate || opens) {
      s.opening = s.opening.add(row.debit ?? 0).sub(row.credit ?? 0);
    } else {
      s.periodDebit = s.periodDebit.add(row.debit ?? 0);
      s.periodCredit = s.periodCredit.add(row.credit ?? 0);
    }
  }

  const unknown = [...sums.keys()].filter((name) => !byName.has(name));
  if (unknown.length) {
    throw new ValidationError(
      `Ledger rows on accounts that do not exist: ${unknown.join(', ')}.`
    );
  }

  // An unnumbered account with no ledger rows of its own (the TT133 chart's
  // root groups: Tài sản, Nợ phải trả, …) is not a row. Its children stand in
  // its place, so they are ordered by code together with their cousins:
  // 111 … 331 … 642 … 911, not grouped under the roots' names.
  const isRow = (a: AccountRecord) =>
    Boolean(a.accountNumber) || sums.has(a.name);
  const key = (a: AccountRecord) => a.accountNumber || a.name;
  const sorted = (parent: string | null): AccountRecord[] => {
    const list: AccountRecord[] = [];
    for (const child of children.get(parent) ?? []) {
      if (isRow(child)) {
        list.push(child);
      } else {
        list.push(...sorted(child.name));
      }
    }

    return list.sort((a, b) =>
      key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0
    );
  };

  // Roll up, depth first. Each row's children are the rows under it.
  const result: TrialBalanceRow[] = [];
  const total: Sums = {
    opening: zero(),
    periodDebit: zero(),
    periodCredit: zero(),
  };
  let totalOpeningDebit = zero();
  let totalOpeningCredit = zero();
  let totalClosingDebit = zero();
  let totalClosingCredit = zero();

  const visit = (account: AccountRecord, level: number): Sums => {
    const own = sums.get(account.name);
    const acc: Sums = {
      opening: own?.opening ?? zero(),
      periodDebit: own?.periodDebit ?? zero(),
      periodCredit: own?.periodCredit ?? zero(),
    };
    const at = result.length;
    for (const child of sorted(account.name)) {
      const c = visit(child, level + 1);
      acc.opening = acc.opening.add(c.opening);
      acc.periodDebit = acc.periodDebit.add(c.periodDebit);
      acc.periodCredit = acc.periodCredit.add(c.periodCredit);
    }

    const closing = acc.opening.add(acc.periodDebit).sub(acc.periodCredit);
    // A parent whose children net to zero still shows if a child shows.
    const isEmpty =
      result.length === at &&
      acc.opening.isZero() &&
      acc.periodDebit.isZero() &&
      acc.periodCredit.isZero();
    if (isEmpty && !input.includeZero) {
      return acc;
    }

    const row: TrialBalanceRow = {
      account: account.name,
      accountNumber: account.accountNumber || null,
      name: ownName(account),
      parentAccount: account.parentAccount || null,
      level,
      isGroup: Boolean(account.isGroup),
      openingDebit: out(acc.opening.isPositive() ? acc.opening : zero()),
      openingCredit: out(acc.opening.isNegative() ? acc.opening.neg() : zero()),
      periodDebit: out(acc.periodDebit),
      periodCredit: out(acc.periodCredit),
      closingDebit: out(closing.isPositive() ? closing : zero()),
      closingCredit: out(closing.isNegative() ? closing.neg() : zero()),
    };
    result.splice(at, 0, row);

    if (level === 1) {
      total.periodDebit = total.periodDebit.add(acc.periodDebit);
      total.periodCredit = total.periodCredit.add(acc.periodCredit);
      totalOpeningDebit = totalOpeningDebit.add(row.openingDebit);
      totalOpeningCredit = totalOpeningCredit.add(row.openingCredit);
      totalClosingDebit = totalClosingDebit.add(row.closingDebit);
      totalClosingCredit = totalClosingCredit.add(row.closingCredit);
    }

    return acc;
  };

  for (const root of sorted(null)) {
    visit(root, 1);
  }

  return {
    fromDate,
    toDate,
    currency,
    rows: result,
    totals: {
      openingDebit: out(totalOpeningDebit),
      openingCredit: out(totalOpeningCredit),
      periodDebit: out(total.periodDebit),
      periodCredit: out(total.periodCredit),
      closingDebit: out(totalClosingDebit),
      closingCredit: out(totalClosingCredit),
    },
  };
}
