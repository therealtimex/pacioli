/**
 * Goods that are invoiced first and shipped later, around the day a VAT rate
 * changes in Vietnam (fuelVat.ts).
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';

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
