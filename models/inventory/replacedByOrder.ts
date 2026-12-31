/**
 * Issue 379: goods that went back after their bill, and whose replacement came
 * with a goods receipt made from the order. That receipt doesn't name the bill,
 * so by the bill's own papers they still seem to be missing.
 *
 * An order's line misses what was ordered of it and not credited, or what is
 * billed after the debit notes if that is more, less what is here. No more of a
 * goods return can still want its debit note.
 * What came can also be the rest of the order: then as many are still missing.
 * What came after the period counts too, as what is made from the bill does: a
 * debit note entered now would be wrong. But not what went back again of that.
 *
 * Issue 475: the supplier can bill the new ones as well. Such a bill is typed by
 * hand, and names no order. So what bills of that supplier have of the item, and
 * no order, receipt or goods of their own, counts as missing too: it can be for
 * something else, and then the return is named as if nothing had come.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';

type Row = Record<string, string | number | null>;
/** Of a goods return, by its name and the item. */
export interface SentBack {
  name: string;
  item: string;
  units: number;
}

/** At most this many names in one question to the database. */
const NAMES = 500;
/** The rows of a table that have one of these names in a field. */
async function rowsOf(
  fyo: Fyo,
  schemaName: string,
  fields: string[],
  [field, names]: [string, Iterable<string>],
  also: Record<string, unknown> = {}
): Promise<Row[]> {
  const all = [...new Set(names)];
  const out: Row[] = [];
  for (let i = 0; i < all.length; i += NAMES)
    for (const row of (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: {
        ...also,
        [field]: ['in', all.slice(i, i + NAMES)],
      } as never,
    })) as Row[])
      out.push(row);
  return out;
}
const POSTED = { submitted: true, cancelled: false };

const NONE = { net: 0, returned: 0 };
const near = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * How many units of each of these are still missing on `toDate`. The first that
 * went back are the first replaced: `backs` come in that order. As they are
 * where no order says it.
 */
export async function stillMissing(
  fyo: Fyo,
  backs: SentBack[],
  toDate: string
): Promise<number[]> {
  const all = backs.map((b) => b.units);
  const lineOf = new Map<string, Set<string>>();
  const keyOf = (name: unknown, item: unknown) =>
    `${String(name)}\u0000${String(item)}`;
  for (const l of await rowsOf(
    fyo,
    ModelNameEnum.PurchaseReceiptItem,
    ['parent', 'item', 'orderItem'],
    ['parent', backs.map((b) => b.name)]
  )) {
    const key = keyOf(l.parent, l.item);
    lineOf.set(
      key,
      (lineOf.get(key) ?? new Set()).add(String(l.orderItem ?? ''))
    );
  }
  // One line of an order, or it can't be told which one it is.
  const lines = backs.map((b) => {
    const its = [...(lineOf.get(keyOf(b.name, b.item)) ?? [])];
    return its.length === 1 ? its[0] : '';
  });
  const asked = [...new Set(lines.filter(Boolean))];
  if (!asked.length) return all;

  const dayIn = (d: Row) => storedCalendarDate(d.date as string) ?? '';
  /** By line of the order: what these posted, and what of it returns took. */
  const posted = async (schemaName: string) => {
    const its = await rowsOf(
      fyo,
      `${schemaName}Item`,
      ['parent', 'orderItem', 'quantity'],
      ['orderItem', asked]
    );
    const docs = await rowsOf(
      fyo,
      schemaName,
      ['name', 'date', 'returnAgainst'],
      ['name', its.map((l) => String(l.parent))],
      POSTED
    );
    const isReceipt = schemaName === ModelNameEnum.PurchaseReceipt;
    const after = new Set(
      docs
        .filter((d) => isReceipt && !d.returnAgainst && dayIn(d) > toDate)
        .map((d) => d.name)
    );
    const live = new Set(
      docs
        .filter(
          (d) =>
            dayIn(d) <= toDate ||
            after.has(d.name) ||
            after.has(d.returnAgainst)
        )
        .map((d) => d.name)
    );
    const by = new Map<string, { net: number; returned: number }>();
    for (const l of its) {
      if (!live.has(l.parent)) continue;
      const had = by.get(String(l.orderItem)) ?? NONE;
      const units = Number(l.quantity ?? 0);
      by.set(String(l.orderItem), {
        net: near(had.net + units),
        returned: near(had.returned - Math.min(0, units)),
      });
    }
    return by;
  };
  const [here, billed, ordered] = [
    await posted(ModelNameEnum.PurchaseReceipt),
    await posted(ModelNameEnum.PurchaseInvoice),
    await rowsOf(
      fyo,
      ModelNameEnum.PurchaseOrderItem,
      ['name', 'quantity'],
      ['name', asked]
    ),
  ];
  const typed = await typedUnits(fyo, backs, toDate);
  const itsUnits = new Map(
    backs.map((b, i) => [lines[i], typed(b.name, b.item)] as const)
  );
  const missing = new Map(
    ordered.map((l) => {
      const line = String(l.name);
      const { net, returned } = billed.get(line) ?? NONE;
      const due = Math.max(Number(l.quantity ?? 0) - returned, net);
      const short = Math.max(0, near(due - (here.get(line) ?? NONE).net));
      return [line, near(short + (itsUnits.get(line) ?? 0))];
    })
  );
  for (let i = backs.length - 1; i >= 0; i--) {
    const had = missing.get(lines[i]);
    if (had === undefined) continue;
    all[i] = Math.min(all[i], had);
    missing.set(lines[i], near(had - all[i]));
  }
  return all;
}

/**
 * Of an item, by the supplier of a goods return: billed on bills that name no
 * order and no receipt, after their debit notes, less what came from them.
 */
async function typedUnits(fyo: Fyo, backs: SentBack[], toDate: string) {
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const partyOf = new Map(
    (
      await rowsOf(
        fyo,
        PurchaseReceipt,
        ['name', 'party'],
        ['name', backs.map((b) => b.name)]
      )
    ).map((r) => [String(r.name), String(r.party)])
  );
  const free = (
    await rowsOf(
      fyo,
      `${PurchaseInvoice}Item`,
      ['parent', 'item', 'quantity', 'orderItem'],
      ['item', backs.map((b) => b.item)]
    )
  ).filter((l) => !l.orderItem);
  const docs = (
    await rowsOf(
      fyo,
      PurchaseInvoice,
      ['name', 'party', 'date', 'returnAgainst', 'backReference'],
      ['name', free.map((l) => String(l.parent))],
      POSTED
    )
  ).filter((d) => (storedCalendarDate(d.date as string) ?? '') <= toDate);
  const bills = new Map(
    docs
      .filter((d) => !d.returnAgainst && !d.backReference)
      .map((d) => [String(d.name), String(d.party)])
  );
  /** By document, the bill that it counts for. */
  const billOf = new Map(
    docs.map((d) => [String(d.name), String(d.returnAgainst || d.name)])
  );
  /** By bill, then by item. */
  const left = new Map<string, Map<string, number>>();
  const add = (bill: string | undefined, item: unknown, units: number) => {
    if (bill === undefined || !bills.has(bill)) return;
    const its = left.get(bill) ?? new Map<string, number>();
    its.set(String(item), near((its.get(String(item)) ?? 0) + units));
    left.set(bill, its);
  };
  for (const l of free)
    add(billOf.get(String(l.parent)), l.item, Number(l.quantity ?? 0));
  // Goods made from it are its own, also those that went back since.
  const from = new Map(
    (
      await rowsOf(
        fyo,
        PurchaseReceipt,
        ['name', 'backReference'],
        ['backReference', bills.keys()],
        POSTED
      )
    ).map((r) => [String(r.name), String(r.backReference)])
  );
  for (const l of await rowsOf(
    fyo,
    `${PurchaseReceipt}Item`,
    ['parent', 'item', 'quantity'],
    ['parent', from.keys()]
  ))
    add(
      from.get(String(l.parent)),
      l.item,
      -Math.max(0, Number(l.quantity ?? 0))
    );
  const keyOf = (party: string, item: string) => `${party}\u0000${item}`;
  const by = new Map<string, number>();
  for (const [bill, its] of left)
    for (const [item, units] of its) {
      const key = keyOf(bills.get(bill)!, item);
      by.set(key, near((by.get(key) ?? 0) + Math.max(0, units)));
    }
  return (name: string, item: string) =>
    by.get(keyOf(partyOf.get(name) ?? '', item)) ?? 0;
}
