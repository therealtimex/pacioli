import { Order } from './Order';
import { SalesOrderItem } from './SalesOrderItem';

/** Pacioli (#47): a customer's order; never posts. */
export class SalesOrder extends Order {
  items?: SalesOrderItem[];
  quote?: string;
}
