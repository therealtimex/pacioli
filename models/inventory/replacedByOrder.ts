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
  const rows = async (
    schemaName: string,
    fields: string[],
    filters: Record<string, [string, string[]]>
  ) => (await fyo.db.getAllRaw(schemaName, { fields, filters })) as Row[];

  const lineOf = new Map<string, Set<string>>();
  const keyOf = (name: unknown, item: unknown) =>
    `${String(name)}\u0000${String(item)}`;
  for (const l of await rows(
    ModelNameEnum.PurchaseReceiptItem,
    ['parent', 'item', 'orderItem'],
    { parent: ['in', [...new Set(backs.map((b) => b.name))]] }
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
    const its = await rows(
      `${schemaName}Item`,
      ['parent', 'orderItem', 'quantity'],
      { orderItem: ['in', asked] }
    );
    const docs = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'returnAgainst'],
      filters: {
        name: ['in', [...new Set(its.map((l) => String(l.parent)))]],
        submitted: true,
        cancelled: false,
      },
    })) as Row[];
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
    await rows(ModelNameEnum.PurchaseOrderItem, ['name', 'quantity'], {
      name: ['in', asked],
    }),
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
  const read = async (
    schemaName: string,
    fields: string[],
    filters: Record<string, unknown>
  ) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: filters as never,
    })) as Row[];
  const posted = { submitted: true, cancelled: false };
  const partyOf = new Map(
    (
      await read(PurchaseReceipt, ['name', 'party'], {
        name: ['in', [...new Set(backs.map((b) => b.name))]],
      })
    ).map((r) => [String(r.name), String(r.party)])
  );
  const lines = await read(
    `${PurchaseInvoice}Item`,
    ['parent', 'item', 'quantity', 'orderItem'],
    { item: ['in', [...new Set(backs.map((b) => b.item))]] }
  );
  const free = lines.filter((l) => !l.orderItem);
  const docs = (
    await read(
      PurchaseInvoice,
      ['name', 'party', 'date', 'returnAgainst', 'backReference'],
      {
        name: ['in', [...new Set(free.map((l) => String(l.parent)))]],
        ...posted,
      }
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
  const left = new Map<string, number>();
  const add = (bill: string | undefined, item: unknown, units: number) => {
    if (bill === undefined || !bills.has(bill)) return;
    const key = `${bill}\u0000${String(item)}`;
    left.set(key, near((left.get(key) ?? 0) + units));
  };
  for (const l of free)
    add(billOf.get(String(l.parent)), l.item, Number(l.quantity ?? 0));
  // Goods made from it are its own, also those that went back since.
  const from = new Map(
    (
      await read(PurchaseReceipt, ['name', 'backReference'], {
        ...{ backReference: ['in', [...bills.keys()]], ...posted },
      })
    ).map((r) => [String(r.name), String(r.backReference)])
  );
  for (const l of await read(
    `${PurchaseReceipt}Item`,
    ['parent', 'item', 'quantity'],
    { parent: ['in', [...from.keys()]] }
  ))
    add(
      from.get(String(l.parent)),
      l.item,
      -Math.max(0, Number(l.quantity ?? 0))
    );
  return (name: string, item: string) =>
    [...left].reduce((n, [key, units]) => {
      const [bill, of] = key.split('\u0000');
      return of === item && bills.get(bill) === partyOf.get(name)
        ? near(n + Math.max(0, units))
        : n;
    }, 0);
}
