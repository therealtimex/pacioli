/**
 * #108: how a lines form's figures print (CSV, PDF): a line's cell in a
 * column (blank for a line with no source, or outside its onlyColumns), and
 * the columns' dates (once, when they share them: a movement table's).
 */
import type { EvaluatedForm } from './engine';

/** v121 (#121): an indeterminate figure's printed cell. */
export const INDETERMINATE_CELL = '—';

/**
 * A line's printed figure in a column: blank when it isn't filled there.
 * core2 r127: a line someone else fills says who in its first column
 * (`first`), as words, not a figure.
 */
export function printedCell(
  l: EvaluatedForm['lines'][number],
  column: string,
  first = false
): string {
  // #111 P1 (core2 r176b): a memo line Pacioli fills ("of which:
  // translation difference") prints its figures.
  // v121 (#121): a figure that can't be told prints as a dash, with the
  // reason in the form's words (CSV and PDF notes).
  if (l.memo) return l.amounts[column] ?? INDETERMINATE_CELL;
  if (l.source.kind === 'none') return first && l.fill ? l.fill.local : '';
  if (l.onlyColumns && !l.onlyColumns.includes(column as never)) return '';
  return l.amounts[column] ?? INDETERMINATE_CELL;
}

/** The columns' dates: once when they share them (a movement table's). */
export function formWhen(out: EvaluatedForm): string {
  const range = (c: EvaluatedForm['columns'][number]) =>
    'date' in c ? String(c.date) : `${String(c.fromDate)}..${String(c.toDate)}`;
  const ranges = new Set(out.columns.map(range));
  if (ranges.size === 1 && out.columns.length > 1) return [...ranges][0];
  return out.columns
    .map((c) => `${c.label?.local ?? c.key}: ${range(c)}`)
    .join('; ');
}
