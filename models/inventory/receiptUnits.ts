/**
 * Issue 287: where the units of a receipt are at the end of a day, for a bill
 * that adds its VAT to their cost (receiptDiscount.ts).
 *
 * The receipt's own lot says which units never left it. The others may have
 * been moved to another location (still in stock, in the movement's own lot
 * there), issued to an account, used in production, sold, or sent back to the
 * supplier. The cost of each goes where the units went: "cost of goods sold"
 * only for those that were sold. Units used in production are followed into
 * the goods made of them (`Made`): in stock, issued, sold, or made into
 * something else again.
 *
 * Followed through the lots that each outflow recorded (`lots`, #63): a
 * movement carries the units into its own lot at the other location, and a
 * customer's return puts them back into the lot they left. An outflow from
 * before lots were recorded counts as sold. Read-only.
 *
 * **Which units left first, when goods of one item are mixed:** the oldest
 * receipt's, as each is its own lot, by average cost too. In a lot that a
 * movement made of several receipts, the asked receipt's units count as
 * leaving first (core-dev, S3-1). `lotLoweredSince` agrees: what left such a
 * lot before the bill comes back from a customer with the receipt's VAT. The
 * VAT itself goes on the lot's last units, as issue 221's discount does
 * (Valuer.lower), so later sales carry it when those units leave. Any other
 * walk over a receipt's units has to keep to the same rule.
 *
 * A bill's split stands on the documents it read (`documents`): none of them
 * can be cancelled under it (vatReaders.ts). One posted after the
 * bill but dated before it was not read: its units' share waits for the next
 * lot, as for a discount.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { MovementTypeEnum } from './types';
import {
  decimalsOf,
  receiptLotsLeft,
  sourceOf,
  valuedEntries,
} from './valuation';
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
  /** Issue 301: the document that took them, and the lot they were in. */
  referenceType: string;
  referenceName: string;
  /** Its stock ledger row. */
  row: string;
  lot: string;
  /** Where they went. Those issued without an account count as sold. */
  went: 'sold' | 'made' | IssuedTo;
}

/** An account units were issued to, as the issue's line has it. */
export interface IssuedTo {
  account: string;
  costCenter: string | null;
  project: string | null;
}

/**
 * Where the goods of one production are now, each with its share of what
 * went into them (1 in all; what is in neither list was sold).
 */
export interface Made {
  stock: (MovedUnits & { item: string; share: number })[];
  issued: (IssuedTo & { share: number })[];
}

export interface UnitsGone {
  moved: MovedUnits[];
  /** Per `item\u0000batch`, what was issued to each account, in order. */
  issued: Map<string, (IssuedTo & { units: number })[]>;
  /** Per `item\u0000batch`, units used in each production, in order. */
  made: Map<string, { units: number; into: Made; movement: string }[]>;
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
  /** `valuedEntries` of the items asked for, or more, to `toDate` or later. */
  read: ReadEntries = (its) => valuedEntries(fyo, toDate, its),
  /**
   * Issue 312: each customer's return, with its shipment. What comes back is
   * then taken off that shipment's units in `out`, else off the last one's.
   */
  returns?: Map<string, string>
): Promise<UnitsGone> {
  const lot = `${ModelNameEnum.PurchaseReceipt}:${receipt}`;
  return await lotUnits(fyo, lot, items, toDate, read, returns);
}

export type ReadEntries = (items: string[]) => Promise<ValuedEntry[]>;

/** The same for any lot (`own`): a receipt's, or a production's. */
async function lotUnits(
  fyo: Fyo,
  own: string,
  items: string[],
  toDate: string,
  read: ReadEntries,
  returns?: Map<string, string>
): Promise<UnitsGone> {
  const out: UnitsGone = {
    moved: [],
    issued: new Map(),
    made: new Map(),
    out: new Map(),
    documents: new Set(),
  };
  const entries = (await read(items)).filter(
    (e) => e.date <= toDate && items.includes(e.item)
  );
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
  // The place and lot each of `out.out` left, for what a customer brings back.
  const leftFrom = new Map<UnitsOut, string>();
  const leaves = (
    key: string,
    from: string,
    lot: string,
    e: ValuedEntry,
    units: number,
    went: UnitsOut['went']
  ) => {
    const x: UnitsOut = {
      date: e.date,
      location: e.location,
      units,
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      row: e.name,
      lot,
      went,
    };
    leftFrom.set(x, from);
    out.out.set(key, [...(out.out.get(key) ?? []), x]);
  };
  const comesBack = (
    key: string,
    from: string,
    units: number,
    shipment?: string
  ) => {
    let rest = units;
    const last = [...(out.out.get(key) ?? [])].reverse();
    const own = (x: UnitsOut) => x.referenceName === shipment;
    for (const x of shipment
      ? [...last.filter(own), ...last.filter((y) => !own(y))]
      : last) {
      if (rest <= 0 || leftFrom.get(x) !== from) continue;
      const take = Math.min(rest, x.units);
      x.units = round(x.units - take);
      rest = round(rest - take);
    }
  };
  // What the movement's last outward line carries to its inward one.
  const carried = new Map<string, number>();
  const used: { key: string; movement: string; units: number }[] = [];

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
      if (sourceOf(e.referenceType, e.referenceName) === own) {
        add(held, `${place}\u0000${own}`, e.quantity);
      } else if (e.referenceType === ModelNameEnum.Shipment) {
        for (const l of lots) {
          const lot = `${place}\u0000${l.source}`;
          const back = Math.min(l.quantity, sold.get(lot) ?? 0);
          if (back) out.documents.add(e.referenceName);
          if (back) comesBack(key, lot, back, returns?.get(e.referenceName));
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
      if (sourceOf(ModelNameEnum.PurchaseReceipt, e.lot) === own) {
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
      const leave = (went: UnitsOut['went']) =>
        leaves(key, lot, l.source, e, units, went);
      if (!movement) {
        leave('sold');
      } else if (movement.type === MovementTypeEnum.MaterialTransfer) {
        add(carried, `${e.referenceName}\u0000${key}`, units);
      } else if (movement.type === MovementTypeEnum.MaterialIssue) {
        const to = issuedOf(movement, e);
        leave(to.account ? { ...to, account: to.account } : 'sold');
        const list = out.issued.get(key) ?? [];
        const same = list.find((x) => sameTarget(x, to));
        if (same) same.units = round(same.units + units);
        else if (to.account) list.push({ ...to, account: to.account, units });
        out.issued.set(key, list);
      } else {
        leave('made');
        const same = used.find(
          (x) => x.key === key && x.movement === e.referenceName
        );
        if (same) same.units = round(same.units + units);
        else used.push({ key, movement: e.referenceName, units });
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
  for (const x of used) {
    const into = await madeOf(fyo, x.movement, toDate, read, out.documents);
    out.made.set(x.key, [
      ...(out.made.get(x.key) ?? []),
      { units: x.units, into, movement: x.movement },
    ]);
  }
  return out;
}

/**
 * Where the goods made in `movement` are. Each took its part of the materials
 * by the value it came in at. A production made later of these goods is
 * followed the same way; `documents` gets all that is read.
 */
async function madeOf(
  fyo: Fyo,
  movement: string,
  toDate: string,
  read: ReadEntries,
  documents: Set<string>
): Promise<Made> {
  const lot = sourceOf(ModelNameEnum.StockMovement, movement);
  const names = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
      fields: ['item', 'toLocation'],
      filters: { parent: movement },
    })) as { item: string; toLocation: string | null }[]
  )
    .filter((r) => r.toLocation)
    .map((r) => r.item);
  const out: Made = { stock: [], issued: [] };
  const items = [...new Set(names)];
  if (!items.length) return out;
  const came = (await read(items)).filter(
    (e) =>
      e.quantity > 0 &&
      items.includes(e.item) &&
      sourceOf(e.referenceType, e.referenceName) === lot
  );
  const worth = came.reduce((a, e) => a + e.value.float, 0);
  const units = came.reduce((a, e) => a + e.quantity, 0);
  if (!units) return out;
  const gone = await lotUnits(fyo, lot, items, toDate, read);
  for (const d of gone.documents) documents.add(d);
  const still = await receiptLotsLeft(fyo, items, lot, toDate);

  // Goods of one kind, wherever they were put.
  const kinds = new Map<string, { units: number; share: number }>();
  for (const e of came) {
    const k = itemKey(e.item, e.batch);
    const at = kinds.get(k) ?? { units: 0, share: 0 };
    at.units = round(at.units + e.quantity);
    at.share += worth > 0 ? e.value.float / worth : e.quantity / units;
    kinds.set(k, at);
  }
  for (const [key, kind] of kinds) {
    const [item, batch] = key.split('\u0000');
    const part = (n: number) => (kind.share * n) / kind.units;
    const here = still
      .filter((x) => x.left > 0 && itemKey(x.item, x.batch) === key)
      .map((x) => ({ key, location: x.location, batch, lot, left: x.left }));
    for (const x of [...here, ...gone.moved.filter((m) => m.key === key)])
      out.stock.push({ ...x, item, share: part(x.left) });
    for (const x of gone.issued.get(key) ?? [])
      addIssued(out.issued, x, part(x.units));
    for (const x of gone.made.get(key) ?? []) {
      for (const s of x.into.stock)
        out.stock.push({ ...s, share: s.share * part(x.units) });
      for (const s of x.into.issued)
        addIssued(out.issued, s, s.share * part(x.units));
    }
  }
  return out;
}

export const sameTarget = (
  a: IssuedTo,
  b: { [k in keyof IssuedTo]: string | null }
) =>
  a.account === b.account &&
  a.costCenter === b.costCenter &&
  a.project === b.project;

function addIssued(list: Made['issued'], to: IssuedTo, share: number) {
  const same = list.find((x) => sameTarget(x, to));
  if (same) same.share += share;
  else
    list.push({
      account: to.account,
      costCenter: to.costCenter,
      project: to.project,
      share,
    });
}

interface MovementRead {
  type: string;
  lines: (Record<'item' | 'location' | 'batch', string> & {
    account: string | null;
    costCenter: string | null;
    project: string | null;
    left: number;
  })[];
}

/**
 * The issue's line an entry is from. An issue may have an item twice, for two
 * accounts or cost centres: its entries come in the order of its lines.
 */
export function issuedOf(movement: MovementRead, e: ValuedEntry) {
  const mine = movement.lines.filter(
    (l) => l.item === e.item && l.location === e.location && l.batch === e.batch
  );
  const line = mine.find((l) => l.left > 1e-9) ?? mine[0];
  if (line) line.left = round(line.left + e.quantity);
  return {
    account: line?.account ?? null,
    costCenter: line?.costCenter ?? null,
    project: line?.project ?? null,
  };
}

export async function movementsOf(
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
    fields: [
      'parent',
      'item',
      'fromLocation',
      'batch',
      'account',
      'quantity',
      'costCenter',
      'project',
    ],
    filters: { parent: ['in', names] },
    orderBy: 'idx',
    order: 'asc',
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
      lines: mine
        .filter((r) => r.fromLocation)
        .map((r) => ({
          item: String(r.item),
          location: String(r.fromLocation),
          batch: r.batch || '',
          account: r.account || byDefault,
          costCenter: r.costCenter || null,
          project: r.project || null,
          left: Number(r.quantity ?? 0),
        })),
    });
  }
  return out;
}

/** Part of a line's amount that went to an account its units were issued to. */
export interface IssuedAmount extends IssuedTo {
  amount: Money;
}

/** Part of it that goes on the lot of goods made of its units. */
export interface MadeAmount {
  item: string;
  location: string;
  batch: string;
  lot: string;
  /** Units of the made goods still there. */
  left: number;
  amount: Money;
}

/**
 * Takes `units` that are no longer in stock out of `gone`, and gives their
 * `amount` to where they went: issued ones first, then those used in
 * production (`made`: what goes on the goods made of them), the rest sold.
 * What is in neither list stays with the cost of goods sold.
 */
export function shareGone(
  fyo: Fyo,
  gone: Pick<UnitsGone, 'issued' | 'made'>,
  key: string,
  units: number,
  amount: Money
): { issued: IssuedAmount[]; made: MadeAmount[] } {
  const decimals = decimalsOf(fyo);
  const issued: IssuedAmount[] = [];
  const made: MadeAmount[] = [];
  const put = (to: IssuedTo, share: Money) => {
    if (share.isZero()) return;
    const same = issued.find((x) => sameTarget(x, to));
    if (same) same.amount = same.amount.add(share);
    else
      issued.push({
        account: to.account,
        costCenter: to.costCenter,
        project: to.project,
        amount: share,
      });
  };
  const partOf = (whole: Money, n: number, of: number) =>
    roundHalfAwayFromZero(whole.mul(String(n)).div(String(of)), decimals);
  // A share of 1: as a number, for more places than an amount keeps.
  const shareOf = (whole: Money, share: number) =>
    roundHalfAwayFromZero(fyo.pesa((whole.float * share).toFixed(6)), decimals);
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
    put(x, share);
  }
  for (const x of gone.made.get(key) ?? []) {
    const take = Math.min(rest, x.units);
    if (!(take > 0)) continue;
    x.units = round(x.units - take);
    rest = round(rest - take);
    const whole = rest ? partOf(amount, take, units) : amount.sub(given);
    given = given.add(whole);
    // Its own rounding goes to the last place, unless some were sold.
    const all = [...x.into.stock, ...x.into.issued];
    const allHere = all.reduce((a, s) => a + s.share, 0) > 1 - 1e-6;
    let placed = whole.sub(whole);
    all.forEach((s, i) => {
      const share =
        allHere && i === all.length - 1
          ? whole.sub(placed)
          : shareOf(whole, s.share);
      placed = placed.add(share);
      if ('account' in s) put(s, share);
      else if (!share.isZero())
        made.push({
          item: s.item,
          location: s.location,
          batch: s.batch,
          lot: s.lot,
          left: s.left,
          amount: share,
        });
    });
  }
  return { issued, made };
}

/**
 * Of these lots, those of goods made in a production, each with the items
 * that went into them.
 */
export async function inGoodsMade(
  fyo: Fyo,
  lots: (string | undefined)[]
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const prefix = sourceOf(ModelNameEnum.StockMovement, '');
  const names = [...new Set(lots)]
    .filter((l): l is string => !!l?.startsWith(prefix))
    .map((l) => l.slice(prefix.length));
  if (!names.length) return out;
  const makes = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
      fields: ['name'],
      filters: {
        name: ['in', names],
        movementType: MovementTypeEnum.Manufacture,
      },
    })) as { name: string }[]
  ).map((m) => m.name);
  if (!makes.length) return out;
  for (const name of makes) out.set(prefix + name, new Set());
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
    fields: ['parent', 'item', 'fromLocation'],
    filters: { parent: ['in', makes] },
  })) as { parent: string; item: string; fromLocation: string | null }[])
    if (r.fromLocation) out.get(prefix + r.parent)?.add(r.item);
  return out;
}
