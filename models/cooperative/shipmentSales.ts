/**
 * Pacioli (issue 265, task co1 round 2 step 4): the sale a shipment's cost
 * belongs to, so the cost of goods sold is on the side of its sale and is
 * never shared by a ratio. In this order:
 * 1. the posted invoice the shipment was made from, or that was made from
 *    it;
 * 2. else the invoices of its order's lines: the units shipped, in the
 *    order they left, are those billed, in the order they were billed;
 * 3. else not known.
 * A return of goods follows the shipment it returns.
 *
 * Each item's part is by quantity; what no invoice bills is left over.
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

/** Units of one item, and the invoice's line they were sold on. */
export interface SoldUnits {
  item: string;
  /** Millionths of a unit. */
  units: bigint;
  /** The posted invoice; null: not known. */
  invoice: string | null;
  /** Its line, when known; else all its lines of the item. */
  line: string | null;
}

type Row = Record<string, unknown>;
const text = (v: unknown) => String(v ?? '');
const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');
const units = (v: unknown) =>
  BigInt(Math.round(Math.abs(Number(v ?? 0)) * 1_000_000));
const POSTED = { submitted: true, cancelled: false };

async function shippedRows(fyo: Fyo, shipment: string): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
    fields: ['name', 'item', 'quantity', 'orderItem'],
    filters: { parent: shipment },
    orderBy: 'idx',
    order: 'asc',
  })) as Row[];
}

/** The posted invoice linked to a shipment, either way round, or null. */
async function linkedInvoice(
  fyo: Fyo,
  shipment: string,
  madeFrom: string
): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: {
      ...POSTED,
      ...(madeFrom ? { name: madeFrom } : { backReference: shipment }),
    },
    orderBy: 'name',
    order: 'asc',
  })) as Row[];
  const sale = rows.find((r) => !r.returnAgainst);
  return sale ? text(sale.name) : null;
}

interface Stretch {
  parent: string;
  line: string;
  from: bigint;
  to: bigint;
}

/**
 * An order line's rows in posted, standing documents (returns left out) as
 * stretches of its units, the earliest document first.
 */
async function stretches(
  fyo: Fyo,
  table: string,
  parentType: string,
  orderItem: string
): Promise<Stretch[]> {
  const rows = (await fyo.db.getAllRaw(table, {
    fields: ['name', 'parent', 'quantity'],
    filters: { orderItem },
    orderBy: 'idx',
    order: 'asc',
  })) as Row[];
  if (!rows.length) return [];
  const parents = new Map(
    (
      (await fyo.db.getAllRaw(parentType, {
        fields: ['name', 'date', 'created', 'returnAgainst'],
        filters: {
          ...POSTED,
          name: ['in', [...new Set(rows.map((r) => text(r.parent)))]],
        } as never,
      })) as Row[]
    )
      .filter((p) => !p.returnAgainst)
      .map((p) => [text(p.name), [day(p.date), text(p.created), text(p.name)]])
  );
  let at = 0n;
  return rows
    .filter((r) => parents.has(text(r.parent)))
    .sort((a, b) => {
      const x = parents.get(text(a.parent))!;
      const y = parents.get(text(b.parent))!;
      const k = x.findIndex((v, i) => v !== y[i]);
      return k < 0 ? 0 : x[k] < y[k] ? -1 : 1;
    })
    .map((r) => {
      const from = at;
      at += units(r.quantity);
      return { parent: text(r.parent), line: text(r.name), from, to: at };
    });
}

/** One shipped row of an order, over the invoice lines that bill it. */
async function byOrder(
  fyo: Fyo,
  row: Row,
  orderItem: string
): Promise<SoldUnits[]> {
  const item = text(row.item);
  const mine = (
    await stretches(
      fyo,
      ModelNameEnum.ShipmentItem,
      ModelNameEnum.Shipment,
      orderItem
    )
  ).find((s) => s.line === text(row.name));
  const out: SoldUnits[] = [];
  let left = units(row.quantity);
  if (mine)
    for (const b of await stretches(
      fyo,
      ModelNameEnum.SalesInvoiceItem,
      ModelNameEnum.SalesInvoice,
      orderItem
    )) {
      const from = b.from > mine.from ? b.from : mine.from;
      const to = b.to < mine.to ? b.to : mine.to;
      if (to <= from) continue;
      out.push({ item, units: to - from, invoice: b.parent, line: b.line });
      left -= to - from;
    }
  if (left > 0n) out.push({ item, units: left, invoice: null, line: null });
  return out;
}

/** Whether some of a shipment's goods are on no line of a posted invoice. */
export async function hasUnbilledGoods(
  fyo: Fyo,
  shipment: string
): Promise<boolean> {
  for (const u of await soldOn(fyo, shipment)) {
    if (!u.invoice) return true;
    if (u.line) continue;
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['quantity'],
      filters: { parent: u.invoice, item: u.item },
    })) as Row[];
    if (!lines.some((l) => units(l.quantity) > 0n)) return true;
  }
  return false;
}

/** What a posted shipment's units were sold on, item by item. */
export async function soldOn(fyo: Fyo, shipment: string): Promise<SoldUnits[]> {
  const [head] = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['returnAgainst', 'backReference'],
    filters: { name: shipment },
  })) as Row[];
  if (!head) return [];
  // The goods came back: the cost follows the goods, not the credit note.
  if (head.returnAgainst) return soldOn(fyo, text(head.returnAgainst));
  const rows = await shippedRows(fyo, shipment);
  const invoice = await linkedInvoice(fyo, shipment, text(head.backReference));
  const out: SoldUnits[] = [];
  for (const r of rows) {
    if (!invoice && r.orderItem)
      out.push(...(await byOrder(fyo, r, text(r.orderItem))));
    else
      out.push({
        item: text(r.item),
        units: units(r.quantity),
        invoice,
        line: null,
      });
  }
  return out;
}
