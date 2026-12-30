/**
 * Goods that are invoiced first and shipped later, around the day a VAT rate
 * changes in Vietnam. When such a sale was approved, no shipment showed the
 * day its goods would leave, so nobody could be asked. The answer that posts
 * the shipment says it: about fuel (fuelVat.ts) and about 8 % (vatCut.ts).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ShipmentDays, shipmentDays } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';

/** `{ invoices, message }` of an answer that posted a shipment. */
export interface InvoicedBefore {
  invoices: { name: string; lines: number[] }[];
  message: string;
}

/** The posted sales that a shipment delivers: its own, or its order lines'. */
export async function salesShipped(
  shipment: Doc
): Promise<{ sale: Doc; isDelivered: (row: Doc) => boolean }[]> {
  const { fyo } = shipment;
  const items = (shipment.items ?? []) as Doc[];
  const names = new Set<string>();
  if (shipment.backReference) names.add(String(shipment.backReference));
  const lines = items.flatMap((row) =>
    row.orderItem ? [String(row.orderItem)] : []
  );
  if (lines.length) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['parent'],
      filters: { orderItem: ['in', lines] } as never,
    })) as { parent: string }[];
    for (const r of rows) names.add(String(r.parent));
  }
  const out = [];
  for (const name of [...names].sort()) {
    if (!(await fyo.db.exists(ModelNameEnum.SalesInvoice, name))) continue;
    const sale = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
      skipDocumentCache: true,
    });
    if (!sale.submitted || sale.cancelled || sale.isReturn) continue;
    out.push({
      sale,
      isDelivered: (row: Doc) =>
        items.some((x) =>
          row.orderItem ? x.orderItem === row.orderItem : x.item === row.item
        ),
    });
  }
  return out;
}

type Moved = { date?: string; item?: string; quantity?: number };

/**
 * When a posted sale's line left on the shipments made from the sale itself.
 * The others are read by its order's lines (vatCut.ts `shipmentDays`).
 */
async function leftOnItsOwn(
  sale: Doc,
  row: Doc
): Promise<Pick<ShipmentDays, 'first' | 'last' | 'leftBy'> | null> {
  const { fyo } = sale;
  if (!sale.submitted || sale.backReference || row.orderItem) return null;
  const made = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name', 'date', 'returnAgainst'],
    filters: {
      backReference: String(sale.name),
      submitted: true,
      cancelled: false,
    },
  })) as (Moved & { name: string; returnAgainst?: string })[];
  const left: { day: string; quantity: number }[] = [];
  for (const s of made) {
    const day = storedCalendarDate(s.date);
    if (!day || s.returnAgainst) continue;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
      fields: ['quantity'],
      filters: { parent: s.name, item: String(row.item) },
    })) as Moved[];
    const quantity = rows.reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
    if (quantity > 0) left.push({ day, quantity });
  }
  if (!left.length) return null;
  const days = left.map((l) => l.day).sort();
  return {
    first: days[0],
    last: days[days.length - 1],
    leftBy: (by) =>
      left.reduce((sum, l) => sum + (l.day <= by ? l.quantity : 0), 0),
  };
}

/** When a sale's line left, whichever its shipments were made from. */
export const saleLineLeft = async (
  fyo: Fyo,
  sale: Doc,
  row: Doc,
  /** The day somebody gave, for units that no shipment shows. */
  stated?: string | null
): Promise<Pick<ShipmentDays, 'first' | 'last' | 'leftBy'>> =>
  (await leftOnItsOwn(sale, row)) ??
  (await shipmentDays(fyo, sale, row, stated));

type Row = Record<string, unknown>;

/**
 * How many units a posted sale still bills of a line's order line, or of its
 * item when it has no order: less what its posted credit notes took off. A
 * credit note doesn't say which of the sale's lines it is for.
 */
export async function stillBilled(sale: Doc, row: Doc): Promise<number> {
  const { fyo } = sale;
  const isSame = (r: Row) =>
    row.orderItem ? r.orderItem === row.orderItem : r.item === row.item;
  const units = (rows: Row[]) =>
    rows.filter(isSame).reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
  const billed = units(
    ((sale.items ?? []) as Doc[]).map((r) => ({
      ...{ item: r.item, orderItem: r.orderItem, quantity: r.quantity },
    }))
  );
  const notes = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: {
      returnAgainst: String(sale.name),
      submitted: true,
      cancelled: false,
    },
  })) as { name: string }[];
  if (!notes.length) return billed;
  const credited = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
    fields: ['item', 'orderItem', 'quantity'],
    filters: { parent: ['in', notes.map((n) => n.name)] },
  })) as Row[];
  // A credit note's quantities are negative.
  return Math.max(0, billed + units(credited));
}
