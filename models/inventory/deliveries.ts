/**
 * Issue 415: a bill can be delivered in parts, each with its receipt. Its debit
 * note, and what is left open for it, is for the goods of all of them, so they
 * are read together.
 */
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';

type Row = Record<string, string | number | null>;
export type Named = Row & { name: string };
export type Live<T> = (
  schemaName: string,
  filters: Record<string, unknown>
) => Promise<T[]>;

/** Whether one of the two was made from the other. */
export const isLinked = (receipt: Row, bill: Row) =>
  bill.backReference === receipt.name || receipt.backReference === bill.name;

/**
 * These receipts with the others of their bills, and those bills: until nothing
 * new comes, as a receipt found that way can have a second bill.
 */
export async function withDeliveries<T extends Named>(
  live: Live<T>,
  first: T[]
): Promise<{ receipts: T[]; bills: T[] }> {
  const receipts = new Map(first.map((r) => [r.name, r]));
  const bills = new Map<string, T>();
  /** What was made from `of`, or that they were made from, and is new. */
  const next = async (schemaName: string, of: T[], had: Map<string, T>) => {
    const from = of.flatMap((r) =>
      r.backReference && !had.has(String(r.backReference))
        ? [r.backReference]
        : []
    );
    const found: T[] = [];
    for (const filters of [
      ...(of.length ? [{ backReference: ['in', of.map((r) => r.name)] }] : []),
      ...(from.length ? [{ name: ['in', from] }] : []),
    ])
      for (const r of await live(schemaName, filters))
        if (!r.returnAgainst && !had.has(r.name)) {
          had.set(r.name, r);
          found.push(r);
        }
    return found;
  };
  for (let of = first; of.length; ) {
    const billed = await next(ModelNameEnum.PurchaseInvoice, of, bills);
    of = await next(ModelNameEnum.PurchaseReceipt, billed, receipts);
  }
  return { receipts: [...receipts.values()], bills: [...bills.values()] };
}

/** Rows by what one of their fields says. */
export function rowsBy<T extends Row>(
  rows: T[],
  field: string
): (names: unknown[]) => T[] {
  const by = new Map<string, T[]>();
  for (const r of rows) {
    const name = String(r[field] ?? '');
    if (!by.has(name)) by.set(name, []);
    by.get(name)!.push(r);
  }
  return (names) => names.flatMap((n) => (n ? by.get(String(n)) ?? [] : []));
}

/** The bills that are linked to some receipts, in their order. */
export function billsOf<T extends Named>(bills: T[]): (of: Row[]) => T[] {
  const at = new Map(bills.map((b, i) => [b.name, i]));
  const [byName, byReceipt] = [
    rowsBy(bills, 'name'),
    rowsBy(bills, 'backReference'),
  ];
  return (of) =>
    [
      ...new Set([
        ...byName(of.map((r) => r.backReference)),
        ...byReceipt(of.map((r) => r.name)),
      ]),
    ].sort((a, b) => at.get(a.name)! - at.get(b.name)!);
}

/** The receipts by what they share a bill with, the first one that came first. */
export function delivered<T extends Named>(receipts: T[], bills: Row[]): T[][] {
  const dayOf = (r: Row) => storedCalendarDate(r.date as string) ?? '';
  const sorted = receipts
    .map((r) => ({ r, at: dayOf(r) + r.name }))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((x) => x.r);
  const groupOf = new Map(sorted.map((r) => [r.name, [r]]));
  const madeFrom = new Map<string, string[]>();
  for (const { name, backReference } of sorted)
    if (backReference) {
      const its = madeFrom.get(String(backReference)) ?? [];
      madeFrom.set(String(backReference), [...its, name]);
    }
  for (const b of bills)
    for (const name of [
      String(b.backReference ?? ''),
      ...(madeFrom.get(String(b.name)) ?? []),
    ]) {
      const first = groupOf.get(
        madeFrom.get(String(b.name))?.[0] ?? String(b.backReference ?? '')
      );
      const its = groupOf.get(name);
      if (!first || !its || first === its) continue;
      first.push(...its);
      for (const r of its) groupOf.set(r.name, first);
    }
  const at = new Map(sorted.map((r, i) => [r.name, i]));
  const groups = [...new Set(sorted.map((r) => groupOf.get(r.name)!))];
  for (const g of groups) g.sort((a, b) => at.get(a.name)! - at.get(b.name)!);
  return groups;
}
