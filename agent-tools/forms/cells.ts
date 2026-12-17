/**
 * #108: how a lines form's figures print (CSV, PDF): a line's cell in a
 * column (blank for a line with no source, or outside its onlyColumns), and
 * the columns' dates (once, when they share them: a movement table's).
 */
import type { FormColumn, FormDefinition } from 'regional/forms/types';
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

/** Issue 198: what the CSV and the PDF say of the account for loans made. */
export function loansMadeWords(
  out: Pick<EvaluatedForm, 'loansMade'>
): string[] {
  return (out.loansMade ?? []).map(({ account, counted, line, receivables }) =>
    counted
      ? `${account}: được tính là khoản cho vay, ở phải thu khác (${line}); phần dài hạn do kế toán tách / counted as loans made, under other receivables (${line}); the long-term part is for your accountant`
      : `${account}: vẫn ở đầu tư nắm giữ đến ngày đáo hạn (${line}), vì tên không nói là khoản cho vay; nếu đúng là cho vay, kế toán chuyển sang phải thu khác (${receivables}) / stays with held-to-maturity investments (${line}), because its name doesn't say it is loans; if it is, your accountant moves it to other receivables (${receivables})`
  );
}

/**
 * Task vn10 (#108): the accounts a note leaves out, each once, with its
 * balance in each column that has one: for its CSV and PDF, which don't show
 * the coverage report. Empty for a form that isn't a note.
 */
export function missingFromNote(
  def: FormDefinition,
  out: Pick<EvaluatedForm, 'leftOut'>
): { label: string; balances: Partial<Record<FormColumn, string>> }[] {
  if (!def.coverage.underRead) return [];
  const byAccount = new Map<
    string,
    { label: string; balances: Partial<Record<FormColumn, string>> }
  >();
  for (const { account, label, column, balance } of out.leftOut) {
    const of = byAccount.get(account) ?? { label, balances: {} };
    of.balances[column] = balance;
    byAccount.set(account, of);
  }
  return [...byAccount.values()].sort((a, b) => (a.label < b.label ? -1 : 1));
}
