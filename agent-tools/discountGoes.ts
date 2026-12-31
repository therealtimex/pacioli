/**
 * Issue 335: `discountGoes` beside the cancel of a supplier's bill with a
 * discount before tax that can't be entered again yet
 * (models/inventory/billDiscount.ts). On the request's answer, get_approval
 * and the approver's page while the cancel can still happen. Read live, for
 * display only: not in contentHash, the snapshot or the signature.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  discountGoes,
  hasDiscountBeforeTax,
  losesDiscount,
} from 'models/inventory/billDiscount';
import {
  discountPastReceiptFacts,
  goodsWithoutReceipt,
} from 'models/inventory/discountPastReceipt';
import { ModelNameEnum } from 'models/types';
import type { DiscountGoesView } from './viewTypes';

export async function withDiscountGoes(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    action?: string;
    status?: string;
  }
): Promise<{ discountGoes?: DiscountGoesView }> {
  const { schemaName, name, action, status } = approval;
  if (
    action !== 'cancel' ||
    schemaName !== ModelNameEnum.PurchaseInvoice ||
    status === 'rejected' ||
    status === 'superseded' ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const bill = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  if (await losesDiscount(bill))
    return { discountGoes: { bill: name, note: discountGoes([name]) } };
  const why = await refusedAgain(fyo, bill as Invoice);
  return why
    ? { discountGoes: { bill: name, why, note: againWords(name, why) } }
    : {};
}

/**
 * Whether the tools would refuse this posted bill's discount if the bill were
 * entered again as it is: what they ask of a draft, with this bill left out.
 */
async function refusedAgain(
  fyo: Fyo,
  bill: Invoice
): Promise<DiscountGoesView['why'] | null> {
  if (!hasDiscountBeforeTax(bill)) return null;
  const receipt = bill.backReference;
  const isStanding =
    receipt &&
    !(await fyo.getValue(ModelNameEnum.PurchaseReceipt, receipt, 'cancelled'));
  if (receipt && !isStanding) return 'refused';
  const past = await discountPastReceiptFacts(fyo, bill);
  if (past) return past.isMore ? 'more' : 'refused';
  if (await goodsWithoutReceipt(fyo, bill)) return 'refused';
  return (await hasBatches(fyo, bill)) ? 'refused' : null;
}

/** The tools change no draft with such a line, so it takes no discount. */
async function hasBatches(fyo: Fyo, bill: Invoice): Promise<boolean> {
  for (const l of bill.items ?? [])
    if (
      l.batch ||
      (l.item && (await fyo.getValue(ModelNameEnum.Item, l.item, 'hasBatch')))
    )
      return true;
  return false;
}

const againWords = (bill: string, why: 'more' | 'refused') =>
  `${
    why === 'more'
      ? `${bill} covers more goods than its receipt. Once it is cancelled, the same discount can't be entered again against that receipt.`
      : `${bill} has a discount before tax. Once it is cancelled, Pacioli refuses that discount if the bill is entered again as it is now.`
  } Tell the Human before you ask for the cancel: their accountant comes first.`;
