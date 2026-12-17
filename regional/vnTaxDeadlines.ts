/**
 * Pacioli (issue 109 F, task vn11): by when a Vietnamese tax return is filed
 * and its tax paid, as a dated table with the article of each rule. Read in
 * the signed texts:
 * - Decree 252/2026/NĐ-CP (Official Gazette No. 401, 16 July 2026): Art.
 *   10(2), (3) and (5)(a), pp. 22–23; Art. 24(2), p. 49; Art. 3(7), pp. 8–9;
 *   in force from 1 July 2026 (Art. 74(1)), with no carry-over for earlier
 *   periods (Art. 75), so a period that ended before it has no date here;
 * - Law 108/2025/QH15 (Official Gazette No. 38, 22 January 2026), Art.
 *   14(1)(a), p. 92: the tax is due on the return's last day.
 *
 * A last day that is a day off moves to the next working day (Art. 3(7)).
 * Saturdays and Sundays are moved here. Public holidays are not: Tết and the
 * compensated days are set each year and Pacioli doesn't hold them, so every
 * answer says a holiday moves the day later. The date given is then never
 * too late. 30 April and 1 May are holidays every year, and the first
 * quarter's last day is always 30 April: `onHoliday` says the last day is
 * the first working day after them, which Pacioli doesn't date.
 *
 * A household business isn't covered (Art. 10(9): Decree 68/2026).
 */

/** What is due: a return by month, by quarter or for the year, or CIT paid by quarter. */
export type TaxDeadlineKind =
  | 'month'
  | 'quarter'
  | 'finalisation'
  | 'citProvisional';

interface TaxDeadlineRule {
  /** Periods that end on or after this day. */
  from: string;
  source: string;
  /** The law's own day, from the period's last day (YYYY-MM-DD). */
  lawDay: (periodEnd: string) => string;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** The last day of the month `months` after the one `date` is in. */
const monthEndAfter = (date: string, months: number) =>
  new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) + months, 0))
    .toISOString()
    .slice(0, 10);

const DECREE = 'Decree 252/2026/NĐ-CP';
export const VN_TAX_DEADLINES: Record<TaxDeadlineKind, TaxDeadlineRule[]> = {
  month: [
    {
      from: '2026-07-01',
      source: `${DECREE} Art. 10(2)`,
      lawDay: (end) => `${monthEndAfter(end, 1).slice(0, 8)}${pad(20)}`,
    },
  ],
  quarter: [
    {
      from: '2026-07-01',
      source: `${DECREE} Art. 10(3)`,
      lawDay: (end) => monthEndAfter(end, 1),
    },
  ],
  finalisation: [
    {
      from: '2026-07-01',
      source: `${DECREE} Art. 10(5)(a)`,
      lawDay: (end) => monthEndAfter(end, 3),
    },
  ],
  citProvisional: [
    {
      from: '2026-07-01',
      source: `${DECREE} Art. 24(2)`,
      lawDay: (end) => monthEndAfter(end, 1),
    },
  ],
};

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** A Saturday or Sunday moves to Monday (Decree 252/2026 Art. 3(7)). */
export function afterWeekend(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 6 ? addDays(date, 2) : day === 0 ? addDays(date, 1) : date;
}

export interface TaxDeadline {
  /** The last day, a weekend already moved to Monday. */
  dueOn: string;
  /** The day the law names, before a weekend moves it. */
  lawDay: string;
  /**
   * The law's day is 30 April: due the first working day after it and 1 May.
   * By the law's day, not dueOn: in 2033 both are on a weekend, dueOn is
   * Monday 2 May, and that may be a compensated day off.
   */
  onHoliday: boolean;
  source: string;
  note: string;
}

export const TAX_DEADLINE_NOTE =
  'A Saturday or Sunday is already moved to Monday here. Public holidays are not (Tết, 30 April and 1 May, compensated days): one moves the last day to the next working day (Decree 252/2026/NĐ-CP Art. 3(7)).';

/** When it is due; null for a period before the rule was read for. */
export function taxDeadline(
  kind: TaxDeadlineKind,
  periodEnd: string
): TaxDeadline | null {
  const rule = [...VN_TAX_DEADLINES[kind]]
    .sort((a, b) => b.from.localeCompare(a.from))
    .find((r) => r.from <= periodEnd);
  if (!rule) return null;
  const lawDay = rule.lawDay(periodEnd);
  const dueOn = afterWeekend(lawDay);
  return {
    dueOn,
    lawDay,
    onHoliday: lawDay.endsWith('-04-30'),
    source: rule.source,
    note: TAX_DEADLINE_NOTE,
  };
}
