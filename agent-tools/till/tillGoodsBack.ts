/**
 * The goods of a return at the till: a draft goods return for each delivery of
 * the sale that they left on, the latest first, so each comes back at its own
 * cost. Issue 468: until then only one delivery was looked at, and only one
 * made from the invoice. A sale that was sent in parts got the goods of one
 * part back, and one that was sent first and invoiced afterwards got none.
 *
 * What the books have no delivery left for is told (`notBack`), never dropped.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import type { Source } from 'models/inventory/goodsBack';
import { getSerialNumbers } from 'models/inventory/helpers';
import { sourcesOf } from 'models/inventory/invoiceReturnStock';
import { allocateToLines } from 'models/inventory/lineAllocation';
import type { KeyedLine } from 'models/inventory/lineAllocation';
import { NOTHING_LEFT } from 'models/inventory/quantities';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from '../errors';

type Raw = Record<string, unknown>;
type Line = Doc | Raw;
export interface Asked {
  item: string;
  /** The batch that the sale's line names, or empty. */
  batch: string;
  q: number;
}
/** Goods of the return that don't come into stock. */
export interface NotBack {
  item: string;
  quantity: number;
}

const { SalesInvoice, Shipment, Item } = ModelNameEnum;
const SHIPMENT_ITEM = `${Shipment}Item`;
const isPlain = (r: Line) => !r.batch && !r.serialNumber;
const units = (r: Line) => Math.abs(Number(r.quantity ?? 0));
const keyOf = (r: Line) => `${String(r.item)}\u0000${String(r.batch ?? '')}`;
const serialsOf = (r: Line) => getSerialNumbers(String(r.serialNumber ?? ''));
const sumOf = (all: number[]) => all.reduce((n, x) => n + x, 0);

type Lot = { quantity: number; serialNumber?: string };
/** One delivery: its goods return as the core drafts it, and what is gone. */
interface Part {
  shp: Doc;
  back: Doc;
  /** The lines of its returns, posted and drafts. */
  gone: Raw[];
  /** Of these, the drafts' alone. */
  inDrafts: Raw[];
}

/** The deliveries of a sale that something is left of, the latest first. */
export const deliveriesOf = async (fyo: Fyo, sale: string): Promise<Source[]> =>
  (await sourcesOf(fyo, SalesInvoice, sale)).filter((s) =>
    s.lines.some((l) => l.left > NOTHING_LEFT)
  );

async function partOf(fyo: Fyo, name: string, date: Date): Promise<Part> {
  const shp = await fyo.doc.getDoc(Shipment, name);
  const back = (await (shp as StockTransfer).getReturnDoc()) as Doc;
  await back.set('date', date);
  const returns = (await fyo.db.getAllRaw(Shipment, {
    fields: ['name', 'submitted'],
    filters: { returnAgainst: name, cancelled: false },
  })) as Raw[];
  const lines = returns.length
    ? ((await fyo.db.getAllRaw(SHIPMENT_ITEM, {
        fields: [
          ...['parent', 'item', 'batch', 'quantity', 'serialNumber'],
          ...['costCenter', 'project'],
        ],
        filters: { parent: ['in', returns.map((d) => String(d.name))] },
        orderBy: 'idx',
        order: 'asc',
      })) as Raw[])
    : [];
  const drafts = new Set(
    returns.filter((r) => !Number(r.submitted)).map((r) => r.name)
  );
  return {
    ...{ shp, back, gone: lines },
    inDrafts: lines.filter((r) => drafts.has(r.parent)),
  };
}

/**
 * #66: the goods back per line of one delivery, as the note: each row has what
 * posted returns left on its line (getReturnDoc), less the draft returns of
 * the delivery; the item's quantity is shared over its rows in line order.
 */
function plainBack({ back, inDrafts }: Part, asked: Map<string, number>) {
  const rows = (back.items as Doc[]).filter(isPlain);
  const lines = rows.map(({ item, costCenter, project }) => ({
    ...{ item, costCenter, project },
  })) as KeyedLine[];
  const room = rows.map(units);
  const { taken: went } = allocateToLines(
    lines,
    room,
    inDrafts
      .filter(isPlain)
      .map((r) => ({ line: r as KeyedLine, quantity: units(r) }))
  );
  const { taken } = allocateToLines(
    lines,
    room.map((r, i) => r - went[i]),
    [...asked].map(([item, quantity]) => ({ line: { item }, quantity }))
  );
  rows.forEach((r, i) => {
    const item = String(r.item);
    if (taken[i]) asked.set(item, (asked.get(item) ?? 0) - taken[i]);
  });
  return new Map(rows.map((r, i) => [r, { quantity: taken[i] }]));
}

/**
 * Issue 464: the goods back on rows with a batch or serial numbers, of all the
 * deliveries together. Each such row had got all that the item's lines asked,
 * so one piece of batch L1 also put one of L2 into stock. Shared by item and
 * batch over what the returns, posted and draft, left on each row. Where
 * another batch was sent than the sale names, or only some of the serial
 * numbers come back, which goods they are isn't known, unless nothing is left
 * to choose: never guessed.
 */
function lotsBack(
  parts: Part[],
  asked: Asked[],
  sold: Line[],
  source: string,
  isAll: (item: string) => boolean
) {
  const out = new Map<Doc, Lot>();
  const its = parts.map((p) => ({
    ...p,
    sent: (p.shp.items as Doc[]).filter((r) => !isPlain(r)),
  }));
  const sent = its.flatMap((p) => p.sent);
  if (!sent.length) return out;
  const refuseUnknown = (item: string) => {
    const isShared = isAll(item);
    const [why, wayOn] = isShared
      ? [
          'their delivery had goods of another sale too',
          'The accountant makes the credit note, and the goods return with the batch or the serial numbers.',
        ]
      : [
          "the sale doesn't say which batch or which serial numbers",
          `All that is left of ${item} can come back in one return here. For a part of it, the accountant makes the credit note, and the goods return with the batch or the serial numbers.`,
        ];
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${source}: Pacioli can't tell which goods of ${item} come back: ${why}. Nothing was recorded: pay nothing back yet. ${wayOn}`,
      {
        reason: isShared ? 'RETURN_GOODS_SHARED' : 'RETURN_BATCH_UNKNOWN',
        ...{ field: 'lines', item, returnAgainst: source },
      }
    );
  };
  const line = (r: Line) => ({ item: keyOf(r) });
  const free = its.flatMap(({ sent: rows, gone }) => {
    const room = rows.map(units);
    const { taken } = allocateToLines(
      rows.map(line),
      room,
      gone
        .filter((r) => !isPlain(r))
        .map((r) => ({ line: line(r), quantity: units(r) }))
    );
    return room.map((q, i) => q - taken[i]);
  });
  const take = sent.map(() => 0);
  const give = (rows: number[], to: KeyedLine[], q: number, item: string) => {
    const { taken } = allocateToLines(
      to,
      rows.map((i) => free[i]),
      [{ line: { item }, quantity: q }]
    );
    rows.forEach((i, k) => {
      take[i] += taken[k];
      free[i] -= taken[k];
    });
  };
  const byKey = (rows: Line[]) => {
    const by = new Map<string, number>();
    for (const r of rows) by.set(keyOf(r), (by.get(keyOf(r)) ?? 0) + units(r));
    return by;
  };
  for (const item of new Set(asked.map((a) => a.item))) {
    const mine = sent.flatMap((r, i) => (r.item === item ? [i] : []));
    if (!mine.length) continue;
    const named = byKey(sold.filter((r) => r.item === item));
    const lots = byKey(mine.map((i) => sent[i]));
    const over = (k: string) =>
      (lots.get(k) ?? 0) - (named.get(k) ?? 0) > NOTHING_LEFT;
    const under = (k: string) =>
      (named.get(k) ?? 0) - (lots.get(k) ?? 0) > NOTHING_LEFT;
    // Sent from a batch that the sale doesn't name: then what it names and
    // wasn't all sent may have been of either.
    const other = [...lots.keys()].some(over);
    let unclear = 0;
    for (const a of asked.filter((x) => x.item === item)) {
      const key = keyOf({ ...a });
      if (other && under(key)) unclear += a.q;
      // More than was sent of it: the rest never left, as for other goods.
      else
        give(
          mine,
          mine.map((i) => line(sent[i])),
          a.q,
          key
        );
    }
    if (unclear > NOTHING_LEFT) {
      const may = mine.filter((i) => {
        const k = keyOf(sent[i]);
        return free[i] > NOTHING_LEFT && (over(k) || under(k));
      });
      if (
        new Set(may.map((i) => keyOf(sent[i]))).size > 1 &&
        unclear < sumOf(may.map((i) => free[i])) - NOTHING_LEFT
      )
        refuseUnknown(item);
      give(
        may,
        may.map(() => ({ item })),
        unclear,
        item
      );
    }
    // Which serial numbers come back isn't known, unless all that are left do.
    for (const k of lots.keys()) {
      const rows = mine.filter(
        (i) => keyOf(sent[i]) === k && serialsOf(sent[i]).length
      );
      if (
        rows.some((i) => take[i] > NOTHING_LEFT) &&
        rows.some((i) => free[i] > NOTHING_LEFT)
      )
        refuseUnknown(item);
    }
  }
  // Each return document has its delivery's rows in order. Once a part is
  // back, it leaves out a second row of an item's serial numbers: they go with
  // the first.
  let first = 0;
  for (const { back, gone, sent: own } of its) {
    const rows = (back.items as Doc[]).filter((r) => !isPlain(r));
    const isBack = new Set(gone.flatMap(serialsOf));
    const onRow = new Map<Doc, number[]>();
    let last: Doc | undefined;
    let next = 0;
    own.forEach((r, i) => {
      if (rows[next] && keyOf(rows[next]) === keyOf(r)) last = rows[next++];
      if (last) onRow.set(last, [...(onRow.get(last) ?? []), first + i]);
    });
    for (const [r, at] of onRow) {
      const taking = at.filter((i) => take[i] > NOTHING_LEFT);
      const serials = taking
        .flatMap((i) => serialsOf(sent[i]))
        .filter((n) => !isBack.has(n));
      out.set(r, {
        quantity: sumOf(taking.map((i) => take[i])),
        ...(serials.length ? { serialNumber: serials.join('\n') } : {}),
      });
    }
    first += own.length;
  }
  return out;
}

/** Of the items that are kept in stock, what comes back on none of `backs`. */
async function missingOf(fyo: Fyo, asked: Asked[], backs: Doc[]) {
  const by = new Map<string, number>();
  for (const { item, q } of asked) by.set(item, (by.get(item) ?? 0) + q);
  for (const r of backs.flatMap((b) => b.items as Doc[]))
    by.set(String(r.item), (by.get(String(r.item)) ?? 0) - units(r));
  const out: NotBack[] = [];
  for (const [item, left] of by)
    if (left > NOTHING_LEFT && (await fyo.getValue(Item, item, 'trackItem')))
      out.push({ item, quantity: Number(left.toFixed(9)) });
  return out;
}

export async function tillGoodsBack(
  fyo: Fyo,
  sale: { doc: Doc; asked: Asked[]; isAll: (item: string) => boolean },
  head: { date: Date; tillSession: string; note: string }
): Promise<{ backs: Doc[]; notBack: NotBack[] }> {
  const { asked, isAll } = sale;
  const source = String(sale.doc.name);
  const parts: Part[] = [];
  for (const { name } of await deliveriesOf(fyo, source))
    parts.push(await partOf(fyo, name, head.date));
  const sold = (sale.doc.items as Doc[]) ?? [];
  const lots = lotsBack(parts, asked, sold, source, isAll);
  const left = new Map<string, number>();
  for (const { item, q } of asked) left.set(item, (left.get(item) ?? 0) + q);
  const backs: Doc[] = [];
  for (const part of parts) {
    const { back } = part;
    const plain = plainBack(part, left);
    const rows = back.items as Doc[];
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      const its: Lot | undefined = isPlain(r) ? plain.get(r) : lots.get(r);
      const q = its?.quantity ?? 0;
      if (its?.serialNumber) await r.set('serialNumber', its.serialNumber);
      if (q <= NOTHING_LEFT) await back.remove('items', i);
      else await r.set('quantity', -q);
    }
    if (!(back.items as Doc[]).length) continue;
    await back.set('tillSession', head.tillSession);
    // #67 (lead core2-task r87): the goods go back against this return's
    // credit note, as the core's note goods returns do
    // (draftStockReturnForInvoiceReturn), not the sale getReturnDoc copies.
    // Discarding the return then finds them (discardTillSale takes the
    // session's drafts by backReference); a second return of the same sale
    // keeps its own; and at posting they take back what the note has left to
    // return, not the sale's left to ship.
    await back.set('backReference', head.note);
    await back.sync();
    backs.push(back);
  }
  return { backs, notBack: await missingOf(fyo, asked, backs) };
}
