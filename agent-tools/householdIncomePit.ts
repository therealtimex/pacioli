/**
 * Pacioli (#136, task hh4): the income method's PIT and Decree 398/2026's
 * 30 %, as pure figures, shared by S2c-HKD's line 4 (books/costs.ts) and
 * the yearly settlement (householdIncomeTax.ts), so both give the same
 * figure. The reading is regional/vnHouseholdTax.ts's (VN-Q2).
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import {
  HOUSEHOLD_PIT_REDUCTION,
  HOUSEHOLD_PIT_THRESHOLD,
  HOUSEHOLD_TAX_CHECKED,
  householdIncomeBand,
} from 'regional/vnHouseholdTax';
import { revenueVouchers } from './books/revenue';

/** rate % of an amount, in the currency's minor unit (pesa's rounding). */
const pct = (m: Money, percent: string, decimals: number) =>
  m.mul(Number(percent)).div(100).clip(decimals);

/** The year's revenue (511, as the threshold reads it) from 1 January to `day`. */
export async function yearRevenueTo(fyo: Fyo, day: string): Promise<Money> {
  let t = fyo.pesa(0);
  for (const v of await revenueVouchers(fyo, `${day.slice(0, 4)}-01-01`, day))
    t = t.add(v.net);
  return t;
}

/** Whether a day is in the household tax table (the years Pacioli reads). */
export const incomeYearInTable = (day: string) =>
  day >= HOUSEHOLD_TAX_CHECKED.from && day <= HOUSEHOLD_TAX_CHECKED.through;

/**
 * PIT on taxable income (Law 109/2025 Art. 7(2); the lead's L-1): the
 * income × the band of the year's revenue, no 1 billion allowance; none
 * at 1 billion or less a year (Decree 68/2026 Art. 4(1)) or on a loss.
 */
export function incomePit(
  income: Money,
  yearRevenue: Money,
  decimals: number
): {
  percent: string;
  basis: string;
  pit: Money;
  under: boolean;
  loss: boolean;
} {
  const band = householdIncomeBand(yearRevenue.float);
  const under = !yearRevenue.gt(income.mul(0).add(HOUSEHOLD_PIT_THRESHOLD));
  const loss = !income.gt(income.mul(0));
  return {
    percent: band.percent,
    basis: band.basis,
    pit: under || loss ? income.mul(0) : pct(income, band.percent, decimals),
    under,
    loss,
  };
}

/**
 * Decree 398/2026 Art. 2's 30 % off a PIT figure of `year`, while the
 * year's revenue is 10 billion or less (2026–2027 only): null outside its
 * years.
 */
export function pitReduction(
  pit: Money,
  yearRevenue: Money,
  year: number,
  decimals: number
): { applies: boolean; amount: Money; net: Money } | null {
  const R = HOUSEHOLD_PIT_REDUCTION;
  if (year < R.fromYear || year > R.throughYear) return null;
  const applies = !yearRevenue.gt(pit.mul(0).add(R.revenueLimit));
  const amount = applies ? pct(pit, R.percent, decimals) : pit.mul(0);
  return { applies, amount, net: pit.sub(amount) };
}
