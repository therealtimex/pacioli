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
  /**
   * core2 r164: only on the stated (first) year, when it isn't 12 months
   * (a first year joined with the next, or a short one). Owner words name
   * such a year by both its dates (Product/UX's rule).
   */
  otherLength?: true;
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
  // core2 r165: the stored values, read now, not the settings doc's cached
  // Dates: one made at local midnight in one time zone reads as another
  // day once the process's zone changes (budgets did so before; the
  // dtf Ho Chi Minh leg of testBudgets caught the model reading the cache).
  const stored = await fyo.db.getSingleValues(
    { fieldname: 'fiscalYearStart', parent: 'AccountingSettings' },
    { fieldname: 'fiscalYearEnd', parent: 'AccountingSettings' }
  );
  const read = (fieldname: string) =>
    toCalendarDate(
      stored.find((r) => r.fieldname === fieldname)?.value as
        | Date
        | string
        | undefined
    );
  const start = read('fiscalYearStart');
  const end = read('fiscalYearEnd');
  if (!start) return null;
  if (!end || end < start) return yearFrom(d(start));
  return {
    start,
    end,
    months: Math.round(
      d(end).plus({ days: 1 }).diff(d(start), 'months').months
    ),
    ...(isTwelveMonths(start, end) ? {} : { otherLength: true as const }),
  };
}

/**
 * Whether start..end is one year: it ends the day before start's date a
 * year on (29 February: setup's 28 February, or luxon's 27th).
 */
export function isTwelveMonths(start: string, end: string): boolean {
  const [y, m, dd] = start.split('-').map(Number);
  const js = new Date(Date.UTC(y + 1, m - 1, dd - 1))
    .toISOString()
    .slice(0, 10);
  return (
    end === js || end === iso(d(start).plus({ years: 1 }).minus({ days: 1 }))
  );
}

/**
 * The end of the k-th year from an anchor end: k years on, and on the
 * month's last day when the anchor is one (core2 r164, core-dev's S4-1: a
 * year ending on 28 February 2026 is followed by one ending on 29 February
 * 2028, so years tile with no gap and no overlap; luxon alone would clamp
 * 29 February to 28 February and drift). core2 r165 (verifier-2's r164
 * S4-1): `monthEnd` says so for the anchor before a stated start of 29
 * February too (its eve, 28 February of a leap year), so the years before
 * it end on February's last day as the years after it do.
 */
function endAt(
  anchor: DateTime,
  k: number,
  monthEnd = anchor.day === anchor.daysInMonth
): DateTime {
  const at = anchor.plus({ years: k });
  return monthEnd ? at.endOf('month').startOf('day') : at;
}

const span = (lastEnd: DateTime, end: DateTime): FiscalYear => ({
  start: iso(lastEnd.plus({ days: 1 })),
  end: iso(end),
  months: 12,
});

/**
 * The fiscal year `date` falls in, given the stated year (null: calendar
 * years). Pure, for callers that read the stated year once and resolve
 * many days. Years after the stated one end k years after its end; years
 * before it, k years before the day before its start; each starts the day
 * after the one before ends.
 */
export function yearOfStated(
  stated: FiscalYear | null,
  date: string
): FiscalYear {
  if (!stated) return yearFrom(d(`${date.slice(0, 4)}-01-01`));
  if (date >= stated.start && date <= stated.end) return stated;
  const day = d(date);
  if (date > stated.end) {
    const anchor = d(stated.end);
    let k = Math.max(1, Math.floor(day.diff(anchor, 'years').years));
    while (k > 1 && iso(endAt(anchor, k - 1)) >= date) k--;
    while (iso(endAt(anchor, k)) < date) k++;
    return span(endAt(anchor, k - 1), endAt(anchor, k));
  }
  const anchor = d(stated.start).minus({ days: 1 });
  const monthEnd =
    anchor.day === anchor.daysInMonth || stated.start.slice(5) === '02-29';
  // The year just before ends on the stated start's eve itself.
  const before = (k: number) => (k === 0 ? anchor : endAt(anchor, k, monthEnd));
  let k = Math.max(0, Math.floor(anchor.diff(day, 'years').years));
  while (k > 0 && iso(before(-k)) < date) k--;
  while (iso(before(-(k + 1))) >= date) k++;
  return span(before(-(k + 1)), before(-k));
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
