/**
 * #47 sales and purchase orders (agent-dev's views, master 4a4d089a):
 * - `GET /api/view/orders?side&filter&party&limit`: `{ orders }`
 *   (list_orders): by default the open ones (confirmed, something left to
 *   deliver or bill); filter toDeliver / toBill / all;
 * - `GET /api/view/order/:name`: `{ order }` (get_order): header, lines,
 *   totals, status, progress per line and the documents made from it.
 *
 * An order never posts: what it makes (invoices, shipments, receipts) is
 * approved and posted like any other document, and carries `order` (and
 * each line its `orderItem`) in its content, so the approver sees which
 * order it fulfils. Progress is computed by the server, never here.
 * No Vue, no DOM.
 */

export const ORDER_SCHEMAS = ['SalesOrder', 'PurchaseOrder'] as const;
export type OrderSchema = typeof ORDER_SCHEMAS[number];
export const isOrderSchema = (s: unknown): s is OrderSchema =>
  (ORDER_SCHEMAS as readonly unknown[]).includes(s);

export type OrderSide = 'sales' | 'purchase';
export const ORDER_FILTERS = ['open', 'toDeliver', 'toBill', 'all'] as const;
export type OrderFilter = typeof ORDER_FILTERS[number];

/** The stored status (draft, confirmed, closed, cancelled). */
export type OrderStatus = 'draft' | 'confirmed' | 'closed' | 'cancelled';
/** The state the server derives from progress. */
export type OrderState =
  | 'open'
  | 'partly done'
  | 'delivered'
  | 'billed'
  | 'completed';

export interface OrderListRow {
  schemaName: OrderSchema;
  name: string;
  party: string;
  date: string | null;
  expectedDate: string | null;
  status: OrderStatus | string;
  state: OrderState | string;
  currency: string | null;
  grandTotal: string;
  lines: {
    orderItem: string;
    item: string;
    ordered: number;
    toDeliver: number;
    toBill: number;
  }[];
}

export interface OrdersView {
  filter: OrderFilter;
  count: number;
  orders: OrderListRow[];
}

export interface OrderLine {
  orderItem: string;
  item: string;
  description: string | null;
  quantity: number;
  unit: string | null;
  inUnit?: { unit: string; quantity: number; factor: number };
  rate: string;
  tax: string | null;
  amount: string;
}

export interface OrderLineProgress {
  orderItem: string;
  item: string;
  ordered: number;
  /**
   * Null for a line with no delivery side (lead r58: an item that isn't
   * stock-tracked; `deliveryTracked` false, `toDeliver` 0).
   */
  delivered: number | null;
  deliveryTracked?: boolean;
  deliveryReturned: number | null;
  deliveryDrafts: number | null;
  billed: number;
  billingReturned: number;
  billingDrafts: number;
  toDeliver: number;
  toBill: number;
}

export interface OrderMade {
  schemaName: string;
  name: string;
  date: string | null;
  isReturn: boolean;
  status: 'draft' | 'posted' | 'cancelled' | string;
}

export interface OrderView {
  schemaName: OrderSchema;
  name: string;
  party: string;
  date: string | null;
  expectedDate: string | null;
  status: OrderStatus | string;
  statusReason: string | null;
  currency: string | null;
  exchangeRate: number | null;
  quote: string | null;
  terms: string | null;
  paymentTermDays: number | null;
  lines: OrderLine[];
  netTotal: string;
  taxes: { account: string; rate: number; amount: string }[];
  grandTotal: string;
  progress: {
    lines: OrderLineProgress[];
    state: OrderState | string;
    toDeliver: boolean;
    toBill: boolean;
  };
  documents?: OrderMade[];
}

/** The side an order is on, from its schema. */
export const sideOf = (schemaName: string): OrderSide =>
  schemaName === 'PurchaseOrder' ? 'purchase' : 'sales';

/** A stored status in words; an unknown one has no key (shown as given). */
export function orderStatusKey(status: string): string | null {
  return ['draft', 'confirmed', 'closed', 'cancelled'].includes(status)
    ? `orders.status.${status}`
    : null;
}

/**
 * The derived state in words; an unknown one has no key. A purchase
 * order's goods are received, not delivered: its own words.
 */
export function orderStateKey(
  state: string,
  side: OrderSide = 'sales'
): string | null {
  const k: Record<string, string> = {
    open: 'open',
    'partly done': 'partlyDone',
    delivered: 'delivered',
    billed: 'billed',
    completed: 'completed',
  };
  if (!k[state]) return null;
  return side === 'purchase' &&
    ['partlyDone', 'delivered', 'billed', 'open'].includes(k[state])
    ? `orders.state.purchase.${k[state]}`
    : `orders.state.${k[state]}`;
}

/**
 * The state shown for an order: its derived state only while it is
 * confirmed (a draft, closed or cancelled order says its status).
 */
export function orderStatusShown(o: { status: string; state: string }): {
  kind: 'status' | 'state';
  value: string;
} {
  return o.status === 'confirmed'
    ? { kind: 'state', value: o.state }
    : { kind: 'status', value: o.status };
}

/**
 * How many of an order's lines still have something to deliver (or
 * receive) and to bill: lines, not quantities, since one line may count
 * kilograms and another boxes.
 */
export function linesLeft(lines: OrderListRow['lines']): {
  toDeliver: number;
  toBill: number;
} {
  return {
    toDeliver: lines.filter((l) => l.toDeliver > 0).length,
    toBill: lines.filter((l) => l.toBill > 0).length,
  };
}

/**
 * The order a document (or an approval's stored content) was made from:
 * its `order`, a name. Null when it has none.
 */
export function orderOf(content: unknown): string | null {
  const o = (content as Record<string, unknown> | null | undefined)?.order;
  return typeof o === 'string' && o.trim() ? o : null;
}

/**
 * Whether a line has a delivery side: not when the server says
 * `deliveryTracked: false` or gives `delivered` as null (lead r58: an item
 * that isn't stock-tracked is only billed).
 */
export const deliveryTracked = (p: OrderLineProgress): boolean =>
  p.deliveryTracked !== false && p.delivered !== null;

/**
 * What came back on a line: delivered and billed are already net of posted
 * returns, so this is said apart. One number when goods and bills came
 * back alike (or the line has no delivery side: what was credited), both
 * when they differ; null when nothing came back.
 */
export function returnedOf(
  p: OrderLineProgress
): { same: number } | { delivery: number; billing: number } | null {
  const billing = p.billingReturned ?? 0;
  if (!deliveryTracked(p)) return billing ? { same: billing } : null;
  const delivery = p.deliveryReturned ?? 0;
  if (!delivery && !billing) return null;
  return delivery === billing ? { same: delivery } : { delivery, billing };
}

/**
 * An agent call refused because the documents would take an order line
 * past its quantity (`details.reason` ORDER_QUANTITY_REFUSED, at the
 * request, with `details.issues`, one per line). Null for anything else.
 */
export function orderRefusal(
  error: { code?: string; details?: Record<string, unknown> } | null
): { key: string; issues: string[] } | null {
  if (!error || error.details?.reason !== 'ORDER_QUANTITY_REFUSED') return null;
  const issues = Array.isArray(error.details.issues)
    ? error.details.issues.filter((s): s is string => typeof s === 'string')
    : [];
  return { key: 'orders.refusal.ORDER_QUANTITY_REFUSED', issues };
}
