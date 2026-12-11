/**
 * Pacioli (#89): a reporting pack's words for the statements, in one place.
 *
 * A company set up with the US nonprofit chart (`chartOfAccounts:
 * "us-nonprofit"`) has `AccountingSettings.reportingPack = "us-nonprofit"`;
 * #104: the homeowners' association chart has "us-hoa", whose words come
 * with its funds (P1): until then its statements read as a company with no
 * pack.
 * The pack changes the chart and the words, never the rows or the figures
 * (the classification decides those): the Profit and Loss is the Statement
 * of Activities, the Balance Sheet the Statement of Financial Position, net
 * profit the change in net assets, equity net assets (FASB ASC 958).
 *
 * Every statement text the tools give (titles, total rows, line, row and
 * column labels, CSV cells) goes through `packText`; a company with no pack
 * gets the text unchanged, byte for byte. The JSON keys and enum codes stay
 * the same for every company (lead, PLAN-v1 Q1); in a CSV, which an owner
 * opens as a sheet, the codes in the section/row/column cells go through
 * `packCode`.
 *
 * #90 (donor restrictions) keys on `netAssetClass`: the net asset class of
 * an equity account of the pack's chart (3100 and 3200, and accounts under
 * them).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export const US_NONPROFIT = 'us-nonprofit';
/**
 * #104 P0: the US homeowners' and condo associations' chart
 * (fixtures/verified/us-hoa.json). It is numbered as the nonprofit chart
 * is wherever code reads a number (cash 10xx, receivables 11xx, property
 * 15xx and 159x, payroll 22xx, the result 3100, 6200 and 69xx), so those
 * rules serve both (`usNumberedPack`); what a nonprofit means by its
 * numbers (donor restrictions, no FUTA, Form 990, the net asset words)
 * stays the nonprofit's alone.
 */
export const US_HOA = 'us-hoa';
export type ReportingPack = typeof US_NONPROFIT | typeof US_HOA;

/** The company's reporting pack, or null (every company set up before #89). */
export async function reportingPack(fyo: Fyo): Promise<ReportingPack | null> {
  const value = await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'reportingPack'
  );
  return value === US_NONPROFIT || value === US_HOA ? value : null;
}

/**
 * #104 P0: a pack whose chart is numbered as the US nonprofit chart is,
 * so the rules that read numbers (classification, the year's result in
 * 3100, card clearing, payroll's 22xx, the till's 6970) apply to it.
 */
export const usNumberedPack = (
  pack: ReportingPack | null
): pack is ReportingPack => pack === US_NONPROFIT || pack === US_HOA;

/** The statements, by the name the tools give them for a company. */
export const STATEMENT_TITLES = {
  profitAndLoss: 'Profit and Loss',
  balanceSheet: 'Balance Sheet',
  cashFlow: 'Cash Flow Statement',
  changesInEquity: 'Statement of Changes in Equity',
} as const;
export type StatementKind = keyof typeof STATEMENT_TITLES;

/** Generic text → the US nonprofit pack's. */
const US_NONPROFIT_TEXT: Record<string, string> = {
  // Statement names.
  'Profit and Loss': 'Statement of Activities',
  'Balance Sheet': 'Statement of Financial Position',
  'Cash Flow Statement': 'Statement of Cash Flows',
  'Statement of Changes in Equity': 'Statement of Changes in Net Assets',
  // Profit and loss and balance sheet totals (tools/statements.ts CSV).
  'Net Profit': 'Change in net assets',
  'Profit Brought Forward': 'Change in net assets brought forward',
  'Profit for the Period': 'Change in net assets for the period',
  'Total Equity': 'Total net assets',
  // #89 v2 (Product/UX S4 1).
  'Total Income': 'Total revenue and support',
  'Total Expense': 'Total expenses',
  'Total Liability and Equity': 'Total liabilities and net assets',
  // Cash flow (tools/cashFlowEquity.ts, models/statements/classification.ts).
  'Net profit': 'Change in net assets',
  // #89 v2 (Product/UX S3 3): no owners. Shown only when not zero (an
  // equity account classified so), on changes in net assets and cash flow.
  'Owner contributions': 'Entries made directly to net assets: increases',
  'Draws and dividends paid': 'Entries made directly to net assets: decreases',
  'Other equity movements': 'Other net asset movements',
  // Changes in equity: columns (Q3) and rows
  // (reports/statements/changesInEquity.ts).
  'Retained earnings': 'Without donor restrictions',
  'Other equity': 'With donor restrictions',
  Capital: 'Contributed net assets',
  'Additional paid-in capital': 'Other contributed net assets',
  'Profit not yet closed': 'Change in net assets not yet closed',
  'Profit for the period': 'Change in net assets',
  'Draws and dividends': 'Entries made directly to net assets: decreases',
  'Profit closed to equity': 'Closed to net assets without donor restrictions',
};

/** Generic codes → the pack's, for CSV cells only. */
const US_NONPROFIT_CODES: Record<string, string> = {
  netProfit: 'changeInNetAssets',
  equity: 'netAssets',
  profit: 'changeInNetAssets',
  profitClosed: 'changeClosed',
  unclosedProfit: 'changeNotYetClosed',
  retainedEarnings: 'withoutDonorRestrictions',
  otherEquity: 'withDonorRestrictions',
  capital: 'contributedNetAssets',
  sharePremium: 'otherContributedNetAssets',
  ownerContributions: 'contributionsToNetAssets',
  disposalGainLoss: 'disposalGainOrDeficit',
};

/** A statement text as the company's pack words it. */
export function packText(pack: ReportingPack | null, text: string): string {
  return pack === US_NONPROFIT ? US_NONPROFIT_TEXT[text] ?? text : text;
}

/** A code in a CSV cell as the company's pack words it. */
export function packCode(pack: ReportingPack | null, code: string): string {
  return pack === US_NONPROFIT ? US_NONPROFIT_CODES[code] ?? code : code;
}

/** A statement's name for the company. */
export function statementTitle(
  pack: ReportingPack | null,
  kind: StatementKind
): string {
  return packText(pack, STATEMENT_TITLES[kind]);
}

/**
 * #89 v2 (Product/UX S3 3): the columns of changes in net assets for a
 * pack company: without donor restrictions before with (US practice),
 * the others after them in their order. No pack: as given.
 */
export function packEquityColumns<C extends string>(
  pack: ReportingPack | null,
  columns: C[]
): C[] {
  if (pack !== US_NONPROFIT) return columns;
  const first = ['retainedEarnings', 'otherEquity'].filter((c) =>
    columns.includes(c as C)
  ) as C[];
  return [...first, ...columns.filter((c) => !first.includes(c))];
}

/** The owner rows of changes in equity, which a nonprofit has none of. */
const OWNER_ROWS = ['contributions', 'distributions'];

/**
 * #89 v2 (Product/UX S3 3): the rows of changes in net assets for a pack
 * company: contributions and distributions only when one of their amounts
 * is not zero, in this period or the comparison (so both tables have the
 * same rows). No pack: every row.
 */
export function packEquityRows<
  R extends { row: string; amounts: Record<string, string>; total: string }
>(pack: ReportingPack | null, rows: R[], comparison: R[]): R[] {
  if (pack !== US_NONPROFIT) return rows;
  const nonZero = (r: R) =>
    [r.total, ...Object.values(r.amounts)].some((v) => Number(v) !== 0);
  const shown = new Set(
    [...rows, ...comparison]
      .filter((r) => OWNER_ROWS.includes(r.row) && nonZero(r))
      .map((r) => r.row)
  );
  return rows.filter((r) => !OWNER_ROWS.includes(r.row) || shown.has(r.row));
}

/** The pack's chart: where the year's result goes on a year-end close. */
export const US_NONPROFIT_ACCOUNTS = {
  withoutDonorRestrictions: '3100',
  withDonorRestrictions: '3200',
} as const;

export type NetAssetClass = keyof typeof US_NONPROFIT_ACCOUNTS;

/** #104 P0: the homeowners' association chart's fund balances, by number. */
export const US_HOA_ACCOUNTS = {
  operatingFundBalance: '3100',
  reserveFundBalance: '3200',
} as const;

/**
 * #90: the pack's *Net assets released from restrictions* (4800, income).
 * A release is Dr 4800 naming the restriction / Cr 4800 naming none: the
 * with column falls and the without column rises by the same amount, 0 in
 * the total (ASC 958). An account under it (48xx) counts too.
 */
export const US_NONPROFIT_RELEASE_ACCOUNT = '4800';

/** #90's seam: the net asset class an account number falls in, or null. */
export function netAssetClass(
  accountNumber: string | null
): NetAssetClass | null {
  if (!accountNumber) return null;
  if (accountNumber.startsWith('31')) return 'withoutDonorRestrictions';
  if (accountNumber.startsWith('32')) return 'withDonorRestrictions';
  return null;
}

/** The pack's head fields of a statement answer; none for a company without one. */
export function packHead(
  pack: ReportingPack | null,
  kind: StatementKind
): { title?: string; reportingPack?: ReportingPack } {
  return pack ? { title: statementTitle(pack, kind), reportingPack: pack } : {};
}
