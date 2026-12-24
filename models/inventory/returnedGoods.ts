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
import { MovementTypeEnum } from './types';
import { decimalsOf, keyOf, parseLots, sourceOf } from './valuation';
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
  /** Takes the part of `lots` at `key`; below zero for a discount. */
  take: (key: string, lots: LotPart[]) => Money;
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
  for (const r of await stockRows(fyo, ModelNameEnum.Shipment, [shipment]))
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
  const others = [...returns]
    .filter(([name, of]) => of === shipment && name !== doc.name)
    .map(([name]) => name);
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
    ...(await stockRows(fyo, ModelNameEnum.Shipment, others)).map((r) => ({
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
    take: (key, lots) =>
      lots
        .filter((l) => known.has(l.source))
        .reduce(
          (a, l) => a.add(take(ID(key, l.source), l.quantity)),
          fyo.pesa(0)
        ),
  };
}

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
          lots.some((l) => l.source === p.out.lot) &&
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
