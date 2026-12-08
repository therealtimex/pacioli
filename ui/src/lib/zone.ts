/**
 * #84 P2: the times an owner's page shows are in the company's time zone
 * (`/api/view/company` → `timeZone`), never the browser's: a company in
 * Vietnam read from a browser in Los Angeles shows 14:05 as 14:05.
 *
 * - Stored `at` times are UTC instants: they are converted here, for
 *   display only. Calendar dates (posting, due) have no zone and are never
 *   passed through this file.
 * - Until the company view answers (or when it gives no zone, an older
 *   server), the browser's zone is used, and named like any other.
 * - The zone's name for people ("Ho Chi Minh") is made here from the IANA
 *   name: a language's own name for the place when its file has one
 *   (`zone.city.<IANA name>`), else the name's last part with spaces
 *   (`America/Port_of_Spain` → "Port of Spain"). The server gives no label.
 * No Vue, no DOM: tested in ui/tests/testApprovalUi.spec.ts.
 */
import { pack } from '../locales';

const formatters = new Map<string, Intl.DateTimeFormat | null>();

/** A formatter for `zone` (date and 24-hour time), or null if not a zone. */
function formatter(zone: string): Intl.DateTimeFormat | null {
  if (!formatters.has(zone)) {
    let f: Intl.DateTimeFormat | null = null;
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      f = null;
    }
    formatters.set(zone, f);
  }
  return formatters.get(zone) ?? null;
}

/** True for a zone this browser can show times in. */
export function isZone(zone: unknown): zone is string {
  return typeof zone === 'string' && zone !== '' && formatter(zone) !== null;
}

/** The browser's own zone (UTC if it has none). */
export function browserZone(): string {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isZone(z)) return z;
  } catch {
    /* no Intl zone */
  }
  return 'UTC';
}

/**
 * The zone times are shown in: the company's when it is a zone, else the
 * browser's.
 */
export function shownZone(companyZone: string | null | undefined): string {
  return isZone(companyZone) ? companyZone : browserZone();
}

/** An instant's wall-clock date (YYYY-MM-DD) and time (HH:mm) in `zone`. */
export function zonedParts(
  at: Date | number | string,
  zone: string
): { date: string; time: string } | null {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  const f = formatter(zone) ?? formatter('UTC')!;
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  // Some engines still write midnight as "24" in a 24-hour clock.
  const hour = p.hour === '24' ? '00' : p.hour;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${hour}:${p.minute}`,
  };
}

/**
 * A zone's name for people in `lang`: the language's own name for it, or
 * the IANA name's last part with spaces ("Ho Chi Minh"). "UTC" for UTC.
 */
export function zoneLabel(zone: string, lang: string): string {
  const key = `zone.city.${zone}`;
  const own = pack(lang).messages[key] ?? pack('en').messages[key];
  if (own) return own;
  if (/^(Etc\/)?(UTC|UCT|Universal|Zulu)$/i.test(zone)) return 'UTC';
  // An Etc/ name isn't a place: its last part ("GMT+7") would read the
  // wrong way round (Etc/GMT+7 is UTC−7), so it is shown as given.
  if (/^Etc\//i.test(zone)) return zone;
  const last = zone.split('/').pop() ?? zone;
  return last.replace(/_/g, ' ');
}

/**
 * A zone in words: its name for people and the IANA name
 * ("Ho Chi Minh (Asia/Ho_Chi_Minh)"); the name alone when they are the
 * same ("UTC").
 */
export function zoneWords(zone: string, lang: string): string {
  const label = zoneLabel(zone, lang);
  return label === zone ? zone : `${label} (${zone})`;
}

/**
 * ui r135 (Product/UX S3 5): ICU's old spellings that this browser's list
 * and its own zone use, and IANA's current name for each (Node 24 lists
 * `Asia/Saigon`, not `Asia/Ho_Chi_Minh`). Only renames of one place: ICU's
 * merges of two places (America/Montreal into America/Toronto) are not
 * here. The page shows and sends IANA's name; the server takes both.
 */
const IANA_NAMES: Readonly<Record<string, string>> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
};

/** IANA's current name for a zone ICU spells the old way, else as given. */
export function ianaName(zone: string): string {
  return IANA_NAMES[zone] ?? zone;
}

/** This computer's zone, in IANA's spelling ("Asia/Ho_Chi_Minh"). */
export function computerZone(): string {
  return ianaName(browserZone());
}

/** What the runtime resolves a zone to, or null when it doesn't know it. */
function resolved(zone: string): string | null {
  return formatter(zone)?.resolvedOptions().timeZone ?? null;
}

/**
 * True when two names are the same zone (`Asia/Saigon` and
 * `Asia/Ho_Chi_Minh`; `utc` and `UTC`), as this runtime reads them.
 */
export function sameZone(
  a: string | null | undefined,
  b: string | null | undefined
) {
  if (!a || !b) return false;
  const ra = resolved(a);
  return ra !== null && ra === resolved(b);
}

/**
 * The zones a zone field suggests, in IANA's spelling: the country's own
 * first (`own`, when the server sends them), then every zone this browser
 * knows, with UTC; each once. The server checks what is sent.
 */
export function zoneChoices(own?: readonly string[] | null): string[] {
  let all: string[] = [];
  try {
    const intl = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    };
    all = intl.supportedValuesOf?.('timeZone') ?? [];
  } catch {
    all = [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const z of [...(own ?? []), ...all, 'UTC']) {
    const name = ianaName(z);
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/**
 * Lowercase, with spaces for IANA's underscores ("los angeles"), and
 * without accents (ui r136: vi "Hồ Chí Minh" reads as "ho chi minh").
 */
function plain(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[_\s]+/g, ' ')
    .toLowerCase();
}

/**
 * ui r136 (Product/UX S3 1): the name this browser reads `typed` as, in
 * IANA's spelling (`US/Pacific` → `America/Los_Angeles`, `GMT` → `UTC`),
 * or null when it doesn't know it. An offset (`+07:00`, `Etc/GMT+7`) is
 * never a place, so it is null too.
 */
function browserReads(typed: string): string | null {
  if (!/^[A-Za-z]/.test(typed)) return null;
  const r = resolved(typed);
  if (!r || !/^[A-Za-z]/.test(r) || OFFSET.test(r)) return null;
  return ianaName(r);
}

/** An offset, not a place: "GMT+7", "UTC-05:00", "+07:00", "Etc/GMT+7". */
const OFFSET =
  /^(?:etc\/)?(?:gmt|utc|ut)?\s*[+\-\u2212]\s*\d{1,2}(?::?\d{2})?$/i;

/** The list's own spelling of `zone`, or null when the list hasn't it. */
function listed(zone: string, choices: readonly string[]): string | null {
  const want = plain(zone);
  return choices.find((z) => plain(z) === want) ?? null;
}

/**
 * ui r135 (S3 5, S4 4), ui r136 (S3 1, S4 5): what was typed, as the
 * list's name for it, or null.
 * - The whole name in any case ("asia/tokyo" → "Asia/Tokyo"), or an ICU
 *   spelling ("Asia/Saigon" → "Asia/Ho_Chi_Minh").
 * - A place alone, as the name's last part or the language's own name for
 *   it ("los angeles" → "America/Los_Angeles"; vi "Việt Nam" →
 *   "Asia/Ho_Chi_Minh"), when one name in the list has it (the first, in
 *   the list's order, the country's own first); or as an older name's
 *   last part ("Saigon", "Calcutta", "Kiev").
 * - Else what this browser reads it as, when the list has that: an alias
 *   ("US/Pacific" → "America/Los_Angeles", "GMT" → "UTC").
 */
export function matchZone(
  typed: string,
  choices: readonly string[],
  lang: string
): string | null {
  const v = typed.trim();
  if (!v) return null;
  const byName = listed(ianaName(v), choices);
  if (byName) return byName;
  if (!v.includes('/')) {
    const place = plain(v);
    const byPlace = choices.find(
      (z) =>
        plain(z.split('/').pop() ?? z) === place ||
        plain(zoneLabel(z, lang)) === place
    );
    if (byPlace) return byPlace;
    for (const [older, current] of Object.entries(IANA_NAMES)) {
      if (plain(older.split('/').pop() ?? older) !== place) continue;
      const now = listed(current, choices);
      if (now) return now;
    }
  }
  const rule = RULE_NAMES[v.toLowerCase()];
  if (rule) return listed(rule, choices);
  const read = browserReads(v);
  return read ? listed(read, choices) : null;
}

/**
 * Verifier r28: the old US rule names read as their place on every
 * runtime (Chromium links them, Node 24's ICU keeps them as names of their
 * own); the server's table (models/companyTimeZone.ts `RULE_NAMES`).
 */
const RULE_NAMES: Readonly<Record<string, string>> = {
  est5edt: 'America/New_York',
  cst6cdt: 'America/Chicago',
  mst7mdt: 'America/Denver',
  pst8pdt: 'America/Los_Angeles',
};

/**
 * ui r136 (Product/UX S3 1): a zone field's value checked before any
 * confirmation: the list's name for it, or why the page can't take it
 * (`unknown`: nothing matches; `offset`: "GMT+7" names no place; `est`,
 * `mst`: verifier r28 R1, below). Null
 * when the field is empty. The server still checks what is sent.
 */
export type ZoneRefusal = 'unknown' | 'offset' | 'est' | 'mst';
export type ZoneRead =
  | { zone: string }
  | { refused: ZoneRefusal; name: string };

/**
 * Verifier r28 R1: the US abbreviations IANA links to a place without
 * daylight saving (`EST` → Panama, `MST` → Phoenix). An owner typing them
 * means US Eastern or Mountain time, so the page refuses them at the field
 * and names the zone meant, as the server's rule does
 * (models/companyTimeZone.ts), instead of confirming Panama or Phoenix.
 * `HST` is Hawaii's own time all year, so it reads as Honolulu.
 */
const US_ABBREVIATIONS: Readonly<Record<string, ZoneRefusal>> = {
  est: 'est',
  mst: 'mst',
};
export function readZone(
  typed: string,
  choices: readonly string[],
  lang: string
): ZoneRead | null {
  const v = typed.trim();
  if (!v) return null;
  const abbreviation = US_ABBREVIATIONS[v.toLowerCase()];
  if (abbreviation) return { refused: abbreviation, name: v };
  const zone = matchZone(v, choices, lang);
  if (zone) return { zone };
  return { refused: OFFSET.test(v) ? 'offset' : 'unknown', name: v };
}

/** The words' key for a refused read (`zone.unknown`, `zone.offset`, `zone.est`, `zone.mst`). */
export function zoneReadKey(r: { refused: ZoneRefusal }): string {
  return `zone.${r.refused}`;
}

/**
 * ui r135 (S3 2, S4 5): what a country's zones (`timeZones`, from the
 * server) say about it: one zone ("one", the country's), several, or none
 * listed; null when the server sent none (an older server). The server's
 * own rule gives a country its zone when it lists exactly one.
 */
export function countryZoneCase(
  zones: readonly string[] | null | undefined
): 'one' | 'several' | 'none' | null {
  if (!Array.isArray(zones)) return null;
  const n = new Set(zones.map(ianaName)).size;
  return n === 1 ? 'one' : n > 1 ? 'several' : 'none';
}

/**
 * ui r135 (S4 1): a server refusal of a zone, from the quoted name on
 * ('"US/Pacific" is an alias: …'), without the field's name the server
 * puts first ("timeZone: …") or the code. Anything else as it is.
 */
export function zoneRefusal(message: string): string {
  const m = /^(?:[A-Z_]+:\s*)?timeZone:\s*(.+)$/s.exec(message.trim());
  return m ? m[1] : message;
}

/**
 * ui r136 (Product/UX S3 1): a zone field on setup or New company, checked
 * before sending: the list's name to send (null: none typed), or the
 * field's words (in `t`'s language) when the page can't take it.
 */
export function checkZoneField(
  typed: string,
  own: readonly string[] | null | undefined,
  lang: string,
  t: (key: string, params?: Record<string, string>) => string
): { zone: string | null } | { issue: string } {
  const r = readZone(typed, zoneChoices(own), lang);
  if (!r) return { zone: null };
  if ('zone' in r) return { zone: r.zone };
  return { issue: t(zoneReadKey(r), { name: r.name }) };
}
