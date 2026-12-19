/**
 * Pacioli (#235 round 4, task vn12): how often the company files its VAT
 * (Vietnam: monthly or quarterly) or GST (Singapore: an accounting period of
 * 1, 3 or 6 months), as the owner saved it on the return's page
 * (TaxFilingChoice, append-only; the latest row is in force, the earlier
 * ones stay as the history).
 *
 * A row holds the whole answer: the stretches, each a period length in
 * months and the month it starts. A stretch runs until the next one starts,
 * so there is no gap and no "until" to get wrong (Product/UX r4 S3-2).
 * get_tax_calendar dates VAT and GST from it when no frequency is passed.
 * Nothing here is posted, signed or read by the approval gate.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';

export const TAX_FILING_CHOICE = 'TaxFilingChoice';
export type FilingChoice = 'vatFrequency' | 'gstPeriod';

/** One stretch: periods of `months` months from `from` (YYYY-MM). */
export interface FilingStretch {
  from: string;
  months: 1 | 3 | 6;
}

export interface SavedFiling {
  stretches: FilingStretch[];
  savedOn: string | null;
  actionId: string | null;
}

/** The country's choice: VAT in Vietnam, GST in Singapore; else none. */
export function filingChoiceOf(fyo: Fyo): FilingChoice | null {
  const country = fyo.singles.SystemSettings?.countryCode;
  if (!fyo.schemaMap[TAX_FILING_CHOICE]) return null;
  return country === 'vn'
    ? 'vatFrequency'
    : country === 'sg'
    ? 'gstPeriod'
    : null;
}

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

/** The stretches saved last; none saved (or cleared): an empty list. */
export async function savedFiling(fyo: Fyo): Promise<SavedFiling> {
  const never: SavedFiling = { stretches: [], savedOn: null, actionId: null };
  const choice = filingChoiceOf(fyo);
  if (!choice) return never;
  const rows = (await fyo.db.getAllRaw(TAX_FILING_CHOICE, {
    fields: ['name', 'value', 'actionId', 'created'],
    filters: { choice },
  })) as Record<string, unknown>[];
  // Append-only with autoincrement names: the highest is the latest.
  const r = rows.sort((a, b) => Number(a.name) - Number(b.name)).pop();
  if (!r) return never;
  let stretches: FilingStretch[] = [];
  try {
    stretches = JSON.parse(String(r.value)) as FilingStretch[];
  } catch {
    stretches = [];
  }
  return {
    stretches,
    savedOn: dayOf(r.created, (await companyTimeZone(fyo)).timeZone),
    actionId: r.actionId ? String(r.actionId) : null,
  };
}

/** Months from `a` to `b` (YYYY-MM), b − a. */
export const monthsBetween = (a: string, b: string) =>
  (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));

/** `m` (YYYY-MM) plus `n` months. */
export const plusMonths = (m: string, n: number) => {
  const i = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/** The stretch in force in `month`; null before the first. */
export function stretchAt(
  stretches: FilingStretch[],
  month: string
): FilingStretch | null {
  let hit: FilingStretch | null = null;
  for (const s of stretches) if (s.from <= month) hit = s;
  return hit;
}

/**
 * The filing periods holding the months `first`..`last` (YYYY-MM), in
 * order: each period starts on its stretch's step (`from` + a multiple of
 * its months) and is cut where the next stretch starts. A month before the
 * first stretch is in no period.
 */
export function filingPeriods(
  stretches: FilingStretch[],
  first: string,
  last: string
): { from: string; to: string; months: number }[] {
  const out: { from: string; to: string; months: number }[] = [];
  const seen = new Set<string>();
  for (let m = first; m <= last; m = plusMonths(m, 1)) {
    const s = stretchAt(stretches, m);
    if (!s) continue;
    const start = plusMonths(
      s.from,
      Math.floor(monthsBetween(s.from, m) / s.months) * s.months
    );
    if (seen.has(start)) continue;
    seen.add(start);
    const next = stretches.find((x) => x.from > s.from);
    let end = plusMonths(start, s.months - 1);
    if (next && end >= next.from) end = plusMonths(next.from, -1);
    out.push({ from: start, to: end, months: s.months });
  }
  return out;
}
