/**
 * #41: a recurring template's scheduled dates, as calendar dates
 * (YYYY-MM-DD, no time zone, as document dates are).
 *
 * - weekly: every `interval` weeks from `startDate`.
 * - monthly / quarterly / yearly: every 1, 3 or 12 × `interval` months on
 *   `dayOfMonth` (empty: the start date's day), stepped from the start month
 *   (31 Jan → 28 Feb → 31 Mar, not 28 Mar), clamped to the month's last day;
 *   -1 is the last day of every month. A first date before `startDate` (a
 *   day of month earlier than the start's) is not a period.
 * - Periods stop after `endDate` (inclusive) or after `count` periods.
 */
import { storedCalendarDate } from 'utils/dates';

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Schedule {
  frequency: Frequency;
  interval: number;
  dayOfMonth: number | null;
  startDate: string;
  endDate: string | null;
  count: number | null;
}

const MONTHS: Record<Exclude<Frequency, 'weekly'>, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

/** A step beyond any sane template; ends a loop on a bad schedule. */
const MAX_STEPS = 100_000;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const iso = (y: number, m: number, d: number) =>
  `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const parts = (date: string) =>
  date.split('-').map(Number) as [number, number, number];
const lastDay = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();

function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** The k-th candidate date (k from 0), before the start/end/count rules. */
function candidate(s: Schedule, k: number): string {
  const n = Math.max(1, Math.floor(s.interval || 1));
  if (s.frequency === 'weekly') return addDays(s.startDate, 7 * n * k);
  const [y0, m0, d0] = parts(s.startDate);
  const months = m0 - 1 + MONTHS[s.frequency] * n * k;
  const y = y0 + Math.floor(months / 12);
  const m = (months % 12) + 1;
  const last = lastDay(y, m);
  const want = s.dayOfMonth === -1 ? last : s.dayOfMonth ?? d0;
  return iso(y, m, Math.min(want, last));
}

/**
 * The scheduled dates from the start, in order, within endDate and count.
 */
function* dates(s: Schedule): Generator<string> {
  let i = 0;
  for (let k = 0; k < MAX_STEPS; k++) {
    const date = candidate(s, k);
    if (date < s.startDate) continue;
    if (s.endDate && date > s.endDate) return;
    if (s.count != null && i >= s.count) return;
    i++;
    yield date;
  }
}

/** A stored template's schedule. An empty Int is stored as 0: "not set". */
export function storedSchedule(row: Record<string, unknown>): Schedule {
  const dateOf = (v: unknown) => storedCalendarDate(v as Date | string | null);
  const num = (v: unknown) => (v ? Number(v) || null : null);
  return {
    frequency: row.frequency as Frequency,
    interval: num(row.interval) ?? 1,
    dayOfMonth: num(row.dayOfMonth),
    startDate: dateOf(row.startDate) ?? '',
    endDate: dateOf(row.endDate),
    count: num(row.count),
  };
}

/** Every scheduled date on or before `through`. */
export function periodsThrough(s: Schedule, through: string): string[] {
  const out: string[] = [];
  for (const d of dates(s)) {
    if (d > through) break;
    out.push(d);
  }
  return out;
}

/** The first scheduled date after `after` (null: none, the template ended). */
export function nextAfter(s: Schedule, after: string | null): string | null {
  for (const d of dates(s)) if (after === null || d > after) return d;
  return null;
}

/**
 * The last date of a schedule that ends; null for one that doesn't. Reckoned,
 * not walked to: Home asks for each change of each template, and an end may be
 * in 2099.
 */
export function lastDateOf(s: Schedule): string | null {
  if (!s.endDate && s.count == null) return null;
  // Only the first candidate can lie before the start (its day of month).
  const first = candidate(s, 0) < s.startDate ? 1 : 0;
  const most = Math.min(first + (s.count ?? Infinity), MAX_STEPS) - 1;
  let k = most;
  if (s.endDate) {
    const n = Math.max(1, Math.floor(s.interval || 1));
    const [y0, m0, d0] = parts(s.startDate);
    const [y, m, d] = parts(s.endDate);
    const steps =
      s.frequency === 'weekly'
        ? (Date.UTC(y, m - 1, d) - Date.UTC(y0, m0 - 1, d0)) / (7 * 86_400_000)
        : ((y - y0) * 12 + m - m0) / MONTHS[s.frequency];
    k = Math.min(most, Math.floor(steps / n));
    // Its day in the end's own month may lie after the end.
    if (k >= first && candidate(s, k) > s.endDate) k--;
  }
  return k < first ? s.startDate : candidate(s, k);
}

/** Whether `date` is one of the template's scheduled dates. */
export function isScheduled(s: Schedule, date: string): boolean {
  for (const d of dates(s)) {
    if (d === date) return true;
    if (d > date) return false;
  }
  return false;
}

/** The schedule in words, e.g. "monthly on day 31 (the month's last day when shorter)". */
export function describeSchedule(s: Schedule): string {
  const n = Math.max(1, Math.floor(s.interval || 1));
  const every =
    s.frequency === 'weekly'
      ? n === 1
        ? 'weekly'
        : `every ${n} weeks`
      : n === 1
      ? s.frequency
      : `every ${n * MONTHS[s.frequency]} months`;
  const day = s.dayOfMonth ?? parts(s.startDate)[2];
  const on =
    s.frequency === 'weekly'
      ? ''
      : s.dayOfMonth === -1
      ? " on the month's last day"
      : ` on day ${day}${
          day > 28 ? " (the month's last day when shorter)" : ''
        }`;
  const ends = s.endDate
    ? `, until ${s.endDate}`
    : s.count != null
    ? `, ${s.count} times`
    : '';
  return `${every}${on}, from ${s.startDate}${ends}`;
}
