/**
 * core2 r163 (P1 of plan-first-year-15m.md): the one fiscal-year model.
 * The year a day is in, from the year the company states
 * (AccountingSettings fiscalYearStart .. fiscalYearEnd, stored at setup
 * and never rolled), whatever its length: a first year may be shorter or
 * longer than 12 months (Vietnam's Accounting Law 88/2015 Art. 12: a
 * first year under 90 days may join the next, the whole under 15 months).
 * Years after it run 12 months from the day after its end; years before
 * it, 12 months to the day before its start. With no stored start, the
 * calendar year.
 *
 * core2 r137 built it for the forms (agent-tools/forms/fiscalYear.ts,
 * which now re-exports it); r163 moves it here so closing, statements,
 * the organization type and the books read the same year. Setup still
 * states a 12-month year (server/core.ts statedFiscalYear), and for a
 * 12-month year every answer here is the month-day rule's (pinned by
 * testFiscalYear163).
 */
import { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import { toCalendarDate } from 'utils/dates';

export interface FiscalYear {
  start: string;
  end: string;
  /** Whole months, start to end (12 for a common year). */
  months: number;
}

const d = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' });
const iso = (x: DateTime) => x.toISODate()!;
const yearFrom = (start: DateTime): FiscalYear => ({
  start: iso(start),
  end: iso(start.plus({ years: 1 }).minus({ days: 1 })),
  months: 12,
});

/** The year the company states, or a calendar year when none is stored. */
export async function statedFiscalYear(fyo: Fyo): Promise<FiscalYear | null> {
  const start = toCalendarDate(
    (await fyo.getValue('AccountingSettings', 'fiscalYearStart')) as
      | Date
      | string
  );
  const end = toCalendarDate(
    (await fyo.getValue('AccountingSettings', 'fiscalYearEnd')) as Date | string
  );
  if (!start) return null;
  if (!end || end < start) return yearFrom(d(start));
  return {
    start,
    end,
    months: Math.round(
      d(end).plus({ days: 1 }).diff(d(start), 'months').months
    ),
  };
}

/**
 * The fiscal year `date` falls in, given the stated year (null: calendar
 * years). Pure, for callers that read the stated year once and resolve
 * many days.
 */
export function yearOfStated(
  stated: FiscalYear | null,
  date: string
): FiscalYear {
  if (!stated) return yearFrom(d(`${date.slice(0, 4)}-01-01`));
  if (date >= stated.start && date <= stated.end) return stated;
  const day = d(date);
  if (date > stated.end) {
    const after = d(stated.end).plus({ days: 1 });
    const n = Math.floor(day.diff(after, 'years').years);
    let start = after.plus({ years: Math.max(0, n) });
    while (iso(start) > date) start = start.minus({ years: 1 });
    while (iso(start.plus({ years: 1 })) <= date)
      start = start.plus({ years: 1 });
    return yearFrom(start);
  }
  const before = d(stated.start);
  let start = before.minus({ years: 1 });
  while (iso(start) > date) start = start.minus({ years: 1 });
  return yearFrom(start);
}

/** The fiscal year `date` falls in. */
export async function fiscalYearOf(
  fyo: Fyo,
  date: string
): Promise<FiscalYear> {
  return yearOfStated(await statedFiscalYear(fyo), date);
}

/** The fiscal year before `fy`. */
export const previousFiscalYear = (fyo: Fyo, fy: FiscalYear) =>
  fiscalYearOf(fyo, iso(d(fy.start).minus({ days: 1 })));

/** The first day of the fiscal year `date` is in. */
export const fiscalYearStartOn = async (fyo: Fyo, date: string) =>
  (await fiscalYearOf(fyo, date)).start;

/** The first day of the fiscal year after the one `date` is in. */
export const nextFiscalYearStartOn = async (fyo: Fyo, date: string) =>
  iso(d((await fiscalYearOf(fyo, date)).end).plus({ days: 1 }));

/** Whether `date` is the last day of a fiscal year. */
export const isFiscalYearEndOn = async (fyo: Fyo, date: string) =>
  (await fiscalYearOf(fyo, date)).end === date;

/** Whether `date` is the first day of a fiscal year. */
export const isFiscalYearStartOn = async (fyo: Fyo, date: string) =>
  (await fiscalYearOf(fyo, date)).start === date;
