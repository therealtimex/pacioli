/**
 * Pacioli (#47, lead r16 item 2, r28 item 1): an order's progress is
 * computed from the documents made from it, never stored.
 *
 * Per order line, in the stock unit:
 *   delivered = posted Shipments / PurchaseReceipts − their posted returns
 *   billed    = posted invoices − their posted credit / debit notes
 *   returned  = what those returns took back (shown beside, as lead r28 asks)
 *   drafts    = quantities on unposted made documents (not counted)
 * A return keeps its source line's `orderItem`, so a returned quantity can be
 * delivered or billed again (a replacement).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Order } from './Order';

export type OrderLineProgress = {
  orderItem: string;
  item: string;
  ordered: number;
  delivered: number;
  deliveryReturned: number;
  deliveryDrafts: number;
  billed: number;
  billingReturned: number;
  billingDrafts: number;
  /**
   * Lead r39: whether the line has a delivery side. A line whose item isn't
   * stock-tracked (a service) has nothing to ship. Read from the item as it
   * is now; a line with deliveries already made (posted or draft) stays
   * tracked, so switching the item off doesn't hide them.
   */
  deliveryTracked: boolean;
};

type MadeRow = {
  orderItem: string;
  quantity: number;
  parent: string;
  submitted: boolean;
  cancelled: boolean;
  isReturn: boolean;
};

/** Every line made from these order lines, with its document's state. */
export async function madeRows(
  fyo: Fyo,
  parentSchema: string,
  orderItems: string[]
): Promise<MadeRow[]> {
  if (!orderItems.length) {
    return [];
  }
  const rows = (await fyo.db.getAllRaw(`${parentSchema}Item`, {
    fields: ['parent', 'quantity', 'orderItem'],
    filters: { orderItem: ['in', orderItems] },
  })) as { parent: string; quantity: unknown; orderItem: string }[];
  const parents = [...new Set(rows.map((r) => r.parent))];
  if (!parents.length) {
    return [];
  }
  const docs = (await fyo.db.getAllRaw(parentSchema, {
    fields: ['name', 'submitted', 'cancelled', 'returnAgainst'],
    filters: { name: ['in', parents] },
  })) as {
    name: string;
    submitted: unknown;
    cancelled: unknown;
    returnAgainst: unknown;
  }[];
  const state = new Map(docs.map((d) => [d.name, d]));
  return rows.map((r) => {
    const d = state.get(r.parent);
    return {
      orderItem: r.orderItem,
      quantity: Number(r.quantity ?? 0),
      parent: r.parent,
      submitted: !!Number(d?.submitted),
      cancelled: !!Number(d?.cancelled),
      isReturn: !!d?.returnAgainst,
    };
  });
}

/** Rounds away float noise from summed quantities. */
const q = (n: number) => Math.round(n * 1e9) / 1e9;

function tally(rows: MadeRow[]) {
  const out = new Map<
    string,
    { net: number; returned: number; drafts: number }
  >();
  for (const r of rows) {
    if (r.cancelled) {
      continue;
    }
    const t = out.get(r.orderItem) ?? { net: 0, returned: 0, drafts: 0 };
    if (!r.submitted) {
      t.drafts = q(t.drafts + r.quantity);
    } else {
      // A return's quantity is negative: it lowers the net, and is shown.
      t.net = q(t.net + r.quantity);
      if (r.isReturn) {
        t.returned = q(t.returned - r.quantity);
      }
    }
    out.set(r.orderItem, t);
  }
  return out;
}

/** Those of these items that are stock-tracked, as they are now. */
export async function trackedItems(
  fyo: Fyo,
  items: string[]
): Promise<Set<string>> {
  if (!items.length) return new Set();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: ['name', 'trackItem'],
    filters: { name: ['in', items] },
  })) as { name: string; trackItem: unknown }[];
  return new Set(rows.filter((r) => !!Number(r.trackItem)).map((r) => r.name));
}

export async function orderProgress(
  fyo: Fyo,
  order: Order
): Promise<OrderLineProgress[]> {
  const lines = order.items ?? [];
  const names = lines.map((l) => l.name!).filter(Boolean);
  const delivery = tally(await madeRows(fyo, order.transferSchemaName, names));
  const billing = tally(await madeRows(fyo, order.invoiceSchemaName, names));
  const items = [
    ...new Set(lines.map((l) => l.item).filter(Boolean)),
  ] as string[];
  const tracked = await trackedItems(fyo, items);
  return lines.map((l) => {
    const d = delivery.get(l.name!) ?? { net: 0, returned: 0, drafts: 0 };
    const b = billing.get(l.name!) ?? { net: 0, returned: 0, drafts: 0 };
    return {
      orderItem: l.name!,
      item: l.item!,
      ordered: Number(l.quantity ?? 0),
      delivered: d.net,
      deliveryReturned: d.returned,
      deliveryDrafts: d.drafts,
      billed: b.net,
      billingReturned: b.returned,
      billingDrafts: b.drafts,
      deliveryTracked: tracked.has(l.item!) || delivery.has(l.name!),
    };
  });
}

/** Has anything made from the order posted (and not been cancelled)? */
export async function orderHasPosted(fyo: Fyo, order: Order) {
  const names = (order.items ?? []).map((l) => l.name!).filter(Boolean);
  for (const schema of [order.transferSchemaName, order.invoiceSchemaName]) {
    if (
      (await madeRows(fyo, schema, names)).some(
        (r) => r.submitted && !r.cancelled
      )
    ) {
      return true;
    }
  }
  return false;
}

export const ORDER_SCHEMAS = [
  ModelNameEnum.SalesOrder,
  ModelNameEnum.PurchaseOrder,
] as const;
