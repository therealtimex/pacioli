/**
 * Task vn10 (#108, #110): a balance as at a month's last day, for bringing
 * in a fixed asset or a prepaid or deferred schedule part-way.
 *
 * A company that moves to Pacioli opens its books with an Opening Entry on
 * its fiscal year's first day, and an opening date is a month's last day:
 * the day before that entry. As B01's opening column (reports/statements/
 * ledger.ts bookStartOpeningRowsOn), the balance as at that day is the one
 * the Opening Entries of the books' first day bring in, however many they
 * are (assets in one, parties in another). An Opening Entry dated later, or
 * any other entry of that day, doesn't count (lead, vn10 D-1).
 *
 * Dates are the stored calendar day (storedCalendarDate), so a server west
 * of UTC doesn't read 1 January's rows as 31 December's.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';

const OPENING_ENTRY = 'Opening Entry';

/** The day after a calendar day (YYYY-MM-DD). */
function dayAfter(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * The Opening Entries that start the books the day after `asOf` (no live
 * row is dated before them); none when the books start on another day.
 */
async function openingEntriesAfter(
  fyo: Fyo,
  asOf: string
): Promise<Set<string>> {
  const first = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: string }[];
  const start = first.length ? storedCalendarDate(first[0].date) : null;
  if (!start || start !== dayAfter(asOf)) return new Set();
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: { entryType: OPENING_ENTRY },
  })) as { name: string; date: string }[];
  return new Set(
    entries
      .filter((e) => storedCalendarDate(e.date) === start)
      .map((e) => e.name)
  );
}

/**
 * An account's ledger balance as at `asOf` (debit − credit, live rows),
 * with the Opening Entries that start the books the day after.
 */
export async function balanceWithBookStart(
  fyo: Fyo,
  account: string,
  asOf: string
): Promise<Money> {
  const openings = await openingEntriesAfter(fyo, asOf);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'date', 'referenceType', 'referenceName'],
    filters: { account, reverted: false },
  })) as Record<string, unknown>[];
  const money = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  return rows
    .filter(
      (r) =>
        (storedCalendarDate(r.date as string) ?? '') <= asOf ||
        (r.referenceType === ModelNameEnum.JournalEntry &&
          openings.has(String(r.referenceName)))
    )
    .reduce((a, r) => a.add(money(r.debit)).sub(money(r.credit)), fyo.pesa(0));
}
