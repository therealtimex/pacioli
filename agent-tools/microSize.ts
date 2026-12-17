/**
 * Pacioli (#116 piece 6, task vn12): is a micro-enterprise over the size
 * limits by its own books (Decree 80/2021 Điều 5(1), 8, 9)? A warning for
 * the owner, never a refusal: the company declares its own size (Điều 10).
 *
 * - Last fiscal year's figures, and this one's so far: each is over a
 *   sector's limits when revenue AND capital both are (within either is
 *   enough), or capital alone for last year when it has no revenue to judge
 *   by (Điều 9(2)). This year with no revenue yet is not judged.
 * - Pacioli keeps no sector, so `anySector` says whether the figures are
 *   over for every sector, or only for the one with the lower limits. The
 *   headcount (more than 10 insured people) isn't known either: the words
 *   on the page say so.
 * - A company that stops qualifying keeps its regime to the fiscal year's
 *   end and changes from the next (Circular 58/2026 Art. 4(2)).
 */
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearStartOn, organizationTypeOn } from 'models/organizationType';
import {
  MICRO_CRITERIA,
  MICRO_CRITERIA_SOURCE,
  microSectorsOver,
} from 'regional/vnMicro';
import { revenueVouchers } from './books/revenue';
import { addDays, moneyToString } from './money';
// A cycle (microStatus reads microSize): used only inside functions.
import { lastYearFigures, totalAssets } from './tools/microStatus';

export interface MicroSizeOver {
  fromDate: string;
  toDate: string;
  /** Null: no revenue to judge by, capital alone. */
  revenue: string | null;
  capital: string;
  capitalAsOf: string;
  anySector: boolean;
}

export async function microSize(fyo: Fyo, asOf?: string) {
  const day = asOf ?? (await companyToday(fyo));
  if ((await organizationTypeOn(fyo, day)) !== 'micro') return null;
  const n = (m: Money) => Number(moneyToString(m));
  const over = (
    span: { fromDate: string; toDate: string; capitalAsOf: string },
    revenue: Money | null,
    capital: Money
  ): MicroSizeOver | null => {
    const sectors = microSectorsOver(revenue ? n(revenue) : null, n(capital));
    return sectors.length
      ? {
          ...span,
          revenue: revenue ? moneyToString(revenue) : null,
          capital: moneyToString(capital),
          anySector: sectors.length === MICRO_CRITERIA.length,
        }
      : null;
  };
  const start = await fiscalYearStartOn(fyo, day);
  const next = `${Number(start.slice(0, 4)) + 1}${start.slice(4)}`;
  const last = await lastYearFigures(fyo, day);
  const revenue = (await revenueVouchers(fyo, start, day)).reduce(
    (a, v) => a.add(v.net),
    fyo.pesa(0)
  );
  const lastYear =
    last.capital === null
      ? null
      : over(
          {
            fromDate: last.prevStart,
            toDate: last.prevEnd,
            capitalAsOf: last.capitalAsOf,
          },
          last.eligibilityRevenue,
          last.capital
        );
  const thisYear = revenue.isPositive()
    ? over(
        { fromDate: start, toDate: day, capitalAsOf: day },
        revenue,
        await totalAssets(fyo, day)
      )
    : null;
  if (!lastYear && !thisYear) return null;
  return {
    asOf: day,
    lastYear,
    thisYear,
    /** The regime kept to this day, and changed from the next. */
    keepsUntil: addDays(next, -1),
    changeFrom: next,
    limits: MICRO_CRITERIA.map((c) => ({
      sector: c.sector,
      revenue: String(c.maxRevenue),
      capital: String(c.maxCapital),
      headcount: c.maxInsuredHeadcount,
      words: c.words,
    })),
    basis: MICRO_CRITERIA_SOURCE.basis,
    caveat: MICRO_CRITERIA_SOURCE.caveat,
  };
}

export type MicroSize = NonNullable<Awaited<ReturnType<typeof microSize>>>;
