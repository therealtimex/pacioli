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
import { t } from './session';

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
