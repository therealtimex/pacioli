/**
 * #108: how a lines form's figures print (CSV, PDF): a line's cell in a
 * column (blank for a line with no source, or outside its onlyColumns), and
 * the columns' dates (once, when they share them: a movement table's).
 */
import type { EvaluatedForm } from './engine';

/**
 * A line's printed figure in a column: blank when it isn't filled there.
 * core2 r127: a line someone else fills says who in its first column
 * (`first`), as words, not a figure (printedWords).
 */
export function printedCell(
  l: EvaluatedForm['lines'][number],
  column: string,
  first = false
): string {
  if (l.source.kind === 'none') return first && l.fill ? l.fill.local : '';
  if (l.onlyColumns && !l.onlyColumns.includes(column as never)) return '';
  return l.amounts[column];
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

/** core2 r127: whether a printed cell holds words (printedCell's fill). */
export function printedWords(l: EvaluatedForm['lines'][number]): boolean {
  return l.source.kind === 'none' && !!l.fill;
}
