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
import { session, t } from './session';

/** The header's back link: Reports. */
export const reportsBack = () => ({ to: '/reports', label: t('nav.reports') });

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
 */
export function wordsWithValues(
  key: string,
  params: Record<string, string>
): { text: string; value: boolean }[] {
  const marked = Object.fromEntries(
    Object.keys(params).map((k) => [k, `\u0001${k}\u0001`])
  );
  return t(key, marked)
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
