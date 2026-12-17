/**
 * Task vn12 (issue 116, piece 4): a micro-enterprise's tax on revenue as the
 * owner's page and the agent's tool read it, from `microRevenueTax`, the
 * function the revenue books use too. A preview: nothing is posted or filed.
 */
import type { Fyo } from 'fyo';
import {
  HOUSEHOLD_TAX_WORDS,
  HOUSEHOLD_VAT_CUT,
} from 'regional/vnHouseholdTax';
import { MICRO_GROUPS, MICRO_REVENUE_TAX_WORDS } from 'regional/vnMicro';
import { microSpans } from './books/microSpans';
import { revenueVouchers } from './books/revenue';
import { fieldError } from './errors';
import { parseQuarter, quarterOf } from './householdTax';
import { microGroupEarliestFrom, requireMicroOn } from './micro';
import { kindsOfYear, microRevenueTax } from './microRevenueTax';
import { addDays, moneyToString } from './money';

/**
 * The tax over a period, cut where the tax group changes: each span with
 * which of the two taxes is on revenue there, and no figures where neither
 * is. 515 is given beside the figure, never in it (the lead's answer 2).
 */
export async function microRevenueTaxRead(
  fyo: Fyo,
  fromDate: string,
  toDate: string
) {
  await requireMicroOn(fyo, toDate);
  if (toDate < fromDate)
    throw fieldError('toDate', `${toDate} is before ${fromDate}.`);
  const spans = [];
  for (const span of await microSpans(fyo, fromDate, toDate)) {
    const group = MICRO_GROUPS.find((g) => g.group === span.group);
    const vatOnRevenue = group?.vat === 'revenuePercent';
    const citOnRevenue = group?.cit === 'revenuePercent';
    const taxed = vatOnRevenue || citOnRevenue;
    const financial = citOnRevenue
      ? (
          await revenueVouchers(fyo, span.fromDate, span.toDate, ['515'])
        ).reduce((a, v) => a.add(v.net), fyo.pesa(0))
      : null;
    spans.push({
      fromDate: span.fromDate,
      toDate: span.toDate,
      group: span.group,
      missing: span.missing ?? null,
      vatOnRevenue,
      citOnRevenue,
      tax: taxed
        ? await microRevenueTax(fyo, span.fromDate, span.toDate)
        : null,
      financialIncome:
        financial && !financial.isZero() ? moneyToString(financial) : null,
      notes: {
        ...(vatOnRevenue
          ? { vatCondition: MICRO_REVENUE_TAX_WORDS.vatCondition }
          : {}),
        ...(vatOnRevenue && span.fromDate <= HOUSEHOLD_VAT_CUT.through
          ? { vatCut: HOUSEHOLD_TAX_WORDS.vatCut }
          : {}),
        ...(citOnRevenue
          ? {
              citConditions: MICRO_REVENUE_TAX_WORDS.citConditions,
              citExempt: MICRO_REVENUE_TAX_WORDS.citExempt,
            }
          : {}),
        ...(financial && !financial.isZero()
          ? { interest: MICRO_REVENUE_TAX_WORDS.interest }
          : {}),
        ...(span.group === 4
          ? { noGroup: MICRO_REVENUE_TAX_WORDS.noGroup }
          : {}),
      },
    });
  }
  return { fromDate, toDate, preview: MICRO_REVENUE_TAX_WORDS.preview, spans };
}

/**
 * The owner's page: one quarter (today's when none is asked), the quarters
 * it can show (from the first day a tax group may apply, newest first), and
 * the kinds of the years a quarter can need: this year's and last year's.
 */
export async function microRevenueTaxPage(
  fyo: Fyo,
  today: string,
  asked?: string
) {
  await requireMicroOn(fyo, today);
  const { from } = await microGroupEarliestFrom(fyo);
  const now = quarterOf(today).quarter;
  const quarters: string[] = [];
  for (let q = from <= today ? quarterOf(from).quarter : now; q <= now; ) {
    quarters.unshift(q);
    q = quarterOf(addDays(parseQuarter(q)!.to, 1)).quarter;
  }
  const quarter = asked ?? now;
  if (!quarters.includes(quarter))
    throw fieldError(
      'quarter',
      `"${quarter}" isn't a quarter this page can show (${
        quarters[quarters.length - 1]
      } to ${now}).`
    );
  const range = parseQuarter(quarter)!;
  const to = range.to < today ? range.to : today;
  const year = Number(today.slice(0, 4));
  return {
    quarter,
    from: range.from,
    to,
    wholeQuarter: to === range.to,
    quarters: quarters.map((quarter) => {
      // Its days only: a household's due date isn't a company's.
      const { from, to } = parseQuarter(quarter)!;
      return { quarter, from, to };
    }),
    ...(await microRevenueTaxRead(fyo, range.from, to)),
    kinds: [
      await kindsOfYear(fyo, today),
      ...(Number(quarters[quarters.length - 1].slice(0, 4)) < year
        ? [await kindsOfYear(fyo, `${year - 1}-12-31`)]
        : []),
    ],
  };
}
