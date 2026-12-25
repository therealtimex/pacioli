/**
 * Issue 312: what the goods a customer sends back cost now. They left at what
 * their sale posted; since then supplier's bills, debit notes and discount
 * corrections may have put VAT on those units, or taken a discount off them
 * (goneGoods.ts). A return brings the units back with their part of it, so
 * the books are the same whichever document was entered first.
 *
 * Told by when things were recorded, not by their dates, as the bills are.
 * Each return takes the part of its units; the last one of a lot takes the
 * rest, so that nothing is left on the cost of goods sold.
 *
 * At average cost the units of a sale are mixed: each return takes its share of
 * all that was put on the sale, once all goods it took are billed (issue 344).
 *
 * Units made into other goods are not in that list: for those, what bills put
 * on the goods still in stock counts, as before (`lotLoweredSince`).
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { gonePartsOf } from './goneGoods';
import { hasSwaps, swapsOnSales } from './noteSwaps';
import type { SwapPart } from './noteSwaps';
import { receivedNotBilledAccount } from './receiptDiscount';
import { allBilled, billedFrom, receiptOfLot } from './returnedShare';
import { MovementTypeEnum, ValuationMethod } from './types';
import {
  decimalsOf,
  keyOf,
  parseLots,
  sourceOf,
  valuationMethodOf,
} from './valuation';
import type { LotPart } from './valuation';

const units = (n: number) => Math.round(n * 1e6) / 1e6;
const ms = (v: unknown) =>
  v instanceof Date ? v.getTime() : Date.parse(String(v ?? ''));
const ID = (key: string, lot: string) => `${key}\u0000${lot}`;

/** What is still on the cost of goods sold for units of one lot of a sale. */
interface Since {
  units: number;
  amount: Money;
}

export interface BilledSince {
  /** Whether what is put on units of `lot` is known here. */
  has: (lot: string) => boolean;
  /**
   * Takes the part of `lots` at `key`, `quantity` units in all; below zero for
   * a discount.
   */
  take: (key: string, lots: LotPart[], quantity: number) => Money;
}

interface Row {
  item: string;
  location: string;
  batch: string | null;
  quantity: number;
  value: string | number | null;
  lots: string | null;
  created: string;
  referenceName: string;
}

const stockRows = async (fyo: Fyo, type: string, names: string[]) =>
  (names.length
    ? await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: [
          'item',
          'location',
          'batch',
          'quantity',
          'value',
          'lots',
          'created',
          'referenceName',
        ],
        filters: { referenceType: type, referenceName: ['in', names] },
      })
    : []) as unknown as Row[];

/** The receipts whose units are in `lots`, through transfers between places. */
async function receiptsIn(fyo: Fyo, lots: Set<string>) {
  const receipts = new Set<string>();
  /** Lots of units that only moved, so that a receipt's bills reach them. */
  const known = new Set<string>();
  const seen = new Set<string>();
  let next = [...lots];
  while (next.length) {
    const movements: string[] = [];
    for (const lot of next) {
      seen.add(lot);
      const at = lot.indexOf(':');
      const [type, name] = [lot.slice(0, at), lot.slice(at + 1)];
      if (type === ModelNameEnum.PurchaseReceipt) {
        receipts.add(name);
        known.add(lot);
      } else if (type === ModelNameEnum.StockMovement) movements.push(name);
    }
    if (!movements.length) break;
    const moved = (
      (await fyo.db.getAllRaw(ModelNameEnum.StockMovement, {
        fields: ['name'],
        filters: {
          name: ['in', movements],
          movementType: MovementTypeEnum.MaterialTransfer,
        },
      })) as { name: string }[]
    ).map((r) => r.name);
    for (const name of moved)
      known.add(sourceOf(ModelNameEnum.StockMovement, name));
    next = [
      ...new Set(
        (await stockRows(fyo, ModelNameEnum.StockMovement, moved))
          .filter((r) => Number(r.quantity) < 0)
          .flatMap((r) => (parseLots(r.lots) ?? []).map((l) => l.source))
      ),
    ].filter((lot) => !seen.has(lot));
  }
  return { receipts, known };
}

/** What supplier's documents put on goods sold, debit notes' swaps too. */
const soldParts = async (
  fyo: Fyo,
  receipts: Set<string>,
  returns: Map<string, string>
): Promise<SwapPart[]> => [
  ...(await gonePartsOf(fyo, receipts, returns)),
  ...(await swapsOnSales(fyo, [...receipts])),
];

/** Each posted customer's return, with the shipment it returns. */
export async function returnedShipments(
  fyo: Fyo
): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name', 'returnAgainst'],
    filters: { submitted: true, cancelled: false, returnAgainst: ['!=', ''] },
  })) as { name: string; returnAgainst: string | null }[];
  return new Map(
    rows.filter((r) => r.returnAgainst).map((r) => [r.name, r.returnAgainst!])
  );
}

/**
 * What was put on the units of the shipment that `doc` returns since it
 * posted, less what its other returns took back. Null when `doc` isn't a
 * customer's return, or nothing here follows goods that left.
 */
export async function billedSince(doc: Doc): Promise<BilledSince | null> {
  const { fyo } = doc;
  if (
    doc.schemaName !== ModelNameEnum.Shipment ||
    !doc.isReturn ||
    !doc.returnAgainst ||
    !receivedNotBilledAccount(fyo)
  )
    return null;
  const shipment = String(doc.returnAgainst);
  const left = new Map<string, Since>();
  const all = new Set<string>();
  const sold = await stockRows(fyo, ModelNameEnum.Shipment, [shipment]);
  for (const r of sold)
    for (const l of parseLots(r.lots) ?? []) {
      const id = ID(keyOf(r.item, r.location, r.batch ?? ''), l.source);
      const at = left.get(id) ?? { units: 0, amount: fyo.pesa(0) };
      left.set(id, { ...at, units: units(at.units + l.quantity) });
      all.add(l.source);
    }
  const { receipts, known } = await receiptsIn(fyo, all);
  if (!receipts.size) return null;

  const returns = await returnedShipments(fyo);
  const parts = (await soldParts(fyo, receipts, returns)).filter(
    (p) =>
      p.out.referenceType === ModelNameEnum.Shipment &&
      p.out.referenceName === shipment
  );
  // Issue 358: in other countries only goods returns and notes move any. On
  // goods in stock alone too: the units sold then have none of it.
  if (!isVietnamCompany(fyo) && !(await hasSwaps(fyo, [...receipts])))
    return null;

  const decimals = decimalsOf(fyo);
  const take = (id: string, quantity: number): Money => {
    const at = left.get(id);
    if (!at || !(at.units > 0)) return fyo.pesa(0);
    const amount =
      quantity >= at.units - 1e-6
        ? at.amount
        : roundHalfAwayFromZero(
            at.amount.mul(String(quantity)).div(String(at.units)),
            decimals
          );
    left.set(id, {
      units: Math.max(0, units(at.units - quantity)),
      amount: at.amount.sub(amount),
    });
    return amount;
  };
  const others = await stockRows(
    fyo,
    ModelNameEnum.Shipment,
    [...returns]
      .filter(([name, of]) => of === shipment && name !== doc.name)
      .map(([name]) => name)
  );
  const share = await sharesOf(fyo, sold, others, parts);
  // In the order they were recorded.
  const events: { at: number; run: () => void }[] = [
    ...parts.map((p) => ({
      at: ms(p.created),
      run: () => {
        const id = ID(keyOf(p.item, p.out.location, p.batch), p.out.lot);
        const at = left.get(id);
        if (at) left.set(id, { ...at, amount: at.amount.add(p.amount) });
      },
    })),
    ...others.map((r) => ({
      at: ms(r.created),
      run: () => {
        for (const l of parseLots(r.lots) ?? [])
          take(
            ID(keyOf(r.item, r.location, r.batch ?? ''), l.source),
            l.quantity
          );
      },
    })),
  ].sort((a, b) => a.at - b.at);
  for (const e of events) e.run();

  return {
    has: (lot) => known.has(lot),
    take: (key, lots, quantity) =>
      share.get(key)?.(quantity) ??
      lots
        .filter((l) => known.has(l.source))
        .reduce(
          (a, l) => a.add(take(ID(key, l.source), l.quantity)),
          fyo.pesa(0)
        ),
  };
}

/**
 * Issue 344, at average cost: by place (`keyOf`), takes the share of so many
 * units of all that `parts` put on the sale, less what its other returns took.
 * Only for goods of several receipts that all have their bills: a bill to come
 * puts its whole part on what is in stock, so until then as without this.
 */
async function sharesOf(
  fyo: Fyo,
  sold: Row[],
  others: Row[],
  parts: SwapPart[]
): Promise<Map<string, (quantity: number) => Money>> {
  const out = new Map<string, (quantity: number) => Money>();
  if (valuationMethodOf(fyo) !== ValuationMethod.MovingAverage) return out;
  const mixed = await mixedSale(fyo, sold);
  if (!mixed) return out;
  const costs = unitCosts(fyo, sold);
  const decimals = decimalsOf(fyo);
  for (const key of new Set(
    sold.map((r) => keyOf(r.item, r.location, r.batch ?? ''))
  )) {
    const here = (r: Row) => keyOf(r.item, r.location, r.batch ?? '') === key;
    const own = sold.filter(here);
    // As of now: a posted return keeps its values, and isn't valued again.
    if (!mixed(own[0], Infinity)) continue;
    let left = units(own.reduce((a, r) => a - Number(r.quantity), 0));
    let amount = parts
      .filter((p) => keyOf(p.item, p.out.location, p.batch) === key)
      .reduce((a, p) => a.add(p.amount), fyo.pesa(0));
    // What came back took more, or less, than the sale's cost.
    for (const r of others.filter(here)) {
      left = units(left - Number(r.quantity));
      amount = amount.sub(tookBeside(fyo, r, costs));
    }
    out.set(key, (quantity) => {
      if (!(left > 0)) return fyo.pesa(0);
      const its =
        quantity >= left - 1e-6
          ? amount
          : roundHalfAwayFromZero(
              amount.mul(String(quantity)).div(String(left)),
              decimals
            );
      left = units(left - quantity);
      amount = amount.sub(its);
      return its;
    });
  }
  return out;
}

/**
 * Whether goods of these rows of a sale came from several receipts that all
 * had their bills at a moment. Null when none did.
 */
async function mixedSale(fyo: Fyo, sold: Row[]) {
  const lotsOf = (r: Row) => [
    ...new Set(
      sold
        .filter((x) => x.item === r.item && (x.batch || '') === (r.batch || ''))
        .flatMap((x) => (parseLots(x.lots) ?? []).map((l) => l.source))
    ),
  ];
  const receipts = sold
    .map(lotsOf)
    .filter((lots) => lots.length > 1 && lots.every(receiptOfLot))
    .flatMap((lots) => lots.map((l) => receiptOfLot(l)!));
  if (!receipts.length) return null;
  const from = await billedFrom(fyo, [...new Set(receipts)]);
  return (r: Row, when: number) => {
    const lots = lotsOf(r);
    return (
      lots.length > 1 &&
      allBilled(from, lots, `${r.item}\u0000${r.batch || ''}`, when)
    );
  };
}

const goodsOf = (r: Row) => `${r.item}\u0000${r.batch || ''}`;

/** What one unit cost when it was sold, by goods, as a return comes back. */
function unitCosts(fyo: Fyo, sold: Row[]): Map<string, Money> {
  const sums = new Map<string, { units: number; value: Money }>();
  for (const r of sold) {
    const at = sums.get(goodsOf(r)) ?? { units: 0, value: fyo.pesa(0) };
    sums.set(goodsOf(r), {
      units: units(at.units - Number(r.quantity)),
      value: at.value.sub(fyo.pesa(String(r.value ?? 0))),
    });
  }
  return new Map(
    [...sums]
      .filter(([, x]) => x.units > 0)
      .map(([k, x]) => [k, x.value.div(String(x.units))])
  );
}

/** What a posted return came in at beside the sale's cost. */
const tookBeside = (fyo: Fyo, r: Row, costs: Map<string, Money>) =>
  fyo
    .pesa(String(r.value ?? 0))
    .sub(
      roundHalfAwayFromZero(
        (costs.get(goodsOf(r)) ?? fyo.pesa(0)).mul(String(r.quantity)),
        decimalsOf(fyo)
      )
    );

/** A customer's return at one place, that took part of what a bill posted. */
export interface TookPart {
  /** The return: `sourceOf`. */
  id: string;
  item: string;
  /** `keyOf` its item, place and batch. */
  key: string;
}

/**
 * The customers' returns that came in with a part of what the posted bill or
 * debit note `name` put on goods sold: it can't be cancelled before them. One
 * posted before issue 312 came in at what its sale had posted: it took none.
 */
export async function returnsWithPartOf(
  fyo: Fyo,
  name: string
): Promise<TookPart[]> {
  if (!receivedNotBilledAccount(fyo)) return [];
  const returns = await returnedShipments(fyo);
  if (!returns.size) return [];
  const invoice = async (of: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['backReference', 'returnAgainst'],
        filters: { name: of },
      })) as Record<'backReference' | 'returnAgainst', string | null>[]
    )[0];
  const own = await invoice(name);
  const receipt = own?.returnAgainst
    ? (await invoice(own.returnAgainst))?.backReference
    : own?.backReference;
  if (!receipt) return [];
  const sold = new Set(returns.values());
  const parts = (await soldParts(fyo, new Set([receipt]), returns)).filter(
    (p) =>
      p.referenceName === name &&
      p.referenceType === ModelNameEnum.PurchaseInvoice &&
      p.out.referenceType === ModelNameEnum.Shipment &&
      sold.has(p.out.referenceName)
  );
  if (!parts.length) return [];
  const shipments = [...new Set(parts.map((p) => p.out.referenceName))];
  const costs = new Map<string, { units: number; value: Money }>();
  const costId = (r: Row, shipment: string) =>
    `${shipment}\u0000${r.item}\u0000${r.batch ?? ''}`;
  for (const r of await stockRows(fyo, ModelNameEnum.Shipment, shipments)) {
    const id = costId(r, r.referenceName);
    const at = costs.get(id) ?? { units: 0, value: fyo.pesa(0) };
    costs.set(id, {
      units: units(at.units - Number(r.quantity)),
      value: at.value.sub(fyo.pesa(String(r.value ?? 0))),
    });
  }
  const decimals = decimalsOf(fyo);
  const out: TookPart[] = [];
  // Issue 344: at average cost a return has a share of every bill of its sale.
  const mixed = new Map<string, Awaited<ReturnType<typeof mixedSale>>>();
  if (valuationMethodOf(fyo) === ValuationMethod.MovingAverage)
    for (const s of shipments)
      mixed.set(
        s,
        await mixedSale(fyo, await stockRows(fyo, ModelNameEnum.Shipment, [s]))
      );
  for (const r of await stockRows(
    fyo,
    ModelNameEnum.Shipment,
    [...returns].filter(([, of]) => shipments.includes(of)).map(([n]) => n)
  )) {
    const shipment = returns.get(r.referenceName)!;
    const key = keyOf(r.item, r.location, r.batch ?? '');
    const lots = parseLots(r.lots) ?? [];
    if (
      !parts.some(
        (p) =>
          p.out.referenceName === shipment &&
          keyOf(p.item, p.out.location, p.batch) === key &&
          (mixed.get(shipment)?.(r, ms(r.created)) ||
            lots.some((l) => l.source === p.out.lot)) &&
          ms(p.created) < ms(r.created)
      )
    )
      continue;
    const cost = costs.get(costId(r, shipment));
    const asSold =
      cost && cost.units > 0
        ? roundHalfAwayFromZero(
            cost.value.mul(String(r.quantity)).div(String(cost.units)),
            decimals
          )
        : fyo.pesa(0);
    // Off by less than two of the smallest unit is rounding.
    const slack = fyo.pesa(2).div(String(10 ** decimals));
    if (
      fyo
        .pesa(String(r.value ?? 0))
        .sub(asSold)
        .abs()
        .lt(slack)
    )
      continue;
    out.push({
      id: sourceOf(ModelNameEnum.Shipment, r.referenceName),
      item: r.item,
      key,
    });
  }
  return out;
}
