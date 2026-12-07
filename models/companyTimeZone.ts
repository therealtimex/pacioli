/**
 * #84 (lead r89/r90): the company's time zone, for the times the owner's
 * pages and the agent show (an alert at 14:05, an approval decided at 09:30).
 * Posting, due and other calendar dates have none and are untouched.
 *
 * - Stored in `SystemSettings.timeZone` as an IANA name, as given (with the
 *   IANA case): never the name ICU resolves it to (Node 24 resolves
 *   `Asia/Ho_Chi_Minh` to `Asia/Saigon`).
 * - Unset (a file made before #84, or a country with several zones), it is
 *   read from the country on every read and never written: not on open, not
 *   into the cached settings doc, so no later sync of SystemSettings stores
 *   it by accident.
 * - The country's zone: Pacioli's table for the countries it supports, then
 *   countryInfo's zone when it lists exactly one, else UTC, said so
 *   (`fallback`). The United States, Canada and the like have several and
 *   get no guess (lead r90 answer 1): the owner picks.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { getCountryCodeFromCountry, getCountryInfo } from 'utils/misc';

export const TIME_ZONE_FIELD = 'timeZone';
/** Where the zone came from: stored, the country's, or UTC for want of one. */
export type TimeZoneSource = 'set' | 'country' | 'fallback';
export interface CompanyTimeZone {
  timeZone: string;
  timeZoneSource: TimeZoneSource;
}

/** The countries Pacioli supports and their zone (lead r90: no US entry). */
export const COUNTRY_TIME_ZONES: Readonly<Record<string, string>> = {
  vn: 'Asia/Ho_Chi_Minh',
  in: 'Asia/Kolkata',
  ch: 'Europe/Zurich',
  pl: 'Europe/Warsaw',
  jp: 'Asia/Tokyo',
};

export const FALLBACK_TIME_ZONE = 'UTC';

/** An IANA name: `Area/Location` (or `UTC`); never an offset like +07:00. */
const IANA_SHAPE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/;

let spellings: Map<string, string> | null = null;
/** Lowercased name → its IANA spelling, from countryInfo and the runtime. */
function spellingOf(name: string): string | undefined {
  if (!spellings) {
    const map = new Map<string, string>();
    const add = (z: string) => {
      if (!map.has(z.toLowerCase())) map.set(z.toLowerCase(), z);
    };
    // countryInfo first: its names are IANA's own (Asia/Ho_Chi_Minh).
    for (const info of Object.values(getCountryInfo()))
      for (const z of info?.timezones ?? []) add(z);
    add(FALLBACK_TIME_ZONE);
    const intl = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    };
    for (const z of intl.supportedValuesOf?.('timeZone') ?? []) add(z);
    spellings = map;
  }
  return spellings.get(name.toLowerCase());
}

/**
 * A time zone name as Pacioli keeps it, or null when it isn't one: an IANA
 * name the runtime knows, in IANA's case (`asia/ho_chi_minh` →
 * `Asia/Ho_Chi_Minh`), never ICU's resolved alias.
 */
export function timeZoneName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v || v.length > 64 || !IANA_SHAPE.test(v)) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v });
  } catch {
    return null;
  }
  return spellingOf(v) ?? v;
}

/** countryInfo's single zone per code, worked out once (the owner's list of
 * countries asks for all of them on every load). */
let singleZones: Map<string, string | null> | null = null;
function countryInfoZone(code: string): string | null {
  if (!singleZones) {
    singleZones = new Map();
    for (const info of Object.values(getCountryInfo())) {
      if (!info?.code || singleZones.has(info.code)) continue;
      const zones = [...new Set(info.timezones ?? [])]
        .map(timeZoneName)
        .filter((z): z is string => z !== null);
      singleZones.set(info.code, zones.length === 1 ? zones[0] : null);
    }
  }
  return singleZones.get(code) ?? null;
}

/** The country's zone (a countryInfo code, e.g. `vn`), or UTC said so. */
export function countryTimeZone(
  countryCode: string | null | undefined
): CompanyTimeZone {
  const code = (countryCode ?? '').trim().toLowerCase();
  const zone =
    COUNTRY_TIME_ZONES[code] ?? (code ? countryInfoZone(code) : null);
  if (zone) return { timeZone: zone, timeZoneSource: 'country' };
  return { timeZone: FALLBACK_TIME_ZONE, timeZoneSource: 'fallback' };
}

/**
 * The zone to store when a company is set up: the one given (checked by
 * the caller), else the country's when it has one; null (nothing stored)
 * when the country has none, so the owner is asked rather than told UTC.
 */
export function setupTimeZone(
  country: string,
  given?: string | null
): string | null {
  if (given) return given;
  const derived = countryTimeZone(getCountryCodeFromCountry(country));
  return derived.timeZoneSource === 'country' ? derived.timeZone : null;
}

async function storedSingle(
  fyo: Fyo,
  parent: string,
  fieldname: string
): Promise<string | null> {
  // From the file, not the cached doc (a Single keeps no row for an unset
  // field, and the cache could hold a value that was never stored).
  const rows = await fyo.db.getSingleValues({ fieldname, parent });
  const value = rows[0]?.value;
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The zone stored for the company, or null (unset, or not a zone). */
export async function storedTimeZone(fyo: Fyo): Promise<string | null> {
  return timeZoneName(
    await storedSingle(fyo, ModelNameEnum.SystemSettings, TIME_ZONE_FIELD)
  );
}

/** The company's zone: the stored one, else its country's (nothing written). */
export async function companyTimeZone(fyo: Fyo): Promise<CompanyTimeZone> {
  const stored = await storedTimeZone(fyo);
  if (stored) return { timeZone: stored, timeZoneSource: 'set' };
  const code =
    (await storedSingle(fyo, ModelNameEnum.SystemSettings, 'countryCode')) ??
    getCountryCodeFromCountry(
      (await storedSingle(fyo, ModelNameEnum.AccountingSettings, 'country')) ??
        ''
    );
  return countryTimeZone(code);
}
