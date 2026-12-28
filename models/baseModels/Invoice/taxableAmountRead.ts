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
 * One that Frappe Books posted no tax on: v0.37 left it out wherever "Apply
 * Discount After Tax" was ticked. Not where its lines have no rate.
 */
export const TAXABLE_AMOUNT_NO_TAX = 'TAXABLE_AMOUNT_NO_TAX';

const NO_TAX =
  'this invoice from Frappe Books has "Apply Discount After Tax" ticked, and no tax was posted on it, though its lines have a rate. Ask the accountant whether tax was due. Its taxable amount is shown in full.';
const NO_TAX_BILL =
  'this bill from Frappe Books has "Apply Discount After Tax" ticked, and no tax was posted on it, though its lines have a rate. Compare it with the supplier\'s paper, and ask the accountant if the supplier charged tax. Its taxable amount is shown in full.';
const WAS_LOWER =
  'Pacioli showed it lower, after the discount, from v0.4.19 on, until this was put right. If a return was filed with figures from Pacioli, compare its taxable amount with this list and show the accountant the difference too: they decide whether the return has to be corrected.';

export interface ReadAnew {
  code: typeof TAXABLE_AMOUNT_READ | typeof TAXABLE_AMOUNT_NO_TAX;
  note: string;
  /** With no tax: a supplier's bill, where the question is another one. */
  bill?: true;
  /** With no tax: its taxable amount was shown lower before. */
  wasLower?: true;
}

/** How a tax list names an invoice from Frappe Books whose taxable amount it
 * read lower before, or that has no tax though its lines have a rate. */
export async function readAnewIssue(
  invoice: Invoice
): Promise<ReadAnew | null> {
  const lower = await invoice.readsByRounding();
  if (await invoice.leftUntaxed()) {
    const bill = invoice.schemaName === 'PurchaseInvoice';
    return {
      code: TAXABLE_AMOUNT_NO_TAX,
      note: [bill ? NO_TAX_BILL : NO_TAX, ...(lower ? [WAS_LOWER] : [])].join(
        ' '
      ),
      ...(bill ? { bill } : {}),
      ...(lower ? { wasLower: lower } : {}),
    };
  }
  return lower
    ? { code: TAXABLE_AMOUNT_READ, note: TAXABLE_AMOUNT_NOTE }
    : null;
}
