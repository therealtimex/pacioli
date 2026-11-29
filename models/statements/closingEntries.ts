/**
 * Pacioli (issues #28 and #29): which journal entries close profit into
 * equity, so the cash flow statement and the statement of changes in equity
 * show the period's activity whether or not the year has been closed.
 *
 * A journal entry is a closing entry when either:
 * - its entryType is "Closing Entry" (as #35's year-end closing posts
 *   them); or
 * - every one of its live rows is on an income or expense account, or on an
 *   account in the retained earnings equity component (models/statements/
 *   classification.ts: "Retained Earnings", TT133 421x and 911), with at
 *   least one on retained earnings. A closing journal entry made by hand, or
 *   imported from other software, is one: TT133's three (income to 911, 911
 *   to expenses, and 911's balance to 4212) all are.
 *
 * A row on any other account (cash, a receivable, capital, a draws account)
 * makes the entry an ordinary one: an owner paying an expense into capital,
 * or a revaluation, is not a closing entry.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Classification } from './classification';

export const CLOSING_ENTRY_TYPE = 'Closing Entry';

export interface RowLike {
  account: string;
  referenceType: string;
  referenceName: string;
  date: string;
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

  const out: ClosingEntry[] = [];
  for (const [name, list] of byEntry) {
    const date = list[0].date;
    if (typed.has(name)) {
      out.push({ name, date, recognisedBy: 'entryType' });
      continue;
    }
    let retained = false;
    let other = false;
    for (const r of list) {
      const c = classification.accounts.get(r.account);
      if (c?.rootType === 'Income' || c?.rootType === 'Expense') {
        continue;
      } else if (c?.equity?.component === 'retainedEarnings') {
        retained = true;
      } else {
        other = true;
        break;
      }
    }
    if (retained && !other) {
      out.push({ name, date, recognisedBy: 'accounts' });
    }
  }
  return out.sort((a, b) =>
    a.date === b.date ? a.name.localeCompare(b.name) : a.date < b.date ? -1 : 1
  );
}
