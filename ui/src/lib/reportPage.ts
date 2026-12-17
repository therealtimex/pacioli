/**
 * Task ga3 (G3 area 3, issue 146): what the Report template's pages share
 * (docs/design.md, Page templates).
 *
 * - Their header goes back to Reports, the section page that lists them.
 * - A statement with up to four figure columns stays a table at every
 *   width (`tbl tbl-statement tbl-sticky`, no card classes): its period is
 *   said once, in the column heading, not on every row (audit finding 9).
 *   Below 640 px its account column stays in view while the figures scroll
 *   in the statement's own box (styles.css). With more figure columns (by
 *   month, by cost centre, a comparison by quarter) it is cards up to
 *   639 px, each figure labelled with its column.
 * - Its StateBlock state from its read: the read's data, else its failure,
 *   else loading; with data, `empty` when the page says the period has
 *   nothing in it.
 */
import { formatDay } from './i18n';
import { useRoute } from 'vue-router';
import { backFrom } from './nav';
import { session, t } from './session';

/**
 * The header's back link: Reports, or where the page sits in an owner's
 * menu (lib/nav backFrom). Read while the page renders.
 */
export const reportsBack = () => backFrom(useRoute().path);

/** The most figure columns a statement has and stays a table on a phone. */
export const STATEMENT_TABLE_FIGURES = 4;

/** A statement table's classes for its number of figure columns. */
export function statementTableClass(figures: number): string {
  return figures > STATEMENT_TABLE_FIGURES
    ? 'tbl tbl-statement tbl-cards tbl-cards-wide tbl-sticky'
    : 'tbl tbl-statement tbl-sticky';
}

/** StateBlock's state for a report's read. */
export function reportState(
  read: { data: unknown; error: string },
  empty = false
): 'loading' | 'error' | 'empty' | 'ready' {
  if (read.data !== null && read.data !== undefined)
    return empty ? 'empty' : 'ready';
  return read.error ? 'error' : 'loading';
}

/**
 * Product/UX ga3 ask 2 (S3-1, S3-3): words with values in them, as parts,
 * so a page can keep each value (a date) whole on one line while the words
 * around it wrap. The words are the locale's own, in its order.
 *
 * Task ga8: the report pages moved to WholeText (lib/format wholeParts);
 * this stays for Connect your agent (task w1215b), whose name is plain.
 */
export function wordsWithValues(
  key: string,
  params: Record<string, string>,
  /** Task w1215b: values that are only words (a name), not kept whole. */
  plain: Record<string, string> = {}
): { text: string; value: boolean }[] {
  const marked = Object.fromEntries(
    Object.keys(params).map((k) => [k, `\u0001${k}\u0001`])
  );
  return t(key, { ...plain, ...marked })
    .split('\u0001')
    .map((s, i) =>
      i % 2
        ? // A date the language's way, as translate() writes it (Product/UX
          // ga3 ask 3 S3: Polish).
          { text: formatDay(session.lang, params[s] ?? s), value: true }
        : { text: s, value: false }
    )
    .filter((p) => p.text);
}

/** Ledger lines a page shows (the Report template's ledger, as ga2's statement). */
export const LEDGER_PAGE_SIZE = 50;

/**
 * Task ga3 (lead's OK on Q3): one page of an account's ledger, which the
 * view gives whole. Page 1 opens with the opening row; a later page with
 * Brought forward, the view's running balance (and foreign balance) on the
 * line before it. A page before the last ends with Carried forward, the
 * balance on its own last line; the last page ends with the totals and the
 * closing row. Every figure is the view's own: nothing is added up here.
 * `page` is kept within the pages there are.
 */
export function ledgerPage<
  L extends { balance: string; foreignBalance?: string | null }
>(
  lines: readonly L[],
  page: number,
  size = LEDGER_PAGE_SIZE
): {
  lines: L[];
  start: number;
  first: boolean;
  last: boolean;
  broughtForward: { balance: string; foreignBalance: string | null } | null;
  carriedForward: { balance: string; foreignBalance: string | null } | null;
} {
  const pages = Math.max(1, Math.ceil(lines.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  const shown = lines.slice(start, start + size);
  const at = (l: L) => ({
    balance: l.balance,
    foreignBalance: l.foreignBalance ?? null,
  });
  return {
    lines: shown,
    start,
    first: p === 1,
    last: p === pages,
    broughtForward: p > 1 ? at(lines[start - 1]) : null,
    carriedForward: p < pages ? at(shown[shown.length - 1]) : null,
  };
}

/** The general ledger's view refused the account: not one of the books'. */
export function isUnknownAccount(err: unknown): boolean {
  const e = err as { code?: unknown; details?: { field?: unknown } } | null;
  return !!e && e.code === 'NOT_FOUND' && e.details?.field === 'account';
}
