import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { ModelNameEnum } from 'models/types';

/**
 * The bill of a supplier who bills all that came: with the lines and the prices
 * of the receipt, also of goods that went back since. (The one Pacioli drafts
 * leaves those out: issue 364.) Not posted; `date` as it is stored.
 */
export async function wholeBill(
  fyo: Fyo,
  receipt: string,
  date: Date
): Promise<Invoice> {
  const its = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseReceipt,
    receipt
  )) as StockTransfer;
  const bill = await its.getInvoice();
  if (!bill) throw new Error(`no bill can be made from ${receipt}`);
  await bill.set('date', date);
  // A new date prices the lines from the items again.
  const rows = (its.items ?? []).filter((r) => r.item && r.quantity);
  for (const [i, line] of (bill.items ?? []).entries())
    await line.set('rate', rows[i].rate);
  return bill;
}
