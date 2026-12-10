/**
 * Pacioli #103 round 4 (task 103p): the agent tools over round 2's US
 * payroll readers (core r98, `models/payroll/us/`). Each is a read-only
 * **preview** for a US preparer: Pacioli never files a return or pays a
 * tax.
 *
 * - `get_payroll_liabilities`: what's owed by agency over a period
 *   (`usPayrollLiabilities`);
 * - `get_deposit_schedule`: a year's (or a quarter's) federal deposit
 *   schedule, why, and each due with its state (`usDepositSchedule`);
 * - `get_form_941`: a quarter's Form 941 lines, ties and notes
 *   (`usForm941Preview`);
 * - `get_form_940` (core r104): a year's Form 940, Schedule A, Part 5 and
 *   the FUTA deposits (`usForm940Preview`);
 * - `get_w2_totals` (core r104): a year's W-3 totals tied to the four
 *   941s, and each W-2 by anonymous code when the company keeps employee
 *   totals (`usW2Totals`).
 *
 * Refusals keep core's words, mapped as round 1 maps them
 * (payrollImport.ts): outside the US (PayrollAccountsError NOT_US) is a
 * BUSINESS_RULE_VIOLATION, reason PAYROLL_NOT_US; a year the rates table
 * lacks (PayrollYearError) is a VALIDATION_ERROR on the field that gave
 * it, reason PAYROLL_YEAR_UNKNOWN (the 941 and the schedule only: the
 * liabilities read the ledger, any year). Wrong input is refused by the input
 * schema and the checks below before core runs.
 *
 * A stated deposit schedule (`stated`) is a call input; it isn't stored.
 */
import type { Fyo } from 'fyo';
import {
  PayrollAccountsError,
  usPayrollAccountsOf,
} from 'models/payroll/us/accounts';
import { usForm940Preview } from 'models/payroll/us/form940';
import { usForm941Preview } from 'models/payroll/us/form941';
import { usW2Totals } from 'models/payroll/us/w2';
import {
  usDepositSchedule,
  usPayrollLiabilities,
} from 'models/payroll/us/liabilities';
import { PayrollYearError } from 'models/payroll/us/rates';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const NOT_FILED =
  'A read-only preview for a US preparer: Pacioli never files a return or pays a tax.';

/** Core's refusals, as round 1 maps them; anything else is rethrown. */
async function mapped<T>(yearField: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PayrollAccountsError && e.code === 'NOT_US')
      throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
        reason: 'PAYROLL_NOT_US',
      });
    if (e instanceof PayrollYearError)
      throw fieldError(yearField, e.message, 'VALIDATION_ERROR', {
        reason: 'PAYROLL_YEAR_UNKNOWN',
        year: e.year,
      });
    throw e;
  }
}

/**
 * The US check first (core's own, its words), so a company outside the US
 * hears that rather than its year's refusal.
 */
async function assertUs(fyo: Fyo) {
  await mapped('year', () => usPayrollAccountsOf(fyo));
}

const year = s.int({
  min: 1900,
  max: 9999,
  description:
    'The calendar year, by pay date. Only a year in the rates table (2025, 2026); another is refused, nothing guessed.',
});
const quarter = s.int({ min: 1, max: 4, description: 'The quarter, 1 to 4.' });
const stated = s.enum(
  ['monthly', 'semiweekly'] as const,
  "The company's deposit schedule, used only where the books don't go back to the lookback period (July 1 two years back). Not stored: give it on each call."
);
const asOf = s.date(
  'The day a due not yet cleared is measured to (default today): unpaid or short after it, open before.'
);

/* ------------------------------------------------------------------ */

const liabilitiesInput = s.object({
  from: s.date('First day (ledger date, inclusive).'),
  to: s.date('Last day (ledger date, inclusive).'),
});
type LiabilitiesInput = InferShape<typeof liabilitiesInput.shape>;

export const getPayrollLiabilitiesTool: ReadTool = {
  name: 'get_payroll_liabilities',
  kind: 'read',
  description: `United States (#103, preview): the payroll taxes owed by agency over a period (from..to, ledger dates): the IRS for Form 941 (federal income tax withheld, Social Security and Medicare, both shares), the IRS for Form 940 (FUTA), each state (unemployment and withholding) and each locality; on the US nonprofit chart there is no Form 940, and \`notes\` says why: the chart is for 501(c)(3) organizations, which owe no FUTA (another 501(c) organization isn't supported yet). For each agency and each of its accounts: \`opening\`, \`accrued\` (credits), \`paid\` (debits: deposits and corrections), \`closing\`; and \`deposits\` in the period (vouchers debiting the agency's accounts from a bank or cash account: voucher, date, amount). A debit without a bank or cash account is a correction: it lowers the liability and isn't a deposit. Amounts are decimal strings in dollars. US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); it reads the ledger only, so any year is read (no rates are needed). ${NOT_FILED}`,
  input: liabilitiesInput,
  async run(ctx, args: LiabilitiesInput) {
    await assertUs(ctx.fyo);
    if (args.to < args.from)
      throw fieldError('to', `${args.to} is before from (${args.from})`);
    // The ledger only: any year is read (core-dev's reading S3-2, lead).
    // The rates table bounds the 941 and the schedule, not this.
    return mapped('from', () =>
      usPayrollLiabilities(ctx.fyo, { from: args.from, to: args.to })
    );
  },
};

/* ------------------------------------------------------------------ */

const scheduleInput = s.object({
  year,
  quarter: s.optional(quarter),
  stated: s.optional(stated),
  asOf: s.optional(asOf),
});
type ScheduleInput = InferShape<typeof scheduleInput.shape>;

export const getDepositScheduleTool: ReadTool = {
  name: 'get_deposit_schedule',
  kind: 'read',
  description: `United States (#103, preview): Form 941's federal deposit schedule for a calendar \`year\` (Publication 15 §11), or one \`quarter\` of it. \`schedule\`: \`value\` monthly or semiweekly and \`basis\` why: \`lookback\` (taxes in the lookback period, July 1 two years back to June 30 last year: at or under $50,000 monthly, over it semiweekly; \`lookback.total\`), \`stated\` (the company's \`stated\` schedule, used only where the books don't cover the lookback; until then value is null and no due is given), or \`next-day\` (taxes reached $100,000 last year and the company became semiweekly); \`note\` says it in words. \`nextDay\`: the pay dates whose taxes reached $100,000 in a deposit period (due the next business day); \`becameSemiweekly\`: the day a monthly depositor became semiweekly for the rest of the year and the next. \`dues\`: each deposit due (\`kind\` monthly, semiweekly, next-day or with-return; \`from\`..\`to\` its pay dates; \`amount\`; \`due\`, moved past weekends and the year's legal holidays) with what cleared it (\`paid\`, \`paidOn\`) and its \`status\`: paid, late (\`daysLate\` after the due), short or unpaid (days past due as of \`asOf\`, default today), open (not yet due), none. With \`quarter\`, only that quarter's dues. \`priorQuarterZero\`: the year's quarters ("2026-Q1") whose prior quarter had no taxes, which Pacioli doesn't count as under $2,500 (if the preparer does, that quarter may be paid with the return and its late flags fall away); the year's, with or without \`quarter\`. \`notes\` (English, from core; on the US nonprofit chart the first says FUTA isn't computed, because the chart is for 501(c)(3) organizations). No penalty is computed and the accuracy-of-deposits rule isn't applied: that's the preparer's call. US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); a year the rates table lacks is refused on year (VALIDATION_ERROR, details.reason PAYROLL_YEAR_UNKNOWN). ${NOT_FILED}`,
  input: scheduleInput,
  async run(ctx, args: ScheduleInput) {
    await assertUs(ctx.fyo);
    const out = await mapped('year', () =>
      usDepositSchedule(ctx.fyo, {
        year: args.year,
        stated: args.stated ?? null,
        asOf: args.asOf,
      })
    );
    // core's field (core r101): the year's, with or without `quarter`.
    const { priorQuarterZero } = out;
    if (args.quarter === undefined)
      return { ...out, priorQuarterZero, quarter: null };
    const q = `${args.year}-Q${args.quarter}`;
    return {
      ...out,
      priorQuarterZero,
      quarter: args.quarter,
      dues: out.dues.filter((d) => d.quarter === q),
    };
  },
};

/* ------------------------------------------------------------------ */

const form941Input = s.object({
  year,
  quarter,
  stated: s.optional(stated),
  asOf: s.optional(asOf),
});
type Form941Input = InferShape<typeof form941Input.shape>;

export const getForm941Tool: ReadTool = {
  name: 'get_form_941',
  kind: 'read',
  description: `United States (#103, preview): a quarter's Form 941 from the books, by pay date (Instructions for Form 941, Rev. March 2026). \`lines\`: 1 (employees: the largest run for the quarter's third month), 2 and 5a–5d column 1 from the imported runs' basis columns, 5a–5d column 2 at the year's rates, 3 the ledger's federal income tax withheld, 5e, 6, 7 (fractions of cents: the ledger's Social Security and Medicare less 5e), 10, 12, 13 (the deposits that cleared this quarter's taxes, whenever made, plus what a deposit paid beyond them), 14 balance due, 15a overpayment; 5f, 8, 9, 11 are 0 (not in the books). \`line16\`: the box (under-2500, monthly, semiweekly) with the months' or days' liabilities (Schedule B). \`schedule\` and \`dues\`: as get_deposit_schedule gives them, for this quarter. \`ties\`: line_3 (against the runs' fit_withheld), line_7 (within 2 cents per employee per run), outside_runs (postings to the 941 accounts outside an imported run), bases (runs missing a basis column); each with ok, expected, actual, difference and a note. \`runs\`: the PayrollRun names counted. \`notes\` (English, from core). US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); a year the rates table lacks is refused on year (VALIDATION_ERROR, details.reason PAYROLL_YEAR_UNKNOWN). ${NOT_FILED}`,
  input: form941Input,
  async run(ctx, args: Form941Input) {
    await assertUs(ctx.fyo);
    return mapped('year', () =>
      usForm941Preview(ctx.fyo, {
        year: args.year,
        quarter: args.quarter,
        stated: args.stated ?? null,
        asOf: args.asOf,
      })
    );
  },
};

/* ------------------------------------------------------------------ */

const form940Input = s.object({ year, asOf: s.optional(asOf) });
type Form940Input = InferShape<typeof form940Input.shape>;

export const getForm940Tool: ReadTool = {
  name: 'get_form_940',
  kind: 'read',
  description: `United States (#103, preview): a calendar year's Form 940 (FUTA) from the books, by pay date (Instructions for Form 940 (2026)). \`applies\`: false on the US nonprofit chart, with \`lines\` null and \`notes\` saying why (the chart is for 501(c)(3) organizations, which owe no FUTA; another 501(c) organization isn't supported yet). \`lines\`: 1a (the one state) or 1b (multi-state), 2 (credit-reduction), 3 total payments (the runs' gross_pay), 4 and 5 null (they need each employee's year; 6 is 3 less 7), 7 taxable FUTA wages (the runs' futa_wages), 8 (× 0.6%), 9 and 10 0 (state unemployment tax assumed paid on time), 11 (Schedule A), 12, 13 (the deposits that cleared this year's FUTA Payable, whenever made, plus what one made by the fourth quarter's due paid beyond it), 14 balance due, 15 overpayment, 16a–16d and 17 (Part 5, by quarter of pay date, the credit reduction in the fourth; null unless line 12 is over $500, \`part5Required\`). \`scheduleA\`: each credit-reduction state's FUTA wages, reduction and amount (the year's Department of Labor list); \`unallocated\`: runs naming no state or several, whose FUTA wages aren't given one. \`quarters\`: each quarter's FUTA, what was carried in ($500 or less is carried), the deposit due (the last day of the next month, moved past weekends and legal holidays; null when carried) and its \`status\` (paid, late with daysLate, short, unpaid, open, carried) as of \`asOf\`. A quarter still owing whose deposit went to an earlier year's unpaid FUTA first (paid oldest first) has \`notes\` and \`noteCodes\` of its own (f940_deposit_to_earlier_year: amount, date, year). \`ties\`: futa_account (line 12 against FUTA Payable's postings for the year; a gap of exactly the credit reduction is named), futa_runs, outside_runs, bases, states. \`notes\` (English, from core). US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); a year the rates table lacks (2027 until Publication 15 (2027) and the Department of Labor's list are in) is refused on year (VALIDATION_ERROR, details.reason PAYROLL_YEAR_UNKNOWN), nothing guessed. ${NOT_FILED}`,
  input: form940Input,
  async run(ctx, args: Form940Input) {
    await assertUs(ctx.fyo);
    return mapped('year', () =>
      usForm940Preview(ctx.fyo, { year: args.year, asOf: args.asOf })
    );
  },
};

/* ------------------------------------------------------------------ */

const w2Input = s.object({ year });
type W2Input = InferShape<typeof w2Input.shape>;

export const getW2TotalsTool: ReadTool = {
  name: 'get_w2_totals',
  kind: 'read',
  description: `United States (#103, preview): a calendar year's W-2 and W-3 totals from the books, by pay date (General Instructions for Forms W-2 and W-3 (2026)). \`w3\`: boxes 1 (the runs' fit_wages), 2 (the ledger's federal income tax withheld), 3 and 7 (ss_wages, ss_tips), 4 (the employee Social Security account), 5 (medicare_wages), 6 (the employee Medicare account, Additional Medicare included), \`states\` (16 state wages, 17 state tax withheld) and \`localities\` (18, 19); \`c\` the number of W-2s, or null without employee totals. \`employees\`: each W-2 by anonymous employee code (never a name, address or SSN: the W-2s themselves stay with the payroll provider) with its per-employee \`checks\` (ss_wage_base, futa_wage_base, addl_medicare_wages), only when the company keeps employee totals (set_payroll_mapping keepEmployeeTotals) and only from runs imported since; null otherwise, and \`notes\` says why. \`ties\`: box_1, box_2, box_3, box_5 and box_7 against the four quarters' Form 941 lines 2, 3, 5a, 5c and 5b; box_4 and box_6 against the employee's half of lines 5a–5c column 2 (and 5d) within a cent per employee per run; box_2_runs (the ledger against the runs' fit_withheld); w2_box_1..7 (the W-2s added up against the W-3, with employee totals); each with ok, expected, actual, difference and a note. Boxes 8 to 14 aren't in the books. US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); a year the rates table lacks is refused on year (VALIDATION_ERROR, details.reason PAYROLL_YEAR_UNKNOWN), nothing guessed. ${NOT_FILED}`,
  input: w2Input,
  async run(ctx, args: W2Input) {
    await assertUs(ctx.fyo);
    return mapped('year', () => usW2Totals(ctx.fyo, { year: args.year }));
  },
};
