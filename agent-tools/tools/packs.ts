/**
 * Issue 241: the owner's packs, read-only. The engine is agent-tools/packs/;
 * these are the tools. Round 1: the weekly owner brief; round 2: the
 * lender and covenant pack; round 3: the month-end board summary.
 */
import { createHash } from 'crypto';
import { companyTodaySync } from 'models/companyTimeZone';
import { PERIOD } from '../budgets/budgets';
import { cooperativeStatementNote } from '../cooperativeStatements';
import { fieldError } from '../errors';
import { taxIdLabel } from '../print/language';
import { packPrintModel, renderPack } from '../print/packPdf';
import { boardSummary } from '../packs/boardSummary';
import { lenderPack } from '../packs/lenderPack';
import { ownerBrief } from '../packs/ownerBrief';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { copyFileName } from '../print/copyStamp';
import { printOptions } from './print';

const briefInput = s.object({
  asOf: s.optional(
    s.date("The company date to read at (the company's today unless given).")
  ),
});

export const getOwnerBriefTool: ReadTool = {
  name: 'get_owner_brief',
  kind: 'read',
  description:
    "Issue 241: the owner's weekly brief at asOf (the company's today unless given), read-only: nothing is written. `decisions` come first, each a fixed rule naming the lines it rests on: D1 the lowest forecast week's closing cash below 0, or below the highest minimum cash the owner saved with a lender (get_covenants; then the words name it and the line `covenants.minimumCash[i]` is among its lines); D2 invoices to chase; D3 a tax payment due within 7 days; D4 open control findings; D5 approvals and batches waiting; D6 a covenant breached at its last test (the latest month end on or before asOf that is one of its test dates; the lender engine of get_lender_pack, read as at that date: \"Bank D: Minimum cash is not met at 31 Dec 2026 (actual A, required at least R).\"); when none fires, `nothingToDecide`. D1 says \"below 0\" before a saved minimum. `sections` (cash, chase, tax, findings, waiting, covenants) list line ids; `lines` hold every figure: a source line has `value` exactly as its tool gives it with `source` {tool, input, path} (repeat the call to check it) and `detail` from `source.detailPath`; a derived line has `formula` {op: sum, difference, minEarliest or count, sentence} and `inputs` (line ids); an unavailable line has `reason` NOT_BUILT (with `issue`), REFUSED (with the source's `code`), UNKNOWN (with `fact`) or NOT_IN_COPY, and nothing stands in for it. Sources: get_cash_forecast (13 weeks, due dates: cash now, each week's closing cash, the lowest week), get_finance_kpis (3 months: runway), get_chase_list (3), get_tax_calendar (Vietnam, the United States and Singapore; elsewhere NOT_BUILT), get_control_findings (open, the 365 days ending asOf: a line per rule, up to 3 named), list_approvals and list_batch_approvals (pending, up to 1000: a full list reads \"at least\"). cash.spendable is get_tax_calendar's spendable block (spendable.spendable; detail: cash, total, dueWithin30, unknown; read without the owner's facts, its sentence says how many tax items can't be sized and that it may be lower by them; UNKNOWN on books in another currency while tax in đồng is open or not known). `covenants`: each saved covenant at its last test (lender, lastTest, status, its lines); the covenants section adds `covenants.breached` and minimum cash breached ahead (`covenants.ahead[i]` and its shortfall, from the brief's own forecast). `unknowns` (what we don't know): every unavailable line, the sources' own cannotKnow quoted with their path, and the pack's limits. Each line's `sentence` (en, vi) is the owner's words, the only place a figure is grouped: say it. Refused: NO_FISCAL_YEAR.",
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

const boardInput = s.object({
  month: s.string({
    min: 7,
    max: 7,
    pattern: PERIOD,
    patternHint: 'must be a month, YYYY-MM',
    description: 'The month, YYYY-MM.',
  }),
});

export const getBoardSummaryTool: ReadTool = {
  name: 'get_board_summary',
  kind: 'read',
  description:
    "Issue 241 round 3: the month-end board summary for `month` (YYYY-MM), read-only: nothing is written. `headline`: at most 5 sentences, each {rule, lines, sentence}, chosen by rule: 1 the month's and the year to date's net profit, 2 the cash bridge's own sentence, 3 the largest change worth explaining, 4 a covenant not met at the month end (else minimum cash breached ahead), 5 the month not closed (with its drafts). `sections` (line ids): results (get_profit_and_loss for the month and the fiscal year to date, periodicity none: income, expense, net profit); budget (get_budget_variance with ytd, the budget in force: `budget.version` and, for the Income and Expense roots, the month's and the year to date's budget, actual, variance and percent with favourable; refused, one REFUSED line); bridge (get_cash_bridge for the month: `bridge.netChange` says the bridge's sentence, then its start and steps); changes (explain_change against the month before for every P&L group below the roots: those worthExplaining, largest first, at one level of the account tree (a group inside one already shown, or holding one, is explained there and left out), each `changes[j].change` saying explain_change's sentence and its top 3 drivers); figures (get_finance_kpis, 3 months to the month end: operating margin, runway, DSO, DPO, DIO, CCC; a figure the source leaves null is REFUSED with its reason as the code, `source.path` naming it); balance (get_balance_sheet at the month end: totals and balanced); covenants (every saved set by the lender engine of get_lender_pack at the month end: thresholds, compares, values, headroom and minimum cash breached ahead; `covenants` holds the lenders); close (get_period_close_check for the month: ready, drafts, lock date, open control findings; the controls review sign-off NOT_BUILT until #237); ahead (tax due within 30 days of the month end, as get_owner_brief; the 13-week forecast's lowest week). `basis` (the dates, closed or not, unaudited), `lines` and `unknowns` as get_owner_brief's. Refused: NO_FISCAL_YEAR; a month that is not YYYY-MM.",
  input: boardInput,
  async run(ctx, args: InferShape<typeof boardInput.shape>) {
    return boardSummary(ctx, args);
  },
};

const printInput = s.object({
  pack: s.enum(
    ['brief', 'board', 'lender'] as const,
    'brief (get_owner_brief), board (get_board_summary) or lender (get_lender_pack).'
  ),
  asOf: briefInput.shape.asOf,
  month: s.optional(boardInput.shape.month),
  testDate: s.optional(lenderInput.shape.testDate),
  lender: lenderInput.shape.lender,
  language: s.optional(
    s.enum(
      ['en', 'vi'] as const,
      "The page's language: vi for a Vietnamese company, else en, unless given. A Vietnamese lender pack in vi has en beneath."
    )
  ),
});

export const printPackTool: ReadTool = {
  name: 'print_pack',
  kind: 'read',
  description:
    "Issue 241 round 3: an owner's pack as a PDF on A4, read-only: nothing is written or stored. `pack`: brief (asOf, as get_owner_brief: one page), board (month, as get_board_summary: the summary, then an appendix with what we don't know and where each figure comes from) or lender (testDate and lender, as get_lender_pack: the ratios and each lender's covenants, then the statements). The page says what the answer says: each line's sentence, or, in a table, its `label` and value (results, budget, the cash bridge, covenants, ratios to 2 places, the chase list); a covenant not met in bold with NOT MET in its own column; a line not available says so in words, without codes or issue numbers; a heading keeps its section on one page. The board's appendix says where each section's figures come from in words (the report paths stay in the answer). On every page a header (the company, its tax id under its country's label, the currency, the period or test date, prepared on the company's today, unaudited) and a footer (the page number). `language`: en or vi (packs speak these two; default vi for a Vietnamese company, else en); a Vietnamese lender pack in vi has en beneath. CreationDate and ModDate are the pack's own date, so the same pack on the same day gives the same bytes (the header's \"prepared on\" is the company's today). Returns pdfBase64 with fileName, contentType, bytes, pages, sha256 and fonts, and the language. Refused: the pack's own refusals; month missing for board, testDate missing for lender (VALIDATION_ERROR); FONT_MISSING for text the fonts cannot draw.",
  input: printInput,
  async run(ctx, args: InferShape<typeof printInput.shape>) {
    const { fyo } = ctx;
    let answer: Awaited<ReturnType<typeof ownerBrief>> &
      Record<string, unknown>;
    if (args.pack === 'board') {
      if (!args.month)
        throw fieldError('month', 'is required to print the board summary');
      answer = (await boardSummary(ctx, { month: args.month })) as never;
    } else if (args.pack === 'lender') {
      if (!args.testDate)
        throw fieldError('testDate', 'is required to print the lender pack');
      answer = (await lenderPack(ctx, {
        testDate: args.testDate,
        lender: args.lender,
      })) as never;
      // Issue 269: a cooperative's statements, on the paper too.
      answer.cooperativeStatements = await cooperativeStatementNote(
        fyo,
        args.testDate
      );
    } else answer = await ownerBrief(ctx, { asOf: args.asOf });
    const language = args.language ?? (answer.country === 'vn' ? 'vi' : 'en');
    const taxId =
      (fyo.singles.AccountingSettings?.gstin as string | undefined) ||
      (fyo.singles.AccountingSettings?.taxId as string | undefined) ||
      null;
    const model = packPrintModel(args.pack, answer as never, {
      language,
      taxIdLabel: taxIdLabel(answer.country, language),
      taxId,
      today: companyTodaySync(fyo),
    });
    const made = await printOptions(fyo);
    const rendered = await renderPack(model, made);
    const buffer = Buffer.from(rendered.bytes);
    return {
      fileName: copyFileName(made.copy, model.fileName),
      contentType: 'application/pdf',
      bytes: buffer.length,
      pages: rendered.pages,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      fonts: rendered.fonts,
      language,
      pdfBase64: buffer.toString('base64'),
    };
  },
};
