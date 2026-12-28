import type { Invoice } from './Invoice';

/**
 * Issue 133: a posted invoice from Frappe Books whose taxable amount is read
 * from the tax it posted (Invoice.readsByRounding). From v0.4.19 (#122) until
 * then the tax lists showed it lower, less the discount, though the tax was
 * charged on the full price; v0.4.18 showed the full price. The lists of India, Singapore and the United
 * States name it, as a return may have been filed with the lower amount.
 */
export const TAXABLE_AMOUNT_READ = 'TAXABLE_AMOUNT_READ';

export const TAXABLE_AMOUNT_NOTE =
  "the taxable amount of this invoice from Frappe Books is read from the tax that was posted. Pacioli showed it lower from v0.4.19 on, until this was put right. The invoice's tax in all and its total are the same. If a return was filed with figures from Pacioli, compare its taxable amount, and the tax for each rate, with this list and show the accountant the difference: they decide whether the return has to be corrected.";

/**
 * One that Frappe Books posted no tax on: v0.37 left it out with a discount
 * after tax. Not where its lines have no rate: that never read differently.
 */
export const TAXABLE_AMOUNT_NO_TAX = 'TAXABLE_AMOUNT_NO_TAX';

export const TAXABLE_AMOUNT_NO_TAX_NOTE =
  'this invoice from Frappe Books has a discount after tax, and no tax was posted on it, though its lines have a rate. Ask the accountant whether tax was due. Its taxable amount is shown in full. Pacioli showed it lower, after the discount, from v0.4.19 on, until this was put right. If a return was filed with figures from Pacioli, compare its taxable amount with this list and show the accountant the difference too: they decide whether the return has to be corrected.';

/** How a tax list names an invoice whose taxable amount it read lower before. */
export async function readAnewIssue(invoice: Invoice) {
  if (!(await invoice.readsByRounding())) return null;
  return invoice.taxes?.length
    ? ({ code: TAXABLE_AMOUNT_READ, note: TAXABLE_AMOUNT_NOTE } as const)
    : ({
        code: TAXABLE_AMOUNT_NO_TAX,
        note: TAXABLE_AMOUNT_NO_TAX_NOTE,
      } as const);
}
