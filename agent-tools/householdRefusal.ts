/**
 * Pacioli (#112, task 112b; the lead's decision of 2026-12-09): a
 * household business (hộ kinh doanh) is not an enterprise. Circular 133's
 * DNN books and forms (S03a–S12-DNN, B01–B09-DNN, F01-DNN) are an
 * enterprise's, so they don't apply to it, though its hidden chart is
 * TT133's. Asked for by address, each is refused in these words, the same
 * for the book or form, its CSV and its PDF.
 */

/** The reason the refusal carries (a form's is FORM_…, a book's BOOK_…). */
export const NOT_FOR_HOUSEHOLD = 'household';

/** The words of the refusal: `what` was asked for, `id` is the book or form. */
export function notForHouseholdWords(
  what: string,
  id: string,
  kind: 'book' | 'form'
): string {
  return `${what}: ${id} is a Circular 133/2016 ${
    kind === 'book' ? 'accounting book' : 'form'
  } for an enterprise. This company is a household business (organization type household), which is not an enterprise: it keeps Circular 152/2025's books instead, VN-S1a-HKD or VN-S2a-HKD by its tax status (list_accounting_books; the household page, GET /api/view/household). Nothing was read.`;
}
