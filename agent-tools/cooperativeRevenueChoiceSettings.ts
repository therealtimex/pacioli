/** Owner-only settings read for #216 cooperative CIT on revenue. */
import type { Fyo } from 'fyo';
import { organizationTypeOn } from 'models/organizationType';
import {
  businessLineShares,
  NO_BUSINESS_LINE,
  revenueVouchers,
} from './books/revenue';
import { moneyToString } from './money';
export { setCoopRevenueChoice } from './cooperativeRevenueTax';
import {
  savedCoopRevenueChoice,
  COOP_REVENUE_KINDS,
  COOP_REVENUE_RATES,
} from './cooperativeRevenueTax';

export async function cooperativeRevenueChoiceSettings(fyo: Fyo, day: string) {
  if ((await organizationTypeOn(fyo, day)) !== 'cooperative') return {};
  const year = Number(day.slice(0, 4));
  const choice = await savedCoopRevenueChoice(fyo, year);
  const vouchers = await revenueVouchers(fyo, `${year}-01-01`, day);
  const shares = await businessLineShares(fyo, vouchers);
  const revenue = new Map<string, ReturnType<typeof fyo.pesa>>();
  for (const v of vouchers)
    for (const s of shares.get(v) ?? [])
      revenue.set(s.line, (revenue.get(s.line) ?? fyo.pesa(0)).add(s.net));
  const items = (await fyo.db.getAllRaw('Item', {
    fields: ['businessLine'],
  })) as Record<string, unknown>[];
  const names = [
    ...new Set([
      ...items.map((r) => String(r.businessLine ?? '').trim()).filter(Boolean),
      ...revenue.keys(),
      ...(choice?.lines.map((l) => l.businessLine) ?? []),
    ]),
  ]
    .filter((l) => l !== NO_BUSINESS_LINE)
    .sort((a, b) => a.localeCompare(b, 'vi'));
  const financial = await revenueVouchers(fyo, `${year}-01-01`, day, ['515']);
  const selected = new Set(
    (choice?.interest ?? []).map(
      (v) => `${v.date}\u0000${v.referenceType}\u0000${v.referenceName}`
    )
  );
  return {
    cooperativeRevenueChoice: {
      year,
      asOf: day,
      saved: choice,
      lines: names.map((businessLine) => ({
        businessLine,
        revenueYearToDate: moneyToString(
          revenue.get(businessLine) ?? fyo.pesa(0)
        ),
        choice:
          choice?.lines.find((l) => l.businessLine === businessLine) ?? null,
      })),
      noLineRevenue: revenue.get(NO_BUSINESS_LINE)?.isZero() === false
        ? moneyToString(revenue.get(NO_BUSINESS_LINE)!) : null,
      kinds: COOP_REVENUE_KINDS.map((kind) => ({
        kind,
        percent: COOP_REVENUE_RATES[kind],
      })),
      financialIncomeVouchers: financial.map((v) => ({
        date: v.date,
        referenceType: v.referenceType,
        referenceName: v.referenceName,
        revenue: moneyToString(v.net),
        identifiedInterest: selected.has(
          `${v.date}\u0000${v.referenceType}\u0000${v.referenceName}`
        ),
      })),
    },
  };
}
