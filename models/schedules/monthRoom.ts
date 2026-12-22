/**
 * What a month still needs when a schedule has entries dated later: one rule
 * for depreciation (task fa5, #250) and for prepaid expenses and deferred
 * income (task al1, #251), so the two can't drift apart.
 *
 * `due` counts only what is dated up to the month's end. Entries dated later
 * may hold their own months (then the month still needs `due`) or a catch-up
 * that includes this one (then booking `due` would book it twice). The
 * schedule tells them apart: at the end of each later month holding an
 * entry, the schedule less everything booked by then is the room left.
 * Between those months the room only grows, so the least of them and `due`
 * is what the month can still take: `missing`.
 *
 * A month's end, not the entry's own date, as a month is charged whole (an
 * April entry dated the 15th is April's).
 *
 * This relies on a schedule that never goes down as the date moves on; one
 * that could would break the rule.
 */
import type { Money } from 'pesa';

/** The last day of a month given as YYYY-MM. */
export function monthEndOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** What one entry books for the asset or schedule. */
export interface ScheduleEntry {
  entry: string;
  date: string;
  /** The entry's net for it; never 0 in `later`. */
  amount: Money;
  submitted: boolean;
  /** Depreciation only: a person's valid match of an entry naming no asset. */
  match: boolean;
}

export interface MonthRoom {
  /** The schedule to the month's end. */
  schedule: Money;
  /** Booked or drafted for it, dated on or before the month's end. */
  booked: Money;
  /** schedule − booked: what is due by the month's own date. */
  due: Money;
  /**
   * What can still be booked in the month without passing the schedule at
   * the end of any later month that holds an entry: `due`, or less when a
   * later entry caught up some of it (≤ 0: the month needs nothing).
   */
  missing: Money;
}

/** The entries dated after `date`: by date, then entry, the match last. */
export function entriesAfter(
  entries: ScheduleEntry[],
  date: string
): ScheduleEntry[] {
  return entries
    .filter((e) => e.date > date)
    .sort(
      (x, y) =>
        x.date.localeCompare(y.date) ||
        x.entry.localeCompare(y.entry) ||
        Number(x.match) - Number(y.match)
    );
}

export function monthRoom(input: {
  /** The month's last day. */
  date: string;
  entries: ScheduleEntry[];
  /** Booked before the entries (an asset brought in part-way); 0 if none. */
  opening: Money;
  /** The schedule to a month's end. */
  scheduledTo: (end: string) => Money;
}): MonthRoom {
  const { date, entries, opening, scheduledTo } = input;
  const bookedTo = (end: string) =>
    entries.reduce(
      (sum, e) => (e.date <= end ? sum.add(e.amount) : sum),
      opening
    );
  const schedule = scheduledTo(date);
  const booked = bookedTo(date);
  const due = schedule.sub(booked);
  let missing = due;
  for (const end of new Set(
    entriesAfter(entries, date).map((e) => monthEndOf(e.date.slice(0, 7)))
  )) {
    const room = scheduledTo(end).sub(bookedTo(end));
    if (room.lt(missing)) missing = room;
  }
  return { schedule, booked, due, missing };
}
