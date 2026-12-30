/**
 * Issue 460: a shipment or goods receipt that was made from an order keeps
 * each line's order line when its draft is changed. The lines are written
 * anew, and without it the order refuses the document at its request. Where
 * the order has the item on several lines (they differ by cost centre or
 * project) and none fits, it is asked for, never guessed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { dimensionKey } from 'models/inventory/lineAllocation';
import { fieldError } from './errors';

type Dimensions = { costCenter?: unknown; project?: unknown };
type Line = Dimensions & { item: string; orderItem?: string };
const same = (a: Dimensions, b: Dimensions) =>
  dimensionKey(a.costCenter) === dimensionKey(b.costCenter) &&
  dimensionKey(a.project) === dimensionKey(b.project);

/** The order line of each line given; [] for a draft of no order. */
export async function orderLinesFor(
  fyo: Fyo,
  doc: Doc,
  lines: Line[],
  party?: string
): Promise<string[]> {
  const order = (doc.order as string) || '';
  const name = doc.name as string;
  if (!order) {
    const at = lines.findIndex((l) => l.orderItem !== undefined);
    if (at >= 0)
      throw fieldError(
        `items[${at}].orderItem`,
        `${name} wasn't made from an order; its lines have no order line`
      );
    return [];
  }
  if (party !== doc.party)
    throw fieldError(
      'party',
      `${name} was made from order ${order}, for ${String(
        doc.party
      )}; its party can't change. Draft another one for ${String(party)}.`
    );
  const own = (await fyo.db.getAllRaw(
    doc.schemaName === 'Shipment' ? 'SalesOrderItem' : 'PurchaseOrderItem',
    {
      fields: ['name', 'item', 'costCenter', 'project'],
      filters: { parent: order },
      orderBy: 'idx',
      order: 'asc',
    }
  )) as (Dimensions & { name: string; item: string })[];
  const inDraft = new Set(
    ((doc.items as Doc[]) ?? []).map((r) => r.orderItem as string)
  );
  return lines.map((line, i) => {
    const { item, orderItem } = line;
    const ofItem = own.filter((l) => l.item === item);
    const which = ofItem.map((l) => l.name).join(', ');
    if (!ofItem.length)
      throw fieldError(
        `items[${i}].item`,
        `order ${order} has no line of ${item}; draft another document for it`
      );
    if (orderItem !== undefined) {
      if (ofItem.some((l) => l.name === orderItem)) return orderItem;
      throw fieldError(
        `items[${i}].orderItem`,
        `${orderItem} isn't a line of order ${order} for ${item} (${which})`
      );
    }
    if (ofItem.length === 1) return ofItem[0].name;
    // Several: the order's line of this cost centre and project. A line that
    // names neither can also mean the only one in the draft: if that is
    // another line, it is asked for.
    const here = ofItem.filter((l) => inDraft.has(l.name));
    const fits = ofItem.filter((l) => same(l, line));
    const may = new Set(fits.map((l) => l.name));
    if (same(line, {}) && here.length === 1) may.add(here[0].name);
    if (may.size === 1) return [...may][0];
    throw fieldError(
      `items[${i}].orderItem`,
      `order ${order} has ${ofItem.length} lines of ${item} (${which}); say which this one is (get_order shows them, lines[].orderItem)`
    );
  });
}
