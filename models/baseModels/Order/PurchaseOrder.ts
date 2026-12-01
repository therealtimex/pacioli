import { Order } from './Order';
import { PurchaseOrderItem } from './PurchaseOrderItem';

/** Pacioli (#47): an order to a supplier; never posts. */
export class PurchaseOrder extends Order {
  items?: PurchaseOrderItem[];
}
