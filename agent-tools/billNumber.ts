/**
 * Issue 238: comparing suppliers' bill numbers. A number is stored as typed
 * (PurchaseInvoice.supplierReference); only comparisons normalise it, so the
 * same bill entered twice can be found (#237, DUPLICATE_BILL). A match is a
 * finding, never a refusal.
 *
 * The rule (lead, LEAD-OK-238.md Q1): the text as runs of letters and runs
 * of digits (anything else only separates them), upper-cased, leading
 * zeros dropped from each digit run, joined with "-". So "INV-00457",
 * "inv 457" and "INV457" meet (INV-457), as do "A01" and "A-1" (A-1);
 * "INV-457" and "INV-4570" don't, nor "INV-1-2" and "INV-12".
 */

/** The bill number as compared; "" when it holds no letter or digit. */
export function normalizeBillNumber(text: string | null | undefined): string {
  const runs = (text ?? '')
    .normalize('NFKC')
    .toUpperCase()
    .match(/\p{L}+|\p{N}+/gu);
  if (!runs) return '';
  return runs
    .map((run) => (/^\p{N}+$/u.test(run) ? run.replace(/^0+(?=.)/u, '') : run))
    .join('-');
}

/**
 * The exact key of a supplier's bill: the supplier's tax id (whitespace
 * removed, upper-cased) where it has one, else the party, plus the
 * normalised number. Null when the bill has no number.
 */
export function supplierBillKey(
  party: string,
  taxId: string | null | undefined,
  supplierReference: string | null | undefined
): string | null {
  const number = normalizeBillNumber(supplierReference);
  if (!number) return null;
  const who = (taxId ?? '').replace(/\s+/g, '').toUpperCase();
  return who ? `tax:${who}|${number}` : `party:${party}|${number}`;
}
