/**
 * Issue 335: `discountGoes` beside the cancel of a supplier's bill with a
 * discount before tax: that discount can't be entered again yet
 * (models/inventory/billDiscount.ts). On the request's answer, get_approval
 * and the approver's page while the cancel can still happen. Read live, for
 * display only: not in contentHash, the snapshot or the signature.
 */
import type { Fyo } from 'fyo';
import {
  discountGoes,
  hasDiscountBeforeTax,
} from 'models/inventory/billDiscount';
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
  return hasDiscountBeforeTax(bill)
    ? { discountGoes: { bill: name, note: discountGoes([name]) } }
    : {};
}
