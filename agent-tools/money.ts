/**
 * Money and date conversions between the agent JSON contract and fyo.
 *
 * Money: agents send decimal strings; tools hand `fyo.pesa(<string>)` to the
 * models and serialise `Money` back as a decimal string at the core's full
 * internal precision with trailing zeros trimmed (minimum two decimals). No
 * value ever passes through a JS float on its way in or out.
 *
 * Dates: the ledger (models/Transactional/LedgerPosting) stamps entries with
 * the *server-local* calendar date of the document's datetime. Tools therefore
 * store an agent's `YYYY-MM-DD` as local noon of that day, so the document,
 * its ledger entries and the reports all agree on the calendar date.
 */
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import { isPesa } from 'fyo/utils';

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

/** `YYYY-MM-DD` → local noon on that calendar day. */
export function dateFromISO(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/** Document datetime → its local calendar date `YYYY-MM-DD`. */
export function dateToISO(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(+date)) {
    return null;
  }

  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
