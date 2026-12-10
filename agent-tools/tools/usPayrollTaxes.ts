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
 *   (`usForm941Preview`).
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
import { usForm941Preview } from 'models/payroll/us/form941';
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
  description: `United States (#103, preview): the payroll taxes owed by agency over a period (from..to, ledger dates): the IRS for Form 941 (federal income tax withheld, Social Security and Medicare, both shares), the IRS for Form 940 (FUTA), each state (unemployment and withholding) and each locality. For each agency and each of its accounts: \`opening\`, \`accrued\` (credits), \`paid\` (debits: deposits and corrections), \`closing\`; and \`deposits\` in the period (vouchers debiting the agency's accounts from a bank or cash account: voucher, date, amount). A debit without a bank or cash account is a correction: it lowers the liability and isn't a deposit. Amounts are decimal strings in dollars. US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); it reads the ledger only, so any year is read (no rates are needed). ${NOT_FILED}`,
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

/**
 * The quarters core's $2,500 note names ("2026-Q1: the prior quarter
 * (2025-Q4) had no taxes. ..."), as a field the page says in its own
 * words. Core gives this only as a note (liabilities.ts); a field from
 * core is a follow-up (task 103p v2), and the spec pins the note's shape.
 */
function priorQuarterZeroOf(notes: string[]): string[] {
  return notes
    .map(
      (n) =>
        /^(\d{4}-Q[1-4]): the prior quarter \(\d{4}-Q[1-4]\) had no taxes\./.exec(
          n
        )?.[1]
    )
    .filter((q): q is string => !!q);
}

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
  description: `United States (#103, preview): Form 941's federal deposit schedule for a calendar \`year\` (Publication 15 §11), or one \`quarter\` of it. \`schedule\`: \`value\` monthly or semiweekly and \`basis\` why: \`lookback\` (taxes in the lookback period, July 1 two years back to June 30 last year: at or under $50,000 monthly, over it semiweekly; \`lookback.total\`), \`stated\` (the company's \`stated\` schedule, used only where the books don't cover the lookback; until then value is null and no due is given), or \`next-day\` (taxes reached $100,000 last year and the company became semiweekly); \`note\` says it in words. \`nextDay\`: the pay dates whose taxes reached $100,000 in a deposit period (due the next business day); \`becameSemiweekly\`: the day a monthly depositor became semiweekly for the rest of the year and the next. \`dues\`: each deposit due (\`kind\` monthly, semiweekly, next-day or with-return; \`from\`..\`to\` its pay dates; \`amount\`; \`due\`, moved past weekends and the year's legal holidays) with what cleared it (\`paid\`, \`paidOn\`) and its \`status\`: paid, late (\`daysLate\` after the due), short or unpaid (days past due as of \`asOf\`, default today), open (not yet due), none. With \`quarter\`, only that quarter's dues. \`priorQuarterZero\`: the year's quarters ("2026-Q1") whose prior quarter had no taxes, which Pacioli doesn't count as under $2,500 (if the preparer does, that quarter may be paid with the return and its late flags fall away); the year's, with or without \`quarter\`. \`notes\` (English, from core). No penalty is computed and the accuracy-of-deposits rule isn't applied: that's the preparer's call. US companies only (BUSINESS_RULE_VIOLATION, details.reason PAYROLL_NOT_US); a year the rates table lacks is refused on year (VALIDATION_ERROR, details.reason PAYROLL_YEAR_UNKNOWN). ${NOT_FILED}`,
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
    const priorQuarterZero = priorQuarterZeroOf(out.notes);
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
