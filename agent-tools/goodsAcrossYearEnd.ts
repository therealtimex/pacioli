/**
 * Pacioli (issues 405 and 409): goods whose shipment and invoice are on two sides of a
 * financial year's last day. A shipment posts the cost on its day, an invoice
 * the revenue on its own, so one of the two is in the other year. Month end
 * names, for a period that ends on that day:
 *
 * - `invoicedLater`: shipped in the year and invoiced after it;
 * - `notInvoiced`: shipped in the year, no posted invoice;
 * - `shippedLater`: invoiced in the year and shipped after it;
 * - `notShipped`: invoiced in the year, no posted shipment.
 *
 * How units find each other: a shipment and an invoice made one from the
 * other belong together, by item; what they leave over, and all others, by
 * the order's line. In each, the first shipped are the first invoiced. What
 * the invoices made from a shipment leave of it is named with its quantity
 * (`partly`), by the rule of models/inventory/uninvoiced.ts. A shipment that
 * was made from an invoice counts as invoiced whatever its quantity (as in
 * salesAcrossPeriods.ts). Less than 1% of an item that isn't counted in whole
 * pieces is on none of the lists: one line for all of them (`small…`).
 *
 * Without a link, a shipment and an invoice of the same customer and item may
 * still be for the same goods: both lists say so (`maybeSame`), and match
 * nothing.
 *
 * What came back by the last day is off, with its credit note. What came back
 * later is named with its day. The cost is the shipment's own stock entries';
 * the revenue is what the invoice posted as income, less its credit notes: for
 * an invoice of the year those of the year, a later one is named with its day.
 * An invoice of the year on income in advance has no revenue there, and isn't
 * named.
 *
 * Read-only: information. It changes no figure and not `ready`, and which
 * entry would put it right is the accountant's to say.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearOf } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import { isSmallRest } from 'models/inventory/uninvoiced';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { quantityText } from 'models/inventory/quantities';
import { companyCurrency } from './helpers';
import { amountIn, dayWords } from './lateBills';
import { moneyToString } from './money';
import {
  dayOf,
  inParts,
  isLive,
  postedIn,
  smallRestsOf,
  wholeItems,
} from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import type {
  GoodsAcross,
  GoodsAcrossYearEnd,
  GoodsDocument,
  PartlyInvoiced,
  SmallRests,
} from './viewTypes';
import { paragraphs, partlyWords, smallRests } from './shipmentRestWords';
import { YEAR_END_WORDS as W } from './goodsAcrossYearEndWords';

const {
  Shipment,
  ShipmentItem,
  SalesInvoice,
  SalesInvoiceItem,
  PurchaseReceipt,
  PurchaseReceiptItem,
  PurchaseInvoice,
  PurchaseInvoiceItem,
} = ModelNameEnum;
/** What this needs of a shipment or an invoice. */
export const OF_GOODS = [
  'name',
  'date',
  'party',
  'backReference',
  'returnAgainst',
  'submitted',
  'cancelled',
];
/** And of an invoice. */
const INVOICE = ['account', 'discountAccount'];
const LINE = ['parent', 'item', 'orderItem', 'quantity', 'unit', 'rate'];
const EPS = 1e-6;
const LAST_DAY = '9999-12-31';
/** How many documents of the other list one document names. */
const SAME = 5;
const text = (v: unknown) => String(v ?? '');

/** Shipments or invoices, with what they came from and what undid them. */
interface Side {
  schemaName: string;
  itemSchema: string;
  fields: string[];
  docs: Map<string, Row>;
  drafts: Map<string, Row>;
  lines: Row[];
  /** Goods returns or credit notes, and their lines. */
  back: Map<string, Row>;
  backLines: Row[];
}
interface Unit {
  doc: string;
  day: string;
  item: string;
  /** The quantity's: the item's own when the document was made. */
  unit: string;
  order: string;
  quantity: number;
}
interface Match {
  move: Unit | null;
  bill: Unit | null;
  quantity: number;
}

const sideOf = (
  schemaName: string,
  itemSchema: string,
  more: string[] = []
): Side => ({
  schemaName,
  itemSchema,
  fields: [...OF_GOODS, ...more],
  docs: new Map(),
  drafts: new Map(),
  lines: [],
  back: new Map(),
  backLines: [],
});

/** Takes rows in; gives the names of those that are new and posted. */
function take(side: Side, rows: Row[]): string[] {
  const added: string[] = [];
  for (const r of rows) {
    const name = text(r.name);
    if (Number(r.cancelled) || r.returnAgainst || side.docs.has(name)) continue;
    if (!isLive(r)) side.drafts.set(name, r);
    else {
      side.docs.set(name, r);
      added.push(name);
    }
  }
  return added;
}

/** These posted documents, and every one linked to them, of any day. */
async function linked(
  fyo: Fyo,
  of: Partial<Record<string, Row[]>>,
  bought = false
) {
  const moves = bought
    ? sideOf(PurchaseReceipt, PurchaseReceiptItem)
    : sideOf(Shipment, ShipmentItem);
  const bills = bought
    ? sideOf(PurchaseInvoice, PurchaseInvoiceItem, INVOICE)
    : sideOf(SalesInvoice, SalesInvoiceItem, INVOICE);
  const both = [
    [moves, bills],
    [bills, moves],
  ] as const;
  const fresh = new Map<Side, string[]>();
  for (const side of [moves, bills])
    fresh.set(side, take(side, of[side.schemaName] ?? []));
  const orders = new Set<string>();
  while ([...fresh.values()].some((x) => x.length)) {
    const found = new Map<Side, Row[]>([
      [moves, []],
      [bills, []],
    ]);
    const newOrders = new Set<string>();
    for (const [side, other] of both) {
      const names = fresh.get(side)!;
      const get = (of: Side, field: string, values: string[]) =>
        inParts(fyo, of.schemaName, of.fields, field, values);
      const lines = await inParts(fyo, side.itemSchema, LINE, 'parent', names);
      side.lines.push(...lines);
      for (const l of lines)
        if (l.orderItem && !orders.has(text(l.orderItem)))
          newOrders.add(text(l.orderItem));
      found.get(other)!.push(
        ...(await get(other, 'backReference', names)),
        ...(await get(
          other,
          'name',
          names.map((n) => text(side.docs.get(n)!.backReference))
        ))
      );
    }
    for (const o of newOrders) orders.add(o);
    for (const side of [moves, bills]) {
      const parents = await inParts(
        fyo,
        side.itemSchema,
        ['parent'],
        'orderItem',
        newOrders
      );
      found.get(side)!.push(
        ...(await inParts(
          fyo,
          side.schemaName,
          side.fields,
          'name',
          parents.map((r) => text(r.parent))
        ))
      );
      fresh.set(side, take(side, found.get(side)!));
    }
  }
  for (const side of [moves, bills]) {
    const rows = await inParts(
      fyo,
      side.schemaName,
      side.fields,
      'returnAgainst',
      side.docs.keys()
    );
    for (const r of rows.filter(isLive)) side.back.set(text(r.name), r);
    side.backLines = await inParts(
      fyo,
      side.itemSchema,
      LINE,
      'parent',
      side.back.keys()
    );
  }
  return { moves, bills };
}

const inOrder = (a: Unit, b: Unit) =>
  a.day.localeCompare(b.day) ||
  a.doc.localeCompare(b.doc, 'en', { numeric: true });
const sum = (units: Unit[]) => units.reduce((n, u) => n + u.quantity, 0);

/** A side's lines as units, the first day first. */
const unitsOf = (side: Side, keep: (item: string) => boolean): Unit[] =>
  side.lines
    .map((l) => ({
      doc: text(l.parent),
      day: dayOf(side.docs.get(text(l.parent))!),
      item: text(l.item),
      unit: text(l.unit),
      order: text(l.orderItem),
      quantity: Number(l.quantity ?? 0),
    }))
    .filter((u) => u.quantity > 0 && keep(u.item))
    .sort(inOrder);

/** What went back, by the document and item it is against. */
function backOf(
  side: Side,
  counts: (name: string) => boolean
): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of side.backLines) {
    const doc = side.back.get(text(l.parent))!;
    if (!counts(text(l.parent))) continue;
    const key = `${text(doc.returnAgainst)}\n${text(l.item)}`;
    out.set(key, (out.get(key) ?? 0) + Math.abs(Number(l.quantity ?? 0)));
  }
  return out;
}

/** Takes up to `most` of what went back off the units; says how much. */
function takeOff(units: Unit[], back: Map<string, number>, most = Infinity) {
  let off = 0;
  for (const u of units) {
    const key = `${u.doc}\n${u.item}`;
    const n = Math.min(u.quantity, back.get(key) ?? 0, most - off);
    if (n <= 0) continue;
    u.quantity -= n;
    back.set(key, back.get(key)! - n);
    off += n;
  }
  return off;
}

/** All that went back of the units' documents. */
const backIn = (units: Unit[], back: Map<string, number>) =>
  [...new Set(units.map((u) => `${u.doc}\n${u.item}`))].reduce(
    (n, key) => n + (back.get(key) ?? 0),
    0
  );

/**
 * Pairs one item's or one order line's units. `returned` left and came back
 * by the last day; `credited` has a credit note. `apart`: each side less its
 * own returns only, for what is still shipped or billed (`leftOver`). `more`:
 * units that came back on another of the order's shipments for a credit note
 * among these; below zero, those here that are for one elsewhere. `kept`:
 * credited units that an invoice of that other shipment has.
 */
function pair(
  moves: Unit[],
  bills: Unit[],
  returned: Map<string, number>,
  credited: Map<string, number>,
  apart = false,
  more = 0,
  kept = 0
): { matches: Match[]; moves: Unit[]; bills: Unit[] } {
  const goods = takeOff(moves, returned) + more;
  if (apart) takeOff(bills, credited);
  // A credit note for goods that stayed unbills none of them.
  const undone = takeOff(
    bills,
    credited,
    Math.min(goods, backIn(bills, credited) - kept)
  );
  const matches: Match[] = [];
  let i = 0;
  let j = 0;
  while (i < moves.length && j < bills.length) {
    const quantity = Math.min(moves[i].quantity, bills[j].quantity);
    if (quantity > EPS)
      matches.push({ move: { ...moves[i] }, bill: { ...bills[j] }, quantity });
    moves[i].quantity -= quantity;
    bills[j].quantity -= quantity;
    if (moves[i].quantity <= EPS) i++;
    if (j < bills.length && bills[j].quantity <= EPS) j++;
  }
  const rest = bills.filter((u) => u.quantity > EPS);
  // Billed and never shipped: not what came back, nor what is credited.
  takeOff(rest, credited);
  let came = apart ? 0 : goods - undone;
  for (const u of [...rest].reverse()) {
    const n = Math.min(u.quantity, came);
    u.quantity -= n;
    came -= n;
  }
  return {
    matches,
    moves: moves.filter((u) => u.quantity > EPS),
    bills: rest.filter((u) => u.quantity > EPS),
  };
}

const groupBy = <T, K extends string>(xs: T[], key: (x: T) => K) => {
  const out = new Map<K, T[]>();
  for (const x of xs) {
    const k = key(x);
    const its = out.get(k);
    if (its) its.push(x);
    else out.set(k, [x]);
  }
  return out;
};

/** Which documents were made one from the other: the name of their group. */
function madeFromEachOther(moves: Side, bills: Side) {
  const up = new Map<string, string>();
  const top = (x: string): string => {
    let y = x;
    while (up.has(y)) y = up.get(y)!;
    return y;
  };
  const isLinked = new Set<string>();
  for (const [side, other, a, b] of [
    [moves, bills, 'm', 'b'],
    [bills, moves, 'b', 'm'],
  ] as const)
    for (const [name, r] of side.docs) {
      const ref = text(r.backReference);
      if (!other.docs.has(ref)) continue;
      const [x, y] = [`${a}\n${name}`, `${b}\n${ref}`];
      isLinked.add(x).add(y);
      if (top(x) !== top(y)) up.set(top(x), top(y));
    }
  return (side: 'm' | 'b', name: string) => {
    const x = `${side}\n${name}`;
    return isLinked.has(x) ? top(x) : null;
  };
}

function matchesOf(
  moves: Side,
  bills: Side,
  to: string,
  isGoods: (item: string) => boolean,
  counts: (note: string) => boolean,
  apart = false,
  /** Units of no order find each other by item. */
  byItem = false
): { matches: Match[]; credited: Map<string, number> } {
  const returned = backOf(moves, (n) => dayOf(moves.back.get(n)!) <= to);
  const credited = backOf(bills, counts);
  const group = madeFromEachOther(moves, bills);
  const out: Match[] = [];
  const free = { m: [] as Unit[], b: [] as Unit[] };
  const direct = new Map<string, { m: Unit[]; b: Unit[] }>();
  for (const [side, units] of [
    ['m', unitsOf(moves, isGoods)],
    ['b', unitsOf(bills, isGoods)],
  ] as const)
    for (const u of units) {
      const of = group(side, u.doc);
      if (!of) {
        free[side].push(u);
        continue;
      }
      const key = `${of}\n${u.item}`;
      const its = direct.get(key) ?? { m: [], b: [] };
      its[side].push(u);
      direct.set(key, its);
    }
  // Goods back on a shipment with invoices of its own, whose return names a
  // credit note of another invoice: its order's.
  const forOrder = new Map<string, { order: string; units: number }[]>();
  for (const l of moves.backLines) {
    const r = moves.back.get(text(l.parent))!;
    const note = bills.back.get(text(r.backReference));
    const of = group('m', text(r.returnAgainst));
    if (!note || !of || dayOf(r) > to || !counts(text(note.name))) continue;
    if (group('b', text(note.returnAgainst)) === of) continue;
    const key = `${of}\n${text(l.item)}`;
    const its = forOrder.get(key) ?? [];
    const units = Math.abs(Number(l.quantity ?? 0));
    its.push({ order: text(l.orderItem), units });
    forOrder.set(key, its);
  }
  const more = new Map<string, number>();
  const kept = new Map<string, number>();
  for (const [key, its] of direct) {
    const others = forOrder.get(key) ?? [];
    const units = others.reduce((n, x) => n + x.units, 0);
    // What the shipment's own invoices have beyond what was kept is not the
    // order's: the monthly list has the same (salesAcrossPeriods).
    const back = backIn(its.m, returned);
    const own = sum(its.b) - Math.min(backIn(its.b, credited), back - units);
    const over = Math.min(units, Math.max(0, own - (sum(its.m) - back)));
    let left = over;
    for (const x of others) {
      const took = Math.min(x.units, left);
      left -= took;
      if (!x.order) continue;
      more.set(x.order, (more.get(x.order) ?? 0) + x.units - took);
      kept.set(x.order, (kept.get(x.order) ?? 0) + took);
    }
    const r = pair(its.m, its.b, returned, credited, apart, over - units);
    out.push(...r.matches);
    // One made from an invoice counts as invoiced, whatever is left over.
    const isBilled = (u: Unit) =>
      bills.docs.has(text(moves.docs.get(u.doc)!.backReference));
    free.m.push(...r.moves.filter((u) => apart || !isBilled(u)));
    free.b.push(...r.bills);
  }
  const line = (u: Unit) => u.order || (byItem ? `\n${u.item}` : '');
  const m = groupBy(free.m, line);
  const b = groupBy(free.b, line);
  for (const order of new Set([...m.keys(), ...b.keys()])) {
    const [its, others] = [m.get(order) ?? [], b.get(order) ?? []];
    // Without an order nothing links them.
    const parts = order
      ? [
          pair(
            its.sort(inOrder),
            others.sort(inOrder),
            returned,
            credited,
            apart,
            more.get(order),
            kept.get(order)
          ),
        ]
      : [
          pair(its, [], returned, credited, apart),
          pair([], others, returned, credited, apart),
        ];
    for (const r of parts)
      out.push(
        ...r.matches,
        ...r.moves.map((u) => ({ move: u, bill: null, quantity: u.quantity })),
        ...r.bills.map((u) => ({ move: null, bill: u, quantity: u.quantity }))
      );
  }
  return { matches: out, credited };
}

/** A document with goods of it left that nothing on the other side has. */
export interface LeftOver {
  name: string;
  items: string[];
  /** Of an order's line that the draft is of; linked to others; or alone. */
  link: 'order' | 'some' | 'none';
}

/** Takes a draft's units off the lines of the document it is made from. */
function lessDraft(lines: Row[], draft: Row[]): Row[] {
  const copy = (l: Row): Row & { quantity: number } => ({
    ...l,
    quantity: Number(l.quantity ?? 0),
  });
  const [left, out] = [draft.map(copy), lines.map(copy)];
  // The line of the same order first.
  for (const same of [true, false])
    for (const l of out)
      for (const d of left) {
        if (text(d.item) !== text(l.item)) continue;
        if (same && text(d.orderItem) !== text(l.orderItem)) continue;
        const n = Math.min(l.quantity, d.quantity);
        if (n <= 0) continue;
        l.quantity -= n;
        d.quantity -= n;
      }
  return out;
}

/**
 * For a draft of the lines `draft`, made from `source`: which of these posted
 * documents of the draft's type have units of its items that nothing else on
 * the other side has. `source` counts only for what the draft leaves of it:
 * the first part of a delivery is covered by it. Each side is less its own
 * returns: what is still billed, or still shipped.
 */
export async function leftOver(
  fyo: Fyo,
  schemaName: string,
  rows: Row[],
  source: string,
  draft: Row[]
): Promise<LeftOver[]> {
  const { moves, bills } = await linked(fyo, { [schemaName]: rows });
  const isBill = schemaName === SalesInvoice;
  const [side, other] = isBill ? [bills, moves] : [moves, bills];
  const items = new Set(draft.map((l) => text(l.item)));
  const its = await inParts(fyo, other.itemSchema, LINE, 'parent', [source]);
  const orders = new Set(
    its
      .filter((l) => l.orderItem && items.has(text(l.item)))
      .map((l) => text(l.orderItem))
  );
  other.lines = [
    ...other.lines.filter((l) => text(l.parent) !== source),
    ...(other.docs.has(source) ? lessDraft(its, draft) : []),
  ];
  const { matches } = matchesOf(
    moves,
    bills,
    LAST_DAY,
    (item) => items.has(item),
    () => true,
    true
  );
  const wanted = new Set(rows.map((r) => text(r.name)));
  const own = (m: Match) => (isBill ? m.bill : m.move);
  const rest = matches.filter((m) => {
    const u = own(m);
    return u && wanted.has(u.doc) && !(isBill ? m.move : m.bill);
  });
  const isLinked = new Set(
    matches.flatMap((m) => (m.move && m.bill ? [own(m)!.doc] : []))
  );
  const group = madeFromEachOther(moves, bills);
  return [...groupBy(rest, (m) => own(m)!.doc)].map(([name, ms]) => ({
    name,
    items: [...new Set(ms.map((m) => own(m)!.item))],
    link: ms.some((m) => orders.has(own(m)!.order))
      ? 'order'
      : isLinked.has(name) || group(isBill ? 'b' : 'm', name)
      ? 'some'
      : 'none',
  }));
}

/**
 * Of these invoices without an order: the units that no delivery covers, by
 * document and item. `deliveries` are those of no order in the same time; what
 * is linked to an invoice is read whatever its day. Notes take nothing off (one
 * can be for the price), and lines at a price of 0 don't count.
 */
export async function undelivered(
  fyo: Fyo,
  bought: boolean,
  deliveries: Row[],
  invoices: Row[],
  items: Set<string>
): Promise<{ name: string; item: string; units: number }[]> {
  const { moves, bills } = await linked(
    fyo,
    bought
      ? { [PurchaseReceipt]: deliveries, [PurchaseInvoice]: invoices }
      : { [Shipment]: deliveries, [SalesInvoice]: invoices },
    bought
  );
  bills.lines = bills.lines.filter((l) => Number(l.rate ?? 0) !== 0);
  bills.back.clear();
  bills.backLines = [];
  const { matches } = matchesOf(
    moves,
    bills,
    LAST_DAY,
    (item) => items.has(item),
    () => true,
    false,
    true
  );
  const wanted = new Set(invoices.map((r) => text(r.name)));
  const out = new Map<string, { name: string; item: string; units: number }>();
  for (const { move, bill } of matches) {
    if (move || !bill || bill.order || !wanted.has(bill.doc)) continue;
    const key = `${bill.doc}\n${bill.item}`;
    const its = out.get(key);
    if (its) its.units += bill.quantity;
    else
      out.set(key, { name: bill.doc, item: bill.item, units: bill.quantity });
  }
  return [...out.values()];
}

/**
 * Issue 460: units of these goods that came in from this supplier and that no
 * bill covers, for a goods receipt drafted from the bill `source`, or for a
 * bill that is a draft itself (no `source`). Counted over the same order line;
 * goods of no order, and all for a typed bill, by supplier and item. Units on
 * a debit note come off the bills only as far as goods went back. What came in
 * from a bill counts as billed, and lines at a price of 0 don't count.
 */
export async function unbilledReceived(
  fyo: Fyo,
  receipts: Row[],
  invoices: Row[],
  lines: Row[],
  source = ''
): Promise<{ name: string; item: string; units: number }[]> {
  const { moves, bills } = await linked(
    fyo,
    { [PurchaseReceipt]: receipts, [PurchaseInvoice]: invoices },
    true
  );
  const priced = (l: Row) => Number(l.rate ?? 0) !== 0;
  bills.lines = [
    ...bills.lines.filter((l) => text(l.parent) !== source),
    // The bill counts only for what the draft leaves of it.
    ...(bills.docs.has(source)
      ? lessDraft(
          bills.lines.filter((l) => text(l.parent) === source),
          lines
        )
      : []),
  ];
  for (const side of [moves, bills]) {
    side.lines = side.lines.filter(priced);
    side.backLines = side.backLines.filter(priced);
  }
  const items = new Set(lines.map((l) => text(l.item)));
  const { matches } = matchesOf(
    moves,
    bills,
    LAST_DAY,
    (item) => items.has(item),
    () => true,
    false,
    true
  );
  const out: { name: string; item: string; units: number }[] = [];
  for (const item of items) {
    const orders = lines
      .filter((l) => text(l.item) === item)
      .map((l) => text(l.orderItem));
    const counts = (u: Unit | null): u is Unit =>
      !!u &&
      u.item === item &&
      (!u.order || orders.includes('') || orders.includes(u.order));
    // Billed and not here yet: the first that came may be those.
    let waiting = sum(
      matches.flatMap((m) => (!m.move && counts(m.bill) ? [m.bill] : []))
    );
    const came = matches
      .flatMap((m) => (!m.bill && counts(m.move) ? [m.move] : []))
      .sort(inOrder);
    // Never more than is in beyond what was billed: goods that went back
    // without a debit note leave their bill for the next that come.
    const ours = (rows: Row[]) =>
      rows
        .filter(
          (l) =>
            text(l.item) === item &&
            (!l.orderItem ||
              orders.includes('') ||
              orders.includes(text(l.orderItem)))
        )
        .reduce((n, l) => n + Math.abs(Number(l.quantity ?? 0)), 0);
    const back = ours(moves.backLines);
    let beyond =
      ours(moves.lines) -
      back -
      (ours(bills.lines) - Math.min(ours(bills.backLines), back));
    for (const u of came) {
      const covered = Math.min(waiting, u.quantity);
      waiting -= covered;
      const units = Math.min(u.quantity - covered, beyond);
      if (units <= EPS) continue;
      beyond -= units;
      const its = out.find((x) => x.name === u.doc && x.item === item);
      if (its) its.units += units;
      else out.push({ name: u.doc, item, units });
    }
  }
  return out;
}

/** What one unit of an item cost on a shipment, by its own stock entries. */
async function costs(fyo: Fyo, shipments: string[]) {
  const sums = new Map<string, { quantity: number; value: Money }>();
  for (const r of await inParts(
    fyo,
    ModelNameEnum.StockLedgerEntry,
    ['referenceType', 'referenceName', 'item', 'quantity', 'value'],
    'referenceName',
    shipments
  )) {
    if (r.referenceType !== Shipment) continue;
    const key = `${text(r.referenceName)}\n${text(r.item)}`;
    const its = sums.get(key) ?? { quantity: 0, value: fyo.pesa(0) };
    its.quantity += Math.abs(Number(r.quantity ?? 0));
    its.value = its.value.add(fyo.pesa(text(r.value) || 0).abs());
    sums.set(key, its);
  }
  return (u: Unit, quantity: number) => {
    const its = sums.get(`${u.doc}\n${u.item}`);
    return its?.quantity
      ? its.value.mul(quantityText(quantity / its.quantity))
      : fyo.pesa(0);
  };
}

/**
 * What one unit of an invoice's item brought in the books: what the invoice
 * posted for the item, less its credit notes', over the units that no note
 * took off (`credited`: what of the notes' units is left over).
 */
async function revenues(
  fyo: Fyo,
  bills: Side,
  names: string[],
  credited: Map<string, number>,
  counts: (note: string) => boolean
) {
  const wanted = new Set(names);
  const notes = [...bills.back].filter(
    ([name, r]) => wanted.has(text(r.returnAgainst)) && counts(name)
  );
  const all = [...wanted, ...notes.map(([name]) => name)];
  const income = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: 'Income' },
      })) as Row[]
    ).map((r) => text(r.name))
  );
  const net = new Map<string, Money>();
  for (const r of await inParts(
    fyo,
    ModelNameEnum.AccountingLedgerEntry,
    [
      'referenceType',
      'referenceName',
      'account',
      'debit',
      'credit',
      'reverted',
    ],
    'referenceName',
    all
  )) {
    const name = text(r.referenceName);
    const account = text(r.account);
    const doc = bills.docs.get(name) ?? bills.back.get(name);
    if (
      r.referenceType !== SalesInvoice ||
      Number(r.reverted) ||
      // Not income in advance, nor points paid with: these are money.
      !(income.has(account) || account === text(doc?.discountAccount))
    )
      continue;
    net.set(
      name,
      (net.get(name) ?? fyo.pesa(0))
        .add(fyo.pesa(text(r.credit) || 0))
        .sub(fyo.pesa(text(r.debit) || 0))
    );
  }
  // A line's discount amount is per unit. One on the whole invoice comes off
  // every line alike.
  const weight = (r: Row) => {
    if (!income.has(text(r.account))) return 0;
    const amount = Math.abs(Number(r.amount) || 0);
    const off = Number(r.setItemDiscountAmount)
      ? Math.abs((Number(r.itemDiscountAmount) || 0) * Number(r.quantity))
      : (amount * (Number(r.itemDiscountPercent) || 0)) / 100;
    return Math.max(0, amount - off);
  };
  const lines = groupBy(
    await inParts(
      fyo,
      SalesInvoiceItem,
      [
        'parent',
        'item',
        'account',
        'quantity',
        'amount',
        'itemDiscountAmount',
        'itemDiscountPercent',
        'setItemDiscountAmount',
      ],
      'parent',
      all
    ),
    (r) => text(r.parent)
  );
  const items = new Map<string, { value: Money; units: number }>();
  for (const [name, rows] of lines) {
    const against = text(bills.back.get(name)?.returnAgainst);
    const total = rows.reduce((n, r) => n + weight(r), 0);
    for (const r of rows) {
      const key = `${against || name}\n${text(r.item)}`;
      const its = items.get(key) ?? { value: fyo.pesa(0), units: 0 };
      if (total)
        its.value = its.value.add(
          (net.get(name) ?? fyo.pesa(0)).mul(quantityText(weight(r) / total))
        );
      its.units += Number(r.quantity ?? 0);
      items.set(key, its);
    }
  }
  return (u: Unit, quantity: number) => {
    const key = `${u.doc}\n${u.item}`;
    const its = items.get(key);
    const units = (its?.units ?? 0) + (credited.get(key) ?? 0);
    return !its || its.value.isNegative() || units <= EPS
      ? fyo.pesa(0)
      : its.value.mul(quantityText(quantity / units));
  };
}

type Kind = 'invoicedLater' | 'notInvoiced' | 'shippedLater' | 'notShipped';

/** What is on two sides of the year's last day; null for nothing. */
export async function goodsAcrossYearEnd(
  fyo: Fyo,
  toDate: string,
  limit = Infinity,
  now = new Date()
): Promise<GoodsAcrossYearEnd | null> {
  const { start } = await fiscalYearOf(fyo, toDate);
  const inYearOf = (schemaName: string, more: string[] = []) =>
    postedIn(fyo, schemaName, [...OF_GOODS, ...more], start, toDate);
  const { moves, bills } = await linked(fyo, {
    [Shipment]: await inYearOf(Shipment),
    [SalesInvoice]: await inYearOf(SalesInvoice, INVOICE),
  });
  if (!moves.docs.size && !bills.docs.size) return null;
  // Items can still be marked as stock where nobody keeps any (the tools ship
  // with the switch off too).
  if (!fyo.singles.AccountingSettings?.enableInventory && !moves.docs.size)
    return null;
  const goods = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Item, {
        fields: ['name'],
        filters: { trackItem: true },
      })) as Row[]
    ).map((r) => text(r.name))
  );
  const inYear = (u: Unit | null) => !!u && u.day >= start && u.day <= toDate;
  const kindOf = ({ move, bill }: Match): Kind | null => {
    if (move && inYear(move) && (!bill || bill.day > toDate))
      return bill ? 'invoicedLater' : 'notInvoiced';
    if (bill && inYear(bill) && (!move || move.day > toDate))
      return move ? 'shippedLater' : 'notShipped';
    return null;
  };
  // The year's own revenue stays there when it is credited in the next one.
  const counts = (note: string) => {
    const r = bills.back.get(note)!;
    const bill = bills.docs.get(text(r.returnAgainst))!;
    return dayOf(r) <= toDate || dayOf(bill) > toDate;
  };
  const { matches, credited } = matchesOf(
    moves,
    bills,
    toDate,
    (item) => goods.has(item),
    counts
  );
  const found: Map<Kind, Match[]> = groupBy(
    matches.filter(kindOf),
    (m) => kindOf(m)!
  );
  if (!found.size) return null;
  const all = [...found.values()].flat();
  const costOf = await costs(
    fyo,
    all.flatMap((m) => (m.move ? [m.move.doc] : []))
  );
  const revenueOf = await revenues(
    fyo,
    bills,
    all.flatMap((m) => (m.bill ? [m.bill.doc] : [])),
    credited,
    counts
  );
  // Income in advance isn't in the year's revenue: nothing to name.
  for (const kind of ['shippedLater', 'notShipped'] as const) {
    const its = (found.get(kind) ?? []).filter(
      (m) => !revenueOf(m.bill!, m.quantity).isZero()
    );
    if (its.length) found.set(kind, its);
    else found.delete(kind);
  }
  const small = await takeSmall(fyo, found, moves, bills, toDate, counts);
  const smallNotInvoiced = small.moves.length
    ? await smallRestsOf(fyo, small.moves)
    : null;
  const smallNotShipped = small.bills.length
    ? smallRests(
        fyo,
        'smallNotShipped',
        [...new Set(small.bills.map((m) => m.bill!.doc))].sort(byNumber),
        small.bills.reduce(
          (n, m) => n.add(revenueOf(m.bill!, m.quantity)),
          fyo.pesa(0)
        )
      )
    : null;
  if (!found.size && !smallNotInvoiced && !smallNotShipped) return null;
  const partlyOf = partlyInvoiced(moves, bills, matches);
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const draftFor = await draftsFor(fyo, moves, bills);
  const cameBack = new Map<string, string>();
  for (const r of moves.back.values())
    if (dayOf(r) > toDate) cameBack.set(text(r.returnAgainst), dayOf(r));
  const creditedOn = new Map<string, string>();
  for (const [name, r] of bills.back)
    if (!counts(name)) creditedOn.set(text(r.returnAgainst), dayOf(r));

  // Of one customer and item, on the list of shipments and that of invoices.
  const goodsOf = (side: Side, u: Unit) =>
    `${text(side.docs.get(u.doc)!.party)}\n${u.item}`;
  const lone = {
    notInvoiced: groupBy(found.get('notInvoiced') ?? [], (m) =>
      goodsOf(moves, m.move!)
    ),
    notShipped: groupBy(found.get('notShipped') ?? [], (m) =>
      goodsOf(bills, m.bill!)
    ),
  };
  const sameAs = (kind: Kind, ms: Match[]): string[] => {
    const names =
      kind === 'notInvoiced'
        ? ms.flatMap((m) =>
            (lone.notShipped.get(goodsOf(moves, m.move!)) ?? []).map(
              (o) => o.bill!.doc
            )
          )
        : kind === 'notShipped'
        ? ms.flatMap((m) =>
            (lone.notInvoiced.get(goodsOf(bills, m.bill!)) ?? []).map(
              (o) => o.move!.doc
            )
          )
        : [];
    return [...new Set(names)].sort(byNumber);
  };

  /**
   * Where the quantities of such goods differ. By customer and item, not by
   * pair, so that nothing is counted twice; on the list that has more. An
   * item counted in two units has no sum.
   */
  const differing = (kind: 'notInvoiced' | 'notShipped') => {
    const units = (ms: Match[] = []) => ms.reduce((n, m) => n + m.quantity, 0);
    return [...lone[kind].entries()].flatMap(([key, ms]) => {
      const others =
        lone[kind === 'notInvoiced' ? 'notShipped' : 'notInvoiced'];
      const its = units(ms);
      const theirs = units(others.get(key));
      const measures = new Set(
        [...ms, ...(others.get(key) ?? [])].map((m) => (m.move ?? m.bill)!.unit)
      );
      if (!theirs || its - theirs <= EPS || measures.size > 1) return [];
      const [customer, item] = key.split('\n');
      return [{ customer, item, its, theirs, rest: its - theirs }];
    });
  };
  const differWords = (kind: 'notInvoiced' | 'notShipped') => {
    const all = differing(kind);
    const isShipped = kind === 'notInvoiced';
    const no = (n: number): HouseholdWords => {
      const en = String(Number(n.toFixed(6)));
      return { en, vi: en.replace('.', ','), pl: en.replace('.', ',') };
    };
    return [
      ...all.slice(0, SAME).map((d) =>
        fillReturnWords(isShipped ? W.moreShipped : W.moreInvoiced, {
          item: d.item,
          customer: d.customer,
          shipped: no(isShipped ? d.its : d.theirs),
          invoiced: no(isShipped ? d.theirs : d.its),
          rest: no(d.rest),
        })
      ),
      ...(all.length > SAME
        ? [fillReturnWords(W.moreDiffer, { more: no(all.length - SAME) })]
        : []),
    ];
  };

  const listOf = (kind: Kind): GoodsAcross | undefined => {
    const its = found.get(kind);
    if (!its) return undefined;
    const isShipment = kind === 'invoicedLater' || kind === 'notInvoiced';
    const own = (m: Match) => (isShipment ? m.move : m.bill)!;
    const other = (m: Match) => (isShipment ? m.bill : m.move);
    let cost = fyo.pesa(0);
    let revenue = fyo.pesa(0);
    const documents: GoodsDocument[] = [];
    let maybe = 0;
    let partlies = 0;
    for (const [name, ms] of groupBy(its, (m) => own(m).doc)) {
      const add = (of: (m: Match) => Money) =>
        round(ms.reduce((n, m) => n.add(of(m)), fyo.pesa(0)));
      const itsCost = add((m) =>
        m.move ? costOf(m.move, m.quantity) : fyo.pesa(0)
      );
      const itsRevenue = add((m) =>
        m.bill ? revenueOf(m.bill, m.quantity) : fyo.pesa(0)
      );
      cost = cost.add(itsCost);
      revenue = revenue.add(itsRevenue);
      const others = new Map(
        ms.flatMap((m) => {
          const o = other(m);
          return o ? [[o.doc, o.day] as const] : [];
        })
      );
      const back = isShipment ? cameBack.get(name) : undefined;
      const note = isShipment ? undefined : creditedOn.get(name);
      const draft = others.size ? undefined : draftFor(kind, name);
      const same = sameAs(kind, ms);
      if (same.length) maybe++;
      const partly = kind === 'notInvoiced' ? partlyOf(name, ms) : null;
      if (partly) partlies++;
      documents.push({
        name,
        party: text((isShipment ? moves : bills).docs.get(name)!.party),
        date: own(ms[0]).day,
        ...(kind === 'notShipped' ? {} : { cost: moneyToString(itsCost) }),
        ...(kind === 'notInvoiced'
          ? {}
          : { revenue: moneyToString(itsRevenue) }),
        ...(others.size
          ? { others: [...others].map(([n, date]) => ({ name: n, date })) }
          : {}),
        ...(back ? { cameBack: back } : {}),
        ...(note ? { credited: note } : {}),
        ...(draft ? { draft } : {}),
        ...(same.length
          ? { maybeSame: same.slice(0, SAME), maybeSameCount: same.length }
          : {}),
        ...(partly ? { partly } : {}),
      });
    }
    const byDay = (a: GoodsDocument, b: GoodsDocument) =>
      a.date.localeCompare(b.date) ||
      a.name.localeCompare(b.name, 'en', { numeric: true });
    // The words send the reader to those with a name beside them: a cut list
    // has these first.
    const isNamed = (d: GoodsDocument) => Number(!!d.maybeSame);
    const shown = [...documents]
      .sort((a, b) => isNamed(b) - isNamed(a) || byDay(a, b))
      .slice(0, limit)
      .sort(byDay);
    const vars = {
      date: dayWords(toDate),
      count: String(documents.length),
      cost: amountIn(fyo, cost),
      revenue: amountIn(fyo, revenue),
      same: String(maybe),
    };
    // Each part a paragraph on the page: what was found, what to do.
    const said = (parts: HouseholdWords[]) =>
      parts.map((w) => fillReturnWords(w, vars));
    return {
      count: documents.length,
      ...(kind === 'notShipped' ? {} : { cost: moneyToString(cost) }),
      ...(kind === 'notInvoiced' ? {} : { revenue: moneyToString(revenue) }),
      documents: shown,
      words: paragraphs(
        kind === 'notInvoiced' || kind === 'notShipped'
          ? [
              ...said([W[kind]]),
              ...(maybe
                ? said([
                    kind === 'notInvoiced' ? W.sameAsInvoiced : W.sameAsShipped,
                  ])
                : []),
              ...differWords(kind),
              ...(partlies ? partlyWords(fyo) : []),
              ...said([W[`${kind}${isOver ? 'Over' : 'Yet'}`]]),
            ]
          : said([W[kind]])
      ),
    };
  };
  const isOver = (await companyToday(fyo, now)) > toDate;
  const out: GoodsAcrossYearEnd = {
    lastDay: toDate,
    currency: companyCurrency(fyo),
  };
  for (const kind of [
    'invoicedLater',
    'notInvoiced',
    'shippedLater',
    'notShipped',
  ] as const) {
    const its = listOf(kind);
    if (its) out[kind] = its;
  }
  if (smallNotInvoiced) out.smallNotInvoiced = smallNotInvoiced;
  if (smallNotShipped) out.smallNotShipped = smallNotShipped;
  return out;
}

const byNumber = (a: string, b: string) =>
  a.localeCompare(b, 'en', { numeric: true });
const restKey = (u: Unit) => `${u.doc}\n${u.item}`;

/** Takes the rests that are usually rounding off the two lists. */
async function takeSmall(
  fyo: Fyo,
  found: Map<Kind, Match[]>,
  moves: Side,
  bills: Side,
  to: string,
  counts: (note: string) => boolean
) {
  const out = {
    moves: [] as { name: string; item: string; n: number }[],
    bills: [] as Match[],
  };
  const whole = await wholeItems(
    fyo,
    [...found.values()].flat().map((m) => (m.move ?? m.bill)!.item)
  );
  for (const [kind, side, isBack] of [
    ['notInvoiced', moves, (n: string) => dayOf(moves.back.get(n)!) <= to],
    ['notShipped', bills, counts],
  ] as const) {
    const own = (m: Match) => (kind === 'notInvoiced' ? m.move : m.bill)!;
    const back = backOf(side, isBack);
    const of = groupBy(
      unitsOf(side, () => true),
      restKey
    );
    const left: Match[] = [];
    for (const [key, ms] of groupBy(found.get(kind) ?? [], (m) =>
      restKey(own(m))
    )) {
      const rest = ms.reduce((n, m) => n + m.quantity, 0);
      const kept = sum(of.get(key) ?? []) - (back.get(key) ?? 0);
      const { doc: name, item } = own(ms[0]);
      if (!isSmallRest(rest, kept, whole.has(item))) left.push(...ms);
      else if (kind === 'notInvoiced') out.moves.push({ name, item, n: rest });
      else out.bills.push(...ms);
    }
    if (left.length) found.set(kind, left);
    else found.delete(kind);
  }
  return out;
}

/** For a shipment with something left: what, and the invoices it is on. */
function partlyInvoiced(moves: Side, bills: Side, matches: Match[]) {
  const invoices = new Map<string, Set<string>>();
  const add = (shipment: string, invoice: string) =>
    invoices.set(
      shipment,
      (invoices.get(shipment) ?? new Set<string>()).add(invoice)
    );
  for (const [name, r] of bills.docs)
    if (moves.docs.has(text(r.backReference))) add(text(r.backReference), name);
  for (const m of matches) if (m.move && m.bill) add(m.move.doc, m.bill.doc);
  const shipped = groupBy(
    unitsOf(moves, () => true),
    restKey
  );
  const tidy = (n: number) => Number(n.toFixed(6));
  return (name: string, ms: Match[]): PartlyInvoiced | null => {
    const its = invoices.get(name);
    if (!its) return null;
    return {
      invoices: [...its].sort(byNumber),
      goods: [...groupBy(ms, (m) => m.move!.item)].map(([item, left]) => ({
        item,
        rest: tidy(left.reduce((n, m) => n + m.quantity, 0)),
        shipped: tidy(sum(shipped.get(`${name}\n${item}`) ?? [])),
      })),
    };
  };
}

/** A draft on the other side that is waiting for its approval. */
async function draftsFor(fyo: Fyo, moves: Side, bills: Side) {
  const lookup = async (side: Side, other: Side) => {
    const ofOrder = new Map<string, string>();
    for (const l of await inParts(
      fyo,
      other.itemSchema,
      ['parent', 'orderItem'],
      'parent',
      other.drafts.keys()
    ))
      if (l.orderItem) ofOrder.set(text(l.orderItem), text(l.parent));
    const out = new Map<string, string>();
    for (const l of side.lines) {
      const draft = ofOrder.get(text(l.orderItem));
      if (draft) out.set(text(l.parent), draft);
    }
    for (const [name, r] of other.drafts)
      if (r.backReference) out.set(text(r.backReference), name);
    return out;
  };
  const invoices = await lookup(moves, bills);
  const shipments = await lookup(bills, moves);
  return (kind: Kind, name: string) =>
    (kind === 'notInvoiced' ? invoices : shipments).get(name);
}
