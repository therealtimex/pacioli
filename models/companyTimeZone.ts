/**
 * #84 (lead r89/r90): the company's time zone, for the times the owner's
 * pages and the agent show (an alert at 14:05, an approval decided at 09:30).
 * Posting, due and other calendar dates have none and are untouched.
 *
 * - Stored in `SystemSettings.timeZone` as the IANA name given, in IANA's
 *   spelling (`asia/bangkok` → `Asia/Bangkok`): never resolved to the name
 *   ICU resolves it to (Node 24 resolves `Asia/Ho_Chi_Minh` to
 *   `Asia/Saigon`; `Asia/Ho_Chi_Minh` stays). A place name only: never an
 *   offset, `Etc/GMT+7` included (IANA's sign is inverted: it is UTC−7).
 * - Unset (a file made before #84, or a country with several zones), it is
 *   read from the country on every read and never written: not on open, not
 *   into the cached settings doc, so no later sync of SystemSettings stores
 *   it by accident.
 * - The country's zone: Pacioli's table for the countries it supports, then
 *   countryInfo's zone when it lists exactly one, else UTC, said so
 *   (`fallback`). The United States, Canada and the like have several and
 *   get no guess (lead r90 answer 1): the owner picks.
 */
import { parseCalendarDate } from 'utils/dates';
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

/**
 * IANA's current names that neither list has: countryInfo predates them and
 * ICU (Node 24.22.2) still spells them the old way (`Europe/Kyiv` resolves
 * to `Europe/Kiev`). Without them the alias rule would refuse a country's
 * own name and send the owner to the old one.
 */
const CURRENT_IANA_NAMES = [
  'Europe/Kyiv',
  'Asia/Yangon',
  'America/Nuuk',
  'Pacific/Kanton',
  'Pacific/Pohnpei',
  'Pacific/Chuuk',
];

/**
 * The old US rule names: tzdata 2024b made them links to a place, but
 * Node 24's ICU keeps them as names of their own (`EST5EDT` resolves to
 * itself), so without this list they would be taken. They are refused,
 * naming the place.
 */
const RULE_NAMES: Readonly<Record<string, string>> = {
  est5edt: 'America/New_York',
  cst6cdt: 'America/Chicago',
  mst7mdt: 'America/Denver',
  pst8pdt: 'America/Los_Angeles',
};

/**
 * Lead core2-task r103 (verifier-2 r102 note 2): the US abbreviations IANA
 * links to a place without daylight saving (tzdata 2024b). They stay refused
 * as aliases of that place, IANA's own link, but say which place an owner
 * typing them most likely means, as the rule names do: `EST` is Panama's
 * time all year, not New York's. Fixed here, not read from the runtime, so
 * the words are the same on every Node.
 */
const US_ABBREVIATIONS: Readonly<Record<string, [string, string]>> = {
  est: ['America/Panama', 'for US Eastern time use America/New_York'],
  mst: ['America/Phoenix', 'for US Mountain time use America/Denver'],
  hst: [
    'Pacific/Honolulu',
    'for Hawaii use Pacific/Honolulu, for the Aleutian Islands America/Adak',
  ],
};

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
    // Lead r102: `Etc/UTC` stays accepted, as `Etc/UTC` (Intl resolves it
    // to `UTC`, so the alias rule below would refuse it).
    add('Etc/UTC');
    for (const z of CURRENT_IANA_NAMES) add(z);
    const intl = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    };
    for (const z of intl.supportedValuesOf?.('timeZone') ?? []) add(z);
    spellings = map;
  }
  return spellings.get(name.toLowerCase());
}

/**
 * #84, core-verify r51 note 2 (lead's call): `Etc/GMT+7`, `etc/gmt-7` and
 * the like. IANA's sign is inverted (`Etc/GMT+7` is UTC−7), so an owner in
 * Vietnam typing it would get the wrong side of UTC; they are offsets, which
 * Pacioli never keeps. `Etc/GMT0` and its kin resolve to `UTC` and fall to
 * the alias rule.
 */
const ETC_OFFSET = /^etc\/gmt[+-]\d+$/i;
/** Lead r103 (verifier-2 r102 note 1): `Etc/GMT+0`, `Etc/GMT-0`: UTC. */
const ETC_ZERO = /^etc\/gmt[+-]0+$/i;

/** What the runtime resolves a name to, or null when it doesn't know it. */
function resolvedZone(name: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: name,
    }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

type Checked = { timeZone: string } | { refused: string };

function check(value: unknown): Checked {
  const example = 'e.g. Asia/Ho_Chi_Minh, America/New_York';
  const notIana: Checked = { refused: `is not an IANA time zone (${example})` };
  if (typeof value !== 'string') return notIana;
  const v = value.trim();
  if (!v || v.length > 64 || !IANA_SHAPE.test(v)) return notIana;
  if (ETC_ZERO.test(v))
    return { refused: 'is an offset of zero, not a place: use UTC' };
  if (ETC_OFFSET.test(v))
    return {
      refused:
        "is an offset, not a place (IANA's Etc/GMT signs are inverted: Etc/GMT+7 is UTC−7): use a place name (Asia/Ho_Chi_Minh)",
    };
  const place = RULE_NAMES[v.toLowerCase()];
  if (place)
    return {
      refused: `is a rule name, not a place: use a place name (${place})`,
    };
  const abbreviation = US_ABBREVIATIONS[v.toLowerCase()];
  if (abbreviation)
    return {
      refused: `is an alias of ${abbreviation[0]}; ${abbreviation[1]}`,
    };
  const resolved = resolvedZone(v);
  if (!resolved) return notIana;
  const spelled = spellingOf(v);
  if (spelled) return { timeZone: spelled };
  // core-verify r51 note 1 (lead r102): a name in neither list (a link
  // such as `us/pacific`, which Intl takes in any case) takes IANA's case
  // from the runtime when that is the same name; else it is refused, naming
  // the zone it stands for. On Node 24.22 no name reaches the
  // first branch (checked over /usr/share/zoneinfo: one the runtime
  // resolves to itself is in supportedValuesOf, but Etc/GMT±n and the rule
  // names, refused above); it stays so a later runtime never answers "use
  // X" for X itself.
  if (resolved.toLowerCase() === v.toLowerCase()) return { timeZone: resolved };
  return { refused: `is an alias: use the name it stands for (${resolved})` };
}

/**
 * A time zone name as Pacioli keeps it, or null when it isn't one: an IANA
 * place name the runtime knows, in IANA's spelling (`asia/ho_chi_minh` →
 * `Asia/Ho_Chi_Minh`), never resolved to ICU's alias; never an offset
 * (`+07:00`, `Etc/GMT+7`) or an alias outside the lists that names another
 * place (`US/Pacific`). `timeZoneRefusal` says why not.
 */
export function timeZoneName(value: unknown): string | null {
  const c = check(value);
  return 'timeZone' in c ? c.timeZone : null;
}

/**
 * Why `timeZoneName` refused a value, as the end of a sentence that starts
 * with the value (`"Etc/GMT+7" is an offset, …`); null when it didn't.
 */
export function timeZoneRefusal(value: unknown): string | null {
  const c = check(value);
  return 'refused' in c ? c.refused : null;
}

/**
 * A stored name as P1 read it (the runtime knows it; IANA's spelling when
 * the lists have it), so a zone an owner stored before these checks reads
 * as stored, not silently as the country's.
 */
function storedZoneName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v || v.length > 64 || !IANA_SHAPE.test(v) || !resolvedZone(v))
    return null;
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
 * The zone to store when a company is set up: only the one given (checked
 * by the caller); null otherwise, nothing stored. #84 (lead core2 r106,
 * verifier ui-verify r26 note 2): a zone from the country isn't stored, so
 * it reads `country`, as a file made before #84 does, and "Use the
 * country's" means something. Companies set up between P1 and r106 keep
 * their stored row (no migration).
 */
export function setupTimeZone(given?: string | null): string | null {
  return given ? given : null;
}

/**
 * The zone a new company of this country (its name, e.g. `Vietnam`) reads
 * from its country, or null when it has several or none (the owner picks).
 * Shown at setup; never stored by setup.
 */
export function countryZoneFor(country: string): string | null {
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
  return storedZoneName(
    await storedSingle(fyo, ModelNameEnum.SystemSettings, TIME_ZONE_FIELD)
  );
}

/** The company's country code, from the file (`vn`), or '' when unknown. */
async function companyCountryCode(fyo: Fyo): Promise<string> {
  return (
    (await storedSingle(fyo, ModelNameEnum.SystemSettings, 'countryCode')) ??
    getCountryCodeFromCountry(
      (await storedSingle(fyo, ModelNameEnum.AccountingSettings, 'country')) ??
        ''
    )
  );
}

/** The company's zone: the stored one, else its country's (nothing written). */
export async function companyTimeZone(fyo: Fyo): Promise<CompanyTimeZone> {
  const stored = await storedTimeZone(fyo);
  if (stored) return { timeZone: stored, timeZoneSource: 'set' };
  return countryTimeZone(await companyCountryCode(fyo));
}

/** #84 (lead core2 r105 item 2): the company's country's own zones. */
export async function companyCountryTimeZones(fyo: Fyo): Promise<string[]> {
  return countryTimeZones(await companyCountryCode(fyo));
}

/**
 * #84 (lead core2 r105 item 2): a country's own zones, so a page can list
 * them first: Pacioli's zone for the country first (when it has one), then
 * countryInfo's, each as `timeZoneName` keeps it (IANA's spelling), once.
 * Empty for a country countryInfo lists no zone for.
 */
export function countryTimeZones(
  countryCode: string | null | undefined
): string[] {
  const code = (countryCode ?? '').trim().toLowerCase();
  if (!code) return [];
  const out: string[] = [];
  const add = (z: unknown) => {
    const name = timeZoneName(z);
    if (name && !out.includes(name)) out.push(name);
  };
  add(COUNTRY_TIME_ZONES[code]);
  for (const info of Object.values(getCountryInfo()))
    if (info?.code === code) for (const z of info.timezones ?? []) add(z);
  return out;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * The wall clock an instant shows in a zone, `YYYY-MM-DDTHH:mm:ss` (no
 * zone: say which beside it). Seconds are kept; `hourCycle: 'h23'`, so
 * midnight is 00, never 24.
 */
export function wallClockIn(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return `${String(get('year')).padStart(4, '0')}-${pad2(get('month'))}-${pad2(
    get('day')
  )}T${pad2(get('hour'))}:${pad2(get('minute'))}:${pad2(get('second'))}`;
}

/** The calendar date an instant falls on in a zone, `YYYY-MM-DD`. */
export function dateIn(at: Date, timeZone: string): string {
  return wallClockIn(at, timeZone).slice(0, 10);
}

/**
 * Issue 224: the company's zone without a read of the file, for code that
 * can't wait (a model's default date). Same rule as `companyTimeZone`, read
 * from the settings the company keeps open (loaded when it opens, reloaded
 * when the zone is set or cleared): the stored zone, else the country's,
 * else UTC. Never the machine's zone, which is not the company's when the
 * server runs elsewhere (a UTC host, an owner travelling).
 */
export function companyTimeZoneSync(fyo: Fyo): CompanyTimeZone {
  const system = fyo.singles.SystemSettings;
  const stored = storedZoneName(system?.timeZone);
  if (stored) return { timeZone: stored, timeZoneSource: 'set' };
  const code =
    (typeof system?.countryCode === 'string' && system.countryCode) ||
    getCountryCodeFromCountry(
      String(fyo.singles.AccountingSettings?.country ?? '')
    );
  return countryTimeZone(code);
}

/**
 * Issue 224: the company's today, `YYYY-MM-DD`, as `companyToday` gives it,
 * without waiting. For a date the server sets itself (a new document's, one
 * made from another, a read's default).
 */
export function companyTodaySync(fyo: Fyo, now: Date = new Date()): string {
  return dateIn(now, companyTimeZoneSync(fyo).timeZone);
}

/**
 * Issue 224 (lead, item b): today for a company being set up, before it has
 * a zone stored: the zone given at setup, else the country's (`Vietnam`),
 * else UTC; the same rule as `companyTimeZone`. Never the machine's: the
 * year a new company's books start in must not depend on where the server
 * runs on 31 December.
 */
export function setupToday(
  country: string | null | undefined,
  timeZone?: string | null,
  now: Date = new Date()
): string {
  const zone =
    storedZoneName(timeZone) ??
    countryTimeZone(getCountryCodeFromCountry(country ?? '')).timeZone;
  return dateIn(now, zone);
}

/** Issue 224: the company's today as a document's date field holds it. */
export function companyTodayDate(fyo: Fyo, now: Date = new Date()): Date {
  return parseCalendarDate(companyTodaySync(fyo, now));
}

/**
 * #84 (lead core2 r105 item 4): the company's today, in its zone, not the
 * machine's: a till sale at 23:30 in Ho Chi Minh is dated that day though
 * the machine's clock is in Los Angeles (or UTC) and already says another.
 */
export async function companyToday(
  fyo: Fyo,
  now: Date = new Date()
): Promise<string> {
  return dateIn(now, (await companyTimeZone(fyo)).timeZone);
}
