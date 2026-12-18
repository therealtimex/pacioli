/**
 * Pacioli: calendar dates that do not shift with the process timezone
 * (Spike 02 / WP1.3).
 *
 * Convention
 * - A calendar date is `YYYY-MM-DD`. In memory, fyo represents it as a `Date`
 *   at *local* midnight of that day (what `toDocDate('YYYY-MM-DD')` and the
 *   desktop date picker produce). Reading it back with local getters gives the
 *   same `YYYY-MM-DD` in every timezone.
 * - `Date` fields are stored date-only (`YYYY-MM-DD`), as before.
 * - The document `date` of invoices, quotes and payments is a `Datetime`
 *   field (see `isCalendarDateField`). A calendar date in it is stored as UTC
 *   midnight of that day, `YYYY-MM-DDT00:00:00.000Z`: the form ledger entries
 *   already use, and one that still compares correctly with ISO instants
 *   (POS shift queries). Reading that form back gives local midnight of the
 *   same day. Before, the value was stored with `toISOString()`, so local
 *   midnight of Nov 20 in UTC+14 was stored as `2026-11-19T10:00:00.000Z` and
 *   read back as Nov 19 by a process in UTC.
 * - Any other time of day is an instant (e.g. a POS sale stamped "now") and
 *   keeps its full timestamp, read back as that instant.
 *
 * Never parse a calendar date with `new Date('YYYY-MM-DD')`: JS reads that as
 * UTC midnight, which is the previous day in any timezone west of UTC.
 */
import { DateTime } from 'luxon';

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` → `Date` at local midnight of that day. Throws if invalid. */
export function parseCalendarDate(value: string): Date {
  const match = CALENDAR_DATE.exec(value);
  if (!match) {
    throw new RangeError(`not a calendar date (YYYY-MM-DD): ${value}`);
  }

  const [y, m, d] = match.slice(1).map(Number);
  const date = new Date(y, m - 1, d);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    throw new RangeError(`not a calendar date (YYYY-MM-DD): ${value}`);
  }

  return date;
}

export function isCalendarDateString(value: unknown): value is string {
  return typeof value === 'string' && CALENDAR_DATE.test(value);
}

/** True if `date` is exactly local midnight (a calendar date in memory). */
export function isLocalMidnight(date: Date): boolean {
  return (
    date.getHours() === 0 &&
    date.getMinutes() === 0 &&
    date.getSeconds() === 0 &&
    date.getMilliseconds() === 0
  );
}

/** The stored form of a day in a `Datetime` field: midnight UTC. */
const STORED_MIDNIGHT = /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/;

/**
 * Issue 183, test runs only: whether `toCalendarDate` refuses a stored day.
 * scripts/test.sh turns it on by name; nothing else sets it, so an owner's
 * app never throws here. This file is also built for the browser, where
 * `process` doesn't exist.
 */
function refusesStoredDays(): boolean {
  const { process } = globalThis as {
    process?: { env?: Record<string, string | undefined> };
  };
  return process?.env?.PACIOLI_TEST_REFUSE_STORED_DAYS === '1';
}

/**
 * The calendar date a document date value denotes, as `YYYY-MM-DD`.
 * - `YYYY-MM-DD` strings are returned as they are (no timezone involved);
 * - a `Date` or `DateTime` gives its local calendar date;
 * - other strings (full ISO datetimes) are parsed as instants first.
 *
 * Not for a day as stored in a `Datetime` field (the date of a ledger entry,
 * invoice, quote or payment read with getAllRaw): that is midnight UTC, the
 * day before in local time west of UTC. Read it with `storedCalendarDate`.
 * A test run throws on one (issue 183), and
 * tests/testCalendarDateReads.spec.ts lists every file that calls this.
 */
export function toCalendarDate(
  value: Date | DateTime | string | null | undefined
): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (
    typeof value === 'string' &&
    STORED_MIDNIGHT.test(value) &&
    refusesStoredDays()
  ) {
    throw new Error(
      `toCalendarDate was given a day as stored (${value}); west of UTC it would read as the day before. Use storedCalendarDate from utils/dates.`
    );
  }

  if (isCalendarDateString(value)) {
    return value;
  }

  let dt: DateTime;
  if (value instanceof DateTime) {
    dt = value;
  } else if (value instanceof Date) {
    dt = DateTime.fromJSDate(value);
  } else {
    dt = DateTime.fromISO(value);
  }

  return dt.isValid ? dt.toISODate() : null;
}

/**
 * Stored form of a calendar date in a `Datetime` field (document date, ledger
 * entry date): UTC midnight of that day, `YYYY-MM-DDT00:00:00.000Z`.
 */
export function calendarDateToLedgerDate(calendarDate: string): string {
  if (!CALENDAR_DATE.test(calendarDate)) {
    throw new RangeError(`not a calendar date (YYYY-MM-DD): ${calendarDate}`);
  }

  return `${calendarDate}T00:00:00.000Z`;
}

/**
 * Datetime fields that hold a document's calendar date: `date` on invoices,
 * quotes and payments. A local-midnight value in one of these is stored
 * date-only. Any other time of day (e.g. a POS sale stamped "now") is an
 * instant and keeps its full ISO timestamp.
 */
const CALENDAR_DATE_SCHEMAS = new Set([
  'SalesInvoice',
  'PurchaseInvoice',
  'SalesQuote',
  'Payment',
]);

/**
 * Stock documents and their ledger entries (issue 184): `date` is the day
 * and nothing more, whatever time the value holds. A row saved before holds
 * a moment, and is still read as one.
 */
const DAY_ONLY_SCHEMAS = new Set([
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
  'StockLedgerEntry',
]);

export function isCalendarDateField(field: {
  fieldname: string;
  fieldtype: string;
  schemaName?: string;
}): boolean {
  return (
    field.fieldname === 'date' &&
    field.fieldtype === 'Datetime' &&
    !!field.schemaName &&
    (CALENDAR_DATE_SCHEMAS.has(field.schemaName) ||
      DAY_ONLY_SCHEMAS.has(field.schemaName))
  );
}

/** Whether such a field is stored without any time of day (issue 184). */
export function isDayOnlyField(field: {
  fieldname: string;
  fieldtype: string;
  schemaName?: string;
}): boolean {
  return (
    isCalendarDateField(field) && DAY_ONLY_SCHEMAS.has(field.schemaName ?? '')
  );
}

const STORED_CALENDAR_DATE = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.000)?Z)?$/;

/**
 * A stored calendar-date field value (`YYYY-MM-DD` or
 * `YYYY-MM-DDT00:00:00.000Z`) → `Date` at local midnight of that day.
 * Returns `undefined` for anything else (an instant).
 */
export function storedCalendarDateToDate(raw: string): Date | undefined {
  const match = STORED_CALENDAR_DATE.exec(raw);
  if (!match) {
    return undefined;
  }

  return parseCalendarDate(match[1]);
}

/**
 * Pacioli (lead r11 add-on, agent-dev's find): the calendar day of a date
 * as stored or as held by a document, in any timezone.
 * - The stored form of a calendar date (`YYYY-MM-DD`, or UTC midnight
 *   `YYYY-MM-DDT00:00:00.000Z`, as a string or a `Date` at that instant)
 *   names its day: read with UTC getters, as the trial balance does.
 *   `toCalendarDate` on it reads local time, a day early west of UTC.
 * - A `Date` at local midnight (fyo's in-memory form) gives its local day.
 * - Any other value is an instant, read in local time.
 */
export function storedCalendarDate(
  value: Date | DateTime | string | null | undefined
): string | null {
  if (typeof value === 'string') {
    const match = STORED_CALENDAR_DATE.exec(value);
    if (match) {
      return match[1];
    }
  }
  if (
    value instanceof Date &&
    !Number.isNaN(+value) &&
    value.getUTCHours() === 0 &&
    value.getUTCMinutes() === 0 &&
    value.getUTCSeconds() === 0 &&
    value.getUTCMilliseconds() === 0 &&
    !isLocalMidnight(value)
  ) {
    return value.toISOString().slice(0, 10);
  }
  return toCalendarDate(value);
}
