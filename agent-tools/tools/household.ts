/**
 * #112 part 1 (task 112): a Vietnamese household business's threshold and
 * tax status, for agents (read-only). The owner sets the tax status on the
 * approver surface; no agent tool does (agent-tools/household.ts).
 */
import { companyToday } from 'models/companyTimeZone';
import {
  householdThreshold,
  householdTaxStatusOn,
  HOUSEHOLD_TAX_STATUS_WORDS,
  requireHousehold,
} from '../household';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const asOfInput = s.object({
  asOf: s.optional(
    s.date("The day (YYYY-MM-DD); default: the company's today.")
  ),
});
type AsOfArgs = InferShape<typeof asOfInput.shape>;

export const getHouseholdThresholdTool: ReadTool = {
  name: 'get_household_threshold',
  kind: 'read',
  description:
    "A Vietnamese household business's (organizationType household, #112) revenue for the calendar year to date (`asOf`, default today) against the revenue threshold: `revenueToDate` (the revenue accounts' 511 credits − debits, a return reducing it), `threshold` (in force on the day, with its basis and source: 1 billion đồng, Decree 141/2026 Art. 1(1), from 1 January 2026) and the dated `table` (500 million, Decree 68/2026 as issued, replaced), `remaining`, `percentOfThreshold`, `status`: under; near (from `nearAt`, 80 % of it: Pacioli's own warning, said in `rule`); crossed (`crossedOn`: the first day the cumulative revenue was over it, strictly); overAllYear (last year's revenue, `priorYear`, was over it). `duty`: whether the e-invoice duty applies (crossed or overAllYear), in words (en, vi, pl): coded e-invoices or e-invoices from a connected cash register, the location's code, and registering within 30 days after the tax period in which it passed (Decree 141 Art. 1(2); no date worked out: the tax period is Decree 68/2026's, not read). `months`: revenue and its running total by month. A year the table is not checked for (before 2026, after 2026) is refused; so is a company that is not a household. Read-only preview: no tax amounts.",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    return householdThreshold(
      ctx.fyo,
      args.asOf ?? (await companyToday(ctx.fyo))
    );
  },
};

export const getHouseholdTaxStatusTool: ReadTool = {
  name: 'get_household_tax_status',
  kind: 'read',
  description:
    "A Vietnamese household business's tax status (#112) on a day (`asOf`, default today): `status` (notSubject: no VAT or PIT, book S1a-HKD; revenuePercent: VAT and PIT as a % of revenue, S2a-HKD; taxableIncome: VAT as a % of revenue and PIT on taxable income, S2b-HKD, S2c-HKD, S2d-HKD and S2e-HKD; null: not set; a household with other taxes keeps S3a-HKD too, whatever its status), from `effectiveFrom`, with its words and books, and `history`: every row the owner recorded (status, effectiveFrom, approverId, reason, actionId), none overwritten; a change mid-year takes effect from its own date. Only the owner sets it, on the approver surface (POST /api/approvals/settings householdTaxStatus); no agent tool does. Refused for a company that is not a household.",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    await requireHousehold(ctx.fyo);
    const asOf = args.asOf ?? (await companyToday(ctx.fyo));
    const { inForce, history } = await householdTaxStatusOn(ctx.fyo, asOf);
    return {
      asOf,
      status: inForce?.status ?? null,
      effectiveFrom: inForce?.effectiveFrom ?? null,
      words: inForce ? HOUSEHOLD_TAX_STATUS_WORDS[inForce.status] : null,
      history,
    };
  },
};
