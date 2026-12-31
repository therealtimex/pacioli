/**
 * Pacioli (issue 472): a draft shipment with units that a credit note took off
 * the invoice, or a draft goods receipt with units that a debit note took off
 * the bill. The drafts are made from what wasn't sent yet, and a note changes
 * nothing there.
 *
 * asked = with the customer now + on the draft - (invoiced - credited),
 * at most what was credited, and at most what is on the draft.
 *
 * It is a question and never a finding: the books don't tell a note for goods
 * from one that only lowered the price, for which all units are still owed.
 *
 * Counted per item in the stock unit, posted papers only, twice: over the
 * invoice that the draft is made from, and over the draft's order lines, as
 * goods of an order can be sent and invoiced apart. The larger one is asked.
 *
 * An order can also have units that no invoice has yet, and those are due too.
 * There, instead of invoiced - credited: ordered less the credited ones that it
 * still has, as an amendment after the note took the others off (`onOrder`).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { q, str } from './goodsBack';
import type { Raw } from './goodsBack';

export interface CountedLine {
  /** The line's own name. */
  name: string;
  parent: string;
  item: string;
  orderItem: string;
  units: number;
}

export interface CreditedUnits {
  item: string;
  /** On the draft. */
  units: number;
  /** Of those, credited ones that may not have to move. */
  asked: number;
  credited: number;
  notes: string[];
  /** Some moved already, so the credited ones can be among those. */
  isMoved: boolean;
  /**
   * Of those that moved, the ones that came back already and that the draft
   * can have again, credited or not. Goods returned from their note aren't
   * open on the invoice again; an order has all that came back to it.
   */
  back: { units: number; returns: string[] };
  /**
   * What the order was lowered by after its first invoice, but before a note:
   * that can have been for the same units. 0 for an invoice's own count.
   */
  loweredBefore: number;
  /** The lines that were counted: of the invoices with their notes, and moved. */
  counted: {
    bills: CountedLine[];
    moves: CountedLine[];
    /** The order also has units that no invoice has: the lines miss them. */
    isPartly: boolean;
  };
}

export interface UnitsCount {
  invoiced: number;
  credited: number;
  /** Sent less all that came back. */
  out: number;
  draft: number;
}

/** Of an order: what is still due, and the credited units that it still has. */
interface OnOrder {
  due: number;
  credited: number;
  loweredBefore: number;
}

export function askedOf(n: UnitsCount, on?: OnOrder): number {
  const over = n.out + n.draft - (on?.due ?? n.invoiced - n.credited);
  return Math.max(0, q(Math.min(over, on?.credited ?? n.credited, n.draft)));
}

const INVOICE: Record<string, string> = {
  [ModelNameEnum.Shipment]: ModelNameEnum.SalesInvoice,
  [ModelNameEnum.PurchaseReceipt]: ModelNameEnum.PurchaseInvoice,
};

const ORDER: Record<string, string> = {
  [ModelNameEnum.Shipment]: ModelNameEnum.SalesOrder,
  [ModelNameEnum.PurchaseReceipt]: ModelNameEnum.PurchaseOrder,
};

type Filters = Record<string, string | boolean | [string, string[]]>;

const oneOf = (names: Iterable<string>): [string, string[]] => [
  'in',
  [...new Set(names)],
];

async function posted(fyo: Fyo, schemaName: string, filters: Filters) {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'returnAgainst', 'backReference', 'created'],
    filters: { ...filters, submitted: true, cancelled: false },
  })) as Raw[];
  return rows.map((r) => ({
    name: str(r.name),
    returnAgainst: str(r.returnAgainst),
    backReference: str(r.backReference),
    created: str(r.created),
  }));
}

async function linesOf(
  fyo: Fyo,
  schemaName: string,
  filters: Filters
): Promise<CountedLine[]> {
  const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['name', 'parent', 'item', 'orderItem', 'quantity'],
    filters,
  })) as Raw[];
  return rows.map((r) => ({
    name: str(r.name),
    parent: str(r.parent),
    item: str(r.item),
    orderItem: str(r.orderItem),
    units: Number(r.quantity ?? 0),
  }));
}

/** Posted documents with a line of these order lines, returns too. */
async function ofOrder(fyo: Fyo, schemaName: string, orderItems: string[]) {
  const lines = await linesOf(fyo, schemaName, {
    orderItem: oneOf(orderItems),
  });
  if (!lines.length) return { docs: [], lines: [] };
  const docs = await posted(fyo, schemaName, {
    name: oneOf(lines.map((l) => l.parent)),
  });
  const names = new Set(docs.map((d) => d.name));
  return { docs, lines: lines.filter((l) => names.has(l.parent)) };
}

/** Posted documents, those that return them, and the lines of all. */
async function withReturns(fyo: Fyo, schemaName: string, filters: Filters) {
  const heads = (await posted(fyo, schemaName, filters)).filter(
    (d) => !d.returnAgainst
  );
  if (!heads.length) return { docs: [], lines: [] };
  const names = heads.map((d) => d.name);
  const docs = [
    ...heads,
    ...(await posted(fyo, schemaName, { returnAgainst: oneOf(names) })),
  ];
  const lines = await linesOf(fyo, schemaName, {
    parent: oneOf(docs.map((d) => d.name)),
  });
  return { docs, lines };
}

type Papers = Awaited<ReturnType<typeof withReturns>>;

/**
 * By item, over the order's lines. A line's amendments are recorded, so what a
 * note took off and what came off the order since are followed by their time.
 */
async function onOrder(
  fyo: Fyo,
  orderType: string,
  orderItems: string[],
  bills: Papers
): Promise<Map<string, OnOrder>> {
  const lines = (await fyo.db.getAllRaw(`${orderType}Item`, {
    fields: ['name', 'parent', 'item', 'quantity'],
    filters: { name: oneOf(orderItems) },
  })) as Raw[];
  const amended = (
    (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['created', 'before', 'after'],
      filters: {
        ...{ kind: 'OrderAmended', targetType: orderType },
        targetName: oneOf(lines.map((l) => str(l.parent))),
      },
    })) as Raw[]
  ).map((r) => {
    const units = (of: unknown) =>
      new Map(
        (
          JSON.parse(str(of) || '{}') as {
            lines?: { orderItem?: string; quantity?: number }[];
          }
        ).lines?.map((l) => [str(l.orderItem), Number(l.quantity ?? 0)]) ?? []
      );
    return { at: str(r.created), was: units(r.before), is: units(r.after) };
  });
  const docs = new Map(bills.docs.map((d) => [d.name, d]));
  const out = new Map<string, OnOrder>();
  for (const l of lines) {
    const line = str(l.name);
    const its = bills.lines
      .filter((x) => x.orderItem === line)
      .map((x) => ({ units: x.units, ...docs.get(x.parent)! }));
    const first = its
      .filter((x) => !x.returnAgainst)
      .reduce((a, x) => (!a || x.created < a ? x.created : a), '');
    const events = [
      ...its
        .filter((x) => x.returnAgainst && x.units < 0)
        .map((x) => ({ at: x.created, credited: -x.units, lowered: 0 })),
      ...amended.map((a) => ({
        ...{ at: a.at, credited: 0 },
        lowered: (a.was.get(line) ?? 0) - (a.is.get(line) ?? 0),
      })),
    ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    let credited = 0;
    let lowered = 0;
    let loweredBefore = 0;
    for (const e of events) {
      if (e.credited) loweredBefore = lowered;
      credited += e.credited;
      if (!(e.lowered > 0) || !first || e.at < first) continue;
      const its = Math.min(credited, e.lowered);
      credited -= its;
      lowered += e.lowered - its;
    }
    const billed = its.reduce((n, x) => n + x.units, 0);
    const item = str(l.item);
    const all = out.get(item) ?? { due: 0, credited: 0, loweredBefore: 0 };
    out.set(item, {
      due: q(all.due + Math.max(billed, Number(l.quantity ?? 0) - credited)),
      credited: q(all.credited + credited),
      loweredBefore: q(all.loweredBefore + (credited > 0 ? loweredBefore : 0)),
    });
  }
  return out;
}

/** Per item of the draft. */
function countOf(
  bills: Papers,
  moves: Papers,
  draft: Map<string, number>,
  /** What the draft is made from; empty for an order. */
  invoice: string,
  /** Of the order's own lines, by item. */
  ordered?: Map<string, OnOrder>
): CreditedUnits[] {
  const isNote = new Set(
    bills.docs.filter((d) => d.returnAgainst).map((d) => d.name)
  );
  const isBack = new Set(
    moves.docs
      .filter(
        (d) => d.returnAgainst && (!invoice || d.backReference === invoice)
      )
      .map((d) => d.name)
  );
  const sum = (lines: CountedLine[]) =>
    q(lines.reduce((n, l) => n + l.units, 0));
  return [...draft].map(([item, units]) => {
    const its = bills.lines.filter((l) => l.item === item);
    const noted = its.filter((l) => isNote.has(l.parent) && l.units < 0);
    const credited = q(-sum(noted));
    const moved = moves.lines.filter((l) => l.item === item);
    const out = sum(moved);
    const back = moved.filter((l) => isBack.has(l.parent) && l.units < 0);
    const invoiced = sum(its.filter((l) => !isNote.has(l.parent)));
    const on = ordered?.get(item);
    return {
      item,
      units,
      credited,
      notes: [...new Set(noted.map((l) => l.parent))].sort(),
      isMoved: out > 0,
      back: {
        units: q(-sum(back)),
        returns: [...new Set(back.map((l) => l.parent))].sort(),
      },
      loweredBefore: on?.loweredBefore ?? 0,
      counted: {
        ...{ bills: its, moves: moved },
        isPartly: !!on && on.due > q(invoiced - credited),
      },
      asked: askedOf({ invoiced, credited, out, draft: units }, on),
    };
  });
}

/** For a shipment or goods receipt that is a draft; empty for nothing to ask. */
export async function creditedUnits(doc: Doc): Promise<CreditedUnits[]> {
  const { fyo, schemaName } = doc;
  const invoiceType = INVOICE[schemaName];
  if (!invoiceType || str(doc.returnAgainst)) return [];
  const draft = new Map<string, number>();
  const orderItems = new Set<string>();
  const invoice = str(doc.backReference);
  for (const l of (doc.items ?? []) as Doc[]) {
    const item = str(l.item);
    draft.set(item, q((draft.get(item) ?? 0) + Number(l.quantity ?? 0)));
    if (str(l.orderItem)) orderItems.add(str(l.orderItem));
  }
  const counts: CreditedUnits[][] = [];
  if (invoice) {
    const bills = await withReturns(fyo, invoiceType, { name: invoice });
    const [head] = bills.docs;
    if (head) {
      const madeFrom = [
        await withReturns(fyo, schemaName, { backReference: invoice }),
        ...(head.backReference
          ? [await withReturns(fyo, schemaName, { name: head.backReference })]
          : []),
      ];
      const moves = {
        docs: madeFrom.flatMap((m) => m.docs),
        lines: madeFrom.flatMap((m) => m.lines),
      };
      counts.push(countOf(bills, moves, draft, invoice));
    }
  }
  if (orderItems.size) {
    const its = [...orderItems];
    const bills = await ofOrder(fyo, invoiceType, its);
    counts.push(
      countOf(
        bills,
        await ofOrder(fyo, schemaName, its),
        draft,
        invoice,
        await onOrder(fyo, ORDER[schemaName], its, bills)
      )
    );
  }
  const most = new Map<string, CreditedUnits>();
  for (const c of counts.flat())
    if (c.asked > (most.get(c.item)?.asked ?? 0)) most.set(c.item, c);
  return [...most.values()];
}
