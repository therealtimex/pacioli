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
 * The zones a zone field suggests: `own` (a country's, when given), else
 * every zone this browser knows, with UTC. The server checks what is sent.
 */
export function zoneChoices(own?: readonly string[] | null): string[] {
  if (own?.length) return [...own];
  let all: string[] = [];
  try {
    const intl = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    };
    all = intl.supportedValuesOf?.('timeZone') ?? [];
  } catch {
    all = [];
  }
  return all.includes('UTC') ? all : [...all, 'UTC'];
}
