/**
 * Issue 241: the owner's packs, read-only. The engine is agent-tools/packs/;
 * these are the tools. Round 1: the weekly owner brief; round 2: the
 * lender and covenant pack.
 */
import { lenderPack } from '../packs/lenderPack';
import { ownerBrief } from '../packs/ownerBrief';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const briefInput = s.object({
  asOf: s.optional(
    s.date("The company date to read at (the company's today unless given).")
  ),
});

export const getOwnerBriefTool: ReadTool = {
  name: 'get_owner_brief',
  kind: 'read',
  description:
    "Issue 241: the owner's weekly brief at asOf (the company's today unless given), read-only: nothing is written. `decisions` come first, each a fixed rule naming the lines it rests on: D1 the lowest forecast week's closing cash below 0, or below the highest minimum cash the owner saved with a lender (get_covenants; then the words name it and the line `covenants.minimumCash[i]` is among its lines); D2 invoices to chase; D3 a tax payment due within 7 days; D4 open control findings; D5 approvals and batches waiting; D6 a covenant breached at its last test (the latest month end on or before asOf that is one of its test dates; the lender engine of get_lender_pack, read as at that date: \"Bank D: Minimum cash is not met at 31 Dec 2026 (actual A, required at least R).\"); when none fires, `nothingToDecide`. D1 says \"below 0\" before a saved minimum. `sections` (cash, chase, tax, findings, waiting, covenants) list line ids; `lines` hold every figure: a source line has `value` exactly as its tool gives it with `source` {tool, input, path} (repeat the call to check it) and `detail` from `source.detailPath`; a derived line has `formula` {op: sum, difference, minEarliest or count, sentence} and `inputs` (line ids); an unavailable line has `reason` NOT_BUILT (with `issue`), REFUSED (with the source's `code`), UNKNOWN (with `fact`) or NOT_IN_COPY, and nothing stands in for it. Sources: get_cash_forecast (13 weeks, due dates: cash now, each week's closing cash, the lowest week), get_finance_kpis (3 months: runway), get_chase_list (3), get_tax_calendar (Vietnam, the United States and Singapore; elsewhere NOT_BUILT), get_control_findings (open, the 365 days ending asOf: a line per rule, up to 3 named), list_approvals and list_batch_approvals (pending, up to 1000: a full list reads \"at least\"). cash.spendable is get_tax_calendar's spendable block (spendable.spendable; detail: cash, total, dueWithin30, unknown; read without the owner's facts, its sentence says how many tax items can't be sized and that it may be lower by them). `covenants`: each saved covenant at its last test (lender, lastTest, status, its lines); the covenants section adds `covenants.breached` and minimum cash breached ahead (`covenants.ahead[i]` and its shortfall, from the brief's own forecast). `unknowns` (what we don't know): every unavailable line, the sources' own cannotKnow quoted with their path, and the pack's limits. Each line's `sentence` (en, vi) is the owner's words, the only place a figure is grouped: say it. Refused: NO_FISCAL_YEAR.",
  input: briefInput,
  async run(ctx, args: InferShape<typeof briefInput.shape>) {
    return ownerBrief(ctx, args);
  },
};

const lenderInput = s.object({
  testDate: s.date(
    'The test date: a month end. Covenants due that day are tested; the others are shown with their next test.'
  ),
  lender: s.optional(
    s.string({
      min: 1,
      description:
        'One lender, as saved (get_covenants); every lender with a saved set unless given.',
    })
  ),
});

export const getLenderPackTool: ReadTool = {
  name: 'get_lender_pack',
  kind: 'read',
  description:
    "Issue 241 round 2: the lender and covenant pack at testDate (a month end), read-only: nothing is written. `measures` (line ids) are the company's current ratio, quick ratio, debt to equity and cash at testDate, shown whether a covenant or not: each ratio is a derived line, `op: 'ratio'` (6 places, half away from zero), over its amounts. `lenders[]`, one per saved set (get_covenants; `lender` picks one): `actionId` (the set's version), `leaves` (the accounts used, groups opened, defaults included), `dscr` and `projectedDscr` (EBITDA ÷ debt service over the 12 months ending testDate; projected: ÷ the owner's stated next-12-months amount), `leftOut` (Opening and Closing Entries left out of principal repaid), `breachAhead` (minimum cash: the first 13-week forecast row below it, and the shortfall), and `covenants[]`: {measure, comparator, threshold (line), due, nextTest, status met | breached | unknown (null when not due), compares [amount line, what it needs line] (decided on amounts: t × the base, never a rounded ratio; inclusive), exact (6 places), shown (2 places, or 6 when 2 would hide the side), headroom {percent line, amounts (lines: what could fall or rise, or the shortfall)}, unknownBecause, sentence}. Principal repaid is per document: max(0, min(debit − credit on the loan accounts, credit − debit on the forecast's cash accounts)), each amount a get_general_ledger line. EBITDA = net profit + interest + income tax + depreciation (and amortisation), named accounts or the defaults (type Tax, or 821 in Vietnam; type Depreciation, or 214 by the pairing rule in Vietnam); a default finding nothing is UNKNOWN, never 0. Fewer than 12 months of books: the DSCR says so and its covenant is unknown. `statements` (line ids), `basis`, `lines` (as get_owner_brief's: source lines with {tool, input, path}, derived lines with formula and inputs, unavailable lines with reason and no figure), `unknowns` (unavailable lines, the forecast's cannotKnow quoted, the pack's limits: quick assets keep prepaid expenses, EBITDA is not SBA-adjusted, ratios can't be projected, Vietnam's long-term loans on the short-term line, capital or reserves kept under Liabilities (#243), unaudited, whether the month is closed). Refused: NO_FISCAL_YEAR, TEST_DATE_NOT_MONTH_END, NOT_FOUND (a lender with no saved set).",
  input: lenderInput,
  async run(ctx, args: InferShape<typeof lenderInput.shape>) {
    return lenderPack(ctx, args);
  },
};
