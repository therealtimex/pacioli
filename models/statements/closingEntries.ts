/**
 * Pacioli (issues #28 and #29): which journal entries close profit into
 * equity, so the cash flow statement and the statement of changes in equity
 * show the period's activity whether or not the year has been closed.
 *
 * A journal entry is a closing entry when either:
 * - its entryType is "Closing Entry" (as #35's year-end closing posts
 *   them); or
 * - it is shaped like a close, by its accounts and their balances:
 *   - every one of its live rows is on an income or expense account, or on
 *     an account in the retained earnings equity component (models/
 *     statements/classification.ts: "Retained Earnings", TT133 421x and
 *     911), with at least one on retained earnings; and
 *   - if it posts to income or expense accounts: after it, each income,
 *     expense and draws or dividends account (movement "distributions") it
 *     posts to is at zero for its fiscal year up to the entry's date (live
 *     rows from the fiscal year's first day to the entry's date, the entry
 *     included). That is what closing does to an account; the textbook
 *     close in one entry (revenues, expenses and dividends to retained
 *     earnings) is one.
 *   A closing journal entry made by hand, or imported from other software,
 *   is one: TT133's three (income to 911, 911 to expenses, and 911's
 *   balance to 4212), monthly or yearly, all are. An entry with no income or
 *   expense row (911 to 4212, Dividends Paid to Retained Earnings) moves
 *   amounts within retained earnings and changes no profit.
 * - Issue #49: a sole proprietor's close into the owner's capital is one
 *   too: the same shape with the profit going to an account in the capital
 *   component (and its draws closed with it) instead of retained earnings.
 *   An entry with a capital row is a close only with income or expense rows
 *   that it brings to zero for the year: moving retained earnings into
 *   capital is not a close.
 *
 * Not closes: an entry touching any other account (cash, a receivable, a
 * revaluation); an owner paying an expense into capital (the expense keeps
 * its balance for the year); a correction that
 * moves an expense to retained earnings (IAS 8, TT133's Nợ 4211 / Có 642)
 * while the expense account keeps a balance for the year; an expense
 * reclassified as a dividend (the dividends account keeps a balance).
 *
 * Residual: a correction that happens to leave each income or expense
 * account it posts to at exactly zero for the year is taken for a close,
 * and an entry closing an account that later rows on the same day move
 * again is not; `basis.closingEntries` / `closingEntries` name every entry
 * recognised, so a reader can see it.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { toCalendarDate } from 'utils/dates';
import type { Classification } from './classification';

export const CLOSING_ENTRY_TYPE = 'Closing Entry';

export interface RowLike {
  account: string;
  referenceType: string;
  referenceName: string;
  date: string;
  debit: Money;
  credit: Money;
}

export interface ClosingEntry {
  name: string;
  date: string;
  /** "entryType" (Closing Entry) or "accounts" (by the rule above). */
  recognisedBy: 'entryType' | 'accounts';
}

/** The closing entries among live ledger rows. */
export async function closingEntriesOf(
  fyo: Fyo,
  rows: RowLike[],
  classification: Classification
): Promise<ClosingEntry[]> {
  const typed = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: CLOSING_ENTRY_TYPE },
      })) as { name: string }[]
    ).map((r) => r.name)
  );

  const byEntry = new Map<string, RowLike[]>();
  for (const r of rows) {
    if (r.referenceType !== ModelNameEnum.JournalEntry) continue;
    const list = byEntry.get(r.referenceName);
    if (list) list.push(r);
    else byEntry.set(r.referenceName, [r]);
  }

  // The fiscal year's first day for a date.
  const setting = await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'fiscalYearStart'
  );
  const monthDay =
    toCalendarDate(setting as Date | string)?.slice(5) ?? '01-01';
  const yearStart = (date: string) => {
    const same = `${date.slice(0, 4)}-${monthDay}`;
    return same <= date ? same : `${Number(date.slice(0, 4)) - 1}-${monthDay}`;
  };
  const byAccount = new Map<string, RowLike[]>();
  for (const r of rows) {
    const list = byAccount.get(r.account);
    if (list) list.push(r);
    else byAccount.set(r.account, [r]);
  }
  /** The account's live rows from the fiscal year's start to date. */
  const zeroForYear = (account: string, date: string) => {
    const from = yearStart(date);
    let net = fyo.pesa(0);
    for (const r of byAccount.get(account) ?? []) {
      if (r.date >= from && r.date <= date) {
        net = net.add(r.debit).sub(r.credit);
      }
    }
    return net.isZero();
  };

  const out: ClosingEntry[] = [];
  for (const [name, list] of byEntry) {
    const date = list[0].date;
    if (typed.has(name)) {
      out.push({ name, date, recognisedBy: 'entryType' });
      continue;
    }
    const profitAccounts = new Set<string>();
    const distributionAccounts = new Set<string>();
    let retained = false;
    let capital = false;
    let other = false;
    for (const r of list) {
      const c = classification.accounts.get(r.account);
      if (c?.rootType === 'Income' || c?.rootType === 'Expense') {
        profitAccounts.add(r.account);
      } else if (
        c?.equity?.component === 'retainedEarnings' ||
        c?.equity?.component === 'capital'
      ) {
        if (c.equity.component === 'capital') capital = true;
        else retained = true;
        if (c.equity.movement === 'distributions') {
          distributionAccounts.add(r.account);
        }
      } else {
        other = true;
        break;
      }
    }
    if ((!retained && !capital) || other) continue;
    // #49: capital receives a close only from income and expense rows.
    if (capital && !profitAccounts.size) continue;
    if (
      profitAccounts.size &&
      ![...profitAccounts, ...distributionAccounts].every((a) =>
        zeroForYear(a, date)
      )
    ) {
      continue;
    }
    out.push({ name, date, recognisedBy: 'accounts' });
  }
  return out.sort((a, b) =>
    a.date === b.date ? a.name.localeCompare(b.name) : a.date < b.date ? -1 : 1
  );
}
