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
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Order } from './Order';
import { madeRows } from './orderProgress';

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

type MadeDoc = {
  schemaName: string;
  name?: string;
  party?: string;
  order?: string;
  returnAgainst?: string;
  items?: { orderItem?: string; item?: string; quantity?: number }[];
};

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
  const orders = new Map<string, Order | null>();
  // Per side and order line: the net posted outside this walk, then what
  // the walk adds.
  const used = new Map<string, number>();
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
      orders.set(
        doc.order,
        (await fyo.db.exists(orderSchema, doc.order))
          ? ((await fyo.doc.getDoc(orderSchema, doc.order, {
              skipDocumentCache: true,
            })) as Order)
          : null
      );
    }
    const order = orders.get(doc.order);
    if (!order) {
      problems.push(`${label}: order ${doc.order} is not a ${orderSchema}`);
      continue;
    }
    const isReturn = !!doc.returnAgainst;
    if (!isReturn && order.status !== 'confirmed') {
      problems.push(
        `${label}: order ${order.name!} is ${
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
        `${label}: it names order ${order.name!} of ${order.party!}, but its party is ${
          doc.party ?? '(none)'
        }`
      );
      continue;
    }
    const orderedItems = new Set((order.items ?? []).map((l) => l.item!));
    const loose = (doc.items ?? []).filter(
      (l) => !l.orderItem && l.item && orderedItems.has(l.item)
    );
    if (loose.length) {
      problems.push(
        `${label}: it names order ${order.name!}, but its line for ${loose
          .map((l) => l.item!)
          .join(', ')} names no line of that order`
      );
      continue;
    }
    if (!lines.length) {
      problems.push(
        `${label}: it names order ${order.name!}, but none of its lines names a line of that order`
      );
      continue;
    }
    const orderLines = new Map((order.items ?? []).map((l) => [l.name!, l]));
    for (const line of lines) {
      const ol = orderLines.get(line.orderItem!);
      if (!ol) {
        problems.push(
          `${label}: ${line.orderItem!} is not a line of ${order.name!}`
        );
        continue;
      }
      if (line.item && ol.item && line.item !== ol.item) {
        problems.push(
          `${label}: line ${ol.name!} of ${order.name!} is for ${
            ol.item
          }, not ${line.item}`
        );
        continue;
      }
      const k = `${side}|${ol.name!}`;
      if (!used.has(k)) {
        const schema = doc.schemaName;
        const posted = (await madeRows(fyo, schema, [ol.name!]))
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
      if (quantity > 0 && after > ordered + 1e-9) {
        const verb = side === 'billing' ? 'billed' : 'delivered';
        problems.push(
          `${label}: order ${order.name!} line ${ol.name!} (${ol.item!}) is for ${ordered}; ${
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
