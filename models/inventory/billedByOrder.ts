/**
 * Issue 472: a bill and a goods receipt that were both drafted from one order
 * name the order's lines and not each other. A debit note of such a bill waits
 * for its goods as any other does, and goods that went back wait for theirs, so
 * Month end reads the two as linked.
 *
 * Only where the order's lines leave no doubt: no other bill has them, the
 * receipts have nothing else, and more came than is billed after the notes.
 * Anything else stays unnamed: a missing notice is better than a wrong one.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import type { Live, Named } from './deliveries';
import { q, str } from './goodsBack';
import type { Raw } from './goodsBack';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;

export interface OrderPapers<T extends Named> {
  receipts: T[];
  bills: T[];
  notes: T[];
  backs: T[];
  /** By bill and item: units here that no bill is for, on that day. */
  over: (bill: string, item: string) => number;
  /**
   * Whether the bill has as many of the item as came, on that day: in all, or
   * on the receipts that some went back of, as new ones can have come for those.
   */
  isForAll: (bill: string, item: string) => boolean;
}

interface Line {
  parent: string;
  item: string;
  orderItem: string;
  units: number;
}

export async function papersByOrder<T extends Named>(
  fyo: Fyo,
  live: Live<T>,
  toDate: string
): Promise<OrderPapers<T> | null> {
  const linesOf = async (schemaName: string, filters: Raw): Promise<Line[]> =>
    (
      (await fyo.db.getAllRaw(`${schemaName}Item`, {
        fields: ['parent', 'item', 'orderItem', 'quantity'],
        filters: filters as Record<string, string>,
      })) as Raw[]
    ).map((l) => ({
      parent: str(l.parent),
      item: str(l.item),
      orderItem: str(l.orderItem),
      units: Math.abs(Number(l.quantity ?? 0)),
    }));
  const of = (names: string[]) => ['in', [...new Set(names)]];
  const isDue = (r: T) =>
    (storedCalendarDate(r.date as string) ?? '') <= toDate;

  const notes = (
    await live(PurchaseInvoice, { returnAgainst: ['!=', ''] })
  ).filter((n) => n.returnAgainst);
  const noted = notes.filter(isDue).map((n) => str(n.returnAgainst));
  noted.push(...(await billsOfReturned()));
  if (!noted.length) return null;
  const named = await live(PurchaseInvoice, { name: of(noted) });
  const linked = new Set(
    (await live(PurchaseReceipt, { backReference: of(noted) })).map((r) =>
      str(r.backReference)
    )
  );
  const alone = named.filter(
    (b) => !b.returnAgainst && !b.backReference && !linked.has(b.name)
  );
  if (!alone.length) return null;

  const billed = await linesOf(PurchaseInvoice, {
    parent: of(alone.map((b) => b.name)),
  });
  const orderItems = billed.map((l) => l.orderItem).filter(Boolean);
  if (!orderItems.length) return null;
  /** The bills with an order's lines of which goods went back. */
  async function billsOfReturned(): Promise<string[]> {
    const from = (await live(PurchaseReceipt, { returnAgainst: ['!=', ''] }))
      .filter((r) => r.returnAgainst && isDue(r))
      .map((r) => str(r.returnAgainst));
    if (!from.length) return [];
    const lines = (await linesOf(PurchaseReceipt, { parent: of(from) }))
      .map((l) => l.orderItem)
      .filter(Boolean);
    if (!lines.length) return [];
    return (await linesOf(PurchaseInvoice, { orderItem: of(lines) })).map(
      (l) => l.parent
    );
  }
  /** All papers with those order lines, and every line of theirs. */
  const having = async (schemaName: string) => {
    const parents = (
      await linesOf(schemaName, { orderItem: of(orderItems) })
    ).map((l) => l.parent);
    if (!parents.length) return { docs: [] as T[], lines: [] as Line[] };
    const docs = (await live(schemaName, { name: of(parents) })).filter(
      (d) => !d.returnAgainst
    );
    const names = docs.map((d) => d.name);
    const lines = names.length
      ? await linesOf(schemaName, { parent: of(names) })
      : [];
    return { docs, lines };
  };
  const [others, came] = [
    await having(PurchaseInvoice),
    await having(PurchaseReceipt),
  ];

  // A receipt with a bill of its own has that one for its goods.
  const billedAlone = new Set(
    came.docs.length
      ? (
          await live(PurchaseInvoice, {
            backReference: of(came.docs.map((r) => r.name)),
          })
        )
          .filter((b) => !b.returnAgainst)
          .map((b) => str(b.backReference))
      : []
  );

  const receipts: T[] = [];
  const bills: T[] = [];
  for (const bill of alone) {
    const its = billed.filter((l) => l.parent === bill.name);
    const lines = new Set(its.map((l) => l.orderItem).filter(Boolean));
    const isShared = others.lines.some(
      (l) => l.parent !== bill.name && lines.has(l.orderItem)
    );
    const from = came.docs.filter((r) =>
      came.lines.some((l) => l.parent === r.name && lines.has(l.orderItem))
    );
    const isOnly = from.every(
      (r) =>
        !r.backReference &&
        !billedAlone.has(r.name) &&
        came.lines.every((l) => l.parent !== r.name || lines.has(l.orderItem))
    );
    if (isShared || !from.length || !isOnly) continue;
    bills.push(bill);
    // As if the receipt had been made from the bill.
    receipts.push(...from.map((r) => ({ ...r, backReference: bill.name })));
  }
  if (!bills.length) return null;

  const names = new Set(bills.map((b) => b.name));
  const mine = notes.filter((n) => names.has(str(n.returnAgainst)));
  const backs = (
    await live(PurchaseReceipt, {
      returnAgainst: of(receipts.map((r) => r.name)),
    })
  ).filter((r) => r.returnAgainst);
  const lessBilled = await linesOf(PurchaseInvoice, {
    parent: of(mine.filter(isDue).map((n) => n.name)),
  });
  const gone = backs.filter(isDue).map((b) => b.name);
  const lessCame = gone.length
    ? await linesOf(PurchaseReceipt, { parent: of(gone) })
    : [];
  const sumOf = (item: string) => (lines: Line[], docs: { name: string }[]) => {
    const at = new Set(docs.map((d) => d.name));
    return lines.reduce(
      (n, l) => n + (l.item === item && at.has(l.parent) ? l.units : 0),
      0
    );
  };
  const isForAll = (bill: string, item: string) => {
    const sum = sumOf(item);
    const from = receipts.filter((r) => r.backReference === bill && isDue(r));
    const isBack = new Set(
      backs.filter(isDue).map((b) => str(b.returnAgainst))
    );
    const units = q(sum(billed, [{ name: bill }]));
    return [from, from.filter((r) => isBack.has(r.name))].some(
      (its) => q(sum(came.lines, its)) === units
    );
  };
  const over = (bill: string, item: string) => {
    const sum = sumOf(item);
    const from = receipts.filter((r) => r.backReference === bill);
    const isFrom = new Set(from.map((r) => r.name));
    return q(
      sum(came.lines, from.filter(isDue)) -
        sum(
          lessCame,
          backs.filter((b) => isFrom.has(str(b.returnAgainst)))
        ) -
        sum(billed, [{ name: bill }]) +
        sum(
          lessBilled,
          mine.filter((n) => str(n.returnAgainst) === bill)
        )
    );
  };
  return { receipts, bills, notes: mine, backs, over, isForAll };
}
