/**
 * core2 r127 item 4 (the bookkeeper's v0.4.8 note): a line Pacioli leaves
 * empty says who fills it, in words, where its figures would be: in the
 * result (`fill`), the CSV and the PDF, so the row doesn't read 0 / 0.
 * The words follow the line's reason (B09-DNN's and B09-DN's outlines and
 * tables share these reasons); a section heading has none.
 */
import type { Label } from './types';

const L = (local: string, en: string): Label => ({ local, en });

/** The words for a line with no source, from its reason; none for others. */
export function fillFor(reason: string): Label | undefined {
  if (/Narrative: for the accountant to write/.test(reason))
    return L(
      'Kế toán viết phần thuyết minh này.',
      'The accountant writes this note.'
    );
  if (/A table Pacioli does not fill yet/.test(reason))
    return L(
      'Kế toán lập bảng này; Pacioli chưa lập.',
      'The accountant prepares this table; Pacioli does not fill it yet.'
    );
  if (/Pacioli does not know which parties are related/.test(reason))
    return L(
      'Kế toán điền; Pacioli không biết các bên liên quan.',
      'The accountant fills this in; Pacioli does not know related parties.'
    );
  if (
    /each party holding 10% or more of the total is for the accountant/.test(
      reason
    )
  )
    return L(
      'Kế toán điền chi tiết; Pacioli cho số tổng.',
      'The accountant fills in the detail; Pacioli gives the total.'
    );
  const table = /Pacioli fills this table: ([A-Z0-9.-]+?)\.$/.exec(reason);
  if (table) return L(`Xem ${table[1]}.`, `See ${table[1]}.`);
  return undefined;
}
