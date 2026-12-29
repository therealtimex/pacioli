/**
 * Pacioli: whether an invoice drafted from a shipment has more than its whole
 * order has left. Which shipment a further invoice, a return or a credit note
 * of an order is for isn't always known; the order's total is:
 *
 * left = shipped - came back - invoiced + credited units whose goods came back,
 * over all shipments and invoices with these order lines, by item: an order line
 * has no batch of its own. An invoice typed without its order line isn't seen
 * here; agent-tools/maybeTwice.ts names it.
 *
 * A credit without goods may also undo units that a shipment's own invoice had
 * beyond the shipment: the lists count those as open again (`above` and
 * `beyond` in agent-tools/salesAcrossPeriods.ts), and here they're asked about.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { q, str } from './goodsBack';
import type { Raw } from './goodsBack';

/** The lines of an order's documents, with their document. */
async function linesOf(
  fyo: Fyo,
  schemaName: string,
  orderItems: string[],
  more: string[] = []
) {
  const lines = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['parent', 'item', 'quantity'],
    filters: { orderItem: ['in', orderItems] },
  })) as Raw[];
  if (!lines.length) return [];
  const heads = new Map(
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'submitted', ...more],
        filters: {
          name: ['in', [...new Set(lines.map((l) => str(l.parent)))]],
          cancelled: false,
        },
      })) as Raw[]
    ).map((r) => [str(r.name), r])
  );
  return lines.flatMap((l) => {
    const head = heads.get(str(l.parent));
    const units = Number(l.quantity ?? 0);
    return head ? [{ head, item: str(l.item), units }] : [];
  });
}

/** An item that an invoice has more of than its order has left. */
export interface MoreThanLeft {
  item: string;
  /** On the draft, in the stock unit. */
  units: number;
  left: number;
  /**
   * Credit notes that would have to be for goods that came back, for the
   * draft to fit: no return names them.
   */
  notes?: string[];
  /**
   * Credit notes that would have to be for units that were invoiced beyond
   * their shipment, for the draft to fit. An item with both kinds has a row of
   * each, with what is left if only that kind is for something else.
   */
  undoing?: string[];
}

interface OrderLine {
  head: Raw;
  item: string;
  units: number;
}
const sum = (of: { units: number }[]) => of.reduce((n, l) => n + l.units, 0);
const nameOf = (l: { head: Raw }) => str(l.head.name);

/**
 * Units that credit notes may have taken off invoices with more than their
 * shipment has: credited, no goods back for them. And those notes.
 */
function undoneOf(moved: OrderLine[], billed: OrderLine[]) {
  const shipmentOf = new Map(
    billed
      .filter((l) => l.units > 0)
      .map((l) => [nameOf(l), str(l.head.backReference)])
  );
  const of = new Map<string, OrderLine[]>();
  for (const l of moved.filter((l) => l.units > 0))
    of.set(nameOf(l), [...(of.get(nameOf(l)) ?? []), l]);
  let units = 0;
  const names: string[] = [];
  for (const [shipment, lines] of of) {
    const invoiced = billed.filter(
      (l) => l.units > 0 && str(l.head.backReference) === shipment
    );
    const beyond = sum(invoiced) - sum(lines);
    if (beyond <= 0) continue;
    const notes = billed.filter(
      (l) =>
        l.units < 0 && shipmentOf.get(str(l.head.returnAgainst)) === shipment
    );
    const its = new Set(notes.map(nameOf));
    // Goods back for these notes, and all that is back on this shipment.
    const back = moved.filter(
      (l) =>
        l.units < 0 &&
        (its.has(str(l.head.backReference)) ||
          str(l.head.returnAgainst) === shipment)
    );
    const undone = Math.min(beyond, sum(back) - sum(notes));
    if (undone <= 0) continue;
    units += undone;
    names.push(...its);
  }
  return { units, names };
}

/** For a draft invoice made from a shipment; empty when all of it fits. */
export async function moreThanOrderHas(
  fyo: Fyo,
  draft: Invoice
): Promise<MoreThanLeft[]> {
  const its = (draft.items ?? []).filter((l) => l.item && l.orderItem);
  if (!its.length) return [];
  const orderItems = [...new Set(its.map((l) => str(l.orderItem)))];
  const moves = (
    await linesOf(fyo, ModelNameEnum.Shipment, orderItems, [
      'backReference',
      'returnAgainst',
    ])
  ).filter((l) => Number(l.head.submitted));
  // Another draft has its units too: both can be waiting for approval. A draft
  // credit note is left out on purpose: less is left so, and it asks sooner.
  const bills = (
    await linesOf(fyo, ModelNameEnum.SalesInvoice, orderItems, [
      'backReference',
      'returnAgainst',
    ])
  ).filter(
    (l) =>
      str(l.head.name) !== draft.name &&
      (Number(l.head.submitted) || l.units > 0)
  );
  const out: MoreThanLeft[] = [];
  for (const item of new Set(its.map((l) => str(l.item)))) {
    const [moved, billed] = [moves, bills].map((of) =>
      of.filter((l) => l.item === item)
    );
    const came = moved.filter((l) => l.units < 0);
    const notes = billed.filter((l) => l.units < 0);
    const names = new Set(notes.map(nameOf));
    const named = came.filter((l) => names.has(str(l.head.backReference)));
    const linked = -sum(named);
    const byCount = Math.min(-sum(notes) - linked, -sum(came) - linked);
    const invoiced = sum(billed.filter((l) => l.units > 0));
    const sure = q(sum(moved) - invoiced + linked);
    const units = q(
      its
        .filter((l) => l.item === item)
        .reduce((n, l) => n + Number(l.quantity ?? 0), 0)
    );
    // The smaller reading: to ask costs little, to be billed twice more.
    if (units <= sure) continue;
    const isNamed = new Set(named.map((l) => str(l.head.backReference)));
    const others = [...names].filter((n) => !isNamed.has(n));
    const undoing = undoneOf(moved, billed);
    // A credited unit counts once: for goods back, else as undone.
    const undone = Math.min(undoing.units, -sum(notes) - linked - byCount);
    const row = (left: number) => ({ item, units, left: Math.max(0, q(left)) });
    if (units > q(sure + byCount + undone)) {
      out.push(row(sure + byCount + undone));
      continue;
    }
    if (units <= q(sure + byCount)) {
      out.push({ ...row(sure), notes: others });
      continue;
    }
    // Each question names its own notes, and what is left without them.
    const rest = others.filter((n) => !undoing.names.includes(n));
    if (units > q(sure + undone) && rest.length)
      out.push({ ...row(sure + undone), notes: rest });
    out.push({ ...row(sure + byCount), undoing: undoing.names });
  }
  return out;
}
