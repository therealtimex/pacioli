/**
 * Issue 190: confirmed orders with a line saved at a quantity of 0.
 *
 * Before this was refused (Order.assertLineQuantities), a line that named no
 * unit, of an item not kept in "Unit", was saved as 0, with its amount at
 * 0.00. Such orders are listed for the owner, never rewritten: what was
 * ordered is only known from `transferQuantity`, and the order may have been
 * printed or sent since. The way out is to cancel it and make it again, or,
 * when something made from it has posted, to close it and order the rest.
 */
import type { Fyo } from 'fyo';
import { ruleAsksSignOff } from 'models/posting/gate';
import { moneyString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Order } from './Order';
import { signOffRequirement } from './orderSignoff';

export interface ZeroLineOrder {
  /** The lines at 0, with the quantity that was given for them. */
  lines: { orderItem: string; item: string; given: number; unit: string }[];
  /** The order's total with those quantities in the items' own units. */
  rightTotal: string;
  /**
   * A purchase order: whether confirming it at that total needs an approval
   * with the setting as it is now. Null for a sales order, which never does,
   * and when it can't be told (no exchange rate).
   */
  needsApproval: boolean | null;
}

/** What is wrong with a confirmed order's zero lines; null when none is. */
export async function zeroLinesOf(
  fyo: Fyo,
  stored: Order
): Promise<ZeroLineOrder | null> {
  const atZero = (o: Order) =>
    (o.items ?? []).filter((l) => !(Number(l.quantity) > 0));
  if (stored.status !== 'confirmed' || !atZero(stored).length) {
    return null;
  }
  // Its own copy: the right figures are worked out on it, never saved.
  const order = (await fyo.doc.getDoc(stored.schemaName, stored.name, {
    skipDocumentCache: true,
  })) as Order;
  const zero = atZero(order);
  for (const line of zero) {
    line.transferUnit = line.unit;
  }
  const lines = zero.map((l) => ({
    orderItem: l.name!,
    item: l.item!,
    given: Number(l.transferQuantity ?? 0),
    unit: l.unit ?? '',
  }));
  await order.runFormulas();
  let needsApproval: boolean | null = null;
  if (order.schemaName === ModelNameEnum.PurchaseOrder) {
    try {
      needsApproval =
        (await signOffRequirement(order)).required ||
        (await ruleAsksSignOff(order));
    } catch {
      needsApproval = null;
    }
  }
  return {
    lines,
    rightTotal: moneyString(order.grandTotal ?? fyo.pesa(0)),
    needsApproval,
  };
}
