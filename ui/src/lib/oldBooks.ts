/**
 * Issue 309: comparisons with the old trial balance, as
 * `GET /api/view/old-books` gives them (agent-tools/oldBooks). Amounts are
 * exact decimal text, debit positive.
 */
export type OldBooksOutcome =
  | 'MATCHES'
  | 'MATCHES_APART_FROM_ROUNDING'
  | 'DOES_NOT_MATCH';
export interface OldBooksHead {
  comparison: string;
  day: string;
  comparedAt: string;
  comparedBy: string;
  fileName: string;
  outcome: OldBooksOutcome;
  changedSince: ('posted' | 'cancelled' | 'accounts' | 'other')[];
}
export interface OldBooksLine {
  code: string;
  name: string;
  old: string | null;
  pacioli: string | null;
  difference: string;
  ofItRounding: string;
  unexplained: string;
  agreesWithin: string | null;
}
type Part = 'opening' | 'period' | 'closing';
export type OldFileProblem =
  | { kind: 'unreadable'; row: number; code: string }
  | { kind: 'twice'; code: string; rows: number[] }
  | { kind: 'row'; row: number; code: string; by: string }
  | { kind: 'parent'; code: string; part: Part; by: string }
  | { kind: 'sides'; part: Part; by: string }
  | { kind: 'left out'; row: number; text: string };
export interface OldBooksComparison extends OldBooksHead {
  file: { name: string; sha256: string; givenBy: string; isKept: boolean };
  heading: string[];
  fileTotals: { closingDebit: string; closingCredit: string };
  fileProblems: OldFileProblem[];
  fileRounding: OldFileProblem[];
  differences: OldBooksLine[];
  rounded: OldBooksLine[];
  columnsReversed: boolean;
  lastYearsResultMoved: string | null;
  bothSides: { code: string; debit: string; credit: string }[];
  notClosed: string[];
  isYearStart: boolean;
  otherCodes: { from: string; to: string; amount: string | null }[];
  openingDrafts: string[];
  postedBefore: { rows: number; first: string } | null;
  foreign: {
    compared: {
      code: string;
      currency: string;
      old: string;
      pacioli: string;
      difference: string;
    }[];
    notCompared: { code: string; currency: string; pacioli: string }[];
  };
}
export interface OldBooks {
  comparison: OldBooksComparison | null;
  comparisons: OldBooksHead[];
}

export const NOT_PROVEN = [
  'oldBooks',
  'parties',
  'openInvoices',
  'stockAndAssets',
  'loans',
  'foreign',
  'bankAndReturns',
] as const;
/** Rows of a list before the rest is only counted. */
export const SHOWN = 100;

type Words = (key: string, params?: Record<string, string | number>) => string;
const absolute = (n: string) => (n.startsWith('-') ? n.slice(1) : n);

/** What is wrong in the file, one sentence each. */
export function problemWords(
  p: OldFileProblem,
  t: Words,
  amount: (n: string) => string
): string {
  if (p.kind === 'unreadable')
    return t('oldBooks.problem.unreadable', { row: p.row, code: p.code });
  if (p.kind === 'twice')
    return t('oldBooks.problem.twice', {
      code: p.code,
      rows: p.rows.join(', '),
    });
  if (p.kind === 'left out')
    return t('oldBooks.problem.leftOut', { row: p.row, text: p.text });
  const by = amount(absolute(p.by));
  if (p.kind === 'row')
    return t('oldBooks.problem.row', { row: p.row, code: p.code, amount: by });
  const part = t(`oldBooks.part.${p.part}`);
  if (p.kind === 'parent')
    return t('oldBooks.problem.parent', { code: p.code, part, amount: by });
  return t(
    p.by.startsWith('-')
      ? 'oldBooks.problem.moreCredit'
      : 'oldBooks.problem.moreDebit',
    { part, amount: by }
  );
}

const REFUSED = [
  'FILE_MISSING',
  'OPENING_NOT_POSTED',
  'NO_OPENING',
  'CODES_CHANGED',
];
/** The words for a refusal of "Compare again"; null: the usual ones. */
export function againRefusedKey(details: unknown): string | null {
  const reason = (details as { reason?: unknown } | null | undefined)?.reason;
  return typeof reason === 'string' && REFUSED.includes(reason)
    ? `oldBooks.refused.${reason}`
    : null;
}
