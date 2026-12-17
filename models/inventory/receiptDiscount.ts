/**
 * Issue 221: a Vietnamese purchase invoice's discount on goods received
 * not yet invoiced (Inventory Settings' stockReceivedButNotBilled, 3389).
 *
 * A Vietnam company's discount before tax lowers what a purchase line posts
 * (Invoice.getPostedLineAmounts; Spike 04, #122). A tracked item's line posts
 * to 3389, which its receipt credited at the price before the discount, so
 * the invoice clears less than the receipt put there: the discount stays on
 * 3389, and stock (or the cost of goods sold) is that much too high. VAS 02
 * ¶06 takes trade discounts off the cost of purchase.
 *
 * `receiptLineDiscounts` gives, for each line of an invoice that posts to
 * that account, the line at its price before the discount and as posted, in
 * the company's currency, rounded as the posting rounds them; `discount` is
 * the difference. A discount after tax posts the line in full and the
 * discount to the discount account: no difference. Signed like the
 * document's amounts (a return's are negative). Read-only.
 */
import type { Fyo } from 'fyo';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { decimalsOf } from './valuation';

export interface ReceiptLineDiscount {
  /** The line's index in the invoice's items. */
  index: number;
  /** The line's row name. */
  row: string;
  item: string;
  quantity: number;
  /** rate × quantity × the invoice's exchange rate, rounded. */
  beforeDiscount: Money;
  /** What the line posted to the account, in the company's currency. */
  posted: Money;
  /** beforeDiscount − posted. */
  discount: Money;
}

/** The account goods received not yet invoiced go to, or null. */
export const receivedNotBilledAccount = (fyo: Fyo): string | null =>
  (fyo.singles.InventorySettings?.stockReceivedButNotBilled as string) || null;

export async function receiptLineDiscounts(
  invoice: Invoice
): Promise<ReceiptLineDiscount[]> {
  const fyo = invoice.fyo;
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo) || !invoice.enableDiscounting) {
    return [];
  }
  await invoice.loadTaxBase();
  const posted = invoice.getPostedLineAmounts();
  // As the posting has them (PurchaseInvoice.getPosting).
  const fx = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
  const decimals = decimalsOf(fyo);
  const rate = invoice.exchangeRate || 1;
  const base = (m: Money) => roundHalfAwayFromZero(m.mul(rate), decimals);
  const out: ReceiptLineDiscount[] = [];
  for (const [index, item] of (invoice.items ?? []).entries()) {
    if (item.account !== account) continue;
    const zero = fyo.pesa(0);
    const before = base((item.rate ?? zero).mul(String(item.quantity ?? 0)));
    const line = fx?.lines[index] ?? base(posted.lines[index] ?? zero);
    const discount = before.sub(line);
    if (discount.isZero()) continue;
    out.push({
      index,
      row: String(item.name ?? ''),
      item: String(item.item ?? ''),
      quantity: Number(item.quantity ?? 0),
      beforeDiscount: before,
      posted: line,
      discount,
    });
  }
  return out;
}
