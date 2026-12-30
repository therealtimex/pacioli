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
import { toUnits } from './money';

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
  | 'completed'
  // #75 (agent-dev's step C): an order with nothing to deliver (services
  // only) is "to bill", then "partly billed", then "completed".
  | 'to bill'
  | 'partly billed'
  // #75 (agent r141, ed4b7246): a closed or cancelled order's state is its
  // status, so an agent reading the state alone sees no work left.
  | 'closed'
  | 'cancelled';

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
  /** #42 (agent-dev's r124): the line's cost centre and project; null when unset. */
  costCenter?: string | null;
  project?: string | null;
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

/**
 * #53: a purchase order's sign-off (get_order `signOff`; null on a sales
 * order): whether confirming needs a Human's approval now (null: a foreign
 * order with no rate while a threshold is set), the threshold (null: none),
 * its total in the company currency, and the approval (a draft's newest open
 * one; a confirmed order's, the one used).
 */
export interface SignOff {
  required: boolean | null;
  threshold: string | null;
  companyTotal: string | null;
  approval: { id: string; status: string } | null;
}

export interface OrderView {
  /** #53, purchase orders only. */
  signOff?: SignOff | null;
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
  /** Task pr1: `rate` is null when the row's lines are at different rates. */
  taxes: {
    account: string;
    rate: number | null;
    amount: string;
    rates?: { rate: number; base: string | null; amount: string }[];
  }[];
  grandTotal: string;
  progress: {
    lines: OrderLineProgress[];
    state: OrderState | string;
    toDeliver: boolean;
    toBill: boolean;
  };
  documents?: OrderMade[];
  /** Delivered, and not invoiced yet. */
  deliveredNotInvoiced?: import('../../../agent-tools/viewTypes').DeliveredNotInvoicedView;
}

/** Of a closed order's line: the units that it still takes on an invoice. */
export const closedLeft = (
  o: Pick<OrderView, 'deliveredNotInvoiced'>,
  orderItem: string
): number =>
  o.deliveredNotInvoiced?.goods.find((g) => g.orderItem === orderItem)?.units ??
  0;
export const closedLeftKey = (
  o: Pick<OrderView, 'deliveredNotInvoiced' | 'schemaName'>,
  orderItem: string
) => {
  const isAny = closedLeft(o, orderItem) > 0;
  // An invoice without an order may have them: only the fact, no invitation.
  const line = o.deliveredNotInvoiced?.goods.find(
    (g) => g.orderItem === orderItem
  );
  if (
    isAny &&
    o.deliveredNotInvoiced?.maybeInvoiced?.some((x) =>
      x.goods.some((g) => g.item === line?.item)
    )
  )
    return `orders.closedLeft.${
      o.schemaName === 'PurchaseOrder' ? 'maybeBilled' : 'maybeInvoiced'
    }`;
  return o.schemaName === 'PurchaseOrder'
    ? `orders.closedLeft.${isAny ? 'bill' : 'noBill'}`
    : `orders.closedLeft.${isAny ? 'invoice' : 'noInvoice'}`;
};

/** What an order says of its delivered goods, by paragraph. */
export const saidOf = (words: string): string[] => words.split('\n');

/** The side an order is on, from its schema. */
export const sideOf = (schemaName: string): OrderSide =>
  schemaName === 'PurchaseOrder' ? 'purchase' : 'sales';

/** A stored status in words; an unknown one has no key (the page shows none). */
export function orderStatusKey(status: string): string | null {
  return ['draft', 'confirmed', 'closed', 'cancelled'].includes(status)
    ? `orders.status.${status}`
    : null;
}

/**
 * The derived state in words; an unknown one has no key. A purchase
 * order's goods are received, not delivered: its own words. "To bill" and
 * "partly billed" (#75) read the same on both sides: nothing to deliver or
 * receive. "Closed" and "cancelled" (#75, lead r111) are the status's own
 * words, the same on both sides.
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
    'to bill': 'toBill',
    'partly billed': 'partlyBilled',
  };
  if (state === 'closed' || state === 'cancelled')
    return `orders.status.${state}`;
  if (!Object.prototype.hasOwnProperty.call(k, state)) return null;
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
 * #75 (lead r111): the words shown for an order (the list's cell), as an
 * i18n key: its state while confirmed, else its status; a state with no
 * words falls back to the status's, and a status with none gives null (the
 * page then shows nothing: never the server's raw word).
 */
export function orderShownKey(o: {
  schemaName: string;
  status: string;
  state: string;
}): string | null {
  const s = orderStatusShown(o);
  return (
    (s.kind === 'state' && orderStateKey(s.value, sideOf(o.schemaName))) ||
    orderStatusKey(o.status)
  );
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
  error: { code?: string; details?: Record<string, unknown> } | null,
  tool = ''
): { key: string; issues: string[] } | null {
  if (!error) return null;
  // #53: the sign-off refusals, by the core's code (details.reason from the
  // order tools, details.coreCode from request_approval), and confirm_order's
  // APPROVAL_REQUIRED (the same code from submit_document is not an order's).
  const d = error.details ?? {};
  const code = [d.reason, d.coreCode].find((c) =>
    (SIGN_OFF_REFUSALS as readonly unknown[]).includes(c)
  ) as string | undefined;
  if (code && code !== 'APPROVAL_REQUIRED')
    return { key: `orders.refusal.${code}`, issues: [] };
  if (tool === 'confirm_order' && error.code === 'APPROVAL_REQUIRED')
    return { key: 'orders.refusal.APPROVAL_REQUIRED', issues: [] };
  if (d.reason !== 'ORDER_QUANTITY_REFUSED') return null;
  const issues = Array.isArray(d.issues)
    ? d.issues.filter((s): s is string => typeof s === 'string')
    : [];
  return { key: 'orders.refusal.ORDER_QUANTITY_REFUSED', issues };
}

/**
 * #53's refusals in words (models/baseModels/Order/orderSignoff.ts and the
 * approval core; pinned in testApprovalUi): a request for a sign-off that
 * isn't needed; confirming without one; amending past one; a foreign
 * purchase order without its rate while a threshold is set.
 */
export const SIGN_OFF_REFUSALS = [
  'SIGN_OFF_NOT_NEEDED',
  'APPROVAL_REQUIRED',
  'AMEND_NEEDS_SIGNOFF',
  'RATE_REQUIRED',
] as const;

/**
 * #53: an order's total in the company currency against the sign-off
 * threshold: above it (a sign-off is needed), not above, no threshold set,
 * or not known (no total: a foreign order with no rate).
 */
export function signOffCompare(
  companyTotal: string | null | undefined,
  threshold: string | null | undefined
): 'above' | 'notAbove' | 'noThreshold' | 'unknown' {
  if (threshold === null || threshold === undefined || threshold === '')
    return 'noThreshold';
  // toUnits reads an empty value as 0: a missing total is not known.
  if (
    companyTotal === null ||
    companyTotal === undefined ||
    companyTotal === ''
  )
    return 'unknown';
  const total = toUnits(companyTotal);
  const limit = toUnits(threshold);
  if (total === null || limit === null) return 'unknown';
  return total > limit ? 'above' : 'notAbove';
}
