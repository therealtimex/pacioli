/**
 * Money and date conversions between the agent JSON contract and fyo.
 *
 * Money: agents send decimal strings; tools hand `fyo.pesa(<string>)` to the
 * models and serialise `Money` back as a decimal string at the core's full
 * internal precision with trailing zeros trimmed (minimum two decimals). No
 * value ever passes through a JS float on its way in or out.
 *
 * Dates: an agent's `YYYY-MM-DD` is a calendar date. Since WP1.3 the core
 * (utils/dates.ts) stores a document's calendar date as UTC midnight of that
 * day and reads it back as local midnight of the same day, in any timezone,
 * and the ledger posts on that calendar date. Tools use the core helpers; the
 * local-noon workaround of Spike 01 is gone.
 */
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import { isPesa } from 'fyo/utils';
import {
  parseCalendarDate,
  storedCalendarDateToDate,
  toCalendarDate,
} from 'utils/dates';

export function moneyToString(value: unknown): string {
  if (value === null || value === undefined) {
    return '0.00';
  }

  if (!isPesa(value)) {
    throw new Error(`expected Money, got ${typeof value}`);
  }

  const store = (value as Money).store;
  const negative = store.startsWith('-');
  const unsigned = negative ? store.slice(1) : store;
  const [int, frac = ''] = unsigned.split('.');
  let trimmed = frac.replace(/0+$/, '');
  if (trimmed.length < 2) {
    trimmed = trimmed.padEnd(2, '0');
  }

  const out = `${int}.${trimmed}`;
  return negative && !/^0\.0+$/.test(out) ? `-${out}` : out;
}

export function toMoney(fyo: Fyo, value: string | Money | undefined | null): Money {
  if (value === null || value === undefined) {
    return fyo.pesa(0);
  }

  if (isPesa(value)) {
    return value as Money;
  }

  return fyo.pesa(value);
}

export function sumMoney(fyo: Fyo, values: (Money | string | null | undefined)[]) {
  return values.reduce<Money>((acc, v) => acc.add(toMoney(fyo, v)), fyo.pesa(0));
}

/** `YYYY-MM-DD` → the core's in-memory calendar date (local midnight). */
export function dateFromISO(date: string): Date {
  return parseCalendarDate(date);
}

/**
 * Document date → its calendar date `YYYY-MM-DD`. Accepts the in-memory
 * `Date` and the raw stored forms (`YYYY-MM-DD`, `YYYY-MM-DDT00:00:00.000Z`).
 * Any other timestamp (documents written before WP1.3, e.g. local noon) is an
 * instant and gives its local calendar date.
 */
export function dateToISO(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'string') {
    const stored = storedCalendarDateToDate(value);
    if (stored) {
      return toCalendarDate(stored);
    }
  }

  if (!(value instanceof Date) && typeof value !== 'string') {
    return null;
  }

  return toCalendarDate(value);
}

/**
 * Ledger entry dates are UTC midnight of the calendar date (see header);
 * read them back with UTC getters.
 */
export function ledgerDateToISO(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(+date)) {
    return null;
  }

  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
