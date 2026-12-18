/**
 * Issue 232 (FP&A phase 1): read-only key figures and, next round, a
 * rolling cash forecast. The engine is agent-tools/finance/; these are the
 * tools. Also at POST /api/agent-tools/finance/kpis.
 */
import { DEFAULT_MONTHS, financeKpis, MAX_MONTHS } from '../finance/kpis';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const kpiInput = s.object({
  asOf: s.date(
    'The day to read at. The window is the whole calendar months ending at the last month-end on or before it.'
  ),
  months: s.optional(
    s.int({
      min: 1,
      max: MAX_MONTHS,
      description: `How many whole months the window holds (${DEFAULT_MONTHS} unless given).`,
    })
  ),
});

export const getFinanceKpisTool: ReadTool = {
  name: 'get_finance_kpis',
  kind: 'read',
  description: `Issue 232: the company's key figures over a window of whole calendar months (\`months\`, ${DEFAULT_MONTHS} unless given, 1–${MAX_MONTHS}, ending at the last month-end on or before asOf), each with its formula in words and the parts it is made of, so it can be checked by hand. Read-only: nothing is written. Amounts are exact decimal strings in the company currency (foreign balances at book value). \`burn\`: per month (\`months\`) and in total, \`grossBurn\` = cash paid out of the cash accounts (get_cash_flow_statement's), by the entries that moved it, split by section (\`paidOut\`: operating, investing, financing, unclassified, read from the accounts on each entry's other side; an income or expense account is operating); an entry pays out, or receives, only the cash it moved: what its other side settled without cash (equipment bought partly on a loan, a loan repaid out of a sale's proceeds, a fee set off) is given per month in \`nonCash\` with its \`label\`, and in total; \`netBurn\` = gross burn − cash received, leaving out financing inflows (new loans, owners' money, given as \`financingInflows\`) so a raise or a loan never lengthens the runway; each month net burn − financing inflows = the fall in cash (\`cashMoved\` negated); money moved between cash accounts (\`transfersBetweenCashAccounts\`) and the revaluation of foreign cash are no burn; each month \`ties\` when the cash the entries moved + \`revaluationOfCash\` = the cash accounts' movement. \`runway\`: cash at the window's end ÷ the average monthly net burn, in months to one decimal with \`exact\`; \`status\` "burning", "notBurning" (average net burn 0 or less: no number) or "noCash". \`operatingMargin\`: operating profit ÷ net revenue (\`value\` to 4 places, \`percent\`); Vietnam (TT133, TT99): the B02 form's line 30 ÷ line 10 (line 30 includes financial income and costs, by Vietnamese rules); elsewhere net revenue = income less what is under an "Indirect Income" group, operating profit = net revenue − every expense but income tax (account type Tax), with \`leftOut\`; \`reason\` NO_REVENUE when net revenue is 0 or less. \`workingCapital\`: current assets − current liabilities at the window's end; Vietnam: B01-DN 100 − 310 (TT99), B01b-DNN 100 − 410 (TT133), every balance on its short-term line (Pacioli keeps no term); elsewhere the accounts under the chart's "Current Assets" and "Current Liabilities" groups; a chart without them (US nonprofit, HOA) gets \`value\` null, \`reason\` NO_CURRENT_GROUPS. \`dso\` / \`dpo\`: trade receivables (payables: accounts of type Receivable, Payable) at the window's end ÷ sales (purchases) invoiced in the window, tax included, returns netted, × the window's days; \`reason\` NO_SALES / NO_PURCHASES when there were none; \`textbook\` gives net revenue and cost of sales for the version on those. Refused (BUSINESS_RULE_VIOLATION): NO_FISCAL_YEAR (no fiscal year set), TOO_FEW_MONTHS (the books start after the window's first day: \`booksStart\`, \`wholeMonths\` in the books; ask for fewer), AFTER_LAST_ENTRY (the last entry, \`lastEntryDate\`, is before the window's first day). \`window.entries\` counts the entries in the window; one with none, though the books go on after it, says so in \`window.note\`.`,
  input: kpiInput,
  async run(ctx, args: InferShape<typeof kpiInput.shape>) {
    return financeKpis(ctx, args);
  },
};
