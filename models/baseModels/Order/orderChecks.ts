/**
 * Pacioli (#47, lead r16 item 5, r28 item 1): a document made from an order
 * can't take an order line past its quantity, and only a confirmed order
 * is fulfilled. Checked at posting (the invoice's or transfer's validate,
 * every path) and at the request (the batch's drafts in posting order),
 * on net figures: posted documents less their posted returns, plus the
 * documents before it in the walk. A document naming an order must match
 * it: the order's party, and every line of an ordered item naming a line of
 * that order (other items, e.g. a delivery charge, may be added). A
 * return's quantity (negative) only ever lowers a line, so it is never
 * refused for quantity or for the order's status, even on a closed order.
 * An invoice may take from a closed order what was delivered and isn't
 * invoiced (closedBilling.ts), counted anew here each time.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { madeRows, trackedItems } from './orderProgress';

const BILLING = new Set<string>([
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
]);
const DELIVERY = new Set<string>([
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
]);
const ORDER_OF: Record<string, string> = {
  [ModelNameEnum.SalesInvoice]: ModelNameEnum.SalesOrder,
  [ModelNameEnum.Shipment]: ModelNameEnum.SalesOrder,
  [ModelNameEnum.PurchaseInvoice]: ModelNameEnum.PurchaseOrder,
  [ModelNameEnum.PurchaseReceipt]: ModelNameEnum.PurchaseOrder,
};

export type MadeDoc = {
  schemaName: string;
  name?: string;
  party?: string;
  order?: string;
  returnAgainst?: string;
  items?: { orderItem?: string; item?: string; quantity?: number }[];
};

type RawOrder = {
  name: string;
  party: string;
  status: string;
  items: { name: string; item: string; quantity: number }[];
};

/**
 * The order's party, status and lines, from raw rows: loading the document
 * (even skipping the cache) would put a new instance in the cache in place
 * of one a caller holds.
 */
async function rawOrder(
  fyo: Fyo,
  schema: string,
  name: string
): Promise<RawOrder | null> {
  const [head] = (await fyo.db.getAllRaw(schema, {
    fields: ['name', 'party', 'status'],
    filters: { name },
  })) as { name: string; party: string; status: string }[];
  if (!head) return null;
  const items = (
    (await fyo.db.getAllRaw(`${schema}Item`, {
      fields: ['name', 'item', 'quantity', 'idx'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as { name: string; item: string; quantity: unknown }[]
  ).map((r) => ({ name: r.name, item: r.item, quantity: Number(r.quantity) }));
  return { ...head, items };
}

/**
 * Problems, in words, for these documents posted in this order (each one
 * counting the ones before it). Documents not made from an order are
 * skipped.
 */
export async function orderQuantityProblems(
  fyo: Fyo,
  docs: MadeDoc[]
): Promise<string[]> {
  const problems: string[] = [];
  const walked = new Set(docs.map((d) => `${d.schemaName}|${d.name ?? ''}`));
  const orders = new Map<string, RawOrder | null>();
  // Per side and order line: the net posted outside this walk, then what
  // the walk adds.
  const used = new Map<string, number>();
  // On a closed order: invoiced per order line, no note taken off.
  const invoiced = new Map<string, number>();
  for (const doc of docs) {
    const lines = (doc.items ?? []).filter((l) => l.orderItem);
    if (!doc.order && !lines.length) {
      continue;
    }
    const side = BILLING.has(doc.schemaName)
      ? 'billing'
      : DELIVERY.has(doc.schemaName)
      ? 'delivery'
      : null;
    const orderSchema = ORDER_OF[doc.schemaName];
    if (!side || !orderSchema) {
      continue;
    }
    const label = `${doc.schemaName} ${doc.name ?? '(new)'}`;
    if (!doc.order) {
      problems.push(
        `${label}: its lines name order lines but it names no order`
      );
      continue;
    }
    if (!orders.has(doc.order)) {
      orders.set(doc.order, await rawOrder(fyo, orderSchema, doc.order));
    }
    const order = orders.get(doc.order);
    if (!order) {
      problems.push(`${label}: order ${doc.order} is not a ${orderSchema}`);
      continue;
    }
    const isReturn = !!doc.returnAgainst;
    const closed = order.status === 'closed' && side === 'billing';
    if (!isReturn && order.status !== 'confirmed' && !closed) {
      problems.push(
        `${label}: order ${order.name} is ${
          order.status ?? 'draft'
        }; only a confirmed order is fulfilled`
      );
      continue;
    }
    // verifier-2 r49: a document that names an order is consistent with it,
    // or it would sign the order while counting nowhere (lines rebuilt
    // without `orderItem`, or another party's invoice).
    if (doc.party !== order.party) {
      problems.push(
        `${label}: it names order ${order.name} of ${
          order.party
        }, but its party is ${doc.party ?? '(none)'}`
      );
      continue;
    }
    const orderedItems = new Set((order.items ?? []).map((l) => l.item));
    const loose = (doc.items ?? []).filter(
      (l) => !l.orderItem && l.item && orderedItems.has(l.item)
    );
    if (loose.length) {
      problems.push(
        `${label}: it names order ${order.name}, but its line for ${loose
          .map((l) => l.item!)
          .join(', ')} names no line of that order`
      );
      continue;
    }
    if (!lines.length) {
      problems.push(
        `${label}: it names order ${order.name}, but none of its lines names a line of that order`
      );
      continue;
    }
    const orderLines = new Map((order.items ?? []).map((l) => [l.name, l]));
    for (const line of lines) {
      const ol = orderLines.get(line.orderItem!);
      if (!ol) {
        problems.push(
          `${label}: ${line.orderItem!} is not a line of ${order.name}`
        );
        continue;
      }
      if (line.item && ol.item && line.item !== ol.item) {
        problems.push(
          `${label}: line ${ol.name} of ${order.name} is for ${ol.item}, not ${line.item}`
        );
        continue;
      }
      const k = `${side}|${ol.name}`;
      if (!used.has(k)) {
        const schema = doc.schemaName;
        const posted = (await madeRows(fyo, schema, [ol.name]))
          .filter(
            (r) =>
              r.submitted &&
              !r.cancelled &&
              !walked.has(`${schema}|${r.parent}`)
          )
          .reduce((a, r) => a + r.quantity, 0);
        used.set(k, posted);
      }
      const quantity = Number(line.quantity ?? 0);
      const after = (used.get(k) ?? 0) + quantity;
      used.set(k, after);
      const ordered = Number(ol.quantity ?? 0);
      if (closed && quantity > 0) {
        const its = await closedProblem(fyo, doc, ol, quantity, {
          order: order.name,
          walked,
          invoiced,
        });
        if (its) {
          problems.push(`${label}: ${its}`);
          continue;
        }
      }
      if (quantity > 0 && after > ordered + 1e-9) {
        const verb = side === 'billing' ? 'billed' : 'delivered';
        problems.push(
          `${label}: order ${order.name} line ${ol.name} (${
            ol.item
          }) is for ${ordered}; ${
            Math.round((after - quantity) * 1e9) / 1e9
          } ${verb} before this, ${quantity} more would make ${
            Math.round(after * 1e9) / 1e9
          }. Amend or close the order first`
        );
      }
    }
  }
  return problems;
}

/** Why a closed order doesn't take this line of an invoice; null when it does. */
async function closedProblem(
  fyo: Fyo,
  doc: MadeDoc,
  line: { name: string; item: string },
  quantity: number,
  on: { order: string; walked: Set<string>; invoiced: Map<string, number> }
): Promise<string | null> {
  const bought = doc.schemaName === ModelNameEnum.PurchaseInvoice;
  const goods = await madeRows(
    fyo,
    bought ? ModelNameEnum.PurchaseReceipt : ModelNameEnum.Shipment,
    [line.name]
  );
  const its = `order ${on.order} is closed`;
  const live = goods.filter((r) => !r.cancelled);
  if (!live.length && !(await trackedItems(fyo, [line.item])).size)
    return `${its}, and Pacioli can't see whether ${line.item} was done. Make an invoice of its own for it, not from the order. Goods that were delivered can still be invoiced: sold ones from the order, bought ones from the goods receipt`;
  const delivered = live
    .filter((r) => r.submitted && !r.isReturn)
    .reduce((a, r) => a + r.quantity, 0);
  if (!on.invoiced.has(line.name))
    on.invoiced.set(
      line.name,
      (await madeRows(fyo, doc.schemaName, [line.name]))
        .filter(
          (r) =>
            r.submitted &&
            !r.cancelled &&
            !r.isReturn &&
            !on.walked.has(`${doc.schemaName}|${r.parent}`)
        )
        .reduce((a, r) => a + r.quantity, 0)
    );
  const before = on.invoiced.get(line.name) ?? 0;
  on.invoiced.set(line.name, before + quantity);
  if (before + quantity <= delivered + 1e-9) return null;
  const n = (x: number) => Math.round(x * 1e9) / 1e9;
  return `${its}, so only what was ${
    bought ? 'received' : 'shipped'
  } can be invoiced from it: line ${line.name} (${line.item}) has ${n(
    delivered
  )} ${bought ? 'received' : 'shipped'} and ${n(
    before
  )} invoiced before this, and ${quantity} more is too much. Units on a credit or debit note still count as invoiced, since a note can be for a lower price. If more is due, make that invoice by itself, not from the order`;
}

/**
 * Lead r33 (agent-dev's review): the documents of a batch the order check
 * needs, read as raw rows, one header and one line query per schema, never
 * loaded: only those naming an order or with a line naming an order line,
 * in the batch's (posting) order. A batch with none returns [] without
 * loading anything.
 */
export async function orderCheckDocs(
  fyo: Fyo,
  refs: { schemaName: string; name: string }[]
): Promise<MadeDoc[]> {
  const bySchema = new Map<string, string[]>();
  for (const r of refs) {
    if (!ORDER_OF[r.schemaName]) continue;
    const names = bySchema.get(r.schemaName);
    if (names) names.push(r.name);
    else bySchema.set(r.schemaName, [r.name]);
  }
  const found = new Map<string, MadeDoc>();
  for (const [schemaName, names] of bySchema) {
    const heads = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'party', 'order', 'returnAgainst'],
      filters: { name: ['in', names] },
    })) as {
      name: string;
      party?: string;
      order?: string;
      returnAgainst?: string;
    }[];
    const lines = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'item', 'quantity', 'orderItem', 'idx'],
      filters: { parent: ['in', names] },
      orderBy: 'idx',
      order: 'asc',
    })) as {
      parent: string;
      item?: string;
      quantity?: unknown;
      orderItem?: string;
    }[];
    const linesOf = new Map<string, NonNullable<MadeDoc['items']>>();
    for (const l of lines) {
      const line = {
        item: l.item,
        quantity: Number(l.quantity ?? 0),
        orderItem: l.orderItem || undefined,
      };
      const others = linesOf.get(l.parent);
      if (others) others.push(line);
      else linesOf.set(l.parent, [line]);
    }
    for (const h of heads) {
      const items = linesOf.get(h.name) ?? [];
      if (!h.order && !items.some((l) => l.orderItem)) continue;
      found.set(`${schemaName}|${h.name}`, {
        schemaName,
        name: h.name,
        party: h.party,
        order: h.order || undefined,
        returnAgainst: h.returnAgainst || undefined,
        items,
      });
    }
  }
  return refs
    .map((r) => found.get(`${r.schemaName}|${r.name}`))
    .filter((d): d is MadeDoc => !!d);
}
