/** #216: quarter navigation and owner-choice data for the cooperative page. */
import type { Fyo } from 'fyo';
import { organizationTypeOn } from 'models/organizationType';
import { revenueVouchers } from './books/revenue';
import { cooperativeRevenueChoiceSettings } from './cooperativeRevenueChoiceSettings';
import { cooperativeRevenueTax } from './cooperativeRevenueTax';
import { parseQuarter, quarterOf } from './householdTax';
import { addDays } from './money';

export async function cooperativeRevenueTaxPage(
  fyo: Fyo,
  today: string,
  asked?: string
) {
  const now = quarterOf(today).quarter;
  const all = await revenueVouchers(fyo, '2025-01-01', today, ['511', '515']);
  const first = all[0]?.date ?? `${today.slice(0, 4)}-01-01`;
  const start = first < '2025-01-01' ? '2025-01-01' : first;
  const quarters: { quarter: string; from: string; to: string }[] = [];
  for (let q = quarterOf(start).quarter; q <= now; ) {
    const range = parseQuarter(q)!;
    if (
      (await organizationTypeOn(fyo, range.from)) === 'cooperative' &&
      (await organizationTypeOn(fyo, range.to < today ? range.to : today)) ===
        'cooperative'
    )
      quarters.unshift(range);
    q = quarterOf(addDays(range.to, 1)).quarter;
  }
  if (!quarters.length) {
    const range = parseQuarter(now)!;
    quarters.push(range);
  }
  const quarter =
    asked && quarters.some((q) => q.quarter === asked)
      ? asked
      : quarters[0].quarter;
  const range = parseQuarter(quarter)!;
  const to = range.to < today ? range.to : today;
  const tax = await cooperativeRevenueTax(fyo, range.from, to);
  const years = new Set([
    Number(quarter.slice(0, 4)),
    ...tax.toSort
      .map((r) => r.year)
      .filter((y): y is number => y !== null && y >= 2025),
  ]);
  const choices = [];
  for (const year of years) {
    const end = year === Number(today.slice(0, 4)) ? today : `${year}-12-31`;
    const block = await cooperativeRevenueChoiceSettings(fyo, end);
    if (block.cooperativeRevenueChoice)
      choices.push(block.cooperativeRevenueChoice);
  }
  return {
    quarter,
    from: range.from,
    to,
    wholeQuarter: to === range.to,
    askedIgnored: asked && asked !== quarter ? asked : null,
    quarters,
    tax,
    choices,
  };
}
