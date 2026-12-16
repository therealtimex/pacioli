/**
 * Task vn10 (#108, #110): a balance as at a month's last day, for bringing
 * in a fixed asset or a prepaid or deferred schedule part-way.
 *
 * A company that moves to Pacioli opens its books with an Opening Entry on
 * its fiscal year's first day, and an opening date is a month's last day:
 * the day before that entry. As B01's opening column (reports/statements/
 * ledger.ts bookStartOpeningRowsOn), the balance as at that day is the one
 * the entry brings in.
 *
 * Narrower than B01's column (lead, vn10 D-1): only the Opening Entry that
 * starts the books counts, the first one posted of that day. Another
 * Opening Entry, or any other entry, of the same day doesn't.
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

interface Row {
  name: number;
  date: string;
  referenceType: string;
  referenceName: string;
}

/**
 * The Opening Entry that starts the books the day after `asOf`: no live row
 * is dated before it, and it is the first Opening Entry posted that day.
 * Null when the books start on another day, or not with one.
 */
async function openingEntryAfter(
  fyo: Fyo,
  asOf: string
): Promise<string | null> {
  const first = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: string }[];
  const start = first.length ? storedCalendarDate(first[0].date) : null;
  if (!start || start !== dayAfter(asOf)) return null;
  const opening = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: OPENING_ENTRY },
      })) as { name: string }[]
    ).map((e) => e.name)
  );
  if (!opening.size) return null;
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name', 'date', 'referenceType', 'referenceName'],
      filters: {
        reverted: false,
        referenceType: ModelNameEnum.JournalEntry,
        referenceName: ['in', [...opening]],
      },
    })) as unknown as Row[]
  )
    .filter((r) => storedCalendarDate(r.date) === start)
    .sort((a, b) => Number(a.name) - Number(b.name));
  return rows[0]?.referenceName ?? null;
}

/**
 * An account's ledger balance as at `asOf` (debit − credit, live rows),
 * with the Opening Entry that starts the books the day after.
 */
export async function balanceWithBookStart(
  fyo: Fyo,
  account: string,
  asOf: string
): Promise<Money> {
  const entry = await openingEntryAfter(fyo, asOf);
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
        (entry !== null &&
          r.referenceType === ModelNameEnum.JournalEntry &&
          r.referenceName === entry)
    )
    .reduce((a, r) => a.add(money(r.debit)).sub(money(r.credit)), fyo.pesa(0));
}
