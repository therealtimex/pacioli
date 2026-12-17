/**
 * Pacioli (#112, task vn12): a Vietnamese household's income tax by each of
 * its two methods, side by side, from the same books, so the owner can
 * choose (Decree 68/2026 Art. 4(5)). A read: nothing is set, posted or
 * filed, and neither method is ever recommended.
 *
 * - **On revenue:** householdTax's figures for the year by that method
 *   (the tax card's), whatever the status says.
 * - **On income:** S2c-HKD's revenue and costs, as the yearly settlement
 *   reads them, by both readings of the 1 billion until an accountant
 *   answers VN-Q2a (the lead, 2026-12-17): `noAllowance` is Pacioli's, the
 *   settlement's and the tax card's; `allowance` takes it off too. The band
 *   is the year's revenue either way.
 * - **No figure, with the reason,** for revenue with no sector group or
 *   business line, and for a year whose books hold no costs (the tax would
 *   be on all the revenue). Months with none are named: costs left out of
 *   the books give too much tax.
 * - **`choice`:** what the owner may choose for the next year still open:
 *   this one until its first return is due (form 01/CNKD has a box for the
 *   method), then the next. From the year's limits, the 2 years in a row
 *   and 2027's unconfirmed band (#189).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { Money } from 'pesa';
import {
  HOUSEHOLD_INCOME_METHOD_YEARS,
  HOUSEHOLD_INCOME_SOURCES,
  HOUSEHOLD_METHOD_LAW33,
  HOUSEHOLD_REVENUE_METHOD_LIMIT,
  householdMethodRule,
} from 'regional/vnHouseholdTax';
import { getCurrencyMinorUnit } from 'utils/currency';
import { AgentToolError, fieldError } from './errors';
import {
  householdTaxStatusCorrectable,
  householdTaxStatusOn,
  requireHousehold,
  requireRevenueMethodAllowed,
} from './household';
import {
  incomePit,
  incomeYearInTable,
  pitReduction,
  yearRevenueTo,
} from './householdIncomePit';
import { householdIncomeBook } from './householdIncomeTax';
import { householdTax, quarterOf, requireTaxYear } from './householdTax';
import { vatCutKindFor } from './householdVatCut';
import { moneyToString } from './money';

/** The result after the 30 %, or why there is none. */
export type MethodMissing = 'noGroup' | 'noCosts';

export async function householdTaxMethods(
  fyo: Fyo,
  yearAsked: number,
  today?: string
) {
  await requireHousehold(fyo);
  const year = Number(yearAsked);
  if (!Number.isInteger(year))
    throw fieldError('year', `"${yearAsked}" is not a year.`);
  requireTaxYear('year', `${year}-01-01`, `${year}-12-31`);
  const day = today ?? (await companyToday(fyo));
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  if (yearStart > day)
    throw fieldError(
      'year',
      `${year} hasn't started (today is ${day}). Nothing was worked out.`
    );
  const inProgress = yearEnd > day;
  const asOf = inProgress ? day : yearEnd;
  const decimals = getCurrencyMinorUnit('VND')?.decimals ?? 0;
  const zero = fyo.pesa(0);
  const money = (m: Money) => moneyToString(m);

  // On revenue: the tax card's figures, by that method.
  const t = await householdTax(fyo, yearStart, asOf, 'year', day, 'revenue');
  const threshold = fyo.pesa(t.threshold.amount);
  const under = !t.yearToDate.over;
  const noGroup = t.unassigned.map((u) => u.businessLine);
  const noLine = t.noLine?.revenueYearToDate ?? null;
  const revenueMissing: MethodMissing | null =
    !under && (noGroup.length || noLine) ? 'noGroup' : null;
  const sum = (xs: string[]) =>
    xs.reduce((a, x) => a.add(fyo.pesa(x)), fyo.pesa(0));
  const takenOff = sum(t.groups.map((g) => g.allowanceUsed));
  const revenue = fyo.pesa(t.yearToDate.revenue);

  // On income: S2c-HKD, as the settlement reads it.
  const b = await householdIncomeBook(fyo, yearStart, asOf);
  const costRows = b.book.sections
    .filter((s) => s.key.startsWith('cost|') && s.key !== 'cost|outside')
    .flatMap((s) => s.rows.filter((r) => r.kind === 'entry'));
  const monthsOf = (rows: { cells: Record<string, string> }[]) =>
    new Set(rows.map((r) => r.cells.voucherDate.slice(0, 7)));
  const withCosts = monthsOf(costRows);
  const traded = monthsOf(
    (b.book.sections.find((s) => s.key === 'revenue')?.rows ?? []).filter(
      (r) => r.kind === 'entry'
    )
  );
  const first = [...withCosts, ...traded].sort()[0] ?? null;
  // Whole months from the books' first one; not the month still running.
  const monthsWithoutCosts = Array.from(
    { length: 12 },
    (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`
  ).filter(
    (m) =>
      first !== null &&
      m >= first &&
      m <= asOf.slice(0, 7) &&
      !(inProgress && m === asOf.slice(0, 7)) &&
      !withCosts.has(m)
  );
  const incomeMissing: MethodMissing | null =
    !under && !b.costs.isPositive() ? 'noCosts' : null;
  const reading = (id: 'noAllowance' | 'allowance') => {
    const off = id === 'allowance' ? threshold : zero;
    const income = b.income.sub(off);
    const p = incomePit(income, b.revenue, decimals);
    const cut = pitReduction(p.pit, b.revenue, year, decimals);
    return {
      id,
      takenOff: money(off),
      income: money(income),
      percent: p.percent,
      pit: money(p.pit),
      reduction: money(cut?.amount ?? zero),
      result: money(cut?.net ?? p.pit),
    };
  };
  const readings = [reading('noAllowance'), reading('allowance')];

  const status =
    (await householdTaxStatusOn(fyo, asOf)).inForce?.status ?? null;
  return {
    year,
    asOf,
    inProgress,
    currency: 'VND',
    preview: true as const,
    posted: false as const,
    filed: false as const,
    /** The status in force on `asOf`; null: none set. */
    status,
    revenue: money(revenue),
    threshold: t.threshold,
    /** 1 billion or less to `asOf`: no income tax by either method. */
    under,
    /** The same by both methods; null when some of it can't be worked out. */
    vat: t.totals.complete ? t.totals.vat : null,
    reductionPercent: t.reduction?.applies ? t.reduction.percent : null,
    onRevenue: {
      missing: revenueMissing,
      /** Named business lines with no sector group, and revenue with no line. */
      noGroup,
      noLine,
      figures: revenueMissing
        ? null
        : {
            takenOff: money(takenOff),
            taxed: money(revenue.sub(takenOff)),
            groups: t.groups.map((g) => ({
              group: g.group,
              words: g.words,
              percent: g.pitPercent,
              revenue: g.revenueYearToDate,
              takenOff: g.allowanceUsed,
              pit: g.pit,
            })),
            pit: t.totals.pit,
            reduction: t.reduction?.amount ?? money(zero),
            result: t.reduction?.net ?? t.totals.pit,
          },
    },
    onIncome: {
      missing: incomeMissing,
      costs: money(b.costs),
      /** Costs outside S2c-HKD's six kinds: not taken off (the settlement's). */
      outsideCosts: money(b.outside),
      monthsWithoutCosts,
      /** One result by both readings: the page shows one figure. */
      same: readings[0].result === readings[1].result,
      readings: incomeMissing ? null : readings,
    },
    choice: await methodChoice(fyo, day),
    sources: {
      bands: HOUSEHOLD_INCOME_SOURCES.bands,
      decree: HOUSEHOLD_INCOME_SOURCES.decree,
      amendment: HOUSEHOLD_INCOME_SOURCES.amendment,
      ...(t.reduction ? { reduction: HOUSEHOLD_INCOME_SOURCES.reduction } : {}),
    },
    note: 'Preview only: nothing is set, posted or filed. Pacioli never recommends a method. Whether the 1 billion also comes off under the income method is not confirmed (VN-Q2a): give both readings.',
  };
}

export type HouseholdTaxMethods = Awaited<
  ReturnType<typeof householdTaxMethods>
>;

/**
 * The page's read: the years it can show (in the table, started), and one of
 * them: `asked`, else last year when the books hold revenue for it (a whole
 * year is the better guide; Product/UX), else this one. An `asked` that
 * isn't one of them falls back to the default.
 */
export async function householdTaxMethodsView(
  fyo: Fyo,
  asked: number | null,
  today?: string
) {
  await requireHousehold(fyo);
  const day = today ?? (await companyToday(fyo));
  const thisYear = Number(day.slice(0, 4));
  const years = [];
  for (let y = thisYear - 1; y <= thisYear; y++)
    if (
      incomeYearInTable(`${y}-01-01`) &&
      (y === thisYear || !(await yearRevenueTo(fyo, `${y}-12-31`)).isZero())
    )
      years.push(y);
  const year = asked !== null && years.includes(asked) ? asked : years[0];
  return {
    today: day,
    years,
    /** null: no year Pacioli has the rates for. */
    methods:
      year === undefined ? null : await householdTaxMethods(fyo, year, day),
  };
}

export type HouseholdTaxMethodsView = Awaited<
  ReturnType<typeof householdTaxMethodsView>
>;

/** What the owner may choose, for the first year whose choice is still open. */
async function methodChoice(fyo: Fyo, day: string) {
  const thisYear = Number(day.slice(0, 4));
  const firstDue = quarterOf(`${thisYear}-03-31`).due;
  const year = day <= firstDue ? thisYear : thisYear + 1;
  const from = `${year}-01-01`;
  const base = {
    year,
    /** The years before it: their choice is made. */
    madeThrough: year - 1,
    holdsYears: HOUSEHOLD_INCOME_METHOD_YEARS,
  };
  if (!incomeYearInTable(from))
    return { ...base, rule: 'notInTable' as const, firstReturnDue: null };
  const before = `${year - 1}-12-31`;
  const revenue = await yearRevenueTo(fyo, before < day ? before : day);
  const common = {
    ...base,
    /** The revenue the limit is tested on, and whether that year still runs. */
    revenueBefore: moneyToString(revenue),
    revenueSoFar: before >= day,
    firstReturnDue:
      vatCutKindFor(revenue) === 'month'
        ? `${year}-02-20`
        : quarterOf(`${year}-03-31`).due,
  };
  // A change from this very day that can still be taken back doesn't lock.
  const latest = await householdTaxStatusCorrectable(fyo, undefined, day);
  try {
    await requireRevenueMethodAllowed(
      fyo,
      from,
      latest?.effectiveFrom === from ? latest.seq : undefined
    );
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    const d = e.details as { reason?: string; freeFrom?: string };
    if (d.reason === 'INCOME_METHOD_LOCKED')
      return {
        ...common,
        rule: 'locked' as const,
        freeFrom: d.freeFrom!,
      };
    if (d.reason !== 'REVENUE_METHOD_ENDED') throw e;
    return {
      ...common,
      rule: 'incomeOnly' as const,
      limit: String(
        year < HOUSEHOLD_METHOD_LAW33.fromYear
          ? HOUSEHOLD_REVENUE_METHOD_LIMIT
          : HOUSEHOLD_METHOD_LAW33.limit
      ),
    };
  }
  return {
    ...common,
    rule:
      householdMethodRule(year, revenue.float) === 'unsure'
        ? ('unsure' as const)
        : ('choice' as const),
  };
}
