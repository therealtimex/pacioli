/**
 * Issue 335: a supplier's bill with a discount before tax, in every country.
 * No tool can enter such a discount on a bill yet (issue 245: sales invoices
 * only), so once it is cancelled the bill can only be made again at the price
 * after the discount. It is said, never refused: a bill entered by mistake
 * has to be cancellable. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { list } from './stockWorth';

/** A posted bill, not a debit note, with a discount on it or on its lines. */
export function hasDiscountBeforeTax(doc: Doc): boolean {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    !doc.submitted ||
    doc.cancelled ||
    doc.returnAgainst
  )
    return false;
  const bill = doc as Invoice;
  return !bill.discountAfterTax && !bill.getTotalDiscount().isZero();
}

/** Those of `bills` that have one. */
export async function withDiscountBeforeTax(
  fyo: Fyo,
  bills: string[]
): Promise<string[]> {
  const out: string[] = [];
  for (const name of bills) {
    const bill = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name, {
      skipDocumentCache: true,
    });
    if (hasDiscountBeforeTax(bill)) out.push(name);
  }
  return out;
}

/** What the agent is told of them (finance-architect's words, issue 335). */
export function discountGoes(bills: string[]): string {
  const one = bills.length === 1;
  return [
    one
      ? `${bills[0]} has a discount before tax. Pacioli can't enter that discount again yet, so this bill can't be made again as it was, only at the price after the discount.`
      : `${list(
          bills
        )} have a discount before tax. Pacioli can't enter those discounts again yet, so these bills can't be made again as they were, only at the price after the discount.`,
    'Ask the Human whether their accountant agrees before you go on.',
    one
      ? 'If every later document can be made again, cancel its goods receipt too, if it has one, and record it at that price. If a later sale has to stay, leave the receipt, and the accountant puts the stock right.'
      : 'If every later document can be made again, cancel their goods receipts too, if they have any, and record them at that price. If a later sale has to stay, leave the receipts, and the accountant puts the stock right.',
  ].join(' ');
}
