/**
 * Task vp1 (issue 154): the count line over a paged list of invoice lines
 * (the VAT invoice list, the GST register): Pager's `count` slot.
 *
 * A row is one invoice at one rate (or GST category), so an invoice at two
 * rates has two rows. The Pager's range counts rows, so when the rows and
 * the invoices differ the line says both ("180 lines, 175 invoices");
 * otherwise only the invoices ("175 invoices").
 */

/** The words for a count: `tn` with the page's own plural keys. */
type CountWords = (key: string, count: number) => string;

/** The words, from the `invoiceList.count.*` plurals. */
export function invoiceCountWords(
  rows: number,
  invoices: number,
  tn: CountWords
): string {
  const said = tn('invoiceList.count.invoices', invoices);
  return rows === invoices
    ? said
    : `${tn('invoiceList.count.lines', rows)}, ${said}`;
}

/** Rows a page of these lists shows (Product/UX ga4 ask 1 S2-1). */
export const INVOICE_PAGE_SIZE = 50;
