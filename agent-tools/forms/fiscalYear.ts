/**
 * core2 r137 (#110, verifier-2 r136 S3): the fiscal year a day is in, from
 * the year the company states (AccountingSettings fiscalYearStart ..
 * fiscalYearEnd), whatever its length: a first year may be longer than 12
 * months (Vietnam's accounting law lets a first year under 90 days join the
 * next, up to 15 months). Years after it run 12 months from the day after
 * its end; years before it, 12 months to the day before its start.
 *
 * Setup states a 12-month year today (server/core.ts statedFiscalYear), so
 * for every company so far this is the month-day rule fiscalYearStartOf
 * uses; the forms read it from here so a longer first year reads right
 * once setup allows one.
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

/** The fiscal year `date` falls in. */
export async function fiscalYearOf(
  fyo: Fyo,
  date: string
): Promise<FiscalYear> {
  const stated = await statedFiscalYear(fyo);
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

/** The fiscal year before `fy`. */
export const previousFiscalYear = (fyo: Fyo, fy: FiscalYear) =>
  fiscalYearOf(fyo, iso(d(fy.start).minus({ days: 1 })));
