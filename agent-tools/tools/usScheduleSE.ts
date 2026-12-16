/**
 * Pacioli (#177, task us3, preview): `get_schedule_se_preview`, what a US
 * sole proprietor's books give Schedule SE (Form 1040) for a year to date,
 * and Form 1040-ES's payment dates for the year.
 *
 * - The lead's L-5: Schedule SE's input is the business's line 31, so these
 *   are business figures. No income tax, safe harbour or amount to pay.
 * - Line 31 is the Schedule C summary's own (agent-tools/tools/
 *   usScheduleC.ts), from January 1 to `asOf`: one calculation, two reads.
 * - A loss or no profit: words, and no figure but line 31. Net earnings
 *   under $400: the net earnings and words, as the form stops there.
 * - Nothing is annualized: the year's whole wage base is set against the
 *   profit so far.
 *
 * Reads only. The table, sources and arithmetic:
 * regional/forms/usScheduleSE.ts.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { formatOwnerAmount } from 'regional/forms/us990';
import { fromCents, toCents } from 'regional/forms/usScheduleC';
import {
  EstimatedTaxDate,
  estimatedTaxDates,
  LeftOutItem,
  SCHEDULE_SE_LEAVES_OUT,
  SCHEDULE_SE_PREVIEW_NOTE,
  SCHEDULE_SE_YEARS,
  ScheduleSeFigures,
  scheduleSeFigures,
  ScheduleSeYear,
  scheduleSeYear,
} from 'regional/forms/usScheduleSE';
import { fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { assertSoleProprietor, scheduleCSummary } from './usScheduleC';

const input = s.object({
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2026',
    description:
      'The tax year (the calendar year). Only a year in the dated table (2026).',
  }),
  asOf: s.optional(
    s.date(
      'The last day counted, a day in that year (YYYY-MM-DD). Leave it out for today, or December 31 once the year has ended.'
    )
  ),
});
type Input = InferShape<typeof input.shape>;

export interface ScheduleSePreview {
  status: 'preview';
  statusNote: string;
  /** false while any account is on no Schedule C line: nothing is final. */
  complete: boolean;
  year: string;
  fromDate: string;
  asOf: string;
  currency: string;
  outcome: ScheduleSeFigures['outcome'];
  /** The outcome in words. */
  summary: string;
  /** Schedule C line 31 to date (Schedule SE line 2). */
  line31: string;
  /** Lines 4a, 4c and 6; null when there's no profit. */
  netEarnings: string | null;
  /** Lines 10 to 13; null unless `outcome` is "tax". */
  socialSecurity: string | null;
  medicare: string | null;
  selfEmploymentTax: string | null;
  deductibleHalf: string | null;
  rates: {
    netEarnings: string;
    socialSecurity: string;
    medicare: string;
    floor: string;
    wageBase: string;
  };
  /** As the Schedule C summary's: expenses less income, so income is negative. */
  unplaced: { accounts: number; amount: string } | null;
  notes: string[];
  leavesOut: { item: LeftOutItem; note: string }[];
  estimatedTax: {
    form: string;
    today: string;
    dates: EstimatedTaxDate[];
    rule: string;
    januaryNote: string;
    note: string;
  };
  source: {
    form: string;
    instructions: string;
    wageBase: string;
    estimatedTax: string;
    holidays: string;
    checkedOn: string;
  };
}

function yearOf(value: string): ScheduleSeYear {
  const y = scheduleSeYear(Number(value));
  if (y) return y;
  throw fieldError(
    'year',
    `Pacioli has Schedule SE and Form 1040-ES for ${SCHEDULE_SE_YEARS.map(
      (x) => x.year
    ).join(
      ', '
    )} only (the wage base, the rates and the due dates come from that year's SSA and IRS documents); ${value} isn't in its table, so there is no preview for it`,
    'VALIDATION_ERROR',
    { years: SCHEDULE_SE_YEARS.map((x) => String(x.year)) }
  );
}

/** The last day counted: the one given, today, or the ended year's last. */
function lastDay(
  year: number,
  asOf: string | undefined,
  today: string
): string {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  if (asOf !== undefined) {
    if (asOf >= first && asOf <= last) return asOf;
    throw fieldError(
      'asOf',
      `${asOf} isn't in ${year}: give a day from ${first} to ${last}, or leave it out`
    );
  }
  if (today < first)
    throw fieldError(
      'year',
      `${year} hasn't started yet (today is ${today}), so there is no profit to read`
    );
  return today > last ? last : today;
}

/** 9235 → "92.35%", 1240 → "12.4%". */
const percent = (tenThousandths: bigint) => `${Number(tenThousandths) / 100}%`;
const usd = (cents: bigint) => `$${formatOwnerAmount(cents)}`;

/** "1 account is on no Schedule C line yet", and "it" or "them". */
function unplacedWords(n: number) {
  return {
    are: `${n} account${n === 1 ? ' is' : 's are'} on no Schedule C line yet`,
    them: n === 1 ? 'it' : 'them',
  };
}

/**
 * The outcome for the owner. While an account is on no line, it says "Not
 * final" itself and concludes nothing (verifier v1): income left out of
 * line 31 can turn "no tax" into tax.
 */
function summaryWords(
  y: ScheduleSeYear,
  f: ScheduleSeFigures,
  asOf: string,
  unplaced: number
): string {
  const span = `from ${y.year}-01-01 to ${asOf}`;
  if (unplaced) {
    const { are, them } = unplacedWords(unplaced);
    const start = `Not final: ${are}. Without ${them}, `;
    const change = `placing ${them} can change whether there is self-employment tax.`;
    if (f.outcome === 'no-profit')
      return `${start}this business shows no profit ${span}; ${change}`;
    if (f.outcome === 'under-400')
      return `${start}net earnings ${span} are ${usd(
        f.netEarnings
      )}, under ${usd(y.floor)}; ${change}`;
    return `${start}self-employment tax on this business's profit ${span}, for this business alone, is ${usd(
      f.tax
    )}.`;
  }
  if (f.outcome === 'no-profit')
    return `No profit ${span}, so there is no self-employment tax from this business.`;
  if (f.outcome === 'under-400')
    return `Net earnings ${span} are ${usd(f.netEarnings)}, under ${usd(
      y.floor
    )}: Schedule SE stops there (line 4c), so there is no self-employment tax from this business so far.`;
  return `Self-employment tax on this business's profit ${span}, for this business alone: ${usd(
    f.tax
  )}.`;
}

export async function scheduleSePreview(
  ctx: { fyo: Fyo },
  args: Input,
  now: Date = new Date()
): Promise<ScheduleSePreview> {
  await assertSoleProprietor(ctx.fyo);
  const y = yearOf(args.year);
  const today = await companyToday(ctx.fyo, now);
  const asOf = lastDay(y.year, args.asOf, today);
  const c = await scheduleCSummary(ctx, { year: args.year }, { toDate: asOf });
  const f = scheduleSeFigures(y, toCents(c.tie.line31));
  const net = f.outcome === 'no-profit' ? null : f.netEarnings;
  const tax = f.outcome === 'tax' ? f : null;
  const out = (cents: bigint | null | undefined) =>
    cents === null || cents === undefined ? null : fromCents(cents);
  const unplaced = c.tie.unplaced;
  const notes: string[] = [];
  if (unplaced) {
    const { are, them } = unplacedWords(unplaced.accounts);
    notes.push(
      `Not final: ${are}, left out of line 31 until placed. Place ${them} (get_schedule_c_summary lists ${them}), then read again.`
    );
  }
  if (tax?.overWageBase)
    notes.push(
      `Net earnings are over the year's social security maximum: the ${percent(
        y.socialSecurityRate
      )} stops at ${usd(y.wageBase)}; the ${percent(
        y.medicareRate
      )} Medicare part is on all of it.`
    );
  notes.push(
    'To date, not a forecast: nothing is annualized, and the figures move as entries are posted.'
  );
  return {
    status: 'preview',
    statusNote: SCHEDULE_SE_PREVIEW_NOTE,
    complete: c.complete,
    year: String(y.year),
    fromDate: c.fromDate,
    asOf,
    currency: c.currency,
    outcome: f.outcome,
    summary: summaryWords(y, f, asOf, unplaced?.accounts ?? 0),
    line31: c.tie.line31,
    netEarnings: out(net),
    socialSecurity: out(tax?.socialSecurity),
    medicare: out(tax?.medicare),
    selfEmploymentTax: out(tax?.tax),
    deductibleHalf: out(tax?.deductibleHalf),
    rates: {
      netEarnings: percent(y.netEarningsRate),
      socialSecurity: percent(y.socialSecurityRate),
      medicare: percent(y.medicareRate),
      floor: fromCents(y.floor),
      wageBase: fromCents(y.wageBase),
    },
    unplaced,
    notes,
    leavesOut: SCHEDULE_SE_LEAVES_OUT.map((x) => ({ ...x })),
    estimatedTax: {
      form: 'Form 1040-ES',
      today,
      dates: estimatedTaxDates(y, today),
      rule: y.estimatedTax.rule,
      januaryNote: y.estimatedTax.januaryNote,
      note: 'Dates only. Whether payments are needed, and how much, is worked out on the personal return: Pacioli gives no income tax, safe harbour or amount to pay.',
    },
    source: {
      form: y.form,
      instructions: y.instructions,
      wageBase: y.wageBaseSource,
      estimatedTax: y.estimatedTax.source,
      holidays: y.estimatedTax.holidaysSource,
      checkedOn: y.checkedOn,
    },
  };
}

export const getScheduleSePreview: ReadTool = {
  name: 'get_schedule_se_preview',
  kind: 'read',
  description: `United States sole proprietors and single-member LLCs (#177, preview): what this business's books give Schedule SE (Form 1040), Self-Employment Tax, for a year to date, and Form 1040-ES's four payment dates. Only for a US company of organization type "sole-proprietor" (BUSINESS_RULE_VIOLATION, details.reason SCHEDULE_C_NOT_A_SOLE_PROPRIETOR, otherwise), and only for a year in Pacioli's dated table (2026; VALIDATION_ERROR on year otherwise). \`line31\` is get_schedule_c_summary's line 31 from January 1 to \`asOf\` (today in the company's time zone when left out, December 31 once the year has ended). \`outcome\`: "tax": \`netEarnings\` (92.35% of line 31), \`socialSecurity\` (12.4%, up to the year's $184,500), \`medicare\` (2.9% on all of it), \`selfEmploymentTax\` (their sum) and \`deductibleHalf\`; "under-400": \`netEarnings\` only, the tax figures null, because the form stops there and no tax is owed; "no-profit" (a loss or zero): every figure but line31 is null, and there is no self-employment tax from this business. Say \`summary\` to the owner. \`complete\` false, with \`unplaced\` (its \`amount\` is the expenses less the income left out, so income reads negative): an account is on no Schedule C line, so nothing here is final, \`summary\` says so, and you must not say there is no self-employment tax. \`leavesOut\` names what the books don't have and what each would change (wages from a job, which use up the social security maximum first; other businesses; a spouse's business; the 0.9% Additional Medicare Tax; church employees; the optional methods; line 30 and tax depreciation; income not subject to the tax): always pass these on with a figure. \`estimatedTax.dates\`: each payment's \`due\` date, moved past a weekend or legal holiday, and its \`state\` by today (passed, next, later). Dates only: this gives no income tax, no safe harbour and no amount to pay, so never work one out from it. To date, never annualized. Amounts are decimal strings in dollars. Reads only. ${SCHEDULE_SE_PREVIEW_NOTE}`,
  input,
  run: (ctx, args: Input) => scheduleSePreview(ctx, args),
};
