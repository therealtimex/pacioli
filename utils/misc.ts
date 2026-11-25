import { DateTime } from 'luxon';
import countryInfo from '../fixtures/countryInfo.json';
import { CUSTOM_EVENTS } from './messages';
import { CountryInfoMap, UnexpectedLogObject } from './types';

export function getCountryInfo(): CountryInfoMap {
  // @ts-ignore
  return countryInfo as CountryInfoMap;
}

export function getCountryCodeFromCountry(countryName: string): string {
  const countryInfoMap = getCountryInfo();
  const countryInfo = countryInfoMap[countryName];
  if (countryInfo === undefined) {
    return '';
  }

  return countryInfo.code;
}

/**
 * The start (or end) of the fiscal year that contains `today`, from a
 * country's `MM-dd` start (or end).
 *
 * Pacioli (Spike 04 / WP1.1, core-verify r1 R1): upstream assumed every
 * fiscal year ends in January–March, so a January–December year (Vietnam)
 * came out as two years, and a July–June year started in the future from
 * April to June. Now: the start is the latest `MM-dd` on or before today, the
 * end the earliest `MM-dd` on or after today. April–March years are as before.
 */
export function getFiscalYear(
  date: string,
  isStart: boolean,
  today: DateTime = DateTime.local()
): undefined | Date {
  if (!date) {
    return undefined;
  }

  const day = today.startOf('day');
  const parsed = DateTime.fromFormat(date, 'MM-dd');
  if (!parsed.isValid) {
    return undefined;
  }

  const thisYear = day.set({ month: parsed.month, day: parsed.day });
  if (isStart) {
    return (
      thisYear > day ? thisYear.minus({ years: 1 }) : thisYear
    ).toJSDate();
  }

  return (thisYear < day ? thisYear.plus({ years: 1 }) : thisYear).toJSDate();
}

export function logUnexpected(detail: Partial<UnexpectedLogObject>) {
  /**
   * Raises a custom event, it's lsitener is in renderer.ts
   * used to log unexpected occurances as errors.
   */
  if (!window?.CustomEvent) {
    return;
  }

  detail.name ??= 'LogUnexpected';
  detail.message ??= 'Logging an unexpected occurance';
  detail.stack ??= new Error().stack;
  detail.more ??= {};

  const event = new window.CustomEvent(CUSTOM_EVENTS.LOG_UNEXPECTED, {
    detail,
  });
  window.dispatchEvent(event);
}
