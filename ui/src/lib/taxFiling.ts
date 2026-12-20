/**
 * issue 235 round 4 (task vn12): how often the company files VAT (Vietnam:
 * monthly or quarterly, the VAT return page) or GST (Singapore: periods of
 * 1, 3 or 6 months, the GST F5 page), as the owner saved it
 * (`GET /api/view/tax-filing`; saved with POST /api/approvals/settings
 * `taxFilingFrequency`, agent-tools/taxFilingFrequency.ts).
 *
 * The whole answer each time: the stretches, each a period length and the
 * month it starts, running until the next starts (Product/UX r4 B, S3-2).
 * The starts offered follow the length chosen, so a start the server would
 * refuse isn't offered (the server checks the same again):
 * - Vietnam's quarters are calendar quarters;
 * - Singapore's periods line up with the financial year end;
 * - a stretch starts where a period of the one before ends, and after it;
 * - from 2020-01 to twelve months after today.
 */

export type FilingChoice = 'vatFrequency' | 'gstPeriod';
export interface FilingStretch {
  from: string;
  months: 1 | 3 | 6;
}
export interface TaxFiling {
  choice: FilingChoice | null;
  stretches: FilingStretch[];
  savedOn: string | null;
  actionId: string | null;
  /** The financial year's last month (1–12), Singapore's; else null. */
  fyEndMonth: number | null;
  /** The company's today, YYYY-MM-DD. */
  today: string;
}

export const TAX_FILING_FIRST = '2020-01';

/** Months from `a` to `b` (YYYY-MM), b − a. */
export const monthsBetween = (a: string, b: string) =>
  (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));

/** `m` (YYYY-MM) plus `n` months. */
export const plusMonths = (m: string, n: number) => {
  const i = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/** The period lengths the country files by. */
export const lengthsOf = (choice: FilingChoice): (1 | 3 | 6)[] =>
  choice === 'vatFrequency' ? [1, 3] : [1, 3, 6];

/** Whether a period of `months` may start in `month`. */
export function aligned(
  choice: FilingChoice,
  months: number,
  fyEndMonth: number | null,
  month: string
): boolean {
  const mm = +month.slice(5, 7);
  if (months === 1) return true;
  if (choice === 'vatFrequency') return (mm - 1) % 3 === 0;
  if (!fyEndMonth) return false;
  return (((mm - 1 - fyEndMonth) % months) + months) % months === 0;
}

/**
 * The months a stretch of `months` may start in, earliest first: lined up,
 * after the stretch before (and where one of its periods ends), from
 * 2020-01 to twelve months after today.
 */
export function startsFor(
  choice: FilingChoice,
  months: number,
  fyEndMonth: number | null,
  today: string,
  before?: FilingStretch | null
): string[] {
  const last = plusMonths(today.slice(0, 7), 12);
  const out: string[] = [];
  const first = before ? plusMonths(before.from, 1) : TAX_FILING_FIRST;
  for (let m = first; m <= last; m = plusMonths(m, 1)) {
    if (!aligned(choice, months, fyEndMonth, m)) continue;
    if (before && monthsBetween(before.from, m) % before.months !== 0) continue;
    out.push(m);
  }
  return out;
}

/** The stretch in force in `month` (its index); −1 before the first. */
export function inForceAt(stretches: FilingStretch[], month: string): number {
  let hit = -1;
  stretches.forEach((s, i) => {
    if (s.from <= month) hit = i;
  });
  return hit;
}

/**
 * The last period that has ended by `today` under the saved stretches
 * (months, YYYY-MM to YYYY-MM): what the page opens on (Product/UX r4
 * S3-1). Null when nothing saved covers it.
 */
export function lastEndedPeriod(
  stretches: FilingStretch[],
  today: string
): { from: string; to: string; months: number } | null {
  const before = plusMonths(today.slice(0, 7), -1);
  const i = inForceAt(stretches, before);
  if (i < 0) return null;
  const s = stretches[i];
  // The period holding last month; if it hasn't ended, the one before it.
  let start = plusMonths(
    s.from,
    Math.floor(monthsBetween(s.from, before) / s.months) * s.months
  );
  let end = plusMonths(start, s.months - 1);
  const next = stretches[i + 1];
  if (next && end >= next.from) end = plusMonths(next.from, -1);
  if (end > before) {
    if (start === s.from) {
      // The stretch's first period hasn't ended: the one before's last.
      return i > 0
        ? lastEndedPeriod(stretches.slice(0, i), `${s.from}-01`)
        : null;
    }
    start = plusMonths(start, -s.months);
    end = plusMonths(start, s.months - 1);
  }
  return { from: start, to: end, months: s.months };
}

/** The VAT return page's period: "2026-07" or "2026-Q3". */
export function vatPeriodKey(p: { from: string; months: number }): string {
  if (p.months === 1) return p.from;
  return `${p.from.slice(0, 4)}-Q${Math.ceil(+p.from.slice(5, 7) / 3)}`;
}

/** A period's days, YYYY-MM-DD: its first month's 1st to its last's end. */
export function periodDays(p: { from: string; to: string }): {
  from: string;
  to: string;
} {
  const [y, m] = p.to.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${p.from}-01`,
    to: `${p.to}-${String(days).padStart(2, '0')}`,
  };
}

/**
 * A stretch's place in time at `today` (Product/UX r4 S3-3): the one in
 * force now, one that ended, or one that starts later (never "in force").
 */
export function stretchState(
  stretches: FilingStretch[],
  i: number,
  today: string
): 'now' | 'ended' | 'later' {
  const now = inForceAt(stretches, today.slice(0, 7));
  return i === now ? 'now' : i < now ? 'ended' : 'later';
}
