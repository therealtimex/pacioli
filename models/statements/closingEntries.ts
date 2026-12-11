/**
 * Pacioli (issues #28, #29 and #49): which journal entries close profit into
 * equity, so the profit and loss, the cash flow statement and the statement
 * of changes in equity show the period's activity whether or not the year
 * has been closed. One rule for all three (#49): the P&L leaves out what
 * this recognises (reports/LedgerReport.ts excludeClosingEntries, through
 * closingEntryNamesForStatements), so the three agree on the profit.
 *
 * A journal entry is a closing entry when either:
 * - its entryType is "Closing Entry" (as #35's year-end closing posts
 *   them: models/closing/yearEnd.ts closingEntryNames); or
 * - it is shaped like a close, by its accounts and their balances, and is
 *   dated at the end of a period (#49 r6: a month's last day, or the fiscal
 *   year's), where every close is and corrections seldom are:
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
 * - core2 r169 (#90): on the US nonprofit pack, a close into net assets with
 *   donor restrictions (32xx), income naming a restriction to the
 *   restriction's net assets, is one too, by the same rule; 32xx takes a
 *   close only with income or expense rows (a 3200 → 3100 move is not one).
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
 * Not closes either: a correction dated within a month, even one that
 * leaves each account it posts to at zero for the year (early in a year,
 * when the corrected row is the account's only one), e.g. Dr Retained
 * Earnings / Cr an expense on 10 January, or income moved into capital.
 *
 * Residual: a correction dated on a month's (or the fiscal year's) last day
 * that leaves each income or expense account it posts to at exactly zero
 * for the year is taken for a close, and an entry closing an account that
 * later rows on the same day move again is not; a close by accounts dated
 * within a month is not recognised (give it entryType Closing Entry); `basis.closingEntries` / `closingEntries` name every entry
 * recognised, so a reader can see it.
 */
import type { Fyo } from 'fyo';
import { CLOSING_ENTRY_TYPE, closingEntryNames } from 'models/closing/yearEnd';
import { statedFiscalYear, yearOfStated } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isWithRestrictionsAccount } from 'models/baseModels/DonorRestriction/restrictions';
import type { Classification } from './classification';
import { loadClassification } from './classification';
import { reportingPack, US_NONPROFIT } from './packWords';

export { CLOSING_ENTRY_TYPE };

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
  // Posted ones; a cancelled one has no live rows here either way.
  const typed = new Set(await closingEntryNames(fyo));

  const byEntry = new Map<string, RowLike[]>();
  for (const r of rows) {
    if (r.referenceType !== ModelNameEnum.JournalEntry) continue;
    const list = byEntry.get(r.referenceName);
    if (list) list.push(r);
    else byEntry.set(r.referenceName, [r]);
  }

  // The fiscal year's first day for a date (core2 r163: models/fiscalYear).
  const stated = await statedFiscalYear(fyo);
  const yearStart = (date: string) => yearOfStated(stated, date).start;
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

  /**
   * #49 r6: a close by accounts is dated at the end of a period: a month's
   * last day, or the fiscal year's (for a year that does not start on a
   * month's first day).
   */
  const endsPeriod = (date: string) => {
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const day = next.toISOString().slice(0, 10);
    return day.slice(8) === '01' || yearStart(day) === day;
  };

  // core2 r169 (#90, r115 follow-up 3): on the US nonprofit pack, income
  // naming a restriction closes into net assets with donor restrictions
  // (32xx), per restriction; a hand-made close of that shape is a close by
  // its accounts too, as one into 3100 is. Like capital (#49), 32xx takes a
  // close only from income and expense rows: a 3200 → 3100 move is not one.
  const nonprofit = (await reportingPack(fyo)) === US_NONPROFIT;
  const withClass = new Map<string, boolean>();
  const isWith = async (account: string) => {
    if (!nonprofit) return false;
    if (!withClass.has(account))
      withClass.set(account, await isWithRestrictionsAccount(fyo, account));
    return withClass.get(account)!;
  };

  const out: ClosingEntry[] = [];
  for (const [name, list] of byEntry) {
    const date = list[0].date;
    if (typed.has(name)) {
      out.push({ name, date, recognisedBy: 'entryType' });
      continue;
    }
    if (!endsPeriod(date)) continue;
    const profitAccounts = new Set<string>();
    const distributionAccounts = new Set<string>();
    let retained = false;
    let capital = false;
    let restricted = false;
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
      } else if (await isWith(r.account)) {
        restricted = true;
      } else {
        other = true;
        break;
      }
    }
    if ((!retained && !capital && !restricted) || other) continue;
    // #49: capital receives a close only from income and expense rows; so
    // do net assets with donor restrictions (core2 r169).
    if ((capital || restricted) && !profitAccounts.size) continue;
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

/**
 * Issue #49: the names of every closing entry in the company's live ledger,
 * by the rule above, for a report that leaves them out (the P&L). Whether an
 * entry is a close depends only on rows up to its own date, so this is the
 * same set the cash flow statement and the statement of changes in equity
 * find among their rows. Rows are read as reports/statements/ledger.ts reads
 * them (live rows, calendar day of the stored date).
 */
export async function closingEntryNamesForStatements(
  fyo: Fyo
): Promise<Set<string>> {
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false },
    orderBy: ['date', 'created'],
    order: 'asc',
  })) as Record<string, unknown>[];
  const m = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  const rows: RowLike[] = raw.map((r) => ({
    account: String(r.account),
    date: new Date(String(r.date)).toISOString().slice(0, 10),
    debit: m(r.debit),
    credit: m(r.credit),
    referenceType: String(r.referenceType),
    referenceName: String(r.referenceName),
  }));
  const found = await closingEntriesOf(
    fyo,
    rows,
    await loadClassification(fyo)
  );
  return new Set(found.map((c) => c.name));
}
