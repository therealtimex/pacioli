/**
 * Pacioli (#188, task vn12): the temporary VAT cut on a household's
 * figures. Decree 174/2025/NĐ-CP Art. 1(2)(b) takes 20 % off the % of
 * revenue for eligible sales when the invoice shows it, to 31/12/2026.
 * Pacioli doesn't know which sales those are: the owner enters, per return
 * period and sector group, the revenue invoiced with the cut
 * (HouseholdVatCut, append-only: a period's latest row counts; no lines,
 * taken back). It is never said that a sale is eligible.
 *
 * - The VAT taken off is Form 01's (Appendix III, part II): revenue ×
 *   (rate − 80 % of the rate), per group and period, in whole đồng.
 * - It follows the VAT: cumulative over the year, nothing while the year is
 *   at 1 billion or less. So the period the year passes 1 billion counts
 *   the year's earlier periods too, and one going back under gives back the
 *   VAT less the cut.
 * - Only whole return periods: an amount for a quarter can't be split over
 *   its months, so other dates stay at the full rate.
 * - A line for more than the group's revenue now (the books changed since)
 *   doesn't count: the full rate, said with what it adds.
 * - The household files quarterly or monthly by last year's revenue; rows
 *   entered for the other kind are named and not counted.
 *
 * This file reads and works out; householdVatCutOwner.ts records.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { HOUSEHOLD_MONTHLY_ABOVE } from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_SECTOR_GROUPS,
  HOUSEHOLD_SECTOR_GROUP_ROWS,
  HOUSEHOLD_VAT_CUT,
  HouseholdSectorGroup,
} from 'regional/vnHouseholdTax';
import { moneyToString } from './money';

export const HOUSEHOLD_VAT_CUT_ROW = 'HouseholdVatCut';

export type VatCutKind = 'quarter' | 'month';
export interface VatCutPeriod {
  key: string;
  kind: VatCutKind;
  from: string;
  to: string;
  /** Its return's due date (Decree 68/2026 Art. 8(3)). */
  due: string;
}

const iso = (y: number, month: number, d: number) =>
  new Date(Date.UTC(y, month, d)).toISOString().slice(0, 10);

/** "2026-Q4" or "2026-12" to its days; null when it is neither. */
export function vatCutPeriod(key: string): VatCutPeriod | null {
  const q = /^(\d{4})-Q([1-4])$/.exec(key);
  if (q) {
    const [y, n] = [Number(q[1]), Number(q[2])];
    return {
      key,
      kind: 'quarter',
      from: iso(y, n * 3 - 3, 1),
      to: iso(y, n * 3, 0),
      due: iso(y, n * 3 + 1, 0),
    };
  }
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  if (!m) return null;
  const [y, n] = [Number(m[1]), Number(m[2])];
  return {
    key,
    kind: 'month',
    from: iso(y, n - 1, 1),
    to: iso(y, n, 0),
    due: iso(y, n, 20),
  };
}

/** A year's return periods of a kind. */
export const vatCutPeriodsOf = (year: number, kind: VatCutKind) =>
  (kind === 'quarter'
    ? [1, 2, 3, 4].map((n) => `${year}-Q${n}`)
    : Array.from(
        { length: 12 },
        (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`
      )
  ).map((key) => vatCutPeriod(key)!);

/** The return period of a kind that a day is in. */
export const vatCutPeriodOn = (day: string, kind: VatCutKind) =>
  kind === 'month'
    ? day.slice(0, 7)
    : `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;

/** How a household files a year, by last year's revenue (filingKind). */
export const vatCutKindFor = (lastYearRevenue: Money): VatCutKind =>
  lastYearRevenue.float > HOUSEHOLD_MONTHLY_ABOVE ? 'month' : 'quarter';

/** The groups an amount can be entered for: those with a VAT figure. */
export const VAT_CUT_GROUPS = HOUSEHOLD_SECTOR_GROUP_ROWS.filter(
  (r) => !r.vatUnconfirmed
).map((r) => r.key);

const vatPercentOf = (g: HouseholdSectorGroup) =>
  HOUSEHOLD_SECTOR_GROUP_ROWS.find((r) => r.key === g)!.vatPercent;
/** Form 01 (5) = (4) × 80 %: "1" → "0.8". */
export const vatPercentAfterCut = (percent: string) =>
  String(Math.round(Number(percent) * 80) / 100);
/** Form 01 (6) = (3) × [(4) − (5)], in the currency's minor unit. */
export const vatCutOf = (revenue: Money, percent: string, decimals: number) =>
  revenue.mul(Number(percent)).mul(20).div(10_000).clip(decimals);

export interface VatCutRow {
  /** The row's name: what a save sends back as `seen`. */
  name: string;
  period: string;
  lines: { sectorGroup: HouseholdSectorGroup; revenue: string }[];
  approverId: string;
  reason: string;
  actionId: string | null;
}

/** Every row of a year's periods, oldest first. */
export async function vatCutHistory(
  fyo: Fyo,
  year: number
): Promise<VatCutRow[]> {
  const names = (
    (await fyo.db.getAllRaw(HOUSEHOLD_VAT_CUT_ROW, {
      fields: ['name', 'period'],
    })) as { name: string; period: string }[]
  )
    .filter((r) => r.period.startsWith(`${year}-`))
    .map((r) => String(r.name))
    .sort((a, b) => Number(a) - Number(b));
  const out: VatCutRow[] = [];
  for (const name of names) {
    const doc = await fyo.doc.getDoc(HOUSEHOLD_VAT_CUT_ROW, name);
    out.push({
      name,
      period: String(doc.period),
      lines: ((doc.lines ?? []) as Record<string, unknown>[]).map((l) => ({
        sectorGroup: l.sectorGroup as HouseholdSectorGroup,
        revenue: moneyToString(l.revenue as Money),
      })),
      approverId: String(doc.approverId ?? ''),
      reason: String(doc.reason ?? ''),
      actionId: (doc.actionId as string) || null,
    });
  }
  return out;
}

/** The row that counts for each period: the latest. */
export async function vatCutRows(
  fyo: Fyo,
  year: number
): Promise<Map<string, VatCutRow>> {
  return new Map((await vatCutHistory(fyo, year)).map((r) => [r.period, r]));
}

export interface VatCutLine {
  period: string;
  group: HouseholdSectorGroup;
  /** Entered by the owner: Form 01 (3). */
  entered: string;
  /** The group's revenue in the books in the period. */
  revenue: string;
  vatPercent: string;
  vatPercentAfter: string;
  /** Form 01 (6); on a dropped line, what its full rate adds. */
  cut: string;
  enteredBy: string;
}

export interface VatCutFigures {
  kind: VatCutKind;
  /** Per group, what the period's VAT is less by (negative: given back). */
  byGroup: Map<HouseholdSectorGroup, Money>;
  total: Money;
  /** The lines counted over the days the VAT covers. */
  lines: VatCutLine[];
  /** Lines for more than the books show now: at the full rate. */
  dropped: VatCutLine[];
  /** Periods the VAT covers, with revenue and nothing entered. */
  missing: string[];
  /** Entered for a period these dates cover only in part. */
  partDates: string[];
  /** Entered for the kind of period the household doesn't file. */
  otherKind: string[];
}

/**
 * The cut in the VAT of fromDate..toDate. `over` / `overBefore`: the year
 * over 1 billion at toDate / the day before fromDate, as its VAT is.
 */
export function vatCutFigures(
  fyo: Fyo,
  a: {
    rows: Map<string, VatCutRow>;
    kind: VatCutKind;
    year: number;
    fromDate: string;
    toDate: string;
    today: string;
    over: boolean;
    overBefore: boolean;
    parts: {
      date: string;
      group: HouseholdSectorGroup | null;
      net: Money;
    }[];
    decimals: number;
  }
): VatCutFigures {
  const zero = fyo.pesa(0);
  const out: VatCutFigures = {
    kind: a.kind,
    byGroup: new Map(),
    total: zero,
    lines: [],
    dropped: [],
    missing: [],
    partDates: [],
    otherKind: [...a.rows.values()]
      .filter((r) => r.lines.length && vatCutPeriod(r.period)?.kind !== a.kind)
      .map((r) => r.period)
      .sort(),
  };
  const add = (g: HouseholdSectorGroup, m: Money) => {
    out.byGroup.set(g, (out.byGroup.get(g) ?? zero).add(m));
    out.total = out.total.add(m);
  };
  for (const p of vatCutPeriodsOf(a.year, a.kind)) {
    if (p.from > a.toDate || p.to > HOUSEHOLD_VAT_CUT.through) continue;
    const row = a.rows.get(p.key);
    const before = p.to < a.fromDate;
    // Whole: to its last day, or to today while it runs.
    const whole =
      before ||
      (p.from >= a.fromDate && (p.to < a.today ? p.to : a.today) <= a.toDate);
    if (!whole) {
      if (row?.lines.length) out.partDates.push(p.key);
      continue;
    }
    const revenue = new Map<HouseholdSectorGroup, Money>();
    for (const x of a.parts)
      if (x.group && x.date >= p.from && x.date <= p.to)
        revenue.set(x.group, (revenue.get(x.group) ?? zero).add(x.net));
    // In the days this VAT covers: the period's own, with the year's
    // earlier ones when the year passes 1 billion in it.
    const inSpan = a.over && (!before || !a.overBefore);
    const sign = (a.over ? 1 : 0) - (before && a.overBefore ? 1 : 0);
    if (
      inSpan &&
      !row?.lines.length &&
      VAT_CUT_GROUPS.some((g) => revenue.get(g)?.isPositive())
    )
      out.missing.push(p.key);
    for (const l of row?.lines ?? []) {
      const g = l.sectorGroup;
      const entered = fyo.pesa(l.revenue);
      const has = revenue.get(g) ?? zero;
      const percent = vatPercentOf(g);
      const cut = vatCutOf(entered, percent, a.decimals);
      const fits = !entered.gt(has);
      if (fits && sign) add(g, sign > 0 ? cut : cut.neg());
      if (inSpan)
        (fits ? out.lines : out.dropped).push({
          period: p.key,
          group: g,
          entered: moneyToString(entered),
          revenue: moneyToString(has),
          vatPercent: percent,
          vatPercentAfter: vatPercentAfterCut(percent),
          cut: moneyToString(cut),
          enteredBy: row!.approverId,
        });
    }
  }
  const order = (x: VatCutLine) => HOUSEHOLD_SECTOR_GROUPS.indexOf(x.group);
  const sort = (x: VatCutLine, y: VatCutLine) =>
    x.period.localeCompare(y.period) || order(x) - order(y);
  out.lines.sort(sort);
  out.dropped.sort(sort);
  return out;
}
