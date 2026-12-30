/**
 * Issue 468: returns at the till whose goods didn't come into stock: up to
 * v0.4.92 the till looked at one delivery only, and only at one made from the
 * invoice. The money and the credit note are right. Named as long as a delivery
 * of the sale has goods left for them; a sale that was never sent has none.
 * Of the fiscal year that the check ends in. Read only.
 */
import type { Fyo } from 'fyo';
import { sourcesOf } from 'models/inventory/invoiceReturnStock';
import { NOTHING_LEFT } from 'models/inventory/quantities';
import { ModelNameEnum } from 'models/types';
import { dateToISO } from '../money';

type Raw = Record<string, unknown>;
export interface ReturnWithoutGoods {
  name: string;
  date: string;
  returnAgainst: string;
  /** `serial`: they have serial numbers, which only the shop can tell. */
  goods: { item: string; missing: number; serial?: true }[];
  /** Entered by hand since: one can be the correction after a count. */
  entered?: { name: string; date: string }[];
}

/** What a delivery's line has left, and when it left the stock. */
type Left = { item: string; left: number; sentAt: number };

const { SalesInvoice, Shipment, StockMovement, StockLedgerEntry, Item } =
  ModelNameEnum;
const AT_ONCE = 500;
const madeAt = (r: Raw) => new Date(r.created as string).getTime();

export async function returnsWithoutGoods(
  fyo: Fyo,
  span: { fromDate: string; toDate: string }
): Promise<ReturnWithoutGoods[]> {
  const inParts = async (
    schema: string,
    fields: string[],
    field: string,
    names: string[],
    filters: Record<string, unknown> = {}
  ) => {
    const out: Raw[] = [];
    for (let i = 0; i < names.length; i += AT_ONCE)
      out.push(
        ...((await fyo.db.getAllRaw(schema, {
          fields,
          filters: {
            ...filters,
            [field]: ['in', names.slice(i, i + AT_ONCE)],
          } as never,
        })) as Raw[])
      );
    return out;
  };
  const notes = (
    (await fyo.db.getAllRaw(SalesInvoice, {
      fields: ['name', 'date', 'returnAgainst', 'tillSession', 'created'],
      filters: { isPOS: true, submitted: true, cancelled: false },
    })) as Raw[]
  )
    .map((r) => ({ ...r, day: dateToISO(r.date) ?? '' } as Raw))
    .filter(
      (r) =>
        r.tillSession &&
        r.returnAgainst &&
        String(r.day) >= span.fromDate &&
        String(r.day) <= span.toDate
    );
  if (!notes.length) return [];
  const names = notes.map((r) => String(r.name));
  const lines = await inParts(
    `${SalesInvoice}Item`,
    ['parent', 'item', 'quantity'],
    'parent',
    names
  );
  const items = new Map(
    (
      await inParts(Item, ['name', 'trackItem', 'hasSerialNumber'], 'name', [
        ...new Set(lines.map((r) => String(r.item))),
      ])
    ).map((r) => [String(r.name), r] as const)
  );
  const backs = await inParts(
    Shipment,
    ['name', 'backReference'],
    'backReference',
    names,
    { cancelled: false }
  );
  const noteOf = new Map(
    backs.map((r) => [String(r.name), String(r.backReference)] as const)
  );
  const missing = new Map<string, Map<string, number>>();
  const add = (note: string, item: unknown, quantity: number) => {
    const its = missing.get(note) ?? new Map<string, number>();
    its.set(String(item), (its.get(String(item)) ?? 0) + quantity);
    missing.set(note, its);
  };
  for (const r of lines)
    if (Number(items.get(String(r.item))?.trackItem))
      add(String(r.parent), r.item, -Number(r.quantity));
  for (const r of await inParts(
    `${Shipment}Item`,
    ['parent', 'item', 'quantity'],
    'parent',
    [...noteOf.keys()]
  ))
    add(noteOf.get(String(r.parent))!, r.item, Number(r.quantity));
  const leftOf = async (sale: string) => {
    const sources = await sourcesOf(fyo, SalesInvoice, sale);
    // When it was posted: a draft can be older than the return.
    const sentAt = new Map<string, number>();
    for (const e of await inParts(
      StockLedgerEntry,
      ['referenceName', 'created'],
      'referenceName',
      sources.map((s) => s.name),
      { referenceType: Shipment }
    )) {
      const name = String(e.referenceName);
      sentAt.set(name, Math.min(sentAt.get(name) ?? Infinity, madeAt(e)));
    }
    return sources.flatMap((s): Left[] =>
      s.lines.map(({ item, left: n }) => ({
        ...{ item, left: n, sentAt: sentAt.get(s.name) ?? 0 },
      }))
    );
  };
  const out: ReturnWithoutGoods[] = [];
  /** By sale, what its deliveries have left for its returns. */
  const left = new Map<string, Left[]>();
  for (const r of notes) {
    const short = [...(missing.get(String(r.name)) ?? [])].filter(
      ([, q]) => q > NOTHING_LEFT
    );
    if (!short.length) continue;
    const sale = String(r.returnAgainst);
    if (!left.has(sale)) left.set(sale, await leftOf(sale));
    // Goods that left after the return was recorded weren't brought back then:
    // paid back before anything was sent, and the rest was sent afterwards.
    const its = left.get(sale)!.filter((l) => l.sentAt < madeAt(r));
    const goods = short.flatMap(([item, q]) => {
      let back = 0;
      for (const l of its.filter((x) => x.item === item)) {
        const taken = Math.min(q - back, l.left);
        l.left -= taken;
        back += taken;
      }
      if (!(back > NOTHING_LEFT)) return [];
      const serial = Number(items.get(item)?.hasSerialNumber)
        ? { serial: true as const }
        : {};
      return [{ item, missing: Number(back.toFixed(9)), ...serial }];
    });
    if (goods.length)
      out.push({
        ...{ name: String(r.name), date: String(r.day), returnAgainst: sale },
        goods,
      });
  }
  byDate(out);
  if (!out.length) return out;
  const movements = (
    (await fyo.db.getAllRaw(StockMovement, {
      fields: ['name', 'date', 'created'],
      filters: {
        ...{ movementType: 'MaterialReceipt' },
        ...{ submitted: true, cancelled: false },
      },
    })) as Raw[]
  ).map((r) => ({
    ...{ name: String(r.name), date: dateToISO(r.date) ?? '' },
    made: madeAt(r),
  }));
  // By when they were entered: a correction can have an earlier date.
  const noteAt = new Map(notes.map((r) => [String(r.name), madeAt(r)]));
  const first = Math.min(...out.map((r) => noteAt.get(r.name)!));
  const itemsOf = new Map<string, Set<string>>();
  for (const r of await inParts(
    `${StockMovement}Item`,
    ['parent', 'item'],
    'parent',
    movements.filter((x) => x.made > first).map((x) => x.name)
  )) {
    const its = itemsOf.get(String(r.parent)) ?? new Set();
    itemsOf.set(String(r.parent), its.add(String(r.item)));
  }
  for (const r of out) {
    const entered = movements
      .filter(
        (x) =>
          x.made > noteAt.get(r.name)! &&
          r.goods.some((g) => itemsOf.get(x.name)?.has(g.item))
      )
      .map(({ name, date }) => ({ name, date }));
    if (entered.length) r.entered = entered;
  }
  return out;
}

const byDate = (out: ReturnWithoutGoods[]) =>
  out.sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
