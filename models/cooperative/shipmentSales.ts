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
 *
 * The tables have no index on what is asked here, so each is read once,
 * when first needed. Make a new reader for each calculation.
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

/** A posted document that stands and isn't a return. */
const stands = (r: Row | undefined): r is Row =>
  !!r && !!r.submitted && !r.cancelled && !r.returnAgainst;

function grouped(rows: readonly Row[], field: string): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    const k = text(r[field]);
    if (!k) continue;
    const seen = out.get(k);
    if (seen) seen.push(r);
    else out.set(k, [r]);
  }
  return out;
}

interface Stretch {
  parent: string;
  line: string;
  from: bigint;
  to: bigint;
}

interface Documents {
  heads: Map<string, Row>;
  /** The invoices made from a shipment, by it, in the order of names. */
  madeFrom: Map<string, Row[]>;
  lines: Map<string, Row[]>;
  ofOrder: Map<string, Row[]>;
}

const LINES = {
  [ModelNameEnum.Shipment]: ModelNameEnum.ShipmentItem,
  [ModelNameEnum.SalesInvoice]: ModelNameEnum.SalesInvoiceItem,
};
type Sold = keyof typeof LINES;

export class ShipmentSales {
  private readonly read = new Map<Sold, Promise<Documents>>();

  constructor(private readonly fyo: Fyo) {}

  private documents(type: Sold): Promise<Documents> {
    let found = this.read.get(type);
    if (!found) {
      found = this.load(type);
      this.read.set(type, found);
    }
    return found;
  }

  private async load(type: Sold): Promise<Documents> {
    const heads = (await this.fyo.db.getAllRaw(type, {
      fields: [
        'name',
        'date',
        'created',
        'submitted',
        'cancelled',
        'returnAgainst',
        'backReference',
      ],
      orderBy: 'name',
      order: 'asc',
    })) as Row[];
    const lines = (await this.fyo.db.getAllRaw(LINES[type], {
      fields: ['name', 'parent', 'item', 'quantity', 'orderItem'],
      orderBy: 'idx',
      order: 'asc',
    })) as Row[];
    return {
      heads: new Map(heads.map((h) => [text(h.name), h])),
      madeFrom: grouped(heads, 'backReference'),
      lines: grouped(lines, 'parent'),
      ofOrder: grouped(lines, 'orderItem'),
    };
  }

  /** The posted invoice linked to a shipment, either way round, or null. */
  private async linkedInvoice(
    shipment: string,
    madeFrom: string
  ): Promise<string | null> {
    const sales = await this.documents(ModelNameEnum.SalesInvoice);
    const sale = madeFrom
      ? sales.heads.get(madeFrom)
      : sales.madeFrom.get(shipment)?.find(stands);
    return stands(sale) ? text(sale.name) : null;
  }

  /**
   * An order line's rows in posted, standing documents (returns left out)
   * as stretches of its units, the earliest document first.
   */
  private async stretches(type: Sold, orderItem: string): Promise<Stretch[]> {
    const { heads, ofOrder } = await this.documents(type);
    const at = (r: Row) => {
      const p = heads.get(text(r.parent))!;
      return [day(p.date), text(p.created), text(p.name)];
    };
    let sum = 0n;
    return (ofOrder.get(orderItem) ?? [])
      .filter((r) => stands(heads.get(text(r.parent))))
      .map((r) => ({ r, at: at(r) }))
      .sort(({ at: x }, { at: y }) => {
        const k = x.findIndex((v, i) => v !== y[i]);
        return k < 0 ? 0 : x[k] < y[k] ? -1 : 1;
      })
      .map(({ r }) => {
        const from = sum;
        sum += units(r.quantity);
        return { parent: text(r.parent), line: text(r.name), from, to: sum };
      });
  }

  /** One shipped row of an order, over the invoice lines that bill it. */
  private async byOrder(row: Row, orderItem: string): Promise<SoldUnits[]> {
    const item = text(row.item);
    const mine = (await this.stretches(ModelNameEnum.Shipment, orderItem)).find(
      (s) => s.line === text(row.name)
    );
    const out: SoldUnits[] = [];
    let left = units(row.quantity);
    if (mine)
      for (const b of await this.stretches(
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

  /** What a posted shipment's units were sold on, item by item. */
  async soldOn(shipment: string): Promise<SoldUnits[]> {
    const shipped = await this.documents(ModelNameEnum.Shipment);
    const head = shipped.heads.get(shipment);
    if (!head) return [];
    // The goods came back: the cost follows the goods, not the credit note.
    if (head.returnAgainst) return this.soldOn(text(head.returnAgainst));
    const invoice = await this.linkedInvoice(
      shipment,
      text(head.backReference)
    );
    const out: SoldUnits[] = [];
    for (const r of shipped.lines.get(shipment) ?? []) {
      if (!invoice && r.orderItem)
        out.push(...(await this.byOrder(r, text(r.orderItem))));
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

  /** Whether some of a shipment's goods are on no line of a posted invoice. */
  async hasUnbilledGoods(shipment: string): Promise<boolean> {
    for (const u of await this.soldOn(shipment)) {
      if (!u.invoice) return true;
      if (u.line) continue;
      const { lines } = await this.documents(ModelNameEnum.SalesInvoice);
      if (
        !(lines.get(u.invoice) ?? []).some(
          (l) => l.item === u.item && units(l.quantity) > 0n
        )
      )
        return true;
    }
    return false;
  }
}
