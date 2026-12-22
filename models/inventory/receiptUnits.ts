/**
 * Issue 287: where the units of a receipt are at the end of a day, for a bill
 * that adds its VAT to their cost (receiptDiscount.ts).
 *
 * The receipt's own lot says which units never left it. The others may have
 * been moved to another location (still in stock, in the movement's own lot
 * there), issued to an account, used in production, sold, or sent back to the
 * supplier. The cost of each goes where the units went: "cost of goods sold"
 * only for those that were sold.
 *
 * Followed through the lots that each outflow recorded (`lots`, #63): a
 * movement carries the units into its own lot at the other location, and a
 * customer's return puts them back into the lot they left. An outflow from
 * before lots were recorded counts as sold. Read-only.
 *
 * **In a lot with other goods of the item, the receipt's units count as
 * leaving first** (core-dev, S3-1). `lotLoweredSince` agrees: what left such a
 * lot before the bill comes back from a customer with the receipt's VAT. The
 * VAT itself goes on the lot's last units, as issue 221's discount does
 * (Valuer.lower), so later sales carry it when those units leave. Any other
 * walk over a receipt's units has to keep to the same rule.
 *
 * A bill's split stands on the documents it read (`documents`): none of them
 * can be cancelled under it (assertNoVatSplitReads). One posted after the
 * bill but dated before it was not read: its units' share waits for the next
 * lot, as for a discount.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { MovementTypeEnum } from './types';
import { decimalsOf, receiptLotsLeft, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

/** Units still in stock, in the lot a movement made at another location. */
export interface MovedUnits {
  key: string;
  location: string;
  batch: string;
  /** The lot there: `StockMovement:<name>`. */
  lot: string;
  left: number;
}

export interface UnitsOut {
  date: string;
  location: string;
  units: number;
}

export interface UnitsGone {
  moved: MovedUnits[];
  /** Per `item\u0000batch`, what was issued to each account, in order. */
  issued: Map<string, { account: string; units: number }[]>;
  /** Per `item\u0000batch`, units used in production. */
  made: Map<string, number>;
  /**
   * Per `item\u0000batch`, the units that were sold, issued or used, by the
   * place and day they left the stock, the first to leave first. Those that
   * a customer brought back are not in it.
   */
  out: Map<string, UnitsOut[]>;
  /** The documents that moved, issued, sold or brought back its units. */
  documents: Set<string>;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const itemKey = (item: string, batch: string) => `${item}\u0000${batch}`;

export async function unitsGone(
  fyo: Fyo,
  receipt: string,
  items: string[],
  toDate = '9999-12-31',
  /** `valuedEntries` of these items, or more, to `toDate` or later. */
  read?: ValuedEntry[]
): Promise<UnitsGone> {
  const own = `${ModelNameEnum.PurchaseReceipt}:${receipt}`;
  const out: UnitsGone = {
    moved: [],
    issued: new Map(),
    made: new Map(),
    out: new Map(),
    documents: new Set(),
  };
  const entries = read
    ? read.filter((e) => e.date <= toDate && items.includes(e.item))
    : await valuedEntries(fyo, toDate, items);
  const movements = await movementsOf(fyo, [
    ...new Set(
      entries
        .filter((e) => e.referenceType === ModelNameEnum.StockMovement)
        .map((e) => e.referenceName)
    ),
  ]);

  // The receipt's units in each lot, by place.
  const held = new Map<string, number>();
  const sold = new Map<string, number>();
  const places = new Map<string, MovedUnits>();
  const at = (e: { item: string; location: string; batch: string }) =>
    `${e.item}\u0000${e.location}\u0000${e.batch}`;
  const add = (m: Map<string, number>, k: string, n: number) =>
    m.set(k, round((m.get(k) ?? 0) + n));
  // Which lot each of `out.out` left, for what a customer brings back.
  const lotOf = new Map<UnitsOut, string>();
  const leaves = (key: string, lot: string, e: ValuedEntry, units: number) => {
    const x = { date: e.date, location: e.location, units };
    lotOf.set(x, lot);
    out.out.set(key, [...(out.out.get(key) ?? []), x]);
  };
  const comesBack = (key: string, lot: string, units: number) => {
    let rest = units;
    for (const x of [...(out.out.get(key) ?? [])].reverse()) {
      if (rest <= 0 || lotOf.get(x) !== lot) continue;
      const take = Math.min(rest, x.units);
      x.units = round(x.units - take);
      rest = round(rest - take);
    }
  };
  // What the movement's last outward line carries to its inward one.
  const carried = new Map<string, number>();

  for (const e of entries) {
    if (!e.quantity) continue;
    const place = at(e);
    const key = itemKey(e.item, e.batch);
    const lots = e.lots ?? [];
    const movement =
      e.referenceType === ModelNameEnum.StockMovement
        ? movements.get(e.referenceName)
        : undefined;
    if (e.quantity > 0) {
      if (e.referenceType === ModelNameEnum.PurchaseReceipt) {
        if (e.referenceName === receipt)
          add(held, `${place}\u0000${own}`, e.quantity);
      } else if (e.referenceType === ModelNameEnum.Shipment) {
        for (const l of lots) {
          const lot = `${place}\u0000${l.source}`;
          const back = Math.min(l.quantity, sold.get(lot) ?? 0);
          if (back) out.documents.add(e.referenceName);
          if (back) comesBack(key, lot, back);
          add(sold, lot, -back);
          add(held, lot, back);
        }
      } else if (movement) {
        const from = `${e.referenceName}\u0000${key}`;
        const units = Math.min(e.quantity, carried.get(from) ?? 0);
        if (!units) continue;
        add(carried, from, -units);
        const lot = `${ModelNameEnum.StockMovement}:${e.referenceName}`;
        add(held, `${place}\u0000${lot}`, units);
        places.set(`${place}\u0000${lot}`, {
          key,
          location: e.location,
          batch: e.batch,
          lot,
          left: 0,
        });
      }
      continue;
    }
    // A return to the supplier names its receipt's lot, not `lots`.
    if (e.lot) {
      if (e.lot === receipt) {
        add(held, `${place}\u0000${own}`, e.quantity);
        out.documents.add(e.referenceName);
      }
      continue;
    }
    for (const l of lots) {
      const lot = `${place}\u0000${l.source}`;
      const units = Math.min(l.quantity, held.get(lot) ?? 0);
      if (!(units > 0)) continue;
      add(held, lot, -units);
      out.documents.add(e.referenceName);
      if (e.referenceType === ModelNameEnum.Shipment) add(sold, lot, units);
      if (movement?.type !== MovementTypeEnum.MaterialTransfer)
        leaves(key, lot, e, units);
      if (!movement) continue;
      if (movement.type === MovementTypeEnum.MaterialTransfer) {
        add(carried, `${e.referenceName}\u0000${key}`, units);
      } else if (movement.type === MovementTypeEnum.MaterialIssue) {
        const account = movement.accountOf(e.item, e.location, e.batch);
        const list = out.issued.get(key) ?? [];
        const same = list.find((x) => x.account === account);
        if (same) same.units = round(same.units + units);
        else if (account) list.push({ account, units });
        out.issued.set(key, list);
      } else {
        add(out.made, key, units);
      }
    }
  }

  // As the lots there have it (Valuer): never more than is in them.
  const lotsLeft = new Map<string, number>();
  for (const lot of new Set([...places.values()].map((p) => p.lot)))
    for (const x of await receiptLotsLeft(fyo, items, lot, toDate))
      lotsLeft.set(`${at(x)}\u0000${lot}`, x.left);
  for (const [k, p] of places) {
    const left = Math.min(held.get(k) ?? 0, lotsLeft.get(k) ?? 0);
    if (left > 0) out.moved.push({ ...p, left });
  }
  return out;
}

interface MovementRead {
  type: string;
  accountOf: (item: string, location: string, batch: string) => string | null;
}

async function movementsOf(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, MovementRead>> {
  const out = new Map<string, MovementRead>();
  if (!names.length) return out;
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
    fields: ['name', 'movementType'],
    filters: { name: ['in', names] },
  })) as { name: string; movementType: string }[];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
    fields: ['parent', 'item', 'fromLocation', 'batch', 'account'],
    filters: { parent: ['in', names] },
  })) as Record<string, string | null>[];
  const issues = heads
    .filter((h) => h.movementType === MovementTypeEnum.MaterialIssue)
    .map((h) => h.name);
  const posted = issues.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['referenceName', 'account'],
        filters: {
          referenceType: ModelNameEnum.StockMovement,
          referenceName: ['in', issues],
          reverted: false,
        },
      })) as { referenceName: string; account: string }[])
    : [];
  const settings = fyo.singles.InventorySettings;
  for (const h of heads) {
    const mine = rows.filter((r) => r.parent === h.name);
    // A line without its own account took the setting's of its day, so the
    // account it posted to, not the setting's now.
    const byDefault =
      posted.find(
        (p) =>
          p.referenceName === h.name &&
          p.account !== settings?.stockInHand &&
          !mine.some((r) => r.account === p.account)
      )?.account ??
      settings?.stockIssueAdjustment ??
      null;
    out.set(h.name, {
      type: h.movementType,
      accountOf: (item, location, batch) =>
        mine.find(
          (r) =>
            r.item === item &&
            r.fromLocation === location &&
            (r.batch || '') === batch
        )?.account || byDefault,
    });
  }
  return out;
}

/** Part of a line's amount that went to an account its units were issued to. */
export interface IssuedAmount {
  account: string;
  amount: Money;
}

/**
 * Takes `units` that are no longer in stock out of `gone`, and gives their
 * `amount` to the accounts they were issued to: issued ones first, then those
 * used in production, the rest sold. What is in neither list stays with the
 * cost of goods sold.
 */
export function shareGone(
  fyo: Fyo,
  gone: UnitsGone,
  key: string,
  units: number,
  amount: Money
): { issued: IssuedAmount[]; made: number } {
  const decimals = decimalsOf(fyo);
  const issued: IssuedAmount[] = [];
  let rest = units;
  let given = fyo.pesa(0);
  for (const x of gone.issued.get(key) ?? []) {
    const take = Math.min(rest, x.units);
    if (!(take > 0)) continue;
    x.units = round(x.units - take);
    rest = round(rest - take);
    const share = rest
      ? roundHalfAwayFromZero(
          amount.mul(String(take)).div(String(units)),
          decimals
        )
      : amount.sub(given);
    given = given.add(share);
    if (!share.isZero()) issued.push({ account: x.account, amount: share });
  }
  const made = Math.min(rest, gone.made.get(key) ?? 0);
  if (made) gone.made.set(key, round((gone.made.get(key) ?? 0) - made));
  return { issued, made };
}
