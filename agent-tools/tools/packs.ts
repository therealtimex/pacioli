/**
 * Issue 241: the owner's packs, read-only. The engine is agent-tools/packs/;
 * these are the tools. Round 1: the weekly owner brief.
 */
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
    "Issue 241: the owner's weekly brief at asOf (the company's today unless given), read-only: nothing is written. `decisions` come first, each a fixed rule naming the lines it rests on: D1 the lowest forecast week's closing cash below 0, or below the highest minimum cash the owner saved with a lender (get_covenants; then the words name it and the line `covenants.minimumCash[i]` is among its lines); D2 invoices to chase; D3 a tax payment due within 7 days; D4 open control findings; D5 approvals and batches waiting; when none fires, `nothingToDecide`. `sections` (cash, chase, tax, findings, waiting, covenants) list line ids; `lines` hold every figure: a source line has `value` exactly as its tool gives it with `source` {tool, input, path} (repeat the call to check it) and `detail` from `source.detailPath`; a derived line has `formula` {op: sum, difference, minEarliest or count, sentence} and `inputs` (line ids); an unavailable line has `reason` NOT_BUILT (with `issue`), REFUSED (with the source's `code`), UNKNOWN (with `fact`) or NOT_IN_COPY, and nothing stands in for it. Sources: get_cash_forecast (13 weeks, due dates: cash now, each week's closing cash, the lowest week), get_finance_kpis (3 months: runway), get_chase_list (3), get_tax_calendar (Vietnam, the United States and Singapore; elsewhere NOT_BUILT), get_control_findings (open, the 365 days ending asOf: a line per rule, up to 3 named), list_approvals and list_batch_approvals (pending, up to 1000: a full list reads \"at least\"). Not built yet: covenants (#241 round 2). cash.spendable is get_tax_calendar's spendable block (spendable.spendable; detail: cash, total, dueWithin30). `unknowns` (what we don't know): every unavailable line, the sources' own cannotKnow quoted with their path, and the pack's limits. Each line's `sentence` (en, vi) is the owner's words, the only place a figure is grouped: say it. Refused: NO_FISCAL_YEAR.",
  input: briefInput,
  async run(ctx, args: InferShape<typeof briefInput.shape>) {
    return ownerBrief(ctx, args);
  },
};
